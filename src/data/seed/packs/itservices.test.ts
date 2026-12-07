/**
 * Integrity tests for the Halvern Technologies Group pack (IT services).
 *
 * Mirrors `cloud.test.ts` (referential integrity, state coverage, the showcase, the agent
 * ledger, graph density), then checks that the pack, the per-pack maps and the department
 * data set hold the data set's key facts, and that the department tables are well formed.
 *
 * Everything loads under this pack's own clock: the env var is stubbed and modules are
 * reset before the dynamic imports, as `loadApp` in the sweep harness does. Two of
 * `cloud.test.ts`'s checks do not carry over, and why is stated where they would be: the
 * inherited-rule override (the data set states four stand-alone brands) and the Arabic
 * thread (the data set's languages are German, French, Dutch and English).
 */

import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { SeedDB } from '../../types';
import type { CompanyDataset } from '../../companies/types';

type Enterprise = typeof import('../../enterprise');

let db: SeedDB;
let TODAY: string;
let HALVERN_CLOCK: string;
let PACK_CLOCKS: Record<string, string>;
let assertAllLinksResolve: (database: SeedDB) => string[];
let kpiAttainment: typeof import('../../selectors/metricSelectors').kpiAttainment;
let acceptanceRate: typeof import('../../selectors/agentRunSelectors').acceptanceRate;
let originOf: typeof import('../../selectors/originSelectors').originOf;
let budgetUtilization: typeof import('../../selectors/budgetSelectors').budgetUtilization;
let campaignCommittedSpend: typeof import('../../selectors/budgetSelectors').campaignCommittedSpend;
let enterprise: Enterprise;
let everyone: typeof import('../../enterprise/accessUsers').everyone;
let peopleSeed: typeof import('../../enterprise/people').getPeopleSeed;
let accountsSeed: typeof import('../../enterprise/accounts').getAccountsSeed;
let brandMarketSeed: typeof import('../../enterprise/brandMarket').getBrandMarketSeed;
let focusBrandId: typeof import('../../enterprise/access').focusBrandId;
let focusRegionId: typeof import('../../enterprise/access').focusRegionId;
let dataset: CompanyDataset | null;

beforeAll(async () => {
  vi.stubEnv('VITE_DEMO_PACK', 'itservices');
  vi.resetModules();
  const [pack, seed, campaignSelectors, metrics, agentRuns, origin, budgets, ent, users, people, accounts, brandMarket, access, companies, demoPack] =
    await Promise.all([
      import('./itservices'),
      import('../index'),
      import('../../selectors/campaignSelectors'),
      import('../../selectors/metricSelectors'),
      import('../../selectors/agentRunSelectors'),
      import('../../selectors/originSelectors'),
      import('../../selectors/budgetSelectors'),
      import('../../enterprise'),
      import('../../enterprise/accessUsers'),
      import('../../enterprise/people'),
      import('../../enterprise/accounts'),
      import('../../enterprise/brandMarket'),
      import('../../enterprise/access'),
      import('../../companies'),
      import('@/lib/demoPack'),
    ]);
  db = pack.itservicesPack;
  HALVERN_CLOCK = pack.HALVERN_CLOCK;
  TODAY = campaignSelectors.TODAY;
  PACK_CLOCKS = demoPack.PACK_CLOCKS;
  assertAllLinksResolve = seed.assertAllLinksResolve;
  kpiAttainment = metrics.kpiAttainment;
  acceptanceRate = agentRuns.acceptanceRate;
  originOf = origin.originOf;
  budgetUtilization = budgets.budgetUtilization;
  campaignCommittedSpend = budgets.campaignCommittedSpend;
  enterprise = ent;
  everyone = users.everyone;
  peopleSeed = people.getPeopleSeed;
  accountsSeed = accounts.getAccountsSeed;
  brandMarketSeed = brandMarket.getBrandMarketSeed;
  focusBrandId = access.focusBrandId;
  focusRegionId = access.focusRegionId;
  dataset = companies.getCompanyDataset('itservices');
}, 120_000);

