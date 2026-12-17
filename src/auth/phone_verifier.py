
import re
import time
import json
import random
import logging
import urllib.request
import urllib.parse
from typing import Optional, Dict, Any, Tuple
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC

from config.settings import get_settings
from domain.models import Account
from auth.dom_helpers import safe_click

logger = logging.getLogger("AntigravityAuditor")


class PhoneValidationHandler:

    SUCCESS_MARKERS = [
        "auth_success_gemini",
        "auth_success",
        "myaccount.google.com",
        "cloudcode",
    ]

    CONSENT_BUTTON_TEXTS = [
        "continue",
        "i agree",
        "agree and continue",
        "accept",
        "get started",
        "next",
        "submit",
        "confirm",
        "sign in",
        "mag-sign in",
        "mag sign in",
        "magpatuloy",
        "payagan",
        "tanggapin",
        "sumang-ayon",
        "susunod",
    ]

    def __init__(self, driver=None):
        self.driver = driver
        self.settings = get_settings()

    @staticmethod
    def normalize_validation_url(url: str, email: Optional[str] = None) -> str:
        if not url:
            return ""

        fixed = url.strip()
        if fixed.endswith("&authuser"):
            fixed = fixed + "=0"
        elif "&authuser=" not in fixed and "?authuser=" not in fixed:
            separator = "&" if "?" in fixed else "?"
            fixed = f"{fixed}{separator}authuser=0"

        return fixed

    def is_qr_code_page(self) -> bool:
        if not self.driver:
            return False
        try:
            current_url = (self.driver.current_url or "").lower()
            page_src = (self.driver.page_source or "").lower()
            return (
                "challenge/iap/qrcode" in current_url
                or "idvanyphonechallengeqrcode" in page_src
                or "scan the qr code" in page_src
            )
        except Exception:
            return False

    def scroll_qr_into_view(self) -> bool:
        if not self.driver or not self.is_qr_code_page():
            return False
        try:
            probe_script = """
                function findFab(root) {
                    var els = root.querySelectorAll("button, [role='button']");
                    for (var i = 0; i < els.length; i++) {
                        var el = els[i];
                        var st = window.getComputedStyle(el);
                        if (st.visibility === 'hidden' || st.display === 'none' || st.opacity === '0') continue;
                        var r = el.getBoundingClientRect();
                        var txt = (el.innerText || "").trim();
                        var cx = (r.left + r.right) / 2;
                        if (
                            txt === "" &&
                            r.width >= 24 && r.width <= 72 &&
                            r.height >= 24 && r.height <= 72 &&
                            Math.abs(r.width - r.height) <= 14 &&
                            r.bottom >= window.innerHeight * 0.65 &&
                            Math.abs(cx - window.innerWidth / 2) <= 100
                        ) {
                            return el;
                        }
                    }
                    var all = root.querySelectorAll("*");
                    for (var j = 0; j < all.length; j++) {
                        if (all[j].shadowRoot) {
                            var found = findFab(all[j].shadowRoot);
                            if (found) return found;
                        }
                    }
                    return null;
                }

                var fab = findFab(document);
                var fabCenter = null;
                var clickedFab = false;
                if (fab) {
                    var fr = fab.getBoundingClientRect();
                    fabCenter = [Math.round((fr.left + fr.right) / 2), Math.round((fr.top + fr.bottom) / 2)];
                    try {
                        fab.click();
                        clickedFab = true;
                    } catch (e) {}
                }
                return {
                    vw: window.innerWidth || 440,
                    vh: window.innerHeight || 540,
                    clicked_fab: clickedFab,
                    fab_center: fabCenter
                };
            """
            probe = self.driver.execute_script(probe_script) or {}
            vw = int(probe.get("vw") or 440)
            vh = int(probe.get("vh") or 540)
            clicked_fab = bool(probe.get("clicked_fab"))
            fab_center = probe.get("fab_center")

            cx = max(50, vw // 2)
            cy = max(50, vh // 2)
            cdp_wheeled = False

            if hasattr(self.driver, "execute_cdp_cmd"):
                if isinstance(fab_center, (list, tuple)) and len(fab_center) == 2:
                    try:
                        fx, fy = int(fab_center[0]), int(fab_center[1])
                        self.driver.execute_cdp_cmd(
                            "Input.dispatchMouseEvent",
                            {"type": "mousePressed", "x": fx, "y": fy, "button": "left", "clickCount": 1},
                        )
                        self.driver.execute_cdp_cmd(
                            "Input.dispatchMouseEvent",
                            {"type": "mouseReleased", "x": fx, "y": fy, "button": "left", "clickCount": 1},
                        )
                        clicked_fab = True
                    except Exception:
                        pass

                for _ in range(2):
                    try:
                        self.driver.execute_cdp_cmd(
                            "Input.dispatchMouseEvent",
                            {
                                "type": "mouseWheel",
                                "x": cx,
                                "y": cy,
                                "deltaX": 0,
                                "deltaY": 280,
                            },
                        )
                        cdp_wheeled = True
                        time.sleep(0.15)
                    except Exception:
                        break

            if not cdp_wheeled:
                try:
                    self.driver.execute_script(
                        """
                        window.scrollBy(0, 420);
                        var all = document.querySelectorAll('main, c-wiz, section, div');
                        for (var i = 0; i < all.length; i++) {
                            if (all[i].scrollHeight > all[i].clientHeight + 20) {
                                all[i].scrollTop = all[i].scrollHeight;
                            }
                        }
                        """
                    )
                except Exception:
                    pass

            time.sleep(0.15)
            verify_script = """
                function hasFab(root) {
                    var els = root.querySelectorAll("button, [role='button']");
                    for (var i = 0; i < els.length; i++) {
                        var el = els[i];
                        var st = window.getComputedStyle(el);
                        if (st.visibility === 'hidden' || st.display === 'none' || st.opacity === '0') continue;
                        var r = el.getBoundingClientRect();
                        var txt = (el.innerText || "").trim();
                        var cx = (r.left + r.right) / 2;
                        if (
                            txt === "" &&
                            r.width >= 24 && r.width <= 72 &&
                            r.height >= 24 && r.height <= 72 &&
                            Math.abs(r.width - r.height) <= 14 &&
                            r.bottom >= window.innerHeight * 0.65 &&
                            Math.abs(cx - window.innerWidth / 2) <= 100
                        ) {
                            return true;
                        }
                    }
                    var all = root.querySelectorAll("*");
                    for (var j = 0; j < all.length; j++) {
                        if (all[j].shadowRoot && hasFab(all[j].shadowRoot)) return true;
                    }
                    return false;
                }
                var scrolled = (window.scrollY || window.pageYOffset || 0) > 10;
                if (!scrolled) {
                    var blocks = document.querySelectorAll("*");
                    for (var k = 0; k < blocks.length; k++) {
                        if (blocks[k].scrollTop > 10) {
                            scrolled = true;
                            break;
                        }
                    }
                }
                return {
                    fab_still_visible: hasFab(document),
                    scrolled: scrolled
                };
            """
            verify = self.driver.execute_script(verify_script) or {}
            fab_still_visible = bool(verify.get("fab_still_visible"))
            scrolled = bool(verify.get("scrolled"))

            if not fab_still_visible and (cdp_wheeled or clicked_fab or scrolled):
                logger.info("Auto-scrolled QR verification page into view")
                return True
            return False
        except Exception as e:
            logger.debug(f"QR auto-scroll error: {e}")
            return False

    def extract_qr_challenge(self) -> Optional[Dict[str, str]]:
        if not self.driver:
            return None

        try:
            if not self.is_qr_code_page():
                return None
            page_src = self.driver.page_source or ""

            details: Dict[str, str] = {
                "type": "qr_code",
                "page_url": self.driver.current_url,
                "deep_link": "",
                "image_base64": "",
            }

            qr_imgs = self.driver.find_elements(
                By.CSS_SELECTOR, "img[alt*='QR code'], img.pSHvwe, img[src^='data:image']"
            )
            for img in qr_imgs:
                src = img.get_attribute("src") or ""
                if "data:image" in src:
                    details["image_base64"] = src
                    break

            deep_link_match = re.search(
                r'https://accounts\.google\.com/devicephoneverification/begin\?[^\s"\'<>]+',
                page_src,
            )
            if deep_link_match:
                raw_link = deep_link_match.group(0)
                clean_link = (
                    raw_link.replace(r"\u003d", "=")
                    .replace(r"\u0026", "&")
                    .replace("&amp;", "&")
                )
                details["deep_link"] = clean_link

            return details
        except Exception as e:
            logger.debug(f"Error inspecting QR challenge: {e}")
            return None

    def is_verification_selection_page(self) -> bool:
        if not self.driver:
            return False
        try:
            url = (self.driver.current_url or "").lower()
            if "uplevelingstep/selection" in url:
                return True
            src = (self.driver.page_source or "").lower()
            return "choose a way to verify" in src
        except Exception:
            return False

    def select_verification_method(self, preferred_method: Optional[str] = None) -> str:
        """Select the configured verification method on Google's selection screen.

        Returns one of: 'not_selection', 'manual', 'clicked', or 'not_found'.
        """
        if not self.is_verification_selection_page():
            return "not_selection"

        method = (
            preferred_method
            or getattr(self.settings, "verification_method", "qr")
            or "qr"
        ).strip().lower()
        if method == "manual":
            return "manual"

        if method == "qr":
            phrases = ("scan qr code", "qr code")
            excluded = ("selfie",)
        elif method == "selfie":
            phrases = ("take a selfie with your phone", "take a selfie", "selfie")
            excluded = ()
        else:
            return "manual"

        def _collect_matches(elements):
            found = []
            for elem in elements:
                try:
                    if not elem.is_displayed():
                        continue
                    txt = " ".join((elem.text or "").lower().split())
                    if not txt:
                        continue
                    if excluded and any(ex in txt for ex in excluded):
                        continue
                    if any(p in txt for p in phrases):
                        found.append((len(txt), elem))
                except Exception:
                    continue
            return found

        try:
            candidates = self.driver.find_elements(
                By.CSS_SELECTOR,
                "button, [role='button'], [role='link'], [role='listitem'], a, li, [data-challengetype], [tabindex='0'], [jsaction*='click']",
            )
            matches = _collect_matches(candidates)

            if not matches:
                xpath_parts = [
                    f"contains(translate(normalize-space(.), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), '{p}')"
                    for p in phrases
                ]
                xpath = f"//*[({' or '.join(xpath_parts)})]"
                matches = _collect_matches(self.driver.find_elements(By.XPATH, xpath))

            if matches:
                # Pick the smallest matching element so we click the specific option card/button.
                matches.sort(key=lambda item: item[0])
                target = matches[0][1]
                logger.info(
                    f"Auto-selected verification method '{method}' on Google verification selection screen"
                )
                safe_click(self.driver, target)
                time.sleep(1.5)
                return "clicked"
        except Exception as e:
            logger.debug(f"Verification method selection error: {e}")

        return "not_found"

    def click_consent_or_next(self) -> bool:
        if not self.driver:
            return False

        try:
            buttons = self.driver.find_elements(By.TAG_NAME, "button")
            for btn in buttons:
                if not btn.is_displayed():
                    continue
                txt = (btn.text or "").strip().lower()
                if any(target in txt for target in self.CONSENT_BUTTON_TEXTS):
                    logger.info(f"Clicking validation consent button: '{btn.text}'")
                    safe_click(self.driver, btn)
                    time.sleep(2)
                    return True

            for cid in ["identifierNext", "passwordNext", "confirmNext"]:
                elems = self.driver.find_elements(By.ID, cid)
                for elem in elems:
                    if elem.is_displayed():
                        logger.info(f"Clicking next container: #{cid}")
                        safe_click(self.driver, elem)
                        time.sleep(2)
                        return True
        except Exception as e:
            logger.debug(f"Consent click attempt error: {e}")

        return False

    def handle_phone_number_input(self, account: Account) -> bool:
        if not self.driver:
            return False

        try:
            phone_inputs = self.driver.find_elements(
                By.CSS_SELECTOR, "input[type='tel'], input#phoneNumberId, input[name='phoneNumber']"
            )
            phone_field = next((p for p in phone_inputs if p.is_displayed()), None)
            if not phone_field:
                return False

            logger.info(f"Phone number input screen encountered for {account.email}.")
            return False
        except Exception as e:
            logger.debug(f"Phone form check error: {e}")
            return False

    def is_success_url(self, url: str) -> bool:
        if not url:
            return False
        try:
            parsed = urllib.parse.urlparse(url.lower())
            host = parsed.netloc
            path = parsed.path
            host_path = host + path
        except Exception:
            host_path = url.lower()

        if "accounts.google.com/signin/continue" in host_path:
            return False

        HOST_PATH_SUCCESS_MARKERS = [
            "developers.google.com/gemini-code-assist/auth/auth_success_gemini",
            "developers.google.com/gemini-code-assist/auth/auth_success",
            "myaccount.google.com",
            "cloudcode",
        ]
        return any(marker in host_path for marker in HOST_PATH_SUCCESS_MARKERS)

    def resolve_validation(
        self,
        account: Account,
        validation_url: str,
        timeout: Optional[int] = None,
    ) -> bool:
        if not self.driver or not validation_url:
            return False

        norm_url = self.normalize_validation_url(validation_url, account.email)
        wait_seconds = timeout or self.settings.phone_validation_timeout_seconds

        logger.info(f"Navigating to Antigravity validation URL for: {account.email}")
        try:
            self.driver.get(norm_url)
            time.sleep(self.settings.action_delay_seconds)
        except Exception as e:
            logger.error(f"Failed to navigate to validation URL: {e}")
            return False

        start_time = time.time()
        last_logged = 0
        selection_click_attempts = 0
        last_selection_click_at = 0.0
        logged_selection_fallback = False
        scrolled_qr_url = None
        qr_scroll_attempts = 0

        while time.time() - start_time < wait_seconds:
            try:
                current_url = (self.driver.current_url or "").lower()

                if self.is_success_url(current_url):
                    logger.info(f"[OK] Validation successfully completed for {account.email}")
                    return True

                from auth.challenge_handlers import is_verification_error_present
                if is_verification_error_present(self.driver):
                    logger.warning(
                        f"[FAIL] Verification error page detected ({current_url}) for {account.email}. Exiting immediately."
                    )
                    return False

                if self.is_verification_selection_page():
                    if selection_click_attempts < 2 and (time.time() - last_selection_click_at) >= 4.0:
                        sel_res = self.select_verification_method()
                        if sel_res == "clicked":
                            selection_click_attempts += 1
                            last_selection_click_at = time.time()
                            continue
                        if sel_res in ("manual", "not_found") and not logged_selection_fallback:
                            logger.info(
                                f"Waiting for manual verification method selection for {account.email} ({sel_res})."
                            )
                            logged_selection_fallback = True
                    time.sleep(2)
                    continue

                if "uplevelingstep" in current_url or "signin" in current_url or "consent" in current_url:
                    clicked = self.click_consent_or_next()
                    if clicked:
                        time.sleep(2)
                        continue

                self.handle_phone_number_input(account)

                if self.is_qr_code_page() and scrolled_qr_url != current_url and qr_scroll_attempts < 3:
                    qr_scroll_attempts += 1
                    if self.scroll_qr_into_view():
                        scrolled_qr_url = current_url
                        qr_scroll_attempts = 0

                qr_info = self.extract_qr_challenge()
                if qr_info:
                    elapsed = int(time.time() - start_time)
                    if elapsed > 0 and elapsed % 20 == 0 and elapsed != last_logged:
                        deep_link = qr_info.get("deep_link")
                        print(f"\n[!] ONE-TIME VERIFICATION REQUIRED FOR: {account.email}")
                        if deep_link:
                            print(f"[!] Direct Verification Link: {deep_link}")
                        else:
                            print("[!] Please scan the QR code displayed in Chrome to verify device.")
                        print(f"[*] Waiting for confirmation... ({elapsed}/{wait_seconds}s)\n")
                        last_logged = elapsed

                if any(marker in current_url for marker in ["myaccount.google.com", "accounts.google.com/checkcookie"]):
                    logger.info(f"[OK] Account session authenticated: {current_url}")
                    return True

            except Exception as e:
                logger.debug(f"Validation polling error: {e}")

            time.sleep(2)

        logger.warning(f"Validation flow timed out after {wait_seconds}s for {account.email}")
        return False
