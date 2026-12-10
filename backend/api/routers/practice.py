"""
routers/practice.py — "implement the paper yourself"

GET  /api/papers/{paper_id}/practice                     track + this user's progress
POST /api/papers/{paper_id}/practice                     start building the track (once per paper)
POST /api/papers/{paper_id}/practice/{ex}/run            grade code in the sandbox (no LLM)
POST /api/papers/{paper_id}/practice/{ex}/hint           AI tutor hint on the current failure
POST /api/papers/{paper_id}/practice/{ex}/solution       reveal the reference (recorded)
POST /api/papers/{paper_id}/practice/quiz                grade the understanding quiz
GET  /api/papers/{paper_id}/practice/export              portfolio repo (.zip)
GET  /api/practice/me                                    streak, activity, papers in progress

Daily review and share links live in routers/review.py.

What the browser never receives before it is earned: reference solutions
(until the exercise passes or the learner chooses to reveal it), test code
(test descriptions are shown instead) and quiz answers (until submitted).
"""
from __future__ import annotations

import io
import json
import logging
import re
import zipfile
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from api.models.user import User
from api.routers.auth import get_current_user
from api.services import llm_service, papers_db, practice_db, review_db

logger = logging.getLogger(__name__)

router = APIRouter(tags=["practice"])

_MAX_AI_HINTS_PER_EXERCISE = 8
_EX_ID = r"^[A-Za-z0-9_-]{1,20}$"


class RunRequest(BaseModel):
    code: str = Field(min_length=1, max_length=60_000)


class QuizRequest(BaseModel):
    answers: dict[str, int] = Field(max_length=20)


# ── Helpers ──────────────────────────────────────────────────────────────────

_TEST_DEF = re.compile(r'^def (test_\w+)\s*\([^)]*\)\s*(?:->[^:]+)?:\s*\n\s+(?:"""|\'\'\')(.*?)(?:"""|\'\'\')', re.M | re.S)


def test_descriptions(tests_py: str) -> list[dict]:
    """The requirement each test checks, without the test code."""
    out = []
    for name, doc in _TEST_DEF.findall(tests_py or ""):
        out.append({"name": name, "description": doc.strip().splitlines()[0] if doc.strip() else name})
    return out


def _unlocked(progress: Optional[dict]) -> bool:
    return bool(progress and (progress.get("status") == "passed" or progress.get("solution_viewed")))


def public_exercise(ex: dict, progress: Optional[dict]) -> dict:
    unlocked = _unlocked(progress)
    passed = bool(progress and progress.get("status") == "passed")
    return {
        "id": ex["id"],
        "title": ex.get("title"),
        "component": ex.get("component"),
        "concept": ex.get("concept"),
        "difficulty": ex.get("difficulty"),
        "est_minutes": ex.get("est_minutes"),
        "brief_md": ex.get("brief_md"),
        "equation_latex": ex.get("equation_latex"),
        "evidence": ex.get("evidence", []),
        "starter_py": ex.get("starter_py"),
        "tests": test_descriptions(ex.get("tests_py", "")),
        "hints": ex.get("hints", []),
        "pitfalls": ex.get("pitfalls", []),
        "takeaway": ex.get("takeaway") if passed else None,
        "solution_py": ex.get("solution_py") if unlocked else None,
        "tests_py": ex.get("tests_py") if unlocked else None,
        "verification": ex.get("verification"),
        "progress": _public_progress(progress),
    }


def _public_progress(p: Optional[dict]) -> dict:
    p = p or {}
    return {
        "status": p.get("status") or "not_started",
        "attempts": p.get("attempts", 0),
        "best_passed": p.get("best_passed", 0),
        "total": p.get("total", 0),
        "hints_used": p.get("hints_used", 0),
        "solution_viewed": bool(p.get("solution_viewed")),
        "code": p.get("code"),
        "first_passed_at": p.get("first_passed_at"),
    }


