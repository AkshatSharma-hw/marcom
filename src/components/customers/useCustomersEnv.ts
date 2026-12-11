/** The module's shared reads, rights and writes, built once and handed to each tab. */

import { useMemo } from "react";

import { getEnterpriseDB } from "@/data/enterprise";
import { getAccountsSeed } from "@/data/enterprise/accounts";
import { BRAND_COLLECTIONS, getBrandMarketSeed, type Claim } from "@/data/enterprise/brandMarket";
import {
  CASE_SEED, NOTE_SEED, canActForConsumerCare, planCareCase, refuse, planCareNote, planContactCorrection, planOptOut,
  type CareCase, type CareCaseDraft, type CareNote, type CarePlan, type CareTarget, type ContactDraft,
} from "@/data/enterprise/customerCare";
import type { ConsentChannel } from "@/data/enterprise/customerData";
import { OUT_OF_SCOPE_WRITE } from "@/data/enterprise/accessView";
import {
  DATA_COLLECTIONS, canSeePii, getCustomerDataSeed,
  type BrandRelationship, type ConsentNotice, type ConsentRecord, type Connector,
  type EnforcementLogEntry, type Household, type Individual,
} from "@/data/enterprise/customerData";
import {
  CUSTOMER_COLLECTIONS, DEFAULT_MIN_AUDIENCE_SIZE, SETTINGS_ID,
  audienceFromDraft, brandIdsInScope, canEditCustomerRecord, canManageAudiences, canManageIdentity, cdpDestinations, cdpSources,
  connectorInScope, enforcementEntry, getCustomersSeed, graphConsent, nextAudienceId, nextSyncId,
  peopleInScope, planActivation, planUnmerge, qualityReadings, qualityRunFrom, runSync,
  type AudienceContext, type AudienceDraft, type CdpAudience, type CdpSettings, type GraphState,
  type IdentityRule, type MergeRecord, type ProposedMerge, type QualityIncident, type QualityRun,
  type SyncRequest, type SyncRun,
} from "@/data/enterprise/customers";
import { personName } from "@/data/enterprise/privacy";
import { scopeText } from "@/data/enterprise/programs";
import { getSeedDB } from "@/data/seed";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import { useConfigHold } from "@/components/approvals/useConfigHold";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import type { Notification } from "@/data/types";
import { activeDemoPackId } from "@/lib/demoPack";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { useCollection } from "@/store/DataStore";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

/** The shared layer seeds no log, and this reference has to stay stable. */
export const ENFORCEMENT_SEED: EnforcementLogEntry[] = [];

