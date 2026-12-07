/**
 * XC-007. The open approvals the signed-in person may see, from the same three stores the
 * Approvals inbox reads (approvals, campaign-asset approvals, escalations), so the Command
 * center, Governance and the Board pack count them the same way. The counting rules are in
 * src/data/selectors/approvalCounts.ts.
 */

import { useMemo } from "react";

import { APPROVAL_GOV_COLLECTIONS, getApprovalGovSeed, type EscalationRecord } from "@/data/enterprise/approvalGov";
import { EXECUTION_COLLECTIONS, getExecutionSeed, type ExecutionApproval } from "@/data/enterprise/execution";
import { getSeedDB } from "@/data/seed";
import { approvalCounts, openApprovals, type ApprovalCounts, type OpenApproval } from "@/data/selectors/approvalCounts";
import type { Approval } from "@/data/types";
import { useHeldCollection } from "@/data/useLiveDB";

export function useOpenApprovals(stakeholderId: string | undefined): { items: OpenApproval[]; counts: ApprovalCounts } {
  const approvals = useHeldCollection<Approval>("approvals", getSeedDB().approvals);
  const executionApprovals = useHeldCollection<ExecutionApproval>(EXECUTION_COLLECTIONS.approvals, getExecutionSeed().approvals);
  const escalations = useHeldCollection<EscalationRecord>(APPROVAL_GOV_COLLECTIONS.escalations, getApprovalGovSeed().escalations);
  return useMemo(() => {
    const items = openApprovals({
      approvals: approvals.records,
      executionApprovals: executionApprovals.records,
      escalations: escalations.records,
    });
    return { items, counts: approvalCounts(items, stakeholderId ?? "") };
  }, [approvals.records, executionApprovals.records, escalations.records, stakeholderId]);
}
