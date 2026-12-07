/** Small pieces every tab of the persona page uses. */

import { Link } from "react-router-dom";
import { CircleCheck, Info, TriangleAlert } from "lucide-react";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import {
  checkAgainstPlan, driftActionBlockers, fmtChange, fmtCount, fmtRate, suggestedAction,
  type BehaviourField, type DriftCase, type DriftState, type EventDefinition, type EventStatus,
  type RuleSetStatus, type TrackingPlanEntry,
} from "@/data/enterprise/personas";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PersonasEnv } from "./usePersonasEnv";

/* A person is the bottleneck on an open alert or a review, so those two are amber.
   Watching is the system at work, so it is blue. */
const DRIFT_TONE: Record<DriftState, string> = {
  Watching: "Monitoring",
  Open: "At risk",
  Acknowledged: "Completed",
  "In review": "In review",
  "Review closed": "Completed",
  Superseded: "Archived",
};
const DRIFT_LABEL: Record<DriftState, string> = {
  Watching: "Watching",
  Open: "Waiting on owner",
  Acknowledged: "Acknowledged",
  "In review": "In review",
  "Review closed": "Review closed",
  Superseded: "Superseded",
};

export function DriftBadge({ state }: { state: DriftState }) {
  return <StatusBadge status={DRIFT_TONE[state]}>{DRIFT_LABEL[state]}</StatusBadge>;
}

const RULE_SET_TONE: Record<RuleSetStatus, string> = {
  Draft: "Draft",
  "Awaiting approval": "In approval",
  Approved: "Approved",
  Published: "Published",
  Superseded: "Archived",
};

export function RuleSetBadge({ status }: { status: RuleSetStatus }) {
  return <StatusBadge status={RULE_SET_TONE[status]}>{status}</StatusBadge>;
}

/* `Active` is the crisis word in the shared tone map, so a healthy definition
   borrows the green status and keeps its own label. */
export function EventStatusBadge({ status }: { status: EventStatus }) {
  return <StatusBadge status={status === "Active" ? "On track" : "Draft"}>{status}</StatusBadge>;
}

/** FR-3.3.02. A person has to fix an unplanned event, so the warning is amber. */
export function PlanCheckCell(props: {
  definition: Pick<EventDefinition, "name" | "property">;
  plan: readonly TrackingPlanEntry[];
}) {
  const { warning } = checkAgainstPlan(props.definition, props.plan);
  if (!warning) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-success">
        <CircleCheck className="h-3 w-3" aria-hidden="true" /> In the plan
      </span>
    );
  }
  return (
    <span className="flex items-start gap-1 text-xs text-warning" data-testid="plan-warning">
      <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" /> {warning}
    </span>
  );
}

/** FR-3.3.01. Where a computed figure came from, on hover or focus. */
function SourceHover({ field }: { field: BehaviourField }) {
  const events = field.sourceEvents.join(", ");
  return (
    <HoverCard openDelay={120} closeDelay={60}>
      <HoverCardTrigger asChild>
        <button
          type="button"
          aria-label={`${field.label} source`}
          className="inline-flex items-center gap-1 rounded-sm text-[11px] text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Computed <Info className="h-3 w-3" aria-hidden="true" />
          <span className="sr-only">from {events}, {field.window}</span>
        </button>
      </HoverCardTrigger>
      <HoverCardContent className="w-72 space-y-1.5 text-xs" data-testid="field-source">
        <p className="font-medium">{field.label}</p>
        <p>Source event: <span className="font-mono text-[11px]">{events}</span></p>
        <p>Time window: {field.window}</p>
      </HoverCardContent>
    </HoverCard>
  );
}

export function OriginMark({ field }: { field: BehaviourField }) {
  if (field.origin === "Computed") return <SourceHover field={field} />;
  return (
    <Badge variant="outline" className="px-1.5 py-0 text-[11px] font-normal text-muted-foreground">
      {field.origin}
    </Badge>
  );
}

/** FR-3.3.04. The metric, the change, the suggested action and the owner's two answers. */
export function DriftAlertBox(props: { env: PersonasEnv; kase: DriftCase; note?: string }) {
  const { env, kase, note } = props;
  const profile = env.profileOf(kase.personaId);
  const metric = env.metricLabel(kase.eventName);
  const blockers = profile ? driftActionBlockers(kase, profile, env.actorId) : ["No profile."];
  return (
    <div className="space-y-1.5 rounded-md border border-warning/30 bg-warning/5 p-3 text-xs" data-testid="drift-alert">
      <p className="flex items-center gap-1 font-medium">
        <TriangleAlert className="h-3.5 w-3.5 text-warning" aria-hidden="true" /> Drift alert: {metric}
      </p>
      <p>
        <span className="font-medium">Change:</span> {fmtChange(kase.changePct)} against a baseline of{" "}
        {fmtCount(kase.baseline)} a week, beyond the {fmtRate(kase.thresholdPct)} threshold for {kase.weeksBeyond} weeks
        (to {fmtDate(kase.lastWeekEnding)}).
      </p>
      <p>
        <span className="font-medium">Suggested action:</span>{" "}
        {suggestedAction(kase, metric, env.personaName(kase.personaId), env.brandName(kase.brandId))}
      </p>
      {note && <p className="text-muted-foreground">Note from the last scan: {note}</p>}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button size="sm" variant="outline" className="h-7" disabled={blockers.length > 0} onClick={() => env.answerAlert(kase, "Acknowledged")}>
          Acknowledge
        </Button>
        <Button size="sm" variant="outline" className="h-7" disabled={blockers.length > 0} onClick={() => env.answerAlert(kase, "Review opened")}>
          Open review
        </Button>
        {blockers.length > 0 && profile && (
          <span className="text-muted-foreground">Only {env.personName(profile.ownerStakeholderId)}, the persona owner, can answer this.</span>
        )}
      </div>
    </div>
  );
}

/** The existing persona tab lives on the audiences page and is not rebuilt here. */
export function AudiencesLink({ className, children = "Open customer personas" }: { className?: string; children?: string }) {
  return <Link to="/audiences" className={cn("text-info underline", className)}>{children}</Link>;
}
