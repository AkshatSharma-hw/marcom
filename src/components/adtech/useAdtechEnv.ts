/** The module's shared reads, rights and writes, built once and handed to each tab. */

import { campaignStopsMedia } from "@/lib/campaignChange";
import { useMemo } from "react";

import { businessModelOf, getEnterpriseDB, showsAccounts } from "@/data/enterprise";
import {
  ADTECH_COLLECTIONS, RESUME_PATCH, activationBlockers, agencyBuysMedia, adDestinations, adtechTiles, agencyHidesTab,
  bidChangeNotices, budgetDecisionBlock, budgetRequestNotices, budgetRows, decideBudgetChange, pauseLine, canDecideBudget, canEditControls, canReviewInvoices, canSetBidRules,
  buyTypesFor, canPauseLine, canRetryUpload, lineOwnerNotices, canSetUpLine, canUploadAudience, controlsPatch, fundingProblem, getAdtechSeed, ingestConversion, invoiceDecision,
  lineFreezeRefusal, lineInScope, linesVisibleTo, liveFeedProductIds, monitorDate, monitorRows, nextId, personaAudience, planBudgetChange,
  planNewLine, resumeNotices, ruleForLine, ruleFromDraft, simulateDay, uploadAudience, uploadEnforcementEntry, uploadRows,
  type AdClick, type AdDailyFact, type AdtechAccess, type AudienceUpload, type BidRule, type BidRuleDraft, type BudgetChange,
  type BudgetContext, type ControlsDraft, type ConversionRecord, type LineDraft, type MediaInvoice,
  campaignMediaBooking, mediaBookedByCampaign,
  type MediaLine, type PersonaOption, type ProductFeed, type UploadRow,
} from "@/data/enterprise/adtech";
import { getAccountsSeed } from "@/data/enterprise/accounts";
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, type ChannelRegisterEntry } from "@/data/enterprise/channelCreative";
import { CHANNEL_COLLECTIONS, getChannelsSeed, visibleBrandIds, type ChannelLine } from "@/data/enterprise/channels";
import {
  DATA_COLLECTIONS, getCustomerDataSeed,
  type BrandRelationship, type ConsentNotice, type ConsentRecord, type Connector, type EnforcementLogEntry, type Individual,
} from "@/data/enterprise/customerData";
import {
  CUSTOMER_COLLECTIONS, DEFAULT_MIN_AUDIENCE_SIZE, SETTINGS_ID, brandIdsInScope, getCustomersSeed, graphConsent, nextAudienceId,
  type AudienceContext, type CdpAudience, type CdpSettings, type MergeRecord,
} from "@/data/enterprise/customers";
import { LOOP_COLLECTIONS, getLoopSeed, type Program } from "@/data/enterprise/loop";
import { programInScope, scopeText } from "@/data/enterprise/programs";
import { currencyOf } from "@/data/enterprise/scorecard";
import { MASK } from "@/data/enterprise/accessMasking";
import { canSeeBudgetLine, canSeeMediaMoney } from "@/lib/budgetAccess";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import { agencyScopeForRole } from "@/lib/agencyScope";
import { activeDemoPackId } from "@/lib/demoPack";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { getSeedDB } from "@/data/seed";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import type { Notification } from "@/data/types";
import { useCollection } from "@/store/DataStore";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

/* The privacy module merges its seeded history for display, so the store only
   ever holds live rows. Every writer has to pass this same empty seed. */
const NO_LIVE_ENTRIES: EnforcementLogEntry[] = [];

