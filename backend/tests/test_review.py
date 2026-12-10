"""Daily review (spaced repetition) and public share cards."""
from __future__ import annotations

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from api.main import app
from api.routers.auth import get_current_user
from api.services import papers_db, practice_db, review_db
from tests.test_practice import ANALYSIS, OTHER, TRACK, USER

TODAY = date(2026, 12, 10)


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setattr(papers_db, "_client", lambda: None)
    monkeypatch.setattr(review_db, "today_utc", lambda: TODAY)
    for store in (practice_db._tracks, practice_db._progress, practice_db._activity, review_db._reviews, review_db._shares):
        store.clear()
    papers_db._analyses[ANALYSIS] = {
        "analysis_id": ANALYSIS, "status": "complete", "title": "Scaling Is All You Need",
        "authors_json": ["A. Author", "B. Author", "C. Author", "D. Author"], "arxiv_id": "2401.00001",
    }
    papers_db._user_papers["PAPER1"] = {"paper_id": "PAPER1", "user_id": USER.id, "analysis_id": ANALYSIS, "added_at": "2026-12-01"}
    practice_db._tracks[ANALYSIS] = {
        **TRACK,
        "quiz": TRACK["quiz"] + [{"id": "q2", "question": "How?", "options": ["x", "y", "z"], "answer": 0,
                                  "explanation": "so", "page": 3, "quote": "q"}],
    }
    app.dependency_overrides[get_current_user] = lambda: USER
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()
    papers_db._analyses.pop(ANALYSIS, None)
    papers_db._user_papers.pop("PAPER1", None)


# ── Scheduler ────────────────────────────────────────────────────────────────

def test_leitner_schedule_moves_up_on_correct_and_resets_on_miss():
    assert review_db.next_schedule(0, True, TODAY) == (1, TODAY + timedelta(days=2))
    assert review_db.next_schedule(4, True, TODAY) == (5, TODAY + timedelta(days=30))
    assert review_db.next_schedule(5, True, TODAY) == (5, TODAY + timedelta(days=30))  # capped
    assert review_db.next_schedule(3, False, TODAY) == (0, TODAY + timedelta(days=1))
    assert review_db.seed_schedule(False, TODAY) == (0, TODAY + timedelta(days=1))
    assert review_db.seed_schedule(True, TODAY) == (1, TODAY + timedelta(days=2))


# ── Review flow ──────────────────────────────────────────────────────────────

def test_quiz_seeds_the_deck_and_missed_questions_come_back_tomorrow(client, monkeypatch):
    # q1 answer is 1, q2 answer is 0: get q1 wrong, q2 right.
    client.post("/api/papers/PAPER1/practice/quiz", json={"answers": {"q1": 0, "q2": 0}})
    body = client.get("/api/practice/review").json()
    assert body["deck_size"] == 2 and body["items"] == []          # nothing due today
    assert body["next_due_on"] == (TODAY + timedelta(days=1)).isoformat()

    monkeypatch.setattr(review_db, "today_utc", lambda: TODAY + timedelta(days=1))
    items = client.get("/api/practice/review").json()["items"]
    assert [i["question_id"] for i in items] == ["q1"]
    assert "answer" not in items[0] and items[0]["paper_id"] == "PAPER1"


def test_answering_a_due_card_reschedules_it_and_counts_for_the_streak(client, monkeypatch):
    client.post("/api/papers/PAPER1/practice/quiz", json={"answers": {"q1": 0}})
    tomorrow = TODAY + timedelta(days=1)
    monkeypatch.setattr(review_db, "today_utc", lambda: tomorrow)
    r = client.post("/api/practice/review", json={"paper_id": "PAPER1", "question_id": "q1", "choice": 1}).json()
    assert r["correct"] is True and r["answer"] == 1 and r["counted"] is True
    assert r["box"] == 1 and r["due_on"] == (tomorrow + timedelta(days=2)).isoformat()
    assert practice_db._activity[(USER.id, tomorrow.isoformat())]["reviews"] == 1

    # Answering again the same day is graded but does not move the card.
    again = client.post("/api/practice/review", json={"paper_id": "PAPER1", "question_id": "q1", "choice": 1}).json()
    assert again["counted"] is False and again["box"] == 1

    # A day with only reviews keeps the streak.
    monkeypatch.setattr(practice_db, "_now", lambda: __import__("datetime").datetime(2026, 12, 11, 12))
    from api.routers import practice as practice_router
    monkeypatch.setattr(practice_router, "datetime", _FixedDatetime)
    me = client.get("/api/practice/me").json()
    assert me["streak"] == 1 and me["active_today"] is True


