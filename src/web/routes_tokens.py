import concurrent.futures
import json
from typing import Any, Dict, List, Optional
from urllib.parse import unquote

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response

from auth.db_sync import NineRouterDbSync
from auth.cloudcode_client import check_antigravity_quota_health
from auth.token_extractor import TokenExtractor
from config.settings import get_settings
from loaders.account_loader import AccountLoader
from storage.database import get_app_db, read_tokens_map
from web.schemas import EmailsActionRequest, NineRouterActiveRequest

router = APIRouter()


def _mask_token_preview(token: str) -> str:
    if not token:
        return ""
    if len(token) <= 14:
        return "*" * len(token)
    return token[:8] + "..." + token[-4:]


def _resolve_token_entry(target: str) -> tuple[Optional[Dict[str, Any]], str]:
    tokens_map = read_tokens_map(get_settings())
    entry = tokens_map.get(target)
    if entry:
        return entry, "local"
    for k, v in tokens_map.items():
        if k.lower() == target.lower():
            return v, "local"
    nr_entry = NineRouterDbSync().get_connection_tokens(target)
    if nr_entry:
        return nr_entry, "9router_only"
    return None, ""


def _check_account_health(
    target: str,
    tokens_map: Optional[Dict[str, Any]] = None,
    nr_tokens_map: Optional[Dict[str, Dict[str, str]]] = None,
) -> Dict[str, Any]:
    if tokens_map is None:
        tokens_map = read_tokens_map(get_settings())
    db_sync = NineRouterDbSync()
    if nr_tokens_map is None:
        nr_tokens_map = db_sync.list_connection_tokens() if db_sync.is_available() else {}

    extractor = TokenExtractor()
    local_key = target if target in tokens_map else next(
        (k for k in tokens_map.keys() if k.lower() == target.lower()), None
    )
    nr_entry = nr_tokens_map.get(target.lower())

    access_token = ""
    refresh_token = ""
    project_id = (nr_entry or {}).get("projectId") or "aicode-consumers"
    was_refreshed = False

    if local_key:
        ok_local, local_detail = extractor.validate_and_refresh_stored_token(local_key)
        if not ok_local:
            return {
                "email": target,
                "ok": False,
                "health_status": "reauth_required",
                "http_status": 401,
                "detail": f"401: {local_detail}",
            }
        refreshed_map = read_tokens_map(get_settings())
        entry = refreshed_map.get(local_key, {})
        access_token = entry.get("accessToken") or ""
        refresh_token = entry.get("refreshToken") or ""
        was_refreshed = "refreshed" in local_detail.lower()
    elif nr_entry:
        at = nr_entry.get("accessToken") or ""
        rt = nr_entry.get("refreshToken") or ""
        refresh_token = rt
        if at and at.startswith("ya29."):
            valid, _ = extractor.validate_token(at)
            if valid:
                access_token = at
        if not access_token:
            if not rt:
                return {
                    "email": target,
                    "ok": False,
                    "health_status": "reauth_required",
                    "http_status": 401,
                    "detail": "401: Access token expired and no refresh_token in 9router DB",
                }
            new_at, new_rt = extractor.refresh_access_token(rt)
            if not new_at:
                return {
                    "email": target,
                    "ok": False,
                    "health_status": "reauth_required",
                    "http_status": 401,
                    "detail": "401: Token expired and refresh failed (invalid_grant)",
                }
            access_token = new_at
            refresh_token = new_rt or rt
            was_refreshed = True
            db_sync.sync_account(
                email=nr_entry.get("email") or target,
                access_token=access_token,
                refresh_token=refresh_token,
                project_id=project_id,
            )
    else:
        return {
            "email": target,
            "ok": False,
            "health_status": "error",
            "http_status": None,
            "detail": f"No entry found for {target}",
        }

    health_status, http_status, detail = check_antigravity_quota_health(access_token, project_id)
    if health_status == "reauth_required" and not was_refreshed and refresh_token:
        new_at, new_rt = extractor.refresh_access_token(refresh_token)
        if not new_at:
            return {
                "email": target,
                "ok": False,
                "health_status": "reauth_required",
                "http_status": 401,
                "detail": "401: Token expired and refresh failed (invalid_grant)",
            }
        access_token = new_at
        refresh_token = new_rt or refresh_token
        if db_sync.is_available() and refresh_token:
            db_sync.sync_account(
                email=(nr_entry or {}).get("email") or target,
                access_token=access_token,
                refresh_token=refresh_token,
                project_id=project_id,
            )
        health_status, http_status, detail = check_antigravity_quota_health(access_token, project_id)

    return {
        "email": target,
        "ok": health_status == "healthy",
        "health_status": health_status,
        "http_status": http_status,
        "detail": detail,
    }


