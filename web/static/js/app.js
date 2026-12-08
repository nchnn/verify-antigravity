/*
 * File: app.js
 * Application bootstrap, WebSocket event routing, and targeted DOM updates.
 */

import { api, connectWebSocket } from "./api.js";
import { state, subscribe, notify, setTheme } from "./state.js";
import { formatDuration, playAlertChime, sendDesktopNotification, showToast } from "./utils.js";
import { renderSidebar, updateSidebarStatusIndicator } from "./components/sidebar.js";
import { renderChallengeBanner } from "./components/challengeModal.js";
import { renderConsoleDrawer, appendConsoleLog } from "./components/consoleDrawer.js";
import { initTooltips, hideTooltip, refreshTooltip } from "./components/tooltip.js";
import { renderDashboardPage, updateDashboardRunSection } from "./pages/dashboard.js";
import { renderQueuePage } from "./pages/queue.js";
import { renderTokensPage } from "./pages/tokens.js";
import { renderAuditPage } from "./pages/audit.js";
import { renderProfilesPage } from "./pages/profiles.js";
import { renderSettingsPage } from "./pages/settings.js";

export async function refreshHealth() {
  try {
    state.health = await api.getHealth();
  } catch (err) {
    console.error(err);
  }
}

export async function refreshAccounts() {
  try {
    const res = await api.getAccounts();
    state.accounts = res.accounts || [];
    const existing = new Set(state.accounts.map((a) => a.email));
    state.selectedAccounts = new Set([...state.selectedAccounts].filter((e) => existing.has(e)));
  } catch (err) {
    showToast(`Failed to load accounts: ${err.message}`, "error");
  }
}

export async function refreshTokens() {
  try {
    const res = await api.getTokens();
    state.tokens = res.tokens || [];
    state.ninerouterAvailable = Boolean(res.ninerouter_available);
  } catch (err) {
    showToast(`Failed to load tokens: ${err.message}`, "error");
  }
}

export async function refreshAudit(historyId = null) {
  try {
    state.audit = await api.getAudit(historyId);
  } catch (err) {
    showToast(`Failed to load audit report: ${err.message}`, "error");
  }
}

export async function refreshProfiles() {
  try {
    const res = await api.getProfiles();
    state.profiles = res.profiles || [];
    const existing = new Set(state.profiles.map((p) => p.name));
    state.selectedProfiles = new Set([...state.selectedProfiles].filter((n) => existing.has(n)));
  } catch (err) {
    showToast(`Failed to load profiles: ${err.message}`, "error");
  }
}

export async function refreshSettings() {
  try {
    const res = await api.getSettings();
    state.settings = res.settings || null;
    if (state.settings && state.runStatus.state === "idle") {
      state.runOptions.headless = Boolean(state.settings.browser_headless);
      state.runOptions.window_mode = state.settings.browser_headless
        ? "headless"
        : state.settings.browser_window_mode || "background";
      state.runOptions.concurrency = Number(state.settings.max_concurrent_workers || 1);
      state.runOptions.keep_awake = state.settings.keep_awake_during_run !== false;
      state.runOptions.auto_focus_on_challenge = state.settings.auto_focus_on_challenge !== false;
      state.runOptions.extract_tokens = Boolean(state.settings.extract_tokens);
      state.runOptions.auto_sync_9router = Boolean(state.settings.auto_register_9router);
    }
  } catch (err) {
    showToast(`Failed to load settings: ${err.message}`, "error");
  }
}

export async function loadPageData(page) {
  if (page === "dashboard") {
    await Promise.all([refreshHealth(), refreshAccounts(), refreshAudit()]);
  } else if (page === "queue") {
    await refreshAccounts();
  } else if (page === "tokens") {
    await refreshTokens();
  } else if (page === "audit") {
    await refreshAudit(state.audit.active_history_id);
  } else if (page === "profiles") {
    await refreshProfiles();
  } else if (page === "settings") {
    await refreshSettings();
  }
  notify("data");
}

function renderActivePage(animate = false) {
  const container = document.getElementById("page-content");
  if (!container) return;

  const pageRenderers = {
    dashboard: renderDashboardPage,
    queue: renderQueuePage,
    tokens: renderTokensPage,
    audit: renderAuditPage,
    profiles: renderProfilesPage,
    settings: renderSettingsPage,
  };
  const fn = pageRenderers[state.page] || renderDashboardPage;
  fn(container);

  if (animate) {
    const inner = container.firstElementChild;
    if (inner) {
      inner.classList.remove("animate-page-enter");
      void inner.offsetWidth;
      inner.classList.add("animate-page-enter");
    }
  }
}

