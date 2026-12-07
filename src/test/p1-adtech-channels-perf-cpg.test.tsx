/**
 * P1/P2 wave on Meridian: AdTech (ADT-001 to ADT-010), Channel strategy (CHAN-003, 004,
 * 005, 007, 010), Attribution (ATTR-005 to ATTR-008) and Performance (PERF-001 to PERF-005).
 * Each Check is proved on the rule, then where it shows, on the page as the role it names.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { inputSetLabel } from '@/components/attribution/format';
import { getEnterpriseDB } from '@/data/enterprise';
import { routablePeople } from '@/data/enterprise/access';
import { brandLabel } from '@/data/enterprise/accessUsers';
import {
  activationBlockers, agencyBuysMedia, budgetChangeWaitsOn, budgetRequestText, campaignMediaBooking, canEditControls,
  canPauseLine, canRetryUpload, decideBudgetChange, decisionLine, getAdtechSeed, mediaBookedByCampaign, resumeNotices,
  type AdtechAccess, type BudgetChange, type MediaLine,
} from '@/data/enterprise/adtech';
import { runSignoffNames } from '@/data/enterprise/attribution';
import { getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import { canEditLine, getChannelsSeed } from '@/data/enterprise/channels';
import { feedsOfModule } from '@/data/enterprise/externalSources';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { Stakeholder } from '@/data/types';
import { canSeeBudgetLine, canSeeMediaMoney } from '@/lib/budgetAccess';
import { orgRoleOf } from '@/lib/orgRoles';
import { canSeeNav } from '@/lib/rbac';
import AdtechPage from '@/pages/AdtechPage';
import ChannelsPage from '@/pages/ChannelsPage';
import PerformancePage from '@/pages/PerformancePage';
import { installPageStubs, mountPage } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const edb = getEnterpriseDB(PACK);
const people = routablePeople(PACK);
const byName = (name: string): Stakeholder => {
  const found = people.find((p) => p.name === name);
  if (!found) throw new Error(`No ${name} on Meridian`);
  return found;
};
const cmo = byName('Chief Marketing Officer, Meridian');
const campaignManager = byName('Campaign Manager, Meridian Marketing');
const paidMedia = byName('Paid Media Lead, Meridian');
const vpDigital = byName('VP of Digital Marketing, Meridian');
const agencyDirector = byName('Account Director, Saltmarsh Creative');
const brandName = (id: string) => brandLabel(db.brands, id);
const SILK = db.brands.find((b) => b.name === 'Silk Hair')?.id as string;
const SPARKLE = db.brands.find((b) => b.name === 'Sparkle Dish')?.id as string;
const accessOf = (p: Stakeholder): AdtechAccess => ({ role: p.role, actorBrandIds: p.brandIds, agency: null });
const adtech = getAdtechSeed(PACK);
const channels = getChannelCreativeSeed(PACK).channels;
const channelNamed = (name: string) => channels.find((c) => c.name === name) as (typeof channels)[number];
const silkLine = adtech.lines.find((l) => l.brandId === SILK && l.status === 'Active') as MediaLine;
const pending = (over: Partial<BudgetChange> = {}): BudgetChange => ({
  id: 'MBC-T01', lineId: silkLine.id, brandId: SILK, fromAmount: silkLine.budget, toAmount: silkLine.budget + 210,
  reason: 'Festive weekend demand', requestedBy: campaignManager.id, requestedOn: DEMO_NOW_ISO, status: 'Pending', ...over,
} as BudgetChange);

describe('AdTech, on the rules', () => {
  it('ADT-001: a waiting change is in the Paid Media Lead\'s queue with the requester; the VP and CMO only after 48 h', () => {
    const change = pending();
    expect(budgetChangeWaitsOn(change, paidMedia, people, DEMO_NOW_ISO)).toBe(true);
    expect(budgetChangeWaitsOn(change, vpDigital, people, DEMO_NOW_ISO)).toBe(false);
    expect(budgetChangeWaitsOn(change, cmo, people, DEMO_NOW_ISO)).toBe(false);
    const later = new Date(Date.parse(DEMO_NOW_ISO) + 49 * 3_600_000).toISOString();
    expect(budgetChangeWaitsOn(change, cmo, people, later)).toBe(true);
    expect(budgetRequestText(change, silkLine.name, 'EUR', people)).toMatch(/, requested by Campaign Manager, Meridian Marketing\.$/);
  });

  it('ADT-002: a rejection needs a reason, and the line then names the decider and the reason', () => {
    const input = {
      change: pending(), line: silkLine, access: accessOf(paidMedia), actorId: paidMedia.id,
      ctx: { channelLines: getChannelsSeed(PACK).lines, mediaLines: adtech.lines, changes: [] }, currency: 'EUR', people, existingIds: [], at: DEMO_NOW_ISO,
    };
    const bare = decideBudgetChange({ ...input, decision: 'Rejected', note: '' });
    expect(bare.ok).toBe(false);
    const done = decideBudgetChange({ ...input, decision: 'Rejected', note: 'Hold until the festive read-out' });
    if (done.ok === false) throw new Error(done.error);
    expect(decisionLine(done.patch, (id) => people.find((p) => p.id === id)?.name ?? id))
      .toMatch(/^Decided by Paid Media Lead, Meridian, .+: rejected: Hold until the festive read-out$/);
  });

  it('ADT-004: no Meridian line buys account-based ads', () => {
    expect(adtech.lines.some((l) => l.buyType === 'Account-based ads')).toBe(false);
  });

  it('ADT-005: each campaign with AdTech lines holds its whole media booking on them', () => {
    const booked = mediaBookedByCampaign(PACK);
    const withLines = new Set(adtech.lines.map((l) => l.campaignId));
    for (const campaignId of withLines) {
      const booking = campaignMediaBooking(campaignId, adtech.lines, booked.get(campaignId) ?? 0, 'EUR');
      if (booking) expect(booking.unplaced, campaignId).toBe(0);
    }
    /* Data note: CMP-008 (Approved, not live) books media on Planning and has no AdTech line yet. */
    expect(withLines.has('CMP-008')).toBe(false);
  });

  it('ADT-006: the Media Buyer reads line money (spend, budget, cap) but not the channel plan', () => {
    expect(canSeeMediaMoney('Media Buyer')).toBe(true);
    expect(canSeeBudgetLine('Media Buyer')).toBe(false);
  });

  it('ADT-007: the Paid Media Lead pauses and retries on its brands', () => {
    expect(canPauseLine(accessOf(paidMedia), silkLine)).toBe(true);
    expect(canRetryUpload(accessOf(paidMedia), SPARKLE)).toBe(true);
  });

  it('ADT-008: the Media Buyer is titled for the lines it buys', () => {
    expect(people.some((p) => p.name === 'Media Buyer, Programmatic & Retail Media')).toBe(true);
    expect(people.some((p) => p.name.includes('Out-of-Home'))).toBe(false);
  });

  it('ADT-009: a creative agency changes nothing; a media agency still controls its campaigns; a resume is told', () => {
    const saltmarsh = db.agencies.find((a) => a.name === 'Saltmarsh Creative');
    expect(agencyBuysMedia(saltmarsh)).toBe(false);
    expect(agencyBuysMedia({ capabilities: ['media-buying', 'paid-social'] })).toBe(true);
    const agency = { agencyId: 'AGY-001', agencyName: 'Saltmarsh Creative', campaignIds: new Set([silkLine.campaignId]), activityIds: new Set<string>(), contentIds: new Set<string>(), assetIds: new Set<string>() };
    const base: AdtechAccess = { role: 'Agency User', actorBrandIds: agencyDirector.brandIds, agency };
    expect(canEditControls({ ...base, agencyBuysMedia: false }, silkLine)).toBe(false);
    expect(canPauseLine({ ...base, agencyBuysMedia: false }, silkLine)).toBe(false);
    expect(canEditControls({ ...base, agencyBuysMedia: true }, silkLine)).toBe(true);
    const told = resumeNotices({ line: silkLine, actorId: paidMedia.id, people, existingIds: [], at: DEMO_NOW_ISO });
    expect(told.length).toBeGreaterThan(0);
    expect(told.every((n) => n.message === `Paid Media Lead, Meridian resumed ${silkLine.name}.`)).toBe(true);
    expect(told.some((n) => n.recipientStakeholderId === paidMedia.id)).toBe(false);
  });

  it('ADT-010: a line on a campaign that is not live says what it waits for', () => {
    const draft = db.campaigns.find((c) => c.status === 'Draft') ?? { name: 'Glow Pure Lightweight Serum Launch — India', status: 'Draft' as const };
    const blockers = activationBlockers({ ...silkLine, budget: 100 }, {
      campaign: { name: draft.name, status: draft.status }, rule: null, ctx: { channelLines: [], mediaLines: [] }, currency: 'EUR',
    });
    expect(blockers[0]).toBe(`Starts when ${draft.name} goes live (now: ${draft.status}).`);
    expect(blockers).toContain('No program rule covers this campaign: ask the Paid Media Lead.');
  });
});

