from urllib.parse import unquote

from fastapi import APIRouter, HTTPException

from config.settings import get_settings
from core.account_processor import profile_exists
from loaders.account_loader import AccountLoader, normalize_email
from storage.database import read_tokens_map
from web.schemas import (
    AccountBulkDeleteRequest,
    AccountBulkRequest,
    AccountCreateRequest,
    AccountUpdateRequest,
)

router = APIRouter()


def _serialize_account(acc, cfg, tokens_map) -> dict:
    return {
        "email": acc.email,
        "masked_password": acc.mask_password(),
        "is_fallback_password": acc.is_fallback_password,
        "has_password": bool(acc.password),
        "proxy": acc.proxy,
        "source_line": acc.source_line,
        "has_profile": profile_exists(acc.email, cfg),
        "has_token": acc.email in tokens_map,
    }


@router.get("/api/accounts")
def list_accounts():
    cfg = get_settings()
    accounts = AccountLoader().load_accounts()
    tokens_map = read_tokens_map(cfg)
    items = [_serialize_account(acc, cfg, tokens_map) for acc in accounts]
    return {"accounts": items, "total": len(items)}


@router.post("/api/accounts", status_code=201)
def add_account(body: AccountCreateRequest):
    loader = AccountLoader()
    try:
        acc = loader.add_account(body.email, body.password, body.proxy)
    except ValueError as e:
        msg = str(e)
        code = 409 if "already exists" in msg.lower() else 400
        raise HTTPException(status_code=code, detail=msg)

    cfg = get_settings()
    tokens_map = read_tokens_map(cfg)
    return {"account": _serialize_account(acc, cfg, tokens_map)}


@router.post("/api/accounts/bulk")
def add_accounts_bulk(body: AccountBulkRequest):
    return AccountLoader().add_accounts_bulk(body.raw_text)


@router.put("/api/accounts/{email}")
def update_account(email: str, body: AccountUpdateRequest):
    loader = AccountLoader()
    try:
        acc = loader.update_account(
            old_email=unquote(email),
            new_email=body.email,
            password=body.password,
            proxy=body.proxy,
            use_default_password=body.use_default_password,
        )
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except ValueError as e:
        msg = str(e)
        code = 409 if "already exists" in msg.lower() else 400
        raise HTTPException(status_code=code, detail=msg)

    cfg = get_settings()
    tokens_map = read_tokens_map(cfg)
    return {"account": _serialize_account(acc, cfg, tokens_map)}


@router.delete("/api/accounts/{email}")
def delete_account(email: str):
    loader = AccountLoader()
    removed = loader.remove_account(unquote(email))
    if not removed:
        raise HTTPException(status_code=404, detail="Account not found in queue")
    return {"removed": True, "email": normalize_email(unquote(email)) or unquote(email)}


@router.post("/api/accounts/bulk-delete")
def bulk_delete_accounts(body: AccountBulkDeleteRequest):
    loader = AccountLoader()
    removed = []
    not_found = []
    for email in body.emails:
        if loader.remove_account(email):
            removed.append(email)
        else:
            not_found.append(email)
    return {"removed": removed, "not_found": not_found}
