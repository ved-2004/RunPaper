"""
api/services/practice_db.py

Persistence for practice tracks (migration 014).

  paper_analyses.practice_json   one verified track per analysis (shared)
  practice_progress              per user, per exercise
  practice_activity              per user, per day (streaks)

Supabase when configured, in-memory otherwise (local dev and tests), the
same pattern as papers_db.
"""
from __future__ import annotations

import logging
from datetime import date, datetime, timedelta, timezone
from typing import Any, Optional

from api.services import papers_db

logger = logging.getLogger(__name__)

STALE_GENERATION_MINUTES = 15

# ── In-memory fallback ───────────────────────────────────────────────────────
_tracks: dict[str, dict] = {}                       # analysis_id -> practice_json
_progress: dict[tuple[str, str, str], dict] = {}    # (user, analysis, exercise) -> row
_activity: dict[tuple[str, str], dict] = {}         # (user, iso day) -> row


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _parse_ts(value: Any) -> Optional[datetime]:
    if not value:
        return None
    try:
        ts = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return ts if ts.tzinfo else ts.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _claimable(track: Optional[dict]) -> bool:
    if not track:
        return True
    if track.get("status") == "failed":
        return True
    if track.get("status") == "generating":
        started = _parse_ts(track.get("started_at"))
        return started is None or started < _now() - timedelta(minutes=STALE_GENERATION_MINUTES)
    return False


# ── Track ────────────────────────────────────────────────────────────────────

async def get_track(analysis_id: str) -> Optional[dict]:
    sb = papers_db._client()
    if sb is None:
        return _tracks.get(analysis_id)
    try:
        resp = (
            sb.table("paper_analyses").select("practice_json")
            .eq("analysis_id", analysis_id).single().execute()
        )
        return (resp.data or {}).get("practice_json")
    except Exception as exc:
        logger.error("get_track failed analysis_id=%s: %s", analysis_id, exc)
        return None


class PracticeUnavailable(RuntimeError):
    """Practice storage is not set up (for example migration 014 not applied)."""


async def claim_generation(analysis_id: str) -> bool:
    """True for exactly one caller while the track is missing/failed/stale.

    Raises PracticeUnavailable if the claim RPC cannot run, so callers do not
    report a build as started when nothing will build it."""
    sb = papers_db._client()
    if sb is None:
        if not _claimable(_tracks.get(analysis_id)):
            return False
        _tracks[analysis_id] = {"status": "generating", "started_at": _now().isoformat()}
        return True
    try:
        resp = sb.rpc("claim_practice_generation", {
            "p_analysis_id": analysis_id, "p_stale_minutes": STALE_GENERATION_MINUTES,
        }).execute()
        return bool(papers_db._rpc_scalar(resp.data, False))
    except Exception as exc:
        logger.error("claim_generation failed analysis_id=%s: %s", analysis_id, exc)
        raise PracticeUnavailable(str(exc)) from exc


async def save_track(analysis_id: str, track: dict) -> None:
    sb = papers_db._client()
    if sb is None:
        _tracks[analysis_id] = track
        return
    sb.table("paper_analyses").update({"practice_json": track}).eq("analysis_id", analysis_id).execute()


# ── Progress ─────────────────────────────────────────────────────────────────

def _blank(user_id: str, analysis_id: str, exercise_id: str) -> dict:
    return {
        "user_id": user_id, "analysis_id": analysis_id, "exercise_id": exercise_id,
        "status": "started", "attempts": 0, "best_passed": 0, "total": 0,
        "hints_used": 0, "solution_viewed": False, "code": None,
        "first_passed_at": None, "updated_at": _now().isoformat(),
    }


async def get_progress(user_id: str, analysis_id: str) -> dict[str, dict]:
    """exercise_id -> progress row for this user and paper."""
    sb = papers_db._client()
    if sb is None:
        return {k[2]: dict(v) for k, v in _progress.items() if k[0] == user_id and k[1] == analysis_id}
    try:
        resp = (
            sb.table("practice_progress").select("*")
            .eq("user_id", user_id).eq("analysis_id", analysis_id).execute()
        )
        return {row["exercise_id"]: row for row in resp.data or []}
    except Exception as exc:
        logger.error("get_progress failed: %s", exc)
        return {}


