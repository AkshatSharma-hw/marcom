/**
 * FIN-021. A reserve posting blocked for want of a test tells its brand's Brand Manager once,
 * whichever page is open and however it came about (seeded from an SAP invoice, or later),
 * so it sits in the shell. Idempotent against the stored bell items.
 */

import { useEffect, useMemo, useRef } from "react";

import { getEnterpriseDB } from "@/data/enterprise";
import { routablePeople } from "@/data/enterprise/access";
import {
  FINANCE_COLLECTIONS, fmtAmount, getFinanceSeed, reservePostingNotices, type BudgetLine, type ReserveSpend,
} from "@/data/enterprise/finance";
import { currencyOf } from "@/data/enterprise/scorecard";
import { getSeedDB } from "@/data/seed";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import type { Notification } from "@/data/types";
import { useCollection, runAsSystem } from "@/store/DataStore";

export function ReservePostingWatcher() {
  const seed = getFinanceSeed();
  const spends = useCollection<ReserveSpend>(FINANCE_COLLECTIONS.reserveSpends, seed.reserveSpends).records;
  const lines = useCollection<BudgetLine>(FINANCE_COLLECTIONS.lines, seed.lines).records;
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const people = useMemo(() => routablePeople(), []);
  const raised = useRef(new Set<string>());

  useEffect(() => runAsSystem(() => {
    const edb = getEnterpriseDB();
    const due = reservePostingNotices(spends.filter((s) => s.status === "Blocked"), {
      people,
      money: (held, brandId) => fmtAmount(held, currencyOf([brandId], edb)),
      lines,
      existingIds: new Set(notifications.records.map((n) => n.id)),
      at: DEMO_NOW_ISO,
    });
    for (const notice of due) {
      if (raised.current.has(notice.id)) continue;
      raised.current.add(notice.id);
      notifications.createIn(notice);
    }
  }), [spends, lines, people, notifications]);

  return null;
}
