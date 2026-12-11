/** The module's shared reads and writes, built once and handed to each tab. */

import { useMemo } from "react";
import { toast } from "sonner";

import { businessModelOf, getEnterpriseDB } from "@/data/enterprise";
import { getAccountsSeed } from "@/data/enterprise/accounts";
import {
  CREATIVE_COLLECTIONS, getChannelCreativeSeed, type ChannelRegisterEntry, type ManagedAsset,
} from "@/data/enterprise/channelCreative";
import {
  CUSTOMER_COLLECTIONS, brandIdsInScope, getCustomersSeed, type CdpAudience, type MergeRecord,
} from "@/data/enterprise/customers";
import {
  DATA_COLLECTIONS, canSeePii, getCustomerDataSeed, maskEmail, type BrandRelationship, type ConsentNotice, type ConsentRecord,
  type EnforcementLogEntry, type Individual,
} from "@/data/enterprise/customerData";
import {
  ORCHESTRATION_COLLECTIONS, advanceClock, brandClockDay, canCreateJourneys, canEditJourneys, canReviewConsent, capEditRefusal, journeyFreezeRefusal,
  flattenLedger, journeyDeleteRefusal, journeyDeletedNotices, journeyEditRefusal,
  getOrchestrationSeed, holdoutUnit, journeyInScope, orchestrationContext, orchestrationTiles, resumeOnEvent, sendBatchOf,
  sequentialIds, simulateBlockers, type AccountEvent, type CapPolicy, type JourneyRun, type OrchestrationContext,
  type OrchestrationJourney, type SendBatch, type SimulationResult,
} from "@/data/enterprise/orchestration";
import { getPersonasSeed } from "@/data/enterprise/personas";
import { scopeText } from "@/data/enterprise/programs";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import { activeDemoPackId } from "@/lib/demoPack";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { nextId, useCollection } from "@/store/DataStore";
import { getSeedDB } from "@/data/seed";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import type { Notification } from "@/data/types";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

/* The privacy module merges its seeded history for display, so the store only
   ever holds live rows. Every writer has to pass this same empty seed. */
const NO_LIVE_ENTRIES: EnforcementLogEntry[] = [];

