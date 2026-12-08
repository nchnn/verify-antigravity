import os
import re
import json
import socket
import shutil
import asyncio
import logging
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import unquote

from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from auth.db_sync import NineRouterDbSync
from auth.profile_extractor import ProfileCookieExtractor
from auth.token_extractor import TokenExtractor
from config.settings import get_settings, reload_settings, update_env_file
from core.account_processor import force_kill_chrome, profile_exists
from core.browser import BrowserManager
from loaders.account_loader import AccountLoader, normalize_email
from web.run_manager import get_run_manager
from web.schemas import (
    AccountBulkDeleteRequest,
    AccountBulkRequest,
    AccountCreateRequest,
    AccountUpdateRequest,
    ProfileBulkDeleteRequest,
    RunStartRequest,
    SettingsUpdateRequest,
)

logger = logging.getLogger("AntigravityAuditor")
STATIC_DIR = Path(__file__).resolve().parent / "static"


def _mask_secret(value: str) -> str:
    if not value:
        return ""
    if len(value) <= 6:
        return "*" * len(value)
    return value[:3] + "*" * (len(value) - 6) + value[-3:]


def _mask_token_preview(token: str) -> str:
    if not token:
        return ""
    if len(token) <= 14:
        return "*" * len(token)
    return token[:8] + "..." + token[-4:]


