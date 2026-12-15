/*
 * File: App.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Root application shell with MotionConfig, Base UI TooltipProvider, single Sonner Toaster,
 * instant page switching, and persistent chrome.
 */

import { MotionConfig } from "motion/react";
import { Toaster } from "sonner";
import { AppProvider, useAppStore } from "./lib/useAppStore.jsx";
import { AppTooltipProvider } from "./components/ui/Tooltip.jsx";
import { ConfirmModal } from "./components/ui/ConfirmModal.jsx";
import { Sidebar, MobileTopbar } from "./components/Sidebar.jsx";
import { ChallengeBanner } from "./components/ChallengeBanner.jsx";
import { ConsoleDrawer } from "./components/ConsoleDrawer.jsx";
import { CommandPalette } from "./components/CommandPalette.jsx";
import { AddAccountModal } from "./components/AddAccountModal.jsx";
import { EditAccountModal } from "./components/EditAccountModal.jsx";
import { DashboardPage } from "./pages/DashboardPage.jsx";
import { QueuePage } from "./pages/QueuePage.jsx";
import { TokensPage } from "./pages/TokensPage.jsx";
import { AuditPage } from "./pages/AuditPage.jsx";
import { ProfilesPage } from "./pages/ProfilesPage.jsx";
import { SettingsPage } from "./pages/SettingsPage.jsx";

const PAGE_MAP = {
  dashboard: DashboardPage,
  queue: QueuePage,
  tokens: TokensPage,
  audit: AuditPage,
  profiles: ProfilesPage,
  settings: SettingsPage,
};

const TABLE_PAGES = new Set(["queue", "tokens", "audit", "profiles"]);

function AppShell() {
  const { page, theme } = useAppStore();
  const ActivePage = PAGE_MAP[page] || DashboardPage;
  const isTablePage = TABLE_PAGES.has(page);

  return (
    <AppTooltipProvider>
      <div className="flex h-dvh overflow-hidden relative bg-app text-theme-primary">
        <Sidebar />

        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <MobileTopbar />
          <ChallengeBanner />
          <main
            className={
              isTablePage
                ? "flex-1 min-h-0 flex flex-col overflow-y-auto scroll-contain p-4 sm:p-6"
                : "flex-1 overflow-y-auto scroll-contain p-4 sm:p-6"
            }
          >
            <ActivePage />
          </main>
          <ConsoleDrawer />
        </div>
      </div>

      <CommandPalette />
      <AddAccountModal />
      <EditAccountModal />
      <ConfirmModal />

      <Toaster
        theme={theme === "light" ? "light" : "dark"}
        position="top-right"
        richColors
        closeButton
        toastOptions={{
          style: {
            fontFamily: '"Inter", system-ui, sans-serif',
          },
        }}
      />
    </AppTooltipProvider>
  );
}

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AppProvider>
        <AppShell />
      </AppProvider>
    </MotionConfig>
  );
}

export default App;