describe('Channel strategy and Attribution, on the rules', () => {
  it('CHAN-007 (partly): the Meridian register has no account-based marketing, webinars or analyst relations; trade shows stay', () => {
    const names = channels.map((c) => c.name);
    expect(names).not.toContain('Account-based marketing');
    expect(names).not.toContain('Webinars');
    expect(names).not.toContain('Analyst relations');
    expect(channelNamed('Trade shows').applies).toBe('both');
    expect(getChannelsSeed(PACK).lines.some((l) => l.channelId === 'CHP-007')).toBe(false);
  });

  it('CHAN-010: the Paid Media Manager opens /channels and edits only paid media lines of its brands', () => {
    expect(canSeeNav('Paid Media Manager', 'channels', PACK)).toBe(true);
    const social = channelNamed('Paid and organic social');
    const web = channelNamed('Corporate web');
    expect(canEditLine(paidMedia.role, social, paidMedia.id, SPARKLE, paidMedia.brandIds)).toBe(true);
    expect(canEditLine(paidMedia.role, web, paidMedia.id, SPARKLE, paidMedia.brandIds)).toBe(false);
    const other = db.brands.find((b) => !paidMedia.brandIds.includes(b.id))?.id as string;
    expect(canEditLine(paidMedia.role, social, paidMedia.id, other, paidMedia.brandIds)).toBe(false);
  });

  it('ATTR-005: the run steps name the CMO and the Chief Executive acting as CFO', () => {
    expect(runSignoffNames(people)).toEqual({
      director: 'Chief Marketing Officer, Meridian',
      finance: 'Chief Executive, Meridian Consumer Group (acting as CFO)',
    });
  });

  it('ATTR-006: a whole-brand input set reads "<brand>, all products"; a product set names its brand once', () => {
    expect(inputSetLabel({ brandId: SPARKLE, productId: '', name: 'Sparkle Dish' }, brandName)).toBe('Sparkle Dish, all products');
    expect(inputSetLabel({ brandId: SILK, productId: 'PRD-X', name: 'Silk Hair Repair Ritual' }, brandName)).toBe('Silk Hair Repair Ritual');
  });

  it('ATTR-007: the SEO Manager\'s limit reads "own brands"', () => {
    expect(orgRoleOf('SEO Manager')?.limits).toEqual(['Reads attribution and digital analytics for own brands.']);
  });

  it('ATTR-008: the Attribution strip lists web analytics and the tag manager', () => {
    const tools = feedsOfModule('M8.1', PACK).map((f) => f.tool);
    expect(tools).toEqual(expect.arrayContaining(['web-analytics', 'tag-manager']));
  });

  it('PERF-005: the listing KPI has its name, an owner and results', () => {
    const kpi = db.kpis.find((k) => k.id === 'KPI-007');
    expect(kpi?.name).toBe('New listings secured (% of target SKUs listed)');
    expect(kpi?.ownerStakeholderId).toBe('STK-G04');
    expect(db.metricResults.some((m) => m.metricKey === kpi?.metricKey)).toBe(true);
  });

  it('PERF-002: the Performance Marketing Analyst reads media spend', () => {
    expect(canSeeMediaMoney('Performance Marketing Analyst')).toBe(true);
  });
});

