/** The module's shared reads and rights, built once and handed to each tab. */

import { useMemo } from "react";

import { getEnterpriseDB } from "@/data/enterprise";
import { FINANCE_COLLECTIONS, getFinanceSeed, poolAllocationLimit, type ReallocationRule } from "@/data/enterprise/finance";
import {
  LOOP_COLLECTIONS, getLoopSeed,
  type LoopTest, type Program, type ProgramDecision, type StopRecord,
} from "@/data/enterprise/loop";
import {
  POOL_COLLECTION, READINGS_COLLECTION, canEditProgram, canProposeAllocation, canRecordDecision,
  getProgramsSeed, poolEntryInScope, programInScope, scopeText,
  type CriterionReading, type PoolEntry, type ProgramScope,
} from "@/data/enterprise/programs";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

export function useProgramsEnv() {
  const loop = getLoopSeed();
  const seed = getProgramsSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope = useMemo<ProgramScope>(
    () => ({ brandId, businessUnitId, regionId }),
    [brandId, businessUnitId, regionId],
  );

  const programs = useHeldCollection<Program>(LOOP_COLLECTIONS.programs, loop.programs);
  const decisions = useHeldCollection<ProgramDecision>(LOOP_COLLECTIONS.decisions, loop.decisions);
  const tests = useHeldCollection<LoopTest>(LOOP_COLLECTIONS.tests, loop.tests);
  const stopRecords = useHeldCollection<StopRecord>(LOOP_COLLECTIONS.stopRecords, loop.stopRecords);
  const pool = useHeldCollection<PoolEntry>(POOL_COLLECTION, seed.pool);
  const readings = useHeldCollection<CriterionReading>(READINGS_COLLECTION, seed.readings);
  /* U-62: the reallocation rules as Budget governance holds them now, so the pool reads the live limit. */
  const rules = useHeldCollection<ReallocationRule>(FINANCE_COLLECTIONS.rules, getFinanceSeed().rules);

  const me = signedInPersonIn(db.stakeholders, role, userId);
  const actorId = me?.id ?? db.stakeholders[0].id;

  const scopedPrograms = programs.records.filter((p) => programInScope(p, scope, db.campaigns));
  const inScope = new Set(scopedPrograms.map((p) => p.id));

  return {
    seed, edb, db, role, scope, me, actorId,
    programs, decisions, tests, stopRecords, pool, readings, rules,
    /** U-62: the approval limit a pool allocation between these brands is checked against now (within a brand by default). */
    poolLimit: (pair: { sourceBrandId: string; targetBrandId: string } = { sourceBrandId: "", targetBrandId: "" }) =>
      poolAllocationLimit(rules.records, pair, seed.approvalLimit),
    scopeLabel: scopeText(scope, db),
    scopedPrograms,
    scopedDecisions: decisions.records.filter((d) => inScope.has(d.programId)),
    scopedTests: tests.records.filter((t) => inScope.has(t.programId)),
    scopedPool: pool.records.filter((e) => poolEntryInScope(e, scope, programs.records, db.campaigns)),
    canDecide: canRecordDecision(role),
    canAllocate: canProposeAllocation(role),
    canEdit: (id: string) => canEditProgram(role, id, me?.brandIds ?? []),
    personName: (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? id,
    brandName: (id: string) => brandLabel(db.brands, id),
    programName: (id: string) => programs.records.find((p) => p.id === id)?.name ?? id,
    personaName: (id: string) => db.customerPersonas.find((p) => p.id === id)?.name ?? id,
  };
}

export type ProgramsEnv = ReturnType<typeof useProgramsEnv>;

/** What a tab asks the page to do, so the dialogs and the URL stay in one place. */
export interface ProgramsActions {
  recordDecision: (programId?: string) => void;
  recordDecisionForTest: (testId: string) => void;
  openPack: (programId: string) => void;
}
