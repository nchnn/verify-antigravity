/*
 * File: profiles.js
 * Cached Chrome profile manager with DPAPI cookie extraction, search, and bulk delete.
 */

import { api } from "../api.js";
import { state, notify } from "../state.js";
import { refreshProfiles, refreshTokens } from "../actions.js";
import { escapeHtml, formatBytes, openConfirmModal, setButtonLoading, showToast } from "../utils.js";
import { icon } from "../icons.js";

let profileSearch = "";

function getFilteredProfiles() {
  const profiles = state.profiles || [];
  if (!profileSearch) return profiles;
  const q = profileSearch.toLowerCase();
  return profiles.filter((p) => p.name.toLowerCase().includes(q));
}

function buildRowsHtml(filtered) {
  if (filtered.length === 0) {
    return `
      <tr>
        <td colspan="6" class="p-10 text-center">
          <div class="inline-flex flex-col items-center gap-2 text-theme-muted">
            ${icon("profiles", "w-7 h-7 opacity-50")}
            <span class="text-xs">${profileSearch ? "No profiles match your search." : "No cached Chrome profiles found."}</span>
          </div>
        </td>
      </tr>
    `;
  }

  return filtered
    .map(
      (p) => `
        <tr class="tr-hover">
          <td class="p-3">
            <input type="checkbox" class="profile-select-chk" aria-label="Select ${escapeHtml(p.name)}" data-profile-name="${escapeHtml(p.name)}" ${state.selectedProfiles.has(p.name) ? "checked" : ""} />
          </td>
          <td class="p-3 font-mono font-medium text-theme-primary">${escapeHtml(p.name)}</td>
          <td class="p-3 font-mono text-theme-secondary">${escapeHtml(formatBytes(p.size_bytes))}</td>
          <td class="p-3 font-mono text-theme-muted">${escapeHtml(p.last_modified)}</td>
          <td class="p-3">
            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] ${
              p.has_cookies_db && p.has_local_state
                ? "bg-emerald-500/15 text-emerald-500 border-emerald-500/30"
                : "bg-elevated text-theme-muted border-theme"
            }">${icon(p.has_cookies_db && p.has_local_state ? "checkCircle" : "alertTriangle", "w-3 h-3")}${p.has_cookies_db && p.has_local_state ? "Cookies DB Ready" : "Incomplete"}</span>
          </td>
          <td class="p-3 text-right">
            <div class="inline-flex gap-1.5">
              <button type="button" data-dpapi="${escapeHtml(p.name)}" ${!p.has_cookies_db ? "disabled" : ""}
                data-tooltip="${p.has_cookies_db ? "Decrypt Google cookies offline via DPAPI" : "Cookies DB missing"}"
                aria-label="DPAPI Extract for ${escapeHtml(p.name)}"
                class="btn-icon btn-icon-accent">
                ${icon("keyRound", "w-3.5 h-3.5")}
              </button>
              <button type="button" data-clean-profile="${escapeHtml(p.name)}"
                data-tooltip="Clean non-essential caches &amp; components (keeps login cookies)"
                aria-label="Clean caches for ${escapeHtml(p.name)}"
                class="btn-icon">
                ${icon("activity", "w-3.5 h-3.5")}
              </button>
              <button type="button" data-delete-profile="${escapeHtml(p.name)}"
                data-tooltip="Delete cached profile directory"
                aria-label="Delete profile ${escapeHtml(p.name)}"
                class="btn-icon btn-icon-danger">
                ${icon("trash", "w-3.5 h-3.5")}
              </button>
            </div>
          </td>
        </tr>
      `
    )
    .join("");
}

function updateSelectionUi(container) {
  const selectedCount = state.selectedProfiles.size;
  const filtered = getFilteredProfiles();

  const selectAllChk = container.querySelector("#select-all-profiles-chk");
  if (selectAllChk) {
    selectAllChk.checked = filtered.length > 0 && filtered.every((p) => state.selectedProfiles.has(p.name));
  }

  const delBtn = container.querySelector("#delete-selected-profiles-btn");
  if (delBtn) {
    delBtn.disabled = selectedCount === 0;
    delBtn.className = `btn-base px-3 py-1.5 text-xs font-medium ${
      selectedCount > 0 ? "btn-danger-soft" : "btn-secondary opacity-50"
    }`;
    const labelSpan = delBtn.querySelector(".delete-sel-profiles-label");
    if (labelSpan) labelSpan.textContent = `Delete Selected (${selectedCount})`;
  }

  const cleanBtn = container.querySelector("#clean-profile-caches-btn");
  if (cleanBtn) {
    const labelSpan = cleanBtn.querySelector(".clean-caches-label");
    if (labelSpan) {
      labelSpan.textContent = selectedCount > 0 ? `Clean Caches (${selectedCount})` : "Clean All Caches";
    }
  }
}