def public_quiz(quiz: list[dict]) -> list[dict]:
    return [{"id": q["id"], "question": q["question"], "options": q["options"]} for q in quiz]


async def _load(paper_id: str, user: User) -> tuple[dict, Optional[dict]]:
    row = await papers_db.get_paper(paper_id, user.id)
    if not row:
        raise HTTPException(status_code=404, detail="Paper not found")
    track = await practice_db.get_track(row["analysis_id"]) if row.get("analysis_id") else None
    return row, track


def _ready_track(track: Optional[dict]) -> dict:
    if not track or track.get("status") != "ready":
        raise HTTPException(status_code=409, detail="Practice track is not ready")
    return track


def _exercise(track: dict, exercise_id: str) -> dict:
    for ex in track.get("exercises", []):
        if ex.get("id") == exercise_id:
            return ex
    raise HTTPException(status_code=404, detail="Exercise not found")


def _can_build(row: dict) -> Optional[str]:
    if row.get("status") != "complete":
        return "The paper analysis is not complete yet."
    scaffold = row.get("code_scaffold_json") or {}
    if not scaffold.get("model_py"):
        return "This paper has no generated code to build exercises from."
    return None


def _slug(text: str, limit: int = 40) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")[:limit] or "paper"


# ── Track ────────────────────────────────────────────────────────────────────

@router.get("/api/papers/{paper_id}/practice")
async def get_practice(paper_id: str, user: User = Depends(get_current_user)) -> dict:
    row, track = await _load(paper_id, user)
    if not track:
        reason = _can_build(row)
        return {"status": "not_started", "can_build": reason is None, "reason": reason}
    if track.get("status") != "ready":
        return {"status": track.get("status"), "can_build": track.get("status") == "failed",
                "reason": track.get("error"), "started_at": track.get("started_at")}
    progress = await practice_db.get_progress(user.id, row["analysis_id"])
    exercises = [public_exercise(ex, progress.get(ex["id"])) for ex in track.get("exercises", [])]
    quiz_progress = progress.get("quiz")
    return {
        "status": "ready",
        "track": track.get("track", {}),
        "exercises": exercises,
        "quiz": public_quiz(track.get("quiz", [])),
        "quiz_progress": _public_progress(quiz_progress) if quiz_progress else None,
        "verification": {
            k: (track.get("verification") or {}).get(k) for k in ("published", "repairs_used", "evidence")
        },
        "summary": {
            "passed": sum(1 for e in exercises if e["progress"]["status"] == "passed"),
            "total": len(exercises),
            "minutes": sum(e.get("est_minutes") or 0 for e in exercises),
        },
    }


async def _build_track(analysis_id: str, extraction: dict, code_scaffold: dict) -> None:
    result = await llm_service.practice_build(analysis_id, extraction, code_scaffold)
    now = datetime.now(timezone.utc).isoformat()
    if result.get("status") != "ready":
        dropped = (result.get("verification") or {}).get("dropped") or []
        await practice_db.save_track(analysis_id, {
            "status": "failed",
            "error": "We could not build exercises that pass our checks for this paper. You can try again.",
            "detail": {"dropped": dropped[:6], "error": result.get("error")},
            "failed_at": now,
        })
        return
    result["generated_at"] = now
    await practice_db.save_track(analysis_id, result)
    logger.info(
        "Practice track saved analysis_id=%s exercises=%d cost=%s",
        analysis_id, len(result.get("exercises", [])), (result.get("usage") or {}).get("est_cost_usd"),
    )


