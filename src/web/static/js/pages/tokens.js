/*
 * File: tokens.js
 * Verified Tokens & 9router SQLite Sync with in-place search and icon-tooltip actions.
 */

import { api } from "../api.js";
import { state, notify } from "../state.js";
import { refreshTokens, refreshHealth } from "../actions.js";
import { copyText, escapeHtml, setButtonLoading, showToast } from "../utils.js";
import { icon } from "../icons.js";

let tokenSearch = "";
let tokenOriginFilter = "ALL";
let tokenHealthFilter = "ALL";

function getFilteredTokens() {
  return state.tokens.filter((t) => {
    if (tokenOriginFilter === "local" && t.origin === "9router_only") return false;
    if (tokenOriginFilter === "9router_only" && t.origin !== "9router_only") return false;
    if (tokenHealthFilter !== "ALL") {
      const checkInfo = state.tokenChecks[t.email];
      if (!checkInfo || checkInfo.health_status !== tokenHealthFilter) return false;
    }
    if (!tokenSearch) return true;
    return t.email.toLowerCase().includes(tokenSearch.toLowerCase());
  });
}

function getFlaggedEmails() {
  return state.tokens
    .filter((t) => {
      const st = state.tokenChecks[t.email]?.health_status;
      return st === "validation_required" || st === "reauth_required";
    })
    .map((t) => t.email);
}

function buildHealthBadge(checkInfo) {
  if (!checkInfo) return "";
  const st = checkInfo.health_status || (checkInfo.ok ? "healthy" : "error");
  if (st === "healthy") {
    return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] bg-emerald-500/15 text-emerald-500 border border-emerald-500/30" data-tooltip="${escapeHtml(checkInfo.detail)}">Healthy</span>`;
  }
  if (st === "validation_required") {
    return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] bg-amber-500/15 text-amber-500 border border-amber-500/30" data-tooltip="${escapeHtml(checkInfo.detail)}">Needs Verify (403)</span>`;
  }
  if (st === "reauth_required") {
    return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] bg-rose-500/15 text-rose-500 border border-rose-500/30" data-tooltip="${escapeHtml(checkInfo.detail)}">Needs Re-login (401)</span>`;
  }
  return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] bg-rose-500/15 text-rose-500 border border-rose-500/30" data-tooltip="${escapeHtml(checkInfo.detail)}">Error</span>`;
}

