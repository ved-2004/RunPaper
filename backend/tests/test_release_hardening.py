from __future__ import annotations

import asyncio

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from api.main import app
from api.models.user import User
from api.rate_limiter import _route_key, client_ip_from_forwarded
from api.routers.auth import _frontend_callback_url, get_current_user
from api.routers.chat import ChatMessage, ChatRequest, ExplainRequest
from api.services import llm_service, papers_db


def _test_user() -> User:
    return User(
        id="00000000-0000-0000-0000-000000000001",
        google_id="google-a",
        email="a@example.com",
        name="User A",
    )


def test_oauth_callback_uses_fragment_not_query_string() -> None:
    url = _frontend_callback_url("token/with spaces")
    assert "?token=" not in url
    assert "#token=token%2Fwith%20spaces" in url


def test_forwarded_ip_uses_load_balancer_appended_client_hop() -> None:
    assert client_ip_from_forwarded("spoofed, 203.0.113.8, 10.0.0.1", "fallback") == "203.0.113.8"
    assert client_ip_from_forwarded("203.0.113.8", "fallback") == "203.0.113.8"
    assert client_ip_from_forwarded("", "fallback") == "fallback"


def test_costly_routes_have_dedicated_rate_limits() -> None:
    assert _route_key("/api/papers/arxiv-import", "POST") == ("analysis", 5, 3600)
    assert _route_key("/api/papers/ABC/rerun", "POST") == ("analysis", 5, 3600)
    assert _route_key("/api/papers/ABC/explain", "POST") == ("llm_interaction", 20, 60)


def test_chat_and_explain_payloads_are_bounded() -> None:
    with pytest.raises(ValidationError):
        ChatRequest(message="hello", history=[ChatMessage(role="user", content="x")] * 21)
    with pytest.raises(ValidationError):
        ChatRequest(message="x" * 4001)
    with pytest.raises(ValidationError):
        ExplainRequest(item_type="unknown", item_label="x", item_content="x")


def test_upload_rejects_non_pdf_content_before_database_work() -> None:
    app.dependency_overrides[get_current_user] = _test_user
    try:
        with TestClient(app) as client:
            response = client.post(
                "/api/papers/upload-and-analyze",
                files={"file": ("paper.pdf", b"this is not a pdf", "application/pdf")},
            )
        assert response.status_code == 400
        assert response.json()["detail"] == "File content is not a valid PDF"
    finally:
        app.dependency_overrides.clear()


def test_upload_claiming_an_arxiv_id_is_keyed_by_content_hash_only(monkeypatch) -> None:
    """Audit F-01: a PDF that prints 'arXiv:XXXX' must not claim that paper's shared cache."""
    import fitz
    from api.routers import papers as papers_router

    document = fitz.open()
    page = document.new_page()
    page.insert_text((72, 72), "Spoofed paper\narXiv:2106.09685v2 [cs.CL]")
    content = document.tobytes()
    document.close()

    calls: list[dict] = []

    async def fake_get_or_create(**kwargs):
        calls.append(kwargs)
        return {"analysis_id": "00000000-0000-0000-0000-0000000000aa", "status": "complete"}, False

    async def fake_attach(user_id, analysis_id):
        return {"insufficient_credits": False, "paper_id": "PAPERX", "link_created": False}

    monkeypatch.setattr(papers_router.papers_db, "get_or_create_analysis", fake_get_or_create)
    monkeypatch.setattr(papers_router, "_attach_user_to_analysis", fake_attach)
    app.dependency_overrides[get_current_user] = _test_user
    try:
        with TestClient(app) as client:
            response = client.post(
                "/api/papers/upload-and-analyze",
                files={"file": ("paper.pdf", content, "application/pdf")},
            )
        assert response.status_code == 200
        assert calls[0]["arxiv_id"] is None
        assert calls[0]["content_hash"] == papers_db.compute_content_hash(content)
    finally:
        app.dependency_overrides.clear()


class _Response:
    def __init__(self, data):
        self.data = data


class _RpcCall:
    def __init__(self, data):
        self._data = data

    def execute(self):
        return _Response(self._data)


class _FakeSupabase:
    def __init__(self, responses: dict[str, object]):
        self.responses = responses
        self.calls: list[tuple[str, dict]] = []

    def rpc(self, name: str, params: dict):
        self.calls.append((name, params))
        return _RpcCall(self.responses[name])


