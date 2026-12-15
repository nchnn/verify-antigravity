/*
 * File: ProfilesPage.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Cached Chrome profile manager with offline DPAPI extraction, cache cleanup, and bulk delete.
 */

import { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  FolderCog,
  KeyRound,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api.js";
import { useAppStore } from "../lib/useAppStore.jsx";
import { formatBytes } from "../lib/utils.js";
import { Button } from "../components/ui/Button.jsx";
import { AppTooltip } from "../components/ui/Tooltip.jsx";

export function ProfilesPage() {
  const {
    profiles,
    selectedProfiles,
    setSelectedProfiles,
    refreshProfiles,
    refreshTokens,
    openConfirm,
  } = useAppStore();

  const [search, setSearch] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [cleaningAll, setCleaningAll] = useState(false);
  const [deletingBulk, setDeletingBulk] = useState(false);
  const [rowBusy, setRowBusy] = useState({});

  const setBusy = (key, val) => setRowBusy((prev) => ({ ...prev, [key]: val }));

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return profiles;
    return profiles.filter((p) => p.name.toLowerCase().includes(q));
  }, [profiles, search]);

  const totalSize = useMemo(
    () => profiles.reduce((acc, p) => acc + (p.size_bytes || 0), 0),
    [profiles]
  );

  const selectedCount = selectedProfiles.size;
  const allVisibleSelected =
    filtered.length > 0 && filtered.every((p) => selectedProfiles.has(p.name));

  const toggleSelectAll = (checked) => {
    setSelectedProfiles((prev) => {
      const next = new Set(prev);
      filtered.forEach((p) => {
        if (checked) next.add(p.name);
        else next.delete(p.name);
      });
      return next;
    });
  };

  const toggleRow = (name, checked) => {
    setSelectedProfiles((prev) => {
      const next = new Set(prev);
      if (checked) next.add(name);
      else next.delete(name);
      return next;
    });
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshProfiles();
    } finally {
      setRefreshing(false);
    }
  };

  const handleDpapi = async (name) => {
    const key = `dpapi:${name}`;
    setBusy(key, true);
    try {
      const res = await api.extractProfileDpapi(name);
      if (res.ok) {
        toast.success(res.detail);
        await refreshTokens();
      } else {
        toast.warning(res.detail);
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(key, false);
    }
  };

  const handleCleanOne = async (name) => {
    const key = `clean:${name}`;
    setBusy(key, true);
    try {
      const res = await api.cleanProfileCaches(name);
      toast.success(`Cleaned ${formatBytes(res.freed_bytes || 0)} from ${name}`);
      await refreshProfiles();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(key, false);
    }
  };

  const handleCleanAll = async () => {
    const names = [...selectedProfiles];
    setCleaningAll(true);
    try {
      const res = await api.cleanAllProfileCaches(names.length > 0 ? names : null);
      toast.success(
        `Cleaned ${formatBytes(res.total_freed_bytes || 0)} across ${res.count || 0} profile(s)`
      );
      await refreshProfiles();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCleaningAll(false);
    }
  };

  const handleDeleteOne = async (name) => {
    const confirmed = await openConfirm({
      title: "Delete Chrome Profile",
      message: `Delete cached profile directory "${name}"? This cannot be undone and clears saved cookies.`,
      confirmLabel: "Delete Profile",
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.deleteProfile(name);
      setSelectedProfiles((prev) => {
        const next = new Set(prev);
        next.delete(name);
        return next;
      });
      toast.success(`Deleted profile ${name}`);
      await refreshProfiles();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleDeleteSelected = async () => {
    const names = [...selectedProfiles];
    if (!names.length) return;

    const selectedBytes = profiles
      .filter((p) => selectedProfiles.has(p.name))
      .reduce((acc, p) => acc + (p.size_bytes || 0), 0);

    const confirmed = await openConfirm({
      title: "Delete Selected Profiles",
      message: `Delete ${names.length} selected profile(s) (${formatBytes(
        selectedBytes
      )})? This cannot be undone and clears saved cookies.`,
      confirmLabel: "Delete Profiles",
      danger: true,
    });
    if (!confirmed) return;

    setDeletingBulk(true);
    try {
      const res = await api.bulkDeleteProfiles(names);
      const deleted = res.deleted || [];
      const notFound = res.not_found || [];
      const failed = res.failed || [];

      setSelectedProfiles((prev) => {
        const next = new Set(prev);
        deleted.forEach((n) => next.delete(n));
        notFound.forEach((n) => next.delete(n));
        return next;
      });

      if (failed.length > 0) {
        const firstErr = failed[0]?.detail ? ` (${failed[0].detail})` : "";
        toast.warning(`Deleted ${deleted.length}, failed ${failed.length}${firstErr}`, {
          duration: 5000,
        });
      } else {
        toast.success(`Deleted ${deleted.length} profile(s)`);
      }
      await refreshProfiles();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeletingBulk(false);
    }
  };

  return (
    <div className="w-full max-w-6xl mx-auto flex-1 min-h-0 flex flex-col gap-5">
      {/* Header */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-theme-primary tracking-tight">Chrome Profiles</h1>
          <p className="text-xs text-theme-secondary mt-0.5">
            Inspect cached profiles in chrome_profiles/, run offline DPAPI extraction, or clear stuck profiles
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-2.5 py-1.5 rounded-lg bg-elevated border border-theme text-xs font-mono tabular-nums text-theme-secondary">
            {profiles.length} profile(s) / {formatBytes(totalSize)}
          </span>
          <AppTooltip content="Rescan chrome_profiles/ directory">
            <Button
              variant="secondary"
              size="md"
              loading={refreshing}
              loadingText="Scanning..."
              onClick={handleRefresh}
              className="text-xs"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Refresh</span>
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
            placeholder="Search profile directory..."
            className="va-input rounded-lg pl-8 pr-3 py-1.5 text-sm w-full"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <AppTooltip content="Strip non-essential Chrome caches & downloaded components while preserving Google login cookies">
            <Button
              variant="secondary"
              size="sm"
              loading={cleaningAll}
              loadingText="Cleaning..."
              onClick={handleCleanAll}
            >
              <Activity className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="tabular-nums">
                {selectedCount > 0 ? `Clean Caches (${selectedCount})` : "Clean All Caches"}
              </span>
            </Button>
          </AppTooltip>

          <AppTooltip content="Delete all selected cached Chrome profiles">
            <Button
              variant={selectedCount > 0 ? "danger" : "secondary"}
              size="sm"
              disabled={selectedCount === 0}
              loading={deletingBulk}
              loadingText="Deleting..."
              onClick={handleDeleteSelected}
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="tabular-nums">Delete Selected ({selectedCount})</span>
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
                    aria-label="Select all visible profiles"
                    checked={allVisibleSelected}
                    onChange={(e) => toggleSelectAll(e.target.checked)}
                  />
                </th>
                <th className="p-3">Profile Directory</th>
                <th className="p-3">Size</th>
                <th className="p-3">Last Modified</th>
                <th className="p-3">DPAPI / Cookies DB</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-theme">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center">
                    <div className="inline-flex flex-col items-center gap-2 text-theme-muted">
                      <FolderCog className="w-7 h-7 opacity-50" aria-hidden="true" />
                      <span className="text-xs">
                        {search
                          ? "No profiles match your search."
                          : "No cached Chrome profiles found."}
                      </span>
                    </div>
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr key={p.name} className="va-tr">
                    <td className="p-3">
                      <input
                        type="checkbox"
                        aria-label={`Select ${p.name}`}
                        checked={selectedProfiles.has(p.name)}
                        onChange={(e) => toggleRow(p.name, e.target.checked)}
                      />
                    </td>
                    <td className="p-3 font-mono font-medium text-theme-primary">{p.name}</td>
                    <td className="p-3 font-mono tabular-nums text-theme-secondary">
                      {formatBytes(p.size_bytes)}
                    </td>
                    <td className="p-3 font-mono tabular-nums text-theme-muted">
                      {p.last_modified}
                    </td>
                    <td className="p-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] ${
                          p.has_cookies_db && p.has_local_state
                            ? "bg-emerald-500/12 text-emerald-400 border-emerald-500/25"
                            : "bg-elevated text-theme-muted border-theme"
                        }`}
                      >
                        {p.has_cookies_db && p.has_local_state ? (
                          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                        ) : (
                          <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                        )}
                        <span>
                          {p.has_cookies_db && p.has_local_state
                            ? "Cookies DB Ready"
                            : "Incomplete"}
                        </span>
                      </span>
                    </td>
                    <td className="p-3 text-right">
                      <div className="inline-flex gap-1.5">
                        <AppTooltip
                          content={
                            p.has_cookies_db
                              ? "Decrypt Google cookies offline via DPAPI"
                              : "Cookies DB missing"
                          }
                        >
                          <Button
                            variant="iconAccent"
                            disabled={!p.has_cookies_db}
                            loading={Boolean(rowBusy[`dpapi:${p.name}`])}
                            onClick={() => handleDpapi(p.name)}
                            aria-label={`DPAPI Extract for ${p.name}`}
                          >
                            <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                          </Button>
                        </AppTooltip>

                        <AppTooltip content="Clean non-essential caches & components (keeps login cookies)">
                          <Button
                            variant="icon"
                            loading={Boolean(rowBusy[`clean:${p.name}`])}
                            onClick={() => handleCleanOne(p.name)}
                            aria-label={`Clean caches for ${p.name}`}
                          >
                            <Activity className="w-3.5 h-3.5" aria-hidden="true" />
                          </Button>
                        </AppTooltip>

                        <AppTooltip content="Delete cached profile directory">
                          <Button
                            variant="iconDanger"
                            onClick={() => handleDeleteOne(p.name)}
                            aria-label={`Delete profile ${p.name}`}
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
