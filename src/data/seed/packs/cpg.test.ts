/**
 * Integrity tests for the Meridian Consumer Group pack (CPG).
 *
 * Mirrors `cloud.test.ts` (referential integrity, state coverage, the showcase, the
 * agent ledger, graph density), then checks that the pack holds the data set's key facts
 * and that the department data set is well formed.
 *
 * The pack runs on its own clock, so everything loads under it: the env var is stubbed
 * and modules are reset before the dynamic imports, as `loadApp` in the sweep harness does.
 * Two of `cloud.test.ts`'s checks do not carry over, and why is stated where they would be:
 * the inherited-rule override (this data set has no sub-brands) and the Arabic thread
 * (this pack's second language is Brazilian Portuguese).
 */

import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { SeedDB } from '../../types';
import { orgPersonIdAt } from '../overlaySlots';
import { NEW_ORG_ROLES } from '@/lib/orgRoles';
import type { CompanyDataset } from '../../companies/types';

let db: SeedDB;
let TODAY: string;
let CPG_CLOCK: string;
let usdFromEurK: (eurK: number) => number;
let assertAllLinksResolve: (database: SeedDB) => string[];
let kpiAttainment: typeof import('../../selectors/metricSelectors').kpiAttainment;
let acceptanceRate: typeof import('../../selectors/agentRunSelectors').acceptanceRate;
let originOf: typeof import('../../selectors/originSelectors').originOf;
let dataset: CompanyDataset | null;
let PACK_CLOCKS: Record<string, string>;

beforeAll(async () => {
  vi.stubEnv('VITE_DEMO_PACK', 'cpg');
  vi.resetModules();
  const [pack, seed, campaignSelectors, metrics, agentRuns, origin, companies, demoPack] = await Promise.all([
    import('./cpg'),
    import('../index'),
    import('../../selectors/campaignSelectors'),
    import('../../selectors/metricSelectors'),
    import('../../selectors/agentRunSelectors'),
    import('../../selectors/originSelectors'),
    import('../../companies'),
    import('@/lib/demoPack'),
  ]);
  db = pack.cpgPack;
  CPG_CLOCK = pack.CPG_CLOCK;
  usdFromEurK = pack.usdFromEurK;
  TODAY = campaignSelectors.TODAY;
  assertAllLinksResolve = seed.assertAllLinksResolve;
  kpiAttainment = metrics.kpiAttainment;
  acceptanceRate = agentRuns.acceptanceRate;
  originOf = origin.originOf;
  dataset = companies.getCompanyDataset('cpg');
  PACK_CLOCKS = demoPack.PACK_CLOCKS;
}, 60_000);

/** AST-016 is Uploaded and AST-017 is Rejected; referencing either from live content would make its status a lie. */
const UNREFERENCED_BY_DESIGN = new Set(['AST-016', 'AST-017']);

/** The incident and the campaign whose core claim it contradicts. */
const INCIDENT_ID = 'CRI-002';
const CONTRADICTED_CAMPAIGN_ID = 'CMP-005';

const DAY = 86_400_000;
const shift = (iso: string, days: number): string => new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

