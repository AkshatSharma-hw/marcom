/** Small pieces the agency tabs share. */

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Field } from "@/components/programs/shared";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  EXIT_THRESHOLD, belowExitThreshold, hasContract, weightedScore,
  type AgencyRecord, type AgencyScorecard, type AgencyStatus, type FeeState,
} from "@/data/enterprise/agencies";

/* `Active` is the crisis word in the shared tone map, so a working agency borrows the
   green status and keeps its own label. */
const AGENCY_TONE: Record<AgencyStatus, string> = {
  Active: "On track",
  "Under review": "In review",
  Exiting: "Planned",
  Inactive: "Archived",
};

export function AgencyStatusBadge({ status }: { status: AgencyStatus }) {
  return <StatusBadge status={AGENCY_TONE[status]}>{status}</StatusBadge>;
}

/* A held fee waits on a person to confirm the outcome, so it is amber and not red. */
const FEE_TONE: Record<FeeState, string> = {
  Held: "In review",
  Payable: "Approved",
  "Not earned": "Archived",
  Released: "Completed",
};

export function FeeStateBadge({ state }: { state: FeeState }) {
  return <StatusBadge status={FEE_TONE[state]}>{state}</StatusBadge>;
}

export function ContractCell({ record }: { record: Pick<AgencyRecord, "contractReference"> }) {
  if (!hasContract(record)) return <StatusBadge status="Blocked">No contract</StatusBadge>;
  return <span className="whitespace-nowrap text-sm">{record.contractReference}</span>;
}

export function ScoreBadge({ card }: { card: Pick<AgencyScorecard, "scores" | "weights"> | undefined }) {
  if (!card) return <span className="text-xs text-muted-foreground">Not scored</span>;
  const below = belowExitThreshold(card);
  return (
    <span title={below ? `Below the exit threshold of ${EXIT_THRESHOLD}` : undefined}>
      <StatusBadge status={below ? "At risk" : "On track"}>{weightedScore(card).toFixed(1)}</StatusBadge>
    </span>
  );
}

/** `PickList` with a disabled state, for a field the role can see and not change. */
export function LockedPick(props: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
  disabled?: boolean;
  error?: string;
  hint?: string;
}) {
  return (
    <Field label={props.label} error={props.error} hint={props.hint}>
      <Select value={props.value} onValueChange={props.onChange} disabled={props.disabled}>
        <SelectTrigger id={props.id} aria-label={props.label}><SelectValue placeholder="Choose" /></SelectTrigger>
        <SelectContent>
          {props.options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </Field>
  );
}
