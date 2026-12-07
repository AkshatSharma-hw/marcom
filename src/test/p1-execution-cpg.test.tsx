/**
 * P1/P2 wave on Meridian, Campaign execution: EXEC-002, EXEC-003, EXEC-004, EXEC-006,
 * EXEC-007, EXEC-008, EXEC-009 and EXEC-012 (start with open dependencies). EXEC-011 and
 * EXEC-012's Blocked reason are walked in wf-002-campaign-chain-cpg; EXEC-005 in
 * store-promotion-chain-cpg; EXEC-010 in wf-007-leftovers-cpg.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { toast } from 'sonner';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { CampaignLateWatcher } from '@/components/execution/CampaignLateWatcher';

import { heldScope, routablePeople, seedGrants } from '@/data/enterprise/access';
import {
  CANNOT_GO_LIVE_TEXT, ROLE_NOTE, campaignHealthOf, campaignTeam, executionTiles, getExecutionSeed, lateAlertTeam, lateAlertsDue,
  pmoRecipients, taskOverdueDays, type ExecutionTask, type HealthLogEntry,
} from '@/data/enterprise/execution';
import { getPlanningSeed } from '@/data/enterprise/planning';
import { getPackDB } from '@/data/seed';
import type { AppRole, Notification } from '@/data/types';
import ExecutionPage from '@/pages/ExecutionPage';
import { ExecutionControls } from '@/components/admin/DemoControls';
import { pickInDemoControl, runDemoControl } from './sweep/demoControls';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const seed = getExecutionSeed(PACK);
const people = routablePeople(PACK);
const person = (id: string) => people.find((p) => p.id === id) as (typeof people)[number];
const nameOf = (id: string) => person(id).name;
const campaign = (id: string) => db.campaigns.find((c) => c.id === id)!;
const record = (id: string) => seed.records.find((r) => r.id === id)!;

const CAMPAIGN_MANAGER = 'STK-007';
const BM_HOME = 'STK-G09';
const BM_BPC = 'STK-G08';
const ABM_BPC = 'STK-O14';
const REGIONAL_MARKETING = 'STK-G03';
const REGIONAL_RETAIL = 'STK-O04';
const VP_BRAND = 'STK-O02';
const CEO = 'STK-005';

const mountAs = (path: string, userId: string, extra?: ReactElement) => {
  localStorage.setItem('marcomm-scope', JSON.stringify({}));
  localStorage.setItem('marcomm-user', userId);
  return mountPage(ExecutionPage, path, person(userId).role as AppRole, extra);
};
const taskNow = (id: string) => storedRows<ExecutionTask>('execution.tasks').find((t) => t.id === id);
const pick = async (combobox: string, option: string) => {
  fireEvent.keyDown(await screen.findByRole('combobox', { name: combobox }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: option }));
};
const openTask = async (title: string) => fireEvent.click(await screen.findByRole('button', { name: title }));

beforeAll(() => installPageStubs());
beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('EXEC-003: owner, persona and asset are read-only without edit rights', () => {
  it('as Regional Marketing Lead, India, the task dialog shows Owner as text', async () => {
    mountAs('/execution?tab=board&campaign=CMP-001', REGIONAL_MARKETING);
    await openTask('Multi-buy season social');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('task-readonly-owner')).toHaveTextContent('Campaign Manager, Meridian Marketing');
    expect(within(dialog).getByTestId('task-readonly-persona')).toBeInTheDocument();
    expect(within(dialog).getByTestId('task-readonly-asset')).toBeInTheDocument();
    expect(within(dialog).queryByRole('combobox', { name: 'Owner' })).not.toBeInTheDocument();
  });

  it('as Campaign Manager, an owner change saves at once, toasts and tells the new owner', async () => {
    const success = vi.spyOn(toast, 'success');
    mountAs('/execution?tab=board&campaign=CMP-001', CAMPAIGN_MANAGER);
    await openTask('Household recipe email');
    await pick('Owner', 'Brand Manager, Home Care');
    await waitFor(() => expect(taskNow('TSK-003')?.ownerStakeholderId).toBe(BM_HOME));
    expect(success).toHaveBeenCalledWith('Owner changed to Brand Manager, Home Care');
    const bell = storedRows<Notification>('notifications').filter((n) => n.recipientStakeholderId === BM_HOME && n.id.startsWith('NTF-TSK-OWN-'));
    expect(bell.map((n) => n.message)).toEqual([
      'Campaign Manager, Meridian Marketing made you the owner of Household recipe email on Sparkle Dish Multi-buy Season — India.',
    ]);
    /* Reopened, the owner is still the new one. */
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await openTask('Household recipe email');
    expect(await screen.findByRole('combobox', { name: 'Owner' })).toHaveTextContent('Brand Manager, Home Care');
  });
});