@router.get("/api/tokens")
def list_tokens():
    tokens_map = read_tokens_map(get_settings())
    db_sync = NineRouterDbSync()
    db_available = db_sync.is_available()
    conn_list = db_sync.list_connections() if db_available else []
    conn_map = {(c.get("email") or "").lower(): c for c in conn_list}
    nr_tokens_map = db_sync.list_connection_tokens() if db_available else {}

    items = []
    seen_lower = set()
    for email, entry in tokens_map.items():
        seen_lower.add(email.lower())
        at = entry.get("accessToken") or ""
        rt = entry.get("refreshToken") or ""
        cookie_dict = entry.get("cookie_dict") or {}
        cookie_str = entry.get("cookie_header") or entry.get("cookies") or ""
        cookie_count = (
            len(cookie_dict)
            if isinstance(cookie_dict, dict) and cookie_dict
            else (len([p for p in cookie_str.split(";") if "=" in p]) if cookie_str else 0)
        )
        nr = conn_map.get(email.lower())
        items.append(
            {
                "email": email,
                "origin": "local",
                "source": entry.get("source") or "unknown",
                "has_access_token": bool(at),
                "access_token_preview": _mask_token_preview(at),
                "has_refresh_token": bool(rt),
                "refresh_token_preview": _mask_token_preview(rt),
                "cookie_count": cookie_count,
                "has_cookies": bool(cookie_str or cookie_dict),
                "extracted_at": entry.get("extracted_at") or "",
                "last_refreshed_at": entry.get("last_refreshed_at") or "",
                "ninerouter": nr,
            }
        )

    nr_only_count = 0
    for nr in conn_list:
        nr_email = (nr.get("email") or "").strip()
        if not nr_email:
            continue
        nr_key = nr_email.lower()
        if nr_key in seen_lower:
            continue
        seen_lower.add(nr_key)
        nr_only_count += 1
        tok_entry = nr_tokens_map.get(nr_key, {})
        at = tok_entry.get("accessToken") or ""
        rt = tok_entry.get("refreshToken") or ""
        items.append(
            {
                "email": nr_email,
                "origin": "9router_only",
                "source": "9router_sqlite",
                "has_access_token": bool(at),
                "access_token_preview": _mask_token_preview(at),
                "has_refresh_token": bool(rt),
                "refresh_token_preview": _mask_token_preview(rt),
                "cookie_count": 0,
                "has_cookies": False,
                "extracted_at": "",
                "last_refreshed_at": nr.get("lastRefreshAt") or nr.get("updatedAt") or "",
                "ninerouter": nr,
            }
        )

    return {
        "tokens": items,
        "total": len(items),
        "local_count": len(tokens_map),
        "ninerouter_only_count": nr_only_count,
        "ninerouter_available": db_available,
    }


@router.get("/api/tokens/{email}/reveal")
def reveal_token(email: str):
    target = unquote(email)
    entry, _ = _resolve_token_entry(target)
    if not entry:
        raise HTTPException(status_code=404, detail="Token entry not found")
    return {
        "email": target,
        "accessToken": entry.get("accessToken") or "",
        "refreshToken": entry.get("refreshToken") or "",
        "cookie_header": entry.get("cookie_header") or entry.get("cookies") or "",
    }


@router.post("/api/tokens/{email}/validate")
def validate_token(email: str):
    target = unquote(email)
    entry, _ = _resolve_token_entry(target)
    if not entry:
        raise HTTPException(status_code=404, detail="Token entry not found")
    at = entry.get("accessToken") or ""
    if not at:
        return {"email": target, "valid": False, "expires_in": None, "detail": "No access token stored"}
    valid, expires_in = TokenExtractor().validate_token(at)
    detail = f"Valid ({expires_in}s remaining)" if valid else "Expired or invalid"
    return {"email": target, "valid": valid, "expires_in": expires_in, "detail": detail}


