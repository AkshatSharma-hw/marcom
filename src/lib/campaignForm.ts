/**
 * The New campaign and Edit campaign form's choices, as rules the list, the detail page
 * and the tests all read.
 *
 * - CAMP-001: types in sentence case; a new campaign is Public or Internal, chosen, never
 *   defaulted; its markets are the brand's own (where the brand's campaigns run).
 * - CAMP-002: the owner is the brand's campaign team: the Brand Managers holding the brand
 *   (its own Brand Manager and the Head of Brand) and the Campaign Manager.
 * - CAMP-003: a name close to a running campaign of the same brand is warned about.
 */

import type { Campaign, CampaignStatus, CampaignType, Classification, KPI, Stakeholder, Strategy } from "@/data/types";
import { DEFAULT_LOCALE } from "@/lib/i18n";

/** CAMP-001. What each campaign type is called on screen. */
export const CAMPAIGN_TYPE_LABEL: Readonly<Record<CampaignType, string>> = {
  "product-launch": "Product launch",
  seasonal: "Seasonal",
  "always-on": "Always-on",
  internal: "Internal",
  "thought-leadership": "Thought leadership",
};

export const campaignTypeLabel = (type: CampaignType): string => CAMPAIGN_TYPE_LABEL[type] ?? type;

/** CAMP-008. The one toast id a campaign's status messages share, so only the latest shows. */
export const campaignStatusToastId = (campaignId: string): string => `campaign-status-${campaignId}`;

/** CAMP-001. The classifications a campaign is created with. */
export const NEW_CAMPAIGN_CLASSIFICATIONS: readonly Classification[] = ["Public", "Internal"];

export const CLASSIFICATION_REQUIRED = "Classification is required: Public or Internal.";

/**
 * CAMP-001. The regions a brand sells in, read from where its campaigns run, or null when
 * the brand has no campaign yet (then every region is offered).
 */
export function brandMarketIds(campaigns: readonly Pick<Campaign, "brandId" | "regionIds">[], brandId: string): string[] | null {
  const ids = new Set(campaigns.filter((c) => c.brandId === brandId).flatMap((c) => c.regionIds));
  return ids.size > 0 ? [...ids] : null;
}

/** The roles a campaign's owner holds (CAMP-002). */
export const CAMPAIGN_TEAM_ROLES: readonly string[] = ["Brand Manager", "Campaign Manager"];

/**
 * CAMP-002. Who may own a campaign of this brand: the Brand Managers holding the brand,
 * the brand's own (fewest brands) first, then the Campaign Manager.
 */
export function campaignOwnerOptions<T extends Pick<Stakeholder, "id" | "role" | "brandIds" | "name">>(
  people: readonly T[],
  brandId: string,
): T[] {
  const managers = people
    .filter((p) => p.role === "Brand Manager" && p.brandIds.includes(brandId))
    .sort((a, b) => a.brandIds.length - b.brandIds.length || a.name.localeCompare(b.name, DEFAULT_LOCALE));
  const campaign = people.filter((p) => p.role === "Campaign Manager");
  return [...managers, ...campaign];
}

/** CAMP-002. The signed-in person when they may own it, else the brand's own Brand Manager. */
export function defaultCampaignOwner(options: readonly Pick<Stakeholder, "id">[], userId: string | undefined): string {
  if (userId && options.some((o) => o.id === userId)) return userId;
  return options[0]?.id ?? "";
}

/**
 * CAMP-002. The same rule for a Planning request's owner and a raised role's hiring
 * manager: the brand's campaign team, with the signed-in person first (they default to
 * themselves) and any owner already stored, so a saved record still reads its owner.
 * Agency users never own one.
 */
export function brandTeamOptions<T extends Pick<Stakeholder, "id" | "role" | "brandIds" | "name" | "agencyId">>(
  people: readonly T[],
  brandId: string,
  keepIds: readonly (string | undefined | null)[] = [],
): T[] {
  const team = campaignOwnerOptions(people, brandId);
  const kept = keepIds.flatMap((id) => {
    const person = id ? people.find((p) => p.id === id && !p.agencyId) : undefined;
    return person && !team.some((t) => t.id === person.id) ? [person] : [];
  });
  return [...new Map([...kept, ...team].map((p) => [p.id, p])).values()];
}

/** CAMP-003. A campaign names the goal it serves when its brand has goals. */
export const GOAL_REQUIRED = "Goal is required: choose the brand goal this campaign serves.";

const CLOSED: readonly CampaignStatus[] = ["Completed", "Cancelled", "Archived"];

const wordsOf = (text: string): string[] =>
  text
    .toLocaleLowerCase(DEFAULT_LOCALE)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 3);

/**
 * CAMP-003. A running campaign of the same brand whose name shares two consecutive words
 * with the new name (brand words aside), or null. "Refill Pouch Q1 relaunch — UK" finds
 * "Sparkle Dish Refill Pouch Launch — UK"; a cancelled pilot does not count.
 */
export function similarCampaign<T extends Pick<Campaign, "id" | "name" | "brandId" | "status">>(
  name: string,
  brandId: string,
  brandName: string,
  campaigns: readonly T[],
): T | null {
  const brandWords = new Set(wordsOf(brandName));
  const typed = wordsOf(name).filter((w) => !brandWords.has(w));
  if (typed.length < 2) return null;
  const pairs = new Set(typed.slice(1).map((w, i) => `${typed[i]} ${w}`));
  return (
    campaigns.find((c) => {
      if (c.brandId !== brandId || CLOSED.includes(c.status)) return false;
      const words = wordsOf(c.name).filter((w) => !brandWords.has(w));
      return words.slice(1).some((w, i) => pairs.has(`${words[i]} ${w}`));
    }) ?? null
  );
}

export const similarCampaignWarning = (c: Pick<Campaign, "id" | "name" | "status">): string =>
  `A similar campaign exists: ${c.id} ${c.name} (${c.status}). Continue?`;

/**
 * CAMP-004. The KPIs a campaign of this brand may be measured on: shared KPIs and those
 * attached to the brand's own campaigns or strategies. Another brand's KPI ("Glow Pure
 * India gross margin" on a Silk Hair campaign) is not offered; one already attached stays.
 */
export function campaignKpiOptions<T extends Pick<KPI, "id" | "attachedTo">>(
  kpis: readonly T[],
  brandId: string,
  campaigns: readonly Pick<Campaign, "id" | "brandId">[],
  strategies: readonly Pick<Strategy, "id" | "planBrandId">[],
  selected: readonly string[] = [],
  /** SCORE-005: seed KPI id to the dictionary measure it reports, for the brand; null offers every seed KPI. */
  measures: ReadonlyMap<string, string> | null = null,
): T[] {
  const brandOf = (k: T): string | undefined => {
    if (k.attachedTo.campaignId) return campaigns.find((c) => c.id === k.attachedTo.campaignId)?.brandId;
    if (k.attachedTo.strategyId) return strategies.find((st) => st.id === k.attachedTo.strategyId)?.planBrandId;
    return undefined;
  };
  return kpis.filter((k) => {
    if (selected.includes(k.id)) return true;
    if (measures !== null && !measures.has(k.id)) return false;
    const owner = brandOf(k);
    return owner === undefined || owner === brandId;
  });
}
