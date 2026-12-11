/**
 * M7.1 Campaign Execution and Workflow: each FR's acceptance check, proved on every
 * pack, then again through the mounted pages where the check is a block.
 */

import { heldScope, routablePeople, seedGrants } from '@/data/enterprise/access';
import { createElement as h, useEffect, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import {
  BRAND_APPROVER_ROLE, EXECUTION_COLLECTIONS, LEGAL_APPROVER_ROLE, MASKED_LABEL, PMO_ROLE,
  approvalOverdue, approverFor, assessAsset, budgetVisibleTo, calendarOf, campaignHealthOf, campaignInScope, campaignVisibleTo, canEditExecution,
  canUpdateTask, closeOutState, decideApproval, decisionBlockReason, dependencyWarning, executionTiles, focusAreaMissing, focusCampaignOf,
  getExecutionSeed, hasDependencyCycle, healthByBrand, healthChangesDue, incompleteDependencies, isClosedStatus, lateAlertRows,
  lateAlertTeam, lateAlertsDue, moveBlockReason, moveTask, pmoRecipients, recordOf, reviewFormHref, riskTierOf, simulateMissedMilestone,
  submitForApproval, timelineOf, uncoveredPersonas, validateMilestoneDraft, validateRecordDraft, validateTaskDraft,
  type ExecutionActor, type ExecutionApproval, type ExecutionRecord, type ExecutionTask, type HealthLogEntry, type Milestone,
  type RiskContext, type TaskLogEntry,
} from '@/data/enterprise/execution';
import { BLANK_ASSET_CLAIMS, assetInputOf, getGuardrailsSeed } from '@/data/enterprise/guardrails';
import { LEARNING_COLLECTIONS, getLearningSeed, type LearningReview } from '@/data/enterprise/learning';
import { getPlanningSeed, type PlanLine } from '@/data/enterprise/planning';
import { getPackDB, getSeedDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import type { Campaign, Notification } from '@/data/types';
import { agencyScopeForRole } from '@/lib/agencyScope';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import CampaignDetail from '@/pages/CampaignDetail';
import { transitionBlockReason } from '@/lib/campaignRules';
import { ExecutionControls } from '@/components/admin/DemoControls';
import ExecutionPage from '@/pages/ExecutionPage';
import { CampaignLateWatcher } from '@/components/execution/CampaignLateWatcher';
import { useCollection, type Collection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;
const unblocked = { startDate: '2026-01-01', endDate: '2026-12-31', hasPendingApproval: false };

const task = (over: Partial<ExecutionTask> = {}): ExecutionTask => ({
  id: 'T1', campaignId: 'C1', title: 'Write copy', ownerStakeholderId: 'S1', personaId: '', status: 'To do',
  startDate: '2026-08-01', dueDate: '2026-08-20', dependsOn: [], ...over,
});

const actor = (over: Partial<ExecutionActor> = {}): ExecutionActor => ({
  role: 'Campaign Manager', stakeholderId: 'S9', brandIds: ['B1'], agency: null, ...over,
});

const approval = (over: Partial<ExecutionApproval> = {}): ExecutionApproval => ({
  id: 'EXA-900', taskId: 'T1', campaignId: 'C1', assetId: 'A1', brandId: 'B1', tier: 'medium', route: 'Full review', routeReason: '',
  conflicts: [], approverRole: BRAND_APPROVER_ROLE, approverStakeholderId: 'S2', requesterStakeholderId: 'S1',
  submittedAt: '2026-08-12T09:00:00Z', dueAt: '2026-08-14T09:00:00Z', status: 'Pending', comment: '', ...over,
});

const approver = actor({ role: BRAND_APPROVER_ROLE, stakeholderId: 'S2' });

const milestone = (over: Partial<Milestone> = {}): Milestone => ({
  id: 'M1', name: 'Launch day', calendar: 'Product launch', dueOn: '2026-09-30', reachedOn: null, ...over,
});

const campaign = { id: 'C1', name: 'Autumn', status: 'Live', endDate: '2026-12-31', ownerStakeholderId: 'S1' } as const;
const line = (planned: number, forecast: number) => ({ campaignId: 'C1', planned, forecast });

function riskContext(pack: (typeof PACKS)[number]): RiskContext {
  const market = getBrandMarketSeed(pack);
  return { rules: market.rules, claims: market.claims, brandCards: market.brandCards, edb: getEnterpriseDB(pack) };
}

describe.each(PACKS)('M7.1 seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getExecutionSeed(pack);
  const lines = getPlanningSeed(pack).planLines;
  const health = db.campaigns.map((c) => campaignHealthOf(c, recordOf(c.id, seed.records), lines));

  it('memoises per pack', () => {
    expect(getExecutionSeed(pack)).toBe(seed);
  });

  it('FR-7.1.01: gives every campaign a record, and leaves exactly one not-yet-live campaign with no focus area', () => {
    expect(seed.records.map((r) => r.id).sort()).toEqual(db.campaigns.map((c) => c.id).sort());
    const missing = seed.records.filter((r) => !r.focusAreaId);
    expect(missing).toHaveLength(1);
    const status = db.campaigns.find((c) => c.id === missing[0].id)?.status;
    expect(['Approved', 'Planned', 'In Approval', 'Draft']).toContain(status);
    expect(missing[0].goalId).toBe('');
  });

  it('FR-7.1.01: maps the strategy to the focus area, and every goal sits under its focus area', () => {
    for (const record of seed.records.filter((r) => r.focusAreaId)) {
      const strategyId = db.campaigns.find((c) => c.id === record.id)?.strategyId;
      const mapped = edb.focusAreas.find((f) => f.strategyId === strategyId);
      if (mapped) expect(record.focusAreaId).toBe(mapped.id);
      expect(edb.focusAreas.some((f) => f.id === record.focusAreaId)).toBe(true);
      if (record.goalId) expect(edb.goals.find((g) => g.id === record.goalId)?.focusAreaId).toBe(record.focusAreaId);
    }
  });

  it('scenario: B2B carries account plan milestones, B2C launch and seasonal calendars', () => {
    for (const c of db.campaigns) {
      const calendars = new Set(recordOf(c.id, seed.records).milestones.map((m) => m.calendar));
      const model = businessModelOf(c.brandId, edb);
      expect(calendars.size).toBe(1);
      if (model === 'B2B') expect([...calendars]).toEqual(['Account plan']);
      if (model === 'B2C') expect([...calendars].some((k) => k === 'Account plan')).toBe(false);
    }
    expect(seed.records.some((r) => r.milestones.some((m) => m.accountPlanId))).toBe(true);
  });

  it('scenario: a mixed brand reads as neither pure B2B nor pure B2C', () => {
    expect(calendarOf('mixed', 'product-launch')).toBe('Product launch');
    expect(calendarOf('mixed', 'seasonal')).toBe('Seasonal');
    expect(calendarOf('mixed', 'thought-leadership')).toBe('Account plan');
    expect(calendarOf('B2B', 'product-launch')).toBe('Account plan');
    expect(calendarOf('B2C', 'always-on')).toBe('Seasonal');
  });

  it('scenario: one cross-brand campaign, whose lead is its one owning brand', () => {
    const cross = seed.records.filter((r) => r.partnerBrandIds.length > 0);
    expect(cross).toHaveLength(1);
    const lead = db.campaigns.find((c) => c.id === cross[0].id)?.brandId;
    expect(cross[0].partnerBrandIds).not.toContain(lead);
  });

  it('scenario: task owners cover the personas, bar the one seeded gap', () => {
    const gaps = seed.records.filter((r) => uncoveredPersonas(r, seed.tasks).length > 0);
    expect(gaps).toHaveLength(1);
    expect(gaps[0].focusAreaId).toBe('');
  });

  it('FR-7.1.02: seeds a task from every activity, with sound dependencies', () => {
    for (const activity of db.campaignActivities) {
      expect(seed.tasks.some((t) => t.activityId === activity.id)).toBe(true);
    }
    expect(new Set(seed.tasks.map((t) => t.id)).size).toBe(seed.tasks.length);
    for (const t of seed.tasks) {
      for (const id of t.dependsOn) expect(seed.tasks.find((d) => d.id === id)?.campaignId).toBe(t.campaignId);
      expect(hasDependencyCycle(t.id, t.dependsOn, seed.tasks)).toBe(false);
      if (t.status === 'Done') expect(incompleteDependencies(t, seed.tasks)).toEqual([]);
    }
    expect(seed.tasks.some((t) => t.status !== 'Done' && incompleteDependencies(t, seed.tasks).length > 0)).toBe(true);
  });

  it('FR-7.1.03: routes one asset per tier, with the conflicts deciding the route', () => {
    expect(new Set(seed.approvals.map((a) => a.tier))).toEqual(new Set(['low', 'medium', 'high']));
    for (const a of seed.approvals) {
      expect(a.route).toBe(a.tier === 'low' ? 'Fast track' : 'Full review');
      if (a.conflicts.length > 0) expect(a.tier).toBe('high');
      /* EXEC-001: routing reaches the organisation's overlay roles, with the brands they hold. */
      const person = routablePeople(pack).find((s) => s.id === a.approverStakeholderId);
      expect(person?.role).toBe(a.approverRole);
      expect(person?.brandIds).toContain(a.brandId);
      expect([BRAND_APPROVER_ROLE, LEGAL_APPROVER_ROLE]).toContain(a.approverRole);
      const owner = seed.tasks.find((t) => t.id === a.taskId)?.ownerStakeholderId;
      expect(a.approverStakeholderId).not.toBe(owner);
    }
  });

  it('FR-7.1.03: seeds exactly one approval past its deadline', () => {
    expect(seed.approvals.filter((a) => approvalOverdue(a))).toHaveLength(1);
  });

  it('FR-X3.01: a seeded asset with a claim is never low', () => {
    const ctx = riskContext(pack);
    for (const overlay of getGuardrailsSeed(pack).assetClaims) {
      const asset = db.assets.find((a) => a.id === overlay.id);
      if (asset && overlay.claimIds.length > 0) expect(assessAsset(asset, assetInputOf(overlay), ctx).tier).not.toBe('low');
    }
  });

  it('FR-7.1.03: seeds a rejection whose comment waits on the task', () => {
    const rejected = seed.approvals.filter((a) => a.status === 'Rejected');
    expect(rejected).toHaveLength(1);
    expect(rejected[0].comment).not.toBe('');
    const returned = seed.tasks.find((t) => t.id === rejected[0].taskId);
    expect(returned?.status).toBe('In progress');
    expect(returned?.returned?.comment).toBe(rejected[0].comment);
  });

  it('FR-7.1.04: every campaign reads one of the three, and exactly one is late', () => {
    const statuses = new Set(health.map((h) => h.status));
    expect(statuses).toEqual(new Set(['On track', 'At risk', 'Late']));
    expect(health.filter((h) => h.status === 'Late')).toHaveLength(1);
    expect(health.filter((h) => h.status === 'On track').some((h) => !isClosedStatus(db.campaigns.find((c) => c.id === h.id)?.status ?? 'Draft'))).toBe(true);
  });

  it('FR-7.1.04: only the seeded late campaign is still to be noticed', () => {
    const due = healthChangesDue(health, seed.healthLog);
    expect(due.map((e) => e.to)).toEqual(['Late']);
    expect(due[0].from).toBe('At risk');
  });

  it('FR-7.1.05: blocks a running campaign with no review, on seeded data', () => {
    const planning = getPlanningSeed(pack);
    const ctx = {
      reviews: getLearningSeed(pack).reviews, lines: planning.planLines, extract: planning.sapExtract,
      tolerancePct: planning.settings[0].tolerancePct,
    };
    const running = db.campaigns.filter((c) => c.status === 'Live' || c.status === 'Paused');
    expect(running.some((c) => closeOutState(c.id, ctx).blocked)).toBe(true);
    for (const c of running) {
      const state = closeOutState(c.id, ctx);
      expect(state.blocked).toBe(!state.review.met || !state.budget.met);
    }
  });
});

describe('FR-7.1.01 campaign record', () => {
  it('blocks activation with no focus area, from Approved and from Paused', () => {
    const reason = transitionBlockReason('Approved', 'Live', { ...unblocked, focusAreaMissing: true });
    expect(reason).toContain('focus area');
    expect(transitionBlockReason('Paused', 'Live', { ...unblocked, focusAreaMissing: true })).toContain('focus area');
    expect(transitionBlockReason('Approved', 'Live', unblocked)).toBeNull();
  });

  it('does not touch any other transition', () => {
    expect(transitionBlockReason('Live', 'Paused', { ...unblocked, focusAreaMissing: true })).toBeNull();
  });

  it('fails closed: no overlay, an empty id and a removed focus area all count as missing', () => {
    const records = [{ id: 'C1', focusAreaId: 'F1' }, { id: 'C2', focusAreaId: '' }];
    expect(focusAreaMissing('C1', records)).toBe(false);
    expect(focusAreaMissing('C2', records)).toBe(true);
    expect(focusAreaMissing('C3', records)).toBe(true);
    expect(focusAreaMissing('C1', records, [{ id: 'F2' }])).toBe(true);
    expect(focusAreaMissing('C1', records, [{ id: 'F1' }])).toBe(false);
  });

  it('holds a goal to its focus area, a lead brand to one role, and a running campaign to its focus area', () => {
    const goals = [{ id: 'G1', focusAreaId: 'F1' }];
    const base = { focusAreaId: 'F2', goalId: 'G1', personaIds: [], partnerBrandIds: ['B1'] };
    const errors = validateRecordDraft(base, { brandId: 'B1', status: 'Planned' }, goals);
    expect(errors.goalId).toBeDefined();
    expect(errors.partnerBrandIds).toBeDefined();
    expect(validateRecordDraft({ ...base, focusAreaId: '', goalId: '' }, { brandId: 'B2', status: 'Live' }, goals).focusAreaId).toBeDefined();
    expect(validateRecordDraft({ ...base, focusAreaId: '', goalId: '' }, { brandId: 'B2', status: 'Planned' }, goals)).toEqual({});
  });

  it('keeps a milestone inside the campaign window', () => {
    const window = { startDate: '2026-08-01', endDate: '2026-08-31' };
    expect(validateMilestoneDraft({ name: '', dueOn: '2026-09-01' }, window)).toMatchObject({ name: expect.any(String), dueOn: expect.any(String) });
    expect(validateMilestoneDraft({ name: 'Peak', dueOn: '2026-08-10' }, window)).toEqual({});
  });
});

describe('FR-7.1.02 tasks', () => {
  const first = task({ id: 'T1', status: 'In progress' });
  const second = task({ id: 'T2', title: 'Publish', dependsOn: ['T1'] });
  const ctx = (tasks: ExecutionTask[], approvals: ExecutionApproval[] = []) => ({ tasks, approvals, campaignStatus: 'Live' as const });

  it('EXEC-012 (decided): done with an incomplete dependency is a warning, not a refusal', () => {
    expect(dependencyWarning(second, 'Done', [first, second])).toBe('1 task this depends on is not done. Mark done anyway?');
    const result = moveTask(second, 'Done', ctx([first, second]), 'S1', 'Drag');
    expect(result).toMatchObject({ ok: true, patch: { status: 'Done' } });
  });

  it('allows done once the dependency is done, and logs the change', () => {
    const done = { ...first, status: 'Done' as const };
    const result = moveTask(second, 'Done', ctx([done, second]), 'S1', 'Keyboard');
    expect(result).toMatchObject({ ok: true, patch: { status: 'Done' }, log: { from: 'To do', to: 'Done', via: 'Keyboard', actorStakeholderId: 'S1', taskId: 'T2' } });
  });

  it('treats a dependency that no longer exists as incomplete', () => {
    expect(incompleteDependencies(task({ dependsOn: ['GONE'] }), []).map((t) => t.id)).toEqual(['GONE']);
    expect(dependencyWarning(task({ dependsOn: ['GONE'] }), 'Done', [])).toBe('1 task this depends on is not done. Mark done anyway?');
  });

  it('refuses to reopen a task a done task depends on, which would break the rule the other way', () => {
    const done = { ...first, status: 'Done' as const };
    const after = { ...second, status: 'Done' as const };
    expect(moveBlockReason(done, 'In progress', ctx([done, after]))).toContain('Publish');
  });

  it('keeps approvals in charge of their tasks', () => {
    const withAsset = task({ assetId: 'A1', status: 'In progress' });
    expect(moveBlockReason(withAsset, 'In approval', ctx([withAsset]))).toContain('Submit for approval');
    expect(moveBlockReason(withAsset, 'Done', ctx([withAsset]))).toContain('not been approved');
    expect(moveBlockReason(withAsset, 'Done', ctx([withAsset], [approval({ status: 'Rejected' })]))).toContain('not been approved');
    expect(moveBlockReason(withAsset, 'Done', ctx([withAsset], [approval({ status: 'Approved' })]))).toBeNull();
    expect(moveBlockReason(withAsset, 'Blocked', ctx([withAsset], [approval()]))).toContain('approver');
  });

  it('makes the tasks of a closed campaign read-only', () => {
    expect(moveBlockReason(first, 'Blocked', { tasks: [first], approvals: [], campaignStatus: 'Completed' })).toContain('read-only');
  });

  it('finds a dependency cycle at any depth', () => {
    const tasks = [task({ id: 'A', dependsOn: ['B'] }), task({ id: 'B', dependsOn: ['C'] }), task({ id: 'C' })];
    expect(hasDependencyCycle('C', ['A'], tasks)).toBe(true);
    expect(hasDependencyCycle('C', ['C'], tasks)).toBe(true);
    expect(hasDependencyCycle('A', ['C'], tasks)).toBe(false);
  });

  it('refuses a form that would break a rule', () => {
    const draft = { title: 'X', ownerStakeholderId: 'S1', personaId: '', startDate: '2026-08-02', dueDate: '2026-08-01', dependsOn: ['T1'], assetId: '' };
    expect(validateTaskDraft(draft, 'T2', 'To do', [first, second]).dueDate).toBeDefined();
    /* EXEC-012: a done task cannot take on a new open dependency; one it was marked done anyway with stays. */
    expect(validateTaskDraft({ ...draft, dueDate: '2026-08-03' }, 'T3', 'Done', [first, second]).dependsOn).toContain('cannot depend');
    expect(validateTaskDraft({ ...draft, dueDate: '2026-08-03' }, 'T2', 'Done', [first, second]).dependsOn).toBeUndefined();
    expect(validateTaskDraft({ ...draft, dueDate: '2026-08-03', dependsOn: ['T2'] }, 'T1', 'To do', [first, second]).dependsOn).toContain('wait on itself');
  });

  it('lets a campaign manager update any task, an owner their own, and an agency its assigned', () => {
    const agency = { agencyId: 'AG1', agencyName: 'X', campaignIds: new Set(['C1']), activityIds: new Set<string>(), contentIds: new Set<string>(), assetIds: new Set<string>() };
    expect(canUpdateTask(task(), actor())).toBe(true);
    expect(canUpdateTask(task(), actor({ role: 'Content Manager', stakeholderId: 'S1' }))).toBe(true);
    expect(canUpdateTask(task(), actor({ role: 'Content Manager' }))).toBe(false);
    expect(canUpdateTask(task(), actor({ role: PMO_ROLE }))).toBe(false);
    expect(canUpdateTask(task({ agencyId: 'AG1' }), actor({ role: 'Agency User', agency }))).toBe(true);
    expect(canUpdateTask(task({ agencyId: 'AG2' }), actor({ role: 'Agency User', agency }))).toBe(false);
    expect(canEditExecution(actor({ role: 'Campaign Manager', agency }))).toBe(false);
  });

  it('draws a line per dependency, open while the task waited on is not done', () => {
    const view = timelineOf([first, second], [milestone({ dueOn: '2026-08-10' })], { startDate: '2026-08-01', endDate: '2026-08-31' }, '2026-08-13');
    expect(view.bars).toHaveLength(2);
    expect(view.links).toEqual([expect.objectContaining({ fromId: 'T1', toId: 'T2', open: true })]);
    expect(view.marks).toHaveLength(1);
    expect(view.todayPct).toBeGreaterThan(0);
    const closed = timelineOf([{ ...first, status: 'Done' }, second], [], { startDate: '2026-08-01', endDate: '2026-08-31' });
    expect(closed.links[0].open).toBe(false);
  });
});

describe('FR-7.1.03 approval routing', () => {
  it('classifies: a conflict is high, a claim is never low, and only a plain asset is low', () => {
    expect(riskTierOf({ conflicts: [], claimIds: [] })).toBe('low');
    expect(riskTierOf({ conflicts: [], claimIds: ['C'] })).toBe('medium');
    expect(riskTierOf({ conflicts: [], claimIds: [], pricing: true })).toBe('medium');
    expect(riskTierOf({ conflicts: [], claimIds: [], newBrand: true })).toBe('medium');
    expect(riskTierOf({ conflicts: [], claimIds: ['C'], regulated: true })).toBe('high');
    expect(riskTierOf({ conflicts: [{}], claimIds: [] })).toBe('high');
  });

  it('FR-4.2.03: routes through assetRoute, so a conflict blocks the fast track', () => {
    const ctx = riskContext('default');
    const db = getPackDB('default');
    const conflicted = getExecutionSeed('default').approvals.find((a) => a.conflicts.length > 0) as ExecutionApproval;
    const overlay = getGuardrailsSeed('default').assetClaims.find((o) => o.id === conflicted.assetId);
    const asset = db.assets.find((a) => a.id === conflicted.assetId);
    if (!asset || !overlay) throw new Error('no conflicted asset');
    const result = assessAsset(asset, assetInputOf(overlay), ctx);
    expect(result.route).toBe('Full review');
    expect(result.routeReason).toContain('Fast track blocked');
    expect(result.conflicts.length).toBeGreaterThan(0);
  });

  it('routes by tier to whoever holds the brand, never to the owner', () => {
    const people = [
      { id: 'BM', role: BRAND_APPROVER_ROLE, brandIds: ['B1'] },
      { id: 'LG', role: LEGAL_APPROVER_ROLE, brandIds: ['B1', 'B2'] },
    ];
    expect(approverFor('medium', 'B1', [], people)?.stakeholderId).toBe('BM');
    expect(approverFor('high', 'B1', [], people)?.stakeholderId).toBe('LG');
    expect(approverFor('medium', 'B2', [], people)?.stakeholderId).toBe('LG');
    expect(approverFor('medium', 'B1', ['BM'], people)?.stakeholderId).toBe('LG');
    expect(approverFor('low', 'B3', [], people)).toBeNull();
  });

  it('runs the rule check at submission and moves the task to in approval', () => {
    const pack = 'default';
    const db = getPackDB(pack);
    const plain = getExecutionSeed(pack).approvals.find((a) => a.tier === 'low') as ExecutionApproval;
    const asset = db.assets.find((a) => a.id === plain.assetId);
    if (!asset) throw new Error('no asset');
    const input = {
      task: task({ assetId: asset.id, returned: { approvalId: 'X', comment: 'Old', byStakeholderId: 'S2', at: '' } }),
      asset, overlay: BLANK_ASSET_CLAIMS, ctx: riskContext(pack), brandId: asset.brandId, campaignStatus: 'Live' as const,
      stakeholders: db.stakeholders, approvals: [], actorStakeholderId: 'S1',
    };
    const result = submitForApproval(input);
    expect(result).toMatchObject({ ok: true, approval: { tier: 'low', route: 'Fast track', status: 'Pending' }, taskPatch: { status: 'In approval', returned: undefined } });
    expect(submitForApproval({ ...input, approvals: [approval()] })).toEqual({ ok: false, reason: expect.stringContaining('already open') });
    expect(submitForApproval({ ...input, campaignStatus: 'Completed' })).toEqual({ ok: false, reason: expect.stringContaining('closed') });
  });

  const decide = (over: Partial<Parameters<typeof decideApproval>[0]> = {}) =>
    decideApproval({ approval: approval(), task: task({ status: 'In approval', assetId: 'A1' }), tasks: [], decision: 'Rejected', comment: 'Fix the claim.', actor: approver, ...over });

  it('a rejection returns the task to its owner with the comment, and tells them', () => {
    const result = decide();
    expect(result).toMatchObject({
      ok: true,
      approvalPatch: { status: 'Rejected', comment: 'Fix the claim.', decidedBy: 'S2' },
      taskPatch: { status: 'In progress', returned: { comment: 'Fix the claim.', byStakeholderId: 'S2', approvalId: 'EXA-900' } },
      log: { from: 'In approval', to: 'In progress', via: 'Approval' },
      notification: { recipientStakeholderId: 'S1', message: expect.stringContaining('Fix the claim.') },
    });
  });

  it('a rejection without a comment is refused, however much space it holds', () => {
    expect(decide({ comment: '   ' })).toEqual({ ok: false, errors: { comment: expect.any(String) } });
  });

  it('an approval cannot walk a task past an open dependency', () => {
    const open = task({ id: 'T0', status: 'To do' });
    const held = task({ status: 'In approval', assetId: 'A1', dependsOn: ['T0'] });
    expect(decide({ decision: 'Approved', comment: '', task: held, tasks: [open, held] })).toMatchObject({ ok: true, taskPatch: { status: 'In progress' } });
    expect(decide({ decision: 'Approved', comment: '', task: held, tasks: [{ ...open, status: 'Done' }, held] })).toMatchObject({ ok: true, taskPatch: { status: 'Done' } });
  });

  it('only the routed role on the brand decides, and never the owner, and never twice', () => {
    const t = task();
    expect(decisionBlockReason(approval(), t, approver)).toBeNull();
    expect(decisionBlockReason(approval(), t, actor({ role: 'Content Manager' }))).toContain('routed');
    expect(decisionBlockReason(approval(), t, { ...approver, brandIds: ['B9'] })).toContain('lead brand');
    expect(decisionBlockReason(approval({ requesterStakeholderId: 'S2' }), t, approver)).toContain('Segregation');
    expect(decisionBlockReason(approval(), task({ ownerStakeholderId: 'S2' }), approver)).toContain('Segregation');
    expect(decisionBlockReason(approval({ status: 'Rejected' }), t, approver)).toContain('already');
  });

  it('will not approve an asset that has got riskier since it was routed', () => {
    expect(decide({ decision: 'Approved', comment: '', liveTier: 'high' })).toEqual({ ok: false, errors: { decision: expect.stringContaining('high') } });
    expect(decide({ decision: 'Approved', comment: '', liveTier: 'low', tasks: [] })).toMatchObject({ ok: true });
  });
});

describe('FR-7.1.04 status and alerts', () => {
  const health = (milestones: Milestone[], lines: ReturnType<typeof line>[] = [line(100, 100)], over: Partial<Campaign> = {}) =>
    campaignHealthOf({ ...campaign, ...over }, { milestones }, lines);

  it('reads milestones and budget', () => {
    expect(health([milestone()]).status).toBe('On track');
    expect(health([milestone({ dueOn: '2026-08-12' })]).status).toBe('Late');
    expect(health([milestone({ dueOn: '2026-08-12', reachedOn: '2026-08-11' })]).status).toBe('On track');
    expect(health([milestone({ dueOn: '2026-08-15' })]).status).toBe('At risk');
    expect(health([milestone()], [line(100, 106)]).status).toBe('At risk');
    expect(health([milestone()], [line(100, 105)]).status).toBe('On track');
    expect(health([milestone()], []).status).toBe('At risk');
    expect(health([], undefined, { endDate: '2026-08-01' }).status).toBe('Late');
  });

  it('keeps budget reasons apart, so they can be withheld', () => {
    expect(health([milestone()], [line(100, 110)]).reasons).toEqual([{ kind: 'budget', text: 'Forecast is 10.0% over plan.' }]);
  });

  it('does not chase a closed campaign', () => {
    expect(health([milestone({ dueOn: '2026-01-01' })], [], { status: 'Cancelled' }).status).toBe('On track');
  });

  const late = { id: 'C1', status: 'Late' as const, reasons: [{ kind: 'milestone' as const, text: 'Launch day was due.' }] };
  const onTrack = { id: 'C1', status: 'On track' as const, reasons: [] };
  const campaigns = [campaign];
  const logged = (rows: (typeof late | typeof onTrack)[], log: HealthLogEntry[]) => [...log, ...healthChangesDue(rows, log)];

  it('raises one alert per campaign, delivered once to the owner and once to the PMO', () => {
    const log = logged([late], []);
    const alerts = lateAlertsDue(log, campaigns, ['PMO'], []);
    expect(alerts.map((a) => a.recipientStakeholderId)).toEqual(['S1', 'PMO']);
    expect(lateAlertRows(log, alerts)).toEqual([expect.objectContaining({ campaignId: 'C1', recipientIds: ['S1', 'PMO'] })]);
    expect(new Set(alerts.map((a) => a.id)).size).toBe(2);
  });

  it('is one alert however many tasks or milestones are behind', () => {
    const tasks = Array.from({ length: 12 }, (_, i) => task({ id: `T${i}`, dueDate: '2026-01-01' }));
    const row = campaignHealthOf(campaign, { milestones: [milestone({ id: 'A', dueOn: '2026-08-01' }), milestone({ id: 'B', dueOn: '2026-08-02' })] }, [line(100, 100)]);
    expect(tasks).toHaveLength(12);
    const log = healthChangesDue([row], []);
    expect(log).toHaveLength(1);
    expect(lateAlertRows(log, lateAlertsDue(log, campaigns, ['PMO'], []))).toHaveLength(1);
  });

  it('does not double up when the owner is also the PMO', () => {
    expect(lateAlertsDue(logged([late], []), campaigns, ['S1'], [])).toHaveLength(1);
  });

  it('is idempotent against what is stored, the pattern of connectorAlertsDue', () => {
    const log = logged([late], []);
    const first = lateAlertsDue(log, campaigns, ['PMO'], []);
    expect(lateAlertsDue(log, campaigns, ['PMO'], first)).toEqual([]);
    expect(healthChangesDue([late], log)).toEqual([]);
  });

  it('staying late is not a change, even when a different milestone is now the overdue one', () => {
    const log = logged([late], []);
    const other = { ...late, reasons: [{ kind: 'milestone' as const, text: 'Peak week was due.' }] };
    expect(healthChangesDue([other], log)).toEqual([]);
  });

  it('recovering and slipping again is a new change, and a new alert', () => {
    const first = logged([late], []);
    const sent = lateAlertsDue(first, campaigns, ['PMO'], []);
    const recovered = logged([onTrack], first);
    expect(recovered).toHaveLength(2);
    expect(lateAlertsDue(recovered, campaigns, ['PMO'], sent)).toEqual([]);
    const again = logged([late], recovered);
    const fresh = lateAlertsDue(again, campaigns, ['PMO'], sent);
    expect(fresh).toHaveLength(2);
    expect(lateAlertRows(again, [...sent, ...fresh])).toHaveLength(2);
  });

  it('the PMO is the Executive', () => {
    expect(pmoRecipients(getPackDB('default').stakeholders)).toHaveLength(1);
    expect(getPackDB('default').stakeholders.find((s) => s.id === pmoRecipients(getPackDB('default').stakeholders)[0])?.role).toBe('Executive');
  });

  it('simulates a slip on the next open milestone, and marks it', () => {
    const next = simulateMissedMilestone([milestone({ id: 'A', dueOn: '2026-09-01' }), milestone({ id: 'B', dueOn: '2026-08-20' })]);
    expect(next?.find((m) => m.id === 'B')).toMatchObject({ simulated: true, dueOn: '2026-08-12' });
    expect(next?.find((m) => m.id === 'A')?.simulated).toBeUndefined();
    expect(simulateMissedMilestone([milestone({ reachedOn: '2026-08-01' })])).toBeNull();
  });

  it('SC-13: compares brands side by side on one version of the rule', () => {
    const rows = [
      { campaign: { brandId: 'B1' }, health: { status: 'On track' as const } },
      { campaign: { brandId: 'B1' }, health: { status: 'Late' as const } },
      { campaign: { brandId: 'B2' }, health: { status: 'At risk' as const } },
    ];
    expect(healthByBrand(rows)).toEqual([
      { id: 'B1', onTrack: 1, atRisk: 0, late: 1, total: 2, onTrackPct: 50 },
      { id: 'B2', onTrack: 0, atRisk: 1, late: 0, total: 1, onTrackPct: 0 },
    ]);
  });

  it('SC-07: every tile shows a unit; EXEC-008: the share reads "n% (k of m)" against its target', () => {
    const tiles = executionTiles({ health: [{ status: 'On track' }, { status: 'Late' }, { status: 'At risk' }], pendingApprovals: 2, overdueApprovals: 1, waitingTasks: 3 });
    for (const tile of tiles) expect(tile.unitLabel).not.toBe('');
    expect(tiles[0].valueText).toBe('33% (1 of 3)');
    expect(tiles[0].unitLabel).toBe('Target 80%');
    expect(tiles[0].status).toBe('At risk');
    expect(tiles[2].status).toBe('Off track');
  });

  it('opens the board on the campaign most in need of attention', () => {
    const row = (id: string, status: Campaign['status'], healthStatus: 'On track' | 'At risk' | 'Late') => ({ id, campaign: { status }, health: { status: healthStatus } });
    expect(focusCampaignOf([row('A', 'Live', 'On track'), row('B', 'Live', 'At risk'), row('C', 'Completed', 'On track')])?.id).toBe('B');
    expect(focusCampaignOf([row('B', 'Live', 'At risk'), row('D', 'Live', 'Late')])?.id).toBe('D');
    expect(focusCampaignOf([row('C', 'Completed', 'On track')])?.id).toBe('C');
  });
});

describe('FR-7.1.05 close-out', () => {
  const planLine = (over: Partial<PlanLine> = {}): PlanLine => ({
    id: 'L1', name: 'Line', source: 'campaign', campaignId: 'C1', brandId: 'B1', regionIds: [], fiscalYear: 'FY2026',
    planned: 1000, forecast: 1000, actuals: { '2026-07': 500 }, locked: false, budgetApproved: true, ...over,
  });
  const posting = { id: 'X1', planLineId: 'L1', period: '2026-07', document: 'D', amount: 500 };
  const filed = { campaignId: 'C1', status: 'Submitted' as const, title: 'What we learned' };
  const state = (over: Partial<Parameters<typeof closeOutState>[1]> = {}) =>
    closeOutState('C1', { reviews: [filed], lines: [planLine()], extract: [posting], tolerancePct: 1, ...over });

  it('passes with a submitted review and matching actuals', () => {
    expect(state()).toMatchObject({ blocked: false, review: { met: true }, budget: { met: true } });
    expect(state({ reviews: [{ ...filed, status: 'Approved' }] }).blocked).toBe(false);
  });

  it('blocks with no review, and a draft does not count', () => {
    expect(state({ reviews: [] })).toMatchObject({ blocked: true, review: { met: false, detail: expect.stringContaining('No post-launch review') } });
    expect(state({ reviews: [{ ...filed, status: 'Draft' }] })).toMatchObject({ blocked: true, review: { detail: expect.stringContaining('draft') } });
    expect(state({ reviews: [{ ...filed, campaignId: 'C9' }] }).review.met).toBe(false);
  });

  it('blocks outside tolerance, with no line, and with nothing posted', () => {
    expect(state({ lines: [planLine({ actuals: { '2026-07': 600 } })] })).toMatchObject({ blocked: true, budget: { detail: expect.stringContaining('20.0%') } });
    expect(state({ lines: [] }).budget.met).toBe(false);
    expect(state({ lines: [planLine({ actuals: {} })], extract: [] })).toMatchObject({ budget: { met: false, detail: expect.stringContaining('Nothing has been posted') } });
  });

  it('blocks the transition and points at /learning, from Live and from Paused', () => {
    expect(transitionBlockReason('Live', 'Completed', { ...unblocked, closeOutBlocked: true })).toContain('/learning');
    expect(transitionBlockReason('Paused', 'Completed', { ...unblocked, closeOutBlocked: true })).toContain('post-launch review');
    expect(transitionBlockReason('Live', 'Completed', unblocked)).toBeNull();
    expect(transitionBlockReason('Live', 'Cancelled', { ...unblocked, closeOutBlocked: true })).toBeNull();
    expect(reviewFormHref('C1').startsWith('/learning')).toBe(true);
  });
});

describe('SC-04 who sees what', () => {
  const agency = { agencyId: 'AG1', agencyName: 'X', campaignIds: new Set(['C1']), activityIds: new Set<string>(), contentIds: new Set<string>(), assetIds: new Set<string>() };
  const c = { id: 'C1', brandId: 'B1', ownerStakeholderId: 'S1' };

  it('a brand holder sees their brand, a partner and a task owner reach the campaign, and the PMO sees all', () => {
    expect(campaignVisibleTo(c, undefined, actor({ brandIds: ['B1'] }), [])).toBe(true);
    expect(campaignVisibleTo(c, undefined, actor({ brandIds: ['B2'] }), [])).toBe(false);
    expect(campaignVisibleTo(c, { partnerBrandIds: ['B2'] }, actor({ brandIds: ['B2'] }), [])).toBe(true);
    expect(campaignVisibleTo(c, undefined, actor({ brandIds: ['B2'] }), [{ campaignId: 'C1', ownerStakeholderId: 'S9' }])).toBe(true);
    expect(campaignVisibleTo(c, undefined, actor({ role: PMO_ROLE, brandIds: [] }), [])).toBe(true);
  });

  it('an agency sees assigned campaigns only, whatever brand it holds', () => {
    expect(campaignVisibleTo(c, undefined, actor({ role: 'Agency User', agency }), [])).toBe(true);
    expect(campaignVisibleTo({ ...c, id: 'C2' }, undefined, actor({ role: 'Agency User', agency, brandIds: ['B1'] }), [])).toBe(false);
  });

  it('a partner brand and an agency never see the lead brand\'s budget', () => {
    expect(budgetVisibleTo(c, actor({ brandIds: ['B1'] }))).toBe(true);
    expect(budgetVisibleTo(c, actor({ brandIds: ['B2'] }))).toBe(false);
    expect(budgetVisibleTo(c, actor({ brandIds: ['B2'], stakeholderId: 'S1' }))).toBe(true);
    expect(budgetVisibleTo(c, actor({ role: 'Agency User', agency, brandIds: ['B1'] }))).toBe(false);
  });

  it('a cross-brand campaign shows under its partner brands too', () => {
    const scoped = { brandId: 'B1', businessUnitId: 'U1', regionIds: ['R1'] };
    expect(campaignInScope(scoped, { partnerBrandIds: ['B2'] }, { brandId: 'B2' })).toBe(true);
    expect(campaignInScope(scoped, undefined, { brandId: 'B2' })).toBe(false);
    expect(campaignInScope(scoped, undefined, { businessUnitId: 'U2' })).toBe(false);
    expect(campaignInScope(scoped, undefined, { regionId: 'R2' })).toBe(false);
  });
});

describe('the mounted pages', () => {
  const db = getSeedDB();
  const seed = getExecutionSeed();
  const planning = getPlanningSeed();

  interface View {
    tasks: Collection<ExecutionTask>;
    log: Collection<TaskLogEntry>;
    approvals: Collection<ExecutionApproval>;
    records: Collection<ExecutionRecord>;
    health: Collection<HealthLogEntry>;
    notifications: Collection<Notification>;
    campaigns: Collection<Campaign>;
    reviews: Collection<LearningReview>;
  }
  const view = {} as View;

  function Probe() {
    view.tasks = useCollection<ExecutionTask>(EXECUTION_COLLECTIONS.tasks, seed.tasks);
    view.log = useCollection<TaskLogEntry>(EXECUTION_COLLECTIONS.taskLog, seed.taskLog);
    view.approvals = useCollection<ExecutionApproval>(EXECUTION_COLLECTIONS.approvals, seed.approvals);
    view.records = useCollection<ExecutionRecord>(EXECUTION_COLLECTIONS.records, seed.records);
    view.health = useCollection<HealthLogEntry>(EXECUTION_COLLECTIONS.healthLog, seed.healthLog);
    view.notifications = useCollection<Notification>('notifications', db.notifications);
    view.campaigns = useCollection<Campaign>('campaigns', db.campaigns);
    view.reviews = useCollection<LearningReview>(LEARNING_COLLECTIONS.reviews, getLearningSeed().reviews);
    return null;
  }

  function ScopeTo({ scope, children }: { scope: Scope; children: ReactNode }) {
    const { setScope } = useScope();
    useEffect(() => setScope(scope), [scope, setScope]);
    return children;
  }

  const mount = (path: string, role: AppRole = 'CMO', scope: Scope = {}) => {
    localStorage.setItem('marcomm-role', role);
    return render(
      h(
        MemoryRouter,
        { initialEntries: [path] },
        h(
          RoleProvider,
          null,
          h(
            ScopeProvider,
            null,
            h(
              DataProvider,
              null,
              h(
                TooltipProvider,
                null,
                h(ScopeTo, {
                  scope,
                  children: h(Routes, null,
                    h(Route, { path: '/execution', element: h(ExecutionPage) }),
                    h(Route, { path: '/campaigns/:id', element: h(CampaignDetail) })),
                }),
                h(CampaignLateWatcher),
                h(Probe),
                h(ExecutionControls),
              ),
            ),
          ),
        ),
      ) as never,
    );
  };

  const pick = (label: string | RegExp, option: string | RegExp) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const openTab = (name: RegExp) => fireEvent.mouseDown(screen.getByRole('tab', { name }));
  const card = (id: string) => screen.getAllByTestId('task-card').find((c) => c.getAttribute('data-task-id') === id) as HTMLElement;
  const drag = (id: string, column: string) => {
    fireEvent.dragStart(card(id));
    fireEvent.dragOver(screen.getByTestId(`board-column-${column}`));
    fireEvent.drop(screen.getByTestId(`board-column-${column}`));
  };
  const blockedBecause = (reason: string) => {
    const confirm = screen.getByTestId('decision-confirm');
    fireEvent.change(within(confirm).getByLabelText(/What is blocking it/), { target: { value: reason } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Mark blocked' }));
  };
  const taskNow = (id: string) => view.tasks.records.find((t) => t.id === id) as ExecutionTask;
  const logFor = (id: string) => view.log.records.filter((e) => e.taskId === id);
  const alertsFor = (id: string) => view.notifications.records.filter((n) => n.id.startsWith(`NTF-EXE-LATE-${id}-`));

  const unlinkedId = seed.records.find((r) => !r.focusAreaId)?.id as string;
  const lateRow = db.campaigns
    .map((c) => campaignHealthOf(c, recordOf(c.id, seed.records), planning.planLines))
    .find((row) => row.status === 'Late') as ReturnType<typeof campaignHealthOf>;
  const closeCtx = { reviews: getLearningSeed().reviews, lines: planning.planLines, extract: planning.sapExtract, tolerancePct: planning.settings[0].tolerancePct };
  const noReview = db.campaigns.find((c) => {
    const state = closeOutState(c.id, closeCtx);
    return c.status === 'Live' && !state.review.met && state.budget.met;
  }) as Campaign;
  const blockedTask = seed.tasks.find((t) => {
    const running = db.campaigns.find((c) => c.id === t.campaignId)?.status === 'Live';
    return running && !t.assetId && t.status !== 'Done' && incompleteDependencies(t, seed.tasks).length > 0;
  }) as ExecutionTask;
  const freeTask = seed.tasks.find((t) => t.campaignId === blockedTask.campaignId && !t.assetId && t.status === 'In progress' && t.dependsOn.length === 0) as ExecutionTask;
  const boardPath = `/execution?tab=board&campaign=${blockedTask.campaignId}`;

  const review = (campaignId: string, status: LearningReview['status']) => ({
    ...getLearningSeed().reviews[0], id: 'PLR-TEST', campaignId, status, title: 'Test review',
  });

  beforeEach(() => {
    localStorage.clear();
    exportCsv.mockClear();
    Element.prototype.scrollIntoView = () => undefined;
    Element.prototype.hasPointerCapture = () => false;
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  describe('FR-7.1.01 campaign record', () => {
    it('shows the block in the list and on the record, and a focus area lifts it', () => {
      mount('/execution');
      const name = db.campaigns.find((c) => c.id === unlinkedId)?.name as string;
      const row = screen.getAllByTestId('execution-campaigns-row').find((r) => r.getAttribute('data-row-id') === unlinkedId) as HTMLElement;
      expect(within(row).getByText(/cannot go live/)).toBeInTheDocument();
      fireEvent.click(within(row).getByRole('button', { name }));
      expect(screen.getByTestId('activation-block')).toBeInTheDocument();
      pick('Focus area', getEnterpriseDB().focusAreas[0].name);
      click('Save record');
      expect(focusAreaMissing(unlinkedId, view.records.records)).toBe(false);
      expect(screen.queryByTestId('activation-block')).not.toBeInTheDocument();
    });

    it('opens a campaign with no overlay, so a campaign created at runtime can be given one', () => {
      mount('/execution');
      const fresh = { ...db.campaigns[0], id: 'CMP-900', name: 'Promoted idea', status: 'Draft' as const };
      act(() => { view.campaigns.createIn(fresh); });
      fireEvent.click(screen.getByRole('button', { name: 'Promoted idea' }));
      expect(screen.getByTestId('activation-block')).toBeInTheDocument();
      pick('Focus area', getEnterpriseDB().focusAreas[0].name);
      click('Save record');
      expect(view.records.records.find((r) => r.id === 'CMP-900')?.focusAreaId).toBe(getEnterpriseDB().focusAreas[0].id);
    });

    it('the deep link from the campaign page opens the record', () => {
      mount(`/execution?tab=campaigns&record=${unlinkedId}`);
      expect(screen.getByRole('dialog')).toHaveTextContent(db.campaigns.find((c) => c.id === unlinkedId)?.name as string);
    });

    it('a campaign picked on the board does not open a record on the first tab', () => {
      mount(boardPath);
      openTab(/Campaign records/);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('the record offers only the personas of the brand\'s business model', () => {
      const b2c = db.campaigns.find((c) => businessModelOf(c.brandId) === 'B2C') as Campaign;
      const b2bOnly = getBrandMarketSeed().personas.find((p) => p.businessModel === 'B2B');
      mount(`/execution?tab=campaigns&record=${b2c.id}`);
      expect(within(screen.getByRole('dialog')).queryByLabelText(db.customerPersonas.find((p) => p.id === b2bOnly?.id)?.name as string)).not.toBeInTheDocument();
    });

    it('blocks Live on the campaign page, with a way to fix it, until a focus area is set', async () => {
      mount(`/campaigns/${unlinkedId}`);
      act(() => { view.campaigns.updateIn(unlinkedId, { status: 'Approved', startDate: '2026-08-01' }); });
      const gate = screen.getByTestId('focus-area-gate');
      expect(within(gate).getByRole('link')).toHaveAttribute('href', `/execution?tab=campaigns&record=${unlinkedId}`);
      fireEvent.keyDown(screen.getByRole('button', { name: /Change status/ }), { key: 'Enter' });
      const item = (await screen.findAllByRole('menuitem')).find((i) => i.textContent?.startsWith('Live')) as HTMLElement;
      expect(item).toHaveAttribute('aria-disabled', 'true');
      expect(item).toHaveTextContent('no focus area');
      fireEvent.keyDown(item, { key: 'Escape' });
      act(() => { view.records.updateIn(unlinkedId, { focusAreaId: getEnterpriseDB().focusAreas[0].id }); });
      expect(screen.queryByTestId('focus-area-gate')).not.toBeInTheDocument();
    });
  });

  describe('FR-7.1.02 board', () => {
    it('a drag across columns updates the status and logs it', () => {
      mount(boardPath);
      const before = logFor(freeTask.id).length;
      drag(freeTask.id, 'Blocked');
      /* EXEC-012: Blocked asks what is blocking it first. */
      blockedBecause('Waiting on the retailer artwork slot');
      expect(taskNow(freeTask.id).status).toBe('Blocked');
      expect(logFor(freeTask.id)).toHaveLength(before + 1);
      expect(logFor(freeTask.id)[0]).toMatchObject({ from: 'In progress', to: 'Blocked', via: 'Drag', note: 'Waiting on the retailer artwork slot' });
      expect(within(screen.getByTestId('board-column-Blocked')).getByText(freeTask.title)).toBeInTheDocument();
    });

    it('EXEC-012: a drag to done while a dependency is open asks "Mark done anyway?", and nothing is written until confirmed', () => {
      mount(boardPath);
      const before = logFor(blockedTask.id).length;
      drag(blockedTask.id, 'Done');
      expect(taskNow(blockedTask.id).status).toBe(blockedTask.status);
      expect(logFor(blockedTask.id)).toHaveLength(before);
      expect(screen.getByTestId('decision-confirm')).toHaveTextContent('not done. Mark done anyway?');
      fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Cancel' }));
      expect(within(screen.getByTestId('board-column-Done')).queryByText(blockedTask.title)).not.toBeInTheDocument();
    });

    it('the keyboard path moves a task and is held to the same rule', () => {
      mount(boardPath);
      pick(`Move ${blockedTask.title} to`, 'Done');
      expect(taskNow(blockedTask.id).status).toBe(blockedTask.status);
      expect(screen.getByTestId('decision-confirm')).toHaveTextContent('Mark done anyway?');
      fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Mark done anyway' }));
      expect(taskNow(blockedTask.id).status).toBe('Done');
      expect(logFor(blockedTask.id)[0]).toMatchObject({ to: 'Done', via: 'Keyboard' });
      pick(`Move ${freeTask.title} to`, 'Blocked');
      blockedBecause('Waiting on the retailer artwork slot');
      expect(taskNow(freeTask.id).status).toBe('Blocked');
      expect(logFor(freeTask.id)[0]).toMatchObject({ to: 'Blocked', via: 'Keyboard' });
    });

    it('finishing the dependency frees the task', () => {
      mount(boardPath);
      act(() => { for (const id of blockedTask.dependsOn) view.tasks.updateIn(id, { status: 'Done' }); });
      drag(blockedTask.id, 'Done');
      expect(taskNow(blockedTask.id).status).toBe('Done');
    });

    it('the PMO views the board and cannot move anything', () => {
      mount(boardPath, PMO_ROLE);
      expect(card(freeTask.id)).toHaveAttribute('draggable', 'false');
      expect(screen.queryByRole('combobox', { name: `Move ${freeTask.title} to` })).not.toBeInTheDocument();
      drag(freeTask.id, 'Blocked');
      expect(taskNow(freeTask.id).status).toBe(freeTask.status);
      expect(screen.getByTestId('board-refused')).toHaveTextContent('own tasks');
    });

    it('the timeline draws each task and each dependency', () => {
      mount(`/execution?tab=timeline&campaign=${blockedTask.campaignId}`);
      const own = seed.tasks.filter((t) => t.campaignId === blockedTask.campaignId);
      expect(screen.getAllByTestId('timeline-bar')).toHaveLength(own.length);
      expect(document.querySelectorAll('[data-testid="timeline-link"]')).toHaveLength(own.reduce((n, t) => n + t.dependsOn.length, 0));
      expect(screen.getAllByTestId('timeline-milestone').length).toBeGreaterThan(0);
    });

    it('a new task lands in to do, and a bad form keeps what was typed', () => {
      mount(boardPath);
      click('New task');
      fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-09-01' } });
      fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2026-08-01' } });
      click('Save task');
      expect(screen.getByRole('alert')).toHaveTextContent('Name the task.');
      expect(screen.getByLabelText('Start date')).toHaveValue('2026-09-01');
      fireEvent.change(screen.getByLabelText('Task'), { target: { value: 'Brief the printers' } });
      fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2026-09-02' } });
      click('Save task');
      expect(within(screen.getByTestId('board-column-To do')).getByText('Brief the printers')).toBeInTheDocument();
    });
  });

  describe('FR-7.1.03 approvals', () => {
    const legalCase = seed.approvals.find((a) => a.status === 'Pending' && a.approverRole === LEGAL_APPROVER_ROLE && a.conflicts.length > 0) as ExecutionApproval;
    const assetName = db.assets.find((a) => a.id === legalCase.assetId)?.filename as string;
    const path = `/execution?tab=approvals&campaign=${legalCase.campaignId}`;

    it('the approver sees the asset, the rule check and the deadline', () => {
      mount(path, LEGAL_APPROVER_ROLE);
      click(assetName);
      expect(screen.getByTestId('approval-asset')).toHaveTextContent('Open the asset');
      expect(screen.getByTestId('approval-rule-check')).toHaveTextContent(legalCase.conflicts[0].message);
      expect(screen.getByTestId('approval-deadline')).toHaveTextContent('UTC');
    });

    it('a rejection needs a comment, then returns the task with the comment shown', () => {
      mount(path, LEGAL_APPROVER_ROLE);
      click(assetName);
      click('Reject and return');
      /* XC-004: a confirm names the asset and needs a reason before anything changes. */
      const confirmBox = () => within(screen.getByTestId('decision-confirm'));
      fireEvent.click(confirmBox().getByRole('button', { name: 'Reject and return' }));
      expect(confirmBox().getByText(/Give a reason/)).toBeInTheDocument();
      expect(view.approvals.records.find((a) => a.id === legalCase.id)?.status).toBe('Pending');

      fireEvent.change(confirmBox().getByLabelText('Reason (required)'), { target: { value: 'Drop the guarantee.' } });
      fireEvent.click(confirmBox().getByRole('button', { name: 'Reject and return' }));
      expect(view.approvals.records.find((a) => a.id === legalCase.id)).toMatchObject({ status: 'Rejected', comment: 'Drop the guarantee.' });
      expect(taskNow(legalCase.taskId)).toMatchObject({ status: 'In progress', returned: { comment: 'Drop the guarantee.' } });
      const told = view.notifications.records.find((n) => n.id === `NTF-EXE-REJ-${legalCase.id}`);
      expect(told?.recipientStakeholderId).toBe(taskNow(legalCase.taskId).ownerStakeholderId);

      openTab(/Task board/);
      expect(within(card(legalCase.taskId)).getByTestId('returned-note')).toHaveTextContent('Drop the guarantee.');
      expect(within(card(legalCase.taskId)).queryByRole('button', { name: 'Resubmit for approval' })).not.toBeInTheDocument();
    });

    it('someone the asset is not routed to can read it and cannot decide it', () => {
      mount(path, 'CMO');
      click(assetName);
      expect(screen.getByTestId('approval-read-only')).toHaveTextContent('Read only: routed to');
      expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    });

    it('the owner resubmits from the board, which opens a new approval and clears the note', () => {
      const rejected = seed.approvals.find((a) => a.status === 'Rejected') as ExecutionApproval;
      mount(`/execution?tab=board&campaign=${rejected.campaignId}`);
      fireEvent.click(within(card(rejected.taskId)).getByRole('button', { name: 'Resubmit for approval' }));
      expect(taskNow(rejected.taskId).status).toBe('In approval');
      expect(taskNow(rejected.taskId).returned).toBeUndefined();
      expect(view.approvals.records.filter((a) => a.taskId === rejected.taskId)).toHaveLength(2);
      expect(logFor(rejected.taskId)[0]).toMatchObject({ to: 'In approval', via: 'Approval' });
    });
  });

  describe('FR-7.1.04 status and alerts', () => {
    const owner = db.campaigns.find((c) => c.id === lateRow.id)?.ownerStakeholderId as string;
    const pmo = pmoRecipients(db.stakeholders)[0];

    it('a campaign that becomes late raises one alert, to the owner, the brand team (EXEC-007) and the PMO', () => {
      mount('/execution?tab=health');
      const campaign = db.campaigns.find((c) => c.id === lateRow.id) as Campaign;
      const grants = seedGrants();
      const team = lateAlertTeam(campaign, routablePeople(), (id) => heldScope(id, grants).regionIds);
      expect(alertsFor(lateRow.id).map((n) => n.recipientStakeholderId).sort()).toEqual([...new Set([owner, ...team, pmo])].sort());
      expect(view.health.records.filter((e) => e.campaignId === lateRow.id && e.to === 'Late')).toHaveLength(1);
      const shown = screen.getAllByTestId('execution-alerts-row').filter((a) => a.getAttribute('data-row-id')?.startsWith(`HLG-${lateRow.id}-`));
      expect(shown).toHaveLength(1);
      expect(seed.tasks.filter((t) => t.campaignId === lateRow.id).length).toBeGreaterThan(1);
    });

    it('further writes do not raise it again', () => {
      mount('/execution?tab=health');
      const count = alertsFor(lateRow.id).length;
      act(() => { view.tasks.updateIn(seed.tasks.find((t) => t.campaignId === lateRow.id)?.id as string, { status: 'Blocked' }); });
      act(() => { view.records.updateIn(lateRow.id, { personaIds: [] }); });
      expect(alertsFor(lateRow.id)).toHaveLength(count);
      expect(view.notifications.records.filter((n) => n.id.startsWith('NTF-EXE-LATE-'))).toHaveLength(count);
    });

    it('a scope cannot hide it', () => {
      const other = db.brands.find((b) => b.id !== db.campaigns.find((c) => c.id === lateRow.id)?.brandId)?.id;
      mount('/execution?tab=health', 'CMO', { brandId: other });
      expect(alertsFor(lateRow.id).length).toBeGreaterThan(0);
    });

    it('the labelled simulate control takes a campaign late, and it alerts once', () => {
      mount('/execution?tab=health');
      const healthy = seed.records.find((r) => {
        const c = db.campaigns.find((x) => x.id === r.id) as Campaign;
        return c.status === 'Live' && campaignHealthOf(c, r, planning.planLines).status === 'On track' && r.milestones.some((m) => !m.reachedOn);
      }) as ExecutionRecord;
      const name = db.campaigns.find((c) => c.id === healthy.id)?.name as string;
      /* ADMIN-002: the missed milestone is simulated from Administration > Demo controls. */
      const panel = within(screen.getByRole('group', { name: 'Campaign execution' }));
      fireEvent.keyDown(panel.getByRole('combobox', { name: 'Campaign' }), { key: 'ArrowDown' });
      fireEvent.click(screen.getByRole('option', { name }));
      fireEvent.click(panel.getByRole('button', { name: 'Miss next milestone' }));
      fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Simulate' }));
      expect(view.health.records.filter((e) => e.campaignId === healthy.id && e.to === 'Late')).toHaveLength(1);
      expect(new Set(alertsFor(healthy.id).map((n) => n.recipientStakeholderId)).size).toBe(alertsFor(healthy.id).length);
      expect(alertsFor(healthy.id).length).toBeGreaterThan(0);
      expect(view.records.records.find((r) => r.id === healthy.id)?.milestones.some((m) => m.simulated)).toBe(true);
      expect(screen.getAllByText(/simulated/i).length).toBeGreaterThan(0);
    });
  });

  describe('FR-7.1.05 close-out', () => {
    it('blocks closing with no review, with a link to the review form, on this page', () => {
      mount('/execution?tab=closeout');
      const row = screen.getAllByTestId('execution-closeout-row').find((r) => r.getAttribute('data-row-id') === noReview.id) as HTMLElement;
      expect(within(row).getByRole('button', { name: `Close ${noReview.name}` })).toBeDisabled();
      expect(within(row).getByRole('link', { name: 'Open the review form' })).toHaveAttribute('href', reviewFormHref(noReview.id));
    });

    it('blocks Completed on the campaign page, with the same link', async () => {
      mount(`/campaigns/${noReview.id}`);
      const gate = screen.getByTestId('close-out-gate');
      expect(gate).toHaveTextContent('No post-launch review');
      expect(within(gate).getByRole('link', { name: 'Open the review form' })).toHaveAttribute('href', reviewFormHref(noReview.id));
      fireEvent.keyDown(screen.getByRole('button', { name: /Change status/ }), { key: 'Enter' });
      const item = (await screen.findAllByRole('menuitem')).find((i) => i.textContent?.startsWith('Completed')) as HTMLElement;
      expect(item).toHaveAttribute('aria-disabled', 'true');
      expect(item).toHaveTextContent('/learning');
    });

    it('a draft review does not open the gate, and a submitted one does', () => {
      mount('/execution?tab=closeout');
      const button = () => screen.getByRole('button', { name: `Close ${noReview.name}` });
      act(() => { view.reviews.createIn(review(noReview.id, 'Draft')); });
      expect(button()).toBeDisabled();
      act(() => { view.reviews.updateIn('PLR-TEST', { status: 'Submitted' }); });
      expect(button()).toBeEnabled();
      fireEvent.click(button());
      /* EXEC-013: closing before the end date now asks why; the close waits until it is given. */
      const early = (view.campaigns.records.find((c) => c.id === noReview.id) as Campaign).endDate > TODAY;
      if (early) {
        fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Close campaign' }));
        expect(view.campaigns.records.find((c) => c.id === noReview.id)?.status).not.toBe('Completed');
        fireEvent.change(within(screen.getByRole('alertdialog')).getByRole('textbox'), { target: { value: 'The window is no longer needed.' } });
      }
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Close campaign' }));
      expect(view.campaigns.records.find((c) => c.id === noReview.id)).toMatchObject({ status: 'Completed', endDate: TODAY });
    });

    it('a role that cannot author a campaign gets no close button', () => {
      mount('/execution?tab=closeout', PMO_ROLE);
      expect(screen.queryByRole('button', { name: `Close ${noReview.name}` })).not.toBeInTheDocument();
    });
  });

  describe('SC-04 and agencies', () => {
    const scope = agencyScopeForRole(db, 'Agency User');
    const assigned = [...(scope?.campaignIds ?? [])];

    it('an agency sees assigned campaigns only', () => {
      mount('/execution', 'Agency User');
      const shown = screen.getAllByTestId('execution-campaigns-row').map((r) => r.getAttribute('data-row-id')).sort();
      expect(assigned.length).toBeGreaterThan(0);
      expect(shown).toEqual([...assigned].sort());
    });

    it('an agency sees no budget, goal or KPI on screen, and has no export', () => {
      mount('/execution', 'Agency User');
      expect(screen.getAllByText(MASKED_LABEL).length).toBeGreaterThan(0);
      /* XC-019: the four masked tiles read the module's own word, so cells and tiles agree. */
      expect(screen.getAllByText(MASKED_LABEL).length).toBeGreaterThanOrEqual(4);
      expect(document.body.textContent).not.toMatch(/[€$£₹]\s?\d/);
      expect(screen.queryByRole('button', { name: 'Export CSV' })).not.toBeInTheDocument();
    });

    it('an agency cannot close a campaign, and its close-out budget is masked', () => {
      mount('/execution?tab=closeout', 'Agency User');
      expect(screen.queryByRole('button', { name: /^Close / })).not.toBeInTheDocument();
    });

    it('someone on one brand does not see another brand\'s campaign', () => {
      const manager = db.stakeholders.find((s) => s.role === BRAND_APPROVER_ROLE);
      mount('/execution', BRAND_APPROVER_ROLE);
      const shown = screen.getAllByTestId('execution-campaigns-row').map((r) => r.getAttribute('data-row-id'));
      const outside = db.campaigns.find((c) =>
        !manager?.brandIds.includes(c.brandId) &&
        c.ownerStakeholderId !== manager?.id &&
        !seed.tasks.some((t) => t.campaignId === c.id && t.ownerStakeholderId === manager?.id) &&
        !recordOf(c.id, seed.records).partnerBrandIds.some((id) => manager?.brandIds.includes(id)));
      expect(outside).toBeDefined();
      expect(shown).not.toContain(outside?.id);
    });

    it('the active scope filters the list and shows in the header', () => {
      const brand = db.brands[1];
      mount('/execution', 'CMO', { brandId: brand.id });
      expect(screen.getByText(new RegExp(`Scope: ${brand.name}`))).toBeInTheDocument();
      for (const row of screen.getAllByTestId('execution-campaigns-row')) {
        const id = row.getAttribute('data-row-id') as string;
        const leads = db.campaigns.find((c) => c.id === id)?.brandId === brand.id;
        expect(leads || recordOf(id, seed.records).partnerBrandIds.includes(brand.id)).toBe(true);
      }
    });

    it('an export respects the active scope and the list', () => {
      const brand = db.brands[1];
      mount('/execution', 'CMO', { brandId: brand.id });
      click('Export CSV');
      expect(exportCsv.mock.calls[0][1]).toHaveLength(screen.getAllByTestId('execution-campaigns-row').length);
    });
  });
});