function buildTokensRowsHtml(filtered) {
  if (filtered.length === 0) {
    return `
      <tr>
        <td colspan="6" class="p-10 text-center">
          <div class="inline-flex flex-col items-center gap-2 text-theme-muted">
            ${icon("tokens", "w-7 h-7 opacity-50")}
            <span class="text-xs">${tokenSearch ? "No tokens match your search." : "No verified tokens found."}</span>
          </div>
        </td>
      </tr>
    `;
  }

  return filtered
    .map((t) => {
      const nr = t.ninerouter;
      const checkInfo = state.tokenChecks[t.email];
      const nrBadge = nr
        ? nr.isActive === false
          ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] bg-rose-500/15 text-rose-500 border-rose-500/30">${icon("alertTriangle", "w-3 h-3")}disabled</span>`
          : `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] ${
              nr.status === "active"
                ? "bg-emerald-500/15 text-emerald-500 border-emerald-500/30"
                : "bg-amber-500/15 text-amber-500 border-amber-500/30"
            }">${icon(nr.status === "active" ? "checkCircle" : "alertTriangle", "w-3 h-3")}${escapeHtml(nr.status)}</span>`
        : `<span class="text-theme-muted">Not Synced</span>`;

      return `
        <tr class="tr-hover">
          <td class="p-3">
            <div class="font-mono font-medium text-theme-primary">${escapeHtml(t.email)}</div>
            <div class="text-[11px] text-theme-muted mt-0.5 font-mono">
              ${escapeHtml(t.last_refreshed_at || t.extracted_at || "")}
            </div>
          </td>
          <td class="p-3">
            ${
              t.origin === "9router_only"
                ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono bg-indigo-500/10 text-accent border border-indigo-500/25" data-tooltip="Stored in 9router SQLite only (no local cookies)">${icon("database", "w-3 h-3")}9router_sqlite</span>`
                : `<span class="font-mono text-theme-secondary">${escapeHtml(t.source)}</span>`
            }
          </td>
          <td class="p-3">
            <div class="flex flex-col gap-1">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="px-1.5 py-0.5 rounded text-[11px] border ${
                  t.has_access_token
                    ? "bg-emerald-500/15 text-emerald-500 border-emerald-500/30"
                    : "bg-elevated text-theme-muted border-theme"
                }" data-tooltip="${t.has_access_token ? escapeHtml(t.access_token_preview) : "No access token stored"}">${t.has_access_token ? "AT Present" : "AT Missing"}</span>
                <span class="px-1.5 py-0.5 rounded text-[11px] border ${
                  t.has_refresh_token
                    ? "bg-teal-500/15 text-teal-500 border-teal-500/30"
                    : "bg-elevated text-theme-muted border-theme"
                }" data-tooltip="${t.has_refresh_token ? escapeHtml(t.refresh_token_preview) : "No refresh token stored"}">${t.has_refresh_token ? "RT Present" : "RT Missing"}</span>
              </div>
              ${
                checkInfo
                  ? `<div class="flex items-center gap-1.5 flex-wrap">${buildHealthBadge(checkInfo)}<span class="text-[11px] font-mono text-theme-muted truncate max-w-[260px]">${escapeHtml(checkInfo.detail)}</span></div>`
                  : ""
              }
            </div>
          </td>
          <td class="p-3 font-mono text-theme-secondary">${t.origin === "9router_only" ? `<span class="text-theme-muted">-</span>` : `${t.cookie_count} cookie(s)`}</td>
          <td class="p-3">${nrBadge}</td>
          <td class="p-3 text-right">
            <div class="inline-flex flex-wrap justify-end gap-1.5">
              <button type="button" data-validate="${escapeHtml(t.email)}"
                data-tooltip="Validate access token"
                aria-label="Validate token for ${escapeHtml(t.email)}"
                class="btn-icon">
                ${icon("shieldCheck", "w-3.5 h-3.5")}
              </button>
              <button type="button" data-refresh="${escapeHtml(t.email)}"
                data-tooltip="Refresh OAuth access token"
                aria-label="Refresh token for ${escapeHtml(t.email)}"
                class="btn-icon">
                ${icon("refresh", "w-3.5 h-3.5")}
              </button>
              <button type="button" data-sync="${escapeHtml(t.email)}" ${!t.has_refresh_token ? "disabled" : ""}
                data-tooltip="${t.has_refresh_token ? (nr ? "Re-sync token to 9router SQLite" : "Sync refresh token to 9router SQLite") : "Refresh token missing"}"
                aria-label="Sync ${escapeHtml(t.email)} to 9router"
                class="btn-icon ${t.has_refresh_token && !nr ? "btn-icon-accent" : ""}">
                ${icon("database", "w-3.5 h-3.5")}
              </button>
              <button type="button" data-copy-at="${escapeHtml(t.email)}" ${!t.has_access_token ? "disabled" : ""}
                data-tooltip="Copy access token"
                aria-label="Copy access token for ${escapeHtml(t.email)}"
                class="btn-icon">
                ${icon("copy", "w-3.5 h-3.5")}
              </button>
              <button type="button" data-copy-cookie="${escapeHtml(t.email)}" ${!t.has_cookies ? "disabled" : ""}
                data-tooltip="Copy cookie header"
                aria-label="Copy cookie header for ${escapeHtml(t.email)}"
                class="btn-icon">
                ${icon("cookie", "w-3.5 h-3.5")}
              </button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");
}

