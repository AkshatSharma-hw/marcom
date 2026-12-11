/** The module's shared reads and rights, built once and handed to each tab. */

import { useMemo } from "react";

import { getEnterpriseDB } from "@/data/enterprise";
import {
  BRAND_COLLECTIONS, getBrandMarketSeed, type SourceEntry, type TargetSegment,
} from "@/data/enterprise/brandMarket";
import { getListeningSeed, matchesScope, type PublishedSummary } from "@/data/enterprise/listening";
import {
  MARKET_COLLECTIONS, analysisWriteRefusal, canApproveSizing, canEditAnalysis, canEditCompetitor, canEditMarket, canReopenSizing, canReviewSizing,
  canTickFeedItem, categoriesInScope, competitorInScope, entryInRegion, figureInScope, figureLogRows, figureWriteRefusal, getMarketSeed,
  lensForBrands, segmentInScope, sourceLogRows,
  type AnalysisEntry, type CompetitorFeedItem, type CompetitorProfile, type FigureProposal, type MarketFigure,
  type MarketScope, type SizingModel,
} from "@/data/enterprise/market";
import { scopeText } from "@/data/enterprise/programs";
import { getSeedDB } from "@/data/seed";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { brandsOutside } from "@/data/enterprise/accessView";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";
import type { Notification } from "@/data/types";
import { useCollection } from "@/store/DataStore";

