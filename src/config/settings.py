
import os
from pathlib import Path
from dataclasses import dataclass
from typing import Optional
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent.parent
DATA_DIR = BASE_DIR / "data"
ENV_FILE = BASE_DIR / ".env"
if ENV_FILE.exists():
    load_dotenv(dotenv_path=ENV_FILE)
else:
    load_dotenv()


_VALID_WINDOW_MODES = {"background", "tiled", "normal", "headless", "mini"}
_VALID_VERIFICATION_METHODS = {"qr", "selfie", "manual"}
_VALID_MINI_CORNERS = {"top_left", "top_right", "bottom_left", "bottom_right"}
_VALID_MINI_SIZES = {"small", "medium", "large"}


def _parse_window_mode(raw: str) -> str:
    val = (raw or "background").strip().lower()
    return val if val in _VALID_WINDOW_MODES else "background"


def _parse_verification_method(raw: str) -> str:
    val = (raw or "qr").strip().lower()
    return val if val in _VALID_VERIFICATION_METHODS else "qr"


def _parse_mini_corner(raw: str) -> str:
    val = (raw or "top_left").strip().lower()
    return val if val in _VALID_MINI_CORNERS else "top_left"


def _parse_mini_size(raw: str) -> str:
    val = (raw or "medium").strip().lower()
    return val if val in _VALID_MINI_SIZES else "medium"


def _clamp_mini_gap(raw: str) -> int:
    try:
        val = int(raw)
    except Exception:
        val = 8
    return max(0, min(48, val))


def _clamp_workers(raw: str) -> int:
    try:
        val = int(raw)
    except Exception:
        val = 1
    return max(1, min(10, val))


@dataclass(frozen=True)
class Settings:
    base_dir: Path = BASE_DIR
    accounts_file: Path = DATA_DIR / "accounts.txt"
    profiles_dir: Path = BASE_DIR / os.getenv("PROFILES_DIR", "data/chrome_profiles")
    audit_report_json: Path = DATA_DIR / "audit_report.json"
    audit_report_csv: Path = DATA_DIR / "audit_report.csv"
    audit_report_md: Path = DATA_DIR / "AUDIT_SUMMARY.md"
    audit_history_dir: Path = BASE_DIR / os.getenv("AUDIT_HISTORY_DIR", "data/audit_history")

    web_host: str = os.getenv("WEB_HOST", "127.0.0.1")
    web_port: int = int(os.getenv("WEB_PORT", "8000"))

    default_account_password: str = os.getenv("DEFAULT_ACCOUNT_PASSWORD", "")
    ag_client_id: str = os.getenv("AG_CLIENT_ID", "")
    ag_client_secret: str = os.getenv("AG_CLIENT_SECRET", "")
    chrome_version_main: Optional[int] = (
        int(os.getenv("CHROME_VERSION_MAIN") or "0") if os.getenv("CHROME_VERSION_MAIN") else None
    )
    antigravity_portal_url: str = os.getenv(
        "ANTIGRAVITY_PORTAL_URL", "https://antigravity.google/docs"
    )
    browser_headless: bool = os.getenv("BROWSER_HEADLESS", "false").lower() == "true"
    browser_window_mode: str = _parse_window_mode(os.getenv("BROWSER_WINDOW_MODE", "background"))
    mini_window_corner: str = _parse_mini_corner(os.getenv("MINI_WINDOW_CORNER", "top_left"))
    mini_window_size: str = _parse_mini_size(os.getenv("MINI_WINDOW_SIZE", "medium"))
    mini_window_gap: int = _clamp_mini_gap(os.getenv("MINI_WINDOW_GAP", "8"))
    max_concurrent_workers: int = _clamp_workers(os.getenv("MAX_CONCURRENT_WORKERS", "1"))
    keep_awake_during_run: bool = os.getenv("KEEP_AWAKE_DURING_RUN", "true").lower() == "true"
    auto_focus_on_challenge: bool = os.getenv("AUTO_FOCUS_ON_CHALLENGE", "true").lower() == "true"
    worker_stagger_seconds: float = max(0.0, float(os.getenv("WORKER_STAGGER_SECONDS", "1.5")))
    page_timeout_seconds: int = int(os.getenv("PAGE_TIMEOUT_SECONDS", "30"))
    action_delay_seconds: float = float(os.getenv("ACTION_DELAY_SECONDS", "0.8"))
    persistent_profiles: bool = os.getenv("PERSISTENT_PROFILES", "true").lower() == "true"
    auto_clean_profile_caches: bool = os.getenv("AUTO_CLEAN_PROFILE_CACHES", "true").lower() == "true"
    auto_delete_incomplete_profiles: bool = (
        os.getenv("AUTO_DELETE_INCOMPLETE_PROFILES", "true").lower() == "true"
    )
    disable_save_password_prompt: bool = (
        os.getenv("DISABLE_SAVE_PASSWORD_PROMPT", "true").lower() == "true"
    )
    verification_method: str = _parse_verification_method(
        os.getenv("VERIFICATION_METHOD", "qr")
    )

    extract_tokens: bool = os.getenv("EXTRACT_TOKENS", "true").lower() == "true"
    tokens_output_json: str = os.getenv("TOKENS_OUTPUT_JSON", "data/verified_tokens.json")
    tokens_output_txt: str = os.getenv("TOKENS_OUTPUT_TXT", "data/verified_tokens.txt")

    chrome_launch_timeout_seconds: int = int(os.getenv("CHROME_LAUNCH_TIMEOUT", "45"))
    max_retries_per_account: int = int(os.getenv("MAX_RETRIES_PER_ACCOUNT", "3"))
    challenge_timeout_seconds: int = int(os.getenv("CHALLENGE_TIMEOUT_SECONDS", "120"))

    phone_validation_timeout_seconds: int = int(os.getenv("PHONE_VALIDATION_TIMEOUT_SECONDS", "180"))
    sms_activate_api_key: str = os.getenv("SMS_ACTIVATE_API_KEY", "")
    nine_router_db_path: Path = Path(os.path.expandvars(os.getenv("NINEROUTER_DB_PATH", r"%APPDATA%\9router\db\data.sqlite")))
    auto_register_9router: bool = os.getenv("AUTO_REGISTER_9ROUTER", "true").lower() == "true"
    app_db_path: Optional[Path] = None

    @property
    def resolved_db_path(self) -> Path:
        if self.app_db_path is not None:
            return Path(self.app_db_path)
        return self.base_dir / os.getenv("APP_DB_PATH", "data/verify_antigravity.sqlite")