def test_paper_submission_uses_atomic_database_rpcs(monkeypatch) -> None:
    fake = _FakeSupabase(
        {
            "get_or_create_paper_analysis": [
                {
                    "result_analysis_id": "00000000-0000-0000-0000-000000000010",
                    "result_status": "complete",
                    "result_code_scaffold": {"model_py": "x", "train_py": "x", "config_yaml": "x", "requirements_txt": "x", "test_smoke_py": "x"},
                    "result_flowchart": {"nodes": [{"id": "x"}]},
                    "result_created": False,
                }
            ],
            "link_paper_and_consume_credit": [
                {
                    "result_paper_id": "PAPER123",
                    "result_link_created": True,
                    "result_insufficient_credits": False,
                }
            ],
        }
    )
    monkeypatch.setattr(papers_db, "_client", lambda: fake)

    analysis, created = asyncio.run(
        papers_db.get_or_create_analysis(
            "00000000-0000-0000-0000-000000000099",
            content_hash="abc",
        )
    )
    link = asyncio.run(
        papers_db.link_paper_and_consume_credit(
            "PROPOSED",
            analysis["analysis_id"],
            "00000000-0000-0000-0000-000000000001",
        )
    )

    assert created is False
    assert analysis["is_reusable"] is True
    assert link == {
        "paper_id": "PAPER123",
        "link_created": True,
        "insufficient_credits": False,
    }
    assert [name for name, _ in fake.calls] == [
        "get_or_create_paper_analysis",
        "link_paper_and_consume_credit",
    ]


def test_rerun_claim_and_failed_cleanup_use_scalar_rpcs(monkeypatch) -> None:
    fake = _FakeSupabase(
        {
            "claim_analysis_rerun": True,
            "cleanup_failed_paper_entries": 3,
        }
    )
    monkeypatch.setattr(papers_db, "_client", lambda: fake)

    claimed = asyncio.run(
        papers_db.reset_analysis_for_rerun("00000000-0000-0000-0000-000000000010")
    )
    cleaned = asyncio.run(papers_db.cleanup_failed_user_papers(10))

    assert claimed is True
    assert cleaned == 3


def test_rejected_llm_trigger_marks_analysis_failed(monkeypatch) -> None:
    updates: list[tuple[str, str]] = []

    async def fake_fail_if_processing(analysis_id, error_message):
        updates.append((analysis_id, error_message))
        return True

    monkeypatch.setattr(papers_db, "fail_analysis_if_processing", fake_fail_if_processing)
    asyncio.run(llm_service._mark_trigger_failed("analysis-1"))

    assert updates == [(
        "analysis-1",
        "Analysis service is temporarily unavailable. Please rerun the paper.",
    )]


def test_transport_failure_does_not_downgrade_complete_in_memory(monkeypatch) -> None:
    monkeypatch.setattr(papers_db, "_client", lambda: None)
    papers_db._analyses["analysis-complete"] = {"status": "complete"}

    changed = asyncio.run(
        papers_db.fail_analysis_if_processing("analysis-complete", "transport failed")
    )

    assert changed is False
    assert papers_db._analyses["analysis-complete"]["status"] == "complete"
    papers_db._analyses.pop("analysis-complete", None)


def test_llm_pipeline_result_logs_failure(caplog) -> None:
    class _Response:
        @staticmethod
        def json():
            return {"accepted": True, "completed": False}

    with caplog.at_level("WARNING"):
        llm_service._log_pipeline_result(_Response(), "analysis-1")

    assert "LLM pipeline finished with failure analysis_id=analysis-1" in caplog.text


def test_v1_cached_analysis_is_not_reusable_but_still_public_complete() -> None:
    v1 = {
        "analysis_id": "a",
        "status": "complete",
        "code_scaffold_json": {"model_py": "x", "train_py": "x", "config_yaml": "x", "requirements_txt": "x"},
        "flowchart_json": {"nodes": [{"id": "n"}]},
    }
    assert papers_db._analysis_lookup_result(v1)["is_reusable"] is False
    assert papers_db._public_status(v1) == "complete"
    v2 = {**v1, "code_scaffold_json": {**v1["code_scaffold_json"], "test_smoke_py": "assert True"}}
    assert papers_db._analysis_lookup_result(v2)["is_reusable"] is True


# ── Shared (cross-instance) rate limit ───────────────────────────────────────

