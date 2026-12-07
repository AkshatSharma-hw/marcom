/** Small pieces every tab of the approval governance page uses. */

import { useState } from "react";
import { Check, Clock, MessageSquareWarning, X } from "lucide-react";

import { SubjectPreviewCard } from "@/components/approvals/SubjectPreviewCard";
import type { SubjectPreviewSpec } from "@/components/approvals/subjectPreview";
import { RiskChip } from "@/components/execution/shared";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { ErrorSummary, Field } from "@/components/programs/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  COMMENT_REQUIRED, decisionCommentError, unversionedDecisionLabel,
  type ItemState, type QueueRow, type RecordState, type StepDecision, type StepState,
} from "@/data/enterprise/approvalGov";
import { useViewOnlyLine } from "@/lib/rbac";

/* Amber waits on a person; red is a breach or a refusal. A step that has not opened
   and one that no longer matters are both inert. */
const ITEM_TONE: Record<ItemState, string> = {
  "Awaiting owner": "In Review",
  "Awaiting sample": "In Review",
  "In review": "In Review",
  "Waiting on requester": "Changes Requested",
  Approved: "Approved",
  Rejected: "Rejected",
};

export const ItemBadge = ({ state }: { state: ItemState }) => (
  <StatusBadge status={ITEM_TONE[state]} className="whitespace-nowrap">{state}</StatusBadge>
);

const STEP_TONE: Record<StepState, string> = {
  Waiting: "Draft",
  Active: "In Review",
  Approved: "Approved",
  "Changes requested": "Changes Requested",
  Rejected: "Rejected",
  Withdrawn: "Withdrawn",
  Lapsed: "Expired",
};

export const StepBadge = ({ state }: { state: StepState }) => (
  <StatusBadge status={STEP_TONE[state]} className="whitespace-nowrap">{state}</StatusBadge>
);

const RECORD_TONE: Record<RecordState, string> = {
  Current: "Approved",
  "Re-approval needed": "In Review",
  Superseded: "Archived",
  "Not approved": "Archived",
  "Not versioned": "Archived",
};

export const RecordBadge = ({ state }: { state: RecordState }) => (
  <StatusBadge status={RECORD_TONE[state]} className="whitespace-nowrap">{state}</StatusBadge>
);

export function RowStatus({ row, overdue }: { row: QueueRow; overdue: boolean }) {
  if (row.paused) return <StatusBadge status="Changes Requested" className="whitespace-nowrap">Waiting on requester</StatusBadge>;
  if (overdue && row.status !== "Escalated") return <StatusBadge status="SLA breached">Overdue</StatusBadge>;
  return <StatusBadge status={row.status} className="whitespace-nowrap" />;
}

export function TierCell({ row }: { row: Pick<QueueRow, "tier" | "raisedTier"> }) {
  if (!row.tier) return <span className="text-xs text-muted-foreground">Not an asset</span>;
  return (
    <div className="space-y-0.5">
      <RiskChip tier={row.tier} />
      {row.raisedTier && <p className="max-w-[12rem] text-xs text-destructive">The rule check now reads {row.raisedTier} risk.</p>}
    </div>
  );
}

export const SourceChip = ({ source }: { source: QueueRow["source"] }) => (
  <Badge variant="outline" className="whitespace-nowrap font-normal text-muted-foreground">{source === "Execution" ? "Campaign execution" : "Approvals"}</Badge>
);

export function SimulatedClockChip({ offsetHours }: { offsetHours: number }) {
  return (
    <Badge variant="outline" className="gap-1 whitespace-nowrap font-normal text-muted-foreground">
      <Clock className="h-3 w-3" aria-hidden="true" />
      {offsetHours === 0 ? "Simulated clock, not moved" : `Simulated clock, ${offsetHours} hours on`}
    </Badge>
  );
}

const DECISIONS: readonly { status: StepDecision; label: string; Icon: typeof Check; tone?: string }[] = [
  { status: "Approved", label: "Approve", Icon: Check },
  { status: "Changes Requested", label: "Request changes", Icon: MessageSquareWarning },
  { status: "Rejected", label: "Reject", Icon: X, tone: "text-destructive hover:text-destructive" },
];

/**
 * M7.1 approvals have no changes state: they are approved, or rejected back to the
 * task. `compact` drops the words for a table that has no room for them.
 */
