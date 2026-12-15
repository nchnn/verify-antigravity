/*
 * File: QueuePage.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Account Queue management with live search, multi-select batch verify/delete, and row actions.
 */

import { useMemo, useState } from "react";
import {
  CheckCircle2,
  KeyRound,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api.js";
import { useAppStore } from "../lib/useAppStore.jsx";
import { Button } from "../components/ui/Button.jsx";
import { AppTooltip } from "../components/ui/Tooltip.jsx";

export function QueuePage() {
  const {
    accounts,
    selectedAccounts,
    setSelectedAccounts,
    runStatus,
    setRunStatus,
    runOptions,
    setConsoleOpen,
    setPage,
    refreshAccounts,
    refreshHealth,
    openAddAccountModal,
    openEditAccountModal,
    openConfirm,
  } = useAppStore();

  const [search, setSearch] = useState("");
  const isRunning = runStatus.state !== "idle";

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter(
      (a) =>
        a.email.toLowerCase().includes(q) || (a.proxy || "").toLowerCase().includes(q)
    );
  }, [accounts, search]);

  const selectedCount = selectedAccounts.size;
  const allVisibleSelected =
    filtered.length > 0 && filtered.every((a) => selectedAccounts.has(a.email));

  const toggleSelectAll = (checked) => {
    setSelectedAccounts((prev) => {
      const next = new Set(prev);
      filtered.forEach((a) => {
        if (checked) next.add(a.email);
        else next.delete(a.email);
      });
      return next;
    });
  };

  const toggleRow = (email, checked) => {
    setSelectedAccounts((prev) => {
      const next = new Set(prev);
      if (checked) next.add(email);
      else next.delete(email);
      return next;
    });
  };

  const handleVerifyOne = async (email) => {
    try {
      setConsoleOpen(true);
      const snap = await api.startRun({
        emails: [email],
        headless: runOptions.window_mode === "headless",
        window_mode: runOptions.window_mode,
        concurrency: 1,
        keep_awake: runOptions.keep_awake,
        auto_focus_on_challenge: runOptions.auto_focus_on_challenge,
        extract_tokens: runOptions.extract_tokens,
        auto_sync_9router: runOptions.auto_sync_9router,
      });
      setRunStatus(snap);
      toast.success(`Started verification for ${email}`);
      setPage("dashboard");
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleVerifySelected = async () => {
    const emails = [...selectedAccounts];
    if (!emails.length) return;
    try {
      setConsoleOpen(true);
      const snap = await api.startRun({
        emails,
        headless: runOptions.window_mode === "headless",
        window_mode: runOptions.window_mode,
        concurrency: runOptions.concurrency,
        keep_awake: runOptions.keep_awake,
        auto_focus_on_challenge: runOptions.auto_focus_on_challenge,
        extract_tokens: runOptions.extract_tokens,
        auto_sync_9router: runOptions.auto_sync_9router,
      });
      setRunStatus(snap);
      toast.success(`Started run for ${emails.length} account(s)`);
      setPage("dashboard");
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleDeleteOne = async (email) => {
    try {
      await api.deleteAccount(email);
      toast.success(`Deleted ${email}`);
      await Promise.all([refreshAccounts(), refreshHealth()]);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleDeleteSelected = async () => {
    const emails = [...selectedAccounts];
    if (!emails.length) return;
    if (emails.length > 1) {
      const ok = await openConfirm({
        title: "Delete Selected Accounts",
        message: `Remove ${emails.length} selected account(s) from accounts.txt?`,
        confirmLabel: "Delete Accounts",
        danger: true,
      });
      if (!ok) return;
    }
    try {
      const res = await api.bulkDeleteAccounts(emails);
      setSelectedAccounts(new Set());
      toast.success(`Removed ${res.removed.length} account(s)`);
      await Promise.all([refreshAccounts(), refreshHealth()]);
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <div className="w-full max-w-6xl mx-auto flex-1 min-h-0 flex flex-col gap-5">
      {/* Header */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-theme-primary tracking-tight">Account Queue</h1>
          <p className="text-xs text-theme-secondary mt-0.5">
            Manage pending accounts in accounts.txt. Bare usernames auto-complete to @gmail.com
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AppTooltip content="Add a single Google account">
            <Button
              variant="primary"
              size="md"
              onClick={() => openAddAccountModal("single")}
              className="text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Account</span>
            </Button>
          </AppTooltip>
          <AppTooltip content="Import multiple lines (user, user:pass, user:pass:proxy)">
            <Button
              variant="secondary"
              size="md"
              onClick={() => openAddAccountModal("bulk")}
              className="text-xs"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Bulk Paste</span>
            </Button>
          </AppTooltip>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="shrink-0 va-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-72">
          <Search
            className="w-3.5 h-3.5 text-theme-muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search email or proxy..."
            className="va-input rounded-lg pl-8 pr-3 py-1.5 text-sm w-full"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <AppTooltip content="Run verification only for selected accounts">
            <Button
              variant={selectedCount > 0 && !isRunning ? "success" : "secondary"}
              size="sm"
              disabled={selectedCount === 0 || isRunning}
              onClick={handleVerifySelected}
              className="font-semibold"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="tabular-nums">Verify Selected ({selectedCount})</span>
            </Button>
          </AppTooltip>

          <AppTooltip content="Remove all selected accounts from queue">
            <Button
              variant={selectedCount > 0 ? "danger" : "secondary"}
              size="sm"
              disabled={selectedCount === 0}
              onClick={handleDeleteSelected}
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Delete Selected</span>
            </Button>
          </AppTooltip>
        </div>
      </div>

      {/* Table */}
      <div className="va-card flex-1 min-h-[200px] flex flex-col overflow-hidden">
        <div className="flex-1 min-h-0 overflow-auto scroll-contain">
          <table className="w-full text-xs text-left">
            <thead className="va-thead-sticky text-theme-muted">
              <tr>
                <th className="p-3 w-8">
                  <input
                    type="checkbox"
                    aria-label="Select all visible accounts"
                    checked={allVisibleSelected}
                    onChange={(e) => toggleSelectAll(e.target.checked)}
                  />
                </th>
                <th className="p-3">Email</th>
                <th className="p-3">Password</th>
                <th className="p-3">Proxy</th>
                <th className="p-3">Cache Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-theme">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center">
                    <div className="inline-flex flex-col items-center gap-2 text-theme-muted">
                      <Users className="w-7 h-7 opacity-50" aria-hidden="true" />
                      <span className="text-xs">
                        {search ? "No accounts match your search." : "No accounts in queue."}
                      </span>
                    </div>
                  </td>
                </tr>
              ) : (
                filtered.map((acc) => (
                  <tr key={acc.email} className="va-tr">
                    <td className="p-3">
                      <input
                        type="checkbox"
                        aria-label={`Select ${acc.email}`}
                        checked={selectedAccounts.has(acc.email)}
                        onChange={(e) => toggleRow(acc.email, e.target.checked)}
                      />
                    </td>
                    <td className="p-3 font-mono text-theme-primary font-medium">{acc.email}</td>
                    <td className="p-3">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-medium border ${
                            acc.is_fallback_password
                              ? "bg-zinc-500/15 text-theme-secondary border-theme"
                              : "bg-indigo-500/15 text-accent border-indigo-500/30"
                          }`}
                        >
                          {acc.is_fallback_password ? "DEFAULT" : "CUSTOM"}
                        </span>
                        <span className="font-mono text-theme-muted">{acc.masked_password}</span>
                      </div>
                    </td>
                    <td className="p-3 font-mono text-theme-secondary">
                      {acc.proxy ? (
                        acc.proxy
                      ) : (
                        <span className="text-theme-muted">Direct</span>
                      )}
                    </td>
                    <td className="p-3">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] border ${
                            acc.has_profile
                              ? "bg-emerald-500/12 text-emerald-400 border-emerald-500/25"
                              : "bg-elevated text-theme-muted border-theme"
                          }`}
                        >
                          {acc.has_profile ? (
                            <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                          ) : (
                            <Plus className="w-3 h-3" aria-hidden="true" />
                          )}
                          <span>{acc.has_profile ? "Cached" : "New"}</span>
                        </span>
                        {acc.has_token && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] bg-teal-500/12 text-teal-400 border border-teal-500/25">
                            <KeyRound className="w-3 h-3" aria-hidden="true" />
                            <span>Token</span>
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <AppTooltip content={`Verify ${acc.email} now`}>
                          <Button
                            variant="iconAccent"
                            disabled={isRunning}
                            onClick={() => handleVerifyOne(acc.email)}
                            aria-label={`Verify ${acc.email}`}
                          >
                            <Play className="w-3.5 h-3.5" aria-hidden="true" />
                          </Button>
                        </AppTooltip>
                        <AppTooltip content="Edit credentials & proxy">
                          <Button
                            variant="icon"
                            onClick={() => openEditAccountModal(acc)}
                            aria-label={`Edit ${acc.email}`}
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          </Button>
                        </AppTooltip>
                        <AppTooltip content="Remove from queue">
                          <Button
                            variant="iconDanger"
                            onClick={() => handleDeleteOne(acc.email)}
                            aria-label={`Delete ${acc.email}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </Button>
                        </AppTooltip>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