function bindTokenRowListeners(container) {
  container.querySelectorAll("[data-validate]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const email = btn.getAttribute("data-validate");
      setButtonLoading(btn, true);
      try {
        const res = await api.validateToken(email);
        state.tokenChecks[email] = { ok: res.valid, detail: res.detail };
        showToast(`${email}: ${res.detail}`, res.valid ? "ok" : "warn");
        notify("data");
      } catch (err) {
        showToast(err.message, "error");
        setButtonLoading(btn, false);
      }
    });
  });

  container.querySelectorAll("[data-refresh]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const email = btn.getAttribute("data-refresh");
      setButtonLoading(btn, true);
      try {
        const res = await api.refreshToken(email);
        state.tokenChecks[email] = { ok: res.ok, detail: res.detail, health_status: res.health_status };
        showToast(`${email}: ${res.detail}`, res.ok ? "ok" : "warn");
        await Promise.all([refreshTokens(), refreshHealth()]);
        notify("data");
      } catch (err) {
        showToast(err.message, "error");
        setButtonLoading(btn, false);
      }
    });
  });

  container.querySelectorAll("[data-sync]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const email = btn.getAttribute("data-sync");
      setButtonLoading(btn, true);
      try {
        await api.syncTokenTo9Router(email);
        showToast(`Synced ${email} to 9router`, "ok");
        await Promise.all([refreshTokens(), refreshHealth()]);
        notify("data");
      } catch (err) {
        showToast(err.message, "error");
        setButtonLoading(btn, false);
      }
    });
  });

  container.querySelectorAll("[data-copy-at]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const email = btn.getAttribute("data-copy-at");
      try {
        const res = await api.revealToken(email);
        await copyText(res.accessToken || "", `Access token copied for ${email}`);
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  container.querySelectorAll("[data-copy-cookie]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const email = btn.getAttribute("data-copy-cookie");
      try {
        const res = await api.revealToken(email);
        await copyText(res.cookie_header || "", `Cookie header copied for ${email}`);
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });
}

export function renderTokensPage(container) {
  const filtered = getFilteredTokens();
  const totalCount = state.tokens.length;
  const localCount = state.tokens.filter((t) => t.origin !== "9router_only").length;
  const nrOnlyCount = state.tokens.filter((t) => t.origin === "9router_only").length;
  const hasChecks = Object.keys(state.tokenChecks).length > 0;
  const healthyCount = state.tokens.filter((t) => state.tokenChecks[t.email]?.health_status === "healthy").length;
  const verifyCount = state.tokens.filter((t) => state.tokenChecks[t.email]?.health_status === "validation_required").length;
  const reauthCount = state.tokens.filter((t) => state.tokenChecks[t.email]?.health_status === "reauth_required").length;
  const flaggedEmails = getFlaggedEmails();

  container.innerHTML = `
    <div class="max-w-6xl mx-auto space-y-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold text-theme-primary tracking-tight">Verified Tokens & 9router Sync</h1>
          <p class="text-xs text-theme-secondary mt-0.5">
            Unified view of verified_tokens.json and 9router SQLite antigravity connections
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${
            flaggedEmails.length > 0
              ? `<button id="queue-flagged-btn" type="button" class="btn-base btn-secondary px-3 py-2 text-xs font-semibold text-amber-500 border-amber-500/30"
                  data-tooltip="Add all 403/401 flagged accounts to accounts.txt queue">
                  ${icon("plus", "w-3.5 h-3.5")}
                  <span>Queue Flagged (${flaggedEmails.length})</span>
                </button>
                <button id="disable-flagged-btn" type="button" class="btn-base btn-secondary px-3 py-2 text-xs font-semibold text-rose-500 border-rose-500/30"
                  data-tooltip="Set isActive = 0 in 9router for all 403/401 flagged accounts until re-verified">
                  ${icon("alertTriangle", "w-3.5 h-3.5")}
                  <span>Disable Flagged in 9router (${flaggedEmails.length})</span>
                </button>`
              : ""
          }
          <button id="bulk-health-btn" type="button" class="btn-base btn-primary px-3.5 py-2 text-xs font-semibold"
            data-tooltip="Validate OAuth tokens and check Antigravity 403/401 quota health">
            ${icon("activity", "w-3.5 h-3.5")}
            <span>Bulk Health Check</span>
          </button>
          <a href="/api/tokens/export/json" class="btn-base btn-secondary px-3 py-2 text-xs"
            data-tooltip="Download verified_tokens.json">
            ${icon("download", "w-3.5 h-3.5")}
            <span>JSON</span>
          </a>
          <a href="/api/tokens/export/txt" class="btn-base btn-secondary px-3 py-2 text-xs"
            data-tooltip="Download verified_tokens.txt">
            ${icon("download", "w-3.5 h-3.5")}
            <span>TXT</span>
          </a>
        </div>
      </div>

      <div class="surface-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-3">
          <div class="relative w-full sm:w-64">
            <span class="absolute left-3 top-1/2 -translate-y-1/2 text-theme-muted pointer-events-none">
              ${icon("search", "w-3.5 h-3.5")}
            </span>
            <input id="token-search-input" type="text" value="${escapeHtml(tokenSearch)}" placeholder="Search account email..."
              class="input-theme rounded-lg pl-8 pr-3 py-1.5 text-sm w-full" />
          </div>

          <div class="inline-flex items-center rounded-lg bg-elevated border border-theme p-0.5 text-xs">
            <button type="button" data-origin-filter="ALL"
              class="px-2.5 py-1 rounded-md font-medium transition-colors ${tokenOriginFilter === "ALL" ? "bg-indigo-500/20 text-accent" : "text-theme-secondary hover:text-theme-primary"}">
              All (${totalCount})
            </button>
            <button type="button" data-origin-filter="local"
              data-tooltip="Accounts saved in verified_tokens.json"
              class="px-2.5 py-1 rounded-md font-medium transition-colors ${tokenOriginFilter === "local" ? "bg-indigo-500/20 text-accent" : "text-theme-secondary hover:text-theme-primary"}">
              Local (${localCount})
            </button>
            <button type="button" data-origin-filter="9router_only"
              data-tooltip="Accounts present in 9router SQLite only"
              class="px-2.5 py-1 rounded-md font-medium transition-colors ${tokenOriginFilter === "9router_only" ? "bg-indigo-500/20 text-accent" : "text-theme-secondary hover:text-theme-primary"}">
              9router Only (${nrOnlyCount})
            </button>
          </div>

          ${
            hasChecks
              ? `<div class="inline-flex items-center rounded-lg bg-elevated border border-theme p-0.5 text-xs">
                  <button type="button" data-health-filter="ALL"
                    class="px-2.5 py-1 rounded-md font-medium transition-colors ${tokenHealthFilter === "ALL" ? "bg-indigo-500/20 text-accent" : "text-theme-secondary hover:text-theme-primary"}">
                    All Health
                  </button>
                  <button type="button" data-health-filter="healthy"
                    class="px-2.5 py-1 rounded-md font-medium transition-colors ${tokenHealthFilter === "healthy" ? "bg-emerald-500/20 text-emerald-500" : "text-theme-secondary hover:text-theme-primary"}">
                    Healthy (${healthyCount})
                  </button>
                  <button type="button" data-health-filter="validation_required"
                    class="px-2.5 py-1 rounded-md font-medium transition-colors ${tokenHealthFilter === "validation_required" ? "bg-amber-500/20 text-amber-500" : "text-theme-secondary hover:text-theme-primary"}">
                    Needs Verify (${verifyCount})
                  </button>
                  <button type="button" data-health-filter="reauth_required"
                    class="px-2.5 py-1 rounded-md font-medium transition-colors ${tokenHealthFilter === "reauth_required" ? "bg-rose-500/20 text-rose-500" : "text-theme-secondary hover:text-theme-primary"}">
                    Needs Re-login (${reauthCount})
                  </button>
                </div>`
              : ""
          }
        </div>
        <span class="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border ${
          state.ninerouterAvailable
            ? "bg-emerald-500/15 text-emerald-500 border-emerald-500/30"
            : "bg-rose-500/15 text-rose-500 border-rose-500/30"
        }" data-tooltip="${state.ninerouterAvailable ? "9router SQLite database detected and writable" : "9router SQLite database not found at configured path"}">
          ${icon("database", "w-3.5 h-3.5")}
          <span>9router SQLite: ${state.ninerouterAvailable ? "Connected" : "DB Not Found"}</span>
        </span>
      </div>

      <div class="surface-card overflow-hidden">
        <div class="overflow-x-auto">
          <table class="w-full text-xs text-left">
            <thead class="bg-elevated text-theme-muted border-b border-theme">
              <tr>
                <th class="p-3">Email</th>
                <th class="p-3">Source</th>
                <th class="p-3">Access / Refresh</th>
                <th class="p-3">Cookies</th>
                <th class="p-3">9router Status</th>
                <th class="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody id="tokens-table-body" class="divide-theme">
              ${buildTokensRowsHtml(filtered)}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  const searchInput = container.querySelector("#token-search-input");
  searchInput?.addEventListener("input", (e) => {
    tokenSearch = e.target.value;
    const tbody = container.querySelector("#tokens-table-body");
    if (tbody) {
      tbody.innerHTML = buildTokensRowsHtml(getFilteredTokens());
      bindTokenRowListeners(container);
    }
  });

  container.querySelectorAll("[data-origin-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      tokenOriginFilter = btn.getAttribute("data-origin-filter") || "ALL";
      renderTokensPage(container);
    });
  });

  container.querySelectorAll("[data-health-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      tokenHealthFilter = btn.getAttribute("data-health-filter") || "ALL";
      renderTokensPage(container);
    });
  });

  const queueFlaggedBtn = container.querySelector("#queue-flagged-btn");
  queueFlaggedBtn?.addEventListener("click", async () => {
    const emails = getFlaggedEmails();
    if (!emails.length) return;
    setButtonLoading(queueFlaggedBtn, true, "Queueing...");
    try {
      const res = await api.queueFlaggedTokens(emails);
      const addedCount = (res.added || []).length;
      const dupCount = (res.skipped_duplicates || []).length;
      showToast(`Queued ${addedCount} account(s) (${dupCount} already in queue)`, "ok");
      await refreshHealth();
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setButtonLoading(queueFlaggedBtn, false);
    }
  });

  const disableFlaggedBtn = container.querySelector("#disable-flagged-btn");
  disableFlaggedBtn?.addEventListener("click", async () => {
    const emails = getFlaggedEmails();
    if (!emails.length) return;
    setButtonLoading(disableFlaggedBtn, true, "Disabling...");
    try {
      const res = await api.setNineRouterActive(emails, false);
      showToast(`Disabled ${(res.updated || []).length} flagged account(s) in 9router`, "ok");
      await refreshTokens();
      notify("data");
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setButtonLoading(disableFlaggedBtn, false);
    }
  });

  const bulkBtn = container.querySelector("#bulk-health-btn");
  bulkBtn?.addEventListener("click", async () => {
    setButtonLoading(bulkBtn, true, "Checking...");
    try {
      showToast("Running full OAuth & Antigravity quota health check...", "info");
      const res = await api.bulkTokenHealthCheck();
      (res.results || []).forEach((r) => {
        state.tokenChecks[r.email] = {
          ok: r.ok,
          detail: r.detail,
          health_status: r.health_status,
        };
      });
      await Promise.all([refreshTokens(), refreshHealth()]);
      const s = res.summary || {};
      showToast(
        `Checked ${res.total}: ${s.healthy || 0} healthy, ${s.validation_required || 0} need verify, ${s.reauth_required || 0} need re-login`,
        (s.validation_required || 0) + (s.reauth_required || 0) > 0 ? "warn" : "ok"
      );
      notify("data");
    } catch (err) {
      showToast(err.message, "error");
      setButtonLoading(bulkBtn, false);
    }
  });

  bindTokenRowListeners(container);
}
