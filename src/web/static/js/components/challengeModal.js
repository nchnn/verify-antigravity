/*
 * File: challengeModal.js
 * Interactive challenge banner with QR view, worker focus, and quick links.
 */

import { api } from "../api.js";
import { state } from "../state.js";
import { copyText, escapeHtml, showToast } from "../utils.js";
import { icon } from "../icons.js";

let activeChallengeEmail = null;

export function renderChallengeBanner() {
  const el = document.getElementById("challenge-banner");
  if (!el) return;

  const list =
    state.runStatus.active_challenges && state.runStatus.active_challenges.length > 0
      ? state.runStatus.active_challenges
      : state.runStatus.active_challenge
      ? [state.runStatus.active_challenge]
      : [];

  if (list.length === 0) {
    activeChallengeEmail = null;
    el.innerHTML = "";
    return;
  }

  let ch = list.find((item) => item.email === activeChallengeEmail) || list[0];
  activeChallengeEmail = ch.email;

  const elapsed = ch.started_at_epoch
    ? Math.floor(Date.now() / 1000 - ch.started_at_epoch)
    : ch.elapsed_seconds || 0;
  const remaining = Math.max(0, (ch.timeout_seconds || 120) - elapsed);

  const typeLabel =
    ch.challenge_type === "qr_code"
      ? "QR CODE VERIFICATION"
      : ch.challenge_type === "phone_validation"
      ? "PHONE VALIDATION REQUIRED"
      : ch.challenge_type === "two_factor"
      ? "2FA / PHONE PROMPT"
      : "RECAPTCHA / INTERACTIVE CHECK";

  const qrSection = ch.qr_image_base64
    ? `
      <div class="shrink-0 bg-white p-2 rounded-xl border border-amber-400/60 shadow-lg">
        <img src="${escapeHtml(ch.qr_image_base64)}" alt="Google Verification QR" class="w-32 h-32 object-contain" />
      </div>
    `
    : "";

  const links = [];
  if (ch.worker_slot) {
    links.push(`
      <button id="focus-challenge-worker-btn" type="button" data-slot="${escapeHtml(ch.worker_slot)}"
        data-tooltip="Bring this worker's Chrome window above other windows"
        class="btn-base px-3 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs">
        ${icon("monitor", "w-3.5 h-3.5")}
        <span>Bring Chrome (${escapeHtml(ch.worker_slot)}) to Front</span>
      </button>
    `);
  }
  if (ch.deep_link) {
    links.push(`
      <a href="${escapeHtml(ch.deep_link)}" target="_blank" rel="noopener noreferrer"
         data-tooltip="Open Google verification prompt in a new tab"
         class="btn-base px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs">
        ${icon("externalLink", "w-3.5 h-3.5")}
        <span>Open Deep Link</span>
      </a>
      <button id="copy-deep-link-btn" type="button"
        data-tooltip="Copy verification deep link to clipboard"
        class="btn-icon border-amber-500/40 bg-amber-900/60 text-amber-200 hover:bg-amber-900" aria-label="Copy deep link">
        ${icon("copy", "w-3.5 h-3.5")}
      </button>
    `);
  }
  if (ch.validation_url) {
    links.push(`
      <a href="${escapeHtml(ch.validation_url)}" target="_blank" rel="noopener noreferrer"
         data-tooltip="Open Google account validation URL"
         class="btn-base px-3 py-1.5 bg-indigo-500 hover:bg-indigo-400 text-white font-semibold text-xs">
        ${icon("externalLink", "w-3.5 h-3.5")}
        <span>Open Validation URL</span>
      </a>
      <button id="copy-val-url-btn" type="button"
        data-tooltip="Copy validation URL to clipboard"
        class="btn-icon border-amber-500/40 bg-slate-800/80 text-slate-200 hover:bg-slate-700" aria-label="Copy validation URL">
        ${icon("copy", "w-3.5 h-3.5")}
      </button>
    `);
  }

  const tabsHtml =
    list.length > 1
      ? `
      <div class="flex flex-wrap gap-1.5 mb-2.5">
        ${list
          .map(
            (item) => `
            <button type="button" data-select-challenge="${escapeHtml(item.email)}"
              class="px-2.5 py-1 rounded-md text-xs font-mono border transition-colors ${
                item.email === ch.email
                  ? "bg-amber-500 text-slate-950 border-amber-400 font-bold"
                  : "bg-amber-900/50 text-amber-200 border-amber-500/30 hover:bg-amber-900/80"
              }">
              ${item.worker_slot ? `[${escapeHtml(item.worker_slot)}] ` : ""}${escapeHtml(item.email)}
            </button>
          `
          )
          .join("")}
      </div>
    `
      : "";

  el.innerHTML = `
    <div class="bg-amber-950/90 border-b border-amber-500/50 px-4 sm:px-6 py-3.5 animate-banner-in">
      <div class="max-w-6xl mx-auto">
        ${tabsHtml}
        <div class="flex flex-col md:flex-row items-start md:items-center gap-4">
          ${qrSection}
          <div class="flex-1 min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-300 text-xs font-bold tracking-wide">
                ${icon(ch.challenge_type === "qr_code" ? "qrCode" : "alertTriangle", "w-3.5 h-3.5")}
                ACTION REQUIRED: ${escapeHtml(typeLabel)}
              </span>
              ${
                ch.worker_slot
                  ? `<span class="px-1.5 py-0.5 rounded bg-indigo-500/25 border border-indigo-400/40 text-indigo-200 text-xs font-mono">${escapeHtml(ch.worker_slot)}</span>`
                  : ""
              }
              <span class="text-sm font-mono text-amber-100">${escapeHtml(ch.email || "")}</span>
              <span id="challenge-countdown" class="ml-auto inline-flex items-center gap-1 text-xs font-mono px-2 py-0.5 rounded bg-amber-900/80 text-amber-200 border border-amber-500/40">
                ${icon("clock", "w-3 h-3")}
                <span>${remaining}s left</span>
              </span>
            </div>
            <p class="mt-1.5 text-xs sm:text-sm text-amber-100/90">${escapeHtml(ch.message || "")}</p>
            ${links.length ? `<div class="mt-3 flex flex-wrap items-center gap-2">${links.join("")}</div>` : ""}
          </div>
        </div>
      </div>
    </div>
  `;

  el.querySelectorAll("[data-select-challenge]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeChallengeEmail = btn.getAttribute("data-select-challenge");
      renderChallengeBanner();
    });
  });

  el.querySelector("#focus-challenge-worker-btn")?.addEventListener("click", async (e) => {
    const slotId = e.currentTarget.getAttribute("data-slot");
    try {
      await api.focusWorker(slotId);
      showToast(`Brought ${slotId} Chrome window to front`, "ok");
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  el.querySelector("#copy-deep-link-btn")?.addEventListener("click", () => {
    copyText(ch.deep_link, "Deep link copied");
  });
  el.querySelector("#copy-val-url-btn")?.addEventListener("click", () => {
    copyText(ch.validation_url, "Validation URL copied");
  });
}
