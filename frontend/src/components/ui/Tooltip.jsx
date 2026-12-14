/*
 * File: Tooltip.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Origin-aware Base UI tooltip with instant subsequent hover swaps (data-instant).
 */

import { isValidElement } from "react";
import { Tooltip } from "@base-ui/react/tooltip";

export function AppTooltipProvider({ children }) {
  return (
    <Tooltip.Provider delay={260} closeDelay={0}>
      {children}
    </Tooltip.Provider>
  );
}

export function AppTooltip({ children, content, sub = null, side = "top", sideOffset = 8 }) {
  if (!content || !isValidElement(children)) {
    return children;
  }

  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={children} />
      <Tooltip.Portal>
        <Tooltip.Positioner side={side} sideOffset={sideOffset} className="z-[100]">
          <Tooltip.Popup className="va-tooltip-popup">
            <span>{content}</span>
            {sub && (
              <span className="text-[10.5px] font-mono text-[var(--tooltip-sub)]">{sub}</span>
            )}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
