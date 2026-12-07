/**
 * CHAN-002, CHAN-006 and CHAN-012 at Meridian (the cpg pack). One owner rule for a brand's
 * channel plan: its lines, their weights and each channel's split belong to the brand's
 * Brand Manager, the Campaign Manager and the CMO. A split changed after submission needs
 * the approver again. A register channel is its owner's and the CMO's, and the owner hears
 * of the CMO's change.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { routablePeople } from '@/data/enterprise/access';
import { getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import {
  BLANK_SIGNOFF, CHANGED_AFTER_SUBMISSION, CHANNEL_COLLECTIONS, PLAN_EDIT_REFUSAL, REGISTER_EDIT_REFUSAL, approveChannelBudget,
  askOwnerText, brandLines, canEditChannel, canEditLine, channelBudgetRows, channelChangeNotice, channelSaveRefusal, getChannelsSeed,
  planRows, reserveState, saveSplit, splitChangeNotice, splitChangeText, type ChannelLine, type ChannelSignoff, type ChannelSplit,
} from '@/data/enterprise/channels';
import { CREATIVE_COLLECTIONS, type ChannelRegisterEntry } from '@/data/enterprise/channelCreative';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, TODAY } from '@/data/selectors/campaignSelectors';
import type { Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { canDo } from '@/lib/rbac';
import ChannelsPage from '@/pages/ChannelsPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts, Toaster: () => null }));

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const byName = (prefix: string) => {
  const found = people.find((p) => p.name.startsWith(prefix));
  if (!found) throw new Error(`No ${prefix} in ${PACK}`);
  return found;
};
const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? id;
const brandOf = (name: string) => db.brands.find((b) => b.name === name)?.id as string;

const SPARKLE = brandOf('Sparkle Dish');
const SILK = brandOf('Silk Hair');
const cmo = byName('Chief Marketing Officer');
const campaignManager = byName('Campaign Manager, Meridian Marketing');
const homeCare = byName('Brand Manager, Home Care');
const trade = byName('Trade Marketing Specialist');
const assistant = byName('Assistant Brand Manager');
const financePartner = people.find((p) => p.role === 'Executive')!;

const creative = getChannelCreativeSeed(PACK);
const partner = creative.channels.find((c) => c.name === 'Partner marketplace')!;
const social = creative.channels.find((c) => c.name === 'Paid and organic social')!;

/** The brand's split rows as the page builds them, from the seed. */
function rowsOf(brandId: string) {
  const seed = getChannelsSeed(PACK);
  const edb = getEnterpriseDB(PACK);
  const plan = brandLines(seed.lines, brandId, planRows(getBrandMarketSeed(PACK).targetSegments, brandId, businessModelOf(brandId, edb)));
  const limit = seed.limits.find((l) => l.brandId === brandId)?.amount ?? 0;
  return { plan, rows: channelBudgetRows({ lines: plan, brandId, channels: creative.channels, splits: seed.splits, limit, signoffs: seed.signoffs }) };
}
const pending = () => rowsOf(SPARKLE).rows.find((r) => r.reserve === 'Needs approver')!;
const pctsOf = (r: { brandPct: number; performancePct: number; testPct: number }) => `${r.brandPct}/${r.performancePct}/${r.testPct}`;
const NEW_SPLIT = { brandPct: 10, performancePct: 85, testPct: 5 };

