/**
 * XC-003 and XC-019 on Meridian, the instances left after the first rounds.
 *
 * XC-003: the agency sees no money on AdTech and the Scorecard and no org-wide approval
 * count, approver name or SLA breach on the Command center (DASH-003); region grants
 * apply to the Channel strategy plan, the Commerce product feed and the Calendar
 * audience panel (CAL-005); Market intelligence keeps PRP-002 from a Home Care reader.
 *
 * XC-019: a masked field reads one word, "Restricted", on every page and in exports,
 * and a brand the reader does not hold is never "Another brand".
 */

import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { BRAND_OUTSIDE_SCOPE, brandLabel } from '@/data/enterprise/accessUsers';
import { MASK } from '@/data/enterprise/accessMasking';
import { limitRows, scopeDB, type AccessView } from '@/data/enterprise/accessView';
import { ADTECH_ROLE_NOTE } from '@/data/enterprise/adtech';
import { getCommerceSeed, offerRegionId } from '@/data/enterprise/commerce';
import { AGENCY_MASKED_TEXT, MASKED_TEXT } from '@/data/enterprise/scorecard';
import { getSocialSeed } from '@/data/enterprise/social';
import { getPackDB } from '@/data/seed';
import { AGENCY_REVIEW_STAGE, agencyBlockerView } from '@/data/selectors/blockerSelectors';
import { audienceConflicts } from '@/data/selectors/calendarSelectors';
import type { AppRole } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { AGENCY_MASKED_FIELD, MASKED_FIELD } from '@/lib/restricted';
import AdtechPage from '@/pages/AdtechPage';
import AssetLibrary from '@/pages/AssetLibrary';
import CalendarPage from '@/pages/CalendarPage';
import CampaignList from '@/pages/CampaignList';
import ChannelsPage from '@/pages/ChannelsPage';
import CommandCenter from '@/pages/CommandCenter';
import CommercePage from '@/pages/CommercePage';
import MarketIntelligencePage from '@/pages/MarketIntelligencePage';
import PlanningPage from '@/pages/PlanningPage';
import ScorecardPage from '@/pages/ScorecardPage';
import SocialPage from '@/pages/SocialPage';
import { installPageStubs, mountPage } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const whole = getPackDB(PACK);
const INDIA = 'REG-IN';

/* People of the structure, by the ids the access grants seat them under. */
const REGIONAL_INDIA = 'STK-G03';
const FIELD_INDIA = 'STK-G05';
const SUCCESS = 'STK-G07';
const SILK_HAIR_BM = 'STK-G08';
const AGENCY = 'STK-010';

const view = (partial: Partial<AccessView>): AccessView =>
  ({
    role: 'Regional Marketing Lead', userId: REGIONAL_INDIA, restricted: true,
    brandIds: null, businessUnitIds: null, regionIds: null, productIds: null, removed: false,
    ...partial,
  }) as AccessView;

beforeAll(() => installPageStubs());
afterEach(() => {
  cleanup();
  localStorage.clear();
});

const mountAs = (Page: Parameters<typeof mountPage>[0], path: string, role: AppRole, userId: string) => {
  localStorage.setItem('marcomm-user', userId);
  return mountPage(Page, path, role);
};
const text = (container: HTMLElement) => (container.textContent ?? '').replace(/\s+/g, ' ');
/** A money figure in any of the pack's currencies: "€3,786", "$618,128", "€1.5M". */
const MONEY = /[€$£₹]\s?\d/;

