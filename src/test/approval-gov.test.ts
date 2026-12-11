/**
 * X3 Workflow, Approvals, and Governance: each FR's acceptance check as a pure rule,
 * on every pack, then again through the mounted pages where the check is a block.
 */

import { routablePeople } from '@/data/enterprise/access';
import { createElement as h, useEffect, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApprovalGovWatcher } from '@/components/approvalgov/ApprovalGovWatcher';
import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import {
  APPROVAL_GOV_COLLECTIONS, CHAIN_CATEGORIES, CLOCK_ID, FINANCE_APPROVER_ROLE, MANAGER_ROLE_OF, buildQueue, canEditChain, canSubmit, categoryFor, classifyAsset, classifyContent,
  clockMs, contentOverlay, cycleRows, decideStep, decisionCommentError, decisionRecords, draftFromChain, effectiveDueMs, escalationAlertsDue, escalationsDue, getApprovalGovSeed,
  holdsBrand, isOpenItem, itemOfApproval, managerOf, mergedComment, monthlyMetrics, netCycleHours, nextItemId, pauseBlockReason, pausedMs, raiseApproval, raiseBlockReason, reapprovalsDue,
  recordOfDecision, recordStateOf, regulatedWorkflow, remindersDue, resubmitItem, returnedAlert, reviewerFor, rowForStep, rowInScope, rowOverdue, rowVisibleTo, sampleLapsesDue, sideFor,
  stageFor, staleVersionReason, subjectLinks, validateChainDraft, versionRefOf, approvalRowsDue,
  type ApprovalChain, type ApprovalPause, type ApprovalRecord, type EscalationRecord, type GovActor, type GovClock, type GovItem, type GovStep, type QueueRow, type VersionSources,
} from '@/data/enterprise/approvalGov';
import { getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import { DAM_COLLECTIONS, getDamSeed, versionId, type AssetVersion, type DamAsset } from '@/data/enterprise/dam';
import {
  BRAND_APPROVER_ROLE, CAMPAIGN_MANAGER_ROLE, EXECUTION_COLLECTIONS, LEGAL_APPROVER_ROLE, PMO_ROLE, assessAsset, getExecutionSeed, riskTierOf,
  type AssetAssessment, type ExecutionApproval, type ExecutionTask, type RiskContext,
} from '@/data/enterprise/execution';
import { getGuardrailsSeed } from '@/data/enterprise/guardrails';
import { getPackDB, getSeedDB } from '@/data/seed';
import { DEMO_NOW_ISO, DEMO_NOW_MS } from '@/data/selectors/campaignSelectors';
import type { Approval, Content, ContentVersion, Notification, Stakeholder } from '@/data/types';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import ApprovalDetail from '@/pages/ApprovalDetail';
import ApprovalGovernancePage from '@/pages/ApprovalGovernancePage';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import { useApprovalDecisions } from '@/lib/useApprovalDecisions';
import { useCollection, type Collection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;
const H = 3_600_000;
const at = (hours: number) => new Date(DEMO_NOW_MS + hours * H).toISOString();

function riskContext(pack: (typeof PACKS)[number]): RiskContext {
  const market = getBrandMarketSeed(pack);
  return { rules: market.rules, claims: market.claims, brandCards: market.brandCards, edb: getEnterpriseDB(pack) };
}

const person = (id: string, role: AppRole, brandIds: string[] = ['B1']) => ({ id, role, brandIds });
const PEOPLE = [
  person('LEGAL', LEGAL_APPROVER_ROLE), person('BRAND', BRAND_APPROVER_ROLE), person('EXEC', 'Executive'), person('CMO', 'CMO'),
  person('CM', CAMPAIGN_MANAGER_ROLE), person('OWNER', 'Content Manager'),
];

const chain = (over: Partial<ApprovalChain> = {}): ApprovalChain => ({
  id: 'CH1', brandId: 'B1', side: 'B2C', category: 'Claims', mode: 'Sequence',
  reviewers: [{ label: 'Claims review', role: LEGAL_APPROVER_ROLE, stakeholderId: 'LEGAL' }, { label: 'Brand review', role: BRAND_APPROVER_ROLE, stakeholderId: 'BRAND' }],
  deadlineHours: 48, reminderHours: 24, sampleHours: 24, samplerStakeholderId: 'BRAND', ...over,
});

const actor: GovActor = { role: CAMPAIGN_MANAGER_ROLE, stakeholderId: 'CM', brandIds: ['B1'] };
const assessment = (over: Partial<AssetAssessment> = {}): AssetAssessment => ({
  conflicts: [], tier: 'medium', reasons: ['Carries a claim.'], route: 'Full review', routeReason: '', ...over,
});
const LOW = assessment({ tier: 'low', route: 'Fast track', reasons: ['No claim, price or conflict.'] });

function raised(over: { assessment?: AssetAssessment; chain?: ApprovalChain } = {}): GovItem {
  const result = raiseApproval({
    id: 'GOV-900',
    subject: { entity: 'Content', id: 'C1', title: 'Spring leaflet', brandId: 'B1', campaignId: '', ownerStakeholderId: 'OWNER' },
    version: { id: 'V1', label: 'V1' }, assessment: over.assessment ?? assessment(), chain: over.chain ?? chain(),
    actor, openRows: [], stakeholders: PEOPLE, at: at(0), stageOf: () => 'WFS-X',
  });
  if (result.ok === false) throw new Error(result.reason);
  return result.item;
}

const openIds = (item: Pick<GovItem, 'steps'>) => item.steps.filter((s) => s.state === 'Active').map((s) => s.reviewerStakeholderId);
const step = (item: GovItem, order: number) => item.steps[order - 1];
const applied = (item: GovItem, order: number, decision: Parameters<typeof decideStep>[2], when = at(1)) => {
  const outcome = decideStep(item, step(item, order).approvalId, decision, when);
  if (!outcome) throw new Error('step not open');
  return { item: { ...item, ...outcome.patch }, outcome };
};

const row = (over: Partial<QueueRow> = {}): QueueRow => ({
  id: 'APR-1', source: 'Approvals', subjectEntity: 'Content', subjectId: 'C1', title: 'Spring leaflet', brandId: 'B1', campaignId: '', tier: 'medium', raisedTier: null,
  route: 'Full review', approverStakeholderId: 'LEGAL', requesterStakeholderId: 'CM', escalatedToStakeholderId: '', status: 'In Review', open: true, paused: false,
  requestedAt: at(-48), dueAt: at(0), decidedAt: '', reminderHours: 24, itemId: '', stepKind: 'Review', href: '/approvals/APR-1', ...over,
});

const pause = (over: Partial<ApprovalPause> = {}): ApprovalPause => ({ id: 'P1', ref: 'APR-1', reason: 'x', from: at(-10), to: at(-4), ...over });

const record = (over: Partial<ApprovalRecord> = {}): ApprovalRecord => ({
  id: 'REC-1', approvalId: 'APR-1', source: 'Approvals', subjectEntity: 'Content', subjectId: 'C1', title: 'Spring leaflet', brandId: 'B1', campaignId: '', decision: 'Approved',
  approverStakeholderId: 'LEGAL', decidedAt: at(-24), comment: '', versionId: 'V1', versionLabel: 'V1', ...over,
});

const sources = (current = 'V1'): VersionSources => ({
  contents: [{ id: 'C1', currentVersionId: current }],
  contentVersions: [{ id: 'V1', contentId: 'C1', versionNumber: 'V1' }, { id: 'V2', contentId: 'C1', versionNumber: 'V2' }],
  assets: [{ id: 'A1', version: 2 }],
});

describe.each(PACKS)('X3 seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getApprovalGovSeed(pack);
  const ctx = riskContext(pack);
  const assets = getChannelCreativeSeed(pack).assets as DamAsset[];
  const overlays = getGuardrailsSeed(pack).assetClaims;
  const graph = { ...db, assets };

  it('memoises per pack', () => {
    expect(getApprovalGovSeed(pack)).toBe(seed);
  });

  it('gives each brand its own chains: B2B proposals, B2C claims, pricing and promotions', () => {
    for (const brand of db.brands) {
      const model = businessModelOf(brand.id, edb);
      const cats = seed.chains.filter((c) => c.brandId === brand.id).map((c) => c.category);
      if (model !== 'B2C') expect(cats).toEqual(expect.arrayContaining([...CHAIN_CATEGORIES.B2B]));
      if (model !== 'B2B') expect(cats).toEqual(expect.arrayContaining([...CHAIN_CATEGORIES.B2C]));
    }
  });

  it('names reviewers who hold the brand, each with a manager above them', () => {
    for (const c of seed.chains) {
      expect(c.reviewers.length).toBeGreaterThan(1);
      for (const r of c.reviewers) {
        /* AGOV-002: a chain can name a brand's own Brand Manager from the overlay roles. */
        const people = routablePeople(pack);
        const holder = people.find((s) => s.id === r.stakeholderId) as Stakeholder;
        expect(holder.brandIds).toContain(c.brandId);
        const manager = managerOf(r.stakeholderId, people);
        expect(manager, `${pack} ${r.stakeholderId}`).toBeDefined();
        expect(manager?.id).not.toBe(r.stakeholderId);
      }
    }
  });

  it('seeds a working case of every path', () => {
    const open = seed.items.filter(isOpenItem);
    const states = new Set(open.map((i) => i.state));
    expect([...states].sort()).toEqual(['Awaiting owner', 'Awaiting sample', 'In review', 'Waiting on requester']);
    expect(open.some((i) => i.route === 'Full review' && i.mode === 'Sequence' && i.steps.some((s) => s.state === 'Approved'))).toBe(true);
    expect(open.some((i) => i.mode === 'Parallel' && openIds(i).length === 2)).toBe(true);
    expect(seed.items.some((i) => i.route === 'Fast track' && i.state === 'Approved')).toBe(true);
    expect(seed.items.some((i) => i.route === 'Full review' && i.state === 'Approved')).toBe(true);
    expect(seed.pauses.some((p) => p.ref.startsWith('GOV-') && p.to === '')).toBe(true);
  });

  it('every governed item keeps to the tier rule: fast track is low risk only', () => {
    for (const item of seed.items) expect(item.route === 'Fast track').toBe(item.tier === 'low');
  });

  it('the fast-track sampler is never the owner', () => {
    for (const item of seed.items.filter((i) => i.route === 'Fast track')) {
      expect(step(item, 2).reviewerStakeholderId).not.toBe(item.ownerStakeholderId);
    }
  });

  it('no reviewer is the owner or the requester on a full review (GR-09)', () => {
    for (const item of seed.items.filter((i) => i.route === 'Full review')) {
      for (const s of item.steps) {
        expect(s.reviewerStakeholderId).not.toBe(item.ownerStakeholderId);
        expect(s.reviewerStakeholderId).not.toBe(item.requesterStakeholderId);
      }
    }
  });

  it('FR-X3.01: no asset with a claim is ever low, on any seeded asset', () => {
    for (const asset of assets) {
      const overlay = overlays.find((o) => o.id === asset.id);
      if (asset.claimIds.length + (overlay?.claimIds.length ?? 0) > 0) expect(classifyAsset(asset, overlay, ctx).tier, asset.id).not.toBe('low');
    }
  });

  it('FR-X3.01: a content item quoting a claim is never low', () => {
    const claim = ctx.claims[0];
    const content = db.contents[0];
    const tier = classifyContent(content, { body: `Our promise: ${claim.wording}`, assetIds: [] }, ctx, assets, db.workflowStages).tier;
    expect(tier).not.toBe('low');
  });

  it('the fast track has low-risk content to work on', () => {
    expect(seed.items.filter((i) => i.tier === 'low').length).toBeGreaterThan(0);
  });

  it('seeds one approval whose asset has since changed', () => {
    const live = { contents: db.contents, contentVersions: db.contentVersions, assets };
    const due = reapprovalsDue({ records: seed.records, sources: live, rows: [], stageOf: () => 'S', at: DEMO_NOW_ISO });
    expect(due).toHaveLength(1);
    expect(due[0].record.subjectEntity).toBe('Asset');
    expect(due[0].record.versionId).not.toBe(due[0].version.id);
  });

  it('reports at least three months, with a fast-track share and some wait taken out', () => {
    const queue = buildQueue({
      approvals: db.approvals, executionApprovals: getExecutionSeed(pack).approvals, items: seed.items, pauses: seed.pauses, escalations: seed.escalations,
      graph, titleOf: (_e, id) => id, assess: () => null,
    });
    const monthly = monthlyMetrics(cycleRows(queue, seed.items), seed.escalations, seed.pauses, DEMO_NOW_MS);
    expect(monthly.length).toBeGreaterThanOrEqual(3);
    expect(monthly.some((m) => m.fastTrackShare > 0)).toBe(true);
    expect(monthly.some((m) => m.grossHours > m.netHours)).toBe(true);
    expect(monthly.some((m) => m.escalations > 0)).toBe(true);
    for (const m of monthly) expect(m.netHours).toBeLessThanOrEqual(m.grossHours);
  });

  it('shows M7.1 approvals in the one queue, beside the seed approvals', () => {
    const exec = getExecutionSeed(pack).approvals;
    const queue = buildQueue({
      approvals: db.approvals, executionApprovals: exec, items: seed.items, pauses: seed.pauses, escalations: seed.escalations, graph, titleOf: (_e, id) => id, assess: () => null,
    });
    expect(queue.filter((r) => r.source === 'Execution')).toHaveLength(exec.length);
    expect(queue.filter((r) => r.source === 'Approvals')).toHaveLength(db.approvals.length);
  });

  it('writes a row for every open seeded step, once', () => {
    const due = approvalRowsDue(seed.items, db.approvals, () => 'S');
    const active = seed.items.flatMap((i) => i.steps).filter((s) => s.state === 'Active');
    expect(due).toHaveLength(active.length);
    expect(approvalRowsDue(seed.items, [...db.approvals, ...due], () => 'S')).toEqual([]);
  });
});

describe('roles', () => {
  it('maps the spec roles, and the Executive is both finance approver and PMO', () => {
    expect(FINANCE_APPROVER_ROLE).toBe('Executive');
    expect(PMO_ROLE).toBe('Executive');
    expect(canSubmit('Campaign Manager')).toBe(true);
    expect(canSubmit('Executive')).toBe(false);
    expect(canSubmit('Legal/Compliance Reviewer')).toBe(false);
  });

  it('never makes someone their own manager', () => {
    for (const [role, manager] of Object.entries(MANAGER_ROLE_OF)) expect(manager).not.toBe(role);
    expect(managerOf('LEGAL', PEOPLE)?.id).toBe('EXEC');
    expect(managerOf('BRAND', PEOPLE)?.id).toBe('CMO');
    expect(managerOf('EXEC', PEOPLE)?.id).toBe('CMO');
    expect(managerOf('CMO', PEOPLE)?.id).toBe('EXEC');
    expect(managerOf('NOBODY', PEOPLE)).toBeUndefined();
  });

  it('SC-16: a brand manager has no rights on a brand they do not hold', () => {
    /* AGOV-004: of the Brand Manager role only the Head of Brand edits, and only brands they hold. */
    const head = { role: BRAND_APPROVER_ROLE, brandIds: ['B1'], stakeholderId: 'HEAD' };
    expect(canEditChain(head, 'B1', 'HEAD')).toBe(true);
    expect(canEditChain(head, 'B2', 'HEAD')).toBe(false);
    expect(canEditChain({ ...head, stakeholderId: 'BM1' }, 'B1', 'HEAD')).toBe(false);
    expect(holdsBrand(head, 'B2')).toBe(false);
    expect(holdsBrand({ role: 'CMO', brandIds: [] }, 'B2')).toBe(true);
    expect(canEditChain({ role: 'CMO', brandIds: [], stakeholderId: 'CMO' }, 'B2', 'HEAD')).toBe(true);
    expect(canEditChain({ role: LEGAL_APPROVER_ROLE, brandIds: ['B1'], stakeholderId: 'LEGAL' }, 'B1', 'HEAD')).toBe(false);
    expect(canEditChain({ role: 'Platform Admin', brandIds: [], stakeholderId: 'ADMIN' }, 'B1', 'HEAD')).toBe(false);
  });
});

describe('FR-X3.01 Risk classification', () => {
  it('riskTierOf: any claim, on any combination of facts, is never low', () => {
    for (const pricing of [false, true]) for (const newBrand of [false, true]) for (const regulated of [false, true]) {
      expect(riskTierOf({ conflicts: [], claimIds: ['CLM-1'], pricing, newBrand, regulated })).not.toBe('low');
    }
  });

  it('reads the claim on the DAM record, which the M4.2 overlay alone would miss', () => {
    const ctx = riskContext('default');
    const assets = getChannelCreativeSeed('default').assets as DamAsset[];
    const overlays = getGuardrailsSeed('default').assetClaims;
    const asset = assets.find((a) => a.claimIds.length > 0 && !overlays.some((o) => o.id === a.id) && ctx.brandCards.some((c) => c.brandId === a.brandId && c.status === 'Approved')) as DamAsset;
    expect(assessAsset(asset, { claimIds: [], citedRuleIds: [], usageTags: [], marketIds: [], personaIds: [], copy: '' }, ctx).tier).toBe('low');
    expect(classifyAsset(asset, undefined, ctx).tier).not.toBe('low');
  });

  it('a price makes content at least medium, and a clean item is low', () => {
    const ctx = riskContext('default');
    const db = getPackDB('default');
    const brand = ctx.brandCards.find((c) => c.status === 'Approved')?.brandId as string;
    const content = { brandId: brand, workflowId: 'NONE' };
    const clean = classifyContent(content, { body: 'A note about our spring opening hours.', assetIds: [] }, ctx, [], db.workflowStages);
    expect(clean.tier).toBe('low');
    expect(clean.route).toBe('Fast track');
    const priced = classifyContent(content, { body: 'From £49 a month.', assetIds: [] }, ctx, [], db.workflowStages);
    expect(priced.tier).toBe('medium');
    expect(priced.route).toBe('Full review');
  });

  it('a brand with no approved card reads medium, however clean the item', () => {
    const ctx = riskContext('default');
    const draft = ctx.brandCards.find((c) => c.status !== 'Approved')?.brandId as string;
    const tier = classifyContent({ brandId: draft, workflowId: 'NONE' }, { body: 'Plain words.', assetIds: [] }, ctx, [], []).tier;
    expect(tier).toBe('medium');
  });

  it('regulated content on a legal workflow is high, and never fast-tracked', () => {
    const stages = [{ workflowId: 'WF-X', assigneeRole: LEGAL_APPROVER_ROLE }];
    expect(regulatedWorkflow('WF-X', stages)).toBe(true);
    const ctx = riskContext('default');
    const brand = ctx.brandCards.find((c) => c.status === 'Approved')?.brandId as string;
    const result = classifyContent({ brandId: brand, workflowId: 'WF-X' }, { body: 'Plain words.', assetIds: [] }, ctx, [], stages);
    expect(result.tier).toBe('high');
    expect(result.route).toBe('Full review');
  });

  it('an embedded asset brings its claims only until it is approved', () => {
    const claims = [{ id: 'CLM-1', wording: 'zzz' }];
    const asset = { id: 'A1', status: 'Intake' as const, expiryDate: '2099-01-01', claimIds: ['CLM-2'] };
    expect(contentOverlay({ body: 'plain', assetIds: ['A1'] }, claims, [asset]).claimIds).toEqual(['CLM-2']);
    expect(contentOverlay({ body: 'plain', assetIds: ['A1'] }, claims, [{ ...asset, status: 'Approved' }]).claimIds).toEqual([]);
    expect(contentOverlay({ body: 'says ZZZ', assetIds: [] }, claims, []).claimIds).toEqual(['CLM-1']);
  });

  it('picks the chain by the scenario: B2B proposals, B2C claims, pricing, promotions', () => {
    expect(categoryFor('B2B', { claimIds: [], usageTags: [] })).toBe('Proposal legal review');
    expect(categoryFor('B2B', { claimIds: [], usageTags: ['price-shown'] })).toBe('Proposal procurement review');
    expect(categoryFor('B2C', { claimIds: ['C'], usageTags: [] })).toBe('Claims');
    expect(categoryFor('B2C', { claimIds: ['C'], usageTags: ['price-shown'] })).toBe('Pricing');
    expect(categoryFor('B2C', { claimIds: [], usageTags: [] })).toBe('Promotion');
    const edb = getEnterpriseDB('cloud');
    const mixed = edb.brandProfiles.find((b) => b.businessModel === 'mixed')?.brandId as string;
    expect(sideFor(mixed, edb, 'Proposal')).toBe('B2B');
    expect(sideFor(mixed, edb)).toBe('B2C');
  });
});

describe('FR-X3.02 Fast-track path', () => {
  const fast = () => raised({ assessment: LOW });

  it('goes to the owner first, then a reviewer who is not the owner', () => {
    const item = fast();
    expect(item.route).toBe('Fast track');
    expect(item.state).toBe('Awaiting owner');
    expect(openIds(item)).toEqual(['OWNER']);
    expect(step(item, 2).reviewerStakeholderId).toBe('BRAND');
    const asOwner = raiseApproval({
      id: 'GOV-1', subject: { entity: 'Content', id: 'C1', title: 'x', brandId: 'B1', campaignId: '', ownerStakeholderId: 'BRAND' }, version: { id: 'V1', label: 'V1' }, assessment: LOW,
      chain: chain(), actor, openRows: [], stakeholders: PEOPLE, at: at(0), stageOf: () => 'S',
    });
    expect(asOwner.ok && step(asOwner.item, 2).reviewerStakeholderId).toBe('CMO');
  });

  it('the sample reviewer is never the submitter either', () => {
    const result = raiseApproval({
      id: 'GOV-1', subject: { entity: 'Content', id: 'C1', title: 'x', brandId: 'B1', campaignId: '', ownerStakeholderId: 'OWNER' }, version: { id: 'V1', label: 'V1' }, assessment: LOW,
      chain: chain(), actor: { ...actor, stakeholderId: 'BRAND', role: 'CMO' }, openRows: [], stakeholders: PEOPLE, at: at(0), stageOf: () => 'S',
    });
    expect(result.ok && step(result.item, 2).reviewerStakeholderId).toBe('CMO');
  });

  it('the owner approves, the subject is approved, and the sample window opens', () => {
    const { item, outcome } = applied(fast(), 1, 'Approved', at(1));
    expect(item.state).toBe('Awaiting sample');
    expect(outcome.subject).toBe('Approved');
    expect(outcome.opened.map((s) => s.kind)).toEqual(['Sample']);
    expect(step(item, 2).dueAt).toBe(at(25));
  });

  it('ACCEPTANCE: not sampled within the set time, it is returned to the queue', () => {
    const { item } = applied(fast(), 1, 'Approved', at(0));
    expect(sampleLapsesDue([item], Date.parse(at(23)))).toEqual([]);
    const [lapse] = sampleLapsesDue([item], Date.parse(at(25)));
    expect(lapse.itemId).toBe(item.id);
    expect(lapse.expiredApprovalId).toBe(step(item, 2).approvalId);
    const after = { ...item, ...lapse.patch };
    expect(after.state).toBe('In review');
    expect(after.returnedToQueueAt).toBe(at(24));
    expect(step(after, 2).state).toBe('Lapsed');
    expect(openIds(after)).toEqual(['BRAND']);
    expect(lapse.notification.recipientStakeholderId).toBe('BRAND');
    expect(sampleLapsesDue([after], Date.parse(at(200)))).toEqual([]);
  });

  it('a sample in time closes the item and leaves the subject approved', () => {
    const owned = applied(fast(), 1, 'Approved', at(0)).item;
    const { item, outcome } = applied(owned, 2, 'Approved', at(5));
    expect(item.state).toBe('Approved');
    expect(item.closedAt).toBe(at(5));
    expect(outcome.subject).toBeNull();
    expect(sampleLapsesDue([item], Date.parse(at(500)))).toEqual([]);
  });

  it('a failed sample sends the item back with the clock stopped', () => {
    const owned = applied(fast(), 1, 'Approved', at(0)).item;
    const { item, outcome } = applied(owned, 2, 'Changes Requested', at(5));
    expect(item.state).toBe('Waiting on requester');
    expect(outcome.subject).toBe('Changes Requested');
    expect(outcome.pause).toMatchObject({ ref: item.id, from: at(5), to: '' });
  });

  it('after a return, the reviewer decides and it no longer counts as fast track', () => {
    const owned = applied(fast(), 1, 'Approved', at(0)).item;
    const [lapse] = sampleLapsesDue([owned], Date.parse(at(30)));
    const back = { ...owned, ...lapse.patch };
    const { item, outcome } = applied(back, 3, 'Approved', at(40));
    expect(item.state).toBe('Approved');
    expect(outcome.subject).toBe('Approved');
    expect(cycleRows([], [item])[0].route).toBe('Full review');
  });

  it('a fast-track owner step never escalates', () => {
    const owner = row({ route: 'Fast track', stepKind: 'Owner', dueAt: at(-10) });
    const sample = row({ id: 'APR-2', route: 'Fast track', stepKind: 'Sample', dueAt: at(-10) });
    expect(escalationsDue([owner, sample], [], [], PEOPLE, DEMO_NOW_MS)).toEqual([]);
  });
});

describe('FR-X3.03 Full review path', () => {
  it('in sequence, only the first reviewer opens, and each approval opens the next', () => {
    const item = raised();
    expect(openIds(item)).toEqual(['LEGAL']);
    expect(step(item, 2).state).toBe('Waiting');
    const { item: next, outcome } = applied(item, 1, 'Approved');
    expect(outcome.subject).toBeNull();
    expect(outcome.opened.map((s) => s.reviewerStakeholderId)).toEqual(['BRAND']);
    expect(openIds(next)).toEqual(['BRAND']);
    const { item: done, outcome: last } = applied(next, 2, 'Approved', at(2));
    expect(last.subject).toBe('Approved');
    expect(done.state).toBe('Approved');
  });

  it('in parallel, all open together, and the subject waits for every approval', () => {
    const item = raised({ chain: chain({ mode: 'Parallel' }) });
    expect(openIds(item).sort()).toEqual(['BRAND', 'LEGAL']);
    const { item: half, outcome } = applied(item, 1, 'Approved');
    expect(outcome.subject).toBeNull();
    expect(outcome.opened).toEqual([]);
    expect(half.state).toBe('In review');
    expect(applied(half, 2, 'Approved').outcome.subject).toBe('Approved');
  });

  it('a rejection from one parallel reviewer withdraws the other', () => {
    const item = raised({ chain: chain({ mode: 'Parallel' }) });
    const { item: done, outcome } = applied(item, 1, 'Rejected');
    expect(done.state).toBe('Rejected');
    expect(outcome.withdrawn).toEqual([step(item, 2).approvalId]);
    expect(outcome.subject).toBe('Rejected');
    expect(step(done, 2).state).toBe('Withdrawn');
  });

  it('gives each reviewer the chain deadline from when their step opens', () => {
    const { item } = applied(raised(), 1, 'Approved', at(5));
    expect(step(item, 2).dueAt).toBe(at(53));
    expect(rowForStep(item, step(item, 2), 'S').slaDueAt).toBe(at(53));
  });

  it('GR-09: a named reviewer who owns or submitted the work gives way to another holder', () => {
    const swapped = raised({ chain: chain({ reviewers: [{ label: 'Claims review', role: LEGAL_APPROVER_ROLE, stakeholderId: 'OWNER' }] }) });
    expect(step(swapped, 1).reviewerStakeholderId).toBe('LEGAL');
    const blocked = raiseApproval({
      id: 'GOV-1', subject: { entity: 'Content', id: 'C1', title: 'x', brandId: 'B1', campaignId: '', ownerStakeholderId: 'LEGAL' }, version: { id: 'V1', label: 'V1' },
      assessment: assessment(), chain: chain({ reviewers: [{ label: 'Claims review', role: LEGAL_APPROVER_ROLE, stakeholderId: 'LEGAL' }] }),
      actor, openRows: [], stakeholders: [person('LEGAL', LEGAL_APPROVER_ROLE), person('CM', CAMPAIGN_MANAGER_ROLE)], at: at(0), stageOf: () => 'S',
    });
    expect(blocked).toEqual({ ok: false, reason: expect.stringMatching(/no reviewer left/) });
  });

  it('sends one reminder inside the window, and none before it or after the deadline', () => {
    const open = row({ dueAt: at(10), requestedAt: at(-38) });
    expect(remindersDue([open], [], [], Date.parse(at(-20)))).toEqual([]);
    const [reminder] = remindersDue([open], [], [], DEMO_NOW_MS);
    expect(reminder).toMatchObject({ recipientStakeholderId: 'LEGAL', notifKind: 'approval-due' });
    expect(remindersDue([open], [reminder], [], DEMO_NOW_MS)).toEqual([]);
    expect(remindersDue([open], [], [], Date.parse(at(11)))).toEqual([]);
    expect(remindersDue([row({ open: false, dueAt: at(10) })], [], [], DEMO_NOW_MS)).toEqual([]);
  });

  it('ACCEPTANCE: a reviewer who misses the deadline escalates to their manager, once', () => {
    const late = row({ dueAt: at(-1), requestedAt: at(-49) });
    expect(escalationsDue([row({ dueAt: at(1) })], [], [], PEOPLE, DEMO_NOW_MS)).toEqual([]);
    const [escalation] = escalationsDue([late], [], [], PEOPLE, DEMO_NOW_MS);
    expect(escalation).toMatchObject({ rowId: late.id, fromStakeholderId: 'LEGAL', toStakeholderId: 'EXEC', raisedAt: at(-1) });
    expect(escalationsDue([late], [escalation], [], PEOPLE, DEMO_NOW_MS)).toEqual([]);

    const [alert] = escalationAlertsDue([escalation], [late], [], (id) => id);
    expect(alert).toMatchObject({ recipientStakeholderId: 'EXEC', notifKind: 'sla-breach' });
    expect(escalationAlertsDue([escalation], [late], [alert], (id) => id)).toEqual([]);
  });

  it('shows an escalated M7.1 approval as escalated, though its record has no such status', () => {
    const pending = getExecutionSeed('default').approvals.find((a) => a.status === 'Pending') as ExecutionApproval;
    const graph = { ...getPackDB('default'), assets: [] };
    const input = { approvals: [], executionApprovals: [pending], items: [], pauses: [], graph, titleOf: (_e: string, id: string) => id, assess: () => null };
    expect(buildQueue({ ...input, escalations: [] })[0].status).toBe('In Review');
    expect(buildQueue({ ...input, escalations: [{ rowId: pending.id, toStakeholderId: 'EXEC' }] })[0]).toMatchObject({ status: 'Escalated', escalatedToStakeholderId: 'EXEC', open: true });
  });

  it('an M7.1 approval past its deadline escalates too', () => {
    const late = row({ id: 'EXA-1', source: 'Execution', stepKind: null, route: 'Full review', dueAt: at(-1) });
    expect(escalationsDue([late], [], [], PEOPLE, DEMO_NOW_MS)[0]).toMatchObject({ rowId: 'EXA-1', source: 'Execution' });
  });

  it('a wait on the requester stops the deadline, and hours on hold push it back', () => {
    const waiting = row({ dueAt: at(-1), paused: true });
    expect(escalationsDue([waiting], [], [pause({ to: '' })], PEOPLE, DEMO_NOW_MS)).toEqual([]);
    const resumed = row({ dueAt: at(-1), requestedAt: at(-40) });
    expect(effectiveDueMs(resumed, [pause()], DEMO_NOW_MS)).toBe(Date.parse(at(5)));
    expect(escalationsDue([resumed], [], [pause()], PEOPLE, DEMO_NOW_MS)).toEqual([]);
    expect(rowOverdue(resumed, [pause()], DEMO_NOW_MS)).toBe(false);
    expect(rowOverdue(resumed, [], DEMO_NOW_MS)).toBe(true);
  });

  it('a chain approves one version: an item changed part way cannot be approved through', () => {
    const item = raised();
    expect(staleVersionReason(item, { id: 'V1', label: 'V1' })).toBeNull();
    expect(staleVersionReason(item, null)).toBeNull();
    expect(staleVersionReason(item, { id: 'V2', label: 'V2' })).toMatch(/V1 went to review and V2 is now current/);
  });

  it('changes requested wait on the requester, and resubmitting reopens every reviewer', () => {
    const { item } = applied(raised(), 1, 'Changes Requested', at(2));
    const blocked = resubmitItem(item, null, { stakeholderId: 'LEGAL' }, at(4), () => 'S');
    expect(blocked).toEqual({ ok: false, reason: expect.stringMatching(/requester or the owner/) });
    const result = resubmitItem(item, { id: 'V2', label: 'V2' }, { stakeholderId: 'CM' }, at(4), () => 'S');
    if (result.ok === false) throw new Error(result.reason);
    const next = { ...item, ...result.patch };
    expect(next.state).toBe('In review');
    expect(next.round).toBe(2);
    expect(next.versionLabel).toBe('V2');
    expect(openIds(next)).toEqual(['LEGAL']);
    expect(result.rows.map((r) => r.id)).toEqual([step(next, 1).approvalId]);
    expect(step(next, 1).approvalId).not.toBe(step(item, 1).approvalId);
  });

  it('only the person a row waits on can put it on hold', () => {
    expect(pauseBlockReason(row(), 'LEGAL')).toBeNull();
    expect(pauseBlockReason(row(), 'CM')).toMatch(/Only the approver/);
    expect(pauseBlockReason(row({ open: false }), 'LEGAL')).toMatch(/closed/);
    expect(pauseBlockReason(row({ paused: true }), 'LEGAL')).toMatch(/already/);
  });
});

describe('FR-X3.04 Approval record', () => {
  it('a decision that sends work back must carry a comment', () => {
    expect(decisionCommentError('Approved', '')).toBeNull();
    expect(decisionCommentError('Rejected', '  ')).toMatch(/why/);
    expect(decisionCommentError('Changes Requested', '')).toMatch(/what needs to change/);
    expect(decisionCommentError('Rejected', 'No proof.')).toBeNull();
  });

  it('keeps a request note above the comment, and overwrites nothing', () => {
    expect(mergedComment('Proposed tone: warm', 'Agreed.')).toBe('Proposed tone: warm\n\nAgreed.');
    expect(mergedComment('Proposed tone: warm', '  ')).toBe('Proposed tone: warm');
    expect(mergedComment(undefined, 'Agreed.')).toBe('Agreed.');
  });

  it('records approver, date, comment and version', () => {
    const made = recordOfDecision({
      approval: { id: 'APR-1', subjectEntity: 'Content', subjectId: 'C1' }, decision: 'Approved', approverStakeholderId: 'LEGAL', decidedAt: at(0), comment: ' Fine. ',
      version: { id: 'V1', label: 'V1' }, title: 't', brandId: 'B1', campaignId: '',
    });
    expect(made).toMatchObject({ approverStakeholderId: 'LEGAL', decidedAt: at(0), comment: 'Fine.', versionId: 'V1', versionLabel: 'V1' });
  });

  it('reads the version of content and of an asset, and has none for a campaign', () => {
    expect(versionRefOf('Content', 'C1', sources('V2'))).toEqual({ id: 'V2', label: 'V2' });
    expect(versionRefOf('ContentVersion', 'V1', sources('V2'))).toEqual({ id: 'V2', label: 'V2' });
    expect(versionRefOf('Asset', 'A1', sources())).toEqual({ id: versionId('A1', 2), label: 'V2' });
    expect(versionRefOf('Campaign', 'X', sources())).toBeNull();
  });

  it('ACCEPTANCE: a changed asset after approval needs re-approval, raised once', () => {
    const approved = record();
    expect(recordStateOf(approved, [approved], sources('V1'))).toBe('Current');
    expect(recordStateOf(approved, [approved], sources('V2'))).toBe('Re-approval needed');

    const input = { records: [approved], sources: sources('V2'), stageOf: () => 'S', at: at(0) };
    const [due] = reapprovalsDue({ ...input, rows: [] });
    expect(due.row).toMatchObject({ subjectId: 'C1', subjectVersionId: 'V2', status: 'Requested', approverStakeholderId: 'LEGAL' });
    expect(due.row.comment).toMatch(/V1 was approved, and V2 is now current/);
    const asRow = { id: due.row.id, open: true, subjectEntity: due.row.subjectEntity, subjectId: due.row.subjectId };
    expect(reapprovalsDue({ ...input, rows: [asRow] })).toEqual([]);
    expect(reapprovalsDue({ ...input, rows: [{ ...asRow, open: false }] })).toEqual([]);
  });

  it('does not reopen a rejection, an unversioned approval, or one a later decision replaced', () => {
    const input = { sources: sources('V2'), rows: [], stageOf: () => 'S', at: at(0) };
    expect(reapprovalsDue({ ...input, records: [record({ decision: 'Rejected' })] })).toEqual([]);
    expect(reapprovalsDue({ ...input, records: [record({ versionId: '' })] })).toEqual([]);
    const older = record();
    const newer = record({ id: 'REC-2', approvalId: 'APR-2', versionId: 'V2', versionLabel: 'V2', decidedAt: at(-1) });
    expect(reapprovalsDue({ ...input, records: [older, newer] })).toEqual([]);
    expect(recordStateOf(older, [older, newer], sources('V2'))).toBe('Superseded');
  });

  it('holds every decision, from the log, from older rows and from /execution', () => {
    const graph = { contents: [], contentVersions: [], campaigns: [], briefs: [], communications: [], campaignActivities: [], assets: [{ id: 'A1', brandId: 'B1' }] };
    const old: Approval = {
      id: 'APR-OLD', subjectEntity: 'Asset', subjectId: 'A1', workflowStageId: 'S', approverStakeholderId: 'LEGAL', status: 'Rejected', slaDueAt: at(-30), decidedAt: at(-40),
      comment: 'No.', createdAt: at(-60), updatedAt: at(-40),
    };
    const exec = {
      id: 'EXA-1', assetId: 'A1', brandId: 'B1', campaignId: 'C', status: 'Approved', decidedAt: at(-20), decidedBy: 'BRAND', approverStakeholderId: 'LEGAL', comment: 'Yes.',
    } as ExecutionApproval;
    const versions = [{ id: 'A1-V1', assetId: 'A1', version: 1, changedOn: at(-100) }, { id: 'A1-V2', assetId: 'A1', version: 2, changedOn: at(-10) }];
    const all = decisionRecords({ logged: [record()], approvals: [old], executionApprovals: [exec], graph, versions: sources(), assetVersions: versions, titleOf: (_e, id) => id });
    expect(all.map((r) => r.approvalId)).toEqual(['EXA-1', 'APR-1', 'APR-OLD']);
    const fromExecution = all.find((r) => r.approvalId === 'EXA-1');
    expect(fromExecution).toMatchObject({ source: 'Execution', approverStakeholderId: 'BRAND', comment: 'Yes.', versionLabel: 'V1' });
    expect(all.find((r) => r.approvalId === 'APR-OLD')).toMatchObject({ comment: 'No.', brandId: 'B1', versionLabel: 'Not versioned' });
  });

  it('tells the owner why work came back', () => {
    const alert = returnedAlert({ id: 'APR-1', subjectEntity: 'Content', subjectId: 'C1' }, 'OWNER', 'Spring leaflet', ' Add the source. ', at(0));
    expect(alert).toMatchObject({ recipientStakeholderId: 'OWNER', message: 'Spring leaflet came back from approval: Add the source.' });
  });
});

describe('FR-X3.05 Escalation and metrics', () => {
  const cycle = { id: 'R1', brandId: 'B1', campaignId: '', route: 'Full review' as const, requestedAt: at(-100), decidedAt: at(0), pauseRefs: ['R1'] };

  it('ACCEPTANCE: cycle time excludes the time waiting for the requester', () => {
    expect(netCycleHours(cycle, [], DEMO_NOW_MS)).toBe(100);
    expect(netCycleHours(cycle, [pause({ ref: 'R1', from: at(-60), to: at(-20) })], DEMO_NOW_MS)).toBe(60);
  });

  it('takes overlapping waits off once, and only inside the request', () => {
    const waits = [pause({ ref: 'R1', from: at(-60), to: at(-30) }), pause({ id: 'P2', ref: 'R1', from: at(-40), to: at(-20) })];
    expect(netCycleHours(cycle, waits, DEMO_NOW_MS)).toBe(60);
    expect(netCycleHours(cycle, [pause({ ref: 'R1', from: at(-200), to: at(-90) })], DEMO_NOW_MS)).toBe(90);
    expect(netCycleHours(cycle, [pause({ ref: 'OTHER' })], DEMO_NOW_MS)).toBe(100);
  });

  it('an open wait runs to the decision, and never below zero', () => {
    expect(netCycleHours(cycle, [pause({ ref: 'R1', from: at(-50), to: '' })], DEMO_NOW_MS)).toBe(50);
    expect(pausedMs('R1', at(-10), at(-5), [pause({ ref: 'R1', from: at(-50), to: '' })], DEMO_NOW_MS)).toBe(5 * H);
  });

  it('reports cycle time, fast-track share and escalations by month', () => {
    const rows = [
      { ...cycle, id: 'A', pauseRefs: ['A'], requestedAt: '2026-06-01T00:00:00Z', decidedAt: '2026-06-03T00:00:00Z' },
      { ...cycle, id: 'B', pauseRefs: ['B'], route: 'Fast track' as const, requestedAt: '2026-06-10T00:00:00Z', decidedAt: '2026-06-10T12:00:00Z' },
      { ...cycle, id: 'C', pauseRefs: ['C'], requestedAt: '2026-07-01T00:00:00Z', decidedAt: '2026-07-02T00:00:00Z' },
    ];
    const waits = [pause({ ref: 'A', from: '2026-06-01T12:00:00Z', to: '2026-06-02T12:00:00Z' })];
    const [june, july] = monthlyMetrics(rows, [{ raisedAt: '2026-07-05T00:00:00Z' }], waits, DEMO_NOW_MS);
    expect(june).toMatchObject({ id: '2026-06', decided: 2, fastTrack: 1, fastTrackShare: 0.5, escalations: 0, grossHours: 30, netHours: 18 });
    expect(july).toMatchObject({ id: '2026-07', decided: 1, fastTrackShare: 0, escalations: 1 });
    expect(june.label).toBe('June 2026');
  });

  it('counts a governed item once, not once per reviewer, with waits against any of its rows', () => {
    const owned = applied(raised({ chain: chain({ mode: 'Parallel' }) }), 1, 'Approved', at(5)).item;
    const done = applied(owned, 2, 'Approved', at(20)).item;
    const stepRows = done.steps.map((s) => row({ id: s.approvalId, itemId: done.id, status: 'Approved', open: false, decidedAt: at(20) }));
    const rows = cycleRows(stepRows, [done]);
    expect(rows.map((r) => r.id)).toEqual([done.id]);
    const wait = pause({ ref: step(done, 1).approvalId, from: at(2), to: at(4) });
    expect(netCycleHours(rows[0], [wait], DEMO_NOW_MS)).toBe(18);
  });

  it('leaves withdrawn, expired and open rows out of the report', () => {
    const rows = [row({ status: 'Withdrawn', decidedAt: at(0) }), row({ status: 'Expired', decidedAt: at(0) }), row()];
    expect(cycleRows(rows, [])).toEqual([]);
  });
});

describe('one queue and its access rules', () => {
  const links = (over = {}) => ({ brandId: 'B2', approverStakeholderId: 'X', requesterStakeholderId: 'Y', escalatedToStakeholderId: '', ...over });

  it('SC-04: a user assigned to one brand does not see another brand\'s rows', () => {
    expect(rowVisibleTo(links(), actor)).toBe(false);
    expect(rowVisibleTo(links({ brandId: 'B1' }), actor)).toBe(true);
    expect(rowVisibleTo(links({ brandId: '' }), actor)).toBe(true);
    expect(rowVisibleTo(links({ approverStakeholderId: 'CM' }), actor)).toBe(true);
    expect(rowVisibleTo(links({ escalatedToStakeholderId: 'CM' }), actor)).toBe(true);
    expect(rowVisibleTo(links(), { ...actor, role: 'Executive' })).toBe(true);
  });

  it('filters by the scope switcher', () => {
    const src = { campaigns: [{ id: 'C1', businessUnitId: 'BU1', regionIds: ['R1'] }], assets: [{ id: 'A1', markets: ['R1'] }] };
    const inCampaign = { brandId: 'B1', campaignId: 'C1' };
    expect(rowInScope(inCampaign, {}, src)).toBe(true);
    expect(rowInScope(inCampaign, { brandId: 'B2' }, src)).toBe(false);
    expect(rowInScope(inCampaign, { businessUnitId: 'BU2' }, src)).toBe(false);
    expect(rowInScope(inCampaign, { regionId: 'R2' }, src)).toBe(false);
    expect(rowInScope(inCampaign, { brandId: 'B1', regionId: 'R1' }, src)).toBe(true);
    expect(rowInScope({ brandId: '', campaignId: '' }, { brandId: 'B2' }, src)).toBe(true);
    const asset = { brandId: 'B1', campaignId: '', subjectId: 'A1' };
    expect(rowInScope(asset, { regionId: 'R1' }, src)).toBe(true);
    expect(rowInScope(asset, { regionId: 'R2' }, src)).toBe(false);
  });

  it('a budget belongs to no brand, so it stays with the enterprise roles and its approver', () => {
    const budget = links({ brandId: '', subjectEntity: 'Budget' as const });
    expect(rowVisibleTo(budget, actor)).toBe(false);
    expect(rowVisibleTo(budget, { ...actor, role: 'CMO' })).toBe(true);
    expect(rowVisibleTo({ ...budget, approverStakeholderId: 'CM' }, actor)).toBe(true);
  });

  it('resolves a subject to its brand and campaign, by whatever route it has one', () => {
    const graph = {
      contents: [{ id: 'CN', brandId: 'B1', campaignId: 'C1' }], contentVersions: [{ id: 'V', contentId: 'CN' }], campaigns: [{ id: 'C1', brandId: 'B1' }],
      briefs: [{ id: 'BF', campaignId: 'C1' }], communications: [{ id: 'CM', campaignActivityId: 'ACT' }, { id: 'CM2', contentId: 'CN' }], campaignActivities: [{ id: 'ACT', campaignId: 'C1' }],
      assets: [{ id: 'A', brandId: 'B1' }],
    };
    expect(subjectLinks('ContentVersion', 'V', graph)).toEqual({ brandId: 'B1', campaignId: 'C1' });
    expect(subjectLinks('Brief', 'BF', graph)).toEqual({ brandId: 'B1', campaignId: 'C1' });
    expect(subjectLinks('Communication', 'CM', graph)).toEqual({ brandId: 'B1', campaignId: 'C1' });
    expect(subjectLinks('Communication', 'CM2', graph).brandId).toBe('B1');
    expect(subjectLinks('Asset', 'A', graph).brandId).toBe('B1');
    expect(subjectLinks('Budget', 'X', graph).brandId).toBe('');
  });

  it('flags an M7.1 approval routed lower than the rule check reads now', () => {
    const exec = { ...getExecutionSeed('default').approvals[0], tier: 'low', route: 'Fast track' } as ExecutionApproval;
    const graph = { ...getPackDB('default'), assets: [] };
    const queue = buildQueue({
      approvals: [], executionApprovals: [exec], items: [], pauses: [], escalations: [], graph, titleOf: (_e, id) => id, assess: () => assessment({ tier: 'high' }),
    });
    expect(queue[0]).toMatchObject({ tier: 'low', raisedTier: 'high' });
  });

  it('refuses a second approval on an item, and a submitter without the brand', () => {
    const subject = { entity: 'Content' as const, id: 'C1', brandId: 'B1' };
    const version = { id: 'V1', label: 'V1' };
    const open = { subjectEntity: 'Content' as const, subjectId: 'C1', open: true };
    expect(raiseBlockReason(subject, version, actor, [])).toBeNull();
    expect(raiseBlockReason(subject, version, actor, [open])).toMatch(/already open/);
    expect(raiseBlockReason(subject, version, actor, [{ ...open, open: false }])).toBeNull();
    expect(raiseBlockReason(subject, null, actor, [])).toMatch(/no version/);
    expect(raiseBlockReason({ ...subject, brandId: 'B2' }, version, actor, [])).toMatch(/do not hold/);
    expect(raiseBlockReason(subject, version, { ...actor, role: 'Executive' }, [])).toMatch(/Campaign Manager and the CMO submit/);
    /* XC-020: the Platform Admin raises nothing; the subject's owner does. */
    expect(raiseBlockReason(subject, version, { ...actor, role: 'Platform Admin' }, [])).toMatch(/Campaign Manager and the CMO submit/);
  });

  it('numbers new items after the highest', () => {
    expect(nextItemId([{ id: 'GOV-002' }, { id: 'GOV-010' }])).toBe('GOV-011');
    expect(nextItemId([])).toBe('GOV-001');
  });

  it('finds a stage on the subject\'s own workflow, for the role if it has one', () => {
    const workflows = [{ id: 'WF-1', appliesTo: 'Content' as const }];
    const stages = [
      { id: 'S1', workflowId: 'WF-1', order: 1, assigneeRole: 'Content Manager' as AppRole },
      { id: 'S2', workflowId: 'WF-1', order: 2, assigneeRole: BRAND_APPROVER_ROLE },
    ];
    expect(stageFor('WF-1', BRAND_APPROVER_ROLE, workflows, stages)).toBe('S2');
    expect(stageFor('WF-1', LEGAL_APPROVER_ROLE, workflows, stages)).toBe('S2');
    expect(stageFor(undefined, 'Content Manager', workflows, stages)).toBe('S1');
  });
});

describe('chains', () => {
  const edit = (over = {}) => ({ ...draftFromChain(chain()), ...over });

  it('accepts a valid draft', () => {
    expect(validateChainDraft(edit(), 'B1', PEOPLE)).toEqual({});
  });

  it('holds the reminder inside the deadline, and every field above zero', () => {
    expect(validateChainDraft(edit({ reminderHours: '48' }), 'B1', PEOPLE).reminderHours).toMatch(/before the deadline/);
    expect(validateChainDraft(edit({ deadlineHours: '0' }), 'B1', PEOPLE).deadlineHours).toBeTruthy();
    expect(validateChainDraft(edit({ sampleHours: 'x' }), 'B1', PEOPLE).sampleHours).toBeTruthy();
  });

  it('names only people who hold the brand, once each', () => {
    expect(validateChainDraft(edit({ reviewerIds: ['LEGAL', 'LEGAL'] }), 'B1', PEOPLE).reviewers).toMatch(/different reviewer/);
    const outsider = [...PEOPLE, person('OUT', LEGAL_APPROVER_ROLE, ['B2'])];
    expect(validateChainDraft(edit({ reviewerIds: ['OUT', 'BRAND'] }), 'B1', outsider).reviewers).toMatch(/hold this brand/);
    expect(validateChainDraft(edit({ samplerStakeholderId: 'OUT' }), 'B1', outsider).sampler).toBeTruthy();
  });

  it('falls back to the CMO where nobody holds the role on the brand', () => {
    const people = [person('CMO', 'CMO'), person('BM2', BRAND_APPROVER_ROLE, ['B2'])];
    expect(reviewerFor(BRAND_APPROVER_ROLE, 'B1', [], people)?.id).toBe('CMO');
    expect(reviewerFor(BRAND_APPROVER_ROLE, 'B2', [], people)?.id).toBe('BM2');
    expect(reviewerFor(BRAND_APPROVER_ROLE, 'B1', ['CMO'], people)).toBeUndefined();
  });
});

describe('mounted pages', () => {
  const db = getSeedDB();
  const gov = getApprovalGovSeed();
  const exec = getExecutionSeed();
  const assets = getChannelCreativeSeed().assets as DamAsset[];

  interface View {
    items: Collection<GovItem>;
    records: Collection<ApprovalRecord>;
    pauses: Collection<ApprovalPause>;
    escalations: Collection<EscalationRecord>;
    clock: Collection<GovClock>;
    approvals: Collection<Approval>;
    notifications: Collection<Notification>;
    contents: Collection<Content>;
    versions: Collection<ContentVersion>;
    assets: Collection<DamAsset>;
    assetVersions: Collection<AssetVersion>;
    exec: Collection<ExecutionApproval>;
    tasks: Collection<ExecutionTask>;
    decisions: ReturnType<typeof useApprovalDecisions>;
  }
  const view = {} as View;

  function Probe() {
    view.items = useCollection<GovItem>(APPROVAL_GOV_COLLECTIONS.items, gov.items);
    view.records = useCollection<ApprovalRecord>(APPROVAL_GOV_COLLECTIONS.records, gov.records);
    view.pauses = useCollection<ApprovalPause>(APPROVAL_GOV_COLLECTIONS.pauses, gov.pauses);
    view.escalations = useCollection<EscalationRecord>(APPROVAL_GOV_COLLECTIONS.escalations, gov.escalations);
    view.clock = useCollection<GovClock>(APPROVAL_GOV_COLLECTIONS.clock, gov.clock);
    view.approvals = useCollection<Approval>('approvals', db.approvals);
    view.notifications = useCollection<Notification>('notifications', db.notifications);
    view.contents = useCollection<Content>('contents', db.contents);
    view.versions = useCollection<ContentVersion>('contentVersions', db.contentVersions);
    view.assets = useCollection<DamAsset>('dam.assets', assets);
    view.assetVersions = useCollection<AssetVersion>(DAM_COLLECTIONS.versions, getDamSeed().versions);
    view.exec = useCollection<ExecutionApproval>(EXECUTION_COLLECTIONS.approvals, exec.approvals);
    view.tasks = useCollection<ExecutionTask>(EXECUTION_COLLECTIONS.tasks, exec.tasks);
    view.decisions = useApprovalDecisions();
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
      h(MemoryRouter, { initialEntries: [path] },
        h(RoleProvider, null,
          h(ScopeProvider, null,
            h(DataProvider, null,
              h(TooltipProvider, null,
                h(ScopeTo, {
                  scope,
                  children: h(Routes, null,
                    h(Route, { path: '/approval-governance', element: h(ApprovalGovernancePage) }),
                    h(Route, { path: '/approvals', element: h(ApprovalsInbox) }),
                    h(Route, { path: '/approvals/:id', element: h(ApprovalDetail) })),
                }),
                h(ApprovalGovWatcher),
                h(Probe)))))) as never,
    );
  };

  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  /* AGOV-001: the page no longer moves the clock; the Platform Admin does, from Administration. */
  const advance = (hours: number) =>
    act(() => view.clock.updateIn(CLOCK_ID, { offsetHours: (view.clock.records[0]?.offsetHours ?? 0) + hours }));
  const openTab = (name: RegExp) => fireEvent.mouseDown(screen.getByRole('tab', { name }));
  const itemNow = (id: string) => view.items.records.find((i) => i.id === id) as GovItem;
  const rowNow = (id: string) => view.approvals.records.find((a) => a.id === id) as Approval;
  const contentNow = (id: string) => view.contents.records.find((c) => c.id === id) as Content;
  const queueRows = () => screen.getAllByTestId('approvalgov-queue-row').map((r) => r.getAttribute('data-row-id'));
  const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  const sampling = gov.items.find((i) => i.state === 'Awaiting sample') as GovItem;
  const ownerStep = gov.items.find((i) => i.state === 'Awaiting owner') as GovItem;
  const parallel = gov.items.find((i) => i.mode === 'Parallel' && openIds(i).length === 2) as GovItem;
  const overdue = gov.items.find((i) => i.state === 'In review' && step(i, 1).state === 'Active' && Date.parse(step(i, 1).dueAt) < DEMO_NOW_MS) as GovItem;
  const midway = gov.items.find((i) => i.state === 'In review' && step(i, 1).state === 'Approved') as GovItem;
  const waiting = gov.items.find((i) => i.state === 'Waiting on requester') as GovItem;

  const roleOf = (id: string) => (db.stakeholders.find((s) => s.id === id) as Stakeholder).role;
  /** Each role signs in as the first person holding it, so only they can be signed in. */
  const signable = (id: string) => db.stakeholders.find((s) => s.role === roleOf(id))?.id === id;
  const pendingOnContent = db.approvals.find(
    (a) => ['Requested', 'In Review'].includes(a.status) && a.subjectEntity === 'Content' && signable(a.approverStakeholderId) &&
      db.contents.find((c) => c.id === a.subjectId)?.ownerStakeholderId !== a.approverStakeholderId,
  ) as Approval;
  const pendingExec = exec.approvals.find((a) => a.status === 'Pending' && a.route === 'Full review') as ExecutionApproval;

  beforeEach(() => {
    localStorage.clear();
    exportCsv.mockClear();
    /* recharts measures its container, which jsdom does not provide. */
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows the active scope, the labelled clock and the governed tiles', () => {
    mount('/approval-governance', 'CMO', { brandId: db.brands[0].id });
    expect(screen.getByText(new RegExp(`Scope: ${db.brands[0].name}`))).toBeInTheDocument();
    /* AGOV-001: the clock is shown, and nobody moves it from this page, not even the CMO. */
    const control = screen.getByTestId('gov-clock');
    expect(within(control).getByText(/Simulated clock, not moved/)).toBeInTheDocument();
    expect(within(control).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Simulate \d+ hours/ })).not.toBeInTheDocument();
    for (const name of ['Approval cycle time', 'Fast-track share', 'Escalations', 'Open approvals']) expect(screen.getByText(name)).toBeInTheDocument();
  });

  it('shows approvals raised on /execution beside the seed approvals, read live', () => {
    mount('/approval-governance');
    const rows = queueRows();
    expect(rows).toContain(pendingExec.id);
    expect(rows).toContain(pendingOnContent.id);
    act(() => view.exec.updateIn(pendingExec.id, { status: 'Approved', decidedAt: DEMO_NOW_ISO }));
    expect(queueRows()).not.toContain(pendingExec.id);
  });

  it('SC-04: a brand manager sees no row of a brand they do not hold', () => {
    mount('/approval-governance', BRAND_APPROVER_ROLE);
    const holder = db.stakeholders.find((s) => s.role === BRAND_APPROVER_ROLE) as Stakeholder;
    const foreign = gov.items.find((i) => isOpenItem(i) && !holder.brandIds.includes(i.brandId) && i.steps.every((s) => s.reviewerStakeholderId !== holder.id)) as GovItem;
    const ids = queueRows();
    expect(ids).not.toContain(foreign.steps.find((s) => s.state === 'Active')?.approvalId);
  });

  it('exports the queue it shows, within the scope', () => {
    mount('/approval-governance', 'CMO', { brandId: pendingExec.brandId });
    click(/Export CSV/);
    const [, rows] = exportCsv.mock.calls[0] as [string, Record<string, string>[]];
    const brand = db.brands.find((b) => b.id === pendingExec.brandId)?.name;
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(['Enterprise', brand]).toContain(r.Brand);
  });

  it('writes a real approval row for each open seeded step, so the inbox has them', () => {
    mount('/approval-governance');
    expect(rowNow(step(parallel, 1).approvalId)).toMatchObject({ status: 'Requested', approverStakeholderId: step(parallel, 1).reviewerStakeholderId });
    expect(rowNow(step(parallel, 2).approvalId)).toBeDefined();
  });

  it('FR-X3.02 ACCEPTANCE: an unsampled fast-track item returns to the queue when the window passes', () => {
    mount('/approval-governance?tab=fast-track');
    const sampleRow = step(sampling, 2).approvalId;
    expect(contentNow(sampling.subjectId).status).toBe('Approved');
    expect(rowNow(sampleRow).status).toBe('Requested');
    advance(24);

    const back = itemNow(sampling.id);
    expect(back.state).toBe('In review');
    expect(back.returnedToQueueAt).toBe(step(sampling, 2).dueAt);
    expect(rowNow(sampleRow).status).toBe('Expired');
    const opened = back.steps.find((s) => s.state === 'Active') as GovStep;
    expect(rowNow(opened.approvalId)).toMatchObject({ status: 'Requested', approverStakeholderId: sampling.samplerStakeholderId });
    expect(contentNow(sampling.subjectId).status).toBe('In Review');
    expect(screen.getAllByText('Returned to queue').length).toBeGreaterThan(0);
    expect(view.notifications.records.filter((n) => n.id === `NTF-GOV-SMP-${sampling.id}-R1`)).toHaveLength(1);

    advance(4);
    expect(view.notifications.records.filter((n) => n.id === `NTF-GOV-SMP-${sampling.id}-R1`)).toHaveLength(1);
    expect(view.approvals.records.filter((a) => a.id === opened.approvalId)).toHaveLength(1);
  });

  it('FR-X3.02: the owner approves their own low-risk variant, and only that', () => {
    const owner = roleOf(ownerStep.ownerStakeholderId);
    mount('/approvals', owner);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Approve: ${ownerStep.title}`) }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }));
    const item = itemNow(ownerStep.id);
    expect(item.state).toBe('Awaiting sample');
    expect(contentNow(ownerStep.subjectId).status).toBe('Approved');
    expect(rowNow(step(item, 2).approvalId)).toMatchObject({ status: 'Requested', approverStakeholderId: ownerStep.samplerStakeholderId });

    const ownSample = view.approvals.records.find((a) => a.id === step(item, 2).approvalId) as Approval;
    expect(view.decisions.ownsSubject(ownSample)).toBe(true);
  });

  it('FR-X3.03 ACCEPTANCE: a reviewer past the deadline escalates to their manager, once', () => {
    mount('/approval-governance');
    const rowId = step(overdue, 1).approvalId;
    const reviewer = step(overdue, 1).reviewerStakeholderId;
    const manager = managerOf(reviewer, db.stakeholders) as Stakeholder;
    expect(view.escalations.records.find((e) => e.rowId === rowId)).toMatchObject({ fromStakeholderId: reviewer, toStakeholderId: manager.id });
    expect(rowNow(rowId).status).toBe('Escalated');
    const alerts = () => view.notifications.records.filter((n) => n.id === `NTF-GOV-ESC-${rowId}`);
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0].recipientStakeholderId).toBe(manager.id);
    advance(4);
    expect(view.escalations.records.filter((e) => e.rowId === rowId)).toHaveLength(1);
    expect(alerts()).toHaveLength(1);
  });

  it('FR-X3.03: the reminder goes once, and the next deadline escalates when time is simulated', () => {
    mount('/approval-governance');
    const rowId = step(parallel, 1).approvalId;
    const reminders = () => view.notifications.records.filter((n) => n.id === `NTF-GOV-REM-${rowId}`);
    expect(reminders()).toHaveLength(1);
    expect(view.escalations.records.some((e) => e.rowId === rowId)).toBe(false);
    advance(24);
    expect(reminders()).toHaveLength(1);
    expect(view.escalations.records.some((e) => e.rowId === rowId)).toBe(true);
  });

  it('an M7.1 approval past its deadline escalates, and the manager can decide it from the inbox', () => {
    const late = exec.approvals.find((a) => a.status === 'Pending' && Date.parse(a.dueAt) < DEMO_NOW_MS) as ExecutionApproval;
    const manager = managerOf(late.approverStakeholderId, db.stakeholders) as Stakeholder;
    mount('/approvals', manager.role);
    expect(view.escalations.records.find((e) => e.rowId === late.id)).toMatchObject({ source: 'Execution', toStakeholderId: manager.id });
    const line = document.getElementById(`approval-${late.id}`) as HTMLElement;
    fireEvent.click(within(line).getByRole('button', { name: /^Reject/ }));
    type(/Comment/, 'Not without the corrected claim.');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reject' }));
    expect(view.exec.records.find((a) => a.id === late.id)).toMatchObject({ status: 'Rejected', decidedBy: manager.id, comment: 'Not without the corrected claim.' });
  });

  it('FR-X3.03: a sequence moves the subject only when the last reviewer approves', () => {
    const reviewer = roleOf(step(overdue, 1).reviewerStakeholderId);
    mount('/approvals', reviewer);
    const before = view.assets.records.find((a) => a.id === overdue.subjectId)?.status;
    const line = document.getElementById(`approval-${step(overdue, 1).approvalId}`) as HTMLElement;
    fireEvent.click(within(line).getByRole('button', { name: /^Approve/ }));
    /* APPR-001: this step is high risk or past its deadline, so the approval carries a comment. */
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText(/^Comment/), { target: { value: 'First review done.' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }));
    const item = itemNow(overdue.id);
    expect(item.state).toBe('In review');
    expect(step(item, 2).state).toBe('Active');
    expect(rowNow(step(item, 2).approvalId)).toMatchObject({ status: 'Requested', approverStakeholderId: step(item, 2).reviewerStakeholderId });
    expect(view.assets.records.find((a) => a.id === overdue.subjectId)?.status).toBe(before);
  });

  it('decide() refuses a step that is no longer open', () => {
    const rowId = step(parallel, 1).approvalId;
    mount('/approvals', roleOf(step(parallel, 1).reviewerStakeholderId));
    act(() => view.items.updateIn(parallel.id, { state: 'Rejected', steps: parallel.steps.map((s) => ({ ...s, state: 'Withdrawn' as const })) }));
    let saved = true;
    act(() => { saved = view.decisions.decide(rowNow(rowId), 'Approved', 'Approved'); });
    expect(saved).toBe(false);
    expect(rowNow(rowId).status).toBe('Requested');
  });

  it('decide() refuses to approve a step once the item has moved on from the version in review', () => {
    mount('/approvals', roleOf(step(midway, 2).reviewerStakeholderId));
    act(() => view.assets.updateIn(midway.subjectId, { version: 99 }));
    let saved = true;
    act(() => { saved = view.decisions.decide(rowNow(step(midway, 2).approvalId), 'Approved', 'Approved'); });
    expect(saved).toBe(false);
    expect(itemNow(midway.id).state).toBe('In review');
    expect(rowNow(step(midway, 2).approvalId).status).toBe('Requested');
  });

  it('a rejection on the last step sends the asset back to intake', () => {
    const reviewer = roleOf(step(midway, 2).reviewerStakeholderId);
    mount('/approvals', reviewer);
    const line = document.getElementById(`approval-${step(midway, 2).approvalId}`) as HTMLElement;
    fireEvent.click(within(line).getByRole('button', { name: /^Reject/ }));
    type(/Comment/, 'The claim has lapsed.');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reject' }));
    expect(itemNow(midway.id).state).toBe('Rejected');
    expect(view.assets.records.find((a) => a.id === midway.subjectId)?.status).toBe('Intake');
  });

  it('a requester resubmits, and the wait ends', () => {
    const requester = roleOf(waiting.requesterStakeholderId);
    mount('/approval-governance?tab=full-review', requester);
    fireEvent.click(screen.getByRole('button', { name: waiting.title }));
    click(/Resubmit to the reviewers/);
    expect(itemNow(waiting.id).state).toBe('In review');
    expect(view.pauses.records.find((p) => p.ref === waiting.id)?.to).not.toBe('');
    expect(rowNow(step(itemNow(waiting.id), 1).approvalId).status).toBe('Requested');
  });

  it('the old defect: the inbox refuses a rejection with no comment and keeps nothing half done', () => {
    mount('/approvals', roleOf(pendingOnContent.approverStakeholderId));
    const line = document.getElementById(`approval-${pendingOnContent.id}`) as HTMLElement;
    fireEvent.click(within(line).getByRole('button', { name: /^Reject/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/Say why this is rejected/);
    expect(rowNow(pendingOnContent.id).status).toBe(pendingOnContent.status);
    expect(view.records.records.some((r) => r.approvalId === pendingOnContent.id)).toBe(false);

    type(/Comment/, 'The headline claim has no source.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    const stored = rowNow(pendingOnContent.id);
    expect(stored.status).toBe('Rejected');
    expect(stored.comment).toContain('The headline claim has no source.');
    expect(stored.decidedAt).toBe(new Date(clockMs(gov.clock)).toISOString());
    const version = db.contents.find((c) => c.id === pendingOnContent.subjectId)?.currentVersionId;
    expect(view.records.records.find((r) => r.approvalId === pendingOnContent.id)).toMatchObject({
      approverStakeholderId: pendingOnContent.approverStakeholderId, comment: 'The headline claim has no source.', decision: 'Rejected', versionId: version,
    });
    expect(contentNow(pendingOnContent.subjectId).status).toBe('Rework');
    const owner = db.contents.find((c) => c.id === pendingOnContent.subjectId)?.ownerStakeholderId;
    expect(view.notifications.records.find((n) => n.id === `NTF-GOV-RET-${pendingOnContent.id}`)).toMatchObject({ recipientStakeholderId: owner });
  });

  it('the old defect: an approval can carry a comment too, and it is optional', () => {
    mount('/approvals', roleOf(pendingOnContent.approverStakeholderId));
    const line = document.getElementById(`approval-${pendingOnContent.id}`) as HTMLElement;
    fireEvent.click(within(line).getByRole('button', { name: /^Approve/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }));
    expect(rowNow(pendingOnContent.id).status).toBe('Approved');
    expect(view.records.records.find((r) => r.approvalId === pendingOnContent.id)?.comment).toBe('');
  });

  it('the old defect: the record page has the comment input, and requires it to send work back', () => {
    mount(`/approvals/${pendingOnContent.id}`, roleOf(pendingOnContent.approverStakeholderId));
    click(/^Request changes/);
    expect(screen.getByRole('alert')).toHaveTextContent(/Say what needs to change/);
    expect(rowNow(pendingOnContent.id).status).toBe(pendingOnContent.status);

    type(/^Comment/, 'Tighten the second paragraph.');
    expect(screen.getByLabelText(/^Comment/)).toHaveValue('Tighten the second paragraph.');
    click(/^Request changes/);
    const stored = rowNow(pendingOnContent.id);
    expect(stored.status).toBe('Changes Requested');
    expect(stored.comment).toContain('Tighten the second paragraph.');
    expect(view.records.records.find((r) => r.approvalId === pendingOnContent.id)?.comment).toBe('Tighten the second paragraph.');
  });

  it('a link to a governed step opens once its row is written', () => {
    mount(`/approvals/${step(parallel, 1).approvalId}`, 'CMO');
    expect(screen.getByRole('heading', { name: parallel.title })).toBeInTheDocument();
  });

  it('decide() itself refuses a missing comment, so no surface can skip it', () => {
    mount('/approvals', roleOf(pendingOnContent.approverStakeholderId));
    let saved = true;
    act(() => { saved = view.decisions.decide(rowNow(pendingOnContent.id), 'Rejected', 'Rejected'); });
    expect(saved).toBe(false);
    expect(rowNow(pendingOnContent.id).status).toBe(pendingOnContent.status);
  });

  it('shows an M7.1 approval in the approver\'s inbox, and decides it through its own rule', () => {
    const role = pendingExec.approverRole;
    mount('/approvals', role);
    const line = document.getElementById(`approval-${pendingExec.id}`) as HTMLElement;
    expect(line).toBeInTheDocument();
    fireEvent.click(within(line).getByRole('button', { name: /^Reject/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reject' }));
    expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent(/Say why/);
    type(/Comment/, 'Send it back.');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reject' }));
    expect(view.exec.records.find((a) => a.id === pendingExec.id)).toMatchObject({ status: 'Rejected', comment: 'Send it back.' });
    expect(view.tasks.records.find((t) => t.id === pendingExec.taskId)?.returned?.comment).toBe('Send it back.');
  });

  it('FR-X3.01 through the page: an M7.1 asset routed low cannot be approved while it carries a claim', () => {
    const routedLow = exec.approvals.find((a) => a.status === 'Pending' && a.tier === 'low') as ExecutionApproval;
    mount('/approvals', routedLow.approverRole);
    const line = document.getElementById(`approval-${routedLow.id}`) as HTMLElement;
    expect(within(line).getByText(/The rule check now reads/)).toBeInTheDocument();
    fireEvent.click(within(line).getByRole('button', { name: /^Approve/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }));
    expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent(/higher than it was routed/);
    expect(view.exec.records.find((a) => a.id === routedLow.id)?.status).toBe('Pending');
  });

  it('new content can raise an approval: the row is real, and the content goes In Review', () => {
    const manager = db.stakeholders.find((s) => s.role === CAMPAIGN_MANAGER_ROLE) as Stakeholder;
    const fresh = db.contents.find(
      (c) => c.status === 'Draft' && c.currentVersionId && manager.brandIds.includes(c.brandId) && !gov.items.some((i) => i.subjectId === c.id) &&
        !db.approvals.some((a) => a.subjectId === c.id),
    ) as Content;
    mount(`/approval-governance?raise=${fresh.id}`, CAMPAIGN_MANAGER_ROLE);
    expect(screen.getByTestId('raise-assessment')).toBeInTheDocument();
    click('Raise approval');

    const item = view.items.records.find((i) => i.subjectId === fresh.id) as GovItem;
    expect(item).toBeDefined();
    const opened = item.steps.find((s) => s.state === 'Active') as GovStep;
    expect(rowNow(opened.approvalId)).toMatchObject({ subjectEntity: 'Content', subjectId: fresh.id, status: 'Requested', subjectVersionId: fresh.currentVersionId });
    expect(contentNow(fresh.id).status).toBe('In Review');
    expect(view.versions.records.find((v) => v.id === fresh.currentVersionId)?.approvalId).toBe(opened.approvalId);
    expect(queueRows()).toContain(opened.approvalId);
  });

  it('a monitor does not submit, and an open item cannot be raised twice', () => {
    mount(`/approval-governance?raise=${ownerStep.subjectId}`, PMO_ROLE);
    expect(screen.queryByRole('button', { name: /Raise an approval/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Raise approval')).not.toBeInTheDocument();
    cleanup();
    localStorage.clear();
    mount(`/approval-governance?raise=${ownerStep.subjectId}`, CAMPAIGN_MANAGER_ROLE);
    expect(screen.getByRole('alert')).toHaveTextContent(/already open/);
    click('Raise approval');
    expect(view.items.records.filter((i) => i.subjectId === ownerStep.subjectId && isOpenItem(i))).toHaveLength(1);
  });

  it('FR-X3.04 ACCEPTANCE: the seeded changed asset is back in review, and no longer counts as approved', () => {
    mount('/approval-governance?tab=records');
    const reopened = view.approvals.records.find((a) => a.id.startsWith('APR-RE-')) as Approval;
    expect(reopened).toMatchObject({ subjectEntity: 'Asset', status: 'Requested' });
    expect(view.assets.records.find((a) => a.id === reopened.subjectId)?.status).toBe('Intake');
    expect(screen.getAllByText('Re-approval needed').length).toBeGreaterThan(0);
    advance(4);
    expect(view.approvals.records.filter((a) => a.id.startsWith('APR-RE-'))).toHaveLength(1);
  });

  it('FR-X3.04 ACCEPTANCE: content changed after approval goes back for re-approval', () => {
    mount('/approvals', roleOf(pendingOnContent.approverStakeholderId));
    const line = document.getElementById(`approval-${pendingOnContent.id}`) as HTMLElement;
    fireEvent.click(within(line).getByRole('button', { name: /^Approve/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }));
    expect(contentNow(pendingOnContent.subjectId).status).toBe('Approved');
    const covered = view.records.records.find((r) => r.approvalId === pendingOnContent.id) as ApprovalRecord;

    const newVersion = 'VER-NEW';
    act(() => {
      view.versions.createIn({ id: newVersion, contentId: pendingOnContent.subjectId, versionNumber: 'V9', locale: 'en-US', body: 'Changed copy.', aiGenerated: false, createdAt: DEMO_NOW_ISO, updatedAt: DEMO_NOW_ISO });
      view.contents.updateIn(pendingOnContent.subjectId, { currentVersionId: newVersion });
    });

    expect(contentNow(pendingOnContent.subjectId).status).toBe('In Review');
    const reopened = rowNow(`APR-RE-${newVersion}`);
    expect(reopened).toMatchObject({ status: 'Requested', approverStakeholderId: covered.approverStakeholderId, subjectVersionId: newVersion });
    expect(reopened.comment).toContain(`${covered.versionLabel} was approved`);
  });

  it('FR-X3.05: the monthly report opens, with cycle time shown with and without the wait', () => {
    mount('/approval-governance?tab=metrics');
    expect(screen.getByTestId('cycle-chart')).toBeInTheDocument();
    expect(screen.getAllByTestId('approvalgov-monthly-row').length).toBeGreaterThanOrEqual(3);
    expect(screen.getByText('With the requester\'s wait')).toBeInTheDocument();
  });

  it('a wait put on from the queue stops the row, and resuming writes the end', () => {
    const role = roleOf(pendingOnContent.approverStakeholderId);
    mount('/approval-governance', role);
    const line = screen.getAllByTestId('approvalgov-queue-row').find((r) => r.getAttribute('data-row-id') === pendingOnContent.id) as HTMLElement;
    fireEvent.click(within(line).getByRole('button', { name: /Wait on requester/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Wait on requester/ }));
    expect(screen.getAllByText(/Say what the requester needs/).length).toBeGreaterThan(0);
    type(/What the requester needs/, 'Which market is this for?');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Wait on requester/ }));
    expect(view.pauses.records.find((p) => p.ref === pendingOnContent.id)).toMatchObject({ to: '', reason: 'Which market is this for?' });

    const paused = screen.getAllByTestId('approvalgov-queue-row').find((r) => r.getAttribute('data-row-id') === pendingOnContent.id) as HTMLElement;
    fireEvent.click(within(paused).getByRole('button', { name: /Resume/ }));
    expect(view.pauses.records.find((p) => p.ref === pendingOnContent.id)?.to).not.toBe('');
  });

  it('a chain edit is held to its rules, and the saved chain names who was chosen', async () => {
    mount('/approval-governance?tab=chains');
    const chainRow = gov.chains[0];
    const brand = db.brands.find((b) => b.id === chainRow.brandId)?.name as string;
    click(new RegExp(`Edit ${chainRow.category} chain for ${brand}`));
    type('Reminder, hours before', '99');
    click('Save chain');
    expect(screen.getByRole('alert')).toHaveTextContent(/before the deadline/);
    type('Reminder, hours before', '12');
    click('Save chain');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    /* AGOV-004 (updated): Save chain proposes the change. A CMO's own timing change waits on the
       CMO's manager, and the row says so in place of Edit. */
    const pending = screen.getByTestId('chain-change-pending');
    expect(pending).toHaveTextContent(/^Change awaiting approval by /);
    expect(pending).toHaveTextContent('reminder 24 h before → 12 h before');
    expect(screen.queryByRole('button', { name: new RegExp(`Edit ${chainRow.category} chain for ${brand}`) })).not.toBeInTheDocument();
  });
});
