import random
import re

from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.common.by import By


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


def visible_text(driver) -> str:
    """Return lowercased visible body text, falling back to tag-stripped page_source."""
    try:
        bodies = _fast_find_elements(driver, By.TAG_NAME, "body")
        for body in bodies:
            txt = getattr(body, "text", None)
            if isinstance(txt, str) and txt.strip():
                return txt.lower().replace("\u2019", "'").replace("\u2018", "'")
    except Exception:
        pass

    raw = page_source(driver)
    if not raw:
        return ""
    cleaned = re.sub(r"<(script|style)\b[^>]*>.*?</\1>", " ", raw, flags=re.DOTALL | re.IGNORECASE)
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    return cleaned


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