describe('XC-003 on Meridian, the agency', () => {
  it('runs on Meridian', () => {
    expect(activeDemoPackId()).toBe(PACK);
  });

  it('AdTech shows no money figure and no internal approvers to Account Director, Saltmarsh Creative', async () => {
    const { container } = mountAs(AdtechPage, '/adtech', 'Agency User', AGENCY);
    await screen.findByRole('heading', { name: 'AdTech & paid media' }, { timeout: 5000 });
    await screen.findByText(/Budget and spend figures are not shown to agencies\./);
    const page = text(container);
    expect(page).not.toMatch(MONEY);
    expect(page).not.toContain(ADTECH_ROLE_NOTE);
    expect(page).not.toMatch(/Paid Media Manager approves budget changes/);
    /* The Media spend tile reads as on Campaign execution. */
    expect(screen.getAllByText(AGENCY_MASKED_FIELD).length).toBeGreaterThan(0);
  });

  it('the Scorecard shows "Restricted for agencies" and no money figure', async () => {
    const { container } = mountAs(ScorecardPage, '/scorecard', 'Agency User', AGENCY);
    await screen.findByRole('heading', { name: 'Scorecard' }, { timeout: 5000 });
    expect((await screen.findAllByText(AGENCY_MASKED_TEXT)).length).toBeGreaterThan(0);
    expect(text(container)).not.toMatch(MONEY);
  });

  it('the Command center names no approver, no SLA breach and no org-wide approval count (DASH-003)', async () => {
    const { container } = mountAs(CommandCenter, '/dashboard', 'Agency User', AGENCY);
    await screen.findByText('Nothing is assigned to you.', undefined, { timeout: 5000 });
    const page = text(container);
    expect(page).not.toMatch(/open across the org/);
    expect(page).not.toMatch(/SLA breached/);
    expect(page).not.toMatch(/Go-live sign-off/i);
    expect(page).not.toContain('Chief Marketing Officer, Meridian');
    expect(screen.queryByRole('link', { name: 'Open approvals' })).toBeNull();
    /* The agency's own blocked deliverable reads in neutral form. */
    expect(page).toContain(AGENCY_REVIEW_STAGE);
  });

  it('reads an approval blocker in neutral form, and a freeze without its incident', () => {
    expect(
      agencyBlockerView({ reason: 'awaiting Go-live sign-off', ownerName: 'Chief Marketing Officer, Meridian', ageDays: 4, slaBreached: true, approvalId: 'APR-1' }),
    ).toEqual({ reason: AGENCY_REVIEW_STAGE, ageDays: 4, slaBreached: false });
    expect(agencyBlockerView({ reason: 'paused by send freeze · Hearth Tea label', ageDays: 2, slaBreached: false })?.reason).toBe('paused by send freeze');
    expect(agencyBlockerView(null)).toBeNull();
  });
});

