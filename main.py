import sys
import time
import queue
import argparse
import threading
import concurrent.futures

if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

from config.settings import get_settings
from loaders.account_loader import AccountLoader, Account
from audit.auditor import AccountAuditor, VerificationStatus
from core.browser import BrowserManager
from core.power_manager import SystemKeepAwake
from auth.token_extractor import TokenExtractor
from core.account_processor import process_account


def parse_args():
    parser = argparse.ArgumentParser(
        description="Antigravity Account Verification & Google OAuth Automation Suite"
    )
    parser.add_argument(
        "-a",
        "--account",
        type=str,
        default=None,
        help="Target a specific email from accounts.txt (or all accounts if omitted)",
    )
    parser.add_argument(
        "-l",
        "--list",
        action="store_true",
        help="List loaded accounts and password resolution without running automation",
    )
    parser.add_argument(
        "--headless",
        action="store_true",
        help="Run browser in headless mode (default is headed for interactive handling)",
    )
    parser.add_argument(
        "--accounts-file",
        type=str,
        default=None,
        help="Path to custom accounts text file (default: accounts.txt)",
    )
    parser.add_argument(
        "--no-extract-tokens",
        action="store_true",
        help="Disable automatic extraction of tokens and cookies upon verification",
    )
    parser.add_argument(
        "--web",
        action="store_true",
        help="Start the localhost web control panel on 127.0.0.1",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=None,
        help="Port for the localhost web server (default: 8000)",
    )
    parser.add_argument(
        "--no-open",
        action="store_true",
        help="Do not automatically open the browser when starting --web",
    )
    parser.add_argument(
        "--workers",
        type=int,
        default=None,
        help="Number of concurrent browser workers (1-10)",
    )
    parser.add_argument(
        "--window-mode",
        type=str,
        choices=["background", "tiled", "normal", "headless"],
        default=None,
        help="Browser window placement mode (default from .env: background)",
    )
    parser.add_argument(
        "--no-keep-awake",
        action="store_true",
        help="Disable keeping Windows awake during verification runs",
    )
    parser.add_argument(
        "--no-auto-focus",
        action="store_true",
        help="Do not automatically bring Chrome to front on interactive challenges",
    )
    return parser.parse_args()


def display_account_list(accounts: list[Account]):
    print(f"\nFound {len(accounts)} accounts:")
    print("-" * 60)
    for i, acc in enumerate(accounts, start=1):
        pw_type = "DEFAULT FALLBACK" if acc.is_fallback_password else "CUSTOM"
        print(f"[{i:02d}] {acc.email:<35} | {pw_type:<16} | Pass: {acc.mask_password()}")
    print("-" * 60 + "\n")


def run_web_server(port: int, open_browser: bool = True):
    import threading
    import webbrowser
    import uvicorn
    from web.server import create_app

    host = "127.0.0.1"
    url = f"http://{host}:{port}"
    print(f"\n[*] Starting verifyAntigravity Web Control Panel at {url}")
    print("[*] Press Ctrl+C to stop.\n")

    if open_browser:
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()

    uvicorn.run(create_app(), host=host, port=port, log_level="info")


