import random

from selenium.webdriver.common.action_chains import ActionChains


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
