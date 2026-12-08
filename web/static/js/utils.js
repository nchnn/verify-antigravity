/*
 * File: utils.js
 * Shared formatting, toast notifications, confirmation modal, and status badges.
 */

import { icon } from "./icons.js";

export function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function normalizeEmailPreview(raw, defaultDomain = "gmail.com") {
  const cleaned = (raw || "").trim();
  if (!cleaned) return "";
  if (!cleaned.includes("@")) {
    if (/^[^@\s:]+$/.test(cleaned)) {
      return `${cleaned}@${defaultDomain}`;
    }
    return "";
  }
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleaned) ? cleaned : "";
}

export function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  if (mins === 0) return `${rem}s`;
  return `${mins}m ${String(rem).padStart(2, "0")}s`;
}

export function infoHint(tooltip, pos = "top") {
  return `<button type="button" class="inline-flex items-center justify-center w-4 h-4 rounded-full text-theme-muted hover:text-theme-primary transition-colors" data-tooltip="${escapeHtml(tooltip)}" data-tooltip-pos="${pos}" aria-label="${escapeHtml(tooltip)}">${icon("info", "w-3.5 h-3.5")}</button>`;
}

export function setButtonLoading(btn, loading, loadingText = null) {
  if (!btn) return;
  if (loading) {
    if (!btn.dataset.origHtml) {
      btn.dataset.origHtml = btn.innerHTML;
    }
    btn.disabled = true;
    const spinner = icon("loader", "w-3.5 h-3.5 animate-spin-fast");
    btn.innerHTML = loadingText ? `${spinner}<span>${escapeHtml(loadingText)}</span>` : spinner;
  } else {
    btn.disabled = false;
    if (btn.dataset.origHtml) {
      btn.innerHTML = btn.dataset.origHtml;
      delete btn.dataset.origHtml;
    }
  }
}

export function showToast(message, type = "info", duration = 3400) {
  const root = document.getElementById("toast-root");
  if (!root) return;

  const meta = {
    info: {
      cls: "border-indigo-500/40 bg-slate-900/95 text-slate-100",
      iconName: "info",
      iconCls: "text-indigo-400",
    },
    ok: {
      cls: "border-emerald-500/40 bg-emerald-950/95 text-emerald-50",
      iconName: "checkCircle",
      iconCls: "text-emerald-400",
    },
    warn: {
      cls: "border-amber-500/40 bg-amber-950/95 text-amber-50",
      iconName: "alertTriangle",
      iconCls: "text-amber-400",
    },
    error: {
      cls: "border-rose-500/40 bg-rose-950/95 text-rose-50",
      iconName: "xCircle",
      iconCls: "text-rose-400",
    },
  }[type] || {
    cls: "border-indigo-500/40 bg-slate-900/95 text-slate-100",
    iconName: "info",
    iconCls: "text-indigo-400",
  };

  const el = document.createElement("div");
  el.className = `pointer-events-auto animate-toast-in border px-3.5 py-2.5 rounded-xl shadow-xl text-xs sm:text-sm font-medium flex items-start gap-2.5 backdrop-blur-md transition-all duration-200 ${meta.cls}`;
  el.innerHTML = `
    <span class="mt-0.5 ${meta.iconCls}">${icon(meta.iconName, "w-4 h-4")}</span>
    <span class="flex-1 leading-snug">${escapeHtml(message)}</span>
    <button type="button" class="toast-dismiss opacity-60 hover:opacity-100 p-0.5 rounded" aria-label="Dismiss notification">
      ${icon("x", "w-3.5 h-3.5")}
    </button>
  `;

  root.appendChild(el);

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    el.style.opacity = "0";
    el.style.transform = "translateX(16px)";
    setTimeout(() => el.remove(), 200);
  };

  el.querySelector(".toast-dismiss")?.addEventListener("click", dismiss);
  setTimeout(dismiss, duration);
}

