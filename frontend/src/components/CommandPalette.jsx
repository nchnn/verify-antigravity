/*
 * File: CommandPalette.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Instant (zero-animation) Ctrl+K / Cmd+K command palette for navigation and quick actions.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ClipboardCheck,
  Database,
  FolderCog,
  LayoutDashboard,
  Moon,
  Play,
  Plus,
  Search,
  Settings,
  Square,
  Sun,
  Terminal,
  Upload,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api.js";
import { useAppStore } from "../lib/useAppStore.jsx";

export function CommandPalette() {
  const {
    commandOpen,
    setCommandOpen,
    setPage,
    theme,
    setTheme,
    consoleOpen,
    setConsoleOpen,
    openAddAccountModal,
    runStatus,
    setRunStatus,
    runOptions,
    refreshTokens,
    refreshHealth,
    setTokenChecks,
  } = useAppStore();

  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (commandOpen) {
      setQuery("");
      setSelectedIdx(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [commandOpen]);

  const commands = useMemo(() => {
    const isRunning = runStatus.state !== "idle";
    return [
      {
        id: "nav-dashboard",
        group: "Pages",
        label: "Go to Dashboard",
        hint: "1",
        icon: LayoutDashboard,
        run: () => setPage("dashboard"),
      },
      {
        id: "nav-queue",
        group: "Pages",
        label: "Go to Account Queue",
        hint: "2",
        icon: Users,
        run: () => setPage("queue"),
      },
      {
        id: "nav-tokens",
        group: "Pages",
        label: "Go to Tokens & 9router",
        hint: "3",
        icon: Database,
        run: () => setPage("tokens"),
      },
      {
        id: "nav-audit",
        group: "Pages",
        label: "Go to Audit Reports",
        hint: "4",
        icon: ClipboardCheck,
        run: () => setPage("audit"),
      },
      {
        id: "nav-profiles",
        group: "Pages",
        label: "Go to Chrome Profiles",
        hint: "5",
        icon: FolderCog,
        run: () => setPage("profiles"),
      },
      {
        id: "nav-settings",
        group: "Pages",
        label: "Go to Settings (.env)",
        hint: "6",
        icon: Settings,
        run: () => setPage("settings"),
      },
      {
        id: "act-add-single",
        group: "Actions",
        label: "Add Single Account",
        icon: Plus,
        run: () => openAddAccountModal("single"),
      },
      {
        id: "act-add-bulk",
        group: "Actions",
        label: "Bulk Paste Accounts",
        icon: Upload,
        run: () => openAddAccountModal("bulk"),
      },
      !isRunning
        ? {
            id: "act-run-all",
            group: "Actions",
            label: "Run All Pending Accounts",
            icon: Play,
            run: async () => {
              try {
                setConsoleOpen(true);
                const snap = await api.startRun({
                  emails: null,
                  headless: runOptions.window_mode === "headless",
                  window_mode: runOptions.window_mode,
                  concurrency: runOptions.concurrency,
                  keep_awake: runOptions.keep_awake,
                  auto_focus_on_challenge: runOptions.auto_focus_on_challenge,
                  extract_tokens: runOptions.extract_tokens,
                  auto_sync_9router: runOptions.auto_sync_9router,
                });
                setRunStatus(snap);
                toast.success("Verification run started");
                setPage("dashboard");
              } catch (err) {
                toast.error(err.message);
              }
            },
          }
        : {
            id: "act-stop-run",
            group: "Actions",
            label: "Stop Active Run After Step",
            icon: Square,
            run: async () => {
              try {
                const snap = await api.stopRun();
                setRunStatus(snap);
                toast.warning("Stop requested");
              } catch (err) {
                toast.error(err.message);
              }
            },
          },
      {
        id: "act-health-check",
        group: "Actions",
        label: "Run Bulk Token Health Check",
        icon: Activity,
        run: async () => {
          setPage("tokens");
          toast.info("Running full OAuth & Antigravity quota health check...");
          try {
            const res = await api.bulkTokenHealthCheck();
            setTokenChecks((prev) => {
              const next = { ...prev };
              (res.results || []).forEach((r) => {
                next[r.email] = {
                  ok: r.ok,
                  detail: r.detail,
                  health_status: r.health_status,
                };
              });
              return next;
            });
            await Promise.all([refreshTokens(), refreshHealth()]);
            const s = res.summary || {};
            const flagged = (s.validation_required || 0) + (s.reauth_required || 0);
            const msg = `Checked ${res.total}: ${s.healthy || 0} healthy, ${s.validation_required || 0} need verify, ${s.reauth_required || 0} need re-login`;
            if (flagged > 0) toast.warning(msg);
            else toast.success(msg);
          } catch (err) {
            toast.error(err.message);
          }
        },
      },
      {
        id: "act-toggle-console",
        group: "Interface",
        label: consoleOpen ? "Minimize Live Console" : "Open Live Console",
        hint: "Ctrl+`",
        icon: Terminal,
        run: () => setConsoleOpen((prev) => !prev),
      },
      {
        id: "act-toggle-theme",
        group: "Interface",
        label: theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode",
        icon: theme === "dark" ? Sun : Moon,
        run: () => setTheme(theme === "dark" ? "light" : "dark"),
      },
    ];
  }, [
    runStatus.state,
    runOptions,
    consoleOpen,
    theme,
    setPage,
    setTheme,
    setConsoleOpen,
    openAddAccountModal,
    setRunStatus,
    setTokenChecks,
    refreshTokens,
    refreshHealth,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) => c.label.toLowerCase().includes(q) || c.group.toLowerCase().includes(q)
    );
  }, [commands, query]);

  useEffect(() => {
    if (selectedIdx >= filtered.length) {
      setSelectedIdx(Math.max(0, filtered.length - 1));
    }
  }, [filtered.length, selectedIdx]);

  if (!commandOpen) return null;

  const execute = (item) => {
    setCommandOpen(false);
    item.run();
  };

  const handleKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      setCommandOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIdx((i) =>
        filtered.length ? (i - 1 + filtered.length) % filtered.length : 0
      );
    } else if (e.key === "Enter" && filtered[selectedIdx]) {
      e.preventDefault();
      execute(filtered[selectedIdx]);
    }
  };

  return (
    <div
      className="fixed inset-0 z-70 bg-black/60 backdrop-blur-[2px] flex items-start justify-center pt-[14vh] px-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setCommandOpen(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette"
        onKeyDown={handleKeyDown}
        className="va-card w-full max-w-lg shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-2.5 px-3.5 py-3 border-b border-theme">
          <Search className="w-4 h-4 text-theme-muted shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
            placeholder="Jump to page or run an action..."
            className="flex-1 bg-transparent text-sm text-theme-primary placeholder:text-theme-muted focus:outline-none"
          />
          <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-elevated border border-theme text-theme-muted">
            ESC
          </kbd>
        </div>

        <div className="max-h-72 overflow-y-auto scroll-contain p-1.5">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-theme-muted">
              No matching commands.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === selectedIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => execute(item)}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-left text-xs ${
                    active
                      ? "bg-indigo-500/16 text-accent"
                      : "text-theme-secondary hover:text-theme-primary"
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="font-medium truncate">{item.label}</span>
                  </span>
                  <span className="flex items-center gap-2 shrink-0">
                    <span className="text-[10px] text-theme-muted">{item.group}</span>
                    {item.hint && (
                      <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-elevated border border-theme text-theme-muted">
                        {item.hint}
                      </kbd>
                    )}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
