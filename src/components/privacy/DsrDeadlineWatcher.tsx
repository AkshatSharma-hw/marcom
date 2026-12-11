/**
 * FR-X1.04. An overdue request notifies the DPO once. `dsrAlertsDue` is idempotent
 * against the stored rows, which makes this once across renders and reloads; the
 * ref covers a second run before the first write has landed in state.
 *
 * It reads every request, not the scoped ones: a filter on the page must not stop
 * an alert. It sits on the page because the simulated clock lives there.
 */

import { useEffect, useRef } from "react";

import {
  DPO_ROLE, PRIVACY_COLLECTIONS, dsrAlertsDue, getPrivacySeed, type DataSubjectRequest,
} from "@/data/enterprise/privacy";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { useCollection, runAsSystem } from "@/store/DataStore";

export function DsrDeadlineWatcher({ nowMs }: { nowMs: number }) {
  const requests = useCollection<DataSubjectRequest>(PRIVACY_COLLECTIONS.requests, getPrivacySeed().requests);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const raised = useRef(new Set<string>());

  useEffect(() => runAsSystem(() => {
    const dpo = getSeedDB().stakeholders.find((s) => s.role === DPO_ROLE)?.id;
    for (const alert of dsrAlertsDue(requests.records, notifications.records, nowMs, dpo)) {
      if (raised.current.has(alert.id)) continue;
      raised.current.add(alert.id);
      notifications.createIn(alert);
    }
  }), [requests.records, notifications, nowMs]);

  return null;
}
