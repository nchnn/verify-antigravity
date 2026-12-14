/*
 * File: api.js
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * REST API client and WebSocket event stream helper.
 */

async function request(path, options = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { detail: text };
  }
  if (!res.ok) {
    throw new Error(data?.detail || `HTTP ${res.status}`);
  }
  return data;
}

export const api = {
  getHealth: () => request("/api/health"),
  getAccounts: () => request("/api/accounts"),
  addAccount: (payload) =>
    request("/api/accounts", { method: "POST", body: JSON.stringify(payload) }),
  addAccountsBulk: (rawText) =>
    request("/api/accounts/bulk", { method: "POST", body: JSON.stringify({ raw_text: rawText }) }),
  updateAccount: (email, payload) =>
    request(`/api/accounts/${encodeURIComponent(email)}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteAccount: (email) =>
    request(`/api/accounts/${encodeURIComponent(email)}`, { method: "DELETE" }),
  bulkDeleteAccounts: (emails) =>
    request("/api/accounts/bulk-delete", { method: "POST", body: JSON.stringify({ emails }) }),

  getRunStatus: () => request("/api/runs/status"),
  startRun: (payload) =>
    request("/api/runs/start", { method: "POST", body: JSON.stringify(payload) }),
  stopRun: () => request("/api/runs/stop", { method: "POST" }),
  focusWorker: (slotId) =>
    request(`/api/runs/workers/${encodeURIComponent(slotId)}/focus`, { method: "POST" }),
  hideWorker: (slotId) =>
    request(`/api/runs/workers/${encodeURIComponent(slotId)}/hide`, { method: "POST" }),
  killChrome: () => request("/api/system/kill-chrome", { method: "POST" }),

  getTokens: () => request("/api/tokens"),
  revealToken: (email) => request(`/api/tokens/${encodeURIComponent(email)}/reveal`),
  validateToken: (email) =>
    request(`/api/tokens/${encodeURIComponent(email)}/validate`, { method: "POST" }),
  refreshToken: (email) =>
    request(`/api/tokens/${encodeURIComponent(email)}/refresh`, { method: "POST" }),
  bulkTokenHealthCheck: () => request("/api/tokens/health-check", { method: "POST" }),
  queueFlaggedTokens: (emails) =>
    request("/api/tokens/queue-flagged", { method: "POST", body: JSON.stringify({ emails }) }),
  setNineRouterActive: (emails, isActive) =>
    request("/api/tokens/9router-active", {
      method: "POST",
      body: JSON.stringify({ emails, is_active: isActive }),
    }),
  syncTokenTo9Router: (email) =>
    request(`/api/tokens/${encodeURIComponent(email)}/sync-9router`, { method: "POST" }),

  getAudit: (historyId = null) =>
    request(historyId ? `/api/audit?history_id=${encodeURIComponent(historyId)}` : "/api/audit"),

  getProfiles: () => request("/api/profiles"),
  extractProfileDpapi: (name) =>
    request(`/api/profiles/${encodeURIComponent(name)}/extract-dpapi`, { method: "POST" }),
  cleanProfileCaches: (name) =>
    request(`/api/profiles/${encodeURIComponent(name)}/clean-caches`, { method: "POST" }),
  cleanAllProfileCaches: (names = null) =>
    request("/api/profiles/clean-caches", {
      method: "POST",
      body: JSON.stringify(names && names.length ? { names } : {}),
    }),
  deleteProfile: (name) =>
    request(`/api/profiles/${encodeURIComponent(name)}`, { method: "DELETE" }),
  bulkDeleteProfiles: (names) =>
    request("/api/profiles/bulk-delete", { method: "POST", body: JSON.stringify({ names }) }),

  getSettings: () => request("/api/settings"),
  updateSettings: (payload) =>
    request("/api/settings", { method: "PUT", body: JSON.stringify(payload) }),
};

export function connectWebSocket(onMessage, onStatusChange) {
  let ws = null;
  let pingTimer = null;
  let reconnectTimer = null;
  let closedByClient = false;

  function connect() {
    if (closedByClient) return;
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const url = `${proto}//${window.location.host}/ws/events`;
    ws = new WebSocket(url);

    ws.onopen = () => {
      onStatusChange?.(true);
      if (pingTimer) clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send("ping");
        }
      }, 20000);
    };

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg && msg.type !== "pong") {
          onMessage?.(msg);
        }
      } catch {
        // Ignore malformed messages
      }
    };

    ws.onclose = () => {
      onStatusChange?.(false);
      if (pingTimer) clearInterval(pingTimer);
      if (!closedByClient) {
        reconnectTimer = setTimeout(connect, 2000);
      }
    };
  }

  connect();

  return () => {
    closedByClient = true;
    if (pingTimer) clearInterval(pingTimer);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (ws) ws.close();
  };
}
