
import os
import re
import sys
import math
import time
import json
import shutil
import logging
import threading
from pathlib import Path
from typing import Optional, Union, Any, Tuple
import undetected_chromedriver as uc
from config.settings import get_settings

logger = logging.getLogger("AntigravityAuditor")

VALID_WINDOW_MODES = {"background", "tiled", "normal", "headless", "mini"}

MINI_SIZE_PRESETS = {
    "small": (380, 480, 0.72),
    "medium": (440, 540, 0.82),
    "large": (520, 620, 0.92),
}

PROFILE_CLEANABLE_SUBPATHS = (
    "optimization_guide_model_store",
    "WasmTtsEngine",
    "component_crx_cache",
    "Safe Browsing",
    "GrShaderCache",
    "GraphiteDawnCache",
    "ShaderCache",
    "Crashpad",
    "BrowserMetrics",
    "ZxcvbnData",
    "OnDeviceHeadSuggestModel",
    "Default/Cache",
    "Default/Code Cache",
    "Default/GPUCache",
    "Default/DawnWebGPUCache",
    "Default/DawnGraphiteCache",
    "Default/Service Worker/CacheStorage",
    "Default/Service Worker/ScriptCache",
    "Default/blob_storage",
)


def _path_size_bytes(path: Path) -> int:
    if path.is_file():
        try:
            return path.stat().st_size
        except Exception:
            return 0
    total = 0
    try:
        for root, _, files in os.walk(path):
            for fname in files:
                try:
                    total += (Path(root) / fname).stat().st_size
                except Exception:
                    pass
    except Exception:
        pass
    return total


def clean_profile_caches(profile_path: Path) -> dict:
    if not profile_path or not profile_path.exists() or not profile_path.is_dir():
        return {"freed_bytes": 0, "removed_paths": []}
    if profile_path.name == ".drivers":
        return {"freed_bytes": 0, "removed_paths": []}

    freed_bytes = 0
    removed_paths = []
    for rel in PROFILE_CLEANABLE_SUBPATHS:
        target = profile_path / rel
        if not target.exists():
            continue
        size = _path_size_bytes(target)
        try:
            if target.is_dir():
                shutil.rmtree(target, ignore_errors=True)
            else:
                target.unlink(missing_ok=True)
            if not target.exists():
                freed_bytes += size
                removed_paths.append(rel)
        except Exception:
            pass

    return {"freed_bytes": freed_bytes, "removed_paths": removed_paths}


