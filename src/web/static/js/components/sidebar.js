/*
 * File: sidebar.js
 * Collapsible desktop rail, mobile slide-over drawer, and icon-first utility bar.
 */

import { state, setPage, setTheme, toggleSidebarCollapsed, setMobileNavOpen, notify } from "../state.js";
import { escapeHtml, showToast } from "../utils.js";
import { icon } from "../icons.js";

const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", iconName: "dashboard", tip: "Command Center & live workers" },
  { id: "queue", label: "Account Queue", iconName: "queue", tip: "Manage accounts.txt queue" },
  { id: "tokens", label: "Tokens & 9router", iconName: "tokens", tip: "OAuth tokens & 9router SQLite sync" },
  { id: "audit", label: "Audit Reports", iconName: "audit", tip: "Run history & CSV/JSON/MD exports" },
  { id: "profiles", label: "Chrome Profiles", iconName: "profiles", tip: "Cached browser profiles & DPAPI" },
  { id: "settings", label: "Settings (.env)", iconName: "settings", tip: "Runtime & credentials configuration" },
];

export function renderMobileTopbar() {
  const bar = document.getElementById("mobile-topbar");
  if (!bar) return;

  const isRunning = state.runStatus.state !== "idle";
  const statusDot = isRunning ? "bg-amber-400 animate-pulse" : "bg-emerald-400";
  const statusLabel =
    state.runStatus.state === "running"
      ? "Running"
      : state.runStatus.state === "stopping"
      ? "Stopping"
      : "Idle";

  bar.innerHTML = `
    <div class="flex items-center gap-2.5">
      <button id="mobile-menu-open-btn" type="button" class="btn-icon" aria-label="Open navigation menu" data-tooltip="Open navigation" data-tooltip-pos="bottom">
        ${icon("menu", "w-4 h-4")}
      </button>
      <div class="flex items-center gap-2">
        <span class="w-6 h-6 rounded-md bg-indigo-500/15 border border-indigo-500/30 text-accent flex items-center justify-center">
          ${icon("shieldCheck", "w-3.5 h-3.5")}
        </span>
        <span class="text-sm font-bold tracking-tight text-theme-primary">verifyAntigravity</span>
      </div>
    </div>
    <div class="flex items-center gap-2">
      <span class="inline-flex items-center gap-1.5 text-[11px] px-2 py-0.5 rounded-full bg-elevated border border-theme text-theme-secondary">
        <span class="w-2 h-2 rounded-full ${statusDot}"></span>
        ${escapeHtml(statusLabel)}
      </span>
      <button id="mobile-console-btn" type="button" class="btn-icon" aria-label="Toggle live console" data-tooltip="Toggle live console" data-tooltip-pos="bottom">
        ${icon("terminal", "w-4 h-4")}
      </button>
    </div>
  `;

  bar.querySelector("#mobile-menu-open-btn")?.addEventListener("click", () => {
    setMobileNavOpen(true);
  });
  bar.querySelector("#mobile-console-btn")?.addEventListener("click", () => {
    state.consoleOpen = !state.consoleOpen;
    notify("console");
  });
}

export function updateSidebarStatusIndicator() {
  const isRunning = state.runStatus.state !== "idle";
  const dotCls = isRunning ? "bg-amber-400 animate-pulse" : "bg-emerald-400";
  const label =
    state.runStatus.state === "running"
      ? "Running"
      : state.runStatus.state === "stopping"
      ? "Stopping"
      : "Idle";

  const dotEl = document.getElementById("sidebar-status-dot");
  const labelEl = document.getElementById("sidebar-status-label");
  if (dotEl) dotEl.className = `w-2 h-2 rounded-full ${dotCls}`;
  if (labelEl) labelEl.textContent = label;

  const logBadge = document.getElementById("sidebar-console-count");
  if (logBadge) logBadge.textContent = String((state.runStatus.logs || []).length);
}