function bindProfileRowListeners(container) {
  container.querySelectorAll(".profile-select-chk").forEach((chk) => {
    chk.addEventListener("change", (e) => {
      const name = e.target.getAttribute("data-profile-name");
      if (e.target.checked) state.selectedProfiles.add(name);
      else state.selectedProfiles.delete(name);
      updateSelectionUi(container);
    });
  });

  container.querySelectorAll("[data-dpapi]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const name = btn.getAttribute("data-dpapi");
      setButtonLoading(btn, true);
      try {
        const res = await api.extractProfileDpapi(name);
        showToast(res.detail, res.ok ? "ok" : "warn");
        if (res.ok) await refreshTokens();
      } catch (err) {
        showToast(err.message, "error");
      } finally {
        setButtonLoading(btn, false);
      }
    });
  });

  container.querySelectorAll("[data-clean-profile]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const name = btn.getAttribute("data-clean-profile");
      setButtonLoading(btn, true);
      try {
        const res = await api.cleanProfileCaches(name);
        showToast(`Cleaned ${formatBytes(res.freed_bytes || 0)} from ${name}`, "ok");
        await refreshProfiles();
        notify("data");
      } catch (err) {
        showToast(err.message, "error");
        setButtonLoading(btn, false);
      }
    });
  });

  container.querySelectorAll("[data-delete-profile]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const name = btn.getAttribute("data-delete-profile");
      const confirmed = await openConfirmModal({
        title: "Delete Chrome Profile",
        message: `Delete cached profile directory "${name}"? This cannot be undone and clears saved cookies.`,
        confirmLabel: "Delete Profile",
        danger: true,
      });
      if (!confirmed) return;
      try {
        await api.deleteProfile(name);
        state.selectedProfiles.delete(name);
        showToast(`Deleted profile ${name}`, "ok");
        await refreshProfiles();
        notify("data");
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });
}