/** AST-004 is Rejected (carried only by the discarded ad it was made for) and AST-015 is Uploaded. */
const UNREFERENCED_BY_DESIGN = new Set(['AST-004', 'AST-015']);

/** The incident and the campaign whose send list it contradicts. */
const INCIDENT_ID = 'CRI-002';
const CONTRADICTED_CAMPAIGN_ID = 'CMP-005';

const DAY = 86_400_000;
const shift = (iso: string, days: number): string =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

describe('Halvern pack — referential integrity and dates', () => {
  it('has no dangling references', () => {
    expect(assertAllLinksResolve(db)).toEqual([]);
  });

  it('runs on the data set as-of date, which is the app clock under this pack', () => {
    expect(HALVERN_CLOCK).toBe('2026-11-05');
    expect(PACK_CLOCKS.itservices).toBe(HALVERN_CLOCK);
    expect(TODAY).toBe(HALVERN_CLOCK);
  });

  it('uses every id once and never records a row as updated before it was created', () => {
    const seen = new Map<string, string>();
    for (const [collection, rows] of Object.entries(db)) {
      if (!Array.isArray(rows)) continue;
      for (const row of rows as { id: string; createdAt?: string; updatedAt?: string }[]) {
        expect(seen.has(row.id), `${row.id} in ${collection} and ${seen.get(row.id)}`).toBe(false);
        seen.set(row.id, collection);
        if (row.createdAt && row.updatedAt) {
          expect(row.updatedAt >= row.createdAt, `${collection} ${row.id}`).toBe(true);
        }
      }
    }
  });

  it('keeps every campaign and activity window ordered and inside a year of the clock', () => {
    const lower = shift(HALVERN_CLOCK, -366);
    const upper = shift(HALVERN_CLOCK, 366);
    for (const row of [...db.campaigns, ...db.campaignActivities]) {
      expect(row.startDate <= row.endDate, `${row.id} ends before it starts`).toBe(true);
      expect(row.startDate >= lower, `${row.id} starts more than a year back`).toBe(true);
      expect(row.endDate <= upper, `${row.id} ends more than a year out`).toBe(true);
    }
    for (const activity of db.campaignActivities) {
      const campaign = db.campaigns.find((c) => c.id === activity.campaignId)!;
      expect(activity.startDate >= campaign.startDate && activity.endDate <= campaign.endDate, activity.id).toBe(true);
    }
  });

  it('dates nothing it invented after the clock, other than plans and schedules', () => {
    const end = `${HALVERN_CLOCK}T23:59:59Z`;
    const stamped = [...db.auditRecords, ...db.notifications, ...db.approvals, ...db.contentVersions, ...db.agentRuns];
    for (const row of stamped) expect(row.createdAt <= end, row.id).toBe(true);
  });
});

