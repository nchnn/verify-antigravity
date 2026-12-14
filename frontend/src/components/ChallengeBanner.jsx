/*
 * File: ChallengeBanner.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Interactive challenge banner with QR preview, worker focus, and tabular countdown.
 */

import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { AlertTriangle, Clock, ExternalLink, Monitor, QrCode } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api.js";
import { useAppStore } from "../lib/useAppStore.jsx";
import { Button } from "./ui/Button.jsx";
import { CopyButton } from "./ui/CopyButton.jsx";
import { AppTooltip } from "./ui/Tooltip.jsx";

export function ChallengeBanner() {
  const { runStatus } = useAppStore();
  const [selectedEmail, setSelectedEmail] = useState(null);
  const shouldReduce = useReducedMotion();

  const list =
    runStatus.active_challenges && runStatus.active_challenges.length > 0
      ? runStatus.active_challenges
      : runStatus.active_challenge
      ? [runStatus.active_challenge]
      : [];

  const active = list.find((c) => c.email === selectedEmail) || list[0] || null;

  const elapsed = active
    ? active.started_at_epoch
      ? Math.floor(Date.now() / 1000 - active.started_at_epoch)
      : active.elapsed_seconds || 0
    : 0;
  const remaining = active ? Math.max(0, (active.timeout_seconds || 120) - elapsed) : 0;

  const typeLabel =
    active?.challenge_type === "qr_code"
      ? "QR CODE VERIFICATION"
      : active?.challenge_type === "phone_validation"
      ? "PHONE VALIDATION REQUIRED"
      : active?.challenge_type === "two_factor"
      ? "2FA / PHONE PROMPT"
      : "RECAPTCHA / INTERACTIVE CHECK";

  const handleFocusWorker = async (slotId) => {
    try {
      await api.focusWorker(slotId);
      toast.success(`Brought ${slotId} Chrome window to front`);
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <AnimatePresence>
      {active && (
        <motion.div
          key="challenge-banner"
          initial={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -8 }}
          transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
          className="bg-amber-950/90 border-b border-amber-500/40 px-4 sm:px-6 py-3.5 shrink-0"
        >
          <div className="max-w-6xl mx-auto">
            {list.length > 1 && (
              <div className="flex flex-wrap gap-1.5 mb-2.5">
                {list.map((item) => {
                  const isSelected = item.email === active.email;
                  return (
                    <button
                      key={item.email}
                      type="button"
                      onClick={() => setSelectedEmail(item.email)}
                      className={`px-2.5 py-1 rounded-md text-xs font-mono border transition-colors duration-150 ${
                        isSelected
                          ? "bg-amber-500 text-zinc-950 border-amber-400 font-bold"
                          : "bg-amber-900/50 text-amber-200 border-amber-500/30 hover:bg-amber-900/80"
                      }`}
                    >
                      {item.worker_slot ? `[${item.worker_slot}] ` : ""}
                      {item.email}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex flex-col md:flex-row items-start md:items-center gap-4">
              {active.qr_image_base64 && (
                <div className="shrink-0 bg-white p-2 rounded-xl border border-amber-400/60 shadow-lg">
                  <img
                    src={active.qr_image_base64}
                    alt="Google Verification QR"
                    className="w-32 h-32 object-contain"
                  />
                </div>
              )}

              <div className="flex-1 min-w-0 w-full">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-300 text-xs font-bold tracking-wide">
                    {active.challenge_type === "qr_code" ? (
                      <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>ACTION REQUIRED: {typeLabel}</span>
                  </span>

                  {active.worker_slot && (
                    <span className="px-1.5 py-0.5 rounded bg-indigo-500/25 border border-indigo-400/40 text-indigo-200 text-xs font-mono">
                      {active.worker_slot}
                    </span>
                  )}

                  <span className="text-sm font-mono text-amber-100">{active.email || ""}</span>

                  <span className="ml-auto inline-flex items-center gap-1 text-xs font-mono tabular-nums px-2 py-0.5 rounded bg-amber-900/80 text-amber-200 border border-amber-500/40">
                    <Clock className="w-3 h-3" aria-hidden="true" />
                    <span>{remaining}s left</span>
                  </span>
                </div>

                {active.message && (
                  <p className="mt-1.5 text-xs sm:text-sm text-amber-100/90">{active.message}</p>
                )}

                {(active.worker_slot || active.deep_link || active.validation_url) && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {active.worker_slot && (
                      <AppTooltip content="Bring this worker's Chrome window above other windows">
                        <Button
                          variant="success"
                          size="xs"
                          onClick={() => handleFocusWorker(active.worker_slot)}
                        >
                          <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Bring Chrome ({active.worker_slot}) to Front</span>
                        </Button>
                      </AppTooltip>
                    )}

                    {active.deep_link && (
                      <>
                        <AppTooltip content="Open Google verification prompt in a new tab">
                          <a
                            href={active.deep_link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="va-btn px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-xs"
                          >
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Open Deep Link</span>
                          </a>
                        </AppTooltip>
                        <AppTooltip content="Copy verification deep link to clipboard">
                          <CopyButton
                            text={active.deep_link}
                            toastMessage="Deep link copied"
                            aria-label="Copy deep link"
                          />
                        </AppTooltip>
                      </>
                    )}

                    {active.validation_url && (
                      <>
                        <AppTooltip content="Open Google account validation URL">
                          <a
                            href={active.validation_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="va-btn va-btn-primary px-3 py-1.5 text-xs font-semibold"
                          >
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Open Validation URL</span>
                          </a>
                        </AppTooltip>
                        <AppTooltip content="Copy validation URL to clipboard">
                          <CopyButton
                            text={active.validation_url}
                            toastMessage="Validation URL copied"
                            aria-label="Copy validation URL"
                          />
                        </AppTooltip>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