describe('EXEC-004: task owners come from the campaign team; personas match the brand', () => {
  it('the team for CMP-001 holds the brand people and the Campaign Manager, and nobody outside', () => {
    const names = campaignTeam(campaign('CMP-001'), people).map((p) => p.name);
    expect(names).toEqual(expect.arrayContaining([
      'Brand Manager, Home Care', 'Head of Brand, Meridian', 'Campaign Manager, Meridian Marketing', 'Creative Lead, Enterprise Marketing',
    ]));
    for (const outsider of ['Claims Counsel, Enterprise Legal', 'Chief Executive, Meridian Consumer Group', 'Sales Executive, India Modern Trade', 'Brand Manager, Beauty & Personal Care']) {
      expect(names).not.toContain(outsider);
    }
  });

  it('seeded Silk Hair persona tasks target "Salon-quality hair shopper" and belong to the Assistant Brand Manager', () => {
    const silk = seed.tasks.filter((t) => campaign(t.campaignId).brandId === 'BRD-005' && t.title.startsWith('Adapt the plan for'));
    expect(silk.length).toBeGreaterThan(0);
    for (const t of silk) {
      expect(t.title).toBe('Adapt the plan for Salon-quality hair shopper');
      expect(t.ownerStakeholderId).toBe(ABM_BPC);
    }
    /* The review waits only on its own campaign's tasks. */
    const review = seed.tasks.find((t) => t.campaignId === 'CMP-006' && t.title.startsWith('Prepare the post-launch review'))!;
    for (const id of review.dependsOn) expect(seed.tasks.find((t) => t.id === id)?.campaignId).toBe('CMP-006');
  });

  it('as Brand Manager, Beauty & Personal Care, New task defaults to them and lists only the team; the card reads the persona name', async () => {
    mountAs('/execution?tab=board&campaign=CMP-006', BM_BPC);
    expect((await screen.findAllByText('For Salon-quality hair shopper')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /New task/ }));
    const owner = await screen.findByRole('combobox', { name: 'Owner' });
    expect(owner).toHaveTextContent('Brand Manager, Beauty & Personal Care');
    fireEvent.keyDown(owner, { key: 'ArrowDown' });
    const options = (await screen.findAllByRole('option')).map((o) => o.textContent);
    expect(options).toContain('Assistant Brand Manager, Beauty & Personal Care');
    expect(options).toContain('Campaign Manager, Meridian Marketing');
    expect(options).not.toContain('Claims Counsel, Enterprise Legal');
    expect(options).not.toContain('Chief Executive, Meridian Consumer Group');
    expect(options).not.toContain('Brand Manager, Home Care');
  });
});

