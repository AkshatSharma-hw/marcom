/**
 * An M7.1 approval decided from the one queue. `decideApproval` keeps its rules and
 * `useExecutionEnv` keeps its writes. Two things are added: the manager a row
 * escalated to may answer in the approver's place, and the tier is read with the DAM
 * claims M7.1 leaves out, so an asset with a claim cannot be approved as low risk.
 */

import { useExecutionEnv } from "@/components/execution/useExecutionEnv";
import { decideApproval, type ApprovalDecision, type DecideResult } from "@/data/enterprise/execution";
import type { AssetConflict } from "@/data/enterprise/guardrails";
import { decisionCommentRequirement } from "@/data/enterprise/orgApproval";
import type { QueueRow } from "@/data/enterprise/approvalGov";

type DecidedRow = Pick<QueueRow, "id" | "escalatedToStakeholderId" | "raisedTier" | "tier">;

/** APPR-001. What the decision dialog shows for an asset approval, from what the records hold. */
export interface ExecutionDecisionContext {
  assetId: string;
  /** The claims the asset carries, as "CLM-004 Dermatologist tested (In review)". */
  claims: string[];
  /** The rule check now: each conflict it reads, or none. */
  findings: string[];
  commentRequired: string | null;
}

export function useExecutionDecisionKit() {
  const env = useExecutionEnv();
  const escalated = (row: DecidedRow) => row.escalatedToStakeholderId !== "" || env.escalatedOf(row.id);

  const decide = (row: DecidedRow, decision: ApprovalDecision, comment: string): DecideResult => {
    const stored = env.approvals.records.find((a) => a.id === row.id);
    const task = stored && env.taskOf(stored.taskId);
    if (!stored || !task) return { ok: false, errors: { decision: "The task behind this approval no longer exists." } };
    const standIn = row.escalatedToStakeholderId === env.actor.stakeholderId;
    const approval = standIn ? { ...stored, approverRole: env.actor.role, approverStakeholderId: env.actor.stakeholderId } : stored;
    const check = decideApproval({
      approval, task, tasks: env.tasks.records, decision, comment, actor: env.actor, liveTier: row.raisedTier ?? row.tier ?? undefined,
      escalated: escalated(row),
    });
    return check.ok ? env.decide(approval, decision, comment) : check;
  };

  /** The claims an asset carries and what the rule check reads on it now. */
  const assetContext = (assetId: string, stored: readonly AssetConflict[] = []): Pick<ExecutionDecisionContext, "claims" | "findings"> => {
    const claims = env.overlayOf(assetId).claimIds.map((id) => {
      const claim = env.claimOf(id);
      return claim ? `${id} ${claim.wording} (${claim.status})` : id;
    });
    const conflicts = env.assessmentOf(assetId)?.conflicts ?? stored;
    return { claims, findings: conflicts.map((c) => `${c.kind}: ${c.message}`) };
  };

  const contextOf = (row: DecidedRow): ExecutionDecisionContext | null => {
    const stored = env.approvals.records.find((a) => a.id === row.id);
    if (!stored) return null;
    return {
      assetId: stored.assetId,
      ...assetContext(stored.assetId, stored.conflicts),
      commentRequired: decisionCommentRequirement({ escalated: escalated(row), tier: stored.tier }),
    };
  };

  return { decide, contextOf, assetContext };
}

export function useExecutionDecision() {
  return useExecutionDecisionKit().decide;
}