export function renderSidebar() {
  renderMobileTopbar();

  const el = document.getElementById("sidebar");
  const backdrop = document.getElementById("sidebar-backdrop");
  if (!el) return;

  const collapsed = Boolean(state.sidebarCollapsed);
  const mobileOpen = Boolean(state.mobileNavOpen);

  if (backdrop) {
    backdrop.classList.toggle("hidden", !mobileOpen);
    backdrop.onclick = () => setMobileNavOpen(false);
  }

  el.className = [
    "sidebar-shell shrink-0 border-r flex flex-col justify-between z-40",
    "fixed inset-y-0 left-0 md:static",
    mobileOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full md:translate-x-0",
    collapsed ? "w-64 md:w-[68px]" : "w-64 md:w-[244px]",
  ].join(" ");

  const isRunning = state.runStatus.state !== "idle";
  const statusDot = isRunning ? "bg-amber-400 animate-pulse" : "bg-emerald-400";
  const statusLabel =
    state.runStatus.state === "running"
      ? "Running"
      : state.runStatus.state === "stopping"
      ? "Stopping"
      : "Idle";

  const navHtml = NAV_ITEMS.map((item) => {
    const active = state.page === item.id ? "active" : "";
    let countValue = null;
    if (item.id === "queue") {
      countValue = state.accounts.length;
    } else if (item.id === "tokens") {
      countValue = state.health?.total_tokens_count ?? (state.tokens.length || state.health?.verified_tokens_count || 0);
    }

    const tooltipAttr = collapsed
      ? `data-tooltip="${escapeHtml(item.label)}" data-tooltip-sub="${escapeHtml(item.tip)}" data-tooltip-pos="right"`
      : `data-tooltip="${escapeHtml(item.tip)}" data-tooltip-pos="right"`;

    const badge =
      countValue !== null
        ? collapsed
          ? ""
          : `<span class="ml-auto text-[11px] font-mono px-1.5 py-0.5 rounded bg-elevated border border-theme text-theme-secondary">${countValue}</span>`
        : "";

    return `
      <button type="button" data-nav="${escapeHtml(item.id)}" ${tooltipAttr}
        aria-label="${escapeHtml(item.label)}"
        class="nav-item ${active} w-full flex items-center ${collapsed ? "md:justify-center md:px-0 px-3" : "px-3"} gap-3 py-2.5 rounded-lg text-sm font-medium text-left relative">
        ${icon(item.iconName, "w-4 h-4")}
        <span class="truncate ${collapsed ? "md:hidden" : ""}">${escapeHtml(item.label)}</span>
        ${badge}
      </button>
    `;
  }).join("");

  const logCount = (state.runStatus.logs || []).length;

  el.innerHTML = `
    <div class="p-3.5 flex flex-col gap-4">
      <div class="flex items-center ${collapsed ? "md:justify-center justify-between" : "justify-between"} gap-2 px-1">
        <div class="flex items-center gap-2.5 min-w-0 ${collapsed ? "md:hidden" : ""}">
          <span class="w-8 h-8 rounded-lg bg-indigo-500/15 border border-indigo-500/35 text-accent flex items-center justify-center shrink-0">
            ${icon("shieldCheck", "w-4 h-4")}
          </span>
          <div class="min-w-0">
            <div class="text-sm font-bold tracking-tight text-theme-primary truncate">verifyAntigravity</div>
            <div class="text-[11px] text-theme-muted font-mono flex items-center gap-1.5">
              <span id="sidebar-status-dot" class="w-1.5 h-1.5 rounded-full ${statusDot}"></span>
              <span id="sidebar-status-label">${escapeHtml(statusLabel)}</span>
            </div>
          </div>
        </div>

        <button id="collapse-sidebar-btn" type="button"
          class="hidden md:inline-flex btn-icon shrink-0"
          data-tooltip="${collapsed ? "Expand sidebar" : "Collapse sidebar"}"
          data-tooltip-pos="right"
          aria-label="${collapsed ? "Expand sidebar" : "Collapse sidebar"}">
          ${icon(collapsed ? "chevronRight" : "chevronLeft", "w-4 h-4")}
        </button>

        <button id="mobile-menu-close-btn" type="button" class="md:hidden btn-icon" aria-label="Close navigation menu">
          ${icon("x", "w-4 h-4")}
        </button>
      </div>

      <nav class="flex flex-col gap-1" aria-label="Main navigation">
        ${navHtml}
      </nav>
    </div>

    <div class="p-3 border-t border-theme flex flex-col gap-2">
      <div class="flex items-center ${collapsed ? "md:flex-col md:gap-1.5 justify-between" : "justify-between"} gap-1.5">
        <button id="toggle-theme-btn" type="button" class="btn-icon flex-1 ${collapsed ? "md:flex-none" : ""}"
          data-tooltip="${state.theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}"
          data-tooltip-pos="${collapsed ? "right" : "top"}"
          aria-label="Toggle color theme">
          ${icon(state.theme === "dark" ? "moon" : "sun", "w-4 h-4")}
        </button>
        <button id="toggle-sound-btn" type="button" class="btn-icon flex-1 ${collapsed ? "md:flex-none" : ""} ${state.soundEnabled ? "text-accent" : ""}"
          data-tooltip="Alert Sound: ${state.soundEnabled ? "ON" : "OFF"}"
          data-tooltip-sub="Chime on human challenge"
          data-tooltip-pos="${collapsed ? "right" : "top"}"
          aria-label="Toggle alert sound">
          ${icon(state.soundEnabled ? "volumeOn" : "volumeOff", "w-4 h-4")}
        </button>
        <button id="toggle-notify-btn" type="button" class="btn-icon flex-1 ${collapsed ? "md:flex-none" : ""} ${state.notificationsEnabled ? "text-accent" : ""}"
          data-tooltip="Desktop Notifications: ${state.notificationsEnabled ? "ON" : "OFF"}"
          data-tooltip-sub="Browser alert on challenge"
          data-tooltip-pos="${collapsed ? "right" : "top"}"
          aria-label="Toggle desktop notifications">
          ${icon(state.notificationsEnabled ? "bellOn" : "bellOff", "w-4 h-4")}
        </button>
      </div>

      <button id="toggle-console-btn" type="button"
        data-tooltip="${state.consoleOpen ? "Minimize Live Console" : "Open Live Console"}"
        data-tooltip-sub="${logCount} log line(s)"
        data-tooltip-pos="${collapsed ? "right" : "top"}"
        aria-label="Toggle live console"
        aria-pressed="${state.consoleOpen ? "true" : "false"}"
        class="btn-base ${state.consoleOpen ? "border-indigo-500/50 bg-indigo-500/15 text-accent" : "btn-secondary"} w-full ${collapsed ? "md:px-0 md:justify-center px-3 justify-between" : "px-3 justify-between"} py-2 text-xs">
        <span class="inline-flex items-center gap-2">
          ${icon("terminal", "w-3.5 h-3.5 text-accent")}
          <span class="${collapsed ? "md:hidden" : ""}">Live Console</span>
        </span>
        <span id="sidebar-console-count" class="font-mono text-[11px] px-1.5 py-0.5 rounded bg-surface border border-theme text-theme-muted ${collapsed ? "md:hidden" : ""}">${logCount}</span>
      </button>
    </div>
  `;

  el.querySelectorAll("[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => setPage(btn.getAttribute("data-nav")));
  });

  el.querySelector("#collapse-sidebar-btn")?.addEventListener("click", () => {
    toggleSidebarCollapsed();
  });

  el.querySelector("#mobile-menu-close-btn")?.addEventListener("click", () => {
    setMobileNavOpen(false);
  });

  el.querySelector("#toggle-theme-btn")?.addEventListener("click", () => {
    setTheme(state.theme === "dark" ? "light" : "dark");
  });

  el.querySelector("#toggle-sound-btn")?.addEventListener("click", () => {
    state.soundEnabled = !state.soundEnabled;
    localStorage.setItem("va_sound", String(state.soundEnabled));
    showToast(`Alert sound ${state.soundEnabled ? "enabled" : "muted"}`, "info", 2000);
    notify("sidebar");
  });

  el.querySelector("#toggle-notify-btn")?.addEventListener("click", async () => {
    if (!state.notificationsEnabled && "Notification" in window && Notification.permission === "default") {
      try {
        const perm = await Notification.requestPermission();
        if (perm !== "granted") {
          showToast("Browser notification permission denied", "warn");
          return;
        }
      } catch {
        // Ignore
      }
    }
    state.notificationsEnabled = !state.notificationsEnabled;
    localStorage.setItem("va_notify", String(state.notificationsEnabled));
    showToast(`Desktop notifications ${state.notificationsEnabled ? "enabled" : "disabled"}`, "info", 2000);
    notify("sidebar");
  });

  el.querySelector("#toggle-console-btn")?.addEventListener("click", () => {
    state.consoleOpen = !state.consoleOpen;
    state.mobileNavOpen = false;
    notify("console");
  });
}
