"""Practice API: what the browser may see, grading flow, claims, export, streaks."""
from __future__ import annotations

import io
import zipfile
from datetime import date

import pytest
from fastapi.testclient import TestClient

from api.main import app
from api.models.user import User
from api.rate_limiter import _route_key
from api.routers import practice as practice_router
from api.routers.auth import get_current_user
from api.services import llm_service, papers_db, practice_db

USER = User(id="00000000-0000-0000-0000-0000000000aa", google_id="g", email="u@example.com", name="U")
OTHER = User(id="00000000-0000-0000-0000-0000000000bb", google_id="h", email="o@example.com", name="O")
ANALYSIS = "11111111-1111-1111-1111-111111111111"

TESTS_PY = '''from impl import scale

def test_doubles():
    """scale(x) multiplies by 2"""
    assert scale(3) == 6

def test_zero():
    """scale(0) is 0"""
    assert scale(0) == 0
'''
TRACK = {
    "status": "ready",
    "track": {"title": "Implement scaling"},
    "exercises": [{
        "id": "e1", "title": "Write scale", "difficulty": "warmup", "est_minutes": 5,
        "brief_md": "Double it.", "evidence": [{"page": 2, "quote": "we double the input"}],
        "starter_py": "def scale(x):\n    raise NotImplementedError\n",
        "solution_py": "def scale(x):\n    return 2 * x\n",
        "tests_py": TESTS_PY, "hints": ["h1"], "takeaway": "Doubling is linear.",
    }],
    "quiz": [{"id": "q1", "question": "Why?", "options": ["a", "b"], "answer": 1,
              "explanation": "because", "page": 2, "quote": "we double the input"}],
}


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setattr(papers_db, "_client", lambda: None)
    for store in (practice_db._tracks, practice_db._progress, practice_db._activity):
        store.clear()
    papers_db._analyses[ANALYSIS] = {
        "analysis_id": ANALYSIS, "status": "complete", "title": "Scaling Is All You Need",
        "authors_json": ["A. Author"], "code_scaffold_json": {"model_py": "x", "train_py": "x", "config_yaml": "x", "requirements_txt": "x", "test_smoke_py": "x"},
        "flowchart_json": {"nodes": [{"id": "n"}]}, "extraction_json": {"title": "Scaling"},
    }
    papers_db._user_papers["PAPER1"] = {"paper_id": "PAPER1", "user_id": USER.id, "analysis_id": ANALYSIS, "added_at": "2026-12-01"}
    app.dependency_overrides[get_current_user] = lambda: USER
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()
    papers_db._analyses.pop(ANALYSIS, None)
    papers_db._user_papers.pop("PAPER1", None)


def _ready():
    practice_db._tracks[ANALYSIS] = TRACK


def test_track_hides_solution_tests_and_quiz_answers_until_earned(client):
    _ready()
    body = client.get("/api/papers/PAPER1/practice").json()
    ex = body["exercises"][0]
    assert body["status"] == "ready"
    assert ex["solution_py"] is None and ex["tests_py"] is None and ex["takeaway"] is None
    assert ex["tests"] == [
        {"name": "test_doubles", "description": "scale(x) multiplies by 2"},
        {"name": "test_zero", "description": "scale(0) is 0"},
    ]
    assert "answer" not in body["quiz"][0] and "explanation" not in body["quiz"][0]


def test_other_users_cannot_read_a_track(client):
    _ready()
    app.dependency_overrides[get_current_user] = lambda: OTHER
    assert client.get("/api/papers/PAPER1/practice").status_code == 404


def test_start_claims_generation_once(client, monkeypatch):
    calls = []

    async def fake_build(analysis_id, extraction, scaffold):
        calls.append(analysis_id)
        return {**TRACK, "usage": {"est_cost_usd": 0.1}}

    monkeypatch.setattr(llm_service, "practice_build", fake_build)
    # Hold the claim: a second request while "generating" must not start another build.
    assert asyncio_run(practice_db.claim_generation(ANALYSIS)) is True
    assert client.post("/api/papers/PAPER1/practice").json() == {"status": "generating"}
    assert calls == []
    practice_db._tracks.pop(ANALYSIS)
    assert client.post("/api/papers/PAPER1/practice").json() == {"status": "generating"}
    assert calls == [ANALYSIS]  # background task ran after the response
    assert client.get("/api/papers/PAPER1/practice").json()["status"] == "ready"


def test_failed_build_is_reported_and_can_be_retried(client, monkeypatch):
    async def fake_build(*a):
        return {"status": "failed", "verification": {"dropped": [{"id": "e1", "reason": "x"}]}}

    monkeypatch.setattr(llm_service, "practice_build", fake_build)
    client.post("/api/papers/PAPER1/practice")
    body = client.get("/api/papers/PAPER1/practice").json()
    assert body["status"] == "failed" and body["can_build"] is True
    assert asyncio_run(practice_db.claim_generation(ANALYSIS)) is True


def test_missing_practice_storage_is_a_clear_503_not_a_silent_generating(client, monkeypatch):
    async def broken_claim(analysis_id):
        raise practice_db.PracticeUnavailable("function claim_practice_generation does not exist")

    monkeypatch.setattr(practice_db, "claim_generation", broken_claim)
    r = client.post("/api/papers/PAPER1/practice")
    assert r.status_code == 503 and "not available" in r.json()["detail"]


def test_cannot_build_before_analysis_is_complete(client):
    papers_db._analyses[ANALYSIS]["status"] = "processing"
    assert client.post("/api/papers/PAPER1/practice").status_code == 409


