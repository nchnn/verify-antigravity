/*
 * File: Sidebar.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Collapsible Obsidian desktop rail, mobile slide-over drawer, and MobileTopbar.
 */

import {
  Bell,
  BellOff,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Database,
  FolderCog,
  LayoutDashboard,
  Menu,
  Moon,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Terminal,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useAppStore } from "../lib/useAppStore.jsx";
import { AppTooltip } from "./ui/Tooltip.jsx";

const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard, tip: "Command Center & live workers", shortcut: "1" },
  { id: "queue", label: "Account Queue", icon: Users, tip: "Manage accounts.txt queue", shortcut: "2" },
  { id: "tokens", label: "Tokens & 9router", icon: Database, tip: "OAuth tokens & 9router SQLite sync", shortcut: "3" },
  { id: "audit", label: "Audit Reports", icon: ClipboardCheck, tip: "Run history & CSV/JSON/MD exports", shortcut: "4" },
  { id: "profiles", label: "Chrome Profiles", icon: FolderCog, tip: "Cached browser profiles & DPAPI", shortcut: "5" },
  { id: "settings", label: "Settings (.env)", icon: Settings, tip: "Runtime & credentials configuration", shortcut: "6" },
];

export function MobileTopbar() {
  const { runStatus, setMobileNavOpen, setConsoleOpen, setCommandOpen } = useAppStore();
  const isRunning = runStatus.state !== "idle";
  const statusDot = isRunning ? "bg-amber-400 animate-pulse" : "bg-emerald-400";
  const statusLabel =
    runStatus.state === "running"
      ? "Running"
      : runStatus.state === "stopping"
      ? "Stopping"
      : "Idle";

  return (
    <header className="md:hidden shrink-0 border-b border-theme bg-surface px-4 py-2.5 pt-[calc(0.625rem+env(safe-area-inset-top,0px))] flex items-center justify-between gap-3">
      <div className="flex items-center gap-2.5">
        <AppTooltip content="Open navigation" side="bottom">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className="va-btn-icon"
            aria-label="Open navigation menu"
          >
            <Menu className="w-4 h-4" aria-hidden="true" />
          </button>
        </AppTooltip>
        <div className="flex items-center gap-2">
          <span className="w-6 h-6 rounded-md bg-indigo-500/15 border border-indigo-500/30 text-accent flex items-center justify-center">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
          <span className="text-sm font-bold tracking-tight text-theme-primary">
            verifyAntigravity
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] px-2 py-0.5 rounded-full bg-elevated border border-theme text-theme-secondary">
          <span className={`w-2 h-2 rounded-full ${statusDot}`} />
          <span>{statusLabel}</span>
        </span>
        <AppTooltip content="Command Palette (Ctrl+K)" side="bottom">
          <button
            type="button"
            onClick={() => setCommandOpen(true)}
            className="va-btn-icon"
            aria-label="Open command palette"
          >
            <Search className="w-4 h-4" aria-hidden="true" />
          </button>
        </AppTooltip>
        <AppTooltip content="Toggle live console" side="bottom">
          <button
            type="button"
            onClick={() => setConsoleOpen((prev) => !prev)}
            className="va-btn-icon"
            aria-label="Toggle live console"
          >
            <Terminal className="w-4 h-4" aria-hidden="true" />
          </button>
        </AppTooltip>
      </div>
    </header>
  );
}

