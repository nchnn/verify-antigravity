/*
 * File: TokensPage.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Verified Tokens & 9router SQLite Sync with sliding SegmentedControl filters,
 * bulk health check, and blur-swap CopyButton row actions.
 */

import { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cookie,
  Database,
  Download,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api.js";
import { useAppStore } from "../lib/useAppStore.jsx";
import { Button } from "../components/ui/Button.jsx";
import { CopyButton } from "../components/ui/CopyButton.jsx";
import { SegmentedControl } from "../components/ui/SegmentedControl.jsx";
import { AppTooltip } from "../components/ui/Tooltip.jsx";

function HealthBadge({ checkInfo }) {
  if (!checkInfo) return null;
  const st = checkInfo.health_status || (checkInfo.ok ? "healthy" : "error");
  if (st === "healthy") {
    return (
      <AppTooltip content={checkInfo.detail}>
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] bg-emerald-500/12 text-emerald-400 border border-emerald-500/25">
          Healthy
        </span>
      </AppTooltip>
    );
  }
  if (st === "validation_required") {
    return (
      <AppTooltip content={checkInfo.detail}>
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] bg-amber-500/12 text-amber-400 border border-amber-500/25">
          Needs Verify (403)
        </span>
      </AppTooltip>
    );
  }
  if (st === "reauth_required") {
    return (
      <AppTooltip content={checkInfo.detail}>
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] bg-rose-500/12 text-rose-400 border border-rose-500/25">
          Needs Re-login (401)
        </span>
      </AppTooltip>
    );
  }
  return (
    <AppTooltip content={checkInfo.detail}>
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] bg-rose-500/12 text-rose-400 border border-rose-500/25">
        Error
      </span>
    </AppTooltip>
  );
}

