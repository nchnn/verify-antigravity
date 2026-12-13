/*
 * File: actions.js
 * Created: 2026-12-13 11:21 PM
 * Last Modified: 2026-12-13 11:21 PM
 * Shared data-refresh actions for pages, modals, and application bootstrap.
 */

import { api } from "./api.js";
import { state, notify } from "./state.js";
import { showToast } from "./utils.js";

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
