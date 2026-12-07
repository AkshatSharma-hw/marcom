/**
 * FR-7.2.03. A breached MQL notifies its sales owner and manager once each.
 *
 * `slaAlertsDue` is idempotent against the stored rows, which makes this once
 * across renders and reloads. The ref covers the one gap that leaves: a second
 * run before the first write has landed in state.
 */

import { useEffect, useRef } from "react";

import { slaAlertsDue } from "@/data/enterprise/automation";
import type { AutomationEnv } from "./useAutomationEnv";

export function SlaBreachWatcher({ env }: { env: AutomationEnv }) {
  const { allSlaRows, notifications } = env;
  const managerId = env.salesManager?.id ?? "";
  const raised = useRef(new Set<string>());

  useEffect(() => {
    for (const alert of slaAlertsDue(allSlaRows, notifications.records, managerId)) {
      if (raised.current.has(alert.id)) continue;
      raised.current.add(alert.id);
      notifications.createIn(alert);
    }
  }, [allSlaRows, notifications, managerId]);

  return null;
}
