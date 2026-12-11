/**
 * FR-7.1.04. A change in a campaign's health is logged, and a change to late
 * alerts the owner, the brand's team (EXEC-007) and the Chief Executive once. Both steps are idempotent against the stored
 * rows; the ref covers a second run before the first write has landed.
 *
 * It reads the whole graph, never the active scope or the role's reach, so a scope
 * cannot hide a late campaign. It runs from the app shell, so a campaign going late
 * alerts its owner whichever page is open.
 */

import { useEffect, useRef } from "react";

import {
  EXECUTION_COLLECTIONS, campaignHealthOf, getExecutionSeed, healthChangesDue, lateAlertTeam, lateAlertsDue, pmoRecipients, recordOf,
  type ExecutionRecord, type ExecutionTask, type HealthLogEntry,
} from "@/data/enterprise/execution";
import { ACCESS_COLLECTIONS, heldScope, routablePeople, seedGrants, type AccessGrant } from "@/data/enterprise/access";
import { getPlanningSeed, type PlanLine } from "@/data/enterprise/planning";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { useWholeLiveDB } from "@/data/useLiveDB";
import { useCollection, runAsSystem } from "@/store/DataStore";

export function CampaignLateWatcher() {
  const seed = getExecutionSeed();
  const db = useWholeLiveDB();
  const records = useCollection<ExecutionRecord>(EXECUTION_COLLECTIONS.records, seed.records);
  const log = useCollection<HealthLogEntry>(EXECUTION_COLLECTIONS.healthLog, seed.healthLog);
  const lines = useCollection<PlanLine>("planning.planLines", getPlanningSeed().planLines);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const tasks = useCollection<ExecutionTask>(EXECUTION_COLLECTIONS.tasks, seed.tasks);
  const grants = useCollection<AccessGrant>(ACCESS_COLLECTIONS.grants, seedGrants()).records;
  const raised = useRef(new Set<string>());

  useEffect(() => runAsSystem(() => {
    const once = (id: string, write: () => void) => {
      if (raised.current.has(id)) return;
      raised.current.add(id);
      write();
    };
    const rows = db.campaigns.map((c) => campaignHealthOf(c, recordOf(c.id, records.records), lines.records, undefined, tasks.records));
    for (const entry of healthChangesDue(rows, log.records)) once(entry.id, () => log.createIn(entry));
    /* EXEC-007: the brand's own people are overlay people, so read everyone who can be routed to. */
    const people = routablePeople();
    const teamOf = (campaignId: string) => {
      const campaign = db.campaigns.find((c) => c.id === campaignId);
      return campaign ? lateAlertTeam(campaign, people, (id) => heldScope(id, grants).regionIds) : [];
    };
    for (const alert of lateAlertsDue(log.records, db.campaigns, pmoRecipients(db.stakeholders), notifications.records, teamOf)) {
      once(alert.id, () => notifications.createIn(alert));
    }
  }), [db.campaigns, db.stakeholders, records.records, lines.records, tasks.records, grants, log, notifications]);

  return null;
}