def _read_tokens_json() -> Dict[str, Any]:
    settings = get_settings()
    json_path = settings.base_dir / getattr(settings, "tokens_output_json", "verified_tokens.json")
    if not json_path.exists():
        return {}
    try:
        with open(json_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _is_port_free(host: str, port: int) -> bool:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        sock.settimeout(0.3)
        return sock.connect_ex((host, port)) != 0
    except Exception:
        return True
    finally:
        sock.close()


def _safe_profile_dir(name: str) -> Path:
    decoded = unquote(name).strip()
    if not decoded or decoded in (".", "..") or "/" in decoded or "\\" in decoded or ".." in decoded:
        raise HTTPException(status_code=400, detail="Invalid profile name")
    if not re.match(r"^[a-zA-Z0-9_.-]+$", decoded):
        raise HTTPException(status_code=400, detail="Invalid profile name characters")

    settings = get_settings()
    profiles_root = settings.profiles_dir.resolve()
    target = (profiles_root / decoded).resolve()
    if target.parent != profiles_root:
        raise HTTPException(status_code=400, detail="Invalid profile path")
    if not target.exists() or not target.is_dir():
        raise HTTPException(status_code=404, detail="Profile directory not found")
    return target


def _dir_size_bytes(path: Path) -> int:
    total = 0
    for root, _, files in os.walk(path):
        for fname in files:
            try:
                total += (Path(root) / fname).stat().st_size
            except Exception:
                pass
    return total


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

    @app.get("/api/health")
    def get_health():
        cfg = get_settings()
        db_sync = NineRouterDbSync()
        chrome_ver = None
        try:
            chrome_ver = BrowserManager(headless=True)._detect_chrome_version()
        except Exception:
            chrome_ver = None

        run_mgr = get_run_manager()
        status = run_mgr.get_status()

        active_chrome = 0
        try:
            import psutil
            for proc in psutil.process_iter(["name"]):
                name = (proc.info.get("name") or "").lower()
                if "chrome" in name:
                    active_chrome += 1
        except Exception:
            pass

        accounts_count = 0
        try:
            accounts_count = len(AccountLoader().load_accounts()) if cfg.accounts_file.exists() else 0
        except Exception:
            accounts_count = 0

        tokens_map = _read_tokens_json()
        tokens_count = len(tokens_map)
        connections = db_sync.list_connections() if db_sync.is_available() else []
        local_lower = {k.lower() for k in tokens_map.keys()}
        nr_only_count = sum(
            1 for c in connections if (c.get("email") or "").lower() not in local_lower
        )

        return {
            "status": "ok",
            "chrome_version": chrome_ver,
            "active_chrome_processes": active_chrome,
            "env_exists": (cfg.base_dir / ".env").exists(),
            "ag_client_id_configured": bool(os.environ.get("AG_CLIENT_ID") or cfg.ag_client_id),
            "ag_client_secret_configured": bool(os.environ.get("AG_CLIENT_SECRET") or cfg.ag_client_secret),
            "default_password_configured": bool(cfg.default_account_password),
            "ninerouter_db_available": db_sync.is_available(),
            "ninerouter_db_path": str(db_sync.db_path),
            "ninerouter_synced_count": len(connections),
            "oauth_callback_port_free": _is_port_free("127.0.0.1", 19876),
            "pending_accounts_count": accounts_count,
            "verified_tokens_count": tokens_count,
            "total_tokens_count": tokens_count + nr_only_count,
            "run_state": status["state"],
        }

    @app.get("/api/accounts")
    def list_accounts():
        cfg = get_settings()
        loader = AccountLoader()
        accounts = loader.load_accounts() if cfg.accounts_file.exists() else []
        tokens_map = _read_tokens_json()

        items = []
        for acc in accounts:
            items.append(
                {
                    "email": acc.email,
                    "masked_password": acc.mask_password(),
                    "is_fallback_password": acc.is_fallback_password,
                    "has_password": bool(acc.password),
                    "proxy": acc.proxy,
                    "source_line": acc.source_line,
                    "has_profile": profile_exists(acc.email, cfg),
                    "has_token": acc.email in tokens_map,
                }
            )
        return {"accounts": items, "total": len(items)}

    @app.post("/api/accounts", status_code=201)
    def add_account(body: AccountCreateRequest):
        loader = AccountLoader()
        try:
            acc = loader.add_account(body.email, body.password, body.proxy)
        except ValueError as e:
            msg = str(e)
            code = 409 if "already exists" in msg.lower() else 400
            raise HTTPException(status_code=code, detail=msg)

        cfg = get_settings()
        tokens_map = _read_tokens_json()
        return {
            "account": {
                "email": acc.email,
                "masked_password": acc.mask_password(),
                "is_fallback_password": acc.is_fallback_password,
                "has_password": bool(acc.password),
                "proxy": acc.proxy,
                "source_line": acc.source_line,
                "has_profile": profile_exists(acc.email, cfg),
                "has_token": acc.email in tokens_map,
            }
        }

    @app.post("/api/accounts/bulk")
    def add_accounts_bulk(body: AccountBulkRequest):
        loader = AccountLoader()
        result = loader.add_accounts_bulk(body.raw_text)
        return result

    @app.put("/api/accounts/{email}")
    def update_account(email: str, body: AccountUpdateRequest):
        loader = AccountLoader()
        try:
            acc = loader.update_account(
                old_email=unquote(email),
                new_email=body.email,
                password=body.password,
                proxy=body.proxy,
                use_default_password=body.use_default_password,
            )
        except KeyError as e:
            raise HTTPException(status_code=404, detail=str(e))
        except ValueError as e:
            msg = str(e)
            code = 409 if "already exists" in msg.lower() else 400
            raise HTTPException(status_code=code, detail=msg)

        cfg = get_settings()
        tokens_map = _read_tokens_json()
        return {
            "account": {
                "email": acc.email,
                "masked_password": acc.mask_password(),
                "is_fallback_password": acc.is_fallback_password,
                "has_password": bool(acc.password),
                "proxy": acc.proxy,
                "source_line": acc.source_line,
                "has_profile": profile_exists(acc.email, cfg),
                "has_token": acc.email in tokens_map,
            }
        }

    @app.delete("/api/accounts/{email}")
    def delete_account(email: str):
        loader = AccountLoader()
        removed = loader.remove_account(unquote(email))
        if not removed:
            raise HTTPException(status_code=404, detail="Account not found in queue")
        return {"removed": True, "email": normalize_email(unquote(email)) or unquote(email)}

    @app.post("/api/accounts/bulk-delete")
    def bulk_delete_accounts(body: AccountBulkDeleteRequest):
        loader = AccountLoader()
        removed = []
        not_found = []
        for email in body.emails:
            if loader.remove_account(email):
                removed.append(email)
            else:
                not_found.append(email)
        return {"removed": removed, "not_found": not_found}

    @app.get("/api/runs/status")
    def get_run_status():
        return get_run_manager().get_status()

    @app.post("/api/runs/start")
    def start_run(body: RunStartRequest):
        run_mgr = get_run_manager()
        try:
            snapshot = run_mgr.start_run(
                emails=body.emails,
                headless=body.headless,
                extract_tokens=body.extract_tokens,
                auto_sync_9router=body.auto_sync_9router,
                concurrency=body.concurrency,
                window_mode=body.window_mode,
                keep_awake=body.keep_awake,
                auto_focus_on_challenge=body.auto_focus_on_challenge,
            )
            return snapshot
        except RuntimeError as e:
            raise HTTPException(status_code=409, detail=str(e))
        except (ValueError, FileNotFoundError) as e:
            raise HTTPException(status_code=400, detail=str(e))

    @app.post("/api/runs/stop")
    def stop_run():
        return get_run_manager().stop_run()

    @app.post("/api/runs/workers/{slot_id}/focus")
    def focus_worker(slot_id: str):
        if not re.match(r"^W[1-9][0-9]?$", slot_id):
            raise HTTPException(status_code=400, detail="Invalid worker slot ID")
        ok = get_run_manager().bring_worker_to_front(slot_id)
        if not ok:
            raise HTTPException(status_code=404, detail="Worker window not available")
        return {"ok": True, "slot_id": slot_id}

    @app.post("/api/runs/workers/{slot_id}/hide")
    def hide_worker(slot_id: str):
        if not re.match(r"^W[1-9][0-9]?$", slot_id):
            raise HTTPException(status_code=400, detail="Invalid worker slot ID")
        ok = get_run_manager().send_worker_to_background(slot_id)
        if not ok:
            raise HTTPException(status_code=400, detail="Worker cannot be moved to background")
        return {"ok": True, "slot_id": slot_id}

    @app.post("/api/system/kill-chrome")
    def kill_chrome():
        rm = get_run_manager()
        if rm.get_status().get("state") in ("running", "stopping"):
            rm.stop_run()
        killed = force_kill_chrome(automation_only=True)
        return {"ok": True, "killed": killed}

    @app.get("/api/tokens")
    def list_tokens():
        tokens_map = _read_tokens_json()
        db_sync = NineRouterDbSync()
        db_available = db_sync.is_available()
        conn_list = db_sync.list_connections() if db_available else []
        conn_map = {
            (c.get("email") or "").lower(): c
            for c in conn_list
        }
        nr_tokens_map = db_sync.list_connection_tokens() if db_available else {}

        items = []
        seen_lower = set()
        for email, entry in tokens_map.items():
            seen_lower.add(email.lower())
            at = entry.get("accessToken") or ""
            rt = entry.get("refreshToken") or ""
            cookie_dict = entry.get("cookie_dict") or {}
            cookie_str = entry.get("cookie_header") or entry.get("cookies") or ""
            cookie_count = len(cookie_dict) if isinstance(cookie_dict, dict) and cookie_dict else (
                len([p for p in cookie_str.split(";") if "=" in p]) if cookie_str else 0
            )
            nr = conn_map.get(email.lower())
            items.append(
                {
                    "email": email,
                    "origin": "local",
                    "source": entry.get("source") or "unknown",
                    "has_access_token": bool(at),
                    "access_token_preview": _mask_token_preview(at),
                    "has_refresh_token": bool(rt),
                    "refresh_token_preview": _mask_token_preview(rt),
                    "cookie_count": cookie_count,
                    "has_cookies": bool(cookie_str or cookie_dict),
                    "extracted_at": entry.get("extracted_at") or "",
                    "last_refreshed_at": entry.get("last_refreshed_at") or "",
                    "ninerouter": nr,
                }
            )

        nr_only_count = 0
        for nr in conn_list:
            nr_email = (nr.get("email") or "").strip()
            if not nr_email:
                continue
            nr_key = nr_email.lower()
            if nr_key in seen_lower:
                continue
            seen_lower.add(nr_key)
            nr_only_count += 1
            tok_entry = nr_tokens_map.get(nr_key, {})
            at = tok_entry.get("accessToken") or ""
            rt = tok_entry.get("refreshToken") or ""
            items.append(
                {
                    "email": nr_email,
                    "origin": "9router_only",
                    "source": "9router_sqlite",
                    "has_access_token": bool(at),
                    "access_token_preview": _mask_token_preview(at),
                    "has_refresh_token": bool(rt),
                    "refresh_token_preview": _mask_token_preview(rt),
                    "cookie_count": 0,
                    "has_cookies": False,
                    "extracted_at": "",
                    "last_refreshed_at": nr.get("lastRefreshAt") or nr.get("updatedAt") or "",
                    "ninerouter": nr,
                }
            )

        return {
            "tokens": items,
            "total": len(items),
            "local_count": len(tokens_map),
            "ninerouter_only_count": nr_only_count,
            "ninerouter_available": db_available,
        }

    def _resolve_token_entry(target: str) -> tuple[Optional[Dict[str, Any]], str]:
        tokens_map = _read_tokens_json()
        entry = tokens_map.get(target)
        if entry:
            return entry, "local"
        for k, v in tokens_map.items():
            if k.lower() == target.lower():
                return v, "local"
        nr_entry = NineRouterDbSync().get_connection_tokens(target)
        if nr_entry:
            return nr_entry, "9router_only"
        return None, ""

    @app.get("/api/tokens/{email}/reveal")
    def reveal_token(email: str):
        target = unquote(email)
        entry, _ = _resolve_token_entry(target)
        if not entry:
            raise HTTPException(status_code=404, detail="Token entry not found")
        return {
            "email": target,
            "accessToken": entry.get("accessToken") or "",
            "refreshToken": entry.get("refreshToken") or "",
            "cookie_header": entry.get("cookie_header") or entry.get("cookies") or "",
        }

    @app.post("/api/tokens/{email}/validate")
    def validate_token(email: str):
        target = unquote(email)
        entry, _ = _resolve_token_entry(target)
        if not entry:
            raise HTTPException(status_code=404, detail="Token entry not found")
        at = entry.get("accessToken") or ""
        if not at:
            return {"email": target, "valid": False, "expires_in": None, "detail": "No access token stored"}
        valid, expires_in = TokenExtractor().validate_token(at)
        detail = f"Valid ({expires_in}s remaining)" if valid else "Expired or invalid"
        return {"email": target, "valid": valid, "expires_in": expires_in, "detail": detail}

    def _refresh_single_token(target: str) -> tuple[bool, str]:
        tokens_map = _read_tokens_json()
        extractor = TokenExtractor()
        if target in tokens_map:
            return extractor.validate_and_refresh_stored_token(target)
        for k in tokens_map.keys():
            if k.lower() == target.lower():
                return extractor.validate_and_refresh_stored_token(k)

        db_sync = NineRouterDbSync()
        nr_entry = db_sync.get_connection_tokens(target)
        if not nr_entry:
            return False, f"No entry found for {target}"

        at = nr_entry.get("accessToken") or ""
        rt = nr_entry.get("refreshToken") or ""
        if at and at.startswith("ya29."):
            valid, remaining = extractor.validate_token(at)
            if valid:
                return True, f"Access token still valid (expires in {remaining}s)"
        if not rt:
            return False, "Access token expired and no refresh_token in 9router DB"

        new_at, new_rt = extractor.refresh_access_token(rt)
        if not new_at:
            return False, "Access token expired and refresh failed - re-auth required"
        db_sync.sync_account(
            email=nr_entry.get("email") or target,
            access_token=new_at,
            refresh_token=new_rt or rt,
        )
        return True, f"Refreshed and synced 9router token for {target}"

    @app.post("/api/tokens/{email}/refresh")
    def refresh_token(email: str):
        target = unquote(email)
        ok, detail = _refresh_single_token(target)
        return {"email": target, "ok": ok, "detail": detail}

    @app.post("/api/tokens/health-check")
    def bulk_token_health_check():
        tokens_map = _read_tokens_json()
        db_sync = NineRouterDbSync()
        nr_tokens_map = db_sync.list_connection_tokens() if db_sync.is_available() else {}

        all_emails = list(tokens_map.keys())
        seen_lower = {e.lower() for e in all_emails}
        for key, val in nr_tokens_map.items():
            if key not in seen_lower:
                seen_lower.add(key)
                all_emails.append(val.get("email") or key)

        results = []
        for email in all_emails:
            ok, detail = _refresh_single_token(email)
            results.append({"email": email, "ok": ok, "detail": detail})
        return {"results": results, "total": len(results)}

    @app.post("/api/tokens/{email}/sync-9router")
    def sync_token_to_9router(email: str):
        target = unquote(email)
        entry, _ = _resolve_token_entry(target)
        if not entry:
            raise HTTPException(status_code=404, detail="Token entry not found")
        rt = entry.get("refreshToken") or ""
        at = entry.get("accessToken") or ""
        if not rt:
            raise HTTPException(status_code=400, detail="Account has no refreshToken to sync")
        db_sync = NineRouterDbSync()
        if not db_sync.is_available():
            raise HTTPException(status_code=400, detail=f"9router DB not found at {db_sync.db_path}")
        ok = db_sync.sync_account(email=target, access_token=at, refresh_token=rt)
        if not ok:
            raise HTTPException(status_code=500, detail="Failed to sync account to 9router SQLite")
        return {"ok": True, "email": target}

    @app.get("/api/tokens/export/{fmt}")
    def export_tokens(fmt: str):
        cfg = get_settings()
        if fmt == "json":
            path = cfg.base_dir / getattr(cfg, "tokens_output_json", "verified_tokens.json")
            media = "application/json"
        elif fmt == "txt":
            path = cfg.base_dir / getattr(cfg, "tokens_output_txt", "verified_tokens.txt")
            media = "text/plain"
        else:
            raise HTTPException(status_code=400, detail="Unsupported token export format")
        if not path.exists():
            raise HTTPException(status_code=404, detail=f"{path.name} does not exist yet")
        return FileResponse(path=path, filename=path.name, media_type=media)

    @app.get("/api/audit")
    def get_audit(history_id: Optional[str] = Query(default=None)):
        cfg = get_settings()
        history_dir = getattr(cfg, "audit_history_dir", cfg.base_dir / "audit_history")
        history_items: List[Dict[str, Any]] = []

        if history_dir.exists() and history_dir.is_dir():
            for snap in sorted(history_dir.glob("audit_*.json"), reverse=True)[:50]:
                try:
                    with open(snap, "r", encoding="utf-8") as f:
                        meta = json.load(f)
                    history_items.append(
                        {
                            "id": snap.stem,
                            "generated_at": meta.get("generated_at", ""),
                            "total_accounts": meta.get("total_accounts", len(meta.get("records", []))),
                        }
                    )
                except Exception:
                    pass

        report_data: Dict[str, Any] = {"generated_at": None, "total_accounts": 0, "records": []}
        if history_id:
            if not re.match(r"^audit_[0-9_]+$", history_id):
                raise HTTPException(status_code=400, detail="Invalid history ID")
            snap_path = (history_dir / f"{history_id}.json").resolve()
            if snap_path.parent != history_dir.resolve() or not snap_path.exists():
                raise HTTPException(status_code=404, detail="Audit snapshot not found")
            with open(snap_path, "r", encoding="utf-8") as f:
                report_data = json.load(f)
        elif cfg.audit_report_json.exists():
            try:
                with open(cfg.audit_report_json, "r", encoding="utf-8") as f:
                    report_data = json.load(f)
            except Exception:
                pass

        return {
            "report": report_data,
            "history": history_items,
            "active_history_id": history_id,
        }

    @app.get("/api/audit/export/{fmt}")
    def export_audit(fmt: str):
        cfg = get_settings()
        mapping = {
            "csv": (cfg.audit_report_csv, "text/csv"),
            "json": (cfg.audit_report_json, "application/json"),
            "md": (cfg.audit_report_md, "text/markdown"),
        }
        if fmt not in mapping:
            raise HTTPException(status_code=400, detail="Unsupported audit export format")
        path, media = mapping[fmt]
        if not path.exists():
            raise HTTPException(status_code=404, detail=f"{path.name} does not exist yet")
        return FileResponse(path=path, filename=path.name, media_type=media)

    @app.get("/api/profiles")
    def list_profiles():
        cfg = get_settings()
        profiles_dir = cfg.profiles_dir
        if not profiles_dir.exists():
            return {"profiles": [], "total": 0}

        items = []
        for entry in sorted(profiles_dir.iterdir(), key=lambda p: p.name.lower()):
            if not entry.is_dir():
                continue
            cookies_db = entry / "Default" / "Network" / "Cookies"
            local_state = entry / "Local State"
            try:
                mtime = datetime.fromtimestamp(entry.stat().st_mtime).strftime("%Y-%m-%d %H:%M:%S")
            except Exception:
                mtime = ""
            items.append(
                {
                    "name": entry.name,
                    "size_bytes": _dir_size_bytes(entry),
                    "last_modified": mtime,
                    "has_cookies_db": cookies_db.exists(),
                    "has_local_state": local_state.exists(),
                }
            )
        return {"profiles": items, "total": len(items)}

    @app.post("/api/profiles/{name}/extract-dpapi")
    def extract_profile_dpapi(name: str):
        profile_dir = _safe_profile_dir(name)
        pe = ProfileCookieExtractor(profile_dir)
        cookie_dict = pe.extract_cookies()
        if not cookie_dict:
            return {
                "ok": False,
                "cookie_count": 0,
                "detail": "No decryptable Google session cookies (SAPISID/SID) found in profile",
            }

        email_guess = profile_dir.name
        if "_gmail.com" in email_guess and "@" not in email_guess:
            email_guess = email_guess.replace("_gmail.com", "@gmail.com")

        cookie_header = pe.build_cookie_header(cookie_dict)
        tokens = {
            f"COOKIE_{k}": v
            for k, v in cookie_dict.items()
            if k in TokenExtractor.ALL_GOOGLE_AUTH_COOKIES
        }
        session_info = {
            "email": email_guess,
            "extracted_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "portal_url": "(extracted directly from profile - Chrome bypassed)",
            "cookies": cookie_header,
            "cookie_header": cookie_header,
            "cookie_dict": cookie_dict,
            "tokens": tokens,
            "storage": {},
            "accessToken": "",
            "refreshToken": "",
            "source": "dpapi_profile",
        }
        TokenExtractor().save_session(session_info)
        return {
            "ok": True,
            "email": email_guess,
            "cookie_count": len(cookie_dict),
            "detail": f"Extracted {len(cookie_dict)} cookies via DPAPI",
        }

    @app.delete("/api/profiles/{name}")
    def delete_profile(name: str):
        profile_dir = _safe_profile_dir(name)
        shutil.rmtree(profile_dir)
        return {"deleted": True, "name": profile_dir.name}

    @app.post("/api/profiles/bulk-delete")
    def bulk_delete_profiles(body: ProfileBulkDeleteRequest):
        deleted: List[str] = []
        not_found: List[str] = []
        failed: List[Dict[str, str]] = []
        seen = set()

        for raw_name in body.names:
            name = (raw_name or "").strip()
            if not name or name in seen:
                continue
            seen.add(name)
            try:
                profile_dir = _safe_profile_dir(name)
            except HTTPException as exc:
                if exc.status_code == 404:
                    not_found.append(name)
                else:
                    failed.append({"name": name, "detail": str(exc.detail)})
                continue

            try:
                shutil.rmtree(profile_dir)
                deleted.append(profile_dir.name)
            except Exception as exc:
                failed.append({"name": profile_dir.name, "detail": str(exc)})

        return {"deleted": deleted, "not_found": not_found, "failed": failed}

    @app.get("/api/settings")
    def read_settings():
        cfg = get_settings()
        client_id = os.environ.get("AG_CLIENT_ID", "") or cfg.ag_client_id
        client_secret = os.environ.get("AG_CLIENT_SECRET", "") or cfg.ag_client_secret
        db_sync = NineRouterDbSync()
        return {
            "settings": {
                "default_account_password_configured": bool(cfg.default_account_password),
                "default_account_password_masked": _mask_secret(cfg.default_account_password),
                "ag_client_id_configured": bool(client_id),
                "ag_client_id_masked": _mask_secret(client_id),
                "ag_client_secret_configured": bool(client_secret),
                "ag_client_secret_masked": _mask_secret(client_secret),
                "antigravity_portal_url": cfg.antigravity_portal_url,
                "browser_headless": cfg.browser_headless,
                "browser_window_mode": cfg.browser_window_mode,
                "max_concurrent_workers": cfg.max_concurrent_workers,
                "keep_awake_during_run": cfg.keep_awake_during_run,
                "auto_focus_on_challenge": cfg.auto_focus_on_challenge,
                "worker_stagger_seconds": cfg.worker_stagger_seconds,
                "persistent_profiles": cfg.persistent_profiles,
                "extract_tokens": cfg.extract_tokens,
                "chrome_version_main": cfg.chrome_version_main,
                "page_timeout_seconds": cfg.page_timeout_seconds,
                "action_delay_seconds": cfg.action_delay_seconds,
                "chrome_launch_timeout_seconds": cfg.chrome_launch_timeout_seconds,
                "max_retries_per_account": cfg.max_retries_per_account,
                "challenge_timeout_seconds": cfg.challenge_timeout_seconds,
                "phone_validation_timeout_seconds": cfg.phone_validation_timeout_seconds,
                "auto_register_9router": cfg.auto_register_9router,
                "nine_router_db_path": str(cfg.nine_router_db_path),
                "ninerouter_db_available": db_sync.is_available(),
            }
        }

    @app.put("/api/settings")
    def write_settings(body: SettingsUpdateRequest):
        updates: Dict[str, str] = {}
        if body.default_account_password is not None and body.default_account_password != "":
            updates["DEFAULT_ACCOUNT_PASSWORD"] = body.default_account_password
        if body.ag_client_id is not None and body.ag_client_id != "":
            updates["AG_CLIENT_ID"] = body.ag_client_id
        if body.ag_client_secret is not None and body.ag_client_secret != "":
            updates["AG_CLIENT_SECRET"] = body.ag_client_secret
        if body.antigravity_portal_url is not None:
            updates["ANTIGRAVITY_PORTAL_URL"] = body.antigravity_portal_url
        if body.browser_headless is not None:
            updates["BROWSER_HEADLESS"] = "true" if body.browser_headless else "false"
        if body.browser_window_mode is not None:
            updates["BROWSER_WINDOW_MODE"] = body.browser_window_mode
        if body.max_concurrent_workers is not None:
            updates["MAX_CONCURRENT_WORKERS"] = str(body.max_concurrent_workers)
        if body.keep_awake_during_run is not None:
            updates["KEEP_AWAKE_DURING_RUN"] = "true" if body.keep_awake_during_run else "false"
        if body.auto_focus_on_challenge is not None:
            updates["AUTO_FOCUS_ON_CHALLENGE"] = "true" if body.auto_focus_on_challenge else "false"
        if body.worker_stagger_seconds is not None:
            updates["WORKER_STAGGER_SECONDS"] = str(body.worker_stagger_seconds)
        if body.persistent_profiles is not None:
            updates["PERSISTENT_PROFILES"] = "true" if body.persistent_profiles else "false"
        if body.extract_tokens is not None:
            updates["EXTRACT_TOKENS"] = "true" if body.extract_tokens else "false"
        if body.clear_chrome_version_main:
            updates["CHROME_VERSION_MAIN"] = ""
        elif body.chrome_version_main is not None:
            updates["CHROME_VERSION_MAIN"] = str(body.chrome_version_main)
        if body.page_timeout_seconds is not None:
            updates["PAGE_TIMEOUT_SECONDS"] = str(body.page_timeout_seconds)
        if body.action_delay_seconds is not None:
            updates["ACTION_DELAY_SECONDS"] = str(body.action_delay_seconds)
        if body.chrome_launch_timeout_seconds is not None:
            updates["CHROME_LAUNCH_TIMEOUT"] = str(body.chrome_launch_timeout_seconds)
        if body.max_retries_per_account is not None:
            updates["MAX_RETRIES_PER_ACCOUNT"] = str(body.max_retries_per_account)
        if body.challenge_timeout_seconds is not None:
            updates["CHALLENGE_TIMEOUT_SECONDS"] = str(body.challenge_timeout_seconds)
        if body.phone_validation_timeout_seconds is not None:
            updates["PHONE_VALIDATION_TIMEOUT_SECONDS"] = str(body.phone_validation_timeout_seconds)
        if body.auto_register_9router is not None:
            updates["AUTO_REGISTER_9ROUTER"] = "true" if body.auto_register_9router else "false"
        if body.nine_router_db_path is not None:
            updates["NINEROUTER_DB_PATH"] = body.nine_router_db_path

        if updates:
            update_env_file(updates)
        else:
            reload_settings()

        return read_settings()

    @app.websocket("/ws/events")
    async def websocket_events(ws: WebSocket):
        await ws.accept()
        run_mgr = get_run_manager()
        run_mgr.register_ws(ws)
        try:
            await ws.send_json({"type": "run_status", "snapshot": run_mgr.get_status()})
            while True:
                msg = await ws.receive_text()
                if msg == "ping":
                    await ws.send_json({"type": "pong"})
        except WebSocketDisconnect:
            pass
        except Exception:
            pass
        finally:
            run_mgr.unregister_ws(ws)

    if STATIC_DIR.exists():
        app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

        @app.get("/")
        def serve_index():
            return FileResponse(STATIC_DIR / "index.html")

    return app