describe('on the pages', () => {
  const signInAs = (who: Stakeholder) => {
    localStorage.setItem('marcomm-user', who.id);
    return who.role;
  };
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('ADT-001: as Paid Media Lead a waiting change names its requester', async () => {
    mountPage(AdtechPage, '/adtech?tab=budgets', signInAs(paidMedia));
    const requesters = await screen.findAllByTestId('budget-change-requester');
    expect(requesters[0].textContent).toMatch(/^Requested by .+/);
  });

  it('ADT-009: as Account Director, Saltmarsh Creative the monitor is view only and offers no Simulate next day', async () => {
    mountPage(AdtechPage, '/adtech?tab=monitor', signInAs(agencyDirector));
    expect((await screen.findAllByText('View only')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^(Pause|Resume) / })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Simulate next day' })).not.toBeInTheDocument();
  });

  it('ADT-010: as CMO, Start on a line whose campaign is not live is disabled and says why', async () => {
    mountPage(AdtechPage, '/adtech?tab=budgets', signInAs(cmo));
    const hints = await screen.findAllByTestId('start-blocker');
    const draftHint = hints.find((h) => /^Starts when .+ goes live \(now: [^)]+\)\.$/.test(h.textContent ?? ''));
    expect(draftHint).toBeDefined();
    const button = draftHint?.parentElement?.querySelector('button');
    expect(button).toBeDisabled();
  });

  it('CHAN-003 and CHAN-004: the CMO is asked to approve; others read who it waits on; the approver line says "budget approver"', async () => {
    mountPage(ChannelsPage, `/channels?tab=split&brand=${SPARKLE}`, signInAs(cmo));
    expect(await screen.findByRole('tab', { name: /^Budget split \(\d+ to approve\)$/ })).toBeInTheDocument();
    expect(screen.getByText(/as budget approver\./)).toBeInTheDocument();
    expect(screen.queryByText(/demand generation director/)).not.toBeInTheDocument();
    cleanup();
    mountPage(ChannelsPage, `/channels?tab=split&brand=${SPARKLE}`, signInAs(campaignManager));
    expect(await screen.findByRole('tab', { name: /^Budget split \(\d+ waiting on Chief Marketing Officer, Meridian\)$/ })).toBeInTheDocument();
  });

  it('CHAN-005: the Sparkle Dish split states the allocation and what is not yet split', async () => {
    mountPage(ChannelsPage, `/channels?tab=split&brand=${SPARKLE}`, signInAs(cmo));
    expect((await screen.findByTestId('split-allocation')).textContent)
      .toMatch(/^€[\d,]+ of the €[\d,]+ Sparkle Dish allocation is split by channel; €[\d,]+ is not yet split\.$/);
  });

  it('CHAN-007 (partly): the register has no "Applies to" column and no B2B-only channel', async () => {
    mountPage(ChannelsPage, '/channels?tab=register', signInAs(cmo));
    expect(await screen.findByText('Trade shows')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /Applies to/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Account-based marketing')).not.toBeInTheDocument();
  });

  it('CHAN-010: as Paid Media Lead, Edit split is offered on Paid and organic social, not on Corporate web', async () => {
    mountPage(ChannelsPage, `/channels?tab=split&brand=${SPARKLE}`, signInAs(paidMedia));
    expect(await screen.findByRole('button', { name: 'Edit split for Paid and organic social' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit split for Corporate web' })).not.toBeInTheDocument();
  });

  it('PERF-003 and PERF-004: the VP of Digital Marketing opens on its digital KPIs, "Show all KPIs" lists every one, and no raw metric code shows', async () => {
    mountPage(PerformancePage, '/performance', signInAs(vpDigital));
    const toggle = await screen.findByRole('button', { name: 'Show all KPIs' }, { timeout: 5_000 });
    const showing = () => (toggle.closest('p')?.textContent ?? '');
    expect(showing()).toMatch(/^Showing 5 of 5 KPIs for your role, of \d+ in scope\./);
    expect(screen.getByRole('button', { name: 'Open Share of voice' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open Glow Pure India gross margin' })).not.toBeInTheDocument();
    fireEvent.click(toggle);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Open Glow Pure India gross margin' })).toBeInTheDocument());
    for (const code of ['gp in', 'sd gb', 'ht us', 'bw gb']) expect(screen.queryByText(new RegExp(`\\b${code}\\b`, 'i'))).not.toBeInTheDocument();
  });

  it('PERF-001 and PERF-002: as Performance Marketing Analyst the cost table reads per purchase, with no CPL or CAC, and spend in €', async () => {
    mountPage(PerformancePage, '/performance', signInAs(byName('Performance Marketing Analyst, Meridian')));
    const header = await screen.findByRole('columnheader', { name: 'Cost per purchase' }, { timeout: 5_000 });
    const table = header.closest('table') as HTMLElement;
    expect(within(table).queryByRole('columnheader', { name: 'CPL' })).not.toBeInTheDocument();
    expect(within(table).queryByRole('columnheader', { name: 'CAC' })).not.toBeInTheDocument();
    expect(within(table).getAllByText(/^€[\d,]+$/).length).toBeGreaterThan(0);
  });
});
