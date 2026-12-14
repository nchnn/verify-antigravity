/*
 * File: ConfirmModal.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Promise-driven confirmation dialog powered by Base UI Dialog.
 */

import { AlertTriangle, Info } from "lucide-react";
import { useAppStore } from "../../lib/useAppStore.jsx";
import { Button } from "./Button.jsx";
import { Modal } from "./Modal.jsx";

export function ConfirmModal() {
  const { confirmState, resolveConfirm } = useAppStore();
  const open = Boolean(confirmState);
  const danger = Boolean(confirmState?.danger);

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) resolveConfirm(false);
      }}
      title={confirmState?.title || "Confirm Action"}
      maxWidth="max-w-md"
      icon={
        danger ? (
          <AlertTriangle className="w-5 h-5 text-rose-400" aria-hidden="true" />
        ) : (
          <Info className="w-5 h-5 text-accent" aria-hidden="true" />
        )
      }
    >
      <div className="px-5 py-4 text-xs sm:text-sm text-theme-secondary leading-relaxed">
        {confirmState?.message || ""}
      </div>
      <div className="px-5 py-3.5 bg-elevated border-t border-theme flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={() => resolveConfirm(false)}>
          {confirmState?.cancelLabel || "Cancel"}
        </Button>
        <Button
          variant={danger ? "danger" : "primary"}
          size="sm"
          onClick={() => resolveConfirm(true)}
          className={
            danger
              ? "bg-rose-600 hover:bg-rose-500 text-white border-rose-500/40 font-semibold"
              : "font-semibold"
          }
          autoFocus
        >
          {confirmState?.confirmLabel || "Confirm"}
        </Button>
      </div>
    </Modal>
  );
}
