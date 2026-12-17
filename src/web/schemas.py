from typing import Optional, List
from pydantic import BaseModel, Field, field_validator


class AccountCreateRequest(BaseModel):
    email: str = Field(..., min_length=1, max_length=254)
    password: str = Field(default="", max_length=256)
    proxy: Optional[str] = Field(default=None, max_length=256)

    @field_validator("email", "password")
    @classmethod
    def no_newlines(cls, v: str) -> str:
        if "\n" in v or "\r" in v:
            raise ValueError("Newlines are not allowed")
        return v.strip()

    @field_validator("proxy")
    @classmethod
    def clean_proxy(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        if "\n" in v or "\r" in v:
            raise ValueError("Newlines are not allowed")
        cleaned = v.strip()
        return cleaned or None


class AccountBulkRequest(BaseModel):
    raw_text: str = Field(..., min_length=1, max_length=200000)


class AccountBulkDeleteRequest(BaseModel):
    emails: List[str] = Field(..., min_length=1, max_length=500)


class ProfileBulkDeleteRequest(BaseModel):
    names: List[str] = Field(..., min_length=1, max_length=500)


class ProfileCleanCachesRequest(BaseModel):
    names: Optional[List[str]] = Field(default=None, max_length=500)


class EmailsActionRequest(BaseModel):
    emails: List[str] = Field(..., min_length=1, max_length=500)


class NineRouterActiveRequest(BaseModel):
    emails: List[str] = Field(..., min_length=1, max_length=500)
    is_active: bool


class AccountUpdateRequest(BaseModel):
    email: Optional[str] = Field(default=None, min_length=1, max_length=254)
    password: Optional[str] = Field(default=None, max_length=256)
    proxy: Optional[str] = Field(default=None, max_length=256)
    use_default_password: bool = False

    @field_validator("email", "password", "proxy")
    @classmethod
    def no_newlines_opt(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        if "\n" in v or "\r" in v:
            raise ValueError("Newlines are not allowed")
        return v.strip()


class RunStartRequest(BaseModel):
    emails: Optional[List[str]] = None
    headless: Optional[bool] = None
    extract_tokens: bool = True
    auto_sync_9router: bool = True
    concurrency: Optional[int] = Field(default=None, ge=1, le=10)
    window_mode: Optional[str] = None
    keep_awake: Optional[bool] = None
    auto_focus_on_challenge: Optional[bool] = None

    @field_validator("window_mode")
    @classmethod
    def valid_window_mode(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip().lower()
        if cleaned not in {"background", "tiled", "normal", "headless", "mini"}:
            raise ValueError("Invalid window_mode")
        return cleaned


class SettingsUpdateRequest(BaseModel):
    default_account_password: Optional[str] = Field(default=None, max_length=256)
    ag_client_id: Optional[str] = Field(default=None, max_length=512)
    ag_client_secret: Optional[str] = Field(default=None, max_length=512)
    antigravity_portal_url: Optional[str] = Field(default=None, min_length=1, max_length=512)
    browser_headless: Optional[bool] = None
    browser_window_mode: Optional[str] = None
    mini_window_corner: Optional[str] = None
    mini_window_size: Optional[str] = None
    mini_window_gap: Optional[int] = Field(default=None, ge=0, le=48)
    max_concurrent_workers: Optional[int] = Field(default=None, ge=1, le=10)
    keep_awake_during_run: Optional[bool] = None
    auto_focus_on_challenge: Optional[bool] = None
    worker_stagger_seconds: Optional[float] = Field(default=None, ge=0.0, le=30.0)
    persistent_profiles: Optional[bool] = None
    auto_clean_profile_caches: Optional[bool] = None
    auto_delete_incomplete_profiles: Optional[bool] = None
    disable_save_password_prompt: Optional[bool] = None
    verification_method: Optional[str] = None
    extract_tokens: Optional[bool] = None
    chrome_version_main: Optional[int] = Field(default=None, ge=70, le=300)
    clear_chrome_version_main: bool = False
    page_timeout_seconds: Optional[int] = Field(default=None, ge=5, le=300)
    action_delay_seconds: Optional[float] = Field(default=None, ge=0.0, le=30.0)
    chrome_launch_timeout_seconds: Optional[int] = Field(default=None, ge=10, le=300)
    max_retries_per_account: Optional[int] = Field(default=None, ge=1, le=10)
    challenge_timeout_seconds: Optional[int] = Field(default=None, ge=15, le=1800)
    phone_validation_timeout_seconds: Optional[int] = Field(default=None, ge=15, le=1800)
    auto_register_9router: Optional[bool] = None
    nine_router_db_path: Optional[str] = Field(default=None, max_length=512)

    @field_validator("browser_window_mode")
    @classmethod
    def valid_settings_window_mode(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip().lower()
        if cleaned not in {"background", "tiled", "normal", "headless", "mini"}:
            raise ValueError("Invalid browser_window_mode")
        return cleaned

    @field_validator("mini_window_corner")
    @classmethod
    def valid_mini_window_corner(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip().lower()
        if cleaned not in {"top_left", "top_right", "bottom_left", "bottom_right"}:
            raise ValueError("Invalid mini_window_corner")
        return cleaned

    @field_validator("mini_window_size")
    @classmethod
    def valid_mini_window_size(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip().lower()
        if cleaned not in {"small", "medium", "large"}:
            raise ValueError("Invalid mini_window_size")
        return cleaned

    @field_validator("verification_method")
    @classmethod
    def valid_verification_method(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip().lower()
        if cleaned not in {"qr", "selfie", "manual"}:
            raise ValueError("Invalid verification_method")
        return cleaned
