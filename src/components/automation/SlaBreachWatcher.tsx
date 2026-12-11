/**
 * FR-7.2.03. A breached MQL notifies its sales owner and manager once each, stamped at the
 * breach time. XC-001: it also runs beside the SLA clock control on Administration, so the
 * notice is written when the clock moves, not when someone next opens Lifecycle automation.
 *
 * `slaAlertsDue` is idempotent against the stored rows, which makes this once
 * across renders and reloads. The ref covers the one gap that leaves: a second
 * run before the first write has landed in state.
 */

import { useEffect, useRef } from "react";

import { slaAlertsDue } from "@/data/enterprise/automation";
import type { AutomationEnv } from "./useAutomationEnv";
import { runAsSystem } from "@/store/DataStore";

export function SlaBreachWatcher({ env }: { env: AutomationEnv }) {
  const { allSlaRows, notifications } = env;
  const managerId = env.salesManager?.id ?? "";
  const raised = useRef(new Set<string>());

  /* AUTO-001, XC-001: a consumer lifecycle has no sales SLA, so no breach notice is raised. */
  const consumer = env.consumerLifecycle;
  useEffect(() => runAsSystem(() => {
    if (consumer) return;
    for (const alert of slaAlertsDue(allSlaRows, notifications.records, managerId)) {
      if (raised.current.has(alert.id)) continue;
      raised.current.add(alert.id);
      notifications.createIn(alert);
    }
  }), [allSlaRows, notifications, managerId, consumer]);

  return null;
}