describe('XC-003 on Meridian, region grants', () => {
  it('Social publishing keeps an India role to India posts, under an India scope line', async () => {
    const posts = getSocialSeed(PACK).posts;
    const kept = limitRows(posts, view({ regionIds: [INDIA] }));
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.length).toBeLessThan(posts.length);
    expect(kept.every((p) => p.regionId === INDIA)).toBe(true);
    mountAs(SocialPage, '/social', 'Regional Marketing Lead', REGIONAL_INDIA);
    expect(await screen.findByText('Scope: All brands · All business units · India', undefined, { timeout: 5000 })).toBeInTheDocument();
  });

  it('the Channel strategy plan holds no UK- or US-only segment for Regional Marketing Lead, India', async () => {
    const { container } = mountAs(ChannelsPage, '/channels?tab=planner', 'Regional Marketing Lead', REGIONAL_INDIA);
    await screen.findByText('Plan for brand', undefined, { timeout: 5000 });
    const page = text(container);
    expect(page).toContain('Sparkle Dish');
    expect(page).not.toContain('Time-pressed household cooks, UK and US');
    expect(page).not.toContain('Refill pouch pre-pilot list, UK');
    /* A segment that reaches India stays. */
    expect(page).toContain('Household purchasers, India, UK and US');
  });

  it('places each catalogue offer in the market its SKU names', () => {
    const regions = whole.regions.map((r) => r.id);
    expect(offerRegionId('SKU-SH-IN-250', regions)).toBe('REG-IN');
    expect(offerRegionId('SKU-SH-BR-300', regions)).toBe('REG-BR');
    expect(offerRegionId('SKU-LUM-STD', regions)).toBeUndefined();
    const silk = getCommerceSeed(PACK).catalogue.filter((c) => c.productId === 'PRD-SH-SHP');
    expect(silk.map((c) => [c.sku, c.regionId])).toEqual([
      ['SKU-SH-IN-250', 'REG-IN'],
      ['SKU-SH-BR-300', 'REG-BR'],
      ['SKU-SH-US-355', 'REG-US'],
    ]);
  });

  it('Commerce product feeds show Field and Store Team, India Modern Trade only SKU-SH-IN-250', async () => {
    mountAs(CommercePage, '/commerce?tab=catalogue', 'Field and Store Team', FIELD_INDIA);
    expect(await screen.findByText('SKU-SH-IN-250', undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByText('SKU-SH-BR-300')).toBeNull();
    expect(screen.queryByText('SKU-SH-US-355')).toBeNull();
    expect(screen.queryByText(/Silk Hair Repair Shampoo 300 ml, Brazil/)).toBeNull();
  });

  it('lists each conflicting activity once, and only audiences in the reader\'s regions (CAL-005)', async () => {
    const india = scopeDB(whole, view({ regionIds: [INDIA] }), PACK);
    const conflicts = audienceConflicts(india, {}, '2026-10-01', '2026-10-31');
    const held = new Set(india.audiences.map((a) => a.id));
    for (const c of conflicts) {
      expect(held.has(c.audienceId), c.audienceId).toBe(true);
      const labels = c.items.map((i) => i.label);
      expect(new Set(labels).size, labels.join(', ')).toBe(labels.length);
    }
    /* PLAN-008: the Field and Store Team is store scoped now and no longer sees the social
       and email activities, so the India region reader here is the Regional Marketing Lead. */
    const { container } = mountAs(CalendarPage, '/calendar', 'Regional Marketing Lead', REGIONAL_INDIA);
    await screen.findByText(/audience conflicts? in view/, undefined, { timeout: 5000 });
    expect(text(container)).toContain('is targeted by Repair routine social, Repair routine email series (');
  });

  it('Market intelligence keeps the Beauty & Personal Care proposal from the Customer Success Manager (PRP-002)', async () => {
    const { container } = mountAs(MarketIntelligencePage, '/market?tab=refinement', 'Customer Success Manager', SUCCESS);
    await screen.findByText('PRP-001', undefined, { timeout: 5000 });
    const page = text(container);
    expect(page).not.toContain('PRP-002');
    expect(page).not.toContain('Beauty & Personal Care penetration estimate');
  });
});

describe('XC-019 on Meridian, one word for a masked field', () => {
  it('is "Restricted" in the shared mask, the module labels and the agency form', () => {
    expect(MASKED_FIELD).toBe('Restricted');
    expect(MASK).toBe(MASKED_FIELD);
    expect(MASKED_TEXT).toBe(MASKED_FIELD);
    expect(AGENCY_MASKED_FIELD).toBe('Restricted for agencies');
  });

  it('reads the same on Campaigns and Planning for Regional Marketing Lead, India', async () => {
    const campaigns = mountAs(CampaignList, '/campaigns', 'Regional Marketing Lead', REGIONAL_INDIA);
    expect((await screen.findAllByText(MASKED_FIELD, undefined, { timeout: 5000 })).length).toBeGreaterThan(0);
    expect(text(campaigns.container)).not.toContain('••••••');
    cleanup();
    const planning = mountAs(PlanningPage, '/planning', 'Regional Marketing Lead', REGIONAL_INDIA);
    expect((await screen.findAllByText(MASKED_FIELD, undefined, { timeout: 5000 })).length).toBeGreaterThan(0);
    expect(text(planning.container)).not.toContain('••••••');
  });

  it('never names a brand the reader does not hold "Another brand"', () => {
    const silkOnly = whole.brands.filter((b) => b.id === 'BRD-005');
    expect(brandLabel(silkOnly, 'BRD-003')).toBe(BRAND_OUTSIDE_SCOPE);
    expect(brandLabel(silkOnly, 'BRD-005')).toBe('Silk Hair');
    expect(brandLabel(silkOnly, 'BRD-999')).toBe('BRD-999');
  });

  it('the Asset library brand column has no "Another brand" for Brand Manager, Beauty & Personal Care', async () => {
    const { container } = mountAs(AssetLibrary, '/assets', 'Brand Manager', SILK_HAIR_BM);
    await screen.findByRole('heading', { name: 'Asset library' }, { timeout: 5000 });
    expect(text(container)).not.toMatch(/another brand/i);
  });
});