@router.post("/api/papers/{paper_id}/practice", status_code=202)
async def start_practice(
    paper_id: str, background_tasks: BackgroundTasks, user: User = Depends(get_current_user),
) -> dict:
    row, track = await _load(paper_id, user)
    if track and track.get("status") == "ready":
        return {"status": "ready"}
    reason = _can_build(row)
    if reason:
        raise HTTPException(status_code=409, detail=reason)
    try:
        claimed = await practice_db.claim_generation(row["analysis_id"])
    except practice_db.PracticeUnavailable:
        raise HTTPException(status_code=503, detail="Practice is not available on this server yet.")
    if not claimed:
        return {"status": "generating"}
    background_tasks.add_task(
        _build_track, row["analysis_id"], row.get("extraction_json") or {}, row.get("code_scaffold_json") or {},
    )
    return {"status": "generating"}


# ── Exercises ────────────────────────────────────────────────────────────────

@router.post("/api/papers/{paper_id}/practice/{exercise_id}/run")
async def run_exercise(
    paper_id: str, exercise_id: str, req: RunRequest, user: User = Depends(get_current_user),
) -> dict:
    if not re.match(_EX_ID, exercise_id):
        raise HTTPException(status_code=404, detail="Exercise not found")
    row, track = await _load(paper_id, user)
    ex = _exercise(_ready_track(track), exercise_id)
    result = await llm_service.practice_run(req.code, ex["tests_py"])
    response: dict = {"result": result}
    if result.get("status") in ("passed", "failed", "error"):
        progress = await practice_db.record_run(
            user.id, row["analysis_id"], exercise_id,
            int(result.get("passed") or 0), int(result.get("total") or 0), req.code,
        )
        response["progress"] = progress
        if progress.get("status") == "passed":
            response["takeaway"] = ex.get("takeaway")
            response["solution_py"] = ex.get("solution_py")
            response["tests_py"] = ex.get("tests_py")
    return response


@router.post("/api/papers/{paper_id}/practice/{exercise_id}/hint")
async def hint(
    paper_id: str, exercise_id: str, req: RunRequest, user: User = Depends(get_current_user),
) -> dict:
    if not re.match(_EX_ID, exercise_id):
        raise HTTPException(status_code=404, detail="Exercise not found")
    row, track = await _load(paper_id, user)
    ex = _exercise(_ready_track(track), exercise_id)
    progress = (await practice_db.get_progress(user.id, row["analysis_id"])).get(exercise_id) or {}
    if progress.get("hints_used", 0) >= _MAX_AI_HINTS_PER_EXERCISE:
        raise HTTPException(status_code=429, detail="You have used all AI hints for this exercise.")
    # Grade the current code server-side so the tutor sees real failures.
    result = await llm_service.practice_run(req.code, ex["tests_py"])
    if result.get("status") == "passed":
        return {"feedback": "Your code already passes every test. Run it to record your progress.", "hints_used": progress.get("hints_used", 0)}
    tutor = await llm_service.practice_tutor(ex, req.code, result)
    await practice_db.mark(user.id, row["analysis_id"], exercise_id, hint=True)
    return {"feedback": tutor.get("feedback", ""), "hints_used": progress.get("hints_used", 0) + 1}


@router.post("/api/papers/{paper_id}/practice/{exercise_id}/solution")
async def reveal_solution(paper_id: str, exercise_id: str, user: User = Depends(get_current_user)) -> dict:
    if not re.match(_EX_ID, exercise_id):
        raise HTTPException(status_code=404, detail="Exercise not found")
    row, track = await _load(paper_id, user)
    ex = _exercise(_ready_track(track), exercise_id)
    await practice_db.mark(user.id, row["analysis_id"], exercise_id, solution=True)
    return {"solution_py": ex.get("solution_py"), "tests_py": ex.get("tests_py"), "takeaway": ex.get("takeaway")}


