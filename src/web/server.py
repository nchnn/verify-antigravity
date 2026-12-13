import asyncio
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from config.settings import get_settings
from web.routes_accounts import router as accounts_router
from web.routes_audit import router as audit_router
from web.routes_profiles import router as profiles_router
from web.routes_runs import router as runs_router
from web.routes_settings import router as settings_router
from web.routes_tokens import router as tokens_router
from web.routes_ws import router as ws_router
from web.run_manager import get_run_manager

logger = logging.getLogger("AntigravityAuditor")
STATIC_DIR = Path(__file__).resolve().parent / "static"


def create_app() -> FastAPI:
    @asynccontextmanager
    async def lifespan(_: FastAPI):
        get_run_manager().set_event_loop(asyncio.get_running_loop())
        yield

    app = FastAPI(
        title="verifyAntigravity Control Panel",
        version="1.0.0",
        lifespan=lifespan,
    )

    settings = get_settings()
    allowed_origins = [
        f"http://127.0.0.1:{settings.web_port}",
        f"http://localhost:{settings.web_port}",
        "http://127.0.0.1:8000",
        "http://localhost:8000",
        "http://127.0.0.1:5173",
        "http://localhost:5173",
    ]

    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type"],
    )

    @app.middleware("http")
    async def security_headers(request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        return response

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(_, exc: Exception):
        logger.exception("Unhandled API error: %s", exc)
        return JSONResponse(status_code=500, content={"detail": "Internal server error"})

    app.include_router(runs_router)
    app.include_router(accounts_router)
    app.include_router(tokens_router)
    app.include_router(audit_router)
    app.include_router(profiles_router)
    app.include_router(settings_router)
    app.include_router(ws_router)

    if STATIC_DIR.exists():
        app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

        @app.get("/")
        def serve_index():
            return FileResponse(STATIC_DIR / "index.html")

    return app