function renderAll(scope = "all") {
  if (scope === "log") {
    appendConsoleLog();
    updateSidebarStatusIndicator();
    return;
  }

  if (scope === "console") {
    hideTooltip();
    renderConsoleDrawer();
    updateSidebarStatusIndicator();
    return;
  }

  if (scope === "sidebar") {
    hideTooltip();
    renderSidebar();
    return;
  }

  if (scope === "theme") {
    hideTooltip();
    renderSidebar();
    renderConsoleDrawer();
    return;
  }

  if (scope === "challenge") {
    renderChallengeBanner();
    return;
  }

  if (scope === "run_status") {
    renderChallengeBanner();
    updateSidebarStatusIndicator();
    const barDetail = document.getElementById("console-bar-detail");
    if (barDetail) {
      barDetail.textContent = state.runStatus.current_step_detail || "Ready";
    }
    if (state.page === "dashboard") {
      updateDashboardRunSection();
    }
    refreshTooltip();
    return;
  }

  if (scope === "options") {
    return;
  }

  hideTooltip();
  renderSidebar();
  renderChallengeBanner();
  renderConsoleDrawer();
  renderActivePage(scope === "page");
}

function handleWsMessage(msg) {
  if (msg.type === "run_status" && msg.snapshot) {
    state.runStatus = msg.snapshot;
    notify("run_status");
  } else if (msg.type === "log" && msg.entry) {
    state.runStatus.logs = [...(state.runStatus.logs || []), msg.entry].slice(-500);
    appendConsoleLog(msg.entry);
  } else if (msg.type === "challenge_required" && msg.challenge) {
    const ch = msg.challenge;
    const list = (state.runStatus.active_challenges || []).filter((c) => c.email !== ch.email);
    list.push(ch);
    state.runStatus.active_challenges = list;
    state.runStatus.active_challenge = list[0] || null;
    if (state.soundEnabled) playAlertChime();
    if (state.notificationsEnabled) {
      sendDesktopNotification(
        `Action Required: ${ch.email || "Account"}`,
        ch.message || "Interactive challenge detected."
      );
    }
    notify("challenge");
  } else if (msg.type === "challenge_resolved") {
    const list = (state.runStatus.active_challenges || []).filter((c) => c.email !== msg.email);
    state.runStatus.active_challenges = list;
    state.runStatus.active_challenge = list[0] || null;
    notify("challenge");
  } else if (msg.type === "run_finished" && msg.snapshot) {
    state.runStatus = msg.snapshot;
    showToast("Verification run completed", "ok");
    Promise.all([refreshHealth(), refreshAccounts(), refreshTokens(), refreshAudit()]).then(() =>
      notify("all")
    );
  }
}

async function init() {
  setTheme(state.theme);
  initTooltips();
  subscribe((scope) => {
    if (scope === "page") {
      loadPageData(state.page);
    }
    renderAll(scope);
  });

  window.addEventListener("hashchange", () => {
    const next = window.location.hash.replace("#", "") || "dashboard";
    if (next !== state.page) {
      state.page = next;
      state.mobileNavOpen = false;
      loadPageData(next);
      renderAll("page");
    }
  });

  try {
    const [status] = await Promise.all([
      api.getRunStatus(),
      refreshSettings(),
      loadPageData(state.page),
    ]);
    if (status) {
      state.runStatus = status;
    }
  } catch (err) {
    console.error(err);
  }

  renderAll("all");

  connectWebSocket(handleWsMessage);

  // Periodic lightweight timer update while a run or challenge is active
  setInterval(() => {
    if (state.runStatus.state !== "idle") {
      const elapsedEl = document.getElementById("run-elapsed-timer");
      if (elapsedEl && state.runStatus.started_at) {
        state.runStatus.elapsed_seconds = (state.runStatus.elapsed_seconds || 0) + 1;
        const label = elapsedEl.querySelector("span");
        if (label) {
          label.textContent = formatDuration(state.runStatus.elapsed_seconds);
        } else {
          elapsedEl.textContent = formatDuration(state.runStatus.elapsed_seconds);
        }
      }
      const ch = state.runStatus.active_challenge;
      const chTimer = document.getElementById("challenge-countdown");
      if (ch && chTimer && ch.started_at_epoch) {
        const elapsed = Math.floor(Date.now() / 1000 - ch.started_at_epoch);
        const rem = Math.max(0, (ch.timeout_seconds || 120) - elapsed);
        const label = chTimer.querySelector("span");
        if (label) {
          label.textContent = `${rem}s left`;
        } else {
          chTimer.textContent = `${rem}s left`;
        }
      }
    }
  }, 1000);
}

init();