@router.post("/api/papers/{paper_id}/practice/quiz")
async def grade_quiz(paper_id: str, req: QuizRequest, user: User = Depends(get_current_user)) -> dict:
    row, track = await _load(paper_id, user)
    quiz = _ready_track(track).get("quiz", [])
    graded = []
    for q in quiz:
        chosen = req.answers.get(q["id"])
        graded.append({
            "id": q["id"], "chosen": chosen, "answer": q["answer"], "correct": chosen == q["answer"],
            "explanation": q.get("explanation"), "page": q.get("page"), "quote": q.get("quote"),
            "quote_verified": q.get("quote_verified"),
        })
    correct = sum(1 for g in graded if g["correct"])
    await practice_db.save_quiz(user.id, row["analysis_id"], correct, len(graded))
    # Every question joins the daily review deck: missed ones come back tomorrow.
    await review_db.seed_from_quiz(
        user.id, row["analysis_id"], [(g["id"], g["correct"]) for g in graded if g["chosen"] is not None],
    )
    return {"correct": correct, "total": len(graded), "results": graded}


# ── Portfolio export ─────────────────────────────────────────────────────────

_RUN_TESTS = '''"""Run every exercise's tests: python run_tests.py"""
import importlib, pathlib, sys, traceback

ROOT = pathlib.Path(__file__).parent / "exercises"
total_ok = 0
dirs = sorted(p for p in ROOT.iterdir() if p.is_dir())
for d in dirs:
    sys.path.insert(0, str(d))
    for mod in ("impl", "tests"):
        sys.modules.pop(mod, None)
    try:
        tests = importlib.import_module("tests")
        names = [n for n in dir(tests) if n.startswith("test_")]
        passed = 0
        for n in names:
            try:
                getattr(tests, n)()
                passed += 1
            except Exception as exc:
                print(f"  {d.name}: {n} FAILED: {type(exc).__name__}: {exc}")
        ok = passed == len(names)
        total_ok += ok
        print(f"{'PASS' if ok else 'FAIL'}  {d.name}  {passed}/{len(names)} tests")
    except Exception:
        print(f"ERROR {d.name}")
        traceback.print_exc(limit=1)
    sys.path.pop(0)
print(f"\\n{total_ok}/{len(dirs)} exercises pass")
sys.exit(0 if total_ok == len(dirs) else 1)
'''


def build_portfolio_zip(row: dict, track: dict, progress: dict[str, dict]) -> tuple[str, bytes]:
    title = row.get("title") or "paper"
    slug = _slug(title)
    root = f"implementing-{slug}"
    ex_list = track.get("exercises", [])
    passed = [e for e in ex_list if (progress.get(e["id"]) or {}).get("status") == "passed"]

    lines = [
        f"# Implementing *{title}* from scratch",
        "",
        f"My own PyTorch implementation of the key parts of **{title}**"
        + (f" ({', '.join((row.get('authors_json') or [])[:3])}{' et al.' if len(row.get('authors_json') or []) > 3 else ''})" if row.get("authors_json") else "")
        + ", written exercise by exercise and checked by tests that encode the paper's own rules.",
        "",
        f"**Progress:** {len(passed)}/{len(ex_list)} exercises pass their tests.",
        "",
        "| # | Component | What it checks | Status | Notes |",
        "|---|---|---|---|---|",
    ]
    for i, ex in enumerate(ex_list, 1):
        p = progress.get(ex["id"]) or {}
        status = "✅ passes" if p.get("status") == "passed" else ("🟡 in progress" if p.get("attempts") else "⬜ not started")
        notes = []
        if p.get("solution_viewed"):
            notes.append("viewed reference solution")
        if p.get("hints_used"):
            notes.append(f"{p['hints_used']} AI hint(s)")
        checks = "; ".join(t["description"] for t in test_descriptions(ex.get("tests_py", ""))[:3])
        lines.append(f"| {i} | {ex.get('title')} | {checks} | {status} | {', '.join(notes)} |")
    lines += ["", "## Run the tests", "", "```bash", "pip install -r requirements.txt", "python run_tests.py", "```", ""]
    learned = [e for e in passed if e.get("takeaway")]
    if learned:
        lines += ["## What I learned", ""]
        lines += [f"- **{e.get('title')}:** {e['takeaway']}" for e in learned]
        lines.append("")
    lines += [
        "## Grounded in the paper",
        "",
        "Each exercise cites the passage it implements (page and exact quote) in its `TASK.md`.",
        "",
        "---",
        "Exercises generated and verified with [RunPaper](https://runpaper.app): every test was run against a reference solution before it was published.",
        "",
    ]

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(f"{root}/README.md", "\n".join(lines))
        zf.writestr(f"{root}/requirements.txt", "torch\nnumpy\neinops\n")
        zf.writestr(f"{root}/run_tests.py", _RUN_TESTS)
        for i, ex in enumerate(ex_list, 1):
            p = progress.get(ex["id"]) or {}
            d = f"{root}/exercises/{i:02d}_{_slug(ex.get('title') or ex['id'], 30)}"
            zf.writestr(f"{d}/impl.py", p.get("code") or ex.get("starter_py") or "")
            zf.writestr(f"{d}/tests.py", ex.get("tests_py") or "")
            task = [f"# {ex.get('title')}", "", ex.get("brief_md") or ""]
            if ex.get("equation_latex"):
                task += ["", "$$", ex["equation_latex"], "$$"]
            for ev in ex.get("evidence", []):
                task += ["", f"> {ev.get('quote')}  ", f"> (paper, page {ev.get('page')})"]
            zf.writestr(f"{d}/TASK.md", "\n".join(task) + "\n")
    return root, buf.getvalue()


