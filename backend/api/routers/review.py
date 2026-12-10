"""
routers/review.py — daily review and shareable progress

GET    /api/practice/review                       today's due review cards
POST   /api/practice/review                       answer one card (graded server-side)
GET    /api/papers/{paper_id}/practice/share      this learner's active link, if any
POST   /api/papers/{paper_id}/practice/share      create the link (or rename it)
DELETE /api/papers/{paper_id}/practice/share      revoke the link
GET    /api/share/{token}                         public progress card (no auth)

Review cards are the quiz questions of papers the learner has quizzed on,
scheduled in Leitner boxes (review_db.INTERVALS). Answers are graded here and
never sent before the learner answers.

A share card shows only what the learner chose to publish: the display name
they typed, the paper, and per exercise whether it passes and whether the
solution was viewed or hints were used. Never code, email or user id.
"""
from __future__ import annotations

import logging
import re
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from api.models.user import User
from api.routers.auth import get_current_user
from api.services import papers_db, practice_db, review_db

logger = logging.getLogger(__name__)

router = APIRouter(tags=["review"])

DAILY_LIMIT = 15
_TOKEN = re.compile(r"^[A-Za-z0-9_-]{12,40}$")
_Q_ID = r"^[A-Za-z0-9_-]{1,20}$"


class ReviewAnswer(BaseModel):
    paper_id: str = Field(min_length=1, max_length=64)
    question_id: str = Field(pattern=_Q_ID)
    choice: int = Field(ge=0, le=9)


class ShareRequest(BaseModel):
    display_name: str = Field(min_length=1, max_length=60)


def _clean_name(name: str) -> str:
    name = re.sub(r"\s+", " ", name).strip()
    if not name or any(c in name for c in "<>{}\\"):
        raise HTTPException(status_code=422, detail="Use a plain name, up to 60 characters.")
    return name


# ── Daily review ─────────────────────────────────────────────────────────────

@router.get("/api/practice/review")
async def get_review(user: User = Depends(get_current_user)) -> dict:
    today = review_db.today_utc()
    cards = await review_db.deck(user.id)
    papers = {p["analysis_id"]: p for p in await papers_db.list_user_papers(user.id) if p.get("analysis_id")}

    def due_on(c: dict) -> date:
        return date.fromisoformat(str(c["due_on"])[:10])

    cards = [c for c in cards if c["analysis_id"] in papers]
    due = sorted((c for c in cards if due_on(c) <= today), key=lambda c: (due_on(c), c["box"]))
    tracks: dict[str, Optional[dict]] = {}
    items = []
    for card in due:
        if len(items) >= DAILY_LIMIT:
            break
        aid = card["analysis_id"]
        if aid not in tracks:
            tracks[aid] = await practice_db.get_track(aid)
        question = next((q for q in (tracks[aid] or {}).get("quiz", []) if q["id"] == card["question_id"]), None)
        if not question:
            continue
        paper = papers[aid]
        items.append({
            "paper_id": paper["paper_id"], "paper_title": paper.get("title"),
            "question_id": question["id"], "question": question["question"], "options": question["options"],
            "box": card["box"],
        })
    upcoming = sorted(due_on(c) for c in cards if due_on(c) > today)
    return {
        "today": today.isoformat(),
        "items": items,
        "deck_size": len(cards),
        "reviewed_today": sum(1 for c in cards if str(c.get("last_reviewed_on") or "")[:10] == today.isoformat()),
        "next_due_on": upcoming[0].isoformat() if upcoming else None,
    }


@router.post("/api/practice/review")
async def answer_review(req: ReviewAnswer, user: User = Depends(get_current_user)) -> dict:
    row = await papers_db.get_paper(req.paper_id, user.id)
    if not row or not row.get("analysis_id"):
        raise HTTPException(status_code=404, detail="Paper not found")
    track = await practice_db.get_track(row["analysis_id"])
    question = next((q for q in (track or {}).get("quiz", []) if q["id"] == req.question_id), None)
    if not question:
        raise HTTPException(status_code=404, detail="Question not found")
    correct = req.choice == question["answer"]
    schedule = await review_db.record_review(user.id, row["analysis_id"], question["id"], correct)
    return {
        "correct": correct, "answer": question["answer"], "explanation": question.get("explanation"),
        "page": question.get("page"), "quote": question.get("quote"),
        "quote_verified": question.get("quote_verified"), **schedule,
    }