class _FixedDatetime(__import__("datetime").datetime):
    @classmethod
    def now(cls, tz=None):
        return cls(2026, 12, 11, 12, tzinfo=tz)


def test_review_rejects_other_users_papers_and_unknown_questions(client):
    app.dependency_overrides[get_current_user] = lambda: OTHER
    assert client.post("/api/practice/review", json={"paper_id": "PAPER1", "question_id": "q1", "choice": 0}).status_code == 404
    app.dependency_overrides[get_current_user] = lambda: USER
    assert client.post("/api/practice/review", json={"paper_id": "PAPER1", "question_id": "nope", "choice": 0}).status_code == 404


# ── Share cards ──────────────────────────────────────────────────────────────

def _pass_exercise():
    practice_db._progress[(USER.id, ANALYSIS, "e1")] = {
        **practice_db._blank(USER.id, ANALYSIS, "e1"), "status": "passed", "best_passed": 2, "total": 2,
        "attempts": 3, "hints_used": 1, "code": "SECRET_LEARNER_CODE", "first_passed_at": "2026-12-09T10:00:00+00:00",
    }


def test_cannot_share_before_passing_an_exercise(client):
    r = client.post("/api/papers/PAPER1/practice/share", json={"display_name": "Ved"})
    assert r.status_code == 409


def test_share_card_shows_only_chosen_public_fields(client):
    _pass_exercise()
    share = client.post("/api/papers/PAPER1/practice/share", json={"display_name": "  Ved  C. "}).json()["share"]
    token = share["token"]
    app.dependency_overrides.clear()                      # the public page has no user
    card = client.get(f"/api/share/{token}").json()
    assert card["display_name"] == "Ved C."
    assert card["passed"] == 1 and card["total"] == 1 and card["independent"] == 1
    assert card["exercises"][0]["used_hints"] is True and card["exercises"][0]["tests"] == "2/2"
    assert card["paper"]["authors"] == ["A. Author", "B. Author", "C. Author"] and card["paper"]["more_authors"] == 1
    flat = str(card)
    for private in ("SECRET_LEARNER_CODE", USER.email, USER.id, "solution_py", "tests_py"):
        assert private not in flat


def test_sharing_again_keeps_the_link_and_revoking_kills_it(client):
    _pass_exercise()
    first = client.post("/api/papers/PAPER1/practice/share", json={"display_name": "A"}).json()["share"]["token"]
    second = client.post("/api/papers/PAPER1/practice/share", json={"display_name": "B"}).json()["share"]["token"]
    assert first == second
    assert client.get("/api/papers/PAPER1/practice/share").json()["share"]["display_name"] == "B"
    assert client.delete("/api/papers/PAPER1/practice/share").json() == {"revoked": True}
    assert client.get(f"/api/share/{first}").status_code == 404
    assert client.get("/api/papers/PAPER1/practice/share").json()["share"] is None


def test_share_rejects_markup_names_bad_tokens_and_removed_papers(client):
    _pass_exercise()
    assert client.post("/api/papers/PAPER1/practice/share", json={"display_name": "<script>"}).status_code == 422
    assert client.get("/api/share/short").status_code == 404
    assert client.get("/api/share/" + "x" * 20).status_code == 404
    token = client.post("/api/papers/PAPER1/practice/share", json={"display_name": "V"}).json()["share"]["token"]
    papers_db._user_papers["PAPER1"]["deleted_at"] = "2026-12-10"
    assert client.get(f"/api/share/{token}").status_code == 404


def test_other_users_cannot_share_or_see_my_link(client):
    _pass_exercise()
    client.post("/api/papers/PAPER1/practice/share", json={"display_name": "V"})
    app.dependency_overrides[get_current_user] = lambda: OTHER
    assert client.get("/api/papers/PAPER1/practice/share").status_code == 404
    assert client.post("/api/papers/PAPER1/practice/share", json={"display_name": "X"}).status_code == 404
    assert client.delete("/api/papers/PAPER1/practice/share").status_code == 404
