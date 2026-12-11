/**
 * Decisions round on Meridian (cpg), campaign work: EXEC-012 (Done with open dependencies is
 * a warning, "Mark done anyway?", not a refusal) and CAMP-003 (kept: "Plan line" stays
 * optional on New campaign) and AGY-001 (a held agency fee may be released with a reason
 * before its outcome is confirmed; the CMO is told), LRN-002 (a post-launch review may not
 * link to a live campaign) and LIFE-001 (specialists open Brand to Demand on their own stages).
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { toast } from 'sonner';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import {
  AGENCY_COLLECTIONS, feeAmountText, getAgenciesSeed, releaseFee, releaseNotices, scorecardContextFor, feeCellRef,
  type AgencyFee, type AgencyRecord,
} from '@/data/enterprise/agencies';
import { getEnterpriseDB } from '@/data/enterprise';
import { cellFor, currencyOf } from '@/data/enterprise/scorecard';
import AgenciesPage from '@/pages/AgenciesPage';
import LifecyclePage from '@/pages/LifecyclePage';
import { buildReview, emptyReviewDraft, liveCampaignRefusal } from '@/data/enterprise/learning';
import { getPackDB } from '@/data/seed';
import { SPECIALIST_STAGES, ownStagesOf } from '@/lib/lifecycle';
import { NEW_ORG_ROLES } from '@/lib/orgRoles';
import type { Notification } from '@/data/types';
import { dependencyWarning, getExecutionSeed, incompleteDependencies, type ExecutionTask } from '@/data/enterprise/execution';
import type { AppRole, Campaign } from '@/data/types';
import CampaignList from '@/pages/CampaignList';
import ExecutionPage from '@/pages/ExecutionPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const PACK = 'cpg';
const seed = getExecutionSeed(PACK);
const people = routablePeople(PACK);
const person = (id: string) => people.find((p) => p.id === id) as (typeof people)[number];
const CAMPAIGN_MANAGER = 'STK-007';
const BM_HOME = 'STK-G09';
const REVIEW_TASK = 'Prepare the post-launch review for Silk Hair Repair Ritual — India';

const mountAs = (path: string, userId: string, extra?: ReactElement) => {
  localStorage.setItem('marcomm-scope', JSON.stringify({}));
  localStorage.setItem('marcomm-user', userId);
  return mountPage(ExecutionPage, path, person(userId).role as AppRole, extra);
};
const taskNow = (id: string) => storedRows<ExecutionTask>('execution.tasks').find((t) => t.id === id);
const pick = async (combobox: string, option: string | RegExp) => {
  fireEvent.keyDown(await screen.findByRole('combobox', { name: combobox }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: option }));
};

beforeAll(() => installPageStubs());
beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('EXEC-012 (decided): Done with open dependencies warns, and the move goes ahead on confirm', () => {
  const task = seed.tasks.find((t) => t.id === 'TSK-035') as ExecutionTask;

  it('words the warning for Done and for In progress', () => {
    expect(incompleteDependencies(task, seed.tasks)).toHaveLength(3);
    expect(dependencyWarning(task, 'Done', seed.tasks)).toBe('3 tasks this depends on are not done. Mark done anyway?');
    expect(dependencyWarning(task, 'In progress', seed.tasks)).toBe('3 tasks this depends on are not done. Start anyway?');
    expect(dependencyWarning(task, 'Blocked', seed.tasks)).toBeNull();
  });

  it('on the board, "Mark done anyway" moves it to Done; Cancel leaves it where it was', async () => {
    const success = vi.spyOn(toast, 'success');
    mountAs('/execution?tab=board&campaign=CMP-006', CAMPAIGN_MANAGER);
    await pick(`Move ${REVIEW_TASK} to`, 'Done');
    let confirm = await screen.findByTestId('decision-confirm');
    expect(confirm).toHaveTextContent(`Move ${REVIEW_TASK} to Done?`);
    expect(confirm).toHaveTextContent('3 tasks this depends on are not done. Mark done anyway?');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(taskNow('TSK-035')?.status ?? 'To do').toBe('To do');
    expect(screen.queryByTestId('board-refused')).toBeNull();

    await pick(`Move ${REVIEW_TASK} to`, 'Done');
    confirm = await screen.findByTestId('decision-confirm');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Mark done anyway' }));
    await waitFor(() => expect(taskNow('TSK-035')?.status).toBe('Done'));
    expect(success).toHaveBeenCalledWith(`${REVIEW_TASK} moved to Done`);
    expect(screen.queryByTestId('board-refused')).toBeNull();
  });
});

describe('CAMP-003 (kept): "Plan line" stays optional on New campaign', () => {
  it('creates a draft with no plan line once the required fields are set', async () => {
    localStorage.setItem('marcomm-user', BM_HOME);
    mountPage(CampaignList, '/campaigns', 'Brand Manager');
    fireEvent.click(screen.getByRole('button', { name: /New campaign/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('combobox', { name: 'Plan line' })).toHaveTextContent('No plan line');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Sparkle Dish winter sampling' } });
    await pick('Classification', 'Public');
    await pick('Goal', /Replace deep multi-buys/);
    fireEvent.click(within(within(dialog).getByText('IN — India').closest('label') as HTMLElement).getByRole('checkbox'));
    fireEvent.change(within(dialog).getByLabelText(/^Budget allocation/), { target: { value: '25000' } });
    const create = within(dialog).getByRole('button', { name: /Create draft/ }) as HTMLButtonElement;
    expect(create.disabled).toBe(false);
    fireEvent.click(create);
    await waitFor(() => expect(storedRows<Campaign>('campaigns').some((c) => c.name === 'Sparkle Dish winter sampling')).toBe(true));
  });
});

describe('AGY-001 (decided): a held fee is released before its outcome is confirmed, with a reason', () => {
  const agencies = getAgenciesSeed(PACK);
  const saltmarsh = agencies.records.find((r) => r.name === 'Saltmarsh Creative') as AgencyRecord;
  const fee = agencies.fees.find((f) => f.agencyId === saltmarsh.id && !f.confirmedAt) as AgencyFee;
  const cell = cellFor(scorecardContextFor(PACK), feeCellRef(fee));
  const manager = people.find((p) => p.name.startsWith('Campaign Manager, Meridian Marketing')) as (typeof people)[number];
  const cmo = people.find((p) => p.name.startsWith('Chief Marketing Officer')) as (typeof people)[number];
  const actor = { role: 'Campaign Manager' as AppRole, stakeholderId: manager.id };
  const REASON = 'Contract pays the retainer share before the quarter closes.';
  const amount = feeAmountText(fee, currencyOf([fee.brandId], getEnterpriseDB(PACK)));

  it('refuses without a reason, records the reason and the early release with one, and tells the CMO', () => {
    expect(releaseFee(fee, saltmarsh, cell, 'up', actor)).toMatchObject({ ok: false, reason: expect.stringContaining('Give a reason to release it before the outcome is confirmed') });
    expect(releaseFee(fee, saltmarsh, cell, 'up', actor, 'T', 'too short')).toMatchObject({ ok: false, reason: 'Give a reason of at least 10 characters.' });
    const result = releaseFee(fee, saltmarsh, cell, 'up', actor, 'T', REASON);
    expect(result).toEqual({ ok: true, patch: { releasedByStakeholderId: manager.id, releasedAt: 'T', releaseNote: REASON, releasedBeforeOutcome: true } });
    const notices = releaseNotices({ fee: { ...fee, releaseNote: REASON, releasedBeforeOutcome: true }, record: saltmarsh, currency: 'EUR', people, actor: { id: manager.id, name: manager.name } });
    expect(notices.map((n) => n.recipientStakeholderId)).toContain(cmo.id);
  });

  it('on "Fees held", Release asks for a reason, the fee reads Released, and the CMO is told', async () => {
    localStorage.setItem('marcomm-user', manager.id);
    mountPage(AgenciesPage, '/agencies', 'Campaign Manager');
    fireEvent.click(await screen.findByRole('button', { name: 'Show fees held' }));
    const row = () => screen.getAllByTestId('agencies-fees-row').find((r) => r.getAttribute('data-row-id') === fee.id) as HTMLElement;
    await screen.findAllByTestId('agencies-fees-row');
    expect(row()).toHaveTextContent('Held');
    fireEvent.click(within(row()).getByRole('button', { name: `Release ${fee.label}` }));
    const confirm = screen.getByTestId('decision-confirm');
    expect(confirm).toHaveTextContent('Its outcome is not confirmed yet');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Release' }));
    expect(storedRows<AgencyFee>(AGENCY_COLLECTIONS.fees).find((f) => f.id === fee.id)?.releasedAt ?? '').toBe('');
    fireEvent.change(within(confirm).getByRole('textbox'), { target: { value: REASON } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Release' }));
    await waitFor(() => expect(storedRows<AgencyFee>(AGENCY_COLLECTIONS.fees).find((f) => f.id === fee.id)).toMatchObject({ releasedBeforeOutcome: true, releaseNote: REASON }));
    const toCmo = storedRows<Notification>('notifications').filter((n) => n.recipientStakeholderId === cmo.id && n.id.startsWith('NTF-FEE-RELEASED-'));
    expect(toCmo.map((n) => n.message)).toEqual([
      `${fee.label} for Saltmarsh Creative was released by ${manager.name} on Oct 31, 2026 before its outcome was confirmed: ${amount}. Reason: ${REASON}`,
    ]);
  });
});

describe('LRN-002 (decided): a post-launch review may not link to a live campaign', () => {
  const db = getPackDB(PACK);
  const live = db.campaigns.find((c) => c.id === 'CMP-001') as Campaign;
  const ended = db.campaigns.find((c) => c.status === 'Completed') as Campaign;
  const draft = { ...emptyReviewDraft(live.brandId, CAMPAIGN_MANAGER), title: 'Multi-buy season: what we learned' };

  it('refuses CMP-001 while it is live, as a draft and on submit, and allows an ended campaign', () => {
    expect(live.status).toBe('Live');
    const refusal = `${live.name} is live. A post-launch review links to a campaign once it has ended.`;
    expect(liveCampaignRefusal(live)).toBe(refusal);
    expect(buildReview({ ...draft, campaignId: live.id }, 'Draft', db.campaigns)).toEqual({ ok: false, errors: { campaignId: refusal } });
    const submitted = buildReview({ ...draft, campaignId: live.id }, 'Submitted', db.campaigns);
    expect(submitted.ok === false && submitted.errors.campaignId).toBe(refusal);
    expect(buildReview({ ...draft, campaignId: ended.id }, 'Draft', db.campaigns).ok).toBe(true);
    expect(buildReview(draft, 'Draft', db.campaigns).ok).toBe(true);
  });
});

describe('LIFE-001 (decided): specialists open Brand to Demand on their own stages', () => {
  it('maps only structure roles, to real stages', () => {
    for (const [role, stages] of Object.entries(SPECIALIST_STAGES)) {
      expect(NEW_ORG_ROLES as readonly string[], role).toContain(role);
      expect(stages.length).toBeGreaterThan(0);
    }
    expect(ownStagesOf('Content Strategist / Copywriter')).toEqual(['create', 'activate']);
    expect(ownStagesOf('Graphic Designer')).toEqual(['create']);
    expect(ownStagesOf('CMO')).toEqual([]);
  });

  it('as Graphic Designer the page opens on Create, and "Your stages" widens to all eight', () => {
    mountPage(LifecyclePage, '/lifecycle', 'Graphic Designer' as AppRole);
    const toggle = screen.getByTestId('own-stages');
    expect(toggle).toHaveTextContent('Your stages: Create');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    const pipeline = () => screen.getAllByRole('link').filter((a) => /\?stage=/.test(a.getAttribute('href') ?? ''));
    expect(pipeline().map((a) => (a.getAttribute('href') ?? '').replace(/^.*\?/, ''))).toEqual(['stage=create']);
    fireEvent.click(toggle);
    expect(pipeline()).toHaveLength(8);
  });

  it('a lead sees every stage, with no "Your stages"', () => {
    mountPage(LifecyclePage, '/lifecycle', 'CMO');
    expect(screen.queryByTestId('own-stages')).toBeNull();
  });
});
