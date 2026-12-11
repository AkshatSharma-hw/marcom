/**
 * The enterprise layer: what the Functional Requirements spec adds on top of
 * the SeedDB, assembled per demo pack.
 *
 * Read it with `getEnterpriseDB()`. Runtime edits go through `useCollection`
 * with the matching collection as its seed, exactly like every other record.
 */

import { getPackDB } from '@/data/seed';
import type { Campaign, SeedDB } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { CHANNEL_PROFILES, kpiDictionaryOf } from './catalogues';
import { PACK_PROFILES } from './packProfiles';
import { withCompanyGoals, withGoalSources, withUnitOwners } from './strategyPack';
import { STORE_OF_IDEA as CPG_STORE_OF_IDEA } from '@/data/seed/packs/cpg/plan';
import {
  buildCascade,
  buildFocusAreas,
  buildGoals,
  buildIntakeRequests,
  kpisApplicableTo,
} from './strategy';
import type {
  BusinessModel,
  CampaignProductLink,
  ChannelProfile,
  EnterpriseDB,
  KpiDefinition,
  Product,
} from './types';

const cache = new Map<DemoPackId, EnterpriseDB>();

/** PLAN-008. The seeded requests raised from a store idea name that store. */
const STORE_OF_IDEA: Partial<Record<DemoPackId, Readonly<Record<string, string>>>> = { cpg: CPG_STORE_OF_IDEA };

function build(pack: DemoPackId): EnterpriseDB {
  const db = getPackDB(pack);
  const profile = PACK_PROFILES[pack];
  const brandProfiles = profile.brands.map((b) => ({ id: `BPF-${b.brandId}`, ...b }));
  const modelOf = (brandId: string): BusinessModel =>
    brandProfiles.find((b) => b.brandId === brandId)?.businessModel ?? 'mixed';

  const productLines = profile.productLines.map(({ id, brandId, name }) => ({ id, brandId, name }));
  const products: Product[] = profile.productLines.flatMap((line) =>
    line.products.map((p) => ({
      id: p.id,
      productLineId: line.id,
      brandId: line.brandId,
      name: p.name,
      status: p.status ?? 'Active',
      ...(p.averagePrice === undefined ? {} : { averagePrice: p.averagePrice }),
    })),
  );
  const offers = profile.productLines.flatMap((line) =>
    line.products.flatMap((p) =>
      p.offers.map((offer, index) => ({
        id: `${p.id}-OFR-${index + 1}`,
        productId: p.id,
        name: offer.name,
        sku: offer.sku,
      })),
    ),
  );
  const campaignProducts: CampaignProductLink[] = Object.entries(profile.campaignProducts).map(
    ([campaignId, productId]) => ({ id: campaignId, productId }),
  );

  /* STRAT-005: the pack's own dictionary, read by goals, the goal editor and the Scorecard. */
  const kpiDefinitions = kpiDictionaryOf(profile.kpiDictionary);
  const strategyFocusAreas = buildFocusAreas(db);
  /* STRAT-006: a company may keep source notes out of goal titles. */
  const strategyGoals = withGoalSources(buildGoals(db, strategyFocusAreas, modelOf, kpiDefinitions, profile.kpiDictionary?.seedMeasures), pack);
  /* STRAT-004: goals the company sets outside its strategies (the VP of Brand's brand health goal). */
  const { focusAreas, goals } = withCompanyGoals(db, strategyFocusAreas, strategyGoals, pack);

  return {
    brandProfiles,
    productLines,
    products,
    offers,
    campaignProducts,
    kpiDefinitions,
    channelProfiles: [
      ...CHANNEL_PROFILES
        .filter((c) => !profile.channelMix?.dropChannels?.includes(c.id))
        .map((c) => ({ ...c, applies: profile.channelMix?.channelApplies?.[c.id] ?? c.applies })),
      ...(profile.channelMix?.extraChannels ?? []),
    ],
    focusAreas,
    goals,
    /* STRAT-004: business units owned by the person the company names. */
    cascadeNodes: withUnitOwners(buildCascade(db), pack),
    intakeRequests: buildIntakeRequests(db, strategyGoals, modelOf, strategyFocusAreas).map((r) => {
      const storeId = r.ideaId ? STORE_OF_IDEA[pack]?.[r.ideaId] : undefined;
      /* Report R59: a request carries the market of the idea it came from, so a market's
         roles see their market's requests and not another's (India roles, no Brazil requests). */
      const regionId = r.ideaId ? db.ideas.find((i) => i.id === r.ideaId)?.regionId : undefined;
      return { ...r, ...(storeId ? { storeId } : {}), ...(regionId ? { regionIds: [regionId] } : {}) };
    }),
    ...(profile.tradeAccounts ? { tradeAccounts: profile.tradeAccounts } : {}),
  };
}

/** The enterprise layer for a pack, defaulting to the active one. */
export function getEnterpriseDB(pack: DemoPackId = activeDemoPackId()): EnterpriseDB {
  const cached = cache.get(pack);
  if (cached) return cached;
  const built = build(pack);
  cache.set(pack, built);
  return built;
}

/* ------------------------------------------------------------------ */
/* SC-01 business model                                                */
/* ------------------------------------------------------------------ */

export function businessModelOf(
  brandId: string,
  edb: EnterpriseDB = getEnterpriseDB(),
): BusinessModel {
  return edb.brandProfiles.find((b) => b.brandId === brandId)?.businessModel ?? 'mixed';
}

/** Account and buying-committee records appear for B2B and mixed brands. */
export function showsAccounts(model: BusinessModel): boolean {
  return model !== 'B2C';
}