export function useOrchestrationEnv() {
  const seed = getOrchestrationSeed();
  const customer = getCustomerDataSeed();
  const customers = getCustomersSeed();
  const creative = getChannelCreativeSeed();
  const personas = getPersonasSeed();
  const { accounts, contacts } = getAccountsSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope = useMemo(() => ({ brandId, businessUnitId, regionId }), [brandId, businessUnitId, regionId]);

  const journeys = useHeldCollection<OrchestrationJourney>(ORCHESTRATION_COLLECTIONS.journeys, seed.journeys);
  const runs = useHeldCollection<JourneyRun>(ORCHESTRATION_COLLECTIONS.runs, seed.runs);
  const ledger = useHeldCollection<SendBatch>(ORCHESTRATION_COLLECTIONS.ledger, seed.ledger);
  const accountEvents = useHeldCollection<AccountEvent>(ORCHESTRATION_COLLECTIONS.accountEvents, seed.accountEvents);
  const capPolicies = useHeldCollection<CapPolicy>(ORCHESTRATION_COLLECTIONS.capPolicies, seed.capPolicies);

  const individuals = useHeldCollection<Individual>(DATA_COLLECTIONS.individuals, customer.individuals);
  const relationships = useHeldCollection<BrandRelationship>(DATA_COLLECTIONS.relationships, customer.relationships);
  const consent = useHeldCollection<ConsentRecord>(DATA_COLLECTIONS.consent, customer.consent);
  const notices = useHeldCollection<ConsentNotice>(DATA_COLLECTIONS.notices, customer.notices);
  const enforcement = useHeldCollection<EnforcementLogEntry>(DATA_COLLECTIONS.enforcementLog, NO_LIVE_ENTRIES);
  const merges = useHeldCollection<MergeRecord>(CUSTOMER_COLLECTIONS.merges, customers.merges);
  const audiences = useHeldCollection<CdpAudience>(CUSTOMER_COLLECTIONS.audiences, customers.audiences);
  const channels = useHeldCollection<ChannelRegisterEntry>(CREATIVE_COLLECTIONS.channels, creative.channels);
  const assets = useHeldCollection<ManagedAsset>(CREATIVE_COLLECTIONS.assets, creative.assets);

  const ledgerRows = useMemo(() => flattenLedger(ledger.records), [ledger.records]);

  /* Read through the identity graph, so a withdrawal left on a merged-away
     profile still stops its survivor. M2.2's sync gate reads the same view. */
  const context = useMemo<OrchestrationContext>(
    () =>
      orchestrationContext({
        pack: activeDemoPackId(),
        edb,
        individuals: individuals.records,
        relationships: relationships.records,
        consent: consent.records,
        notices: notices.records,
        accounts,
        contacts,
        audiences: audiences.records,
        shares: seed.shares,
        series: personas.series,
        trackingPlan: personas.trackingPlan,
        channels: channels.records,
        assets: assets.records,
        merges: merges.records,
        accountEvents: accountEvents.records,
        capPolicies: capPolicies.records,
        ledger: ledgerRows,
        /* R42: the live incidents, so a crisis freeze holds a journey here as on Journeys & channels. */
        incidents: db.crisisIncidents,
      }),
    [
      edb, individuals.records, relationships.records, consent.records, notices.records, accounts, contacts,
      audiences.records, seed.shares, personas, channels.records, assets.records, merges.records, accountEvents.records,
      capPolicies.records, ledgerRows, db.crisisIncidents,
    ],
  );

  const scopedBrandIds = useMemo(() => brandIdsInScope(scope, db), [scope, db]);
  const scopedJourneys = journeys.records.filter((j) => journeyInScope(j, scopedBrandIds, regionId));
  const scopedIds = new Set(scopedJourneys.map((j) => j.id));
  const scopedRuns = runs.records.filter((r) => scopedIds.has(r.journeyId));
  const scopedLedger = ledgerRows.filter(
    (r) => scopedIds.has(r.journeyId) && (!regionId || r.regionId === regionId),
  );

  const actor = signedInPersonIn(db.stakeholders, role, userId);
  const actorId = actor?.id ?? "";
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);

  /* ORCH-001. Per journey: the Campaign Manager edits consumer brands' journeys, the
     Internal Comms Manager employee journeys only. Every write below re-checks it. */
  const editRefusal = (journey: Pick<OrchestrationJourney, "sourceJourneyId">): string | null =>
    journeyEditRefusal(role, journey, db);
  const refused = (title: string, refusal: string | null): boolean => {
    if (refusal) toast.error(title, { description: refusal });
    return refusal !== null;
  };
  const people = useMemo(() => new Map(individuals.records.map((p) => [p.id, p])), [individuals.records]);

  /* These land in one tick, when `nextId` would hand every row the same id. */
  const writeResults = (results: readonly SimulationResult[]) => {
    const withRows = results.filter((r) => r.entries.length > 0);
    const batchIds = sequentialIds(nextId(ledger.records, "LDG-"), withRows.length);
    const logRows = results.flatMap((r) => r.enforcement);
    const logIds = sequentialIds(nextId(enforcement.records, "ENF-LIVE-"), logRows.length);
    for (const { run } of results) {
      runs.updateIn(run.id, { day: run.day, positions: run.positions, events: run.events });
    }
    withRows.forEach((result, index) => {
      ledger.createIn({ ...sendBatchOf({ id: result.run.journeyId, brandId: result.run.brandId }, result), id: batchIds[index] });
    });
    logRows.forEach((row, index) => enforcement.createIn({ ...row, id: logIds[index] }));
  };

  return {
    seed, edb, db, role, scope, context, actorId,
    journeys, runs, ledger, accountEvents, capPolicies, enforcement, consent,
    ledgerRows, scopedBrandIds, scopedJourneys, scopedRuns, scopedLedger,
    scopeLabel: scopeText(scope, db),
    scopedBrands: db.brands.filter((b) => scopedBrandIds.includes(b.id)),
    tiles: orchestrationTiles(
      scopedJourneys,
      scopedRuns.map((r) => ({ positions: r.positions.filter((p) => !regionId || p.regionId === regionId) })),
      scopedLedger,
    ),
    /** The role edits some journey; `canEditJourney` says which. */
    canEdit: canEditJourneys(role),
    canCreate: canCreateJourneys(role),
    canEditJourney: (journey: Pick<OrchestrationJourney, "sourceJourneyId">) => editRefusal(journey) === null,
    canEditCap: (brandId: string) => capEditRefusal(role, brandId, journeys.records, db) === null,
    canReview: canReviewConsent(role),
    emailMasked: !canSeePii(role),
    runOf: (journeyId: string) => runs.records.find((r) => r.journeyId === journeyId),
    unitOf: (journey: OrchestrationJourney) => holdoutUnit(journey, context),
    modelOf: (id: string) => businessModelOf(id, edb),
    brandName: (id: string) => brandLabel(db.brands, id),
    personName: (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? "Unassigned",
    personaName: (id: string) => db.customerPersonas.find((p) => p.id === id)?.name ?? "No persona",
    regionName: (id: string) => db.regions.find((r) => r.id === id)?.name ?? id,
    accountName: (id: string) => accounts.find((a) => a.id === id)?.name ?? "No account",
    channelName: (id: string) => channels.records.find((c) => c.id === id)?.name ?? "No channel",
    assetName: (id: string) => assets.records.find((a) => a.id === id)?.name ?? "No asset",
    audienceName: (id: string) => audiences.records.find((a) => a.id === id)?.name ?? "No audience",
    /** FR-X4.04. A list shows and exports a profile only through this. */
    profileText: (id: string) => {
      const person = people.get(id);
      if (!person) return { name: id, email: "" };
      return { name: person.name, email: canSeePii(role) ? person.email : maskEmail(person.email) };
    },
    /** A consent review is the legal reviewer's; any other change is the journey's editor's. */
    saveJourney: (journeyId: string, patch: Partial<OrchestrationJourney>) => {
      const journey = journeys.records.find((j) => j.id === journeyId);
      if (!journey) return;
      const reviewOnly = Object.keys(patch).every((key) => key === "consentReview");
      /* R42: nothing puts a frozen journey back to sending, whichever button asked. */
      const frozen = patch.status === "Active" ? journeyFreezeRefusal({ ...journey, ...patch }, context) : null;
      const refusal = frozen ?? (reviewOnly && canReviewConsent(role) ? null : editRefusal(journey));
      if (refused(`${journey.name} not changed`, refusal)) return;
      journeys.updateIn(journeyId, patch);
    },
    /** New journeys and new versions. False when refused. */
    createJourney: (journey: OrchestrationJourney, from?: OrchestrationJourney): boolean => {
      const refusal = from ? editRefusal(from) : canCreateJourneys(role) ? null : editRefusal(journey);
      if (refused("Journey not created", refusal)) return false;
      journeys.createIn(journey);
      return true;
    },
    saveCap: (brandId: string, write: () => void): boolean => {
      if (refused("Frequency cap not saved", capEditRefusal(role, brandId, journeys.records, db))) return false;
      write();
      return true;
    },
    /** Deletes a draft and tells its owner and its brand's Brand Manager. False when refused. */
    deleteJourney: (journey: OrchestrationJourney): boolean => {
      if (refused(`${journey.name} not deleted`, journeyDeleteRefusal(role, journey, db))) return false;
      journeys.removeFrom(journey.id);
      for (const notice of journeyDeletedNotices({
        journey,
        actorName: actor?.name ?? role,
        people: db.stakeholders,
        at: DEMO_NOW_ISO,
        seq: notifications.records.length + 1,
      })) {
        notifications.createIn(notice);
      }
      return true;
    },
    /** Time passes for the whole brand, so its active journeys step together. */
    simulate: (journey: OrchestrationJourney, days: number): SimulationResult | null => {
      if (simulateBlockers(journey).length > 0) return null;
      const live = journeys.records.filter((j) => j.brandId === journey.brandId && j.status === "Active");
      const liveRuns = runs.records.filter((r) => live.some((j) => j.id === r.journeyId));
      const results = advanceClock(live, liveRuns, context, brandClockDay(journey.brandId, liveRuns) + days);
      writeResults(results);
      return results.find((r) => r.run.journeyId === journey.id) ?? null;
    },
    /** SC-08. Writes the event, then lets the same gates move whoever it frees. */
    recordAccountEvent: (journey: OrchestrationJourney, event: Omit<AccountEvent, "id">): SimulationResult | null => {
      const id = nextId(accountEvents.records, "AEV-");
      accountEvents.createIn({ ...event, id });
      const run = runs.records.find((r) => r.journeyId === journey.id);
      if (!run) return null;
      const live = { ...context, accountEvents: [{ ...event, id }, ...context.accountEvents] };
      const result = resumeOnEvent(journey, run, live);
      writeResults([result]);
      return result;
    },
  };
}

export type OrchestrationEnv = ReturnType<typeof useOrchestrationEnv>;
