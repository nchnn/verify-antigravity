import time
import random
import logging
from typing import Tuple

from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC
from selenium.common.exceptions import TimeoutException

from domain.models import Account, VerificationStatus
from auth.challenge_handlers import (
    ensure_active_window,
    current_url,
    is_authenticated_session_present,
    is_challenge_page_present,
    handle_too_many_sessions,
    handle_username_recovery_redirect,
    handle_account_chooser,
    handle_active_challenges,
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

        if not is_challenge_page_present(driver) and not is_authenticated_session_present(driver):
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

        if handle_too_many_sessions(driver):
            ensure_active_window(driver)

        if handle_username_recovery_redirect(driver):
            ensure_active_window(driver)

        if handle_account_chooser(driver, account.email):
            ensure_active_window(driver)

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

        term_status, term_msg, handled = handle_active_challenges(
            driver,
            account.email,
            settings,
            event_callback=event_callback,
            cancel_event=cancel_event,
            check_credentials=True,
        )
        if term_status is not None:
            return term_status, term_msg, {}
        if handled:
            ensure_active_window(driver)
            term_status, term_msg, _ = handle_active_challenges(
                driver,
                account.email,
                settings,
                event_callback=event_callback,
                cancel_event=cancel_event,
                check_credentials=True,
            )
            if term_status is not None:
                return term_status, term_msg, {}

        password_entered = enter_password(driver, account.password)
        if not password_entered:
            ensure_active_window(driver)
            term_status, term_msg, handled = handle_active_challenges(
                driver,
                account.email,
                settings,
                event_callback=event_callback,
                cancel_event=cancel_event,
                check_credentials=True,
            )
            if term_status is not None:
                return term_status, term_msg, {}
            if handled:
                password_entered = enter_password(driver, account.password)
                if not password_entered:
                    if is_authenticated_session_present(driver):
                        return VerificationStatus.SUCCESS_VERIFIED, "Session already active", {}
                    return (
                        VerificationStatus.ERROR,
                        f"Password input field not encountered after challenge ({_diag_page_hint(driver)})",
                        {},
                    )
            elif is_authenticated_session_present(driver):
                return VerificationStatus.SUCCESS_VERIFIED, "Session already active", {}
            else:
                return (
                    VerificationStatus.ERROR,
                    f"Password input field not encountered ({_diag_page_hint(driver)})",
                    {},
                )

        ensure_active_window(driver)
        term_status, term_msg, _ = handle_active_challenges(
            driver,
            account.email,
            settings,
            event_callback=event_callback,
            cancel_event=cancel_event,
            check_credentials=True,
            check_two_factor=True,
        )
        if term_status is not None:
            return term_status, term_msg, {}

        return VerificationStatus.SUCCESS_VERIFIED, "Google authentication successful", {}

    except Exception as e:
        return VerificationStatus.ERROR, f"Google login error: {str(e)}", {}