export function renderProfilesPage(container) {
  const profiles = state.profiles || [];
  const filtered = getFilteredProfiles();
  const totalSize = profiles.reduce((acc, p) => acc + (p.size_bytes || 0), 0);
  const selectedCount = state.selectedProfiles.size;

  container.innerHTML = `
    <div class="max-w-6xl mx-auto space-y-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold text-theme-primary tracking-tight">Chrome Profiles</h1>
          <p class="text-xs text-theme-secondary mt-0.5">
            Inspect cached profiles in chrome_profiles/, run offline DPAPI extraction, or clear stuck profiles
          </p>
        </div>
        <div class="flex items-center gap-2">
          <span class="px-2.5 py-1.5 rounded-lg bg-elevated border border-theme text-xs font-mono text-theme-secondary">
            ${profiles.length} profile(s) / ${escapeHtml(formatBytes(totalSize))}
          </span>
          <button id="refresh-profiles-btn" type="button" class="btn-base btn-secondary px-3.5 py-2 text-xs"
            data-tooltip="Rescan chrome_profiles/ directory">
            ${icon("refresh", "w-3.5 h-3.5")}
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <div class="surface-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div class="relative w-full sm:w-72">
          <span class="absolute left-3 top-1/2 -translate-y-1/2 text-theme-muted pointer-events-none">
            ${icon("search", "w-3.5 h-3.5")}
          </span>
          <input id="profile-search-input" type="text" value="${escapeHtml(profileSearch)}" placeholder="Search profile directory..."
            class="input-theme rounded-lg pl-8 pr-3 py-1.5 text-sm w-full" />
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button id="clean-profile-caches-btn" type="button"
            data-tooltip="Strip non-essential Chrome caches &amp; downloaded components while preserving Google login cookies"
            class="btn-base btn-secondary px-3 py-1.5 text-xs font-medium">
            ${icon("activity", "w-3.5 h-3.5")}
            <span class="clean-caches-label">${selectedCount > 0 ? `Clean Caches (${selectedCount})` : "Clean All Caches"}</span>
          </button>
          <button id="delete-selected-profiles-btn" type="button" ${selectedCount === 0 ? "disabled" : ""}
            data-tooltip="Delete all selected cached Chrome profiles"
            class="btn-base px-3 py-1.5 text-xs font-medium ${
              selectedCount > 0 ? "btn-danger-soft" : "btn-secondary opacity-50"
            }">
            ${icon("trash", "w-3.5 h-3.5")}
            <span class="delete-sel-profiles-label">Delete Selected (${selectedCount})</span>
          </button>
        </div>
      </div>

      <div class="surface-card overflow-hidden">
        <div class="overflow-x-auto">
          <table class="w-full text-xs text-left">
            <thead class="bg-elevated text-theme-muted border-b border-theme">
              <tr>
                <th class="p-3 w-8">
                  <input id="select-all-profiles-chk" type="checkbox" aria-label="Select all visible profiles" ${filtered.length > 0 && filtered.every((p) => state.selectedProfiles.has(p.name)) ? "checked" : ""} />
                </th>
                <th class="p-3">Profile Directory</th>
                <th class="p-3">Size</th>
                <th class="p-3">Last Modified</th>
                <th class="p-3">DPAPI / Cookies DB</th>
                <th class="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody id="profiles-table-body" class="divide-theme">
              ${buildRowsHtml(filtered)}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  const refreshBtn = container.querySelector("#refresh-profiles-btn");
  refreshBtn?.addEventListener("click", async () => {
    setButtonLoading(refreshBtn, true, "Scanning...");
    await refreshProfiles();
    notify("data");
  });

  const searchInput = container.querySelector("#profile-search-input");
  searchInput?.addEventListener("input", (e) => {
    profileSearch = e.target.value;
    const tbody = container.querySelector("#profiles-table-body");
    if (tbody) {
      tbody.innerHTML = buildRowsHtml(getFilteredProfiles());
      bindProfileRowListeners(container);
      updateSelectionUi(container);
    }
  });

  container.querySelector("#select-all-profiles-chk")?.addEventListener("change", (e) => {
    const visible = getFilteredProfiles();
    if (e.target.checked) {
      visible.forEach((p) => state.selectedProfiles.add(p.name));
    } else {
      visible.forEach((p) => state.selectedProfiles.delete(p.name));
    }
    container.querySelectorAll(".profile-select-chk").forEach((chk) => {
      chk.checked = e.target.checked;
    });
    updateSelectionUi(container);
  });

  container.querySelector("#clean-profile-caches-btn")?.addEventListener("click", async () => {
    const names = [...state.selectedProfiles];
    const cleanBtn = container.querySelector("#clean-profile-caches-btn");
    setButtonLoading(cleanBtn, true, "Cleaning...");
    try {
      const res = await api.cleanAllProfileCaches(names.length > 0 ? names : null);
      showToast(
        `Cleaned ${formatBytes(res.total_freed_bytes || 0)} across ${res.count || 0} profile(s)`,
        "ok"
      );
      await refreshProfiles();
      notify("data");
    } catch (err) {
      showToast(err.message, "error");
      setButtonLoading(cleanBtn, false);
    }
  });

  container.querySelector("#delete-selected-profiles-btn")?.addEventListener("click", async () => {
    const names = [...state.selectedProfiles];
    if (names.length === 0) return;

    const selectedBytes = profiles
      .filter((p) => state.selectedProfiles.has(p.name))
      .reduce((acc, p) => acc + (p.size_bytes || 0), 0);

    const confirmed = await openConfirmModal({
      title: "Delete Selected Profiles",
      message: `Delete ${names.length} selected profile(s) (${formatBytes(selectedBytes)})? This cannot be undone and clears saved cookies.`,
      confirmLabel: "Delete Profiles",
      danger: true,
    });
    if (!confirmed) return;

    const delBtn = container.querySelector("#delete-selected-profiles-btn");
    setButtonLoading(delBtn, true, "Deleting...");
    try {
      const res = await api.bulkDeleteProfiles(names);
      const deleted = res.deleted || [];
      const notFound = res.not_found || [];
      const failed = res.failed || [];

      deleted.forEach((n) => state.selectedProfiles.delete(n));
      notFound.forEach((n) => state.selectedProfiles.delete(n));

      if (failed.length > 0) {
        const firstErr = failed[0]?.detail ? ` (${failed[0].detail})` : "";
        showToast(`Deleted ${deleted.length}, failed ${failed.length}${firstErr}`, "warn", 5000);
      } else {
        showToast(`Deleted ${deleted.length} profile(s)`, "ok");
      }

      await refreshProfiles();
      notify("data");
    } catch (err) {
      showToast(err.message, "error");
      setButtonLoading(delBtn, false);
    }
  });

  bindProfileRowListeners(container);
}
