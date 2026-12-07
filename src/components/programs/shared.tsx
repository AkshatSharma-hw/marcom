/** Small pieces every tab of the program review page uses. */

import type { ReactNode } from "react";

import { KpiTile } from "@/components/marcomm/KpiTile";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { DraftErrors, FollowUpState } from "@/data/enterprise/programs";
import type { DecisionKind, ProgramStatus } from "@/data/enterprise/loop";
import { TODAY } from "@/data/selectors/campaignSelectors";
import { fmtDateShort, plural } from "@/lib/format";

export function Field(props: { id?: string; label: string; error?: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={props.id}>{props.label}</Label>
      {props.children}
      {props.hint && <p className="text-xs text-muted-foreground">{props.hint}</p>}
      {props.error && <p className="text-xs text-destructive">{props.error}</p>}
    </div>
  );
}

/** The summary at the top of a form. The field errors sit next to their fields. */
export function ErrorSummary({ errors }: { errors: DraftErrors }) {
  const messages = Object.values(errors).filter(Boolean);
  if (messages.length === 0) return null;
  return (
    <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
      <p className="font-medium">{plural(messages.length, "item")} to fix before saving</p>
      <ul className="mt-1 list-disc pl-4">
        {messages.map((message) => <li key={message}>{message}</li>)}
      </ul>
    </div>
  );
}

export function PickList(props: {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
  placeholder?: string;
  error?: string;
  hint?: string;
}) {
  return (
    <Field label={props.label} error={props.error} hint={props.hint}>
      <Select value={props.value} onValueChange={props.onChange}>
        <SelectTrigger id={props.id} aria-label={props.label}>
          <SelectValue placeholder={props.placeholder ?? "Choose"} />
        </SelectTrigger>
        <SelectContent>
          {props.options.map((option) => (
            <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/* `Active` is the crisis word in the shared tone map, so a healthy program borrows
   the green and grey statuses and keeps its own label. */
const PROGRAM_TONE: Record<ProgramStatus, string> = { Draft: "Draft", Active: "On track", Closed: "Archived" };

export function ProgramStatusBadge({ status }: { status: ProgramStatus }) {
  return <StatusBadge status={PROGRAM_TONE[status]}>{status}</StatusBadge>;
}

export function DecisionBadge({ decision }: { decision: DecisionKind }) {
  return <Badge variant="outline" className="font-normal">{decision}</Badge>;
}

/* Late is not broken: an overdue follow-up waits on a person, so it is amber. */
const FOLLOW_UP_TONE: Record<FollowUpState, string> = {
  Overdue: "At risk",
  "Outcome recorded": "Completed",
  "Awaiting review": "Planned",
};

export function FollowUpBadge({ state }: { state: FollowUpState }) {
  return <StatusBadge status={FOLLOW_UP_TONE[state]}>{state}</StatusBadge>;
}

export function SimulatedChip({ children = "Simulated" }: { children?: ReactNode }) {
  return <Badge variant="outline" className="font-normal text-muted-foreground">{children}</Badge>;
}

/** A tile with its definition on hover and its period, refresh and source below. */
export function DefinedTile(props: { label: string; value: ReactNode; definition: string; source: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div tabIndex={0} className="h-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <KpiTile
            className="h-full"
            label={props.label}
            value={props.value}
            sub={`As of ${fmtDateShort(TODAY)} · ${props.source} · seeded data`}
          />
        </div>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">{props.definition}</TooltipContent>
    </Tooltip>
  );
}