def main():
    args = parse_args()
    settings = get_settings()

    if args.web:
        port = args.port or getattr(settings, "web_port", 8000)
        run_web_server(port=port, open_browser=not args.no_open)
        return
    loader = AccountLoader(args.accounts_file)
    auditor = AccountAuditor()
    extractor = TokenExtractor()

    extract_enabled = settings.extract_tokens and not args.no_extract_tokens

    try:
        accounts = loader.load_accounts(target_email=args.account)
    except Exception as e:
        print(f"Error loading accounts: {e}")
        sys.exit(1)

    if not accounts:
        print("No matching accounts found to process.")
        sys.exit(0)

    if args.list:
        display_account_list(accounts)
        sys.exit(0)

    workers = max(1, min(10, args.workers or getattr(settings, "max_concurrent_workers", 1), len(accounts)))
    if args.headless:
        window_mode = "headless"
    elif args.window_mode:
        window_mode = args.window_mode
    elif settings.browser_headless:
        window_mode = "headless"
    else:
        window_mode = getattr(settings, "browser_window_mode", "background")

    keep_awake = getattr(settings, "keep_awake_during_run", True) and not args.no_keep_awake
    auto_focus = getattr(settings, "auto_focus_on_challenge", True) and not args.no_auto_focus

    print("\n" + "=" * 60)
    print("STARTING ANTIGRAVITY ACCOUNT VERIFICATION")
    print(f"Target count: {len(accounts)}")
    print(f"Workers: {workers} | Window mode: {window_mode} | Auto-focus: {auto_focus}")
    print(f"Extract tokens/cookies: {extract_enabled}")
    print("=" * 60 + "\n")

    skipped_credentials: list[str] = []
    skipped_lock = threading.Lock()
    cancel_event = threading.Event()

    try:
        with SystemKeepAwake(enabled=keep_awake):
            if workers <= 1:
                browser_manager = BrowserManager(
                    window_mode=window_mode,
                    worker_slot=0,
                    total_slots=1,
                )
                for index, acc in enumerate(accounts, start=1):
                    print(f"\n>>> Processing [{index}/{len(accounts)}]: {acc.email}")
                    process_account(
                        account=acc,
                        browser_manager=browser_manager,
                        auditor=auditor,
                        loader=loader,
                        extractor=extractor,
                        extract_tokens=extract_enabled,
                        skipped_credentials=skipped_credentials,
                        cancel_event=cancel_event,
                        worker_slot=0,
                        auto_focus_on_challenge=auto_focus,
                    )
                    time.sleep(0.5)
            else:
                slot_queue: queue.Queue = queue.Queue()
                for s in range(workers):
                    slot_queue.put(s)

                def _run_one(index: int, acc: Account):
                    if cancel_event.is_set():
                        return
                    slot_idx = slot_queue.get()
                    bm = BrowserManager(
                        window_mode=window_mode,
                        worker_slot=slot_idx,
                        total_slots=workers,
                    )
                    local_skipped: list[str] = []
                    try:
                        print(f"\n>>> [W{slot_idx + 1}] Processing [{index}/{len(accounts)}]: {acc.email}")
                        process_account(
                            account=acc,
                            browser_manager=bm,
                            auditor=auditor,
                            loader=loader,
                            extractor=extractor,
                            extract_tokens=extract_enabled,
                            skipped_credentials=local_skipped,
                            cancel_event=cancel_event,
                            worker_slot=slot_idx,
                            auto_focus_on_challenge=auto_focus,
                        )
                        if local_skipped:
                            with skipped_lock:
                                skipped_credentials.extend(local_skipped)
                    finally:
                        bm.close()
                        slot_queue.put(slot_idx)

                with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
                    futures = [pool.submit(_run_one, idx, acc) for idx, acc in enumerate(accounts, start=1)]
                    for fut in concurrent.futures.as_completed(futures):
                        fut.result()
    except KeyboardInterrupt:
        cancel_event.set()
        print("\nVerification process interrupted by user.")
    finally:
        auditor.export_reports()
        auditor.print_summary()

        if skipped_credentials:
            sep = "=" * 60
            print(f"\n{sep}")
            print(f"\u26a0\ufe0f  SKIPPED ACCOUNTS - INVALID CREDENTIALS ({len(skipped_credentials)})")
            print(f"{sep}")
            print("The following accounts were skipped due to incorrect password")
            print("or unrecognized email. They remain in accounts.txt so you can")
            print("fix the password and re-run.\n")
            for i, email in enumerate(skipped_credentials, start=1):
                print(f"  [{i:02d}] {email}")
            print(f"\n{sep}\n")


if __name__ == "__main__":
    main()
