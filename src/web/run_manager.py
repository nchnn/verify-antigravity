import re
import sys
import time
import uuid
import queue
import asyncio
import logging
import threading
import concurrent.futures
from collections import deque
from datetime import datetime
from typing import Any, Dict, List, Optional, Set

from audit.auditor import AccountAuditor
from auth.token_extractor import TokenExtractor
from config.settings import get_settings
from core.account_processor import force_kill_chrome, process_account
from core.browser import BrowserManager, VALID_WINDOW_MODES
from core.power_manager import SystemKeepAwake
from loaders.account_loader import Account, AccountLoader

_ANSI_RE = re.compile(r"\x1b\[[0-9;]*m")


def _classify_log_level(text: str, default_level: str = "INFO") -> str:
    upper = text.upper()
    if "[OK]" in upper or "[SUCCESS]" in upper or "SUCCESS_VERIFIED" in upper:
        return "OK"
    if "[RETRY]" in upper:
        return "RETRY"
    if "[SKIP]" in upper:
        return "SKIP"
    if "[FAIL]" in upper or "[ERROR]" in upper or "ERROR" in upper or "INVALID_CREDENTIALS" in upper:
        return "ERROR"
    if "[!]" in upper or "[~]" in upper or "WARNING" in upper or "CHALLENGE_REQUIRED" in upper or "VALIDATION_REQUIRED" in upper:
        return "WARNING"
    return default_level


class _RunLogHandler(logging.Handler):
    def __init__(self, emit_log_fn):
        super().__init__()
        self.emit_log_fn = emit_log_fn

    def emit(self, record: logging.LogRecord):
        try:
            msg = _ANSI_RE.sub("", record.getMessage()).strip()
            if not msg:
                return
            level = _classify_log_level(msg, record.levelname)
            self.emit_log_fn(level, msg)
        except Exception:
            pass


class _StreamCapture:
    def __init__(self, original_stream, emit_log_fn):
        self.original = original_stream
        self.emit_log_fn = emit_log_fn
        self._lock = threading.Lock()
        self._buffer = ""

    def write(self, data: str):
        if self.original:
            try:
                self.original.write(data)
            except Exception:
                pass
        if not data:
            return
        with self._lock:
            self._buffer += data
            while "\n" in self._buffer:
                line, self._buffer = self._buffer.split("\n", 1)
                clean = _ANSI_RE.sub("", line).strip()
                if clean:
                    self.emit_log_fn(_classify_log_level(clean), clean)

    def flush(self):
        if self.original:
            try:
                self.original.flush()
            except Exception:
                pass

    def isatty(self) -> bool:
        return False

    def __getattr__(self, item):
        return getattr(self.original, item)


