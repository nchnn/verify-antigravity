/*
 * File: CopyButton.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Copy action button with blur-swap Check/Copy feedback and zero layout shift.
 */

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { copyTextToClipboard } from "../../lib/utils.js";

export function CopyButton({
  getText,
  text,
  toastMessage = "Copied to clipboard",
  icon: CustomIcon = Copy,
  variant = "icon",
  className = "",
  label = null,
  ...props
}) {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleClick = async (e) => {
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    try {
      const value = getText ? await getText() : text;
      await copyTextToClipboard(value || "");
      setCopied(true);
      toast.success(toastMessage, { duration: 2000 });
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      toast.error(err?.message || "Clipboard copy failed");
    } finally {
      setBusy(false);
    }
  };

  const baseCls = variant === "icon" ? "va-btn-icon" : "va-btn va-btn-secondary px-2.5 py-1 text-xs";

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={props.disabled || busy}
      className={`${baseCls} ${className}`}
      {...props}
    >
      <span className="relative inline-flex items-center justify-center w-3.5 h-3.5 shrink-0">
        <CustomIcon
          className={`w-3.5 h-3.5 va-blur-swap ${
            copied ? "opacity-0 scale-90 blur-[2px]" : "opacity-100 scale-100 blur-0"
          }`}
          aria-hidden="true"
        />
        <Check
          className={`w-3.5 h-3.5 text-emerald-400 absolute inset-0 va-blur-swap ${
            copied ? "opacity-100 scale-100 blur-0" : "opacity-0 scale-90 blur-[2px]"
          }`}
          aria-hidden="true"
        />
      </span>
      {label && <span>{label}</span>}
    </button>
  );
}
