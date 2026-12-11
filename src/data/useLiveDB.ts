/**
 * Live SeedDB view — the single read-side data layer for the app.
 *
 * The frozen seed (`getSeedDB()`) is the shipped dataset; the DataStore holds
 * runtime mutations (promote idea → campaign, approvals, uploads, …) keyed by
 * collection id. Before this hook existed, read surfaces rendered the frozen
 * seed while write surfaces mutated the store — a split-brain where a promoted
 * campaign never appeared on the Command Center or Campaign list.
 *
 * `useLiveDB()` returns a SeedDB-shaped object where every collection that has
 * runtime mutations comes from the DataStore (via the exact same collection ids
 * the write surfaces register) and every static collection comes from the
 * frozen seed. Read surfaces use this; write surfaces keep their own
 * `useCollection` handles — same ids, same store, so the same records flow
 * everywhere.
 *
 * Collection id → seed mapping (MUST match every existing `useCollection`
 * call site — grep `useCollection('` before adding or renaming ids):
 *
 *   "campaigns"          seedCampaigns          IdeationHub, AdminPage
 *   "briefs"             seedBriefs             IdeationHub (promote), ApprovalsInbox
 *   "ideas"              seedIdeas              IdeationHub
 *   "approvals"          seedApprovals          ApprovalsInbox
 *   "communications"     seedCommunications     CommunicationsPage, InternalCommsPage, GovernancePage
 *   "channelExecutions"  seedChannelExecutions  GovernancePage
 *   "contentVersions"    seedContentVersions    ContentDetail
 *   "contents"           seedContents           AdminPage
 *   "assets"             seedAssets             AssetLibrary
 *   "journeys"           seedJourneys           JourneysChannels
 *   "workflows"          seedWorkflows          WorkflowDesigner, GovernancePage
 *   "workflowStages"     seedWorkflowStages     WorkflowDesigner, GovernancePage
 *   "crisisIncidents"    seedCrisisIncidents    GovernancePage
 *   "customerPersonas"   seedCustomerPersonas   AudiencesPage (persona refresh)
 *   "suppressionEntries" seedSuppressionEntries AudiencesPage
 *   "notifications"      seedNotifications      NotificationPopover
 *   "brands"             seedBrands             (Wave 2+3 brand center)
 *   "aiReviews"          seedAIReviews (empty)  (Wave 2+3 AI review runs)
 *   "budgets"            seedBudgets            BudgetPage
 *   "legalClauses"       seedLegalClauses       (clause library — authored at runtime)
 *   "glossaryTerms"      seedGlossaryTerms      (lexicon — authored at runtime)
 *   "campaignActivities" seedCampaignActivities (EXEC-011: task moves on campaign execution)
 *
 * The rest of the wave-A additions (`lifecycleStages`, `marcomAgents`,
 * `jurisdictions`) are read-only reference data: they describe the operating
 * model and the legal territories, and nothing in the app writes them, so they
 * stay on the frozen seed.
 */

import { useMemo } from "react";
import { toast } from "sonner";

import { getSeedDB } from "./seed";
import { seedBrands } from "./seed/org";
import { seedBriefs, seedCampaigns } from "./seed/campaigns";
import { seedIdeas } from "./seed/strategy";
import {
  seedCommunications,
  seedChannelExecutions,
  seedJourneys,
  seedCrisisIncidents,
} from "./seed/communications";
import { seedContents, seedContentVersions, seedAssets } from "./seed/content";
import { seedCustomerPersonas, seedSuppressionEntries } from "./seed/audience";
import { seedBudgets } from "./seed/money";
import { seedLegalClauses, seedGlossaryTerms } from "./seed/legal";
import {
  seedWorkflows,
  seedWorkflowStages,
  seedApprovals,
  seedNotifications,
  seedAIReviews,
} from "./seed/governance";
import type {
  AIReview,
  Approval,
  Asset,
  Brand,
  AuditRecord,
  Brief,
  Budget,
  Campaign,
  CampaignActivity,
  ChannelExecution,
  Communication,
  Content,
  ContentVersion,
  CrisisIncident,
  Event,
  GlossaryTerm,
  Idea,
  Journey,
  LegalClause,
  Notification,
  SeedDB,
  CustomerPersona,
  SuppressionEntry,
  Workflow,
  WorkflowStage,
} from "./types";
import { ACCESS_COLLECTIONS, heldScope, isRestricted, routablePeople, seedGrants, type AccessGrant } from "@/data/enterprise/access";
import { storeIdsOf, storeNamesOf } from "@/data/enterprise/stores";
import {
  hiddenCampaignIdsOf,
  hiddenLine,
  mentionReaderOf,
  readRows,
  rowVisible,
  scopeDB,
  stakeholdersFor,
  storeScopeDB,
  writeRefusal,
  OUT_OF_SCOPE_WRITE,
  type AccessView,
} from "@/data/enterprise/accessView";
import type { AppRole } from "@/lib/rbac";
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, type ManagedAsset } from "@/data/enterprise/channelCreative";
import { BRIEF_COLLECTIONS, campaignBriefsWith, getCreativeSeed, type CreativeBrief } from "@/data/enterprise/creative";
import { activeDemoPackId } from "@/lib/demoPack";
import { AGENCY_RECORDS_COLLECTION, type AgencyAccessRecord } from "@/lib/agencyAccess";
import { useRole } from "@/lib/rbac";
import { nextId, useCollection, type Collection, type StoreRecord } from "@/store/DataStore";

