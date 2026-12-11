/**
 * DASH-002, CAMP-006. One at-risk list for every surface that counts at-risk campaigns:
 * the Command center card, the home tile and the Board pack's risk watch.
 *
 * It is the campaigns the health rule rates amber or red, plus every running campaign the
 * execution rule calls late (a milestone past its date, or still live after its end date),
 * the same rule that raises the late alert and the Campaigns list's "Late: …" flag.
 * RAG decision: a late campaign is red. Its "Late: …" lines are carried apart from the
 * health reasons, so each page can put them first and still rewrite its own budget reason.
 */

import { campaignHealthOf, isClosedStatus, recordOf, type ExecutionRecord } from "@/data/enterprise/execution";
import type { Campaign, SeedDB } from "@/data/types";
import { campaignLateLines } from "@/lib/campaignListLabels";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { atRiskCampaigns, campaignHealth, campaignsInScope, type CampaignHealth, type Scope } from "./campaignSelectors";

export interface AtRiskRow {
  campaign: Campaign;
  health: CampaignHealth;
  /** "Late: peak week Oct 14 missed", one per missed milestone; empty when the campaign is not late. */
  late: string[];
}

const RANK = { red: 0, amber: 1, green: 2 } as const;

export function campaignsAtRiskWatch(
  db: SeedDB,
  scope: Scope,
  records: readonly ExecutionRecord[],
  today: string,
): AtRiskRow[] {
  const inScope = campaignsInScope(db, scope);
  const late = new Map<string, string[]>();
  for (const campaign of inScope) {
    if (isClosedStatus(campaign.status)) continue;
    const record = recordOf(campaign.id, records);
    if (campaignHealthOf(campaign, record, [], today).status !== "Late") continue;
    late.set(campaign.id, campaignLateLines(campaign, record, today));
  }
  const rated = atRiskCampaigns(db, scope);
  const ratedIds = new Set(rated.map(({ campaign }) => campaign.id));
  const lateOnly = inScope
    .filter((campaign) => late.has(campaign.id) && !ratedIds.has(campaign.id))
    .flatMap((campaign) => {
      const health = campaignHealth(db, campaign.id);
      return health ? [{ campaign, health }] : [];
    });
  return [...rated, ...lateOnly]
    .map(({ campaign, health }): AtRiskRow => {
      const lines = late.get(campaign.id) ?? [];
      return { campaign, health: lines.length > 0 ? { ...health, rag: "red" } : health, late: lines };
    })
    .sort(
      (a, b) =>
        RANK[a.health.rag] - RANK[b.health.rag] || a.campaign.name.localeCompare(b.campaign.name, DEFAULT_LOCALE),
    );
}