describe('EXEC-006: overdue tasks and campaigns that cannot go live count as at risk', () => {
  const lines = getPlanningSeed(PACK).planLines;

  it('the Silk Hair persona task due Oct 1 is "Overdue 30 days", and CMP-006 is at risk for it', () => {
    const task = seed.tasks.find((t) => t.campaignId === 'CMP-006' && t.title.startsWith('Adapt the plan'))!;
    expect(task.dueDate).toBe('2026-10-01');
    expect(taskOverdueDays(task)).toBe(30);
    const health = campaignHealthOf(campaign('CMP-006'), record('CMP-006'), lines, undefined, seed.tasks);
    expect(health.status).not.toBe('On track');
    expect(health.reasons.map((r) => r.text)).toContain('At risk: 1 task is past the due date, overdue up to 30 days.');
  });

  it('Silk Hair Salon Partners — Brazil reads "At risk: no focus area, no goal — cannot go live"', () => {
    expect(campaign('CMP-008').name).toBe('Silk Hair Salon Partners — Brazil');
    const health = campaignHealthOf(campaign('CMP-008'), record('CMP-008'), lines, undefined, seed.tasks);
    expect(health.status).toBe('At risk');
    expect(health.reasons.map((r) => r.text)).toContain(CANNOT_GO_LIVE_TEXT);
    expect(CANNOT_GO_LIVE_TEXT).toBe('At risk: no focus area, no goal — cannot go live.');
  });

  it('the board card shows "Overdue 30 days" and the tiles count overdue tasks', async () => {
    mountAs('/execution?tab=board&campaign=CMP-006', CAMPAIGN_MANAGER);
    const card = (await screen.findAllByTestId('task-card')).find((c) => c.textContent?.includes('Adapt the plan for Salon-quality hair shopper'))!;
    expect(within(card).getByTestId('task-overdue')).toHaveTextContent('Overdue 30 days');
    expect(screen.getByText('Overdue tasks')).toBeInTheDocument();
  });
});

describe('EXEC-007: late alerts reach the Brand Manager, the ABM and the regional lead', () => {
  it('a late Silk Hair Repair Ritual — India alerts its owner, the ABM, the Regional Retail Manager, India and the Chief Executive', () => {
    const grants = seedGrants(PACK);
    const team = lateAlertTeam(campaign('CMP-006'), people, (id) => heldScope(id, grants).regionIds);
    expect(team).toEqual([BM_BPC, ABM_BPC, REGIONAL_RETAIL]);
    const entry: HealthLogEntry = { id: 'HLG-CMP-006-9', campaignId: 'CMP-006', sequence: 9, from: 'At risk', to: 'Late', at: '2026-10-31T09:00:00Z', reason: 'Peak week was due Oct 30, 2026.' };
    const alerts = lateAlertsDue([entry], db.campaigns, pmoRecipients(db.stakeholders), [], (id) => (id === 'CMP-006' ? team : []));
    expect(alerts.map((n) => n.recipientStakeholderId).sort()).toEqual([BM_BPC, ABM_BPC, REGIONAL_RETAIL, CEO].sort());
    expect(alerts[0].message).toBe('Silk Hair Repair Ritual — India is late. Peak week was due Oct 30, 2026.');
  });

  it('Sparkle Dish in India reaches Brand Manager, Home Care, not the Beauty & Personal Care team', () => {
    const grants = seedGrants(PACK);
    expect(lateAlertTeam(campaign('CMP-001'), people, (id) => heldScope(id, grants).regionIds)).toEqual([BM_HOME, REGIONAL_RETAIL]);
  });

  it('"Miss next milestone" on Silk Hair Repair Ritual — India puts the alert in the Brand Manager\'s and the ABM\'s bells; the row names them with no "(PMO)"', async () => {
    /* ADMIN-002: the control sits in Administration > Demo controls; the page has none. */
    mountAs('/execution?tab=health', CAMPAIGN_MANAGER, <><CampaignLateWatcher /><ExecutionControls /></>);
    expect(screen.queryByRole('button', { name: /Simulate: miss next milestone/ })).not.toBeInTheDocument();
    await pickInDemoControl('Campaign execution', 'Campaign', 'Silk Hair Repair Ritual — India');
    await runDemoControl('Campaign execution', 'Miss next milestone', 'Simulate');
    await waitFor(() => {
      const late = storedRows<Notification>('notifications').filter((n) => n.id.startsWith('NTF-EXE-LATE-CMP-006-'));
      expect(late.map((n) => n.recipientStakeholderId)).toEqual(expect.arrayContaining([BM_BPC, ABM_BPC, REGIONAL_RETAIL, CEO]));
    });
    const row = (await screen.findAllByTestId('execution-alerts-row')).find((r) => r.getAttribute('data-row-id')?.startsWith('HLG-CMP-006-'))!;
    expect(row).toHaveTextContent(`${nameOf(BM_BPC)}, ${nameOf(ABM_BPC)}, ${nameOf(REGIONAL_RETAIL)} and ${nameOf(CEO)}`);
    expect(row.textContent).not.toContain('(PMO)');
  });
});

