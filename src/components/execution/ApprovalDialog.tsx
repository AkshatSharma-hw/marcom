/** FR-7.1.03. What the approver sees: the asset, the rule check and the deadline. */

import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import { standaloneFormat } from "@/components/assets/assetFormats";
import { DesignPreview } from "@/components/platform/DesignPreview";
import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import { ErrorSummary, Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { approvalOverdue, decisionBlockReason, type ApprovalDecision, type ExecutionApproval } from "@/data/enterprise/execution";
import { decisionCommentRequirement } from "@/data/enterprise/orgApproval";
import type { DraftErrors } from "@/data/enterprise/programs";
import { fmtDate, fmtStamp } from "@/lib/format";
import { ApprovalBadge, RiskChip } from "./shared";
import type { ExecutionEnv } from "./useExecutionEnv";

export function ApprovalDialog({ env, approval, onClose }: { env: ExecutionEnv; approval: ExecutionApproval; onClose: () => void }) {
  const [confirming, setConfirming] = useState<ApprovalDecision | null>(null);
  const [errors, setErrors] = useState<DraftErrors>({});

  const task = env.taskOf(approval.taskId);
  const asset = env.assetOf(approval.assetId);
  const overlay = env.overlayOf(approval.assetId);
  const live = env.assessmentOf(approval.assetId);
  /* APPR-001: the same requirement `decideApproval` applies. */
  const commentRequired = decisionCommentRequirement({ escalated: env.escalatedOf(approval.id), tier: approval.tier });
  const routedTo = `${env.personName(approval.approverStakeholderId)} (${approval.approverRole})`;
  const blocked = task ? decisionBlockReason(approval, task, env.actor, routedTo) : "The task behind this approval no longer exists.";
  /* EXEC-002: anyone the asset is not routed to reads who decides it, at the top. */
  const readOnly = approval.status === "Pending" && approval.approverStakeholderId !== env.actor.stakeholderId ? `Read only: routed to ${routedTo}.` : null;

  /* The approval's own path, read off the record: who submitted it and when,
     the one approver it was routed to with the deadline, and the decision once
     there is one. An asset goes to a single approver, so there are no further
     stages to draw. */
  const stamp = (iso: string | undefined) => (iso ? `${fmtStamp(iso)} UTC` : undefined);
  const decided = approval.status !== "Pending";
  const decision: WorkflowStep = !decided
    ? { id: "decision", label: "Decision", state: "upcoming", meta: "Approve, or reject and return" }
    : {
        id: "decision",
        label: approval.status === "Approved" ? "Approved" : "Rejected and returned",
        state: approval.status === "Approved" ? "done" : "blocked",
        owner: env.personName(approval.decidedBy ?? ""),
        meta: stamp(approval.decidedAt),
      };
  const routeSteps: WorkflowStep[] = [
    { id: "submitted", label: "Submitted", state: "done", owner: env.personName(approval.requesterStakeholderId), meta: stamp(approval.submittedAt) },
    {
      id: "review",
      label: approval.route,
      state: decided ? "done" : "current",
      owner: `${env.personName(approval.approverStakeholderId)}, ${approval.approverRole}`,
      meta: `Due ${fmtStamp(approval.dueAt)} UTC`,
      note: approvalOverdue(approval) ? <span className="font-medium text-destructive">Past its deadline</span> : undefined,
    },
    decision,
  ];

  /* XC-004: the decision is confirmed; a rejection carries its reason as the comment. */
  const act = (decision: ApprovalDecision, comment: string) => {
    setConfirming(null);
    const result = env.decide(approval, decision, comment);
    if (result.ok === false) {
      setErrors(result.errors);
      return;
    }
    toast.success(decision === "Rejected" ? "Returned to the task owner" : "Approved");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{asset?.filename ?? approval.assetId}</DialogTitle>
          <DialogDescription>{env.campaignName(approval.campaignId)}, {env.taskTitle(approval.taskId)}</DialogDescription>
        </DialogHeader>
        {readOnly && <p className="rounded-md border p-2 text-xs" data-testid="approval-read-only">{readOnly}</p>}
        <ErrorSummary errors={errors} />

        <div className="flex flex-wrap items-center gap-2">
          <RiskChip tier={approval.tier} />
          <ApprovalBadge approval={approval} />
          <span className="text-xs text-muted-foreground">{approval.route}: {approval.routeReason}</span>
        </div>

        <WorkflowPreview label="Approval route" steps={routeSteps} className="rounded-md border p-3" />

        <section className="space-y-1 text-sm" data-testid="approval-asset">
          <h3 className="font-medium">Asset</h3>
          <p className="text-xs text-muted-foreground">
            {asset?.mediaType}, {env.brandName(asset?.brandId ?? "")}
            {asset?.rightsExpiry ? `, rights to ${fmtDate(asset.rightsExpiry)}` : ""}.{" "}
            <Link className="text-info underline" to={`/assets/${approval.assetId}`}>Open the asset</Link>
          </p>
          {overlay.copy && <p className="rounded-md border p-2 text-xs">{overlay.copy}</p>}
          {/* What the approver is being asked to pass, laid out as the piece it
              is. A sound has nothing to lay out, so audio keeps the text alone. */}
          {asset && asset.mediaType !== "audio" && (
            <DesignPreview
              format={standaloneFormat(asset.mediaType)}
              seed={asset.id}
              brand={env.brandName(asset.brandId)}
              body={overlay.copy || undefined}
              caption="Layout mock-up drawn from the asset's copy. No file is stored."
              className="max-w-[13rem] pt-1"
            />
          )}
        </section>

        <section className="space-y-1 text-sm" data-testid="approval-rule-check">
          <h3 className="font-medium">Rule check</h3>
          {live && live.conflicts.length > 0 ? (
            <ul className="list-disc space-y-0.5 pl-4 text-xs text-destructive">
              {live.conflicts.map((c) => <li key={`${c.kind}-${c.message}`}>{c.kind}: {c.message}</li>)}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">No conflicts with the rules.</p>
          )}
          {live && <p className="text-xs text-muted-foreground">{live.reasons.join(" ")}</p>}
          {live && live.tier !== approval.tier && (
            <p className="text-xs text-warning">The rule check now reads {live.tier} risk. It was routed as {approval.tier}.</p>
          )}
        </section>

        <section className="space-y-1 text-sm" data-testid="approval-deadline">
          <h3 className="font-medium">Deadline</h3>
          <p className={approvalOverdue(approval) ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
            {fmtStamp(approval.dueAt)} UTC{approvalOverdue(approval) ? ", overdue" : ""}. Routed to {env.personName(approval.approverStakeholderId)}, {approval.approverRole}.
          </p>
        </section>

        {approval.status !== "Pending" ? (
          <p className="rounded-md border p-2 text-xs" data-testid="approval-outcome">
            {approval.status} by {env.personName(approval.decidedBy ?? "")}{approval.comment ? `: ${approval.comment}` : "."}
          </p>
        ) : blocked && !readOnly ? (
          <p className="text-xs text-muted-foreground" data-testid="approval-blocked">{blocked}</p>
        ) : errors.comment ? (
          <p className="text-xs text-destructive">{errors.comment}</p>
        ) : null}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
          {approval.status === "Pending" && !blocked && (
            <>
              <Button variant="outline" onClick={() => setConfirming("Rejected")}>Reject and return</Button>
              <Button onClick={() => setConfirming("Approved")}>Approve</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
      <DecisionConfirm
        open={confirming !== null}
        verb={confirming === "Rejected" ? "Reject and return" : "Approve"}
        object={asset?.filename ?? approval.assetId}
        consequence={
          confirming === "Rejected"
            ? `It goes back to the task owner with your reason, and ${env.taskTitle(approval.taskId)} returns to In progress.`
            : `It is released for use on ${env.campaignName(approval.campaignId)}.`
        }
        reasonRequired={confirming === "Rejected" || commentRequired !== null}
        onConfirm={(reason) => confirming && act(confirming, reason)}
        onCancel={() => setConfirming(null)}
      />
    </Dialog>
  );
}
