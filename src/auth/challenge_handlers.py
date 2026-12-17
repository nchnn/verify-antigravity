import re
import time
import logging
from typing import Optional, Tuple

from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC

from auth.dom_helpers import (
    ensure_active_window,
    current_url,
    page_source,
    visible_text,
    _fast_find_elements,
    safe_click,
)
from auth.phone_verifier import PhoneValidationHandler
from domain.models import VerificationStatus

logger = logging.getLogger("AntigravityAuditor")

_CHALLENGE_ERROR_URL_RE = re.compile(r"/challenge/(?:[^/?#]+/)?error(?:/|\?|$)")
_VERIFICATION_ERROR_MSG = (
    "Google verification blocked: couldn't verify phone number / "
    "too many unsuccessful attempts or device/phone cannot be used (try again later)"
)


def is_security_rejection_present(driver) -> bool:
    try:
        url = current_url(driver)
        src = page_source(driver)

        if "signin/rejected" in url or "/rejected" in url:
            return True

        reject_phrases = [
            "this browser or app may not be secure",
            "couldn't sign you in",
            "try using a different browser",
        ]
        return any(phrase in src for phrase in reject_phrases)
    except Exception:
        return False


def _is_visible_recaptcha_element(el) -> bool:
    """Return True only when a reCAPTCHA widget is actually visible (not invisible/1px)."""
    if not el.is_displayed():
        return False
    src = el.get_attribute("src")
    if isinstance(src, str) and "size=invisible" in src.lower():
        return False
    size = getattr(el, "size", None)
    if isinstance(size, dict):
        w = size.get("width")
        h = size.get("height")
        if isinstance(w, (int, float)) and isinstance(h, (int, float)) and (w <= 2 or h <= 2):
            return False
    return True


def is_bot_challenge_present(driver) -> bool:
    try:
        if is_verification_error_present(driver):
            return False

        url = current_url(driver)

        if "challenge/recaptcha" in url or "/recaptcha" in url or "/challenge/rc" in url:
            return True

        if is_password_challenge_present(driver) or is_authenticated_session_present(driver):
            return False

        pw_els = _fast_find_elements(driver, By.CSS_SELECTOR, "input[type='password'], input[name='Passwd']")
        if any(el.is_displayed() for el in pw_els):
            return False

        text = visible_text(driver)
        bot_phrases = [
            "confirm you're not a robot",
            "confirm you are not a robot",
            "please verify that you are not a robot",
            "not a robot",
            "type the text you hear or see",
            "enter the text you hear or see",
        ]
        if any(phrase in text for phrase in bot_phrases):
            return True

        recaptcha_els = _fast_find_elements(
            driver,
            By.CSS_SELECTOR,
            "iframe[src*='recaptcha'], iframe[title*='reCAPTCHA' i], #recaptcha, .g-recaptcha",
        )
        if any(_is_visible_recaptcha_element(el) for el in recaptcha_els):
            return True

        captcha_els = _fast_find_elements(driver, By.CSS_SELECTOR, "#captchaimg, input#ca, input[name='ca']")
        if any(el.is_displayed() for el in captcha_els):
            return True

        return False
    except Exception:
        return False


def is_qr_challenge_present(driver) -> bool:
    try:
        url = current_url(driver)
        src = page_source(driver)

        if "challenge/iap/qrcode" in url or "uplevelingstep/selection" in url:
            return True

        qr_phrases = [
            "scan the qr code with your phone",
            "scan the qr code",
            "verify your info to continue",
        ]
        if any(phrase in src for phrase in qr_phrases):
            return True

        return False
    except Exception:
        return False


def is_verification_error_present(driver) -> bool:
    try:
        url = current_url(driver)
        if _CHALLENGE_ERROR_URL_RE.search(url):
            return True

        text = visible_text(driver)
        error_phrases = [
            "we couldn't verify your phone number",
            "couldn't verify your phone number",
            "too many unsuccessful attempts",
            "can't be used for verification",
            "try again later, or use another device or phone number to verify",
            "use a different device or phone number",
        ]
        return any(phrase in text for phrase in error_phrases)
    except Exception:
        return False


def is_account_not_found_present(driver) -> bool:
    try:
        src = page_source(driver)
        return any(
            phrase in src
            for phrase in (
                "couldn't find your google account",
                "couldn't find this account",
                "could not find your google account",
                "no account found",
                "enter a valid email",
            )
        )
    except Exception:
        return False


def is_wrong_password_present(driver) -> bool:
    try:
        src = page_source(driver)
        return "wrong password" in src or "incorrect password" in src
    except Exception:
        return False


