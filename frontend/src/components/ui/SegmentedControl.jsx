/*
 * File: SegmentedControl.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Accessible segmented pill control with critically damped Motion layoutId indicator.
 */

import { motion, useReducedMotion } from "motion/react";

export function SegmentedControl({
  options,
  value,
  onChange,
  layoutId = "segmented-pill",
  className = "",
}) {
  const shouldReduce = useReducedMotion();

  return (
    <div
      role="tablist"
      className={`inline-flex items-center rounded-lg bg-elevated border border-theme p-0.5 text-xs ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        const activeTextCls = opt.activeClassName || "text-accent";
        const activeBgCls = opt.activeBgClassName || "bg-indigo-500/16 border-indigo-500/30";

        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            title={opt.title}
            className={`relative px-2.5 py-1 rounded-md font-medium transition-colors duration-150 ${
              active ? activeTextCls : "text-theme-secondary hover:text-theme-primary"
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={
                  shouldReduce
                    ? { duration: 0 }
                    : { type: "spring", duration: 0.28, bounce: 0 }
                }
                className={`absolute inset-0 rounded-md border ${activeBgCls}`}
                aria-hidden="true"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5 tabular-nums">
              {opt.icon}
              <span>{opt.label}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
