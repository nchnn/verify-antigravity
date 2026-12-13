/*
 * File: queue.js
 * Account Queue management with in-place search filtering and icon-tooltip row actions.
 */

import { api } from "../api.js";
import { state, notify, setPage } from "../state.js";
import { refreshAccounts, refreshHealth } from "../actions.js";
import { openAddAccountModal, openEditAccountModal } from "../components/addAccountModal.js";
import { escapeHtml, openConfirmModal, showToast } from "../utils.js";
import { icon } from "../icons.js";

let queueSearch = "";

function getFilteredAccounts() {
  return state.accounts.filter((a) => {
    if (!queueSearch) return true;
    const q = queueSearch.toLowerCase();
    return a.email.toLowerCase().includes(q) || (a.proxy || "").toLowerCase().includes(q);
  });
}

function buildRowsHtml(filtered, isRunning) {
  if (filtered.length === 0) {
    return `
      <tr>
        <td colspan="6" class="p-10 text-center">
          <div class="inline-flex flex-col items-center gap-2 text-theme-muted">
            ${icon("queue", "w-7 h-7 opacity-50")}
            <span class="text-xs">${queueSearch ? "No accounts match your search." : "No accounts in queue."}</span>
          </div>
        </td>
      </tr>
    `;
  }

  return filtered
    .map(
      (acc) => `
      <tr class="tr-hover">
        <td class="p-3">
          <input type="checkbox" class="row-select-chk" aria-label="Select ${escapeHtml(acc.email)}" data-email="${escapeHtml(acc.email)}" ${state.selectedAccounts.has(acc.email) ? "checked" : ""} />
        </td>
        <td class="p-3 font-mono text-theme-primary font-medium">${escapeHtml(acc.email)}</td>
        <td class="p-3">
          <div class="flex items-center gap-2">
            <span class="px-2 py-0.5 rounded text-[11px] font-medium border ${
              acc.is_fallback_password
                ? "bg-slate-500/15 text-theme-secondary border-theme"
                : "bg-indigo-500/15 text-accent border-indigo-500/30"
            }">${acc.is_fallback_password ? "DEFAULT" : "CUSTOM"}</span>
            <span class="font-mono text-theme-muted">${escapeHtml(acc.masked_password)}</span>
          </div>
        </td>
        <td class="p-3 font-mono text-theme-secondary">${acc.proxy ? escapeHtml(acc.proxy) : "<span class='text-theme-muted'>Direct</span>"}</td>
        <td class="p-3">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] border ${
              acc.has_profile
                ? "bg-emerald-500/15 text-emerald-500 border-emerald-500/30"
                : "bg-elevated text-theme-muted border-theme"
            }">${icon(acc.has_profile ? "checkCircle" : "plus", "w-3 h-3")}${acc.has_profile ? "Cached" : "New"}</span>
            ${
              acc.has_token
                ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] bg-teal-500/15 text-teal-500 border border-teal-500/30">${icon("keyRound", "w-3 h-3")}Token</span>`
                : ""
            }
          </div>
        </td>
        <td class="p-3 text-right">
          <div class="inline-flex items-center justify-end gap-1.5">
            <button type="button" data-verify-one="${escapeHtml(acc.email)}" ${isRunning ? "disabled" : ""}
              data-tooltip="Verify ${escapeHtml(acc.email)} now"
              aria-label="Verify ${escapeHtml(acc.email)}"
              class="btn-icon btn-icon-accent">
              ${icon("play", "w-3.5 h-3.5")}
            </button>
            <button type="button" data-edit-one="${escapeHtml(acc.email)}"
              data-tooltip="Edit credentials & proxy"
              aria-label="Edit ${escapeHtml(acc.email)}"
              class="btn-icon">
              ${icon("edit", "w-3.5 h-3.5")}
            </button>
            <button type="button" data-delete-one="${escapeHtml(acc.email)}"
              data-tooltip="Remove from queue"
              aria-label="Delete ${escapeHtml(acc.email)}"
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
  const isRunning = state.runStatus.state !== "idle";
  const selectedCount = state.selectedAccounts.size;
  const filtered = getFilteredAccounts();

  const selectAllChk = container.querySelector("#select-all-chk");
  if (selectAllChk) {
    selectAllChk.checked = filtered.length > 0 && filtered.every((a) => state.selectedAccounts.has(a.email));
  }

  const verifyBtn = container.querySelector("#verify-selected-btn");
  if (verifyBtn) {
    verifyBtn.disabled = selectedCount === 0 || isRunning;
    verifyBtn.className = `btn-base px-3 py-1.5 text-xs font-semibold ${
      selectedCount > 0 && !isRunning
        ? "bg-emerald-600 hover:bg-emerald-500 text-white border border-transparent"
        : "btn-secondary opacity-50"
    }`;
    const labelSpan = verifyBtn.querySelector(".verify-sel-label");
    if (labelSpan) labelSpan.textContent = `Verify Selected (${selectedCount})`;
  }

  const delBtn = container.querySelector("#delete-selected-btn");
  if (delBtn) {
    delBtn.disabled = selectedCount === 0;
    delBtn.className = `btn-base px-3 py-1.5 text-xs font-medium ${
      selectedCount > 0 ? "btn-danger-soft" : "btn-secondary opacity-50"
    }`;
  }
}

