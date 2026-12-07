/**
 * FIN-010. What cancelling a campaign puts up for release on /finance, and the notice it
 * sends the finance analyst at that moment. The campaign page calls this when it cancels;
 * the rule itself is `cancelledRelease` in src/data/enterprise/finance.ts.
 */

import { getEnterpriseDB } from "@/data/enterprise";
import { routablePeople } from "@/data/enterprise/access";
import {
  FINANCE_COLLECTIONS, cancelledRelease, cancelledReleaseNotices, fmtAmount, getFinanceSeed, liveLines,
  type BudgetLine, type BudgetMove, type ReserveSpend,
} from "@/data/enterprise/finance";
import { getPlanningSeed, type PlanLine } from "@/data/enterprise/planning";
import { currencyOf } from "@/data/enterprise/scorecard";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import { getSeedDB } from "@/data/seed";
import type { Campaign, Notification } from "@/data/types";
import { useHeldCollection } from "@/data/useLiveDB";
import { useCollection } from "@/store/DataStore";

export interface ProposedRelease {
  line: BudgetLine;
  /** As held. */
  amount: number;
  /** In the brand's currency, as /finance shows it. */
  text: string;
}

export function useCancelledRelease() {
  const seed = getFinanceSeed();
  const planning = getPlanningSeed();
  const stored = useHeldCollection<BudgetLine>(FINANCE_COLLECTIONS.lines, seed.lines).records;
  const moves = useHeldCollection<BudgetMove>(FINANCE_COLLECTIONS.moves, seed.moves).records;
  const planLines = useHeldCollection<PlanLine>("planning.planLines", planning.planLines).records;
  const spends = useHeldCollection<ReserveSpend>(FINANCE_COLLECTIONS.reserveSpends, seed.reserveSpends).records;
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const sources = { planLines, commitments: planning.commitments, reserveSpends: spends };
  const lines = liveLines(stored, planLines);

  /** What cancelling this campaign would put up for release, line by line. */
  const proposedFor = (campaign: Pick<Campaign, "id" | "brandId">): ProposedRelease[] => {
    const currency = currencyOf([campaign.brandId], getEnterpriseDB());
    const cancelled = [{ id: campaign.id, status: "Cancelled" as const }];
    return lines
      .filter((line) => line.campaignId === campaign.id)
      .flatMap((line) => {
        const release = cancelledRelease(line, cancelled, moves, sources);
        return release?.status === "Pending" ? [{ line, amount: release.amount, text: fmtAmount(release.amount, currency) }] : [];
      });
  };

  /** XC-NOTIF: one bell item per finance analyst on the brand, never twice, never to the actor. */
  const notify = (campaign: Pick<Campaign, "id" | "name" | "brandId">, actorId: string): void => {
    const currency = currencyOf([campaign.brandId], getEnterpriseDB());
    const people = routablePeople();
    for (const { line, amount } of proposedFor(campaign)) {
      const notices = cancelledReleaseNotices({ campaign, lineId: line.id, amount, currency, people, actorId, at: DEMO_NOW_ISO });
      for (const notice of notices) {
        if (!notifications.records.some((n) => n.id === notice.id)) notifications.createIn(notice);
      }
    }
  };

  return { proposedFor, notify };
}
