/**
 * WF-005, FIN-004 and PROG-002. The pool ledger read shared by PoolGateActions and the
 * /programs and /finance reallocation tabs. Kept apart from the component so
 * PoolGateActions.tsx only exports components.
 */

import { brandLabel } from "@/data/enterprise/accessUsers";
import { LOOP_COLLECTIONS, getLoopSeed, type Program, type ProgramDecision } from "@/data/enterprise/loop";
import { POOL_COLLECTION, getProgramsSeed, type PoolAllocation, type PoolEntry } from "@/data/enterprise/programs";
import { useHeldCollection, useLiveDB } from "@/data/useLiveDB";

/** The pool, the programs the scaling check reads, and the target's name: one read for both pages. */
export function usePoolLedger() {
  const loop = getLoopSeed();
  const db = useLiveDB();
  const programs = useHeldCollection<Program>(LOOP_COLLECTIONS.programs, loop.programs);
  const decisions = useHeldCollection<ProgramDecision>(LOOP_COLLECTIONS.decisions, loop.decisions);
  const pool = useHeldCollection<PoolEntry>(POOL_COLLECTION, getProgramsSeed().pool);
  const brandName = (id: string) => brandLabel(db.brands, id);
  const targetLabel = (a: PoolAllocation): string =>
    a.target === "Test reserve"
      ? `Test reserve, ${brandName(a.targetBrandId)}`
      : programs.records.find((p) => p.id === a.targetProgramId)?.name ?? a.targetProgramId ?? "";
  return { programs, decisions, pool, brandName, targetLabel };
}
