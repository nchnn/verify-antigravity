import os
from typing import Dict

from fastapi import APIRouter

from auth.db_sync import NineRouterDbSync
from config.settings import get_settings, reload_settings, update_env_file
from web.schemas import SettingsUpdateRequest

router = APIRouter()


def _mask_secret(value: str) -> str:
    if not value:
        return ""
    if len(value) <= 6:
        return "*" * len(value)
    return value[:3] + "*" * (len(value) - 6) + value[-3:]


@router.get("/api/settings")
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
            "mini_window_corner": cfg.mini_window_corner,
            "mini_window_size": cfg.mini_window_size,
            "mini_window_gap": cfg.mini_window_gap,
            "max_concurrent_workers": cfg.max_concurrent_workers,
            "keep_awake_during_run": cfg.keep_awake_during_run,
            "auto_focus_on_challenge": cfg.auto_focus_on_challenge,
            "worker_stagger_seconds": cfg.worker_stagger_seconds,
            "persistent_profiles": cfg.persistent_profiles,
            "auto_clean_profile_caches": cfg.auto_clean_profile_caches,
            "auto_delete_incomplete_profiles": cfg.auto_delete_incomplete_profiles,
            "disable_save_password_prompt": cfg.disable_save_password_prompt,
            "verification_method": cfg.verification_method,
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


@router.put("/api/settings")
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
    if body.mini_window_corner is not None:
        updates["MINI_WINDOW_CORNER"] = body.mini_window_corner
    if body.mini_window_size is not None:
        updates["MINI_WINDOW_SIZE"] = body.mini_window_size
    if body.mini_window_gap is not None:
        updates["MINI_WINDOW_GAP"] = str(body.mini_window_gap)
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
    if body.auto_clean_profile_caches is not None:
        updates["AUTO_CLEAN_PROFILE_CACHES"] = "true" if body.auto_clean_profile_caches else "false"
    if body.auto_delete_incomplete_profiles is not None:
        updates["AUTO_DELETE_INCOMPLETE_PROFILES"] = (
            "true" if body.auto_delete_incomplete_profiles else "false"
        )
    if body.disable_save_password_prompt is not None:
        updates["DISABLE_SAVE_PASSWORD_PROMPT"] = (
            "true" if body.disable_save_password_prompt else "false"
        )
    if body.verification_method is not None:
        updates["VERIFICATION_METHOD"] = body.verification_method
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