function bindTableRowListeners(container) {
  container.querySelectorAll(".row-select-chk").forEach((chk) => {
    chk.addEventListener("change", (e) => {
      const email = e.target.getAttribute("data-email");
      if (e.target.checked) state.selectedAccounts.add(email);
      else state.selectedAccounts.delete(email);
      updateSelectionUi(container);
    });
  });

  container.querySelectorAll("[data-verify-one]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const email = btn.getAttribute("data-verify-one");
      try {
        state.consoleOpen = true;
        state.runStatus = await api.startRun({
          emails: [email],
          headless: state.runOptions.window_mode === "headless",
          window_mode: state.runOptions.window_mode,
          concurrency: 1,
          keep_awake: state.runOptions.keep_awake,
          auto_focus_on_challenge: state.runOptions.auto_focus_on_challenge,
          extract_tokens: state.runOptions.extract_tokens,
          auto_sync_9router: state.runOptions.auto_sync_9router,
        });
        showToast(`Started verification for ${email}`, "ok");
        setPage("dashboard");
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  container.querySelectorAll("[data-edit-one]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const email = btn.getAttribute("data-edit-one");
      const acc = state.accounts.find((a) => a.email === email);
      if (acc) openEditAccountModal(acc);
    });
  });

  container.querySelectorAll("[data-delete-one]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const email = btn.getAttribute("data-delete-one");
      try {
        await api.deleteAccount(email);
        showToast(`Deleted ${email}`, "ok");
        await Promise.all([refreshAccounts(), refreshHealth()]);
        notify("data");
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });
}