# ── Share links ──────────────────────────────────────────────────────────────

async def _own_paper(paper_id: str, user: User) -> dict:
    row = await papers_db.get_paper(paper_id, user.id)
    if not row or not row.get("analysis_id"):
        raise HTTPException(status_code=404, detail="Paper not found")
    return row


@router.get("/api/papers/{paper_id}/practice/share")
async def get_my_share(paper_id: str, user: User = Depends(get_current_user)) -> dict:
    row = await _own_paper(paper_id, user)
    return {"share": await review_db.get_active_share(user.id, row["analysis_id"])}


@router.post("/api/papers/{paper_id}/practice/share")
async def create_share(paper_id: str, req: ShareRequest, user: User = Depends(get_current_user)) -> dict:
    row = await _own_paper(paper_id, user)
    progress = await practice_db.get_progress(user.id, row["analysis_id"])
    if not any(p.get("status") == "passed" for k, p in progress.items() if k != "quiz"):
        raise HTTPException(status_code=409, detail="Pass at least one exercise before sharing.")
    try:
        share = await review_db.create_share(user.id, row["analysis_id"], _clean_name(req.display_name))
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("create_share failed: %s", exc)
        raise HTTPException(status_code=503, detail="Sharing is not available on this server yet.")
    return {"share": share}


@router.delete("/api/papers/{paper_id}/practice/share")
async def revoke_share(paper_id: str, user: User = Depends(get_current_user)) -> dict:
    row = await _own_paper(paper_id, user)
    return {"revoked": await review_db.revoke_share(user.id, row["analysis_id"])}


def build_share_card(share: dict, paper: dict, track: dict, progress: dict[str, dict]) -> dict:
    """The public snapshot. Only fields listed here ever leave the server."""
    exercises = []
    for ex in track.get("exercises", []):
        p = progress.get(ex["id"]) or {}
        passed = p.get("status") == "passed"
        exercises.append({
            "title": ex.get("title"), "component": ex.get("component"), "difficulty": ex.get("difficulty"),
            "passed": passed,
            "tests": f"{p.get('best_passed', 0)}/{p['total']}" if p.get("total") else None,
            "solution_viewed": bool(p.get("solution_viewed")),
            "used_hints": int(p.get("hints_used") or 0) > 0,
            "passed_at": p.get("first_passed_at") if passed else None,
        })
    passed = [e for e in exercises if e["passed"]]
    quiz = progress.get("quiz")
    authors = paper.get("authors_json") or []
    if isinstance(authors, list):
        authors = [a if isinstance(a, str) else (a or {}).get("name", "") for a in authors]
    passed_dates = sorted(e["passed_at"] for e in passed if e["passed_at"])
    return {
        "display_name": share["display_name"],
        "paper": {
            "title": paper.get("title"),
            "authors": [a for a in authors if a][:3],
            "more_authors": max(0, len([a for a in authors if a]) - 3),
            "arxiv_id": paper.get("arxiv_id"),
        },
        "track_title": track.get("track", {}).get("title") or track.get("title"),
        "skills": (track.get("track", {}) or {}).get("skills", [])[:6],
        "exercises": exercises,
        "passed": len(passed),
        "total": len(exercises),
        "independent": sum(1 for e in passed if not e["solution_viewed"]),
        "quiz": {"best": quiz.get("best_passed", 0), "total": quiz.get("total", 0)} if quiz else None,
        "last_passed_at": passed_dates[-1] if passed_dates else None,
        "shared_at": share.get("created_at"),
    }


@router.get("/api/share/{token}")
async def public_share(token: str) -> dict:
    if not _TOKEN.match(token):
        raise HTTPException(status_code=404, detail="Not found")
    share = await review_db.get_share(token)
    if not share:
        raise HTTPException(status_code=404, detail="Not found")
    track = await practice_db.get_track(share["analysis_id"])
    if not track or track.get("status") != "ready":
        raise HTTPException(status_code=404, detail="Not found")
    paper = next(
        (p for p in await papers_db.list_user_papers(share["user_id"]) if p.get("analysis_id") == share["analysis_id"]),
        None,
    )
    if not paper:  # the learner removed the paper: the link stops working
        raise HTTPException(status_code=404, detail="Not found")
    progress = await practice_db.get_progress(share["user_id"], share["analysis_id"])
    return build_share_card(share, paper, track, progress)
