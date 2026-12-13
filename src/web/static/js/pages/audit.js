/*
 * File: audit.js
 * Audit History & Reports with interactive status chips, exports, and in-place search.
 */

import { api } from "../api.js";
import { state, notify, setPage } from "../state.js";
import { refreshAccounts, refreshAudit } from "../actions.js";
import { escapeHtml, showToast, statusBadgeHtml, STATUS_META } from "../utils.js";
import { icon } from "../icons.js";

const REQUEUE_STATUSES = new Set([
  "INVALID_CREDENTIALS",
  "CHALLENGE_REQUIRED",
  "VALIDATION_REQUIRED",
  "ERROR",
]);

function getFilteredAuditRecords() {
  const report = state.audit?.report || { records: [] };
  const records = report.records || [];
  const search = (state.auditFilters.search || "").toLowerCase();
  const statusFilter = state.auditFilters.status || "ALL";
  return records.filter((r) => {
    if (statusFilter !== "ALL" && r.status !== statusFilter) return false;
    if (search) {
      const hay = `${r.email} ${r.details}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });
}

function buildAuditRowsHtml(filtered) {
  if (filtered.length === 0) {
    return `
      <tr>
        <td colspan="6" class="p-10 text-center">
          <div class="inline-flex flex-col items-center gap-2 text-theme-muted">
            ${icon("audit", "w-7 h-7 opacity-50")}
            <span class="text-xs">No matching audit records.</span>
          </div>
        </td>
      </tr>
    `;
  }

  return filtered
    .map(
      (r) => `
      <tr class="tr-hover">
        <td class="p-3 font-mono text-theme-primary font-medium">${escapeHtml(r.email)}</td>
        <td class="p-3">${statusBadgeHtml(r.status)}</td>
        <td class="p-3 font-mono text-theme-secondary">${escapeHtml(r.duration_seconds)}s</td>
        <td class="p-3 font-mono text-theme-muted">${escapeHtml(r.timestamp)}</td>
        <td class="p-3 text-theme-secondary max-w-md">${escapeHtml(r.details)}</td>
        <td class="p-3 text-right">
          ${
            REQUEUE_STATUSES.has(r.status)
              ? `<button type="button" data-requeue="${escapeHtml(r.email)}"
                  data-tooltip="Add back to accounts.txt queue and open Queue"
                  aria-label="Re-queue ${escapeHtml(r.email)}"
                  class="btn-icon btn-icon-accent">
                  ${icon("rotateCcw", "w-3.5 h-3.5")}
                </button>`
              : `<span class="text-theme-muted">-</span>`
          }
        </td>
      </tr>
    `
    )
    .join("");
}

function bindAuditRowListeners(container) {
  container.querySelectorAll("[data-requeue]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const email = btn.getAttribute("data-requeue");
      try {
        await api.addAccount({ email, password: "" });
        showToast(`Re-queued ${email} into accounts.txt`, "ok");
      } catch (err) {
        if (err.message.toLowerCase().includes("already exists")) {
          showToast(`${email} is already in queue`, "info");
        } else {
          showToast(err.message, "error");
          return;
        }
      }
      await refreshAccounts();
      setPage("queue");
    });
  });
}

export function renderAuditPage(container) {
  const report = state.audit?.report || { records: [] };
  const records = report.records || [];
  const history = state.audit?.history || [];

  const counts = {};
  Object.keys(STATUS_META).forEach((s) => {
    counts[s] = 0;
  });
  records.forEach((r) => {
    counts[r.status] = (counts[r.status] || 0) + 1;
  });

  const statusFilter = state.auditFilters.status || "ALL";
  const filtered = getFilteredAuditRecords();

  container.innerHTML = `
    <div class="max-w-6xl mx-auto space-y-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold text-theme-primary tracking-tight">Audit History & Reports</h1>
          <p class="text-xs text-theme-secondary mt-0.5">
            Generated: ${escapeHtml(report.generated_at || "None")} (${records.length} record(s))
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <select id="audit-history-select" aria-label="Select audit snapshot" class="input-theme rounded-lg px-3 py-1.5 text-xs">
            <option value="">Latest Report (audit_report.json)</option>
            ${history
              .map(
                (h) => `
              <option value="${escapeHtml(h.id)}" ${state.audit.active_history_id === h.id ? "selected" : ""}>
                ${escapeHtml(h.generated_at)} (${h.total_accounts} accts)
              </option>
            `
              )
              .join("")}
          </select>
          <a href="/api/audit/export/csv" data-tooltip="Download CSV report" class="btn-base btn-secondary px-3 py-1.5 text-xs">
            ${icon("download", "w-3.5 h-3.5")}
            <span>CSV</span>
          </a>
          <a href="/api/audit/export/json" data-tooltip="Download JSON report" class="btn-base btn-secondary px-3 py-1.5 text-xs">
            ${icon("download", "w-3.5 h-3.5")}
            <span>JSON</span>
          </a>
          <a href="/api/audit/export/md" data-tooltip="Download Markdown summary" class="btn-base btn-secondary px-3 py-1.5 text-xs">
            ${icon("download", "w-3.5 h-3.5")}
            <span>MD</span>
          </a>
        </div>
      </div>

      <div class="flex flex-wrap gap-2">
        ${Object.entries(counts)
          .map(([st, cnt]) => {
            const meta = STATUS_META[st] || { icon: "info" };
            const active = statusFilter === st;
            return `
            <button type="button" data-filter-status="${escapeHtml(st)}"
              data-tooltip="Toggle filter for ${escapeHtml(st)}"
              class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-mono transition-colors ${
                active
                  ? "border-indigo-500 bg-indigo-500/15 text-accent"
                  : "border-theme bg-surface text-theme-secondary hover:text-theme-primary"
              }">
              ${icon(meta.icon, "w-3.5 h-3.5")}
              <span>${escapeHtml(st)}:</span>
              <strong class="text-theme-primary">${cnt}</strong>
            </button>
          `;
          })
          .join("")}
      </div>

      <div class="surface-card p-4 flex flex-wrap items-center gap-3">
        <div class="relative w-full sm:w-72">
          <span class="absolute left-3 top-1/2 -translate-y-1/2 text-theme-muted pointer-events-none">
            ${icon("search", "w-3.5 h-3.5")}
          </span>
          <input id="audit-search-input" type="text" value="${escapeHtml(state.auditFilters.search)}" placeholder="Search email or details..."
            class="input-theme rounded-lg pl-8 pr-3 py-1.5 text-sm w-full" />
        </div>
        <select id="audit-status-select" aria-label="Filter by status" class="input-theme rounded-lg px-3 py-1.5 text-xs">
          <option value="ALL">All Statuses</option>
          ${Object.keys(STATUS_META)
            .map((s) => `<option value="${escapeHtml(s)}" ${statusFilter === s ? "selected" : ""}>${escapeHtml(s)}</option>`)
            .join("")}
        </select>
      </div>

      <div class="surface-card overflow-hidden">
        <div class="overflow-x-auto">
          <table class="w-full text-xs text-left">
            <thead class="bg-elevated text-theme-muted border-b border-theme">
              <tr>
                <th class="p-3">Email</th>
                <th class="p-3">Status</th>
                <th class="p-3">Duration</th>
                <th class="p-3">Timestamp</th>
                <th class="p-3">Details</th>
                <th class="p-3 text-right">Recovery</th>
              </tr>
            </thead>
            <tbody id="audit-table-body" class="divide-theme">
              ${buildAuditRowsHtml(filtered)}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  container.querySelector("#audit-history-select")?.addEventListener("change", async (e) => {
    const val = e.target.value || null;
    await refreshAudit(val);
    notify("data");
  });

  container.querySelector("#audit-status-select")?.addEventListener("change", (e) => {
    state.auditFilters.status = e.target.value;
    notify("filters");
  });

  container.querySelectorAll("[data-filter-status]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const st = btn.getAttribute("data-filter-status");
      state.auditFilters.status = state.auditFilters.status === st ? "ALL" : st;
      notify("filters");
    });
  });

  const searchInput = container.querySelector("#audit-search-input");
  searchInput?.addEventListener("input", (e) => {
    state.auditFilters.search = e.target.value;
    const tbody = container.querySelector("#audit-table-body");
    if (tbody) {
      tbody.innerHTML = buildAuditRowsHtml(getFilteredAuditRecords());
      bindAuditRowListeners(container);
    }
  });

  bindAuditRowListeners(container);
}