@router.get("/api/papers/{paper_id}/practice/export")
async def export_portfolio(paper_id: str, user: User = Depends(get_current_user)):
    row, track = await _load(paper_id, user)
    track = _ready_track(track)
    progress = await practice_db.get_progress(user.id, row["analysis_id"])
    root, data = build_portfolio_zip(row, track, progress)
    return StreamingResponse(
        io.BytesIO(data),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{root}.zip"'},
    )


# ── Dashboard ────────────────────────────────────────────────────────────────

@router.get("/api/practice/me")
async def my_practice(user: User = Depends(get_current_user)) -> dict:
    days = await practice_db.activity_days(user.id)
    active = {datetime.fromisoformat(str(d["day"])).date() for d in days if d.get("runs") or d.get("reviews")}
    today = datetime.now(timezone.utc).date()
    rows = await practice_db.all_progress(user.id)
    papers = {p["analysis_id"]: p for p in await papers_db.list_user_papers(user.id) if p.get("analysis_id")}

    by_paper: dict[str, dict] = {}
    for r in rows:
        if r.get("exercise_id") == "quiz" or r.get("analysis_id") not in papers:
            continue
        entry = by_paper.setdefault(r["analysis_id"], {"passed": 0, "attempted": 0, "updated_at": r.get("updated_at")})
        entry["attempted"] += 1
        entry["passed"] += 1 if r.get("status") == "passed" else 0
        entry["updated_at"] = max(str(entry["updated_at"] or ""), str(r.get("updated_at") or ""))
    in_progress = []
    for analysis_id, entry in sorted(by_paper.items(), key=lambda kv: kv[1]["updated_at"], reverse=True):
        paper = papers[analysis_id]
        track = await practice_db.get_track(analysis_id)
        total = len((track or {}).get("exercises", [])) or entry["attempted"]
        in_progress.append({
            "paper_id": paper["paper_id"], "title": paper.get("title"),
            "passed": entry["passed"], "total": total, "updated_at": entry["updated_at"],
        })
    return {
        "today": today.isoformat(),
        "streak": practice_db.streak_from_days(active, today),
        "active_today": today in active,
        "exercises_passed": sum(1 for r in rows if r.get("status") == "passed" and r.get("exercise_id") != "quiz"),
        "runs": sum(int(d.get("runs") or 0) for d in days),
        "activity": [
            {"day": str(d["day"]), "runs": d.get("runs", 0), "passes": d.get("passes", 0), "reviews": d.get("reviews", 0)}
            for d in days
        ],
        "papers": in_progress[:20],
    }
