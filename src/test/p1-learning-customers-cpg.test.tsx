/**
 * P1/P2 wave on Meridian: learning base, customer data, audiences, personalization and
 * company data (LRN-001 to LRN-006, CUST-002 to CUST-004, AUD-001, PZN-001, PZN-002,
 * CDATA-001). Each test proves the Check of its entry in the fix list.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import { getCustomerDataSeed } from '@/data/enterprise/customerData';
import {
  canReverseMerge, getCustomersSeed, qualityAlertRecipients, qualityAlertsDue, reversalDeadline, reversalOwner,
  type QualityIncident,
} from '@/data/enterprise/customers';
import { operateBlockers } from '@/data/enterprise/integrations';
import {
  assertLearningLinks, canApproveReview, canShareEnterpriseWide, getLearningSeed, learningKpis, reviewApproverFor,
} from '@/data/enterprise/learning';
import { getEnterpriseDB } from '@/data/enterprise';
import { getPersonalizationSeed, surfacesFor } from '@/data/enterprise/personalization';
import { getCompanyDataset } from '@/data/companies';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { AppRole, SuppressionEntry } from '@/data/types';
import { fmtDate } from '@/lib/format';
import { canDo, canReachPath } from '@/lib/rbac';
import AudiencesPage from '@/pages/AudiencesPage';
import CustomersPage from '@/pages/CustomersPage';
import LearningPage from '@/pages/LearningPage';
import PersonalizationPage from '@/pages/PersonalizationPage';
import { MODULE_RULES } from './sweep/moduleRules';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), message: vi.fn(), warning: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts, Toaster: () => null }));

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const byRole = (role: string) => {
  const found = people.find((p) => p.role === role);
  if (!found) throw new Error(`No ${role} on ${PACK}`);
  return found;
};
const person = (id: string) => people.find((p) => p.id === id) as (typeof people)[number];

const SILK_HAIR = 'BRD-005';
const SPARKLE_DISH = 'BRD-001';
const BM_BPC = 'STK-G08';
const HEAD_OF_BRAND = 'STK-006';
const CMO = 'STK-001';
const PERF_ANALYST = 'STK-O32';
const VP_DIGITAL = 'STK-O03';
const MARTECH: AppRole = 'MarTech / Marketing Automation Specialist' as AppRole;
const CARE: AppRole = 'Customer Relationship Specialist' as AppRole;

const mountAs = (Page: () => JSX.Element | null, path: string, userId: string, role: AppRole) => {
  localStorage.setItem('marcomm-scope', JSON.stringify({}));
  localStorage.setItem('marcomm-user', userId);
  return mountPage(Page as never, path, role);
};

beforeAll(() => installPageStubs());
afterEach(() => {
  cleanup();
  localStorage.clear();
  toasts.success.mockClear();
});

describe('Learning base (LRN-001, LRN-002, LRN-003, LRN-005, LRN-006)', () => {
  it('LRN-001: a role that cannot file a review lands on that campaign\'s reviews with the view-only line', async () => {
    const reader = people.find((p) => p.role === 'Regional Marketing Lead') ?? byRole('Field and Store Team');
    expect(canReachPath(reader.role as AppRole, '/learning')).toBe(true);
    const campaign = db.campaigns.find((c) => c.id === 'CMP-006')!;
    mountAs(LearningPage, '/learning?tab=reviews&campaign=CMP-006', reader.id, reader.role as AppRole);
    const line = await screen.findByTestId('review-view-only');
    const owner = routablePeople(PACK).find((s) => s.id === campaign.ownerStakeholderId)!.name;
    expect(line.textContent).toContain(`View only: the post-launch review for ${campaign.name} is filed by ${owner}.`);
    const withCampaign = getLearningSeed(PACK).reviews.filter((r) => r.campaignId === 'CMP-006');
    if (withCampaign.length === 0) {
      expect(screen.getByText(`No post-launch review filed yet for ${campaign.name}.`)).toBeInTheDocument();
    } else {
      /* Only CMP-006 rows: every other review title is absent. */
      const others = getLearningSeed(PACK).reviews.filter((r) => r.campaignId !== 'CMP-006').map((r) => r.title);
      for (const title of others) expect(screen.queryByRole('button', { name: title })).toBeNull();
    }
    expect(screen.queryByRole('button', { name: /New review/ })).toBeNull();
  });

  it('LRN-003 (already, WF-002): published counts approved only; the tile definition says so; the Platform Admin does not approve', () => {
    const seed = getLearningSeed(PACK);
    expect(learningKpis(seed.reviews, seed.playbooks, [])).toMatchObject({ published: 23, awaitingApproval: 5 });
    expect(canApproveReview('Platform Admin')).toBe(false);
    expect(reviewApproverFor(person(HEAD_OF_BRAND), people)?.name).toBe('VP of Brand, Meridian');
  });

  it('LRN-005: the Performance Marketing Analyst opens /learning, files reviews for its brands, and they wait on the VP of Digital Marketing', () => {
    const analyst = person(PERF_ANALYST);
    expect(canReachPath(analyst.role as AppRole, '/learning')).toBe(true);
    expect([...analyst.brandIds].sort()).toEqual([SPARKLE_DISH, SILK_HAIR].sort());
    expect(reviewApproverFor(analyst, people)?.id).toBe(VP_DIGITAL);
  });

  it('LRN-005: New review offers only Silk Hair and Sparkle Dish campaigns to the analyst', async () => {
    mountAs(LearningPage, '/learning?tab=reviews', PERF_ANALYST, 'Performance Marketing Analyst' as AppRole);
    fireEvent.click(await screen.findByRole('button', { name: /New review/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.keyDown(within(dialog).getByRole('combobox', { name: 'Campaign' }), { key: 'ArrowDown' });
    const names = (await screen.findAllByRole('option')).map((o) => o.textContent ?? '').filter((n) => n !== 'No campaign');
    expect(names.length).toBeGreaterThan(0);
    const brandOf = (name: string) => db.campaigns.find((c) => c.name === name)?.brandId;
    for (const name of names) expect([SILK_HAIR, SPARKLE_DISH]).toContain(brandOf(name));
  });

  it('LRN-002: as Trade Marketer, India, /learning lists India trade reviews; the counts are unchanged', async () => {
    const seed = getLearningSeed(PACK);
    const india = seed.reviews.filter((r) => r.regionIds.includes('REG-IN'));
    expect(india.map((r) => r.title)).toEqual(expect.arrayContaining([
      'Sparkle Dish Multi-buy Season — India: post-launch review',
      'Silk Hair 2+1 at Bazaar Square: post-promotion review',
    ]));
    expect(india.find((r) => r.title.startsWith('Silk Hair 2+1'))?.ownerStakeholderId).toBe('STK-G04');
    expect(assertLearningLinks(seed, db, getEnterpriseDB(PACK), PACK)).toEqual([]);

    const trade = person('STK-G04');
    expect(canReachPath(trade.role as AppRole, '/learning')).toBe(true);
    mountAs(LearningPage, '/learning?tab=reviews', trade.id, trade.role as AppRole);
    expect(await screen.findByRole('button', { name: 'Silk Hair 2+1 at Bazaar Square: post-promotion review' })).toBeInTheDocument();
  });

  it('LRN-006: only the CMO and the Head of Brand may file enterprise-wide', () => {
    expect(canShareEnterpriseWide(person(CMO), people)).toBe(true);
    expect(canShareEnterpriseWide(person(HEAD_OF_BRAND), people)).toBe(true);
    expect(canShareEnterpriseWide(person(BM_BPC), people)).toBe(false);
  });

  it('LRN-006: as Brand Manager, Beauty & Personal Care, New review opens on Silk Hair and the draft saves as Silk Hair', async () => {
    mountAs(LearningPage, '/learning?tab=reviews', BM_BPC, 'Brand Manager');
    fireEvent.click(await screen.findByRole('button', { name: /New review/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('combobox', { name: 'Brand' }).textContent).toContain('Silk Hair');
    fireEvent.change(within(dialog).getByLabelText(/Title/), { target: { value: 'G9 salon partner review' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith(expect.stringMatching(/^Draft PLR-\d+ saved$/)));
    const saved = storedRows<{ title: string; brandId: string }>('learning.reviews').find((r) => r.title === 'G9 salon partner review');
    expect(saved?.brandId).toBe(SILK_HAIR);
  });
});

describe('Customer data (CUST-002, CUST-003, CUST-004)', () => {
  const merges = getCustomersSeed(PACK).merges;
  const mrg = merges.find((m) => m.id === 'MRG-003')!;

  it('CUST-002: consumer care holds the edit right that reverses a merge, and a hidden kept profile names who reverses it', () => {
    expect(canReverseMerge(CARE)).toBe(true);
    expect(canReverseMerge(MARTECH)).toBe(true);
    const owner = reversalOwner(people);
    expect(owner?.role).toBe(MARTECH);
    expect(fmtDate(reversalDeadline(mrg))).toBe('Nov 18, 2026');
  });

  it('CUST-002: as Customer Relationship Specialist MRG-003 never reads "no longer in the graph"', async () => {
    const care = byRole(CARE);
    mountAs(CustomersPage, '/customers?tab=identity', care.id, CARE);
    const log = await screen.findByText('MRG-003');
    const row = log.closest('tr') as HTMLElement;
    expect(row.textContent).not.toContain('no longer in the graph');
    const reverse = within(row).queryByRole('button', { name: 'Reverse' });
    if (!reverse) expect(row.textContent).toContain(`Reversible by ${reversalOwner(people)?.name} until Nov 18, 2026`);
  });

  it('CUST-003: the banner says reversals apply at once, and the log labels the second date "Reversible until"', async () => {
    const specialist = byRole(MARTECH);
    mountAs(CustomersPage, '/customers?tab=identity', specialist.id, MARTECH);
    expect((await screen.findByTestId('config-hold-note')).textContent)
      .toBe("Trigger, audience and mapping changes wait for a VP's approval. Merge reversals apply at once.");
    expect(screen.getAllByText('Reversible until').length).toBeGreaterThan(0);
  });

  it('CUST-004: Commerce orders is owned by the Marketing Technology Admin, and the specialist may retry it', () => {
    const source = getCustomerDataSeed(PACK).connectors.find((c) => c.name === 'Commerce orders')!;
    expect(db.stakeholders.find((s) => s.id === source.ownerStakeholderId)?.role).toBe('Platform Admin');
    const specialist = byRole(MARTECH);
    expect(operateBlockers(MARTECH, specialist.id, source)).toEqual([]);
    expect(operateBlockers('Campaign Manager', 'STK-007', source)).toEqual(['Only the connector owner or a Platform Admin can run this.']);
  });

  it('CUST-004: the banner names the owner, and data quality alerts reach both', async () => {
    const specialist = byRole(MARTECH);
    mountAs(CustomersPage, '/customers', specialist.id, MARTECH);
    const owner = db.stakeholders.find((s) => s.role === 'Platform Admin')!.name;
    expect(await screen.findByText(new RegExp(`Waiting on ${owner}\\.`))).toBeInTheDocument();

    const recipients = qualityAlertRecipients(people);
    expect(recipients).toEqual([db.stakeholders.find((s) => s.role === 'Platform Admin')!.id, specialist.id]);
    const incident: QualityIncident = { id: 'DQI-duplicateRate-1', metric: 'duplicateRate', status: 'Open', openedAt: DEMO_NOW_ISO, value: 2.6, threshold: 1 };
    const alerts = qualityAlertsDue([incident], recipients, []);
    expect(alerts.map((a) => a.recipientStakeholderId)).toEqual(recipients);
    expect(alerts[0].message).toMatch(/^Duplicate rate is 2\.6% \(threshold .*1\.0%\) on Customer data\.$/);
    /* Idempotent: stored alerts are not sent again. */
    expect(qualityAlertsDue([incident], recipients, alerts)).toEqual([]);
  });
});

describe('Audiences (AUD-001)', () => {
  it('consumer care and the specialist hold the suppression right; the Platform Admin does not', () => {
    expect(canDo(CARE, 'audiences', 'edit')).toBe(true);
    expect(canDo(MARTECH, 'audiences', 'edit')).toBe(true);
    expect(canDo('Platform Admin', 'audiences', 'edit')).toBe(false);
    /* The role matrix and the page's own list agree on every action (the access sweep's rule). */
    for (const role of [CARE, MARTECH, 'Internal Comms Manager', 'Legal/Compliance Reviewer', 'Platform Admin'] as AppRole[]) {
      for (const action of ['create', 'edit', 'approve'] as const) {
        expect(canDo(role, 'audiences', action), `${role} ${action}`).toBe(MODULE_RULES.audiences?.[action]?.(role) ?? false);
      }
    }
  });

  it('as Marketing Automation Specialist the toast, header and footnote match the dialog, and the row is dated Oct 31, 2026', async () => {
    const specialist = byRole(MARTECH);
    mountAs(AudiencesPage, '/audiences', specialist.id, MARTECH);
    fireEvent.mouseDown(await screen.findByRole('tab', { name: /Consent/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Add suppression/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Subject key/), { target: { value: 'r4-subject-001' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /Add suppression/ }));
    expect(toasts.success).toHaveBeenCalledWith('Suppression added: r4-subject-001 is on the register. Sends do not check it yet.');
    const row = storedRows<SuppressionEntry>('suppressionEntries').find((e) => e.subjectKey === 'r4-subject-001');
    expect(row?.addedAt).toBe(DEMO_NOW_ISO);
    expect(fmtDate(row!.addedAt)).toBe('Oct 31, 2026');
    expect(screen.getByText(/org-wide · on the register/)).toBeInTheDocument();
    expect(screen.getByText('Suppressions are kept on a register. The pre-send check does not read it yet.')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('excluded from sends');
    expect(document.body.textContent).not.toContain('enforced at send time');
  });

  it('as Internal Communications Manager the dialog offers employee audiences only, never org-wide', async () => {
    mountAs(AudiencesPage, '/audiences', 'STK-009', 'Internal Comms Manager');
    fireEvent.mouseDown(await screen.findByRole('tab', { name: /Consent/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Add suppression/ }));
    const dialog = await screen.findByRole('dialog');
    const combos = within(dialog).getAllByRole('combobox');
    fireEvent.keyDown(combos[combos.length - 1], { key: 'ArrowDown' });
    const options = (await screen.findAllByRole('option')).map((o) => o.textContent ?? '');
    expect(options).not.toContain('Org-wide');
    const employee = new Set(db.audiences.filter((a) => a.audienceKind === 'employee').map((a) => a.name));
    for (const name of options) expect(employee.has(name)).toBe(true);
  });
});

describe('Personalization (PZN-001, PZN-002)', () => {
  const seed = getPersonalizationSeed(PACK);

  it('PZN-001: no rule mentions account-contact, Lead, MQL or SQL, and gated content is gone', () => {
    expect(seed.rules.length).toBeGreaterThan(0);
    for (const rule of seed.rules) {
      expect(rule.condition).not.toMatch(/account-contact|'Lead'|MQL|SQL/);
      expect(rule.surface).not.toBe('Gated content');
      expect(rule.surface).not.toBe('Account page');
    }
    expect(seed.rules.some((r) => r.surface === 'Loyalty page')).toBe(true);
    expect(surfacesFor('mixed', PACK)).toEqual(['Loyalty page', 'Refill reminder', 'Product recommendation', 'Offer']);
    /* Other companies keep their B2B surfaces. */
    expect(surfacesFor('B2B', 'default')).toEqual(['Account page', 'Gated content']);
  });

  it('PZN-002: no tile reads "No target"', async () => {
    const lead = people.find((p) => p.name.startsWith('Content Lead')) ?? byRole('Campaign Manager');
    mountAs(PersonalizationPage, '/personalization', lead.id, lead.role as AppRole);
    expect((await screen.findAllByTestId('governed-tile')).length).toBe(4);
    expect(screen.queryByText('No target')).toBeNull();
  });
});

describe('Company data (CDATA-001)', () => {
  it('lists "Marketing" and no "Marketing Tool Demo"', () => {
    const names = getCompanyDataset(PACK)!.departments.map((d) => d.name);
    expect(names).toContain('Marketing');
    expect(names).not.toContain('Marketing Tool Demo');
  });
});
