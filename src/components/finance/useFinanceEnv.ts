/** The module's shared reads and rights, built once and handed to each tab. */

import { useMemo } from "react";

import { getEnterpriseDB } from "@/data/enterprise";
import { ADTECH_COLLECTIONS, getAdtechSeed, type MediaInvoice, type MediaLine } from "@/data/enterprise/adtech";
import { getChannelCreativeSeed } from "@/data/enterprise/channelCreative";
import {
  CHANNEL_COLLECTIONS, getChannelsSeed, visibleBrandIds,
  type ChannelLine, type ChannelSignoff, type ChannelSplit, type ReserveLimit,
} from "@/data/enterprise/channels";
import {
  FINANCE_COLLECTIONS, budgetLineInScope, canApproveBudgetLine, canReleaseCancelled, cancelledRelease, canDecideTotal, canEditBudgetLine,
  canEditForecast, canEditRules, canManageActuals, canPostReserveSpend, canSettleReservePosting, canProposeMove, canProposeTotal, canRunReconciliation,
  canSetAllocations, forecastLine, forecastTotal, getFinanceSeed, liveLines, lineFlags, moveInScope, standingTotal,
  reservePosition, reserveTotals, seesEnterpriseFigures, totalBenchmark,
  brandPosition, categoryTotals,
  type BrandAllocation, type BudgetLine, type BudgetMove, type ForecastRow, type ReallocationRule,
  type ReconciliationRun, type ReserveInput, type ReserveSpend, type SpendSources, type TotalChange,
} from "@/data/enterprise/finance";
import { LOOP_COLLECTIONS, getLoopSeed, type LoopTest } from "@/data/enterprise/loop";
import {
  YEAR_TO_DATE, getPlanningSeed, toleranceFor, type PlanLine, type PlanningSettings, type SapSync,
} from "@/data/enterprise/planning";
import { POOL_COLLECTION, getProgramsSeed, scopeText, type PoolEntry, type ProgramScope } from "@/data/enterprise/programs";
import { ENTERPRISE_CURRENCY, currencyOf } from "@/data/enterprise/scorecard";
import type { CascadeOverride } from "@/data/enterprise/types";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

const NO_OVERRIDES: CascadeOverride[] = [];

