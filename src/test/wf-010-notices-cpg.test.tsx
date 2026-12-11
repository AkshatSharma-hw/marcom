/**
 * WF-010 leftovers, on Meridian: the chain's notices for steps 1, 2, 6, 8 and 9 (CHAN-001/002,
 * ADT-007, FIN-018, ATTR-005) and ADT-004 (no account-based ads on a brand sold through
 * retailers). Each rule is checked on the seed, then walked on the page as the role it names.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MediaChainWatcher } from '@/components/marcomm/MediaChainWatcher';
import { NotificationPopover } from '@/components/marcomm/NotificationPopover';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { routablePeople } from '@/data/enterprise/access';
import { fmtMoney } from '@/data/enterprise/accounts';
import {
  ADTECH_COLLECTIONS, buyTypesFor, canPauseLine, canRetryUpload, canUploadAudience, getAdtechSeed, invoiceCheck,
  lineOwnerNotices, pauseLine, settleInvoice, uploadFailureNotices, type AdtechAccess, type MediaInvoice, type MediaLine,
} from '@/data/enterprise/adtech';
import {
  ATTRIBUTION_COLLECTIONS, getAttributionSeed, mmmApprovalAsks, mmmApprovedNotices, runSignoffNames, type MmmRun,
} from '@/data/enterprise/attribution';
import { getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import { getChannelsSeed, reserveNotices, reserveQueue, splitFinanceNotices } from '@/data/enterprise/channels';
import { getCustomerDataSeed } from '@/data/enterprise/customerData';
import { getCustomersSeed } from '@/data/enterprise/customers';
import { brandLabel } from '@/data/enterprise/accessUsers';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { Notification, Stakeholder } from '@/data/types';
import AdtechPage from '@/pages/AdtechPage';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import AttributionPage from '@/pages/AttributionPage';
import FinancePage from '@/pages/FinancePage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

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
const buyer = byName('Media Buyer, Programmatic & Retail Media');
const analyst = byName('Performance Marketing Analyst, Meridian');
const finance = byName('Marketing Finance Analyst, Meridian');
const homeCare = byName('Brand Manager, Home Care');
const brandName = (id: string) => brandLabel(db.brands, id);
const SPARKLE = db.brands.find((b) => b.name === 'Sparkle Dish')?.id as string;
const euros = (value: number) => fmtMoney(value, 'EUR');
const accessOf = (p: Stakeholder): AdtechAccess => ({ role: p.role, actorBrandIds: p.brandIds, agency: null });

const adtech = getAdtechSeed(PACK);
const channelSeed = getChannelsSeed(PACK);
const reserveItems = () =>
  reserveQueue({
    brandIds: db.brands.map((b) => b.id),
    modelOf: (id) => businessModelOf(id, edb),
    segments: getBrandMarketSeed(PACK).targetSegments,
    lines: channelSeed.lines,
    channels: getChannelCreativeSeed(PACK).channels,
    splits: channelSeed.splits,
    limits: channelSeed.limits,
    signoffs: channelSeed.signoffs,
  });

/** The invoices above tolerance on a brand the Paid Media Lead holds. */
const flaggedInvoices = adtech.invoices.filter(
  (i) => paidMedia.brandIds.includes(i.brandId) && i.status !== 'Reviewed' && invoiceCheck(i, adtech.dailyFacts).aboveTolerance,
);