const rowOf = (list: string, id: string) =>
  screen.getAllByTestId(`${list}-row`).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
  toasts.success.mockClear();
  toasts.error.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('CHAN-002 and CHAN-006: one owner rule for lines, weights and splits', () => {
  it('runs on Meridian', () => {
    expect(activeDemoPackId()).toBe(PACK);
  });

  it('the plan is the Brand Manager\'s on their brand, the Campaign Manager\'s and the CMO\'s; never a trade role\'s or the assistant\'s', () => {
    const can = (p: typeof cmo, brandId: string) => canEditLine(p.role, social, p.id, brandId, p.brandIds);
    expect(can(cmo, SPARKLE)).toBe(true);
    expect(can(campaignManager, SPARKLE)).toBe(true);
    expect(can(homeCare, SPARKLE)).toBe(true);
    expect(can(homeCare, SILK)).toBe(false);
    expect(can(trade, SPARKLE)).toBe(false);
    expect(can(assistant, SILK)).toBe(false);
    /* The role matrix says the same. */
    expect(canDo('Trade Marketing Specialist', 'channels', 'edit')).toBe(false);
    expect(canDo('Assistant Brand Manager', 'channels', 'edit')).toBe(false);
    expect(canDo('Brand Manager', 'channels', 'edit')).toBe(true);
  });

  it('refuses a split from anyone outside the plan\'s owners, in the rule itself', () => {
    const row = pending();
    expect(saveSplit({ row, pcts: NEW_SPLIT, allowed: false, actorId: trade.id })).toEqual({ ok: false, error: PLAN_EDIT_REFUSAL });
  });

  it('a split change within the limit needs no one; one after submission takes the signature away and asks finance again', () => {
    const within0 = rowsOf(SPARKLE).rows.find((r) => r.reserve === 'Within limit')!;
    expect(saveSplit({ row: within0, pcts: NEW_SPLIT, allowed: true, actorId: homeCare.id })).toEqual({
      ok: true, value: { pcts: NEW_SPLIT, signoff: null },
    });

    const row = pending();
    const outcome = saveSplit({ row, pcts: NEW_SPLIT, allowed: true, actorId: homeCare.id, today: TODAY });
    if (outcome.ok === false) throw new Error(outcome.error);
    const change = outcome.value.signoff?.splitChange;
    expect(change).toEqual({ byStakeholderId: homeCare.id, on: TODAY, from: { brandPct: row.brandPct, performancePct: row.performancePct, testPct: row.testPct }, to: NEW_SPLIT });
    expect(outcome.value.signoff).toMatchObject({ approvedAmount: 0, reviewedAmount: 0, reviewRequestedOn: TODAY });
    expect(splitChangeText(change!, nameOf)).toBe(`Split changed by Brand Manager, Home Care on Oct 31: ${pctsOf(row)} → 10/85/5`);
  });

  it('a change to a budget the CMO already signed puts it back with the CMO', () => {
    const row = pending();
    const signed: ChannelSignoff = {
      id: 'CSO-1', brandId: SPARKLE, channelId: row.id, ...BLANK_SIGNOFF,
      approvedAmount: row.budget, approverStakeholderId: cmo.id, approvedOn: TODAY, reviewedAmount: row.budget,
    };
    const approved = { ...row, reserve: 'Approved above limit' as const, signoff: signed };
    const outcome = saveSplit({ row: approved, pcts: NEW_SPLIT, allowed: true, actorId: homeCare.id });
    if (outcome.ok === false) throw new Error(outcome.error);
    const after = { ...signed, ...outcome.value.signoff };
    expect(reserveState(row.budget, row.budget - 1, signed)).toBe('Approved above limit');
    expect(reserveState(row.budget, row.budget - 1, after)).toBe('Needs approver');
    /* Signing again settles the change. */
    const signedAgain = approveChannelBudget({ reserve: 'Needs approver', budget: row.budget }, { id: cmo.id, role: 'CMO' }, [], 'Seen the new split');
    if (signedAgain.ok === false) throw new Error(signedAgain.error);
    expect('splitChange' in signedAgain.value && signedAgain.value.splitChange === undefined).toBe(true);
  });

  it('tells the CMO of the change, and not when the CMO made it', () => {
    const row = pending();
    const change = { byStakeholderId: homeCare.id, on: TODAY, from: { brandPct: 30, performancePct: 63, testPct: 7 }, to: NEW_SPLIT };
    const input = {
      change, approverId: cmo.id, channelId: row.id, channelName: row.channelName, brandId: SPARKLE, brandName: 'Sparkle Dish',
      personName: nameOf, existingIds: [] as string[], at: DEMO_NOW_ISO,
    };
    expect(splitChangeNotice(input)).toMatchObject({
      recipientStakeholderId: cmo.id,
      message: `Split changed by Brand Manager, Home Care on Oct 31: 30/63/7 → 10/85/5 on ${row.channelName}, Sparkle Dish plan. ${CHANGED_AFTER_SUBMISSION}.`,
    });
    expect(splitChangeNotice({ ...input, change: { ...change, byStakeholderId: cmo.id } })).toBeNull();
  });
});