export function DecisionButtons(props: {
  title: string;
  onPick: (status: StepDecision) => void;
  disabled?: boolean;
  approveAndRejectOnly?: boolean;
  compact?: boolean;
}) {
  const shown = props.approveAndRejectOnly ? DECISIONS.filter((d) => d.status !== "Changes Requested") : DECISIONS;
  /* ACCESS-001: a view as someone else offers no Approve. */
  const viewOnly = useViewOnlyLine();
  if (viewOnly) return <p className="text-right text-xs text-muted-foreground" data-testid="view-only-decision">{viewOnly}</p>;
  return (
    <div className="flex justify-end gap-1.5">
      {shown.map(({ status, label, Icon, tone }) => (
        <Button
          key={status}
          size="sm"
          variant="outline"
          className={`h-7 px-2 text-xs ${tone ?? ""}`}
          disabled={props.disabled}
          aria-label={`${label}: ${props.title}`}
          title={props.compact ? label : undefined}
          onClick={() => props.onPick(status)}
        >
          <Icon className={props.compact ? "h-3.5 w-3.5" : "mr-1 h-3.5 w-3.5"} aria-hidden="true" />
          {props.compact ? null : label}
        </Button>
      ))}
    </div>
  );
}

const CONFIRM_LABEL: Record<StepDecision, string> = { Approved: "Approve", "Changes Requested": "Request changes", Rejected: "Reject" };

/**
 * APPR-001. What the approver is shown about the subject before deciding. Each part is
 * optional: a list left out is not drawn, an empty one says there is nothing to show.
 */
export interface DecisionDialogContext {
  preview?: SubjectPreviewSpec | null;
  /** The claims the subject carries. */
  claims?: string[];
  /** Review findings the records hold on the subject. */
  findings?: string[];
  /** What stands in the way of the decision. */
  facts?: string[];
  /** Why Approve is refused now. Reject and Request changes stay open. */
  approveBlock?: string | null;
  /** Why a comment is required whatever the decision. */
  commentRequired?: string | null;
}

function ContextList({ title, items, empty, testId, tone }: { title: string; items: string[]; empty: string; testId: string; tone?: string }) {
  return (
    <section className="space-y-1 text-sm" data-testid={testId}>
      <h3 className="font-medium">{title}</h3>
      {items.length > 0 ? (
        <ul className={`list-disc space-y-0.5 pl-4 text-xs ${tone ?? ""}`}>
          {items.map((item) => <li key={item}>{item}</li>)}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">{empty}</p>
      )}
    </section>
  );
}

/**
 * Where a decision's comment is written, for every approval in the one queue. A
 * refusal comes back as a message and the dialog stays open with what was typed.
 * A null `versionLabel` is a subject with no versions: the decision covers the record
 * as it stands (APPR-001).
 */
export function DecisionDialog(props: {
  title: string;
  description?: string;
  status: StepDecision;
  versionLabel: string | null;
  context?: DecisionDialogContext;
  onConfirm: (comment: string) => string | null;
  onClose: () => void;
}) {
  const { title, description, status, versionLabel, context = {}, onConfirm, onClose } = props;
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const commentRequired = context.commentRequired ?? null;
  const required = COMMENT_REQUIRED.includes(status) || commentRequired !== null;
  const blocked = status === "Approved" ? (context.approveBlock ?? null) : null;

  const confirm = () => {
    if (blocked) return;
    const refused = decisionCommentError(status, comment, commentRequired) ?? onConfirm(comment);
    if (refused) setError(refused);
    else onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{CONFIRM_LABEL[status]}: {title}</DialogTitle>
          <DialogDescription>
            {description ?? (versionLabel === null ? `${unversionedDecisionLabel()}.` : `This decision is recorded against ${versionLabel}.`)}
          </DialogDescription>
        </DialogHeader>
        <ErrorSummary errors={error ? { comment: error } : {}} />
        {versionLabel !== null && <p className="text-xs text-muted-foreground" data-testid="decision-version">Version under decision: {versionLabel}</p>}
        {context.facts && context.facts.length > 0 && (
          <ContextList title="What stands in the way" items={context.facts} empty="" testId="decision-facts" tone="text-destructive" />
        )}
        {context.preview && <SubjectPreviewCard spec={context.preview} />}
        {context.claims && <ContextList title="Claims" items={context.claims} empty="No claims are recorded on this subject." testId="decision-claims" />}
        {context.findings && (
          <ContextList title="Review findings" items={context.findings} empty="No findings are recorded on this subject." testId="decision-findings" tone="text-destructive" />
        )}
        {commentRequired && <p className="text-xs text-muted-foreground" data-testid="decision-comment-rule">{commentRequired}</p>}
        <Field
          id="decision-comment"
          label={required ? "Comment (required)" : "Comment (optional)"}
          error={error || undefined}
          hint="Stored with the decision, and shown to the owner when the work is sent back."
        >
          <Textarea id="decision-comment" value={comment} onChange={(e) => { setComment(e.target.value); setError(""); }} />
        </Field>
        {blocked && <p className="text-xs font-medium text-destructive" role="status" data-testid="decision-blocked">{blocked}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={blocked !== null} onClick={confirm}>{CONFIRM_LABEL[status]}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
