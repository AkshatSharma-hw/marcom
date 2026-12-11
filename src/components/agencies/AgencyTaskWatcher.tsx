/**
 * FR-X5.02 and FR-X5.05. A low score and a date inside 90 days each raise one task
 * for the agency manager, and one bell alert. Both steps are idempotent against the
 * stored rows; the ref covers a second run before the first write has landed.
 *
 * It reads every agency, never the active scope or role, so a filter cannot hide one.
 */

import { useEffect, useRef } from "react";

import {
  AGENCY_COLLECTIONS, agencyAlertsDue, agencyTasksDue, getAgenciesSeed,
  type AgencyManagerTask, type AgencyRecord, type AgencyScorecard,
} from "@/data/enterprise/agencies";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { useCollection, runAsSystem } from "@/store/DataStore";

export function AgencyTaskWatcher() {
  const seed = getAgenciesSeed();
  const records = useCollection<AgencyRecord>(AGENCY_COLLECTIONS.records, seed.records);
  const cards = useCollection<AgencyScorecard>(AGENCY_COLLECTIONS.scorecards, seed.scorecards);
  const tasks = useCollection<AgencyManagerTask>(AGENCY_COLLECTIONS.tasks, seed.tasks);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const raised = useRef(new Set<string>());

  useEffect(() => runAsSystem(() => {
    const once = (id: string, write: () => void) => {
      if (raised.current.has(id)) return;
      raised.current.add(id);
      write();
    };
    for (const task of agencyTasksDue(records.records, cards.records, tasks.records)) once(task.id, () => tasks.createIn(task));
    for (const alert of agencyAlertsDue(tasks.records, notifications.records)) once(alert.id, () => notifications.createIn(alert));
  }), [records.records, cards.records, tasks, notifications]);

  return null;
}