class VerificationRunManager:
    def __init__(self):
        self._lock = threading.RLock()
        self._thread_ctx = threading.local()
        self._ws_clients: Set[Any] = set()
        self._loop: Optional[asyncio.AbstractEventLoop] = None
        self._log_buffer: deque = deque(maxlen=500)
        self._cancel_event = threading.Event()
        self._worker_thread: Optional[threading.Thread] = None
        self._worker_browsers: Dict[str, BrowserManager] = {}
        self._workers: Dict[str, Dict[str, Any]] = {}

        self._state: str = "idle"
        self._run_id: Optional[str] = None
        self._started_at: Optional[str] = None
        self._started_epoch: Optional[float] = None
        self._finished_at: Optional[str] = None
        self._total: int = 0
        self._completed: int = 0
        self._concurrency: int = 1
        self._window_mode: str = "background"
        self._keep_awake_active: bool = False
        self._auto_focus_on_challenge: bool = True
        self._current_account: Optional[str] = None
        self._current_step: Optional[str] = None
        self._current_step_detail: str = ""
        self._active_challenges: Dict[str, Dict[str, Any]] = {}
        self._results: List[Dict[str, Any]] = []
        self._skipped_credentials: List[str] = []
        self._options: Dict[str, Any] = {}

    def set_event_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def register_ws(self, ws: Any) -> None:
        with self._lock:
            self._ws_clients.add(ws)

    def unregister_ws(self, ws: Any) -> None:
        with self._lock:
            self._ws_clients.discard(ws)

    def _broadcast(self, payload: Dict[str, Any]) -> None:
        loop = self._loop
        with self._lock:
            clients = list(self._ws_clients)
        if not loop or not clients or loop.is_closed():
            return

        async def _send_all():
            dead = []
            for ws in clients:
                try:
                    await ws.send_json(payload)
                except Exception:
                    dead.append(ws)
            if dead:
                with self._lock:
                    for ws in dead:
                        self._ws_clients.discard(ws)

        try:
            asyncio.run_coroutine_threadsafe(_send_all(), loop)
        except Exception:
            pass

    def _emit_log(
        self,
        level: str,
        message: str,
        email: Optional[str] = None,
        worker_slot: Optional[str] = None,
    ) -> None:
        ctx_slot = getattr(self._thread_ctx, "worker_slot", None)
        ctx_email = getattr(self._thread_ctx, "email", None)
        entry = {
            "id": uuid.uuid4().hex[:10],
            "timestamp": datetime.now().strftime("%H:%M:%S"),
            "level": level,
            "email": email or ctx_email or self._current_account,
            "worker_slot": worker_slot or ctx_slot,
            "message": message,
        }
        with self._lock:
            self._log_buffer.append(entry)
        self._broadcast({"type": "log", "entry": entry})

    def _handle_processor_event(self, event: Dict[str, Any]) -> None:
        etype = event.get("type")
        slot_num = event.get("worker_slot")
        slot_id = f"W{int(slot_num) + 1}" if slot_num is not None else getattr(self._thread_ctx, "worker_slot", None)
        email = event.get("email") or getattr(self._thread_ctx, "email", None) or self._current_account

        if etype == "step":
            with self._lock:
                self._current_account = email
                self._current_step = event.get("step")
                self._current_step_detail = event.get("detail", "")
                if slot_id and slot_id in self._workers:
                    self._workers[slot_id]["step"] = event.get("step")
                    self._workers[slot_id]["step_detail"] = event.get("detail", "")
                    bm = self._worker_browsers.get(slot_id)
                    self._workers[slot_id]["has_driver"] = bool(bm and bm.driver)
            self._broadcast({"type": "run_status", "snapshot": self.get_status()})

        elif etype == "challenge_required":
            challenge = {
                "challenge_type": event.get("challenge_type", "unknown"),
                "email": email,
                "worker_slot": slot_id,
                "qr_image_base64": event.get("qr_image_base64", ""),
                "deep_link": event.get("deep_link", ""),
                "validation_url": event.get("validation_url", ""),
                "page_url": event.get("page_url", ""),
                "timeout_seconds": event.get("timeout_seconds", 120),
                "elapsed_seconds": event.get("elapsed_seconds", 0),
                "started_at_epoch": time.time(),
                "message": event.get("message", "Action required in Chrome."),
            }
            with self._lock:
                if email:
                    self._active_challenges[email] = challenge
                if slot_id and slot_id in self._workers:
                    self._workers[slot_id]["needs_attention"] = True
            self._broadcast({"type": "challenge_required", "challenge": challenge})
            self._broadcast({"type": "run_status", "snapshot": self.get_status()})

        elif etype == "challenge_resolved":
            with self._lock:
                if email:
                    self._active_challenges.pop(email, None)
                if slot_id and slot_id in self._workers:
                    self._workers[slot_id]["needs_attention"] = False
            self._broadcast({"type": "challenge_resolved", "email": email, "worker_slot": slot_id})
            self._broadcast({"type": "run_status", "snapshot": self.get_status()})

    def get_status(self) -> Dict[str, Any]:
        with self._lock:
            elapsed = 0.0
            if self._state in ("running", "stopping") and self._started_epoch:
                elapsed = round(time.time() - self._started_epoch, 1)
            challenges_list = [dict(c) for c in self._active_challenges.values()]
            first_challenge = challenges_list[0] if challenges_list else None
            workers_list = [dict(w) for w in self._workers.values()]
            return {
                "run_id": self._run_id,
                "state": self._state,
                "started_at": self._started_at,
                "finished_at": self._finished_at,
                "elapsed_seconds": elapsed,
                "total": self._total,
                "completed": self._completed,
                "concurrency": self._concurrency,
                "window_mode": self._window_mode,
                "keep_awake_active": self._keep_awake_active,
                "auto_focus_on_challenge": self._auto_focus_on_challenge,
                "workers": workers_list,
                "current_account": self._current_account,
                "current_step": self._current_step,
                "current_step_detail": self._current_step_detail,
                "active_challenge": first_challenge,
                "active_challenges": challenges_list,
                "results": list(self._results),
                "skipped_credentials": list(self._skipped_credentials),
                "options": dict(self._options),
                "logs": list(self._log_buffer),
            }

    def bring_worker_to_front(self, slot_id: str) -> bool:
        with self._lock:
            bm = self._worker_browsers.get(slot_id)
        if not bm:
            return False
        return bm.bring_to_front()

    def send_worker_to_background(self, slot_id: str) -> bool:
        with self._lock:
            bm = self._worker_browsers.get(slot_id)
        if not bm:
            return False
        return bm.send_to_background()

    def start_run(
        self,
        emails: Optional[List[str]] = None,
        headless: Optional[bool] = None,
        extract_tokens: bool = True,
        auto_sync_9router: bool = True,
        concurrency: Optional[int] = None,
        window_mode: Optional[str] = None,
        keep_awake: Optional[bool] = None,
        auto_focus_on_challenge: Optional[bool] = None,
    ) -> Dict[str, Any]:
        with self._lock:
            if self._state in ("running", "stopping"):
                raise RuntimeError("A verification run is already active")

            loader = AccountLoader()
            all_accounts = loader.load_accounts()
            if emails:
                wanted = {e.strip().lower() for e in emails if e and e.strip()}
                target_accounts = [a for a in all_accounts if a.email.lower() in wanted]
            else:
                target_accounts = all_accounts

            if not target_accounts:
                raise ValueError("No matching accounts found in queue to verify")

            settings = get_settings()

            if headless is True:
                effective_mode = "headless"
            elif window_mode and window_mode.strip().lower() in VALID_WINDOW_MODES:
                effective_mode = window_mode.strip().lower()
            elif headless is False:
                cfg_mode = getattr(settings, "browser_window_mode", "background")
                effective_mode = cfg_mode if cfg_mode != "headless" else "background"
            else:
                effective_mode = "headless" if settings.browser_headless else getattr(settings, "browser_window_mode", "background")

            effective_headless = effective_mode == "headless"
            req_workers = concurrency if concurrency is not None else getattr(settings, "max_concurrent_workers", 1)
            effective_concurrency = max(1, min(10, int(req_workers), len(target_accounts)))
            effective_keep_awake = getattr(settings, "keep_awake_during_run", True) if keep_awake is None else bool(keep_awake)
            effective_auto_focus = getattr(settings, "auto_focus_on_challenge", True) if auto_focus_on_challenge is None else bool(auto_focus_on_challenge)

            self._cancel_event.clear()
            self._state = "running"
            self._run_id = uuid.uuid4().hex[:12]
            self._started_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            self._started_epoch = time.time()
            self._finished_at = None
            self._total = len(target_accounts)
            self._completed = 0
            self._concurrency = effective_concurrency
            self._window_mode = effective_mode
            self._keep_awake_active = effective_keep_awake
            self._auto_focus_on_challenge = effective_auto_focus
            self._workers = {}
            self._worker_browsers = {}
            self._current_account = target_accounts[0].email
            self._current_step = "queued"
            self._current_step_detail = "Starting verification run"
            self._active_challenges = {}
            self._results = []
            self._skipped_credentials = []
            self._options = {
                "headless": effective_headless,
                "window_mode": effective_mode,
                "concurrency": effective_concurrency,
                "keep_awake": effective_keep_awake,
                "auto_focus_on_challenge": effective_auto_focus,
                "extract_tokens": extract_tokens,
                "auto_sync_9router": auto_sync_9router,
            }

        self._emit_log(
            "INFO",
            f"Starting run {self._run_id}: {len(target_accounts)} account(s), workers={effective_concurrency}, mode={effective_mode}",
        )
        self._broadcast({"type": "run_status", "snapshot": self.get_status()})

        worker = threading.Thread(
            target=self._run_worker,
            args=(
                target_accounts,
                effective_mode,
                effective_concurrency,
                effective_keep_awake,
                effective_auto_focus,
                extract_tokens,
                auto_sync_9router,
            ),
            daemon=True,
        )
        self._worker_thread = worker
        worker.start()
        return self.get_status()

    def stop_run(self) -> Dict[str, Any]:
        with self._lock:
            if self._state not in ("running", "stopping"):
                return self.get_status()
            self._state = "stopping"
            self._cancel_event.set()
            self._active_challenges.clear()
            for worker_info in self._workers.values():
                worker_info["needs_attention"] = False
            bms = list(self._worker_browsers.values())

        self._emit_log("WARNING", "Stop requested. Cancelling active workers...")

        def _force_cleanup():
            def _kill_one(bm):
                try:
                    if hasattr(bm, "force_kill"):
                        bm.force_kill()
                    elif bm.driver:
                        bm.close()
                except Exception:
                    pass

            threads = []
            for bm in bms:
                if not bm:
                    continue
                t = threading.Thread(target=_kill_one, args=(bm,), daemon=True)
                t.start()
                threads.append(t)
            for t in threads:
                t.join(timeout=1.0)
            try:
                force_kill_chrome(automation_only=True)
            except Exception:
                pass

        threading.Thread(target=_force_cleanup, daemon=True).start()
        self._broadcast({"type": "run_status", "snapshot": self.get_status()})
        return self.get_status()

    def _run_worker(
        self,
        accounts: List[Account],
        window_mode: str,
        concurrency: int,
        keep_awake: bool,
        auto_focus_on_challenge: bool,
        extract_tokens: bool,
        auto_sync_9router: bool,
    ) -> None:
        logger = logging.getLogger("AntigravityAuditor")
        log_handler = _RunLogHandler(self._emit_log)
        logger.addHandler(log_handler)

        orig_stdout = sys.stdout
        sys.stdout = _StreamCapture(orig_stdout, self._emit_log)

        auditor = AccountAuditor()
        loader = AccountLoader()
        extractor = TokenExtractor()
        skipped: List[str] = []
        skipped_lock = threading.Lock()

        slot_queue: queue.Queue = queue.Queue()
        for slot_idx in range(concurrency):
            slot_queue.put(slot_idx)

        def _process_one(acc: Account) -> None:
            if self._cancel_event.is_set():
                return

            slot_idx = slot_queue.get()
            slot_id = f"W{slot_idx + 1}"
            self._thread_ctx.worker_slot = slot_id
            self._thread_ctx.email = acc.email

            bm = BrowserManager(
                window_mode=window_mode,
                worker_slot=slot_idx,
                total_slots=concurrency,
            )

            with self._lock:
                self._worker_browsers[slot_id] = bm
                self._workers[slot_id] = {
                    "slot_id": slot_id,
                    "slot_index": slot_idx,
                    "email": acc.email,
                    "step": "token_check",
                    "step_detail": "Preparing account",
                    "started_at": datetime.now().strftime("%H:%M:%S"),
                    "window_mode": window_mode,
                    "has_driver": False,
                    "needs_attention": False,
                }
                self._current_account = acc.email
                self._current_step = "token_check"
                self._current_step_detail = "Preparing account"
            self._broadcast({"type": "run_status", "snapshot": self.get_status()})

            local_skipped: List[str] = []
            try:
                with auditor._lock:
                    prev_len = len(auditor.records)

                process_account(
                    account=acc,
                    browser_manager=bm,
                    auditor=auditor,
                    loader=loader,
                    extractor=extractor,
                    extract_tokens=extract_tokens,
                    skipped_credentials=local_skipped,
                    auto_sync_9router=auto_sync_9router,
                    event_callback=self._handle_processor_event,
                    cancel_event=self._cancel_event,
                    worker_slot=slot_idx,
                    auto_focus_on_challenge=auto_focus_on_challenge,
                )

                with auditor._lock:
                    new_records = [
                        r.to_dict() for r in auditor.records if r.email == acc.email
                    ]
                    if not new_records and len(auditor.records) > prev_len:
                        new_records = [r.to_dict() for r in auditor.records[prev_len:]]

                if local_skipped:
                    with skipped_lock:
                        skipped.extend(local_skipped)

                with self._lock:
                    existing_keys = {(r["email"], r["timestamp"]) for r in self._results}
                    for rec in new_records:
                        key = (rec["email"], rec["timestamp"])
                        if key not in existing_keys:
                            self._results.append(rec)
                            existing_keys.add(key)
                    self._skipped_credentials = list(skipped)
                    self._completed += 1
                    self._active_challenges.pop(acc.email, None)
            except Exception as e:
                self._emit_log("ERROR", f"Worker {slot_id} error for {acc.email}: {e}", email=acc.email, worker_slot=slot_id)
            finally:
                try:
                    bm.close()
                except Exception:
                    pass
                with self._lock:
                    self._worker_browsers.pop(slot_id, None)
                    self._workers.pop(slot_id, None)
                    self._active_challenges.pop(acc.email, None)
                self._thread_ctx.worker_slot = None
                self._thread_ctx.email = None
                slot_queue.put(slot_idx)
                self._broadcast({"type": "run_status", "snapshot": self.get_status()})

        try:
            with SystemKeepAwake(enabled=keep_awake) as ka:
                with self._lock:
                    self._keep_awake_active = ka.active or keep_awake
                self._broadcast({"type": "run_status", "snapshot": self.get_status()})

                with concurrent.futures.ThreadPoolExecutor(max_workers=concurrency) as pool:
                    futures = [pool.submit(_process_one, acc) for acc in accounts]
                    for fut in concurrent.futures.as_completed(futures):
                        try:
                            fut.result()
                        except Exception as e:
                            self._emit_log("ERROR", f"Worker future error: {e}")
        except Exception as e:
            self._emit_log("ERROR", f"Verification worker error: {e}")
        finally:
            if auditor.records:
                try:
                    auditor.export_reports()
                except Exception as ex:
                    self._emit_log("WARNING", f"Failed to export audit reports: {ex}")

            sys.stdout = orig_stdout
            logger.removeHandler(log_handler)

            with self._lock:
                self._worker_browsers = {}
                self._workers = {}
                self._active_challenges = {}
                self._keep_awake_active = False
                self._current_step = None
                self._current_step_detail = ""
                self._state = "idle"
                self._finished_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

            self._emit_log("INFO", f"Run finished ({self._completed}/{self._total} completed).")
            self._broadcast({"type": "run_finished", "snapshot": self.get_status()})
            self._broadcast({"type": "run_status", "snapshot": self.get_status()})


_run_manager_instance: Optional[VerificationRunManager] = None


def get_run_manager() -> VerificationRunManager:
    global _run_manager_instance
    if _run_manager_instance is None:
        _run_manager_instance = VerificationRunManager()
    return _run_manager_instance