_settings_instance = None


def get_settings() -> Settings:
    global _settings_instance
    if _settings_instance is None:
        _settings_instance = Settings()
    return _settings_instance


def reload_settings() -> Settings:
    global _settings_instance
    if ENV_FILE.exists():
        load_dotenv(dotenv_path=ENV_FILE, override=True)
    else:
        load_dotenv(override=True)
    _settings_instance = Settings(
        base_dir=BASE_DIR,
        accounts_file=DATA_DIR / "accounts.txt",
        profiles_dir=BASE_DIR / os.getenv("PROFILES_DIR", "data/chrome_profiles"),
        audit_report_json=DATA_DIR / "audit_report.json",
        audit_report_csv=DATA_DIR / "audit_report.csv",
        audit_report_md=DATA_DIR / "AUDIT_SUMMARY.md",
        audit_history_dir=BASE_DIR / os.getenv("AUDIT_HISTORY_DIR", "data/audit_history"),
        web_host=os.getenv("WEB_HOST", "127.0.0.1"),
        web_port=int(os.getenv("WEB_PORT", "8000")),
        default_account_password=os.getenv("DEFAULT_ACCOUNT_PASSWORD", ""),
        ag_client_id=os.getenv("AG_CLIENT_ID", ""),
        ag_client_secret=os.getenv("AG_CLIENT_SECRET", ""),
        chrome_version_main=(
            int(os.getenv("CHROME_VERSION_MAIN") or "0") if os.getenv("CHROME_VERSION_MAIN") else None
        ),
        antigravity_portal_url=os.getenv("ANTIGRAVITY_PORTAL_URL", "https://antigravity.google/docs"),
        browser_headless=os.getenv("BROWSER_HEADLESS", "false").lower() == "true",
        browser_window_mode=_parse_window_mode(os.getenv("BROWSER_WINDOW_MODE", "background")),
        mini_window_corner=_parse_mini_corner(os.getenv("MINI_WINDOW_CORNER", "top_left")),
        mini_window_size=_parse_mini_size(os.getenv("MINI_WINDOW_SIZE", "medium")),
        mini_window_gap=_clamp_mini_gap(os.getenv("MINI_WINDOW_GAP", "8")),
        max_concurrent_workers=_clamp_workers(os.getenv("MAX_CONCURRENT_WORKERS", "1")),
        keep_awake_during_run=os.getenv("KEEP_AWAKE_DURING_RUN", "true").lower() == "true",
        auto_focus_on_challenge=os.getenv("AUTO_FOCUS_ON_CHALLENGE", "true").lower() == "true",
        worker_stagger_seconds=max(0.0, float(os.getenv("WORKER_STAGGER_SECONDS", "1.5"))),
        page_timeout_seconds=int(os.getenv("PAGE_TIMEOUT_SECONDS", "30")),
        action_delay_seconds=float(os.getenv("ACTION_DELAY_SECONDS", "0.8")),
        persistent_profiles=os.getenv("PERSISTENT_PROFILES", "true").lower() == "true",
        auto_clean_profile_caches=os.getenv("AUTO_CLEAN_PROFILE_CACHES", "true").lower() == "true",
        auto_delete_incomplete_profiles=(
            os.getenv("AUTO_DELETE_INCOMPLETE_PROFILES", "true").lower() == "true"
        ),
        disable_save_password_prompt=(
            os.getenv("DISABLE_SAVE_PASSWORD_PROMPT", "true").lower() == "true"
        ),
        verification_method=_parse_verification_method(
            os.getenv("VERIFICATION_METHOD", "qr")
        ),
        extract_tokens=os.getenv("EXTRACT_TOKENS", "true").lower() == "true",
        tokens_output_json=os.getenv("TOKENS_OUTPUT_JSON", "data/verified_tokens.json"),
        tokens_output_txt=os.getenv("TOKENS_OUTPUT_TXT", "data/verified_tokens.txt"),
        chrome_launch_timeout_seconds=int(os.getenv("CHROME_LAUNCH_TIMEOUT", "45")),
        max_retries_per_account=int(os.getenv("MAX_RETRIES_PER_ACCOUNT", "3")),
        challenge_timeout_seconds=int(os.getenv("CHALLENGE_TIMEOUT_SECONDS", "120")),
        phone_validation_timeout_seconds=int(os.getenv("PHONE_VALIDATION_TIMEOUT_SECONDS", "180")),
        sms_activate_api_key=os.getenv("SMS_ACTIVATE_API_KEY", ""),
        nine_router_db_path=Path(
            os.path.expandvars(os.getenv("NINEROUTER_DB_PATH", r"%APPDATA%\9router\db\data.sqlite"))
        ),
        auto_register_9router=os.getenv("AUTO_REGISTER_9ROUTER", "true").lower() == "true",
    )
    return _settings_instance


def _sanitize_env_value(val: str) -> str:
    return "".join(str(val).splitlines())


def update_env_file(updates: dict[str, str]) -> Settings:
    existing_lines: list[str] = []
    if ENV_FILE.exists():
        with open(ENV_FILE, "r", encoding="utf-8") as f:
            existing_lines = f.readlines()

    remaining = {k: _sanitize_env_value(v) for k, v in updates.items()}
    new_lines: list[str] = []

    for line in existing_lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            new_lines.append(line)
            continue
        key = stripped.split("=", 1)[0].strip()
        if key in remaining:
            val = remaining.pop(key)
            new_lines.append(f"{key}={val}\n")
        else:
            new_lines.append(line)

    if remaining:
        if new_lines and not new_lines[-1].endswith("\n"):
            new_lines[-1] += "\n"
        for key, val in remaining.items():
            new_lines.append(f"{key}={val}\n")

    with open(ENV_FILE, "w", encoding="utf-8") as f:
        f.writelines(new_lines)

    for key, val in updates.items():
        os.environ[key] = _sanitize_env_value(val)

    return reload_settings()
