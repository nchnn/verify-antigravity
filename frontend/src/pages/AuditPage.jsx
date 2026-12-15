/*
 * File: AuditPage.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Audit History & Reports with snapshot selector, status filter chips, and recovery re-queue.
 */

import { useMemo } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Info,
  Lock,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api.js";
import { useAppStore } from "../lib/useAppStore.jsx";
import { STATUS_META } from "../lib/utils.js";
import { Button } from "../components/ui/Button.jsx";
import { StatusBadge } from "../components/ui/StatusBadge.jsx";
import { AppTooltip } from "../components/ui/Tooltip.jsx";

const REQUEUE_STATUSES = new Set([
  "INVALID_CREDENTIALS",
  "CHALLENGE_REQUIRED",
  "VALIDATION_REQUIRED",
  "ERROR",
]);

const CHIP_ICON_MAP = {
  checkCircle: CheckCircle2,
  shieldCheck: ShieldCheck,
  shieldAlert: ShieldAlert,
  alertTriangle: AlertTriangle,
  xCircle: XCircle,
  lock: Lock,
  info: Info,
};

export function AuditPage() {
  const {
    audit,
    auditFilters,
    setAuditFilters,
    refreshAudit,
    refreshAccounts,
    setPage,
  } = useAppStore();

  const report = audit?.report || { records: [] };
  const records = report.records || [];
  const history = audit?.history || [];
  const statusFilter = auditFilters.status || "ALL";

  const counts = useMemo(() => {
    const map = {};
    Object.keys(STATUS_META).forEach((s) => {
      map[s] = 0;
    });
    records.forEach((r) => {
      map[r.status] = (map[r.status] || 0) + 1;
    });
    return map;
  }, [records]);

  const filtered = useMemo(() => {
    const q = (auditFilters.search || "").trim().toLowerCase();
    return records.filter((r) => {
      if (statusFilter !== "ALL" && r.status !== statusFilter) return false;
      if (q) {
        const hay = `${r.email} ${r.details}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [records, statusFilter, auditFilters.search]);

  const handleRequeue = async (email) => {
    try {
      await api.addAccount({ email, password: "" });
      toast.success(`Re-queued ${email} into accounts.txt`);
    } catch (err) {
      if (err.message.toLowerCase().includes("already exists")) {
        toast.info(`${email} is already in queue`);
      } else {
        toast.error(err.message);
        return;
      }
    }
    await refreshAccounts();
    setPage("queue");
  };

  return (
    <div className="w-full max-w-6xl mx-auto flex-1 min-h-0 flex flex-col gap-5">
      {/* Header */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-theme-primary tracking-tight">
            Audit History & Reports
          </h1>
          <p className="text-xs text-theme-secondary mt-0.5 tabular-nums">
            Generated: {report.generated_at || "None"} ({records.length} record(s))
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select audit snapshot"
            value={audit?.active_history_id || ""}
            onChange={(e) => refreshAudit(e.target.value || null)}
            className="va-input rounded-lg px-3 py-1.5 text-xs"
          >
            <option value="">Latest Report (audit_report.json)</option>
            {history.map((h) => (
              <option key={h.id} value={h.id}>
                {h.generated_at} ({h.total_accounts} accts)
              </option>
            ))}
          </select>

          <AppTooltip content="Download CSV report">
            <a
              href="/api/audit/export/csv"
              className="va-btn va-btn-secondary px-3 py-1.5 text-xs"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>CSV</span>
            </a>
          </AppTooltip>
          <AppTooltip content="Download JSON report">
            <a
              href="/api/audit/export/json"
              className="va-btn va-btn-secondary px-3 py-1.5 text-xs"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>JSON</span>
            </a>
          </AppTooltip>
          <AppTooltip content="Download Markdown summary">
            <a
              href="/api/audit/export/md"
              className="va-btn va-btn-secondary px-3 py-1.5 text-xs"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>MD</span>
            </a>
          </AppTooltip>
        </div>
      </div>

      {/* Status Chips */}
      <div className="shrink-0 flex flex-wrap gap-2">
        {Object.entries(counts).map(([st, cnt]) => {
          const meta = STATUS_META[st] || { iconName: "info" };
          const ChipIcon = CHIP_ICON_MAP[meta.iconName] || Info;
          const active = statusFilter === st;
          return (
            <AppTooltip key={st} content={`Toggle filter for ${st}`}>
              <button
                type="button"
                onClick={() =>
                  setAuditFilters((f) => ({
                    ...f,
                    status: f.status === st ? "ALL" : st,
                  }))
                }
                className={`va-control inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-mono transition-colors duration-150 ${
                  active
                    ? "border-indigo-500 bg-indigo-500/15 text-accent"
                    : "border-theme bg-surface text-theme-secondary hover:text-theme-primary"
                }`}
              >
                <ChipIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{st}:</span>
                <strong className="text-theme-primary tabular-nums">{cnt}</strong>
              </button>
            </AppTooltip>
          );
        })}
      </div>

      {/* Search & Select */}
      <div className="shrink-0 va-card p-4 flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-72">
          <Search
            className="w-3.5 h-3.5 text-theme-muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="text"
            value={auditFilters.search}
            onChange={(e) => setAuditFilters((f) => ({ ...f, search: e.target.value }))}
            placeholder="Search email or details..."
            className="va-input rounded-lg pl-8 pr-3 py-1.5 text-sm w-full"
          />
        </div>

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setAuditFilters((f) => ({ ...f, status: e.target.value }))}
          className="va-input rounded-lg px-3 py-1.5 text-xs"
        >
          <option value="ALL">All Statuses</option>
          {Object.keys(STATUS_META).map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="va-card flex-1 min-h-[200px] flex flex-col overflow-hidden">
        <div className="flex-1 min-h-0 overflow-auto scroll-contain">
          <table className="w-full text-xs text-left">
            <thead className="va-thead-sticky text-theme-muted">
              <tr>
                <th className="p-3">Email</th>
                <th className="p-3">Status</th>
                <th className="p-3">Duration</th>
                <th className="p-3">Timestamp</th>
                <th className="p-3">Details</th>
                <th className="p-3 text-right">Recovery</th>
              </tr>
            </thead>
            <tbody className="divide-theme">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center">
                    <div className="inline-flex flex-col items-center gap-2 text-theme-muted">
                      <ClipboardCheck className="w-7 h-7 opacity-50" aria-hidden="true" />
                      <span className="text-xs">No matching audit records.</span>
                    </div>
                  </td>
                </tr>
              ) : (
                filtered.map((r, i) => (
                  <tr key={`${r.email}-${r.timestamp}-${i}`} className="va-tr">
                    <td className="p-3 font-mono text-theme-primary font-medium">{r.email}</td>
                    <td className="p-3">
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="p-3 font-mono tabular-nums text-theme-secondary">
                      {r.duration_seconds}s
                    </td>
                    <td className="p-3 font-mono tabular-nums text-theme-muted">{r.timestamp}</td>
                    <td className="p-3 text-theme-secondary max-w-md">{r.details}</td>
                    <td className="p-3 text-right">
                      {REQUEUE_STATUSES.has(r.status) ? (
                        <AppTooltip content="Add back to accounts.txt queue and open Queue">
                          <Button
                            variant="iconAccent"
                            onClick={() => handleRequeue(r.email)}
                            aria-label={`Re-queue ${r.email}`}
                          >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          </Button>
                        </AppTooltip>
                      ) : (
                        <span className="text-theme-muted">-</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