export function useFinanceEnv() {
  const seed = getFinanceSeed();
  const planning = getPlanningSeed();
  const channelSeed = getChannelsSeed();
  const adtech = getAdtechSeed();
  const loop = getLoopSeed();
  const programs = getProgramsSeed();
  const { channels: register } = getChannelCreativeSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope = useMemo<ProgramScope>(
    () => ({ brandId, businessUnitId, regionId }),
    [brandId, businessUnitId, regionId],
  );

  const storedLines = useHeldCollection<BudgetLine>(FINANCE_COLLECTIONS.lines, seed.lines);
  const allocations = useHeldCollection<BrandAllocation>(FINANCE_COLLECTIONS.allocations, seed.allocations);
  const totalChanges = useHeldCollection<TotalChange>(FINANCE_COLLECTIONS.totalChanges, seed.totalChanges);
  const forecast = useHeldCollection<ForecastRow>(FINANCE_COLLECTIONS.forecast, seed.forecast);
  const rules = useHeldCollection<ReallocationRule>(FINANCE_COLLECTIONS.rules, seed.rules);
  const moves = useHeldCollection<BudgetMove>(FINANCE_COLLECTIONS.moves, seed.moves);
  const runs = useHeldCollection<ReconciliationRun>(FINANCE_COLLECTIONS.reconciliations, seed.reconciliations);
  const reserveSpends = useHeldCollection<ReserveSpend>(FINANCE_COLLECTIONS.reserveSpends, seed.reserveSpends);

  const planLines = useHeldCollection<PlanLine>("planning.planLines", planning.planLines);
  const settings = useHeldCollection<PlanningSettings>("planning.settings", planning.settings);
  const syncs = useHeldCollection<SapSync>("planning.sapSyncs", planning.sapSyncs);
  const overrides = useHeldCollection<CascadeOverride>("strategy.cascadeOverrides", NO_OVERRIDES);
  const tests = useHeldCollection<LoopTest>(LOOP_COLLECTIONS.tests, loop.tests);
  const pool = useHeldCollection<PoolEntry>(POOL_COLLECTION, programs.pool);
  const channelLines = useHeldCollection<ChannelLine>(CHANNEL_COLLECTIONS.lines, channelSeed.lines);
  const splits = useHeldCollection<ChannelSplit>(CHANNEL_COLLECTIONS.splits, channelSeed.splits);
  const limits = useHeldCollection<ReserveLimit>(CHANNEL_COLLECTIONS.limits, channelSeed.limits);
  const signoffs = useHeldCollection<ChannelSignoff>(CHANNEL_COLLECTIONS.signoffs, channelSeed.signoffs);
  const mediaLines = useHeldCollection<MediaLine>(ADTECH_COLLECTIONS.lines, adtech.lines);
  const invoices = useHeldCollection<MediaInvoice>(ADTECH_COLLECTIONS.invoices, adtech.invoices);

  const me = signedInPersonIn(db.stakeholders, role, userId);
  const actorId = me?.id ?? db.stakeholders[0].id;
  const held = me?.brandIds ?? [];
  const visibleBrands = visibleBrandIds(role, held, db.brands);
  const seesEnterprise = seesEnterpriseFigures(role);

  const lines = liveLines(storedLines.records, planLines.records);
  const allMoves = moves.records;
  const currencyOfBrand = (id: string): string => currencyOf([id], edb);
  /* One brand reads in its own currency. Anything wider reads in the enterprise's. */
  const scopeCurrency = brandId ? currencyOfBrand(brandId) : ENTERPRISE_CURRENCY;

  const sources: SpendSources = {
    planLines: planLines.records,
    commitments: planning.commitments,
    extract: planning.sapExtract,
    mediaLines: mediaLines.records,
    dailyFacts: adtech.dailyFacts,
    invoices: invoices.records,
    reserveSpends: reserveSpends.records,
    /* Report R27: the year to date reconciles at the tolerance its closed months closed on. */
    tolerancePct: toleranceFor(settings.records[0], YEAR_TO_DATE),
    currencyOf: currencyOfBrand,
  };

  const overrideMap = new Map(overrides.records.map((o) => [o.id, o.target]));
  /* Report R23: the total stands on the revenue the CFO approved it against, not the live model. */
  const { revenue, liveRevenue, pct, total } = standingTotal(edb.cascadeNodes, overrideMap, totalChanges.records);
  const benchmark = totalBenchmark(db.benchmarks, revenue);

  const visibleLines = lines.filter((l) => visibleBrands.includes(l.brandId));
  const scopedLines = visibleLines.filter((l) => budgetLineInScope(l, scope));
  const scopedBrands = [...new Set(scopedLines.map((l) => l.brandId))];
  const scopedMoves = allMoves.filter(
    (m) => (visibleBrands.includes(m.sourceBrandId) || visibleBrands.includes(m.targetBrandId)) && moveInScope(m, lines, scope),
  );

  const forecastLines = scopedLines.map((line) =>
    forecastLine(line, forecast.records.find((r) => r.lineId === line.id), allMoves, sources),
  );
  const forecastSum = forecastTotal(forecastLines);

  const directionOf: ReserveInput["directionOf"] = (kpiId) =>
    edb.kpiDefinitions.find((k) => k.id === kpiId)?.direction ?? "up";
  const reserveInput: ReserveInput = {
    lines, moves: allMoves, tests: tests.records, spends: reserveSpends.records, pool: pool.records, directionOf,
  };
  const reserveRows = scopedBrands.map((id) => ({ id, ...reservePosition(id, reserveInput) }));
  const scopedTests = tests.records.filter((t) => scopedBrands.includes(t.brandId));
  const reserveSum = reserveTotals(reserveRows, scopedTests, directionOf);

  const positions = visibleBrands.map((id) => brandPosition(id, allocations.records, lines, allMoves));
  const flagged = scopedLines.filter((l) => lineFlags(l, sources).flagged);
  const approvedInScope = categoryTotals(scopedLines, allMoves);

  return {
    seed, edb, db, role, scope, me, actorId, held, visibleBrands, seesEnterprise,
    storedLines, allocations, totalChanges, forecast, rules, moves, runs, reserveSpends,
    planLines, syncs, settings, tests, pool, channelLines, splits, limits, signoffs, register, invoices,
    lines, allMoves, sources, revenue, liveRevenue, overrideMap, pct, total, benchmark, fiscalYear: seed.totalChanges[0].fiscalYear,
    scopedLines, scopedBrands, scopedMoves, scopedTests, forecastLines, forecastSum,
    reserveInput, reserveRows, reserveSum, positions, flagged, approvedInScope, directionOf,
    scopeCurrency,
    currencyOfBrand,
    /* FIN-002: the limit /programs states, so both pages read one sentence. */
    approvalLimit: programs.approvalLimit,
    scopeLabel: scopeText(scope, db),
    lastSyncAt: syncs.records[syncs.records.length - 1]?.at ?? null,
    canEditLine: (id: string) => canEditBudgetLine(role, id, held),
    canApproveLine: (id: string) => canApproveBudgetLine(role, id, held),
    canEditForecast: (id: string) => canEditForecast(role, id, held),
    canPropose: (id: string) => canProposeMove(role, id, held),
    canPostSpend: (id: string) => canPostReserveSpend(role, id, held),
    canProposeTotal: canProposeTotal(role),
    canDecideTotal: canDecideTotal(role),
    canSetAllocations: canSetAllocations(role),
    canEditRules: canEditRules(role),
    canRunReconciliation: canRunReconciliation(role),
    canManageActuals: canManageActuals(role),
    canSettleReserve: canSettleReservePosting(role),
    /* FIN-010: a cancelled campaign's line, pending or released. */
    releaseOf: (line: BudgetLine) => cancelledRelease(line, db.campaigns, allMoves, sources),
    canRelease: canReleaseCancelled(role),
    personName: (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? id,
    brandName: (id: string) => brandLabel(db.brands, id),
    unitName: (id: string) => db.businessUnits.find((u) => u.id === id)?.name ?? id,
    regionNames: (ids: readonly string[]) =>
      ids.length === 0 ? "All regions" : ids.map((id) => db.regions.find((r) => r.id === id)?.name ?? id).join(", "),
    channelName: (id: string) => (id ? register.find((c) => c.id === id)?.name ?? id : "All channels"),
    productName: (id: string) => (id ? edb.products.find((p) => p.id === id)?.name ?? id : "Brand-wide"),
    testName: (id: string) => tests.records.find((t) => t.id === id)?.name ?? id,
    lineById: (id: string) => lines.find((l) => l.id === id),
  };
}

export type FinanceEnv = ReturnType<typeof useFinanceEnv>;
