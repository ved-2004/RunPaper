"""
api/services/review_db.py

Daily review (spaced repetition) and shareable progress links (migration 015).

  practice_review   Leitner boxes per (user, quiz question)
  practice_shares   opt-in public progress links

Supabase when configured, in-memory otherwise (local dev and tests), the same
pattern as practice_db. The in-memory scheduler mirrors the SQL function
record_practice_review exactly; tests cover the Python version.
"""
from __future__ import annotations

import logging
import secrets
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from api.services import papers_db, practice_db

logger = logging.getLogger(__name__)

# Days until a question is due again, indexed by box. Box 0 = just missed.
INTERVALS = (1, 2, 4, 7, 15, 30)
MAX_BOX = len(INTERVALS) - 1

_reviews: dict[tuple[str, str, str], dict] = {}   # (user, analysis, question) -> row
_shares: dict[str, dict] = {}                      # token -> row


def today_utc() -> date:
    return datetime.now(timezone.utc).date()


def next_schedule(box: int, correct: bool, today: date) -> tuple[int, date]:
    new_box = min(box + 1, MAX_BOX) if correct else 0
    return new_box, today + timedelta(days=INTERVALS[new_box])


def seed_schedule(correct: bool, today: date) -> tuple[int, date]:
    """Where a question starts after the quiz: missed -> tomorrow, right -> in 2 days."""
    box = 1 if correct else 0
    return box, today + timedelta(days=INTERVALS[box])


# ── Review deck ──────────────────────────────────────────────────────────────

async def seed_from_quiz(user_id: str, analysis_id: str, results: list[tuple[str, bool]]) -> None:
    """Add quiz questions to the learner's deck. Existing cards keep their schedule."""
    today = today_utc()
    rows = []
    for question_id, correct in results:
        box, due = seed_schedule(correct, today)
        rows.append({
            "user_id": user_id, "analysis_id": analysis_id, "question_id": question_id,
            "box": box, "due_on": due.isoformat(),
        })
    sb = papers_db._client()
    if sb is None:
        for r in rows:
            key = (user_id, analysis_id, r["question_id"])
            _reviews.setdefault(key, {**r, "last_reviewed_on": None, "reviews": 0, "lapses": 0})
        return
    try:
        sb.table("practice_review").upsert(
            rows, on_conflict="user_id,analysis_id,question_id", ignore_duplicates=True,
        ).execute()
    except Exception as exc:  # 015 not applied yet: the quiz still works
        logger.error("seed_from_quiz failed: %s", exc)


async def deck(user_id: str) -> list[dict]:
    """Every review card of this learner."""
    sb = papers_db._client()
    if sb is None:
        return [dict(v) for k, v in _reviews.items() if k[0] == user_id]
    try:
        resp = (
            sb.table("practice_review")
            .select("analysis_id,question_id,box,due_on,last_reviewed_on,reviews,lapses")
            .eq("user_id", user_id).limit(5000).execute()
        )
        return resp.data or []
    except Exception as exc:
        logger.error("review deck failed: %s", exc)
        return []


async def record_review(user_id: str, analysis_id: str, question_id: str, correct: bool) -> dict:
    """Move a due card between boxes and count the review. Cards not due do not move."""
    sb = papers_db._client()
    if sb is None:
        today = today_utc()
        row = _reviews.get((user_id, analysis_id, question_id))
        if row is None or date.fromisoformat(row["due_on"]) > today:
            return {"box": (row or {}).get("box"), "due_on": (row or {}).get("due_on"), "counted": False}
        box, due = next_schedule(row["box"], correct, today)
        row.update(box=box, due_on=due.isoformat(), last_reviewed_on=today.isoformat(),
                   reviews=row["reviews"] + 1, lapses=row["lapses"] + (0 if correct else 1))
        act = practice_db._activity.setdefault(
            (user_id, today.isoformat()), {"user_id": user_id, "day": today.isoformat(), "runs": 0, "passes": 0},
        )
        act["reviews"] = act.get("reviews", 0) + 1
        return {"box": box, "due_on": due.isoformat(), "counted": True}
    resp = sb.rpc("record_practice_review", {
        "p_user_id": user_id, "p_analysis_id": analysis_id,
        "p_question_id": question_id, "p_correct": correct,
    }).execute()
    row = (resp.data or [{}])[0] if isinstance(resp.data, list) else (resp.data or {})
    due = row.get("result_due_on")
    return {"box": row.get("result_box"), "due_on": str(due) if due else None,
            "counted": bool(row.get("result_counted"))}


# ── Share links ──────────────────────────────────────────────────────────────

def _new_token() -> str:
    return secrets.token_urlsafe(12)  # 16 characters, ~96 bits


async def get_active_share(user_id: str, analysis_id: str) -> Optional[dict]:
    sb = papers_db._client()
    if sb is None:
        for row in _shares.values():
            if row["user_id"] == user_id and row["analysis_id"] == analysis_id and not row.get("revoked_at"):
                return dict(row)
        return None
    try:
        resp = (
            sb.table("practice_shares").select("token,display_name,created_at")
            .eq("user_id", user_id).eq("analysis_id", analysis_id).is_("revoked_at", "null")
            .limit(1).execute()
        )
        return (resp.data or [None])[0]
    except Exception as exc:
        logger.error("get_active_share failed: %s", exc)
        return None


async def create_share(user_id: str, analysis_id: str, display_name: str) -> dict:
    """One active link per (user, paper). Creating again keeps the link and updates the name."""
    existing = await get_active_share(user_id, analysis_id)
    sb = papers_db._client()
    if existing:
        if sb is None:
            _shares[existing["token"]]["display_name"] = display_name
        else:
            sb.table("practice_shares").update({"display_name": display_name}).eq("token", existing["token"]).execute()
        return {**existing, "display_name": display_name}
    row = {
        "token": _new_token(), "user_id": user_id, "analysis_id": analysis_id,
        "display_name": display_name, "created_at": datetime.now(timezone.utc).isoformat(),
    }
    if sb is None:
        _shares[row["token"]] = {**row, "revoked_at": None}
    else:
        sb.table("practice_shares").insert(row).execute()
    return {"token": row["token"], "display_name": display_name, "created_at": row["created_at"]}


async def revoke_share(user_id: str, analysis_id: str) -> bool:
    now = datetime.now(timezone.utc).isoformat()
    sb = papers_db._client()
    if sb is None:
        hit = False
        for row in _shares.values():
            if row["user_id"] == user_id and row["analysis_id"] == analysis_id and not row.get("revoked_at"):
                row["revoked_at"] = now
                hit = True
        return hit
    resp = (
        sb.table("practice_shares").update({"revoked_at": now})
        .eq("user_id", user_id).eq("analysis_id", analysis_id).is_("revoked_at", "null").execute()
    )
    return bool(resp.data)


async def get_share(token: str) -> Optional[dict]:
    """An active share by token, with its owner and analysis (server-side only)."""
    sb = papers_db._client()
    if sb is None:
        row = _shares.get(token)
        return dict(row) if row and not row.get("revoked_at") else None
    try:
        resp = (
            sb.table("practice_shares").select("token,user_id,analysis_id,display_name,created_at")
            .eq("token", token).is_("revoked_at", "null").limit(1).execute()
        )
        return (resp.data or [None])[0]
    except Exception as exc:
        logger.error("get_share failed: %s", exc)
        return None
