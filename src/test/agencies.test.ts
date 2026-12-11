/**
 * X5 Partners and Agency Management: each FR's acceptance check, proved on every pack,
 * then again through the mounted pages where the check is a block.
 */

import { AgencyTaskWatcher } from '@/components/agencies/AgencyTaskWatcher';
import { createElement as h } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import {
  AGENCY_COLLECTIONS, AGENCY_LEAD_ROLE, AGENCY_MANAGER_ROLE, DEFAULT_WEIGHTS, EXIT_THRESHOLD, PROCUREMENT_ROLE, REMINDER_DAYS,
  agencyAlertsDue, agencyInScope, agencyPatch, agencyTasksDue, agencyTiles, agencyVisibleTo, alertIdOf, assertAgencyLinks,
  assignableCampaigns, assignmentBlock, belowExitThreshold, canChangeStatus, canEditAgency, canEditContract, confirmOutcome,
  contractDates, draftFromAgency, emptyFeeDraft, emptyScorecardDraft, feeCellRef, feeHoldReason, feeState, getAgenciesSeed,
  hasContract, latestScorecard, managerTaskList, monthGrid, outcomeGap, quarterOf, recentQuarters, releaseFee, reminderTaskId,
  reviewTaskId, scorecardContextFor, servicesForModel, servicesOf, shiftMonth, staleReminders, submitResult, targetMet,
  validateAgencyDraft, validateFeeDraft, validateScorecardDraft, weightedScore, withinReminder, workspaceCampaigns, workspaceFees,
  workspaceTasks,
  type AgencyActor, type AgencyFee, type AgencyManagerTask, type AgencyRecord, type AgencyScorecard,
} from '@/data/enterprise/agencies';
import {
  CREATIVE_COLLECTIONS, getChannelCreativeSeed, pickableAssets, type ManagedAsset,
} from '@/data/enterprise/channelCreative';
import {
  EXECUTION_COLLECTIONS, agencyTaskBlockReason, assignAgencyTask, emptyTaskDraft, getExecutionSeed, type ExecutionTask,
} from '@/data/enterprise/execution';
import { cellFor } from '@/data/enterprise/scorecard';
import { getPackDB, getSeedDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import type { Campaign, Notification } from '@/data/types';
import { agencyScopeForRole, approvedAssetIds, scopeForAgencyUser, type AgencyScope } from '@/lib/agencyScope';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { ScopeProvider } from '@/lib/ScopeProvider';
import AgenciesPage from '@/pages/AgenciesPage';
import AgencyDetail from '@/pages/AgencyDetail';
import CampaignDetail from '@/pages/CampaignDetail';
import ExecutionPage from '@/pages/ExecutionPage';
import { addDays } from '@/data/enterprise/programs';
import { useCollection, type Collection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;

const record = (over: Partial<AgencyRecord> = {}): AgencyRecord => ({
  id: 'AG1', name: 'Northlight', contractReference: 'MSA-1', scope: [{ brandId: 'B1', services: ['Media'] }], feeTerms: 'Retainer',
  ownerStakeholderId: 'S1', status: 'Active', majorPartner: false, renewalDate: '', exitDate: '', ...over,
});

const card = (over: Partial<AgencyScorecard> = {}): AgencyScorecard => ({
  id: 'AG1:2026-Q2', agencyId: 'AG1', quarter: '2026-Q2', scores: { delivery: 80, quality: 80, cost: 80, outcome: 80 },
  weights: { ...DEFAULT_WEIGHTS }, note: '', scoredByStakeholderId: 'S1', ...over,
});

const fee = (over: Partial<AgencyFee> = {}): AgencyFee => ({
  id: 'FEE-1', agencyId: 'AG1', brandId: 'B1', label: 'Pipeline fee', kpiId: 'K1', periodId: 'P1', target: 100, amount: 5000,
  submittedValue: null, submittedNote: '', submittedByStakeholderId: '', submittedAt: '',
  confirmedByStakeholderId: '', confirmedAt: '', releasedByStakeholderId: '', releasedAt: '', ...over,
});

const manager: AgencyActor = { role: 'Campaign Manager', stakeholderId: 'S1', brandIds: ['B1'] };
const measured = { value: 120, confidence: 'Modelled' } as const;
const scope = (over: Partial<AgencyScope> = {}): AgencyScope => ({
  agencyId: 'AG1', agencyName: 'Northlight', campaignIds: new Set(['C1']), activityIds: new Set<string>(),
  contentIds: new Set<string>(), assetIds: new Set<string>(), ...over,
});

describe.each(PACKS)('X5 seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getAgenciesSeed(pack);
  const ctx = scorecardContextFor(pack);
  const lead = db.stakeholders.find((s) => s.role === AGENCY_LEAD_ROLE && s.agencyId);
  const led = seed.records.find((r) => r.id === lead?.agencyId) as AgencyRecord;
  const other = seed.records.find((r) => r.id !== led.id) as AgencyRecord;

  it('memoises per pack and every link resolves', () => {
    expect(getAgenciesSeed(pack)).toBe(seed);
    expect(assertAgencyLinks(seed, db, ctx)).toEqual([]);
    expect(seed.records.map((r) => r.id).sort()).toEqual(db.agencies.map((a) => a.id).sort());
    expect(seed.records.map((r) => r.name)).toEqual(expect.arrayContaining(db.agencies.map((a) => a.name)));
  });

  it('FR-X5.01: holds every field, with one agency that has no contract reference', () => {
    for (const r of seed.records) {
      expect(r.name).not.toBe('');
      expect(servicesOf(r).length).toBeGreaterThan(0);
      expect(r.scope.length).toBeGreaterThan(0);
      expect(r.feeTerms).not.toBe('');
      expect(db.stakeholders.find((s) => s.id === r.ownerStakeholderId)?.role).toBe(AGENCY_MANAGER_ROLE);
    }
    expect(seed.records.filter((r) => !hasContract(r)).map((r) => r.id)).toEqual([other.id]);
  });

  it('FR-X5.01: the agency with no contract is blocked on a campaign the contracted one is not', () => {
    const campaign = db.campaigns.find((c) => db.campaignActivities.some((a) => a.campaignId === c.id && a.agencyId === other.id)) as Campaign;
    expect(agencyTaskBlockReason(other, campaign)).toMatch(/no contract reference/);
    const draft = { ...emptyTaskDraft(campaign), title: 'New task' };
    const refused = assignAgencyTask(draft, other, campaign, getExecutionSeed(pack).tasks);
    expect(refused).toMatchObject({ ok: false, reason: expect.stringMatching(/no contract reference/) });
    const contracted = { ...other, contractReference: 'MSA-NEW' };
    expect(assignAgencyTask(draft, contracted, { ...campaign, status: 'Live' }, [])).toMatchObject({
      ok: true, task: { agencyId: other.id, campaignId: campaign.id, status: 'To do' },
    });
  });

  it('X5 scenario: agency scope is per brand, and services follow the brand model', () => {
    for (const r of seed.records) {
      for (const line of r.scope) {
        expect(db.brands.some((b) => b.id === line.brandId)).toBe(true);
        const allowed = servicesForModel(businessModelOf(line.brandId, edb));
        for (const service of line.services) expect(allowed).toContain(service);
      }
      expect(validateAgencyDraft(draftFromAgency(r), (id) => businessModelOf(id, edb))).toEqual({});
    }
  });

  it('FR-X5.02: seeds one latest quarter below the threshold, and its review is raised once', () => {
    const low = seed.records.filter((r) => belowExitThreshold(latestScorecard(r.id, seed.scorecards) as AgencyScorecard));
    expect(low.map((r) => r.id)).toEqual([other.id]);
    const due = agencyTasksDue(seed.records, seed.scorecards, []);
    const reviews = due.filter((t) => t.kind === 'Scorecard review');
    expect(reviews).toHaveLength(1);
    expect(reviews[0]).toMatchObject({ agencyId: other.id, assigneeStakeholderId: other.ownerStakeholderId, status: 'Open' });
    expect(agencyTasksDue(seed.records, seed.scorecards, due)).toEqual([]);
    expect(seed.tasks).toEqual([]);
  });

  it('FR-X5.03: each fee reads a real M8.3 figure, one is held and one is payable', () => {
    const states = seed.fees.map((f) => {
      const cell = cellFor(ctx, feeCellRef(f));
      expect(outcomeGap(cell)).toBeNull();
      const direction = edb.kpiDefinitions.find((k) => k.id === f.kpiId)?.direction ?? 'up';
      return feeState(f, cell, direction);
    });
    expect(states).toEqual(['Held', 'Payable', 'Held']);
    expect(seed.fees[0].submittedValue).not.toBeNull();
  });

  it('FR-X5.05: seeds one exit inside 90 days, and it reaches the manager list', () => {
    const exits = contractDates(seed.records).filter((d) => d.kind === 'Exit' && d.inWindow);
    expect(exits.map((d) => d.agencyId)).toEqual([led.id]);
    const due = agencyTasksDue(seed.records, seed.scorecards, []);
    const reminder = due.find((t) => t.kind === 'Exit reminder') as AgencyManagerTask;
    expect(reminder).toMatchObject({ agencyId: led.id, id: reminderTaskId(led.id, 'Exit', led.exitDate) });
    const owner = db.stakeholders.find((s) => s.id === led.ownerStakeholderId);
    const list = managerTaskList(due, { role: AGENCY_MANAGER_ROLE, stakeholderId: owner?.id ?? '' });
    expect(list.map((t) => t.id)).toContain(reminder.id);
  });

  it('FR-X5.04: scope holds approved assets only, and never another agency\'s campaign', () => {
    const agency = agencyScopeForRole(db, 'Agency User') as AgencyScope;
    expect(agency.agencyId).toBe(led.id);
    const approved = new Set(pickableAssets(getChannelCreativeSeed(pack).assets).map((a) => a.id));
    for (const id of agency.assetIds) expect(approved.has(id)).toBe(true);

    const reachable = new Set(db.campaignActivities.filter((a) => a.agencyId === led.id).map((a) => a.campaignId));
    expect(agency.campaignIds).toEqual(reachable);
    const foreign = db.campaigns.filter((c) => !reachable.has(c.id));
    expect(workspaceCampaigns(foreign, agency)).toEqual([]);
    expect(workspaceCampaigns(db.campaigns, agency).map((c) => c.id).sort()).toEqual([...reachable].sort());
    for (const t of workspaceTasks(getExecutionSeed(pack).tasks, agency)) expect(t.agencyId).toBe(led.id);
    expect(workspaceFees(seed.fees, agency).every((f) => f.agencyId === led.id)).toBe(true);
  });
});

describe('FR-X5.04 the approved-asset gap the audit found', () => {
  const db = getPackDB('cloud');
  const lead = db.stakeholders.find((s) => s.role === AGENCY_LEAD_ROLE) as (typeof db.stakeholders)[number];
  const lineage = new Set(
    db.contentVersions
      .filter((v) => db.contents.some((c) => c.id === v.contentId && scopeForAgencyUser(db, lead).campaignIds.has(c.campaignId ?? '')))
      .flatMap((v) => v.assetIds ?? []),
  );

  it('drops intake and expired assets that lineage alone would show', () => {
    const managed = getChannelCreativeSeed('cloud').assets;
    const unapproved = [...lineage].filter((id) => managed.find((a) => a.id === id)?.status !== 'Approved');
    expect(unapproved.length).toBeGreaterThan(0);
    const agency = scopeForAgencyUser(db, lead);
    for (const id of unapproved) expect(agency.assetIds.has(id)).toBe(false);
    expect(agency.assetIds.size).toBeGreaterThan(0);
  });

  it('reads the pack of the db it is given, not the active pack', () => {
    const agency = agencyScopeForRole(db, 'Agency User') as AgencyScope;
    expect(agency.assetIds.size).toBeLessThan(lineage.size);
  });

  it('takes the live register when a page passes it, and the live asset status', () => {
    const [first] = [...scopeForAgencyUser(db, lead).assetIds];
    const managed = getChannelCreativeSeed('cloud').assets;
    const retired = managed.map((a): ManagedAsset => (a.id === first ? { ...a, status: 'Retired' } : a));
    expect(scopeForAgencyUser(db, lead, retired).assetIds.has(first)).toBe(false);
    const asset = { id: 'A1', status: 'Rejected' } as const;
    const pickable = [{ ...managed[3], id: 'A1' }];
    expect(approvedAssetIds([asset], pickable).has('A1')).toBe(false);
    expect(approvedAssetIds([{ ...asset, status: 'In Use' }], pickable).has('A1')).toBe(true);
  });

  it('fails closed for an agency user with no agency', () => {
    const stranger = { ...lead, agencyId: undefined, email: 'nobody@unknown.example' };
    const agency = scopeForAgencyUser(db, stranger);
    expect(agency.agencyId).toBeNull();
    expect(agency.assetIds.size).toBe(0);
    expect(workspaceTasks(getExecutionSeed('cloud').tasks, agency)).toEqual([]);
  });
});

describe('FR-X5.01 rules', () => {
  const campaign = { id: 'C1', brandId: 'B1', status: 'Live' } as const;

  it('blocks a missing contract, an inactive agency, a brand out of scope and a closed campaign', () => {
    expect(agencyTaskBlockReason(record(), campaign)).toBeNull();
    expect(agencyTaskBlockReason(undefined, campaign)).toMatch(/no record/);
    expect(agencyTaskBlockReason(record({ contractReference: '   ' }), campaign)).toMatch(/no contract reference/);
    expect(agencyTaskBlockReason(record({ status: 'Inactive' }), campaign)).toMatch(/inactive/);
    expect(agencyTaskBlockReason(record(), { ...campaign, brandId: 'B2' })).toMatch(/not in scope/);
    expect(agencyTaskBlockReason(record(), { ...campaign, status: 'Completed' })).toMatch(/closed/);
  });

  it('builds no task when blocked, and reports a bad draft beside the block', () => {
    const draft = { ...emptyTaskDraft({ ownerStakeholderId: 'S1', startDate: '2026-08-01', endDate: '2026-09-01' }), title: '' };
    const result = assignAgencyTask(draft, record({ contractReference: '' }), campaign, []);
    expect(result).toMatchObject({ ok: false, errors: { title: 'Name the task.' } });
    expect('task' in result).toBe(false);
  });

  it('offers only the campaigns the agency may take a task on', () => {
    const open = { id: 'C1', brandId: 'B1', status: 'Live' as const };
    const elsewhere = { id: 'C2', brandId: 'B2', status: 'Live' as const };
    expect(assignableCampaigns(record(), [open, elsewhere])).toEqual([open]);
    expect(assignableCampaigns(record({ contractReference: '' }), [open])).toEqual([]);
    expect(assignmentBlock(record(), [open])).toBeNull();
    expect(assignmentBlock(record({ contractReference: '' }), [open])).toMatch(/no contract reference/);
    expect(assignmentBlock(record(), [])).toMatch(/holds no campaign/);
  });

  it('keeps a brand to the services of its model', () => {
    const model = () => 'B2B' as const;
    const draft = draftFromAgency(record());
    expect(validateAgencyDraft(draft, model).scope).toMatch(/business model/);
    expect(validateAgencyDraft({ ...draft, scope: [{ brandId: 'B1', services: ['ABM', 'Events', 'Content'] }] }, model)).toEqual({});
    expect(validateAgencyDraft({ ...draft, scope: [] }, model).scope).toMatch(/at least one brand/);
    expect(validateAgencyDraft({ ...draft, scope: [{ brandId: 'B1', services: [] }] }, model).scope).toMatch(/Choose a service/);
    expect(validateAgencyDraft({ ...draft, status: 'Exiting', scope: [{ brandId: 'B1', services: ['ABM'] }] }, model).exitDate).toMatch(/exit date/);
  });

  it('names the spec roles through their nearest AppRole', () => {
    expect(AGENCY_MANAGER_ROLE).toBe('Campaign Manager');
    expect(PROCUREMENT_ROLE).toBe('Executive');
    expect(AGENCY_LEAD_ROLE).toBe('Agency User');
  });

  it('keeps the contract with procurement and a major partner\'s status with the CMO', () => {
    expect(canEditContract('Campaign Manager')).toBe(false);
    expect(canEditContract('Executive')).toBe(true);
    expect(canEditContract('CMO')).toBe(true);
    const before = record({ contractReference: '', majorPartner: true, status: 'Active' });
    const draft = { ...draftFromAgency(before), contractReference: 'FORGED', status: 'Inactive' as const, majorPartner: false };
    expect(agencyPatch(draft, before, 'Campaign Manager')).toMatchObject({ contractReference: '', status: 'Active', majorPartner: true });
    expect(agencyPatch(draft, before, 'CMO')).toMatchObject({ contractReference: 'FORGED', status: 'Inactive', majorPartner: false });
    expect(canChangeStatus(before, 'Campaign Manager')).toBe(false);
    expect(canChangeStatus({ majorPartner: false }, 'Campaign Manager')).toBe(true);
  });

  it('SC-16: a manager has no rights on an agency outside their brands', () => {
    const elsewhere = record({ scope: [{ brandId: 'B9', services: ['Media'] }], ownerStakeholderId: 'S7' });
    expect(agencyVisibleTo(elsewhere, manager)).toBe(false);
    expect(canEditAgency(elsewhere, manager)).toBe(false);
    expect(agencyVisibleTo(elsewhere, { ...manager, role: 'CMO' })).toBe(true);
    expect(agencyVisibleTo({ ...elsewhere, ownerStakeholderId: 'S1' }, manager)).toBe(true);
    expect(canEditAgency(record(), { ...manager, role: 'Brand Manager' })).toBe(false);
  });

  it('filters by brand, region and business unit', () => {
    const r = record();
    const worked = [{ businessUnitId: 'U1' }];
    expect(agencyInScope(r, ['R1'], worked, {})).toBe(true);
    expect(agencyInScope(r, ['R1'], worked, { brandId: 'B2' })).toBe(false);
    expect(agencyInScope(r, ['R1'], worked, { regionId: 'R2' })).toBe(false);
    expect(agencyInScope(r, ['R1'], worked, { businessUnitId: 'U2' })).toBe(false);
    expect(agencyInScope(r, ['R1'], worked, { brandId: 'B1', regionId: 'R1', businessUnitId: 'U1' })).toBe(true);
  });
});

describe('FR-X5.02 rules', () => {
  it('weights the four measures', () => {
    expect(weightedScore(card())).toBe(80);
    const scores = { delivery: 50, quality: 60, cost: 70, outcome: 40 };
    expect(weightedScore({ scores, weights: DEFAULT_WEIGHTS })).toBe(53.5);
    expect(weightedScore({ scores, weights: { delivery: 0, quality: 0, cost: 100, outcome: 0 } })).toBe(70);
  });

  it('treats the threshold itself as a pass', () => {
    const at = { delivery: EXIT_THRESHOLD, quality: EXIT_THRESHOLD, cost: EXIT_THRESHOLD, outcome: EXIT_THRESHOLD };
    expect(belowExitThreshold(card({ scores: at }))).toBe(false);
    expect(belowExitThreshold(card({ scores: { ...at, delivery: EXIT_THRESHOLD - 1 } }))).toBe(true);
  });

  const low = { delivery: 30, quality: 30, cost: 30, outcome: 30 };

  it('raises one review per agency and quarter, and a Done task is not raised again', () => {
    const records = [record()];
    const cards = [card({ scores: low })];
    const first = agencyTasksDue(records, cards, []);
    expect(first.map((t) => t.id)).toEqual([reviewTaskId('AG1', '2026-Q2')]);
    expect(first[0].assigneeStakeholderId).toBe('S1');
    expect(agencyTasksDue(records, cards, first)).toEqual([]);
    expect(agencyTasksDue(records, cards, [{ ...first[0], status: 'Done' } as AgencyManagerTask])).toEqual([]);
    const next = card({ id: 'AG1:2026-Q3', quarter: '2026-Q3', scores: low });
    expect(agencyTasksDue(records, [...cards, next], first).map((t) => t.id)).toEqual([reviewTaskId('AG1', '2026-Q3')]);
  });

  it('reads only the latest quarter, so a recovered agency stays quiet', () => {
    const cards = [card({ id: 'AG1:2026-Q1', quarter: '2026-Q1', scores: low }), card()];
    expect(latestScorecard('AG1', cards)?.quarter).toBe('2026-Q2');
    expect(agencyTasksDue([record()], cards, [])).toEqual([]);
  });

  it('skips a task nobody can own', () => {
    expect(agencyTasksDue([record({ ownerStakeholderId: '' })], [card({ scores: low })], [])).toEqual([]);
  });

  it('validates a scorecard next to its fields', () => {
    const draft = emptyScorecardDraft('2026-Q3');
    expect(validateScorecardDraft(draft)['score-delivery']).toMatch(/0 to 100/);
    const filled = { ...draft, scores: { delivery: '80', quality: '70', cost: '60', outcome: '50' } };
    expect(validateScorecardDraft(filled)).toEqual({});
    expect(validateScorecardDraft({ ...filled, scores: { ...filled.scores, cost: '101' } })['score-cost']).toBeDefined();
    expect(validateScorecardDraft({ ...filled, weights: { ...filled.weights, cost: '16' } }).weights).toMatch(/add up to 100/);
    expect(validateScorecardDraft({ ...filled, weights: { ...filled.weights, cost: '' } }).weights).toMatch(/every measure/);
  });

  it('works out quarters from the demo clock', () => {
    expect(quarterOf('2026-08-13')).toBe('2026-Q3');
    expect(quarterOf('2026-01-01')).toBe('2026-Q1');
    expect(recentQuarters(4, '2026-08-13')).toEqual(['2026-Q3', '2026-Q2', '2026-Q1', '2025-Q4', '2025-Q3']);
  });
});

describe('FR-X5.03 rules', () => {
  it('holds a fee until the outcome is confirmed, however good the reported number', () => {
    const reported = fee({ submittedValue: 500 });
    expect(feeState(reported, measured, 'up')).toBe('Held');
    expect(feeHoldReason(reported, measured)).toMatch(/waiting for the agency manager/);
    expect(releaseFee(reported, record(), measured, 'up', manager)).toMatchObject({ ok: false, reason: expect.stringMatching(/waiting/) });
  });

  it('holds a fee whose only figure is a judgement or missing, and cannot be confirmed past it', () => {
    const judgement = { value: 120, confidence: 'Judgement' } as const;
    const missing = { value: null, confidence: null };
    for (const cell of [judgement, missing]) {
      expect(feeState(fee(), cell, 'up')).toBe('Held');
      expect(confirmOutcome(fee(), record(), cell, manager).ok).toBe(false);
    }
    expect(outcomeGap(judgement)).toMatch(/manual judgement/);
    expect(outcomeGap(missing)).toMatch(/no figure/);
    const confirmed = fee({ confirmedByStakeholderId: 'S1' });
    expect(feeState(confirmed, judgement, 'up')).toBe('Held');
  });

  it('releases once confirmed and met, and refuses a missed target', () => {
    const confirmation = confirmOutcome(fee(), record(), measured, manager, '2026-08-13T10:00:00Z');
    expect(confirmation).toEqual({ ok: true, patch: { confirmedByStakeholderId: 'S1', confirmedAt: '2026-08-13T10:00:00Z' } });
    const confirmed = fee({ confirmedByStakeholderId: 'S1' });
    expect(confirmOutcome(confirmed, record(), measured, manager).ok).toBe(false);
    expect(feeState(confirmed, measured, 'up')).toBe('Payable');
    /* Report R30: whoever confirmed the outcome does not also release it; the finance analyst does. */
    const finance = { role: 'Finance Analyst' as AppRole, stakeholderId: 'FIN' };
    expect(releaseFee(confirmed, record(), measured, 'up', manager, 'T')).toMatchObject({ ok: false, reason: 'You confirmed this outcome, so someone else releases the fee.' });
    expect(releaseFee(confirmed, record(), measured, 'up', finance, 'T')).toEqual({ ok: true, patch: { releasedByStakeholderId: 'FIN', releasedAt: 'T' } });
    expect(feeState(confirmed, { ...measured, value: 90 }, 'up')).toBe('Not earned');
    expect(releaseFee(confirmed, record(), { ...measured, value: 90 }, 'up', finance)).toMatchObject({ ok: false, reason: expect.stringMatching(/not earned/) });
    const released = fee({ confirmedByStakeholderId: 'S1', releasedAt: 'T' });
    expect(feeState(released, measured, 'up')).toBe('Released');
    expect(releaseFee(released, record(), measured, 'up', finance).ok).toBe(false);
  });

  it('reads a lower-is-better measure the right way round', () => {
    expect(targetMet({ target: 100 }, 90, 'down')).toBe(true);
    expect(targetMet({ target: 100 }, 110, 'down')).toBe(false);
    expect(targetMet({ target: 100 }, null, 'up')).toBe(false);
  });

  it('keeps confirmation and release from anyone but the agency manager', () => {
    const lead = { role: 'Agency User', stakeholderId: 'S2' } as const;
    expect(confirmOutcome(fee(), record(), measured, lead).ok).toBe(false);
    expect(releaseFee(fee({ confirmedByStakeholderId: 'S1' }), record(), measured, 'up', lead).ok).toBe(false);
  });

  it('lets an agency lead report on its own fee only, until the outcome is confirmed', () => {
    const input = { value: '140', note: ' From the log ' };
    expect(submitResult(fee(), input, scope(), 'S2', 'T')).toEqual({
      ok: true, patch: { submittedValue: 140, submittedNote: 'From the log', submittedByStakeholderId: 'S2', submittedAt: 'T' },
    });
    expect(submitResult(fee(), input, scope({ agencyId: 'AG2' }), 'S2').ok).toBe(false);
    expect(submitResult(fee(), input, null, 'S2').ok).toBe(false);
    expect(submitResult(fee(), { ...input, value: 'lots' }, scope(), 'S2').ok).toBe(false);
    expect(submitResult(fee({ confirmedByStakeholderId: 'S1' }), input, scope(), 'S2').ok).toBe(false);
  });

  it('links a fee to a measure that applies to its brand', () => {
    const edb = getEnterpriseDB('default');
    const seed = getAgenciesSeed('default');
    const owner = seed.records[0];
    const blank = emptyFeeDraft(owner);
    expect(validateFeeDraft(blank, owner, edb)).toMatchObject({ label: expect.any(String), kpiId: expect.any(String), target: expect.any(String), amount: expect.any(String) });
    const valid = { ...blank, label: 'Fee', kpiId: seed.fees[0].kpiId, brandId: seed.fees[0].brandId, target: '10', amount: '100' };
    expect(validateFeeDraft(valid, owner, edb)).toEqual({});
    expect(validateFeeDraft({ ...valid, brandId: 'NOT-IN-SCOPE' }, owner, edb).brandId).toBeDefined();
    expect(validateFeeDraft({ ...valid, kpiId: 'KPD-NONE' }, owner, edb).kpiId).toMatch(/does not apply/);
  });
});

describe('FR-X5.05 rules', () => {
  it('counts the 90-day window inclusively, and a passed date is outside it', () => {
    expect(REMINDER_DAYS).toBe(90);
    expect(withinReminder(TODAY)).toBe(true);
    expect(withinReminder(addDays(TODAY, 90))).toBe(true);
    expect(withinReminder(addDays(TODAY, 91))).toBe(false);
    expect(withinReminder(addDays(TODAY, -1))).toBe(false);
    expect(withinReminder('')).toBe(false);
  });

  it('raises one reminder per date, and a new date raises a new one', () => {
    const r = record({ exitDate: addDays(TODAY, 30), renewalDate: addDays(TODAY, 40) });
    const first = agencyTasksDue([r], [], []);
    expect(first.map((t) => t.kind).sort()).toEqual(['Exit reminder', 'Renewal reminder']);
    expect(agencyTasksDue([r], [], first)).toEqual([]);
    const moved = { ...r, exitDate: addDays(TODAY, 35) };
    expect(agencyTasksDue([moved], [], first).map((t) => t.kind)).toEqual(['Exit reminder']);
    expect(staleReminders(moved, first).map((t) => t.kind)).toEqual(['Exit reminder']);
    expect(staleReminders(r, first)).toEqual([]);
  });

  it('raises nothing for a date outside the window', () => {
    expect(agencyTasksDue([record({ exitDate: addDays(TODAY, 120) })], [], [])).toEqual([]);
  });

  it('shows each manager their own list, and the CMO everyone\'s', () => {
    const tasks = agencyTasksDue([record({ exitDate: addDays(TODAY, 30) }), record({ id: 'AG2', ownerStakeholderId: 'S2', exitDate: addDays(TODAY, 30) })], [], []);
    expect(managerTaskList(tasks, manager).map((t) => t.agencyId)).toEqual(['AG1']);
    expect(managerTaskList(tasks, { role: 'CMO', stakeholderId: 'S9' })).toHaveLength(2);
  });

  it('alerts the bell once per open task', () => {
    const tasks = agencyTasksDue([record({ exitDate: addDays(TODAY, 30) })], [], []);
    const alerts = agencyAlertsDue(tasks, []);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ id: alertIdOf(tasks[0].id), recipientStakeholderId: 'S1', subjectEntity: 'Agency', subjectId: 'AG1' });
    expect(agencyAlertsDue(tasks, alerts)).toEqual([]);
    expect(agencyAlertsDue([{ ...tasks[0], status: 'Done' }], [])).toEqual([]);
  });

  it('lays out a month Monday first', () => {
    const grid = monthGrid('2026-08');
    expect(grid[0].slice(0, 5)).toEqual([null, null, null, null, null]);
    expect(grid[0][5]).toBe('2026-08-01');
    expect(grid.flat().filter(Boolean)).toHaveLength(31);
    expect(grid.every((week) => week.length === 7)).toBe(true);
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  });

  it('builds tiles from the records in view', () => {
    const tiles = agencyTiles({ records: [record(), record({ id: 'AG2', contractReference: '', exitDate: addDays(TODAY, 10) })], cards: [card({ scores: { delivery: 1, quality: 1, cost: 1, outcome: 1 } })], heldFees: 2 });
    expect(tiles.map((t) => t.valueText)).toEqual(['50.0%', '1', '2', '1']);
    expect(tiles[0].status).toBe('Off track');
    expect(tiles.every((t) => t.definition !== '' && t.sourceLabel !== '')).toBe(true);
  });
});

