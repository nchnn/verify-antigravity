/*
 * File: SettingsPage.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-16 02:10 AM
 * Live .env Settings editor with horizontal segmented category tabs,
 * quick search across all settings, and automatic saving.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Chrome,
  Clock,
  Cpu,
  Database,
  Loader2,
  Lock,
  Search,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api.js";
import { useAppStore } from "../lib/useAppStore.jsx";
import { Button } from "../components/ui/Button.jsx";
import { InfoHint } from "../components/ui/InfoHint.jsx";
import { AppTooltip } from "../components/ui/Tooltip.jsx";

const SECRET_KEYS = new Set(["default_account_password", "ag_client_id", "ag_client_secret"]);

function buildFormState(settings) {
  return {
    default_account_password: "",
    ag_client_id: "",
    ag_client_secret: "",
    max_concurrent_workers: settings.max_concurrent_workers ?? 1,
    browser_window_mode: settings.browser_window_mode || "background",
    mini_window_corner: settings.mini_window_corner || "top_left",
    mini_window_size: settings.mini_window_size || "medium",
    mini_window_gap: settings.mini_window_gap ?? 8,
    worker_stagger_seconds: settings.worker_stagger_seconds ?? 1.5,
    auto_focus_on_challenge: settings.auto_focus_on_challenge !== false,
    keep_awake_during_run: settings.keep_awake_during_run !== false,
    antigravity_portal_url: settings.antigravity_portal_url || "",
    chrome_version_main: settings.chrome_version_main ?? "",
    browser_headless: Boolean(settings.browser_headless),
    persistent_profiles: Boolean(settings.persistent_profiles),
    auto_clean_profile_caches: settings.auto_clean_profile_caches !== false,
    auto_delete_incomplete_profiles: settings.auto_delete_incomplete_profiles !== false,
    disable_save_password_prompt: settings.disable_save_password_prompt !== false,
    verification_method: settings.verification_method || "qr",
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
    <section id={id}>
      <div className="mb-2 px-1 flex flex-wrap items-start justify-between gap-2">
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
    <div className="va-setting-row flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-8 px-5 py-2.5">
      <div className="min-w-0 flex-1 overflow-hidden">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[13px] font-medium text-theme-primary">{label}</span>
          {badge}
          {envKey && <InfoHint text={`.env key: ${envKey}`} />}
        </div>
        {helper && (
          <p className="text-xs text-theme-muted leading-snug mt-0.5">{helper}</p>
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

function UnitNumberInput({ value, onChange, onBlur, onKeyDown, unit, min, max, step, placeholder }) {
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
        onBlur={onBlur}
        onKeyDown={onKeyDown}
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
  const [activeTab, setActiveTab] = useState("creds");
  const [searchQuery, setSearchQuery] = useState("");
  const [saveStatus, setSaveStatus] = useState("idle");

  const timersRef = useRef({});
  const pendingKeysRef = useRef(new Set());
  const statusTimerRef = useRef(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // Initialize or merge server settings without clobbering actively edited fields.
  useEffect(() => {
    if (!settings) return;
    const serverState = buildFormState(settings);
    setForm((prev) => {
      if (!prev) return serverState;
      const next = { ...prev };
      for (const [k, v] of Object.entries(serverState)) {
        if (SECRET_KEYS.has(k)) continue;
        if (!pendingKeysRef.current.has(k)) {
          next[k] = v;
        }
      }
      return next;
    });
  }, [settings]);

  // Clean up timers on unmount.
  useEffect(() => {
    return () => {
      Object.values(timersRef.current).forEach((t) => clearTimeout(t));
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    };
  }, []);

  const persistPatch = useCallback(
    async (payload, { clearSecretKey = null, successMessage = null, trackedKeys = [] } = {}) => {
      if (statusTimerRef.current) {
        clearTimeout(statusTimerRef.current);
        statusTimerRef.current = null;
      }
      setSaveStatus("saving");
      try {
        await api.updateSettings(payload);
        if (clearSecretKey) {
          setForm((prev) => (prev ? { ...prev, [clearSecretKey]: "" } : prev));
        }
        trackedKeys.forEach((k) => pendingKeysRef.current.delete(k));
        await Promise.all([refreshSettings(), refreshHealth()]);
        if (successMessage) {
          toast.success(successMessage);
        }
        setSaveStatus("saved");
        statusTimerRef.current = setTimeout(() => {
          setSaveStatus("idle");
        }, 1800);
      } catch (err) {
        trackedKeys.forEach((k) => pendingKeysRef.current.delete(k));
        setSaveStatus("idle");
        toast.error(err.message);
        await refreshSettings();
      }
    },
    [refreshSettings, refreshHealth]
  );

  const saveImmediate = useCallback(
    (key, value) => {
      setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
      persistPatch({ [key]: value }, { trackedKeys: [key] });
    },
    [persistPatch]
  );

  const flushNumericField = useCallback(
    (key, rawValue, { min, max, integer = false, allowClear = false, clearKey = null } = {}) => {
      if (timersRef.current[key]) {
        clearTimeout(timersRef.current[key]);
        delete timersRef.current[key];
      }
      const trimmed = String(rawValue ?? "").trim();
      if (trimmed === "") {
        if (allowClear && clearKey) {
          persistPatch({ [clearKey]: true }, { trackedKeys: [key] });
          return;
        }
        // Revert invalid empty numeric value on blur.
        pendingKeysRef.current.delete(key);
        const fallback = settingsRef.current ? buildFormState(settingsRef.current)[key] : "";
        setForm((prev) => (prev ? { ...prev, [key]: fallback } : prev));
        return;
      }

      const num = Number(trimmed);
      if (!Number.isFinite(num) || (integer && !Number.isInteger(num)) || num < min || num > max) {
        pendingKeysRef.current.delete(key);
        const fallback = settingsRef.current ? buildFormState(settingsRef.current)[key] : "";
        setForm((prev) => (prev ? { ...prev, [key]: fallback } : prev));
        toast.error(`Value must be between ${min} and ${max}`);
        return;
      }

      const currentServer = settingsRef.current ? settingsRef.current[key] : undefined;
      if (Number(currentServer) === num) {
        pendingKeysRef.current.delete(key);
        return;
      }

      persistPatch({ [key]: num }, { trackedKeys: [key] });
    },
    [persistPatch]
  );

  const handleNumericChange = useCallback(
    (key, rawValue, opts) => {
      setForm((prev) => (prev ? { ...prev, [key]: rawValue } : prev));
      pendingKeysRef.current.add(key);
      if (timersRef.current[key]) {
        clearTimeout(timersRef.current[key]);
      }
      const trimmed = String(rawValue ?? "").trim();
      const num = Number(trimmed);
      const validNonEmpty =
        trimmed !== "" &&
        Number.isFinite(num) &&
        (!opts.integer || Number.isInteger(num)) &&
        num >= opts.min &&
        num <= opts.max;

      if (!validNonEmpty && !(opts.allowClear && trimmed === "")) {
        return;
      }

      timersRef.current[key] = setTimeout(() => {
        delete timersRef.current[key];
        flushNumericField(key, rawValue, opts);
      }, 500);
    },
    [flushNumericField]
  );

  const flushTextField = useCallback(
    (key, rawValue, { allowEmpty = true } = {}) => {
      if (timersRef.current[key]) {
        clearTimeout(timersRef.current[key]);
        delete timersRef.current[key];
      }
      const trimmed = String(rawValue ?? "").trim();
      if (!allowEmpty && trimmed === "") {
        pendingKeysRef.current.delete(key);
        const fallback = settingsRef.current ? buildFormState(settingsRef.current)[key] : "";
        setForm((prev) => (prev ? { ...prev, [key]: fallback } : prev));
        return;
      }
      const currentServer = settingsRef.current ? String(settingsRef.current[key] ?? "").trim() : "";
      if (currentServer === trimmed) {
        pendingKeysRef.current.delete(key);
        return;
      }
      persistPatch({ [key]: trimmed }, { trackedKeys: [key] });
    },
    [persistPatch]
  );

  const handleTextChange = useCallback(
    (key, rawValue, opts = {}) => {
      setForm((prev) => (prev ? { ...prev, [key]: rawValue } : prev));
      pendingKeysRef.current.add(key);
      if (timersRef.current[key]) {
        clearTimeout(timersRef.current[key]);
      }
      const trimmed = String(rawValue ?? "").trim();
      if (opts.allowEmpty === false && trimmed === "") {
        return;
      }
      timersRef.current[key] = setTimeout(() => {
        delete timersRef.current[key];
        flushTextField(key, rawValue, opts);
      }, 500);
    },
    [flushTextField]
  );

  const commitSecretField = useCallback(
    (key, label, value) => {
      if (!value) return;
      persistPatch(
        { [key]: value },
        {
          clearSecretKey: key,
          successMessage: `${label} updated`,
        }
      );
    },
    [persistPatch]
  );

  const sections = useMemo(() => {
    if (!settings || !form) return [];

    const makeNumberProps = (key, opts) => ({
      min: opts.min,
      max: opts.max,
      step: opts.step,
      unit: opts.unit,
      placeholder: opts.placeholder,
      value: form[key],
      onChange: (e) => handleNumericChange(key, e.target.value, opts),
      onBlur: (e) => flushNumericField(key, e.target.value, opts),
      onKeyDown: (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      },
    });

    const makeTextProps = (key, opts = {}) => ({
      value: form[key],
      onChange: (e) => handleTextChange(key, e.target.value, opts),
      onBlur: (e) => flushTextField(key, e.target.value, opts),
      onKeyDown: (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      },
    });

    const makeSecretProps = (key, label) => ({
      type: "password",
      placeholder: "Enter new value (Enter to save)",
      value: form[key],
      onChange: (e) => setForm((prev) => ({ ...prev, [key]: e.target.value })),
      onBlur: (e) => commitSecretField(key, label, e.target.value),
      onKeyDown: (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commitSecretField(key, label, e.currentTarget.value);
        }
      },
    });

    return [
      {
        id: "creds",
        label: "Credentials",
        icon: Lock,
        title: "Credentials & OAuth",
        description:
          "Default login credentials and Google OAuth client keys. Existing secrets are never sent back to the browser — enter a new value and press Enter or click outside to update.",
        badge: (
          <span className="text-[11px] px-2 py-0.5 rounded-full border border-theme bg-elevated text-theme-muted">
            Write-Only
          </span>
        ),
        rows: [
          {
            key: "default_account_password",
            label: "Default Account Password",
            envKey: "DEFAULT_ACCOUNT_PASSWORD",
            helper:
              "Fallback password used for accounts in accounts.txt that do not specify their own password.",
            keywords: "password secret login fallback credentials",
            badge: (
              <SecretStatusBadge
                configured={settings.default_account_password_configured}
                masked={settings.default_account_password_masked}
              />
            ),
            control: (
              <input
                {...makeSecretProps("default_account_password", "Default Account Password")}
                className="va-input w-full sm:w-64 rounded-lg px-3 py-1.5 text-sm"
              />
            ),
          },
          {
            key: "ag_client_id",
            label: "Antigravity OAuth Client ID",
            envKey: "AG_CLIENT_ID",
            helper:
              "Google Cloud OAuth client ID used when exchanging authorization codes for Antigravity tokens.",
            keywords: "oauth client id google cloud",
            badge: (
              <SecretStatusBadge
                configured={settings.ag_client_id_configured}
                masked={settings.ag_client_id_masked}
              />
            ),
            control: (
              <input
                {...makeSecretProps("ag_client_id", "Antigravity OAuth Client ID")}
                className="va-input w-full sm:w-64 rounded-lg px-3 py-1.5 text-sm"
              />
            ),
          },
          {
            key: "ag_client_secret",
            label: "Antigravity OAuth Client Secret",
            envKey: "AG_CLIENT_SECRET",
            helper:
              "Matching Google Cloud OAuth client secret paired with AG_CLIENT_ID for token extraction and refresh.",
            keywords: "oauth client secret key google cloud",
            badge: (
              <SecretStatusBadge
                configured={settings.ag_client_secret_configured}
                masked={settings.ag_client_secret_masked}
              />
            ),
            control: (
              <input
                {...makeSecretProps("ag_client_secret", "Antigravity OAuth Client Secret")}
                className="va-input w-full sm:w-64 rounded-lg px-3 py-1.5 text-sm"
              />
            ),
          },
        ],
      },
      {
        id: "workers",
        label: "Workers",
        icon: Cpu,
        title: "Parallel Workers & Execution",
        description:
          "Control how many Chrome instances run at once, how their windows behave, and power management during runs.",
        rows: [
          {
            key: "max_concurrent_workers",
            label: "Max Concurrent Workers",
            envKey: "MAX_CONCURRENT_WORKERS",
            helper:
              "Number of Chrome browsers running in parallel (1–10). Each worker uses ~400–600 MB RAM.",
            keywords: "concurrency parallel threads workers",
            control: (
              <UnitNumberInput
                {...makeNumberProps("max_concurrent_workers", {
                  min: 1,
                  max: 10,
                  integer: true,
                  unit: "workers",
                })}
              />
            ),
          },
          {
            key: "browser_window_mode",
            label: "Browser Window Mode",
            envKey: "BROWSER_WINDOW_MODE",
            helper:
              "Background runs Chrome off-screen; Tiled arranges windows in a grid; Mini Dock pins compact windows always-on-top along a screen edge.",
            keywords: "window mode background tiled mini dock normal headless",
            control: (
              <select
                value={form.browser_window_mode}
                onChange={(e) => saveImmediate("browser_window_mode", e.target.value)}
                className="va-input w-full sm:w-44 rounded-lg px-3 py-1.5 text-sm"
              >
                <option value="background">Background</option>
                <option value="tiled">Tiled Grid</option>
                <option value="mini">Mini Dock</option>
                <option value="normal">Normal</option>
                <option value="headless">Headless (Risk)</option>
              </select>
            ),
          },
          {
            key: "mini_window_corner",
            label: "Mini Dock Corner",
            envKey: "MINI_WINDOW_CORNER",
            helper:
              "Starting corner on your monitor where Mini Dock Chrome windows line up before stacking.",
            keywords: "mini dock corner anchor top bottom left right",
            control: (
              <select
                value={form.mini_window_corner}
                onChange={(e) => saveImmediate("mini_window_corner", e.target.value)}
                className="va-input w-full sm:w-44 rounded-lg px-3 py-1.5 text-sm"
              >
                <option value="top_left">Top-Left</option>
                <option value="top_right">Top-Right</option>
                <option value="bottom_left">Bottom-Left</option>
                <option value="bottom_right">Bottom-Right</option>
              </select>
            ),
          },
          {
            key: "mini_window_size",
            label: "Mini Dock Size",
            envKey: "MINI_WINDOW_SIZE",
            helper:
              "Window size preset for Mini Dock mode, auto-scaled so QR codes and CAPTCHAs stay visible.",
            keywords: "mini dock size preset small medium large zoom",
            control: (
              <select
                value={form.mini_window_size}
                onChange={(e) => saveImmediate("mini_window_size", e.target.value)}
                className="va-input w-full sm:w-44 rounded-lg px-3 py-1.5 text-sm"
              >
                <option value="small">Small (380×480)</option>
                <option value="medium">Medium (440×540)</option>
                <option value="large">Large (520×620)</option>
              </select>
            ),
          },
          {
            key: "mini_window_gap",
            label: "Mini Dock Gap",
            envKey: "MINI_WINDOW_GAP",
            helper:
              "Pixel spacing between side-by-side Mini Dock windows (0 = flush edge-to-edge, 8 = default).",
            keywords: "mini dock gap spacing margin flush px",
            control: (
              <UnitNumberInput
                {...makeNumberProps("mini_window_gap", {
                  min: 0,
                  max: 48,
                  integer: true,
                  unit: "px",
                })}
              />
            ),
          },
          {
            key: "worker_stagger_seconds",
            label: "Worker Stagger Delay",
            envKey: "WORKER_STAGGER_SECONDS",
            helper:
              "Wait time between launching each parallel Chrome worker to reduce CPU and disk spikes at startup.",
            keywords: "stagger delay cpu launch parallel",
            control: (
              <UnitNumberInput
                {...makeNumberProps("worker_stagger_seconds", {
                  min: 0,
                  max: 30,
                  step: "0.1",
                  unit: "sec",
                })}
              />
            ),
          },
          {
            key: "auto_focus_on_challenge",
            label: "Auto-Focus on Human Challenge",
            envKey: "AUTO_FOCUS_ON_CHALLENGE",
            helper:
              "Brings Chrome to the front only when manual action (QR, CAPTCHA, or phone verification) is required.",
            keywords: "focus front challenge qr captcha popup",
            control: (
              <ToggleSwitch
                checked={form.auto_focus_on_challenge}
                onChange={(val) => saveImmediate("auto_focus_on_challenge", val)}
                label="Auto-Focus on Human Challenge"
              />
            ),
          },
          {
            key: "keep_awake_during_run",
            label: "Keep PC Awake During Run",
            envKey: "KEEP_AWAKE_DURING_RUN",
            helper:
              "Prevents Windows from sleeping while a run is active while still allowing your display to turn off.",
            keywords: "sleep awake power windows",
            control: (
              <ToggleSwitch
                checked={form.keep_awake_during_run}
                onChange={(val) => saveImmediate("keep_awake_during_run", val)}
                label="Keep PC Awake During Run"
              />
            ),
          },
        ],
      },
      {
        id: "browser",
        label: "Browser",
        icon: Chrome,
        title: "Browser & Profile Behavior",
        description:
          "Configure the target portal URL, Chrome version override, verification method, profile caching, and token extraction.",
        rows: [
          {
            key: "antigravity_portal_url",
            label: "Antigravity Portal URL",
            envKey: "ANTIGRAVITY_PORTAL_URL",
            helper:
              "Target Antigravity URL opened after Google sign-in to verify account access and complete OAuth.",
            keywords: "url portal link antigravity",
            control: (
              <input
                type="text"
                {...makeTextProps("antigravity_portal_url", { allowEmpty: false })}
                className="va-input w-full sm:w-64 rounded-lg px-3 py-1.5 text-sm"
              />
            ),
          },
          {
            key: "chrome_version_main",
            label: "Chrome Major Version",
            envKey: "CHROME_VERSION_MAIN",
            helper:
              "Pin a specific ChromeDriver major version (e.g. 131). Leave blank to auto-detect your installed Chrome.",
            keywords: "chrome version chromedriver pin",
            control: (
              <UnitNumberInput
                {...makeNumberProps("chrome_version_main", {
                  min: 70,
                  max: 300,
                  integer: true,
                  allowClear: true,
                  clearKey: "clear_chrome_version_main",
                  placeholder: "Auto",
                  unit: "ver",
                })}
              />
            ),
          },
          {
            key: "browser_headless",
            label: "Legacy Headless Mode",
            envKey: "BROWSER_HEADLESS",
            keywords: "headless invisible bot detection",
            badge: (
              <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30">
                Detection Risk
              </span>
            ),
            helper:
              "Runs Chrome without a visible window. Higher risk of triggering Google bot detection — prefer Background mode.",
            control: (
              <ToggleSwitch
                checked={form.browser_headless}
                onChange={(val) => saveImmediate("browser_headless", val)}
                label="Legacy Headless Mode"
              />
            ),
          },
          {
            key: "persistent_profiles",
            label: "Persistent Chrome Profiles",
            envKey: "PERSISTENT_PROFILES",
            helper:
              "Saves and reuses per-account Chrome profile folders in chrome_profiles/ so login sessions persist across runs.",
            keywords: "profile cache folder session cookies",
            control: (
              <ToggleSwitch
                checked={form.persistent_profiles}
                onChange={(val) => saveImmediate("persistent_profiles", val)}
                label="Persistent Chrome Profiles"
              />
            ),
          },
          {
            key: "auto_clean_profile_caches",
            label: "Auto-Clean Profile Caches",
            envKey: "AUTO_CLEAN_PROFILE_CACHES",
            helper:
              "Strips non-essential Chrome caches and downloaded components when closing a profile while keeping Google cookies intact.",
            keywords: "clean cache disk space profile",
            control: (
              <ToggleSwitch
                checked={form.auto_clean_profile_caches}
                onChange={(val) => saveImmediate("auto_clean_profile_caches", val)}
                label="Auto-Clean Profile Caches"
              />
            ),
          },
          {
            key: "auto_delete_incomplete_profiles",
            label: "Auto-Delete Incomplete Profiles",
            envKey: "AUTO_DELETE_INCOMPLETE_PROFILES",
            helper:
              "Deletes an unverified account's Chrome profile folder if Chrome is killed, stopped, or closed mid-run.",
            keywords: "delete incomplete profile kill cancel close cleanup",
            control: (
              <ToggleSwitch
                checked={form.auto_delete_incomplete_profiles}
                onChange={(val) => saveImmediate("auto_delete_incomplete_profiles", val)}
                label="Auto-Delete Incomplete Profiles"
              />
            ),
          },
          {
            key: "verification_method",
            label: "Verification Method",
            envKey: "VERIFICATION_METHOD",
            helper:
              "Auto-selects your preferred option on Google's 'Verify your info' screen. Falls back to manual if unavailable.",
            keywords: "qr selfie manual verification uplevelingstep",
            control: (
              <select
                value={form.verification_method}
                onChange={(e) => saveImmediate("verification_method", e.target.value)}
                className="va-input w-full sm:w-44 rounded-lg px-3 py-1.5 text-sm"
              >
                <option value="qr">Scan QR code</option>
                <option value="selfie">Take a selfie</option>
                <option value="manual">Manual (Ask)</option>
              </select>
            ),
          },
          {
            key: "disable_save_password_prompt",
            label: "Disable Save Password Popup",
            envKey: "DISABLE_SAVE_PASSWORD_PROMPT",
            helper:
              "Hides Chrome's 'Save password?' dropdown modal during Google sign-in and OAuth flows.",
            keywords: "save password popup modal chrome prompt",
            control: (
              <ToggleSwitch
                checked={form.disable_save_password_prompt}
                onChange={(val) => saveImmediate("disable_save_password_prompt", val)}
                label="Disable Save Password Popup"
              />
            ),
          },
          {
            key: "extract_tokens",
            label: "Extract OAuth Tokens",
            envKey: "EXTRACT_TOKENS",
            helper:
              "Automatically extracts Antigravity OAuth tokens and session cookies after verification and saves them locally.",
            keywords: "extract tokens oauth cookies json",
            control: (
              <ToggleSwitch
                checked={form.extract_tokens}
                onChange={(val) => saveImmediate("extract_tokens", val)}
                label="Extract OAuth Tokens"
              />
            ),
          },
        ],
      },
      {
        id: "timeouts",
        label: "Timeouts",
        icon: Clock,
        title: "Timeouts & Retries",
        description:
          "Fine-tune how long the automation waits for pages, Chrome startup, and manual verification prompts before timing out.",
        rows: [
          {
            key: "page_timeout_seconds",
            label: "Page Load Timeout",
            envKey: "PAGE_TIMEOUT_SECONDS",
            helper:
              "Max seconds to wait for a webpage or expected element to load before marking the step timed out.",
            keywords: "page load timeout wait",
            control: (
              <UnitNumberInput
                {...makeNumberProps("page_timeout_seconds", {
                  min: 5,
                  max: 300,
                  integer: true,
                  unit: "sec",
                })}
              />
            ),
          },
          {
            key: "action_delay_seconds",
            label: "Action Delay",
            envKey: "ACTION_DELAY_SECONDS",
            helper:
              "Pause between automated clicks and typing steps to mimic human pacing and avoid rapid-action flags.",
            keywords: "delay pause typing click speed",
            control: (
              <UnitNumberInput
                {...makeNumberProps("action_delay_seconds", {
                  min: 0,
                  max: 30,
                  step: "0.1",
                  unit: "sec",
                })}
              />
            ),
          },
          {
            key: "chrome_launch_timeout_seconds",
            label: "Chrome Launch Timeout",
            envKey: "CHROME_LAUNCH_TIMEOUT_SECONDS",
            helper:
              "Max seconds to wait for a new Chrome instance and driver to finish starting up.",
            keywords: "chrome launch startup timeout",
            control: (
              <UnitNumberInput
                {...makeNumberProps("chrome_launch_timeout_seconds", {
                  min: 10,
                  max: 300,
                  integer: true,
                  unit: "sec",
                })}
              />
            ),
          },
          {
            key: "max_retries_per_account",
            label: "Max Retries per Account",
            envKey: "MAX_RETRIES_PER_ACCOUNT",
            helper:
              "Maximum attempts per account when a transient browser or network error occurs.",
            keywords: "retries attempts error",
            control: (
              <UnitNumberInput
                {...makeNumberProps("max_retries_per_account", {
                  min: 1,
                  max: 10,
                  integer: true,
                  unit: "tries",
                })}
              />
            ),
          },
          {
            key: "challenge_timeout_seconds",
            label: "Challenge Timeout",
            envKey: "CHALLENGE_TIMEOUT_SECONDS",
            helper:
              "Time allotted to manually solve a CAPTCHA, 2FA, or QR security prompt before skipping the account.",
            keywords: "challenge timeout qr captcha 2fa",
            control: (
              <UnitNumberInput
                {...makeNumberProps("challenge_timeout_seconds", {
                  min: 15,
                  max: 1800,
                  integer: true,
                  unit: "sec",
                })}
              />
            ),
          },
          {
            key: "phone_validation_timeout_seconds",
            label: "Phone Validation Timeout",
            envKey: "PHONE_VALIDATION_TIMEOUT_SECONDS",
            helper:
              "Time allotted to complete SMS or phone number verification challenges before timing out.",
            keywords: "phone sms validation timeout",
            control: (
              <UnitNumberInput
                {...makeNumberProps("phone_validation_timeout_seconds", {
                  min: 15,
                  max: 1800,
                  integer: true,
                  unit: "sec",
                })}
              />
            ),
          },
        ],
      },
      {
        id: "ninerouter",
        label: "9router",
        icon: Database,
        title: "9router Integration",
        description:
          "Connect to a local 9router SQLite database to automatically register and sync verified Antigravity tokens.",
        badge: (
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
        ),
        rows: [
          {
            key: "nine_router_db_path",
            label: "9router SQLite DB Path",
            envKey: "NINEROUTER_DB_PATH",
            helper:
              "Full file path to 9router's SQLite database (e.g. db.sqlite) where Antigravity connections are stored.",
            keywords: "9router sqlite db path database",
            control: (
              <input
                type="text"
                {...makeTextProps("nine_router_db_path", { allowEmpty: true })}
                className="va-input w-full sm:w-64 rounded-lg px-3 py-1.5 text-sm font-mono"
              />
            ),
          },
          {
            key: "auto_register_9router",
            label: "Auto-Register in 9router",
            envKey: "AUTO_REGISTER_9ROUTER",
            helper:
              "Automatically inserts or updates each newly extracted token into the 9router SQLite database after verification.",
            keywords: "9router sync auto register",
            control: (
              <ToggleSwitch
                checked={form.auto_register_9router}
                onChange={(val) => saveImmediate("auto_register_9router", val)}
                label="Auto-Register in 9router"
              />
            ),
          },
        ],
      },
    ];
  }, [
    settings,
    form,
    saveImmediate,
    handleNumericChange,
    flushNumericField,
    handleTextChange,
    flushTextField,
    commitSecretField,
  ]);

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const isSearching = trimmedQuery.length > 0;

  const visibleSections = useMemo(() => {
    if (!isSearching) {
      return sections.filter((sec) => sec.id === activeTab);
    }
    return sections
      .map((sec) => ({
        ...sec,
        rows: sec.rows.filter((row) => {
          const haystack = `${row.label} ${row.envKey} ${row.helper} ${row.keywords || ""}`.toLowerCase();
          return haystack.includes(trimmedQuery);
        }),
      }))
      .filter((sec) => sec.rows.length > 0);
  }, [sections, activeTab, isSearching, trimmedQuery]);

  const totalMatches = useMemo(
    () => visibleSections.reduce((sum, sec) => sum + sec.rows.length, 0),
    [visibleSections]
  );

  if (!settings || !form) {
    return (
      <div className="max-w-3xl mx-auto p-6 text-sm text-theme-muted flex items-center gap-2">
        <Loader2 className="w-4 h-4 va-spin" aria-hidden="true" />
        <span>Loading settings...</span>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-5 pb-8">
      {/* Header + Quick Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold text-theme-primary tracking-[-0.02em]">
              Settings (.env)
            </h1>
            {saveStatus === "saving" && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-elevated border border-theme text-theme-secondary">
                <Loader2 className="w-3 h-3 va-spin" aria-hidden="true" />
                <span>Saving...</span>
              </span>
            )}
            {saveStatus === "saved" && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/12 border border-emerald-500/25 text-emerald-400">
                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                <span>Saved</span>
              </span>
            )}
          </div>
          <p className="text-xs text-theme-secondary mt-0.5">
            Changes save automatically to .env and reload immediately without restarting
          </p>
        </div>

        <div className="va-input-group w-full sm:w-60 px-2.5 py-1.5">
          <Search className="w-3.5 h-3.5 text-theme-muted shrink-0 mr-2" aria-hidden="true" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter settings..."
            aria-label="Filter settings"
            className="w-full min-w-0 bg-transparent text-xs text-theme-primary placeholder:text-theme-muted focus:outline-none"
          />
          {isSearching && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear filter"
              className="text-theme-muted hover:text-theme-primary ml-1.5 shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Horizontal Segmented Category Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="Settings categories" className="va-segmented">
          {sections.map((sec) => {
            const SecIcon = sec.icon;
            const selected = !isSearching && activeTab === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => {
                  setActiveTab(sec.id);
                  if (isSearching) setSearchQuery("");
                }}
                className="va-segmented-tab"
              >
                <SecIcon
                  className={`w-3.5 h-3.5 shrink-0 ${selected ? "text-accent" : "text-theme-muted"}`}
                  aria-hidden="true"
                />
                <span>{sec.label}</span>
              </button>
            );
          })}
        </div>

        {isSearching && (
          <div className="flex items-center gap-2 text-xs text-theme-secondary">
            <span>
              {totalMatches} {totalMatches === 1 ? "match" : "matches"} across all tabs
            </span>
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="text-accent hover:underline font-medium"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Settings Content */}
      <div className="space-y-5">
        {visibleSections.length > 0 ? (
          visibleSections.map((sec) => (
            <SettingGroup
              key={sec.id}
              id={`sec-${sec.id}`}
              icon={sec.icon}
              title={sec.title}
              description={sec.description}
              badge={sec.badge}
            >
              {sec.rows.map((row) => (
                <SettingRow
                  key={row.key}
                  label={row.label}
                  envKey={row.envKey}
                  helper={row.helper}
                  badge={row.badge}
                  control={row.control}
                />
              ))}
            </SettingGroup>
          ))
        ) : (
          <div className="va-card p-8 text-center space-y-2.5">
            <p className="text-sm font-medium text-theme-primary">
              No settings match "{searchQuery.trim()}"
            </p>
            <p className="text-xs text-theme-muted">
              Try searching by label, keyword (e.g. qr, timeout, password), or .env key.
            </p>
            <div className="pt-1">
              <Button type="button" variant="secondary" size="sm" onClick={() => setSearchQuery("")}>
                Clear search
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