describe('Halvern pack — required state coverage', () => {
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
    const nowIso = `${HALVERN_CLOCK}T23:59:59Z`;
    const breached = db.approvals.filter(
      (a) => ['Requested', 'In Review', 'Changes Requested', 'Escalated'].includes(a.status) && a.slaDueAt < nowIso,
    );
    expect(breached.length).toBeGreaterThanOrEqual(1);
  });

  it('has an item in Rework after a failed check', () => {
    expect(db.contents.some((c) => c.status === 'Rework')).toBe(true);
  });

  it('has an asset expiring within 60 days and one already expired but still referenced', () => {
    const horizon = shift(HALVERN_CLOCK, 60);
    const expiringSoon = db.assets.filter((a) => a.rightsExpiry && a.rightsExpiry > HALVERN_CLOCK && a.rightsExpiry <= horizon);
    expect(expiringSoon.map((a) => a.id)).toContain('AST-002');
    const expired = db.assets.filter((a) => a.status === 'Expired');
    expect(expired.map((a) => a.id)).toEqual(['AST-005']);
    for (const asset of expired) {
      expect(db.contentVersions.filter((v) => v.assetIds?.includes(asset.id)).length).toBeGreaterThanOrEqual(1);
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

  it('has a non-waivable legal failure, and the rejection names the rule', () => {
    const rejected = db.approvals.filter((a) => a.status === 'Rejected');
    expect(rejected.length).toBeGreaterThanOrEqual(1);
    expect(rejected.some((a) => /POL-\d{3}|LGL-\d{3}/.test(a.comment ?? ''))).toBe(true);
  });

  it('has no inherited-rule override, because the data set states four stand-alone brands', () => {
    // cloud.test.ts checks a sub-brand overriding its parent's rule. Halvern has no parent
    // brand, so the check is replaced by the absence the data set states.
    expect(db.brands.every((b) => b.parentBrandId === undefined)).toBe(true);
  });

  it('localises into the data set\'s own languages instead of Arabic', () => {
    // cloud.test.ts checks an Arabic thread. Halvern's markets speak German, French, Dutch
    // and English, so the content, the rulebook and the lexicon carry those.
    const locales = new Set(db.contentVersions.map((v) => v.locale));
    for (const locale of ['en-GB', 'de-DE', 'fr-FR', 'nl-NL']) expect(locales.has(locale), locale).toBe(true);
    expect(db.legalClauses.some((c) => c.locale === 'de-DE')).toBe(true);
    expect(db.legalClauses.some((c) => c.locale === 'fr-FR')).toBe(true);
    expect(db.glossaryTerms.some((t) => t.locale === 'nl-NL')).toBe(true);
  });

  it('has agent output awaiting review, with acceptance derived from evidence', () => {
    const pending = db.contentVersions.filter((v) => originOf(db, 'ContentVersion', v.id).origin === 'agent');
    expect(pending.map((v) => v.id).sort()).toEqual(['CV-002', 'CV-003', 'CV-008', 'CV-032', 'CV-044']);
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

describe('Halvern pack — the consent query freezes the send list it contradicts', () => {
  const trail = () =>
    db.auditRecords.filter(
      (r) => (r.entityType === 'CrisisIncident' && r.entityId === INCIDENT_ID) || r.detail.includes(INCIDENT_ID),
    );

  it('pauses the winter offer and nothing else that is live', () => {
    expect(db.campaigns.filter((c) => c.status === 'Paused').map((c) => c.id)).toEqual([CONTRADICTED_CAMPAIGN_ID]);
    expect(db.campaigns.filter((c) => c.status === 'Live').length).toBeGreaterThanOrEqual(3);
    // CMP-003 stays live, as the data set says, with its UK email held.
    expect(db.campaigns.find((c) => c.id === 'CMP-003')?.status).toBe('Live');
  });

  it('freezes every send beneath that campaign', () => {
    const activityIds = new Set(db.campaignActivities.filter((a) => a.campaignId === CONTRADICTED_CAMPAIGN_ID).map((a) => a.id));
    expect(activityIds.size).toBeGreaterThanOrEqual(2);
    const sends = db.communications.filter((c) => c.campaignActivityId && activityIds.has(c.campaignActivityId));
    expect(sends.length).toBeGreaterThanOrEqual(2);
    expect(sends.every((c) => c.status === 'Paused')).toBe(true);
  });

  it('records why, in the audit trail, naming the incident and the contradiction', () => {
    const freeze = trail().find((r) => r.entityType === 'Campaign' && r.entityId === CONTRADICTED_CAMPAIGN_ID);
    expect(freeze?.action).toBe('campaign.paused');
    expect(freeze?.detail).toMatch(/contradict/i);
    expect(trail().filter((r) => r.action === 'communication.paused').length).toBeGreaterThanOrEqual(2);
  });

  it('runs the trail in the order it could have happened', () => {
    const incident = db.crisisIncidents.find((c) => c.id === INCIDENT_ID)!;
    const declared = trail().find((r) => r.action === 'crisis.declared')!;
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

describe('Halvern pack — the agent ledger is accountable', () => {
  it('references real agents, produces only versions that exist, and covers all four run states', () => {
    const agents = new Set(db.marcomAgents.map((a) => a.id));
    const versions = new Set(db.contentVersions.map((v) => v.id));
    for (const run of db.agentRuns) {
      expect(agents.has(run.agentId), run.id).toBe(true);
      if (run.producedId) {
        expect(run.producedEntity).toBe('ContentVersion');
        expect(versions.has(run.producedId), run.id).toBe(true);
      }
      if (run.status === 'queued' || run.status === 'running') {
        expect(run.finishedAt).toBeUndefined();
        expect(run.outcomeSummary).toBeUndefined();
        expect(run.confidence).toBeUndefined();
      }
      if (run.status === 'failed') {
        expect(run.error).toBeTruthy();
        expect(run.outcomeSummary).toBeUndefined();
      }
    }
    expect([...new Set(db.agentRuns.map((r) => r.status))].sort()).toEqual(['failed', 'queued', 'running', 'succeeded']);
  });
});

describe('Halvern pack — graph density', () => {
  it('carries every asset in at least two content versions, bar the documented exceptions', () => {
    const refCount = new Map<string, number>();
    for (const v of db.contentVersions) for (const id of v.assetIds ?? []) refCount.set(id, (refCount.get(id) ?? 0) + 1);
    const thin = db.assets.filter((a) => (refCount.get(a.id) ?? 0) < 2).map((a) => a.id);
    expect(new Set(thin)).toEqual(UNREFERENCED_BY_DESIGN);
  });

  it('carries every content version on at least one channel execution', () => {
    const carried = new Set(db.channelExecutions.map((x) => x.contentVersionId));
    expect(db.contentVersions.filter((v) => !carried.has(v.id)).map((v) => v.id)).toEqual([]);
  });

  it('resolves the frozen sends to two campaigns, including the contradicted one', () => {
    const paused = db.communications.filter((c) => c.status === 'Paused');
    expect(paused.length).toBeGreaterThanOrEqual(3);
    const campaignIds = new Set(
      paused.map((c) => db.campaignActivities.find((a) => a.id === c.campaignActivityId)?.campaignId).filter(Boolean),
    );
    expect(campaignIds.size).toBeGreaterThanOrEqual(2);
    expect(campaignIds.has(CONTRADICTED_CAMPAIGN_ID)).toBe(true);
  });
});

describe('Halvern pack — the data set\'s key facts', () => {
  it('is the data set\'s company, business units, brands and markets', () => {
    expect(db.org.name).toBe('Halvern Technologies Group GmbH');
    expect(db.businessUnits.slice(0, 4).map((b) => b.name)).toEqual(['Managed Services', 'Cloud and Platforms', 'Cybersecurity', 'Consumer Digital']);
    expect(db.brands.map((b) => b.name)).toEqual(['Halvern Managed', 'Halvern Cloud', 'Halvern Secure', 'Tidemark Home Connect']);
    expect(db.regions.map((r) => `${r.code} ${r.name}`)).toEqual(['DE Germany', 'FR France', 'NL Netherlands', 'UK United Kingdom']);
  });

  it('tags three brands B2B and Tidemark Home Connect mixed, all reporting in EUR (SC-01)', () => {
    const edb = enterprise.getEnterpriseDB('itservices');
    expect(edb.brandProfiles.map((b) => b.businessModel)).toEqual(['B2B', 'B2B', 'B2B', 'mixed']);
    expect(edb.brandProfiles.every((b) => b.reportingCurrency === 'EUR')).toBe(true);
    expect(enterprise.assertEnterpriseLinks(edb, db)).toEqual([]);
  });

  it('keeps the stage gates on the products: G5 is Active, everything earlier is in development', () => {
    const edb = enterprise.getEnterpriseDB('itservices');
    expect(edb.products).toHaveLength(8);
    const active = edb.products.filter((p) => p.status === 'Active').map((p) => p.id).sort();
    expect(active).toEqual(['PD-HC-01', 'PD-HS-01', 'PD-TM-01']);
    for (const product of edb.products) expect(product.name).toMatch(/\(G[0-5]\)$/);
    expect(edb.offers.map((o) => o.sku).sort()).toEqual(
      ['SKU-HC-001', 'SKU-HC-002', 'SKU-HM-001', 'SKU-HM-002', 'SKU-HS-001', 'SKU-HS-002', 'SKU-TM-001', 'SKU-TM-002'],
    );
    // CMP-001 (G4) and CMP-004 (G2) are blocked by the launch gate; no link points at a product that is not live.
    for (const id of ['CMP-001', 'CMP-004']) {
      expect(enterprise.needsProductLink(db.campaigns.find((c) => c.id === id)!, edb.campaignProducts), id).toBe(true);
    }
    for (const link of edb.campaignProducts) {
      expect(edb.products.find((p) => p.id === link.productId)?.status, link.id).toBe('Active');
    }
  });

  it('holds the initiative targets and actuals exactly', () => {
    const attainment = (id: string) => kpiAttainment(db, id)!;
    expect(attainment('KPI-001').actual).toBe(6.1);
    expect(attainment('KPI-001').target).toBe(8.0);
    expect(attainment('KPI-002').actual).toBe(96_400_000);
    expect(attainment('KPI-002').target).toBe(120_000_000);
    expect(attainment('KPI-003').actual).toBe(37.2);
    expect(attainment('KPI-004').actual).toBe(97.6);
    expect(attainment('KPI-005').actual).toBe(2.9);
  });

  it('commits each brand budget exactly as the data set does', () => {
    const expected: Record<string, [number, number, number]> = {
      'BU-001': [6_000_000, 5_540_000, 4_760_000],
      'BU-002': [4_300_000, 3_600_000, 3_370_000],
      'BU-003': [2_500_000, 2_210_000, 2_020_000],
      'BU-004': [1_700_000, 1_410_000, 1_305_000],
    };
    for (const [unit, [planned, committed, actual]] of Object.entries(expected)) {
      const u = budgetUtilization(db, unit);
      expect(u.amountPlanned, unit).toBe(planned);
      expect(u.committed, unit).toBe(committed);
      const started = db.campaigns.filter((c) => c.businessUnitId === unit).reduce((sum, c) => sum + campaignCommittedSpend(db, c.id), 0);
      expect(started, unit).toBe(actual);
    }
    expect(db.budgets.reduce((sum, b) => sum + b.amountPlanned, 0)).toBe(16_400_000);
  });

  it('holds the data set\'s consent figures and the seven personas with their role types', () => {
    const consent = (id: string) => db.consentSummaries.find((c) => c.id === id)?.optedInPct;
    expect([consent('CNS-001'), consent('CNS-002'), consent('CNS-003'), consent('CNS-004')]).toEqual([72.3, 70.5, 62.5, 62.6]);
    expect(db.segments.find((s) => s.id === 'SEG-005')?.population).toBe(36_400);
    const profiles = brandMarketSeed('itservices').personas;
    const roleOf = (id: string) => profiles.find((p) => p.id === id);
    expect(['PER-001', 'PER-002', 'PER-003', 'PER-004'].map((id) => roleOf(id)?.roleType)).toEqual(['Buyer', 'Champion', 'Technical evaluator', 'End user']);
    expect(['PER-005', 'PER-006', 'PER-007'].map((id) => roleOf(id)?.roleType)).toEqual(['Shopper', 'Household member', 'Subscriber']);
    expect(['PER-005', 'PER-006', 'PER-007'].every((id) => roleOf(id)?.businessModel === 'B2C')).toBe(true);
  });

  it('keeps the data set\'s journeys and claims states', () => {
    expect(db.journeys.find((j) => j.id === 'JRN-001')?.status).toBe('Paused');
    expect(db.journeys.find((j) => j.id === 'JRN-002')?.status).toBe('Active');
    const status = (id: string) => db.assets.find((a) => a.id === id)?.status;
    expect(['AST-001', 'AST-002', 'AST-003', 'AST-004', 'AST-005', 'AST-006'].map(status)).toEqual(
      ['Cataloged', 'In Use', 'In Use', 'Rejected', 'Expired', 'Approved'],
    );
    expect(db.assets.find((a) => a.id === 'AST-003')?.rightsExpiry).toBe('2028-06-29');
  });
});

describe('Halvern pack — people are roles, and the maps speak Halvern', () => {
  it('names nobody: every person is a unique role-based name with a unique email', () => {
    const people = everyone('itservices');
    const team = peopleSeed('itservices').people;
    const names = [...people.map((p) => p.name), ...team.filter((p) => p.id.startsWith('TM-')).map((p) => p.name)];
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(people.map((p) => p.email)).size).toBe(people.length);
    for (const name of names) expect(name, name).toMatch(/Officer|Head|Lead|Manager|Reviewer|Admin|Executive|Analyst|Marketer|Team|Specialist|VP|Coordinator|Designer|Buyer|Copywriter|Creator|Strategist|Associate|Merchandiser|Administrator/);
  });

  it('seats the one-brand Brand Managers on the data set\'s two brand manager scopes', () => {
    expect(focusBrandId('itservices')).toBe('BRD-004');
    expect(focusRegionId('itservices')).toBe('REG-UK');
    const seeded = db.stakeholders.find((s) => s.role === 'Brand Manager');
    expect(seeded?.brandIds).toEqual(['BRD-001']);
  });

  it('lists the data set\'s accounts and resolves the buying roles to its personas', () => {
    const seed = accountsSeed('itservices');
    const names = seed.accounts.map((a) => a.name);
    for (const name of ['Nordlicht Industrie AG', 'Seine Logistique SAS', 'Zeeland Health NV', 'Thames Retail Group Ltd', 'Brightpath Distribution GmbH', 'Rivage Channel SARL']) {
      expect(names, name).toContain(name);
    }
    expect(Object.values(seed.personaByRole).sort()).toEqual(['PER-001', 'PER-002', 'PER-003', 'PER-004']);
    expect(seed.accounts.find((a) => a.name === 'Thames Retail Group Ltd')?.brandIds).toContain('BRD-004');
  });
});

describe('Halvern department data set', () => {
  it('is registered for the pack with the data set\'s as-of date', () => {
    expect(dataset).not.toBeNull();
    expect(dataset!.pack).toBe('itservices');
    expect(dataset!.company).toBe('Halvern Technologies Group GmbH');
    expect(dataset!.asOf).toBe(PACK_CLOCKS.itservices);
  });

  it('holds every tab of the data set, in its order', () => {
    expect(dataset!.departments.map((d) => d.name)).toEqual([
      'Master Data',
      'Identity',
      'Data Guide',
      'Strategy',
      'HR',
      'Sales & Commercial',
      'Finance',
      'Product Development',
      'Legal',
      'Customer Engagement',
      'Operations / Service Delivery',
      'Procurement',
      'Marketing Tool Demo',
    ]);
  });

  it('has unique department and table ids, and every row carries every column key', () => {
    const departmentIds = dataset!.departments.map((d) => d.id);
    expect(new Set(departmentIds).size).toBe(departmentIds.length);
    const tableIds = dataset!.departments.flatMap((d) => d.tables.map((t) => t.id));
    expect(new Set(tableIds).size).toBe(tableIds.length);
    for (const department of dataset!.departments) {
      expect(department.tables.length, department.id).toBeGreaterThan(0);
      expect(department.usedIn.every((u) => u.to.startsWith('/')), department.id).toBe(true);
      for (const t of department.tables) {
        const keys = t.columns.map((c) => c.key);
        expect(new Set(keys).size, t.id).toBe(keys.length);
        for (const row of t.rows) expect(Object.keys(row).sort(), t.id).toEqual([...keys].sort());
        for (const column of t.columns.filter((c) => c.numeric)) {
          for (const row of t.rows) {
            const value = row[column.key];
            expect(value === null || typeof value === 'number', `${t.id}.${column.key}`).toBe(true);
          }
        }
      }
    }
  });

  const rowsOf = (tableId: string) =>
    dataset!.departments.flatMap((d) => d.tables).find((t) => t.id === tableId)!.rows;

  it('keeps exact figures from several tabs', () => {
    expect(rowsOf('master-fx-rates').find((r) => r.month === '2026-10')?.rate).toBe(1.158);
    expect(rowsOf('hr-headcount-cost-centre').find((r) => r.ccId === 'Total')?.headcount).toBe(2380);
    expect(rowsOf('finance-pnl-month').find((r) => String(r.period).startsWith('YTD'))?.margin).toBe(122175);
    expect(rowsOf('sales-trade-promotions').find((r) => r.id === 'TP-04')?.actual).toBe(395);
    expect(rowsOf('legal-contracts-suppliers').find((r) => r.id === 'Total')?.annual).toBe(54960);
    expect(rowsOf('ce-brand-october').find((r) => r.brand === 'Total')?.rate).toBe(600.0);
    expect(rowsOf('ops-otif-freight').find((r) => r.market === 'Total')?.freight).toBe(520);
    expect(rowsOf('proc-cogs-reconciliation').find((r) => r.line === 'Other direct costs')?.amount).toBe(7746);
    expect(rowsOf('mtd-committed').find((r) => r.brand === 'Brand total')?.committed).toBe(12760);
    expect(rowsOf('mtd-consent').find((r) => r.brand === 'B2B total')?.optedIn).toBe(129);
  });

  it('adds up where the data set says it adds up', () => {
    const sum = (rows: readonly Record<string, unknown>[], key: string) => rows.reduce((s, r) => s + (r[key] as number), 0);
    const centres = rowsOf('hr-headcount-cost-centre').filter((r) => r.ccId !== 'Total');
    expect(sum(centres, 'headcount')).toBe(2380);
    const sellOut = rowsOf('sales-sell-out-october').filter((r) => r.channelId !== 'Total');
    expect(sum(sellOut, 'value')).toBe(35500);
    const consent = rowsOf('mtd-consent').filter((r) => String(r.brand).startsWith('BR-0') && r.brand !== 'BR-04');
    expect(sum(consent, 'inScope')).toBe(185);
    expect(sum(consent, 'optedIn')).toBe(129);
  });

  it('masks budget and spend columns and the one individual record', () => {
    const columns = dataset!.departments.flatMap((d) => d.tables.flatMap((t) => t.columns.map((c) => ({ table: t.id, ...c }))));
    const budget = columns.filter((c) => c.restricted === 'budget').map((c) => `${c.table}.${c.key}`);
    for (const key of ['mtd-budget.amount', 'mtd-committed.committed', 'finance-budget-vs-actual.budget', 'sales-trade-promotions.actual', 'proc-purchase-orders-october.value']) {
      expect(budget, key).toContain(key);
    }
    const personal = columns.filter((c) => c.restricted === 'personal').map((c) => `${c.table}.${c.key}`);
    expect(personal.sort()).toEqual(['mtd-individuals.household', 'mtd-individuals.individual']);
  });
});
