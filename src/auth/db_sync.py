
import os
import json
import sqlite3
import logging
import threading
import uuid
from datetime import datetime, timezone, timedelta
from typing import Optional, Dict, Any
from pathlib import Path

from config.settings import get_settings

logger = logging.getLogger("AntigravityAuditor")
_DB_SYNC_LOCK = threading.Lock()


class NineRouterDbSync:

    def __init__(self, db_path: Optional[Path] = None):
        self.settings = get_settings()
        self.db_path = Path(db_path or self.settings.nine_router_db_path)

    def is_available(self) -> bool:
        return self.db_path.exists() and self.db_path.is_file()

    def list_connections(self) -> list[dict]:
        if not self.is_available():
            return []

        try:
            conn = sqlite3.connect(f"file:{self.db_path}?mode=ro", uri=True)
            conn.row_factory = sqlite3.Row
            cursor = conn.cursor()
            cursor.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name='providerConnections'"
            )
            if not cursor.fetchone():
                conn.close()
                return []

            cursor.execute("PRAGMA table_info(providerConnections)")
            cols = {c[1] for c in cursor.fetchall()}

            select_fields = ["id", "provider", "email", "data", "updatedAt"]
            if "isActive" in cols:
                select_fields.append("isActive")
            if "status" in cols:
                select_fields.append("status")

            rows = cursor.execute(
                f"SELECT {', '.join(select_fields)} FROM providerConnections WHERE provider = 'antigravity'"
            ).fetchall()
            conn.close()

            results = []
            for row in rows:
                try:
                    data = json.loads(row["data"]) if row["data"] else {}
                except Exception:
                    data = {}

                results.append(
                    {
                        "id": row["id"],
                        "email": row["email"],
                        "status": (row["status"] if "status" in cols else None) or data.get("status") or "unknown",
                        "testStatus": data.get("testStatus") or "unknown",
                        "expiresAt": data.get("expiresAt"),
                        "lastRefreshAt": data.get("lastRefreshAt"),
                        "rateLimitedUntil": data.get("rateLimitedUntil"),
                        "lastError": data.get("lastError"),
                        "isActive": bool(row["isActive"]) if "isActive" in cols else True,
                        "updatedAt": row["updatedAt"],
                    }
                )
            return results
        except Exception as e:
            logger.debug(f"Failed to list 9router connections: {e}")
            return []

    def list_connection_tokens(self) -> Dict[str, Dict[str, str]]:
        if not self.is_available():
            return {}
        try:
            conn = sqlite3.connect(f"file:{self.db_path}?mode=ro", uri=True)
            conn.row_factory = sqlite3.Row
            cursor = conn.cursor()
            cursor.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name='providerConnections'"
            )
            if not cursor.fetchone():
                conn.close()
                return {}
            rows = cursor.execute(
                "SELECT email, data FROM providerConnections WHERE provider = 'antigravity'"
            ).fetchall()
            conn.close()

            out: Dict[str, Dict[str, str]] = {}
            for row in rows:
                email = (row["email"] or "").strip()
                if not email:
                    continue
                try:
                    data = json.loads(row["data"]) if row["data"] else {}
                except Exception:
                    data = {}
                out[email.lower()] = {
                    "email": email,
                    "accessToken": data.get("accessToken") or "",
                    "refreshToken": data.get("refreshToken") or "",
                    "projectId": data.get("projectId") or "aicode-consumers",
                }
            return out
        except Exception as e:
            logger.debug(f"Failed to read 9router connection tokens: {e}")
            return {}

    def get_connection_tokens(self, email: str) -> Optional[Dict[str, str]]:
        if not email:
            return None
        return self.list_connection_tokens().get(email.strip().lower())

    def sync_account(
        self,
        email: str,
        access_token: str,
        refresh_token: str,
        project_id: str = "aicode-consumers",
        expires_in: int = 3599,
        additional_data: Optional[Dict[str, Any]] = None,
    ) -> bool:
        if not self.is_available():
            logger.warning(f"9router database not found at {self.db_path}. Skipping SQLite sync.")
            return False

        if not refresh_token:
            logger.warning(f"No refresh_token provided for {email}. Skipping 9router SQLite sync.")
            return False

        with _DB_SYNC_LOCK:
            return self._sync_account_locked(
                email=email,
                access_token=access_token,
                refresh_token=refresh_token,
                project_id=project_id,
                expires_in=expires_in,
                additional_data=additional_data,
            )

    def _sync_account_locked(
        self,
        email: str,
        access_token: str,
        refresh_token: str,
        project_id: str,
        expires_in: int,
        additional_data: Optional[Dict[str, Any]],
    ) -> bool:
        now = datetime.now(timezone.utc)
        expires_at = (now + timedelta(seconds=expires_in)).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
        now_iso = now.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"

        try:
            conn = sqlite3.connect(str(self.db_path), timeout=30.0)
            cursor = conn.cursor()

            cursor.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name='providerConnections'"
            )
            if not cursor.fetchone():
                logger.warning("Table 'providerConnections' does not exist in 9router database.")
                conn.close()
                return False

            cursor.execute("PRAGMA table_info(providerConnections)")
            cols = {c[1] for c in cursor.fetchall()}

            cursor.execute(
                "SELECT id, data FROM providerConnections WHERE provider = 'antigravity' AND LOWER(email) = LOWER(?)",
                (email,),
            )
            existing = cursor.fetchone()

            if existing:
                row_id, existing_data_str = existing
                try:
                    data = json.loads(existing_data_str) if existing_data_str else {}
                except Exception:
                    data = {}

                data["accessToken"] = access_token
                data["refreshToken"] = refresh_token
                data["projectId"] = project_id or data.get("projectId") or "aicode-consumers"
                data["expiresAt"] = expires_at
                data["expiresIn"] = expires_in
                data["lastRefreshAt"] = now_iso
                data["errorCode"] = None
                data["lastError"] = None
                data["lastErrorAt"] = None
                data["rateLimitedUntil"] = None
                data["testStatus"] = "active"
                data["status"] = "active"
                data["backoffLevel"] = 0

                for key in list(data.keys()):
                    if key.startswith("modelLock_"):
                        del data[key]

                if additional_data:
                    data.update(additional_data)

                if "isActive" in cols:
                    cursor.execute(
                        "UPDATE providerConnections SET data = ?, updatedAt = ?, isActive = 1 WHERE id = ?",
                        (json.dumps(data), now_iso, row_id),
                    )
                else:
                    cursor.execute(
                        "UPDATE providerConnections SET data = ?, updatedAt = ? WHERE id = ?",
                        (json.dumps(data), now_iso, row_id),
                    )
                logger.info(f"Updated existing 9router providerConnection for {email}")
            else:
                new_id = f"ag-{uuid.uuid4().hex[:12]}"
                data = {
                    "accessToken": access_token,
                    "refreshToken": refresh_token,
                    "projectId": project_id or "aicode-consumers",
                    "expiresAt": expires_at,
                    "expiresIn": expires_in,
                    "lastRefreshAt": now_iso,
                    "errorCode": None,
                    "lastError": None,
                    "lastErrorAt": None,
                    "rateLimitedUntil": None,
                    "testStatus": "active",
                    "status": "active",
                    "backoffLevel": 0,
                }
                if additional_data:
                    data.update(additional_data)

                cursor.execute("PRAGMA table_info(providerConnections)")
                cols = {c[1] for c in cursor.fetchall()}

                insert_cols = ["id", "provider", "email", "data", "createdAt", "updatedAt"]
                values = [new_id, "antigravity", email, json.dumps(data), now_iso, now_iso]

                if "authType" in cols:
                    insert_cols.append("authType")
                    values.append("oauth")
                if "name" in cols:
                    insert_cols.append("name")
                    values.append(email)
                if "isActive" in cols:
                    insert_cols.append("isActive")
                    values.append(1)
                if "priority" in cols:
                    insert_cols.append("priority")
                    values.append(50)
                if "status" in cols:
                    insert_cols.append("status")
                    values.append("active")

                placeholders = ", ".join(["?"] * len(values))
                sql = f"INSERT INTO providerConnections ({', '.join(insert_cols)}) VALUES ({placeholders})"
                cursor.execute(sql, values)
                logger.info(f"Created new 9router providerConnection ({new_id}) for {email}")

            conn.commit()
            conn.close()
            return True

        except Exception as e:
            logger.error(f"Failed to sync {email} to 9router SQLite: {e}")
            return False

    def delete_connection(self, email: str) -> bool:
        if not self.is_available() or not (email or "").strip():
            return False
        target = email.strip()
        with _DB_SYNC_LOCK:
            try:
                conn = sqlite3.connect(str(self.db_path), timeout=30.0)
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name='providerConnections'"
                )
                if not cursor.fetchone():
                    conn.close()
                    return False
                cursor.execute(
                    "DELETE FROM providerConnections WHERE provider = 'antigravity' AND LOWER(email) = LOWER(?)",
                    (target,),
                )
                deleted = cursor.rowcount > 0
                conn.commit()
                conn.close()
                if deleted:
                    logger.info(f"Deleted 9router providerConnection for {target}")
                return deleted
            except Exception as e:
                logger.error(f"Failed to delete {target} from 9router SQLite: {e}")
                return False

    def set_connection_active(self, email: str, is_active: bool) -> bool:
        if not self.is_available() or not (email or "").strip():
            return False
        target = email.strip()
        now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
        with _DB_SYNC_LOCK:
            try:
                conn = sqlite3.connect(str(self.db_path), timeout=30.0)
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name='providerConnections'"
                )
                if not cursor.fetchone():
                    conn.close()
                    return False
                cursor.execute("PRAGMA table_info(providerConnections)")
                cols = {c[1] for c in cursor.fetchall()}
                if "isActive" not in cols:
                    conn.close()
                    return False
                cursor.execute(
                    "UPDATE providerConnections SET isActive = ?, updatedAt = ? WHERE provider = 'antigravity' AND LOWER(email) = LOWER(?)",
                    (1 if is_active else 0, now_iso, target),
                )
                updated = cursor.rowcount > 0
                conn.commit()
                conn.close()
                return updated
            except Exception as e:
                logger.error(f"Failed to set isActive={is_active} for {target} in 9router SQLite: {e}")
                return False
