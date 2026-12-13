import json
import logging
import urllib.error
import urllib.request
from typing import Optional, Tuple

logger = logging.getLogger("AntigravityAuditor")

_AG_USER_AGENT = "antigravity/ide/2.11.0 darwin/arm64"
_ONBOARD_USER_ENDPOINTS = [
    "https://cloudcode-pa.googleapis.com/v1internal:onboardUser",
    "https://daily-cloudcode-pa.googleapis.com/v1internal:onboardUser",
]
_LOAD_CODE_ASSIST_ENDPOINTS = [
    "https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist",
    "https://daily-cloudcode-pa.googleapis.com/v1internal:loadCodeAssist",
]
_QUOTA_SUMMARY_ENDPOINT = "https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuotaSummary"
_STANDARD_IDE_METADATA = {"ideType": 9, "platform": 1, "pluginType": 2}


def call_onboard_user(access_token: str, account_email: str) -> Optional[dict]:
    payload = {
        "tierId": "standard-tier",
        "cloudaicompanionProject": "aicode-consumers",
        "metadata": _STANDARD_IDE_METADATA,
    }
    body = json.dumps(payload).encode("utf-8")
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
        "User-Agent": _AG_USER_AGENT,
        "x-request-source": "local",
    }

    for endpoint in _ONBOARD_USER_ENDPOINTS:
        try:
            req = urllib.request.Request(endpoint, data=body, headers=headers, method="POST")
            with urllib.request.urlopen(req, timeout=20) as resp:
                resp_data = json.loads(resp.read().decode("utf-8"))
                logger.debug(f"onboardUser succeeded for {account_email} via {endpoint}")
                return resp_data
        except urllib.error.HTTPError as he:
            err_body = he.read().decode("utf-8", errors="replace")
            logger.debug(f"onboardUser {endpoint} HTTP {he.code}: {err_body[:200]}")
            try:
                return json.loads(err_body)
            except Exception:
                pass
            if he.code in (400, 403):
                break
        except Exception as e:
            logger.debug(f"onboardUser {endpoint} error: {e}")
    return None


def call_load_code_assist(access_token: str, account_email: str) -> Tuple[Optional[dict], Optional[int], str]:
    payload = {"metadata": _STANDARD_IDE_METADATA}
    body = json.dumps(payload).encode("utf-8")
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
        "User-Agent": _AG_USER_AGENT,
        "x-request-source": "local",
    }

    last_err = ""
    for endpoint in _LOAD_CODE_ASSIST_ENDPOINTS:
        try:
            req = urllib.request.Request(endpoint, data=body, headers=headers, method="POST")
            with urllib.request.urlopen(req, timeout=25) as resp:
                resp_data = json.loads(resp.read().decode("utf-8"))
                return resp_data, 200, ""
        except urllib.error.HTTPError as he:
            err_body = he.read().decode("utf-8", errors="replace")
            logger.debug(f"loadCodeAssist {endpoint} HTTP {he.code}: {err_body[:250]}")
            try:
                err_json = json.loads(err_body)
                return err_json, he.code, err_body
            except Exception:
                pass
            last_err = f"HTTP {he.code}: {err_body[:150]}"
            if he.code == 403:
                return None, 403, err_body
        except Exception as e:
            logger.debug(f"loadCodeAssist {endpoint} error: {e}")
            last_err = str(e)
    return None, None, last_err


def check_antigravity_quota_health(
    access_token: str, project_id: str = "aicode-consumers"
) -> Tuple[str, Optional[int], str]:
    if not access_token:
        return "reauth_required", 401, "Missing access token"

    payload = json.dumps({"project": project_id or "aicode-consumers"}).encode("utf-8")
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
        "User-Agent": _AG_USER_AGENT,
        "X-Client-Name": "antigravity",
    }
    try:
        req = urllib.request.Request(_QUOTA_SUMMARY_ENDPOINT, data=payload, headers=headers, method="POST")
        with urllib.request.urlopen(req, timeout=15) as resp:
            if resp.status == 200:
                return "healthy", 200, "Antigravity quota active (HTTP 200)"
            return "error", resp.status, f"Unexpected HTTP {resp.status}"
    except urllib.error.HTTPError as he:
        err_body = he.read().decode("utf-8", errors="replace")
        if he.code == 403:
            if "VALIDATION_REQUIRED" in err_body or "Verify your account" in err_body:
                return "validation_required", 403, "403: VALIDATION_REQUIRED - account needs verification"
            return "validation_required", 403, f"403: Permission denied ({err_body[:120]})"
        if he.code == 401:
            return "reauth_required", 401, "401: Access token unauthorized"
        return "error", he.code, f"HTTP {he.code}: {err_body[:120]}"
    except Exception as e:
        return "error", None, f"Quota check error: {e}"
