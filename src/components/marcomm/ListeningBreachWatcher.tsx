/**
 * FR-3.4.05. A missed response target notifies the escalation owner whether or
 * not anyone has the Social listening page open, so this sits in the app shell.
 *
 * `breachNoticesDue` is idempotent against the stored rows, which makes this
 * once across renders and reloads. The ref covers the one gap that leaves: a
 * second run before the first write has landed in state.
 */

import { useEffect, useRef } from "react";

import {
  breachNoticesDue,
  getListeningSeed,
  type Escalation,
} from "@/data/enterprise/listening";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { useCollection } from "@/store/DataStore";

export function ListeningBreachWatcher() {
  const escalations = useCollection<Escalation>("listening.escalations", getListeningSeed().escalations);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const noticed = useRef(new Set<string>());

  useEffect(() => {
    for (const notice of breachNoticesDue(escalations.records, notifications.records)) {
      if (noticed.current.has(notice.id)) continue;
      noticed.current.add(notice.id);
      notifications.createIn(notice);
    }
  }, [escalations.records, notifications]);

  return null;
}
