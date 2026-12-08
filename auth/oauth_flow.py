import os
import re
import time
import json
import random
import secrets
import logging
import threading
import urllib.parse
import urllib.request
import urllib.error
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from typing import Dict, Optional, Tuple

from selenium.webdriver.common.by import By

from config.settings import get_settings
from loaders.account_loader import Account
from audit.auditor import VerificationStatus
from auth.challenge_handlers import (
    ensure_active_window,
    current_url,
    page_source,
    is_bot_challenge_present,
    wait_for_bot_challenge_resolution,
    is_qr_challenge_present,
    wait_for_qr_challenge_resolution,
    is_verification_error_present,
    safe_click,
)

logger = logging.getLogger("AntigravityAuditor")

_AG_CLIENT_ID = os.environ.get("AG_CLIENT_ID", "")
_AG_CLIENT_SECRET = os.environ.get("AG_CLIENT_SECRET", "")
_AG_SCOPES = " ".join([
    "https://www.googleapis.com/auth/cloud-platform",
    "https://www.googleapis.com/auth/userinfo.email",
    "https://www.googleapis.com/auth/userinfo.profile",
    "https://www.googleapis.com/auth/cclog",
    "https://www.googleapis.com/auth/experimentsandconfigs",
])
_AG_REDIRECT_PORT = 19876
_AG_REDIRECT_URI = f"http://127.0.0.1:{_AG_REDIRECT_PORT}/callback"
_AG_USER_AGENT = "antigravity/ide/2.11.0 darwin/arm64"
_ONBOARD_USER_ENDPOINTS = [
    "https://cloudcode-pa.googleapis.com/v1internal:onboardUser",
    "https://daily-cloudcode-pa.googleapis.com/v1internal:onboardUser",
]
_LOAD_CODE_ASSIST_ENDPOINTS = [
    "https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist",
    "https://daily-cloudcode-pa.googleapis.com/v1internal:loadCodeAssist",
]
_STANDARD_IDE_METADATA = {"ideType": 9, "platform": 1, "pluginType": 2}
_AUTH_SUCCESS_LANDING_PAGE = "developers.google.com/gemini-code-assist/auth/auth_success_gemini"


def call_onboard_user(access_token: str, account_email: str) -> Optional[dict]:
    payload = {
        "tierId": "standard-tier",
        "cloudaicompanionProject": "aicode-consumers",
        "metadata": _STANDARD_IDE_METADATA,
    }
    body = json.dumps(payload).encode("utf-8")
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
        "User-Agent": _AG_USER_AGENT,
        "x-request-source": "local",
    }

    for endpoint in _ONBOARD_USER_ENDPOINTS:
        try:
            req = urllib.request.Request(endpoint, data=body, headers=headers, method="POST")
            with urllib.request.urlopen(req, timeout=20) as resp:
                resp_data = json.loads(resp.read().decode("utf-8"))
                logger.debug(f"onboardUser succeeded for {account_email} via {endpoint}")
                return resp_data
        except urllib.error.HTTPError as he:
            err_body = he.read().decode("utf-8", errors="replace")
            logger.debug(f"onboardUser {endpoint} HTTP {he.code}: {err_body[:200]}")
            try:
                return json.loads(err_body)
            except Exception:
                pass
            if he.code in (400, 403):
                break
        except Exception as e:
            logger.debug(f"onboardUser {endpoint} error: {e}")
    return None


def call_load_code_assist(access_token: str, account_email: str) -> Tuple[Optional[dict], Optional[int], str]:
    payload = {"metadata": _STANDARD_IDE_METADATA}
    body = json.dumps(payload).encode("utf-8")
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
        "User-Agent": _AG_USER_AGENT,
        "x-request-source": "local",
    }

    last_err = ""
    for endpoint in _LOAD_CODE_ASSIST_ENDPOINTS:
        try:
            req = urllib.request.Request(endpoint, data=body, headers=headers, method="POST")
            with urllib.request.urlopen(req, timeout=25) as resp:
                resp_data = json.loads(resp.read().decode("utf-8"))
                return resp_data, 200, ""
        except urllib.error.HTTPError as he:
            err_body = he.read().decode("utf-8", errors="replace")
            logger.debug(f"loadCodeAssist {endpoint} HTTP {he.code}: {err_body[:250]}")
            try:
                err_json = json.loads(err_body)
                return err_json, he.code, err_body
            except Exception:
                pass
            last_err = f"HTTP {he.code}: {err_body[:150]}"
            if he.code == 403:
                return None, 403, err_body
        except Exception as e:
            logger.debug(f"loadCodeAssist {endpoint} error: {e}")
            last_err = str(e)
    return None, None, last_err