def is_too_many_sessions_present(driver) -> bool:
    try:
        url = current_url(driver)
        src = page_source(driver)
        return "toomanysessions" in url or "maximum number of accounts" in src
    except Exception:
        return False


def is_account_chooser_present(driver) -> bool:
    try:
        url = current_url(driver)
        if "accountchooser" in url:
            return True
        src = page_source(driver)
        return ("choose an account" in src or "select an account" in src) and "challenge" not in url
    except Exception:
        return False


def is_password_challenge_present(driver) -> bool:
    try:
        url = current_url(driver)
        return "challenge/pwd" in url or "signin/v2/challenge/pwd" in url
    except Exception:
        return False


def is_authenticated_session_present(driver) -> bool:
    try:
        url = current_url(driver)
        return "myaccount.google.com" in url or "gds.google.com" in url
    except Exception:
        return False


def is_challenge_page_present(driver) -> bool:
    try:
        url = current_url(driver)
        return "signin/v2/challenge" in url or "/challenge/" in url
    except Exception:
        return False


def is_google_session_active(driver, account_email: str) -> bool:
    try:
        if is_authenticated_session_present(driver) or is_account_chooser_present(driver):
            return True
        url = current_url(driver)
        src = page_source(driver)
        if "accounts.google.com" in url and (account_email or "").lower() in src:
            return True
        cdp_result = driver.execute_cdp_cmd("Network.getAllCookies", {})
        existing_cookies = {
            c.get("name"): c.get("value")
            for c in cdp_result.get("cookies", [])
            if c.get("name")
        }
        return any(k in existing_cookies for k in ("SAPISID", "SID", "SSID", "__Secure-1PSID"))
    except Exception:
        return False


def handle_username_recovery_redirect(driver) -> bool:
    try:
        if "usernamerecovery" in current_url(driver):
            driver.get("https://accounts.google.com/signin/v2/identifier?hl=en")
            time.sleep(1.0)
            return True
    except Exception:
        pass
    return False


def is_two_factor_prompt_present(driver) -> bool:
    try:
        src = page_source(driver)
        return any(
            term in src
            for term in (
                "2-step verification",
                "verify it's you",
                "challenge",
                "check your phone",
                "enter the code",
                "confirm your recovery phone",
                "verify your info to continue",
                "scan the qr code",
            )
        )
    except Exception:
        return False


def _emit_event(event_callback, event_type: str, **payload) -> None:
    if not event_callback:
        return
    try:
        event_callback({"type": event_type, **payload})
    except Exception:
        pass


def wait_for_bot_challenge_resolution(
    driver, account_email: str, settings, event_callback=None, cancel_event=None, stop_condition=None
) -> bool:
    if settings.browser_headless:
        logger.error(
            f"[HEADLESS CAPTCHA] 'Confirm you're not a robot' triggered for {account_email} in headless mode. "
            f"Headless mode cannot solve on-screen CAPTCHAs interactively. "
            f"Please run with headed mode (set BROWSER_HEADLESS=false in .env or run without --headless) to solve."
        )
        return False

    wait_seconds = settings.challenge_timeout_seconds

    logger.warning(
        f"[ACTION REQUIRED] 'Confirm you're not a robot' challenge detected for {account_email}. "
        f"Waiting up to {wait_seconds}s for on-screen completion..."
    )
    print("\n" + "!" * 65)
    print(f"[!] ACTION REQUIRED FOR: {account_email}")
    print("[!] Google displayed 'Confirm you're not a robot' (reCAPTCHA).")
    print("[!] Please switch to the Chrome browser window and solve the verification.")
    print(f"[!] The script will automatically continue once completed (timeout: {wait_seconds}s)...")
    print("!" * 65 + "\n")

    _emit_event(
        event_callback,
        "challenge_required",
        challenge_type="recaptcha",
        email=account_email,
        timeout_seconds=wait_seconds,
        elapsed_seconds=0,
        message="Google displayed reCAPTCHA. Switch to the Chrome window to solve it.",
    )

    start_time = time.time()
    last_logged = 0

    try:
        while time.time() - start_time < wait_seconds:
            if cancel_event and cancel_event.is_set():
                logger.info(f"[CANCELLED] Robot challenge wait cancelled for {account_email}.")
                return False

            if stop_condition is not None:
                try:
                    if stop_condition():
                        logger.info(f"[OK] Robot challenge resolved: stop condition met for {account_email}.")
                        return True
                except Exception:
                    pass

            ensure_active_window(driver)
            cur_url = current_url(driver)

            if "127.0.0.1" in cur_url and "code=" in cur_url:
                logger.info(f"[OK] Robot challenge resolved: OAuth callback redirect detected for {account_email}.")
                return True

            try:
                pw_elements = _fast_find_elements(
                    driver, By.CSS_SELECTOR, "input[type='password'], input[name='Passwd']"
                )
                if any(el.is_displayed() for el in pw_elements):
                    logger.info(f"[OK] Robot challenge resolved: Password field encountered for {account_email}.")
                    return True
            except Exception:
                pass

            if is_verification_error_present(driver):
                logger.warning(
                    f"[FAIL] Verification rejected/rate-limited (challenge/iap/error) for {account_email}."
                )
                return False

            if not is_bot_challenge_present(driver):
                logger.info(f"[OK] Robot challenge resolved: page moved away from CAPTCHA for {account_email}.")
                return True

            if any(marker in cur_url for marker in ["myaccount.google.com", "antigravity.google", "checkcookie", "gds.google.com"]):
                logger.info(f"[OK] Robot challenge resolved: Authenticated session detected for {account_email}.")
                return True

            elapsed = int(time.time() - start_time)
            if elapsed > 0 and elapsed % 15 == 0 and elapsed != last_logged:
                print(f"[*] Still waiting for robot verification resolution... ({elapsed}/{wait_seconds}s)")
                last_logged = elapsed

            if cancel_event:
                if cancel_event.wait(timeout=1.5):
                    continue
            else:
                time.sleep(1.5)

        logger.warning(f"[FAIL] Robot challenge timed out after {wait_seconds}s for {account_email}.")
        return False
    finally:
        _emit_event(event_callback, "challenge_resolved", challenge_type="recaptcha", email=account_email)


