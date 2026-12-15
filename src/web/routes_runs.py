import os
import re
import socket

from fastapi import APIRouter, HTTPException

from auth.db_sync import NineRouterDbSync
from config.settings import get_settings
from core.account_processor import email_already_extracted, force_kill_chrome
from core.browser import BrowserManager
from loaders.account_loader import AccountLoader
from storage.database import read_tokens_map
from web.run_manager import get_run_manager
from web.schemas import RunStartRequest

router = APIRouter()


def _is_port_free(host: str, port: int) -> bool:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        sock.settimeout(0.3)
        return sock.connect_ex((host, port)) != 0
    except Exception:
        return True
    finally:
        sock.close()


@router.get("/api/health")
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
        accounts_count = len(AccountLoader().load_accounts())
    except Exception:
        accounts_count = 0

    tokens_map = read_tokens_map(cfg)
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


@router.get("/api/runs/status")
def get_run_status():
    return get_run_manager().get_status()


@router.post("/api/runs/start")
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


@router.post("/api/runs/stop")
def stop_run():
    return get_run_manager().stop_run()


@router.post("/api/runs/workers/{slot_id}/focus")
def focus_worker(slot_id: str):
    if not re.match(r"^W[1-9][0-9]?$", slot_id):
        raise HTTPException(status_code=400, detail="Invalid worker slot ID")
    ok = get_run_manager().bring_worker_to_front(slot_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Worker window not available")
    return {"ok": True, "slot_id": slot_id}


@router.post("/api/runs/workers/{slot_id}/hide")
def hide_worker(slot_id: str):
    if not re.match(r"^W[1-9][0-9]?$", slot_id):
        raise HTTPException(status_code=400, detail="Invalid worker slot ID")
    ok = get_run_manager().send_worker_to_background(slot_id)
    if not ok:
        raise HTTPException(status_code=400, detail="Worker cannot be moved to background")
    return {"ok": True, "slot_id": slot_id}


@router.post("/api/system/kill-chrome")
def kill_chrome():
    rm = get_run_manager()
    status = rm.get_status()
    active_emails: list[str] = []
    seen_emails: set[str] = set()
    for w in status.get("workers", []) or []:
        em = (w.get("email") or "").strip()
        if em and em not in seen_emails:
            seen_emails.add(em)
            active_emails.append(em)
    cur_acc = (status.get("current_account") or "").strip()
    if cur_acc and cur_acc not in seen_emails:
        seen_emails.add(cur_acc)
        active_emails.append(cur_acc)

    if status.get("state") in ("running", "stopping"):
        rm.stop_run()
    killed = force_kill_chrome(automation_only=True)

    deleted_profiles = 0
    settings = get_settings()
    if getattr(settings, "auto_delete_incomplete_profiles", True) and active_emails:
        bm = BrowserManager()
        for em in active_emails:
            if not email_already_extracted(em, settings):
                if bm.delete_profile(em):
                    deleted_profiles += 1

    return {"ok": True, "killed": killed, "deleted_profiles": deleted_profiles}
