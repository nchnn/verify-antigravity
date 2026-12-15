import re
import json
import time
import threading
import concurrent.futures
from datetime import datetime
from pathlib import Path
from typing import Optional

from config.settings import get_settings
from domain.models import VerificationStatus
from auth.token_extractor import TokenExtractor
from auth.profile_extractor import ProfileCookieExtractor


def email_already_extracted(email: str, settings) -> bool:
    try:
        from storage.database import get_app_db
        entry = get_app_db(settings).get_token(email)
        if not entry:
            return False

        at = entry.get("accessToken", "")
        if at and at.startswith("ya29."):
            cookie_dict = entry.get("cookie_dict", {})
            has_cookies = bool(cookie_dict.get("SAPISID") or cookie_dict.get("SID") or entry.get("cookies"))
            return has_cookies

        cookie_dict = entry.get("cookie_dict", {})
        if cookie_dict.get("SAPISID") or cookie_dict.get("SID"):
            return True

        return False
    except Exception:
        return False


def profile_exists(email: str, settings) -> bool:
    safe_name = re.sub(r"[^a-zA-Z0-9_.-]", "_", email.lower())
    profile_dir = settings.profiles_dir / safe_name
    return profile_dir.exists()


def force_kill_chrome(automation_only: bool = True) -> int:
    killed = 0
    settings = get_settings()
    try:
        import psutil
        profiles_marker = str(settings.profiles_dir).replace("\\", "/").lower()
        targets = {}
        for proc in psutil.process_iter(["pid", "name", "cmdline"]):
            try:
                name = (proc.info.get("name") or "").lower()
                if not name:
                    continue
                matched = False
                if not automation_only:
                    matched = "chrome" in name
                else:
                    if "chromedriver" in name:
                        matched = True
                    elif "chrome" in name:
                        cmdline_norm = " ".join(proc.info.get("cmdline") or []).replace("\\", "/").lower()
                        if profiles_marker in cmdline_norm or "undetected_chromedriver" in cmdline_norm:
                            matched = True
                if matched:
                    targets[proc.pid] = proc
                    try:
                        for child in proc.children(recursive=True):
                            targets[child.pid] = child
                    except (psutil.NoSuchProcess, psutil.AccessDenied):
                        pass
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                pass

        killed_procs = []
        for proc in targets.values():
            try:
                proc.kill()
                killed += 1
                killed_procs.append(proc)
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                pass
        if killed_procs:
            psutil.wait_procs(killed_procs, timeout=0.5)
        if killed:
            print(f"[~] Killed {killed} lingering Chrome process(es).")
            time.sleep(0.15)
    except ImportError:
        pass

    try:
        if settings.profiles_dir.exists():
            for child_dir in settings.profiles_dir.iterdir():
                if not child_dir.is_dir():
                    continue
                for lock_file in ["SingletonLock", "SingletonCookie", "SingletonSocket"]:
                    lock_path = child_dir / lock_file
                    if lock_path.exists():
                        try:
                            lock_path.unlink()
                        except Exception:
                            pass
    except Exception:
        pass

    return killed


def launch_driver_with_timeout(browser_manager, account, timeout: int, cancel_event=None):
    done_event = threading.Event()
    result_box: dict = {"driver": None, "error": None}

    def _runner():
        try:
            drv = browser_manager.create_driver(account)
            if cancel_event and cancel_event.is_set():
                try:
                    if hasattr(browser_manager, "force_kill"):
                        browser_manager.force_kill()
                    else:
                        browser_manager.close()
                except Exception:
                    pass
                return
            result_box["driver"] = drv
        except Exception as exc:
            result_box["error"] = exc
        finally:
            done_event.set()

    threading.Thread(target=_runner, daemon=True).start()

    deadline = time.time() + max(0.0, float(timeout))
    while not done_event.is_set():
        if cancel_event and cancel_event.is_set():
            try:
                if hasattr(browser_manager, "force_kill"):
                    browser_manager.force_kill()
            except Exception:
                pass
            raise InterruptedError("Chrome launch cancelled by user")

        remaining = deadline - time.time()
        if remaining <= 0:
            raise TimeoutError(
                f"Chrome launch timed out after {timeout}s - process may be stuck or locked."
            )
        done_event.wait(timeout=min(0.2, remaining))

    if cancel_event and cancel_event.is_set():
        try:
            if hasattr(browser_manager, "force_kill"):
                browser_manager.force_kill()
        except Exception:
            pass
        raise InterruptedError("Chrome launch cancelled by user")

    if result_box["error"] is not None:
        raise result_box["error"]
    return result_box["driver"]


