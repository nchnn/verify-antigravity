/*
 * File: Modal.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Accessible centered Base UI Dialog with interruptible enter/exit transitions.
 */

import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { AppTooltip } from "./Tooltip.jsx";

export function Modal({
  open,
  onOpenChange,
  title,
  icon = null,
  maxWidth = "max-w-lg",
  children,
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="va-dialog-backdrop" />
        <Dialog.Popup
          className={`va-dialog-popup ${maxWidth} va-card shadow-2xl overflow-hidden`}
        >
          <div className="px-5 py-4 border-b border-theme flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              {icon && <span className="text-accent shrink-0">{icon}</span>}
              <Dialog.Title className="text-base font-semibold text-theme-primary truncate">
                {title}
              </Dialog.Title>
            </div>
            <AppTooltip content="Close (Esc)" side="left">
              <Dialog.Close
                className="va-btn-icon shrink-0"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </Dialog.Close>
            </AppTooltip>
          </div>
          {children}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
