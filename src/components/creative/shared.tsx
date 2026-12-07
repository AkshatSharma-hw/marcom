/** Small pieces every tab of the briefs page uses. */

import { MASKED_FIELD } from "@/lib/restricted";
import { useId, type ReactNode } from "react";
import { Lock } from "lucide-react";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { SimulatedBadge } from "@/components/stp/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type {
  BriefProgress, ClaimReviewState, ConceptStatus, CreativeBrief, CreativeTest, CreativeTestStatus,
} from "@/data/enterprise/creative";
import { WITHDRAWN_REVIEW_NOTE } from "@/data/enterprise/claimWithdrawal";
import type { ConceptTest, ConceptTestOutcome } from "@/data/enterprise/stp";
import { fmtDateShort } from "@/lib/format";
import { TEST_TONE } from "./previewRules";
import type { CreativeEnv } from "./useCreativeEnv";

/* Results waiting on a decision wait on a person, so they are amber. */
const PROGRESS_TONE: Record<BriefProgress, string> = {
  Draft: "Draft",
  Concepts: "Planned",
  "In test": "Running",
  "Results in": "In review",
  Decided: "Approved",
  Closed: "Completed",
};

export function ProgressBadge({ progress }: { progress: BriefProgress }) {
  return <StatusBadge status={PROGRESS_TONE[progress]}>{progress}</StatusBadge>;
}

const CONCEPT_TONE: Record<ConceptStatus, string> = {
  Draft: "Draft",
  "In test": "Running",
  Tested: "Completed",
  Chosen: "Approved",
  "Not chosen": "Archived",
};

export function ConceptBadge({ status }: { status: ConceptStatus }) {
  return <StatusBadge status={CONCEPT_TONE[status]}>{status}</StatusBadge>;
}

/* Both open states wait on a person: legal, then the brief owner. */
const REVIEW_TONE: Record<ClaimReviewState, string> = {
  "Awaiting review": "In review",
  Cleared: "Approved",
  "Sent back": "Rework",
  "Claim withdrawn": "Rework",
};

/** What a state reads as, where the state's own name does not say what to do. */
const REVIEW_LABEL: Partial<Record<ClaimReviewState, string>> = { "Claim withdrawn": WITHDRAWN_REVIEW_NOTE };

export function ClaimReviewBadge({ state }: { state: ClaimReviewState }) {
  return <StatusBadge status={REVIEW_TONE[state]}>{REVIEW_LABEL[state] ?? state}</StatusBadge>;
}

/* The tone lookup is shared with the fieldwork timeline, so it lives in previewRules. */

export function TestStatusBadge({ status }: { status: CreativeTestStatus }) {
  return <StatusBadge status={TEST_TONE[status]}>{status}</StatusBadge>;
}

/** A value this role may not see. Nothing is rendered that could be copied or hovered. */
export function Masked() {
  return (
    <span className="inline-flex select-none items-center gap-1 text-muted-foreground" data-masked="true">
      <Lock className="h-3 w-3" aria-hidden="true" /> {MASKED_FIELD}
    </span>
  );
}

/** A block stated next to the action it stopped. */
export function BlockedNote({ title, items }: { title: string; items: readonly string[] }) {
  if (items.length === 0) return null;
  return (
    <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive" data-testid="blocked-note">
      <p className="font-medium">{title}</p>
      <ul className="mt-1 list-disc pl-4">
        {items.map((item) => <li key={item}>{item}</li>)}
      </ul>
    </div>
  );
}

/** Below minimum sample waits on a person's call, so it is amber. */
export function WarningNote({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="rounded-md border border-warning/30 bg-warning/10 p-2 text-xs text-warning" data-testid="sample-warning">
      {children}
    </p>
  );
}

export function CheckList(props: {
  label: string;
  options: readonly { value: string; label: string }[];
  selected: readonly string[];
  onChange: (next: string[]) => void;
  error?: string;
  hint?: string;
  columns?: boolean;
}) {
  const baseId = useId();
  const toggle = (value: string, on: boolean) =>
    props.onChange(on ? [...props.selected, value] : props.selected.filter((v) => v !== value));
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium leading-none">{props.label}</legend>
      {props.hint && <p className="text-xs text-muted-foreground">{props.hint}</p>}
      <div className={props.columns ? "grid gap-1.5 sm:grid-cols-2" : "space-y-1.5"}>
        {props.options.map((option) => (
          <div key={option.value} className="flex items-start gap-2">
            <Checkbox
              id={`${baseId}-${option.value}`}
              checked={props.selected.includes(option.value)}
              onCheckedChange={(on) => toggle(option.value, on === true)}
            />
            <Label htmlFor={`${baseId}-${option.value}`} className="text-xs font-normal leading-4">{option.label}</Label>
          </div>
        ))}
      </div>
      {props.error && <p className="text-xs text-destructive">{props.error}</p>}
    </fieldset>
  );
}

/** Which brief the tab is on. Selecting one keeps the page's URL state. */
export function DecisionLine({ env, brief }: { env: CreativeEnv; brief: CreativeBrief }) {
  const { decision } = brief;
  if (!decision) return null;
  return (
    <p className="rounded-md bg-muted/40 p-2 text-xs" data-testid="brief-decision">
      Decision: {decision.conceptHeadline}, approved by {env.personName(decision.approverStakeholderId)} on {fmtDateShort(decision.decidedOn)}. {decision.reason} Saved to {decision.assetName}.
    </p>
  );
}

export function BriefPicker(props: {
  briefs: readonly CreativeBrief[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <Select value={props.value} onValueChange={props.onChange}>
      <SelectTrigger className="h-9 w-full max-w-md" aria-label="Choose a brief"><SelectValue placeholder="Choose a brief" /></SelectTrigger>
      <SelectContent>
        {props.briefs.map((b) => <SelectItem key={b.id} value={b.id}>{b.id}: {b.title}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/** The one way results arrive. No panel exists, so the control says exactly that. */
export function SimulateControl(props: {
  env: CreativeEnv;
  test: CreativeTest;
  record?: ConceptTest;
  onReturned: (outcome: ConceptTestOutcome) => void;
  onSimulated: (shape: "clear" | "close") => void;
}) {
  const { test, record } = props;
  if (test.status !== "Running" || !props.env.canTest(test.brandId)) return null;
  /* M3.2 keeps its own control, so a record can be answered while a run waits here. */
  if (record?.outcome) return <span className="text-xs text-muted-foreground">Already answered from M3.2</span>;
  return (
    <div className="flex flex-wrap items-center gap-1" data-testid="simulate-control">
      <SimulatedBadge />
      {record ? (
        <>
          <Button size="sm" variant="outline" className="h-7" onClick={() => props.onReturned("Passed")}>Simulate a passed result</Button>
          <Button size="sm" variant="outline" className="h-7" onClick={() => props.onReturned("Failed")}>Simulate a failed result</Button>
        </>
      ) : (
        <>
          <Button size="sm" variant="outline" className="h-7" onClick={() => props.onSimulated("clear")}>Simulate a clear result</Button>
          <Button size="sm" variant="outline" className="h-7" onClick={() => props.onSimulated("close")}>Simulate a close result</Button>
        </>
      )}
    </div>
  );
}