export function useAdtechEnv() {
  const pack = activeDemoPackId();
  const seed = getAdtechSeed();
  const booked = mediaBookedByCampaign();
  const base = getCustomerDataSeed();
  const customers = getCustomersSeed();
  const accountData = getAccountsSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope = useMemo(() => ({ brandId, businessUnitId, regionId }), [brandId, businessUnitId, regionId]);

  const lines = useHeldCollection<MediaLine>(ADTECH_COLLECTIONS.lines, seed.lines);
  const changes = useHeldCollection<BudgetChange>(ADTECH_COLLECTIONS.budgetChanges, seed.budgetChanges);
  const uploads = useHeldCollection<AudienceUpload>(ADTECH_COLLECTIONS.uploads, seed.uploads);
  const rules = useHeldCollection<BidRule>(ADTECH_COLLECTIONS.bidRules, seed.bidRules);
  const facts = useHeldCollection<AdDailyFact>(ADTECH_COLLECTIONS.dailyFacts, seed.dailyFacts);
  const clicks = useHeldCollection<AdClick>(ADTECH_COLLECTIONS.clicks, seed.clicks);
  const conversions = useHeldCollection<ConversionRecord>(ADTECH_COLLECTIONS.conversions, seed.conversions);
  const feeds = useHeldCollection<ProductFeed>(ADTECH_COLLECTIONS.feeds, seed.feeds);
  const invoices = useHeldCollection<MediaInvoice>(ADTECH_COLLECTIONS.invoices, seed.invoices);

  const channelLines = useHeldCollection<ChannelLine>(CHANNEL_COLLECTIONS.lines, getChannelsSeed().lines);
  const channels = useHeldCollection<ChannelRegisterEntry>(CREATIVE_COLLECTIONS.channels, getChannelCreativeSeed().channels);
  const programs = useHeldCollection<Program>(LOOP_COLLECTIONS.programs, getLoopSeed().programs);
  const audiences = useHeldCollection<CdpAudience>(CUSTOMER_COLLECTIONS.audiences, customers.audiences);
  const settings = useHeldCollection<CdpSettings>(CUSTOMER_COLLECTIONS.settings, customers.settings);
  const merges = useHeldCollection<MergeRecord>(CUSTOMER_COLLECTIONS.merges, customers.merges);
  const individuals = useHeldCollection<Individual>(DATA_COLLECTIONS.individuals, base.individuals);
  const relationships = useHeldCollection<BrandRelationship>(DATA_COLLECTIONS.relationships, base.relationships);
  const consent = useHeldCollection<ConsentRecord>(DATA_COLLECTIONS.consent, base.consent);
  const notices = useHeldCollection<ConsentNotice>(DATA_COLLECTIONS.notices, base.notices);
  const connectors = useHeldCollection<Connector>(DATA_COLLECTIONS.connectors, base.connectors);
  const enforcement = useHeldCollection<EnforcementLogEntry>(DATA_COLLECTIONS.enforcementLog, NO_LIVE_ENTRIES);
  /* WF-010: budget changes, decisions, pauses and bid changes reach the people the chain names. */
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);

  const me = signedInPersonIn(db.stakeholders, role, userId);
  const actorId = me?.id ?? db.stakeholders[0].id;
  /* ADT-006: a line's own money (budget, cap, delivered spend) is media money, which the
     Media Buyer and the Performance Marketing Analyst read. The channel plan's figures
     (approved maximum, what is left, the plan's media booking) stay budget figures. */
  const budgetHidden = !canSeeMediaMoney(role);
  const planHidden = !canSeeBudgetLine(role);
  const agency = useMemo(() => agencyScopeForRole(db, role), [db, role]);
  /* ADT-009: a creative agency (Saltmarsh) reads delivery; only a media agency pauses or bids. */
  const buysMedia = agency ? agencyBuysMedia(db.agencies.find((a) => a.id === agency.agencyId)) : undefined;
  const access = useMemo<AdtechAccess>(
    () => ({ role, actorBrandIds: me?.brandIds ?? [], agency, ...(buysMedia === undefined ? {} : { agencyBuysMedia: buysMedia }) }),
    [role, me, agency, buysMedia],
  );

  /* Consent is read through the identity graph, so a withdrawal left on a
     merged-away profile still stops its survivor. */
  const ctx = useMemo<AudienceContext>(
    () => ({
      pack,
      individuals: individuals.records,
      relationships: relationships.records,
      consent: graphConsent(consent.records, merges.records),
      notices: notices.records,
      accounts: accountData.accounts,
      contacts: accountData.contacts,
    }),
    [pack, individuals.records, relationships.records, consent.records, merges.records, notices.records, accountData],
  );
  const budgetCtx = useMemo<BudgetContext>(
    () => ({ channelLines: channelLines.records, mediaLines: lines.records, changes: changes.records }),
    [channelLines.records, lines.records, changes.records],
  );

  const asOf = monitorDate(facts.records);
  const visibleLines = linesVisibleTo(lines.records, access, db.brands);
  const scopedLines = visibleLines.filter((l) => lineInScope(l, scope, db.campaigns));
  const lineIds = new Set(scopedLines.map((l) => l.id));
  const scopedConversions = conversions.records.filter((c) => lineIds.has(c.lineId));

  /* A role's brands, narrowed by the switcher. Agencies have no brand-wide reads. */
  const heldBrandIds = visibleBrandIds(role, access.actorBrandIds, db.brands);
  const scopedBrandIds = agencyHidesTab(role)
    ? []
    : brandIdsInScope(scope, db).filter((id) => heldBrandIds.includes(id));

  const destinations = adDestinations(connectors.records);
  const minimum = settings.records.find((s) => s.id === SETTINGS_ID)?.minAudienceSize ?? DEFAULT_MIN_AUDIENCE_SIZE;
  const scopedAudiences = audiences.records.filter((a) => scopedBrandIds.includes(a.brandId));
  const currencyFor = (id: string) => currencyOf([id], edb);
  const flightRows = monitorRows(scopedLines, facts.records, conversions.records, "flight", asOf);

  return {
    pack, seed, edb, db, role, scope, me, agency, access, ctx, budgetCtx, asOf,
    actorId,
    lines, changes, uploads, rules, facts, clicks, conversions, feeds, invoices,
    channelLines, channels, programs, audiences, enforcement, notifications,
    destinations, minimum, heldBrandIds, scopedBrandIds, scopedLines, scopedConversions, scopedAudiences,
    scopeLabel: scopeText(scope, db),
    scopedPrograms: programs.records.filter(
      (p) => p.status !== "Closed" && scopedBrandIds.includes(p.brandId) && programInScope(p, scope, db.campaigns),
    ),
    scopedFeeds: feeds.records.filter((f) => scopedBrandIds.includes(f.brandId)),
    scopedInvoices: invoices.records.filter((i) => lineIds.has(i.lineId)),
    liveFeeds: liveFeedProductIds(feeds.records, edb.products),
    uploadList: uploadRows(scopedAudiences, destinations, uploads.records, ctx, minimum),
    budgetList: budgetRows(scopedLines, budgetCtx, facts.records, currencyFor, planHidden),
    tiles: adtechTiles({ rows: flightRows, conversions: scopedConversions, asOf, edb, budgetHidden, agency: agency !== null }),
    budgetHidden,
    planHidden,
    /* A sort or a CSV cell would give the figure away as surely as the page would. */
    budgetSort: (value: number): number => (budgetHidden ? 0 : value),
    budgetCsv: (value: number): number | string => (budgetHidden ? MASK : value),
    planSort: (value: number): number => (planHidden ? 0 : value),
    planCsv: (value: number): number | string => (planHidden ? MASK : value),
    /* ADT-005: what the campaign's plan line books for media, against its live lines. */
    bookingFor: (campaignId: string, brandId: string) =>
      campaignMediaBooking(campaignId, lines.records, booked.get(campaignId) ?? 0, currencyFor(brandId)),
    setUpBrandIds: scopedBrandIds.filter((id) => canSetUpLine(access, id)),
    canDecide: canDecideBudget(role),
    canDecideChange: (change: Pick<BudgetChange, "requestedBy" | "brandId">) => budgetDecisionBlock(change, access, actorId) === null,
    hasOtherDecider: (brandId: string) =>
      db.stakeholders.some((s) => s.id !== actorId && canDecideBudget(s.role) && s.brandIds.includes(brandId)),
    canSetRules: canSetBidRules(role),
    canReview: canReviewInvoices(role),
    canControl: (line: MediaLine) => canEditControls(access, line),
    /* ADT-007: the Paid Media Manager pauses its brands' lines and retries their failed uploads. */
    canPause: (line: MediaLine) => canPauseLine(access, line),
    canUpload: (id: string) => canUploadAudience(access, id),
    canRetry: (id: string) => canRetryUpload(access, id),
    hidesBrandTabs: agencyHidesTab(role),
    modelOf: (id: string) => businessModelOf(id, edb),
    /* ADT-004: what a brand may buy, on a pack that sells through retailers or not. */
    tradeAccounts: Boolean(edb.tradeAccounts),
    buyTypesOf: (id: string) => buyTypesFor(businessModelOf(id, edb), Boolean(edb.tradeAccounts)),
    showsAccountsFor: (id: string) => showsAccounts(businessModelOf(id, edb)),
    currencyFor,
    ruleFor: (line: Pick<MediaLine, "campaignId">) => ruleForLine(line, programs.records, rules.records),
    brandName: (id: string) => brandLabel(db.brands, id),
    campaignName: (id: string) => db.campaigns.find((c) => c.id === id)?.name ?? id,
    /** R08: why a crisis freeze holds this line (no start, no resume, no spend), or null. */
    freezeOf: (line: MediaLine) => lineFreezeRefusal(line, db.campaigns, db.crisisIncidents),
    channelName: (id: string) => channels.records.find((c) => c.id === id)?.name ?? id,
    lineName: (id: string) => lines.records.find((l) => l.id === id)?.name ?? id,
    productName: (id: string) => edb.products.find((p) => p.id === id)?.name ?? "All products",
    personName: (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? id,
    accountName: (id: string) => accountData.accounts.find((a) => a.id === id)?.name ?? id,
    audienceName: (id: string) => audiences.records.find((a) => a.id === id)?.name ?? "No audience",
  };
}