/** What one person may see right now, from the live grants. */
export function useAccessView(): AccessView {
  const { role, userId } = useRole();
  const grants = useCollection<AccessGrant>(ACCESS_COLLECTIONS.grants, seedGrants()).records;
  return viewOnce(role, userId, grants);
}

/**
 * One slot, because every `useLiveDB` on a page asks the same question with the same
 * arrays: without it, a page with forty readers would rebuild the view forty times.
 */
function lastOf<A extends readonly unknown[], R>(compute: (...args: A) => R): (...args: A) => R {
  let lastArgs: A | undefined;
  let lastResult: R;
  return (...args: A): R => {
    if (!lastArgs || args.some((arg, index) => arg !== lastArgs?.[index])) {
      lastResult = compute(...args);
      lastArgs = args;
    }
    return lastResult;
  };
}

/* One object for every reader, so a change to one live collection rebuilds it once. */
const wholeOnce = lastOf(
  (
    brands: Brand[],
    campaigns: Campaign[],
    briefs: Brief[],
    ideas: Idea[],
    approvals: Approval[],
    communications: Communication[],
    channelExecutions: ChannelExecution[],
    contentVersions: ContentVersion[],
    contents: Content[],
    assets: Asset[],
    journeys: Journey[],
    workflows: Workflow[],
    workflowStages: WorkflowStage[],
    crisisIncidents: CrisisIncident[],
    customerPersonas: CustomerPersona[],
    suppressionEntries: SuppressionEntry[],
    notifications: Notification[],
    aiReviews: AIReview[],
    budgets: Budget[],
    legalClauses: LegalClause[],
    glossaryTerms: GlossaryTerm[],
    campaignActivities: CampaignActivity[],
    auditRecords: AuditRecord[],
    events: Event[],
  ): SeedDB => ({
    ...getSeedDB(),
    brands,
    campaigns,
    briefs,
    ideas,
    approvals,
    communications,
    channelExecutions,
    contentVersions,
    contents,
    assets,
    journeys,
    workflows,
    workflowStages,
    crisisIncidents,
    customerPersonas,
    suppressionEntries,
    notifications,
    aiReviews,
    budgets,
    legalClauses,
    glossaryTerms,
    campaignActivities,
    auditRecords,
    events,
  }),
);

const briefsOnce = lastOf(campaignBriefsWith);

/* The view must be one object across every reader, or the slots below never hit. */
const viewOnce = lastOf((role: AppRole, userId: string, grants: readonly AccessGrant[]): AccessView => {
  const held = heldScope(userId, grants);
  return { ...held, role, userId, restricted: isRestricted(held) };
});

const scopedOnce = lastOf(scopeDB);
const hiddenOnce = lastOf(hiddenCampaignIdsOf);
const readerOnce = lastOf(mentionReaderOf);
/** The unscoped lists the mention reader needs, stable so `readerOnce` can hit. */
const whole = lastOf((brands: SeedDB["brands"], campaigns: SeedDB["campaigns"], org: SeedDB["org"]) => ({ brands, campaigns, org }));

const peopleOnce = lastOf(
  (seeded: SeedDB["stakeholders"], view: AccessView, grants: readonly AccessGrant[], brandIds: readonly string[]) =>
    stakeholdersFor(seeded, view, (id) => heldScope(id, grants).brandIds, brandIds, activeDemoPackId()),
);

