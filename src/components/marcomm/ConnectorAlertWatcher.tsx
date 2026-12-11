/**
 * FR-2.2.01 and FR-X7.03. A failed connector alerts its owner once, whether or
 * not anyone has a data page open, so this sits in the app shell. Customer data
 * and Integrations both show the failure; neither raises the alert itself.
 */

import { useEffect, useRef } from "react";

import {
  DATA_COLLECTIONS,
  connectorAlertsDue,
  getCustomerDataSeed,
  type Connector,
} from "@/data/enterprise/customerData";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { useCollection, runAsSystem } from "@/store/DataStore";

export function ConnectorAlertWatcher() {
  const connectors = useCollection<Connector>(DATA_COLLECTIONS.connectors, getCustomerDataSeed().connectors);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const raised = useRef(new Set<string>());

  useEffect(() => runAsSystem(() => {
    for (const alert of connectorAlertsDue(connectors.records, notifications.records)) {
      if (raised.current.has(alert.id)) continue;
      raised.current.add(alert.id);
      notifications.createIn(alert);
    }
  }), [connectors.records, notifications]);

  return null;
}