export function openConfirmModal({
  title = "Confirm Action",
  message = "Are you sure you want to continue?",
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = false,
} = {}) {
  return new Promise((resolve) => {
    const root = document.getElementById("modal-root");
    if (!root) {
      resolve(window.confirm(message));
      return;
    }

    const prevHtml = root.innerHTML;
    root.innerHTML = `
      <div id="confirm-backdrop" class="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4 animate-modal-backdrop">
        <div class="surface-card w-full max-w-md shadow-2xl overflow-hidden animate-modal-panel" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
          <div class="px-5 py-4 border-b border-theme flex items-center gap-2.5">
            <span class="${danger ? "text-rose-400" : "text-indigo-400"}">
              ${icon(danger ? "alertTriangle" : "info", "w-5 h-5")}
            </span>
            <h3 id="confirm-title" class="text-sm font-semibold text-theme-primary">${escapeHtml(title)}</h3>
          </div>
          <div class="px-5 py-4 text-xs sm:text-sm text-theme-secondary leading-relaxed">
            ${escapeHtml(message)}
          </div>
          <div class="px-5 py-3.5 bg-elevated border-t border-theme flex justify-end gap-2">
            <button type="button" id="confirm-cancel-btn" class="btn-base btn-secondary px-3.5 py-1.5 text-xs">
              ${escapeHtml(cancelLabel)}
            </button>
            <button type="button" id="confirm-ok-btn" class="btn-base px-3.5 py-1.5 text-xs font-semibold ${
              danger
                ? "bg-rose-600 hover:bg-rose-500 text-white border border-rose-500/40"
                : "btn-primary"
            }">
              ${escapeHtml(confirmLabel)}
            </button>
          </div>
        </div>
      </div>
    `;

    const cleanup = (result) => {
      document.removeEventListener("keydown", onKey);
      root.innerHTML = prevHtml;
      resolve(result);
    };

    const onKey = (e) => {
      if (e.key === "Escape") cleanup(false);
    };
    document.addEventListener("keydown", onKey);

    root.querySelector("#confirm-cancel-btn")?.addEventListener("click", () => cleanup(false));
    root.querySelector("#confirm-ok-btn")?.addEventListener("click", () => cleanup(true));
    root.querySelector("#confirm-backdrop")?.addEventListener("click", (e) => {
      if (e.target.id === "confirm-backdrop") cleanup(false);
    });
    root.querySelector("#confirm-ok-btn")?.focus();
  });
}

export async function copyText(text, label = "Copied to clipboard") {
  try {
    await navigator.clipboard.writeText(text);
    showToast(label, "ok");
  } catch {
    showToast("Clipboard copy failed", "error");
  }
}

export function playAlertChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [523.25, 659.25].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + i * 0.14);
      gain.gain.setValueAtTime(0.08, now + i * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.14 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.14);
      osc.stop(now + i * 0.14 + 0.26);
    });
  } catch {
    // Ignore audio context restriction errors
  }
}

export function sendDesktopNotification(title, body) {
  try {
    if (!("Notification" in window)) return;
    if (Notification.permission === "granted") {
      new Notification(title, { body });
    }
  } catch {
    // Ignore notification errors
  }
}

export const STATUS_META = {
  SUCCESS_VERIFIED: {
    label: "SUCCESS_VERIFIED",
    icon: "checkCircle",
    cls: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30",
  },
  ALREADY_VERIFIED: {
    label: "ALREADY_VERIFIED",
    icon: "shieldCheck",
    cls: "bg-teal-500/15 text-teal-500 border-teal-500/30",
  },
  ACCESS_FORBIDDEN: {
    label: "ACCESS_FORBIDDEN",
    icon: "shieldAlert",
    cls: "bg-rose-500/15 text-rose-500 border-rose-500/30",
  },
  CHALLENGE_REQUIRED: {
    label: "CHALLENGE_REQUIRED",
    icon: "alertTriangle",
    cls: "bg-amber-500/15 text-amber-500 border-amber-500/30",
  },
  VALIDATION_REQUIRED: {
    label: "VALIDATION_REQUIRED",
    icon: "alertTriangle",
    cls: "bg-orange-500/15 text-orange-500 border-orange-500/30",
  },
  INVALID_CREDENTIALS: {
    label: "INVALID_CREDENTIALS",
    icon: "xCircle",
    cls: "bg-red-500/15 text-red-500 border-red-500/30",
  },
  SKIPPED_NO_PASSWORD: {
    label: "SKIPPED_NO_PASSWORD",
    icon: "lock",
    cls: "bg-slate-500/15 text-slate-400 border-slate-500/30",
  },
  ERROR: {
    label: "ERROR",
    icon: "xCircle",
    cls: "bg-red-600/20 text-red-500 border-red-500/40",
  },
};

export function statusBadgeHtml(status) {
  const meta = STATUS_META[status] || {
    label: status || "UNKNOWN",
    icon: "info",
    cls: "bg-slate-500/15 text-theme-secondary border-theme",
  };
  return `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-mono font-medium border ${meta.cls}">${icon(meta.icon, "w-3 h-3")}${escapeHtml(meta.label)}</span>`;
}