def try_dpapi_extract(account_email: str, settings, extractor: TokenExtractor) -> bool:
    safe_name = re.sub(r"[^a-zA-Z0-9_.-]", "_", account_email.lower())
    profile_dir = settings.profiles_dir / safe_name

    if not profile_dir.exists():
        return False

    print(f"[*] Inspecting profile and decrypting cookies for: {account_email}")
    pe = ProfileCookieExtractor(profile_dir)
    cookie_dict = pe.extract_cookies()

    if not cookie_dict:
        print(f"[~] Profile directory exists for {account_email}, but no active Google session found in SQLite. Sign-in required.")
        return False

    cookie_header = pe.build_cookie_header(cookie_dict)

    all_auth_cookie_names = [
        "SAPISID", "SID", "__Secure-1PSID", "__Secure-3PSID", "SSID", "HSID",
        "APISID", "__Secure-1PAPISID", "__Secure-3PAPISID", "SIDCC",
        "__Secure-1PSIDCC", "__Secure-3PSIDCC", "__Secure-1PSIDTS",
        "__Secure-3PSIDTS", "LSID", "OSID", "__Secure-OSID",
        "__Host-1PLSID", "__Host-3PLSID", "__Host-GAPS", "__Host-GAPSTS",
    ]
    tokens = {
        f"COOKIE_{k}": v
        for k, v in cookie_dict.items()
        if k in all_auth_cookie_names
    }

    session_info = {
        "email": account_email,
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

    extractor.save_session(session_info)
    print(
        f"[OK] Direct profile extraction successful: {len(cookie_dict)} cookies saved "
        f"for {account_email} (Chrome launch bypassed!)"
    )
    print(
        f"[~] NOTE: OAuth tokens (accessToken/refreshToken) are NOT in the Chrome profile. "
        f"9router / OmniRoute needs a browser OAuth flow to obtain them."
    )
    return True


def _emit_step(event_callback, email: str, step: str, detail: str = "", worker_slot: Optional[int] = None) -> None:
    if not event_callback:
        return
    try:
        payload: dict = {"type": "step", "email": email, "step": step, "detail": detail}
        if worker_slot is not None:
            payload["worker_slot"] = worker_slot
        event_callback(payload)
    except Exception:
        pass


_BROWSER_CLOSED_MARKERS = (
    "no such window",
    "target window already closed",
    "invalid session id",
    "not connected to devtools",
    "chrome not reachable",
    "web view not found",
    "disconnected",
    "tab crashed",
    "session deleted",
    "browser has closed",
    "forcibly closed",
    "connection refused",
    "winerror 10054",
    "winerror 10061",
)


def _is_browser_closed_error(message: str) -> bool:
    if not message:
        return False
    lowered = str(message).lower()
    return any(marker in lowered for marker in _BROWSER_CLOSED_MARKERS)


def _cleanup_incomplete_profile(browser_manager, email: str, settings) -> bool:
    if not getattr(settings, "auto_delete_incomplete_profiles", True):
        return False
    if email_already_extracted(email, settings):
        return False
    try:
        return bool(browser_manager.delete_profile(email))
    except Exception:
        return False


def process_account(
    account,
    browser_manager,
    auditor,
    loader,
    extractor,
    extract_tokens: bool = True,
    skipped_credentials: list = None,
    auto_sync_9router: Optional[bool] = None,
    event_callback=None,
    cancel_event=None,
    worker_slot: Optional[int] = None,
    auto_focus_on_challenge: Optional[bool] = None,
):
    settings = browser_manager.settings
    sync_9router_enabled = settings.auto_register_9router if auto_sync_9router is None else auto_sync_9router
    focus_enabled = (
        getattr(settings, "auto_focus_on_challenge", True)
        if auto_focus_on_challenge is None
        else auto_focus_on_challenge
    )
    slot_idx = getattr(browser_manager, "worker_slot", 0) if worker_slot is None else worker_slot
    max_retries = settings.max_retries_per_account
    launch_timeout = settings.chrome_launch_timeout_seconds

    def _wrapped_event_callback(event: dict):
        payload = dict(event)
        if worker_slot is not None or "worker_slot" not in payload:
            payload.setdefault("worker_slot", slot_idx)
        etype = payload.get("type")
        if etype == "challenge_required" and focus_enabled and not browser_manager.headless:
            browser_manager.bring_to_front()
        elif etype == "challenge_resolved" and getattr(browser_manager, "window_mode", "") == "background":
            browser_manager.send_to_background()
        if event_callback:
            event_callback(payload)

    existing_refresh_token = ""
    candidate_access_token = ""
    candidate_refresh_token = ""
    candidate_project_id = "aicode-consumers"
    candidate_detail = ""

    _emit_step(_wrapped_event_callback, account.email, "token_check", "Checking stored tokens", slot_idx)
    if email_already_extracted(account.email, settings):
        is_valid, detail = extractor.validate_and_refresh_stored_token(account.email)
        if is_valid:
            candidate_detail = detail
            try:
                from storage.database import get_app_db
                entry = get_app_db(settings).get_token(account.email) or {}
                candidate_access_token = entry.get("accessToken", "")
                candidate_refresh_token = entry.get("refreshToken", "")
            except Exception:
                pass
        else:
            print(f"[~] Stored token stale for {account.email}: {detail}")

    if not candidate_access_token and sync_9router_enabled:
        try:
            from auth.db_sync import NineRouterDbSync
            nr_sync = NineRouterDbSync()
            nr_entry = nr_sync.get_connection_tokens(account.email)
            if nr_entry:
                nr_at = nr_entry.get("accessToken") or ""
                nr_rt = nr_entry.get("refreshToken") or ""
                nr_proj = nr_entry.get("projectId") or "aicode-consumers"
                if nr_at and nr_at.startswith("ya29."):
                    ok_at, remaining = extractor.validate_token(nr_at)
                    if ok_at:
                        candidate_access_token = nr_at
                        candidate_refresh_token = nr_rt
                        candidate_project_id = nr_proj
                        candidate_detail = f"9router access token valid (expires in {remaining}s)"
                if not candidate_access_token and nr_rt:
                    new_at, new_rt = extractor.refresh_access_token(nr_rt)
                    if new_at:
                        candidate_access_token = new_at
                        candidate_refresh_token = new_rt or nr_rt
                        candidate_project_id = nr_proj
                        candidate_detail = "9router token refreshed"
                        nr_sync.sync_account(
                            email=nr_entry.get("email") or account.email,
                            access_token=candidate_access_token,
                            refresh_token=candidate_refresh_token,
                            project_id=nr_proj,
                        )
        except Exception:
            pass

    if candidate_access_token:
        from auth.cloudcode_client import check_antigravity_quota_health
        health_status, _, health_detail = check_antigravity_quota_health(
            candidate_access_token, candidate_project_id
        )
        if health_status == "healthy":
            print(f"[OK] SKIPPING Chrome - {candidate_detail} ({health_detail}): {account.email}")
            auditor.log_status(
                email=account.email,
                status=VerificationStatus.ALREADY_VERIFIED,
                details=f"Token validated/refreshed - Chrome not launched. {candidate_detail}",
                duration_seconds=0.0,
            )
            loader.remove_account(account.email)
            _emit_step(_wrapped_event_callback, account.email, "done", candidate_detail, slot_idx)
            return
        elif health_status == "validation_required":
            print(
                f"[~] OAuth token valid for {account.email}, but Antigravity returned 403 VALIDATION_REQUIRED "
                f"— launching Chrome for verification..."
            )
            existing_refresh_token = candidate_refresh_token
        else:
            print(
                f"[~] Antigravity health check failed for {account.email} ({health_detail}) "
                f"— proceeding to Chrome OAuth..."
            )
    elif email_already_extracted(account.email, settings):
        print(f"[~] Proceeding to Chrome OAuth for fresh extraction...")

    _emit_step(_wrapped_event_callback, account.email, "dpapi_check", "Checking Chrome profile cookies", slot_idx)
    if extract_tokens and not sync_9router_enabled and profile_exists(account.email, settings):
        dpapi_ok = try_dpapi_extract(account.email, settings, extractor)
        if dpapi_ok:
            auditor.log_status(
                email=account.email,
                status=VerificationStatus.ALREADY_VERIFIED,
                details="Cookies extracted from Chrome profile via DPAPI (no browser launched). OAuth tokens still needed for 9router.",
                duration_seconds=0.0,
            )
            _emit_step(_wrapped_event_callback, account.email, "done", "DPAPI cookies extracted", slot_idx)
            return

    from core.browser import kill_profile_chrome

    last_error = "Unknown error"
    last_error_is_timeout = False
    browser_closed_by_user = False
    for attempt in range(1, max_retries + 1):
        if cancel_event and cancel_event.is_set():
            _emit_step(_wrapped_event_callback, account.email, "done", "Cancelled by user", slot_idx)
            return

        start_time = time.time()
        driver = None
        target_profile = browser_manager.get_profile_path(account.email)

        try:
            if attempt > 1:
                print(f"[RETRY] Retry {attempt}/{max_retries} for: {account.email}")
                kill_profile_chrome(target_profile)
                if cancel_event:
                    if cancel_event.wait(timeout=1.5):
                        break
                else:
                    time.sleep(1.5)

            _emit_step(_wrapped_event_callback, account.email, "chrome_launch", f"Launching Chrome (attempt {attempt}/{max_retries})", slot_idx)
            driver = launch_driver_with_timeout(
                browser_manager, account, launch_timeout, cancel_event=cancel_event
            )

            _emit_step(_wrapped_event_callback, account.email, "google_login", "Signing into Google & verifying Antigravity", slot_idx)
            from auth.google_auth import GoogleAuthVerifier
            verifier = GoogleAuthVerifier(driver)
            login_kwargs = {
                "event_callback": _wrapped_event_callback,
                "cancel_event": cancel_event,
            }
            if existing_refresh_token:
                login_kwargs["existing_refresh_token"] = existing_refresh_token
            status, details, token_data = verifier.login_and_verify(
                account,
                **login_kwargs,
            )
            duration = time.time() - start_time

            if status not in (VerificationStatus.SUCCESS_VERIFIED, VerificationStatus.ALREADY_VERIFIED):
                if cancel_event and cancel_event.is_set():
                    _cleanup_incomplete_profile(browser_manager, account.email, settings)
                    _emit_step(_wrapped_event_callback, account.email, "done", "Cancelled by user", slot_idx)
                    return
                if status == VerificationStatus.ERROR and _is_browser_closed_error(details):
                    auditor.log_status(
                        email=account.email,
                        status=status,
                        details=details,
                        duration_seconds=duration,
                    )
                    _cleanup_incomplete_profile(browser_manager, account.email, settings)
                    _emit_step(_wrapped_event_callback, account.email, "done", details, slot_idx)
                    return

            auditor.log_status(
                email=account.email,
                status=status,
                details=details,
                duration_seconds=duration,
            )

            if status in (VerificationStatus.SUCCESS_VERIFIED, VerificationStatus.ALREADY_VERIFIED):
                if extract_tokens and driver:
                    try:
                        _emit_step(_wrapped_event_callback, account.email, "token_extract", "Extracting tokens & cookies", slot_idx)
                        session_info = extractor.extract_session_data(driver, account.email, token_data=token_data)
                        extractor.save_session(session_info)
                        print(f"[*] Tokens & cookies extracted: {account.email} -> SQLite (verified_tokens)")
                        if sync_9router_enabled and token_data and token_data.get("refresh_token"):
                            _emit_step(_wrapped_event_callback, account.email, "db_sync", "Syncing to 9router SQLite", slot_idx)
                            from auth.db_sync import NineRouterDbSync
                            synced = NineRouterDbSync().sync_account(
                                email=account.email,
                                access_token=token_data.get("access_token", ""),
                                refresh_token=token_data.get("refresh_token", ""),
                                project_id="aicode-consumers",
                            )
                            if synced:
                                print(f"[OK] Account registered and activated in 9router SQLite: {account.email}")
                    except Exception as ex:
                        print(f"[!] Warning: Token extraction failed for {account.email}: {ex}")

                profile_path = browser_manager.get_profile_path(account.email)
                if profile_path and driver:
                    flushed = browser_manager.flush_and_close(profile_path)
                    if flushed:
                        print(f"[OK] Authentication cookies verified on disk in profile: {account.email}")
                    else:
                        print(f"[~] Cookie flush wait finished for {account.email}")

                removed = loader.remove_account(account.email)
                if removed:
                    print(f"[*] Verified: {account.email} automatically removed from {loader.file_path.name}")

            elif status == VerificationStatus.INVALID_CREDENTIALS:
                browser_manager.close()
                if not email_already_extracted(account.email, settings):
                    browser_manager.delete_profile(account.email)
                if skipped_credentials is not None:
                    skipped_credentials.append(account.email)
                print(f"[SKIP] Skipping {account.email} - {details}")
                print(f"[SKIP] Account kept in {loader.file_path.name} - update the password and re-run.")
                _emit_step(_wrapped_event_callback, account.email, "done", details, slot_idx)
                return

            elif status in (VerificationStatus.ACCESS_FORBIDDEN, VerificationStatus.VALIDATION_REQUIRED) and driver:
                profile_path = browser_manager.get_profile_path(account.email)
                if profile_path:
                    browser_manager.flush_and_close(profile_path)

            _emit_step(_wrapped_event_callback, account.email, "done", details, slot_idx)
            return

        except InterruptedError:
            break

        except TimeoutError as te:
            last_error = str(te)
            last_error_is_timeout = True
            print(f"[!] Chrome launch TIMED OUT on attempt {attempt}/{max_retries} for {account.email}.")
            kill_profile_chrome(target_profile)

        except Exception as e:
            last_error = str(e)
            err_lower = last_error.lower()
            last_error_is_timeout = "timeout" in err_lower or "timed out" in err_lower
            print(f"[!] Error on attempt {attempt}/{max_retries} for {account.email}: {e}")
            if _is_browser_closed_error(last_error):
                browser_closed_by_user = True
                break

        finally:
            if cancel_event and cancel_event.is_set() and hasattr(browser_manager, "force_kill"):
                browser_manager.force_kill()
            else:
                browser_manager.close()

    if cancel_event and cancel_event.is_set():
        _cleanup_incomplete_profile(browser_manager, account.email, settings)
        _emit_step(_wrapped_event_callback, account.email, "done", "Cancelled by user", slot_idx)
        return

    duration = time.time() - start_time if 'start_time' in locals() else 0.0
    if (
        (browser_closed_by_user or not last_error_is_timeout)
        and not email_already_extracted(account.email, settings)
    ):
        if browser_closed_by_user:
            _cleanup_incomplete_profile(browser_manager, account.email, settings)
        else:
            browser_manager.delete_profile(account.email)
    print(f"[FAIL] All {max_retries} attempts failed for {account.email}. Marking as ERROR.")
    auditor.log_status(
        email=account.email,
        status=VerificationStatus.ERROR,
        details=f"Failed after {max_retries} retries. Last error: {last_error}",
        duration_seconds=duration,
    )
    _emit_step(_wrapped_event_callback, account.email, "done", last_error, slot_idx)