const servedOnce = lastOf(
  (scoped: SeedDB, stakeholders: SeedDB["stakeholders"], liveManagedAssets: ManagedAsset[], liveAgencyRecords: AgencyAccessRecord[]) =>
    ({ ...scoped, stakeholders, liveManagedAssets, liveAgencyRecords }) as SeedDB,
);
/* Report R18: the roster as stored. Until anyone edits it the seeded roster stands, whose
   statuses leave every agency user's access as seeded, so nothing is read here then. */
const NO_AGENCY_RECORDS: AgencyAccessRecord[] = [];

const allBrandIds = lastOf((brands: SeedDB["brands"]) => brands.map((b) => b.id));

/**
 * Overlay rows read through the same rule as the graph: the one helper the `use*Env`
 * hooks use for any collection whose rows carry a brand, region or campaign. A core
 * collection (one `useLiveDB` serves) resolves to the rows `scopeDB` kept.
 *
 * Writes are held to it too (SC-16). A write on a row outside the person's scope is
 * refused with a toast and changes nothing. A new id is checked against every row,
 * since `nextId` on the visible rows could arrive at a hidden row's id.
 *
 * Do not use it for `notifications`, or anywhere that dedupes against stored rows: a
 * hidden row would read as missing and be written again.
 */
export function useHeldCollection<T extends StoreRecord>(collectionId: string, seed: T[]): Collection<T> {
  /* A seed read through `useHeldSeed` is the visible part; the store must start whole. */
  const collection = useCollection<T>(collectionId, wholeSeedOf(seed));
  const view = useAccessView();
  const db = useLiveDB();
  const wholeDb = useWholeLiveDB();
  const hidden = hiddenOnce(wholeDb.campaigns, view);
  const scopedRows = (db as unknown as Record<string, unknown>)[collectionId];
  const wholeRows = (wholeDb as unknown as Record<string, unknown>)[collectionId];

  return useMemo(() => {
    if (!view.restricted) return collection;
    const reader = readerOnce(whole(wholeDb.brands, wholeDb.campaigns, wholeDb.org), view);
    const read = (row: T): T => (reader ? reader.read(row) : row);
    const kept = (row: T): boolean => rowVisible(row, view, hidden) && (!reader || reader.keep(row));

    /* A core collection answers from `scopeDB`, which knows the joins a row cannot show.
       A row the graph has never seen was written at runtime, so the row rule decides it. */
    const scoped = Array.isArray(scopedRows) ? new Map((scopedRows as T[]).map((row) => [row.id, row])) : null;
    const known = Array.isArray(wholeRows) ? new Set((wholeRows as T[]).map((row) => row.id)) : null;
    const visible = collection.records.flatMap((row) => {
      if (known?.has(row.id)) return scoped?.has(row.id) ? [scoped.get(row.id) as T] : [];
      return kept(row) ? [read(row)] : [];
    });

    const visibleIds = new Set(visible.map((row) => row.id));
    const refuse = (reason: string | null): boolean => {
      if (reason) toast.error(reason);
      return reason !== null;
    };
    const refusedUpdate = (recordId: string): boolean => {
      const row = collection.records.find((r) => r.id === recordId);
      return refuse(view.removed || (row && !visibleIds.has(recordId)) ? OUT_OF_SCOPE_WRITE : null);
    };

    return {
      ...collection,
      records: visible,
      createIn: (record, idPrefix) => {
        if (refuse(writeRefusal(record, view, hidden))) return "";
        const taken = record.id !== undefined && collection.records.some((row) => row.id === record.id);
        return collection.createIn(taken ? { ...record, id: nextId(collection.records, idPrefix) } : record, idPrefix);
      },
      updateIn: (recordId, patch) => {
        if (!refusedUpdate(recordId)) collection.updateIn(recordId, patch);
      },
      removeFrom: (recordId) => {
        if (!refusedUpdate(recordId)) collection.removeFrom(recordId);
      },
    };
  }, [collection, view, hidden, scopedRows, wholeRows, wholeDb]);
}

/**
 * XC-019. The line for the rows of a held collection the reader does not see, or null.
 * `visible` is the count the page shows before its own filters.
 */
export function useHiddenLine<T extends StoreRecord>(
  collectionId: string,
  seed: T[],
  visible: number,
  noun: string,
  plural?: string,
): string | null {
  const whole = useCollection<T>(collectionId, wholeSeedOf(seed)).records.length;
  return hiddenLine(whole - visible, noun, useAccessView(), plural);
}

