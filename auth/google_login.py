import time
import random
import logging
from typing import Tuple

from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC
from selenium.common.exceptions import TimeoutException

from loaders.account_loader import Account
from audit.auditor import VerificationStatus
from auth.challenge_handlers import (
    ensure_active_window,
    current_url,
    page_source,
    is_security_rejection_present,
    is_bot_challenge_present,
    is_qr_challenge_present,
    is_verification_error_present,
    wait_for_bot_challenge_resolution,
    wait_for_qr_challenge_resolution,
    wait_for_challenge_resolution,
    safe_click,
)

logger = logging.getLogger("AntigravityAuditor")


def click_next(driver, container_id: str):
    for selector in (f"#{container_id} button", f"#{container_id}"):
        try:
            btn = driver.find_element(By.CSS_SELECTOR, selector)
            if safe_click(driver, btn):
                return
        except Exception:
            pass

    try:
        btn = driver.find_element(
            By.XPATH, "//button[.//span[text()='Next'] or contains(., 'Next')]"
        )
        safe_click(driver, btn)
        return
    except Exception:
        pass


def _is_account_not_found(src: str) -> bool:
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


def _diag_page_hint(driver) -> str:
    url = current_url(driver).split("?")[0]
    hint = ""
    try:
        body_text = driver.find_element(By.TAG_NAME, "body").text or ""
        lines = [ln.strip() for ln in body_text.splitlines() if ln.strip()]
        hint = " | ".join(lines[:4])[:140]
    except Exception:
        pass
    return f"url={url}" + (f", text={hint!r}" if hint else "")


def enter_password(driver, password: str) -> bool:
    try:
        pass_input = WebDriverWait(driver, 6).until(
            EC.element_to_be_clickable(
                (By.CSS_SELECTOR, "input[type='password'], input[name='Passwd']")
            )
        )
        pass_input.clear()
        for ch in password:
            pass_input.send_keys(ch)
            time.sleep(random.uniform(0.02, 0.07))
        time.sleep(random.uniform(0.2, 0.5))

        pass_input.send_keys(Keys.ENTER)
        time.sleep(0.3)

        if "challenge" not in driver.current_url.lower() and "myaccount" not in driver.current_url.lower():
            time.sleep(random.uniform(0.2, 0.5))
            click_next(driver, "passwordNext")

        time.sleep(1.5)
        return True
    except Exception:
        return False


