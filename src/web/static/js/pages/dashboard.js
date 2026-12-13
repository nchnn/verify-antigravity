/*
 * File: dashboard.js
 * Command Center with KPI cards, run control deck, health strip, and live worker updates.
 */

import { api } from "../api.js";
import { state, notify, setPage } from "../state.js";
import { refreshHealth } from "../actions.js";
import {
  escapeHtml,
  formatDuration,
  infoHint,
  openConfirmModal,
  setButtonLoading,
  showToast,
  statusBadgeHtml,
} from "../utils.js";
import { icon } from "../icons.js";

const STEPS = [
  { id: "token_check", label: "Token Check", iconName: "keyRound" },
  { id: "dpapi_check", label: "DPAPI Check", iconName: "shieldCheck" },
  { id: "chrome_launch", label: "Chrome Launch", iconName: "chrome" },
  { id: "google_login", label: "Google Login", iconName: "lock" },
  { id: "token_extract", label: "Token Extract", iconName: "download" },
  { id: "db_sync", label: "9router Sync", iconName: "database" },
  { id: "done", label: "Done", iconName: "checkCircle" },
];

function buildExecutionSectionHtml() {
  const run = state.runStatus || {};
  const isRunning = run.state !== "idle";
  const workers = run.workers || [];

  if (!isRunning && (!run.results || run.results.length === 0)) {
    return "";
  }

  const pct = run.total > 0 ? Math.min(100, Math.round((run.completed / run.total) * 100)) : 0;
  const activeStepIdx = STEPS.findIndex((s) => s.id === run.current_step);

  return `
    <div class="surface-card p-5 space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div class="flex items-center gap-2 flex-wrap">
            <span class="${isRunning ? "text-amber-400" : "text-emerald-400"}">
              ${icon(isRunning ? "activity" : "checkCircle", "w-4 h-4")}
            </span>
            <span class="text-sm font-semibold text-theme-primary">
              ${isRunning ? "Live Execution" : "Last Run Summary"}
            </span>
            ${
              run.run_id
                ? `<span class="font-mono text-xs px-1.5 py-0.5 rounded bg-elevated border border-theme text-theme-muted">${escapeHtml(run.run_id)}</span>`
                : ""
            }
            ${
              isRunning
                ? `<span class="text-xs font-mono text-accent">(${run.concurrency || 1} worker(s), ${escapeHtml(run.window_mode || "background")})</span>`
                : ""
            }
          </div>
          <div class="text-xs text-theme-secondary mt-1">
            ${
              isRunning && workers.length > 0
                ? `${workers.length} active worker slot(s)`
                : run.current_account
                ? `Current: <span class="font-mono text-theme-primary">${escapeHtml(run.current_account)}</span> (${escapeHtml(run.current_step_detail || "")})`
                : `Finished at ${escapeHtml(run.finished_at || "")}`
            }
          </div>
        </div>
        <div class="flex items-center gap-3 text-xs font-mono text-theme-secondary">
          <span class="px-2 py-1 rounded-md bg-elevated border border-theme">${run.completed || 0} / ${run.total || 0} accounts (${pct}%)</span>
          <span id="run-elapsed-timer" class="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-elevated border border-theme">
            ${icon("clock", "w-3.5 h-3.5 text-theme-muted")}
            <span>${formatDuration(run.elapsed_seconds)}</span>
          </span>
        </div>
      </div>

      <div class="w-full h-2 rounded-full bg-elevated overflow-hidden border border-theme">
        <div class="h-full bg-indigo-500 transition-all duration-300" style="width: ${pct}%"></div>
      </div>

      ${
        isRunning && workers.length > 0
          ? `
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
          ${workers
            .map(
              (w) => `
              <div class="elevated-card p-3.5 space-y-2.5 ${w.needs_attention ? "border-amber-500/70 shadow-md" : ""}">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2 min-w-0">
                    <span class="px-1.5 py-0.5 rounded bg-indigo-500/20 text-accent border border-indigo-500/30 text-[11px] font-mono font-bold">${escapeHtml(w.slot_id)}</span>
                    <span class="font-mono text-xs text-theme-primary truncate" data-tooltip="${escapeHtml(w.email)}">${escapeHtml(w.email)}</span>
                  </div>
                  ${
                    w.needs_attention
                      ? `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 border border-amber-500/40 text-[10px] font-bold animate-pulse-soft">${icon("alertTriangle", "w-3 h-3")}ACTION</span>`
                      : ""
                  }
                </div>
                <div class="text-[11px] text-theme-secondary flex items-center justify-between">
                  <span class="font-mono text-accent">${escapeHtml(w.step || "")}</span>
                  <span class="text-theme-muted font-mono">${escapeHtml(w.started_at || "")}</span>
                </div>
                <div class="text-[11px] text-theme-muted truncate" data-tooltip="${escapeHtml(w.step_detail || "")}">${escapeHtml(w.step_detail || "")}</div>
                <div class="flex items-center gap-1.5 pt-0.5">
                  <button type="button" data-focus-worker="${escapeHtml(w.slot_id)}"
                    data-tooltip="Bring ${escapeHtml(w.slot_id)} Chrome window to front"
                    class="btn-base btn-secondary px-2.5 py-1 text-[11px]">
                    ${icon("maximize", "w-3 h-3")}
                    <span>Focus</span>
                  </button>
                  ${
                    w.window_mode === "background"
                      ? `<button type="button" data-hide-worker="${escapeHtml(w.slot_id)}"
                          data-tooltip="Move ${escapeHtml(w.slot_id)} Chrome window off-screen"
                          class="btn-base btn-secondary px-2.5 py-1 text-[11px]">
                          ${icon("minimize", "w-3 h-3")}
                          <span>Hide</span>
                        </button>`
                      : ""
                  }
                </div>
              </div>
            `
            )
            .join("")}
        </div>
      `
          : isRunning
          ? `
        <div class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 pt-1">
          ${STEPS.map((st, idx) => {
            const isDone = activeStepIdx > idx || run.current_step === "done";
            const isActive = st.id === run.current_step && run.current_step !== "done";
            const cls = isActive
              ? "border-indigo-500 bg-indigo-500/15 text-accent animate-pulse-soft"
              : isDone
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-500"
              : "border-theme bg-elevated text-theme-muted";
            return `
              <div class="px-2.5 py-2 rounded-lg border flex items-center justify-center gap-1.5 text-xs font-medium ${cls}">
                ${icon(st.iconName, "w-3.5 h-3.5")}
                <span class="truncate">${escapeHtml(st.label)}</span>
              </div>
            `;
          }).join("")}
        </div>
      `
          : ""
      }

      ${
        run.results && run.results.length > 0
          ? `
        <div class="overflow-x-auto pt-2">
          <table class="w-full text-xs text-left">
            <thead class="text-theme-muted border-b border-theme">
              <tr>
                <th class="py-2 pr-3">Account</th>
                <th class="py-2 pr-3">Status</th>
                <th class="py-2 pr-3">Duration</th>
                <th class="py-2">Details</th>
              </tr>
            </thead>
            <tbody class="divide-theme">
              ${run.results
                .map(
                  (r) => `
                  <tr class="tr-hover">
                    <td class="py-2 pr-3 font-mono text-theme-primary">${escapeHtml(r.email)}</td>
                    <td class="py-2 pr-3">${statusBadgeHtml(r.status)}</td>
                    <td class="py-2 pr-3 font-mono text-theme-secondary">${escapeHtml(r.duration_seconds)}s</td>
                    <td class="py-2 text-theme-secondary">${escapeHtml(r.details)}</td>
                  </tr>
                `
                )
                .join("")}
            </tbody>
          </table>
        </div>
      `
          : ""
      }
    </div>
  `;
}

function bindWorkerButtons(scopeEl) {
  if (!scopeEl) return;
  scopeEl.querySelectorAll("[data-focus-worker]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const slotId = btn.getAttribute("data-focus-worker");
      try {
        await api.focusWorker(slotId);
        showToast(`Brought ${slotId} Chrome window to front`, "ok");
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  scopeEl.querySelectorAll("[data-hide-worker]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const slotId = btn.getAttribute("data-hide-worker");
      try {
        await api.hideWorker(slotId);
        showToast(`Moved ${slotId} Chrome window to background`, "info");
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });
}

export function updateDashboardRunSection() {
  const run = state.runStatus || {};
  const isRunning = run.state !== "idle";

  const runBtn = document.getElementById("run-all-btn");
  const stopBtn = document.getElementById("stop-run-btn");
  const workersInput = document.getElementById("opt-workers");
  const modeSelect = document.getElementById("opt-window-mode");
  const extractChk = document.getElementById("opt-extract");
  const syncChk = document.getElementById("opt-sync");
  const keepAwakePill = document.getElementById("keep-awake-pill");

  if (runBtn) {
    runBtn.disabled = isRunning;
    runBtn.innerHTML = `${icon(isRunning ? "loader" : "play", `w-4 h-4 ${isRunning ? "animate-spin-fast" : ""}`)}<span>${isRunning ? "Run Active..." : "Run All Pending"}</span>`;
  }
  if (stopBtn) {
    stopBtn.disabled = !isRunning;
    stopBtn.className = `btn-base px-4 py-2 text-xs sm:text-sm ${
      isRunning
        ? "bg-amber-600/20 border border-amber-500/40 text-amber-400 hover:bg-amber-600/30"
        : "btn-secondary opacity-50"
    }`;
  }
  [workersInput, modeSelect, extractChk, syncChk].forEach((input) => {
    if (input) input.disabled = isRunning;
  });

  if (keepAwakePill) {
    keepAwakePill.classList.toggle("hidden", !(isRunning && run.keep_awake_active));
  }

  const execSlot = document.getElementById("dashboard-execution-slot");
  if (execSlot) {
    execSlot.innerHTML = buildExecutionSectionHtml();
    bindWorkerButtons(execSlot);
  }
}

export function renderDashboardPage(container) {
  const h = state.health || {};
  const run = state.runStatus || {};
  const isRunning = run.state !== "idle";

  const records = state.audit?.report?.records || [];
  const successCount = records.filter(
    (r) => r.status === "SUCCESS_VERIFIED" || r.status === "ALREADY_VERIFIED"
  ).length;
  const successRate = records.length > 0 ? Math.round((successCount / records.length) * 100) : null;

  const healthPills = [
    {
      label: h.chrome_version ? `Chrome v${h.chrome_version}` : "Chrome Unknown",
      ok: Boolean(h.chrome_version),
      iconName: "chrome",
      tip: h.chrome_version ? `Detected Chrome major version ${h.chrome_version}` : "Unable to detect installed Chrome version",
    },
    {
      label: "AG OAuth Creds",
      ok: Boolean(h.ag_client_id_configured && h.ag_client_secret_configured),
      iconName: "keyRound",
      tip: "AG_CLIENT_ID and AG_CLIENT_SECRET presence in .env",
    },
    {
      label: "Default Password",
      ok: Boolean(h.default_password_configured),
      iconName: "lock",
      tip: "DEFAULT_ACCOUNT_PASSWORD fallback configured for bare usernames",
    },
    {
      label: h.ninerouter_db_available ? "9router Connected" : "9router DB Missing",
      ok: Boolean(h.ninerouter_db_available),
      iconName: "database",
      tip: h.ninerouter_db_path || "NINEROUTER_DB_PATH not found on disk",
    },
    {
      label: h.oauth_callback_port_free ? "Port 19876 Free" : "Port 19876 In Use",
      ok: Boolean(h.oauth_callback_port_free),
      iconName: "globe",
      tip: "Local OAuth callback listener port (127.0.0.1:19876)",
    },
  ];

  container.innerHTML = `
    <div class="max-w-6xl mx-auto space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold text-theme-primary tracking-tight">Command Center</h1>
          <p class="text-xs text-theme-secondary mt-0.5">Launch, monitor, and manage Google OAuth and Antigravity verification runs</p>
        </div>
        <div class="flex items-center gap-2">
          <span id="keep-awake-pill" class="${isRunning && run.keep_awake_active ? "" : "hidden"} inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-indigo-500/15 text-accent border border-indigo-500/30"
            data-tooltip="System sleep prevented while run is active">
            ${icon("cpu", "w-3.5 h-3.5")}
            <span>Keep-Awake Active</span>
          </span>
          <button id="refresh-health-btn" type="button" class="btn-base btn-secondary px-3 py-1.5 text-xs"
            data-tooltip="Re-check Chrome, 9router DB, and port 19876 status">
            ${icon("refresh", "w-3.5 h-3.5")}
            <span>Refresh Status</span>
          </button>
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button type="button" data-goto="queue" class="surface-card surface-card-interactive p-4 text-left flex flex-col justify-between gap-3">
          <div class="flex items-center justify-between w-full">
            <span class="text-xs font-medium text-theme-secondary">Pending Queue</span>
            <span class="w-8 h-8 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-accent flex items-center justify-center">
              ${icon("queue", "w-4 h-4")}
            </span>
          </div>
          <div>
            <div class="text-2xl font-bold font-mono text-theme-primary">${h.pending_accounts_count ?? state.accounts.length}</div>
            <div class="mt-1 inline-flex items-center gap-1 text-xs text-accent">
              <span>Manage accounts.txt</span>
              ${icon("arrowUpRight", "w-3.5 h-3.5")}
            </div>
          </div>
        </button>

        <button type="button" data-goto="tokens" class="surface-card surface-card-interactive p-4 text-left flex flex-col justify-between gap-3">
          <div class="flex items-center justify-between w-full">
            <span class="text-xs font-medium text-theme-secondary">Verified Sessions</span>
            <span class="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 flex items-center justify-center">
              ${icon("tokens", "w-4 h-4")}
            </span>
          </div>
          <div>
            <div class="text-2xl font-bold font-mono text-theme-primary">${h.verified_tokens_count ?? state.tokens.length}</div>
            <div class="mt-1 inline-flex items-center gap-1 text-xs text-accent">
              <span>Inspect tokens</span>
              ${icon("arrowUpRight", "w-3.5 h-3.5")}
            </div>
          </div>
        </button>

        <button type="button" data-goto="tokens" class="surface-card surface-card-interactive p-4 text-left flex flex-col justify-between gap-3">
          <div class="flex items-center justify-between w-full">
            <span class="text-xs font-medium text-theme-secondary">9router Sync</span>
            <span class="w-8 h-8 rounded-lg ${h.ninerouter_db_available ? "bg-teal-500/15 border-teal-500/30 text-teal-500" : "bg-rose-500/15 border-rose-500/30 text-rose-500"} border flex items-center justify-center">
              ${icon("database", "w-4 h-4")}
            </span>
          </div>
          <div class="min-w-0 w-full">
            <div class="flex items-center gap-2">
              <span class="text-2xl font-bold font-mono text-theme-primary">${h.ninerouter_synced_count ?? 0}</span>
              <span class="text-[11px] px-2 py-0.5 rounded-full border ${
                h.ninerouter_db_available
                  ? "bg-emerald-500/15 text-emerald-500 border-emerald-500/30"
                  : "bg-rose-500/15 text-rose-500 border-rose-500/30"
              }">${h.ninerouter_db_available ? "Connected" : "DB Not Found"}</span>
            </div>
            <div class="mt-1 text-xs text-theme-muted truncate" data-tooltip="${escapeHtml(h.ninerouter_db_path || "Not configured")}">
              ${escapeHtml(h.ninerouter_db_path || "Not configured")}
            </div>
          </div>
        </button>

        <button type="button" data-goto="audit" class="surface-card surface-card-interactive p-4 text-left flex flex-col justify-between gap-3">
          <div class="flex items-center justify-between w-full">
            <span class="text-xs font-medium text-theme-secondary">Last Run / Chrome</span>
            <span class="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-500 flex items-center justify-center">
              ${icon("audit", "w-4 h-4")}
            </span>
          </div>
          <div>
            <div class="flex items-baseline gap-2">
              <span class="text-2xl font-bold font-mono text-theme-primary">${successRate !== null ? `${successRate}%` : "N/A"}</span>
              <span class="text-xs font-mono text-theme-secondary">${h.active_chrome_processes ?? 0} Chrome proc</span>
            </div>
            <div class="mt-1 inline-flex items-center gap-1 text-xs text-accent">
              <span>View audit report</span>
              ${icon("arrowUpRight", "w-3.5 h-3.5")}
            </div>
          </div>
        </button>
      </div>

      <div class="surface-card p-5 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2">
            <button id="run-all-btn" type="button" ${isRunning ? "disabled" : ""}
              class="btn-base btn-primary px-4 py-2 text-xs sm:text-sm font-semibold">
              ${icon(isRunning ? "loader" : "play", `w-4 h-4 ${isRunning ? "animate-spin-fast" : ""}`)}
              <span>${isRunning ? "Run Active..." : "Run All Pending"}</span>
            </button>
            <button id="stop-run-btn" type="button" ${!isRunning ? "disabled" : ""}
              data-tooltip="Gracefully stop after workers finish their current step"
              class="btn-base px-4 py-2 text-xs sm:text-sm ${
                isRunning
                  ? "bg-amber-600/20 border border-amber-500/40 text-amber-400 hover:bg-amber-600/30"
                  : "btn-secondary opacity-50"
              }">
              ${icon("stop", "w-3.5 h-3.5")}
              <span>Stop After Step</span>
            </button>
            <button id="kill-chrome-btn" type="button"
              data-tooltip="Terminate automation Chrome processes and clear profile locks"
              class="btn-base btn-danger-soft px-3.5 py-2 text-xs sm:text-sm">
              ${icon("powerOff", "w-3.5 h-3.5")}
              <span>Kill Chrome</span>
            </button>
          </div>

          <div class="flex flex-wrap items-center gap-3 text-xs">
            <label class="flex items-center gap-1.5 text-theme-secondary">
              <span>Workers</span>
              ${infoHint("Number of parallel Chrome instances (1 to 10). Each uses ~400-600MB RAM.")}
              <input id="opt-workers" type="number" min="1" max="10" value="${state.runOptions.concurrency || 1}" ${isRunning ? "disabled" : ""}
                class="input-theme w-14 rounded-md px-2 py-1 text-xs font-mono" />
            </label>
            <label class="flex items-center gap-1.5 text-theme-secondary">
              <span>Mode</span>
              ${infoHint("Background runs Chrome off-screen. Tiled Grid arranges windows. Headless increases bot detection risk.")}
              <select id="opt-window-mode" ${isRunning ? "disabled" : ""} class="input-theme rounded-md px-2 py-1 text-xs">
                <option value="background" ${state.runOptions.window_mode === "background" ? "selected" : ""}>Background</option>
                <option value="tiled" ${state.runOptions.window_mode === "tiled" ? "selected" : ""}>Tiled Grid</option>
                <option value="normal" ${state.runOptions.window_mode === "normal" ? "selected" : ""}>Normal</option>
                <option value="headless" ${state.runOptions.window_mode === "headless" ? "selected" : ""}>Headless (Risk)</option>
              </select>
            </label>
            <label class="flex items-center gap-1.5 cursor-pointer text-theme-secondary select-none"
              data-tooltip="Extract OAuth tokens & session cookies after login">
              <input id="opt-extract" type="checkbox" ${state.runOptions.extract_tokens ? "checked" : ""} ${isRunning ? "disabled" : ""} />
              <span>Extract Tokens</span>
            </label>
            <label class="flex items-center gap-1.5 cursor-pointer text-theme-secondary select-none"
              data-tooltip="Automatically sync extracted refresh tokens into 9router SQLite">
              <input id="opt-sync" type="checkbox" ${state.runOptions.auto_sync_9router ? "checked" : ""} ${isRunning ? "disabled" : ""} />
              <span>9router Sync</span>
            </label>
          </div>
        </div>

        <div class="flex flex-wrap gap-2 pt-3 border-t border-theme">
          ${healthPills
            .map(
              (p) => `
              <span data-tooltip="${escapeHtml(p.tip)}"
                class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs border ${
                  p.ok
                    ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/25"
                    : "bg-rose-500/10 text-rose-500 border-rose-500/25"
                }">
                ${icon(p.iconName, "w-3.5 h-3.5")}
                <span>${escapeHtml(p.label)}</span>
              </span>
            `
            )
            .join("")}
        </div>
      </div>

      <div id="dashboard-execution-slot">
        ${buildExecutionSectionHtml()}
      </div>
    </div>
  `;

  container.querySelectorAll("[data-goto]").forEach((btn) => {
    btn.addEventListener("click", () => setPage(btn.getAttribute("data-goto")));
  });

  const refreshBtn = container.querySelector("#refresh-health-btn");
  refreshBtn?.addEventListener("click", async () => {
    setButtonLoading(refreshBtn, true, "Refreshing...");
    await refreshHealth();
    notify("data");
  });

  container.querySelector("#opt-workers")?.addEventListener("change", (e) => {
    const val = Math.max(1, Math.min(10, Number(e.target.value) || 1));
    state.runOptions.concurrency = val;
    e.target.value = String(val);
  });
  container.querySelector("#opt-window-mode")?.addEventListener("change", (e) => {
    state.runOptions.window_mode = e.target.value;
    state.runOptions.headless = e.target.value === "headless";
    notify("options");
  });
  container.querySelector("#opt-extract")?.addEventListener("change", (e) => {
    state.runOptions.extract_tokens = e.target.checked;
  });
  container.querySelector("#opt-sync")?.addEventListener("change", (e) => {
    state.runOptions.auto_sync_9router = e.target.checked;
  });

  bindWorkerButtons(container.querySelector("#dashboard-execution-slot"));

  container.querySelector("#run-all-btn")?.addEventListener("click", async () => {
    try {
      state.consoleOpen = true;
      const snap = await api.startRun({
        emails: null,
        headless: state.runOptions.window_mode === "headless",
        window_mode: state.runOptions.window_mode,
        concurrency: state.runOptions.concurrency,
        keep_awake: state.runOptions.keep_awake,
        auto_focus_on_challenge: state.runOptions.auto_focus_on_challenge,
        extract_tokens: state.runOptions.extract_tokens,
        auto_sync_9router: state.runOptions.auto_sync_9router,
      });
      state.runStatus = snap;
      showToast("Verification run started", "ok");
      notify("console");
      notify("run_status");
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  container.querySelector("#stop-run-btn")?.addEventListener("click", async () => {
    try {
      const snap = await api.stopRun();
      state.runStatus = snap;
      showToast("Stop requested", "warn");
      notify("run_status");
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  container.querySelector("#kill-chrome-btn")?.addEventListener("click", async () => {
    const confirmed = await openConfirmModal({
      title: "Force Kill Automation Chrome",
      message: "This will terminate lingering Chrome automation processes and clean up profile locks. Continue?",
      confirmLabel: "Kill Chrome",
      danger: true,
    });
    if (!confirmed) return;

    try {
      await api.killChrome();
      showToast("Force-killed lingering Chrome processes", "warn");
      await refreshHealth();
      notify("data");
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}