async def record_run(user_id: str, analysis_id: str, exercise_id: str,
                     passed: int, total: int, code: str) -> dict:
    """Atomically update progress + daily activity. Returns {status, attempts, best, first_pass}."""
    sb = papers_db._client()
    if sb is None:
        key = (user_id, analysis_id, exercise_id)
        row = _progress.setdefault(key, _blank(*key))
        was_passed = row["status"] == "passed"
        all_passed = total > 0 and passed == total
        row["attempts"] += 1
        row["best_passed"] = max(row["best_passed"], passed)
        row["total"] = total
        row["code"] = code
        if all_passed:
            row["status"] = "passed"
            row["first_passed_at"] = row["first_passed_at"] or _now().isoformat()
        row["updated_at"] = _now().isoformat()
        day = _now().date().isoformat()
        act = _activity.setdefault((user_id, day), {"user_id": user_id, "day": day, "runs": 0, "passes": 0})
        act["runs"] += 1
        act["passes"] += 1 if all_passed else 0
        return {"status": row["status"], "attempts": row["attempts"], "best": row["best_passed"],
                "first_pass": all_passed and not was_passed}
    resp = sb.rpc("record_practice_run", {
        "p_user_id": user_id, "p_analysis_id": analysis_id, "p_exercise_id": exercise_id,
        "p_passed": passed, "p_total": total, "p_code": code,
    }).execute()
    row = (resp.data or [{}])[0] if isinstance(resp.data, list) else (resp.data or {})
    return {"status": row.get("result_status"), "attempts": row.get("result_attempts"),
            "best": row.get("result_best"), "first_pass": bool(row.get("result_first_pass"))}


async def mark(user_id: str, analysis_id: str, exercise_id: str, *,
               hint: bool = False, solution: bool = False) -> None:
    """Count a hint or mark the solution as viewed (shown honestly in exports)."""
    sb = papers_db._client()
    if sb is None:
        key = (user_id, analysis_id, exercise_id)
        row = _progress.setdefault(key, _blank(*key))
        row["hints_used"] += 1 if hint else 0
        row["solution_viewed"] = row["solution_viewed"] or solution
        row["updated_at"] = _now().isoformat()
        return
    current = (await get_progress(user_id, analysis_id)).get(exercise_id)
    payload = {
        "user_id": user_id, "analysis_id": analysis_id, "exercise_id": exercise_id,
        "hints_used": (current or {}).get("hints_used", 0) + (1 if hint else 0),
        "solution_viewed": bool((current or {}).get("solution_viewed")) or solution,
        "updated_at": _now().isoformat(),
    }
    sb.table("practice_progress").upsert(payload, on_conflict="user_id,analysis_id,exercise_id").execute()


async def save_quiz(user_id: str, analysis_id: str, correct: int, total: int) -> None:
    sb = papers_db._client()
    if sb is None:
        key = (user_id, analysis_id, "quiz")
        row = _progress.setdefault(key, _blank(*key))
        row["attempts"] += 1
        row["best_passed"] = max(row["best_passed"], correct)
        row["total"] = total
        row["status"] = "passed" if correct == total else row["status"]
        return
    current = (await get_progress(user_id, analysis_id)).get("quiz") or {}
    sb.table("practice_progress").upsert({
        "user_id": user_id, "analysis_id": analysis_id, "exercise_id": "quiz",
        "attempts": current.get("attempts", 0) + 1,
        "best_passed": max(current.get("best_passed", 0), correct),
        "total": total,
        "status": "passed" if correct == total or current.get("status") == "passed" else "started",
        "updated_at": _now().isoformat(),
    }, on_conflict="user_id,analysis_id,exercise_id").execute()


# ── Dashboard ────────────────────────────────────────────────────────────────

def streak_from_days(days: set[date], today: date) -> int:
    """Consecutive active days ending today (or yesterday, so a streak survives until midnight)."""
    cursor = today if today in days else today - timedelta(days=1)
    streak = 0
    while cursor in days:
        streak += 1
        cursor -= timedelta(days=1)
    return streak


async def activity_days(user_id: str, since_days: int = 120) -> list[dict]:
    since = (_now().date() - timedelta(days=since_days)).isoformat()
    sb = papers_db._client()
    if sb is None:
        return sorted(
            (dict(v) for (u, d), v in _activity.items() if u == user_id and d >= since),
            key=lambda r: r["day"],
        )
    try:
        resp = (
            # "*" so this works before and after 015 adds the reviews column.
            sb.table("practice_activity").select("*")
            .eq("user_id", user_id).gte("day", since).order("day").execute()
        )
        return resp.data or []
    except Exception as exc:
        logger.error("activity_days failed: %s", exc)
        return []


async def all_progress(user_id: str) -> list[dict]:
    sb = papers_db._client()
    if sb is None:
        return [dict(v) for k, v in _progress.items() if k[0] == user_id]
    try:
        resp = (
            sb.table("practice_progress")
            .select("analysis_id,exercise_id,status,attempts,best_passed,total,updated_at,solution_viewed")
            .eq("user_id", user_id).order("updated_at", desc=True).limit(500).execute()
        )
        return resp.data or []
    except Exception as exc:
        logger.error("all_progress failed: %s", exc)
        return []