describe('CHAN-012: the register is the owner\'s and the CMO\'s', () => {
  it('lets the owner and the CMO change Partner marketplace, and refuses the assistant in the rule', () => {
    expect(partner.ownerStakeholderId).toBe(campaignManager.id);
    expect(canEditChannel(assistant.role, partner, assistant.id)).toBe(false);
    expect(channelSaveRefusal(assistant.role, assistant.id, partner)).toBe(REGISTER_EDIT_REFUSAL);
    expect(channelSaveRefusal(trade.role, trade.id, partner)).toBe(REGISTER_EDIT_REFUSAL);
    expect(channelSaveRefusal(homeCare.role, homeCare.id, partner)).toBe(REGISTER_EDIT_REFUSAL);
    expect(channelSaveRefusal(campaignManager.role, campaignManager.id, partner)).toBeNull();
    expect(channelSaveRefusal('CMO', cmo.id, partner)).toBeNull();
  });

  it('writes the owner a bell entry when the CMO changes their channel, and none when the owner does', () => {
    const after: ChannelRegisterEntry = { ...partner, peso: 'Paid' };
    const input = { before: partner, after, actorId: cmo.id, actorName: cmo.name, personName: nameOf, existingIds: [], at: DEMO_NOW_ISO };
    expect(channelChangeNotice(input)).toMatchObject({
      recipientStakeholderId: campaignManager.id,
      subjectEntity: 'Channel',
      subjectId: partner.id,
      message: 'Chief Marketing Officer, Meridian changed Partner marketplace on Oct 31, 2026: PESO class none → Paid.',
    });
    expect(channelChangeNotice({ ...input, actorId: campaignManager.id })).toBeNull();
    expect(channelChangeNotice({ ...input, after: partner })).toBeNull();
  });
});

