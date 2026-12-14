/*
 * File: Button.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Tactile button primitive with fixed-width grid loading overlay (zero layout shift).
 */

import { Loader2 } from "lucide-react";

const VARIANT_CLASSES = {
  primary: "va-btn va-btn-primary",
  secondary: "va-btn va-btn-secondary",
  ghost: "va-btn va-btn-ghost",
  danger: "va-btn va-btn-danger",
  success: "va-btn va-btn-success",
  amber: "va-btn va-btn-amber",
  icon: "va-btn-icon",
  iconAccent: "va-btn-icon va-btn-icon-accent",
  iconDanger: "va-btn-icon va-btn-icon-danger",
};

const SIZE_CLASSES = {
  xs: "px-2.5 py-1 text-xs",
  sm: "px-3.5 py-1.5 text-xs",
  md: "px-4 py-2 text-xs sm:text-sm",
  icon: "",
};

export function Button({
  children,
  variant = "secondary",
  size = "sm",
  loading = false,
  loadingText = null,
  disabled = false,
  className = "",
  type = "button",
  ...props
}) {
  const isIcon = variant.startsWith("icon");
  const variantCls = VARIANT_CLASSES[variant] || VARIANT_CLASSES.secondary;
  const sizeCls = isIcon ? "" : SIZE_CLASSES[size] || SIZE_CLASSES.sm;

  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`${variantCls} ${sizeCls} ${className}`}
      {...props}
    >
      <span className="grid place-items-center">
        <span
          className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5 ${
            loading ? "invisible" : ""
          }`}
        >
          {children}
        </span>
        {loading && (
          <span className="col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5">
            <Loader2 className="w-3.5 h-3.5 va-spin shrink-0" aria-hidden="true" />
            {loadingText && <span>{loadingText}</span>}
          </span>
        )}
      </span>
    </button>
  );
}