def _sync_profile_password_prompt_pref(profile_path: Optional[Path], disable_prompt: bool) -> None:
    """Sync Chrome password-manager prefs into an existing profile's Default/Preferences."""
    if not profile_path:
        return
    prefs_file = Path(profile_path) / "Default" / "Preferences"
    if not prefs_file.is_file():
        return
    try:
        data = json.loads(prefs_file.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            return
        enabled = not disable_prompt
        data["credentials_enable_service"] = enabled
        data["credentials_enable_autosignin"] = enabled
        profile_section = data.setdefault("profile", {})
        if isinstance(profile_section, dict):
            profile_section["password_manager_enabled"] = enabled
            profile_section["password_manager_leak_detection"] = enabled
        tmp_file = prefs_file.with_suffix(".tmp")
        tmp_file.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
        tmp_file.replace(prefs_file)
    except Exception as e:
        logger.debug(f"Skipped syncing password prompt preference for {profile_path}: {e}")

_UC_LAUNCH_LOCK = threading.Lock()
_LAST_UC_LAUNCH_AT = 0.0

_original_uc_quit = uc.Chrome.quit


def _safe_uc_quit(self):
    self.keep_user_data_dir = True
    try:
        _original_uc_quit(self)
    except OSError as e:
        if getattr(e, "winerror", None) == 6 or "handle is invalid" in str(e).lower():
            pass
        else:
            logger.debug(f"Suppressed quit OSError: {e}")
    except Exception as e:
        logger.debug(f"Suppressed quit exception: {e}")


def _safe_uc_del(self):
    try:
        if hasattr(self, "service") and hasattr(self.service, "process") and self.service.process:
            self.service.process.kill()
    except Exception:
        pass
    try:
        self.quit()
    except Exception:
        pass


uc.Chrome.quit = _safe_uc_quit
uc.Chrome.__del__ = _safe_uc_del


def get_offscreen_position() -> Tuple[int, int]:
    if sys.platform == "win32":
        try:
            import ctypes
            user32 = ctypes.windll.user32
            vx = int(user32.GetSystemMetrics(76))  # SM_XVIRTUALSCREEN
            vy = int(user32.GetSystemMetrics(77))  # SM_YVIRTUALSCREEN
            return vx - 2400, vy - 2400
        except Exception:
            pass
    return -2400, -2400


def get_tiled_rect(worker_slot: int, total_slots: int) -> Tuple[int, int, int, int]:
    screen_w, screen_h = 1920, 1080
    if sys.platform == "win32":
        try:
            import ctypes
            user32 = ctypes.windll.user32
            screen_w = max(800, int(user32.GetSystemMetrics(0)))
            screen_h = max(600, int(user32.GetSystemMetrics(1)) - 48)
        except Exception:
            pass

    slots = max(1, total_slots)
    slot = max(0, min(worker_slot, slots - 1))
    cols = max(1, math.ceil(math.sqrt(slots)))
    rows = max(1, math.ceil(slots / cols))
    w = max(500, screen_w // cols)
    h = max(420, screen_h // rows)
    col = slot % cols
    row = slot // cols
    return col * w, row * h, w, h


def _get_work_area() -> Tuple[int, int, int, int]:
    """Return usable desktop work area (x, y, width, height) excluding taskbar."""
    if sys.platform == "win32":
        try:
            import ctypes
            import ctypes.wintypes

            rect = ctypes.wintypes.RECT()
            if ctypes.windll.user32.SystemParametersInfoW(0x0030, 0, ctypes.byref(rect), 0):
                w = max(640, int(rect.right - rect.left))
                h = max(480, int(rect.bottom - rect.top))
                return int(rect.left), int(rect.top), w, h
        except Exception:
            pass
        try:
            import ctypes

            user32 = ctypes.windll.user32
            w = max(800, int(user32.GetSystemMetrics(0)))
            h = max(600, int(user32.GetSystemMetrics(1)) - 48)
            return 0, 0, w, h
        except Exception:
            pass
    return 0, 0, 1920, 1032


def get_mini_dock_rect(
    worker_slot: int,
    corner: str = "top_left",
    size_preset: str = "medium",
    work_area: Optional[Tuple[int, int, int, int]] = None,
    gap: int = 8,
) -> Tuple[int, int, int, int, float]:
    """Compute (x, y, width, height, scale) for a Mini Dock Chrome window.

    Windows fill a single horizontal line starting from the chosen anchor corner
    and cascade-stack on that same line once the monitor width is filled.
    """
    work_x, work_y, work_w, work_h = work_area if work_area is not None else _get_work_area()
    gap = max(0, min(48, int(gap)))
    margin = min(gap, 16)
    cascade_step = 24

    base_w, base_h, scale = MINI_SIZE_PRESETS.get(
        (size_preset or "medium").strip().lower(),
        MINI_SIZE_PRESETS["medium"],
    )
    w = min(base_w, max(280, work_w - margin * 2))
    h = min(base_h, max(320, work_h - margin * 2))

    per_line = max(1, (work_w - margin * 2 + gap) // (w + gap))
    slot = max(0, int(worker_slot))
    col = slot % per_line
    stack_layer = slot // per_line

    norm_corner = (corner or "top_left").strip().lower()
    from_right = norm_corner in ("top_right", "bottom_right")
    from_bottom = norm_corner in ("bottom_left", "bottom_right")

    if from_right:
        x = work_x + work_w - margin - w - col * (w + gap) - stack_layer * cascade_step
    else:
        x = work_x + margin + col * (w + gap) + stack_layer * cascade_step

    if from_bottom:
        y = work_y + work_h - margin - h - stack_layer * cascade_step
    else:
        y = work_y + margin + stack_layer * cascade_step

    x = max(work_x, min(x, work_x + work_w - w))
    y = max(work_y, min(y, work_y + work_h - h))
    return int(x), int(y), int(w), int(h), float(scale)


def _mini_dock_dip_rect(x: int, y: int, width: int, height: int, scale: float) -> Tuple[int, int, int, int]:
    """Convert desktop pixel coordinates into DIP coordinates for Chrome --force-device-scale-factor."""
    s = scale if scale and scale > 0 else 1.0
    return (
        int(round(x / s)),
        int(round(y / s)),
        int(round(width / s)),
        int(round(height / s)),
    )


def kill_profile_chrome(profile_path: Optional[Path]) -> int:
    if not profile_path:
        return 0
    killed = 0
    try:
        import psutil
        profile_str = str(profile_path).replace("\\", "/").lower()
        targets = {}
        for proc in psutil.process_iter(["pid", "name", "cmdline"]):
            try:
                if proc.info["name"] and "chrome" in proc.info["name"].lower():
                    cmdline = " ".join(proc.info["cmdline"] or []).replace("\\", "/").lower()
                    if profile_str in cmdline:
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
    except ImportError:
        pass
    except Exception as e:
        logger.debug(f"kill_profile_chrome error: {e}")

    for lock_file in ["SingletonLock", "SingletonCookie", "SingletonSocket"]:
        lock_path = Path(profile_path) / lock_file
        if lock_path.exists():
            try:
                lock_path.unlink()
            except Exception:
                pass
    return killed


def _prepare_slot_driver_executable(profiles_dir: Path, worker_slot: int, chrome_ver: Optional[int]) -> Optional[str]:
    try:
        patcher = uc.Patcher(version_main=chrome_ver)
        patcher.auto()
        src = Path(patcher.executable_path)
        if not src.exists():
            return None
        slot_dir = profiles_dir / ".drivers" / f"slot_{worker_slot}"
        slot_dir.mkdir(parents=True, exist_ok=True)
        dest = slot_dir / src.name
        if not dest.exists() or dest.stat().st_size != src.stat().st_size:
            shutil.copy2(str(src), str(dest))
        return str(dest)
    except Exception as e:
        logger.debug(f"Slot driver copy skipped (falling back to default uc patcher): {e}")
        return None


def _win32_bring_pid_tree_to_front(root_pids: set[int], keep_topmost: bool = False) -> bool:
    if sys.platform != "win32" or not root_pids:
        return False
    try:
        import ctypes
        import ctypes.wintypes
        user32 = ctypes.windll.user32

        SW_RESTORE = 9
        HWND_TOPMOST = -1
        HWND_NOTOPMOST = -2
        SWP_NOMOVE = 0x0002
        SWP_NOSIZE = 0x0001
        SWP_SHOWWINDOW = 0x0040

        matched = []
        WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.wintypes.HWND, ctypes.wintypes.LPARAM)

        def _enum_cb(hwnd, _lparam):
            if not user32.IsWindowVisible(hwnd):
                return True
            pid = ctypes.wintypes.DWORD()
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
            if pid.value in root_pids:
                matched.append(hwnd)
            return True

        cb = WNDENUMPROC(_enum_cb)
        user32.EnumWindows(cb, 0)

        kernel32 = ctypes.windll.kernel32
        VK_MENU = 0x12
        KEYEVENTF_KEYUP = 0x0002

        def _force_foreground(hwnd) -> bool:
            # Windows blocks SetForegroundWindow from background processes.
            # Workaround: attach to the current foreground thread's input queue
            # and send a synthetic Alt tap so the call is allowed.
            fg = user32.GetForegroundWindow()
            cur_tid = kernel32.GetCurrentThreadId()
            fg_tid = user32.GetWindowThreadProcessId(fg, None) if fg else 0
            attached = False
            try:
                if fg_tid and fg_tid != cur_tid:
                    attached = bool(user32.AttachThreadInput(cur_tid, fg_tid, True))
                user32.keybd_event(VK_MENU, 0, 0, 0)
                user32.keybd_event(VK_MENU, 0, KEYEVENTF_KEYUP, 0)
                user32.BringWindowToTop(hwnd)
                return bool(user32.SetForegroundWindow(hwnd))
            finally:
                if attached:
                    user32.AttachThreadInput(cur_tid, fg_tid, False)

        for hwnd in matched:
            user32.ShowWindow(hwnd, SW_RESTORE)
            user32.SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW)
            if not keep_topmost:
                user32.SetWindowPos(hwnd, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW)
            try:
                _force_foreground(hwnd)
            except Exception as fe:
                logger.debug(f"Force foreground failed for hwnd {hwnd}: {fe}")
                user32.SetForegroundWindow(hwnd)
        return bool(matched)
    except Exception as e:
        logger.debug(f"Win32 foreground focus error: {e}")
        return False


def _win32_set_pid_tree_rect(
    root_pids: set[int],
    x: int,
    y: int,
    width: int,
    height: int,
    keep_topmost: bool = True,
    activate: bool = False,
) -> bool:
    if sys.platform != "win32" or not root_pids:
        return False
    try:
        import ctypes
        import ctypes.wintypes

        user32 = ctypes.windll.user32
        SW_RESTORE = 9
        HWND_TOPMOST = -1
        HWND_NOTOPMOST = -2
        SWP_NOACTIVATE = 0x0010
        SWP_SHOWWINDOW = 0x0040
        GW_OWNER = 4

        matched = []
        WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.wintypes.HWND, ctypes.wintypes.LPARAM)

        def _enum_cb(hwnd, _lparam):
            if not user32.IsWindowVisible(hwnd):
                return True
            if user32.GetWindow(hwnd, GW_OWNER):
                return True
            pid = ctypes.wintypes.DWORD()
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
            if pid.value in root_pids:
                matched.append(hwnd)
            return True

        cb = WNDENUMPROC(_enum_cb)
        user32.EnumWindows(cb, 0)

        def _get_dwm_insets(hwnd) -> Tuple[int, int, int, int]:
            try:
                dwmapi = ctypes.windll.dwmapi
                win_rect = ctypes.wintypes.RECT()
                frame_rect = ctypes.wintypes.RECT()
                DWMWA_EXTENDED_FRAME_BOUNDS = 9
                ok_win = user32.GetWindowRect(hwnd, ctypes.byref(win_rect))
                hr = dwmapi.DwmGetWindowAttribute(
                    hwnd,
                    DWMWA_EXTENDED_FRAME_BOUNDS,
                    ctypes.byref(frame_rect),
                    ctypes.sizeof(frame_rect),
                )
                if ok_win and hr == 0 and frame_rect.right > frame_rect.left and frame_rect.bottom > frame_rect.top:
                    left_inset = max(0, min(16, frame_rect.left - win_rect.left))
                    top_inset = max(0, min(16, frame_rect.top - win_rect.top))
                    right_inset = max(0, min(16, win_rect.right - frame_rect.right))
                    bottom_inset = max(0, min(16, win_rect.bottom - frame_rect.bottom))
                    return left_inset, top_inset, right_inset, bottom_inset
            except Exception:
                pass
            return 0, 0, 0, 0

        z_order = HWND_TOPMOST if keep_topmost else HWND_NOTOPMOST
        flags = SWP_SHOWWINDOW | (0 if activate else SWP_NOACTIVATE)
        for hwnd in matched:
            user32.ShowWindow(hwnd, SW_RESTORE)
            left_in, top_in, right_in, bottom_in = _get_dwm_insets(hwnd)
            user32.SetWindowPos(
                hwnd,
                z_order,
                int(x - left_in),
                int(y - top_in),
                int(width + left_in + right_in),
                int(height + top_in + bottom_in),
                flags,
            )
        return bool(matched)
    except Exception as e:
        logger.debug(f"Win32 set rect error: {e}")
        return False


class BrowserManager:

    def __init__(
        self,
        headless: Optional[bool] = None,
        window_mode: Optional[str] = None,
        worker_slot: int = 0,
        total_slots: int = 1,
    ):
        self.settings = get_settings()
        self.worker_slot = max(0, int(worker_slot))
        self.total_slots = max(1, int(total_slots))

        if headless is True:
            self.window_mode = "headless"
        elif window_mode is not None:
            mode = window_mode.strip().lower()
            self.window_mode = mode if mode in VALID_WINDOW_MODES else "background"
        elif headless is False:
            cfg_mode = getattr(self.settings, "browser_window_mode", "background")
            self.window_mode = cfg_mode if cfg_mode != "headless" else "background"
        else:
            if self.settings.browser_headless:
                self.window_mode = "headless"
            else:
                self.window_mode = getattr(self.settings, "browser_window_mode", "background")

        self.headless = self.window_mode == "headless"
        self.driver: Optional[uc.Chrome] = None
        self.current_profile_path: Optional[Path] = None
        self._mini_rect: Optional[Tuple[int, int, int, int]] = None

    def get_profile_path(self, account_email: str) -> Optional[Path]:
        if not self.settings.persistent_profiles:
            return None

        safe_name = re.sub(r"[^a-zA-Z0-9_.-]", "_", account_email.lower())
        profile_dir = self.settings.profiles_dir / safe_name
        profile_dir.mkdir(parents=True, exist_ok=True)

        default_dir = profile_dir / "Default"
        default_dir.mkdir(parents=True, exist_ok=True)
        pref_file = default_dir / "Preferences"
        try:
            prefs = {}
            if pref_file.exists():
                with open(pref_file, "r", encoding="utf-8") as f:
                    prefs = json.load(f)
            if "session" not in prefs:
                prefs["session"] = {}
            prefs["session"]["restore_on_startup"] = 1
            if "profile" not in prefs:
                prefs["profile"] = {}
            if "default_content_setting_values" not in prefs["profile"]:
                prefs["profile"]["default_content_setting_values"] = {}
            prefs["profile"]["default_content_setting_values"]["cookies"] = 1
            if "signin" not in prefs:
                prefs["signin"] = {}
            prefs["signin"]["allowed"] = False
            prefs["signin"]["allowed_on_next_startup"] = False
            if "signin_promo" not in prefs:
                prefs["signin_promo"] = {}
            prefs["signin_promo"]["show_on_first_run_allowed"] = False
            if "translate" not in prefs:
                prefs["translate"] = {}
            prefs["translate"]["enabled"] = False
            with open(pref_file, "w", encoding="utf-8") as f:
                json.dump(prefs, f)
        except Exception as e:
            logger.debug(f"Could not write session restore preference: {e}")

        return profile_dir

    def delete_profile(self, account_email: str) -> bool:
        """Delete the Chrome profile directory for an account inside profiles_dir."""
        if not account_email:
            return False

        safe_name = re.sub(r"[^a-zA-Z0-9_.-]", "_", account_email.lower())
        if not safe_name or safe_name in (".", ".."):
            return False

        profiles_root = self.settings.profiles_dir.resolve()
        profile_dir = (self.settings.profiles_dir / safe_name).resolve()

        try:
            profile_dir.relative_to(profiles_root)
        except ValueError:
            logger.warning(f"Refusing to delete profile outside profiles_dir: {profile_dir}")
            return False

        if profile_dir == profiles_root or not profile_dir.exists():
            return False

        kill_profile_chrome(profile_dir)
        shutil.rmtree(profile_dir, ignore_errors=True)

        if self.current_profile_path is not None:
            try:
                if self.current_profile_path.resolve() == profile_dir:
                    self.current_profile_path = None
            except Exception:
                self.current_profile_path = None

        deleted = not profile_dir.exists()
        if deleted:
            logger.info(f"Deleted profile directory for dead account: {account_email}")
        return deleted

    def _detect_chrome_version(self) -> Optional[int]:
        if self.settings.chrome_version_main:
            return self.settings.chrome_version_main

        chrome_paths = [
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
            Path.home() / "AppData" / "Local" / "Google" / "Chrome" / "Application" / "chrome.exe",
        ]

        for p in chrome_paths:
            path_obj = Path(p)
            if path_obj.exists():
                try:
                    import subprocess
                    cmd = f'(Get-Item "{str(path_obj)}").VersionInfo.ProductVersion'
                    res = subprocess.run(
                        ["powershell", "-NoProfile", "-Command", cmd],
                        capture_output=True,
                        text=True,
                        timeout=5,
                    )
                    ver_str = res.stdout.strip()
                    if ver_str and "." in ver_str:
                        major = int(ver_str.split(".")[0])
                        logger.debug(f"Detected installed Chrome version: {major} ({ver_str})")
                        return major
                except Exception as e:
                    logger.debug(f"Error reading Chrome version: {e}")

        return 152

    def _release_profile_lock(self, profile_path: Path):
        try:
            import subprocess
            import psutil

            profile_str = str(profile_path).lower()
            for proc in psutil.process_iter(["pid", "name", "cmdline"]):
                try:
                    if proc.info["name"] and "chrome" in proc.info["name"].lower():
                        cmdline = " ".join(proc.info["cmdline"] or []).lower()
                        if profile_str in cmdline:
                            try:
                                proc.wait(timeout=2.0)
                            except (psutil.TimeoutExpired, Exception):
                                logger.debug(f"Terminating unresponsive Chrome process (PID {proc.pid}) holding profile lock.")
                                proc.kill()
                except (psutil.NoSuchProcess, psutil.AccessDenied):
                    pass

            for lock_file in ["SingletonLock", "SingletonCookie", "SingletonSocket"]:
                lock_path = profile_path / lock_file
                if lock_path.exists():
                    try:
                        lock_path.unlink()
                        logger.debug(f"Removed stale lock file: {lock_file}")
                    except Exception:
                        pass
        except ImportError:
            logger.debug("psutil not available - skipping profile lock release. Install with: pip install psutil")
        except Exception as e:
            logger.debug(f"Profile lock release error: {e}")

    def create_driver(self, account: Optional[Union[Any, str]] = None) -> uc.Chrome:
        global _LAST_UC_LAUNCH_AT

        account_email = None
        proxy = None
        if isinstance(account, str):
            account_email = account
        elif account is not None:
            account_email = getattr(account, "email", None)
            proxy = getattr(account, "proxy", None)

        options = uc.ChromeOptions()
        chrome_ver = self._detect_chrome_version()

        mini_rect = None
        if self.window_mode == "headless":
            options.add_argument("--headless=new")
            options.add_argument("--window-size=1920,1080")
        elif self.window_mode == "background":
            off_x, off_y = get_offscreen_position()
            options.add_argument(f"--window-position={off_x},{off_y}")
            options.add_argument("--window-size=1280,900")
        elif self.window_mode == "tiled":
            tx, ty, tw, th = get_tiled_rect(self.worker_slot, self.total_slots)
            options.add_argument(f"--window-position={tx},{ty}")
            options.add_argument(f"--window-size={tw},{th}")
        elif self.window_mode == "mini":
            mx, my, mw, mh, mscale = get_mini_dock_rect(
                self.worker_slot,
                getattr(self.settings, "mini_window_corner", "top_left"),
                getattr(self.settings, "mini_window_size", "medium"),
                gap=getattr(self.settings, "mini_window_gap", 8),
            )
            dip_x, dip_y, dip_w, dip_h = _mini_dock_dip_rect(mx, my, mw, mh, mscale)
            mini_rect = (mx, my, mw, mh, dip_x, dip_y, dip_w, dip_h)
            self._mini_rect = (mx, my, mw, mh)
            options.add_argument(f"--window-position={dip_x},{dip_y}")
            options.add_argument(f"--window-size={dip_w},{dip_h}")
            options.add_argument(f"--force-device-scale-factor={mscale}")
        else:
            options.add_argument("--window-size=1280,900")

        options.add_argument("--enforce-webrtc-ip-permission-check")
        options.add_argument("--force-webrtc-ip-handling-policy=default_public_interface_only")

        options.add_argument("--disable-background-timer-throttling")
        options.add_argument("--disable-backgrounding-occluded-windows")
        options.add_argument("--disable-renderer-backgrounding")

        if proxy:
            options.add_argument(f"--proxy-server={proxy}")
            logger.info(f"Configured proxy server: {proxy} for: {account_email or 'anonymous'}")

        options.add_argument("--no-sandbox")
        options.add_argument("--disable-dev-shm-usage")
        options.add_argument("--disable-notifications")
        options.add_argument("--disable-popup-blocking")
        options.add_argument("--lang=en-US")
        options.add_argument("--no-first-run")
        options.add_argument("--no-default-browser-check")
        options.add_argument("--disable-fre")
        options.add_argument("--disable-sync")

        disable_pw_prompt = getattr(self.settings, "disable_save_password_prompt", True)
        disabled_features = "Translate,DiceWebSigninIntercept,CalculateNativeWinOcclusion"
        if disable_pw_prompt:
            disabled_features += ",PasswordManagerOnboarding"
        options.add_argument(f"--disable-features={disabled_features}")
        options.add_argument("--disable-signin-promo")
        options.add_experimental_option(
            "prefs",
            {
                "credentials_enable_service": not disable_pw_prompt,
                "credentials_enable_autosignin": not disable_pw_prompt,
                "profile.password_manager_enabled": not disable_pw_prompt,
                "profile.password_manager_leak_detection": not disable_pw_prompt,
            },
        )

        profile_path = None
        if account_email:
            profile_path = self.get_profile_path(account_email)
            self.current_profile_path = profile_path
            if profile_path:
                self._release_profile_lock(profile_path)
                _sync_profile_password_prompt_pref(profile_path, disable_pw_prompt)

        logger.info(
            f"Launching Chrome (v{chrome_ver}, mode={self.window_mode}, slot=W{self.worker_slot + 1}) "
            f"for: {account_email or 'anonymous'}"
        )

        stagger = getattr(self.settings, "worker_stagger_seconds", 1.5) if self.total_slots > 1 else 0.0

        with _UC_LAUNCH_LOCK:
            if stagger > 0 and _LAST_UC_LAUNCH_AT > 0:
                elapsed = time.time() - _LAST_UC_LAUNCH_AT
                if elapsed < stagger:
                    time.sleep(stagger - elapsed)

            driver_exec = None
            if self.total_slots > 1:
                driver_exec = _prepare_slot_driver_executable(
                    self.settings.profiles_dir, self.worker_slot, chrome_ver
                )

            try:
                uc_kwargs = {
                    "options": options,
                    "user_data_dir": str(profile_path) if profile_path else None,
                    "version_main": chrome_ver,
                    "use_subprocess": True,
                }
                if driver_exec:
                    uc_kwargs["driver_executable_path"] = driver_exec

                self.driver = uc.Chrome(**uc_kwargs)
                _LAST_UC_LAUNCH_AT = time.time()
                self.driver.keep_user_data_dir = True
                self.driver.set_page_load_timeout(self.settings.page_timeout_seconds)
                self.driver.implicitly_wait(10)

                if mini_rect is not None:
                    mx, my, mw, mh, dip_x, dip_y, dip_w, dip_h = mini_rect
                    try:
                        self.driver.set_window_rect(x=dip_x, y=dip_y, width=dip_w, height=dip_h)
                    except Exception:
                        pass
                    pids = self._collect_chrome_pids()
                    _win32_set_pid_tree_rect(pids, mx, my, mw, mh, keep_topmost=True, activate=False)

                return self.driver
            except Exception as e:
                logger.error(f"Failed to launch Chrome driver: {e}")
                raise

    def _collect_chrome_pids(self) -> set[int]:
        pids: set[int] = set()
        if not self.driver:
            return pids
        try:
            import psutil
            if self.current_profile_path:
                prof_str = str(self.current_profile_path).lower()
                for proc in psutil.process_iter(["pid", "name", "cmdline"]):
                    try:
                        if proc.info["name"] and "chrome" in proc.info["name"].lower():
                            cmdline = " ".join(proc.info["cmdline"] or []).lower()
                            if prof_str in cmdline:
                                pids.add(proc.pid)
                    except (psutil.NoSuchProcess, psutil.AccessDenied):
                        pass
            if not pids and hasattr(self.driver, "service") and getattr(self.driver.service, "process", None):
                drv_pid = self.driver.service.process.pid
                try:
                    parent = psutil.Process(drv_pid)
                    for child in parent.children(recursive=True):
                        if "chrome" in (child.name() or "").lower():
                            pids.add(child.pid)
                except Exception:
                    pass
        except Exception:
            pass
        return pids

    def bring_to_front(self) -> bool:
        if self.headless or not self.driver:
            return False
        try:
            if self.window_mode == "background":
                x = 80 + (self.worker_slot % 4) * 40
                y = 60 + (self.worker_slot % 4) * 30
                self.driver.set_window_size(1280, 900)
                self.driver.set_window_position(x, y)
            try:
                self.driver.switch_to.window(self.driver.current_window_handle)
            except Exception:
                pass
            pids = self._collect_chrome_pids()
            if self.window_mode == "mini" and self._mini_rect is not None:
                _win32_set_pid_tree_rect(pids, *self._mini_rect, keep_topmost=True, activate=False)
            _win32_bring_pid_tree_to_front(pids, keep_topmost=(self.window_mode == "mini"))
            return True
        except Exception as e:
            logger.debug(f"bring_to_front failed: {e}")
            return False

    def send_to_background(self) -> bool:
        if self.window_mode != "background" or not self.driver:
            return False
        try:
            off_x, off_y = get_offscreen_position()
            self.driver.set_window_position(off_x, off_y)
            return True
        except Exception as e:
            logger.debug(f"send_to_background failed: {e}")
            return False

    def _wait_for_sqlite_flush(self, profile_path: Path, timeout: float = 12.0) -> bool:
        from auth.profile_extractor import ProfileCookieExtractor

        start = time.time()
        pe = ProfileCookieExtractor(profile_path)
        while time.time() - start < timeout:
            try:
                cookies = pe.extract_cookies()
                if cookies and (cookies.get("SAPISID") or cookies.get("SID")):
                    elapsed = time.time() - start
                    logger.debug(
                        f"[OK] Profile cookies confirmed on disk in SQLite ({len(cookies)} cookies, {elapsed:.2f}s): {profile_path.name}"
                    )
                    return True
            except Exception:
                pass
            time.sleep(0.3)

        db = profile_path / "Default" / "Network" / "Cookies"
        if db.exists():
            try:
                import sqlite3
                conn = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
                count = conn.execute("SELECT count(*) FROM cookies").fetchone()[0]
                conn.close()
                if count > 0:
                    logger.debug(f"[OK] SQLite database flushed with {count} rows on disk: {profile_path.name}")
                    return True
            except Exception:
                pass

        logger.debug(f"[~] Cookie flush wait finished for {profile_path.name}")
        return False

    def flush_and_close(self, profile_path: Optional[Path] = None, timeout: float = 12.0) -> bool:
        if not self.driver:
            return True

        target_profile = profile_path or self.current_profile_path

        try:
            self.driver.execute_cdp_cmd("Browser.close", {})
            logger.debug("[*] Sent graceful close signal via CDP; waiting for cookie flush to disk...")
        except Exception as e:
            logger.debug(f"Browser.close CDP signal notice: {e}")

        flushed = False
        if target_profile:
            flushed = self._wait_for_sqlite_flush(target_profile, timeout=timeout)

        try:
            time.sleep(0.8)
            self.driver.quit()
        except Exception:
            pass
        finally:
            self.driver = None
            self.current_profile_path = None

        if target_profile and getattr(self.settings, "auto_clean_profile_caches", True):
            try:
                res = clean_profile_caches(target_profile)
                if res["freed_bytes"] > 0:
                    logger.info(
                        f"Cleaned {res['freed_bytes'] / (1024 * 1024):.1f} MB of Chrome caches for {target_profile.name}"
                    )
            except Exception:
                pass

        return flushed

    def close(self):
        if self.driver:
            if self.current_profile_path:
                self.flush_and_close(self.current_profile_path, timeout=5.0)
            else:
                try:
                    self.driver.quit()
                except Exception:
                    pass
                finally:
                    self.driver = None
                    self.current_profile_path = None

    def force_kill(self) -> int:
        """Immediately terminate Chrome and ChromeDriver without blocking on CDP/HTTP."""
        drv = self.driver
        prof = self.current_profile_path
        self.driver = None
        self.current_profile_path = None

        killed = 0
        try:
            import psutil
        except ImportError:
            psutil = None

        def _kill_tree(pid: Optional[int]) -> int:
            if not pid:
                return 0
            count = 0
            if psutil is not None:
                try:
                    parent = psutil.Process(pid)
                    procs = [parent]
                    try:
                        procs.extend(parent.children(recursive=True))
                    except (psutil.NoSuchProcess, psutil.AccessDenied):
                        pass
                    killed_procs = []
                    for p in procs:
                        try:
                            p.kill()
                            count += 1
                            killed_procs.append(p)
                        except (psutil.NoSuchProcess, psutil.AccessDenied):
                            pass
                    if killed_procs:
                        psutil.wait_procs(killed_procs, timeout=0.5)
                except (psutil.NoSuchProcess, psutil.AccessDenied):
                    pass
            return count

        if drv is not None:
            service = getattr(drv, "service", None)
            svc_proc = getattr(service, "process", None) if service is not None else None
            if svc_proc is not None:
                svc_pid = getattr(svc_proc, "pid", None)
                cnt = _kill_tree(svc_pid)
                if cnt == 0:
                    try:
                        svc_proc.kill()
                        cnt = 1
                    except Exception:
                        pass
                killed += cnt

            browser_pid = getattr(drv, "browser_pid", None)
            if browser_pid:
                killed += _kill_tree(browser_pid)

        if prof:
            killed += kill_profile_chrome(prof)

        return killed