describe('WF-010 notices, rule by rule', () => {
  it('step 1 (CHAN-001): each channel above its reserve limit is in the CMO\'s bell once, with the amount over the limit', () => {
    const items = reserveItems();
    const sparkle = items.find((i) => i.brandId === SPARKLE);
    expect(sparkle).toBeDefined();
    const money = () => euros;
    const notices = reserveNotices({ items, approverId: cmo.id, brandName, money, existingIds: [], at: DEMO_NOW_ISO });
    expect(notices).toHaveLength(items.length);
    expect(notices.every((n) => n.recipientStakeholderId === cmo.id && n.notifKind === 'approval-due')).toBe(true);
    const item = sparkle as NonNullable<typeof sparkle>;
    expect(notices.map((n) => n.message)).toContain(
      `Sparkle Dish channel budget is waiting on your approval: ${item.channelName} ${euros(item.budget)}, ${euros(item.budget - item.limit)} above the ${euros(item.limit)} reserve limit.`,
    );
    /* Told once per amount. */
    expect(reserveNotices({ items, approverId: cmo.id, brandName, money, existingIds: notices.map((n) => n.id), at: DEMO_NOW_ISO })).toEqual([]);
  });

  it('step 1 (CHAN-002): a split change tells the Marketing Finance Analyst, never for an unchanged split or their own change', () => {
    const input = {
      from: { brandPct: 55, performancePct: 30, testPct: 15 },
      to: { brandPct: 60, performancePct: 25, testPct: 15 },
      actorId: homeCare.id, brandId: SPARKLE, brandName: 'Sparkle Dish', channelId: 'CHP-X', channelName: 'Corporate web',
      people, personName: (id: string) => people.find((p) => p.id === id)?.name ?? id, existingIds: [], at: DEMO_NOW_ISO,
    };
    const notices = splitFinanceNotices(input);
    expect(notices.map((n) => [n.recipientStakeholderId, n.message])).toEqual([
      [finance.id, 'Sparkle Dish Corporate web split changed 55/30/15 → 60/25/15 by Brand Manager, Home Care.'],
    ]);
    expect(splitFinanceNotices({ ...input, to: input.from })).toEqual([]);
    expect(splitFinanceNotices({ ...input, actorId: finance.id })).toEqual([]);
  });

  it('step 2: the brand\'s Media Buyer hears it owns a new line, with its budget and start', () => {
    const silk = adtech.lines.find((l) => l.name === 'Silk Hair Repair Ritual — India programmatic') as MediaLine;
    const line = { ...silk, id: 'MDL-900', budget: 1590, flightStart: '2026-11-01' };
    const notices = lineOwnerNotices({ line, currency: 'EUR', actorId: campaignManager.id, people, existingIds: [], at: DEMO_NOW_ISO });
    expect(notices.map((n) => [n.recipientStakeholderId, n.message])).toEqual([
      [buyer.id, 'You own Silk Hair Repair Ritual — India programmatic (€1,590), from Nov 1.'],
    ]);
    /* No Media Buyer holds Sparkle Dish, so nobody is told there. */
    expect(lineOwnerNotices({ line: { ...line, brandId: SPARKLE }, currency: 'EUR', actorId: campaignManager.id, people, existingIds: [], at: DEMO_NOW_ISO })).toEqual([]);
  });

  it('step 6 (ADT-007): a failed upload tells the audience owner once, and a later success leaves nothing to tell', () => {
    const audiences = getCustomersSeed(PACK).audiences;
    const destinations = getCustomerDataSeed(PACK).connectors;
    const notices = uploadFailureNotices({ uploads: adtech.uploads, audiences, destinations, existingIds: [], at: DEMO_NOW_ISO });
    expect(notices.map((n) => [n.recipientStakeholderId, n.message])).toEqual([
      [campaignManager.id, 'Paid social audiences refused the upload of Sparkle Dish loyal customers: rate limit reached. Retry.'],
    ]);
    expect(uploadFailureNotices({ uploads: adtech.uploads, audiences, destinations, existingIds: notices.map((n) => n.id), at: DEMO_NOW_ISO })).toEqual([]);
    const failed = adtech.uploads.find((u) => u.status === 'Failed') as (typeof adtech.uploads)[number];
    const retried = { ...failed, id: 'UPL-900', status: 'Completed' as const, at: '2026-10-31T09:00:00.000Z', attempt: 2, retryOf: failed.id };
    expect(uploadFailureNotices({ uploads: [...adtech.uploads, retried], audiences, destinations, existingIds: [], at: DEMO_NOW_ISO })).toEqual([]);
  });

  it('ADT-007: the Paid Media Manager pauses and retries on its brands only, and does not start an upload', () => {
    const silk = adtech.lines.find((l) => l.brandId === 'BRD-005') as MediaLine;
    /* Report R19 (merged) seats Glow Pure on the Paid Media Manager, so a brand it does not
       hold is now Hearth Tea (BRD-003). */
    const glow = adtech.lines.find((l) => l.brandId === 'BRD-002') as MediaLine;
    const hearth = adtech.lines.find((l) => l.brandId === 'BRD-003') as MediaLine;
    expect(canPauseLine(accessOf(paidMedia), silk)).toBe(true);
    expect(canPauseLine(accessOf(paidMedia), glow)).toBe(true);
    expect(canPauseLine(accessOf(paidMedia), hearth)).toBe(false);
    expect(canRetryUpload(accessOf(paidMedia), SPARKLE)).toBe(true);
    expect(canRetryUpload(accessOf(paidMedia), 'BRD-003')).toBe(false);
    expect(canUploadAudience(accessOf(paidMedia), SPARKLE)).toBe(false);
    const paused = pauseLine({ line: { ...silk, status: 'Active' }, reason: 'Creative refresh is late.', access: accessOf(paidMedia), actorId: paidMedia.id, people, existingIds: [], at: DEMO_NOW_ISO });
    expect(paused.ok).toBe(true);
  });

  it('step 8 (FIN-018): finance accepts a variance with a reason; the invoice clears and the Paid Media Lead is told', () => {
    expect(flaggedInvoices.length).toBeGreaterThan(0);
    const invoice = flaggedInvoices[0];
    const check = invoiceCheck(invoice, adtech.dailyFacts);
    const base = {
      invoice, check, action: 'Accept variance' as const, reason: 'Make-good impressions were agreed.', role: finance.role, actorId: finance.id,
      currency: 'EUR', people, existingIds: [], at: DEMO_NOW_ISO,
    };
    expect(settleInvoice({ ...base, reason: ' ' })).toMatchObject({ ok: false });
    expect(settleInvoice({ ...base, role: paidMedia.role })).toMatchObject({ ok: false });
    const outcome = settleInvoice(base);
    if (outcome.ok === false) throw new Error(outcome.error);
    expect(outcome.patch).toMatchObject({ status: 'Reviewed', reviewerStakeholderId: finance.id, reviewNote: 'Make-good impressions were agreed.' });
    const pct = `${check.differencePct >= 0 ? '+' : '−'}${Math.abs(check.differencePct).toFixed(1)}%`;
    expect(outcome.notices.map((n) => [n.recipientStakeholderId, n.message])).toEqual([
      [paidMedia.id, `${invoice.id} (${pct}, ${euros(Math.abs(check.difference))}) accepted by Marketing Finance Analyst, Meridian on Oct 31.`],
    ]);
    const query = settleInvoice({ ...base, action: 'Query supplier', reason: 'Please send the delivery log.' });
    expect(query).toMatchObject({ ok: true, patch: { status: 'Queried' } });
  });

  it('step 9: each run waiting on approval is in the CMO\'s bell; an approval tells the author and the Performance Marketing Analyst', () => {
    const runs = getAttributionSeed(PACK).runs;
    const asks = mmmApprovalAsks({ runs, people, brandName, existingIds: [], at: DEMO_NOW_ISO });
    expect(asks.length).toBe(runs.filter((r) => r.status === 'Awaiting approval').length);
    expect(asks.every((n) => n.recipientStakeholderId === cmo.id)).toBe(true);
    expect(asks.map((n) => n.message)).toContain('MMM run of Oct 30 for Sparkle Dish is waiting on your approval.');
    const run = runs.find((r) => r.brandId === SPARKLE && r.status === 'Awaiting approval') as MmmRun;
    const told = mmmApprovedNotices({ run, actorId: cmo.id, people, brandName: 'Sparkle Dish', existingIds: [], at: DEMO_NOW_ISO });
    expect(told.map((n) => n.recipientStakeholderId).sort()).toEqual([campaignManager.id, analyst.id].sort());
    expect(told[0].message).toBe('MMM run of Oct 30 for Sparkle Dish was approved by Chief Marketing Officer, Meridian. It is ready to publish.');
  });

  it('ATTR-005: the run steps name the people who hold the roles', () => {
    expect(runSignoffNames(people)).toEqual({
      director: 'Chief Marketing Officer, Meridian',
      finance: 'Chief Executive, Meridian Consumer Group (acting as CFO)',
    });
  });

  it('ADT-004: no Meridian brand buys account-based ads; Sparkle Dish buys retail media in their place', () => {
    expect(adtech.lines.filter((l) => l.buyType === 'Account-based ads' || /account-based/i.test(l.name))).toEqual([]);
    expect(adtech.lines.map((l) => l.name)).toContain('Sparkle Dish Festive Price-off — UK retail media');
    expect(buyTypesFor(businessModelOf(SPARKLE, edb), Boolean(edb.tradeAccounts))).not.toContain('Account-based ads');
    /* A mixed brand on a pack whose accounts are buyers still buys them. */
    expect(buyTypesFor('mixed')).toContain('Account-based ads');
  });
});