describe('on the page', () => {
  const SPLIT = `/channels?tab=split&brand=${SPARKLE}`;
  const PLANNER = `/channels?tab=planner&brand=${SPARKLE}`;

  it('CHAN-002/006: the Trade Marketing Specialist has no Edit split, no weight inputs and no Add; weights are plain text', () => {
    mountPage(ChannelsPage, SPLIT, 'Trade Marketing Specialist');
    expect(screen.getAllByTestId('channels-split-row').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^Edit split/ })).not.toBeInTheDocument();
    cleanup();
    mountPage(ChannelsPage, PLANNER, 'Trade Marketing Specialist');
    expect(screen.queryAllByLabelText(/^Weight for/)).toHaveLength(0);
    expect(screen.queryAllByRole('button', { name: /^Add channel to/ })).toHaveLength(0);
    const draft = rowsOf(SPARKLE).plan.find((l: ChannelLine) => l.status === 'Draft' && screen.queryByTestId(`mix-weight-${l.id}`))!;
    expect(screen.getByTestId(`mix-weight-${draft.id}`)).toHaveTextContent(`Weight ${draft.weight}`);
  });

  it('CHAN-002/006: the Assistant Brand Manager, who reads the money masked, gets no edit form on Silk Hair', () => {
    mountPage(ChannelsPage, `/channels?tab=split&brand=${SILK}`, 'Assistant Brand Manager');
    expect(screen.queryByRole('button', { name: /^Edit split/ })).not.toBeInTheDocument();
    cleanup();
    mountPage(ChannelsPage, `/channels?tab=planner&brand=${SILK}`, 'Assistant Brand Manager');
    expect(screen.queryAllByRole('button', { name: /^Add channel to/ })).toHaveLength(0);
    expect(screen.queryAllByLabelText(/^Weight for/)).toHaveLength(0);
  });

  it('CHAN-006: the Brand Manager, Home Care changes a weight and is told the weights are saved', () => {
    localStorage.setItem('marcomm-user', homeCare.id);
    mountPage(ChannelsPage, PLANNER, 'Brand Manager');
    const input = screen.getAllByLabelText(/^Weight for/)[0] as HTMLInputElement;
    const next = String(Number(input.value) + 10);
    fireEvent.change(input, { target: { value: next } });
    fireEvent.blur(input);
    expect(toasts.success).toHaveBeenCalledWith('Weights saved for the Sparkle Dish plan');
    expect(storedRows<ChannelLine>(CHANNEL_COLLECTIONS.lines).some((l) => String(l.weight) === next)).toBe(true);
  });

  it('CHAN-002: the Brand Manager, Home Care changes a pending split; it needs re-approval and the CMO sees the old and new split', () => {
    const row = pending();
    const changed = `Split changed by Brand Manager, Home Care on Oct 31: ${pctsOf(row)} → 10/85/5`;
    localStorage.setItem('marcomm-user', homeCare.id);
    mountPage(ChannelsPage, SPLIT, 'Brand Manager');
    click(`Edit split for ${row.channelName}`);
    expect(screen.getByTestId('split-resubmit-note')).toHaveTextContent(CHANGED_AFTER_SUBMISSION);
    type('Brand %', '10');
    type('Performance %', '85');
    type('Test reserve %', '5');
    click('Save split');
    expect(toasts.success).toHaveBeenCalledWith(`Split saved for ${row.channelName}`);
    const saved = rowOf('channels-split', row.id);
    expect(within(saved).getByTestId(`split-changed-${row.id}`)).toHaveTextContent(CHANGED_AFTER_SUBMISSION);
    expect(saved).toHaveTextContent(changed);
    expect(saved).toHaveTextContent(`Waiting on ${financePartner.name}`);
    expect(storedRows<ChannelSplit>(CHANNEL_COLLECTIONS.splits).find((s) => s.brandId === SPARKLE && s.channelId === row.id)).toMatchObject(NEW_SPLIT);
    const notice = storedRows<Notification>('notifications').find((n) => n.id.startsWith(`NTF-CHN-SPL-${SPARKLE}-${row.id}`));
    expect(notice).toMatchObject({ recipientStakeholderId: cmo.id });
    expect(notice?.message).toContain(changed);

    cleanup();
    localStorage.removeItem('marcomm-user');
    mountPage(ChannelsPage, SPLIT, 'CMO');
    const seen = rowOf('channels-split', row.id);
    expect(seen).toHaveTextContent(CHANGED_AFTER_SUBMISSION);
    expect(seen).toHaveTextContent(changed);
    click(`Approve budget for ${row.channelName}`);
    expect(screen.getByRole('dialog')).toHaveTextContent(changed);
    type('Reason', 'Seen the new split');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve budget' }));
    expect(within(rowOf('channels-split', row.id)).queryByTestId(`split-changed-${row.id}`)).not.toBeInTheDocument();
    expect(rowOf('channels-split', row.id)).toHaveTextContent('Approved above limit');
  });

  it('CHAN-012: the Assistant Brand Manager sees Partner marketplace read-only, with whom to ask', () => {
    mountPage(ChannelsPage, '/channels', 'Assistant Brand Manager');
    const row = rowOf('channels-register', partner.id);
    expect(within(row).queryByRole('button', { name: `Classify ${partner.name}` })).not.toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: partner.name })).not.toBeInTheDocument();
    expect(row).toHaveTextContent(askOwnerText(campaignManager.name));
  });

  it('CHAN-012: the Campaign Manager classifies its own channel, and nobody is told', () => {
    mountPage(ChannelsPage, '/channels', 'Campaign Manager');
    click(`Classify ${partner.name}`);
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'PESO class' }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: 'Paid' }));
    click('Save channel');
    expect(toasts.success).toHaveBeenCalledWith(`${partner.name} saved`);
    expect(storedRows<ChannelRegisterEntry>(CREATIVE_COLLECTIONS.channels).find((c) => c.id === partner.id)?.peso).toBe('Paid');
    expect(storedRows<Notification>('notifications').some((n) => n.id.startsWith('NTF-CHN-REG-'))).toBe(false);
  });

  it('CHAN-012: when the CMO classifies it, the Campaign Manager is told', () => {
    mountPage(ChannelsPage, '/channels', 'CMO');
    click(`Classify ${partner.name}`);
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'PESO class' }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: 'Paid' }));
    click('Save channel');
    const notice = storedRows<Notification>('notifications').find((n) => n.id.startsWith(`NTF-CHN-REG-${partner.id}`));
    expect(notice).toMatchObject({
      recipientStakeholderId: campaignManager.id,
      message: 'Chief Marketing Officer, Meridian changed Partner marketplace on Oct 31, 2026: PESO class none → Paid.',
    });
  });
});
