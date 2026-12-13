import os
import re
import shutil
from datetime import datetime
from pathlib import Path
from typing import Dict, List, Optional
from urllib.parse import unquote

from fastapi import APIRouter, HTTPException

from auth.profile_extractor import ProfileCookieExtractor
from auth.token_extractor import TokenExtractor
from config.settings import get_settings
from core.browser import clean_profile_caches
from web.schemas import ProfileBulkDeleteRequest, ProfileCleanCachesRequest

router = APIRouter()


def _safe_profile_dir(name: str) -> Path:
    decoded = unquote(name).strip()
    if not decoded or decoded in (".", "..") or "/" in decoded or "\\" in decoded or ".." in decoded:
        raise HTTPException(status_code=400, detail="Invalid profile name")
    if not re.match(r"^[a-zA-Z0-9_.-]+$", decoded):
        raise HTTPException(status_code=400, detail="Invalid profile name characters")

    settings = get_settings()
    profiles_root = settings.profiles_dir.resolve()
    target = (profiles_root / decoded).resolve()
    if target.parent != profiles_root:
        raise HTTPException(status_code=400, detail="Invalid profile path")
    if not target.exists() or not target.is_dir():
        raise HTTPException(status_code=404, detail="Profile directory not found")
    return target


def _dir_size_bytes(path: Path) -> int:
    total = 0
    for root, _, files in os.walk(path):
        for fname in files:
            try:
                total += (Path(root) / fname).stat().st_size
            except Exception:
                pass
    return total


@router.get("/api/profiles")
def list_profiles():
    cfg = get_settings()
    profiles_dir = cfg.profiles_dir
    if not profiles_dir.exists():
        return {"profiles": [], "total": 0}

    items = []
    for entry in sorted(profiles_dir.iterdir(), key=lambda p: p.name.lower()):
        if not entry.is_dir():
            continue
        cookies_db = entry / "Default" / "Network" / "Cookies"
        local_state = entry / "Local State"
        try:
            mtime = datetime.fromtimestamp(entry.stat().st_mtime).strftime("%Y-%m-%d %H:%M:%S")
        except Exception:
            mtime = ""
        items.append(
            {
                "name": entry.name,
                "size_bytes": _dir_size_bytes(entry),
                "last_modified": mtime,
                "has_cookies_db": cookies_db.exists(),
                "has_local_state": local_state.exists(),
            }
        )
    return {"profiles": items, "total": len(items)}


@router.post("/api/profiles/{name}/extract-dpapi")
def extract_profile_dpapi(name: str):
    profile_dir = _safe_profile_dir(name)
    pe = ProfileCookieExtractor(profile_dir)
    cookie_dict = pe.extract_cookies()
    if not cookie_dict:
        return {
            "ok": False,
            "cookie_count": 0,
            "detail": "No decryptable Google session cookies (SAPISID/SID) found in profile",
        }

    email_guess = profile_dir.name
    if "_gmail.com" in email_guess and "@" not in email_guess:
        email_guess = email_guess.replace("_gmail.com", "@gmail.com")

    cookie_header = pe.build_cookie_header(cookie_dict)
    tokens = {
        f"COOKIE_{k}": v
        for k, v in cookie_dict.items()
        if k in TokenExtractor.ALL_GOOGLE_AUTH_COOKIES
    }
    session_info = {
        "email": email_guess,
        "extracted_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "portal_url": "(extracted directly from profile - Chrome bypassed)",
        "cookies": cookie_header,
        "cookie_header": cookie_header,
        "cookie_dict": cookie_dict,
        "tokens": tokens,
        "storage": {},
        "accessToken": "",
        "refreshToken": "",
        "source": "dpapi_profile",
    }
    TokenExtractor().save_session(session_info)
    return {
        "ok": True,
        "email": email_guess,
        "cookie_count": len(cookie_dict),
        "detail": f"Extracted {len(cookie_dict)} cookies via DPAPI",
    }


@router.post("/api/profiles/clean-caches")
def clean_all_profiles_caches(body: Optional[ProfileCleanCachesRequest] = None):
    cfg = get_settings()
    profiles_dir = cfg.profiles_dir
    if not profiles_dir.exists():
        return {"cleaned": [], "total_freed_bytes": 0, "count": 0}

    targets: List[Path] = []
    if body and body.names:
        seen = set()
        for raw_name in body.names:
            name = (raw_name or "").strip()
            if not name or name in seen:
                continue
            seen.add(name)
            try:
                targets.append(_safe_profile_dir(name))
            except HTTPException:
                continue
    else:
        for entry in sorted(profiles_dir.iterdir(), key=lambda p: p.name.lower()):
            if entry.is_dir() and entry.name != ".drivers":
                targets.append(entry)

    cleaned_names: List[str] = []
    total_freed = 0
    for pdir in targets:
        res = clean_profile_caches(pdir)
        cleaned_names.append(pdir.name)
        total_freed += res["freed_bytes"]

    return {
        "cleaned": cleaned_names,
        "total_freed_bytes": total_freed,
        "count": len(cleaned_names),
    }


@router.post("/api/profiles/{name}/clean-caches")
def clean_single_profile_caches(name: str):
    profile_dir = _safe_profile_dir(name)
    res = clean_profile_caches(profile_dir)
    return {
        "ok": True,
        "name": profile_dir.name,
        "freed_bytes": res["freed_bytes"],
        "removed_count": len(res["removed_paths"]),
    }


@router.delete("/api/profiles/{name}")
def delete_profile(name: str):
    profile_dir = _safe_profile_dir(name)
    shutil.rmtree(profile_dir)
    return {"deleted": True, "name": profile_dir.name}


@router.post("/api/profiles/bulk-delete")
def bulk_delete_profiles(body: ProfileBulkDeleteRequest):
    deleted: List[str] = []
    not_found: List[str] = []
    failed: List[Dict[str, str]] = []
    seen = set()

    for raw_name in body.names:
        name = (raw_name or "").strip()
        if not name or name in seen:
            continue
        seen.add(name)
        try:
            profile_dir = _safe_profile_dir(name)
        except HTTPException as exc:
            if exc.status_code == 404:
                not_found.append(name)
            else:
                failed.append({"name": name, "detail": str(exc.detail)})
            continue

        try:
            shutil.rmtree(profile_dir)
            deleted.append(profile_dir.name)
        except Exception as exc:
            failed.append({"name": profile_dir.name, "detail": str(exc)})

    return {"deleted": deleted, "not_found": not_found, "failed": failed}
