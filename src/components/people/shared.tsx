/** Small pieces every tab of the people page uses. */

import { Users } from "lucide-react";

import { Masked } from "@/components/marcomm/Masked";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Button } from "@/components/ui/button";
import { LEVELS, levelLabel, type PlanStatus, type ReviewState, type RoleStatus } from "@/data/enterprise/people";
import { cn } from "@/lib/utils";
import { ROLE_TONE } from "./roleTone";

/** Global access rule: a masked value shows a lock and cannot be selected to copy. */
export function PersonEmail({ email, showPii }: { email: string; showPii: boolean }) {
  return <Masked value={email} locked={!showPii} testId="masked-email" />;
}

export function RoleStatusBadge({ status }: { status: RoleStatus }) {
  return <StatusBadge status={ROLE_TONE[status]}>{status}</StatusBadge>;
}

export function PlanStatusBadge({ status }: { status: PlanStatus }) {
  return <StatusBadge status={status} />;
}

/* Late is not broken: an overdue review waits on a person, so it is amber. */
const REVIEW_TONE: Record<ReviewState, string> = { Overdue: "At risk", "Due soon": "Planned", Scheduled: "Scheduled" };

export function ReviewBadge({ state }: { state: ReviewState }) {
  return <StatusBadge status={REVIEW_TONE[state]}>{state}</StatusBadge>;
}

/**
 * A skill level as its label over a thin bar, out of the top level. The bar is only a
 * second reading of the label beside it, so it is hidden from assistive tech.
 */
export function LevelBar({ level, muted = false }: { level: number; muted?: boolean }) {
  const share = Math.min(Math.max(level, 0), LEVELS.length) / LEVELS.length;
  return (
    <span className="inline-flex min-w-28 flex-col gap-1">
      <span className="whitespace-nowrap">{levelLabel(level)}</span>
      <span className="block h-1 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <span
          className={cn("block h-full rounded-full", muted ? "bg-muted-foreground/40" : "bg-info")}
          style={{ width: `${share * 100}%` }}
        />
      </span>
    </span>
  );
}

/** One explaining line and one primary action. */
export function ScopeEmpty(props: { title: string; onClear: () => void }) {
  return <EmptyState icon={Users} title={props.title} action={{ label: "Clear scope", onClick: props.onClear }} />;
}

export function RowAction(props: { label: string; name: string; onClick: () => void; disabled?: boolean }) {
  return (
    <Button
      variant="outline"
      size="sm"
      className="h-7"
      aria-label={`${props.label}: ${props.name}`}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.label}
    </Button>
  );
}
