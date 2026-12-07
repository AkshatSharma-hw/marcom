/**
 * Integrity tests for the Harbourline Hospitality Group company pack.
 *
 * Mirrors `cloud.test.ts` — referential integrity, the state-coverage checklist, graph
 * density, date discipline, the incident that freezes the claim it contradicts, and an
 * accountable agent ledger — plus the checks only this pack needs: that it carries the
 * data set's key facts, and that the department data set is well formed.
 *
 * Everything loads under this pack (`VITE_DEMO_PACK=hospitality`), so the app clock is
 * the company's own as-of date, 2026-11-06.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CompanyDataset } from '../../companies/types';
import type { SeedDB } from '../../types';

type Seed = typeof import('../index');
type Selectors = {
  kpiAttainment: typeof import('../../selectors/metricSelectors').kpiAttainment;
  acceptanceRate: typeof import('../../selectors/agentRunSelectors').acceptanceRate;
  originOf: typeof import('../../selectors/originSelectors').originOf;
};

let db: SeedDB;
let clock: string;
let appToday: string;
let packClock: string;
let assertAllLinksResolve: Seed['assertAllLinksResolve'];
let sel: Selectors;
let dataset: CompanyDataset | null;
let enterprise: typeof import('../../enterprise');
let overlays: typeof import('../../enterprise/accessUsers');
let accounts: typeof import('../../enterprise/accounts');

beforeAll(async () => {
  vi.stubEnv('VITE_DEMO_PACK', 'hospitality');
  vi.resetModules();
  const [pack, seed, campaignSelectors, metric, agentRun, origin, demoPack, companies, ent, users, acc] = await Promise.all([
    import('./hospitality'),
    import('../index'),
    import('../../selectors/campaignSelectors'),
    import('../../selectors/metricSelectors'),
    import('../../selectors/agentRunSelectors'),
    import('../../selectors/originSelectors'),
    import('@/lib/demoPack'),
    import('../../companies'),
    import('../../enterprise'),
    import('../../enterprise/accessUsers'),
    import('../../enterprise/accounts'),
  ]);
  db = seed.getSeedDB();
  expect(db).toBe(pack.hospitalityPack);
  clock = pack.HOSPITALITY_ANCHOR;
  appToday = campaignSelectors.TODAY;
  packClock = demoPack.PACK_CLOCKS.hospitality;
  assertAllLinksResolve = seed.assertAllLinksResolve;
  sel = { kpiAttainment: metric.kpiAttainment, acceptanceRate: agentRun.acceptanceRate, originOf: origin.originOf };
  dataset = companies.getCompanyDataset('hospitality');
  enterprise = ent;
  overlays = users;
  accounts = acc;
});

afterAll(() => {
  vi.unstubAllEnvs();
});

const UNREFERENCED_BY_DESIGN = new Set(['AST-016', 'AST-017']);
const INCIDENT_ID = 'CRI-002';
const CONTRADICTED_CAMPAIGN_ID = 'CMP-001';
const DAY_MS = 86_400_000;

const allRows = (database: SeedDB): { id: string; createdAt: string; updatedAt: string }[] =>
  Object.entries(database).flatMap(([, value]) =>
    Array.isArray(value) ? (value as { id: string; createdAt: string; updatedAt: string }[]) : [value as { id: string; createdAt: string; updatedAt: string }],
  );

describe('Hospitality pack — referential integrity and dates', () => {
  it('has no dangling references', () => {
    expect(assertAllLinksResolve(db)).toEqual([]);
  });

  it('runs on the company clock', () => {
    expect(clock).toBe('2026-11-06');
    expect(packClock).toBe(clock);
    expect(appToday).toBe(clock);
  });

  it('never records a row as updated before it was created', () => {
    const inverted = allRows(db).filter((r) => r.updatedAt < r.createdAt).map((r) => r.id);
    expect(inverted).toEqual([]);
  });

  it('uses every id once across the whole graph', () => {
    const seen = new Map<string, number>();
    for (const row of allRows(db)) seen.set(row.id, (seen.get(row.id) ?? 0) + 1);
    expect([...seen].filter(([, n]) => n > 1).map(([id]) => id)).toEqual([]);
  });

  it('keeps campaign and activity windows ordered, inside a year of the clock, and activities inside their campaign', () => {
    const anchor = Date.parse(`${clock}T00:00:00Z`);
    const lower = new Date(anchor - 366 * DAY_MS).toISOString().slice(0, 10);
    const upper = new Date(anchor + 366 * DAY_MS).toISOString().slice(0, 10);
    for (const row of [...db.campaigns, ...db.campaignActivities]) {
      expect(row.startDate <= row.endDate, `${row.id} ends before it starts`).toBe(true);
      expect(row.startDate >= lower && row.endDate <= upper, `${row.id} is more than a year from the clock`).toBe(true);
    }
    for (const a of db.campaignActivities) {
      const c = db.campaigns.find((x) => x.id === a.campaignId)!;
      expect(a.startDate >= c.startDate && a.endDate <= c.endDate, `${a.id} runs outside ${c.id}`).toBe(true);
    }
  });

  it('keeps budgets reconciled', () => {
    for (const b of db.budgets) {
      expect(b.allocations.reduce((s, a) => s + a.amount, 0)).toBeLessThanOrEqual(b.amountPlanned);
    }
    for (const c of db.campaigns) {
      const spend = db.campaignActivities.filter((a) => a.campaignId === c.id).reduce((s, a) => s + a.spendAllocated, 0);
      expect(spend, `${c.id} overspends`).toBeLessThanOrEqual(c.budgetAllocation * 1.05);
    }
  });

  it('keeps every metric period in 2026 and every funnel stage under the one above it', () => {
    for (const m of db.metricResults) expect(m.period >= '2026-01-01' && m.period <= '2026-12-31', m.id).toBe(true);
    const conversions = new Set(['app_direct_bookings', 'meeting_day_quote_requests', 'breakfast_addons']);
    const grid = new Map<string, { impressions: number; clicks: number; conversions: number }>();
    for (const m of db.metricResults) {
      if (!m.dimensions.campaignId) continue;
      const key = `${m.dimensions.campaignId}|${m.period}`;
      const row = grid.get(key) ?? { impressions: 0, clicks: 0, conversions: 0 };
      if (m.metricKey === 'impressions') row.impressions += m.value;
      if (m.metricKey === 'clicks') row.clicks += m.value;
      if (conversions.has(m.metricKey)) row.conversions += m.value;
      grid.set(key, row);
    }
    for (const [key, f] of grid) {
      if (f.clicks > 0) expect(f.clicks, `${key} clicks`).toBeLessThanOrEqual(f.impressions);
      if (f.conversions > 0) expect(f.conversions, `${key} conversions`).toBeLessThanOrEqual(f.clicks > 0 ? f.clicks : f.impressions);
    }
  });
});

describe('Hospitality pack — required state coverage', () => {
  it('has one active crisis with frozen sends and a war room', () => {
    const active = db.crisisIncidents.filter((c) => c.status === 'Active');
    expect(active.map((c) => c.id)).toEqual([INCIDENT_ID]);
    expect(active[0].warRoomStakeholderIds.length).toBeGreaterThanOrEqual(3);
    expect(active[0].holdingStatementContentId).toBeTruthy();
    expect(db.communications.filter((c) => c.status === 'Paused').length).toBeGreaterThanOrEqual(2);
  });

  it('has one resolved crisis for the archive view', () => {
    const resolved = db.crisisIncidents.filter((c) => c.status === 'Resolved');
    expect(resolved).toHaveLength(1);
    expect(resolved[0].resolvedAt).toBeTruthy();
  });

  it('has two or more blocked activities and a breached open approval', () => {
    expect(db.campaignActivities.filter((a) => a.status === 'Blocked').length).toBeGreaterThanOrEqual(2);
    const nowIso = `${clock}T23:59:59Z`;
    const breached = db.approvals.filter(
      (a) => ['Requested', 'In Review', 'Changes Requested', 'Escalated'].includes(a.status) && a.slaDueAt < nowIso,
    );
    expect(breached.length).toBeGreaterThanOrEqual(1);
  });

  it('has an item in Rework after a failed check', () => {
    expect(db.contents.some((c) => c.status === 'Rework')).toBe(true);
  });

  it('has an asset expiring within 60 days and one already expired but still referenced', () => {
    const horizon = new Date(Date.parse(`${clock}T00:00:00Z`) + 60 * DAY_MS).toISOString().slice(0, 10);
    expect(db.assets.filter((a) => a.rightsExpiry && a.rightsExpiry > clock && a.rightsExpiry <= horizon).length).toBeGreaterThanOrEqual(1);
    const expired = db.assets.filter((a) => a.status === 'Expired');
    expect(expired.length).toBeGreaterThanOrEqual(1);
    for (const asset of expired) {
      expect(db.contentVersions.filter((v) => v.assetIds?.includes(asset.id)).length, asset.id).toBeGreaterThanOrEqual(1);
    }
  });

  it('has two KPIs with no data, two at risk and one off track', () => {
    const results = db.kpis.map((k) => sel.kpiAttainment(db, k.id));
    expect(results.filter((r) => r === null).length).toBeGreaterThanOrEqual(2);
    expect(results.filter((r) => r && r.attainment >= 0.6 && r.attainment < 0.9).length).toBeGreaterThanOrEqual(2);
    expect(results.filter((r) => r && r.attainment < 0.6).length).toBeGreaterThanOrEqual(1);
  });

  it('has a failed channel execution', () => {
    expect(db.channelExecutions.some((x) => x.status === 'failed')).toBe(true);
  });

  it('has a non-waivable legal failure that names its rule', () => {
    const rejected = db.approvals.filter((a) => a.status === 'Rejected');
    expect(rejected.length).toBeGreaterThanOrEqual(1);
    expect(rejected.some((a) => /POL-\d{3}|LGL-\d{3}/.test(a.comment ?? ''))).toBe(true);
    // The data set's own claim review is the reason.
    expect(rejected.some((a) => (a.comment ?? '').includes('CLM-2026-002'))).toBe(true);
  });

  it('has no parent brand, because the data set has four standalone brands', () => {
    expect(db.brands.every((b) => b.parentBrandId === undefined)).toBe(true);
  });

  it('carries the five markets\' languages in content, the rulebook and the lexicon', () => {
    const versionLocales = new Set(db.contentVersions.map((v) => v.locale));
    for (const locale of ['de-DE', 'de-CH', 'es-ES', 'nl-NL', 'en-GB']) expect(versionLocales.has(locale), locale).toBe(true);
    const clauseLocales = new Set(db.legalClauses.map((c) => c.locale));
    for (const locale of ['de-DE', 'de-CH', 'es-ES', 'nl-NL', 'en-GB']) expect(clauseLocales.has(locale), locale).toBe(true);
    expect(db.glossaryTerms.some((t) => t.locale !== 'en-GB')).toBe(true);
  });

  it('has agent output awaiting review, and an acceptance rate built from evidence', () => {
    expect(db.contentVersions.filter((v) => sel.originOf(db, 'ContentVersion', v.id).origin === 'agent').length).toBeGreaterThanOrEqual(1);
    const a4 = sel.acceptanceRate(db, 'AGT-A4');
    expect(a4).not.toBeNull();
    expect(a4!.produced).toBe(a4!.accepted + a4!.pendingIds.length);
    expect(a4!.pendingIds.length).toBeGreaterThanOrEqual(1);
  });

  it('covers every status value the taxonomy defines for the busy entities', () => {
    const statuses = <T extends { status: string }>(rows: T[]): Set<string> => new Set(rows.map((r) => r.status));
    expect(statuses(db.communications).size).toBe(12);
    expect(statuses(db.contents).size).toBe(8);
    expect(statuses(db.approvals).size).toBe(8);
    expect(statuses(db.channelExecutions).size).toBe(5);
    expect(statuses(db.campaigns).size).toBe(9);
  });
});

describe('Hospitality pack — the rate parity breach freezes the claim it contradicts', () => {
  const trail = () =>
    db.auditRecords.filter(
      (r) => (r.entityType === 'CrisisIncident' && r.entityId === INCIDENT_ID) || r.detail.includes(INCIDENT_ID),
    );

  it('pauses the book-direct campaign and nothing else that is live', () => {
    expect(db.campaigns.filter((c) => c.status === 'Paused').map((c) => c.id)).toEqual([CONTRADICTED_CAMPAIGN_ID]);
    expect(db.campaigns.filter((c) => c.status === 'Live').length).toBeGreaterThanOrEqual(3);
  });

  it('freezes every send beneath that campaign', () => {
    const activityIds = new Set(db.campaignActivities.filter((a) => a.campaignId === CONTRADICTED_CAMPAIGN_ID).map((a) => a.id));
    expect(activityIds.size).toBeGreaterThanOrEqual(2);
    const sends = db.communications.filter((c) => c.campaignActivityId && activityIds.has(c.campaignActivityId));
    expect(sends.length).toBeGreaterThanOrEqual(2);
    expect(sends.every((c) => c.status === 'Paused')).toBe(true);
  });

  it('records why, naming the incident', () => {
    const freeze = trail().find((r) => r.entityType === 'Campaign' && r.entityId === CONTRADICTED_CAMPAIGN_ID);
    expect(freeze?.action).toBe('campaign.paused');
    expect(freeze?.detail).toMatch(/contradict/i);
    expect(trail().filter((r) => r.action === 'communication.paused').length).toBeGreaterThanOrEqual(2);
  });

  it('runs the trail in the order it could have happened', () => {
    const incident = db.crisisIncidents.find((c) => c.id === INCIDENT_ID)!;
    const declared = trail().find((r) => r.action === 'crisis.declared')!;
    expect(declared.entityId).toBe(INCIDENT_ID);
    expect(declared.at).toBe(incident.declaredAt);
    const freezes = trail().filter((r) => /\.paused$/.test(r.action));
    expect(freezes.length).toBeGreaterThanOrEqual(3);
    for (const row of freezes) expect(row.at >= declared.at, row.id).toBe(true);
    const holding = trail().find((r) => r.action === 'communication.published');
    expect(holding && holding.at >= declared.at).toBe(true);
  });

  it('tells the owners the reason rather than the status', () => {
    const notes = db.notifications.filter((n) => n.notifKind === 'crisis');
    expect(notes.length).toBeGreaterThanOrEqual(3);
    expect(notes.some((n) => n.subjectId === INCIDENT_ID)).toBe(true);
    expect(notes.some((n) => /conflict|contradict/i.test(n.message))).toBe(true);
    const people = new Set(db.stakeholders.map((s) => s.id));
    for (const n of notes) expect(people.has(n.recipientStakeholderId), n.id).toBe(true);
  });

  it('has an agent that surfaced the conflict without deciding it', () => {
    const runs = db.agentRuns.filter((r) => r.subjectEntity === 'CrisisIncident' && r.subjectId === INCIDENT_ID);
    expect(runs.length).toBeGreaterThanOrEqual(1);
    expect(runs.every((r) => r.producedEntity === undefined)).toBe(true);
    expect(runs.some((r) => r.triggeredByStakeholderId !== undefined)).toBe(true);
  });
});

describe('Hospitality pack — ledger and graph density', () => {
  it('keeps every run honest about its state', () => {
    const agents = new Set(db.marcomAgents.map((a) => a.id));
    expect([...new Set(db.agentRuns.map((r) => r.status))].sort()).toEqual(['failed', 'queued', 'running', 'succeeded']);
    for (const run of db.agentRuns) {
      expect(agents.has(run.agentId), run.id).toBe(true);
      if (run.status === 'queued' || run.status === 'running') {
        expect(run.finishedAt ?? run.outcomeSummary ?? run.confidence, run.id).toBeUndefined();
      }
      if (run.status === 'failed') expect(run.error && !run.outcomeSummary, run.id).toBeTruthy();
      if (run.status === 'succeeded') expect(run.finishedAt! >= run.startedAt, run.id).toBe(true);
      if (run.producedId) expect(run.producedEntity).toBe('ContentVersion');
    }
  });

  it('carries every asset in two or more versions, bar the documented exceptions', () => {
    const refs = new Map<string, number>();
    for (const v of db.contentVersions) for (const id of v.assetIds ?? []) refs.set(id, (refs.get(id) ?? 0) + 1);
    expect(new Set(db.assets.filter((a) => (refs.get(a.id) ?? 0) < 2).map((a) => a.id))).toEqual(UNREFERENCED_BY_DESIGN);
  });

  it('carries every content version on an execution', () => {
    const carried = new Set(db.channelExecutions.map((x) => x.contentVersionId));
    expect(db.contentVersions.filter((v) => !carried.has(v.id)).map((v) => v.id)).toEqual([]);
  });

  it('resolves the frozen sends through to two campaigns', () => {
    const paused = db.communications.filter((c) => c.status === 'Paused');
    expect(paused.length).toBeGreaterThanOrEqual(3);
    expect(db.channelExecutions.filter((x) => paused.some((c) => c.id === x.communicationId)).length).toBeGreaterThanOrEqual(3);
    const campaignIds = new Set(paused.map((c) => db.campaignActivities.find((a) => a.id === c.campaignActivityId)?.campaignId));
    expect(campaignIds.size).toBeGreaterThanOrEqual(2);
    expect(campaignIds.has(CONTRADICTED_CAMPAIGN_ID)).toBe(true);
  });
});

describe('Hospitality pack — the data set\'s key facts', () => {
  it('names the company, its business units, brands and markets as Master Data does', () => {
    expect(db.org.name).toBe('Harbourline Hospitality Group');
    expect(db.businessUnits.map((b) => [b.id, b.name])).toEqual([
      ['BU-LEI', 'Leisure Hotels'],
      ['BU-CORP', 'Corporate and Events'],
    ]);
    expect(db.brands.map((b) => [b.id, b.name])).toEqual([
      ['BRD-LUM', 'Lumen Hotels'],
      ['BRD-TDW', 'Tidewater Resorts'],
      ['BRD-ASR', 'Aster Residences'],
      ['BRD-MRD', 'Meridian Meetings'],
    ]);
    expect(db.regions.map((r) => r.code)).toEqual(['DE', 'ES', 'NL', 'UK', 'CH']);
  });

  it('tags each brand with its business model and holds the nine products and SKUs (SC-01, SC-03)', () => {
    const edb = enterprise.getEnterpriseDB('hospitality');
    expect(Object.fromEntries(edb.brandProfiles.map((p) => [p.brandId, p.businessModel]))).toEqual({
      'BRD-LUM': 'B2C',
      'BRD-TDW': 'B2C',
      'BRD-ASR': 'mixed',
      'BRD-MRD': 'B2B',
    });
    expect(edb.products.map((p) => p.id).sort()).toEqual(
      ['PD-ASR-APT-1BR', 'PD-ASR-CORP-RATE', 'PD-LUM-PKG-BRK', 'PD-LUM-ROOM-BIZ', 'PD-LUM-ROOM-STD', 'PD-MRD-FB-GALA', 'PD-MRD-MEET-DAY', 'PD-TDW-PKG-SPA', 'PD-TDW-ROOM-SEA'],
    );
    expect(edb.offers.map((o) => o.sku).sort()).toHaveLength(9);
    expect(enterprise.assertEnterpriseLinks(edb, db)).toEqual([]);
    // The SC-03 gate: the corporate monthly rate launch has no product link.
    expect(enterprise.needsProductLink(db.campaigns.find((c) => c.id === 'CMP-007')!, edb.campaignProducts)).toBe(true);
  });

  it('carries the five personas by the data set\'s names', () => {
    expect(db.customerPersonas.map((p) => p.name)).toEqual([
      'Leisure shopper',
      'Household member',
      'Corporate travel buyer',
      'Event champion',
      'Conference delegate',
    ]);
  });

  it('holds S1–S5 targets and actuals exactly', () => {
    const value = (kpiId: string) => db.metricResults.filter((m) => m.kpiId === kpiId).map((m) => m.value);
    const kpi = (id: string) => db.kpis.find((k) => k.id === id)!;
    expect([kpi('KPI-001').target, value('KPI-001')]).toEqual([38.0, [42.5, 40.0]]);
    expect([kpi('KPI-002').target, value('KPI-002')]).toEqual([120.0, [134.0]]);
    expect([kpi('KPI-003').target, value('KPI-003')]).toEqual([14.0, [15.2]]);
    expect([kpi('KPI-004').target, value('KPI-004')]).toEqual([18.0, [16.4]]);
    expect([kpi('KPI-005').target, value('KPI-005')]).toEqual([95.0, [94.1]]);
    expect(db.metricResults.find((m) => m.metricKey === 'direct_share_of_stays_group')?.value).toBe(34.6);
    expect(db.strategies[0].objectives[0]).toContain('34.6%');
  });

  it('holds the monthly stays and complaints by brand from Sales & Commercial and Customer Engagement', () => {
    const month = (key: string, brandId: string, period: string) =>
      db.metricResults.find((m) => m.metricKey === key && m.dimensions.brandId === brandId && m.period === period)?.value;
    expect(month('stays', 'BRD-LUM', '2026-10-05')).toBe(100000);
    expect(month('stays', 'BRD-TDW', '2026-08-03')).toBe(66122);
    expect(month('complaints', 'BRD-MRD', '2026-09-07')).toBe(47);
    expect(db.segments.find((s) => s.id === 'SEG-010')?.population).toBe(3912);
  });

  it('gives every person a role-based name, unique across the pack and its overlays', () => {
    const names = overlays.everyone('hospitality').map((s) => s.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain('Group Chief Operating Officer');
  });

  it('maps the buying roles onto the data set\'s B2B personas', () => {
    const byRole = accounts.getAccountsSeed('hospitality').personaByRole;
    const name = (id?: string) => db.customerPersonas.find((p) => p.id === id)?.name;
    expect(name(byRole['Economic buyer'])).toBe('Corporate travel buyer');
    expect(name(byRole.Champion)).toBe('Event champion');
    expect(name(byRole['End user'])).toBe('Conference delegate');
  });
});

describe('Hospitality department data set', () => {
  it('is registered for the pack, on the pack clock', () => {
    expect(dataset).not.toBeNull();
    expect(dataset!.pack).toBe('hospitality');
    expect(dataset!.company).toBe('Harbourline Hospitality Group');
    expect(dataset!.asOf).toBe(clock);
  });

  it('holds every tab of the data set, in its order', () => {
    expect(dataset!.departments.map((d) => d.name)).toEqual([
      'Master Data', 'Identity', 'Data Guide', 'Strategy', 'HR', 'Sales & Commercial', 'Finance',
      'Product Development', 'Legal', 'Customer Engagement', 'Operations', 'Procurement', 'Marketing Tool Demo',
    ]);
  });

  it('has unique department, table and column ids, and every row carries exactly its columns', () => {
    const departmentIds = dataset!.departments.map((d) => d.id);
    expect(new Set(departmentIds).size).toBe(departmentIds.length);
    const tables = dataset!.departments.flatMap((d) => d.tables);
    const tableIds = tables.map((t) => t.id);
    expect(new Set(tableIds).size).toBe(tableIds.length);
    for (const t of tables) {
      const keys = t.columns.map((c) => c.key);
      expect(new Set(keys).size, t.id).toBe(keys.length);
      expect(t.rows.length, `${t.id} is empty`).toBeGreaterThan(0);
      for (const [i, row] of t.rows.entries()) {
        expect(Object.keys(row).sort(), `${t.id} row ${i + 1}`).toEqual([...keys].sort());
        for (const c of t.columns) {
          const cell = row[c.key];
          if (c.numeric && cell !== null) expect(typeof cell, `${t.id} row ${i + 1} ${c.key}`).toBe('number');
        }
      }
    }
  });

  it('links each department to real app routes', () => {
    for (const d of dataset!.departments) for (const u of d.usedIn) expect(u.to.startsWith('/'), `${d.id} ${u.to}`).toBe(true);
  });

  it('keeps the data set\'s figures, and masks budget and personal columns', () => {
    const table = (id: string) => dataset!.departments.flatMap((d) => d.tables).find((t) => t.id === id)!;
    const row = (id: string, key: string, value: string) => table(id).rows.find((r) => r[key] === value)!;
    expect(row('fi-pl-brand', 'brand_id', 'Group').gross_sales).toBe(340850);
    expect(row('fi-group-pl', 'line', 'EBITDA').amount).toBe(28828);
    expect(row('hr-headcount-payroll', 'org_unit', 'Total group')).toMatchObject({ headcount: 3912, ytd_payroll: 108543 });
    expect(row('sc-channel-mix', 'channel', 'RT-DIR').share_of_stays_pct).toBe(34.6);
    expect(row('ce-complaint-rate-brand', 'brand_id', 'Group').per_100k_stays).toBe(134.0);
    expect(row('pr-vendor-master', 'sup_id', 'Total').ytd_spend).toBe(83582);
    expect(table('sc-contract-run-rates').rows.reduce((s, r) => s + (r.annual_run_rate as number), 0)).toBe(31180);
    expect(table('md-cost-centres').rows).toHaveLength(14);
    expect(table('mt-scorecard').rows).toHaveLength(17);
    expect(table('sc-promotions').columns.find((c) => c.key === 'actual')?.restricted).toBe('budget');
    expect(table('ce-cases').columns.find((c) => c.key === 'summary')?.restricted).toBe('personal');
  });
});
