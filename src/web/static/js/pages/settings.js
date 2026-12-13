/*
 * File: settings.js
 * Settings editor with section jump pills, info tooltips, and sticky save bar.
 */

import { api } from "../api.js";
import { state, notify } from "../state.js";
import { refreshHealth, refreshSettings } from "../actions.js";
import { escapeHtml, infoHint, setButtonLoading, showToast } from "../utils.js";
import { icon } from "../icons.js";

export function renderSettingsPage(container) {
  const s = state.settings;
  if (!s) {
    container.innerHTML = `<div class="max-w-4xl mx-auto p-6 text-sm text-theme-muted flex items-center gap-2">${icon("loader", "w-4 h-4 animate-spin-fast")}<span>Loading settings...</span></div>`;
    return;
  }

  state.settingsDirty = false;

  const sections = [
    { id: "sec-creds", label: "Credentials", iconName: "lock" },
    { id: "sec-workers", label: "Workers", iconName: "cpu" },
    { id: "sec-browser", label: "Browser", iconName: "chrome" },
    { id: "sec-timeouts", label: "Timeouts", iconName: "clock" },
    { id: "sec-9router", label: "9router", iconName: "database" },
  ];

  container.innerHTML = `
    <div class="max-w-4xl mx-auto space-y-6 pb-20">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold text-theme-primary tracking-tight">Settings (.env)</h1>
          <p class="text-xs text-theme-secondary mt-0.5">Changes write safely to .env and reload settings immediately without restarting</p>
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          ${sections
            .map(
              (sec) => `
              <button type="button" data-jump="${sec.id}"
                class="btn-base btn-secondary px-2.5 py-1 text-xs">
                ${icon(sec.iconName, "w-3.5 h-3.5 text-accent")}
                <span>${sec.label}</span>
              </button>
            `
            )
            .join("")}
        </div>
      </div>

      <form id="settings-form" class="space-y-5">
        <div id="sec-creds" class="surface-card p-5 space-y-4">
          <h2 class="text-sm font-semibold text-theme-primary border-b border-theme pb-2 flex items-center gap-2">
            ${icon("lock", "w-4 h-4 text-accent")}
            <span>Credentials & OAuth (Write-Only)</span>
            ${infoHint("Existing secret values are never sent back to the browser. Leave blank to keep current values.")}
          </h2>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label class="block text-xs text-theme-secondary mb-1">
                DEFAULT_ACCOUNT_PASSWORD
                <span class="font-mono text-theme-muted ml-1">${s.default_account_password_configured ? `(${escapeHtml(s.default_account_password_masked)})` : "(not set)"}</span>
              </label>
              <input id="set-default-pw" type="password" placeholder="Leave blank to keep existing" class="input-theme w-full rounded-lg px-3 py-2 text-sm" />
            </div>
            <div>
              <label class="block text-xs text-theme-secondary mb-1">
                AG_CLIENT_ID
                <span class="font-mono text-theme-muted ml-1">${s.ag_client_id_configured ? `(${escapeHtml(s.ag_client_id_masked)})` : "(not set)"}</span>
              </label>
              <input id="set-client-id" type="password" placeholder="Leave blank to keep existing" class="input-theme w-full rounded-lg px-3 py-2 text-sm" />
            </div>
            <div class="md:col-span-2">
              <label class="block text-xs text-theme-secondary mb-1">
                AG_CLIENT_SECRET
                <span class="font-mono text-theme-muted ml-1">${s.ag_client_secret_configured ? `(${escapeHtml(s.ag_client_secret_masked)})` : "(not set)"}</span>
              </label>
              <input id="set-client-secret" type="password" placeholder="Leave blank to keep existing" class="input-theme w-full rounded-lg px-3 py-2 text-sm" />
            </div>
          </div>
        </div>

        <div id="sec-workers" class="surface-card p-5 space-y-4">
          <h2 class="text-sm font-semibold text-theme-primary border-b border-theme pb-2 flex items-center gap-2">
            ${icon("cpu", "w-4 h-4 text-accent")}
            <span>Parallel Workers & Background Execution</span>
          </h2>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label class="flex items-center gap-1.5 text-xs text-theme-secondary mb-1">
                <span>MAX_CONCURRENT_WORKERS (1-10)</span>
                ${infoHint("Uses ~400-600MB RAM per active Chrome worker")}
              </label>
              <input id="set-max-workers" type="number" min="1" max="10" value="${s.max_concurrent_workers ?? 1}" class="input-theme w-full rounded-lg px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label class="flex items-center gap-1.5 text-xs text-theme-secondary mb-1">
                <span>BROWSER_WINDOW_MODE</span>
                ${infoHint("Background runs Chrome off-screen without occlusion throttling")}
              </label>
              <select id="set-window-mode" class="input-theme w-full rounded-lg px-3 py-2 text-sm">
                <option value="background" ${(s.browser_window_mode || "background") === "background" ? "selected" : ""}>Background / Off-Screen</option>
                <option value="tiled" ${s.browser_window_mode === "tiled" ? "selected" : ""}>Tiled Grid</option>
                <option value="normal" ${s.browser_window_mode === "normal" ? "selected" : ""}>Normal</option>
                <option value="headless" ${s.browser_window_mode === "headless" ? "selected" : ""}>Headless (Detection Risk)</option>
              </select>
            </div>
            <div>
              <label class="flex items-center gap-1.5 text-xs text-theme-secondary mb-1">
                <span>WORKER_STAGGER_SECONDS</span>
                ${infoHint("Delay between launching parallel Chrome workers to reduce CPU spikes")}
              </label>
              <input id="set-stagger" type="number" step="0.1" min="0" max="30" value="${s.worker_stagger_seconds ?? 1.5}" class="input-theme w-full rounded-lg px-3 py-2 text-sm font-mono" />
            </div>
          </div>
          <div class="flex flex-col gap-2.5 pt-1 text-xs text-theme-secondary">
            <label class="flex items-center gap-2 cursor-pointer">
              <input id="set-auto-focus" type="checkbox" ${s.auto_focus_on_challenge !== false ? "checked" : ""} />
              <span>AUTO_FOCUS_ON_CHALLENGE: Bring Chrome to front only when human verification (QR/CAPTCHA/Phone) is required</span>
            </label>
            <label class="flex items-center gap-2 cursor-pointer">
              <input id="set-keep-awake" type="checkbox" ${s.keep_awake_during_run !== false ? "checked" : ""} />
              <span>KEEP_AWAKE_DURING_RUN: Prevent PC sleep during runs while allowing display to turn off</span>
            </label>
          </div>
        </div>

        <div id="sec-browser" class="surface-card p-5 space-y-4">
          <h2 class="text-sm font-semibold text-theme-primary border-b border-theme pb-2 flex items-center gap-2">
            ${icon("chrome", "w-4 h-4 text-accent")}
            <span>Browser & Behavior</span>
          </h2>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label class="block text-xs text-theme-secondary mb-1">ANTIGRAVITY_PORTAL_URL</label>
              <input id="set-portal-url" type="text" value="${escapeHtml(s.antigravity_portal_url || "")}" class="input-theme w-full rounded-lg px-3 py-2 text-sm" />
            </div>
            <div>
              <label class="flex items-center gap-1.5 text-xs text-theme-secondary mb-1">
                <span>CHROME_VERSION_MAIN</span>
                ${infoHint("Leave blank to auto-detect your installed Chrome major version")}
              </label>
              <input id="set-chrome-ver" type="number" min="70" max="300" placeholder="Auto-detect" value="${s.chrome_version_main ?? ""}" class="input-theme w-full rounded-lg px-3 py-2 text-sm font-mono" />
            </div>
          </div>
          <div class="flex flex-wrap gap-5 pt-1 text-xs text-theme-secondary">
            <label class="flex items-center gap-2 cursor-pointer" data-tooltip="Legacy headless flag (higher bot-detection risk)">
              <input id="set-headless" type="checkbox" ${s.browser_headless ? "checked" : ""} />
              BROWSER_HEADLESS
            </label>
            <label class="flex items-center gap-2 cursor-pointer" data-tooltip="Reuse Chrome profile directories under chrome_profiles/">
              <input id="set-persistent" type="checkbox" ${s.persistent_profiles ? "checked" : ""} />
              PERSISTENT_PROFILES
            </label>
            <label class="flex items-center gap-2 cursor-pointer" data-tooltip="Automatically strip non-essential Chrome caches &amp; downloaded components after closing a profile (keeps Google login cookies intact)">
              <input id="set-auto-clean-caches" type="checkbox" ${s.auto_clean_profile_caches !== false ? "checked" : ""} />
              AUTO_CLEAN_PROFILE_CACHES
            </label>
            <label class="flex items-center gap-2 cursor-pointer" data-tooltip="Extract OAuth tokens and cookies after verification">
              <input id="set-extract" type="checkbox" ${s.extract_tokens ? "checked" : ""} />
              EXTRACT_TOKENS
            </label>
          </div>
        </div>

        <div id="sec-timeouts" class="surface-card p-5 space-y-4">
          <h2 class="text-sm font-semibold text-theme-primary border-b border-theme pb-2 flex items-center gap-2">
            ${icon("clock", "w-4 h-4 text-accent")}
            <span>Timeouts & Retries</span>
          </h2>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label class="block text-xs text-theme-secondary mb-1">PAGE_TIMEOUT_SECONDS</label>
              <input id="set-page-timeout" type="number" min="5" max="300" value="${s.page_timeout_seconds}" class="input-theme w-full rounded-lg px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label class="block text-xs text-theme-secondary mb-1">ACTION_DELAY_SECONDS</label>
              <input id="set-action-delay" type="number" step="0.1" min="0" max="30" value="${s.action_delay_seconds}" class="input-theme w-full rounded-lg px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label class="block text-xs text-theme-secondary mb-1">CHROME_LAUNCH_TIMEOUT</label>
              <input id="set-launch-timeout" type="number" min="10" max="300" value="${s.chrome_launch_timeout_seconds}" class="input-theme w-full rounded-lg px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label class="block text-xs text-theme-secondary mb-1">MAX_RETRIES_PER_ACCOUNT</label>
              <input id="set-retries" type="number" min="1" max="10" value="${s.max_retries_per_account}" class="input-theme w-full rounded-lg px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label class="block text-xs text-theme-secondary mb-1">CHALLENGE_TIMEOUT_SECONDS</label>
              <input id="set-challenge-timeout" type="number" min="15" max="1800" value="${s.challenge_timeout_seconds}" class="input-theme w-full rounded-lg px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label class="block text-xs text-theme-secondary mb-1">PHONE_VALIDATION_TIMEOUT_SECONDS</label>
              <input id="set-phone-timeout" type="number" min="15" max="1800" value="${s.phone_validation_timeout_seconds}" class="input-theme w-full rounded-lg px-3 py-2 text-sm font-mono" />
            </div>
          </div>
        </div>

        <div id="sec-9router" class="surface-card p-5 space-y-4">
          <div class="flex items-center justify-between border-b border-theme pb-2">
            <h2 class="text-sm font-semibold text-theme-primary flex items-center gap-2">
              ${icon("database", "w-4 h-4 text-accent")}
              <span>9router Integration</span>
            </h2>
            <span class="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border ${
              s.ninerouter_db_available
                ? "bg-emerald-500/15 text-emerald-500 border-emerald-500/30"
                : "bg-rose-500/15 text-rose-500 border-rose-500/30"
            }">${icon(s.ninerouter_db_available ? "checkCircle" : "xCircle", "w-3 h-3")}${s.ninerouter_db_available ? "DB Validated" : "DB Not Found"}</span>
          </div>
          <div class="space-y-3">
            <div>
              <label class="block text-xs text-theme-secondary mb-1">NINEROUTER_DB_PATH</label>
              <input id="set-9router-path" type="text" value="${escapeHtml(s.nine_router_db_path || "")}" class="input-theme w-full rounded-lg px-3 py-2 text-sm font-mono" />
            </div>
            <label class="flex items-center gap-2 text-xs text-theme-secondary cursor-pointer">
              <input id="set-auto-9router" type="checkbox" ${s.auto_register_9router ? "checked" : ""} />
              AUTO_REGISTER_9ROUTER
            </label>
          </div>
        </div>

        <div id="settings-save-bar" class="sticky bottom-3 z-20 surface-card px-4 py-3 flex items-center justify-between gap-3 shadow-xl border-indigo-500/30">
          <span id="settings-dirty-label" class="text-xs text-theme-secondary flex items-center gap-2">
            ${icon("info", "w-3.5 h-3.5 text-theme-muted")}
            <span>All settings synced with .env</span>
          </span>
          <button id="settings-save-btn" type="submit" class="btn-base btn-primary px-5 py-2 text-xs sm:text-sm font-semibold">
            ${icon("save", "w-4 h-4")}
            <span>Save & Reload Settings</span>
          </button>
        </div>
      </form>
    </div>
  `;

  container.querySelectorAll("[data-jump]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = document.getElementById(btn.getAttribute("data-jump"));
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

  const form = container.querySelector("#settings-form");
  const dirtyLabel = container.querySelector("#settings-dirty-label");
  form?.addEventListener("input", () => {
    if (!state.settingsDirty) {
      state.settingsDirty = true;
      if (dirtyLabel) {
        dirtyLabel.innerHTML = `${icon("alertTriangle", "w-3.5 h-3.5 text-amber-400")}<span class="text-amber-400 font-medium">Unsaved changes</span>`;
      }
    }
  });

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const saveBtn = container.querySelector("#settings-save-btn");
    const chromeVerRaw = container.querySelector("#set-chrome-ver").value.trim();

    const payload = {
      antigravity_portal_url: container.querySelector("#set-portal-url").value.trim(),
      browser_headless: container.querySelector("#set-headless").checked,
      browser_window_mode: container.querySelector("#set-window-mode").value,
      max_concurrent_workers: Number(container.querySelector("#set-max-workers").value),
      worker_stagger_seconds: Number(container.querySelector("#set-stagger").value),
      auto_focus_on_challenge: container.querySelector("#set-auto-focus").checked,
      keep_awake_during_run: container.querySelector("#set-keep-awake").checked,
      persistent_profiles: container.querySelector("#set-persistent").checked,
      auto_clean_profile_caches: container.querySelector("#set-auto-clean-caches").checked,
      extract_tokens: container.querySelector("#set-extract").checked,
      page_timeout_seconds: Number(container.querySelector("#set-page-timeout").value),
      action_delay_seconds: Number(container.querySelector("#set-action-delay").value),
      chrome_launch_timeout_seconds: Number(container.querySelector("#set-launch-timeout").value),
      max_retries_per_account: Number(container.querySelector("#set-retries").value),
      challenge_timeout_seconds: Number(container.querySelector("#set-challenge-timeout").value),
      phone_validation_timeout_seconds: Number(container.querySelector("#set-phone-timeout").value),
      auto_register_9router: container.querySelector("#set-auto-9router").checked,
      nine_router_db_path: container.querySelector("#set-9router-path").value.trim(),
    };

    if (chromeVerRaw) {
      payload.chrome_version_main = Number(chromeVerRaw);
    } else {
      payload.clear_chrome_version_main = true;
    }

    const defaultPw = container.querySelector("#set-default-pw").value;
    const clientId = container.querySelector("#set-client-id").value;
    const clientSecret = container.querySelector("#set-client-secret").value;
    if (defaultPw) payload.default_account_password = defaultPw;
    if (clientId) payload.ag_client_id = clientId;
    if (clientSecret) payload.ag_client_secret = clientSecret;

    setButtonLoading(saveBtn, true, "Saving...");
    try {
      await api.updateSettings(payload);
      state.settingsDirty = false;
      await Promise.all([refreshSettings(), refreshHealth()]);
      showToast("Settings saved and reloaded", "ok");
      notify("data");
    } catch (err) {
      showToast(err.message, "error");
      setButtonLoading(saveBtn, false);
    }
  });
}
