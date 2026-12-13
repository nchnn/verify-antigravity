/*
 * File: consoleDrawer.js
 * Theme-aware live log drawer with smooth expand/collapse and icon tooltips.
 */

import { state, notify } from "../state.js";
import { copyText, escapeHtml } from "../utils.js";
import { icon } from "../icons.js";

const LEVEL_CLS = {
  OK: "text-emerald-500",
  INFO: "text-sky-500",
  RETRY: "text-amber-500",
  WARNING: "text-amber-500",
  SKIP: "text-yellow-500",
  ERROR: "text-rose-500",
};

function getFilteredLogs() {
  const logs = state.runStatus.logs || [];
  const lvl = state.consoleFilters.level;
  const worker = state.consoleFilters.worker || "ALL";
  const search = (state.consoleFilters.search || "").trim().toLowerCase();
  return logs.filter((entry) => {
    if (lvl !== "ALL" && entry.level !== lvl) return false;
    if (worker !== "ALL" && entry.worker_slot !== worker) return false;
    if (search) {
      const hay = `${entry.worker_slot || ""} ${entry.email || ""} ${entry.message || ""}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });
}

function formatLogRow(entry) {
  const cls = LEVEL_CLS[entry.level] || "text-theme-secondary";
  const workerTag = entry.worker_slot
    ? `<span class="text-cyan-500 font-semibold">[${escapeHtml(entry.worker_slot)}]</span> `
    : "";
  const emailTag = entry.email ? `<span class="text-accent">[${escapeHtml(entry.email)}]</span> ` : "";
  return `<div class="font-mono text-xs leading-5 py-0.5 border-b border-theme/40"><span class="text-theme-muted">${escapeHtml(entry.timestamp)}</span> <span class="${cls} font-semibold">[${escapeHtml(entry.level)}]</span> ${workerTag}${emailTag}<span class="text-theme-primary">${escapeHtml(entry.message)}</span></div>`;
}

export function appendConsoleLog() {
  const count = (state.runStatus.logs || []).length;
  const barCount = document.getElementById("console-bar-count");
  if (barCount) barCount.textContent = `${count} lines`;

  if (!state.consoleOpen) return;
  const body = document.getElementById("console-log-body");
  if (!body) return;
  const filtered = getFilteredLogs();
  body.innerHTML = filtered.length
    ? filtered.map(formatLogRow).join("")
    : `<div class="text-xs text-theme-muted py-6 text-center">No matching log entries.</div>`;
  if (state.consoleAutoScroll) {
    body.scrollTop = body.scrollHeight;
  }
}

export function renderConsoleDrawer() {
  const el = document.getElementById("console-drawer");
  if (!el) return;

  if (!state.consoleOpen) {
    const count = (state.runStatus.logs || []).length;
    el.innerHTML = `
      <div class="border-t border-theme bg-surface px-4 py-1.5 flex items-center justify-between text-xs">
        <button id="open-console-bar" type="button"
          data-tooltip="Expand Live Console" data-tooltip-pos="top"
          class="flex items-center gap-2 text-theme-secondary hover:text-theme-primary font-medium transition-colors">
          ${icon("terminal", "w-3.5 h-3.5 text-accent")}
          <span class="font-mono">Console</span>
          <span id="console-bar-count" class="px-1.5 py-0.5 rounded bg-elevated border border-theme font-mono text-[11px] text-theme-muted">${count} lines</span>
          ${icon("chevronUp", "w-3.5 h-3.5 text-theme-muted")}
        </button>
        <span id="console-bar-detail" class="text-theme-muted font-mono truncate max-w-md">${escapeHtml(state.runStatus.current_step_detail || "Ready")}</span>
      </div>
    `;
    el.querySelector("#open-console-bar")?.addEventListener("click", () => {
      state.consoleOpen = true;
      notify("console");
    });
    return;
  }

  const workerSlots = [...new Set((state.runStatus.logs || []).map((l) => l.worker_slot).filter(Boolean))].sort();
  const filtered = getFilteredLogs();
  const rowsHtml = filtered.length
    ? filtered.map(formatLogRow).join("")
    : `<div class="text-xs text-theme-muted py-6 text-center">No matching log entries.</div>`;

  el.innerHTML = `
    <div class="console-panel flex flex-col h-64">
      <div class="console-header px-4 py-2 flex items-center gap-2 flex-wrap">
        <span class="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-theme-primary mr-1">
          ${icon("terminal", "w-3.5 h-3.5 text-accent")}
          <span>Live Console</span>
        </span>
        <select id="console-level-filter" aria-label="Filter logs by level" class="input-theme rounded-md px-2 py-1 text-xs">
          ${["ALL", "INFO", "OK", "RETRY", "WARNING", "SKIP", "ERROR"]
            .map((l) => `<option value="${l}" ${state.consoleFilters.level === l ? "selected" : ""}>${l === "ALL" ? "All Levels" : l}</option>`)
            .join("")}
        </select>
        <select id="console-worker-filter" aria-label="Filter logs by worker" class="input-theme rounded-md px-2 py-1 text-xs">
          <option value="ALL">All Workers</option>
          ${workerSlots
            .map((w) => `<option value="${escapeHtml(w)}" ${state.consoleFilters.worker === w ? "selected" : ""}>${escapeHtml(w)}</option>`)
            .join("")}
        </select>
        <div class="relative">
          <span class="absolute left-2.5 top-1/2 -translate-y-1/2 text-theme-muted pointer-events-none">
            ${icon("search", "w-3 h-3")}
          </span>
          <input id="console-search-filter" type="text" placeholder="Filter logs..."
            value="${escapeHtml(state.consoleFilters.search)}"
            class="input-theme rounded-md pl-7 pr-2.5 py-1 text-xs w-44 sm:w-52" />
        </div>

        <div class="ml-auto flex items-center gap-2">
          <label class="flex items-center gap-1.5 text-xs text-theme-secondary cursor-pointer select-none"
            data-tooltip="Keep scrolling to newest log lines">
            <input id="console-autoscroll" type="checkbox" ${state.consoleAutoScroll ? "checked" : ""} />
            <span>Auto-scroll</span>
          </label>
          <button id="console-copy-btn" type="button" class="btn-icon" aria-label="Copy filtered logs"
            data-tooltip="Copy filtered logs">
            ${icon("copy", "w-3.5 h-3.5")}
          </button>
          <button id="console-close-btn" type="button" class="btn-icon" aria-label="Minimize console"
            data-tooltip="Minimize console">
            ${icon("chevronDown", "w-3.5 h-3.5")}
          </button>
        </div>
      </div>
      <div id="console-log-body" class="flex-1 overflow-y-auto px-4 py-2 space-y-0.5">
        ${rowsHtml}
      </div>
    </div>
  `;

  const body = el.querySelector("#console-log-body");
  if (body && state.consoleAutoScroll) {
    body.scrollTop = body.scrollHeight;
  }

  el.querySelector("#console-level-filter")?.addEventListener("change", (e) => {
    state.consoleFilters.level = e.target.value;
    appendConsoleLog();
  });

  el.querySelector("#console-worker-filter")?.addEventListener("change", (e) => {
    state.consoleFilters.worker = e.target.value;
    appendConsoleLog();
  });

  el.querySelector("#console-search-filter")?.addEventListener("input", (e) => {
    state.consoleFilters.search = e.target.value;
    appendConsoleLog();
  });

  el.querySelector("#console-autoscroll")?.addEventListener("change", (e) => {
    state.consoleAutoScroll = e.target.checked;
  });

  el.querySelector("#console-copy-btn")?.addEventListener("click", () => {
    const text = getFilteredLogs()
      .map(
        (l) =>
          `${l.timestamp} [${l.level}] ${l.worker_slot ? `[${l.worker_slot}] ` : ""}${l.email ? `[${l.email}] ` : ""}${l.message}`
      )
      .join("\n");
    copyText(text, "Logs copied");
  });

  el.querySelector("#console-close-btn")?.addEventListener("click", () => {
    state.consoleOpen = false;
    notify("console");
  });
}
