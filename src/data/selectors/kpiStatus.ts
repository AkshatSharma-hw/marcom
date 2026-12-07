/**
 * XC-007, BOARD-001. One reading of the KPIs in scope, for Performance and the Board pack:
 * which KPIs count, each one's attainment, and its status. The Board pack's "KPI
 * attainment" tile and Performance's "KPIs on track" tile read the same rows, so they give
 * the same count.
 */

import type { Campaign, KPI, SeedDB } from '../types';
import { kpiAttainment, type KpiAttainmentResult } from './metricSelectors';

/** The status words of the attainment grid. */
export type KpiStatus = 'On track' | 'At risk' | 'Off track' | 'No data yet';

/* The two attainment thresholds, named so a description cannot quote different numbers
   from the ones the status is cut at. */
export const ON_TRACK_ATTAINMENT = 0.9;
export const AT_RISK_ATTAINMENT = 0.6;

export function kpiStatusOf(attainment: Pick<KpiAttainmentResult, 'attainment'> | null): KpiStatus {
  if (!attainment) return 'No data yet';
  if (attainment.attainment >= ON_TRACK_ATTAINMENT) return 'On track';
  if (attainment.attainment >= AT_RISK_ATTAINMENT) return 'At risk';
  return 'Off track';
}

export interface KpiStatusRow {
  kpi: KPI;
  /** Null until the KPI has a result. */
  attainment: KpiAttainmentResult | null;
  status: KpiStatus;
}

/**
 * Every KPI attached to something in scope: a campaign in scope, the strategy of a
 * campaign in scope, or nothing (an enterprise KPI). Campaign KPIs are read against their
 * own campaign's fact rows.
 */
export function kpiStatusRows(db: SeedDB, scopedCampaigns: readonly Pick<Campaign, 'id' | 'strategyId'>[]): KpiStatusRow[] {
  const inScopeCampaignIds = new Set(scopedCampaigns.map((c) => c.id));
  const inScopeStrategyIds = new Set(scopedCampaigns.map((c) => c.strategyId).filter((id): id is string => Boolean(id)));
  return db.kpis
    .filter((kpi) => {
      const c = kpi.attachedTo?.campaignId;
      const st = kpi.attachedTo?.strategyId;
      if (c) return inScopeCampaignIds.has(c);
      if (st) return inScopeStrategyIds.has(st);
      return true;
    })
    .map((kpi) => {
      const attainment = kpiAttainment(db, kpi.id, kpi.attachedTo?.campaignId);
      return { kpi, attainment, status: kpiStatusOf(attainment) };
    });
}

export type KpiStatusCounts = Record<KpiStatus, number>;

export function kpiStatusCounts(rows: readonly Pick<KpiStatusRow, 'status'>[]): KpiStatusCounts {
  const counts: KpiStatusCounts = { 'On track': 0, 'At risk': 0, 'Off track': 0, 'No data yet': 0 };
  for (const row of rows) counts[row.status] += 1;
  return counts;
}

/** The rows with a result, and their mean attainment (0–1), or null when none has one. */
export function kpiResults(rows: readonly KpiStatusRow[]): {
  rows: (KpiStatusRow & { attainment: KpiAttainmentResult })[];
  mean: number | null;
} {
  const withResults = rows.filter((r): r is KpiStatusRow & { attainment: KpiAttainmentResult } => r.attainment !== null);
  const mean = withResults.length > 0 ? withResults.reduce((s, r) => s + r.attainment.attainment, 0) / withResults.length : null;
  return { rows: withResults, mean };
}
