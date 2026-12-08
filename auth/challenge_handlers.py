import time
import logging
import random
from typing import Optional

from selenium.webdriver.common.by import By
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC

logger = logging.getLogger("AntigravityAuditor")


def ensure_active_window(driver) -> bool:
    try:
        handles = driver.window_handles
        if not handles:
            return False
        try:
            _ = driver.current_window_handle
        except Exception:
            driver.switch_to.window(handles[-1])
        return True
    except Exception:
        return False


def current_url(driver) -> str:
    try:
        return (driver.current_url or "").lower()
    except Exception:
        return ""


def page_source(driver) -> str:
    try:
        raw = (driver.page_source or "").lower()
        return raw.replace("\u2019", "'").replace("\u2018", "'")
    except Exception:
        return ""


def _fast_find_elements(driver, by, selector: str):
    try:
        driver.implicitly_wait(0)
        return driver.find_elements(by, selector)
    except Exception:
        return []
    finally:
        try:
            driver.implicitly_wait(10)
        except Exception:
            pass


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


def is_bot_challenge_present(driver) -> bool:
    try:
        url = current_url(driver)
        src = page_source(driver)

        if "challenge/recaptcha" in url or "/recaptcha" in url or "/challenge/rc" in url:
            return True

        bot_phrases = [
            "confirm you're not a robot",
            "confirm you are not a robot",
            "please verify that you are not a robot",
            "not a robot",
            "type the text you hear or see",
            "enter the text you hear or see",
        ]
        if any(phrase in src for phrase in bot_phrases):
            return True

        if _fast_find_elements(
            driver,
            By.CSS_SELECTOR,
            "iframe[src*='recaptcha'], iframe[title*='reCAPTCHA' i], #recaptcha, .g-recaptcha",
        ):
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

        if "challenge/iap/qrcode" in url:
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
        if "challenge/iap/error" in url or "/challenge/error" in url:
            return True

        src = page_source(driver)
        error_phrases = [
            "too many unsuccessful attempts",
            "can't be used for verification",
            "try again later, or use another device or phone number to verify",
            "use a different device or phone number",
        ]
        return any(phrase in src for phrase in error_phrases)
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
        from auth.phone_verifier import PhoneValidationHandler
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

            if "challenge/iap/qrcode" not in cur_url and "scan the qr code" not in cur_src:
                logger.info(f"[OK] QR challenge resolved: page moved away from QR screen for {account_email}.")
                return True

            auth_markers = [
                "myaccount.google.com",
                "accounts.google.com/checkcookie",
                "gds.google.com",
                "uplevelingstep",
                "auth_success",
            ]
            if any(marker in cur_url for marker in auth_markers):
                logger.info(f"[OK] QR challenge resolved: authenticated page detected for {account_email}.")
                return True

            if not qr_details.get("image_base64") and not qr_details.get("deep_link"):
                try:
                    from auth.phone_verifier import PhoneValidationHandler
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


def safe_click(driver, element) -> bool:
    try:
        driver.execute_script("arguments[0].scrollIntoView({block: 'center', inline: 'center'});", element)
    except Exception:
        pass
    try:
        ActionChains(driver).move_to_element(element).pause(random.uniform(0.08, 0.2)).click().perform()
        return True
    except Exception:
        pass
    try:
        element.click()
        return True
    except Exception:
        pass
    try:
        driver.execute_script("arguments[0].click();", element)
        return True
    except Exception:
        return False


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


def handle_oauth_consent(driver) -> None:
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
                safe_click(driver, el)
                time.sleep(1.0)
                break
    except Exception:
        pass
