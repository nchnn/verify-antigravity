/*
 * File: InfoHint.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Inline help icon with origin-aware tooltip.
 */

import { Info } from "lucide-react";
import { AppTooltip } from "./Tooltip.jsx";

export function InfoHint({ text, side = "top" }) {
  return (
    <AppTooltip content={text} side={side}>
      <button
        type="button"
        className="inline-flex items-center justify-center w-4 h-4 rounded-full text-theme-muted hover:text-theme-primary transition-colors duration-150"
        aria-label={text}
      >
        <Info className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    </AppTooltip>
  );
}