export function Sidebar() {
  const {
    page,
    setPage,
    theme,
    setTheme,
    soundEnabled,
    toggleSound,
    notificationsEnabled,
    toggleNotifications,
    sidebarCollapsed,
    toggleSidebarCollapsed,
    mobileNavOpen,
    setMobileNavOpen,
    setCommandOpen,
    consoleOpen,
    setConsoleOpen,
    runStatus,
    accounts,
    tokens,
    health,
    wsConnected,
  } = useAppStore();

  const collapsed = Boolean(sidebarCollapsed);
  const isRunning = runStatus.state !== "idle";
  const statusDot = isRunning ? "bg-amber-400 animate-pulse" : "bg-emerald-400";
  const statusLabel =
    runStatus.state === "running"
      ? "Running"
      : runStatus.state === "stopping"
      ? "Stopping"
      : "Idle";
  const logCount = (runStatus.logs || []).length;

  return (
    <>
      {/* Mobile Backdrop */}
      <div
        onClick={() => setMobileNavOpen(false)}
        className={`fixed inset-0 z-30 bg-black/60 backdrop-blur-[2px] md:hidden transition-opacity duration-200 ${
          mobileNavOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        }`}
        aria-hidden="true"
      />

      <aside
        className={`va-sidebar shrink-0 border-r flex flex-col justify-between z-40 fixed inset-y-0 left-0 md:static ${
          mobileNavOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full md:translate-x-0"
        } ${collapsed ? "w-64 md:w-[68px]" : "w-64 md:w-[244px]"}`}
      >
        {/* Top Section */}
        <div className="p-3.5 flex flex-col gap-3.5">
          {/* Brand Header */}
          <div
            className={`flex items-center ${
              collapsed ? "md:justify-center justify-between" : "justify-between"
            } gap-2 px-1`}
          >
            <div
              className={`flex items-center gap-2.5 min-w-0 ${collapsed ? "md:hidden" : ""}`}
            >
              <span className="w-8 h-8 rounded-lg bg-indigo-500/15 border border-indigo-500/35 text-accent flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="text-[13px] font-bold tracking-tight text-theme-primary truncate">
                  verifyAntigravity
                </div>
                <div className="text-[11px] text-theme-muted font-mono flex items-center gap-1.5">
                  <span className={`w-1.5 h-1.5 rounded-full ${statusDot}`} />
                  <span>{statusLabel}</span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full ml-1 ${
                      wsConnected ? "bg-indigo-400" : "bg-zinc-600"
                    }`}
                    title={wsConnected ? "WebSocket connected" : "WebSocket reconnecting"}
                  />
                </div>
              </div>
            </div>

            <div className="hidden md:block shrink-0">
              <AppTooltip
                content={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                side="right"
              >
                <button
                  type="button"
                  onClick={toggleSidebarCollapsed}
                  className="va-btn-icon"
                  aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                >
                  {collapsed ? (
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </AppTooltip>
            </div>

            <div className="md:hidden shrink-0">
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="va-btn-icon"
                aria-label="Close navigation menu"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Command Palette Trigger */}
          <AppTooltip
            content="Quick Command Palette"
            sub="Ctrl+K"
            side="right"
          >
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className={`va-btn va-btn-secondary w-full ${
                collapsed ? "md:px-0 md:justify-center px-3 justify-between" : "px-3 justify-between"
              } py-1.5 text-xs text-theme-muted`}
              aria-label="Open quick command palette"
            >
              <span className="inline-flex items-center gap-2">
                <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className={collapsed ? "md:hidden" : ""}>Quick jump...</span>
              </span>
              <kbd
                className={`text-[10px] font-mono px-1.5 py-0.5 rounded bg-surface border border-theme text-theme-muted ${
                  collapsed ? "md:hidden" : ""
                }`}
              >
                ⌘K
              </kbd>
            </button>
          </AppTooltip>

          {/* Navigation Items */}
          <nav className="flex flex-col gap-1" aria-label="Main navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = page === item.id;
              let countValue = null;
              if (item.id === "queue") {
                countValue = accounts.length;
              } else if (item.id === "tokens") {
                countValue =
                  health?.total_tokens_count ??
                  (tokens.length || health?.verified_tokens_count || 0);
              }

              return (
                <AppTooltip
                  key={item.id}
                  content={collapsed ? item.label : item.tip}
                  sub={collapsed ? item.tip : `Shortcut: ${item.shortcut}`}
                  side="right"
                >
                  <button
                    type="button"
                    onClick={() => setPage(item.id)}
                    aria-label={item.label}
                    aria-current={active ? "page" : undefined}
                    className={`va-nav-item ${active ? "active" : ""} w-full flex items-center ${
                      collapsed ? "md:justify-center md:px-0 px-3" : "px-3"
                    } gap-3 py-2.5 rounded-lg text-sm font-medium text-left relative`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className={`truncate ${collapsed ? "md:hidden" : ""}`}>
                      {item.label}
                    </span>
                    {countValue !== null && (
                      <span
                        className={`ml-auto text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-elevated border border-theme text-theme-secondary ${
                          collapsed ? "md:hidden" : ""
                        }`}
                      >
                        {countValue}
                      </span>
                    )}
                  </button>
                </AppTooltip>
              );
            })}
          </nav>
        </div>

        {/* Bottom Utility Strip */}
        <div className="p-3 border-t border-theme flex flex-col gap-2 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
          <div
            className={`flex items-center ${
              collapsed ? "md:flex-col md:gap-1.5 justify-between" : "justify-between"
            } gap-1.5`}
          >
            <AppTooltip
              content={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
              side={collapsed ? "right" : "top"}
            >
              <button
                type="button"
                onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                className={`va-btn-icon flex-1 ${collapsed ? "md:flex-none" : ""}`}
                aria-label="Toggle color theme"
              >
                {theme === "dark" ? (
                  <Moon className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Sun className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </AppTooltip>

            <AppTooltip
              content={`Alert Sound: ${soundEnabled ? "ON" : "OFF"}`}
              sub="Chime on human challenge"
              side={collapsed ? "right" : "top"}
            >
              <button
                type="button"
                onClick={toggleSound}
                className={`va-btn-icon flex-1 ${collapsed ? "md:flex-none" : ""} ${
                  soundEnabled ? "text-accent" : ""
                }`}
                aria-label="Toggle alert sound"
              >
                {soundEnabled ? (
                  <Volume2 className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <VolumeX className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </AppTooltip>

            <AppTooltip
              content={`Desktop Notifications: ${notificationsEnabled ? "ON" : "OFF"}`}
              sub="Browser alert on challenge"
              side={collapsed ? "right" : "top"}
            >
              <button
                type="button"
                onClick={toggleNotifications}
                className={`va-btn-icon flex-1 ${collapsed ? "md:flex-none" : ""} ${
                  notificationsEnabled ? "text-accent" : ""
                }`}
                aria-label="Toggle desktop notifications"
              >
                {notificationsEnabled ? (
                  <Bell className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <BellOff className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </AppTooltip>
          </div>

          <AppTooltip
            content={consoleOpen ? "Minimize Live Console" : "Open Live Console"}
            sub={`${logCount} log line(s) · Ctrl+\``}
            side={collapsed ? "right" : "top"}
          >
            <button
              type="button"
              onClick={() => {
                setConsoleOpen((prev) => !prev);
                setMobileNavOpen(false);
              }}
              aria-label="Toggle live console"
              aria-pressed={consoleOpen}
              className={`va-btn ${
                consoleOpen
                  ? "border border-indigo-500/50 bg-indigo-500/15 text-accent"
                  : "va-btn-secondary"
              } w-full ${
                collapsed ? "md:px-0 md:justify-center px-3 justify-between" : "px-3 justify-between"
              } py-2 text-xs`}
            >
              <span className="inline-flex items-center gap-2">
                <Terminal className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
                <span className={collapsed ? "md:hidden" : ""}>Live Console</span>
              </span>
              <span
                className={`font-mono tabular-nums text-[11px] px-1.5 py-0.5 rounded bg-surface border border-theme text-theme-muted ${
                  collapsed ? "md:hidden" : ""
                }`}
              >
                {logCount}
              </span>
            </button>
          </AppTooltip>
        </div>
      </aside>
    </>
  );
}
