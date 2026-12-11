/**
 * WF-003. Claim requests and their signatures, wherever a signer decides them: the claim
 * library on /guardrails and the queue on /approvals. Each write tells the next person in
 * the chain through `claimRequestNotices`.
 */

import { brandLabel } from "@/data/enterprise/accessUsers";
import { BRAND_COLLECTIONS, getBrandMarketSeed } from "@/data/enterprise/brandMarket";
import {
  claimRequestNotices, getClaimRequestSeed, planClaimDecision,
  type ClaimActor, type ClaimDecisionPlan, type ClaimNoticeContext, type ClaimRequest,
} from "@/data/enterprise/guardrailRequests";
import { GUARDRAILS_COLLECTIONS, type ClaimRecord } from "@/data/enterprise/guardrails";
import { getSeedDB } from "@/data/seed";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import type { Notification } from "@/data/types";
import { useHeldCollection, useLiveDB } from "@/data/useLiveDB";
import { useRole } from "@/lib/rbac";
import { nextId, useCollection } from "@/store/DataStore";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

export function useClaimRequests() {
  const db = useLiveDB();
  const { role, userId } = useRole();
  const claims = useHeldCollection<ClaimRecord>(BRAND_COLLECTIONS.claims, getBrandMarketSeed().claims);
  const requests = useHeldCollection<ClaimRequest>(GUARDRAILS_COLLECTIONS.claimRequests, getClaimRequestSeed());
  /* Not held: bell items reach people whatever they hold. */
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);

  const me = signedInPersonIn(db.stakeholders, role, userId);
  const actor: ClaimActor = { id: me?.id ?? db.stakeholders[0].id, role, brandIds: me?.brandIds ?? [] };
  const regions = getSeedDB().regions;
  const noticeContext: ClaimNoticeContext = {
    people: db.stakeholders,
    brandName: (id) => (id ? brandLabel(db.brands, id) : "Corporate"),
    marketCode: (id) => regions.find((r) => r.id === id)?.code ?? id,
    at: DEMO_NOW_ISO,
  };

  /** A notice written again (a request re-raised, a claim withdrawn twice) replaces the earlier one. */
  const notify = (notices: readonly Notification[]) => {
    for (const notice of notices) {
      if (notifications.records.some((n) => n.id === notice.id)) notifications.updateIn(notice.id, notice);
      else notifications.createIn(notice);
    }
  };

  /** A new request waits on the Creative Lead, who is told. */
  const raise = (request: ClaimRequest) => {
    requests.createIn(request);
    notify(claimRequestNotices(request, noticeContext));
  };

  /** One signature or rejection, with the library claim on the last signature. */
  const decide = (request: ClaimRequest, verdict: "Approved" | "Rejected", reason?: string): ClaimDecisionPlan => {
    const plan = planClaimDecision(request, verdict, actor, {
      ...noticeContext,
      claims: claims.records,
      newClaimId: nextId(claims.records, "CLM-"),
      reason,
    });
    if (plan.ok === false) return plan;
    if (plan.claim) claims.createIn(plan.claim);
    /* R15, R47: an applicability change or a renewal reaches the library on the last signature. */
    if (plan.claimPatch) claims.updateIn(plan.claimPatch.id, plan.claimPatch.patch);
    requests.updateIn(request.id, plan.requestPatch);
    notify(plan.notices);
    return plan;
  };

  return { claims, requests, notifications, actor, notify, raise, decide };
}
