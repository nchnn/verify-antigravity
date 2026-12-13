import json
import logging
import re
import sqlite3
import threading
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger("AntigravityAuditor")

_DB_CACHE_LOCK = threading.Lock()
_DB_INSTANCES: Dict[str, "AppDatabase"] = {}
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_BARE_USER_RE = re.compile(r"^[^@\s:]+$")


def _normalize_legacy_email(raw: str, default_domain: str = "gmail.com") -> Optional[str]:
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


def _parse_legacy_account_line(line: str) -> Tuple[Optional[str], str, Optional[str]]:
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
    email = _normalize_legacy_email(raw_email)
    if not email:
        return None, "", None
    return email, password, proxy


class AppDatabase:
    """SQLite persistence layer for accounts, verified tokens, and audit runs."""

    def __init__(self, db_path: Path):
        self.db_path = Path(db_path)
        self._lock = threading.RLock()
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=10.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA busy_timeout=5000;")
        conn.execute("PRAGMA foreign_keys=ON;")
        return conn

    def _init_schema(self) -> None:
        with self._lock:
            conn = self._connect()
            try:
                conn.executescript(
                    """
                    CREATE TABLE IF NOT EXISTS meta (
                        key TEXT PRIMARY KEY,
                        value TEXT NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS accounts (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                        password TEXT NOT NULL DEFAULT '',
                        proxy TEXT,
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS verified_tokens (
                        email TEXT PRIMARY KEY COLLATE NOCASE,
                        access_token TEXT NOT NULL DEFAULT '',
                        refresh_token TEXT NOT NULL DEFAULT '',
                        cookies TEXT NOT NULL DEFAULT '',
                        cookie_header TEXT NOT NULL DEFAULT '',
                        cookie_dict_json TEXT NOT NULL DEFAULT '{}',
                        tokens_json TEXT NOT NULL DEFAULT '{}',
                        storage_json TEXT NOT NULL DEFAULT '{}',
                        portal_url TEXT NOT NULL DEFAULT '',
                        source TEXT NOT NULL DEFAULT 'unknown',
                        extracted_at TEXT NOT NULL DEFAULT '',
                        last_refreshed_at TEXT NOT NULL DEFAULT '',
                        updated_at TEXT NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS audit_runs (
                        id TEXT PRIMARY KEY,
                        generated_at TEXT NOT NULL,
                        total_accounts INTEGER NOT NULL DEFAULT 0
                    );

                    CREATE TABLE IF NOT EXISTS audit_records (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        run_id TEXT NOT NULL,
                        email TEXT NOT NULL,
                        status TEXT NOT NULL,
                        timestamp TEXT NOT NULL,
                        details TEXT NOT NULL DEFAULT '',
                        duration_seconds REAL NOT NULL DEFAULT 0.0,
                        FOREIGN KEY (run_id) REFERENCES audit_runs(id) ON DELETE CASCADE
                    );

                    CREATE INDEX IF NOT EXISTS idx_audit_records_run_id
                        ON audit_records(run_id);
                    """
                )
                conn.commit()
            finally:
                conn.close()

    def _get_meta(self, conn: sqlite3.Connection, key: str) -> Optional[str]:
        row = conn.execute("SELECT value FROM meta WHERE key = ?", (key,)).fetchone()
        return row["value"] if row else None

    def _set_meta(self, conn: sqlite3.Connection, key: str, value: str) -> None:
        conn.execute(
            "INSERT INTO meta (key, value) VALUES (?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, value),
        )

    def migrate_legacy_files(self, settings) -> None:
        """One-time migration of legacy flat files into SQLite."""
        with self._lock:
            conn = self._connect()
            try:
                now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

                # 1. Legacy accounts.txt
                if not self._get_meta(conn, "migrated_accounts"):
                    count = conn.execute("SELECT COUNT(*) FROM accounts").fetchone()[0]
                    accounts_file = getattr(settings, "accounts_file", None)
                    if count == 0 and accounts_file and Path(accounts_file).exists():
                        try:
                            lines = Path(accounts_file).read_text(encoding="utf-8").splitlines()
                            for raw in lines:
                                stripped = raw.strip()
                                if not stripped or stripped.startswith("#"):
                                    continue
                                email, pw, proxy = _parse_legacy_account_line(stripped)
                                if not email:
                                    continue
                                conn.execute(
                                    "INSERT OR IGNORE INTO accounts (email, password, proxy, created_at, updated_at) "
                                    "VALUES (?, ?, ?, ?, ?)",
                                    (email, pw, proxy, now, now),
                                )
                        except Exception as e:
                            logger.debug(f"Legacy accounts.txt migration notice: {e}")
                    self._set_meta(conn, "migrated_accounts", "1")

                # 2. Legacy verified_tokens.json
                if not self._get_meta(conn, "migrated_tokens"):
                    count = conn.execute("SELECT COUNT(*) FROM verified_tokens").fetchone()[0]
                    tokens_name = getattr(settings, "tokens_output_json", "verified_tokens.json")
                    tokens_path = Path(settings.base_dir) / tokens_name
                    if count == 0 and tokens_path.exists():
                        try:
                            raw_data = json.loads(tokens_path.read_text(encoding="utf-8"))
                            if isinstance(raw_data, dict):
                                for key_email, entry in raw_data.items():
                                    if not isinstance(entry, dict):
                                        continue
                                    item = dict(entry)
                                    item.setdefault("email", key_email)
                                    self._upsert_token_row(conn, item, now)
                        except Exception as e:
                            logger.debug(f"Legacy verified_tokens.json migration notice: {e}")
                    self._set_meta(conn, "migrated_tokens", "1")

                # 3. Legacy audit_history/ and audit_report.json
                if not self._get_meta(conn, "migrated_audit"):
                    count = conn.execute("SELECT COUNT(*) FROM audit_runs").fetchone()[0]
                    if count == 0:
                        seen_timestamps = set()
                        history_dir = getattr(settings, "audit_history_dir", Path(settings.base_dir) / "audit_history")
                        if history_dir and Path(history_dir).exists() and Path(history_dir).is_dir():
                            for snap in sorted(Path(history_dir).glob("audit_*.json")):
                                try:
                                    data = json.loads(snap.read_text(encoding="utf-8"))
                                    run_id = data.get("id") or snap.stem
                                    gen_at = data.get("generated_at") or now
                                    recs = data.get("records") or []
                                    self._insert_audit_run(conn, run_id, gen_at, recs)
                                    seen_timestamps.add(gen_at)
                                except Exception as e:
                                    logger.debug(f"Legacy audit snapshot migration notice ({snap.name}): {e}")

                        report_json = getattr(settings, "audit_report_json", None)
                        if report_json and Path(report_json).exists():
                            try:
                                data = json.loads(Path(report_json).read_text(encoding="utf-8"))
                                gen_at = data.get("generated_at") or now
                                recs = data.get("records") or []
                                if recs and gen_at not in seen_timestamps:
                                    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
                                    run_id = f"audit_{stamp}"
                                    counter = 1
                                    while conn.execute("SELECT 1 FROM audit_runs WHERE id = ?", (run_id,)).fetchone():
                                        run_id = f"audit_{stamp}_{counter}"
                                        counter += 1
                                    self._insert_audit_run(conn, run_id, gen_at, recs)
                            except Exception as e:
                                logger.debug(f"Legacy audit_report.json migration notice: {e}")
                    self._set_meta(conn, "migrated_audit", "1")

                conn.commit()
            finally:
                conn.close()

    # ------------------------------------------------------------------
    # Accounts CRUD
    # ------------------------------------------------------------------
    def list_accounts(self, target_email: Optional[str] = None) -> List[Dict[str, Any]]:
        with self._lock:
            conn = self._connect()
            try:
                if target_email:
                    rows = conn.execute(
                        "SELECT id, email, password, proxy, created_at, updated_at "
                        "FROM accounts WHERE LOWER(email) = LOWER(?) ORDER BY id ASC",
                        (target_email.strip(),),
                    ).fetchall()
                else:
                    rows = conn.execute(
                        "SELECT id, email, password, proxy, created_at, updated_at "
                        "FROM accounts ORDER BY id ASC"
                    ).fetchall()
                return [dict(r) for r in rows]
            finally:
                conn.close()

    def add_account(self, email: str, password: str = "", proxy: Optional[str] = None) -> Dict[str, Any]:
        clean_pw = (password or "").strip()
        clean_proxy = (proxy or "").strip() or None
        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with self._lock:
            conn = self._connect()
            try:
                existing = conn.execute(
                    "SELECT id FROM accounts WHERE LOWER(email) = LOWER(?)", (email,)
                ).fetchone()
                if existing:
                    raise ValueError(f"Account already exists in queue: {email}")
                cur = conn.execute(
                    "INSERT INTO accounts (email, password, proxy, created_at, updated_at) "
                    "VALUES (?, ?, ?, ?, ?)",
                    (email, clean_pw, clean_proxy, now, now),
                )
                conn.commit()
                return {
                    "id": cur.lastrowid,
                    "email": email,
                    "password": clean_pw,
                    "proxy": clean_proxy,
                    "created_at": now,
                    "updated_at": now,
                }
            finally:
                conn.close()

    def add_accounts_bulk(
        self, entries: List[Tuple[str, str, Optional[str]]]
    ) -> Dict[str, List[str]]:
        added: List[str] = []
        skipped_duplicates: List[str] = []
        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with self._lock:
            conn = self._connect()
            try:
                existing_rows = conn.execute("SELECT LOWER(email) AS em FROM accounts").fetchall()
                existing_emails = {r["em"] for r in existing_rows}

                for email, password, proxy in entries:
                    key = email.lower()
                    if key in existing_emails:
                        skipped_duplicates.append(email)
                        continue
                    existing_emails.add(key)
                    clean_pw = (password or "").strip()
                    clean_proxy = (proxy or "").strip() or None
                    conn.execute(
                        "INSERT INTO accounts (email, password, proxy, created_at, updated_at) "
                        "VALUES (?, ?, ?, ?, ?)",
                        (email, clean_pw, clean_proxy, now, now),
                    )
                    added.append(email)

                conn.commit()
                return {"added": added, "skipped_duplicates": skipped_duplicates}
            finally:
                conn.close()

    def update_account(
        self,
        old_email: str,
        new_email: str,
        password: Optional[str] = None,
        proxy: Optional[str] = None,
        use_default_password: bool = False,
    ) -> Dict[str, Any]:
        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with self._lock:
            conn = self._connect()
            try:
                row = conn.execute(
                    "SELECT id, email, password, proxy FROM accounts WHERE LOWER(email) = LOWER(?)",
                    (old_email.strip(),),
                ).fetchone()
                if not row:
                    raise KeyError(f"Account not found in queue: {old_email}")

                if new_email.lower() != row["email"].lower():
                    collision = conn.execute(
                        "SELECT id FROM accounts WHERE LOWER(email) = LOWER(?) AND id != ?",
                        (new_email, row["id"]),
                    ).fetchone()
                    if collision:
                        raise ValueError(f"Account already exists in queue: {new_email}")

                if use_default_password:
                    next_pw = ""
                elif password is not None:
                    next_pw = password.strip()
                else:
                    next_pw = row["password"]

                next_proxy = row["proxy"] if proxy is None else ((proxy or "").strip() or None)

                conn.execute(
                    "UPDATE accounts SET email = ?, password = ?, proxy = ?, updated_at = ? WHERE id = ?",
                    (new_email, next_pw, next_proxy, now, row["id"]),
                )
                conn.commit()
                return {
                    "id": row["id"],
                    "email": new_email,
                    "password": next_pw,
                    "proxy": next_proxy,
                    "updated_at": now,
                }
            finally:
                conn.close()

    def remove_account(self, email: str) -> bool:
        with self._lock:
            conn = self._connect()
            try:
                cur = conn.execute(
                    "DELETE FROM accounts WHERE LOWER(email) = LOWER(?)",
                    (email.strip(),),
                )
                conn.commit()
                return cur.rowcount > 0
            finally:
                conn.close()

    # ------------------------------------------------------------------
    # Verified Tokens CRUD
    # ------------------------------------------------------------------
    @staticmethod
    def _row_to_session_dict(row: sqlite3.Row) -> Dict[str, Any]:
        try:
            cookie_dict = json.loads(row["cookie_dict_json"] or "{}")
        except Exception:
            cookie_dict = {}
        try:
            tokens = json.loads(row["tokens_json"] or "{}")
        except Exception:
            tokens = {}
        try:
            storage = json.loads(row["storage_json"] or "{}")
        except Exception:
            storage = {}

        result: Dict[str, Any] = {
            "email": row["email"],
            "accessToken": row["access_token"],
            "refreshToken": row["refresh_token"],
            "cookies": row["cookies"],
            "cookie_header": row["cookie_header"],
            "cookie_dict": cookie_dict if isinstance(cookie_dict, dict) else {},
            "tokens": tokens if isinstance(tokens, dict) else {},
            "storage": storage if isinstance(storage, dict) else {},
            "portal_url": row["portal_url"],
            "source": row["source"],
            "extracted_at": row["extracted_at"],
        }
        if row["last_refreshed_at"]:
            result["last_refreshed_at"] = row["last_refreshed_at"]
        return result

    def get_token(self, email: str) -> Optional[Dict[str, Any]]:
        if not email:
            return None
        with self._lock:
            conn = self._connect()
            try:
                row = conn.execute(
                    "SELECT * FROM verified_tokens WHERE LOWER(email) = LOWER(?)",
                    (email.strip(),),
                ).fetchone()
                return self._row_to_session_dict(row) if row else None
            finally:
                conn.close()

    def list_tokens(self) -> Dict[str, Dict[str, Any]]:
        with self._lock:
            conn = self._connect()
            try:
                rows = conn.execute(
                    "SELECT * FROM verified_tokens ORDER BY extracted_at DESC, email ASC"
                ).fetchall()
                return {row["email"]: self._row_to_session_dict(row) for row in rows}
            finally:
                conn.close()

    def _upsert_token_row(
        self, conn: sqlite3.Connection, session_info: Dict[str, Any], now: str
    ) -> Dict[str, Any]:
        email = (session_info.get("email") or "").strip()
        if not email:
            raise ValueError("session_info must include email")

        existing_row = conn.execute(
            "SELECT * FROM verified_tokens WHERE LOWER(email) = LOWER(?)",
            (email,),
        ).fetchone()
        existing = self._row_to_session_dict(existing_row) if existing_row else {}

        merged = dict(session_info)
        if not merged.get("accessToken") and existing.get("accessToken"):
            merged["accessToken"] = existing["accessToken"]
        if not merged.get("refreshToken") and existing.get("refreshToken"):
            merged["refreshToken"] = existing["refreshToken"]
        if not merged.get("last_refreshed_at") and existing.get("last_refreshed_at"):
            merged["last_refreshed_at"] = existing["last_refreshed_at"]

        access_token = merged.get("accessToken") or ""
        refresh_token = merged.get("refreshToken") or ""
        source = merged.get("source") or "unknown"
        tokens_dict = merged.get("tokens") if isinstance(merged.get("tokens"), dict) else {}
        tokens_dict = dict(tokens_dict)
        if access_token:
            tokens_dict["accessToken"] = access_token
        if refresh_token:
            tokens_dict["refreshToken"] = refresh_token

        cookie_dict = merged.get("cookie_dict") if isinstance(merged.get("cookie_dict"), dict) else {}
        storage = merged.get("storage") if isinstance(merged.get("storage"), dict) else {}
        cookies_val = merged.get("cookies")
        if isinstance(cookies_val, dict):
            if not cookie_dict:
                cookie_dict = cookies_val
            cookies_str = merged.get("cookie_header") or "; ".join(f"{k}={v}" for k, v in cookies_val.items())
        else:
            cookies_str = str(cookies_val or "")
        cookie_header = str(merged.get("cookie_header") or cookies_str)
        portal_url = str(merged.get("portal_url") or "")
        extracted_at = str(merged.get("extracted_at") or now)
        last_refreshed_at = str(merged.get("last_refreshed_at") or "")

        conn.execute(
            """
            INSERT INTO verified_tokens (
                email, access_token, refresh_token, cookies, cookie_header,
                cookie_dict_json, tokens_json, storage_json, portal_url,
                source, extracted_at, last_refreshed_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(email) DO UPDATE SET
                access_token = excluded.access_token,
                refresh_token = excluded.refresh_token,
                cookies = excluded.cookies,
                cookie_header = excluded.cookie_header,
                cookie_dict_json = excluded.cookie_dict_json,
                tokens_json = excluded.tokens_json,
                storage_json = excluded.storage_json,
                portal_url = excluded.portal_url,
                source = excluded.source,
                extracted_at = excluded.extracted_at,
                last_refreshed_at = excluded.last_refreshed_at,
                updated_at = excluded.updated_at
            """,
            (
                email,
                access_token,
                refresh_token,
                cookies_str,
                cookie_header,
                json.dumps(cookie_dict),
                json.dumps(tokens_dict),
                json.dumps(storage),
                portal_url,
                source,
                extracted_at,
                last_refreshed_at,
                now,
            ),
        )
        merged["cookies"] = cookies_str
        merged["cookie_header"] = cookie_header
        merged["cookie_dict"] = cookie_dict
        merged["tokens"] = tokens_dict
        merged["storage"] = storage
        merged["accessToken"] = access_token
        merged["refreshToken"] = refresh_token
        merged["source"] = source
        merged["extracted_at"] = extracted_at
        return merged

    def upsert_token(self, session_info: Dict[str, Any]) -> Dict[str, Any]:
        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with self._lock:
            conn = self._connect()
            try:
                res = self._upsert_token_row(conn, session_info, now)
                conn.commit()
                return res
            finally:
                conn.close()

    def delete_token(self, email: str) -> bool:
        with self._lock:
            conn = self._connect()
            try:
                cur = conn.execute(
                    "DELETE FROM verified_tokens WHERE LOWER(email) = LOWER(?)",
                    (email.strip(),),
                )
                conn.commit()
                return cur.rowcount > 0
            finally:
                conn.close()

    # ------------------------------------------------------------------
    # Audit Runs & Records
    # ------------------------------------------------------------------
    def _insert_audit_run(
        self,
        conn: sqlite3.Connection,
        run_id: str,
        generated_at: str,
        records: List[Dict[str, Any]],
    ) -> None:
        conn.execute(
            "INSERT OR REPLACE INTO audit_runs (id, generated_at, total_accounts) VALUES (?, ?, ?)",
            (run_id, generated_at, len(records)),
        )
        conn.execute("DELETE FROM audit_records WHERE run_id = ?", (run_id,))
        for r in records:
            conn.execute(
                "INSERT INTO audit_records (run_id, email, status, timestamp, details, duration_seconds) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (
                    run_id,
                    str(r.get("email") or ""),
                    str(r.get("status") or ""),
                    str(r.get("timestamp") or generated_at),
                    str(r.get("details") or ""),
                    float(r.get("duration_seconds") or 0.0),
                ),
            )

    def save_audit_run(
        self,
        records: List[Dict[str, Any]],
        run_id: Optional[str] = None,
        generated_at: Optional[str] = None,
    ) -> str:
        now = datetime.now()
        gen_at = generated_at or now.strftime("%Y-%m-%d %H:%M:%S")
        with self._lock:
            conn = self._connect()
            try:
                target_id = run_id
                if not target_id:
                    stamp = now.strftime("%Y%m%d_%H%M%S")
                    target_id = f"audit_{stamp}"
                    counter = 1
                    while conn.execute("SELECT 1 FROM audit_runs WHERE id = ?", (target_id,)).fetchone():
                        target_id = f"audit_{stamp}_{counter}"
                        counter += 1

                self._insert_audit_run(conn, target_id, gen_at, records)
                conn.commit()
                return target_id
            finally:
                conn.close()

    def list_audit_runs(self, limit: int = 50) -> List[Dict[str, Any]]:
        with self._lock:
            conn = self._connect()
            try:
                rows = conn.execute(
                    "SELECT id, generated_at, total_accounts "
                    "FROM audit_runs ORDER BY generated_at DESC, id DESC LIMIT ?",
                    (int(limit),),
                ).fetchall()
                return [dict(r) for r in rows]
            finally:
                conn.close()

    def get_audit_run(self, run_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
        with self._lock:
            conn = self._connect()
            try:
                if run_id:
                    run_row = conn.execute(
                        "SELECT id, generated_at, total_accounts FROM audit_runs WHERE id = ?",
                        (run_id,),
                    ).fetchone()
                else:
                    run_row = conn.execute(
                        "SELECT id, generated_at, total_accounts FROM audit_runs "
                        "ORDER BY generated_at DESC, id DESC LIMIT 1"
                    ).fetchone()
                if not run_row:
                    return None

                rec_rows = conn.execute(
                    "SELECT email, status, timestamp, details, duration_seconds "
                    "FROM audit_records WHERE run_id = ? ORDER BY id ASC",
                    (run_row["id"],),
                ).fetchall()
                return {
                    "id": run_row["id"],
                    "generated_at": run_row["generated_at"],
                    "total_accounts": run_row["total_accounts"],
                    "records": [dict(r) for r in rec_rows],
                }
            finally:
                conn.close()


def get_app_db(settings=None) -> AppDatabase:
    if settings is None:
        from config.settings import get_settings
        settings = get_settings()

    db_path = getattr(settings, "resolved_db_path", None)
    if db_path is None:
        db_path = getattr(settings, "app_db_path", None) or (
            Path(settings.base_dir) / "data" / "verify_antigravity.sqlite"
        )
    db_path = Path(db_path)
    key = str(db_path.resolve())
    with _DB_CACHE_LOCK:
        db = _DB_INSTANCES.get(key)
        if db is None or not db_path.exists():
            db = AppDatabase(db_path)
            _DB_INSTANCES[key] = db
    db.migrate_legacy_files(settings)
    return db


def read_tokens_map(settings=None) -> Dict[str, Any]:
    try:
        return get_app_db(settings).list_tokens()
    except Exception:
        return {}
