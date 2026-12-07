/**
 * The Campaigns batch of the Meridian fix list, P1 and P2: CAMP-001 to CAMP-008.
 *
 * - CAMP-001: New campaign has no default classification, types in sentence case, and the
 *   brand's own markets only.
 * - CAMP-002: the owner list is the brand's campaign team.
 * - CAMP-003: a goal is required where the brand has one; a similar running campaign is warned about.
 * - CAMP-004: another brand's KPI is not offered.
 * - CAMP-005: go-live approval only when the campaign could go live (already fixed with WF-012).
 * - CAMP-006: late campaigns and other-year windows on the list.
 * - CAMP-007: seed owners, CMP-013's window and status, brand-true focus areas and goals.
 * - CAMP-008: one status toast per campaign.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import { getExecutionSeed } from '@/data/enterprise/execution';
import { getEnterpriseDB } from '@/data/enterprise';
import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import {
  CLASSIFICATION_REQUIRED,
  GOAL_REQUIRED,
  campaignKpiOptions,
  campaignOwnerOptions,
  campaignStatusToastId,
  campaignTypeLabel,
  defaultCampaignOwner,
  similarCampaign,
  similarCampaignWarning,
} from '@/lib/campaignForm';
import { campaignLateLine, campaignWindowLabel } from '@/lib/campaignListLabels';
import { activeDemoPackId } from '@/lib/demoPack';
import type { AppRole } from '@/lib/rbac';
import CampaignList from '@/pages/CampaignList';
import {
  GO_LIVE_NOT_READY,
  GO_LIVE_STAGE_LABEL,
  transitionBlockReason,
  validateCampaignDraft,
  type CampaignDraft,
} from '@/pages/CampaignDetail';
import { installPageStubs, mountPage } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const nameOf = (id: string) => people.find((p) => p.id === id)?.name;
const campaign = (id: string) => db.campaigns.find((c) => c.id === id)!;
const SPARKLE = 'BRD-001';
const SILK = 'BRD-005';
const BM_HOME = 'STK-G09';
const BM_BEAUTY = 'STK-G08';

describe('CAMP-007: the seed campaigns', () => {
  it('runs on Meridian', () => expect(activeDemoPackId()).toBe(PACK));

  it('gives Sparkle Dish to Brand Manager, Home Care and Silk Hair to Brand Manager, Beauty & Personal Care', () => {
    for (const c of db.campaigns.filter((x) => x.brandId === SPARKLE)) {
      expect(nameOf(c.ownerStakeholderId), c.id).toBe('Brand Manager, Home Care');
    }
    for (const c of db.campaigns.filter((x) => x.brandId === SILK)) {
      expect(nameOf(c.ownerStakeholderId), c.id).toBe('Brand Manager, Beauty & Personal Care');
    }
    expect(db.campaigns.filter((c) => c.brandId === SPARKLE).map((c) => c.id).sort()).toEqual(['CMP-001', 'CMP-009', 'CMP-012', 'CMP-015']);
  });

  it('leaves the PR Manager owning no campaign; the other brands go to the Campaign Manager', () => {
    expect(db.campaigns.filter((c) => nameOf(c.ownerStakeholderId) === 'PR Manager, United States')).toEqual([]);
    for (const id of ['CMP-003', 'CMP-005', 'CMP-011']) {
      expect(nameOf(campaign(id).ownerStakeholderId), id).toBe('Campaign Manager, Meridian Marketing');
    }
  });

  it('plans Silk Hair Winter Repair — US for Nov 16, 2026 – Jan 31, 2027', () => {
    expect(campaign('CMP-013')).toMatchObject({ status: 'Planned', startDate: '2026-11-16', endDate: '2027-01-31' });
    for (const a of db.campaignActivities.filter((x) => x.campaignId === 'CMP-013')) {
      expect(a.status, a.id).toBe('Planned');
      expect(a.startDate >= '2026-11-16' && a.endDate <= '2027-01-31', a.id).toBe(true);
    }
  });

  it("links the Silk Hair US campaigns to the brand's goal GOL-008, never another brand's", () => {
    const edb = getEnterpriseDB(PACK);
    const { records } = getExecutionSeed(PACK);
    const goal = edb.goals.find((g) => g.id === 'GOL-008');
    expect(goal?.title).toBe('Grow repeat purchase among salon-quality hair shoppers');
    for (const id of ['CMP-007', 'CMP-013']) {
      expect(records.find((r) => r.id === id)?.goalId, id).toBe('GOL-008');
    }
    /* No campaign serves another brand's focus area. */
    for (const r of records.filter((x) => x.focusAreaId)) {
      const focus = edb.focusAreas.find((f) => f.id === r.focusAreaId);
      expect(focus?.planBrandId, r.id).toBe(campaign(r.id).brandId);
    }
  });
});

