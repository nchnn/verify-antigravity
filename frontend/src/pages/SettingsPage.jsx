/*
 * File: SettingsPage.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-16 12:35 AM
 * Live .env Settings editor with Linear/macOS grouped rows, tactile switches,
 * unit-suffixed numeric inputs, and origin-aware .env key tooltips.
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
  RotateCcw,
  Save,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api.js";
import { useAppStore } from "../lib/useAppStore.jsx";
import { Button } from "../components/ui/Button.jsx";
import { InfoHint } from "../components/ui/InfoHint.jsx";
import { AppTooltip } from "../components/ui/Tooltip.jsx";

const SECTIONS = [
  { id: "sec-creds", label: "Credentials", icon: Lock },
  { id: "sec-workers", label: "Workers", icon: Cpu },
  { id: "sec-browser", label: "Browser", icon: Chrome },
  { id: "sec-timeouts", label: "Timeouts", icon: Clock },
  { id: "sec-9router", label: "9router", icon: Database },
];

function buildFormState(settings) {
  return {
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
  };
}

function SettingGroup({ id, icon: Icon, title, description, badge = null, children }) {
  return (
    <section id={id} className="scroll-mt-4">
      <div className="mb-2.5 px-1 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-[13px] font-semibold tracking-[-0.01em] text-theme-primary flex items-center gap-2">
            <Icon className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
            <span>{title}</span>
          </h2>
          {description && (
            <p className="text-xs text-theme-muted mt-0.5 leading-relaxed">{description}</p>
          )}
        </div>
        {badge && <div className="shrink-0">{badge}</div>}
      </div>
      <div className="va-card overflow-hidden divide-theme">{children}</div>
    </section>
  );
}

function SettingRow({ label, envKey, helper, badge = null, control }) {
  return (
    <div className="va-setting-row flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-8 px-5 py-3.5">
      <div className="min-w-0 flex-1 overflow-hidden">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[13px] font-medium text-theme-primary">{label}</span>
          {badge}
          {envKey && <InfoHint text={`.env key: ${envKey}`} />}
        </div>
        {helper && (
          <p className="text-xs text-theme-muted leading-relaxed mt-0.5">{helper}</p>
        )}
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  );
}

function ToggleSwitch({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="va-switch"
    >
      <span className="va-switch-thumb" />
    </button>
  );
}

function UnitNumberInput({ value, onChange, unit, min, max, step, placeholder }) {
  return (
    <div className="va-input-group w-full sm:w-32 px-3 py-1.5">
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        placeholder={placeholder}
        value={value}
        onChange={onChange}
        className="w-full min-w-0 bg-transparent text-right font-mono tabular-nums text-sm text-theme-primary placeholder:text-theme-muted focus:outline-none"
      />
      {unit && (
        <span className="font-mono text-[11px] text-theme-muted select-none ml-2 shrink-0">
          {unit}
        </span>
      )}
    </div>
  );
}

function SecretStatusBadge({ configured, masked }) {
  const pill = (
    <span
      className={`inline-flex items-center whitespace-nowrap shrink-0 text-[10.5px] font-medium px-2 py-0.5 rounded-full border ${
        configured
          ? "bg-emerald-500/12 text-emerald-400 border-emerald-500/25"
          : "bg-elevated text-theme-muted border-theme"
      }`}
    >
      {configured ? "Configured" : "Not set"}
    </span>
  );

  if (!configured) return pill;

  return (
    <AppTooltip content={masked ? `Masked value: ${masked}` : "Configured in .env"}>
      {pill}
    </AppTooltip>
  );
}

export function SettingsPage() {
  const { settings, refreshSettings, refreshHealth } = useAppStore();

  const [form, setForm] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setForm(buildFormState(settings));
    setDirty(false);
  }, [settings]);

  if (!settings || !form) {
    return (
      <div className="max-w-3xl mx-auto p-6 text-sm text-theme-muted flex items-center gap-2">
        <Loader2 className="w-4 h-4 va-spin" aria-hidden="true" />
        <span>Loading settings...</span>
      </div>
    );
  }

  const updateField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  const handleReset = () => {
    setForm(buildFormState(settings));
    setDirty(false);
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
    <div className="max-w-3xl mx-auto space-y-8 pb-10">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-theme-primary tracking-[-0.02em]">
            Settings (.env)
          </h1>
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

      <form onSubmit={handleSubmit} className="space-y-8">
        {/* Credentials */}
        <SettingGroup
          id="sec-creds"
          icon={Lock}
          title="Credentials & OAuth"
          description="Default login credentials and Google OAuth client keys. Existing secrets are never sent back to the browser — leave blank to keep current values."
          badge={
            <span className="text-[11px] px-2 py-0.5 rounded-full border border-theme bg-elevated text-theme-muted">
              Write-Only
            </span>
          }
        >
          <SettingRow
            label="Default Account Password"
            envKey="DEFAULT_ACCOUNT_PASSWORD"
            helper="Fallback password used for accounts in accounts.txt that do not specify their own password."
            badge={
              <SecretStatusBadge
                configured={settings.default_account_password_configured}
                masked={settings.default_account_password_masked}
              />
            }
            control={
              <input
                type="password"
                placeholder="Leave blank to keep existing"
                value={form.default_account_password}
                onChange={(e) => updateField("default_account_password", e.target.value)}
                className="va-input w-full sm:w-64 rounded-lg px-3 py-1.5 text-sm"
              />
            }
          />

          <SettingRow
            label="Antigravity OAuth Client ID"
            envKey="AG_CLIENT_ID"
            helper="Google Cloud OAuth client ID used when exchanging authorization codes for Antigravity tokens."
            badge={
              <SecretStatusBadge
                configured={settings.ag_client_id_configured}
                masked={settings.ag_client_id_masked}
              />
            }
            control={
              <input
                type="password"
                placeholder="Leave blank to keep existing"
                value={form.ag_client_id}
                onChange={(e) => updateField("ag_client_id", e.target.value)}
                className="va-input w-full sm:w-64 rounded-lg px-3 py-1.5 text-sm"
              />
            }
          />

          <SettingRow
            label="Antigravity OAuth Client Secret"
            envKey="AG_CLIENT_SECRET"
            helper="Matching Google Cloud OAuth client secret paired with AG_CLIENT_ID for token extraction and refresh."
            badge={
              <SecretStatusBadge
                configured={settings.ag_client_secret_configured}
                masked={settings.ag_client_secret_masked}
              />
            }
            control={
              <input
                type="password"
                placeholder="Leave blank to keep existing"
                value={form.ag_client_secret}
                onChange={(e) => updateField("ag_client_secret", e.target.value)}
                className="va-input w-full sm:w-64 rounded-lg px-3 py-1.5 text-sm"
              />
            }
          />
        </SettingGroup>

        {/* Workers */}
        <SettingGroup
          id="sec-workers"
          icon={Cpu}
          title="Parallel Workers & Execution"
          description="Control how many Chrome instances run at once, how their windows behave, and power management during runs."
        >
          <SettingRow
            label="Max Concurrent Workers"
            envKey="MAX_CONCURRENT_WORKERS"
            helper="Number of Chrome browsers running in parallel (1–10). Each worker uses ~400–600 MB RAM."
            control={
              <UnitNumberInput
                min={1}
                max={10}
                unit="workers"
                value={form.max_concurrent_workers}
                onChange={(e) => updateField("max_concurrent_workers", e.target.value)}
              />
            }
          />

          <SettingRow
            label="Browser Window Mode"
            envKey="BROWSER_WINDOW_MODE"
            helper="Background runs Chrome off-screen without throttling; Tiled arranges parallel windows in a grid."
            control={
              <select
                value={form.browser_window_mode}
                onChange={(e) => updateField("browser_window_mode", e.target.value)}
                className="va-input w-full sm:w-64 rounded-lg px-3 py-1.5 text-sm"
              >
                <option value="background">Background / Off-Screen</option>
                <option value="tiled">Tiled Grid</option>
                <option value="normal">Normal</option>
                <option value="headless">Headless (Detection Risk)</option>
              </select>
            }
          />

          <SettingRow
            label="Worker Stagger Delay"
            envKey="WORKER_STAGGER_SECONDS"
            helper="Wait time between launching each parallel Chrome worker to reduce CPU and disk spikes at startup."
            control={
              <UnitNumberInput
                min={0}
                max={30}
                step="0.1"
                unit="sec"
                value={form.worker_stagger_seconds}
                onChange={(e) => updateField("worker_stagger_seconds", e.target.value)}
              />
            }
          />

          <SettingRow
            label="Auto-Focus on Human Challenge"
            envKey="AUTO_FOCUS_ON_CHALLENGE"
            helper="Brings Chrome to the front only when manual action (QR, CAPTCHA, or phone verification) is required."
            control={
              <ToggleSwitch
                checked={form.auto_focus_on_challenge}
                onChange={(val) => updateField("auto_focus_on_challenge", val)}
                label="Auto-Focus on Human Challenge"
              />
            }
          />

          <SettingRow
            label="Keep PC Awake During Run"
            envKey="KEEP_AWAKE_DURING_RUN"
            helper="Prevents Windows from sleeping while a run is active while still allowing your display to turn off."
            control={
              <ToggleSwitch
                checked={form.keep_awake_during_run}
                onChange={(val) => updateField("keep_awake_during_run", val)}
                label="Keep PC Awake During Run"
              />
            }
          />
        </SettingGroup>

        {/* Browser */}
        <SettingGroup
          id="sec-browser"
          icon={Chrome}
          title="Browser & Profile Behavior"
          description="Configure the target portal URL, Chrome version override, profile caching, and post-login token extraction."
        >
          <SettingRow
            label="Antigravity Portal URL"
            envKey="ANTIGRAVITY_PORTAL_URL"
            helper="Target Antigravity URL opened after Google sign-in to verify account access and complete OAuth."
            control={
              <input
                type="text"
                value={form.antigravity_portal_url}
                onChange={(e) => updateField("antigravity_portal_url", e.target.value)}
                className="va-input w-full sm:w-64 rounded-lg px-3 py-1.5 text-sm"
              />
            }
          />

          <SettingRow
            label="Chrome Major Version"
            envKey="CHROME_VERSION_MAIN"
            helper="Pin a specific ChromeDriver major version (e.g. 131). Leave blank to auto-detect your installed Chrome."
            control={
              <UnitNumberInput
                min={70}
                max={300}
                placeholder="Auto"
                unit="ver"
                value={form.chrome_version_main}
                onChange={(e) => updateField("chrome_version_main", e.target.value)}
              />
            }
          />

          <SettingRow
            label="Legacy Headless Mode"
            envKey="BROWSER_HEADLESS"
            badge={
              <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30">
                Detection Risk
              </span>
            }
            helper="Runs Chrome without a visible window. Higher risk of triggering Google bot detection — prefer Background mode."
            control={
              <ToggleSwitch
                checked={form.browser_headless}
                onChange={(val) => updateField("browser_headless", val)}
                label="Legacy Headless Mode"
              />
            }
          />

          <SettingRow
            label="Persistent Chrome Profiles"
            envKey="PERSISTENT_PROFILES"
            helper="Saves and reuses per-account Chrome profile folders in chrome_profiles/ so login sessions persist across runs."
            control={
              <ToggleSwitch
                checked={form.persistent_profiles}
                onChange={(val) => updateField("persistent_profiles", val)}
                label="Persistent Chrome Profiles"
              />
            }
          />

          <SettingRow
            label="Auto-Clean Profile Caches"
            envKey="AUTO_CLEAN_PROFILE_CACHES"
            helper="Strips non-essential Chrome caches and downloaded components when closing a profile while keeping Google cookies intact."
            control={
              <ToggleSwitch
                checked={form.auto_clean_profile_caches}
                onChange={(val) => updateField("auto_clean_profile_caches", val)}
                label="Auto-Clean Profile Caches"
              />
            }
          />

          <SettingRow
            label="Extract OAuth Tokens"
            envKey="EXTRACT_TOKENS"
            helper="Automatically extracts Antigravity OAuth tokens and session cookies after verification and saves them locally."
            control={
              <ToggleSwitch
                checked={form.extract_tokens}
                onChange={(val) => updateField("extract_tokens", val)}
                label="Extract OAuth Tokens"
              />
            }
          />
        </SettingGroup>

        {/* Timeouts */}
        <SettingGroup
          id="sec-timeouts"
          icon={Clock}
          title="Timeouts & Retries"
          description="Fine-tune how long the automation waits for pages, Chrome startup, and manual verification prompts before timing out."
        >
          <SettingRow
            label="Page Load Timeout"
            envKey="PAGE_TIMEOUT_SECONDS"
            helper="Max seconds to wait for a webpage or expected element to load before marking the step timed out."
            control={
              <UnitNumberInput
                min={5}
                max={300}
                unit="sec"
                value={form.page_timeout_seconds}
                onChange={(e) => updateField("page_timeout_seconds", e.target.value)}
              />
            }
          />

          <SettingRow
            label="Action Delay"
            envKey="ACTION_DELAY_SECONDS"
            helper="Pause between automated clicks and typing steps to mimic human pacing and avoid rapid-action flags."
            control={
              <UnitNumberInput
                min={0}
                max={30}
                step="0.1"
                unit="sec"
                value={form.action_delay_seconds}
                onChange={(e) => updateField("action_delay_seconds", e.target.value)}
              />
            }
          />

          <SettingRow
            label="Chrome Launch Timeout"
            envKey="CHROME_LAUNCH_TIMEOUT_SECONDS"
            helper="Max seconds to wait for a new Chrome instance and driver to finish starting up."
            control={
              <UnitNumberInput
                min={10}
                max={300}
                unit="sec"
                value={form.chrome_launch_timeout_seconds}
                onChange={(e) => updateField("chrome_launch_timeout_seconds", e.target.value)}
              />
            }
          />

          <SettingRow
            label="Max Retries per Account"
            envKey="MAX_RETRIES_PER_ACCOUNT"
            helper="Maximum attempts per account when a transient browser or network error occurs."
            control={
              <UnitNumberInput
                min={1}
                max={10}
                unit="tries"
                value={form.max_retries_per_account}
                onChange={(e) => updateField("max_retries_per_account", e.target.value)}
              />
            }
          />

          <SettingRow
            label="Challenge Timeout"
            envKey="CHALLENGE_TIMEOUT_SECONDS"
            helper="Time allotted to manually solve a CAPTCHA, 2FA, or QR security prompt before skipping the account."
            control={
              <UnitNumberInput
                min={15}
                max={1800}
                unit="sec"
                value={form.challenge_timeout_seconds}
                onChange={(e) => updateField("challenge_timeout_seconds", e.target.value)}
              />
            }
          />

          <SettingRow
            label="Phone Validation Timeout"
            envKey="PHONE_VALIDATION_TIMEOUT_SECONDS"
            helper="Time allotted to complete SMS or phone number verification challenges before timing out."
            control={
              <UnitNumberInput
                min={15}
                max={1800}
                unit="sec"
                value={form.phone_validation_timeout_seconds}
                onChange={(e) =>
                  updateField("phone_validation_timeout_seconds", e.target.value)
                }
              />
            }
          />
        </SettingGroup>

        {/* 9router */}
        <SettingGroup
          id="sec-9router"
          icon={Database}
          title="9router Integration"
          description="Connect to a local 9router SQLite database to automatically register and sync verified Antigravity tokens."
          badge={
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
          }
        >
          <SettingRow
            label="9router SQLite DB Path"
            envKey="NINEROUTER_DB_PATH"
            helper="Full file path to 9router's SQLite database (e.g. db.sqlite) where Antigravity connections are stored."
            control={
              <input
                type="text"
                value={form.nine_router_db_path}
                onChange={(e) => updateField("nine_router_db_path", e.target.value)}
                className="va-input w-full sm:w-64 rounded-lg px-3 py-1.5 text-sm font-mono"
              />
            }
          />

          <SettingRow
            label="Auto-Register in 9router"
            envKey="AUTO_REGISTER_9ROUTER"
            helper="Automatically inserts or updates each newly extracted token into the 9router SQLite database after verification."
            control={
              <ToggleSwitch
                checked={form.auto_register_9router}
                onChange={(val) => updateField("auto_register_9router", val)}
                label="Auto-Register in 9router"
              />
            }
          />
        </SettingGroup>

        {/* Save Bar: sticky only when there are unsaved changes */}
        <div
          className={
            dirty
              ? "sticky bottom-3 z-20 va-glass border border-indigo-500/40 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-2xl transition-colors duration-150"
              : "va-card px-4 py-3 flex flex-wrap items-center justify-between gap-3"
          }
        >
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

          <div className="flex items-center gap-2">
            {dirty && (
              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={saving}
                onClick={handleReset}
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Discard</span>
              </Button>
            )}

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
        </div>
      </form>
    </div>
  );
}
