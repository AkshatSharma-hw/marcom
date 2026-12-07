/**
 * APPR-005. The "n waiting" chip every card of the Approvals page carries, and the count
 * it reports up: the page adds the cards' items to its own queue, so the empty state and
 * the header never contradict a card that holds work. A card that renders nothing has no
 * chip, so it counts nothing.
 */

import { useContext, useEffect, useId } from "react";

import { CountChip } from "@/components/platform/CountChip";
import { WaitingCountContext } from "./waitingCount";

export function WaitingChip({ count }: { count: number }) {
  const report = useContext(WaitingCountContext);
  const key = useId();
  useEffect(() => {
    report?.(key, count);
  }, [report, key, count]);
  useEffect(() => () => report?.(key, 0), [report, key]);
  return <CountChip>{count} waiting</CountChip>;
}
