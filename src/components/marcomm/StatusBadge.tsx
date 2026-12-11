import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { statusTone, type StatusTone } from "@/components/marcomm/statusTone";

type Tone = StatusTone;

const toneStyles: Record<Tone, string> = {
  success: "bg-success/10 text-success border-success/20",
  warning: "bg-warning/10 text-warning border-warning/20",
  muted: "bg-muted text-muted-foreground border-border",
  destructive: "bg-destructive/10 text-destructive border-destructive/20",
  info: "bg-info/10 text-info border-info/20",
};

/**
 * Statuses that ship lowercase in the data (`sent`, `failed`) while every other
 * badge is title case. The badge normalises presentation without touching the
 * stored value.
 */
function displayLabel(status: string): string {
  const trimmed = status.trim();
  if (!trimmed) return trimmed;
  if (trimmed !== trimmed.toLowerCase()) return trimmed;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

export type { StatusTone };

interface StatusBadgeProps {
  status: string;
  /**
   * Entity the status belongs to. Only needed where the same word means
   * different things per entity — see `entityStatusTones` in statusTone.ts.
   */
  entity?: string;
  /** Optional label override; defaults to the status text. */
  children?: ReactNode;
  className?: string;
}

export function StatusBadge({ status, entity, children, className }: StatusBadgeProps) {
  const tone = statusTone(status, entity);
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium",
        toneStyles[tone],
        className,
      )}
    >
      {children ?? displayLabel(status)}
    </span>
  );
}
