/*
 * File: addAccountModal.js
 * Animated single/bulk add and edit account modals with icons and keyboard Escape support.
 */

import { api } from "../api.js";
import { refreshAccounts, refreshHealth } from "../actions.js";
import { notify } from "../state.js";
import { escapeHtml, normalizeEmailPreview, setButtonLoading, showToast } from "../utils.js";
import { icon } from "../icons.js";

let escListener = null;

export function closeModal() {
  if (escListener) {
    document.removeEventListener("keydown", escListener);
    escListener = null;
  }
  const root = document.getElementById("modal-root");
  if (root) root.innerHTML = "";
}

function bindModalClose(root) {
  if (escListener) {
    document.removeEventListener("keydown", escListener);
  }
  escListener = (e) => {
    if (e.key === "Escape") closeModal();
  };
  document.addEventListener("keydown", escListener);

  root.querySelector("#modal-close-x")?.addEventListener("click", closeModal);
  root.querySelector("#modal-cancel-btn")?.addEventListener("click", closeModal);
  root.querySelector("#modal-backdrop")?.addEventListener("click", (e) => {
    if (e.target.id === "modal-backdrop") closeModal();
  });
}

export function openAddAccountModal(defaultMode = "single") {
  const root = document.getElementById("modal-root");
  if (!root) return;

  let mode = defaultMode;

  function render() {
    root.innerHTML = `
      <div id="modal-backdrop" class="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4 animate-modal-backdrop">
        <div class="surface-card w-full max-w-lg shadow-2xl overflow-hidden animate-modal-panel" role="dialog" aria-modal="true" aria-label="Add Accounts to Queue">
          <div class="px-5 py-4 border-b border-theme flex items-center justify-between">
            <div class="flex items-center gap-2">
              <span class="text-accent">${icon("userPlus", "w-4 h-4")}</span>
              <h3 class="text-base font-semibold text-theme-primary">Add Accounts to Queue</h3>
            </div>
            <button id="modal-close-x" type="button" class="btn-icon" aria-label="Close modal" data-tooltip="Close (Esc)">
              ${icon("x", "w-4 h-4")}
            </button>
          </div>

          <div class="px-5 pt-4 flex gap-2">
            <button id="tab-single" type="button" class="btn-base px-3 py-1.5 text-xs ${mode === "single" ? "btn-primary" : "btn-secondary"}">
              ${icon("userPlus", "w-3.5 h-3.5")}
              <span>Single Account</span>
            </button>
            <button id="tab-bulk" type="button" class="btn-base px-3 py-1.5 text-xs ${mode === "bulk" ? "btn-primary" : "btn-secondary"}">
              ${icon("upload", "w-3.5 h-3.5")}
              <span>Bulk Paste</span>
            </button>
          </div>

          <div class="p-5">
            ${
              mode === "single"
                ? `
              <form id="single-add-form" class="space-y-4">
                <div>
                  <label class="block text-xs font-medium text-theme-secondary mb-1">Username or Email</label>
                  <input id="single-email-input" type="text" required placeholder="testaccount or user@domain.com"
                    class="input-theme w-full rounded-lg px-3 py-2 text-sm" />
                  <div id="single-email-preview" class="mt-1.5 text-xs font-mono text-theme-muted">
                    Bare usernames auto-append @gmail.com
                  </div>
                </div>
                <div>
                  <label class="block text-xs font-medium text-theme-secondary mb-1">Password (optional)</label>
                  <input id="single-password-input" type="password" placeholder="Leave blank to use DEFAULT_ACCOUNT_PASSWORD"
                    class="input-theme w-full rounded-lg px-3 py-2 text-sm" />
                </div>
                <div>
                  <label class="block text-xs font-medium text-theme-secondary mb-1">Proxy (optional)</label>
                  <input id="single-proxy-input" type="text" placeholder="10.0.0.1:8080 or user:pass@host:port"
                    class="input-theme w-full rounded-lg px-3 py-2 text-sm" />
                </div>
                <div class="flex justify-end gap-2 pt-2">
                  <button type="button" id="modal-cancel-btn" class="btn-base btn-secondary px-4 py-2 text-xs">Cancel</button>
                  <button type="submit" id="single-submit-btn" class="btn-base btn-primary px-4 py-2 text-xs font-semibold">
                    ${icon("plus", "w-3.5 h-3.5")}
                    <span>Add Account</span>
                  </button>
                </div>
              </form>
            `
                : `
              <form id="bulk-add-form" class="space-y-4">
                <div>
                  <label class="block text-xs font-medium text-theme-secondary mb-1">Paste lines (user, user@gmail.com, user:pass, user:pass:proxy)</label>
                  <textarea id="bulk-text-input" rows="7" required placeholder="testaccount1&#10;testaccount2:CustomPass123&#10;user@company.com:Pass:10.0.0.1:8080"
                    class="input-theme w-full rounded-lg px-3 py-2 text-xs font-mono"></textarea>
                  <div id="bulk-preview" class="mt-1.5 text-xs font-mono text-theme-muted">0 lines ready</div>
                </div>
                <div class="flex justify-end gap-2 pt-2">
                  <button type="button" id="modal-cancel-btn" class="btn-base btn-secondary px-4 py-2 text-xs">Cancel</button>
                  <button type="submit" id="bulk-submit-btn" class="btn-base btn-primary px-4 py-2 text-xs font-semibold">
                    ${icon("upload", "w-3.5 h-3.5")}
                    <span>Import Accounts</span>
                  </button>
                </div>
              </form>
            `
            }
          </div>
        </div>
      </div>
    `;

    bindModalClose(root);
    root.querySelector("#tab-single")?.addEventListener("click", () => { mode = "single"; render(); });
    root.querySelector("#tab-bulk")?.addEventListener("click", () => { mode = "bulk"; render(); });

    if (mode === "single") {
      const emailInput = root.querySelector("#single-email-input");
      const previewEl = root.querySelector("#single-email-preview");
      emailInput?.focus();
      emailInput?.addEventListener("input", () => {
        const val = emailInput.value.trim();
        const norm = normalizeEmailPreview(val);
        if (!val) {
          previewEl.textContent = "Bare usernames auto-append @gmail.com";
          previewEl.className = "mt-1.5 text-xs font-mono text-theme-muted";
        } else if (norm) {
          previewEl.textContent = `Normalized: ${norm}`;
          previewEl.className = "mt-1.5 text-xs font-mono text-emerald-500";
        } else {
          previewEl.textContent = "Invalid email or username format";
          previewEl.className = "mt-1.5 text-xs font-mono text-rose-500";
        }
      });

      root.querySelector("#single-add-form")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const submitBtn = root.querySelector("#single-submit-btn");
        const email = emailInput.value.trim();
        const password = root.querySelector("#single-password-input").value;
        const proxy = root.querySelector("#single-proxy-input").value.trim() || null;
        setButtonLoading(submitBtn, true, "Adding...");
        try {
          const res = await api.addAccount({ email, password, proxy });
          showToast(`Added ${res.account.email}`, "ok");
          closeModal();
          await Promise.all([refreshAccounts(), refreshHealth()]);
          notify("data");
        } catch (err) {
          showToast(err.message, "error");
          setButtonLoading(submitBtn, false);
        }
      });
    } else {
      const textInput = root.querySelector("#bulk-text-input");
      const previewEl = root.querySelector("#bulk-preview");
      textInput?.focus();
      textInput?.addEventListener("input", () => {
        const lines = textInput.value.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
        let valid = 0;
        let invalid = 0;
        lines.forEach((line) => {
          const rawEmail = line.includes(":") ? line.split(":", 1)[0].trim() : line;
          if (normalizeEmailPreview(rawEmail)) valid += 1;
          else invalid += 1;
        });
        previewEl.textContent = `${valid} valid line(s), ${invalid} invalid`;
      });

      root.querySelector("#bulk-add-form")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const submitBtn = root.querySelector("#bulk-submit-btn");
        setButtonLoading(submitBtn, true, "Importing...");
        try {
          const res = await api.addAccountsBulk(textInput.value);
          showToast(
            `Added ${res.added.length}, skipped ${res.skipped_duplicates.length} duplicate(s), ${res.invalid_lines.length} invalid`,
            res.added.length > 0 ? "ok" : "warn"
          );
          closeModal();
          await Promise.all([refreshAccounts(), refreshHealth()]);
          notify("data");
        } catch (err) {
          showToast(err.message, "error");
          setButtonLoading(submitBtn, false);
        }
      });
    }
  }

  render();
}