export function useMarketEnv() {
  const seed = getMarketSeed();
  const shared = getBrandMarketSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId, setScope, permitted, limited } = useScope();
  /* MKT-003: "all" for a one-brand reader is all of theirs, so the categories, segments
     and figures of brands they do not hold are out of scope here too. The master brand
     is the organisation's own name, so what it alone holds is shared by all (XC-019). */
  const whole = getSeedDB();
  const masterBrandIds = whole.brands.filter((b) => whole.org.name.includes(b.name)).map((b) => b.id);
  const heldKey = limited ? [...permitted.brands.map((b) => b.id), ...masterBrandIds].join(",") : null;
  const scope = useMemo<MarketScope>(
    () => ({ brandId, businessUnitId, regionId, heldBrandIds: heldKey === null ? null : heldKey.split(",").filter(Boolean) }),
    [brandId, businessUnitId, regionId, heldKey],
  );

  const sources = useHeldCollection<SourceEntry>(BRAND_COLLECTIONS.sources, shared.sources);
  const segments = useHeldCollection<TargetSegment>(BRAND_COLLECTIONS.targetSegments, shared.targetSegments);
  const feedSources = useHeldCollection<SourceEntry>(MARKET_COLLECTIONS.feedSources, seed.feedSources);
  const analysis = useHeldCollection<AnalysisEntry>(MARKET_COLLECTIONS.analysis, seed.analysis);
  const models = useHeldCollection<SizingModel>(MARKET_COLLECTIONS.sizingModels, seed.sizingModels);
  const figures = useHeldCollection<MarketFigure>(MARKET_COLLECTIONS.figures, seed.figures);
  const proposals = useHeldCollection<FigureProposal>(MARKET_COLLECTIONS.proposals, seed.proposals);
  const profiles = useHeldCollection<CompetitorProfile>(MARKET_COLLECTIONS.competitors, seed.competitors);
  const feed = useHeldCollection<CompetitorFeedItem>(MARKET_COLLECTIONS.feed, seed.feed);
  const summaries = useHeldCollection<PublishedSummary>("listening.publishedSummaries", getListeningSeed().publishedSummaries);
  const notifications = useCollection<Notification>("notifications", whole.notifications);
  /* XC-001: a decision's bell item, written once. */
  const tell = (notice: Notification | null) => {
    if (notice && !notifications.records.some((n) => n.id === notice.id)) notifications.createIn(notice);
  };

  const allSources = [...sources.records, ...feedSources.records];
  const categories = categoriesInScope(seed.categories, scope);
  const inCategory = new Set(categories.map((c) => c.id));

  const scopedSegments = segments.records.filter((s) => segmentInScope(s, scope, seed.categories));
  const segmentIds = new Set(scopedSegments.map((s) => s.id));
  const scopedEntries = analysis.records.filter((e) => segmentIds.has(e.segmentId) && entryInRegion(e, regionId));
  const scopedModels = models.records.filter((m) => inCategory.has(m.categoryId));
  const scopedFigures = figures.records.filter((f) => figureInScope(f, scope, seed.categories));
  const figureIds = new Set(scopedFigures.map((f) => f.id));
  const scopedProposals = proposals.records.filter((p) => figureIds.has(p.figureId));
  const scopedCompetitors = db.competitors.filter((c) => competitorInScope(c, scope, seed.categories));
  const rivalIds = new Set(scopedCompetitors.map((c) => c.id));
  const scopedProfiles = profiles.records.filter((p) => rivalIds.has(p.id));
  const scopedFeed = feed.records.filter((item) => rivalIds.has(item.competitorId));
  const scopedSummaries = summaries.records.filter((s) => matchesScope(s, scope));

  const figureRows = figureLogRows({
    figures: scopedFigures,
    models: scopedModels,
    profiles: scopedProfiles,
    competitors: db.competitors,
    categories: seed.categories,
    sources: allSources,
  });
  const sourceRows = sourceLogRows({
    sources: sources.records,
    feedSources: feedSources.records,
    summaries: scopedSummaries,
    figureRows,
  });

  const me = signedInPersonIn(db.stakeholders, role, userId);

  return {
    seed, edb, db, role, scope, regionId,
    sources, feedSources, analysis, models, figures, proposals, profiles, feed,
    allSources, categories, figureRows, sourceRows,
    scopedSegments, scopedEntries, scopedModels, scopedFigures, scopedProposals,
    scopedCompetitors, scopedProfiles, scopedFeed,
    actorId: me?.id ?? db.stakeholders[0].id,
    clearScope: () => setScope({ brandId: undefined, businessUnitId: undefined, regionId: undefined }),
    scopeLabel: scopeText(scope, db),
    lens: lensForBrands(brandId ? [brandId] : categories.flatMap((c) => c.directBrandIds), edb),
    reportingCurrency: edb.brandProfiles.find((p) => p.brandId === brandId)?.reportingCurrency,
    sourceOptions: allSources.map((s) => ({ value: s.id, label: s.name })),
    canEdit: canEditMarket(role),
    canEditAnalysis: canEditAnalysis(role),
    canApprove: canApproveSizing(role),
    canFinanceReview: canReviewSizing(role),
    canReopen: canReopenSizing(role),
    canEditRival: canEditCompetitor(role),
    canTick: canTickFeedItem(role),
    personName: (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? (id || "Unassigned"),
    tell,
    brandName: (id: string) => brandLabel(db.brands, id),
    /* XC-019: the held names, then how many brands are left out. Never "Another brand". */
    sharedBy: (brandIds: readonly string[]) => {
      const held = brandIds.filter((id) => !scope.heldBrandIds || scope.heldBrandIds.includes(id));
      const outside = brandIds.length - held.length;
      const names = held.map((id) => brandLabel(db.brands, id)).join(", ");
      if (outside === 0) return names;
      return names ? `${names} (+${brandsOutside(outside)})` : brandsOutside(outside);
    },
    /* MKT-003: the one write rule for PESTEL and SWOT entries, by the segment they sit on. */
    analysisRefusal: (segmentId: string) => {
      const segment = segments.records.find((s) => s.id === segmentId);
      return segment ? analysisWriteRefusal(role, segment, scope, seed.categories) : "This segment is outside your scope.";
    },
    /* MKT-003: a figure outside the reader's brands takes no proposal. */
    figureRefusal: (figureId: string) =>
      figureWriteRefusal(figures.records.find((f) => f.id === figureId), scope, seed.categories),
    regionName: (id: string) => db.regions.find((r) => r.id === id)?.name ?? "All regions",
    sourceName: (id: string) => allSources.find((s) => s.id === id)?.name ?? "",
    rivalName: (id: string) => db.competitors.find((c) => c.id === id)?.name ?? id,
    categoryName: (id: string) => seed.categories.find((c) => c.id === id)?.name ?? id,
    segmentName: (id: string) => segments.records.find((s) => s.id === id)?.name ?? id,
    personaName: (id: string) => db.customerPersonas.find((p) => p.id === id)?.name ?? id,
  };
}

export type MarketEnv = ReturnType<typeof useMarketEnv>;
