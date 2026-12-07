/**
 * CHAN-001 and CHAN-009, at Meridian (the cpg pack). The page names the CMO as the approver
 * above the reserve limit, so only the CMO signs a channel budget above it, and only the CMO
 * moves the limit. A VP who decides channel lines can do neither.
 */

import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import {
  CHANNEL_COLLECTIONS, RESERVE_APPROVER_REFUSAL, RESERVE_LIMIT_REFUSAL, RESERVE_REASON_REQUIRED, approveChannelBudget,
  canApprove, canApproveAboveLimit, canSetReserveLimit, channelBudgetBlock, getChannelsSeed, reserveLimitChange,
  reserveLimitQuestion, reserveQueue, reserveQueueTitle, type ChannelLine, type ChannelSignoff, type ReserveLimit,
} from '@/data/enterprise/channels';
import { OWN_DECISION_REFUSAL } from '@/data/enterprise/orgApproval';
import { getPackDB } from '@/data/seed';
import type { AppRole } from '@/data/types';
import { DEMO_PACK_ENV_VAR } from '@/lib/demoPack';
import { fmtMoneyIn } from '@/lib/money';
import { installPageStubs } from './sweep/orgMount';

const VPS: AppRole[] = ['VP of Retail', 'VP of Digital Marketing'];
const BRAND = 'BRD-001';
const SPLIT = `/channels?tab=split&brand=${BRAND}`;

const meridian = () => vi.stubEnv(DEMO_PACK_ENV_VAR, 'cpg');
const eur = (value: number) => fmtMoneyIn(value, 'EUR');

function waitingItems(limits: readonly ReserveLimit[] = getChannelsSeed('cpg').limits) {
  const seed = getChannelsSeed('cpg');
  const edb = getEnterpriseDB('cpg');
  return reserveQueue({
    brandIds: getPackDB('cpg').brands.map((b) => b.id),
    modelOf: (id) => businessModelOf(id, edb),
    segments: getBrandMarketSeed('cpg').targetSegments,
    lines: seed.lines,
    channels: getChannelCreativeSeed('cpg').channels,
    splits: seed.splits,
    limits,
    signoffs: seed.signoffs,
  });
}

const rowOf = (list: string, id: string) =>
  screen.getAllByTestId(`${list}-row`).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  meridian();
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('CHAN-001 and CHAN-009: the rules', () => {
  const over = { reserve: 'Needs approver' as const, budget: 265_200 };

  it('the VPs still decide channel lines, but neither signs above the limit nor moves it', () => {
    for (const role of VPS) {
      expect(canApprove(role)).toBe(true);
      expect(canApproveAboveLimit(role)).toBe(false);
      expect(canSetReserveLimit(role)).toBe(false);
    }
    expect(canApproveAboveLimit('CMO')).toBe(true);
    expect(canSetReserveLimit('CMO')).toBe(true);
    for (const role of ['Brand Manager', 'Campaign Manager', 'Executive'] as AppRole[]) {
      expect(canApproveAboveLimit(role)).toBe(false);
      expect(canSetReserveLimit(role)).toBe(false);
    }
  });

  it('refuses a VP in the rule itself, not only by hiding the button', () => {
    for (const role of VPS) {
      expect(approveChannelBudget(over, { id: 'STK-VP', role }, [], 'Launch push')).toEqual({ ok: false, error: RESERVE_APPROVER_REFUSAL });
      expect(reserveLimitChange(role, 125_000, '400000')).toEqual({ ok: false, error: RESERVE_LIMIT_REFUSAL });
    }
  });

  it('the CMO signs only with a reason, and never on a channel they raised a line on', () => {
    const cmo = { id: 'STK-001', role: 'CMO' as AppRole };
    expect(approveChannelBudget(over, cmo, [], '  ')).toEqual({ ok: false, error: RESERVE_REASON_REQUIRED });
    expect(channelBudgetBlock(over, cmo, ['STK-001'])).toBe(OWN_DECISION_REFUSAL);
    expect(approveChannelBudget(over, cmo, ['STK-001'], 'Launch push')).toEqual({ ok: false, error: OWN_DECISION_REFUSAL });
    expect(approveChannelBudget(over, cmo, ['STK-007'], ' Launch push ', '2026-10-31')).toEqual({
      ok: true,
      value: { approvedAmount: 265_200, approverStakeholderId: 'STK-001', approvedOn: '2026-10-31', approvalReason: 'Launch push' },
    });
    expect(channelBudgetBlock({ reserve: 'Within limit' }, cmo, [])).not.toBeNull();
  });

  it('the CMO moves the limit to a whole amount, and the confirm says what it does', () => {
    expect(reserveLimitChange('CMO', 125_000, '400000')).toEqual({ ok: true, value: 400_000 });
    expect(reserveLimitChange('CMO', 125_000, '12.5').ok).toBe(false);
    expect(reserveLimitChange('CMO', 125_000, '125000').ok).toBe(false);
    expect(reserveLimitQuestion('Sparkle Dish', 125_000, 400_000, eur)).toBe(
      'Change the Sparkle Dish reserve limit from €125,000 to €400,000? Lines above the old limit will no longer need sign-off.',
    );
  });

  it('lists each channel above its limit for the CMO, in the plan’s words', () => {
    const items = waitingItems();
    const first = items.find((i) => i.brandId === BRAND)!;
    expect(first).toBeDefined();
    expect(reserveQueueTitle(first, 'Sparkle Dish', eur)).toBe(
      `${first.channelName} budget, Sparkle Dish plan — ${eur(first.budget)}, ${eur(first.budget - first.limit)} above the ${eur(first.limit)} reserve limit`,
    );
    /* Lifting the limit empties that brand's queue: which is why only the CMO may. */
    const lifted = getChannelsSeed('cpg').limits.map((l) => (l.brandId === BRAND ? { ...l, amount: 10_000_000 } : l));
    expect(waitingItems(lifted).some((i) => i.brandId === BRAND)).toBe(false);
  });
});