export function useCustomersEnv() {
  const pack = activeDemoPackId();
  const base = getCustomerDataSeed();
  const seed = getCustomersSeed();
  const accountData = getAccountsSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope = useMemo(() => ({ brandId, businessUnitId, regionId }), [brandId, businessUnitId, regionId]);

  const individuals = useHeldCollection<Individual>(DATA_COLLECTIONS.individuals, base.individuals);
  const households = useHeldCollection<Household>(DATA_COLLECTIONS.households, base.households);
  const relationships = useHeldCollection<BrandRelationship>(DATA_COLLECTIONS.relationships, base.relationships);
  const consent = useHeldCollection<ConsentRecord>(DATA_COLLECTIONS.consent, base.consent);
  const notices = useHeldCollection<ConsentNotice>(DATA_COLLECTIONS.notices, base.notices);
  const connectors = useHeldCollection<Connector>(DATA_COLLECTIONS.connectors, base.connectors);
  const enforcement = useHeldCollection<EnforcementLogEntry>(DATA_COLLECTIONS.enforcementLog, ENFORCEMENT_SEED);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);

  const rules = useConfigHold(useHeldCollection<IdentityRule>(CUSTOMER_COLLECTIONS.rules, seed.rules), CUSTOMER_COLLECTIONS.rules, "Customer data");
  const merges = useHeldCollection<MergeRecord>(CUSTOMER_COLLECTIONS.merges, seed.merges);
  const audiences = useHeldCollection<CdpAudience>(CUSTOMER_COLLECTIONS.audiences, seed.audiences);
  const syncRuns = useHeldCollection<SyncRun>(CUSTOMER_COLLECTIONS.syncRuns, seed.syncRuns);
  const settings = useConfigHold(useHeldCollection<CdpSettings>(CUSTOMER_COLLECTIONS.settings, seed.settings), CUSTOMER_COLLECTIONS.settings, "Customer data");
  const qualityRuns = useHeldCollection<QualityRun>(CUSTOMER_COLLECTIONS.qualityRuns, seed.qualityRuns);
  const incidents = useHeldCollection<QualityIncident>(CUSTOMER_COLLECTIONS.qualityIncidents, seed.qualityIncidents);
  const cases = useHeldCollection<CareCase>(CUSTOMER_COLLECTIONS.cases, CASE_SEED);
  const notes = useHeldCollection<CareNote>(CUSTOMER_COLLECTIONS.notes, NOTE_SEED);
  const claims = useHeldCollection<Claim>(BRAND_COLLECTIONS.claims, getBrandMarketSeed().claims);

  const brandIds = brandIdsInScope(scope, db);
  const scoped = peopleInScope(individuals.records, relationships.records, scope, db);
  const graphView = useMemo(() => graphConsent(consent.records, merges.records), [consent.records, merges.records]);
  /* Audiences read the whole graph: a count must not change with the viewer's scope. */
  const ctx = useMemo<AudienceContext>(
    () => ({
      pack,
      individuals: individuals.records,
      relationships: relationships.records,
      consent: graphView,
      notices: notices.records,
      accounts: accountData.accounts,
      contacts: accountData.contacts,
    }),
    [pack, individuals.records, relationships.records, graphView, notices.records, accountData],
  );

  const me = signedInPersonIn(db.stakeholders, role, userId);
  const inBrandScope = (c: Connector) => connectorInScope(c, brandIds);

  return {
    pack, seed, edb, db, role, scope, me,
    actorId: me?.id ?? db.stakeholders[0].id,
    individuals, households, relationships, consent, notices, connectors, enforcement, notifications,
    rules, merges, audiences, syncRuns, settings, qualityRuns, incidents, cases, notes, claims,
    accounts: accountData.accounts,
    contacts: accountData.contacts,
    brandIds, scoped, graphView, ctx,
    scopeLabel: scopeText(scope, db),
    scopedSources: cdpSources(connectors.records).filter(inBrandScope),
    destinations: cdpDestinations(connectors.records).filter(inBrandScope),
    scopedAudiences: audiences.records.filter((a) => brandIds.includes(a.brandId)),
    minimum: settings.records.find((s) => s.id === SETTINGS_ID)?.minAudienceSize ?? DEFAULT_MIN_AUDIENCE_SIZE,
    showPii: canSeePii(role),
    isAdmin: canManageIdentity(role),
    isOps: canManageAudiences(role),
    canEditRecord: canEditCustomerRecord(role),
    canCare: canActForConsumerCare(role),
    personName: (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? id,
    brandName: (id: string) => brandLabel(db.brands, id),
    regionName: (id: string) => db.regions.find((r) => r.id === id)?.name ?? id,
    personaName: (id: string) => db.customerPersonas.find((p) => p.id === id)?.name ?? id,
    profileName: (id: string) => {
      const person = individuals.records.find((p) => p.id === id);
      return person ? personName(person) : id;
    },
  };
}

export type CustomersEnv = ReturnType<typeof useCustomersEnv>;

