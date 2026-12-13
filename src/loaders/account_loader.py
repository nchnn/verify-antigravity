
import re
import threading
from pathlib import Path
from dataclasses import dataclass
from typing import List, Optional
from config.settings import get_settings
from domain.models import Account
from storage.database import get_app_db

_ACCOUNTS_FILE_LOCK = threading.Lock()
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_BARE_USER_RE = re.compile(r"^[^@\s:]+$")


def normalize_email(raw: str, default_domain: str = "gmail.com") -> Optional[str]:
    if not raw:
        return None
    cleaned = raw.strip()
    if not cleaned:
        return None
    if "@" not in cleaned:
        if not _BARE_USER_RE.match(cleaned):
            return None
        cleaned = f"{cleaned}@{default_domain}"
    if not _EMAIL_RE.match(cleaned):
        return None
    return cleaned


class AccountLoader:
    def __init__(self, file_path: Optional[Path] = None):
        self.settings = get_settings()
        self._use_db = file_path is None
        self.file_path = Path(file_path) if file_path else self.settings.resolved_db_path

    def _refresh_settings(self):
        self.settings = get_settings()
        if self._use_db:
            self.file_path = self.settings.resolved_db_path

    def _db(self):
        return get_app_db(self.settings)

    def _row_to_account(self, row: dict) -> Account:
        raw_pw = (row.get("password") or "").strip()
        is_fallback = not bool(raw_pw)
        resolved_pw = raw_pw if raw_pw else self.settings.default_account_password
        return Account(
            email=row["email"],
            password=resolved_pw,
            proxy=(row.get("proxy") or "").strip() or None,
            is_fallback_password=is_fallback,
            source_line=int(row.get("id") or 0),
        )

    def load_accounts(self, target_email: Optional[str] = None) -> List[Account]:
        self._refresh_settings()
        target_norm = None
        if target_email:
            norm = normalize_email(target_email)
            target_norm = (norm or target_email.strip()).lower()

        if self._use_db:
            rows = self._db().list_accounts(target_email=target_norm)
            return [self._row_to_account(r) for r in rows]

        if not self.file_path.exists():
            raise FileNotFoundError(f"Accounts file not found at: {self.file_path}")

        accounts: List[Account] = []

        with _ACCOUNTS_FILE_LOCK:
            with open(self.file_path, "r", encoding="utf-8") as f:
                lines = f.readlines()

        for line_no, raw_line in enumerate(lines, start=1):
            line = raw_line.strip()
            if not line or line.startswith("#"):
                continue

            email, password, is_fallback, proxy = self._parse_line(line, include_proxy=True)
            if not email:
                continue

            if target_norm and email.lower() != target_norm:
                continue

            accounts.append(
                Account(
                    email=email,
                    password=password,
                    proxy=proxy,
                    is_fallback_password=is_fallback,
                    source_line=line_no,
                )
            )

        return accounts

    def remove_account(self, email: str) -> bool:
        self._refresh_settings()
        norm = normalize_email(email)
        email_norm = (norm or email.strip()).lower()

        if self._use_db:
            return self._db().remove_account(email_norm)

        if not self.file_path.exists():
            return False

        with _ACCOUNTS_FILE_LOCK:
            new_lines: List[str] = []
            removed = False

            with open(self.file_path, "r", encoding="utf-8") as f:
                lines = f.readlines()

            for line in lines:
                stripped = line.strip()
                if not stripped or stripped.startswith("#"):
                    new_lines.append(line)
                    continue

                parsed_email, _, _ = self._parse_line(stripped)
                if parsed_email and parsed_email.lower() == email_norm:
                    removed = True
                    continue
                new_lines.append(line)

            if removed:
                with open(self.file_path, "w", encoding="utf-8") as f:
                    f.writelines(new_lines)

        return removed

    def _format_entry(self, email: str, password: str = "", proxy: Optional[str] = None) -> str:
        clean_pw = (password or "").strip()
        clean_proxy = (proxy or "").strip()
        if clean_proxy:
            return f"{email}:{clean_pw}:{clean_proxy}\n"
        if clean_pw:
            return f"{email}:{clean_pw}\n"
        return f"{email}:\n"

    def add_account(self, email: str, password: str = "", proxy: Optional[str] = None) -> Account:
        self._refresh_settings()
        norm_email = normalize_email(email)
        if not norm_email:
            raise ValueError(f"Invalid email or username: {email!r}")

        if self._use_db:
            clean_pw = (password or "").strip()
            clean_proxy = (proxy or "").strip() or None
            row = self._db().add_account(norm_email, clean_pw, clean_proxy)
            return self._row_to_account(row)

        with _ACCOUNTS_FILE_LOCK:
            existing_lines: List[str] = []
            if self.file_path.exists():
                with open(self.file_path, "r", encoding="utf-8") as f:
                    existing_lines = f.readlines()

            for line in existing_lines:
                stripped = line.strip()
                if not stripped or stripped.startswith("#"):
                    continue
                parsed_email, _, _ = self._parse_line(stripped)
                if parsed_email and parsed_email.lower() == norm_email.lower():
                    raise ValueError(f"Account already exists in queue: {norm_email}")

            if existing_lines and not existing_lines[-1].endswith("\n"):
                existing_lines[-1] += "\n"
            existing_lines.append(self._format_entry(norm_email, password, proxy))

            self.file_path.parent.mkdir(parents=True, exist_ok=True)
            with open(self.file_path, "w", encoding="utf-8") as f:
                f.writelines(existing_lines)

        clean_pw = (password or "").strip()
        is_fallback = not bool(clean_pw)
        resolved_pw = clean_pw if clean_pw else self.settings.default_account_password
        return Account(
            email=norm_email,
            password=resolved_pw,
            proxy=(proxy or "").strip() or None,
            is_fallback_password=is_fallback,
            source_line=len(existing_lines),
        )

    def add_accounts_bulk(self, raw_text: str) -> dict:
        self._refresh_settings()
        if self._use_db:
            entries = []
            invalid_lines: List[str] = []
            for raw_line in (raw_text or "").splitlines():
                stripped = raw_line.strip()
                if not stripped or stripped.startswith("#"):
                    continue
                parsed_email, password, is_fallback, proxy = self._parse_line(stripped, include_proxy=True)
                if not parsed_email:
                    invalid_lines.append(stripped)
                    continue
                raw_pw = "" if is_fallback else password
                entries.append((parsed_email, raw_pw, proxy))
            res = self._db().add_accounts_bulk(entries)
            return {
                "added": res["added"],
                "skipped_duplicates": res["skipped_duplicates"],
                "invalid_lines": invalid_lines,
            }

        added: List[str] = []
        skipped_duplicates: List[str] = []
        invalid_lines: List[str] = []

        with _ACCOUNTS_FILE_LOCK:
            existing_lines: List[str] = []
            if self.file_path.exists():
                with open(self.file_path, "r", encoding="utf-8") as f:
                    existing_lines = f.readlines()

            existing_emails = set()
            for line in existing_lines:
                stripped = line.strip()
                if not stripped or stripped.startswith("#"):
                    continue
                parsed_email, _, _ = self._parse_line(stripped)
                if parsed_email:
                    existing_emails.add(parsed_email.lower())

            to_append: List[str] = []
            for raw_line in (raw_text or "").splitlines():
                stripped = raw_line.strip()
                if not stripped or stripped.startswith("#"):
                    continue

                parsed_email, password, is_fallback, proxy = self._parse_line(stripped, include_proxy=True)
                if not parsed_email:
                    invalid_lines.append(stripped)
                    continue

                key = parsed_email.lower()
                if key in existing_emails:
                    skipped_duplicates.append(parsed_email)
                    continue

                existing_emails.add(key)
                raw_pw = "" if is_fallback else password
                to_append.append(self._format_entry(parsed_email, raw_pw, proxy))
                added.append(parsed_email)

            if to_append:
                if existing_lines and not existing_lines[-1].endswith("\n"):
                    existing_lines[-1] += "\n"
                existing_lines.extend(to_append)
                self.file_path.parent.mkdir(parents=True, exist_ok=True)
                with open(self.file_path, "w", encoding="utf-8") as f:
                    f.writelines(existing_lines)

        return {
            "added": added,
            "skipped_duplicates": skipped_duplicates,
            "invalid_lines": invalid_lines,
        }

    def update_account(
        self,
        old_email: str,
        new_email: Optional[str] = None,
        password: Optional[str] = None,
        proxy: Optional[str] = None,
        use_default_password: bool = False,
    ) -> Account:
        self._refresh_settings()
        old_norm = normalize_email(old_email)
        old_key = (old_norm or old_email.strip()).lower()
        target_email = normalize_email(new_email) if new_email else (old_norm or old_email.strip())
        if not target_email:
            raise ValueError(f"Invalid email or username: {new_email!r}")

        if self._use_db:
            row = self._db().update_account(
                old_email=old_key,
                new_email=target_email,
                password=password,
                proxy=proxy,
                use_default_password=use_default_password,
            )
            return self._row_to_account(row)

        with _ACCOUNTS_FILE_LOCK:
            if not self.file_path.exists():
                raise FileNotFoundError(f"Accounts file not found at: {self.file_path}")

            with open(self.file_path, "r", encoding="utf-8") as f:
                lines = f.readlines()

            new_lines: List[str] = []
            updated_account: Optional[Account] = None

            for idx, line in enumerate(lines, start=1):
                stripped = line.strip()
                if not stripped or stripped.startswith("#"):
                    new_lines.append(line)
                    continue

                parsed_email, parsed_pw, parsed_fb, parsed_proxy = self._parse_line(stripped, include_proxy=True)
                if parsed_email and parsed_email.lower() == old_key and updated_account is None:
                    if use_default_password:
                        next_raw_pw = ""
                    elif password is not None:
                        next_raw_pw = password.strip()
                    else:
                        next_raw_pw = "" if parsed_fb else parsed_pw

                    next_proxy = parsed_proxy if proxy is None else (proxy.strip() or None)
                    new_lines.append(self._format_entry(target_email, next_raw_pw, next_proxy))
                    is_fb = not bool(next_raw_pw)
                    resolved_pw = next_raw_pw if next_raw_pw else self.settings.default_account_password
                    updated_account = Account(
                        email=target_email,
                        password=resolved_pw,
                        proxy=next_proxy,
                        is_fallback_password=is_fb,
                        source_line=idx,
                    )
                else:
                    if parsed_email and parsed_email.lower() == target_email.lower() and target_email.lower() != old_key:
                        raise ValueError(f"Account already exists in queue: {target_email}")
                    new_lines.append(line)

            if updated_account is None:
                raise KeyError(f"Account not found in queue: {old_email}")

            with open(self.file_path, "w", encoding="utf-8") as f:
                f.writelines(new_lines)

        return updated_account

    def _parse_line(self, line: str, include_proxy: bool = False):
        self._refresh_settings()
        proxy = None
        if ":" in line:
            parts = line.split(":", 2)
            raw_email = parts[0].strip()
            password = parts[1].strip()
            if len(parts) > 2:
                p_cand = parts[2].strip()
                proxy = p_cand if p_cand else None
        else:
            raw_email = line.strip()
            password = ""
            proxy = None

        email = normalize_email(raw_email)
        if not email:
            if include_proxy:
                return None, "", False, None
            return None, "", False

        is_fallback = False
        if not password:
            password = self.settings.default_account_password
            is_fallback = True

        if include_proxy:
            return email, password, is_fallback, proxy
        return email, password, is_fallback