export function renderQueuePage(container) {
  const isRunning = state.runStatus.state !== "idle";
  const filtered = getFilteredAccounts();
  const selectedCount = state.selectedAccounts.size;

  container.innerHTML = `
    <div class="max-w-6xl mx-auto space-y-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold text-theme-primary tracking-tight">Account Queue</h1>
          <p class="text-xs text-theme-secondary mt-0.5">Manage pending accounts in accounts.txt. Bare usernames auto-complete to @gmail.com</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button id="open-single-add-btn" type="button" class="btn-base btn-primary px-3.5 py-2 text-xs font-semibold"
            data-tooltip="Add a single Google account">
            ${icon("plus", "w-3.5 h-3.5")}
            <span>Add Account</span>
          </button>
          <button id="open-bulk-add-btn" type="button" class="btn-base btn-secondary px-3.5 py-2 text-xs"
            data-tooltip="Import multiple lines (user, user:pass, user:pass:proxy)">
            ${icon("upload", "w-3.5 h-3.5")}
            <span>Bulk Paste</span>
          </button>
        </div>
      </div>

      <div class="surface-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div class="relative w-full sm:w-72">
          <span class="absolute left-3 top-1/2 -translate-y-1/2 text-theme-muted pointer-events-none">
            ${icon("search", "w-3.5 h-3.5")}
          </span>
          <input id="queue-search-input" type="text" value="${escapeHtml(queueSearch)}" placeholder="Search email or proxy..."
            class="input-theme rounded-lg pl-8 pr-3 py-1.5 text-sm w-full" />
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button id="verify-selected-btn" type="button" ${selectedCount === 0 || isRunning ? "disabled" : ""}
            data-tooltip="Run verification only for selected accounts"
            class="btn-base px-3 py-1.5 text-xs font-semibold ${
              selectedCount > 0 && !isRunning
                ? "bg-emerald-600 hover:bg-emerald-500 text-white border border-transparent"
                : "btn-secondary opacity-50"
            }">
            ${icon("play", "w-3.5 h-3.5")}
            <span class="verify-sel-label">Verify Selected (${selectedCount})</span>
          </button>
          <button id="delete-selected-btn" type="button" ${selectedCount === 0 ? "disabled" : ""}
            data-tooltip="Remove all selected accounts from queue"
            class="btn-base px-3 py-1.5 text-xs font-medium ${
              selectedCount > 0 ? "btn-danger-soft" : "btn-secondary opacity-50"
            }">
            ${icon("trash", "w-3.5 h-3.5")}
            <span>Delete Selected</span>
          </button>
        </div>
      </div>

      <div class="surface-card overflow-hidden">
        <div class="overflow-x-auto">
          <table class="w-full text-xs text-left">
            <thead class="bg-elevated text-theme-muted border-b border-theme">
              <tr>
                <th class="p-3 w-8">
                  <input id="select-all-chk" type="checkbox" aria-label="Select all visible accounts" ${filtered.length > 0 && filtered.every((a) => state.selectedAccounts.has(a.email)) ? "checked" : ""} />
                </th>
                <th class="p-3">Email</th>
                <th class="p-3">Password</th>
                <th class="p-3">Proxy</th>
                <th class="p-3">Cache Status</th>
                <th class="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody id="queue-table-body" class="divide-theme">
              ${buildRowsHtml(filtered, isRunning)}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  container.querySelector("#open-single-add-btn")?.addEventListener("click", () => openAddAccountModal("single"));
  container.querySelector("#open-bulk-add-btn")?.addEventListener("click", () => openAddAccountModal("bulk"));

  const searchInput = container.querySelector("#queue-search-input");
  searchInput?.addEventListener("input", (e) => {
    queueSearch = e.target.value;
    const tbody = container.querySelector("#queue-table-body");
    if (tbody) {
      tbody.innerHTML = buildRowsHtml(getFilteredAccounts(), state.runStatus.state !== "idle");
      bindTableRowListeners(container);
      updateSelectionUi(container);
    }
  });

  container.querySelector("#select-all-chk")?.addEventListener("change", (e) => {
    const visible = getFilteredAccounts();
    if (e.target.checked) {
      visible.forEach((a) => state.selectedAccounts.add(a.email));
    } else {
      visible.forEach((a) => state.selectedAccounts.delete(a.email));
    }
    container.querySelectorAll(".row-select-chk").forEach((chk) => {
      chk.checked = e.target.checked;
    });
    updateSelectionUi(container);
  });

  container.querySelector("#verify-selected-btn")?.addEventListener("click", async () => {
    const emails = [...state.selectedAccounts];
    if (emails.length === 0) return;
    try {
      state.consoleOpen = true;
      state.runStatus = await api.startRun({
        emails,
        headless: state.runOptions.window_mode === "headless",
        window_mode: state.runOptions.window_mode,
        concurrency: state.runOptions.concurrency,
        keep_awake: state.runOptions.keep_awake,
        auto_focus_on_challenge: state.runOptions.auto_focus_on_challenge,
        extract_tokens: state.runOptions.extract_tokens,
        auto_sync_9router: state.runOptions.auto_sync_9router,
      });
      showToast(`Started run for ${emails.length} account(s)`, "ok");
      setPage("dashboard");
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  container.querySelector("#delete-selected-btn")?.addEventListener("click", async () => {
    const emails = [...state.selectedAccounts];
    if (emails.length === 0) return;
    if (emails.length > 1) {
      const ok = await openConfirmModal({
        title: "Delete Selected Accounts",
        message: `Remove ${emails.length} selected account(s) from accounts.txt?`,
        confirmLabel: "Delete Accounts",
        danger: true,
      });
      if (!ok) return;
    }
    try {
      const res = await api.bulkDeleteAccounts(emails);
      state.selectedAccounts.clear();
      showToast(`Removed ${res.removed.length} account(s)`, "ok");
      await Promise.all([refreshAccounts(), refreshHealth()]);
      notify("data");
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  bindTableRowListeners(container);
}