def extract_validation_url(data: Optional[dict], raw_err: str = "") -> Optional[str]:
    if isinstance(data, dict):
        ineligible = data.get("ineligibleTiers", [])
        for tier in ineligible:
            if tier.get("reasonCode") == "VALIDATION_REQUIRED" and tier.get("validationUrl"):
                return tier.get("validationUrl")
            if tier.get("validationUrl"):
                return tier.get("validationUrl")

        error_obj = data.get("error", {})
        if isinstance(error_obj, dict):
            details = error_obj.get("details", [])
            for det in details:
                if isinstance(det, dict) and det.get("validationUrl"):
                    return det.get("validationUrl")

    if raw_err:
        match = re.search(r'https://accounts\.google\.com/signin/continue[^\s"\'\\\}]+', raw_err)
        if match:
            return match.group(0)
    return None


def _emit_event(event_callback, event_type: str, **payload) -> None:
    if not event_callback:
        return
    try:
        event_callback({"type": event_type, **payload})
    except Exception:
        pass


def handle_phone_validation_challenge(
    driver,
    account: Account,
    validation_url: str,
    access_token: str,
    refresh_token: str,
    settings,
    event_callback=None,
    cancel_event=None,
) -> Tuple[VerificationStatus, str, dict]:
    clean_url = validation_url
    if clean_url.endswith("&authuser"):
        clean_url = clean_url + "=0"
    elif "&authuser=" not in clean_url:
        clean_url = clean_url + "&authuser=0"

    wait_seconds = getattr(settings, "challenge_timeout_seconds", 120) or 120

    logger.warning(
        f"[VALIDATION_REQUIRED] Phone verification required for {account.email}. "
        f"Waiting up to {wait_seconds}s for resolution..."
    )

    print("\n" + "=" * 70)
    print(f"[!] ACTION REQUIRED: PHONE VERIFICATION REQUIRED FOR: {account.email}")
    print("=" * 70)
    print("[*] Google account security check requires a one-time phone verification")
    print("[*] to unlock Antigravity / Gemini Code Assist standard-tier access.")
    print("")
    print(f"[*] Validation URL:\n    {clean_url}\n")
    if settings.browser_headless:
        print("[!] Headless mode detected. Please open the URL above in your browser")
        print("    to complete phone verification.")
    else:
        print("[*] The verification page is opening in your Chrome browser window.")
        print("[*] Please complete the on-screen phone verification steps in Chrome.")
        print("    Upon completion, Google will redirect to:")
        print(f"    {_AUTH_SUCCESS_LANDING_PAGE}")
    print(f"[*] The suite will automatically monitor and retry (Timeout: {wait_seconds}s)...")
    print("=" * 70 + "\n")

    _emit_event(
        event_callback,
        "challenge_required",
        challenge_type="phone_validation",
        email=account.email,
        validation_url=clean_url,
        timeout_seconds=wait_seconds,
        elapsed_seconds=0,
        message="Phone verification required to unlock Antigravity access.",
    )

    if not settings.browser_headless:
        try:
            ensure_active_window(driver)
            driver.get(clean_url)
        except Exception as e:
            logger.debug(f"Error loading validation URL in browser: {e}")

    from auth.phone_verifier import PhoneValidationHandler
    pv_handler = PhoneValidationHandler(driver)

    start_time = time.time()
    last_logged = 0
    last_api_poll = 0
    landing_page_reached = False
    sent_qr_payload = False

    try:
        while time.time() - start_time < wait_seconds:
            if cancel_event and cancel_event.is_set():
                logger.info(f"[CANCELLED] Phone validation cancelled for {account.email}.")
                return (
                    VerificationStatus.VALIDATION_REQUIRED,
                    "Phone verification cancelled by user.",
                    {},
                )

            if not settings.browser_headless:
                ensure_active_window(driver)
                curr_url = current_url(driver)

                if pv_handler.is_success_url(curr_url):
                    logger.info(f"[OK] Phone verification landing page reached for {account.email}!")
                    print(f"\n[OK] Authorization success page confirmed for {account.email}!")
                    landing_page_reached = True
                    break

                pv_handler.click_consent_or_next()

                qr_details = pv_handler.extract_qr_challenge()
                if qr_details:
                    if not sent_qr_payload and (qr_details.get("image_base64") or qr_details.get("deep_link")):
                        sent_qr_payload = True
                        _emit_event(
                            event_callback,
                            "challenge_required",
                            challenge_type="qr_code",
                            email=account.email,
                            qr_image_base64=qr_details.get("image_base64", ""),
                            deep_link=qr_details.get("deep_link", ""),
                            validation_url=clean_url,
                            page_url=qr_details.get("page_url") or clean_url,
                            timeout_seconds=wait_seconds,
                            elapsed_seconds=int(time.time() - start_time),
                            message="Scan the QR code or open the direct verification link on your phone.",
                        )
                    if qr_details.get("deep_link"):
                        elapsed = int(time.time() - start_time)
                        if elapsed > 0 and elapsed % 20 == 0 and elapsed != last_logged:
                            print(f"\n[!] Direct Device Verification Link: {qr_details['deep_link']}")
                            print(f"[*] Open link on your phone camera or mobile browser to verify.\n")
                            last_logged = elapsed

                if ("signin/continue" not in curr_url and "signin/challenge" not in curr_url):
                    try:
                        _parsed = urllib.parse.urlparse(curr_url)
                        _hp = _parsed.netloc + _parsed.path
                    except Exception:
                        _hp = curr_url
                    if any(
                        marker in _hp
                        for marker in ["developers.google.com", "myaccount.google.com", "cloud.google.com"]
                    ):
                        logger.info(f"[OK] Redirected away from validation challenge: {curr_url}")
                        landing_page_reached = True
                        break

            now = time.time()
            if now - last_api_poll >= 15:
                last_api_poll = now
                logger.debug(f"Checking server-side verification status for {account.email}...")
                poll_data, poll_status, _ = call_load_code_assist(access_token, account.email)
                if poll_data:
                    allowed = poll_data.get("allowedTiers", [])
                    inelig = poll_data.get("ineligibleTiers", [])
                    has_val = any(t.get("reasonCode") == "VALIDATION_REQUIRED" for t in inelig)
                    if allowed and not has_val:
                        logger.info(f"[OK] Server-side verification confirmed during poll for {account.email}!")
                        landing_page_reached = True
                        break

            elapsed = int(time.time() - start_time)
            if elapsed > 0 and elapsed % 15 == 0 and elapsed != last_logged:
                print(f"[*] Still waiting for phone verification completion... ({elapsed}/{wait_seconds}s)")
                last_logged = elapsed

            if cancel_event:
                if cancel_event.wait(timeout=1.0):
                    continue
            else:
                time.sleep(1.0)
    finally:
        _emit_event(event_callback, "challenge_resolved", challenge_type="phone_validation", email=account.email)

    print(f"\n[*] Re-evaluating Antigravity tiers for {account.email}...")
    call_onboard_user(access_token, account.email)
    time.sleep(1.0)

    res_data, status_code, err_msg = call_load_code_assist(access_token, account.email)
    if res_data:
        allowed_tiers = res_data.get("allowedTiers", [])
        ineligible_tiers = res_data.get("ineligibleTiers", [])
        has_validation = any(t.get("reasonCode") == "VALIDATION_REQUIRED" for t in ineligible_tiers)

        if allowed_tiers and not has_validation:
            tier_names = ", ".join(t.get("name", "") for t in allowed_tiers)
            print(f"[SUCCESS] Antigravity access unlocked for {account.email}! Tiers: {tier_names}\n")
            if settings.auto_register_9router and refresh_token:
                try:
                    from auth.db_sync import NineRouterDbSync
                    NineRouterDbSync().sync_account(account.email, access_token, refresh_token)
                except Exception as dbe:
                    logger.warning(f"Failed to sync {account.email} to 9router: {dbe}")

            return (
                VerificationStatus.SUCCESS_VERIFIED,
                f"Antigravity API confirmed access after phone verification. Tiers: {tier_names}",
                {"access_token": access_token, "refresh_token": refresh_token or ""},
            )

    if not landing_page_reached:
        print(f"[TIMEOUT] Phone verification timed out after {wait_seconds}s for {account.email}.\n")
        return (
            VerificationStatus.VALIDATION_REQUIRED,
            f"Phone verification challenge (VALIDATION_REQUIRED) timed out. Complete via: {clean_url}",
            {},
        )
    else:
        return (
            VerificationStatus.ACCESS_FORBIDDEN,
            "Phone verification submitted, but standard-tier quota remains locked on server.",
            {},
        )


