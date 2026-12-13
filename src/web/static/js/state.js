/*
 * File: state.js
 * Created: 2026-12-08 07:35 PM
 * Last Modified: 2026-12-08 08:15 PM
 */

const savedTheme = localStorage.getItem("va_theme") || "dark";
const savedSound = localStorage.getItem("va_sound") !== "false";
const savedNotify = localStorage.getItem("va_notify") === "true";
const savedSidebarCollapsed = localStorage.getItem("va_sidebar_collapsed") === "true";

export const state = {
  page: window.location.hash.replace("#", "") || "dashboard",
  theme: savedTheme,
  soundEnabled: savedSound,
  notificationsEnabled: savedNotify,
  sidebarCollapsed: savedSidebarCollapsed,
  mobileNavOpen: false,

  health: null,
  accounts: [],
  selectedAccounts: new Set(),

  runStatus: {
    state: "idle",
    total: 0,
    completed: 0,
    concurrency: 1,
    window_mode: "background",
    keep_awake_active: false,
    workers: [],
    current_account: null,
    current_step: null,
    current_step_detail: "",
    active_challenge: null,
    active_challenges: [],
    results: [],
    logs: [],
    elapsed_seconds: 0,
  },

  runOptions: {
    headless: false,
    window_mode: "background",
    concurrency: 1,
    keep_awake: true,
    auto_focus_on_challenge: true,
    extract_tokens: true,
    auto_sync_9router: true,
  },

  tokens: [],
  ninerouterAvailable: false,
  tokenChecks: {},

  audit: { report: { records: [] }, history: [], active_history_id: null },
  auditFilters: { search: "", status: "ALL" },

  profiles: [],
  selectedProfiles: new Set(),
  settings: null,
  settingsDirty: false,

  consoleOpen: false,
  consoleAutoScroll: true,
  consoleFilters: { level: "ALL", worker: "ALL", search: "" },
};

const listeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notify(scope = "all") {
  listeners.forEach((fn) => fn(scope));
}

export function setTheme(theme) {
  state.theme = theme;
  localStorage.setItem("va_theme", theme);
  document.documentElement.classList.toggle("light", theme === "light");
  notify("theme");
}

export function toggleSidebarCollapsed() {
  state.sidebarCollapsed = !state.sidebarCollapsed;
  localStorage.setItem("va_sidebar_collapsed", String(state.sidebarCollapsed));
  notify("sidebar");
}

export function setMobileNavOpen(open) {
  state.mobileNavOpen = Boolean(open);
  notify("sidebar");
}

export function setPage(page) {
  if (state.page === page) {
    state.mobileNavOpen = false;
    notify("sidebar");
    return;
  }
  state.page = page;
  state.mobileNavOpen = false;
  window.location.hash = page;
  notify("page");
}
