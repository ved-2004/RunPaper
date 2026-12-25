"""
api/routers/internal.py

POST /internal/maintenance: called by Cloud Scheduler every few minutes.

Cloud Run gives the container CPU only while it handles a request, so the
in-process APScheduler jobs (mark stale analyses failed, refund failed paper
cards, delete expired uploads) do not run on time by themselves. This
endpoint runs them on a fixed schedule.

Authentication: Cloud Scheduler sends a Google-signed OIDC ID token for a
service account. We verify the signature against Google's public keys, the
issuer, the audience (this endpoint's URL) and the service account email.
No shared secret is needed. The endpoint is disabled (404) unless
SCHEDULER_SERVICE_ACCOUNT is set.
"""
from __future__ import annotations

import logging
import os
import time

import jwt
from fastapi import APIRouter, HTTPException, Request

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/internal", tags=["internal"])

_GOOGLE_CERTS = "https://www.googleapis.com/oauth2/v3/certs"
_GOOGLE_ISSUERS = ("https://accounts.google.com", "accounts.google.com")
_jwk_client: jwt.PyJWKClient | None = None

# Upload cleanup deletes files; once an hour is plenty.
_UPLOAD_CLEANUP_INTERVAL_S = 3600
_last_upload_cleanup = 0.0


def _jwks() -> jwt.PyJWKClient:
    global _jwk_client
    if _jwk_client is None:
        _jwk_client = jwt.PyJWKClient(_GOOGLE_CERTS, cache_keys=True)
    return _jwk_client


def verify_scheduler_token(token: str, audience: str, service_account: str) -> dict:
    """Return the claims of a valid Google OIDC token for service_account, else raise."""
    key = _jwks().get_signing_key_from_jwt(token).key
    claims = jwt.decode(
        token, key, algorithms=["RS256"], audience=audience,
        options={"require": ["exp", "iat", "iss", "aud", "email"]},
    )
    if claims.get("iss") not in _GOOGLE_ISSUERS:
        raise jwt.InvalidIssuerError("unexpected issuer")
    if claims.get("email") != service_account or not claims.get("email_verified"):
        raise jwt.InvalidTokenError("unexpected service account")
    return claims


@router.post("/maintenance", include_in_schema=False)
async def maintenance(request: Request) -> dict:
    service_account = os.getenv("SCHEDULER_SERVICE_ACCOUNT", "").strip()
    backend_url = os.getenv("BACKEND_URL", "").rstrip("/")
    if not (service_account and backend_url):
        raise HTTPException(status_code=404, detail="Not Found")

    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Not authenticated")
    try:
        verify_scheduler_token(auth[7:], f"{backend_url}/internal/maintenance", service_account)
    except Exception as exc:
        logger.warning("Rejected maintenance call: %s", exc)
        raise HTTPException(status_code=401, detail="Not authenticated")

    from api.routers.papers import cleanup_failed_paper_entries, mark_stale_papers_failed
    from api.routers.uploads import cleanup_expired

    global _last_upload_cleanup
    result = {"stale_marked": await mark_stale_papers_failed()}
    result["failed_cleaned"] = await cleanup_failed_paper_entries()
    if time.monotonic() - _last_upload_cleanup >= _UPLOAD_CLEANUP_INTERVAL_S:
        _last_upload_cleanup = time.monotonic()
        await cleanup_expired()
        result["uploads_checked"] = True
    logger.info("Scheduled maintenance: %s", result)
    return result
