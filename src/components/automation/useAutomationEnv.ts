/** The module's shared reads and rights, built once and handed to each tab. */

import { CUSTOMER_COLLECTIONS, getCustomersSeed, graphConsent, type MergeRecord } from "@/data/enterprise/customers";
import { useMemo } from "react";

import { businessModelOf, getEnterpriseDB, showsAccounts, showsHouseholds } from "@/data/enterprise";
import { getAccountsSeed } from "@/data/enterprise/accounts";
import {
  AUTOMATION_COLLECTIONS, SALES_MANAGER_ROLE, SALES_OWNER_ROLE, automationTiles, brandBusinessUnits, brandInScope,
  canChangeStage, canConfigureRouting, canEditTriggers, canLogResponse, canSetSla, crmConnector, funnelModelOf, getAutomationSeed,
  inFunnel, leadInScope, personInScope, previewTrigger, ruleInScope, runsConsumerLifecycle, simulatedNowMs, slaRows,
  type AutomationScope, type Lead, type RoutingRule, type SimulatedClock, type SlaPolicy, type StageChange,
  type Trigger, type TriggerContext, type TriggerRun,
} from "@/data/enterprise/automation";
import {
  DATA_COLLECTIONS, getCustomerDataSeed,
  type BrandRelationship, type ConsentNotice, type ConsentRecord, type Connector, type EnforcementLogEntry,
  type Household, type Individual,
} from "@/data/enterprise/customerData";
import { scopeText } from "@/data/enterprise/programs";
import { getCommerceSeed } from "@/data/enterprise/commerce";
import { consumerStageOf, consumerTiles, ordersByPerson } from "@/data/enterprise/consumerLifecycle";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { useConfigHold } from "@/components/approvals/useConfigHold";
import { CONFIG_CHANGE_COLLECTION, holdsForVp, type ConfigChange } from "@/data/enterprise/orgApproval";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import { activeDemoPackId } from "@/lib/demoPack";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { useCollection } from "@/store/DataStore";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

/* The privacy module merges its seeded history for display, so the store only
   ever holds live rows. Every writer has to pass this same empty seed. */
const NO_LIVE_ENTRIES: EnforcementLogEntry[] = [];
const NO_CHANGES: ConfigChange[] = [];

