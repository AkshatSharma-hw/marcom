/**
 * WF-010 Media line and audience, on Meridian. The entry's Check, walked step by step as the
 * roles it names: the Campaign Manager asks for more budget on Silk Hair Repair Ritual — India
 * programmatic; the Paid Media Manager (Paid Media Lead) finds it in the bell and in Approvals
 * with the requester named, cannot reject it without a reason, and decides it; the Media Buyer
 * pauses a line only with a reason, and the Paid Media Manager and the Campaign Manager are
 * told. ADT-005: every campaign's media lines sum to its plan booking in € (the channel plan
 * approves enough on the four that booked more, WF-010); ADT-006: the Media Buyer reads its line money; PERF-001/002:
 * Performance shows spend, conversions, cost per purchase and ROAS to the Performance
 * Marketing Analyst, and Attribution its spend.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NotificationPopover } from '@/components/marcomm/NotificationPopover';
import { routablePeople } from '@/data/enterprise/access';
import {
  ADTECH_COLLECTIONS, BUY_CHANNEL_KIND, PAUSE_REASON_REQUIRED, REJECT_REASON_REQUIRED, bidChangeNotices, budgetChangeWaitsOn,
  budgetRequestNotices, campaignMediaBooking, campaignMediaReturn, canEditControls, decideBudgetChange, getAdtechSeed,
  mediaBookedByCampaign, pauseLine, planBudgetChange, validateBudgetChange,
  type AdtechAccess, type BudgetChange, type BudgetContext, type MediaLine,
} from '@/data/enterprise/adtech';
import { getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import { approvedMaximum, getChannelsSeed } from '@/data/enterprise/channels';
import { canSeeBudgetLine, canSeeMediaMoney } from '@/lib/budgetAccess';
import AttributionPage from '@/pages/AttributionPage';
import PerformancePage from '@/pages/PerformancePage';
import { getEnterpriseDB } from '@/data/enterprise';
import { currencyOf } from '@/data/enterprise/scorecard';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { Notification, Stakeholder } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import AdtechPage from '@/pages/AdtechPage';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const people = routablePeople(PACK);
const byName = (name: string): Stakeholder => {
  const found = people.find((p) => p.name === name);
  if (!found) throw new Error(`No ${name} on Meridian`);
  return found;
};
const campaignManager = byName('Campaign Manager, Meridian Marketing');
const paidMedia = byName('Paid Media Lead, Meridian');
const buyer = byName('Media Buyer, Programmatic & Retail Media');
const vpDigital = byName('VP of Digital Marketing, Meridian');
const cmo = byName('Chief Marketing Officer, Meridian');

const seed = getAdtechSeed(PACK);
const LINE_NAME = 'Silk Hair Repair Ritual — India programmatic';
const line = seed.lines.find((l) => l.name === LINE_NAME) as MediaLine;
const currency = currencyOf([line.brandId], getEnterpriseDB());
const ctx: BudgetContext = { channelLines: getChannelsSeed(PACK).lines, mediaLines: seed.lines, changes: seed.budgetChanges };
const TO = 1800;
const euro = (n: number) => `€${n.toLocaleString('en-GB')}`;
const hoursAfter = (day: string, hours: number) => new Date(Date.parse(`${day}T00:00:00Z`) + hours * 3_600_000).toISOString();
const GIVE_A_REASON = 'Give a reason. It is kept on the record and sent to the person affected.';
const accessOf = (p: Stakeholder): AdtechAccess => ({ role: p.role, actorBrandIds: p.brandIds, agency: null });

const request = (to = TO): BudgetChange =>
  planBudgetChange({
    id: 'MBC-900', line, toAmount: to, reason: 'Repair Ritual is converting ahead of plan.', role: campaignManager.role, actorId: campaignManager.id,
    hasBudgetApprover: true,
  }, DEMO_NOW_ISO.slice(0, 10)).change;

const decide = (who: Stakeholder, decision: 'Approved' | 'Rejected', note = '', change = request()) =>
  decideBudgetChange({
    change, line, decision, note, access: accessOf(who), actorId: who.id, ctx, currency, people, existingIds: [], at: DEMO_NOW_ISO,
  });

describe('WF-010: the chain, rule by rule', () => {
  it('runs on Meridian, in euros, with the roles the entry names', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(currency).toBe('EUR');
    expect([campaignManager.role, paidMedia.role, buyer.role]).toEqual(['Campaign Manager', 'Paid Media Manager', 'Media Buyer']);
    expect(line.brandId).toBe(buyer.brandIds[0]);
    expect(paidMedia.brandIds).toContain(line.brandId);
  });

  it('step 2: each Silk Hair Repair Ritual — India line is funded from its own paid channel (ADT-003)', () => {
    const { channels } = getChannelCreativeSeed(PACK);
    const ritual = seed.lines.filter((l) => l.name.startsWith('Silk Hair Repair Ritual — India'));
    expect(ritual.length).toBeGreaterThan(1);
    for (const l of ritual) expect(channels.find((c) => c.id === l.channelId)?.kind, l.id).toBe(BUY_CHANNEL_KIND[l.buyType]);
  });

  it('step 3: the Campaign Manager\'s request waits on the Paid Media Manager, who is told with the requester named', () => {
    expect(validateBudgetChange({ amount: String(TO), reason: 'More reach' }, line, 0, ctx, currency)).toEqual({});
    const change = request();
    expect(change.status).toBe('Pending');
    const notices = budgetRequestNotices({ change, line, currency, people, existingIds: [], at: DEMO_NOW_ISO });
    expect(notices.map((n) => [n.recipientStakeholderId, n.message])).toEqual([
      [paidMedia.id, `Budget change waiting: ${LINE_NAME} ${euro(line.budget)} → €1,800, requested by Campaign Manager, Meridian Marketing.`],
    ]);
    expect(notices[0].id.startsWith('NTF-ADT-ASK-')).toBe(true);
  });

  it('step 3: the VP of Digital Marketing and the CMO see it only after 48 hours; nobody sees their own', () => {
    const change = request();
    expect(budgetChangeWaitsOn(change, paidMedia, people, DEMO_NOW_ISO)).toBe(true);
    for (const vp of [vpDigital, cmo]) {
      expect(budgetChangeWaitsOn(change, vp, people, DEMO_NOW_ISO), vp.name).toBe(false);
      expect(budgetChangeWaitsOn(change, vp, people, hoursAfter(change.requestedOn, 48)), vp.name).toBe(true);
    }
    expect(budgetChangeWaitsOn(change, campaignManager, people, DEMO_NOW_ISO)).toBe(false);
    expect(budgetChangeWaitsOn(change, buyer, people, DEMO_NOW_ISO)).toBe(false);
  });

  it('step 4: a rejection without a reason is blocked; the requester never decides their own', () => {
    expect(decide(paidMedia, 'Rejected')).toEqual({ ok: false, error: REJECT_REASON_REQUIRED });
    expect(decide(paidMedia, 'Rejected', '   ')).toEqual({ ok: false, error: REJECT_REASON_REQUIRED });
    expect(decide(campaignManager, 'Approved').ok).toBe(false);
    expect(decide(buyer, 'Approved').ok).toBe(false);
  });

  it('step 4: a rejection keeps the reason and tells the requester and the Media Buyer', () => {
    const outcome = decide(paidMedia, 'Rejected', 'Hold until the November read-out');
    if (outcome.ok === false) throw new Error(outcome.error);
    expect(outcome.patch).toMatchObject({ status: 'Rejected', decidedBy: paidMedia.id, decisionNote: 'Hold until the November read-out' });
    expect(outcome.linePatch).toBeUndefined();
    expect(outcome.notices.map((n) => [n.recipientStakeholderId, n.message])).toEqual([
      [campaignManager.id, `Budget change on ${LINE_NAME} (${euro(line.budget)} → €1,800) was rejected by Paid Media Lead, Meridian: Hold until the November read-out.`],
      [buyer.id, `Budget change on ${LINE_NAME} (${euro(line.budget)} → €1,800) was rejected by Paid Media Lead, Meridian: Hold until the November read-out.`],
    ]);
  });

  it('step 4: an approval moves the line and names the decider and the date', () => {
    const outcome = decide(paidMedia, 'Approved');
    if (outcome.ok === false) throw new Error(outcome.error);
    expect(outcome.linePatch).toEqual({ budget: TO });
    expect(outcome.notices[0].message).toBe(`Budget change approved: ${LINE_NAME} now €1,800 (was ${euro(line.budget)}), by Paid Media Lead, Meridian, Oct 31, 2026.`);
    expect(decide(paidMedia, 'Approved', '', { ...request(), status: 'Approved' }).ok).toBe(false);
  });

  it('step 5: the Media Buyer pauses only with a reason, and the Paid Media Manager and the Campaign Manager are told', () => {
    expect(canEditControls(accessOf(buyer), line)).toBe(true);
    const base = { line, access: accessOf(buyer), actorId: buyer.id, people, existingIds: [], at: DEMO_NOW_ISO };
    expect(pauseLine({ ...base, reason: '' })).toEqual({ ok: false, error: PAUSE_REASON_REQUIRED });
    const outcome = pauseLine({ ...base, reason: 'Frequency is past the cap in Mumbai' });
    if (outcome.ok === false) throw new Error(outcome.error);
    expect(outcome.patch).toEqual({ status: 'Paused', pauseReason: 'Frequency is past the cap in Mumbai' });
    expect(outcome.notices.map((n) => [n.recipientStakeholderId, n.message])).toEqual([
      [paidMedia.id, `Media Buyer, Programmatic & Retail Media paused ${LINE_NAME}: Frequency is past the cap in Mumbai.`],
      [campaignManager.id, `Media Buyer, Programmatic & Retail Media paused ${LINE_NAME}: Frequency is past the cap in Mumbai.`],
    ]);
    expect(pauseLine({ ...base, access: accessOf(byName('Performance Marketing Analyst, Meridian')), reason: 'x' }).ok).toBe(false);
  });

  it('step 5: a bid change tells the same two people, and an unchanged bid tells no one', () => {
    const base = { line, currency, actorId: buyer.id, people, existingIds: [], at: DEMO_NOW_ISO };
    const notices = bidChangeNotices({ ...base, toBid: 12 });
    const from = line.bidAmount.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    expect(notices.map((n) => n.recipientStakeholderId)).toEqual([paidMedia.id, campaignManager.id]);
    expect(notices[0].message).toBe(`Media Buyer, Programmatic & Retail Media changed bid on ${LINE_NAME}: €${from} → €12.00 CPM.`);
    expect(bidChangeNotices({ ...base, toBid: line.bidAmount })).toEqual([]);
  });

  it('step 7: conversions on the line are credited to its own channel (ADT-003)', () => {
    const ritual = seed.conversions.filter((c) => c.lineId === line.id);
    for (const c of ritual) expect(c.channelId, c.id).toBe(line.channelId);
  });

  it('step 2 (ADT-005): Silk Hair Repair Ritual — India media lines sum to its plan booking, in €', () => {
    const booked = mediaBookedByCampaign(PACK);
    const ritual = seed.lines.filter((l) => l.campaignId === line.campaignId);
    const booking = campaignMediaBooking(line.campaignId, seed.lines, booked.get(line.campaignId) ?? 0, currency);
    expect(booking).not.toBeNull();
    /* Planning holds the booking in USD and shows it in euros at the one rate. */
    expect(booking?.booked).toBe(Math.round((booked.get(line.campaignId) ?? 0) / 1.071));
    expect(ritual.reduce((n, l) => n + l.budget, 0)).toBe(booking?.booked);
    expect(booking?.unplaced).toBe(0);
  });

  it('step 2 (ADT-005): every campaign\'s lines add up to its booking, each line within 80% of its approved channel', () => {
    const booked = mediaBookedByCampaign(PACK);
    const plan = getChannelsSeed(PACK).lines;
    const checked: string[] = [];
    for (const campaignId of new Set(seed.lines.map((l) => l.campaignId))) {
      const own = seed.lines.filter((l) => l.campaignId === campaignId);
      const booking = campaignMediaBooking(campaignId, seed.lines, booked.get(campaignId) ?? 0, currencyOf([own[0].brandId], getEnterpriseDB()));
      if (!booking) continue;
      checked.push(campaignId);
      expect(booking.onLines, campaignId).toBe(booking.booked);
      expect(booking.unplaced, campaignId).toBe(0);
      for (const l of own) {
        const sharing = seed.lines.filter((x) => x.brandId === l.brandId && x.channelId === l.channelId).length;
        expect(l.budget, l.id).toBeLessThanOrEqual(Math.floor((approvedMaximum(plan, l.brandId, l.channelId) * 0.8) / sharing));
      }
    }
    /* The four that booked more than their channels held until the plan approved more (WF-010). */
    expect(checked).toEqual(expect.arrayContaining(['CMP-001', 'CMP-002', 'CMP-003', 'CMP-015']));
  });

  it('step 2 (ADT-005): the four over-booked campaigns now sit on their lines, in €', () => {
    const booked = mediaBookedByCampaign(PACK);
    const onLines = (campaignId: string) => seed.lines.filter((l) => l.campaignId === campaignId).reduce((n, l) => n + l.budget, 0);
    /* Held USD 10,000, 10,752, 10,000 and 57,806, shown at the one rate. */
    expect(Object.fromEntries(['CMP-001', 'CMP-015', 'CMP-002', 'CMP-003'].map((id) => [id, [booked.get(id), onLines(id)]]))).toEqual({
      'CMP-001': [10_000, 9_337],
      'CMP-015': [10_752, 10_039],
      'CMP-002': [10_000, 9_337],
      'CMP-003': [57_806, 53_974],
    });
  });

  it('step 5 (ADT-006): the Media Buyer reads its line money in €; campaign and plan budgets stay masked', () => {
    expect(canSeeMediaMoney(buyer.role)).toBe(true);
    expect(canSeeBudgetLine(buyer.role)).toBe(false);
    expect(canSeeMediaMoney(byName('Performance Marketing Analyst, Meridian').role)).toBe(true);
  });

  it('step 7 (PERF-001): each live Silk Hair Repair Ritual — India campaign return reads spend, purchases, cost per purchase and ROAS', () => {
    const edb = getEnterpriseDB();
    const media = campaignMediaReturn(line.campaignId, {
      lines: seed.lines, facts: seed.dailyFacts, conversions: seed.conversions, heldPerUnit: () => 1.071,
    });
    expect(media.spend).toBeGreaterThan(0);
    expect(media.conversions).toBe(seed.conversions.filter((c) => c.campaignId === line.campaignId).length);
    expect(media.costPerPurchase).toBeCloseTo(media.spend / media.conversions, 6);
    expect(media.roas).toBeCloseTo(media.value / media.spend, 6);
    expect(media.roas ?? 0).toBeGreaterThan(1);
    expect(currencyOf([line.brandId], edb)).toBe('EUR');
  });
});