def wait_for_qr_challenge_resolution(
    driver, account_email: str, settings, event_callback=None, cancel_event=None
) -> bool:
    wait_seconds = settings.challenge_timeout_seconds

    try:
        qr_url = driver.current_url
    except Exception:
        qr_url = "https://accounts.google.com/"

    qr_details = {}
    try:
        qr_details = PhoneValidationHandler(driver).extract_qr_challenge() or {}
    except Exception:
        qr_details = {}

    logger.warning(
        f"[QR CHALLENGE] Google QR-code verification triggered for {account_email}. "
        f"Waiting up to {wait_seconds}s for resolution..."
    )

    print("\n" + "=" * 65)
    print(f"[!] QR CODE VERIFICATION REQUIRED FOR: {account_email}")
    print("=" * 65)
    print("[!] Google needs to verify your device via a QR code.")
    print("")
    if settings.browser_headless:
        print(f"[!] Headless mode detected. Open this URL in your browser:")
        print(f"    {qr_url}")
        print("")
    else:
        print("[!] A QR code is now visible in the Chrome browser window.")
    print("[!] Steps:")
    print("    1. Open your phone's Camera app (or Google app).")
    print("    2. Scan the QR code shown on screen.")
    print("    3. Tap the link that appears on your phone.")
    print("    4. Follow the on-screen instructions on your phone.")
    print("    5. Switch BACK to your computer. The script will auto-continue.")
    print(f"[!] Timeout: {wait_seconds}s")
    print("=" * 65 + "\n")

    _emit_event(
        event_callback,
        "challenge_required",
        challenge_type="qr_code",
        email=account_email,
        qr_image_base64=qr_details.get("image_base64", ""),
        deep_link=qr_details.get("deep_link", ""),
        page_url=qr_details.get("page_url") or qr_url,
        timeout_seconds=wait_seconds,
        elapsed_seconds=0,
        message="Scan the QR code or open the direct verification link on your phone.",
    )

    start_time = time.time()
    last_logged = 0
    pv_handler = PhoneValidationHandler(driver)
    selection_click_attempts = 0
    last_selection_click_at = 0.0
    logged_selection_fallback = False
    scrolled_qr_url = None
    qr_scroll_attempts = 0

    try:
        while time.time() - start_time < wait_seconds:
            if cancel_event and cancel_event.is_set():
                logger.info(f"[CANCELLED] QR challenge wait cancelled for {account_email}.")
                return False

            ensure_active_window(driver)
            cur_url = current_url(driver)
            cur_src = page_source(driver)

            if is_verification_error_present(driver):
                logger.warning(
                    f"[FAIL] QR verification rejected/rate-limited (challenge/iap/error) for {account_email}."
                )
                return False

            if pv_handler.is_verification_selection_page():
                if selection_click_attempts < 2 and (time.time() - last_selection_click_at) >= 4.0:
                    sel_res = pv_handler.select_verification_method(
                        getattr(settings, "verification_method", "qr")
                    )
                    if sel_res == "clicked":
                        selection_click_attempts += 1
                        last_selection_click_at = time.time()
                        continue
                    if sel_res in ("manual", "not_found") and not logged_selection_fallback:
                        logger.info(
                            f"Waiting for manual verification method selection for {account_email} ({sel_res})."
                        )
                        logged_selection_fallback = True
            elif (
                "challenge/iap/qrcode" not in cur_url
                and "scan the qr code" not in cur_src
                and "verify your info to continue" not in cur_src
                and "take a selfie" not in cur_src
                and "uplevelingstep/selection" not in cur_url
            ):
                logger.info(f"[OK] QR challenge resolved: page moved away from QR screen for {account_email}.")
                return True

            auth_markers = [
                "myaccount.google.com",
                "accounts.google.com/checkcookie",
                "gds.google.com",
                "auth_success",
            ]
            if any(marker in cur_url for marker in auth_markers) or (
                "uplevelingstep" in cur_url and "uplevelingstep/selection" not in cur_url
            ):
                logger.info(f"[OK] QR challenge resolved: authenticated page detected for {account_email}.")
                return True

            if pv_handler.is_qr_code_page() and scrolled_qr_url != cur_url and qr_scroll_attempts < 4:
                qr_scroll_attempts += 1
                if pv_handler.scroll_qr_into_view():
                    scrolled_qr_url = cur_url
                    qr_scroll_attempts = 0

            if not qr_details.get("image_base64") and not qr_details.get("deep_link"):
                try:
                    new_qr = PhoneValidationHandler(driver).extract_qr_challenge() or {}
                    if new_qr.get("image_base64") or new_qr.get("deep_link"):
                        qr_details = new_qr
                        _emit_event(
                            event_callback,
                            "challenge_required",
                            challenge_type="qr_code",
                            email=account_email,
                            qr_image_base64=qr_details.get("image_base64", ""),
                            deep_link=qr_details.get("deep_link", ""),
                            page_url=qr_details.get("page_url") or qr_url,
                            timeout_seconds=wait_seconds,
                            elapsed_seconds=int(time.time() - start_time),
                            message="Scan the QR code or open the direct verification link on your phone.",
                        )
                except Exception:
                    pass

            elapsed = int(time.time() - start_time)
            if elapsed > 0 and elapsed % 15 == 0 and elapsed != last_logged:
                print(f"[*] Still waiting for QR code scan... ({elapsed}/{wait_seconds}s)")
                last_logged = elapsed

            if cancel_event:
                if cancel_event.wait(timeout=1.5):
                    continue
            else:
                time.sleep(1.5)

        logger.warning(f"[FAIL] QR challenge timed out after {wait_seconds}s for {account_email}.")
        print(f"[FAIL] QR code verification timed out for {account_email}.")
        return False
    finally:
        _emit_event(event_callback, "challenge_resolved", challenge_type="qr_code", email=account_email)


