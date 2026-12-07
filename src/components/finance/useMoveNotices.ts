/**
 * WF-005. Who is told when money moves: the CFO when a move or a change to the total waits
 * on them, and everyone the decision touches once it is made. The rules and the wording are
 * in src/data/enterprise/finance.ts; this hook writes what they return.
 */

import { routablePeople } from "@/data/enterprise/access";
import {
  fmtAmount, moveDecidedNotices, moveProposedNotices, totalChangeNotices,
  type BudgetMove, type MoveNoticeContext, type TotalChange,
} from "@/data/enterprise/finance";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { fmtCurrency } from "@/lib/format";
import { useCollection } from "@/store/DataStore";
import type { FinanceEnv } from "./useFinanceEnv";

export function useMoveNotices(env: Pick<FinanceEnv, "lines" | "currencyOfBrand" | "approvalLimit" | "actorId" | "revenue">) {
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const people = routablePeople();
  const existingIds = () => new Set(notifications.records.map((n) => n.id));
  const context = (): MoveNoticeContext => ({
    people,
    lines: env.lines,
    money: (held, brandId) => fmtAmount(held, env.currencyOfBrand(brandId)),
    limit: env.approvalLimit,
    existingIds: existingIds(),
  });
  const write = (list: readonly Notification[]) => {
    for (const n of list) notifications.createIn(n);
  };
  return {
    /** A move just sent that waits on the CFO. */
    proposed: (move: BudgetMove) => write(moveProposedNotices(move, context())),
    /** A move the CFO just applied, sent back or rejected. */
    decided: (move: BudgetMove) => write(moveDecidedNotices(move, env.actorId, context())),
    /** A change to the total, proposed or decided. */
    total: (change: TotalChange, event: "proposed" | "decided") =>
      write(totalChangeNotices(change, event, { people, revenue: env.revenue, money: fmtCurrency, existingIds: existingIds(), actorId: env.actorId })),
  };
}