export function TokensPage() {
  const {
    tokens,
    ninerouterAvailable,
    tokenChecks,
    setTokenChecks,
    refreshTokens,
    refreshHealth,
  } = useAppStore();

  const [search, setSearch] = useState("");
  const [originFilter, setOriginFilter] = useState("ALL");
  const [healthFilter, setHealthFilter] = useState("ALL");

  const [bulkChecking, setBulkChecking] = useState(false);
  const [queueingFlagged, setQueueingFlagged] = useState(false);
  const [disablingFlagged, setDisablingFlagged] = useState(false);
  const [rowBusy, setRowBusy] = useState({}); // { `${action}:${email}`: boolean }

  const setBusy = (key, val) => setRowBusy((prev) => ({ ...prev, [key]: val }));

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tokens.filter((t) => {
      if (originFilter === "local" && t.origin === "9router_only") return false;
      if (originFilter === "9router_only" && t.origin !== "9router_only") return false;
      if (healthFilter !== "ALL") {
        const checkInfo = tokenChecks[t.email];
        if (!checkInfo || checkInfo.health_status !== healthFilter) return false;
      }
      if (q && !t.email.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [tokens, originFilter, healthFilter, tokenChecks, search]);

  const flaggedEmails = useMemo(() => {
    return tokens
      .filter((t) => {
        const st = tokenChecks[t.email]?.health_status;
        return st === "validation_required" || st === "reauth_required";
      })
      .map((t) => t.email);
  }, [tokens, tokenChecks]);

  const totalCount = tokens.length;
  const localCount = tokens.filter((t) => t.origin !== "9router_only").length;
  const nrOnlyCount = tokens.filter((t) => t.origin === "9router_only").length;
  const hasChecks = Object.keys(tokenChecks).length > 0;
  const healthyCount = tokens.filter(
    (t) => tokenChecks[t.email]?.health_status === "healthy"
  ).length;
  const verifyCount = tokens.filter(
    (t) => tokenChecks[t.email]?.health_status === "validation_required"
  ).length;
  const reauthCount = tokens.filter(
    (t) => tokenChecks[t.email]?.health_status === "reauth_required"
  ).length;

  const handleBulkHealthCheck = async () => {
    setBulkChecking(true);
    try {
      toast.info("Running full OAuth & Antigravity quota health check...");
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
      const msg = `Checked ${res.total}: ${s.healthy || 0} healthy, ${
        s.validation_required || 0
      } need verify, ${s.reauth_required || 0} need re-login`;
      if (flagged > 0) toast.warning(msg);
      else toast.success(msg);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBulkChecking(false);
    }
  };

  const handleQueueFlagged = async () => {
    if (!flaggedEmails.length) return;
    setQueueingFlagged(true);
    try {
      const res = await api.queueFlaggedTokens(flaggedEmails);
      const addedCount = (res.added || []).length;
      const dupCount = (res.skipped_duplicates || []).length;
      toast.success(`Queued ${addedCount} account(s) (${dupCount} already in queue)`);
      await refreshHealth();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setQueueingFlagged(false);
    }
  };

  const handleDisableFlagged = async () => {
    if (!flaggedEmails.length) return;
    setDisablingFlagged(true);
    try {
      const res = await api.setNineRouterActive(flaggedEmails, false);
      toast.success(`Disabled ${(res.updated || []).length} flagged account(s) in 9router`);
      await refreshTokens();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDisablingFlagged(false);
    }
  };

  const handleValidate = async (email) => {
    const key = `val:${email}`;
    setBusy(key, true);
    try {
      const res = await api.validateToken(email);
      setTokenChecks((prev) => ({
        ...prev,
        [email]: { ok: res.valid, detail: res.detail },
      }));
      if (res.valid) toast.success(`${email}: ${res.detail}`);
      else toast.warning(`${email}: ${res.detail}`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(key, false);
    }
  };

  const handleRefresh = async (email) => {
    const key = `ref:${email}`;
    setBusy(key, true);
    try {
      const res = await api.refreshToken(email);
      setTokenChecks((prev) => ({
        ...prev,
        [email]: { ok: res.ok, detail: res.detail, health_status: res.health_status },
      }));
      if (res.ok) toast.success(`${email}: ${res.detail}`);
      else toast.warning(`${email}: ${res.detail}`);
      await Promise.all([refreshTokens(), refreshHealth()]);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(key, false);
    }
  };

  const handleSync = async (email) => {
    const key = `sync:${email}`;
    setBusy(key, true);
    try {
      await api.syncTokenTo9Router(email);
      toast.success(`Synced ${email} to 9router`);
      await Promise.all([refreshTokens(), refreshHealth()]);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(key, false);
    }
  };

  return (
    <div className="w-full max-w-6xl mx-auto flex-1 min-h-0 flex flex-col gap-5">
      {/* Header */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-theme-primary tracking-tight">
            Verified Tokens & 9router Sync
          </h1>
          <p className="text-xs text-theme-secondary mt-0.5">
            Unified view of verified_tokens.json and 9router SQLite antigravity connections
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {flaggedEmails.length > 0 && (
            <>
              <AppTooltip content="Add all 403/401 flagged accounts to accounts.txt queue">
                <Button
                  variant="amber"
                  size="md"
                  loading={queueingFlagged}
                  loadingText="Queueing..."
                  onClick={handleQueueFlagged}
                  className="text-xs font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="tabular-nums">Queue Flagged ({flaggedEmails.length})</span>
                </Button>
              </AppTooltip>

              <AppTooltip content="Set isActive = 0 in 9router for all 403/401 flagged accounts until re-verified">
                <Button
                  variant="danger"
                  size="md"
                  loading={disablingFlagged}
                  loadingText="Disabling..."
                  onClick={handleDisableFlagged}
                  className="text-xs font-semibold"
                >
                  <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="tabular-nums">
                    Disable Flagged in 9router ({flaggedEmails.length})
                  </span>
                </Button>
              </AppTooltip>
            </>
          )}

          <AppTooltip content="Validate OAuth tokens and check Antigravity 403/401 quota health">
            <Button
              variant="primary"
              size="md"
              loading={bulkChecking}
              loadingText="Checking..."
              onClick={handleBulkHealthCheck}
              className="text-xs font-semibold"
            >
              <Activity className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Bulk Health Check</span>
            </Button>
          </AppTooltip>

          <AppTooltip content="Download verified_tokens.json">
            <a
              href="/api/tokens/export/json"
              className="va-btn va-btn-secondary px-3 py-2 text-xs"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>JSON</span>
            </a>
          </AppTooltip>

          <AppTooltip content="Download verified_tokens.txt">
            <a
              href="/api/tokens/export/txt"
              className="va-btn va-btn-secondary px-3 py-2 text-xs"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>TXT</span>
            </a>
          </AppTooltip>
        </div>
      </div>

      {/* Filters */}
      <div className="shrink-0 va-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-64">
            <Search
              className="w-3.5 h-3.5 text-theme-muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search account email..."
              className="va-input rounded-lg pl-8 pr-3 py-1.5 text-sm w-full"
            />
          </div>

          <SegmentedControl
            layoutId="tokens-origin-filter"
            value={originFilter}
            onChange={setOriginFilter}
            options={[
              { value: "ALL", label: `All (${totalCount})` },
              {
                value: "local",
                label: `Local (${localCount})`,
                title: "Accounts saved in verified_tokens.json",
              },
              {
                value: "9router_only",
                label: `9router Only (${nrOnlyCount})`,
                title: "Accounts present in 9router SQLite only",
              },
            ]}
          />

          {hasChecks && (
            <SegmentedControl
              layoutId="tokens-health-filter"
              value={healthFilter}
              onChange={setHealthFilter}
              options={[
                { value: "ALL", label: "All Health" },
                {
                  value: "healthy",
                  label: `Healthy (${healthyCount})`,
                  activeClassName: "text-emerald-400",
                  activeBgClassName: "bg-emerald-500/15 border-emerald-500/30",
                },
                {
                  value: "validation_required",
                  label: `Needs Verify (${verifyCount})`,
                  activeClassName: "text-amber-400",
                  activeBgClassName: "bg-amber-500/15 border-amber-500/30",
                },
                {
                  value: "reauth_required",
                  label: `Needs Re-login (${reauthCount})`,
                  activeClassName: "text-rose-400",
                  activeBgClassName: "bg-rose-500/15 border-rose-500/30",
                },
              ]}
            />
          )}
        </div>

        <AppTooltip
          content={
            ninerouterAvailable
              ? "9router SQLite database detected and writable"
              : "9router SQLite database not found at configured path"
          }
        >
          <span
            className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border ${
              ninerouterAvailable
                ? "bg-emerald-500/12 text-emerald-400 border-emerald-500/25"
                : "bg-rose-500/12 text-rose-400 border-rose-500/25"
            }`}
          >
            <Database className="w-3.5 h-3.5" aria-hidden="true" />
            <span>9router SQLite: {ninerouterAvailable ? "Connected" : "DB Not Found"}</span>
          </span>
        </AppTooltip>
      </div>

      {/* Table */}
      <div className="va-card flex-1 min-h-[200px] flex flex-col overflow-hidden">
        <div className="flex-1 min-h-0 overflow-auto scroll-contain">
          <table className="w-full text-xs text-left">
            <thead className="va-thead-sticky text-theme-muted">
              <tr>
                <th className="p-3">Email</th>
                <th className="p-3">Source</th>
                <th className="p-3">Access / Refresh</th>
                <th className="p-3">Cookies</th>
                <th className="p-3">9router Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-theme">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center">
                    <div className="inline-flex flex-col items-center gap-2 text-theme-muted">
                      <KeyRound className="w-7 h-7 opacity-50" aria-hidden="true" />
                      <span className="text-xs">
                        {search ? "No tokens match your search." : "No verified tokens found."}
                      </span>
                    </div>
                  </td>
                </tr>
              ) : (
                filtered.map((t) => {
                  const nr = t.ninerouter;
                  const checkInfo = tokenChecks[t.email];

                  return (
                    <tr key={t.email} className="va-tr">
                      <td className="p-3">
                        <div className="font-mono font-medium text-theme-primary">{t.email}</div>
                        <div className="text-[11px] text-theme-muted mt-0.5 font-mono tabular-nums">
                          {t.last_refreshed_at || t.extracted_at || ""}
                        </div>
                      </td>

                      <td className="p-3">
                        {t.origin === "9router_only" ? (
                          <AppTooltip content="Stored in 9router SQLite only (no local cookies)">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono bg-indigo-500/12 text-accent border border-indigo-500/25">
                              <Database className="w-3 h-3" aria-hidden="true" />
                              <span>9router_sqlite</span>
                            </span>
                          </AppTooltip>
                        ) : (
                          <span className="font-mono text-theme-secondary">{t.source}</span>
                        )}
                      </td>

                      <td className="p-3">
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <AppTooltip
                              content={
                                t.has_access_token
                                  ? t.access_token_preview
                                  : "No access token stored"
                              }
                            >
                              <span
                                className={`px-1.5 py-0.5 rounded text-[11px] border ${
                                  t.has_access_token
                                    ? "bg-emerald-500/12 text-emerald-400 border-emerald-500/25"
                                    : "bg-elevated text-theme-muted border-theme"
                                }`}
                              >
                                {t.has_access_token ? "AT Present" : "AT Missing"}
                              </span>
                            </AppTooltip>

                            <AppTooltip
                              content={
                                t.has_refresh_token
                                  ? t.refresh_token_preview
                                  : "No refresh token stored"
                              }
                            >
                              <span
                                className={`px-1.5 py-0.5 rounded text-[11px] border ${
                                  t.has_refresh_token
                                    ? "bg-teal-500/12 text-teal-400 border-teal-500/25"
                                    : "bg-elevated text-theme-muted border-theme"
                                }`}
                              >
                                {t.has_refresh_token ? "RT Present" : "RT Missing"}
                              </span>
                            </AppTooltip>
                          </div>

                          {checkInfo && (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <HealthBadge checkInfo={checkInfo} />
                              <span className="text-[11px] font-mono text-theme-muted truncate max-w-[260px]">
                                {checkInfo.detail}
                              </span>
                            </div>
                          )}
                        </div>
                      </td>

                      <td className="p-3 font-mono tabular-nums text-theme-secondary">
                        {t.origin === "9router_only" ? (
                          <span className="text-theme-muted">-</span>
                        ) : (
                          `${t.cookie_count} cookie(s)`
                        )}
                      </td>

                      <td className="p-3">
                        {nr ? (
                          nr.isActive === false ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] bg-rose-500/12 text-rose-400 border-rose-500/25">
                              <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                              <span>disabled</span>
                            </span>
                          ) : (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] ${
                                nr.status === "active"
                                  ? "bg-emerald-500/12 text-emerald-400 border-emerald-500/25"
                                  : "bg-amber-500/12 text-amber-400 border-amber-500/25"
                              }`}
                            >
                              {nr.status === "active" ? (
                                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                              ) : (
                                <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                              )}
                              <span>{nr.status}</span>
                            </span>
                          )
                        ) : (
                          <span className="text-theme-muted">Not Synced</span>
                        )}
                      </td>

                      <td className="p-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <AppTooltip content="Validate access token">
                            <Button
                              variant="icon"
                              loading={Boolean(rowBusy[`val:${t.email}`])}
                              onClick={() => handleValidate(t.email)}
                              aria-label={`Validate token for ${t.email}`}
                            >
                              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                            </Button>
                          </AppTooltip>

                          <AppTooltip content="Refresh OAuth access token">
                            <Button
                              variant="icon"
                              loading={Boolean(rowBusy[`ref:${t.email}`])}
                              onClick={() => handleRefresh(t.email)}
                              aria-label={`Refresh token for ${t.email}`}
                            >
                              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                            </Button>
                          </AppTooltip>

                          <AppTooltip
                            content={
                              t.has_refresh_token
                                ? nr
                                  ? "Re-sync token to 9router SQLite"
                                  : "Sync refresh token to 9router SQLite"
                                : "Refresh token missing"
                            }
                          >
                            <Button
                              variant={t.has_refresh_token && !nr ? "iconAccent" : "icon"}
                              disabled={!t.has_refresh_token}
                              loading={Boolean(rowBusy[`sync:${t.email}`])}
                              onClick={() => handleSync(t.email)}
                              aria-label={`Sync ${t.email} to 9router`}
                            >
                              <Database className="w-3.5 h-3.5" aria-hidden="true" />
                            </Button>
                          </AppTooltip>

                          <AppTooltip content="Copy access token">
                            <CopyButton
                              disabled={!t.has_access_token}
                              getText={async () => {
                                const res = await api.revealToken(t.email);
                                return res.accessToken || "";
                              }}
                              toastMessage={`Access token copied for ${t.email}`}
                              aria-label={`Copy access token for ${t.email}`}
                            />
                          </AppTooltip>

                          <AppTooltip content="Copy cookie header">
                            <CopyButton
                              icon={Cookie}
                              disabled={!t.has_cookies}
                              getText={async () => {
                                const res = await api.revealToken(t.email);
                                return res.cookie_header || "";
                              }}
                              toastMessage={`Cookie header copied for ${t.email}`}
                              aria-label={`Copy cookie header for ${t.email}`}
                            />
                          </AppTooltip>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