describe('WF-010 on the pages', () => {
  const signInAs = (who: Stakeholder) => {
    localStorage.setItem('marcomm-user', who.id);
    return who.role;
  };
  const bellOf = (who: Stakeholder) =>
    storedRows<Notification>('notifications').filter((n) => n.recipientStakeholderId === who.id && n.id.startsWith('NTF-ADT-'));
  const lineNow = () => storedRows<MediaLine>(ADTECH_COLLECTIONS.lines).find((l) => l.id === line.id) ?? line;
  const changeOf = (id: string) => storedRows<BudgetChange>(ADTECH_COLLECTIONS.budgetChanges).find((c) => c.id === id);

  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('as Campaign Manager, a budget change on AdTech goes for approval and reaches the Paid Media Manager\'s bell', async () => {
    mountPage(AdtechPage, '/adtech?tab=budgets', signInAs(campaignManager));
    fireEvent.click(await screen.findByRole('button', { name: `Change budget on ${LINE_NAME}` }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('New budget'), { target: { value: String(TO) } });
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Repair Ritual is converting ahead of plan.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send for approval' }));
    await waitFor(() => expect(bellOf(paidMedia)).toHaveLength(1));
    const change = storedRows<BudgetChange>(ADTECH_COLLECTIONS.budgetChanges).find((c) => c.lineId === line.id && c.status === 'Pending');
    expect(change).toMatchObject({ requestedBy: campaignManager.id, fromAmount: line.budget, toAmount: TO });
    expect(lineNow().budget).toBe(line.budget);
    expect(bellOf(paidMedia)[0].message).toBe(`Budget change waiting: ${LINE_NAME} ${euro(line.budget)} → €1,800, requested by Campaign Manager, Meridian Marketing.`);
    await waitFor(() => expect(screen.getAllByTestId('budget-change-requester').map((n) => n.textContent)).toContain('Requested by Campaign Manager, Meridian Marketing'));
  });

  it('as Paid Media Manager, the bell and Approvals list it with the requester; Reject without a reason is blocked; Approve moves the line', async () => {
    const change = request();
    storeRows(ADTECH_COLLECTIONS.budgetChanges, [...seed.budgetChanges, change]);
    storeRows('notifications', budgetRequestNotices({ change, line, currency, people, existingIds: [], at: DEMO_NOW_ISO }));
    mountPage(ApprovalsInbox, '/approvals', signInAs(paidMedia), <NotificationPopover />);

    const asked = `Budget change waiting: ${LINE_NAME} ${euro(line.budget)} → €1,800, requested by Campaign Manager, Meridian Marketing.`;
    fireEvent.click(await screen.findByRole('button', { name: 'Notifications, 1 unread' }));
    const bell = await screen.findByRole('dialog');
    expect(within(bell).getByText(asked)).toBeInTheDocument();
    fireEvent.keyDown(bell, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const rowOf = () => screen.getAllByTestId('media-budget-queue-row').find((r) => r.dataset.rowId === change.id) as HTMLElement;
    await waitFor(() => expect(rowOf()).toBeDefined());
    const row = rowOf();
    expect(row).toHaveTextContent(asked);
    expect(row).toHaveTextContent(`requested by Campaign Manager, Meridian Marketing`);
    fireEvent.click(within(row).getByRole('button', { name: `Reject the budget change on ${LINE_NAME}` }));
    let box = await screen.findByTestId('decision-confirm');
    fireEvent.click(within(box).getByRole('button', { name: 'Reject' }));
    expect(await within(box).findByText(GIVE_A_REASON)).toBeInTheDocument();
    expect(changeOf(change.id)?.status ?? 'Pending').toBe('Pending');
    fireEvent.click(within(box).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByTestId('decision-confirm')).not.toBeInTheDocument());
    fireEvent.click(within(rowOf()).getByRole('button', { name: `Approve the budget change on ${LINE_NAME}` }));
    box = await screen.findByTestId('decision-confirm');
    fireEvent.click(within(box).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(changeOf(change.id)?.status).toBe('Approved'));
    expect(lineNow().budget).toBe(TO);
    expect(bellOf(campaignManager).map((n) => n.message)).toEqual([
      `Budget change approved: ${LINE_NAME} now €1,800 (was ${euro(line.budget)}), by Paid Media Lead, Meridian, Oct 31, 2026.`,
    ]);
    expect(bellOf(buyer)).toHaveLength(1);
    await waitFor(() => expect(rowOf()).toBeUndefined());
  });

  it('as Paid Media Manager on AdTech, a rejection asks why and sends the reason to the Campaign Manager', async () => {
    const change = request();
    storeRows(ADTECH_COLLECTIONS.budgetChanges, [...seed.budgetChanges, change]);
    mountPage(AdtechPage, '/adtech?tab=budgets', signInAs(paidMedia));
    fireEvent.click(await screen.findByRole('button', { name: `Reject change on ${LINE_NAME}` }));
    const box = await screen.findByTestId('decision-confirm');
    fireEvent.click(within(box).getByRole('button', { name: 'Reject' }));
    expect(await within(box).findByText(GIVE_A_REASON)).toBeInTheDocument();
    expect(changeOf(change.id)?.status).toBe('Pending');
    fireEvent.change(within(box).getByRole('textbox'), { target: { value: 'Hold until the November read-out' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(changeOf(change.id)?.status).toBe('Rejected'));
    expect(changeOf(change.id)?.decisionNote).toBe('Hold until the November read-out');
    expect(lineNow().budget).toBe(line.budget);
    expect(bellOf(campaignManager)[0].message).toMatch(/was rejected by Paid Media Lead, Meridian: Hold until the November read-out\.$/);
  });

  it('ADT-002: a waiting change holds its increase on the line; the decision and its reason stay on the line and in its history', async () => {
    /* ADT-005 sets the seeded line at its share of the channel plan; an increase of €200 still fits. */
    const UP = line.budget + 200;
    const change = request(UP);
    storeRows(ADTECH_COLLECTIONS.budgetChanges, [...seed.budgetChanges, change]);
    mountPage(AdtechPage, '/adtech?tab=budgets', signInAs(paidMedia));
    const held = await screen.findAllByTestId('budget-held');
    expect(held.map((h) => h.textContent)).toContain(`${euro(UP - line.budget)} held for a waiting change`);

    fireEvent.click(await screen.findByRole('button', { name: `Reject change on ${LINE_NAME}` }));
    const box = await screen.findByTestId('decision-confirm');
    fireEvent.change(within(box).getByRole('textbox'), { target: { value: 'Hold until the November read-out' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(changeOf(change.id)?.status).toBe('Rejected'));
    await waitFor(() =>
      expect(screen.getAllByTestId('budget-last-decision').map((d) => d.textContent)).toContain(
        'Decided by Paid Media Lead, Meridian, Oct 31: rejected: Hold until the November read-out',
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: `Open details of ${LINE_NAME}` }));
    const history = await screen.findByTestId('budget-history');
    expect(history.querySelector('li')?.textContent).toBe(
      `Oct 31: ${euro(line.budget)} → ${euro(UP)}, requested by Campaign Manager, Meridian Marketing, rejected by Paid Media Lead, Meridian: Hold until the November read-out`,
    );
  });

  it('ADT-005: as Paid Media Manager, Budget set-up states the plan\'s media booking beside the lines that hold it', async () => {
    mountPage(AdtechPage, '/adtech?tab=budgets', signInAs(paidMedia));
    await screen.findByRole('button', { name: `Open details of ${LINE_NAME}` });
    const booked = Math.round((mediaBookedByCampaign(PACK).get(line.campaignId) ?? 0) / 1.071);
    expect(screen.getAllByTestId('media-booking').map((n) => n.textContent)).toContain(
      `Plan books ${euro(booked)} of media; its lines hold ${euro(booked)}.`,
    );
  });

  it('ADT-005 (WF-010): as VP of Digital Marketing, Multi-buy India, Sparkle Dish retail media, Glow Pure and Hearth Tea read booked = held', async () => {
    /* The Paid Media Lead covers Sparkle Dish and Silk Hair; the VP covers every brand. */
    mountPage(AdtechPage, '/adtech?tab=budgets', signInAs(vpDigital));
    await screen.findByRole('button', { name: `Open details of ${LINE_NAME}` });
    const texts = screen.getAllByTestId('media-booking').map((n) => n.textContent);
    for (const amount of [9_337, 10_039, 53_974]) {
      expect(texts, euro(amount)).toContain(`Plan books ${euro(amount)} of media; its lines hold ${euro(amount)}.`);
    }
    expect(texts.filter((t) => t?.includes('is not on a line'))).toEqual([]);
    for (const campaignId of ['CMP-001', 'CMP-002', 'CMP-003', 'CMP-015']) {
      const name = seed.lines.find((l) => l.campaignId === campaignId)?.name ?? '';
      const row = screen.getByRole('button', { name: `Open details of ${name}` }).closest('tr') as HTMLElement;
      const booking = within(row).getByTestId('media-booking').textContent ?? '';
      expect(booking, campaignId).toMatch(/^Plan books (€[\d,]+) of media; its lines hold \1\.$/);
    }
  });

  it('ADT-006: as Media Buyer, the Silk Hair lines show € budget and spend; the channel plan\'s maximum stays masked', async () => {
    mountPage(AdtechPage, '/adtech?tab=budgets', signInAs(buyer));
    const row = (await screen.findByRole('button', { name: `Open details of ${LINE_NAME}` })).closest('tr') as HTMLElement;
    expect(row).toHaveTextContent(euro(line.budget));
    expect(row.querySelectorAll('[data-masked="true"]').length).toBeGreaterThan(0);
    expect(screen.queryAllByTestId('media-booking')).toHaveLength(0);
    cleanup();
    mountPage(AdtechPage, '/adtech?tab=monitor', signInAs(buyer));
    const monitored = (await screen.findByRole('button', { name: `Pause ${LINE_NAME}` })).closest('tr') as HTMLElement;
    expect(monitored.textContent).toMatch(/€[\d,]+ of €[\d,]+ planned/);
    expect(monitored.querySelectorAll('[data-masked="true"]')).toHaveLength(0);
  });

  it('PERF-001/PERF-002: as Performance Marketing Analyst, Performance shows € spend, conversions, cost per purchase and ROAS for each live campaign', async () => {
    const analyst = byName('Performance Marketing Analyst, Meridian');
    mountPage(PerformancePage, '/performance', signInAs(analyst));
    const table = await screen.findByTestId('media-cost-table', {}, { timeout: 5000 });
    const headers = within(table).getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toEqual(['Campaign', 'Spend', 'Conversions', 'Cost per purchase', 'Cost per thousand impressions', 'ROAS']);
    expect(screen.queryByText('CPL')).not.toBeInTheDocument();
    expect(screen.queryByText('CAC')).not.toBeInTheDocument();
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      const cells = within(row).getAllByRole('cell').map((c) => c.textContent ?? '');
      expect(cells[1], cells[0]).toMatch(/^€[\d,]+$/);
      expect(Number(cells[2]), cells[0]).toBeGreaterThan(0);
      expect(cells[3], cells[0]).toMatch(/^€[\d,]+$/);
      expect(cells[5], cells[0]).toMatch(/^\d+\.\d$/);
    }
    expect(table.querySelectorAll('[data-masked="true"]')).toHaveLength(0);
    const ritual = rows.find((r) => r.textContent?.includes('Silk Hair Repair Ritual — India'));
    expect(ritual).toBeDefined();
    expect(screen.getByText('Estimated ROI').closest('div')?.parentElement?.textContent).toMatch(/[+−-]?\d+%/);
  });

  it('PERF-002: as Performance Marketing Analyst, Attribution MMM results and Forecast show spend, with no mask', async () => {
    const analyst = byName('Performance Marketing Analyst, Meridian');
    for (const tab of ['results', 'forecast']) {
      mountPage(AttributionPage, `/attribution?tab=${tab}`, signInAs(analyst));
      await screen.findAllByRole('tab');
      await waitFor(() => expect(document.querySelectorAll('[data-masked="true"]'), tab).toHaveLength(0));
      cleanup();
    }
  });

  it('as Media Buyer, Pause needs a reason, and the Paid Media Manager and the Campaign Manager are told', async () => {
    mountPage(AdtechPage, '/adtech?tab=monitor', signInAs(buyer));
    fireEvent.click(await screen.findByRole('button', { name: `Pause ${LINE_NAME}` }));
    const box = await screen.findByTestId('decision-confirm');
    fireEvent.click(within(box).getByRole('button', { name: 'Pause' }));
    expect(await within(box).findByText(GIVE_A_REASON)).toBeInTheDocument();
    expect(lineNow().status).toBe('Active');
    fireEvent.change(within(box).getByRole('textbox'), { target: { value: 'Frequency is past the cap in Mumbai' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Pause' }));
    await waitFor(() => expect(lineNow().status).toBe('Paused'));
    expect(lineNow().pauseReason).toBe('Frequency is past the cap in Mumbai');
    const told = `Media Buyer, Programmatic & Retail Media paused ${LINE_NAME}: Frequency is past the cap in Mumbai.`;
    expect(bellOf(paidMedia).map((n) => n.message)).toEqual([told]);
    expect(bellOf(campaignManager).map((n) => n.message)).toEqual([told]);
  });
});
