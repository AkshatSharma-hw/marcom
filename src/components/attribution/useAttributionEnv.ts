/** The module's shared reads, rights and writes, built once and handed to each tab. */

import { useCallback, useMemo } from "react";

import { businessModelOf, getEnterpriseDB } from "@/data/enterprise";
import { fmtMoney, getAccountsSeed, opportunityStatus, type Account, type AccountContact, type AccountTouch, type Opportunity } from "@/data/enterprise/accounts";
import { ADTECH_COLLECTIONS, getAdtechSeed, type ConversionRecord } from "@/data/enterprise/adtech";
import {
  ATTRIBUTION_COLLECTIONS, attributionBrandIds, attributionLens, brandRollupRows, canApproveRun, canEditMmm,
  adjustmentBound, confirmAdjustmentRefusal, canPublishFigures, canSetDefaultModel, canValidateRun, approvalPatch, applySpendFills, changeDefaultModel, channelLabel,
  currentRun, defaultModelOf, enterpriseRollup, forecast, getAttributionSeed, journeysFor, modelComparison,
  mmmApprovedNotices, mtaCreditByChannel, publishFigure, runMmm, runSignoffNames, runsNewestFirst, validationPatch,
  type AdjustmentDraft, type AttributionRecords, type BrandModelSetting, type FigureAdjustment, type FigurePublication,
  type ForecastScenario, type JourneyRecords, type MmmInputSet, type MmmRun, type MmmRunResult, type MmmSettingsDraft,
  type ModelChange, type ModelChangeDraft, type ModelChangeResult, type PublishableFigure, type PublishContext, type PublishResult,
  decideRun, runDecisionBlock,
} from "@/data/enterprise/attribution";
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, type ChannelRegisterEntry } from "@/data/enterprise/channelCreative";
import { CHANNEL_COLLECTIONS, brandsInScope, getChannelsSeed, type ChannelLine, type ChannelScope } from "@/data/enterprise/channels";
import { getCommerceSeed } from "@/data/enterprise/commerce";
import { CONNECTOR_COLLECTIONS, getConnectorsSeed, visibleCampaigns, type ResultRow, type RetailRow } from "@/data/enterprise/connectors";
import { DATA_COLLECTIONS, getCustomerDataSeed, type BrandRelationship } from "@/data/enterprise/customerData";
import { LOOP_COLLECTIONS, getLoopSeed, type LoopTest } from "@/data/enterprise/loop";
import { scopeText } from "@/data/enterprise/programs";
import { SCORECARD_COLLECTIONS, getScorecardSeed, type GovernedKpi } from "@/data/enterprise/scorecard";
import { DEMO_NOW_ISO, TODAY } from "@/data/selectors/campaignSelectors";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { routablePeople } from "@/data/enterprise/access";
import { MASK } from "@/data/enterprise/accessMasking";
import { canSeeMediaMoney } from "@/lib/budgetAccess";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import { activeDemoPackId } from "@/lib/demoPack";
import { fmtDateShort } from "@/lib/format";
import { useRole } from "@/lib/rbac";
import type { ReviewVerdict } from "@/data/enterprise/orgApproval";
import { useScope } from "@/lib/scope";
import { nextId, useCollection } from "@/store/DataStore";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

export const ALL_BRANDS = "all";