class _Waiter:
    def __init__(self):
        self.event = threading.Event()
        self.code: Optional[str] = None


class OAuthCallbackRouter:
    def __init__(self, host: str = "127.0.0.1", port: int = _AG_REDIRECT_PORT):
        self.host = host
        self.port = port
        self._lock = threading.Lock()
        self._waiters: Dict[str, _Waiter] = {}
        self._server: Optional[ThreadingHTTPServer] = None
        self._thread: Optional[threading.Thread] = None

    def register(self, state: Optional[str] = None) -> Tuple[str, _Waiter]:
        token = state or secrets.token_urlsafe(16)
        waiter = _Waiter()
        with self._lock:
            self._ensure_started_locked()
            self._waiters[token] = waiter
        return token, waiter

    def unregister(self, state: str) -> None:
        server_to_close = None
        with self._lock:
            self._waiters.pop(state, None)
            if not self._waiters and self._server is not None:
                server_to_close = self._server
                self._server = None
                self._thread = None
        if server_to_close is not None:
            try:
                server_to_close.shutdown()
                server_to_close.server_close()
            except Exception:
                pass

    def _dispatch_code(self, state: Optional[str], code: str) -> bool:
        with self._lock:
            if state and state in self._waiters:
                waiter = self._waiters[state]
                waiter.code = code
                waiter.event.set()
                return True
            if not state and len(self._waiters) == 1:
                waiter = next(iter(self._waiters.values()))
                waiter.code = code
                waiter.event.set()
                return True
            return False

    def _ensure_started_locked(self) -> None:
        if self._server is not None:
            return
        router = self

        class _CallbackHandler(BaseHTTPRequestHandler):
            def do_GET(self):
                parsed = urllib.parse.urlparse(self.path)
                params = urllib.parse.parse_qs(parsed.query)
                code = params.get("code", [None])[0]
                state = params.get("state", [None])[0]
                if code and router._dispatch_code(state, code):
                    self.send_response(200)
                    self.send_header("Content-Type", "text/html")
                    self.end_headers()
                    self.wfile.write(b"<html><body><h2>Auth complete. You may close this tab.</h2></body></html>")
                elif code:
                    self.send_response(400)
                    self.end_headers()
                    self.wfile.write(b"Unknown or missing OAuth state.")
                else:
                    self.send_response(400)
                    self.end_headers()
                    self.wfile.write(b"No code received.")

            def log_message(self, format, *args):
                pass

        server = ThreadingHTTPServer((self.host, self.port), _CallbackHandler)
        server.daemon_threads = True
        self._server = server
        self._thread = threading.Thread(target=server.serve_forever, daemon=True)
        self._thread.start()


