/*
 * File: StatusBadge.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Verification status badge with Lucide icon and tabular monospace label.
 */

import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Lock,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { STATUS_META } from "../../lib/utils.js";

const ICON_MAP = {
  checkCircle: CheckCircle2,
  shieldCheck: ShieldCheck,
  shieldAlert: ShieldAlert,
  alertTriangle: AlertTriangle,
  xCircle: XCircle,
  lock: Lock,
  info: Info,
};

export function StatusBadge({ status }) {
  const meta = STATUS_META[status] || {
    label: status || "UNKNOWN",
    iconName: "info",
    cls: "bg-zinc-500/15 text-theme-secondary border-theme",
  };
  const IconComp = ICON_MAP[meta.iconName] || Info;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-mono font-medium border ${meta.cls}`}
    >
      <IconComp className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}