export type AdtechEnv = ReturnType<typeof useAdtechEnv>;

/** Every write the page makes. The rules are in the data module; this only commits them. */
export function adtechActions(env: AdtechEnv) {
  const lineOf = (id: string) => env.lines.records.find((l) => l.id === id);
  const existingIds = () => env.notifications.records.map((n) => n.id);
  const notify = (notices: readonly Notification[]) => {
    for (const notice of notices) env.notifications.createIn(notice);
  };
  /** ADT-010. What keeps a line from starting; the first one is the Start button's hint. */
  const startBlockers = (line: MediaLine): string[] => {
    const blockers = activationBlockers(line, {
      campaign: env.db.campaigns.find((c) => c.id === line.campaignId),
      rule: env.ruleFor(line),
      ctx: env.budgetCtx,
      currency: env.currencyFor(line.brandId),
    });
    /* R08: a frozen line does not start either. */
    const frozen = env.freezeOf(line);
    return frozen ? [frozen, ...blockers] : blockers;
  };

  return {
    createLine(draft: LineDraft) {
      const { line, change } = planNewLine({
        draft,
        lineId: nextId("MDL", env.lines.records),
        changeId: nextId("MBC", env.changes.records),
        role: env.role,
        actorId: env.actorId,
        model: env.modelOf(draft.brandId),
        resolved: env.ruleFor({ campaignId: draft.campaignId }),
      });
      env.lines.createIn(line);
      env.changes.createIn(change);
      /* WF-010 step 2: the brand's Media Buyer hears it owns the new line. */
      notify(lineOwnerNotices({
        line, currency: env.currencyFor(line.brandId), actorId: env.actorId, people: env.db.stakeholders,
        existingIds: existingIds(), at: DEMO_NOW_ISO,
      }));
      return change;
    },

    changeBudget(line: MediaLine, toAmount: number, reason: string) {
      const { change, linePatch } = planBudgetChange({
        id: nextId("MBC", env.changes.records),
        line,
        toAmount,
        reason,
        role: env.role,
        actorId: env.actorId,
        hasBudgetApprover: env.hasOtherDecider(line.brandId),
      });
      env.changes.createIn(change);
      if (linePatch) env.lines.updateIn(line.id, linePatch);
      notify(budgetRequestNotices({
        change, line, currency: env.currencyFor(line.brandId), people: env.db.stakeholders, existingIds: existingIds(), at: DEMO_NOW_ISO,
      }));
      return change;
    },

    /** Returns the refusal, or null once the decision is written. A rejection needs `note`. */
    decideChange(change: BudgetChange, decision: "Approved" | "Rejected", note = ""): string | null {
      const line = lineOf(change.lineId);
      if (!line) return "This line no longer exists.";
      const outcome = decideBudgetChange({
        change, line, decision, note, access: env.access, actorId: env.actorId, ctx: env.budgetCtx,
        currency: env.currencyFor(line.brandId), people: env.db.stakeholders, existingIds: existingIds(), at: DEMO_NOW_ISO,
      });
      if (outcome.ok === false) return outcome.error;
      if (outcome.linePatch) env.lines.updateIn(line.id, outcome.linePatch);
      env.changes.updateIn(change.id, outcome.patch);
      notify(outcome.notices);
      return null;
    },

    startBlockers,

    activate(line: MediaLine): string[] {
      const blockers = startBlockers(line);
      if (blockers.length === 0) env.lines.updateIn(line.id, RESUME_PATCH);
      return blockers;
    },

    /** Returns the refusal, or null once the line is paused and its watchers told. */
    pause(line: MediaLine, reason: string): string | null {
      const outcome = pauseLine({
        line, reason, access: env.access, actorId: env.actorId, people: env.db.stakeholders, existingIds: existingIds(), at: DEMO_NOW_ISO,
      });
      if (outcome.ok === false) return outcome.error;
      env.lines.updateIn(line.id, outcome.patch);
      notify(outcome.notices);
      return null;
    },

    /** Returns the refusal, or null once the line is running again. */
    resume(line: MediaLine): string | null {
      if (!canPauseLine(env.access, line)) return "You cannot resume this line.";
      /* Report R28: a cancelled or closed campaign's media stays stopped. */
      const campaign = env.db.campaigns.find((c) => c.id === line.campaignId);
      if (campaignStopsMedia(campaign)) return `${campaign?.name ?? "This campaign"} is ${campaign?.status}, so its media lines stay stopped.`;
      /* R08: a crisis freeze holds the line until the incident lead or the CMO lifts it. */
      const frozen = env.freezeOf(line);
      if (frozen) return frozen;
      const problem = fundingProblem(line, env.budgetCtx, env.currencyFor(line.brandId), env.budgetHidden);
      if (problem) return problem;
      env.lines.updateIn(line.id, RESUME_PATCH);
      /* ADT-009: the people told of the pause hear of the resume. */
      notify(resumeNotices({ line, actorId: env.actorId, people: env.db.stakeholders, existingIds: existingIds(), at: DEMO_NOW_ISO }));
      return null;
    },

    saveControls(line: MediaLine, draft: ControlsDraft) {
      const patch = controlsPatch(draft);
      env.lines.updateIn(line.id, patch);
      notify(bidChangeNotices({
        line, toBid: patch.bidAmount, currency: env.currencyFor(line.brandId), actorId: env.actorId,
        people: env.db.stakeholders, existingIds: existingIds(), at: DEMO_NOW_ISO,
      }));
    },

    saveRule(programId: string, draft: BidRuleDraft) {
      const rule = ruleFromDraft(draft, programId);
      if (env.rules.records.some((r) => r.id === rule.id)) env.rules.updateIn(rule.id, rule);
      else env.rules.createIn(rule);
    },

    upload(row: UploadRow, retry = false): AudienceUpload {
      const previous = retry ? row.latest : null;
      const upload = uploadAudience({
        id: nextId("UPL", env.uploads.records),
        audience: row.audience,
        destination: row.destination,
        ctx: env.ctx,
        model: env.modelOf(row.audience.brandId),
        attempt: previous ? previous.attempt + 1 : 1,
        retryOf: previous?.id,
      });
      env.uploads.createIn(upload);
      env.enforcement.createIn(uploadEnforcementEntry(upload, row.audience, row.destination));
      return upload;
    },

    /** Returns the refusal, or null once the audience is in M2.2's collection. */
    buildPersonaAudience(brandId: string, option: PersonaOption): string | null {
      const { audience, message } = personaAudience({
        id: nextAudienceId(env.audiences.records),
        persona: { id: option.personaId, name: option.name },
        brandId,
        brandName: env.brandName(brandId),
        ownerStakeholderId: env.actorId,
        destinationIds: env.destinations.map((d) => d.id),
        members: option.members,
        minimum: env.minimum,
      });
      if (!audience) return message;
      env.audiences.createIn(audience);
      return null;
    },

    /** Returns how many lines delivered. */
    simulateDay(): number {
      const frozenLineIds = new Set(env.lines.records.filter((l) => env.freezeOf(l) !== null).map((l) => l.id));
      const next = simulateDay({ lines: env.lines.records, facts: env.facts.records, channelLines: env.channelLines.records, frozenLineIds });
      for (const fact of next) env.facts.createIn(fact);
      return next.length;
    },

    simulateConversion(line: MediaLine, clickId: string, value: number): ConversionRecord {
      const record = ingestConversion({
        id: nextId("CNV", env.conversions.records, 4),
        line,
        clickId,
        clicks: env.clicks.records,
        value,
        model: env.modelOf(line.brandId),
      });
      env.conversions.createIn(record);
      return record;
    },

    reviewInvoice(invoice: MediaInvoice, status: "Reviewed" | "Queried") {
      env.invoices.updateIn(invoice.id, invoiceDecision(status, env.actorId));
    },
  };
}