describe('WF-010 notices on the pages', () => {
  const signInAs = (who: Stakeholder) => {
    localStorage.setItem('marcomm-user', who.id);
    return who.role;
  };
  const bellOf = (who: Stakeholder, prefix: string) =>
    storedRows<Notification>('notifications').filter((n) => n.recipientStakeholderId === who.id && n.id.startsWith(prefix));

  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('as CMO, the bell lists the channel above its limit and the MMM run waiting on approval', async () => {
    mountPage(ApprovalsInbox, '/approvals', signInAs(cmo), <><MediaChainWatcher /><NotificationPopover /></>);
    await waitFor(() => expect(bellOf(cmo, 'NTF-CHN-RSV-').length).toBeGreaterThan(0));
    await waitFor(() => expect(bellOf(cmo, 'NTF-MMM-ASK-').length).toBeGreaterThan(0));
    fireEvent.click(await screen.findByRole('button', { name: /^Notifications, \d+ unread$/ }));
    const bell = await screen.findByRole('dialog');
    expect(within(bell).getByText('MMM run of Oct 30 for Sparkle Dish is waiting on your approval.')).toBeInTheDocument();
    expect(within(bell).getAllByText(/^Sparkle Dish channel budget is waiting on your approval: .+ €[\d,]+, €[\d,]+ above the €[\d,]+ reserve limit\.$/).length).toBeGreaterThan(0);
  });

  it('as Campaign Manager, the failed upload is in the bell', async () => {
    mountPage(AdtechPage, '/adtech?tab=audiences', signInAs(campaignManager), <><MediaChainWatcher /><NotificationPopover /></>);
    await waitFor(() => expect(bellOf(campaignManager, 'NTF-ADT-UPL-').map((n) => n.message)).toEqual([
      'Paid social audiences refused the upload of Sparkle Dish loyal customers: rate limit reached. Retry.',
    ]));
  });

  it('ADT-007: as Paid Media Manager, Pause shows on its lines (no Controls) and Retry on the failed upload', async () => {
    mountPage(AdtechPage, '/adtech?tab=monitor', signInAs(paidMedia));
    const silk = adtech.lines.find((l) => l.brandId === 'BRD-005' && l.status === 'Active') as MediaLine;
    expect(await screen.findByRole('button', { name: `Pause ${silk.name}` })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Controls' })).not.toBeInTheDocument();
    cleanup();
    mountPage(AdtechPage, '/adtech?tab=audiences', signInAs(paidMedia));
    expect(await screen.findByRole('button', { name: 'Retry Sparkle Dish loyal customers to Paid social audiences' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Upload / })).not.toBeInTheDocument();
  });

  it('FIN-018: as Marketing Finance Analyst, Spend tracking accepts a variance only with a reason; the line clears and the Paid Media Lead is told', async () => {
    const invoice = flaggedInvoices[0];
    mountPage(FinancePage, '/finance?tab=spend', signInAs(finance));
    expect(await screen.findByText(/flagged on its budget line until finance reviews it here\./)).toBeInTheDocument();
    const row = () => screen.getAllByRole('row').find((r) => within(r).queryByText(invoice.id)) as HTMLElement;
    await waitFor(() => expect(row()).toBeDefined());
    fireEvent.click(within(row()).getByRole('button', { name: 'Accept variance' }));
    let box = await screen.findByTestId('decision-confirm');
    fireEvent.click(within(box).getByRole('button', { name: 'Accept variance' }));
    expect(await within(box).findByText('Give a reason. It is kept on the record and sent to the person affected.')).toBeInTheDocument();
    box = screen.getByTestId('decision-confirm');
    fireEvent.change(within(box).getByRole('textbox'), { target: { value: 'Make-good impressions were agreed.' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Accept variance' }));
    await waitFor(() => expect(storedRows<MediaInvoice>(ADTECH_COLLECTIONS.invoices).find((i) => i.id === invoice.id)?.status).toBe('Reviewed'));
    expect(bellOf(paidMedia, 'NTF-ADT-INV-').map((n) => n.message)).toEqual([
      expect.stringMatching(new RegExp(`^${invoice.id} \\([+−]\\d+\\.\\d%, €[\\d,]+\\) accepted by Marketing Finance Analyst, Meridian on Oct 31\\.$`)),
    ]);
    await waitFor(() => expect(within(row()).getByText('Within tolerance')).toBeInTheDocument());
  });

  it('ATTR-005 and step 9: as Campaign Manager the run names its approvers; as CMO approving tells the author and the analyst', async () => {
    mountPage(AttributionPage, '/attribution?tab=run', signInAs(campaignManager));
    expect(await screen.findByText('Waiting on Chief Marketing Officer, Meridian to approve.')).toBeInTheDocument();
    expect(screen.getAllByText('Chief Executive, Meridian Consumer Group (acting as CFO)').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Analytics director|Finance partner/)).not.toBeInTheDocument();
    cleanup();

    mountPage(AttributionPage, '/attribution?tab=run', signInAs(cmo));
    fireEvent.click(await screen.findByRole('button', { name: 'Approve run' }));
    /* Report R39: the decision is confirmed, beside Request changes and Reject. */
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(storedRows<MmmRun>(ATTRIBUTION_COLLECTIONS.runs).some((r) => r.status === 'Approved' && r.approvedBy === cmo.id && r.ranAt.startsWith('2026-10-30'))).toBe(true));
    const approved = storedRows<MmmRun>(ATTRIBUTION_COLLECTIONS.runs).find((r) => r.approvedBy === cmo.id && r.ranAt.startsWith('2026-10-30')) as MmmRun;
    const message = `MMM run of Oct 30 for ${brandName(approved.brandId)} was approved by Chief Marketing Officer, Meridian. It is ready to publish.`;
    expect(bellOf(campaignManager, 'NTF-MMM-OK-').map((n) => n.message)).toEqual([message]);
    if (analyst.brandIds.includes(approved.brandId)) expect(bellOf(analyst, 'NTF-MMM-OK-').map((n) => n.message)).toEqual([message]);
  });

  it('the stored state seeds nothing that the watcher would tell twice', async () => {
    storeRows('notifications', []);
    mountPage(ApprovalsInbox, '/approvals', signInAs(cmo), <MediaChainWatcher />);
    await waitFor(() => expect(bellOf(cmo, 'NTF-CHN-RSV-').length).toBe(reserveItems().length));
  });
});
