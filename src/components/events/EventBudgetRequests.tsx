/**
 * WF-007 (PLAN-006). The budget requests that pay for an event, with where each stands:
 * the store's check, the Trade Events Manager's review, the CMO's decision. Amounts follow
 * the budget masking rule; a requester always reads their own.
 */

import { Wallet } from "lucide-react";

import { LeadReviewBadge } from "@/components/approvals/LeadReviewBadge";
import { CardHead } from "@/components/campaigns/CardHead";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { Card, CardContent } from "@/components/ui/card";
import { getEnterpriseDB } from "@/data/enterprise";
import type { PlanRequest } from "@/data/enterprise/planning";
import { requestsForEvent } from "@/data/enterprise/storePromotion";
import { useHeldCollection, useLiveDB } from "@/data/useLiveDB";
import { canSeeBudgetLine } from "@/lib/budgetAccess";
import { HELD_CURRENCY, fmtMoneyIn } from "@/lib/money";
import { useRole } from "@/lib/rbac";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

export function EventBudgetRequests({ eventId }: { eventId: string }) {
  const db = useLiveDB();
  const { role, userId } = useRole();
  const requests = useHeldCollection<PlanRequest>("intakeRequests", getEnterpriseDB().intakeRequests);
  const rows = requestsForEvent(eventId, requests.records);
  if (rows.length === 0) return null;
  const me = signedInPersonIn(db.stakeholders, role, userId);
  const personName = (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? id;
  const seesAmount = (r: PlanRequest) => canSeeBudgetLine(role) || r.requesterStakeholderId === me?.id || r.ownerStakeholderId === me?.id;

  return (
    <Card data-testid="event-budget-requests">
      <CardHead title="Budget requests" description="Intake requests that pay for this event, and who each is waiting on." icon={<Wallet />}>
        <CountChip>{rows.length}</CountChip>
      </CardHead>
      <CardContent className="pb-4">
        <ul className="divide-y text-sm">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5" data-row-id={r.id}>
              <span className="min-w-0 truncate">{r.name} <span className="text-xs text-muted-foreground">{r.id} · from {personName(r.requesterStakeholderId ?? r.ownerStakeholderId)}</span></span>
              <span className="flex flex-wrap items-center gap-2">
                <StatusBadge status={r.status}>{r.status}</StatusBadge>
                {r.status === "Submitted" && r.leadReview && <LeadReviewBadge review={r.leadReview} personName={personName} next="CMO" />}
                <span className="tabular-nums">{seesAmount(r) ? fmtMoneyIn(r.requestedBudget, HELD_CURRENCY) : "Restricted"}</span>
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
