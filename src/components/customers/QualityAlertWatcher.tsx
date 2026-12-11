/**
 * Three standing duties of the module, kept out of the tabs so they run whichever
 * tab is open: FR-2.2.06, a breach opens one incident and alerts the data owner
 * once; FR-X1.03, every sync run has a row in the enforcement log; and FR-X1.04,
 * an erased person's merge snapshot is wiped.
 *
 * Both are idempotent against the stored rows, which makes them once across
 * renders and reloads. The ref covers the one gap that leaves: a second run
 * before the first write has landed in state.
 *
 * It reads the whole graph, never the active scope, so a scope cannot hide a
 * breach. Mount it in one place only.
 */

import { useEffect, useRef } from "react";

import {
  DATA_COLLECTIONS, getCustomerDataSeed,
  type BrandRelationship, type Connector, type EnforcementLogEntry, type Individual,
} from "@/data/enterprise/customerData";
import {
  CUSTOMER_COLLECTIONS, cdpSources, qualityAlertRecipients, enforcementEntriesDue, erasedMergePatches, getCustomersSeed,
  qualityAlertsDue, qualityReadings, reconcileIncidents,
  type CdpAudience, type IdentityRule, type MergeRecord, type QualityIncident, type QualityRun, type SyncRun,
} from "@/data/enterprise/customers";
import { routablePeople } from "@/data/enterprise/access";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { activeDemoPackId } from "@/lib/demoPack";
import { useCollection, runAsSystem } from "@/store/DataStore";
import { ENFORCEMENT_SEED } from "./useCustomersEnv";

export function QualityAlertWatcher() {
  const pack = activeDemoPackId();
  const base = getCustomerDataSeed();
  const seed = getCustomersSeed();
  const individuals = useCollection<Individual>(DATA_COLLECTIONS.individuals, base.individuals);
  const relationships = useCollection<BrandRelationship>(DATA_COLLECTIONS.relationships, base.relationships);
  const connectors = useCollection<Connector>(DATA_COLLECTIONS.connectors, base.connectors);
  const enforcement = useCollection<EnforcementLogEntry>(DATA_COLLECTIONS.enforcementLog, ENFORCEMENT_SEED);
  const rules = useCollection<IdentityRule>(CUSTOMER_COLLECTIONS.rules, seed.rules);
  const merges = useCollection<MergeRecord>(CUSTOMER_COLLECTIONS.merges, seed.merges);
  const audiences = useCollection<CdpAudience>(CUSTOMER_COLLECTIONS.audiences, seed.audiences);
  const syncRuns = useCollection<SyncRun>(CUSTOMER_COLLECTIONS.syncRuns, seed.syncRuns);
  const qualityRuns = useCollection<QualityRun>(CUSTOMER_COLLECTIONS.qualityRuns, seed.qualityRuns);
  const incidents = useCollection<QualityIncident>(CUSTOMER_COLLECTIONS.qualityIncidents, seed.qualityIncidents);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const done = useRef(new Set<string>());

  const once = (id: string, write: () => void) => {
    if (done.current.has(id)) return;
    done.current.add(id);
    write();
  };

  useEffect(() => runAsSystem(() => {
    const readings = qualityReadings({
      individuals: individuals.records,
      relationships: relationships.records,
      rules: rules.records,
      merges: merges.records,
      sources: cdpSources(connectors.records),
      pack,
    });
    const { opened, closed } = reconcileIncidents(readings, incidents.records);
    for (const incident of opened) once(incident.id, () => incidents.createIn(incident));
    for (const { id, patch } of closed) once(`${id}:closed`, () => incidents.updateIn(id, patch));

    const recipients = qualityAlertRecipients(routablePeople(pack));
    for (const alert of qualityAlertsDue(incidents.records, recipients, notifications.records)) {
      once(alert.id, () => notifications.createIn(alert));
    }
    for (const entry of enforcementEntriesDue(syncRuns.records, enforcement.records, audiences.records, connectors.records)) {
      once(entry.id, () => enforcement.createIn(entry));
    }
    for (const { id, patch } of erasedMergePatches(merges.records, individuals.records)) {
      once(`${id}:erased:${patch.before.survivor.anonymised}:${patch.before.merged.anonymised}`, () => merges.updateIn(id, patch));
    }
    /* `qualityRuns` is a dependency so a refresh re-checks, which is the point of
       the acceptance check: it must add nothing while the breach stands. */
  }), [individuals, relationships, rules, merges, connectors, incidents, notifications, syncRuns, enforcement, audiences, qualityRuns, pack]);

  return null;
}