def test_run_records_progress_and_unlocks_solution_on_pass(client, monkeypatch):
    _ready()
    seen = {}

    async def fake_run(code, tests_py):
        seen["tests"] = tests_py
        ok = "2 * x" in code
        return {"status": "passed" if ok else "failed", "passed": 2 if ok else 1, "total": 2, "results": []}

    monkeypatch.setattr(llm_service, "practice_run", fake_run)
    first = client.post("/api/papers/PAPER1/practice/e1/run", json={"code": "def scale(x):\n    return x + x - x\n"}).json()
    assert first["progress"]["status"] == "started" and "solution_py" not in first
    assert seen["tests"] == TESTS_PY  # tests come from the server, not the browser

    second = client.post("/api/papers/PAPER1/practice/e1/run", json={"code": "def scale(x):\n    return 2 * x\n"}).json()
    assert second["progress"] == {"status": "passed", "attempts": 2, "best": 2, "first_pass": True}
    assert second["takeaway"] == "Doubling is linear." and second["solution_py"]

    ex = client.get("/api/papers/PAPER1/practice").json()["exercises"][0]
    assert ex["progress"]["status"] == "passed" and ex["solution_py"] and ex["takeaway"]
    assert client.get("/api/practice/me").json()["exercises_passed"] == 1


def test_grader_outage_does_not_count_as_an_attempt(client, monkeypatch):
    _ready()

    async def down(code, tests_py):
        return {"status": "unavailable", "passed": 0, "total": 0, "results": []}

    monkeypatch.setattr(llm_service, "practice_run", down)
    body = client.post("/api/papers/PAPER1/practice/e1/run", json={"code": "x = 1"}).json()
    assert "progress" not in body
    assert practice_db._progress == {}


def test_revealing_the_solution_is_recorded(client):
    _ready()
    body = client.post("/api/papers/PAPER1/practice/e1/solution").json()
    assert "2 * x" in body["solution_py"]
    ex = client.get("/api/papers/PAPER1/practice").json()["exercises"][0]
    assert ex["progress"]["solution_viewed"] is True and ex["progress"]["status"] == "not_started" or ex["progress"]["status"] == "started"


def test_hint_regrades_server_side_and_counts(client, monkeypatch):
    _ready()

    async def fake_run(code, tests_py):
        return {"status": "failed", "passed": 0, "total": 2, "results": [{"name": "test_doubles", "status": "failed"}]}

    async def fake_tutor(ex, code, result):
        assert ex["solution_py"] and result["passed"] == 0
        return {"feedback": "Check the factor."}

    monkeypatch.setattr(llm_service, "practice_run", fake_run)
    monkeypatch.setattr(llm_service, "practice_tutor", fake_tutor)
    body = client.post("/api/papers/PAPER1/practice/e1/hint", json={"code": "def scale(x): return x"}).json()
    assert body == {"feedback": "Check the factor.", "hints_used": 1}


def test_quiz_is_graded_server_side(client):
    _ready()
    body = client.post("/api/papers/PAPER1/practice/quiz", json={"answers": {"q1": 0}}).json()
    assert body["correct"] == 0 and body["results"][0]["answer"] == 1 and body["results"][0]["explanation"]


def test_unknown_exercise_and_bad_ids_are_404(client):
    _ready()
    assert client.post("/api/papers/PAPER1/practice/e9/run", json={"code": "x"}).status_code == 404
    assert client.post("/api/papers/PAPER1/practice/..%2Fx/run", json={"code": "x"}).status_code == 404


def test_portfolio_export_is_honest(client):
    _ready()
    practice_db._progress[(USER.id, ANALYSIS, "e1")] = {
        **practice_db._blank(USER.id, ANALYSIS, "e1"), "status": "passed", "attempts": 3,
        "code": "def scale(x):\n    return x * 2\n", "solution_viewed": True, "hints_used": 2,
    }
    resp = client.get("/api/papers/PAPER1/practice/export")
    assert resp.status_code == 200
    zf = zipfile.ZipFile(io.BytesIO(resp.content))
    names = zf.namelist()
    root = "implementing-scaling-is-all-you-need"
    assert f"{root}/README.md" in names and f"{root}/run_tests.py" in names
    readme = zf.read(f"{root}/README.md").decode()
    assert "1/1 exercises pass" in readme
    assert "viewed reference solution" in readme and "2 AI hint(s)" in readme
    impl = [n for n in names if n.endswith("impl.py")][0]
    assert zf.read(impl).decode() == "def scale(x):\n    return x * 2\n"
    task = [n for n in names if n.endswith("TASK.md")][0]
    assert "we double the input" in zf.read(task).decode()


def test_streak_counts_consecutive_days_ending_today_or_yesterday():
    today = date(2026, 12, 9)
    days = {date(2026, 12, 9), date(2026, 12, 8), date(2026, 12, 7), date(2026, 12, 5)}
    assert practice_db.streak_from_days(days, today) == 3
    assert practice_db.streak_from_days(days - {today}, today) == 2
    assert practice_db.streak_from_days({date(2026, 12, 1)}, today) == 0


def test_practice_routes_have_rate_limits():
    assert _route_key("/api/papers/ABC/practice", "POST") == ("practice_build", 5, 3600)
    assert _route_key("/api/papers/ABC/practice/e1/run", "POST") == ("practice_run", 20, 60)
    assert _route_key("/api/papers/ABC/practice/e1/hint", "POST") == ("llm_interaction", 20, 60)


def asyncio_run(coro):
    import asyncio
    return asyncio.run(coro)