describe('CHAN-001 and CHAN-009 on the page', () => {
  const item = () => waitingItems().find((i) => i.brandId === BRAND)!;

  /* The live store reads its company when it loads, so the app is loaded afresh as Meridian. */
  let app: typeof import('./sweep/orgMount') & {
    ChannelsPage: typeof import('@/pages/ChannelsPage').default;
    ApprovalsInbox: typeof import('@/pages/ApprovalsInbox').default;
  };
  beforeAll(async () => {
    meridian();
    vi.resetModules();
    const [mount, channels, approvals] = await Promise.all([
      import('./sweep/orgMount'), import('@/pages/ChannelsPage'), import('@/pages/ApprovalsInbox'),
    ]);
    app = { ...mount, ChannelsPage: channels.default, ApprovalsInbox: approvals.default };
  }, 60_000);

  it('a VP sees "Waiting on Chief Marketing Officer" and the limit as read-only text', () => {
    const { channelName, limit } = item();
    for (const role of VPS) {
      cleanup();
      app.mountPage(app.ChannelsPage, SPLIT, role);
      const row = rowOf('channels-split', item().channelId);
      expect(within(row).queryByRole('button', { name: /^Approve budget/ })).not.toBeInTheDocument();
      expect(within(row).getByText('Waiting on Chief Marketing Officer, Meridian')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Save limit' })).not.toBeInTheDocument();
      expect(screen.queryByLabelText(/^Reserve limit/)).not.toBeInTheDocument();
      expect(screen.getByTestId('reserve-limit-readonly')).toHaveTextContent(`Limit ${eur(limit)}, set by the CMO`);
      expect(screen.getByTestId('split-limit-warning')).toHaveTextContent(channelName);
    }
  });

  it('the CMO approves with a required reason, and the row then reads approved by the CMO', () => {
    const { channelId, channelName, budget, limit } = item();
    app.mountPage(app.ChannelsPage, SPLIT, 'CMO');
    click(`Approve budget for ${channelName}`);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(`Approve ${eur(budget)} for ${channelName}?`);
    expect(dialog).toHaveTextContent(`This is ${eur(budget - limit)} above the ${eur(limit)} reserve limit.`);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve budget' }));
    expect(within(dialog).getByText(RESERVE_REASON_REQUIRED)).toBeInTheDocument();
    expect(app.storedRows<ChannelSignoff>(CHANNEL_COLLECTIONS.signoffs)).toHaveLength(0);

    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Launch quarter for the new pack' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve budget' }));
    const row = rowOf('channels-split', channelId);
    expect(within(row).getByText('Approved above limit')).toBeInTheDocument();
    expect(within(row).getByText('Chief Marketing Officer, Meridian, Oct 31')).toBeInTheDocument();
    expect(app.storedRows<ChannelSignoff>(CHANNEL_COLLECTIONS.signoffs).find((s) => s.channelId === channelId)).toMatchObject({
      brandId: BRAND, approvedAmount: budget, approverStakeholderId: 'STK-001', approvalReason: 'Launch quarter for the new pack',
    });
  });

  it('the CMO changes the limit through a confirm, and the change is audited', () => {
    const { limit } = item();
    app.mountPage(app.ChannelsPage, SPLIT, 'CMO');
    fireEvent.change(screen.getByLabelText('Reserve limit (EUR)'), { target: { value: '400000' } });
    click('Save limit');
    const confirm = screen.getByRole('alertdialog');
    expect(confirm).toHaveTextContent(
      `Change the Sparkle Dish reserve limit from ${eur(limit)} to €400,000? Lines above the old limit will no longer need sign-off.`,
    );
    expect(app.storedRows<ReserveLimit>(CHANNEL_COLLECTIONS.limits)).toHaveLength(0);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Change limit' }));
    expect(app.storedRows<ReserveLimit>(CHANNEL_COLLECTIONS.limits).find((l) => l.brandId === BRAND)?.amount).toBe(400_000);
    const audit = JSON.parse(localStorage.getItem('marcomm-store:cpg') ?? '{}').audit as { action: string; detail: string }[];
    expect(audit.find((a) => a.action === 'channels.reserve_limit_changed')?.detail).toBe(
      `Chief Marketing Officer, Meridian changed the Sparkle Dish reserve limit from ${eur(limit)} to €400,000 on Oct 31, 2026`,
    );
  });

  it('the CMO’s Approvals lists the line, refuses it without a reason, and signs it with one', () => {
    const { key, channelId, channelName, budget, limit } = item();
    app.mountPage(app.ApprovalsInbox, '/approvals', 'CMO');
    const row = rowOf('reserve-queue', key);
    expect(row).toHaveTextContent(
      `${channelName} budget, Sparkle Dish plan — ${eur(budget)}, ${eur(budget - limit)} above the ${eur(limit)} reserve limit`,
    );
    fireEvent.click(within(row).getByRole('button', { name: `Approve ${channelName} budget, Sparkle Dish` }));
    expect(app.storedRows<ChannelSignoff>(CHANNEL_COLLECTIONS.signoffs)).toHaveLength(0);

    fireEvent.change(within(row).getByLabelText(`Reason for ${channelName}, Sparkle Dish`), { target: { value: 'Launch quarter' } });
    act(() => {
      fireEvent.click(within(row).getByRole('button', { name: `Approve ${channelName} budget, Sparkle Dish` }));
    });
    expect(app.storedRows<ChannelSignoff>(CHANNEL_COLLECTIONS.signoffs).find((s) => s.channelId === channelId)).toMatchObject({
      brandId: BRAND, approvedAmount: budget, approverStakeholderId: 'STK-001', approvalReason: 'Launch quarter',
    });
    expect(screen.queryAllByTestId('reserve-queue-row').some((r) => r.getAttribute('data-row-id') === key)).toBe(false);
  });

  it('a VP’s Approvals does not list it', () => {
    for (const role of VPS) {
      cleanup();
      app.mountPage(app.ApprovalsInbox, '/approvals', role);
      expect(screen.queryByTestId('reserve-queue')).not.toBeInTheDocument();
    }
  });

  it('the CMO cannot sign a channel they raised a line on, on the page either', () => {
    const { channelId } = item();
    const lines = getChannelsSeed('cpg').lines.map((l): ChannelLine =>
      l.brandId === BRAND && l.channelId === channelId ? { ...l, raisedByStakeholderId: 'STK-001' } : l,
    );
    app.storeRows(CHANNEL_COLLECTIONS.lines, lines);
    app.mountPage(app.ChannelsPage, SPLIT, 'CMO');
    const row = rowOf('channels-split', channelId);
    expect(within(row).queryByRole('button', { name: /^Approve budget/ })).not.toBeInTheDocument();
    expect(within(row).getByText(OWN_DECISION_REFUSAL)).toBeInTheDocument();
  });
});
