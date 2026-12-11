/** The module's shared reads, rights and writes, built once and handed to each tab. */

import { useMemo } from "react";
import { toast } from "sonner";

import { businessModelOf, getEnterpriseDB } from "@/data/enterprise";
import { fmtMoney } from "@/data/enterprise/accounts";
import { ADTECH_COLLECTIONS, getAdtechSeed, type ConversionRecord } from "@/data/enterprise/adtech";
import { getBrandMarketSeed } from "@/data/enterprise/brandMarket";
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, type ChannelRegisterEntry } from "@/data/enterprise/channelCreative";
import {
  CHANNEL_COLLECTIONS, brandsInScope, getChannelsSeed, visibleBrandIds, type ChannelLine, type ChannelScope,
} from "@/data/enterprise/channels";
import {
  CLEARED_MATCH, CONNECTOR_COLLECTIONS, batchCounts, buildImport, canEditResults,
  canAddSetup, canReviewCost, canSeeChannelCost, canSeeChannelFigures, canUploadResults, checkRows, codeFromDraft, connectorChannels, correctRow,
  getConnectorsSeed, liveBlockers, manualMatch, nextFeedWeek, rejectedFile, retailRowFrom, retailSourceInRegions,
  simulatedFeedRows, simulatedPortalCells, templateFor, visibleCampaigns,
  type CodeDraft, type ConnectorSetup, type CostReview, type ImportBatch, type ImportContext, type ResultRow,
  type RetailContext, type RetailRow, type RetailSource, type SetupDraft, type StagedRow, type TrackingCode,
  type TrackingTemplate,
} from "@/data/enterprise/connectors";
import {
  DATA_COLLECTIONS, getCustomerDataSeed, type BrandRelationship, type ConsentNotice, type ConsentRecord, type Individual,
} from "@/data/enterprise/customerData";
import { personasFor } from "@/data/enterprise/dxp";
import { scopeText } from "@/data/enterprise/programs";
import { DEMO_NOW_ISO, TODAY } from "@/data/selectors/campaignSelectors";
import { useAccessView, useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import {
  canPauseCode, codeCampaignsFor, codeIssuedNotice, codeMarketsOf, codePausedNotices, retailMappedNotice,
} from "@/data/enterprise/retailHandoffs";
import { freshNotice } from "@/data/enterprise/storePromotion";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { useCollection } from "@/store/DataStore";
import { agencyScopeForRole } from "@/lib/agencyScope";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { nextId } from "@/store/DataStore";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

/** Ids for several new rows in one tick, since the store only sees them after the render. */
function sequence(records: readonly { id: string }[], prefix: string, width: number) {
  const first = Number(nextId(records as { id: string }[], prefix).replace(/\D/g, ""));
  return (index: number) => `${prefix}${String(first + index).padStart(width, "0")}`;
}

/** Closed campaigns take no new codes, though their results can still arrive. */
const CLOSED = ["Archived", "Cancelled"];

export function useConnectorsEnv(pickedBrandId: string | null) {
  const seed = getConnectorsSeed();
  const creative = getChannelCreativeSeed();
  const plan = getChannelsSeed();
  const customer = getCustomerDataSeed();
  const market = getBrandMarketSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId: scopeBrandId, businessUnitId, regionId } = useScope();
  const scope = useMemo<ChannelScope>(
    () => ({ brandId: scopeBrandId, businessUnitId, regionId }),
    [scopeBrandId, businessUnitId, regionId],
  );

  const setups = useHeldCollection<ConnectorSetup>(CONNECTOR_COLLECTIONS.setups, seed.setups);
  const codes = useHeldCollection<TrackingCode>(CONNECTOR_COLLECTIONS.codes, seed.codes);
  const batches = useHeldCollection<ImportBatch>(CONNECTOR_COLLECTIONS.batches, seed.batches);
  const results = useHeldCollection<ResultRow>(CONNECTOR_COLLECTIONS.results, seed.results);
  const retailSources = useHeldCollection<RetailSource>(CONNECTOR_COLLECTIONS.retailSources, seed.retailSources);
  const retailRows = useHeldCollection<RetailRow>(CONNECTOR_COLLECTIONS.retailRows, seed.retailRows);
  const costReviews = useHeldCollection<CostReview>(CONNECTOR_COLLECTIONS.costReviews, seed.costReviews);
  const conversions = useHeldCollection<ConversionRecord>(ADTECH_COLLECTIONS.conversions, getAdtechSeed().conversions);
  const channels = useHeldCollection<ChannelRegisterEntry>(CREATIVE_COLLECTIONS.channels, creative.channels);
  const lines = useHeldCollection<ChannelLine>(CHANNEL_COLLECTIONS.lines, plan.lines);
  const individuals = useHeldCollection<Individual>(DATA_COLLECTIONS.individuals, customer.individuals);
  const relationships = useHeldCollection<BrandRelationship>(DATA_COLLECTIONS.relationships, customer.relationships);
  const consent = useHeldCollection<ConsentRecord>(DATA_COLLECTIONS.consent, customer.consent);
  const notices = useHeldCollection<ConsentNotice>(DATA_COLLECTIONS.notices, customer.notices);

  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const view = useAccessView();
  const me = signedInPersonIn(db.stakeholders, role, userId);
  const actorId = me?.id ?? "";
  /* CONN-006: codes go on campaigns in the issuer's market only. */
  const codeMarkets = codeMarketsOf(me, view.restricted ? view.regionIds : null);
  const tell = (notice: Notification | null) => {
    if (notice) notifications.createIn(freshNotice(notice, notifications.records));
  };
  const actorBrandIds = me?.brandIds ?? [];

  /* SC-04 first, then the scope switcher, then an agency's assigned campaigns. */
  const heldBrandIds = visibleBrandIds(role, actorBrandIds, db.brands);
  const brandOptions = brandsInScope(heldBrandIds, scope, db.campaigns);
  const brandId = brandOptions.find((id) => id === pickedBrandId) ?? brandOptions[0] ?? "";
  const model = businessModelOf(brandId, edb);
  const currencyOf = (id: string) => edb.brandProfiles.find((p) => p.brandId === id)?.reportingCurrency ?? "USD";
  const currency = currencyOf(brandId);

  const agency = agencyScopeForRole(db, role);
  const assigned = agency?.campaignIds ?? null;
  const campaigns = visibleCampaigns(db.campaigns, heldBrandIds, scope, assigned);
  const campaignIds = new Set(campaigns.map((c) => c.id));

  const channelOf = (id: string) => channels.records.find((c) => c.id === id);
  const campaignOf = (id: string) => db.campaigns.find((c) => c.id === id);
  const setupOf = (id: string) => setups.records.find((s) => s.id === id);
  const batchOf = (id: string) => batches.records.find((b) => b.id === id);
  const modelOf = (id: string) => businessModelOf(id, edb);
  const templateOf = (channelId: string): TrackingTemplate | undefined => templateFor(channelOf(channelId)?.kind ?? "");

  const canEdit = (channelId: string, forBrandId: string) => {
    const channel = channelOf(channelId);
    return channel !== undefined && canEditResults(role, channel, actorId, forBrandId, actorBrandIds);
  };
  const canUpload = (channelId: string, forBrandId: string) => {
    const channel = channelOf(channelId);
    return channel !== undefined && canUploadResults(role, channel, actorId, forBrandId, actorBrandIds);
  };

  /* What this person may see of each list. */
  const visibleSetups = setups.records.filter((s) => brandOptions.includes(s.brandId));
  const visibleCodes = codes.records.filter((c) => campaignIds.has(c.campaignId));
  const ownUpload = (batchId: string) => batchOf(batchId)?.importedBy === actorId;
  const visibleResults = results.records.filter((r) => {
    if (!brandOptions.includes(r.brandId)) return false;
    if (assigned) return assigned.has(r.campaignId) || ownUpload(r.batchId);
    return campaignIds.has(r.campaignId) || r.status === "Rejected";
  });
  const visibleBatches = batches.records.filter(
    (b) => brandOptions.includes(b.brandId) && (!assigned || b.importedBy === actorId),
  );
  /* Report R59: a retailer feed is in its retailer's market. A reader held to a market (or
     narrowed to one by the switcher) sees and works only that market's feeds and rows. */
  const retailRegions = regionId ? [regionId] : view.regionIds;
  const inMarket = (sourceId: string) => {
    const source = retailSources.records.find((s) => s.id === sourceId);
    return source !== undefined && retailSourceInRegions(source, retailRegions);
  };
  const visibleRetailSources = retailSources.records.filter((s) => brandOptions.includes(s.brandId) && retailSourceInRegions(s, retailRegions));
  /* An unmatched line belongs to nobody yet, so an agency sees only its own matched lines. */
  const visibleRetailRows = retailRows.records.filter(
    (r) => brandOptions.includes(r.brandId) && inMarket(r.sourceId) && (r.campaignId ? campaignIds.has(r.campaignId) : !assigned),
  );
  const OUTSIDE_MARKET = "This retailer's feed is outside your market, so it is not yours to retry or map.";

  const importContext = (setup: ConnectorSetup, template: TrackingTemplate): ImportContext => ({
    template,
    setupId: setup.id,
    brandId: setup.brandId,
    campaigns: db.campaigns,
    assigned,
    existing: results.records,
  });

  const retailContext = (source: RetailSource): RetailContext => ({
    sourceId: source.id,
    brandId: source.brandId,
    campaigns: db.campaigns,
    codes: codes.records,
    assigned,
    existing: retailRows.records,
  });

  /* ---- writes ---- */

  const saveSetup = (draft: SetupDraft, base?: ConnectorSetup, live = false) => {
    const patch = live ? { status: "Live" as const, liveSince: base?.liveSince || TODAY } : {};
    if (base) setups.updateIn(base.id, { ...draft, ...patch });
    else setups.createIn({ ...draft, id: nextId(setups.records, "CSU-"), status: "Draft", liveSince: "", ...patch });
  };

  /** Re-reads the rule at the moment of writing, so nothing else can flip a connector live. */
  const markLive = (draft: SetupDraft, base?: ConnectorSetup): string[] => {
    const channel = channelOf(draft.channelId);
    if (!channel) return ["Choose a channel."];
    const blockers = liveBlockers(draft, channel);
    if (blockers.length === 0) saveSetup(draft, base, true);
    return blockers;
  };

  const issueCode = (draft: CodeDraft) => {
    const id = nextId(codes.records, "TRC-");
    const code = codeFromDraft(draft, id);
    codes.createIn(code);
    /* CONN-006, WF-007 step 6: the campaign owner hears of it. */
    tell(codeIssuedNotice(code, campaignOf(code.campaignId), me, DEMO_NOW_ISO));
  };

  const importRows = (rows: readonly StagedRow[], setup: ConnectorSetup, template: TrackingTemplate, source: "CSV upload" | "API feed (simulated)", fileName: string) => {
    const batchId = nextId(batches.records, "IMB-");
    const built = buildImport({
      rows, setup, template, source, fileName, actorId, batchId, rowId: sequence(results.records, "RES-", 4),
    });
    batches.createIn(built.batch);
    /* The store puts a new record first, so this keeps the file's own order. */
    for (const row of [...built.rows].reverse()) results.createIn(row);
    return built.batch;
  };

  const logRejectedFile = (fileError: string, rowCount: number, setup: ConnectorSetup, fileName: string) => {
    batches.createIn(
      rejectedFile({ fileError, rowCount, setup, fileName, actorId, batchId: nextId(batches.records, "IMB-") }),
    );
  };

  /** Feeds the same rule as a file, one week at a time, and stops at the fixed clock. */
  const runFeed = (setup: ConnectorSetup, template: TrackingTemplate): { week: string | null; accepted: number } => {
    const weeks = results.records.filter((r) => r.setupId === setup.id && r.status === "Accepted").map((r) => r.week);
    const week = nextFeedWeek(weeks);
    if (!week) return { week: null, accepted: 0 };
    const own = db.campaigns.filter((c) => c.brandId === setup.brandId && (!assigned || assigned.has(c.id)));
    const rows = checkRows(simulatedFeedRows(setup, template, own, week), importContext(setup, template));
    if (rows.length === 0) return { week, accepted: 0 };
    const batch = importRows(rows, setup, template, "API feed (simulated)", `Feed, week of ${week}`);
    return { week, accepted: batch.accepted };
  };

  const applyCorrection = (row: ResultRow, cells: Record<string, string>): ResultRow["status"] | null => {
    const setup = setupOf(row.setupId);
    const template = templateOf(row.channelId);
    if (!setup || !template) return null;
    const patch = correctRow(row, cells, importContext(setup, template));
    results.updateIn(row.id, patch);
    const next = results.records.map((r) => (r.id === row.id ? { ...r, ...patch } : r));
    batches.updateIn(row.batchId, batchCounts(row.batchId, next));
    return patch.status;
  };

  const addRetailRows = (cells: readonly Record<string, string>[], source: RetailSource, batchSource: "Weekly export" | "Portal pull (simulated)", fileName: string) => {
    const rowId = sequence(retailRows.records, "RTR-", 3);
    const built = cells.map((row, index) => retailRowFrom(row, source, rowId(index), retailContext(source)));
    for (const row of [...built].reverse()) retailRows.createIn(row);
    batches.createIn({
      id: nextId(batches.records, "IMB-"),
      setupId: "",
      brandId: source.brandId,
      channelId: channels.records.find((c) => c.kind === "retail-media")?.id ?? "",
      source: batchSource,
      fileName,
      importedBy: actorId,
      importedAt: DEMO_NOW_ISO,
      status: "Imported",
      accepted: built.length,
      rejected: 0,
      fileError: "",
    });
    return built;
  };

  /** A pull or a retry, simulated: it restores the source and brings the next week if there is one. */
  const pullPortal = (source: RetailSource): { week: string | null; rows: number; refused?: boolean } => {
    /* Report R59: the write asks the market rule again, so a hidden button is not the only guard. */
    if (!retailSourceInRegions(source, retailRegions)) {
      toast.error(OUTSIDE_MARKET);
      return { week: null, rows: 0, refused: true };
    }
    const weeks = retailRows.records.filter((r) => r.sourceId === source.id).map((r) => r.week);
    const week = nextFeedWeek(weeks);
    retailSources.updateIn(source.id, { status: "Connected", lastSuccessAt: DEMO_NOW_ISO, failure: "" });
    if (!week) return { week: null, rows: 0 };
    const own = db.campaigns.filter((c) => c.brandId === source.brandId);
    const added = addRetailRows(simulatedPortalCells(source, own, week), source, "Portal pull (simulated)", `${source.retailer}, week of ${week}`);
    return { week, rows: added.length };
  };

  const importExport = (rows: readonly StagedRow[], source: RetailSource, fileName: string) => {
    const added = addRetailRows(rows.map((r) => r.cells), source, "Weekly export", fileName);
    retailSources.updateIn(source.id, { lastSuccessAt: DEMO_NOW_ISO });
    return added;
  };

  const reviewCost = (channelId: string, forBrandId: string, periodId: string, amount: number) => {
    const existing = costReviews.records.find((r) => r.brandId === forBrandId && r.channelId === channelId && r.periodId === periodId);
    const patch = { reviewedAmount: amount, reviewerStakeholderId: actorId, reviewedOn: TODAY };
    if (existing) costReviews.updateIn(existing.id, patch);
    else costReviews.createIn({ id: nextId(costReviews.records, "CRV-"), brandId: forBrandId, channelId, periodId, ...patch });
  };

  return {
    edb, db, role, scope, regionId, me, actorId, actorBrandIds, agency, assigned,
    setups, codes, batches, results, retailSources, retailRows, costReviews, conversions, channels, lines,
    individuals, relationships, consent, notices,
    facts: plan.periodFacts,
    heldBrandIds, brandOptions, brandId, model, currency, currencyOf, campaigns,
    visibleSetups, visibleCodes, visibleResults, visibleBatches, visibleRetailSources, visibleRetailRows,
    scopeLabel: scopeText(scope, db),
    channelOf, campaignOf, setupOf, batchOf, modelOf, templateOf, canEdit, canUpload,
    canReview: canReviewCost(role),
    canSeeFigures: canSeeChannelFigures(role),
    canSeeCost: canSeeChannelCost(role),
    /* What a person may set up: the channels of a brand that they own. */
    editableChannels: (forBrandId: string) =>
      forBrandId ? connectorChannels(channels.records, modelOf(forBrandId)).filter((c) => canEdit(c.id, forBrandId)) : [],
    addableChannels: (forBrandId: string) =>
      forBrandId
        ? connectorChannels(channels.records, modelOf(forBrandId)).filter((c) => canAddSetup(role, c, actorId, forBrandId, actorBrandIds))
        : [],
    productsOf: (forBrandId: string) => edb.products.filter((p) => p.brandId === forBrandId),
    personasOf: (forBrandId: string) => personasFor(modelOf(forBrandId), market.personas),
    openCampaignsOf: (forBrandId: string) =>
      codeCampaignsFor(campaigns.filter((c) => c.brandId === forBrandId && !CLOSED.includes(c.status)), codeMarkets),
    money: (value: number, forBrandId: string = brandId) => fmtMoney(value, currencyOf(forBrandId)),
    personName: (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? (id || "Unassigned"),
    brandName: (id: string) => brandLabel(db.brands, id),
    personaName: (id: string) => db.customerPersonas.find((p) => p.id === id)?.name ?? (id || "All personas"),
    productName: (id: string) => edb.products.find((p) => p.id === id)?.name ?? (id ? id : "All products"),
    channelName: (id: string) => channelOf(id)?.name ?? id,
    campaignName: (id: string) => campaignOf(id)?.name ?? id,
    importContext, retailContext,
    saveSetup, markLive, issueCode, importRows, logRejectedFile, runFeed, applyCorrection, pullPortal, importExport, reviewCost,
    pauseSetup: (id: string) => setups.updateIn(id, { status: "Paused" }),
    /* CONN-008: the code's owner and its campaign's owner pause and resume it; the CMO keeps Pause. */
    canPause: (code: TrackingCode) => canPauseCode(actorId, campaignOf(code.campaignId), canEdit(code.channelId, code.brandId)),
    setCodePaused: (id: string, paused: boolean, reason = "") => {
      const code = codes.records.find((c) => c.id === id);
      codes.updateIn(id, { paused });
      if (!code) return;
      const recipients = { codeOwnerId: channelOf(code.channelId)?.ownerStakeholderId, campaign: campaignOf(code.campaignId) };
      for (const notice of codePausedNotices(code, paused, recipients, me, reason, DEMO_NOW_ISO)) tell(notice);
    },
    /* CONN-008: redemptions come from the feed; a simulated one is recorded from Administration > Demo controls. */
    recordUse: (code: TrackingCode, on: string, count: number) => codes.updateIn(code.id, { uses: [...code.uses, { on, count }] }),
    mapRow: (id: string, campaignId: string) => {
      const target = retailRows.records.find((r) => r.id === id);
      if (!target || !inMarket(target.sourceId)) return void toast.error(OUTSIDE_MARKET);
      retailRows.updateIn(id, manualMatch(campaignId));
      /* WF-007 step 6: the campaign owner's totals change, so the owner is told. */
      const row = retailRows.records.find((r) => r.id === id);
      const source = retailSources.records.find((x) => x.id === row?.sourceId);
      if (row) tell(retailMappedNotice(row, source?.retailer ?? "the retailer", campaignOf(campaignId), me, DEMO_NOW_ISO));
    },
    clearMatch: (id: string) => retailRows.updateIn(id, CLEARED_MATCH),
  };
}

export type ConnectorsEnv = ReturnType<typeof useConnectorsEnv>;