describe('CAMP-002 and CAMP-001: the New campaign choices', () => {
  it('offers exactly the brand campaign team as owners', () => {
    expect(campaignOwnerOptions(people, SPARKLE).map((p) => p.name)).toEqual([
      'Brand Manager, Home Care',
      'Head of Brand, Meridian',
      'Campaign Manager, Meridian Marketing',
    ]);
    expect(campaignOwnerOptions(people, SILK).map((p) => p.name)).toEqual([
      'Brand Manager, Beauty & Personal Care',
      'Head of Brand, Meridian',
      'Campaign Manager, Meridian Marketing',
    ]);
  });

  it('defaults the owner to the signed-in Brand Manager, else the brand own Brand Manager', () => {
    const team = campaignOwnerOptions(people, SPARKLE);
    expect(defaultCampaignOwner(team, BM_HOME)).toBe(BM_HOME);
    expect(defaultCampaignOwner(team, 'STK-001')).toBe(BM_HOME);
  });

  it('names types in sentence case and requires a classification', () => {
    expect(campaignTypeLabel('product-launch')).toBe('Product launch');
    expect(campaignTypeLabel('thought-leadership')).toBe('Thought leadership');
    const draft: CampaignDraft = {
      name: 'x', campaignType: 'seasonal', classification: '', brandId: SILK, businessUnitId: 'BU-BPC',
      regionIds: ['REG-IN'], ownerStakeholderId: BM_BEAUTY, budget: '1', startDate: '2026-12-01', endDate: '2026-12-31', kpiIds: [],
    };
    expect(validateCampaignDraft(draft)).toContain(CLASSIFICATION_REQUIRED);
    expect(validateCampaignDraft({ ...draft, classification: 'Public' })).toEqual([]);
  });
});

describe('CAMP-003 and CAMP-004: goal, duplicates and KPIs', () => {
  it('finds CMP-009 for "Refill Pouch", and ignores the cancelled pilot', () => {
    const hit = similarCampaign('Refill Pouch Q1 relaunch — UK', SPARKLE, 'Sparkle Dish', db.campaigns);
    expect(hit?.id).toBe('CMP-009');
    expect(similarCampaignWarning(hit!)).toBe('A similar campaign exists: CMP-009 Sparkle Dish Refill Pouch Launch — UK (Planned). Continue?');
    expect(similarCampaign('Refill Pouch', SPARKLE, 'Sparkle Dish', db.campaigns)?.id).toBe('CMP-009');
    expect(similarCampaign('Winter sampling', SPARKLE, 'Sparkle Dish', db.campaigns)).toBeNull();
  });

  it("offers a Silk Hair campaign no other brand's KPI", () => {
    const names = campaignKpiOptions(db.kpis, SILK, db.campaigns, db.strategies).map((k) => k.name);
    expect(names).toContain('Repeat purchase rate');
    expect(names).toContain('Trial rate');
    for (const other of ['Glow Pure India gross margin', 'Sparkle Dish UK trade intensity', 'Hearth Tea US trade intensity', 'Brightwash UK gross margin']) {
      expect(names).not.toContain(other);
    }
    expect(names.some((n) => /Trade listing win rate/.test(n))).toBe(false);
  });
});

describe('CAMP-005: the go-live approval (already fixed with WF-012)', () => {
  it('refuses In Approval until focus area, product and KPI are set, and names the stage', () => {
    const ready = { startDate: '2026-12-01', endDate: '2027-01-31', hasPendingApproval: false };
    expect(transitionBlockReason('Planned', 'In Approval', { ...ready, focusAreaMissing: true })).toBe(GO_LIVE_NOT_READY);
    expect(GO_LIVE_NOT_READY).toBe('Set a focus area, product and KPI before asking for approval');
    expect(transitionBlockReason('Planned', 'In Approval', ready)).toBeNull();
    expect(GO_LIVE_STAGE_LABEL).toBe('Campaign go-live approval');
  });
});

