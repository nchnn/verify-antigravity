/*
 * File: SettingsPage.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Live .env Settings editor with section jump pills, info hints, and translucent sticky save bar.
 */

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Chrome,
  Clock,
  Cpu,
  Database,
  Info,
  Loader2,
  Lock,
  Save,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api.js";
import { useAppStore } from "../lib/useAppStore.jsx";
import { Button } from "../components/ui/Button.jsx";
import { InfoHint } from "../components/ui/InfoHint.jsx";

const SECTIONS = [
  { id: "sec-creds", label: "Credentials", icon: Lock },
  { id: "sec-workers", label: "Workers", icon: Cpu },
  { id: "sec-browser", label: "Browser", icon: Chrome },
  { id: "sec-timeouts", label: "Timeouts", icon: Clock },
  { id: "sec-9router", label: "9router", icon: Database },
];

export function SettingsPage() {
  const { settings, refreshSettings, refreshHealth } = useAppStore();

  const [form, setForm] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setForm({
      default_account_password: "",
      ag_client_id: "",
      ag_client_secret: "",
      max_concurrent_workers: settings.max_concurrent_workers ?? 1,
      browser_window_mode: settings.browser_window_mode || "background",
      worker_stagger_seconds: settings.worker_stagger_seconds ?? 1.5,
      auto_focus_on_challenge: settings.auto_focus_on_challenge !== false,
      keep_awake_during_run: settings.keep_awake_during_run !== false,
      antigravity_portal_url: settings.antigravity_portal_url || "",
      chrome_version_main: settings.chrome_version_main ?? "",
      browser_headless: Boolean(settings.browser_headless),
      persistent_profiles: Boolean(settings.persistent_profiles),
      auto_clean_profile_caches: settings.auto_clean_profile_caches !== false,
      extract_tokens: Boolean(settings.extract_tokens),
      page_timeout_seconds: settings.page_timeout_seconds ?? 30,
      action_delay_seconds: settings.action_delay_seconds ?? 0.8,
      chrome_launch_timeout_seconds: settings.chrome_launch_timeout_seconds ?? 60,
      max_retries_per_account: settings.max_retries_per_account ?? 2,
      challenge_timeout_seconds: settings.challenge_timeout_seconds ?? 120,
      phone_validation_timeout_seconds: settings.phone_validation_timeout_seconds ?? 120,
      nine_router_db_path: settings.nine_router_db_path || "",
      auto_register_9router: Boolean(settings.auto_register_9router),
    });
    setDirty(false);
  }, [settings]);

  if (!settings || !form) {
    return (
      <div className="max-w-4xl mx-auto p-6 text-sm text-theme-muted flex items-center gap-2">
        <Loader2 className="w-4 h-4 va-spin" aria-hidden="true" />
        <span>Loading settings...</span>
      </div>
    );
  }

  const updateField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const chromeVerRaw = String(form.chrome_version_main).trim();

    const payload = {
      antigravity_portal_url: form.antigravity_portal_url.trim(),
      browser_headless: form.browser_headless,
      browser_window_mode: form.browser_window_mode,
      max_concurrent_workers: Number(form.max_concurrent_workers),
      worker_stagger_seconds: Number(form.worker_stagger_seconds),
      auto_focus_on_challenge: form.auto_focus_on_challenge,
      keep_awake_during_run: form.keep_awake_during_run,
      persistent_profiles: form.persistent_profiles,
      auto_clean_profile_caches: form.auto_clean_profile_caches,
      extract_tokens: form.extract_tokens,
      page_timeout_seconds: Number(form.page_timeout_seconds),
      action_delay_seconds: Number(form.action_delay_seconds),
      chrome_launch_timeout_seconds: Number(form.chrome_launch_timeout_seconds),
      max_retries_per_account: Number(form.max_retries_per_account),
      challenge_timeout_seconds: Number(form.challenge_timeout_seconds),
      phone_validation_timeout_seconds: Number(form.phone_validation_timeout_seconds),
      auto_register_9router: form.auto_register_9router,
      nine_router_db_path: form.nine_router_db_path.trim(),
    };

    if (chromeVerRaw) {
      payload.chrome_version_main = Number(chromeVerRaw);
    } else {
      payload.clear_chrome_version_main = true;
    }

    if (form.default_account_password) {
      payload.default_account_password = form.default_account_password;
    }
    if (form.ag_client_id) payload.ag_client_id = form.ag_client_id;
    if (form.ag_client_secret) payload.ag_client_secret = form.ag_client_secret;

    setSaving(true);
    try {
      await api.updateSettings(payload);
      setDirty(false);
      await Promise.all([refreshSettings(), refreshHealth()]);
      toast.success("Settings saved and reloaded");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-20">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-theme-primary tracking-tight">Settings (.env)</h1>
          <p className="text-xs text-theme-secondary mt-0.5">
            Changes write safely to .env and reload settings immediately without restarting
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {SECTIONS.map((sec) => {
            const SecIcon = sec.icon;
            return (
              <Button
                key={sec.id}
                variant="secondary"
                size="xs"
                onClick={() =>
                  document.getElementById(sec.id)?.scrollIntoView({
                    behavior: "smooth",
                    block: "start",
                  })
                }
              >
                <SecIcon className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                <span>{sec.label}</span>
              </Button>
            );
          })}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Credentials */}
        <section id="sec-creds" className="va-card p-5 space-y-4">
          <h2 className="text-sm font-semibold text-theme-primary border-b border-theme pb-2 flex items-center gap-2">
            <Lock className="w-4 h-4 text-accent" aria-hidden="true" />
            <span>Credentials & OAuth (Write-Only)</span>
            <InfoHint text="Existing secret values are never sent back to the browser. Leave blank to keep current values." />
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-theme-secondary mb-1 break-all">
                DEFAULT_ACCOUNT_PASSWORD{" "}
                <span className="font-mono text-theme-muted ml-1">
                  {settings.default_account_password_configured
                    ? `(${settings.default_account_password_masked})`
                    : "(not set)"}
                </span>
              </label>
              <input
                type="password"
                placeholder="Leave blank to keep existing"
                value={form.default_account_password}
                onChange={(e) => updateField("default_account_password", e.target.value)}
                className="va-input w-full rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs text-theme-secondary mb-1 break-all">
                AG_CLIENT_ID{" "}
                <span className="font-mono text-theme-muted ml-1">
                  {settings.ag_client_id_configured
                    ? `(${settings.ag_client_id_masked})`
                    : "(not set)"}
                </span>
              </label>
              <input
                type="password"
                placeholder="Leave blank to keep existing"
                value={form.ag_client_id}
                onChange={(e) => updateField("ag_client_id", e.target.value)}
                className="va-input w-full rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs text-theme-secondary mb-1 break-all">
                AG_CLIENT_SECRET{" "}
                <span className="font-mono text-theme-muted ml-1">
                  {settings.ag_client_secret_configured
                    ? `(${settings.ag_client_secret_masked})`
                    : "(not set)"}
                </span>
              </label>
              <input
                type="password"
                placeholder="Leave blank to keep existing"
                value={form.ag_client_secret}
                onChange={(e) => updateField("ag_client_secret", e.target.value)}
                className="va-input w-full rounded-lg px-3 py-2 text-sm"
              />
            </div>
          </div>
        </section>

        {/* Workers */}
        <section id="sec-workers" className="va-card p-5 space-y-4">
          <h2 className="text-sm font-semibold text-theme-primary border-b border-theme pb-2 flex items-center gap-2">
            <Cpu className="w-4 h-4 text-accent" aria-hidden="true" />
            <span>Parallel Workers & Background Execution</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="flex items-center gap-1.5 text-xs text-theme-secondary mb-1">
                <span>MAX_CONCURRENT_WORKERS (1-10)</span>
                <InfoHint text="Uses ~400-600MB RAM per active Chrome worker" />
              </label>
              <input
                type="number"
                min={1}
                max={10}
                value={form.max_concurrent_workers}
                onChange={(e) => updateField("max_concurrent_workers", e.target.value)}
                className="va-input w-full rounded-lg px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs text-theme-secondary mb-1">
                <span>BROWSER_WINDOW_MODE</span>
                <InfoHint text="Background runs Chrome off-screen without occlusion throttling" />
              </label>
              <select
                value={form.browser_window_mode}
                onChange={(e) => updateField("browser_window_mode", e.target.value)}
                className="va-input w-full rounded-lg px-3 py-2 text-sm"
              >
                <option value="background">Background / Off-Screen</option>
                <option value="tiled">Tiled Grid</option>
                <option value="normal">Normal</option>
                <option value="headless">Headless (Detection Risk)</option>
              </select>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs text-theme-secondary mb-1">
                <span>WORKER_STAGGER_SECONDS</span>
                <InfoHint text="Delay between launching parallel Chrome workers to reduce CPU spikes" />
              </label>
              <input
                type="number"
                step="0.1"
                min={0}
                max={30}
                value={form.worker_stagger_seconds}
                onChange={(e) => updateField("worker_stagger_seconds", e.target.value)}
                className="va-input w-full rounded-lg px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-col gap-2.5 pt-1 text-xs text-theme-secondary">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.auto_focus_on_challenge}
                onChange={(e) => updateField("auto_focus_on_challenge", e.target.checked)}
              />
              <span>
                AUTO_FOCUS_ON_CHALLENGE: Bring Chrome to front only when human verification (QR/CAPTCHA/Phone) is required
              </span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.keep_awake_during_run}
                onChange={(e) => updateField("keep_awake_during_run", e.target.checked)}
              />
              <span>
                KEEP_AWAKE_DURING_RUN: Prevent PC sleep during runs while allowing display to turn off
              </span>
            </label>
          </div>
        </section>

        {/* Browser */}
        <section id="sec-browser" className="va-card p-5 space-y-4">
          <h2 className="text-sm font-semibold text-theme-primary border-b border-theme pb-2 flex items-center gap-2">
            <Chrome className="w-4 h-4 text-accent" aria-hidden="true" />
            <span>Browser & Behavior</span>
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-theme-secondary mb-1">
                ANTIGRAVITY_PORTAL_URL
              </label>
              <input
                type="text"
                value={form.antigravity_portal_url}
                onChange={(e) => updateField("antigravity_portal_url", e.target.value)}
                className="va-input w-full rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs text-theme-secondary mb-1">
                <span>CHROME_VERSION_MAIN</span>
                <InfoHint text="Leave blank to auto-detect your installed Chrome major version" />
              </label>
              <input
                type="number"
                min={70}
                max={300}
                placeholder="Auto-detect"
                value={form.chrome_version_main}
                onChange={(e) => updateField("chrome_version_main", e.target.value)}
                className="va-input w-full rounded-lg px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-5 pt-1 text-xs text-theme-secondary">
            <label
              className="flex items-center gap-2 cursor-pointer"
              title="Legacy headless flag (higher bot-detection risk)"
            >
              <input
                type="checkbox"
                checked={form.browser_headless}
                onChange={(e) => updateField("browser_headless", e.target.checked)}
              />
              <span>BROWSER_HEADLESS</span>
            </label>

            <label
              className="flex items-center gap-2 cursor-pointer"
              title="Reuse Chrome profile directories under chrome_profiles/"
            >
              <input
                type="checkbox"
                checked={form.persistent_profiles}
                onChange={(e) => updateField("persistent_profiles", e.target.checked)}
              />
              <span>PERSISTENT_PROFILES</span>
            </label>

            <label
              className="flex items-center gap-2 cursor-pointer"
              title="Automatically strip non-essential Chrome caches & downloaded components after closing a profile (keeps Google login cookies intact)"
            >
              <input
                type="checkbox"
                checked={form.auto_clean_profile_caches}
                onChange={(e) => updateField("auto_clean_profile_caches", e.target.checked)}
              />
              <span>AUTO_CLEAN_PROFILE_CACHES</span>
            </label>

            <label
              className="flex items-center gap-2 cursor-pointer"
              title="Extract OAuth tokens and cookies after verification"
            >
              <input
                type="checkbox"
                checked={form.extract_tokens}
                onChange={(e) => updateField("extract_tokens", e.target.checked)}
              />
              <span>EXTRACT_TOKENS</span>
            </label>
          </div>
        </section>

        {/* Timeouts */}
        <section id="sec-timeouts" className="va-card p-5 space-y-4">
          <h2 className="text-sm font-semibold text-theme-primary border-b border-theme pb-2 flex items-center gap-2">
            <Clock className="w-4 h-4 text-accent" aria-hidden="true" />
            <span>Timeouts & Retries</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-theme-secondary mb-1">
                PAGE_TIMEOUT_SECONDS
              </label>
              <input
                type="number"
                min={5}
                max={300}
                value={form.page_timeout_seconds}
                onChange={(e) => updateField("page_timeout_seconds", e.target.value)}
                className="va-input w-full rounded-lg px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-theme-secondary mb-1">
                ACTION_DELAY_SECONDS
              </label>
              <input
                type="number"
                step="0.1"
                min={0}
                max={30}
                value={form.action_delay_seconds}
                onChange={(e) => updateField("action_delay_seconds", e.target.value)}
                className="va-input w-full rounded-lg px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-theme-secondary mb-1">
                CHROME_LAUNCH_TIMEOUT
              </label>
              <input
                type="number"
                min={10}
                max={300}
                value={form.chrome_launch_timeout_seconds}
                onChange={(e) => updateField("chrome_launch_timeout_seconds", e.target.value)}
                className="va-input w-full rounded-lg px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-theme-secondary mb-1">
                MAX_RETRIES_PER_ACCOUNT
              </label>
              <input
                type="number"
                min={1}
                max={10}
                value={form.max_retries_per_account}
                onChange={(e) => updateField("max_retries_per_account", e.target.value)}
                className="va-input w-full rounded-lg px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-theme-secondary mb-1">
                CHALLENGE_TIMEOUT_SECONDS
              </label>
              <input
                type="number"
                min={15}
                max={1800}
                value={form.challenge_timeout_seconds}
                onChange={(e) => updateField("challenge_timeout_seconds", e.target.value)}
                className="va-input w-full rounded-lg px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-theme-secondary mb-1">
                PHONE_VALIDATION_TIMEOUT_SECONDS
              </label>
              <input
                type="number"
                min={15}
                max={1800}
                value={form.phone_validation_timeout_seconds}
                onChange={(e) =>
                  updateField("phone_validation_timeout_seconds", e.target.value)
                }
                className="va-input w-full rounded-lg px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
          </div>
        </section>

        {/* 9router */}
        <section id="sec-9router" className="va-card p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-theme pb-2">
            <h2 className="text-sm font-semibold text-theme-primary flex items-center gap-2">
              <Database className="w-4 h-4 text-accent" aria-hidden="true" />
              <span>9router Integration</span>
            </h2>
            <span
              className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border ${
                settings.ninerouter_db_available
                  ? "bg-emerald-500/12 text-emerald-400 border-emerald-500/25"
                  : "bg-rose-500/12 text-rose-400 border-rose-500/25"
              }`}
            >
              {settings.ninerouter_db_available ? (
                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
              ) : (
                <XCircle className="w-3 h-3" aria-hidden="true" />
              )}
              <span>{settings.ninerouter_db_available ? "DB Validated" : "DB Not Found"}</span>
            </span>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs text-theme-secondary mb-1">NINEROUTER_DB_PATH</label>
              <input
                type="text"
                value={form.nine_router_db_path}
                onChange={(e) => updateField("nine_router_db_path", e.target.value)}
                className="va-input w-full rounded-lg px-3 py-2 text-sm font-mono"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-theme-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={form.auto_register_9router}
                onChange={(e) => updateField("auto_register_9router", e.target.checked)}
              />
              <span>AUTO_REGISTER_9ROUTER</span>
            </label>
          </div>
        </section>

        {/* Translucent Sticky Save Bar */}
        <div className="sticky bottom-3 z-20 va-glass border border-indigo-500/30 rounded-xl px-4 py-3 flex items-center justify-between gap-3 shadow-xl">
          <span className="text-xs flex items-center gap-2">
            {dirty ? (
              <>
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                <span className="text-amber-400 font-medium">Unsaved changes</span>
              </>
            ) : (
              <>
                <Info className="w-3.5 h-3.5 text-theme-muted" aria-hidden="true" />
                <span className="text-theme-secondary">All settings synced with .env</span>
              </>
            )}
          </span>

          <Button
            type="submit"
            variant="primary"
            size="md"
            loading={saving}
            loadingText="Saving..."
            className="px-5 font-semibold"
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            <span>Save & Reload Settings</span>
          </Button>
        </div>
      </form>
    </div>
  );
}