/** Individual and household records appear for B2C and mixed brands. */
export function showsHouseholds(model: BusinessModel): boolean {
  return model !== 'B2B';
}

/* ------------------------------------------------------------------ */
/* SC-03 product hierarchy                                             */
/* ------------------------------------------------------------------ */

export function productsOfBrand(
  brandId: string,
  edb: EnterpriseDB = getEnterpriseDB(),
): Product[] {
  return edb.products.filter((p) => p.brandId === brandId);
}

/** SC-03. Only a product launch requires a link. */
export function needsProductLink(
  campaign: Pick<Campaign, 'id' | 'campaignType'>,
  links: CampaignProductLink[],
): boolean {
  return campaign.campaignType === 'product-launch' && !links.some((l) => l.id === campaign.id);
}

/* ------------------------------------------------------------------ */
/* SC-07 and SC-10 measures                                            */
/* ------------------------------------------------------------------ */

/** SC-10. Win rate never shows for a B2C product, and so on. */
export function kpisForBrand(
  brandId: string,
  edb: EnterpriseDB = getEnterpriseDB(),
): KpiDefinition[] {
  /* SCORE-007: a KPI held to some brands (subscription churn) is not offered for the others. */
  return kpisApplicableTo(businessModelOf(brandId, edb), edb.kpiDefinitions)
    .filter((k) => !k.brandIds?.length || k.brandIds.includes(brandId));
}

/**
 * SCORE-005 and CAMP-004. One KPI list: the seed KPIs a campaign of this brand may be
 * measured on are those that report a measure of the Scorecard's dictionary for the brand,
 * each named with that measure. Null for a pack without its own dictionary map, which keeps
 * every seed KPI.
 */
export function campaignKpiMeasures(
  brandId: string,
  edb: EnterpriseDB = getEnterpriseDB(),
  pack: DemoPackId = activeDemoPackId(),
): ReadonlyMap<string, string> | null {
  const seedMeasures = PACK_PROFILES[pack].kpiDictionary?.seedMeasures;
  if (!seedMeasures) return null;
  const offered = new Map(kpisForBrand(brandId, edb).map((k) => [k.id, k.name]));
  return new Map(
    Object.entries(seedMeasures).flatMap(([kpiId, measureId]): [string, string][] => {
      const name = offered.get(measureId);
      return name ? [[kpiId, name]] : [];
    }),
  );
}

/** SC-07. A KPI tile with no unit label cannot be published. */
export function kpiUnitLabel(kpi: KpiDefinition): string {
  return kpi.units.length > 0 ? `per ${kpi.units.join(' or ')}` : '';
}

/* ------------------------------------------------------------------ */
/* SC-09 channels                                                      */
/* ------------------------------------------------------------------ */

export function channelAppliesTo(channel: ChannelProfile, model: BusinessModel): boolean {
  return model === 'mixed' || channel.applies === 'both' || channel.applies === model;
}

export function channelsForBrand(
  brandId: string,
  edb: EnterpriseDB = getEnterpriseDB(),
): ChannelProfile[] {
  const model = businessModelOf(brandId, edb);
  return edb.channelProfiles.filter((c) => channelAppliesTo(c, model));
}

/* ------------------------------------------------------------------ */
/* Referential integrity                                               */
/* ------------------------------------------------------------------ */

/** Every enterprise foreign key against the pack it sits on. Empty = healthy. */
export function assertEnterpriseLinks(edb: EnterpriseDB, db: SeedDB): string[] {
  const problems: string[] = [];
  const brandIds = new Set(db.brands.map((b) => b.id));
  const campaignIds = new Set(db.campaigns.map((c) => c.id));
  const stakeholderIds = new Set(db.stakeholders.map((s) => s.id));
  const productIds = new Set(edb.products.map((p) => p.id));
  const kpiIds = new Set(edb.kpiDefinitions.map((k) => k.id));
  const focusIds = new Set(edb.focusAreas.map((f) => f.id));
  const goalIds = new Set(edb.goals.map((g) => g.id));

  for (const brand of db.brands) {
    if (!edb.brandProfiles.some((p) => p.brandId === brand.id)) {
      problems.push(`brand ${brand.id} has no business model`);
    }
  }
  for (const line of edb.productLines) {
    if (!brandIds.has(line.brandId)) problems.push(`${line.id} -> brand ${line.brandId}`);
  }
  for (const link of edb.campaignProducts) {
    if (!campaignIds.has(link.id)) problems.push(`link -> campaign ${link.id}`);
    if (!productIds.has(link.productId)) problems.push(`${link.id} -> product ${link.productId}`);
  }
  for (const goal of edb.goals) {
    if (!kpiIds.has(goal.kpiId)) problems.push(`${goal.id} -> kpi ${goal.kpiId}`);
    if (!focusIds.has(goal.focusAreaId)) problems.push(`${goal.id} -> focus ${goal.focusAreaId}`);
    if (!stakeholderIds.has(goal.ownerStakeholderId)) problems.push(`${goal.id} -> owner`);
  }
  for (const node of edb.cascadeNodes) {
    if (!stakeholderIds.has(node.ownerStakeholderId)) problems.push(`${node.id} -> owner`);
  }
  for (const request of edb.intakeRequests) {
    if (!goalIds.has(request.goalId)) problems.push(`${request.id} -> goal ${request.goalId}`);
    if (!focusIds.has(request.focusAreaId)) problems.push(`${request.id} -> focus`);
    if (!brandIds.has(request.brandId)) problems.push(`${request.id} -> brand`);
    if (!stakeholderIds.has(request.ownerStakeholderId)) problems.push(`${request.id} -> owner`);
  }
  return problems;
}

export * from './types';
export { kpisApplicableTo } from './strategy';
