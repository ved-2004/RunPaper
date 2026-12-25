"""POST /internal/maintenance: only a Google OIDC token for the scheduler account runs the jobs."""
from __future__ import annotations

import time
from types import SimpleNamespace

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

from api.main import app
from api.routers import internal

SA = "scheduler@example.iam.gserviceaccount.com"
BACKEND = "https://backend.example.test"
AUD = f"{BACKEND}/internal/maintenance"
_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


def _token(**overrides) -> str:
    now = int(time.time())
    claims = {"iss": "https://accounts.google.com", "aud": AUD, "email": SA, "email_verified": True,
              "iat": now, "exp": now + 300, **overrides}
    return jwt.encode(claims, _KEY, algorithm="RS256")


@pytest.fixture
def ran(monkeypatch) -> list[str]:
    calls: list[str] = []
    from api.routers import papers, uploads

    async def stale(*a, **k):
        calls.append("stale"); return 0

    async def failed(*a, **k):
        calls.append("failed"); return 1

    async def uploads_cleanup(*a, **k):
        calls.append("uploads")

    monkeypatch.setattr(papers, "mark_stale_papers_failed", stale)
    monkeypatch.setattr(papers, "cleanup_failed_paper_entries", failed)
    monkeypatch.setattr(uploads, "cleanup_expired", uploads_cleanup)
    monkeypatch.setattr(internal, "_jwks", lambda: SimpleNamespace(
        get_signing_key_from_jwt=lambda t: SimpleNamespace(key=_KEY.public_key())))
    monkeypatch.setattr(internal, "_last_upload_cleanup", 0.0)
    monkeypatch.setenv("SCHEDULER_SERVICE_ACCOUNT", SA)
    monkeypatch.setenv("BACKEND_URL", BACKEND)
    return calls


def _post(token: str | None):
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    return TestClient(app).post("/internal/maintenance", headers=headers)


def test_valid_scheduler_token_runs_all_jobs(ran) -> None:
    r = _post(_token())
    assert r.status_code == 200 and r.json()["failed_cleaned"] == 1
    assert ran == ["stale", "failed", "uploads"]
    assert _post(_token()).status_code == 200          # uploads only once per hour
    assert ran == ["stale", "failed", "uploads", "stale", "failed"]


@pytest.mark.parametrize("bad", [
    {"email": "someone-else@example.iam.gserviceaccount.com"},
    {"aud": "https://backend.example.test/other"},
    {"iss": "https://evil.example"},
    {"email_verified": False},
    {"exp": int(time.time()) - 10},
])
def test_rejects_wrong_or_expired_tokens(ran, bad) -> None:
    assert _post(_token(**bad)).status_code == 401
    assert ran == []


def test_rejects_missing_token_and_other_signers(ran) -> None:
    assert _post(None).status_code == 401
    other = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    forged = jwt.encode({"iss": "https://accounts.google.com", "aud": AUD, "email": SA, "email_verified": True,
                         "iat": int(time.time()), "exp": int(time.time()) + 300}, other, algorithm="RS256")
    assert _post(forged).status_code == 401
    assert _post(jwt.encode({"aud": AUD, "email": SA}, "x", algorithm="HS256")).status_code == 401
    assert ran == []


def test_disabled_without_configuration(ran, monkeypatch) -> None:
    monkeypatch.delenv("SCHEDULER_SERVICE_ACCOUNT")
    assert _post(_token()).status_code == 404
    assert ran == []