def wait_for_challenge_resolution(
    driver,
    timeout: int = 60,
    cancel_event=None,
    event_callback=None,
    account_email: str = "",
) -> bool:
    _emit_event(
        event_callback,
        "challenge_required",
        challenge_type="two_factor",
        email=account_email,
        timeout_seconds=timeout,
        elapsed_seconds=0,
        message="Google 2FA or phone prompt detected. Complete verification in Chrome.",
    )
    start_time = time.time()
    try:
        while time.time() - start_time < timeout:
            if cancel_event and cancel_event.is_set():
                return False
            ensure_active_window(driver)
            if is_verification_error_present(driver):
                logger.warning(
                    f"[FAIL] Verification error page detected during 2FA/phone challenge for {account_email}. Exiting immediately."
                )
                return False
            cur_url = driver.current_url.lower()
            if (
                "myaccount.google.com" in cur_url
                or "accounts.google.com/checkcookie" in cur_url
                or "gds.google.com" in cur_url
            ):
                return True
            if cancel_event:
                if cancel_event.wait(timeout=1.5):
                    continue
            else:
                time.sleep(1.5)
        return False
    finally:
        _emit_event(event_callback, "challenge_resolved", challenge_type="two_factor", email=account_email)


def handle_oauth_consent(driver, click_fn=None) -> bool:
    click = click_fn or safe_click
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
                logger.info(f"Clicking consent/activation button: '{el.text or txt}'")
                click(driver, el)
                time.sleep(1.5)
                return True
    except Exception:
        pass
    return False