def perform_google_login(
    driver, account: Account, settings, event_callback=None, cancel_event=None
) -> Tuple[VerificationStatus, str, dict]:
    try:
        ensure_active_window(driver)
        driver.get("https://accounts.google.com/signin/v2/identifier?hl=en")
        time.sleep(1.0)
        ensure_active_window(driver)

        cur_url = current_url(driver)
        page_src = page_source(driver)
        if "toomanysessions" in cur_url or "maximum number of accounts" in page_src:
            logger.warning("Max accounts reached in session (toomanysessions). Resetting sessions...")
            try:
                here_link = driver.find_element(By.PARTIAL_LINK_TEXT, "Here")
                here_link.click()
                time.sleep(1.0)
            except Exception:
                driver.delete_all_cookies()
                driver.get("https://accounts.google.com/signin/v2/identifier?hl=en")
                time.sleep(1.0)
            ensure_active_window(driver)
            page_src = page_source(driver)

        if "usernamerecovery" in current_url(driver):
            driver.get("https://accounts.google.com/signin/v2/identifier?hl=en")
            time.sleep(1.0)
            ensure_active_window(driver)
            page_src = page_source(driver)

        if "choose an account" in page_src or "select an account" in page_src:
            try:
                acc_elem = driver.find_element(
                    By.XPATH, f"//*[contains(text(), '{account.email}')]"
                )
                acc_elem.click()
                time.sleep(0.8)
            except Exception:
                try:
                    use_another = driver.find_element(
                        By.XPATH, "//*[contains(text(), 'Use another account')]"
                    )
                    use_another.click()
                    time.sleep(0.8)
                except Exception:
                    pass
            ensure_active_window(driver)
            page_src = page_source(driver)

        try:
            email_input = WebDriverWait(driver, 8).until(
                EC.element_to_be_clickable(
                    (By.CSS_SELECTOR, "input[type='email'], #identifierId")
                )
            )
            email_input.clear()
            for ch in account.email:
                email_input.send_keys(ch)
                time.sleep(random.uniform(0.02, 0.07))
            time.sleep(random.uniform(0.2, 0.5))

            email_input.send_keys(Keys.ENTER)
            time.sleep(0.3)

            if "identifier" in driver.current_url.lower() and "usernamerecovery" not in driver.current_url.lower():
                time.sleep(random.uniform(0.2, 0.5))
                click_next(driver, "identifierNext")

            time.sleep(1.0)
        except TimeoutException:
            pass

        ensure_active_window(driver)

        current_src = page_source(driver)
        if _is_account_not_found(current_src):
            return VerificationStatus.INVALID_CREDENTIALS, "Google account not found", {}

        if is_security_rejection_present(driver):
            return (
                VerificationStatus.ERROR,
                "Google blocked sign-in ('This browser or app may not be secure' - headless/automation detected)",
                {},
            )

        if is_bot_challenge_present(driver):
            resolved = wait_for_bot_challenge_resolution(
                driver,
                account.email,
                settings,
                event_callback=event_callback,
                cancel_event=cancel_event,
            )
            if not resolved:
                return (
                    VerificationStatus.CHALLENGE_REQUIRED,
                    "Robot verification challenge timed out",
                    {},
                )
            ensure_active_window(driver)
            if _is_account_not_found(page_source(driver)):
                return VerificationStatus.INVALID_CREDENTIALS, "Google account not found", {}

        password_entered = enter_password(driver, account.password)
        if not password_entered:
            ensure_active_window(driver)
            if _is_account_not_found(page_source(driver)):
                return VerificationStatus.INVALID_CREDENTIALS, "Google account not found", {}
            if is_security_rejection_present(driver):
                return (
                    VerificationStatus.ERROR,
                    "Google blocked sign-in ('This browser or app may not be secure' - headless/automation detected)",
                    {},
                )
            if is_bot_challenge_present(driver):
                resolved = wait_for_bot_challenge_resolution(
                    driver,
                    account.email,
                    settings,
                    event_callback=event_callback,
                    cancel_event=cancel_event,
                )
                if resolved:
                    password_entered = enter_password(driver, account.password)
                    if not password_entered:
                        if "myaccount.google.com" in driver.current_url or "gds.google.com" in driver.current_url:
                            return VerificationStatus.SUCCESS_VERIFIED, "Session already active", {}
                        return (
                            VerificationStatus.ERROR,
                            f"Password input field not encountered after robot challenge ({_diag_page_hint(driver)})",
                            {},
                        )
                else:
                    return (
                        VerificationStatus.CHALLENGE_REQUIRED,
                        "Robot verification challenge timed out",
                        {},
                    )
            elif "myaccount.google.com" in driver.current_url or "gds.google.com" in driver.current_url:
                return VerificationStatus.SUCCESS_VERIFIED, "Session already active", {}
            else:
                return (
                    VerificationStatus.ERROR,
                    f"Password input field not encountered ({_diag_page_hint(driver)})",
                    {},
                )

        ensure_active_window(driver)
        current_src = page_source(driver)
        if "wrong password" in current_src or "incorrect password" in current_src:
            return VerificationStatus.INVALID_CREDENTIALS, "Incorrect password provided", {}

        if is_bot_challenge_present(driver):
            resolved = wait_for_bot_challenge_resolution(
                driver,
                account.email,
                settings,
                event_callback=event_callback,
                cancel_event=cancel_event,
            )
            if not resolved:
                return (
                    VerificationStatus.CHALLENGE_REQUIRED,
                    "Robot verification challenge ('Confirm you're not a robot') timed out",
                    {},
                )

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
                    "QR code verification challenge timed out; please scan the QR code on your phone and retry",
                    {},
                )

        ensure_active_window(driver)
        current_src = page_source(driver)
        if any(
            term in current_src
            for term in [
                "2-step verification",
                "verify it's you",
                "challenge",
                "check your phone",
                "enter the code",
                "confirm your recovery phone",
                "verify your info to continue",
                "scan the qr code",
            ]
        ):
            logger.warning(
                f"2FA/Phone prompt detected for {account.email}. Waiting up to {settings.challenge_timeout_seconds}s for resolution..."
            )
            resolved = wait_for_challenge_resolution(
                driver,
                timeout=settings.challenge_timeout_seconds,
                cancel_event=cancel_event,
                event_callback=event_callback,
                account_email=account.email,
            )
            if not resolved:
                return VerificationStatus.CHALLENGE_REQUIRED, "Security verification or 2FA required", {}

        return VerificationStatus.SUCCESS_VERIFIED, "Google authentication successful", {}

    except Exception as e:
        return VerificationStatus.ERROR, f"Google login error: {str(e)}", {}
