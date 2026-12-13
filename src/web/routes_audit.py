import re
from typing import Optional

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response

from audit.auditor import AccountAuditor
from config.settings import get_settings
from storage.database import get_app_db

router = APIRouter()


@router.get("/api/audit")
def get_audit(history_id: Optional[str] = Query(default=None)):
    cfg = get_settings()
    db = get_app_db(cfg)
    history_items = db.list_audit_runs(limit=50)

    if history_id:
        if not re.match(r"^audit_[0-9_]+$", history_id):
            raise HTTPException(status_code=400, detail="Invalid history ID")
        report_data = db.get_audit_run(history_id)
        if report_data is None:
            raise HTTPException(status_code=404, detail="Audit snapshot not found")
    else:
        report_data = db.get_audit_run(None) or {
            "generated_at": None,
            "total_accounts": 0,
            "records": [],
        }

    return {
        "report": report_data,
        "history": history_items,
        "active_history_id": history_id,
    }


@router.get("/api/audit/export/{fmt}")
def export_audit(fmt: str, history_id: Optional[str] = Query(default=None)):
    cfg = get_settings()
    db = get_app_db(cfg)
    report = db.get_audit_run(history_id)
    if report is None:
        raise HTTPException(status_code=404, detail="No audit report stored yet")

    if fmt == "csv":
        return Response(
            content=AccountAuditor.format_report_csv(report),
            media_type="text/csv",
            headers={"Content-Disposition": 'attachment; filename="audit_report.csv"'},
        )
    if fmt == "json":
        return Response(
            content=AccountAuditor.format_report_json(report),
            media_type="application/json",
            headers={"Content-Disposition": 'attachment; filename="audit_report.json"'},
        )
    if fmt == "md":
        return Response(
            content=AccountAuditor.format_report_markdown(report),
            media_type="text/markdown",
            headers={"Content-Disposition": 'attachment; filename="AUDIT_SUMMARY.md"'},
        )
    raise HTTPException(status_code=400, detail="Unsupported audit export format")
