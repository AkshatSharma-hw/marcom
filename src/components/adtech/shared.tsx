/** Small pieces every tab of the AdTech page uses. */

import { MaskMark } from "@/components/marcomm/Masked";
import type { ReactNode } from "react";
import { TriangleAlert } from "lucide-react";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Badge } from "@/components/ui/badge";
import type { ConversionKind, FeedState, InvoiceStatus, MediaLineStatus, PaceReading, UploadStatus } from "@/data/enterprise/adtech";
import { fmtMoney } from "@/data/enterprise/accounts";
import { FROZEN_LINE_STATUS } from "@/data/enterprise/adtech";
import { moneyHint } from "@/data/enterprise/channels";
import { INVOICE_TONE, LINE_TONE } from "./tones";

/** R08: a line a crisis freeze holds reads Frozen, with the reason on hover. */
export function LineStatusBadge({ status, frozen }: { status: MediaLineStatus; frozen?: string | null }) {
  if (frozen) {
    return (
      <span title={frozen} data-frozen="true">
        <StatusBadge status="Paused">{FROZEN_LINE_STATUS}</StatusBadge>
      </span>
    );
  }
  return <StatusBadge status={LINE_TONE[status]}>{status}</StatusBadge>;
}

/** `hidden` is for a budget figure the role may not read: the mask, with no title behind it. */
export function Money({ value, currency, hidden = false }: { value: number; currency: string; hidden?: boolean }) {
  if (hidden) return <MaskMark />;
  return <span title={moneyHint(value, currency)}>{fmtMoney(value, currency)}</span>;
}

const signed = (pct: number): string => `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;

/* Off pace waits on a buyer's decision, so it is amber whichever way it is off. */
export function PaceBadge({ pace }: { pace: PaceReading }) {
  if (pace.deviationPct === null) return <StatusBadge status="Planned">{pace.state}</StatusBadge>;
  return (
    <StatusBadge status={pace.flagged ? "At risk" : "On track"}>
      {pace.state} {signed(pace.deviationPct)}
    </StatusBadge>
  );
}

/** Spend so far against the budget, with a tick where straight-line pace would be. */
export function PaceBar({ spent, expected, budget }: { spent: number; expected: number; budget: number }) {
  const width = (value: number) => `${budget > 0 ? Math.min(100, (value / budget) * 100) : 0}%`;
  return (
    <div className="relative mt-1 h-1.5 w-32 rounded-full bg-muted" aria-hidden="true">
      <div className="h-full rounded-full bg-info" style={{ width: width(spent) }} />
      <div className="absolute -top-0.5 h-2.5 w-px bg-foreground" style={{ left: width(expected) }} />
    </div>
  );
}

export function UploadBadge({ status }: { status: UploadStatus | "Not uploaded" }) {
  return <StatusBadge status={status === "Not uploaded" ? "Draft" : status}>{status}</StatusBadge>;
}

export function ConversionKindBadge({ kind }: { kind: ConversionKind }) {
  return (
    <Badge variant="outline" className={kind === "View-through" ? "border-dashed font-normal" : "font-normal"}>
      {kind}
    </Badge>
  );
}

export function InvoiceBadge({ status }: { status: InvoiceStatus }) {
  return <StatusBadge status={INVOICE_TONE[status]}>{status}</StatusBadge>;
}

export function FeedBadge({ state }: { state: FeedState }) {
  return <StatusBadge status={state === "Live" ? "On track" : "Draft"}>{state}</StatusBadge>;
}

/** Amber: a person has to look at it. Nothing is stopped by it. */
export function WarningLine({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-1 text-xs text-warning">
      <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/** Red: something is breached or stopped. */
export function BlockedLine({ children }: { children: ReactNode }) {
  return <p className="text-xs text-destructive">{children}</p>;
}

export function TabNote({ children }: { children: ReactNode }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
}
