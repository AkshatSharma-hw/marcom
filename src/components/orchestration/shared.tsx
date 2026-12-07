/** Small pieces every tab of the journey orchestration page uses. */

import type { ReactNode } from "react";
import { Lock } from "lucide-react";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  journeyCycle, type JourneyStatus, type JourneyStep, type LedgerOutcome, type OrchestrationJourney,
  type PositionState, type StepProblem,
} from "@/data/enterprise/orchestration";
import { OUTCOME_TONE, POSITION_TONE } from "./tones";
import type { OrchestrationEnv } from "./useOrchestrationEnv";

export { MaskedValue, Note, SectionTitle, WarningNote } from "@/components/automation/shared";
export { ErrorSummary, Field, PickList, SimulatedChip } from "@/components/programs/shared";

export function JourneyStatusBadge({ status }: { status: JourneyStatus }) {
  return <StatusBadge status={status} entity="Journey" />;
}

export function CycleBadge({ steps }: { steps: readonly JourneyStep[] }) {
  return <Badge variant="outline" className="whitespace-nowrap font-normal text-muted-foreground">{journeyCycle(steps)} cycle</Badge>;
}

export function OutcomeBadge({ outcome }: { outcome: LedgerOutcome }) {
  return <StatusBadge status={OUTCOME_TONE[outcome]}>{outcome}</StatusBadge>;
}

export function PositionBadge({ state }: { state: PositionState }) {
  return <StatusBadge status={POSITION_TONE[state]}>{state}</StatusBadge>;
}

/** Why the page is read-only for this role, in the spec's words. */
export function RoleNote({ env }: { env: OrchestrationEnv }) {
  if (env.canCreate) return null;
  return (
    <p className="flex items-center gap-1 text-xs text-muted-foreground" data-testid="read-only-note">
      <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
      {env.canReview
        ? "Legal/Compliance Reviewer stands in for the spec's legal role: you can read everything and review consent rules."
        : env.canEdit
          ? "Read only for consumer brands' journeys. The Campaign Manager creates, edits, caps and deletes them; you edit employee journeys."
          : "Read only. The spec's lifecycle marketing manager maps to Campaign Manager, who edits consumer brands' journeys; Internal Comms Manager edits employee journeys."}
    </p>
  );
}

/** FR-5.2.01. Names each step and what it lacks. */
export function StepProblemList({ problems, onPick }: { problems: readonly StepProblem[]; onPick?: (stepId: string) => void }) {
  return (
    <ul className="mt-1 space-y-0.5" data-testid="step-problems">
      {problems.map((p) => (
        <li key={p.stepId}>
          {onPick ? (
            <button type="button" className="text-left text-info underline" onClick={() => onPick(p.stepId)}>
              Step {p.position}, {p.label}
            </button>
          ) : (
            <span>Step {p.position}, {p.label}</span>
          )}
          : {p.problems.join("; ")}
        </li>
      ))}
    </ul>
  );
}

export function JourneyPicker(props: { journeys: readonly OrchestrationJourney[]; value: string; onChange: (id: string) => void }) {
  return (
    <Select value={props.value} onValueChange={props.onChange}>
      <SelectTrigger className="h-8 w-80" aria-label="Journey"><SelectValue placeholder="Choose a journey" /></SelectTrigger>
      <SelectContent>
        {props.journeys.map((j) => <SelectItem key={j.id} value={j.id}>{j.name}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

export function Stat({ label, value, testId }: { label: string; value: ReactNode; testId?: string }) {
  return (
    <div className="rounded-md border p-2" data-testid={testId}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-xl font-normal tabular-nums">{value}</div>
    </div>
  );
}