export function openEditAccountModal(account) {
  const root = document.getElementById("modal-root");
  if (!root) return;

  root.innerHTML = `
    <div id="modal-backdrop" class="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4 animate-modal-backdrop">
      <div class="surface-card w-full max-w-md shadow-2xl overflow-hidden animate-modal-panel" role="dialog" aria-modal="true" aria-label="Edit Account">
        <div class="px-5 py-4 border-b border-theme flex items-center justify-between">
          <div class="flex items-center gap-2">
            <span class="text-accent">${icon("edit", "w-4 h-4")}</span>
            <h3 class="text-base font-semibold text-theme-primary">Edit Account</h3>
          </div>
          <button id="modal-close-x" type="button" class="btn-icon" aria-label="Close modal" data-tooltip="Close (Esc)">
            ${icon("x", "w-4 h-4")}
          </button>
        </div>
        <form id="edit-account-form" class="p-5 space-y-4">
          <div>
            <label class="block text-xs font-medium text-theme-secondary mb-1">Email / Username</label>
            <input id="edit-email-input" type="text" required value="${escapeHtml(account.email)}"
              class="input-theme w-full rounded-lg px-3 py-2 text-sm" />
          </div>
          <div>
            <label class="block text-xs font-medium text-theme-secondary mb-1">New Password (leave blank to keep current)</label>
            <input id="edit-password-input" type="password" placeholder="Enter new custom password..."
              class="input-theme w-full rounded-lg px-3 py-2 text-sm" />
            <label class="mt-2 flex items-center gap-2 text-xs text-theme-secondary cursor-pointer">
              <input id="edit-use-default-pw" type="checkbox" ${account.is_fallback_password ? "checked" : ""} />
              Use DEFAULT_ACCOUNT_PASSWORD fallback
            </label>
          </div>
          <div>
            <label class="block text-xs font-medium text-theme-secondary mb-1">Proxy (optional)</label>
            <input id="edit-proxy-input" type="text" value="${escapeHtml(account.proxy || "")}"
              placeholder="10.0.0.1:8080 or leave empty"
              class="input-theme w-full rounded-lg px-3 py-2 text-sm" />
          </div>
          <div class="flex justify-end gap-2 pt-2">
            <button type="button" id="modal-cancel-btn" class="btn-base btn-secondary px-4 py-2 text-xs">Cancel</button>
            <button type="submit" id="edit-submit-btn" class="btn-base btn-primary px-4 py-2 text-xs font-semibold">
              ${icon("save", "w-3.5 h-3.5")}
              <span>Save Changes</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  `;

  bindModalClose(root);

  root.querySelector("#edit-account-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = root.querySelector("#edit-submit-btn");
    const newEmail = root.querySelector("#edit-email-input").value.trim();
    const newPassword = root.querySelector("#edit-password-input").value;
    const useDefault = root.querySelector("#edit-use-default-pw").checked;
    const proxy = root.querySelector("#edit-proxy-input").value.trim();

    const payload = {
      email: newEmail,
      proxy: proxy,
      use_default_password: useDefault && !newPassword,
    };
    if (newPassword) {
      payload.password = newPassword;
      payload.use_default_password = false;
    }

    setButtonLoading(submitBtn, true, "Saving...");
    try {
      const res = await api.updateAccount(account.email, payload);
      showToast(`Updated ${res.account.email}`, "ok");
      closeModal();
      await refreshAccounts();
      notify("data");
    } catch (err) {
      showToast(err.message, "error");
      setButtonLoading(submitBtn, false);
    }
  });
}
