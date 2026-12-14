/*
 * File: utils.js
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Shared formatting, clipboard, audio/notification helpers, and status badge metadata.
 */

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

export async function copyTextToClipboard(text) {
  await navigator.clipboard.writeText(text);
}

export const STATUS_META = {
  SUCCESS_VERIFIED: {
    label: "SUCCESS_VERIFIED",
    iconName: "checkCircle",
    cls: "bg-emerald-500/12 text-emerald-400 border-emerald-500/25",
  },
  ALREADY_VERIFIED: {
    label: "ALREADY_VERIFIED",
    iconName: "shieldCheck",
    cls: "bg-teal-500/12 text-teal-400 border-teal-500/25",
  },
  ACCESS_FORBIDDEN: {
    label: "ACCESS_FORBIDDEN",
    iconName: "shieldAlert",
    cls: "bg-rose-500/12 text-rose-400 border-rose-500/25",
  },
  CHALLENGE_REQUIRED: {
    label: "CHALLENGE_REQUIRED",
    iconName: "alertTriangle",
    cls: "bg-amber-500/12 text-amber-400 border-amber-500/25",
  },
  VALIDATION_REQUIRED: {
    label: "VALIDATION_REQUIRED",
    iconName: "alertTriangle",
    cls: "bg-orange-500/12 text-orange-400 border-orange-500/25",
  },
  INVALID_CREDENTIALS: {
    label: "INVALID_CREDENTIALS",
    iconName: "xCircle",
    cls: "bg-red-500/12 text-red-400 border-red-500/25",
  },
  SKIPPED_NO_PASSWORD: {
    label: "SKIPPED_NO_PASSWORD",
    iconName: "lock",
    cls: "bg-zinc-500/15 text-theme-secondary border-theme",
  },
  ERROR: {
    label: "ERROR",
    iconName: "xCircle",
    cls: "bg-red-500/15 text-red-400 border-red-500/35",
  },
};