export function useAutomationEnv() {
  const seed = getAutomationSeed();
  const customer = getCustomerDataSeed();
  const { accounts } = getAccountsSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope = useMemo<AutomationScope>(
    () => ({ brandId, businessUnitId, regionId }),
    [brandId, businessUnitId, regionId],
  );

  const triggers = useConfigHold(useHeldCollection<Trigger>(AUTOMATION_COLLECTIONS.triggers, seed.triggers), AUTOMATION_COLLECTIONS.triggers, "Automation");
  const runs = useHeldCollection<TriggerRun>(AUTOMATION_COLLECTIONS.runs, seed.runs);
  const rules = useConfigHold(useHeldCollection<RoutingRule>(AUTOMATION_COLLECTIONS.rules, seed.rules), AUTOMATION_COLLECTIONS.rules, "Automation");
  const leads = useHeldCollection<Lead>(AUTOMATION_COLLECTIONS.leads, seed.leads);
  const slaPolicies = useConfigHold(useHeldCollection<SlaPolicy>(AUTOMATION_COLLECTIONS.slaPolicies, seed.slaPolicies), AUTOMATION_COLLECTIONS.slaPolicies, "Automation");
  const stageLog = useHeldCollection<StageChange>(AUTOMATION_COLLECTIONS.stageLog, seed.stageLog);
  const clock = useHeldCollection<SimulatedClock>(AUTOMATION_COLLECTIONS.clock, seed.clock);

  const individuals = useHeldCollection<Individual>(DATA_COLLECTIONS.individuals, customer.individuals);
  const households = useHeldCollection<Household>(DATA_COLLECTIONS.households, customer.households);
  const relationships = useHeldCollection<BrandRelationship>(DATA_COLLECTIONS.relationships, customer.relationships);
  const consent = useHeldCollection<ConsentRecord>(DATA_COLLECTIONS.consent, customer.consent);
  const notices = useHeldCollection<ConsentNotice>(DATA_COLLECTIONS.notices, customer.notices);
  const connectors = useHeldCollection<Connector>(DATA_COLLECTIONS.connectors, customer.connectors);
  const enforcement = useHeldCollection<EnforcementLogEntry>(DATA_COLLECTIONS.enforcementLog, NO_LIVE_ENTRIES);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  /* AUTO-004: held changes, so the raiser sees their own and a row shows what waits on it. */
  const configChanges = useCollection<ConfigChange>(CONFIG_CHANGE_COLLECTION, NO_CHANGES);

  const nowMs = simulatedNowMs(clock.records);
  const nowIso = new Date(nowMs).toISOString();

  const units = useMemo(() => brandBusinessUnits(db.campaigns, accounts), [db.campaigns, accounts]);
  /* Read through the identity graph, so a withdrawal left on a merged-away
     profile still stops its survivor. M2.2's sync gate reads the same view. */
  const merges = useHeldCollection<MergeRecord>(CUSTOMER_COLLECTIONS.merges, getCustomersSeed().merges);
  const context = useMemo<TriggerContext>(
    () => ({
      individuals: individuals.records,
      relationships: relationships.records,
      consent: graphConsent(consent.records, merges.records),
      notices: notices.records,
      leads: leads.records,
      pack: activeDemoPackId(),
    }),
    [individuals.records, relationships.records, consent.records, notices.records, leads.records, merges.records],
  );

  const liveLeads = useMemo(() => {
    const erased = new Set(individuals.records.filter((p) => p.anonymised).map((p) => p.id));
    return leads.records.filter((l) => !erased.has(l.individualId));
  }, [leads.records, individuals.records]);

  /* Unscoped on purpose: a breach alerts whatever scope the page is showing. */
  const allSlaRows = useMemo(
    () => slaRows(liveLeads, individuals.records, slaPolicies.records, nowMs),
    [liveLeads, individuals.records, slaPolicies.records, nowMs],
  );

  const scopedBrands = db.brands.filter((b) => brandInScope(b.id, scope, units));
  const scopedTriggers = triggers.records.filter((t) => brandInScope(t.brandId, scope, units));
  const scopedLeads = liveLeads.filter((l) => leadInScope(l, scope));
  const previews = useMemo(
    () => new Map(triggers.records.map((t) => [t.id, previewTrigger(t, context, regionId)])),
    [triggers.records, context, regionId],
  );

  const modelOf = (id: string) => businessModelOf(id, edb);
  /* AUTO-002: the funnel's own model, so a retailer's buyers never become leads. */
  const funnelModel = (id: string) => funnelModelOf(id, edb);
  const scopedSlaRows = allSlaRows.filter((r) => leadInScope(r.lead, scope));
  const showsLeads = scopedBrands.some((b) => showsAccounts(funnelModel(b.id)));
  const scopedPeople = individuals.records.filter(
    (p) => inFunnel(p.id, relationships.records, edb) && personInScope(p, relationships.records, scope, units),
  );
  /* AUTO-001: a company that sells through retailers runs a consumer lifecycle, read from orders. */
  const consumerLifecycle = runsConsumerLifecycle(edb);
  const orders = useMemo(
    () => ordersByPerson(getCommerceSeed().purchases.filter((p) => brandInScope(p.brandId, scope, units))),
    [scope, units],
  );

  return {
    seed, edb, db, role, scope, accounts, units, context, nowMs, nowIso,
    triggers, runs, rules, leads, slaPolicies, stageLog, clock,
    individuals, relationships, consent, notices, connectors, enforcement, notifications, configChanges,
    allSlaRows, scopedBrands, scopedTriggers, scopedLeads, scopedSlaRows, previews, showsLeads,
    showsConsumers: scopedBrands.some((b) => showsHouseholds(modelOf(b.id))),
    scopedRules: rules.records.filter((r) => ruleInScope(r, scope, units, leads.records)),
    scopedRuns: runs.records.filter((r) => brandInScope(r.brandId, scope, units)),
    scopedPeople,
    consumerLifecycle,
    consumerStage: (p: Individual) => consumerStageOf(p, orders.get(p.id) ?? []),
    scopeLabel: scopeText(scope, db),
    tiles: [
      ...automationTiles({
        previews: scopedTriggers.filter((t) => t.status === "Active").flatMap((t) => previews.get(t.id) ?? []),
        leads: scopedLeads,
        rows: scopedSlaRows,
        nowMs,
        showsLeads: showsLeads && !consumerLifecycle,
      }),
      ...(consumerLifecycle ? consumerTiles(scopedPeople, orders) : []),
    ],
    salesOwner: db.stakeholders.find((s) => s.role === SALES_OWNER_ROLE),
    salesManager: db.stakeholders.find((s) => s.role === SALES_MANAGER_ROLE),
    crm: crmConnector(connectors.records),
    actorId: signedInPersonIn(db.stakeholders, role, userId)?.id ?? "",
    canEditTriggers: canEditTriggers(role),
    canConfigureRouting: canConfigureRouting(role),
    canSetSla: canSetSla(role),
    canLogResponse: canLogResponse(role),
    canChangeStage: canChangeStage(role),
    /* AUTO-004, XC-020: this role's trigger, routing and SLA changes wait for a VP, so a save says only that. */
    held: holdsForVp(role, "Automation"),
    modelOf,
    funnelModelOf: funnelModel,
    personName: (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? "Unassigned",
    brandName: (id: string) => brandLabel(db.brands, id),
    personaName: (id: string) => db.customerPersonas.find((p) => p.id === id)?.name ?? "No persona",
    accountName: (id: string) => accounts.find((a) => a.id === id)?.name ?? id,
    productName: (id: string) => edb.products.find((p) => p.id === id)?.name ?? "All products",
    ruleName: (id: string) => (id ? rules.records.find((r) => r.id === id)?.name ?? "Deleted rule" : "No rule"),
    regionName: (id: string) => db.regions.find((r) => r.id === id)?.name ?? id,
    householdName: (id?: string) => households.records.find((h) => h.id === id)?.name ?? "",
    connector: (id: string) => connectors.records.find((c) => c.id === id),
    person: (id: string) => individuals.records.find((p) => p.id === id),
    leadOf: (individualId: string) => leads.records.find((l) => l.individualId === individualId),
  };
}

export type AutomationEnv = ReturnType<typeof useAutomationEnv>;