def handle_too_many_sessions(driver) -> bool:
    if not is_too_many_sessions_present(driver):
        return False
    logger.warning("Max accounts reached in session (toomanysessions). Resetting sessions...")
    try:
        here_link = driver.find_element(By.PARTIAL_LINK_TEXT, "Here")
        here_link.click()
        time.sleep(1.0)
    except Exception:
        try:
            driver.delete_all_cookies()
            driver.get("https://accounts.google.com/signin/v2/identifier?hl=en")
            time.sleep(1.0)
        except Exception:
            pass
    return True


def handle_account_chooser(driver, account_email: str, click_fn=None) -> bool:
    if not is_account_chooser_present(driver):
        return False
    click = click_fn or safe_click
    try:
        target_lower = (account_email or "").strip().lower()
        matched_el = None
        for el in driver.find_elements(By.CSS_SELECTOR, "[data-identifier], [data-email]"):
            ident = (
                (el.get_attribute("data-identifier") or el.get_attribute("data-email") or "")
                .strip()
                .lower()
            )
            if ident == target_lower:
                matched_el = el
                break
        if not matched_el:
            for el in driver.find_elements(By.CSS_SELECTOR, "li, div[role='link'], div[role='button']"):
                if target_lower and target_lower in (el.text or "").lower():
                    matched_el = el
                    break
        if matched_el:
            logger.info(f"Selecting account on accountchooser: {account_email}")
            click(driver, matched_el)
            time.sleep(1.2)
            return True
        for el in driver.find_elements(By.CSS_SELECTOR, "li, div[role='link'], div[role='button'], button"):
            if "use another account" in (el.text or "").lower():
                logger.info("Account not listed on accountchooser; clicking 'Use another account'")
                click(driver, el)
                time.sleep(1.2)
                return True
    except Exception:
        pass
    return False


def handle_active_challenges(
    driver,
    account_email: str,
    settings,
    *,
    event_callback=None,
    cancel_event=None,
    stop_condition=None,
    check_credentials: bool = False,
    check_two_factor: bool = False,
    bot_wait_fn=None,
) -> Tuple[Optional[object], str, bool]:
    if check_credentials:
        if is_account_not_found_present(driver):
            return VerificationStatus.INVALID_CREDENTIALS, "Google account not found", True
        if is_wrong_password_present(driver):
            return VerificationStatus.INVALID_CREDENTIALS, "Incorrect password provided", True

    if is_security_rejection_present(driver):
        return (
            VerificationStatus.ERROR,
            "Google blocked sign-in ('This browser or app may not be secure' - headless/automation detected)",
            True,
        )

    if is_verification_error_present(driver):
        return (
            VerificationStatus.CHALLENGE_REQUIRED,
            _VERIFICATION_ERROR_MSG,
            True,
        )

    if is_qr_challenge_present(driver):
        resolved = wait_for_qr_challenge_resolution(
            driver,
            account_email,
            settings,
            event_callback=event_callback,
            cancel_event=cancel_event,
        )
        if not resolved:
            if is_verification_error_present(driver):
                return (
                    VerificationStatus.CHALLENGE_REQUIRED,
                    _VERIFICATION_ERROR_MSG,
                    True,
                )
            return (
                VerificationStatus.CHALLENGE_REQUIRED,
                "QR code verification challenge timed out",
                True,
            )
        return None, "", True

    if is_bot_challenge_present(driver):
        bot_wait = bot_wait_fn or wait_for_bot_challenge_resolution
        resolved = bot_wait(
            driver,
            account_email,
            settings,
            event_callback=event_callback,
            cancel_event=cancel_event,
            stop_condition=stop_condition,
        )
        if not resolved:
            if is_verification_error_present(driver):
                return (
                    VerificationStatus.CHALLENGE_REQUIRED,
                    _VERIFICATION_ERROR_MSG,
                    True,
                )
            return (
                VerificationStatus.CHALLENGE_REQUIRED,
                "reCAPTCHA / robot verification challenge timed out",
                True,
            )
        return None, "", True

    if check_two_factor and is_two_factor_prompt_present(driver):
        logger.warning(
            f"2FA/Phone prompt detected for {account_email}. Waiting up to {settings.challenge_timeout_seconds}s for resolution..."
        )
        resolved = wait_for_challenge_resolution(
            driver,
            timeout=settings.challenge_timeout_seconds,
            cancel_event=cancel_event,
            event_callback=event_callback,
            account_email=account_email,
        )
        if not resolved:
            if is_verification_error_present(driver):
                return (
                    VerificationStatus.CHALLENGE_REQUIRED,
                    _VERIFICATION_ERROR_MSG,
                    True,
                )
            return VerificationStatus.CHALLENGE_REQUIRED, "Security verification or 2FA required", True
        return None, "", True

    return None, "", False
