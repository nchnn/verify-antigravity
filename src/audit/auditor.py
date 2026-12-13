
import csv
import io
import json
import logging
import threading
from pathlib import Path
from datetime import datetime
from dataclasses import dataclass, asdict
from typing import List, Dict, Any, Optional
from colorama import init, Fore, Style
from tabulate import tabulate
from config.settings import get_settings
from domain.models import VerificationStatus
from storage.database import get_app_db

init(autoreset=True)


@dataclass
class AuditRecord:
    email: str
    status: VerificationStatus
    timestamp: str
    details: str = ""
    duration_seconds: float = 0.0

    def to_dict(self) -> Dict[str, Any]:
        data = asdict(self)
        data["status"] = self.status.value
        return data


class AccountAuditor:

    def __init__(self, log_level: int = logging.INFO):
        self.settings = get_settings()
        self._lock = threading.RLock()
        self.records: List[AuditRecord] = []
        self._setup_logger(log_level)

    def _setup_logger(self, log_level: int):
        self.logger = logging.getLogger("AntigravityAuditor")
        self.logger.setLevel(log_level)
        if not self.logger.handlers:
            handler = logging.StreamHandler()
            formatter = logging.Formatter(
                fmt="%(asctime)s [%(levelname)s] %(message)s",
                datefmt="%Y-%m-%d %H:%M:%S",
            )
            handler.setFormatter(formatter)
            self.logger.addHandler(handler)

    def log_status(
        self,
        email: str,
        status: VerificationStatus,
        details: str = "",
        duration_seconds: float = 0.0,
    ) -> AuditRecord:
        clean_detail = details.strip().split("\n")[0]
        if "Stacktrace:" in clean_detail:
            clean_detail = clean_detail.split("Stacktrace:")[0].strip()

        record = AuditRecord(
            email=email,
            status=status,
            timestamp=datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            details=clean_detail,
            duration_seconds=round(duration_seconds, 2),
        )
        with self._lock:
            self.records.append(record)

        color = Fore.WHITE
        if status in (VerificationStatus.SUCCESS_VERIFIED, VerificationStatus.ALREADY_VERIFIED):
            color = Fore.GREEN
        elif status == VerificationStatus.ACCESS_FORBIDDEN:
            color = Fore.RED
        elif status in (
            VerificationStatus.CHALLENGE_REQUIRED,
            VerificationStatus.VALIDATION_REQUIRED,
            VerificationStatus.SKIPPED_NO_PASSWORD,
        ):
            color = Fore.YELLOW
        elif status in (VerificationStatus.INVALID_CREDENTIALS, VerificationStatus.ERROR):
            color = Fore.RED + Style.BRIGHT

        self.logger.info(
            f"{color}[{status.value}] {email} - {clean_detail} ({record.duration_seconds}s){Style.RESET_ALL}"
        )
        return record

    def export_reports(self) -> str:
        with self._lock:
            records_data = [r.to_dict() for r in self.records]
            run_id = get_app_db(self.settings).save_audit_run(records_data)
        self.logger.info(f"Audit run saved to SQLite ({run_id})")
        return run_id

    @staticmethod
    def format_report_json(report: Dict[str, Any]) -> str:
        return json.dumps(
            {
                "id": report.get("id"),
                "generated_at": report.get("generated_at"),
                "total_accounts": report.get("total_accounts", len(report.get("records", []))),
                "records": report.get("records", []),
            },
            indent=2,
        )

    @staticmethod
    def format_report_csv(report: Dict[str, Any]) -> str:
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["Email", "Status", "Timestamp", "Duration (s)", "Details"])
        for r in report.get("records", []):
            writer.writerow(
                [
                    r.get("email", ""),
                    r.get("status", ""),
                    r.get("timestamp", ""),
                    r.get("duration_seconds", 0.0),
                    r.get("details", ""),
                ]
            )
        return buf.getvalue()

    @staticmethod
    def format_report_markdown(report: Dict[str, Any]) -> str:
        records = report.get("records", [])
        now_str = report.get("generated_at") or datetime.now().strftime("%Y-%m-%d %H:%M:%S")

        status_counts: Dict[str, int] = {}
        for r in records:
            st = r.get("status", "")
            status_counts[st] = status_counts.get(st, 0) + 1

        md_lines = [
            "<!--",
            "File: AUDIT_SUMMARY.md",
            f"Last Modified: {now_str}",
            "-->",
            "",
            "# Antigravity Account Verification - Audit Summary",
            "",
            f"- **Generated At**: `{now_str}`",
            f"- **Total Accounts Audited**: `{len(records)}`",
            "",
            "### Summary Metrics",
            "",
        ]

        badge_map = {
            VerificationStatus.SUCCESS_VERIFIED.value: "✅ `SUCCESS_VERIFIED`",
            VerificationStatus.ALREADY_VERIFIED.value: "✅ `ALREADY_VERIFIED`",
            VerificationStatus.ACCESS_FORBIDDEN.value: "🚫 `ACCESS_FORBIDDEN`",
            VerificationStatus.CHALLENGE_REQUIRED.value: "⚠️ `CHALLENGE_REQUIRED`",
            VerificationStatus.INVALID_CREDENTIALS.value: "🔑 `INVALID_CREDENTIALS`",
            VerificationStatus.SKIPPED_NO_PASSWORD.value: "⏭️ `SKIPPED_NO_PASSWORD`",
            VerificationStatus.ERROR.value: "❌ `ERROR`",
        }

        for st, count in status_counts.items():
            badge = badge_map.get(st, f"`{st}`")
            md_lines.append(f"- {badge}: **{count}**")

        md_lines.extend([
            "",
            "---",
            "",
            "### Verification Records",
            "",
            "| # | Account | Status | Duration | Diagnostic Details |",
            "| -: | :--- | :--- | :---: | :--- |",
        ])

        for idx, r in enumerate(records, start=1):
            st = r.get("status", "")
            badge = badge_map.get(st, f"`{st}`")
            clean_detail = str(r.get("details", "")).replace("|", "\\|")
            md_lines.append(
                f"| {idx} | `{r.get('email', '')}` | {badge} | {r.get('duration_seconds', 0.0)}s | {clean_detail} |"
            )

        md_lines.append("")
        return "\n".join(md_lines)

    def print_summary(self):
        if not self.records:
            print("\nNo accounts were audited.")
            return

        status_counts = {}
        for r in self.records:
            status_counts[r.status.value] = status_counts.get(r.status.value, 0) + 1

        summary_parts = [f"{k}: {v}" for k, v in status_counts.items()]

        print("\n" + "=" * 65)
        print(f"{Fore.CYAN}{Style.BRIGHT}ANTIGRAVITY ACCOUNT VERIFICATION COMPLETE{Style.RESET_ALL}")
        print("=" * 65)
        print(f"Total Accounts Processed: {len(self.records)}")
        print(f"{Fore.YELLOW}Results: {', '.join(summary_parts)}{Style.RESET_ALL}")
        print("-" * 65)
        print(f"{Fore.GREEN}[*] Audit report saved to SQLite: {Fore.WHITE}{self.settings.resolved_db_path.name}{Style.RESET_ALL}")
        print("=" * 65 + "\n")