class _FakeRpc:
    def __init__(self, result=None, exc=None):
        self.result, self.exc, self.calls = result, exc, []

    def rpc(self, name, params):
        self.calls.append((name, params))
        return self

    def execute(self):
        if self.exc:
            raise self.exc
        return type("R", (), {"data": self.result})()


def test_shared_limit_checks_expensive_routes_in_postgres(monkeypatch) -> None:
    from api import rate_limiter

    fake = _FakeRpc(result=0)
    monkeypatch.setattr(papers_db, "_client", lambda: fake)
    assert rate_limiter.check_shared("user:u1", "/api/papers/P1/chat", "POST") is None
    assert fake.calls == [("rate_limit_hit", {
        "p_identity": "user:u1", "p_bucket": "llm_interaction", "p_max": 20, "p_window_seconds": 60,
    })]

    fake.result = 42
    assert rate_limiter.check_shared("user:u1", "/api/papers/P1/rerun", "POST") == 42
    assert fake.calls[-1][1]["p_bucket"] == "analysis"


def test_shared_limit_skips_cheap_routes_and_fails_open(monkeypatch) -> None:
    from api import rate_limiter

    fake = _FakeRpc(result=0)
    monkeypatch.setattr(papers_db, "_client", lambda: fake)
    assert rate_limiter.check_shared("user:u1", "/api/papers", "GET") is None
    assert fake.calls == []

    monkeypatch.setattr(papers_db, "_client", lambda: _FakeRpc(exc=RuntimeError("db down")))
    assert rate_limiter.check_shared("user:u1", "/api/papers/P1/chat", "POST") is None


def test_middleware_returns_429_when_shared_limit_is_hit(monkeypatch) -> None:
    import api.main as main_module

    monkeypatch.setattr(main_module, "_rl_check_shared", lambda *a: 17)
    r = TestClient(app).post("/api/feedback", json={})
    assert r.status_code == 429 and r.headers["Retry-After"] == "17"


# ── Request-driven maintenance (refunds failed papers on Cloud Run) ──────────

def test_paper_endpoints_run_maintenance_at_most_once_per_interval(monkeypatch) -> None:
    from api.routers import papers as papers_router

    calls: list[str] = []

    async def fake_stale(*a, **k):
        calls.append("stale")
        return 0

    async def fake_cleanup(*a, **k):
        calls.append("cleanup")
        return 0

    monkeypatch.setattr(papers_router, "mark_stale_papers_failed", fake_stale)
    monkeypatch.setattr(papers_router, "cleanup_failed_paper_entries", fake_cleanup)
    monkeypatch.setattr(papers_router, "_last_maintenance", 0.0)
    monkeypatch.setattr(papers_router.time, "monotonic", lambda: 1000.0)
    assert asyncio.run(papers_router.run_maintenance_if_due()) is True
    assert asyncio.run(papers_router.run_maintenance_if_due()) is False
    assert calls == ["stale", "cleanup"]

    monkeypatch.setattr(papers_router.time, "monotonic", lambda: 1000.0 + papers_router._MAINTENANCE_INTERVAL_S + 1)
    assert asyncio.run(papers_router.run_maintenance_if_due()) is True
    assert calls == ["stale", "cleanup", "stale", "cleanup"]


def test_maintenance_errors_do_not_fail_the_request(monkeypatch) -> None:
    from api.routers import papers as papers_router

    async def boom(*a, **k):
        raise RuntimeError("db down")

    monkeypatch.setattr(papers_router, "mark_stale_papers_failed", boom)
    monkeypatch.setattr(papers_router, "_last_maintenance", 0.0)
    monkeypatch.setattr(papers_router.time, "monotonic", lambda: 5000.0)
    assert asyncio.run(papers_router.run_maintenance_if_due()) is True


# ── /auth/me shows the current balance, not the sign-in snapshot ─────────────

def test_auth_me_returns_fresh_credits_from_database(monkeypatch) -> None:
    from api.models import user as user_module
    from api.routers.auth import _create_jwt
    from api.services import users_db

    row = {"id": "11111111-1111-1111-1111-111111111111", "google_id": "g-fresh", "email": "f@example.test",
           "name": "F", "credits": 5}
    user_module._cache(user_module._row_to_user(row))           # cached at sign-in with 5
    monkeypatch.setattr(users_db, "get_user_by_id", lambda uid: {**row, "credits": 4})  # charged since
    token = _create_jwt(row["id"])
    r = TestClient(app).get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200 and r.json()["credits"] == 4
    assert user_module._by_id[row["id"]].credits == 4             # cache updated too