/** Every write the page makes. The rules are in the data module; this only commits them. */
export function customerActions(env: CustomersEnv) {
  const state = (): GraphState => ({ individuals: env.individuals.records, relationships: env.relationships.records });

  const logAndStore = (run: SyncRun, audience: CdpAudience, destination: Connector) => {
    env.syncRuns.createIn(run);
    env.enforcement.createIn(enforcementEntry(run, audience, destination));
  };

  /* The store refuses a write outside the viewer's scope and says why; an empty id is that refusal. */
  const stored = (id: string): CarePlan<string> => (id ? { ok: true, value: id } : refuse(OUT_OF_SCOPE_WRITE));

  return {
    /** CUST-001. A withdrawal for one brand and channel, filed with the shared consent records. */
    recordOptOut(target: CareTarget, brandId: string, channel: ConsentChannel): CarePlan<string> {
      const plan = planOptOut(env.role, target, brandId, channel, env.graphView, env.notices.records);
      return plan.ok ? stored(env.consent.createIn(plan.value, "CNS-")) : refuse(plan.refusal);
    },

    addNote(target: CareTarget, text: string): CarePlan<string> {
      const plan = planCareNote(env.role, target, text, env.actorId);
      return plan.ok ? stored(env.notes.createIn(plan.value, "NOTE-")) : refuse(plan.refusal);
    },

    openCase(target: CareTarget, draft: CareCaseDraft): CarePlan<string> {
      const plan = planCareCase(env.role, target, draft, env.edb.products, env.claims.records, env.actorId);
      return plan.ok ? stored(env.cases.createIn(plan.value, "CASE-")) : refuse(plan.refusal);
    },

    correctContact(target: CareTarget, current: Individual, draft: ContactDraft): CarePlan<string> {
      const plan = planContactCorrection(env.role, target, current, draft);
      if (!plan.ok) return refuse(plan.refusal);
      env.individuals.updateIn(current.id, plan.value);
      return { ok: true, value: current.id };
    },

    /** Saves the rule order, then applies what the preview showed. Returns the merges made. */
    activateRules(draft: readonly IdentityRule[], proposals: readonly ProposedMerge[]): number {
      for (const { id, enabled, priority } of draft) env.rules.updateIn(id, { enabled, priority });
      const plans = planActivation(proposals, state(), env.merges.records, env.actorId);
      for (const plan of plans) {
        env.merges.createIn(plan.record);
        env.individuals.updateIn(plan.record.survivorId, plan.survivorPatch);
        env.individuals.removeFrom(plan.record.mergedId);
        for (const { id, patch } of plan.moved) env.relationships.updateIn(id, patch);
        for (const id of plan.collapsed) env.relationships.removeFrom(id);
      }
      env.settings.updateIn(SETTINGS_ID, { rulesActivatedAt: DEMO_NOW_ISO });
      return plans.length;
    },

    reverseMerge(merge: MergeRecord) {
      const plan = planUnmerge(merge, state(), env.actorId);
      env.individuals.createIn(plan.restore);
      env.individuals.updateIn(merge.survivorId, plan.survivorPatch);
      for (const { id, patch } of plan.moved) env.relationships.updateIn(id, patch);
      for (const row of plan.recreated) env.relationships.createIn(row);
      env.merges.updateIn(merge.id, plan.recordPatch);
    },

    saveAudience(draft: AudienceDraft): string {
      const previous = env.audiences.records.find((a) => a.id === draft.id);
      if (previous) {
        env.audiences.updateIn(previous.id, audienceFromDraft(draft, previous.id, previous));
        return previous.id;
      }
      return env.audiences.createIn(audienceFromDraft(draft, nextAudienceId(env.audiences.records)));
    },

    /** One run, written to the run history and to the consent enforcement log together. */
    sync(audience: CdpAudience, destination: Connector, retry?: Pick<SyncRequest, "attempt" | "retryOf"> | null): SyncRun {
      const run = runSync({ id: nextSyncId(env.syncRuns.records), audience, destination, ctx: env.ctx, ...retry });
      logAndStore(run, audience, destination);
      return run;
    },

    /** A simulated refresh, on the whole graph so the active scope cannot hide a breach. */
    refreshQuality() {
      const readings = qualityReadings({
        individuals: env.individuals.records,
        relationships: env.relationships.records,
        rules: env.rules.records,
        merges: env.merges.records,
        sources: cdpSources(env.connectors.records),
        pack: env.pack,
      });
      env.qualityRuns.createIn(qualityRunFrom(readings, env.qualityRuns.records));
    },
  };
}
