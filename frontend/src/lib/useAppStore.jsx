/*
 * File: useAppStore.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Centralized React state, WebSocket routing, keyboard shortcuts, and API actions.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { api, connectWebSocket } from "./api.js";
import { playAlertChime, sendDesktopNotification } from "./utils.js";

const VALID_PAGES = new Set(["dashboard", "queue", "tokens", "audit", "profiles", "settings"]);
const PAGE_ORDER = ["dashboard", "queue", "tokens", "audit", "profiles", "settings"];

function getHashPage() {
  const raw = window.location.hash.replace("#", "");
  return VALID_PAGES.has(raw) ? raw : "dashboard";
}

const DEFAULT_RUN_STATUS = {
  state: "idle",
  total: 0,
  completed: 0,
  concurrency: 1,
  window_mode: "background",
  keep_awake_active: false,
  workers: [],
  current_account: null,
  current_step: null,
  current_step_detail: "",
  active_challenge: null,
  active_challenges: [],
  results: [],
  logs: [],
  elapsed_seconds: 0,
};

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const [page, setPageState] = useState(getHashPage);
  const [theme, setThemeState] = useState(() => localStorage.getItem("va_theme") || "dark");
  const [soundEnabled, setSoundEnabledState] = useState(
    () => localStorage.getItem("va_sound") !== "false"
  );
  const [notificationsEnabled, setNotificationsEnabledState] = useState(
    () => localStorage.getItem("va_notify") === "true"
  );
  const [sidebarCollapsed, setSidebarCollapsedState] = useState(
    () => localStorage.getItem("va_sidebar_collapsed") === "true"
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [consoleAutoScroll, setConsoleAutoScroll] = useState(true);
  const [consoleFilters, setConsoleFilters] = useState({
    level: "ALL",
    worker: "ALL",
    search: "",
  });
  const [wsConnected, setWsConnected] = useState(false);

  const [health, setHealth] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [selectedAccounts, setSelectedAccounts] = useState(() => new Set());
  const [runStatus, setRunStatus] = useState(DEFAULT_RUN_STATUS);
  const [runOptions, setRunOptions] = useState({
    headless: false,
    window_mode: "background",
    concurrency: 1,
    keep_awake: true,
    auto_focus_on_challenge: true,
    extract_tokens: true,
    auto_sync_9router: true,
  });

  const [tokens, setTokens] = useState([]);
  const [ninerouterAvailable, setNinerouterAvailable] = useState(false);
  const [tokenChecks, setTokenChecks] = useState({});

  const [audit, setAudit] = useState({
    report: { records: [] },
    history: [],
    active_history_id: null,
  });
  const [auditFilters, setAuditFilters] = useState({ search: "", status: "ALL" });

  const [profiles, setProfiles] = useState([]);
  const [selectedProfiles, setSelectedProfiles] = useState(() => new Set());
  const [settings, setSettings] = useState(null);

  const [addAccountModal, setAddAccountModal] = useState({ open: false, defaultMode: "single" });
  const [editAccountModal, setEditAccountModal] = useState({ open: false, account: null });
  const [confirmState, setConfirmState] = useState(null);
  const confirmResolverRef = useRef(null);

  // Refs for latest preferences inside WS callbacks
  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;
  const notifyRef = useRef(notificationsEnabled);
  notifyRef.current = notificationsEnabled;
  const runStateRef = useRef(runStatus.state);
  runStateRef.current = runStatus.state;
  const activeHistoryIdRef = useRef(audit.active_history_id);
  activeHistoryIdRef.current = audit.active_history_id;

  // Apply theme class & meta theme-color
  useEffect(() => {
    localStorage.setItem("va_theme", theme);
    document.documentElement.classList.toggle("light", theme === "light");
    const meta = document.getElementById("meta-theme-color");
    if (meta) {
      meta.setAttribute("content", theme === "light" ? "#fafafa" : "#09090b");
    }
  }, [theme]);

  const setTheme = useCallback((next) => {
    setThemeState(next);
  }, []);

  const toggleSound = useCallback(() => {
    setSoundEnabledState((prev) => {
      const next = !prev;
      localStorage.setItem("va_sound", String(next));
      toast.info(`Alert sound ${next ? "enabled" : "muted"}`, { duration: 2000 });
      return next;
    });
  }, []);

  const toggleNotifications = useCallback(async () => {
    if (
      !notifyRef.current &&
      "Notification" in window &&
      Notification.permission === "default"
    ) {
      try {
        const perm = await Notification.requestPermission();
        if (perm !== "granted") {
          toast.warning("Browser notification permission denied");
          return;
        }
      } catch {
        // Ignore
      }
    }
    setNotificationsEnabledState((prev) => {
      const next = !prev;
      localStorage.setItem("va_notify", String(next));
      toast.info(`Desktop notifications ${next ? "enabled" : "disabled"}`, { duration: 2000 });
      return next;
    });
  }, []);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsedState((prev) => {
      const next = !prev;
      localStorage.setItem("va_sidebar_collapsed", String(next));
      return next;
    });
  }, []);

  const refreshHealth = useCallback(async () => {
    try {
      const data = await api.getHealth();
      setHealth(data);
    } catch (err) {
      console.error(err);
    }
  }, []);

  const refreshAccounts = useCallback(async () => {
    try {
      const res = await api.getAccounts();
      const list = res.accounts || [];
      setAccounts(list);
      const existing = new Set(list.map((a) => a.email));
      setSelectedAccounts((prev) => new Set([...prev].filter((e) => existing.has(e))));
    } catch (err) {
      toast.error(`Failed to load accounts: ${err.message}`);
    }
  }, []);

  const refreshTokens = useCallback(async () => {
    try {
      const res = await api.getTokens();
      setTokens(res.tokens || []);
      setNinerouterAvailable(Boolean(res.ninerouter_available));
    } catch (err) {
      toast.error(`Failed to load tokens: ${err.message}`);
    }
  }, []);

  const refreshAudit = useCallback(async (historyId = null) => {
    try {
      const res = await api.getAudit(historyId);
      setAudit(res);
    } catch (err) {
      toast.error(`Failed to load audit report: ${err.message}`);
    }
  }, []);

  const refreshProfiles = useCallback(async () => {
    try {
      const res = await api.getProfiles();
      const list = res.profiles || [];
      setProfiles(list);
      const existing = new Set(list.map((p) => p.name));
      setSelectedProfiles((prev) => new Set([...prev].filter((n) => existing.has(n))));
    } catch (err) {
      toast.error(`Failed to load profiles: ${err.message}`);
    }
  }, []);

  const refreshSettings = useCallback(async () => {
    try {
      const res = await api.getSettings();
      const s = res.settings || null;
      setSettings(s);
      if (s && runStateRef.current === "idle") {
        setRunOptions({
          headless: Boolean(s.browser_headless),
          window_mode: s.browser_headless
            ? "headless"
            : s.browser_window_mode || "background",
          concurrency: Number(s.max_concurrent_workers || 1),
          keep_awake: s.keep_awake_during_run !== false,
          auto_focus_on_challenge: s.auto_focus_on_challenge !== false,
          extract_tokens: Boolean(s.extract_tokens),
          auto_sync_9router: Boolean(s.auto_register_9router),
        });
      }
    } catch (err) {
      toast.error(`Failed to load settings: ${err.message}`);
    }
  }, []);

  const updateRunOptions = useCallback(
    async (patch) => {
      if (!patch || typeof patch !== "object") return;
      setRunOptions((prev) => ({ ...prev, ...patch }));

      const settingsPatch = {};
      if ("extract_tokens" in patch) {
        settingsPatch.extract_tokens = Boolean(patch.extract_tokens);
      }
      if ("auto_sync_9router" in patch) {
        settingsPatch.auto_register_9router = Boolean(patch.auto_sync_9router);
      }
      if ("concurrency" in patch) {
        settingsPatch.max_concurrent_workers = Number(patch.concurrency);
      }
      if ("window_mode" in patch) {
        settingsPatch.browser_window_mode = patch.window_mode;
        settingsPatch.browser_headless = patch.window_mode === "headless";
      }

      if (Object.keys(settingsPatch).length === 0) return;

      setSettings((prev) => (prev ? { ...prev, ...settingsPatch } : prev));
      try {
        const res = await api.updateSettings(settingsPatch);
        if (res?.settings) {
          setSettings(res.settings);
        }
      } catch (err) {
        toast.error(`Failed to save option: ${err.message}`);
        await refreshSettings();
      }
    },
    [refreshSettings]
  );

  const loadPageData = useCallback(
    async (targetPage) => {
      if (targetPage === "dashboard") {
        await Promise.all([refreshHealth(), refreshAccounts(), refreshAudit()]);
      } else if (targetPage === "queue") {
        await refreshAccounts();
      } else if (targetPage === "tokens") {
        await refreshTokens();
      } else if (targetPage === "audit") {
        await refreshAudit(activeHistoryIdRef.current);
      } else if (targetPage === "profiles") {
        await refreshProfiles();
      } else if (targetPage === "settings") {
        await refreshSettings();
      }
    },
    [refreshHealth, refreshAccounts, refreshAudit, refreshTokens, refreshProfiles, refreshSettings]
  );

  const setPage = useCallback(
    (nextPage) => {
      const normalized = VALID_PAGES.has(nextPage) ? nextPage : "dashboard";
      setMobileNavOpen(false);
      if (window.location.hash.replace("#", "") !== normalized) {
        window.location.hash = normalized;
      }
      setPageState(normalized);
      loadPageData(normalized);
    },
    [loadPageData]
  );

  const openConfirm = useCallback((options = {}) => {
    return new Promise((resolve) => {
      confirmResolverRef.current = resolve;
      setConfirmState({
        title: options.title || "Confirm Action",
        message: options.message || "Are you sure you want to continue?",
        confirmLabel: options.confirmLabel || "Confirm",
        cancelLabel: options.cancelLabel || "Cancel",
        danger: Boolean(options.danger),
      });
    });
  }, []);

  const resolveConfirm = useCallback((result) => {
    setConfirmState(null);
    if (confirmResolverRef.current) {
      confirmResolverRef.current(Boolean(result));
      confirmResolverRef.current = null;
    }
  }, []);

  const openAddAccountModal = useCallback((defaultMode = "single") => {
    setAddAccountModal({ open: true, defaultMode });
  }, []);

  const closeAddAccountModal = useCallback(() => {
    setAddAccountModal((prev) => ({ ...prev, open: false }));
  }, []);

  const openEditAccountModal = useCallback((account) => {
    setEditAccountModal({ open: true, account });
  }, []);

  const closeEditAccountModal = useCallback(() => {
    setEditAccountModal({ open: false, account: null });
  }, []);

  // Bootstrap initial data + hash listener
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [status] = await Promise.all([
          api.getRunStatus(),
          refreshSettings(),
          loadPageData(page),
        ]);
        if (active && status) {
          setRunStatus(status);
        }
      } catch (err) {
        console.error(err);
      }
    })();

    const onHashChange = () => {
      const next = getHashPage();
      setPageState(next);
      setMobileNavOpen(false);
      loadPageData(next);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => {
      active = false;
      window.removeEventListener("hashchange", onHashChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // WebSocket event stream
  useEffect(() => {
    const disconnect = connectWebSocket(
      (msg) => {
        if (msg.type === "run_status" && msg.snapshot) {
          setRunStatus(msg.snapshot);
        } else if (msg.type === "log" && msg.entry) {
          setRunStatus((prev) => ({
            ...prev,
            logs: [...(prev.logs || []), msg.entry].slice(-500),
          }));
        } else if (msg.type === "challenge_required" && msg.challenge) {
          const ch = msg.challenge;
          setRunStatus((prev) => {
            const list = (prev.active_challenges || []).filter((c) => c.email !== ch.email);
            list.push(ch);
            return {
              ...prev,
              active_challenges: list,
              active_challenge: list[0] || null,
            };
          });
          if (soundRef.current) playAlertChime();
          if (notifyRef.current) {
            sendDesktopNotification(
              `Action Required: ${ch.email || "Account"}`,
              ch.message || "Interactive challenge detected."
            );
          }
        } else if (msg.type === "challenge_resolved") {
          setRunStatus((prev) => {
            const list = (prev.active_challenges || []).filter((c) => c.email !== msg.email);
            return {
              ...prev,
              active_challenges: list,
              active_challenge: list[0] || null,
            };
          });
        } else if (msg.type === "run_finished" && msg.snapshot) {
          setRunStatus(msg.snapshot);
          toast.success("Verification run completed");
          Promise.all([refreshHealth(), refreshAccounts(), refreshTokens(), refreshAudit()]);
        }
      },
      setWsConnected
    );
    return disconnect;
  }, [refreshHealth, refreshAccounts, refreshTokens, refreshAudit]);

  // Live 1s timer for active run elapsed seconds & challenge countdowns
  const [, setTick] = useState(0);
  useEffect(() => {
    if (runStatus.state === "idle") return;
    const id = setInterval(() => {
      setRunStatus((prev) => {
        if (prev.state === "idle" || !prev.started_at) return prev;
        return { ...prev, elapsed_seconds: (prev.elapsed_seconds || 0) + 1 };
      });
      setTick((t) => t + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [runStatus.state]);

  // Global keyboard shortcuts (zero animation, instant navigation)
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "`") {
        e.preventDefault();
        setConsoleOpen((prev) => !prev);
        return;
      }
      const tag = e.target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || e.target?.isContentEditable) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const num = Number(e.key);
      if (num >= 1 && num <= 6) {
        e.preventDefault();
        setPage(PAGE_ORDER[num - 1]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setPage]);

  const value = useMemo(
    () => ({
      page,
      setPage,
      theme,
      setTheme,
      soundEnabled,
      toggleSound,
      notificationsEnabled,
      toggleNotifications,
      sidebarCollapsed,
      toggleSidebarCollapsed,
      mobileNavOpen,
      setMobileNavOpen,
      commandOpen,
      setCommandOpen,
      consoleOpen,
      setConsoleOpen,
      consoleAutoScroll,
      setConsoleAutoScroll,
      consoleFilters,
      setConsoleFilters,
      wsConnected,
      health,
      accounts,
      selectedAccounts,
      setSelectedAccounts,
      runStatus,
      setRunStatus,
      runOptions,
      setRunOptions,
      updateRunOptions,
      tokens,
      ninerouterAvailable,
      tokenChecks,
      setTokenChecks,
      audit,
      auditFilters,
      setAuditFilters,
      profiles,
      selectedProfiles,
      setSelectedProfiles,
      settings,
      refreshHealth,
      refreshAccounts,
      refreshTokens,
      refreshAudit,
      refreshProfiles,
      refreshSettings,
      loadPageData,
      addAccountModal,
      openAddAccountModal,
      closeAddAccountModal,
      editAccountModal,
      openEditAccountModal,
      closeEditAccountModal,
      confirmState,
      openConfirm,
      resolveConfirm,
    }),
    [
      page,
      setPage,
      theme,
      setTheme,
      soundEnabled,
      toggleSound,
      notificationsEnabled,
      toggleNotifications,
      sidebarCollapsed,
      toggleSidebarCollapsed,
      mobileNavOpen,
      commandOpen,
      consoleOpen,
      consoleAutoScroll,
      consoleFilters,
      wsConnected,
      health,
      accounts,
      selectedAccounts,
      runStatus,
      runOptions,
      updateRunOptions,
      tokens,
      ninerouterAvailable,
      tokenChecks,
      audit,
      auditFilters,
      profiles,
      selectedProfiles,
      settings,
      refreshHealth,
      refreshAccounts,
      refreshTokens,
      refreshAudit,
      refreshProfiles,
      refreshSettings,
      loadPageData,
      addAccountModal,
      openAddAccountModal,
      closeAddAccountModal,
      editAccountModal,
      openEditAccountModal,
      closeEditAccountModal,
      confirmState,
      openConfirm,
      resolveConfirm,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppStore() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useAppStore must be used inside AppProvider");
  return ctx;
}
