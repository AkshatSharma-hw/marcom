/** Small pieces every tab of the campaign execution page uses. */

import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ClipboardList, Clock, FilterX, Lock } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { SectionHeading, type SectionTone } from "@/components/platform/SectionHeading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  MASKED_LABEL, approvalOverdue,
  type ExecutionApproval, type HealthReason, type HealthStatus, type RiskTier, type TaskStatus,
} from "@/data/enterprise/execution";
import { HEALTH_TONE } from "./healthTone";
import type { ExecutionEnv, ExecutionRow } from "./useExecutionEnv";

export function HealthBadge({ status }: { status: HealthStatus }) {
  return (
    <StatusBadge status={HEALTH_TONE[status]} className="whitespace-nowrap">
      {status === "Late" && <Clock className="mr-1 h-3 w-3" aria-hidden="true" />}
      {status}
    </StatusBadge>
  );
}

const TASK_TONE: Record<TaskStatus, string> = {
  "To do": "Planned", "In progress": "In progress", "In approval": "In approval", Blocked: "Blocked", Done: "Completed",
};

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  return <StatusBadge status={TASK_TONE[status]} className="whitespace-nowrap">{status}</StatusBadge>;
}

export function ApprovalBadge({ approval }: { approval: ExecutionApproval }) {
  if (approvalOverdue(approval)) return <StatusBadge status="SLA breached">Overdue</StatusBadge>;
  if (approval.status === "Pending") return <StatusBadge status="In review">Pending</StatusBadge>;
  return <StatusBadge status={approval.status} />;
}

/** Risk is not a status, so it keeps clear of the status colours. */
export function RiskChip({ tier }: { tier: RiskTier }) {
  return <Badge variant="outline" className="whitespace-nowrap font-normal">{tier.charAt(0).toUpperCase()}{tier.slice(1)} risk</Badge>;
}

/** Shows nothing but the lock, so a masked value cannot be read, copied or hovered. */
export function Masked({ label = MASKED_LABEL }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
      <Lock className="h-3 w-3" aria-hidden="true" /> {label}
    </span>
  );
}

export function ReasonList({ reasons, budgetVisible }: { reasons: HealthReason[]; budgetVisible: boolean }) {
  const shown = reasons.filter((r) => budgetVisible || r.kind !== "budget");
  const withheld = shown.length < reasons.length;
  if (shown.length === 0 && !withheld) return <span className="text-xs text-muted-foreground">Nothing outstanding.</span>;
  return (
    <ul className="space-y-0.5 text-xs text-muted-foreground">
      {shown.map((r) => <li key={r.text}>{r.text}</li>)}
      {withheld && <li><Masked label="Budget reason restricted" /></li>}
    </ul>
  );
}

export function NoCampaigns({ env, hint }: { env: ExecutionEnv; hint: string }) {
  return (
    <EmptyState
      icon={ClipboardList}
      title={env.agency ? "No campaigns are assigned to your agency" : "No campaigns in this scope"}
      hint={hint}
      actionSlot={<Button asChild size="sm" className="mt-4"><Link to="/campaigns">Open campaigns</Link></Button>}
    />
  );
}

export const ALL_CAMPAIGNS = "all";

export function CampaignPicker(props: {
  env: ExecutionEnv;
  value: string;
  onChange: (campaignId: string) => void;
  allowAll?: boolean;
}) {
  return (
    <Select value={props.value} onValueChange={props.onChange}>
      <SelectTrigger className="h-8 w-72 max-w-full" aria-label="Campaign"><SelectValue /></SelectTrigger>
      <SelectContent>
        {props.allowAll && <SelectItem value={ALL_CAMPAIGNS}>All campaigns in view</SelectItem>}
        {props.env.rows.map((row: ExecutionRow) => <SelectItem key={row.id} value={row.id}>{row.campaign.name}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/**
 * A band of a tab. Given an icon or a summary it opens with the platform section
 * heading (icon in a tinted circle, the band's own total at the right); without
 * either it keeps the plain heading every existing caller was written against.
 */
export function Section(props: {
  title: string;
  hint?: string;
  actions?: ReactNode;
  icon?: ReactNode;
  /** The band's total, computed from the rows it shows. */
  summary?: ReactNode;
  tone?: SectionTone;
  children: ReactNode;
}) {
  const platform = props.icon !== undefined || props.summary !== undefined;
  return (
    <section className="space-y-2">
      {platform ? (
        <div className="space-y-1">
          <SectionHeading icon={props.icon} title={props.title} summary={props.summary} tone={props.tone} />
          {(props.hint || props.actions) && (
            <div className="flex flex-wrap items-end justify-between gap-2">
              {props.hint ? <p className="text-xs text-muted-foreground">{props.hint}</p> : <span />}
              {props.actions}
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-sm font-medium">{props.title}</h2>
            {props.hint && <p className="text-xs text-muted-foreground">{props.hint}</p>}
          </div>
          {props.actions}
        </div>
      )}
      {props.children}
    </section>
  );
}

/** Shown in place of a list when a status card leaves it with no rows. */
export function NoneInFilter({ what, onClear }: { what: string; onClear: () => void }) {
  return (
    <EmptyState
      icon={FilterX}
      title={`No ${what}`}
      hint="The card picked above matches nothing in view. The rest of the list is still there."
      action={{ label: "Show all", onClick: onClear }}
    />
  );
}