describe('CAMP-006 and CAMP-008: list labels and the status toast', () => {
  it('names both years when a window leaves this year, and not otherwise', () => {
    expect(campaignWindowLabel('2026-11-16', '2027-01-31', TODAY)).toBe('Nov 16, 2026 – Jan 31, 2027');
    expect(campaignWindowLabel('2025-11-16', '2026-01-31', TODAY)).toBe('Nov 16, 2025 – Jan 31, 2026');
    expect(campaignWindowLabel('2026-08-01', '2026-11-15', TODAY)).toBe('Aug 1 – Nov 15');
  });

  it('reads CMP-001 as late on its missed peak week', () => {
    const record = getExecutionSeed(PACK).records.find((r) => r.id === 'CMP-001');
    expect(campaignLateLine(campaign('CMP-001'), record, TODAY)).toBe('Late: peak week Oct 14 missed');
    expect(campaignLateLine({ status: 'Completed' }, record, TODAY)).toBeNull();
  });

  it('gives every status toast of a campaign the same id', () => {
    expect(campaignStatusToastId('CMP-017')).toBe(campaignStatusToastId('CMP-017'));
    expect(campaignStatusToastId('CMP-017')).not.toBe(campaignStatusToastId('CMP-001'));
  });
});

describe('On the Meridian campaign list', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const listAs = (personId: string, role: AppRole = 'Brand Manager') => {
    localStorage.setItem('marcomm-user', personId);
    return mountPage(CampaignList, '/campaigns', role);
  };
  const openNew = () => {
    fireEvent.click(screen.getByRole('button', { name: /New campaign/ }));
    return screen.getByRole('dialog');
  };
  const optionsOf = (dialog: HTMLElement, name: string) => {
    fireEvent.keyDown(within(dialog).getByRole('combobox', { name }), { key: 'ArrowDown' });
    const names = screen.getAllByRole('option').map((o) => o.textContent);
    fireEvent.keyDown(screen.getAllByRole('option')[0], { key: 'Escape' });
    return names;
  };

  it('CAMP-002: as Brand Manager, Home Care, Owner offers the three people and defaults to the signed-in person', () => {
    listAs(BM_HOME);
    const dialog = openNew();
    expect(within(dialog).getByRole('combobox', { name: 'Owner' }).textContent).toContain('Brand Manager, Home Care');
    expect(optionsOf(dialog, 'Owner')).toEqual([
      'Brand Manager, Home Care — Brand Manager',
      'Head of Brand, Meridian — Brand Manager',
      'Campaign Manager, Meridian Marketing — Campaign Manager',
    ]);
  });

  it('CAMP-001: as Brand Manager, Beauty & Personal Care, no classification, "Product launch", and no UK', () => {
    listAs(BM_BEAUTY);
    const dialog = openNew();
    expect(within(dialog).getByRole('combobox', { name: 'Classification' }).textContent).toBe('Choose Public or Internal');
    expect(within(dialog).getByText(CLASSIFICATION_REQUIRED)).toBeTruthy();
    expect(within(dialog).getByRole('combobox', { name: 'Type' }).textContent).toBe('Product launch');
    expect(within(dialog).queryByText('GB — United Kingdom')).toBeNull();
    expect(within(dialog).getByText('IN — India')).toBeTruthy();
    expect(within(dialog).getByText('BR — Brazil')).toBeTruthy();
    expect(optionsOf(dialog, 'Classification')).toEqual(['Public', 'Internal']);
  });

  it('CAMP-003: Create waits for the goal, and "Refill Pouch" shows the warning', () => {
    listAs(BM_HOME);
    const dialog = openNew();
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Refill Pouch' } });
    expect(within(dialog).getByTestId('campaign-similar').textContent).toBe(
      'A similar campaign exists: CMP-009 Sparkle Dish Refill Pouch Launch — UK (Planned). Continue?',
    );
    expect(within(dialog).getByText(GOAL_REQUIRED)).toBeTruthy();
    expect((within(dialog).getByRole('button', { name: /Create draft/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(within(dialog).getByRole('combobox', { name: 'Goal' }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: /Replace deep multi-buys/ }));
    expect(within(dialog).queryByText(GOAL_REQUIRED)).toBeNull();
  });

  it('CAMP-006: CMP-001 carries its late line; CMP-013 names both years', () => {
    listAs('STK-007', 'Campaign Manager');
    const row = (name: string) => screen.getByRole('link', { name }).closest('tr') as HTMLElement;
    expect(within(row('Sparkle Dish Multi-buy Season — India')).getByTestId('campaign-late').textContent).toBe('Late: peak week Oct 14 missed');
    expect(within(row('Silk Hair Winter Repair — US')).getByText('Nov 16, 2026 – Jan 31, 2027')).toBeTruthy();
  });
});
