/*
 * File: DashboardPage.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Command Center with Obsidian KPI cards, run control deck, health strip,
 * GPU-composited progress bar, and live parallel worker status.
 */

import { useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Chrome,
  ClipboardCheck,
  Clock,
  Cpu,
  Database,
  Download,
  Globe,
  KeyRound,
  Lock,
  Maximize2,
  Minimize2,
  Play,
  PowerOff,
  RefreshCw,
  ShieldCheck,
  Square,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api.js";
import { useAppStore } from "../lib/useAppStore.jsx";
import { formatDuration } from "../lib/utils.js";
import { Button } from "../components/ui/Button.jsx";
import { InfoHint } from "../components/ui/InfoHint.jsx";
import { StatusBadge } from "../components/ui/StatusBadge.jsx";
import { AppTooltip } from "../components/ui/Tooltip.jsx";

const STEPS = [
  { id: "token_check", label: "Token Check", icon: KeyRound },
  { id: "dpapi_check", label: "DPAPI Check", icon: ShieldCheck },
  { id: "chrome_launch", label: "Chrome Launch", icon: Chrome },
  { id: "google_login", label: "Google Login", icon: Lock },
  { id: "token_extract", label: "Token Extract", icon: Download },
  { id: "db_sync", label: "9router Sync", icon: Database },
  { id: "done", label: "Done", icon: CheckCircle2 },
];

export function DashboardPage() {
  const {
    health,
    accounts,
    tokens,
    audit,
    runStatus,
    setRunStatus,
    runOptions,
    setRunOptions,
    setPage,
    setConsoleOpen,
    refreshHealth,
    openConfirm,
  } = useAppStore();

  const [refreshing, setRefreshing] = useState(false);

  const h = health || {};
  const run = runStatus || {};
  const isRunning = run.state !== "idle";
  const workers = run.workers || [];

  const records = audit?.report?.records || [];
  const successCount = records.filter(
    (r) => r.status === "SUCCESS_VERIFIED" || r.status === "ALREADY_VERIFIED"
  ).length;
  const successRate = records.length > 0 ? Math.round((successCount / records.length) * 100) : null;

  const pct = run.total > 0 ? Math.min(100, Math.round((run.completed / run.total) * 100)) : 0;
  const activeStepIdx = STEPS.findIndex((s) => s.id === run.current_step);
  const showExecution = isRunning || (run.results && run.results.length > 0);

  const healthPills = [
    {
      label: h.chrome_version ? `Chrome v${h.chrome_version}` : "Chrome Unknown",
      ok: Boolean(h.chrome_version),
      icon: Chrome,
      tip: h.chrome_version
        ? `Detected Chrome major version ${h.chrome_version}`
        : "Unable to detect installed Chrome version",
    },
    {
      label: "AG OAuth Creds",
      ok: Boolean(h.ag_client_id_configured && h.ag_client_secret_configured),
      icon: KeyRound,
      tip: "AG_CLIENT_ID and AG_CLIENT_SECRET presence in .env",
    },
    {
      label: "Default Password",
      ok: Boolean(h.default_password_configured),
      icon: Lock,
      tip: "DEFAULT_ACCOUNT_PASSWORD fallback configured for bare usernames",
    },
    {
      label: h.ninerouter_db_available ? "9router Connected" : "9router DB Missing",
      ok: Boolean(h.ninerouter_db_available),
      icon: Database,
      tip: h.ninerouter_db_path || "NINEROUTER_DB_PATH not found on disk",
    },
    {
      label: h.oauth_callback_port_free ? "Port 19876 Free" : "Port 19876 In Use",
      ok: Boolean(h.oauth_callback_port_free),
      icon: Globe,
      tip: "Local OAuth callback listener port (127.0.0.1:19876)",
    },
  ];

  const handleRefreshHealth = async () => {
    setRefreshing(true);
    try {
      await refreshHealth();
    } finally {
      setRefreshing(false);
    }
  };

  const handleStartRun = async () => {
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
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleStopRun = async () => {
    try {
      const snap = await api.stopRun();
      setRunStatus(snap);
      toast.warning("Stop requested");
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleKillChrome = async () => {
    const confirmed = await openConfirm({
      title: "Force Kill Automation Chrome",
      message:
        "This will terminate lingering Chrome automation processes and clean up profile locks. Continue?",
      confirmLabel: "Kill Chrome",
      danger: true,
    });
    if (!confirmed) return;

    try {
      await api.killChrome();
      toast.warning("Force-killed lingering Chrome processes");
      await refreshHealth();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleFocusWorker = async (slotId) => {
    try {
      await api.focusWorker(slotId);
      toast.success(`Brought ${slotId} Chrome window to front`);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleHideWorker = async (slotId) => {
    try {
      await api.hideWorker(slotId);
      toast.info(`Moved ${slotId} Chrome window to background`);
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-theme-primary tracking-tight">Command Center</h1>
          <p className="text-xs text-theme-secondary mt-0.5">
            Launch, monitor, and manage Google OAuth and Antigravity verification runs
          </p>
        </div>

        <div className="flex items-center gap-2">
          {isRunning && run.keep_awake_active && (
            <AppTooltip content="System sleep prevented while run is active">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-indigo-500/15 text-accent border border-indigo-500/30">
                <Cpu className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Keep-Awake Active</span>
              </span>
            </AppTooltip>
          )}
          <AppTooltip content="Re-check Chrome, 9router DB, and port 19876 status">
            <Button
              variant="secondary"
              size="sm"
              loading={refreshing}
              loadingText="Refreshing..."
              onClick={handleRefreshHealth}
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Refresh Status</span>
            </Button>
          </AppTooltip>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setPage("queue")}
          className="va-card va-card-interactive p-4 text-left flex flex-col justify-between gap-3"
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-xs font-medium text-theme-secondary">Pending Queue</span>
            <span className="w-8 h-8 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-accent flex items-center justify-center">
              <Users className="w-4 h-4" aria-hidden="true" />
            </span>
          </div>
          <div>
            <div className="text-2xl font-bold font-mono tabular-nums text-theme-primary">
              {h.pending_accounts_count ?? accounts.length}
            </div>
            <div className="mt-1 inline-flex items-center gap-1 text-xs text-accent">
              <span>Manage accounts.txt</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setPage("tokens")}
          className="va-card va-card-interactive p-4 text-left flex flex-col justify-between gap-3"
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-xs font-medium text-theme-secondary">Verified Sessions</span>
            <span className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center">
              <KeyRound className="w-4 h-4" aria-hidden="true" />
            </span>
          </div>
          <div>
            <div className="text-2xl font-bold font-mono tabular-nums text-theme-primary">
              {h.verified_tokens_count ?? tokens.length}
            </div>
            <div className="mt-1 inline-flex items-center gap-1 text-xs text-accent">
              <span>Inspect tokens</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setPage("tokens")}
          className="va-card va-card-interactive p-4 text-left flex flex-col justify-between gap-3"
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-xs font-medium text-theme-secondary">9router Sync</span>
            <span
              className={`w-8 h-8 rounded-lg border flex items-center justify-center ${
                h.ninerouter_db_available
                  ? "bg-teal-500/15 border-teal-500/30 text-teal-400"
                  : "bg-rose-500/15 border-rose-500/30 text-rose-400"
              }`}
            >
              <Database className="w-4 h-4" aria-hidden="true" />
            </span>
          </div>
          <div className="min-w-0 w-full">
            <div className="flex items-center gap-2">
              <span className="text-2xl font-bold font-mono tabular-nums text-theme-primary">
                {h.ninerouter_synced_count ?? 0}
              </span>
              <span
                className={`text-[11px] px-2 py-0.5 rounded-full border ${
                  h.ninerouter_db_available
                    ? "bg-emerald-500/12 text-emerald-400 border-emerald-500/25"
                    : "bg-rose-500/12 text-rose-400 border-rose-500/25"
                }`}
              >
                {h.ninerouter_db_available ? "Connected" : "DB Not Found"}
              </span>
            </div>
            <AppTooltip content={h.ninerouter_db_path || "Not configured"}>
              <div className="mt-1 text-xs text-theme-muted truncate">
                {h.ninerouter_db_path || "Not configured"}
              </div>
            </AppTooltip>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setPage("audit")}
          className="va-card va-card-interactive p-4 text-left flex flex-col justify-between gap-3"
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-xs font-medium text-theme-secondary">Last Run / Chrome</span>
            <span className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center">
              <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
            </span>
          </div>
          <div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold font-mono tabular-nums text-theme-primary">
                {successRate !== null ? `${successRate}%` : "N/A"}
              </span>
              <span className="text-xs font-mono tabular-nums text-theme-secondary">
                {h.active_chrome_processes ?? 0} Chrome proc
              </span>
            </div>
            <div className="mt-1 inline-flex items-center gap-1 text-xs text-accent">
              <span>View audit report</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </div>
          </div>
        </button>
      </div>

      {/* Run Control Deck */}
      <div className="va-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="md"
              disabled={isRunning}
              loading={isRunning}
              loadingText="Run Active..."
              onClick={handleStartRun}
              className="font-semibold"
            >
              <Play className="w-4 h-4" aria-hidden="true" />
              <span>Run All Pending</span>
            </Button>

            <AppTooltip content="Gracefully stop after workers finish their current step">
              <Button
                variant={isRunning ? "amber" : "secondary"}
                size="md"
                disabled={!isRunning}
                onClick={handleStopRun}
              >
                <Square className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Stop After Step</span>
              </Button>
            </AppTooltip>

            <AppTooltip content="Terminate automation Chrome processes and clear profile locks">
              <Button variant="danger" size="md" onClick={handleKillChrome}>
                <PowerOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Kill Chrome</span>
              </Button>
            </AppTooltip>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5 text-theme-secondary">
              <span>Workers</span>
              <InfoHint text="Number of parallel Chrome instances (1 to 10). Each uses ~400-600MB RAM." />
              <input
                type="number"
                min={1}
                max={10}
                disabled={isRunning}
                value={runOptions.concurrency || 1}
                onChange={(e) => {
                  const val = Math.max(1, Math.min(10, Number(e.target.value) || 1));
                  setRunOptions((prev) => ({ ...prev, concurrency: val }));
                }}
                className="va-input w-14 rounded-md px-2 py-1 text-xs font-mono tabular-nums"
              />
            </label>

            <label className="flex items-center gap-1.5 text-theme-secondary">
              <span>Mode</span>
              <InfoHint text="Background runs Chrome off-screen. Tiled Grid arranges windows. Headless increases bot detection risk." />
              <select
                disabled={isRunning}
                value={runOptions.window_mode}
                onChange={(e) => {
                  const mode = e.target.value;
                  setRunOptions((prev) => ({
                    ...prev,
                    window_mode: mode,
                    headless: mode === "headless",
                  }));
                }}
                className="va-input rounded-md px-2 py-1 text-xs"
              >
                <option value="background">Background</option>
                <option value="tiled">Tiled Grid</option>
                <option value="normal">Normal</option>
                <option value="headless">Headless (Risk)</option>
              </select>
            </label>

            <AppTooltip content="Extract OAuth tokens & session cookies after login">
              <label className="flex items-center gap-1.5 cursor-pointer text-theme-secondary select-none">
                <input
                  type="checkbox"
                  disabled={isRunning}
                  checked={Boolean(runOptions.extract_tokens)}
                  onChange={(e) =>
                    setRunOptions((prev) => ({ ...prev, extract_tokens: e.target.checked }))
                  }
                />
                <span>Extract Tokens</span>
              </label>
            </AppTooltip>

            <AppTooltip content="Automatically sync extracted refresh tokens into 9router SQLite">
              <label className="flex items-center gap-1.5 cursor-pointer text-theme-secondary select-none">
                <input
                  type="checkbox"
                  disabled={isRunning}
                  checked={Boolean(runOptions.auto_sync_9router)}
                  onChange={(e) =>
                    setRunOptions((prev) => ({ ...prev, auto_sync_9router: e.target.checked }))
                  }
                />
                <span>9router Sync</span>
              </label>
            </AppTooltip>
          </div>
        </div>

        {/* Health Pills */}
        <div className="flex flex-wrap gap-2 pt-3 border-t border-theme">
          {healthPills.map((p) => {
            const PillIcon = p.icon;
            return (
              <AppTooltip key={p.label} content={p.tip}>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs border ${
                    p.ok
                      ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/25"
                      : "bg-rose-500/10 text-rose-400 border-rose-500/25"
                  }`}
                >
                  <PillIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{p.label}</span>
                </span>
              </AppTooltip>
            );
          })}
        </div>
      </div>

      {/* Live Execution / Last Run Summary */}
      {showExecution && (
        <div className="va-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className={isRunning ? "text-amber-400" : "text-emerald-400"}>
                  {isRunning ? (
                    <Activity className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  )}
                </span>
                <span className="text-sm font-semibold text-theme-primary">
                  {isRunning ? "Live Execution" : "Last Run Summary"}
                </span>
                {run.run_id && (
                  <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-elevated border border-theme text-theme-muted">
                    {run.run_id}
                  </span>
                )}
                {isRunning && (
                  <span className="text-xs font-mono text-accent">
                    ({run.concurrency || 1} worker(s), {run.window_mode || "background"})
                  </span>
                )}
              </div>

              <div className="text-xs text-theme-secondary mt-1">
                {isRunning && workers.length > 0 ? (
                  `${workers.length} active worker slot(s)`
                ) : run.current_account ? (
                  <>
                    Current:{" "}
                    <span className="font-mono text-theme-primary">{run.current_account}</span> (
                    {run.current_step_detail || ""})
                  </>
                ) : (
                  `Finished at ${run.finished_at || ""}`
                )}
              </div>
            </div>

            <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-theme-secondary">
              <span className="px-2 py-1 rounded-md bg-elevated border border-theme">
                {run.completed || 0} / {run.total || 0} accounts ({pct}%)
              </span>
              <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-elevated border border-theme">
                <Clock className="w-3.5 h-3.5 text-theme-muted" aria-hidden="true" />
                <span>{formatDuration(run.elapsed_seconds)}</span>
              </span>
            </div>
          </div>

          {/* GPU-composited scaleX Progress Bar */}
          <div className="w-full h-2 rounded-full bg-elevated overflow-hidden border border-theme">
            <div
              className="h-full w-full bg-indigo-500 origin-left transition-transform duration-300 ease-out"
              style={{ transform: `scaleX(${pct / 100})` }}
            />
          </div>

          {/* Parallel Workers or Single-Worker Step Grid */}
          {isRunning && workers.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
              {workers.map((w) => (
                <div
                  key={w.slot_id}
                  className={`va-elevated p-3.5 space-y-2.5 ${
                    w.needs_attention ? "border-amber-500/70 shadow-md" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 text-accent border border-indigo-500/30 text-[11px] font-mono font-bold">
                        {w.slot_id}
                      </span>
                      <AppTooltip content={w.email}>
                        <span className="font-mono text-xs text-theme-primary truncate">
                          {w.email}
                        </span>
                      </AppTooltip>
                    </div>
                    {w.needs_attention && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 border border-amber-500/40 text-[10px] font-bold va-pulse-soft">
                        <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                        <span>ACTION</span>
                      </span>
                    )}
                  </div>

                  <div className="text-[11px] text-theme-secondary flex items-center justify-between">
                    <span className="font-mono text-accent">{w.step || ""}</span>
                    <span className="text-theme-muted font-mono tabular-nums">
                      {w.started_at || ""}
                    </span>
                  </div>

                  <AppTooltip content={w.step_detail || ""}>
                    <div className="text-[11px] text-theme-muted truncate">
                      {w.step_detail || ""}
                    </div>
                  </AppTooltip>

                  <div className="flex items-center gap-1.5 pt-0.5">
                    <AppTooltip content={`Bring ${w.slot_id} Chrome window to front`}>
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => handleFocusWorker(w.slot_id)}
                        className="text-[11px]"
                      >
                        <Maximize2 className="w-3 h-3" aria-hidden="true" />
                        <span>Focus</span>
                      </Button>
                    </AppTooltip>
                    {w.window_mode === "background" && (
                      <AppTooltip content={`Move ${w.slot_id} Chrome window off-screen`}>
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() => handleHideWorker(w.slot_id)}
                          className="text-[11px]"
                        >
                          <Minimize2 className="w-3 h-3" aria-hidden="true" />
                          <span>Hide</span>
                        </Button>
                      </AppTooltip>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : isRunning ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 pt-1">
              {STEPS.map((st, idx) => {
                const StepIcon = st.icon;
                const isDone = activeStepIdx > idx || run.current_step === "done";
                const isActive = st.id === run.current_step && run.current_step !== "done";
                const cls = isActive
                  ? "border-indigo-500 bg-indigo-500/15 text-accent va-pulse-soft"
                  : isDone
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                  : "border-theme bg-elevated text-theme-muted";
                return (
                  <div
                    key={st.id}
                    className={`px-2.5 py-2 rounded-lg border flex items-center justify-center gap-1.5 text-xs font-medium ${cls}`}
                  >
                    <StepIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{st.label}</span>
                  </div>
                );
              })}
            </div>
          ) : null}

          {/* Results Table */}
          {run.results && run.results.length > 0 && (
            <div className="mt-2 max-h-[360px] overflow-auto scroll-contain rounded-lg border border-theme">
              <table className="w-full text-xs text-left">
                <thead className="va-thead-sticky text-theme-muted">
                  <tr>
                    <th className="px-3 py-2">Account</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Duration</th>
                    <th className="px-3 py-2">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-theme">
                  {run.results.map((r, i) => (
                    <tr key={`${r.email}-${i}`} className="va-tr">
                      <td className="px-3 py-2 font-mono text-theme-primary">{r.email}</td>
                      <td className="px-3 py-2">
                        <StatusBadge status={r.status} />
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums text-theme-secondary">
                        {r.duration_seconds}s
                      </td>
                      <td className="px-3 py-2 text-theme-secondary">{r.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