describe('X5 through the mounted pages', () => {
  const db = getSeedDB();
  const seed = getAgenciesSeed();
  const lead = db.stakeholders.find((s) => s.role === AGENCY_LEAD_ROLE && s.agencyId);
  const led = seed.records.find((r) => r.id === lead?.agencyId) as AgencyRecord;
  const other = seed.records.find((r) => r.id !== led.id) as AgencyRecord;

  interface View {
    records: Collection<AgencyRecord>;
    cards: Collection<AgencyScorecard>;
    fees: Collection<AgencyFee>;
    tasks: Collection<AgencyManagerTask>;
    campaignTasks: Collection<ExecutionTask>;
    notifications: Collection<Notification>;
    managed: Collection<ManagedAsset>;
  }
  const view = {} as View;

  function Probe() {
    view.records = useCollection<AgencyRecord>(AGENCY_COLLECTIONS.records, seed.records);
    view.cards = useCollection<AgencyScorecard>(AGENCY_COLLECTIONS.scorecards, seed.scorecards);
    view.fees = useCollection<AgencyFee>(AGENCY_COLLECTIONS.fees, seed.fees);
    view.tasks = useCollection<AgencyManagerTask>(AGENCY_COLLECTIONS.tasks, seed.tasks);
    view.campaignTasks = useCollection<ExecutionTask>(EXECUTION_COLLECTIONS.tasks, getExecutionSeed().tasks);
    view.notifications = useCollection<Notification>('notifications', db.notifications);
    view.managed = useCollection<ManagedAsset>(CREATIVE_COLLECTIONS.assets, getChannelCreativeSeed().assets);
    return null;
  }

  const mount = (path: string, role: AppRole = 'CMO') => {
    localStorage.setItem('marcomm-role', role);
    return render(
      h(MemoryRouter, { initialEntries: [path] },
        h(RoleProvider, null,
          h(ScopeProvider, null,
            h(DataProvider, null,
              h(TooltipProvider, null,
                h(Routes, null,
                  h(Route, { path: '/agencies', element: h(AgenciesPage) }),
                  h(Route, { path: '/agencies/:id', element: h(AgencyDetail) }),
                  h(Route, { path: '/execution', element: h(ExecutionPage) }),
                  h(Route, { path: '/campaigns/:id', element: h(CampaignDetail) })),
                h(AgencyTaskWatcher),
                h(Probe),
              ))))) as never,
    );
  };

  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const openTab = (name: RegExp) => fireEvent.mouseDown(screen.getByRole('tab', { name }));
  const reviewsOf = () => view.tasks.records.filter((t) => t.kind === 'Scorecard review');

  beforeEach(() => {
    localStorage.clear();
    exportCsv.mockClear();
  });
  afterEach(cleanup);

  it('FR-X5.01: the roster shows the record, flags the missing contract and exports the rows', async () => {
    mount('/agencies');
    expect(await screen.findByRole('tab', { name: /Roster/ })).toBeInTheDocument();
    expect(screen.getByText(/Scope: All brands/)).toBeInTheDocument();
    const rows = screen.getAllByTestId('agencies-roster-row');
    expect(rows).toHaveLength(seed.records.length);
    const row = rows.find((r) => r.getAttribute('data-row-id') === other.id) as HTMLElement;
    expect(within(row).getByText('No contract')).toBeInTheDocument();
    click(/Export CSV/);
    const exported = exportCsv.mock.calls[0][1] as Record<string, unknown>[];
    expect(exported.find((r) => r.Agency === other.name)?.['Contract reference']).toBe('No contract');
  });

  it('keeps the workload the page has always shown', async () => {
    mount('/agencies?tab=workload');
    expect(await screen.findByText(db.agencies[0].name)).toBeInTheDocument();
    expect(screen.getAllByText('Committed spend').length).toBeGreaterThan(0);
  });

  it('FR-X5.01: a blocked agency takes no task until procurement adds the contract', async () => {
    mount(`/agencies/${other.id}?tab=tasks`);
    const assign = await screen.findByRole('button', { name: 'Assign a task' });
    expect(assign).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent(/no contract reference/);
    const before = view.campaignTasks.records.length;
    fireEvent.click(assign);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(view.campaignTasks.records).toHaveLength(before);

    act(() => view.records.updateIn(other.id, { contractReference: 'MSA-2026-900' }));
    const enabled = screen.getByRole('button', { name: 'Assign a task' });
    expect(enabled).toBeEnabled();
    fireEvent.click(enabled);
    fireEvent.click(screen.getByRole('button', { name: 'Assign task' }));
    expect(screen.getByText('Name the task.', { selector: 'p' })).toBeInTheDocument();
    expect(view.campaignTasks.records).toHaveLength(before);
    fireEvent.change(screen.getByLabelText('Task'), { target: { value: 'Prepare the toolkit' } });
    fireEvent.click(screen.getByRole('button', { name: 'Assign task' }));
    expect(view.campaignTasks.records).toHaveLength(before + 1);
    expect(view.campaignTasks.records[0]).toMatchObject({ title: 'Prepare the toolkit', agencyId: other.id, status: 'To do' });
    expect(view.campaignTasks.records[0].id).toMatch(/^TSK-/);
  });

  it('FR-X5.01: the agency manager sees the contract field locked, and the CMO does not', async () => {
    mount(`/agencies/${other.id}?tab=contract`, 'Campaign Manager');
    await screen.findByRole('button', { name: 'Edit record' });
    click('Edit record');
    expect(screen.getByLabelText('Contract reference')).toBeDisabled();
    cleanup();
    mount(`/agencies/${other.id}?tab=contract`, 'CMO');
    await screen.findByRole('button', { name: 'Edit record' });
    click('Edit record');
    const field = screen.getByLabelText('Contract reference');
    expect(field).toBeEnabled();
    fireEvent.change(field, { target: { value: 'MSA-2026-901' } });
    fireEvent.change(screen.getByLabelText('Fee terms'), { target: { value: '' } });
    click('Save record');
    expect(screen.getAllByText('Set out the fee terms.').length).toBeGreaterThan(0);
    expect(field).toHaveValue('MSA-2026-901');
    fireEvent.change(screen.getByLabelText('Fee terms'), { target: { value: 'Retainer only' } });
    click('Save record');
    /* Report R30: the new fee terms wait on someone else's approval. */
    expect(view.records.records.find((r) => r.id === other.id)).toMatchObject({
      contractReference: 'MSA-2026-901', feeTerms: other.feeTerms, pendingFeeTerms: { terms: 'Retainer only' },
    });
  });

  it('FR-X5.02: a low score raises one review, across renders and remounts', async () => {
    const first = mount('/agencies?tab=tasks', 'Campaign Manager');
    await screen.findByRole('tab', { name: /Manager tasks/ });
    expect(reviewsOf()).toHaveLength(1);
    expect(reviewsOf()[0]).toMatchObject({ agencyId: other.id, assigneeStakeholderId: other.ownerStakeholderId });
    expect(view.notifications.records.filter((n) => n.id === alertIdOf(reviewsOf()[0].id))).toHaveLength(1);
    expect(screen.getByRole('tab', { name: /Manager tasks \(2\)/ })).toBeInTheDocument();
    expect(screen.getAllByTestId('agencies-tasks-row')).toHaveLength(2);

    const id = reviewsOf()[0].id;
    act(() => view.cards.updateIn(`${other.id}:${latestScorecard(other.id, seed.scorecards)?.quarter}`, { note: 'A rerender' }));
    openTab(/Roster/);
    openTab(/Manager tasks/);
    expect(reviewsOf().map((t) => t.id)).toEqual([id]);

    first.unmount();
    mount('/agencies?tab=tasks', 'Campaign Manager');
    await screen.findByRole('tab', { name: /Manager tasks/ });
    expect(reviewsOf().map((t) => t.id)).toEqual([id]);
  });

  it('FR-X5.02: scoring a new quarter under the threshold raises its own review', async () => {
    mount(`/agencies/${led.id}?tab=scorecard`);
    await screen.findByRole('button', { name: 'Score a quarter' });
    click('Score a quarter');
    click('Save scores');
    expect(screen.getAllByText('Score delivery from 0 to 100.').length).toBeGreaterThan(0);
    for (const measure of ['Delivery', 'Quality', 'Cost', 'Outcome']) {
      fireEvent.change(screen.getByLabelText(`${measure} score`), { target: { value: '35' } });
    }
    click('Save scores');
    const quarter = recentQuarters(1)[0];
    await waitFor(() => expect(view.tasks.records.map((t) => t.id)).toContain(reviewTaskId(led.id, quarter)));
    expect(view.cards.records.find((c) => c.id === `${led.id}:${quarter}`)?.scores.delivery).toBe(35);
  });

  it('FR-X5.03: a held fee is released before its outcome is confirmed only with a reason (AGY-001)', async () => {
    const held = seed.fees[0];
    // AGY-002: the agency's own manager decides the fee, and the release asks first.
    mount('/agencies?tab=fees', AGENCY_MANAGER_ROLE);
    const row = (await screen.findAllByTestId('agencies-fees-row')).find((r) => r.getAttribute('data-row-id') === held.id) as HTMLElement;
    expect(within(row).getByText('Held')).toBeInTheDocument();
    const release = within(row).getByRole('button', { name: `Release ${held.label}` });
    expect(release).toBeEnabled();
    fireEvent.click(release);
    // AGY-001: the confirm asks for a reason; with none, nothing is released.
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Release' }));
    expect(view.fees.records.find((f) => f.id === held.id)?.releasedAt).toBe('');
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Cancel' }));

    fireEvent.click(within(row).getByRole('button', { name: `Confirm outcome for ${held.label}` }));
    expect(view.fees.records.find((f) => f.id === held.id)?.confirmedByStakeholderId).not.toBe('');
    expect(within(row).getByText('Payable')).toBeInTheDocument();
    /* Report R30: the manager who confirmed the outcome is refused the release; procurement releases it. */
    fireEvent.click(within(row).getByRole('button', { name: `Release ${held.label}` }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Release' }));
    expect(view.fees.records.find((f) => f.id === held.id)?.releasedAt).toBe('');
    cleanup();
    mount('/agencies?tab=fees', 'Executive');
    const again = (await screen.findAllByTestId('agencies-fees-row')).find((r) => r.getAttribute('data-row-id') === held.id) as HTMLElement;
    fireEvent.click(within(again).getByRole('button', { name: `Release ${held.label}` }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Release' }));
    expect(view.fees.records.find((f) => f.id === held.id)?.releasedAt).not.toBe('');
    expect(within(again).getByText('Released')).toBeInTheDocument();
    expect(screen.getAllByText('Simulated').length).toBeGreaterThan(0);
  });

  it('FR-X5.05: the exit shows on the calendar and in the manager task list', async () => {
    mount('/agencies?tab=renewals', 'Campaign Manager');
    const month = led.exitDate.slice(0, 7);
    const calendar = await screen.findByTestId(`calendar-${month}`);
    expect(within(calendar).getByRole('link', { name: led.name })).toBeInTheDocument();
    expect(within(calendar).getByText(/Exit:/)).toBeInTheDocument();
    expect(view.tasks.records.map((t) => t.id)).toContain(reminderTaskId(led.id, 'Exit', led.exitDate));
    openTab(/Manager tasks/);
    const row = screen.getAllByTestId('agencies-tasks-row').find((r) => r.getAttribute('data-row-id') === reminderTaskId(led.id, 'Exit', led.exitDate)) as HTMLElement;
    expect(within(row).getByText('Exit reminder')).toBeInTheDocument();
    fireEvent.click(within(row).getByRole('button', { name: /Mark done/ }));
    // AGY-003: closing a task asks what it decided.
    const confirm = screen.getByTestId('decision-confirm');
    fireEvent.change(within(confirm).getByLabelText(/Outcome/), { target: { value: 'Exit confirmed with procurement.' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Mark done' }));
    expect(view.tasks.records.find((t) => t.kind === 'Exit reminder')).toMatchObject({ status: 'Done', outcomeNote: 'Exit confirmed with procurement.' });
    expect(view.tasks.records.filter((t) => t.kind === 'Exit reminder')).toHaveLength(1);
  });

  it('FR-X5.05: moving the exit date out of the window closes the reminder and raises no new one', async () => {
    mount(`/agencies/${led.id}?tab=contract`);
    await screen.findByRole('button', { name: 'Edit record' });
    await waitFor(() => expect(view.tasks.records.some((t) => t.kind === 'Exit reminder')).toBe(true));
    click('Edit record');
    fireEvent.change(screen.getByLabelText('Exit date'), { target: { value: addDays(TODAY, 200) } });
    click('Save record');
    expect(view.tasks.records.filter((t) => t.kind === 'Exit reminder').map((t) => t.status)).toEqual(['Done']);
  });

  it('FR-X5.04: the workspace shows only the agency\'s own work, with no money', async () => {
    mount('/execution?tab=workspace', 'Agency User');
    const agency = agencyScopeForRole(db, 'Agency User') as AgencyScope;
    const campaigns = within(await screen.findByTestId('workspace-campaigns'));
    expect(campaigns.getAllByRole('link')).toHaveLength(agency.campaignIds.size);
    const foreign = db.campaigns.find((c) => !agency.campaignIds.has(c.id)) as Campaign;
    expect(campaigns.queryByText(foreign.name)).not.toBeInTheDocument();
    const own = view.campaignTasks.records.filter((t) => t.agencyId === led.id).length;
    expect(screen.getByText(`Your tasks (${own})`)).toBeInTheDocument();
    expect(within(screen.getByTestId('workspace-assets')).getAllByRole('link')).toHaveLength(agency.assetIds.size);
    expect(within(screen.getByTestId('workspace-results')).queryByText(new RegExp(String(seed.fees[0].amount)))).not.toBeInTheDocument();
  });

  it('FR-X5.04: an asset DAM pulls leaves the workspace at once', async () => {
    mount('/execution?tab=workspace', 'Agency User');
    const assets = await screen.findByTestId('workspace-assets');
    const agency = agencyScopeForRole(db, 'Agency User') as AgencyScope;
    const [first] = [...agency.assetIds];
    const name = db.assets.find((a) => a.id === first)?.filename as string;
    expect(within(assets).getByText(name)).toBeInTheDocument();
    act(() => view.managed.updateIn(first, { status: 'Intake' }));
    expect(within(screen.getByTestId('workspace-assets')).queryByText(name)).not.toBeInTheDocument();
  });

  it('FR-X5.04: an agency lead submits a result, which leaves the fee held', async () => {
    const held = seed.fees[0];
    mount('/execution?tab=workspace', 'Agency User');
    await screen.findByTestId('workspace-results');
    click(`Submit a result for ${held.label}`);
    fireEvent.change(screen.getByLabelText('Result'), { target: { value: 'not a number' } });
    click('Submit result');
    expect(screen.getByText('Enter the result as a number.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Result'), { target: { value: '321' } });
    click('Submit result');
    const saved = view.fees.records.find((f) => f.id === held.id) as AgencyFee;
    expect(saved).toMatchObject({ submittedValue: 321, confirmedByStakeholderId: '', releasedAt: '' });
    expect(saved.submittedByStakeholderId).toBe(lead?.id);
  });

  it('FR-X5.04: an agency user cannot open another agency\'s campaign', async () => {
    const agency = agencyScopeForRole(db, 'Agency User') as AgencyScope;
    const foreign = db.campaigns.find((c) => !agency.campaignIds.has(c.id) && db.campaignActivities.some((a) => a.campaignId === c.id && a.agencyId === other.id)) as Campaign;
    mount(`/campaigns/${foreign.id}`, 'Agency User');
    expect(await screen.findByText('Campaign not available')).toBeInTheDocument();
    expect(screen.queryByText(foreign.name)).not.toBeInTheDocument();
  });

  it('keeps the workspace tab away from anyone else', async () => {
    mount('/execution?tab=workspace', 'CMO');
    await screen.findByRole('tab', { name: /Campaign records/ });
    expect(screen.queryByRole('tab', { name: /Agency workspace/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('workspace-campaigns')).not.toBeInTheDocument();
  });
});