export function useAttributionEnv(pickedBrand: string | null, periodId: string) {
  const seed = getAttributionSeed();
  const connectors = getConnectorsSeed();
  const accountsSeed = getAccountsSeed();
  const commerce = getCommerceSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, userId } = useRole();
  /* PERF-002: media spend is media money, which the Performance Marketing Analyst reads. */
  const spendHidden = !canSeeMediaMoney(role);
  const { brandId: scopeBrandId, businessUnitId, regionId } = useScope();
  const scope = useMemo<ChannelScope>(
    () => ({ brandId: scopeBrandId, businessUnitId, regionId }),
    [scopeBrandId, businessUnitId, regionId],
  );

  const settings = useHeldCollection<BrandModelSetting>(ATTRIBUTION_COLLECTIONS.settings, seed.settings);
  const modelChanges = useHeldCollection<ModelChange>(ATTRIBUTION_COLLECTIONS.modelChanges, seed.modelChanges);
  const inputSets = useHeldCollection<MmmInputSet>(ATTRIBUTION_COLLECTIONS.inputSets, seed.inputSets);
  const runs = useHeldCollection<MmmRun>(ATTRIBUTION_COLLECTIONS.runs, seed.runs);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const people = useMemo(() => routablePeople(), []);
  const adjustments = useHeldCollection<FigureAdjustment>(ATTRIBUTION_COLLECTIONS.adjustments, seed.adjustments);
  const publications = useHeldCollection<FigurePublication>(ATTRIBUTION_COLLECTIONS.publications, seed.publications);

  /* Other modules' live records, read under their own ids so an edit there shows here. */
  const results = useHeldCollection<ResultRow>(CONNECTOR_COLLECTIONS.results, connectors.results).records;
  const retailRows = useHeldCollection<RetailRow>(CONNECTOR_COLLECTIONS.retailRows, connectors.retailRows).records;
  const conversions = useHeldCollection<ConversionRecord>(ADTECH_COLLECTIONS.conversions, getAdtechSeed().conversions).records;
  const channels = useHeldCollection<ChannelRegisterEntry>(CREATIVE_COLLECTIONS.channels, getChannelCreativeSeed().channels).records;
  const lines = useHeldCollection<ChannelLine>(CHANNEL_COLLECTIONS.lines, getChannelsSeed().lines).records;
  const relationships = useHeldCollection<BrandRelationship>(DATA_COLLECTIONS.relationships, getCustomerDataSeed().relationships).records;
  const tests = useHeldCollection<LoopTest>(LOOP_COLLECTIONS.tests, getLoopSeed().tests).records;
  const dictionary = useHeldCollection<GovernedKpi>(SCORECARD_COLLECTIONS.dictionary, getScorecardSeed().dictionary).records;
  const accounts = useHeldCollection<Account>("accounts.records", accountsSeed.accounts).records;
  const contacts = useHeldCollection<AccountContact>("accounts.contacts", accountsSeed.contacts).records;
  const opportunities = useHeldCollection<Opportunity>("accounts.opportunities", accountsSeed.opportunities).records;
  const touches = useHeldCollection<AccountTouch>("accounts.touches", accountsSeed.touches).records;

  const me = signedInPersonIn(db.stakeholders, role, userId);
  const actorId = me?.id ?? "";

  /* SC-04 first, then the scope switcher. */
  const heldBrandIds = useMemo(() => attributionBrandIds(role, me?.brandIds ?? [], db.brands), [role, me, db.brands]);
  const brandOptions = useMemo(() => brandsInScope(heldBrandIds, scope, db.campaigns), [heldBrandIds, scope, db.campaigns]);
  const brandId = brandOptions.find((id) => id === pickedBrand) ?? (brandOptions.length === 1 ? brandOptions[0] : ALL_BRANDS);
  const isRollup = brandId === ALL_BRANDS;
  const selectedBrandIds = useMemo(() => (isRollup ? brandOptions : [brandId]), [isRollup, brandOptions, brandId]);
  const campaigns = useMemo(() => visibleCampaigns(db.campaigns, heldBrandIds, scope, null), [db.campaigns, heldBrandIds, scope]);

  const modelOf = useCallback((id: string) => businessModelOf(id, edb), [edb]);
  const currencyOf = useCallback((id: string) => edb.brandProfiles.find((p) => p.brandId === id)?.reportingCurrency ?? "USD", [edb]);
  const campaignIdsOf = useCallback((id: string) => campaigns.filter((c) => c.brandId === id).map((c) => c.id), [campaigns]);
  const brandName = useCallback((id: string) => brandLabel(db.brands, id), [db.brands]);

  const records = useMemo<AttributionRecords>(
    () => ({ db, channels, results, retailRows, conversions }),
    [db, channels, results, retailRows, conversions],
  );
  const journeyRecords = useMemo<JourneyRecords>(
    () => ({
      ...records, accounts, contacts, touches, opportunities,
      purchases: commerce.purchases, partnerOrders: commerce.partnerOrders,
      relationships, pack: activeDemoPackId(), currencyOf,
    }),
    [records, accounts, contacts, touches, opportunities, commerce, relationships, currencyOf],
  );

  const campaignIds = useMemo(
    () => campaigns.filter((c) => selectedBrandIds.includes(c.brandId)).map((c) => c.id),
    [campaigns, selectedBrandIds],
  );
  const comparison = useMemo(() => modelComparison(records, campaignIds, periodId), [records, campaignIds, periodId]);
  const rollup = useMemo(
    () => enterpriseRollup(brandRollupRows({
      records: journeyRecords, brandIds: selectedBrandIds, campaignIdsOf, periodId,
      settings: settings.records, modelOf, nameOf: brandName, regionId,
    })),
    [journeyRecords, selectedBrandIds, campaignIdsOf, periodId, settings.records, modelOf, brandName, regionId],
  );
  const journeys = useMemo(
    () => journeysFor(journeyRecords, selectedBrandIds, periodId, regionId),
    [journeyRecords, selectedBrandIds, periodId, regionId],
  );

  const selectedModel = isRollup ? null : modelOf(brandId);
  const lens = attributionLens(selectedModel ?? "mixed");
  const defaultModelKey = isRollup ? null : defaultModelOf(settings.records, brandId, modelOf(brandId));

  const visibleSets = useMemo(
    () => inputSets.records.filter((s) => selectedBrandIds.includes(s.brandId)),
    [inputSets.records, selectedBrandIds],
  );
  const visibleRuns = useMemo(
    () => runsNewestFirst(runs.records.filter((r) => selectedBrandIds.includes(r.brandId))),
    [runs.records, selectedBrandIds],
  );
  const channelName = (id: string) => channelLabel(id, channels);

  const openPipelineOf = (id: string): number | null => {
    if (modelOf(id) === "B2C") return null;
    return opportunities
      .filter((o) => o.brandId === id && opportunityStatus(o.stage) === "Open")
      .reduce((total, o) => total + o.value, 0);
  };
  const forecastFor = (set: MmmInputSet, scenario: ForecastScenario, run: MmmRun | undefined = currentRun(runs.records, set.id)) =>
    run ? forecast({ run, set, lines, channels, scenario, openPipeline: openPipelineOf(set.brandId) }) : null;
  /* A hundred totals per brand, so each brand is worked out once per change of records. */
  const mtaCreditFor = useMemo(() => {
    const known = new Map<string, Record<string, number>>();
    return (brand: string): Record<string, number> => {
      const credit = known.get(brand)
        ?? mtaCreditByChannel(records, campaignIdsOf(brand), defaultModelOf(settings.records, brand, modelOf(brand)));
      known.set(brand, credit);
      return credit;
    };
  }, [records, campaignIdsOf, settings.records, modelOf]);

  const publishContext: PublishContext = { role, tests, dictionary, runs: runs.records, publications: publications.records };

  /* ---- writes ---- */

  const setDefaultModel = (brand: string, draft: ModelChangeDraft): ModelChangeResult => {
    const current = defaultModelOf(settings.records, brand, modelOf(brand));
    const { rows } = modelComparison(records, campaignIdsOf(brand), periodId);
    const result = changeDefaultModel({ role, brandId: brand, current, draft, rows, periodId, actorId });
    if (!result.ok) return result;
    const existing = settings.records.find((s) => s.brandId === brand);
    if (existing) settings.updateIn(existing.id, result.setting);
    else settings.createIn({ ...result.setting, id: nextId(settings.records, "AMS-") });
    modelChanges.createIn({ ...result.change, id: nextId(modelChanges.records, "AMC-") });
    return result;
  };

  /** Re-reads the blockers at the moment of writing, so a stale screen cannot run past them. */
  const runModel = (set: MmmInputSet): MmmRunResult => {
    const result = runMmm(set, { actorId, nameOf: channelName, weekLabel: fmtDateShort });
    if (result.ok) runs.createIn({ ...result.run, id: nextId(runs.records, "MRN-") });
    return result;
  };

  const saveMmmSettings = (set: MmmInputSet, draft: MmmSettingsDraft) => inputSets.updateIn(set.id, {
    adstockDecay: Number(draft.adstockDecay),
    usePrice: draft.usePrice,
    useDistribution: draft.useDistribution,
    useSeasonality: draft.useSeasonality,
  });

  const saveSpendFills = (set: MmmInputSet, fills: Record<string, string>) =>
    inputSets.updateIn(set.id, { weeks: applySpendFills(set.weeks, fills) });

  const publish = (figure: PublishableFigure): PublishResult => {
    const result = publishFigure(figure, publishContext, actorId);
    if (result.ok) publications.createIn({ ...result.record, id: nextId(publications.records, "AFP-") });
    return result;
  };

  /* Report R33: whoever edits a figure enters it, and it needs a second person again. */
  const saveAdjustment = (draft: AdjustmentDraft, base: FigureAdjustment) => adjustments.updateIn(base.id, {
    title: draft.title.trim(),
    value: Number(draft.value),
    label: draft.label === "" ? null : draft.label,
    rationale: draft.rationale.trim(),
    enteredBy: actorId,
    confirmedBy: undefined,
    confirmedOn: undefined,
  });

  /** Report R33: a second person with publishing rights confirms a manual figure. */
  const confirmAdjustment = (adjustment: FigureAdjustment): string | null => {
    const refused = confirmAdjustmentRefusal(adjustment, role, actorId);
    if (refused) return refused;
    adjustments.updateIn(adjustment.id, { confirmedBy: actorId, confirmedOn: TODAY });
    return null;
  };
  const boundOf = (brandId: string) => adjustmentBound(brandId, runs.records);

  return {
    edb, db, role, scope, regionId, actorId, periodId, tests, dictionary, channels, lines,
    settings, modelChanges, inputSets, runs, adjustments, publications,
    heldBrandIds, brandOptions, brandId, isRollup, selectedBrandIds, selectedModel, lens, defaultModelKey,
    campaignIds, comparison, rollup, journeys, journeyRecords, records,
    visibleSets, visibleRuns, publishContext,
    scopeLabel: scopeText(scope, db),
    canSetDefault: canSetDefaultModel(role),
    canEditInputs: canEditMmm(role),
    canApprove: canApproveRun(role),
    canValidate: canValidateRun(role),
    canPublish: canPublishFigures(role),
    modelOf, currencyOf, brandName, channelName, forecastFor, mtaCreditFor, openPipelineOf,
    personName: (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? (id || "Unassigned"),
    personaName: (id: string) => db.customerPersonas.find((p) => p.id === id)?.name ?? id,
    productName: (id: string) => edb.products.find((p) => p.id === id)?.name ?? id,
    regionName: (id: string) => db.regions.find((r) => r.id === id)?.name ?? (id || "All regions"),
    money: (value: number, currency: string) => fmtMoney(value, currency),
    /* Media spend, as against the sales and pipeline the page also prints. */
    spendHidden,
    spendMoney: (value: number, currency: string) => (spendHidden ? MASK : fmtMoney(value, currency)),
    setDefaultModel, runModel, saveMmmSettings, saveSpendFills, publish, saveAdjustment, confirmAdjustment, boundOf,
    /* ATTR-005: the steps name the people who hold the roles. */
    signoffNames: runSignoffNames(people),
    /* WF-010 step 9: the run's author and the brand's Performance Marketing Analysts hear of the approval. */
    /** Report R38, R39. Who may decide this run (never the person who ran it). */
    mayDecideRun: (run: MmmRun) => runDecisionBlock(run, { id: actorId, role }) === null,
    /** Report R39. Send a run back for changes or reject it, with the reason. Returns the refusal, or null. */
    decideRun: (run: MmmRun, verdict: ReviewVerdict, note: string): string | null => {
      const result = decideRun(run, verdict, { id: actorId, role }, note);
      if (result.ok === false) return result.error;
      runs.updateIn(run.id, result.patch);
      if (verdict === "Approved") {
        for (const notice of mmmApprovedNotices({
          run, actorId, people, brandName: brandName(run.brandId), existingIds: notifications.records.map((n) => n.id), at: DEMO_NOW_ISO,
        })) notifications.createIn(notice);
      }
      return null;
    },
    approveRun: (run: MmmRun) => {
      if (runDecisionBlock(run, { id: actorId, role })) return;
      runs.updateIn(run.id, approvalPatch(actorId, TODAY));
      for (const notice of mmmApprovedNotices({
        run, actorId, people, brandName: brandName(run.brandId), existingIds: notifications.records.map((n) => n.id), at: DEMO_NOW_ISO,
      })) notifications.createIn(notice);
    },
    validateRun: (run: MmmRun) => runs.updateIn(run.id, validationPatch(actorId, TODAY)),
  };
}

export type AttributionEnv = ReturnType<typeof useAttributionEnv>;