@router.post("/api/tokens/{email}/refresh")
def refresh_token(email: str):
    return _check_account_health(unquote(email))


@router.post("/api/tokens/health-check")
def bulk_token_health_check():
    tokens_map = read_tokens_map(get_settings())
    db_sync = NineRouterDbSync()
    nr_tokens_map = db_sync.list_connection_tokens() if db_sync.is_available() else {}

    all_emails = list(tokens_map.keys())
    seen_lower = {e.lower() for e in all_emails}
    for key, val in nr_tokens_map.items():
        if key not in seen_lower:
            seen_lower.add(key)
            all_emails.append(val.get("email") or key)

    if all_emails:
        with concurrent.futures.ThreadPoolExecutor(max_workers=min(8, len(all_emails))) as pool:
            results = list(
                pool.map(lambda em: _check_account_health(em, tokens_map, nr_tokens_map), all_emails)
            )
    else:
        results = []

    summary = {
        "healthy": sum(1 for r in results if r["health_status"] == "healthy"),
        "validation_required": sum(1 for r in results if r["health_status"] == "validation_required"),
        "reauth_required": sum(1 for r in results if r["health_status"] == "reauth_required"),
        "error": sum(1 for r in results if r["health_status"] == "error"),
    }
    return {"results": results, "total": len(results), "summary": summary}


@router.post("/api/tokens/queue-flagged")
def queue_flagged_tokens(body: EmailsActionRequest):
    cleaned = [e.strip() for e in body.emails if e and e.strip()]
    if not cleaned:
        raise HTTPException(status_code=400, detail="No valid emails provided")
    return AccountLoader().add_accounts_bulk("\n".join(cleaned))


@router.post("/api/tokens/9router-active")
def set_ninerouter_active(body: NineRouterActiveRequest):
    db_sync = NineRouterDbSync()
    if not db_sync.is_available():
        raise HTTPException(status_code=400, detail=f"9router DB not found at {db_sync.db_path}")
    updated: List[str] = []
    not_found: List[str] = []
    for raw_email in body.emails:
        em = (raw_email or "").strip()
        if not em:
            continue
        if db_sync.set_connection_active(em, body.is_active):
            updated.append(em)
        else:
            not_found.append(em)
    return {"updated": updated, "not_found": not_found, "is_active": body.is_active}


@router.post("/api/tokens/{email}/sync-9router")
def sync_token_to_9router(email: str):
    target = unquote(email)
    entry, _ = _resolve_token_entry(target)
    if not entry:
        raise HTTPException(status_code=404, detail="Token entry not found")
    rt = entry.get("refreshToken") or ""
    at = entry.get("accessToken") or ""
    if not rt:
        raise HTTPException(status_code=400, detail="Account has no refreshToken to sync")
    db_sync = NineRouterDbSync()
    if not db_sync.is_available():
        raise HTTPException(status_code=400, detail=f"9router DB not found at {db_sync.db_path}")
    ok = db_sync.sync_account(email=target, access_token=at, refresh_token=rt)
    if not ok:
        raise HTTPException(status_code=500, detail="Failed to sync account to 9router SQLite")
    return {"ok": True, "email": target}


@router.get("/api/tokens/export/{fmt}")
def export_tokens(fmt: str):
    cfg = get_settings()
    tokens_map = get_app_db(cfg).list_tokens()
    if not tokens_map:
        raise HTTPException(status_code=404, detail="No verified tokens stored yet")

    if fmt == "json":
        content = json.dumps(tokens_map, indent=2)
        return Response(
            content=content,
            media_type="application/json",
            headers={"Content-Disposition": 'attachment; filename="verified_tokens.json"'},
        )
    if fmt == "txt":
        lines = []
        for email, entry in tokens_map.items():
            at = entry.get("accessToken", "")
            rt = entry.get("refreshToken", "")
            cookies_str = entry.get("cookies", "")
            lines.append(f"{email}:{at}:{rt}:{cookies_str}\n")
        return Response(
            content="".join(lines),
            media_type="text/plain",
            headers={"Content-Disposition": 'attachment; filename="verified_tokens.txt"'},
        )
    raise HTTPException(status_code=400, detail="Unsupported token export format")