describe('CPG pack — referential integrity and dates', () => {
  it('has no dangling references', () => {
    expect(assertAllLinksResolve(db)).toEqual([]);
  });

  it('runs on the data set as-of date, which is the app clock under this pack', () => {
    expect(CPG_CLOCK).toBe('2026-10-31');
    expect(PACK_CLOCKS.cpg).toBe(CPG_CLOCK);
    expect(TODAY).toBe(CPG_CLOCK);
  });

  it('uses every entity id exactly once', () => {
    const seen = new Map<string, string>();
    for (const [collection, value] of Object.entries(db)) {
      for (const row of (Array.isArray(value) ? value : [value]) as { id: string }[]) {
        expect(seen.has(row.id), `id ${row.id} used by both ${seen.get(row.id)} and ${collection}`).toBe(false);
        seen.set(row.id, collection);
      }
    }
  });

  it('never records a row as updated before it was created', () => {
    const inverted: string[] = [];
    for (const value of Object.values(db)) {
      for (const row of (Array.isArray(value) ? value : [value]) as { id: string; createdAt: string; updatedAt: string }[]) {
        if (row.updatedAt < row.createdAt) inverted.push(row.id);
      }
    }
    expect(inverted).toEqual([]);
  });

  it('keeps every campaign and activity window ordered, inside its campaign and within a year of the clock', () => {
    const lower = shift(CPG_CLOCK, -366);
    const upper = shift(CPG_CLOCK, 366);
    const byId = new Map(db.campaigns.map((c) => [c.id, c]));
    for (const row of [...db.campaigns, ...db.campaignActivities]) {
      expect(row.startDate <= row.endDate, `${row.id} ends before it starts`).toBe(true);
      expect(row.startDate >= lower, `${row.id} starts more than a year back`).toBe(true);
      expect(row.endDate <= upper, `${row.id} ends more than a year out`).toBe(true);
    }
    for (const a of db.campaignActivities) {
      const c = byId.get(a.campaignId)!;
      expect(a.startDate >= c.startDate && a.endDate <= c.endDate, `${a.id} runs outside ${c.id}`).toBe(true);
    }
  });

  it('keeps spend inside the allocations', () => {
    for (const c of db.campaigns) {
      const spend = db.campaignActivities.filter((a) => a.campaignId === c.id).reduce((s, a) => s + a.spendAllocated, 0);
      expect(spend, `${c.id} overspends`).toBeLessThanOrEqual(c.budgetAllocation * 1.05);
    }
    for (const b of db.budgets) {
      expect(b.allocations.reduce((s, a) => s + a.amount, 0), `${b.id} over-allocates`).toBeLessThanOrEqual(b.amountPlanned);
    }
  });
});

describe('CPG pack — required state coverage', () => {
  it('has one active crisis with frozen sends and a war room', () => {
    const active = db.crisisIncidents.filter((c) => c.status === 'Active');
    expect(active).toHaveLength(1);
    expect(active[0].id).toBe(INCIDENT_ID);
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
    const nowIso = `${CPG_CLOCK}T23:59:59Z`;
    const breached = db.approvals.filter(
      (a) => ['Requested', 'In Review', 'Changes Requested', 'Escalated'].includes(a.status) && a.slaDueAt < nowIso,
    );
    expect(breached.length).toBeGreaterThanOrEqual(1);
  });

  it('has an item in Rework after a failed check', () => {
    expect(db.contents.some((c) => c.status === 'Rework')).toBe(true);
  });

  it('has an asset expiring within 60 days and one already expired but still referenced', () => {
    const horizon = shift(CPG_CLOCK, 60);
    expect(db.assets.filter((a) => a.rightsExpiry && a.rightsExpiry > CPG_CLOCK && a.rightsExpiry <= horizon).length).toBeGreaterThanOrEqual(1);
    const expired = db.assets.filter((a) => a.status === 'Expired');
    expect(expired.length).toBeGreaterThanOrEqual(1);
    for (const asset of expired) {
      expect(db.contentVersions.filter((v) => v.assetIds?.includes(asset.id)).length, `${asset.id} is referenced by nothing`).toBeGreaterThanOrEqual(1);
    }
  });

  it('has two KPIs with no data, two at risk and one off track', () => {
    const results = db.kpis.map((k) => kpiAttainment(db, k.id));
    expect(results.filter((r) => r === null).length).toBeGreaterThanOrEqual(2);
    expect(results.filter((r) => r && r.attainment >= 0.6 && r.attainment < 0.9).length).toBeGreaterThanOrEqual(2);
    expect(results.filter((r) => r && r.attainment < 0.6).length).toBeGreaterThanOrEqual(1);
  });

  it('has a failed channel execution', () => {
    expect(db.channelExecutions.some((x) => x.status === 'failed')).toBe(true);
  });

  it('has a non-waivable legal failure blocking a launch, naming the rule', () => {
    const rejected = db.approvals.filter((a) => a.status === 'Rejected');
    expect(rejected.length).toBeGreaterThanOrEqual(1);
    expect(rejected.some((a) => /POL-\d{3}|LGL-\d{3}/.test(a.comment ?? ''))).toBe(true);
    // The rejection is the data set's pending claim: "Dermatologist tested" (CL-2026-012).
    expect(rejected.some((a) => (a.comment ?? '').includes('CL-2026-012'))).toBe(true);
  });

  it('has no sub-brands, because the data set has five standalone brands', () => {
    // cloud.test.ts checks an inherited-rule override between a parent and a child
    // brand. The data set states five brands and no master brand, so there is none to
    // override; inventing a parent would add a sixth brand the data set does not have.
    expect(db.brands.every((b) => !b.parentBrandId)).toBe(true);
  });

  it('has Brazilian Portuguese content and a Portuguese rulebook variant', () => {
    // cloud.test.ts checks an Arabic thread. This pack's second language is pt-BR, the
    // language of its fourth market.
    expect(db.contentVersions.some((v) => v.locale === 'pt-BR')).toBe(true);
    expect(db.legalClauses.some((c) => c.locale === 'pt-BR')).toBe(true);
    expect(db.glossaryTerms.some((t) => t.locale === 'pt-BR')).toBe(true);
  });

  it('has agent output awaiting review, and an acceptance rate built from evidence', () => {
    expect(db.contentVersions.filter((v) => originOf(db, 'ContentVersion', v.id).origin === 'agent').length).toBeGreaterThanOrEqual(1);
    const a4 = acceptanceRate(db, 'AGT-A4');
    expect(a4).not.toBeNull();
    expect(a4!.produced).toBe(a4!.accepted + a4!.pendingIds.length);
  });

  it('covers every status value the taxonomy defines for the busy entities', () => {
    const statuses = <T extends { status: string }>(rows: T[]): Set<string> => new Set(rows.map((r) => r.status));
    expect(statuses(db.communications).size).toBe(12);
    expect(statuses(db.contents).size).toBe(8);
    expect(statuses(db.approvals).size).toBe(8);
    expect(statuses(db.channelExecutions).size).toBe(5);
  });
});