describe('EXEC-008 and EXEC-009: the tile states its target; the note names real roles', () => {
  it('"Campaigns on track 60% (3 of 5) · Target 80%: At risk"', () => {
    const health = [...Array(3).fill({ status: 'On track' }), { status: 'At risk' }, { status: 'Late' }];
    const [tile] = executionTiles({ health, pendingApprovals: 0, overdueApprovals: 0, waitingTasks: 0 });
    expect([tile.name, tile.valueText, tile.unitLabel, tile.status]).toEqual(['Campaigns on track', '60% (3 of 5)', 'Target 80%', 'At risk']);
    expect(tile.sourceLabel).not.toMatch(/Seeded|simulated/);
  });

  it('the page note reads in plain roles', async () => {
    expect(ROLE_NOTE).toBe('Campaign Manager edits. Task owners update their own tasks. Brand Manager and Claims Counsel approve by risk tier. Late alerts go to the campaign owner and the Brand Manager.');
    mountAs('/execution', CAMPAIGN_MANAGER);
    expect(await screen.findByText(ROLE_NOTE)).toBeInTheDocument();
  });
});

describe('EXEC-002: viewers of the Approvals tab see who decides', () => {
  it('as VP of Brand, EXA-001 reads "Read only: routed to Brand Manager, Home Care (Brand Manager)." with no decision buttons', async () => {
    mountAs('/execution?tab=approvals', VP_BRAND);
    fireEvent.click(await screen.findByRole('button', { name: 'sparkle-dish-festive-kitchen.jpg' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('approval-read-only')).toHaveTextContent('Read only: routed to Brand Manager, Home Care (Brand Manager).');
    expect(within(dialog).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Reject and return' })).not.toBeInTheDocument();
  });

  it('the routed Brand Manager, Home Care sees no read-only line and can decide', async () => {
    mountAs('/execution?tab=approvals', BM_HOME);
    fireEvent.click(await screen.findByRole('button', { name: 'sparkle-dish-festive-kitchen.jpg' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByTestId('approval-read-only')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Approve' })).toBeInTheDocument();
  });
});

describe('EXEC-012: starting a task with open dependencies asks first', () => {
  it('"Prepare the post-launch review" to In progress warns "3 tasks this depends on are not done"', async () => {
    const success = vi.spyOn(toast, 'success');
    mountAs('/execution?tab=board&campaign=CMP-006', CAMPAIGN_MANAGER);
    await pick('Move Prepare the post-launch review for Silk Hair Repair Ritual — India to', 'In progress');
    const confirm = await screen.findByTestId('decision-confirm');
    expect(confirm).toHaveTextContent('3 tasks this depends on are not done. Start anyway?');
    expect(taskNow('TSK-035')?.status ?? 'To do').toBe('To do');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Start anyway' }));
    await waitFor(() => expect(taskNow('TSK-035')?.status).toBe('In progress'));
    expect(success).toHaveBeenCalledWith('Prepare the post-launch review for Silk Hair Repair Ritual — India moved to In progress');
  });
});
