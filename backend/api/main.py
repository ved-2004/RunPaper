"""
backend/api/main.py

RunPaper FastAPI application.

Endpoints:
  GET  /api/health       — Health check
  POST /api/papers/upload-and-analyze — Upload PDF, start analysis pipeline
  GET  /api/papers       — List user's papers
  GET  /api/papers/{id}  — Get paper results
  GET  /auth/google      — Google OAuth2 sign-in
  ...
"""

from __future__ import annotations
import asyncio
import logging
import os
import time
from contextlib import asynccontextmanager

from dotenv import load_dotenv
load_dotenv()

from api.config import validate_runtime_config

validate_runtime_config()

# ── Sentry (error monitoring) ─────────────────────────────────────────────────
# Gracefully disabled when SENTRY_DSN is not set.
import os as _os
_SENTRY_DSN = _os.environ.get("SENTRY_DSN", "")
if _SENTRY_DSN:
    try:
        import sentry_sdk
        from sentry_sdk.integrations.fastapi import FastApiIntegration
        from sentry_sdk.integrations.starlette import StarletteIntegration
        sentry_sdk.init(
            dsn=_SENTRY_DSN,
            integrations=[StarletteIntegration(), FastApiIntegration()],
            traces_sample_rate=0.2,   # 20% of requests for performance tracing
            send_default_pii=False,
            environment=_os.environ.get("ENVIRONMENT", "development"),
        )
        print("Sentry initialized")
    except ImportError:
        print("sentry-sdk not installed — skipping Sentry init")
# ─────────────────────────────────────────────────────────────────────────────

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from api.monitoring import request_id_var, generate_request_id, setup_logging

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(name)s %(levelname)s %(message)s",
)
logger = logging.getLogger(__name__)

setup_logging()


@asynccontextmanager
async def _lifespan(app: FastAPI):
    """Start the daily cleanup scheduler on startup; stop it on shutdown."""
    try:
        from apscheduler.schedulers.asyncio import AsyncIOScheduler
        from api.routers.uploads import cleanup_expired
        from api.routers.papers import cleanup_failed_paper_entries, mark_stale_papers_failed

        scheduler = AsyncIOScheduler()
        scheduler.add_job(cleanup_expired, "interval", hours=24, id="cleanup_expired_uploads")
        # Check every 5 minutes for papers stuck in processing > 15 min
        scheduler.add_job(mark_stale_papers_failed, "interval", minutes=5, id="mark_stale_papers")
        scheduler.add_job(cleanup_failed_paper_entries, "interval", minutes=5, id="cleanup_failed_papers")
        scheduler.start()
        logger.info("APScheduler started — stale-paper check every 5 min, upload cleanup every 24 h.")
        yield
        scheduler.shutdown(wait=False)
    except ImportError:
        logger.warning("apscheduler not installed — skipping scheduled cleanup.")
        yield


app = FastAPI(
    title="RunPaper API",
    description="Upload a research paper, get runnable Python code.",
    version="1.0.0",
    lifespan=_lifespan,
    docs_url=None if os.getenv("ENVIRONMENT", "development") == "production" else "/docs",
    redoc_url=None if os.getenv("ENVIRONMENT", "development") == "production" else "/redoc",
    openapi_url=None if os.getenv("ENVIRONMENT", "development") == "production" else "/openapi.json",
)

# Auth — Google OAuth2 + JWT
from api.routers import auth as auth_router
app.include_router(auth_router.router)

# Uploads — cloud storage metadata + TTL management
from api.routers import uploads as uploads_router
app.include_router(uploads_router.router)

# Papers — PDF upload, analysis pipeline, results
from api.routers import papers as papers_router
app.include_router(papers_router.router)

# Chat — live Q&A over paper context
from api.routers import chat as chat_router
app.include_router(chat_router.router)

# Practice — implement the paper yourself, graded in the sandbox
from api.routers import practice as practice_router
from api.routers import review as review_router
app.include_router(practice_router.router)
app.include_router(review_router.router)

# Feedback — user feedback + more-credits requests
from api.routers import feedback as feedback_router
app.include_router(feedback_router.router)

# Internal — scheduled maintenance called by Cloud Scheduler (OIDC-verified)
from api.routers import internal as internal_router
app.include_router(internal_router.router)

_CORS_ORIGINS = [
    # Local dev
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:3100",
    "http://127.0.0.1:3100",
    "http://localhost:5173",
    "http://localhost:4173",
    # Production — custom domain and Cloud Run URL
    "https://runpaper.app",
    "https://www.runpaper.app",
    "https://runpaper-352633166774.us-central1.run.app",
    # Additional origin from FRONTEND_URL env var (overrides / extends above)
    *(
        [os.environ["FRONTEND_URL"].rstrip("/")]
        if os.environ.get("FRONTEND_URL")
        else []
    ),
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ─── Rate Limiting ────────────────────────────────────────────────────────────
# Per-route sliding-window limits (see api/rate_limiter.py for thresholds):
#   upload  → 5 / hour  | chat → 20 / min  | general → 60 / min

from api.rate_limiter import check as _rl_check, check_shared as _rl_check_shared, client_ip_from_forwarded
from api.routers.auth import _verify_jwt


@app.middleware("http")
async def rate_limit_middleware(request: Request, call_next):
    if request.url.path in ("/api/health", "/"):
        return await call_next(request)

    client_ip = client_ip_from_forwarded(
        request.headers.get("X-Forwarded-For", ""),
        request.client.host if request.client else "unknown",
    )
    identifier = f"ip:{client_ip}"
    authorization = request.headers.get("Authorization", "")
    if authorization.startswith("Bearer "):
        try:
            identifier = f"user:{_verify_jwt(authorization[7:])}"
        except Exception:
            pass

    retry_after = _rl_check(identifier, request.url.path, request.method)
    if retry_after is None:
        # Expensive routes are also limited across all instances (Postgres).
        retry_after = await asyncio.to_thread(
            _rl_check_shared, identifier, request.url.path, request.method,
        )
    if retry_after is not None:
        logger.warning("Rate limit hit: identity=%s path=%s", identifier, request.url.path)
        return JSONResponse(
            status_code=429,
            content={"detail": "Too many requests. Please slow down."},
            headers={"Retry-After": str(retry_after)},
        )

    return await call_next(request)


# ─── Monitoring Middleware ─────────────────────────────────────────────────────

@app.middleware("http")
async def monitoring_middleware(request: Request, call_next):
    rid = generate_request_id()
    request_id_var.set(rid)

    start = time.time()
    response = await call_next(request)
    duration_ms = round((time.time() - start) * 1000, 2)

    response.headers["X-Request-ID"] = rid
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    if os.getenv("ENVIRONMENT", "development") == "production":
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"

    logger.info(
        "method=%s path=%s status=%s duration_ms=%s",
        request.method,
        request.url.path,
        response.status_code,
        duration_ms,
    )
    return response


# ─── Health Check ─────────────────────────────────────────────────────────────

@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "version": "1.0.0",
        "app": "RunPaper",
    }