describe('CPG pack — the label complaints freeze the claim they contradict', () => {
  const trail = () =>
    db.auditRecords.filter(
      (r) => (r.entityType === 'CrisisIncident' && r.entityId === INCIDENT_ID) || r.detail.includes(INCIDENT_ID),
    );

  it('pauses the zero added sugar campaign and nothing else that is live', () => {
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

  it('records why, in the audit trail, naming the incident', () => {
    const freeze = trail().find((r) => r.entityType === 'Campaign' && r.entityId === CONTRADICTED_CAMPAIGN_ID);
    expect(freeze, 'no audit record explains the campaign freeze').toBeTruthy();
    expect(freeze!.action).toBe('campaign.paused');
    expect(freeze!.detail).toMatch(/contradict/i);
    expect(trail().filter((r) => r.action === 'communication.paused').length).toBeGreaterThanOrEqual(2);
  });

  it('runs the trail in the order it could actually have happened', () => {
    const incident = db.crisisIncidents.find((c) => c.id === INCIDENT_ID)!;
    const declared = trail().find((r) => r.action === 'crisis.declared')!;
    expect(declared.entityId).toBe(INCIDENT_ID);
    expect(declared.at).toBe(incident.declaredAt);
    const freezes = trail().filter((r) => /\.paused$/.test(r.action));
    expect(freezes.length).toBeGreaterThanOrEqual(3);
    for (const row of freezes) expect(row.at >= declared.at, `${row.id} freezes before the incident`).toBe(true);
    const holding = trail().find((r) => r.action === 'communication.published');
    if (holding) expect(holding.at >= declared.at).toBe(true);
  });

  it('tells the owners, and tells them the reason rather than the status', () => {
    const notes = db.notifications.filter((n) => n.notifKind === 'crisis');
    expect(notes.length).toBeGreaterThanOrEqual(3);
    expect(notes.some((n) => n.subjectId === INCIDENT_ID)).toBe(true);
    expect(notes.some((n) => /conflict|contradict/i.test(n.message))).toBe(true);
    // WF-006: the mentions watcher and the PR Lead are the structure's people (STK-O…).
    const ids = new Set([...db.stakeholders.map((s) => s.id), ...NEW_ORG_ROLES.map((_, i) => orgPersonIdAt(i))]);
    for (const n of notes) expect(ids.has(n.recipientStakeholderId), `${n.id} has no recipient`).toBe(true);
  });

  it('has an agent that surfaced the conflict without deciding it', () => {
    const runs = db.agentRuns.filter((r) => r.subjectEntity === 'CrisisIncident' && r.subjectId === INCIDENT_ID);
    expect(runs.length).toBeGreaterThanOrEqual(1);
    expect(runs.every((r) => r.producedEntity === undefined)).toBe(true);
    expect(runs.some((r) => r.triggeredByStakeholderId !== undefined)).toBe(true);
  });

  it('holds a send in an unrelated live campaign too', () => {
    const paused = db.communications.filter((c) => c.status === 'Paused');
    expect(paused.length).toBeGreaterThanOrEqual(3);
    const campaignIds = new Set(paused.map((c) => db.campaignActivities.find((a) => a.id === c.campaignActivityId)?.campaignId));
    expect(campaignIds.size).toBeGreaterThanOrEqual(2);
    expect(campaignIds.has(CONTRADICTED_CAMPAIGN_ID)).toBe(true);
    expect(db.channelExecutions.filter((x) => paused.some((c) => c.id === x.communicationId)).length).toBeGreaterThanOrEqual(3);
  });
});

describe('CPG pack — the agent ledger is accountable', () => {
  it('references a real agent and a real subject on every run, and produces only records that exist', () => {
    const agentIds = new Set(db.marcomAgents.map((a) => a.id));
    const versionIds = new Set(db.contentVersions.map((v) => v.id));
    for (const run of db.agentRuns) {
      expect(agentIds.has(run.agentId), `${run.id} names an unknown agent`).toBe(true);
      expect(run.subjectId).toBeTruthy();
      if (run.producedId) {
        expect(run.producedEntity).toBe('ContentVersion');
        expect(versionIds.has(run.producedId), `${run.id} produced a version nobody has`).toBe(true);
      }
    }
  });

  it('covers all four run states, and keeps each one honest about its fields', () => {
    expect([...new Set(db.agentRuns.map((r) => r.status))].sort()).toEqual(['failed', 'queued', 'running', 'succeeded']);
    for (const run of db.agentRuns) {
      if (run.status === 'queued' || run.status === 'running') {
        expect(run.finishedAt).toBeUndefined();
        expect(run.outcomeSummary).toBeUndefined();
        expect(run.confidence).toBeUndefined();
      }
      if (run.status === 'failed') {
        expect(run.error).toBeTruthy();
        expect(run.outcomeSummary).toBeUndefined();
      }
      if (run.status === 'succeeded') expect(run.finishedAt! >= run.startedAt).toBe(true);
    }
  });
});

describe('CPG pack — graph density', () => {
  it('carries every asset in at least two content versions, bar the documented exceptions', () => {
    const refs = new Map<string, number>();
    for (const v of db.contentVersions) for (const id of v.assetIds ?? []) refs.set(id, (refs.get(id) ?? 0) + 1);
    expect(new Set(db.assets.filter((a) => (refs.get(a.id) ?? 0) < 2).map((a) => a.id))).toEqual(UNREFERENCED_BY_DESIGN);
  });

  it('carries every content version on at least one channel execution', () => {
    const carried = new Set(db.channelExecutions.map((x) => x.contentVersionId));
    expect(db.contentVersions.filter((v) => !carried.has(v.id)).map((v) => v.id)).toEqual([]);
  });
});

describe('CPG pack — the data set\'s key facts', () => {
  it('is Meridian Consumer Group, with its three business units', () => {
    expect(db.org.name).toBe('Meridian Consumer Group');
    expect(db.businessUnits.map((u) => [u.id, u.name])).toEqual([
      ['BU-HC', 'Home Care'],
      ['BU-BPC', 'Beauty & Personal Care'],
      ['BU-FR', 'Foods & Refreshment'],
    ]);
  });

  it('holds exactly the five demo-scope brands', () => {
    expect(db.brands.map((b) => b.name)).toEqual(['Sparkle Dish', 'Glow Pure', 'Hearth Tea', 'Brightwash', 'Silk Hair']);
  });

  it('holds exactly the four demo-scope markets', () => {
    expect(db.regions.map((r) => [r.code, r.name])).toEqual([
      ['IN', 'India'],
      ['GB', 'United Kingdom'],
      ['US', 'United States'],
      ['BR', 'Brazil'],
    ]);
  });

  it('keeps the Strategy tab\'s initiatives as strategies, with their targets on the KPIs', () => {
    /* CAMP-007 (decided 1 Dec) adds the Sparkle Dish India strategy after the data set's five. */
    expect(db.strategies.map((s) => s.title)).toEqual([
      'Premiumisation of Glow Pure in India',
      'Multi-buy reduction in UK grocery',
      'Hearth Tea club trade discipline in US',
      'Silk Hair India growth',
      'Brightwash UK margin recovery',
      'Multi-buy reduction in India modern trade',
    ]);
    const target = (id: string) => db.kpis.find((k) => k.id === id)?.target;
    expect([target('KPI-009'), target('KPI-010'), target('KPI-011'), target('KPI-012')]).toEqual([72, 20, 25, 43]);
    // Sparkle Dish UK trade intensity averages 22.6% over Aug-Oct, as the Strategy tab reports.
    expect(Number(kpiAttainment(db, 'KPI-010')!.actual.toFixed(1))).toBe(22.6);
  });

  it('keeps the Marketing Tool Demo tab\'s KPI dictionary and personas', () => {
    expect(db.kpis.slice(0, 8).map((k) => k.name)).toEqual([
      'Trial rate', 'Repeat purchase rate', 'Subscription churn rate', 'Average basket value',
      'Consent coverage', 'Brand health index', 'New listings secured (% of target SKUs listed)', 'Share of voice',
    ]);
    expect(db.customerPersonas).toHaveLength(8);
    const persona = db.customerPersonas.find((p) => p.id === 'PER-005')!;
    expect([persona.name, persona.consentedPct, persona.dataReadiness]).toEqual(['Refill subscriber', 81, 78]);
    expect(db.customerPersonas.find((p) => p.id === 'PER-001')!.driftSignal).toMatch(/Hearth Tea/);
  });

  it('takes trade promotion spend from the Sales tab, in USD at the October rate', () => {
    const festive = db.campaignActivities.find((a) => a.id === 'ACT-002')!;
    expect([festive.startDate, festive.endDate]).toEqual(['2026-10-01', '2026-10-24']);
    expect(festive.spendAllocated).toBe(usdFromEurK(162));
    expect(usdFromEurK(162)).toBe(173502);
  });

  it('sizes the employee segment from the HR tab and states the October complaints', () => {
    expect(db.segments.find((s) => s.id === 'SEG-010')!.population).toBe(3751);
    expect(db.crisisIncidents.find((c) => c.id === INCIDENT_ID)!.summary).toMatch(/88 in October.*36 were about label claim accuracy/);
  });
});

describe('CPG department data set', () => {
  const allTables = () => dataset!.departments.flatMap((d) => d.tables);
  const rowsOf = (id: string) => allTables().find((t) => t.id === id)!.rows;

  it('is registered, on the pack clock, for Meridian Consumer Group', () => {
    expect(dataset).not.toBeNull();
    expect(dataset!.pack).toBe('cpg');
    expect(dataset!.company).toBe('Meridian Consumer Group');
    expect(dataset!.asOf).toBe(PACK_CLOCKS.cpg);
  });

  it('holds every tab of the data set', () => {
    expect(dataset!.departments.map((d) => d.name)).toEqual([
      'Identity', 'Master Data', 'Data Guide', 'Finance', 'Sales & Commercial', 'Procurement and Vendor Management',
      'Logistics and Supply Chain', 'HR', 'Strategy', 'R&D and Product Development', 'Legal', 'Customer Engagement',
      'Marketing',
    ]);
  });

  it('has unique department and table ids, and every row has every column key and no other', () => {
    const departmentIds = dataset!.departments.map((d) => d.id);
    expect(new Set(departmentIds).size).toBe(departmentIds.length);
    const tableIds = allTables().map((t) => t.id);
    expect(new Set(tableIds).size).toBe(tableIds.length);
    for (const table of allTables()) {
      const keys = table.columns.map((c) => c.key);
      expect(new Set(keys).size, `${table.id} repeats a column key`).toBe(keys.length);
      expect(table.rows.length, `${table.id} is empty`).toBeGreaterThan(0);
      for (const row of table.rows) expect(Object.keys(row).sort(), table.id).toEqual([...keys].sort());
    }
  });

  it('keeps numeric columns numeric', () => {
    for (const table of allTables()) {
      for (const column of table.columns.filter((c) => c.numeric)) {
        for (const row of table.rows) {
          const value = row[column.key];
          expect(value === null || typeof value === 'number', `${table.id}.${column.key}`).toBe(true);
        }
      }
    }
  });

  it('masks budget and spend columns', () => {
    const restricted = (tableId: string, key: string) =>
      allTables().find((t) => t.id === tableId)!.columns.find((c) => c.key === key)!.restricted;
    expect(restricted('finance-pnl-by-brand-market', 'tradeSpend')).toBe('budget');
    expect(restricted('finance-budget-vs-actual-oct-2026', 'budgetNetSales')).toBe('budget');
    expect(restricted('sales-trade-promotions', 'actualSpendEurK')).toBe('budget');
    expect(restricted('procurement-purchase-orders', 'amountEurK')).toBe('budget');
    expect(restricted('ce-complaint-cases', 'summary')).toBe('personal');
  });

  it('adds up to the totals each tab states', () => {
    const sum = (rows: readonly Record<string, unknown>[], key: string) => rows.reduce((s, r) => s + Number(r[key]), 0);
    const pnl = rowsOf('finance-pnl-by-brand-market');
    expect(sum(pnl.filter((r) => r.period === '2026-10'), 'netSales')).toBe(21395);
    expect(sum(rowsOf('finance-budget-vs-actual-oct-2026'), 'budgetNetSales')).toBe(21190);
    const promos = rowsOf('sales-trade-promotions');
    expect([sum(promos, 'plannedSpendEurK'), sum(promos, 'actualSpendEurK')]).toEqual([750, 784]);
    const octPos = rowsOf('procurement-purchase-orders').filter((r) => r.period === '2026-10' && r.category !== 'Logistics services');
    expect(sum(octPos, 'amountEurK')).toBe(6284);
    const headcount = rowsOf('hr-headcount-movements');
    expect(sum(headcount.filter((r) => r.period === '2026-10'), 'closingHeadcount')).toBe(3751);
    expect(sum(rowsOf('ce-monthly-contacts').filter((r) => r.period === '2026-10'), 'complaints')).toBe(251);
    expect(sum(rowsOf('rd-innovation-pipeline'), 'estNetSalesEurK')).toBe(27400);
    expect(sum(rowsOf('legal-disputes'), 'provisionEurK')).toBe(225);
  });

  it('keeps headcount continuous: opening plus joiners less leavers is closing', () => {
    for (const row of rowsOf('hr-headcount-movements')) {
      expect(Number(row.openingHeadcount) + Number(row.joiners) - Number(row.leavers)).toBe(row.closingHeadcount);
    }
  });

  it('names only routes the app has', () => {
    const routes = ['/strategy', '/campaigns', '/accounts', '/budget', '/finance', '/connectors', '/commerce', '/rulebook', '/people', '/internal', '/market', '/planning', '/ideas', '/governance', '/communications', '/listening', '/customers', '/personas', '/channels'];
    for (const department of dataset!.departments) {
      for (const link of department.usedIn) expect(routes, `${department.id} -> ${link.to}`).toContain(link.to);
    }
  });
});