const heldSeedCache = new WeakMap<object, { view: AccessView; held: object }>();
/** Each array `useHeldSeed` cut, to the whole array it was cut from. */
const wholeArrays = new WeakMap<object, unknown[]>();
const wholeSeedOf = <T,>(seed: T[]): T[] => (wholeArrays.get(seed) as T[] | undefined) ?? seed;

/**
 * A seed object read directly rather than through a collection, such as `getEnterpriseDB()`.
 * Every array of records in it passes the row rule. Never hand the result to `useCollection`:
 * a collection's seed must stay whole, or a first write would persist only the visible rows.
 */
export function useHeldSeed<S extends object>(seed: S): S {
  const view = useAccessView();
  const { brands, campaigns, org } = useWholeLiveDB();
  return useMemo(() => {
    if (!view.restricted) return seed;
    const cached = heldSeedCache.get(seed);
    if (cached?.view === view) return cached.held as S;
    const hidden = hiddenOnce(campaigns, view);
    const reader = readerOnce(whole(brands, campaigns, org), view);
    const visible = Object.fromEntries(
      Object.entries(seed).map(([key, value]) => {
        const kept = Array.isArray(value) && value.every((row) => row !== null && typeof row === "object")
          ? (value as object[]).filter((row) => rowVisible(row, view, hidden))
          : value;
        return [key, kept];
      }),
    ) as S;
    const held = reader ? readRows(visible, reader) : visible;
    for (const [key, value] of Object.entries(held)) {
      const original = (seed as Record<string, unknown>)[key];
      if (Array.isArray(value) && Array.isArray(original) && value !== original) wholeArrays.set(value, original);
    }
    heldSeedCache.set(seed, { view, held });
    return held;
  }, [seed, view, campaigns, brands, org]);
}

/**
 * The graph as the signed-in person may see it (SC-04): the one read path for pages.
 * A restricted person gets `scopeDB`; everyone else the whole graph. The overlay people
 * are added for all, so a record they own still resolves to a name.
 */
export function useLiveDB(): SeedDB {
  const whole = useWholeLiveDB();
  const view = useAccessView();
  const grants = useCollection<AccessGrant>(ACCESS_COLLECTIONS.grants, seedGrants()).records;
  const managedAssets = useCollection<ManagedAsset>(CREATIVE_COLLECTIONS.assets, getChannelCreativeSeed().assets).records;
  const agencyRecords = useCollection<AgencyAccessRecord & StoreRecord>(AGENCY_RECORDS_COLLECTION, NO_AGENCY_RECORDS as (AgencyAccessRecord & StoreRecord)[]).records;
  const stakeholders = peopleOnce(whole.stakeholders, view, grants, allBrandIds(whole.brands));
  const scoped = scopedOnce(whole, view, activeDemoPackId());
  return servedOnce(scoped, stakeholders, managedAssets, agencyRecords);
}

/**
 * SeedDB with every mutable collection swapped for its live DataStore records.
 * Identity only changes when a live collection actually changes, so downstream
 * `useMemo(..., [db])` still works.
 *
 * This is the whole graph, whoever is signed in. Pages read `useLiveDB`. Only the
 * background watchers belong here, because their idempotency is against stored rows.
 */
