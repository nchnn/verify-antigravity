/*
 * File: ConsoleDrawer.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Gesture-draggable & resizable Live Console drawer with direct DOM tracking,
 * rubber-band boundary resistance, and velocity-aware flick-to-dismiss.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Search, Terminal } from "lucide-react";
import { useAppStore } from "../lib/useAppStore.jsx";
import { CopyButton } from "./ui/CopyButton.jsx";
import { AppTooltip } from "./ui/Tooltip.jsx";

const LEVEL_CLS = {
  OK: "text-emerald-400",
  INFO: "text-sky-400",
  RETRY: "text-amber-400",
  WARNING: "text-amber-400",
  SKIP: "text-yellow-400",
  ERROR: "text-rose-400",
};

const MIN_HEIGHT = 150;
const DEFAULT_HEIGHT = 256;

function rubberband(overshoot, dimension = 200, constant = 0.45) {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

export function ConsoleDrawer() {
  const {
    consoleOpen,
    setConsoleOpen,
    consoleAutoScroll,
    setConsoleAutoScroll,
    consoleFilters,
    setConsoleFilters,
    runStatus,
  } = useAppStore();

  const [height, setHeight] = useState(DEFAULT_HEIGHT);
  const panelRef = useRef(null);
  const bodyRef = useRef(null);
  const dragRef = useRef({
    active: false,
    pointerId: null,
    startY: 0,
    startHeight: DEFAULT_HEIGHT,
    currentHeight: DEFAULT_HEIGHT,
    dismissOffset: 0,
    lastY: 0,
    lastTime: 0,
    velocityY: 0,
  });

  const logs = runStatus.logs || [];

  const workerSlots = useMemo(() => {
    return [...new Set(logs.map((l) => l.worker_slot).filter(Boolean))].sort();
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const lvl = consoleFilters.level;
    const worker = consoleFilters.worker || "ALL";
    const search = (consoleFilters.search || "").trim().toLowerCase();
    return logs.filter((entry) => {
      if (lvl !== "ALL" && entry.level !== lvl) return false;
      if (worker !== "ALL" && entry.worker_slot !== worker) return false;
      if (search) {
        const hay = `${entry.worker_slot || ""} ${entry.email || ""} ${entry.message || ""}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });
  }, [logs, consoleFilters]);

  useEffect(() => {
    if (consoleOpen && consoleAutoScroll && bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
    }
  }, [consoleOpen, consoleAutoScroll, filteredLogs.length]);

  const handlePointerDown = (e) => {
    if (dragRef.current.active) return; // Multi-touch protection
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const el = panelRef.current;
    if (!el) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    el.style.transition = "none";

    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startY: e.clientY,
      startHeight: height,
      currentHeight: height,
      dismissOffset: 0,
      lastY: e.clientY,
      lastTime: performance.now(),
      velocityY: 0,
    };
  };

  const handlePointerMove = (e) => {
    const drag = dragRef.current;
    if (!drag.active || e.pointerId !== drag.pointerId) return;
    const el = panelRef.current;
    if (!el) return;

    const now = performance.now();
    const dt = Math.max(1, now - drag.lastTime);
    const instantVy = (e.clientY - drag.lastY) / dt; // px/ms (+ down, - up)
    drag.velocityY = drag.velocityY * 0.4 + instantVy * 0.6;
    drag.lastY = e.clientY;
    drag.lastTime = now;

    const deltaUp = drag.startY - e.clientY;
    const maxHeight = Math.round(window.innerHeight * 0.72);
    const rawHeight = drag.startHeight + deltaUp;

    if (rawHeight > maxHeight) {
      const over = rawHeight - maxHeight;
      const damped = maxHeight + rubberband(over, 160, 0.35);
      drag.currentHeight = damped;
      drag.dismissOffset = 0;
      el.style.height = `${Math.round(damped)}px`;
      el.style.transform = "translateY(0px)";
    } else if (rawHeight < MIN_HEIGHT) {
      const under = MIN_HEIGHT - rawHeight;
      drag.currentHeight = MIN_HEIGHT;
      drag.dismissOffset = under;
      el.style.height = `${MIN_HEIGHT}px`;
      el.style.transform = `translateY(${Math.round(under)}px)`;
    } else {
      drag.currentHeight = rawHeight;
      drag.dismissOffset = 0;
      el.style.height = `${Math.round(rawHeight)}px`;
      el.style.transform = "translateY(0px)";
    }
  };

  const handlePointerUp = (e) => {
    const drag = dragRef.current;
    if (!drag.active || e.pointerId !== drag.pointerId) return;
    drag.active = false;
    const el = panelRef.current;
    if (!el) return;

    const maxHeight = Math.round(window.innerHeight * 0.72);
    const shouldDismiss =
      drag.dismissOffset > 65 || (drag.dismissOffset > 12 && drag.velocityY > 0.35);

    if (shouldDismiss) {
      el.style.transition = "transform 200ms var(--ease-drawer)";
      el.style.transform = "translateY(100%)";
      setTimeout(() => {
        setConsoleOpen(false);
      }, 180);
      return;
    }

    const clamped = Math.max(MIN_HEIGHT, Math.min(maxHeight, Math.round(drag.currentHeight)));
    el.style.transition = "height 220ms var(--ease-out), transform 220ms var(--ease-out)";
    el.style.height = `${clamped}px`;
    el.style.transform = "translateY(0px)";
    setHeight(clamped);
  };

  if (!consoleOpen) {
    return (
      <div className="border-t border-theme bg-surface px-4 py-1.5 flex items-center justify-between text-xs shrink-0 pb-[calc(0.375rem+env(safe-area-inset-bottom,0px))]">
        <AppTooltip content="Expand Live Console" side="top">
          <button
            type="button"
            onClick={() => setConsoleOpen(true)}
            className="flex items-center gap-2 text-theme-secondary hover:text-theme-primary font-medium transition-colors duration-150"
          >
            <Terminal className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
            <span className="font-mono">Console</span>
            <span className="px-1.5 py-0.5 rounded bg-elevated border border-theme font-mono text-[11px] tabular-nums text-theme-muted">
              {logs.length} lines
            </span>
            <ChevronUp className="w-3.5 h-3.5 text-theme-muted" aria-hidden="true" />
          </button>
        </AppTooltip>
        <span className="text-theme-muted font-mono truncate max-w-md">
          {runStatus.current_step_detail || "Ready"}
        </span>
      </div>
    );
  }

  return (
    <div
      ref={panelRef}
      style={{ height: `${height}px` }}
      className="va-console flex flex-col shrink-0 overflow-hidden pb-[env(safe-area-inset-bottom,0px)]"
    >
      {/* Top Drag Handle */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{ touchAction: "none" }}
        title="Drag to resize console or flick down to minimize"
        className="h-3 w-full flex items-center justify-center cursor-ns-resize bg-surface/60 hover:bg-elevated/80 transition-colors duration-150 shrink-0"
      >
        <span className="w-9 h-1 rounded-full bg-zinc-600/60" aria-hidden="true" />
      </div>

      {/* Console Toolbar */}
      <div className="va-console-header px-4 py-2 flex items-center gap-2 flex-wrap shrink-0">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-theme-primary mr-1">
          <Terminal className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
          <span>Live Console</span>
        </span>

        <select
          aria-label="Filter logs by level"
          value={consoleFilters.level}
          onChange={(e) => setConsoleFilters((f) => ({ ...f, level: e.target.value }))}
          className="va-input rounded-md px-2 py-1 text-xs"
        >
          {["ALL", "INFO", "OK", "RETRY", "WARNING", "SKIP", "ERROR"].map((lvl) => (
            <option key={lvl} value={lvl}>
              {lvl === "ALL" ? "All Levels" : lvl}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter logs by worker"
          value={consoleFilters.worker}
          onChange={(e) => setConsoleFilters((f) => ({ ...f, worker: e.target.value }))}
          className="va-input rounded-md px-2 py-1 text-xs"
        >
          <option value="ALL">All Workers</option>
          {workerSlots.map((w) => (
            <option key={w} value={w}>
              {w}
            </option>
          ))}
        </select>

        <div className="relative">
          <Search
            className="w-3 h-3 text-theme-muted pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="text"
            placeholder="Filter logs..."
            value={consoleFilters.search}
            onChange={(e) => setConsoleFilters((f) => ({ ...f, search: e.target.value }))}
            className="va-input rounded-md pl-7 pr-2.5 py-1 text-xs w-40 sm:w-52"
          />
        </div>

        <div className="ml-auto flex items-center gap-2">
          <AppTooltip content="Keep scrolling to newest log lines">
            <label className="flex items-center gap-1.5 text-xs text-theme-secondary cursor-pointer select-none">
              <input
                type="checkbox"
                checked={consoleAutoScroll}
                onChange={(e) => setConsoleAutoScroll(e.target.checked)}
              />
              <span>Auto-scroll</span>
            </label>
          </AppTooltip>

          <AppTooltip content="Copy filtered logs">
            <CopyButton
              getText={() =>
                filteredLogs
                  .map(
                    (l) =>
                      `${l.timestamp} [${l.level}] ${l.worker_slot ? `[${l.worker_slot}] ` : ""}${
                        l.email ? `[${l.email}] ` : ""
                      }${l.message}`
                  )
                  .join("\n")
              }
              toastMessage="Logs copied"
              aria-label="Copy filtered logs"
            />
          </AppTooltip>

          <AppTooltip content="Minimize console">
            <button
              type="button"
              onClick={() => setConsoleOpen(false)}
              className="va-btn-icon"
              aria-label="Minimize console"
            >
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </AppTooltip>
        </div>
      </div>

      {/* Log Stream */}
      <div
        ref={bodyRef}
        className="flex-1 overflow-y-auto scroll-contain px-4 py-2 space-y-0.5 select-text"
      >
        {filteredLogs.length === 0 ? (
          <div className="text-xs text-theme-muted py-6 text-center">No matching log entries.</div>
        ) : (
          filteredLogs.map((entry, i) => {
            const cls = LEVEL_CLS[entry.level] || "text-theme-secondary";
            return (
              <div
                key={`${entry.timestamp}-${i}`}
                className="font-mono text-xs leading-5 py-0.5 border-b border-theme-subtle tabular-nums"
              >
                <span className="text-theme-muted">{entry.timestamp}</span>{" "}
                <span className={`${cls} font-semibold`}>[{entry.level}]</span>{" "}
                {entry.worker_slot && (
                  <span className="text-cyan-400 font-semibold">[{entry.worker_slot}] </span>
                )}
                {entry.email && <span className="text-accent">[{entry.email}] </span>}
                <span className="text-theme-primary">{entry.message}</span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
