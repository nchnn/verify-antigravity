
import os
import re
import json
import logging
import tempfile
import threading
import urllib.parse
import urllib.request
import urllib.error
from pathlib import Path
from datetime import datetime
from typing import Dict, Any, List, Optional, Tuple

from config.settings import get_settings

logger = logging.getLogger("AntigravityAuditor")
_TOKEN_FILE_LOCK = threading.RLock()


def _atomic_write_text(target: Path, content: str) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            dir=str(target.parent),
            prefix=f".{target.name}.",
            suffix=".tmp",
            delete=False,
        ) as tf:
            tf.write(content)
            tmp_path = tf.name
        os.replace(tmp_path, target)
    except Exception:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except Exception:
                pass
        raise


class TokenExtractor:

    PRIMARY_GOOGLE_COOKIES = [
        "SAPISID",
        "__Secure-1PSID",
        "__Secure-3PSID",
        "SSID",
        "SID",
        "HSID",
        "APISID",
    ]

    ALL_GOOGLE_AUTH_COOKIES = [
        "SAPISID",
        "SID",
        "__Secure-1PSID",
        "__Secure-3PSID",
        "SSID",
        "HSID",
        "APISID",
        "__Secure-1PAPISID",
        "__Secure-3PAPISID",
        "SIDCC",
        "__Secure-1PSIDCC",
        "__Secure-3PSIDCC",
        "__Secure-1PSIDTS",
        "__Secure-3PSIDTS",
        "LSID",
        "OSID",
        "__Secure-OSID",
        "__Host-1PLSID",
        "__Host-3PLSID",
        "__Host-GAPS",
        "__Host-GAPSTS",
    ]

    _TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo"
    _TOKEN_REFRESH_URL = "https://oauth2.googleapis.com/token"

    def __init__(self):
        self.settings = get_settings()


    def validate_token(self, access_token: str) -> Tuple[bool, Optional[int]]:
        if not access_token or not access_token.startswith("ya29."):
            return False, None

        try:
            url = f"{self._TOKENINFO_URL}?access_token={urllib.parse.quote(access_token, safe='')}"
            req = urllib.request.Request(url, method="GET")
            with urllib.request.urlopen(req, timeout=10) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                expires_in = int(data.get("expires_in", 0))
                if expires_in > 0:
                    logger.info(
                        f"Token valid - expires in {expires_in}s "
                        f"(email: {data.get('email', 'unknown')})"
                    )
                    return True, expires_in
                return False, None
        except urllib.error.HTTPError as he:
            logger.debug(f"tokeninfo returned HTTP {he.code} - token expired or invalid")
            return False, None
        except Exception as e:
            logger.debug(f"tokeninfo check failed: {e}")
            return False, None

    def refresh_access_token(self, refresh_token: str) -> Tuple[Optional[str], Optional[str]]:
        if not refresh_token:
            logger.debug("No refresh_token provided - cannot refresh")
            return None, None

        client_id = os.environ.get("AG_CLIENT_ID", "")
        client_secret = os.environ.get("AG_CLIENT_SECRET", "")
        if not client_id or not client_secret:
            logger.warning("AG_CLIENT_ID / AG_CLIENT_SECRET not set - cannot refresh token")
            return None, None

        try:
            body = urllib.parse.urlencode({
                "client_id": client_id,
                "client_secret": client_secret,
                "refresh_token": refresh_token,
                "grant_type": "refresh_token",
            }).encode("utf-8")

            req = urllib.request.Request(
                self._TOKEN_REFRESH_URL,
                data=body,
                headers={"Content-Type": "application/x-www-form-urlencoded"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=15) as resp:
                token_data = json.loads(resp.read().decode("utf-8"))

            new_access_token = token_data.get("access_token")
            new_refresh_token = token_data.get("refresh_token", refresh_token)

            if new_access_token:
                logger.info(f"Access token refreshed successfully (expires_in={token_data.get('expires_in')})")
                return new_access_token, new_refresh_token
            else:
                logger.warning("Token refresh response did not contain access_token")
                return None, None

        except urllib.error.HTTPError as he:
            err_body = he.read().decode("utf-8", errors="replace")[:300]
            logger.warning(f"Token refresh failed - HTTP {he.code}: {err_body}")
            return None, None
        except Exception as e:
            logger.warning(f"Token refresh failed: {e}")
            return None, None

    def validate_and_refresh_stored_token(self, email: str) -> Tuple[bool, str]:
        from storage.database import get_app_db

        db = get_app_db(self.settings)
        entry = db.get_token(email)
        if not entry:
            return False, f"No entry found for {email}"

        access_token = entry.get("accessToken", "")
        refresh_token = entry.get("refreshToken", "")

        if access_token and access_token.startswith("ya29."):
            is_valid, remaining = self.validate_token(access_token)
            if is_valid:
                return True, f"Access token still valid (expires in {remaining}s)"
            logger.info(f"Access token expired for {email} - attempting refresh...")
            print(f"[~] Access token expired for {email} - refreshing...")
        else:
            if not refresh_token:
                return False, "No access token and no refresh token - re-auth required"
            logger.info(f"No access token for {email}, refresh_token present - refreshing...")
            print(f"[~] No access token for {email} - refreshing with stored refresh_token...")

        if not refresh_token:
            return False, "Access token expired and no refresh_token - re-auth required"

        new_access, new_refresh = self.refresh_access_token(refresh_token)
        if not new_access:
            return False, "Access token expired and refresh failed - re-auth required"

        print(f"[OK] Token refreshed for {email}")
        entry["accessToken"] = new_access
        entry["refreshToken"] = new_refresh or refresh_token
        if "tokens" in entry and isinstance(entry["tokens"], dict):
            entry["tokens"]["accessToken"] = new_access
            entry["tokens"]["refreshToken"] = new_refresh or refresh_token
        entry["last_refreshed_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

        try:
            db.upsert_token(entry)
            logger.info(f"Updated SQLite verified_tokens with refreshed token for {email}")
        except Exception as e:
            logger.warning(f"Failed to write refreshed token to SQLite: {e}")

        self._update_txt_token(email, new_access, new_refresh or refresh_token, entry.get("cookies", ""))

        if self.settings.auto_register_9router and (new_refresh or refresh_token):
            try:
                from auth.db_sync import NineRouterDbSync
                synced = NineRouterDbSync().sync_account(
                    email=email,
                    access_token=new_access,
                    refresh_token=new_refresh or refresh_token,
                )
                if synced:
                    print(f"[OK] Refreshed token synced to 9router for {email}")
            except Exception as e:
                logger.warning(f"Failed to sync refreshed token to 9router: {e}")

        return True, f"Access token refreshed successfully for {email}"

    def _update_txt_token(self, email: str, access_token: str, refresh_token: str, cookies_str: str):
        # Kept as no-op for backward compatibility with existing tests/mocks.
        return None

    def extract_session_data(self, driver, email: str, token_data: dict = None) -> Dict[str, Any]:
        session_info: Dict[str, Any] = {
            "email": email,
            "extracted_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "portal_url": "",
            "cookies": "",
            "cookie_header": "",
            "cookie_dict": {},
            "tokens": {},
            "storage": {},
            "accessToken": "",
            "refreshToken": "",
            "source": "browser_cdp",
        }

        try:
            session_info["portal_url"] = driver.current_url
        except Exception:
            session_info["portal_url"] = ""

        cookie_dict: Dict[str, str] = {}
        google_cookie_pairs: List[str] = []
        all_cookie_pairs: List[str] = []

        try:
            cdp_result = driver.execute_cdp_cmd("Network.getAllCookies", {})
            raw_cookies = cdp_result.get("cookies", [])
        except Exception as e:
            logger.debug(f"CDP getAllCookies failed, falling back to driver.get_cookies: {e}")
            try:
                raw_cookies = driver.get_cookies()
            except Exception:
                raw_cookies = []

        for c in raw_cookies:
            name = c.get("name", "")
            val = c.get("value", "")
            domain = c.get("domain", "")
            if not name:
                continue

            cookie_dict[name] = val
            pair = f"{name}={val}"
            all_cookie_pairs.append(pair)

            if name in self.PRIMARY_GOOGLE_COOKIES or "google" in domain.lower():
                google_cookie_pairs.append(pair)

        active_pairs = google_cookie_pairs if google_cookie_pairs else all_cookie_pairs
        cookie_header = "; ".join(active_pairs)

        session_info["cookie_dict"] = cookie_dict
        session_info["cookie_header"] = cookie_header
        session_info["cookies"] = cookie_header

        if token_data:
            at = token_data.get("access_token", "")
            rt = token_data.get("refresh_token", "")
            if at:
                session_info["accessToken"] = at
            if rt:
                session_info["refreshToken"] = rt

        try:
            local_storage = driver.execute_script(
                "var items = {}; for (var i=0; i<localStorage.length; i++) { var k = localStorage.key(i); items[k] = localStorage.getItem(k); } return items;"
            )
            session_info["storage"]["localStorage"] = local_storage or {}
        except Exception as e:
            logger.debug(f"Error extracting localStorage for {email}: {e}")

        try:
            session_storage = driver.execute_script(
                "var items = {}; for (var i=0; i<sessionStorage.length; i++) { var k = sessionStorage.key(i); items[k] = sessionStorage.getItem(k); } return items;"
            )
            session_info["storage"]["sessionStorage"] = session_storage or {}
        except Exception as e:
            logger.debug(f"Error extracting sessionStorage for {email}: {e}")

        self._find_tokens(session_info)

        return session_info

    def _find_tokens(self, session_info: Dict[str, Any]):
        tokens: Dict[str, str] = {}

        combined_storage = {
            **session_info["storage"].get("localStorage", {}),
            **session_info["storage"].get("sessionStorage", {}),
        }

        token_regex = re.compile(
            r"(ya29\.[a-zA-Z0-9_\-]+|eyJ[a-zA-Z0-9_\-]+\.[a-zA-Z0-9_\-]+\.[a-zA-Z0-9_\-]+)"
        )

        for key, val in combined_storage.items():
            if not isinstance(val, str):
                continue
            if any(k in key.lower() for k in ["token", "auth", "access", "bearer", "oauth", "jwt"]):
                tokens[key] = val
            else:
                matches = token_regex.findall(val)
                if matches:
                    tokens[key] = matches[0]

        for cookie_name in self.ALL_GOOGLE_AUTH_COOKIES:
            if cookie_name in session_info["cookie_dict"]:
                tokens[f"COOKIE_{cookie_name}"] = session_info["cookie_dict"][cookie_name]

        session_info["tokens"] = tokens

    def save_session(self, session_info: Dict[str, Any]):
        from storage.database import get_app_db

        email = session_info["email"]
        get_app_db(self.settings).upsert_token(session_info)
        logger.info(f"Session data saved for {email} -> SQLite (verified_tokens)")
