"""
api/services/papers_db.py

Supabase-backed persistence for the paper_analyses + user_papers tables
(Migration 007 schema).

paper_analyses  — global, one row per unique paper (keyed by arXiv ID or SHA-256 hash)
user_papers     — per-user ownership; soft-delete only removes the user's link

Graceful fallback: if Supabase is not configured, all operations use in-memory
dicts so the app still works in development.
"""
from __future__ import annotations

import hashlib
import json
import logging
import os
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

logger = logging.getLogger(__name__)

# ── In-memory fallback stores ─────────────────────────────────────────────────
_analyses: dict[str, dict] = {}    # analysis_id → paper_analyses row
_user_papers: dict[str, dict] = {} # paper_id    → user_papers row

# Module-level singleton — created once per worker process, reused on every call.
_sb_client = None


def _client():
    global _sb_client
    if _sb_client is not None:
        return _sb_client
    url = os.environ.get("SUPABASE_URL", "")
    key = os.environ.get("SUPABASE_SERVICE_KEY", "")
    if not (url and key):
        return None
    try:
        from supabase import create_client
        _sb_client = create_client(url, key)
        return _sb_client
    except Exception as exc:
        logger.warning("Supabase client init failed: %s", exc)
        return None


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def is_configured() -> bool:
    return bool(os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_SERVICE_KEY"))


def generate_paper_id() -> str:
    return str(uuid.uuid4())[:8].upper()


def compute_content_hash(pdf_bytes: bytes) -> str:
    """SHA-256 hex digest of raw PDF bytes — used to deduplicate non-arXiv uploads."""
    return hashlib.sha256(pdf_bytes).hexdigest()


def _missing_core_artifacts(analysis: dict) -> list[str]:
    """Return core artifacts that must exist before a cached analysis is reused."""
    missing: list[str] = []

    scaffold = analysis.get("code_scaffold_json")
    required_code = ("model_py", "train_py", "config_yaml", "requirements_txt")
    if not isinstance(scaffold, dict) or not all(str(scaffold.get(k) or "").strip() for k in required_code):
        missing.append("code_scaffold_json")

    flowchart = analysis.get("flowchart_json")
    nodes = flowchart.get("nodes") if isinstance(flowchart, dict) else None
    if not isinstance(nodes, list) or len(nodes) == 0:
        missing.append("flowchart_json")

    return missing


def _is_pre_v2(row: dict) -> bool:
    """Analyses from the v1 pipeline have no executed smoke test."""
    scaffold = row.get("code_scaffold_json")
    return isinstance(scaffold, dict) and not scaffold.get("test_smoke_py")


def _analysis_lookup_result(row: dict) -> dict:
    missing = _missing_core_artifacts(row) if row.get("status") == "complete" else []
    # Re-run v1 analyses on the next request so cached papers get the v2
    # engine (full-paper evidence + executed code). Public status is not
    # affected: existing dashboards keep showing the old results meanwhile.
    if row.get("status") == "complete" and _is_pre_v2(row):
        missing = [*missing, "v2_engine"]
    return {
        "analysis_id": row["analysis_id"],
        "status": row.get("status", "processing"),
        "is_reusable": row.get("status") == "complete" and not missing,
        "missing_artifacts": missing,
    }


def _public_status(analysis: dict) -> str:
    status = analysis.get("status", "processing")
    if status == "complete" and _missing_core_artifacts(analysis):
        return "partial"
    return status


def _rpc_scalar(data: Any, default: Any = None) -> Any:
    """Normalize scalar RPC responses across supabase-py/PostgREST versions."""
    if isinstance(data, list):
        if not data:
            return default
        first = data[0]
        if isinstance(first, dict) and len(first) == 1:
            return next(iter(first.values()))
        return first
    return default if data is None else data


# ── paper_analyses helpers ────────────────────────────────────────────────────

def _flatten(up_row: dict, analysis: dict) -> dict:
    """Merge a user_papers row + paper_analyses row into the flat dict the router expects."""
    return {
        "paper_id":            up_row.get("paper_id", ""),
        "user_id":             up_row.get("user_id"),
        "analysis_id":         up_row.get("analysis_id"),
        "uploaded_at":         up_row.get("added_at", ""),
        "deleted_at":          up_row.get("deleted_at"),
        "credit_consumed":     up_row.get("credit_consumed", False),
        # from paper_analyses
        "arxiv_id":            analysis.get("arxiv_id"),
        "title":               analysis.get("title"),
        "authors_json":        analysis.get("authors_json"),
        "status":              _public_status(analysis),
        "extraction_json":     analysis.get("extraction_json"),
        "code_scaffold_json":  analysis.get("code_scaffold_json"),
        "reproducibility_json": analysis.get("reproducibility_json"),
        "flowchart_json":      analysis.get("flowchart_json"),
        "notebook_json":       analysis.get("notebook_json"),
        "sanity_status":       analysis.get("sanity_status"),
        "sanity_details_json": analysis.get("sanity_details_json"),
        "faq_json":            analysis.get("faq_json"),
        "error_message":       analysis.get("error_message"),
    }


# ── Analysis (global) ─────────────────────────────────────────────────────────

async def find_existing_analysis(
    arxiv_id: Optional[str] = None,
    content_hash: Optional[str] = None,
) -> Optional[dict]:
    """
    Look up an existing analysis by arXiv ID or SHA-256 content hash.
    Returns analysis status plus cache health metadata, or None.
    """
    if not arxiv_id and not content_hash:
        return None

    sb = _client()
    if sb is None:
        for row in _analyses.values():
            if arxiv_id and row.get("arxiv_id") == arxiv_id:
                return _analysis_lookup_result(row)
            if content_hash and row.get("content_hash") == content_hash:
                return _analysis_lookup_result(row)
        return None

    try:
        query = sb.table("paper_analyses").select(
            "analysis_id, status, code_scaffold_json, flowchart_json"
        )
        if arxiv_id:
            resp = query.eq("arxiv_id", arxiv_id).execute()
        else:
            resp = query.eq("content_hash", content_hash).execute()
        if resp.data:
            row = resp.data[0]
            return _analysis_lookup_result(row)
        return None
    except Exception as exc:
        logger.error("find_existing_analysis failed: %s", exc)
        return None


async def get_or_create_analysis(
    proposed_analysis_id: str,
    arxiv_id: Optional[str] = None,
    content_hash: Optional[str] = None,
) -> tuple[dict, bool]:
    """Atomically return a shared analysis or create it for the submitted paper."""
    if not arxiv_id and not content_hash:
        raise ValueError("arxiv_id or content_hash is required")

    sb = _client()
    if sb is None:
        for row in _analyses.values():
            if (arxiv_id and row.get("arxiv_id") == arxiv_id) or (
                content_hash and row.get("content_hash") == content_hash
            ):
                row["request_count"] = row.get("request_count", 1) + 1
                return _analysis_lookup_result(row), False

        created = {
            "analysis_id": proposed_analysis_id,
            "status": "processing",
            "first_processed_at": _now_iso(),
            "request_count": 1,
        }
        if arxiv_id:
            created["arxiv_id"] = arxiv_id
        if content_hash:
            created["content_hash"] = content_hash
        _analyses[proposed_analysis_id] = created
        return _analysis_lookup_result(created), True

    try:
        resp = sb.rpc(
            "get_or_create_paper_analysis",
            {
                "p_proposed_analysis_id": proposed_analysis_id,
                "p_arxiv_id": arxiv_id,
                "p_content_hash": content_hash,
            },
        ).execute()
        if not resp.data:
            raise RuntimeError("get_or_create_paper_analysis returned no data")
        result = dict(resp.data[0] if isinstance(resp.data, list) else resp.data)
        row = {
            "analysis_id": result["result_analysis_id"],
            "status": result.get("result_status", "processing"),
            "code_scaffold_json": result.get("result_code_scaffold"),
            "flowchart_json": result.get("result_flowchart"),
        }
        return _analysis_lookup_result(row), bool(result.get("result_created"))
    except Exception as exc:
        logger.error("get_or_create_analysis failed: %s", exc)
        raise


async def create_analysis(
    analysis_id: str,
    arxiv_id: Optional[str] = None,
    content_hash: Optional[str] = None,
) -> bool:
    """Insert a new paper_analyses row with status=processing."""
    row: dict[str, Any] = {
        "analysis_id":       analysis_id,
        "status":            "processing",
        "first_processed_at": _now_iso(),
        "request_count":     1,
    }
    if arxiv_id:
        row["arxiv_id"] = arxiv_id
    if content_hash:
        row["content_hash"] = content_hash

    sb = _client()
    if sb is None:
        _analyses[analysis_id] = row
        return True

    try:
        sb.table("paper_analyses").insert(row).execute()
        logger.info("Analysis %s created", analysis_id)
        return True
    except Exception as exc:
        logger.error("create_analysis failed for %s: %s", analysis_id, exc)
        _analyses[analysis_id] = row
        return False


async def update_analysis(
    analysis_id: str,
    status: str,
    title: Optional[str] = None,
    authors_json: Optional[list] = None,
    arxiv_id: Optional[str] = None,
    extraction_json: Optional[dict] = None,
    code_scaffold_json: Optional[dict] = None,
    reproducibility_json: Optional[list] = None,
    flowchart_json: Optional[dict] = None,
    error_message: Optional[str] = None,
    **kwargs: Any,
) -> bool:
    """Update a paper_analyses row (pipeline results or error state)."""
    updates: dict[str, Any] = {"status": status}
    if status == "failed":
        updates["failed_at"] = _now_iso()
    elif status == "processing":
        updates["failed_at"] = None
    if title is not None:
        updates["title"] = title
    if arxiv_id is not None:
        updates["arxiv_id"] = arxiv_id
    if authors_json is not None:
        updates["authors_json"] = json.loads(json.dumps(authors_json))
    if extraction_json is not None:
        updates["extraction_json"] = json.loads(json.dumps(extraction_json, default=str))
    if code_scaffold_json is not None:
        updates["code_scaffold_json"] = json.loads(json.dumps(code_scaffold_json, default=str))
    if reproducibility_json is not None:
        updates["reproducibility_json"] = json.loads(json.dumps(reproducibility_json, default=str))
    if flowchart_json is not None:
        updates["flowchart_json"] = json.loads(json.dumps(flowchart_json, default=str))
    if "faq_json" in kwargs and kwargs["faq_json"] is not None:
        updates["faq_json"] = json.loads(json.dumps(kwargs["faq_json"], default=str))
    if error_message is not None:
        updates["error_message"] = error_message
    # Allow explicitly clearing error_message
    if "error_message" in kwargs and kwargs.get("error_message") is None and "error_message" not in updates:
        updates["error_message"] = None

    sb = _client()
    if sb is None:
        existing = _analyses.get(analysis_id, {})
        existing.update(updates)
        _analyses[analysis_id] = existing
        return True

    try:
        sb.table("paper_analyses").update(updates).eq("analysis_id", analysis_id).execute()
        return True
    except Exception as exc:
        if "failed_at" in updates:
            retry_updates = dict(updates)
            retry_updates.pop("failed_at", None)
            try:
                sb.table("paper_analyses").update(retry_updates).eq("analysis_id", analysis_id).execute()
                logger.warning(
                    "update_analysis retried without failed_at for %s; run migration 011",
                    analysis_id,
                )
                return True
            except Exception:
                pass
        logger.error("update_analysis failed for %s: %s", analysis_id, exc)
        existing = _analyses.get(analysis_id, {})
        existing.update(updates)
        _analyses[analysis_id] = existing
        return False


async def fail_analysis_if_processing(analysis_id: str, error_message: str) -> bool:
    """Atomically fail a processing analysis without downgrading completed work."""
    updates = {
        "status": "failed",
        "failed_at": _now_iso(),
        "error_message": error_message,
    }
    sb = _client()
    if sb is None:
        existing = _analyses.get(analysis_id)
        if not existing or existing.get("status") != "processing":
            return False
        existing.update(updates)
        return True

    try:
        resp = (
            sb.table("paper_analyses")
            .update(updates)
            .eq("analysis_id", analysis_id)
            .eq("status", "processing")
            .execute()
        )
        return bool(resp.data)
    except Exception as exc:
        logger.error("fail_analysis_if_processing failed for %s: %s", analysis_id, exc)
        return False


async def increment_request_count(analysis_id: str) -> None:
    """Bump request_count each time a new user submits the same paper."""
    sb = _client()
    if sb is None:
        if analysis_id in _analyses:
            _analyses[analysis_id]["request_count"] = (
                _analyses[analysis_id].get("request_count", 1) + 1
            )
        return
    try:
        resp = (
            sb.table("paper_analyses")
            .select("request_count")
            .eq("analysis_id", analysis_id)
            .single()
            .execute()
        )
        if resp.data:
            new_count = (resp.data.get("request_count") or 1) + 1
            sb.table("paper_analyses").update({"request_count": new_count}).eq(
                "analysis_id", analysis_id
            ).execute()
    except Exception as exc:
        logger.warning("increment_request_count failed: %s", exc)


async def reset_analysis_for_rerun(analysis_id: str) -> bool:
    """Atomically claim/reset a shared run and refund all charged active links."""
    updates: dict[str, Any] = {
        "status": "processing",
        "error_message": None,
        "code_scaffold_json": None,
        "reproducibility_json": None,
        "flowchart_json": None,
        "notebook_json": None,
        "sanity_status": "pending",
        "sanity_details_json": None,
        "failed_at": None,
        "first_processed_at": _now_iso(),
    }

    sb = _client()
    if sb is None:
        existing = _analyses.get(analysis_id, {})
        existing.update(updates)
        _analyses[analysis_id] = existing
        return True

    try:
        resp = sb.rpc(
            "claim_analysis_rerun",
            {"p_analysis_id": analysis_id},
        ).execute()
        return bool(_rpc_scalar(resp.data, False))
    except Exception as exc:
        logger.error("reset_analysis_for_rerun failed for %s: %s", analysis_id, exc)
        raise RuntimeError("Could not claim analysis rerun") from exc


# ── user_papers (per-user ownership) ─────────────────────────────────────────

async def create_user_paper(
    paper_id: str,
    analysis_id: str,
    user_id: Optional[str] = None,
) -> bool:
    """Insert a user_papers row linking a user to an analysis."""
    row: dict[str, Any] = {
        "paper_id":    paper_id,
        "analysis_id": analysis_id,
        "added_at":    _now_iso(),
    }
    if user_id:
        row["user_id"] = user_id

    sb = _client()
    if sb is None:
        _user_papers[paper_id] = row
        return True

    try:
        sb.table("user_papers").insert(row).execute()
        logger.info("user_paper %s → analysis %s", paper_id, analysis_id)
        return True
    except Exception as exc:
        logger.error("create_user_paper failed for %s: %s", paper_id, exc)
        _user_papers[paper_id] = row
        return False


async def link_paper_and_consume_credit(
    proposed_paper_id: str,
    analysis_id: str,
    user_id: str,
) -> dict:
    """Atomically reuse/create a user link and charge only a newly created link."""
    sb = _client()
    if sb is None:
        existing = await find_user_paper_by_analysis(user_id, analysis_id)
        if existing:
            return {
                "paper_id": existing["paper_id"],
                "link_created": False,
                "insufficient_credits": False,
            }
        from api.services import users_db
        if users_db.get_credits(user_id) < 1:
            return {"paper_id": None, "link_created": False, "insufficient_credits": True}
        await create_user_paper(proposed_paper_id, analysis_id, user_id=user_id)
        _user_papers[proposed_paper_id]["credit_consumed"] = True
        users_db.deduct_credit(user_id)
        return {
            "paper_id": proposed_paper_id,
            "link_created": True,
            "insufficient_credits": False,
        }

    try:
        resp = sb.rpc(
            "link_paper_and_consume_credit",
            {
                "p_proposed_paper_id": proposed_paper_id,
                "p_analysis_id": analysis_id,
                "p_user_id": user_id,
            },
        ).execute()
        if not resp.data:
            raise RuntimeError("link_paper_and_consume_credit returned no data")
        result = dict(resp.data[0] if isinstance(resp.data, list) else resp.data)
        return {
            "paper_id": result.get("result_paper_id"),
            "link_created": bool(result.get("result_link_created")),
            "insufficient_credits": bool(result.get("result_insufficient_credits")),
        }
    except Exception as exc:
        logger.error("link_paper_and_consume_credit failed for %s/%s: %s", analysis_id, user_id, exc)
        raise


async def cleanup_failed_user_papers(grace_minutes: int = 10) -> int:
    """
    Soft-delete active user paper links whose shared analysis has stayed failed
    past the grace window. Charged links are refunded once before deletion.
    """
    cutoff = datetime.now(timezone.utc) - timedelta(minutes=grace_minutes)
    now = _now_iso()

    sb = _client()
    if sb is None:
        failed_ids = {
            analysis_id
            for analysis_id, row in _analyses.items()
            if row.get("status") == "failed"
            and _parse_iso(row.get("failed_at")) is not None
            and _parse_iso(row.get("failed_at")) <= cutoff
        }
        cleaned = 0
        for row in _user_papers.values():
            if row.get("analysis_id") in failed_ids and not row.get("deleted_at"):
                row["deleted_at"] = now
                row["credit_consumed"] = False
                cleaned += 1
        return cleaned

    try:
        resp = sb.rpc(
            "cleanup_failed_paper_entries",
            {"p_grace_minutes": max(grace_minutes, 1)},
        ).execute()
        return int(_rpc_scalar(resp.data, 0))
    except Exception as exc:
        logger.error("cleanup_failed_user_papers failed: %s", exc)
        return 0


def _parse_iso(value: Any) -> Optional[datetime]:
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None


async def find_user_paper_by_analysis(user_id: str, analysis_id: str) -> Optional[dict]:
    """Return the user's active paper link for an analysis, if one already exists."""
    sb = _client()
    if sb is None:
        matches = [
            row for row in _user_papers.values()
            if row.get("user_id") == user_id
            and row.get("analysis_id") == analysis_id
            and not row.get("deleted_at")
        ]
        if not matches:
            return None
        latest = sorted(matches, key=lambda r: r.get("added_at", ""), reverse=True)[0]
        return {"paper_id": latest.get("paper_id"), "analysis_id": analysis_id}

    try:
        resp = (
            sb.table("user_papers")
            .select("paper_id, analysis_id, added_at")
            .eq("user_id", user_id)
            .eq("analysis_id", analysis_id)
            .is_("deleted_at", "null")
            .order("added_at", desc=True)
            .limit(1)
            .execute()
        )
        if resp.data:
            return dict(resp.data[0])
        return None
    except Exception as exc:
        logger.error("find_user_paper_by_analysis failed for %s/%s: %s", user_id, analysis_id, exc)
        return None


async def get_paper(paper_id: str, user_id: str) -> Optional[dict]:
    """
    Fetch a paper by its paper_id.
    JOINs user_papers + paper_analyses and returns a flat dict.
    """
    sb = _client()
    if sb is None:
        up = _user_papers.get(paper_id)
        if not up or up.get("user_id") != user_id or up.get("deleted_at"):
            return None
        analysis = _analyses.get(up.get("analysis_id", ""), {})
        return _flatten(up, analysis)

    try:
        resp = (
            sb.table("user_papers")
            .select("*, paper_analyses(*)")
            .eq("paper_id", paper_id)
            .eq("user_id", user_id)
            .is_("deleted_at", "null")
            .single()
            .execute()
        )
        if not resp.data:
            return None
        row = dict(resp.data)
        analysis = row.pop("paper_analyses", {}) or {}
        return _flatten(row, analysis)
    except Exception as exc:
        logger.error("get_paper failed for %s: %s", paper_id, exc)
        up = _user_papers.get(paper_id)
        if up and up.get("user_id") == user_id and not up.get("deleted_at"):
            return _flatten(up, _analyses.get(up.get("analysis_id", ""), {}))
        return None


def _dedupe_user_paper_rows(rows: list[dict]) -> list[dict]:
    """Collapse repeated active user_papers links to the same analysis."""
    by_analysis: dict[str, dict] = {}
    without_analysis: list[dict] = []
    for row in rows:
        analysis_id = row.get("analysis_id")
        if not analysis_id:
            without_analysis.append(row)
            continue
        existing = by_analysis.get(analysis_id)
        if existing is None or row.get("uploaded_at", "") > existing.get("uploaded_at", ""):
            by_analysis[analysis_id] = row

    deduped = list(by_analysis.values()) + without_analysis
    return sorted(deduped, key=lambda r: r.get("uploaded_at", ""), reverse=True)


async def list_user_papers(user_id: str) -> list[dict]:
    """List non-deleted papers (summary columns only). Most recent first."""
    sb = _client()
    if sb is None:
        results = []
        for up in _user_papers.values():
            if up.get("deleted_at"):
                continue
            if up.get("user_id") != user_id:
                continue
            analysis = _analyses.get(up.get("analysis_id", ""), {})
            results.append(_flatten(up, analysis))
        return _dedupe_user_paper_rows(results)

    try:
        query = (
            sb.table("user_papers")
            .select(
                "paper_id, user_id, analysis_id, added_at, "
                "paper_analyses(title, authors_json, status, arxiv_id, "
                "code_scaffold_json, flowchart_json, sanity_status)"
            )
            .is_("deleted_at", "null")
        )
        query = query.eq("user_id", user_id)
        resp = query.order("added_at", desc=True).execute()
        rows = []
        for row in (resp.data or []):
            analysis = row.pop("paper_analyses", {}) or {}
            rows.append({
                "paper_id":    row.get("paper_id", ""),
                "analysis_id": row.get("analysis_id"),
                "uploaded_at": row.get("added_at", ""),
                "title":       analysis.get("title"),
                "authors_json": analysis.get("authors_json"),
                "status":      _public_status(analysis),
                "arxiv_id":    analysis.get("arxiv_id"),
                "sanity_status": analysis.get("sanity_status"),
            })
        return _dedupe_user_paper_rows(rows)
    except Exception as exc:
        logger.error("list_user_papers failed: %s", exc)
        return []


async def count_user_papers(user_id: str) -> int:
    """Count non-deleted papers for a signed-in user."""
    sb = _client()
    if sb is None:
        unique_keys = {
            up.get("analysis_id") or up.get("paper_id")
            for up in _user_papers.values()
            if up.get("user_id") == user_id and not up.get("deleted_at")
        }
        return len(unique_keys)
    try:
        resp = (
            sb.table("user_papers")
            .select("paper_id, analysis_id")
            .eq("user_id", user_id)
            .is_("deleted_at", "null")
            .execute()
        )
        unique_keys = {
            row.get("analysis_id") or row.get("paper_id")
            for row in (resp.data or [])
        }
        return len(unique_keys)
    except Exception as exc:
        logger.error("count_user_papers failed: %s", exc)
        return 0


async def get_user_max_papers(user_id: str) -> int:
    """Return the max_papers limit for a user (defaults to 5)."""
    sb = _client()
    if sb is None:
        return 5
    try:
        resp = sb.table("users").select("max_papers").eq("id", user_id).single().execute()
        if resp.data:
            return int(resp.data.get("max_papers") or 5)
        return 5
    except Exception as exc:
        logger.warning("get_user_max_papers failed: %s", exc)
        return 5


async def soft_delete_paper(paper_id: str, user_id: str) -> bool:
    """
    Set user_papers.deleted_at. The global paper_analyses row is preserved
    so other users who submitted the same paper are unaffected.
    """
    now = _now_iso()
    sb = _client()
    if sb is None:
        if paper_id in _user_papers and _user_papers[paper_id].get("user_id") == user_id:
            _user_papers[paper_id]["deleted_at"] = now
            return True
        return False

    try:
        (
            sb.table("user_papers")
            .update({"deleted_at": now})
            .eq("paper_id", paper_id)
            .eq("user_id", user_id)
            .execute()
        )
        logger.info("user_paper %s soft-deleted", paper_id)
        return True
    except Exception as exc:
        logger.error("soft_delete_paper failed for %s: %s", paper_id, exc)
        return False


async def consume_credit_for_paper(paper_id: str, user_id: str) -> bool:
    """
    Mark credit_consumed=True on user_papers and deduct 1 credit from the user.
    Called eagerly at submission time (POST endpoints) so credit is deducted
    the moment the user commits to the analysis — whether the pipeline runs
    fresh or is skipped because a cached result already exists.

    Idempotent: fetches current state first; skips deduction if already consumed.
    Returns True when a credit was successfully consumed.
    """
    sb = _client()
    if sb is None:
        up = _user_papers.get(paper_id)
        if up and not up.get("credit_consumed"):
            up["credit_consumed"] = True
            from api.services import users_db
            users_db.deduct_credit(user_id)
            return True
        return False

    try:
        # Fetch current state — prevents double-deduction on retries
        check = (
            sb.table("user_papers")
            .select("credit_consumed")
            .eq("paper_id", paper_id)
            .eq("user_id", user_id)
            .single()
            .execute()
        )
        if not check.data or check.data.get("credit_consumed"):
            logger.info("Credit already consumed for paper %s / user %s — skipping", paper_id, user_id)
            return False

        # Mark consumed (fire-and-forget; we don't rely on the return value)
        sb.table("user_papers").update({"credit_consumed": True}).eq("paper_id", paper_id).eq("user_id", user_id).execute()

        # Deduct from the user's balance
        from api.services import users_db
        new_balance = users_db.deduct_credit(user_id)
        logger.info("Credit consumed for paper %s / user %s — new balance: %s", paper_id, user_id, new_balance)
        return True
    except Exception as exc:
        logger.error("consume_credit_for_paper failed for %s/%s: %s", paper_id, user_id, exc)
        return False


async def migrate_trial_papers(trial_id: str, user_id: str) -> int:
    """
    Claim all anonymous user_papers with the given trial_id for user_id.
    Returns the number of papers migrated.
    """
    if not trial_id or not user_id:
        return 0

    sb = _client()
    if sb is None:
        count = 0
        for row in _user_papers.values():
            if row.get("trial_id") == trial_id and not row.get("user_id"):
                row["user_id"] = user_id
                count += 1
        logger.info("migrate_trial_papers (fallback): migrated %d papers", count)
        return count

    try:
        resp = (
            sb.table("user_papers")
            .update({"user_id": user_id})
            .eq("trial_id", trial_id)
            .is_("user_id", "null")
            .execute()
        )
        count = len(resp.data) if resp.data else 0
        logger.info(
            "migrate_trial_papers: migrated %d papers for trial %s → user %s",
            count, trial_id, user_id,
        )
        return count
    except Exception as exc:
        logger.error("migrate_trial_papers failed: %s", exc)
        return 0