export function useWholeLiveDB(): SeedDB {
  const brands = useCollection<Brand>("brands", getSeedDB().brands).records;
  const campaigns = useCollection<Campaign>("campaigns", getSeedDB().campaigns).records;
  /* Promoting an idea writes the objective the user typed into a new Brief, and
     approval decisions patch brief status — both on this collection id. Without
     it here, every read surface (campaign detail, lifecycle board, journeys,
     command center, graph) kept rendering the frozen seed, so a brief created
     at runtime was invisible everywhere and a brief decision never propagated. */
  const storedBriefs = useCollection<Brief>("briefs", getSeedDB().briefs).records;
  /* CRE-014: Briefs & testing is the one brief store; a brief made there reaches its campaign. */
  const creativeBriefs = useCollection<CreativeBrief>(BRIEF_COLLECTIONS.briefs, getCreativeSeed().briefs).records;
  const briefs = briefsOnce(storedBriefs, creativeBriefs);
  /* IDEA-005: a capture writes its audit event, so the idea names who captured it. */
  const auditRecords = useCollection<AuditRecord>("auditRecords", getSeedDB().auditRecords).records;
  const ideas = useCollection<Idea>("ideas", getSeedDB().ideas).records;
  const approvals = useCollection<Approval>("approvals", getSeedDB().approvals).records;
  const communications = useCollection<Communication>(
    "communications",
    getSeedDB().communications,
  ).records;
  const channelExecutions = useCollection<ChannelExecution>(
    "channelExecutions",
    getSeedDB().channelExecutions,
  ).records;
  const contentVersions = useCollection<ContentVersion>(
    "contentVersions",
    getSeedDB().contentVersions,
  ).records;
  const contents = useCollection<Content>("contents", getSeedDB().contents).records;
  const assets = useCollection<Asset>("assets", getSeedDB().assets).records;
  const journeys = useCollection<Journey>("journeys", getSeedDB().journeys).records;
  const workflows = useCollection<Workflow>("workflows", getSeedDB().workflows).records;
  const workflowStages = useCollection<WorkflowStage>(
    "workflowStages",
    getSeedDB().workflowStages,
  ).records;
  const crisisIncidents = useCollection<CrisisIncident>(
    "crisisIncidents",
    getSeedDB().crisisIncidents,
  ).records;
  const customerPersonas = useCollection<CustomerPersona>(
    "customerPersonas",
    getSeedDB().customerPersonas,
  ).records;
  const suppressionEntries = useCollection<SuppressionEntry>(
    "suppressionEntries",
    getSeedDB().suppressionEntries,
  ).records;
  const notifications = useCollection<Notification>(
    "notifications",
    getSeedDB().notifications,
  ).records;
  const aiReviews = useCollection<AIReview>("aiReviews", getSeedDB().aiReviews).records;
  const budgets = useCollection<Budget>("budgets", getSeedDB().budgets).records;
  const legalClauses = useCollection<LegalClause>(
    "legalClauses",
    getSeedDB().legalClauses,
  ).records;
  const glossaryTerms = useCollection<GlossaryTerm>(
    "glossaryTerms",
    getSeedDB().glossaryTerms,
  ).records;

  /* EXEC-011: a task move writes its activity's status, so the campaign page and the
     Calendar read the same live row. */
  const campaignActivities = useCollection<CampaignActivity>("campaignActivities", getSeedDB().campaignActivities).records;
  /* EVT-001: New event and Edit event write this collection, so the Calendar and the event pages read one live row. */
  const events = useCollection<Event>("events", getSeedDB().events).records;

  return wholeOnce(
    brands,
    campaigns,
    briefs,
    ideas,
    approvals,
    communications,
    channelExecutions,
    contentVersions,
    contents,
    assets,
    journeys,
    workflows,
    workflowStages,
    crisisIncidents,
    customerPersonas,
    suppressionEntries,
    notifications,
    aiReviews,
    budgets,
    legalClauses,
    glossaryTerms,
    campaignActivities,
    auditRecords,
    events,
  );
}

/**
 * `useLiveDB()` with ad-hoc collection overrides layered on top — useful for
 * previews and what-if views that shouldn't touch the store.
 */
export function useLiveDBWith(overrides?: Partial<SeedDB>): SeedDB {
  const db = useLiveDB();
  return useMemo(
    () => (overrides ? { ...db, ...overrides } : db),
    [db, overrides],
  );
}

/** PLAN-008. A reader's store scope: the stores they are limited to (null for anyone not store scoped) and their names. */
export interface StoreScope {
  storeIds: readonly string[] | null;
  storeNames: string[];
}

/** PLAN-008. Who is store scoped follows the signed-in person's role, title and held regions. */
export function useStoreScope(): StoreScope {
  const { role, userId } = useRole();
  const view = useAccessView();
  const pack = activeDemoPackId();
  return useMemo(() => {
    const person = routablePeople(pack).find((s) => s.id === userId && s.role === role);
    const storeIds = storeIdsOf(person, view.regionIds, pack);
    return { storeIds, storeNames: storeIds ? storeNamesOf(storeIds, pack) : [] };
  }, [pack, role, userId, view.regionIds]);
}

/** PLAN-008. The live view narrowed to the reader's stores, for the pages that work stores. */
export function useStoreScopedDB(db: SeedDB): SeedDB {
  const { storeIds } = useStoreScope();
  return useMemo(() => storeScopeDB(db, storeIds), [db, storeIds]);
}