_OAUTH_ROUTER_INSTANCE: Optional[OAuthCallbackRouter] = None
_OAUTH_ROUTER_LOCK = threading.Lock()


def get_oauth_callback_router() -> OAuthCallbackRouter:
    global _OAUTH_ROUTER_INSTANCE
    with _OAUTH_ROUTER_LOCK:
        if _OAUTH_ROUTER_INSTANCE is None:
            _OAUTH_ROUTER_INSTANCE = OAuthCallbackRouter()
        return _OAUTH_ROUTER_INSTANCE


def verify_via_cloudcode_api(
    driver, account: Account, settings, event_callback=None, cancel_event=None
) -> Tuple[VerificationStatus, str, dict]:
    captured_code: list = []
    client_id = os.environ.get("AG_CLIENT_ID", "") or _AG_CLIENT_ID
    client_secret = os.environ.get("AG_CLIENT_SECRET", "") or _AG_CLIENT_SECRET

    router = get_oauth_callback_router()
    try:
        oauth_state, waiter = router.register()
    except OSError as e:
        return VerificationStatus.ERROR, f"Cannot bind callback port {_AG_REDIRECT_PORT}: {e}", {}

    oauth_url = (
        "https://accounts.google.com/o/oauth2/v2/auth?"
        + urllib.parse.urlencode({
            "client_id": client_id,
            "redirect_uri": _AG_REDIRECT_URI,
            "response_type": "code",
            "scope": _AG_SCOPES,
            "access_type": "offline",
            "prompt": "consent",
            "login_hint": account.email,
            "state": oauth_state,
            "hl": "en",
        })
    )

    try:
        logger.info(f"Navigating to Antigravity OAuth consent for: {account.email}")
        ensure_active_window(driver)
        driver.get(oauth_url)

        deadline = time.time() + 60
        while time.time() < deadline:
            if cancel_event and cancel_event.is_set():
                return VerificationStatus.ERROR, "Verification cancelled by user", {}

            if waiter.event.is_set() and waiter.code:
                captured_code.append(waiter.code)
                break

            ensure_active_window(driver)
            cur_url = current_url(driver)

            if "code=" in cur_url and "127.0.0.1" in cur_url:
                parsed = urllib.parse.urlparse(cur_url)
                params = urllib.parse.parse_qs(parsed.query)
                code = params.get("code", [None])[0]
                if code:
                    captured_code.append(code)
                break

            if is_verification_error_present(driver):
                return (
                    VerificationStatus.CHALLENGE_REQUIRED,
                    "Google verification blocked: too many unsuccessful attempts or device/phone cannot be used (try again later)",
                    {},
                )

            if is_qr_challenge_present(driver):
                resolved = wait_for_qr_challenge_resolution(
                    driver,
                    account.email,
                    settings,
                    event_callback=event_callback,
                    cancel_event=cancel_event,
                )
                if not resolved:
                    if is_verification_error_present(driver):
                        return (
                            VerificationStatus.CHALLENGE_REQUIRED,
                            "Google verification blocked: too many unsuccessful attempts or device/phone cannot be used (try again later)",
                            {},
                        )
                    return (
                        VerificationStatus.CHALLENGE_REQUIRED,
                        "QR code verification challenge timed out during OAuth consent flow",
                        {},
                    )
                deadline = time.time() + 30
                continue

            if is_bot_challenge_present(driver):
                resolved = wait_for_bot_challenge_resolution(
                    driver,
                    account.email,
                    settings,
                    event_callback=event_callback,
                    cancel_event=cancel_event,
                    stop_condition=lambda: waiter.event.is_set() and bool(waiter.code),
                )
                if not resolved:
                    if is_verification_error_present(driver):
                        return (
                            VerificationStatus.CHALLENGE_REQUIRED,
                            "Google verification blocked: too many unsuccessful attempts or device/phone cannot be used (try again later)",
                            {},
                        )
                    return (
                        VerificationStatus.CHALLENGE_REQUIRED,
                        "reCAPTCHA verification challenge timed out during OAuth consent flow",
                        {},
                    )
                deadline = time.time() + 30
                continue

            is_challenge_page = "signin/v2/challenge" in cur_url or "/challenge/" in cur_url
            if not is_challenge_page and not is_bot_challenge_present(driver):
                try:
                    clickable_elements = driver.find_elements(
                        By.CSS_SELECTOR, "button, [role='button'], input[type='submit']"
                    )
                    for el in clickable_elements:
                        txt = (el.text or el.get_attribute("value") or "").strip().lower()
                        target_phrases = [
                            "sign in",
                            "mag-sign in",
                            "mag sign in",
                            "continue",
                            "magpatuloy",
                            "allow",
                            "payagan",
                            "i agree",
                            "sumang-ayon",
                            "accept",
                            "tanggapin",
                            "get started",
                            "magsimula",
                            "next",
                            "susunod",
                        ]
                        if any(p in txt for p in target_phrases) and "cancel" not in txt and "kanselahin" not in txt:
                            logger.info(f"Clicking OAuth consent element: '{el.text or txt}'")
                            safe_click(driver, el)
                            time.sleep(1.5)
                            break
                except Exception:
                    pass

            if waiter.event.wait(timeout=0.5):
                if waiter.code:
                    captured_code.append(waiter.code)
                    break

    except Exception as e:
        return VerificationStatus.ERROR, f"OAuth navigation error: {e}", {}
    finally:
        router.unregister(oauth_state)

    if not captured_code:
        return VerificationStatus.ERROR, "OAuth authorization code not captured (timeout or user did not consent)", {}

    try:
        token_body = urllib.parse.urlencode({
            "client_id": client_id,
            "client_secret": client_secret,
            "code": captured_code[0],
            "grant_type": "authorization_code",
            "redirect_uri": _AG_REDIRECT_URI,
        }).encode("utf-8")
        token_req = urllib.request.Request(
            "https://oauth2.googleapis.com/token",
            data=token_body,
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            method="POST",
        )
        with urllib.request.urlopen(token_req, timeout=15) as resp:
            token_data = json.loads(resp.read().decode("utf-8"))
        access_token: str = token_data.get("access_token") or ""
        refresh_token: str = token_data.get("refresh_token") or ""
        if not access_token:
            return VerificationStatus.ERROR, "Token exchange succeeded but no access_token returned", {}
        logger.info(f"Access token obtained for: {account.email}")
    except Exception as e:
        return VerificationStatus.ERROR, f"Token exchange failed: {e}", {}

    logger.info(f"Initiating standard-tier onboarding for: {account.email}")
    call_onboard_user(access_token, account.email)

    logger.info(f"Querying loadCodeAssist for: {account.email}")
    response_data, status_code, err_msg = call_load_code_assist(access_token, account.email)

    if response_data:
        allowed_tiers = response_data.get("allowedTiers", [])
        ineligible = response_data.get("ineligibleTiers", [])

        val_url = extract_validation_url(response_data)
        if val_url:
            logger.info(f"VALIDATION_REQUIRED detected for {account.email}. Opening phone verification handler...")
            return handle_phone_validation_challenge(
                driver,
                account,
                val_url,
                access_token,
                refresh_token,
                settings,
                event_callback=event_callback,
                cancel_event=cancel_event,
            )

        if allowed_tiers:
            tier_names = ", ".join(t.get("name", "") for t in allowed_tiers)
            if settings.auto_register_9router and refresh_token:
                try:
                    from auth.db_sync import NineRouterDbSync
                    NineRouterDbSync().sync_account(account.email, access_token, refresh_token)
                except Exception as dbe:
                    logger.warning(f"Failed to sync {account.email} to 9router: {dbe}")

            return (
                VerificationStatus.SUCCESS_VERIFIED,
                f"Antigravity API confirmed access. Tiers: {tier_names}",
                {"access_token": access_token, "refresh_token": refresh_token or ""},
            )

        reason = ineligible[0].get("reasonMessage", "No allowed tiers") if ineligible else "No allowed tiers"
        return VerificationStatus.ACCESS_FORBIDDEN, f"Antigravity access denied: {reason[:120]}", {}

    val_url = extract_validation_url(None, err_msg)
    if val_url:
        logger.info(f"VALIDATION_REQUIRED detected from error payload for {account.email}. Opening handler...")
        return handle_phone_validation_challenge(
            driver,
            account,
            val_url,
            access_token,
            refresh_token,
            settings,
            event_callback=event_callback,
            cancel_event=cancel_event,
        )

    if status_code == 403:
        logger.warning(f"Antigravity API 403 for {account.email}: {err_msg[:200]}")
        return (
            VerificationStatus.ACCESS_FORBIDDEN,
            "Antigravity access forbidden (account not whitelisted or enrolled)",
            {},
        )

    return VerificationStatus.ERROR, f"API error: {err_msg[:120]}", {}
