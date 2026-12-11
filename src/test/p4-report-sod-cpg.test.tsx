/**
 * Testing report (7 Dec 2026), priority 3: separation of duties and the gates. Each test
 * signs in as the named Meridian identity of the report's "How to reproduce", does the
 * action through the page's own environment (the hooks the pages use, mounted in the
 * app's providers) or the page itself, and asserts the corrected behaviour.
 */

import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { useAgenciesEnv } from '@/components/agencies/useAgenciesEnv';
import { useAttributionEnv } from '@/components/attribution/useAttributionEnv';
import { useDamEnv } from '@/components/dam/useDamEnv';
import { CampaignLateWatcher } from '@/components/execution/CampaignLateWatcher';
import { useExperiments } from '@/components/experiments/useExperiments';
import { useLearning } from '@/components/learning/useLearning';
import { usePlanFlow } from '@/components/planning/usePlanFlow';
import { useProgramsEnv } from '@/components/programs/useProgramsEnv';
import { useScorecard } from '@/components/scorecard/useScorecard';
import { routablePeople, seededHeldScope } from '@/data/enterprise/access';
import { ATTRIBUTION_COLLECTIONS } from '@/data/enterprise/attribution';
import { CURRENT_MIX_PERIOD } from '@/data/enterprise/channels';
import { signedInPersonIn } from '@/data/enterprise/accessUsers';
import { AGENCY_COLLECTIONS, feeAwaitsApproval, type AgencyFee, type AgencyRecord } from '@/data/enterprise/agencies';
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import {
  BRIEF_COLLECTIONS, LEAD_REVIEW_FIRST, NO_TEST_TO_CLOSE, closeBlockers, getCreativeSeed, moveToConceptBlockers,
} from '@/data/enterprise/creative';
import { DAM_COLLECTIONS, FULL_REVIEWER_ROLE, decideAssetReview, reviewDecisionBlock, type AssetReview, type DamAsset } from '@/data/enterprise/dam';
import { PHOTO_TASK_NEEDS_PHOTO, getExecutionSeed, isPhotoTask, moveBlockReason } from '@/data/enterprise/execution';
import { GOVERNANCE_COLLECTION, testApprovalBlock } from '@/data/enterprise/experiments';
import {
  FINANCE_COLLECTIONS, approveLine, decideMoveGate, getFinanceSeed, lineBudget, pendingMoveRuleBlock, ruleToggleProblem,
  type BudgetLine, type BudgetMove, type ReallocationRule, type SpendSources,
} from '@/data/enterprise/finance';
import { LOOP_COLLECTIONS, getLoopSeed, type Program } from '@/data/enterprise/loop';
import { OWN_DECISION_REFUSAL } from '@/data/enterprise/orgApproval';
import { changeApproverFor, getPlanningSeed } from '@/data/enterprise/planning';
import { decideGate, getProgramsSeed, validateDecisionDraft, type PoolAllocation } from '@/data/enterprise/programs';
import { SCORECARD_COLLECTIONS, currentKpis, emptyKpiDraft } from '@/data/enterprise/scorecard';
import { GATE_COLLECTION, decideStageGate, launchGateBlock, promotionGateBlock, type GateDecision } from '@/data/enterprise/stageGates';
import { getPackDB } from '@/data/seed';
import type { AppRole, Idea } from '@/data/types';
import { auditActorName } from '@/lib/auditTrail';
import { activeDemoPackId } from '@/lib/demoPack';
import { RoleProvider } from '@/lib/rbac';
import { ScopeProvider } from '@/lib/ScopeProvider';
import { runAsSystem, useAuditRecords, useCollection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';
import { transitionBlockReason } from '@/lib/campaignRules';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';
import FinancePage from '@/pages/FinancePage';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 120_000 });

const db = getPackDB('cpg');
const people = routablePeople('cpg');
const idOf = (name: string): string => {
  const found = people.find((p) => p.name === name);
  if (!found) throw new Error(`No ${name} in Meridian`);
  return found.id;
};
const CMO = idOf('Chief Marketing Officer, Meridian');
const CEO = idOf('Chief Executive, Meridian Consumer Group');
const CAMPAIGN_MANAGER = idOf('Campaign Manager, Meridian Marketing');
const CLAIMS_COUNSEL = idOf('Claims Counsel, Enterprise Legal');
const CREATIVE_LEAD = idOf('Creative Lead, Enterprise Marketing');
const VP_BRAND = idOf('VP of Brand, Meridian');
const HEAD_OF_BRAND = idOf('Head of Brand, Meridian');
const BM_HOME_CARE = idOf('Brand Manager, Home Care');
const BM_BPC = idOf('Brand Manager, Beauty & Personal Care');
const ACCOUNT_DIRECTOR = idOf('Account Director, Saltmarsh Creative');
const RRM_INDIA = idOf('Regional Retail Manager, India');
const STORE_MANAGER = idOf('Store Manager, Bazaar Square account');
const PMA = idOf('Product Marketing Associate, Beauty & Personal Care');
const roleOf = (id: string): AppRole => people.find((p) => p.id === id)?.role as AppRole;

/** Signs in as one named person: the role and the person, as /login stores them. */
function signIn(personId: string): void {
  localStorage.setItem('marcomm-role', roleOf(personId));
  localStorage.setItem('marcomm-user', personId);
}

function Providers({ children }: { children: ReactNode }) {
  return (
    <MemoryRouter>
      <RoleProvider>
        <ScopeProvider>
          <DataProvider>
            <TooltipProvider>{children}</TooltipProvider>
          </DataProvider>
        </ScopeProvider>
      </RoleProvider>
    </MemoryRouter>
  );
}

/** The page's own environment, mounted as this person. */
function asPerson<T>(personId: string, hook: () => T) {
  signIn(personId);
  return renderHook(hook, { wrapper: Providers });
}

const storeKey = () => `marcomm-store:${activeDemoPackId()}`;
const auditTrail = (): { actorStakeholderId: string; entityId: string; action: string }[] =>
  JSON.parse(localStorage.getItem(storeKey()) ?? '{}').audit ?? [];

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/* ------------------------------------------------------------------ */

describe('R06: a claim conflict needs the Claims Counsel beside the two signers, on /assets as on /dam', () => {
  const creative = getChannelCreativeSeed('cpg');
  const asset = creative.assets.find((a) => a.claimIds.length > 0) as DamAsset;
  const review: AssetReview = {
    id: 'REV-901', assetId: asset.id, version: asset.version, route: 'Full review', reason: 'Fast track blocked by 1 conflict.',
    conflicts: [{ ruleId: 'RUL-X', kind: 'claim', message: 'The claim is outside its approved market.' } as unknown as AssetReview['conflicts'][number]],
    state: 'In review', submittedOn: '2026-12-01T09:00:00Z', submittedByStakeholderId: ACCOUNT_DIRECTOR, decidedOn: '', decidedByStakeholderId: '', note: '',
  };

  it('R06: Creative Lead then VP of Brand sign: still in review, waiting on the Claims Counsel; then it is released', () => {
    const note = 'Approved over the conflict after checking the market list.';
    const first = decideAssetReview(review, asset, 'Approved', { id: CREATIVE_LEAD, role: 'Creative Lead' as AppRole }, note);
    expect(first).toMatchObject({ ok: true, released: false });
    const afterLead = { ...review, ...(first.ok ? first.patch : {}) };
    const second = decideAssetReview(afterLead, asset, 'Approved', { id: VP_BRAND, role: 'VP of Brand' as AppRole }, note);
    expect(second).toMatchObject({ ok: true, released: false, waitingOn: [FULL_REVIEWER_ROLE] });
    const afterVp = { ...afterLead, ...(second.ok ? second.patch : {}) };
    const legal = decideAssetReview(afterVp, asset, 'Approved', { id: CLAIMS_COUNSEL, role: FULL_REVIEWER_ROLE }, note);
    expect(legal).toMatchObject({ ok: true, released: true });
  });

  it('R06: the uploader (the outside agency) never decides its own asset, even when routed to it', () => {
    const own = reviewDecisionBlock(
      { submittedByStakeholderId: CAMPAIGN_MANAGER, approverStakeholderId: ACCOUNT_DIRECTOR },
      { claimIds: [], uploadedByStakeholderId: ACCOUNT_DIRECTOR },
      { id: ACCOUNT_DIRECTOR, role: 'Agency User' },
    );
    expect(own).toBe(OWN_DECISION_REFUSAL);
  });

  it('R06: through the shared asset route (the one /assets and /dam both call), two signers leave it in review', () => {
    storeRows(CREATIVE_COLLECTIONS.assets, creative.assets.map((a) => (a.id === asset.id ? { ...a, status: 'Intake' } : a)));
    storeRows(DAM_COLLECTIONS.reviews, [{ ...review, signOffs: [{ role: 'Creative Lead', stakeholderId: CREATIVE_LEAD, on: '2026-12-01' }] }]);
    const { result } = asPerson(VP_BRAND, () => useDamEnv());
    let outcome: ReturnType<typeof result.current.decide> | undefined;
    act(() => {
      outcome = result.current.decide(result.current.reviews.records.find((r) => r.id === 'REV-901') as AssetReview, 'Approved', 'Approved over the conflict after a market check.');
    });
    expect(outcome).toMatchObject({ ok: true, released: false, waitingOn: [FULL_REVIEWER_ROLE] });
    expect(storedRows<DamAsset>(CREATIVE_COLLECTIONS.assets).find((a) => a.id === asset.id)?.status).not.toBe('Approved');
  });
});

/* ------------------------------------------------------------------ */

describe('R10: the trail names the person who acted, and automatic changes as System', () => {
  it('R10: Brand Manager, Home Care acts as herself, never as the Head of Brand', () => {
    expect(signedInPersonIn(people, 'Brand Manager', BM_HOME_CARE)?.id).toBe(BM_HOME_CARE);
    expect(signedInPersonIn(people, 'Brand Manager', BM_HOME_CARE)?.id).not.toBe(HEAD_OF_BRAND);
    const { result } = asPerson(BM_HOME_CARE, () => usePlanFlow());
    expect(result.current.actorId).toBe(BM_HOME_CARE);
    expect(result.current.actorId).not.toBe(HEAD_OF_BRAND);
  });

  it('R10: a change she saves is filed under her own record; a watcher\'s change is filed as System', () => {
    const { result } = asPerson(BM_HOME_CARE, () => ({ notes: useCollection<{ id: string; text: string }>('r10.notes', []), audit: useAuditRecords() }));
    act(() => { result.current.notes.createIn({ id: 'N-1', text: 'mine' }); });
    act(() => { runAsSystem(() => result.current.notes.createIn({ id: 'N-2', text: 'rule' })); });
    act(() => { runAsSystem(() => result.current.notes.createIn({ id: 'N-3', text: 'set off by her' }), BM_HOME_CARE); });
    const actors = Object.fromEntries(result.current.audit.map((r) => [r.entityId, r.actorStakeholderId]));
    expect(actors['N-1']).toBe(BM_HOME_CARE);
    expect(actors['N-2']).toBe('system');
    const nameOf = (id: string) => people.find((p) => p.id === id)?.name;
    expect(auditActorName(actors['N-2'], nameOf)).toBe('System');
    expect(auditActorName(actors['N-3'], nameOf)).toBe('System (triggered by Brand Manager, Home Care)');
  });

  it('R10: the late-campaign watcher, mounted while the CMO reads a page, writes as System, not as the CMO', () => {
    signIn(CMO);
    render(<Providers><CampaignLateWatcher /></Providers>);
    const written = auditTrail();
    expect(written.length).toBeGreaterThan(0);
    expect(written.every((r) => r.actorStakeholderId === 'system')).toBe(true);
  });
});

/* ------------------------------------------------------------------ */

describe('R20: the Chief Executive does not decide both gates, and a rule turned off is re-read', () => {
  const programs = getProgramsSeed('cpg');
  const finance = getFinanceSeed('cpg');
  const noSources: SpendSources = {
    planLines: [], commitments: [], extract: [], mediaLines: [], dailyFacts: [], invoices: [], reserveSpends: [], tolerancePct: 0, currencyOf: () => 'USD',
  };

  it('R20: CEO approves MOV-005 on the Enterprise gate, then is refused the CFO gate', () => {
    const mov5 = programs.pool.find((p) => p.id === 'MOV-005') as PoolAllocation;
    const twoGates: PoolAllocation = { ...mov5, approvals: [{ gate: 'Enterprise', status: 'Pending' }, { gate: 'CFO', status: 'Pending' }] };
    const ctx = { role: 'Executive' as AppRole, actorId: CEO, note: '', programs: getLoopSeed('cpg').programs, decisions: getLoopSeed('cpg').decisions };
    const first = decideGate(twoGates, 'Enterprise', 'Approved', ctx);
    expect(first.ok).toBe(true);
    const after = { ...twoGates, ...(first.ok ? first.patch : {}) } as PoolAllocation;
    const second = decideGate(after, 'CFO', 'Approved', ctx);
    expect(second).toMatchObject({ ok: false, error: expect.stringMatching(/another person must decide the CFO gate/) });

    const move = finance.moves.find((m) => m.status === 'In approval') as BudgetMove;
    const both: BudgetMove = { ...move, approvals: [{ gate: 'Enterprise', status: 'Approved', decidedByStakeholderId: CEO } as BudgetMove['approvals'][number], { gate: 'CFO', status: 'Pending' }] };
    expect(decideMoveGate(both, 'CFO', 'Approved', { role: 'Executive', actorId: CEO, note: '', lines: finance.lines, moves: finance.moves, sources: noSources }))
      .toMatchObject({ ok: false, error: expect.stringMatching(/another person/) });
  });

  it('R20: a pending move under a rule that was turned off is not applied; turning a rule off needs a reason', () => {
    const move = finance.moves.find((m) => m.status === 'In approval') as BudgetMove;
    const rule = finance.rules.find((r) => r.id === move.ruleId) as ReallocationRule;
    expect(ruleToggleProblem(rule, '')).toMatch(/Give a reason/);
    const off = { ...rule, active: false, offReason: 'Freeze for the quarter close.' };
    expect(pendingMoveRuleBlock(move, [off])).toMatch(/was turned off/);
    const result = decideMoveGate(move, 'CFO', 'Approved', {
      role: 'Executive', actorId: CEO, note: '', lines: finance.lines, moves: finance.moves, sources: noSources, rules: [off],
    });
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/was turned off/) });
  });

  it('R20: on /finance the CFO turns a rule off only with a reason, and the change is in the trail with who did it', () => {
    signIn(CEO);
    mountPage(FinancePage, '/finance?tab=reallocation', 'Executive');
    const rule = finance.rules.find((r) => r.active) as ReallocationRule;
    fireEvent.click(screen.getByRole('button', { name: `Turn off ${rule.name}` }));
    const dialog = screen.getByTestId('decision-confirm');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Turn off' }));
    expect(storedRows<ReallocationRule>(FINANCE_COLLECTIONS.rules).find((r) => r.id === rule.id)?.active ?? true).toBe(true);
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Freeze for the quarter close.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Turn off' }));
    const saved = storedRows<ReallocationRule>(FINANCE_COLLECTIONS.rules).find((r) => r.id === rule.id);
    expect(saved).toMatchObject({ active: false, offReason: 'Freeze for the quarter close.', changedByStakeholderId: CEO });
    expect(auditTrail().some((r) => r.entityId === rule.id && r.actorStakeholderId === CEO)).toBe(true);
  });
});

/* ------------------------------------------------------------------ */

describe('R24: a budget owner approves another person\'s line only up to the limit', () => {
  it('R24: the Campaign Manager is refused a line of about 92,593 raised by someone else; the CFO approves it', () => {
    const finance = getFinanceSeed('cpg');
    const limit = getProgramsSeed('cpg').approvalLimit;
    const base = finance.lines.find((l) => l.status === 'Approved') as BudgetLine;
    const line: BudgetLine = { ...base, id: 'BGL-924', status: 'Draft', amount: Math.max(92_593, limit + 1000), raisedByStakeholderId: CMO, release: undefined };
    expect(lineBudget(line, []).current).toBeGreaterThan(limit);
    const ctx = { actorBrandIds: db.brands.map((b) => b.id), position: { headroom: 1e12 }, moves: [] as BudgetMove[], limit };
    expect(approveLine(line, { ...ctx, role: 'Campaign Manager', actorId: CAMPAIGN_MANAGER }))
      .toMatchObject({ ok: false, error: expect.stringMatching(/approval limit, so the CFO approves it/) });
    expect(approveLine(line, { ...ctx, role: 'Executive', actorId: CEO }).ok).toBe(true);
    expect(approveLine({ ...line, amount: Math.floor(limit / 2) }, { ...ctx, role: 'Campaign Manager', actorId: CAMPAIGN_MANAGER }).ok).toBe(true);
  });
});

/* ------------------------------------------------------------------ */

describe('R29: the rules set the change approver, in brand and market', () => {
  const plan = getPlanningSeed('cpg').planLines;
  const brazil = plan.find((l) => l.regionIds.includes('REG-BR')) as (typeof plan)[number];

  it('R29: the Campaign Manager\'s change on a locked Brazil line never goes to the India Regional Retail Manager', () => {
    expect(seededHeldScope(RRM_INDIA).regionIds).not.toBeNull();
    const approver = changeApproverFor(brazil, CAMPAIGN_MANAGER, people, (p) => seededHeldScope(p.id).regionIds);
    expect(approver).toBeDefined();
    expect(approver?.id).not.toBe(RRM_INDIA);
    expect(approver?.id).not.toBe(CAMPAIGN_MANAGER);
    expect(approver?.brandIds).toContain(brazil.brandId);
  });

  it('R29, R10: Brand Manager, Home Care cannot be her own approver; the rules pick someone else', () => {
    const sparkle = plan.find((l) => l.brandId === 'BRD-001' && l.locked) as (typeof plan)[number];
    const approver = changeApproverFor(sparkle, BM_HOME_CARE, people, (p) => seededHeldScope(p.id).regionIds);
    expect(approver?.id).not.toBe(BM_HOME_CARE);
  });
});

/* ------------------------------------------------------------------ */

describe('R30: agency fees and rate changes need someone else; confirm and release are two people', () => {
  it('R30: a 999,999,999 fee the Campaign Manager adds waits on approval; they cannot approve, confirm or release it', () => {
    const added = asPerson(CAMPAIGN_MANAGER, () => useAgenciesEnv());
    const record = added.result.current.records.records.find((r) => r.id === 'AGY-002') as AgencyRecord;
    const draft = { label: 'Outcome bonus', brandId: record.scope[0].brandId, kpiId: '', periodId: '', target: '1', amount: '999999999' };
    const kpi = added.result.current.edb.kpiDefinitions[0];
    act(() => { added.result.current.createFee(record.id, { ...draft, kpiId: kpi.id, periodId: 'P1' }); });
    const fee = storedRows<AgencyFee>(AGENCY_COLLECTIONS.fees).find((f) => f.label === 'Outcome bonus') as AgencyFee;
    expect(fee.addedByStakeholderId).toBe(CAMPAIGN_MANAGER);
    expect(feeAwaitsApproval(fee)).toBe(true);
    let own: ReturnType<typeof added.result.current.decideFeeApproval> | undefined;
    act(() => { own = added.result.current.decideFeeApproval(fee, 'Approved', ''); });
    expect(own).toMatchObject({ ok: false });
    const row = { fee, cell: { value: 2, confidence: 'Measured' as const }, direction: 'up' as const, currency: 'USD' };
    let confirm: ReturnType<typeof added.result.current.confirmFee> | undefined;
    act(() => { confirm = added.result.current.confirmFee(row as never); });
    expect(confirm).toMatchObject({ ok: false, reason: expect.stringMatching(/waits on approval/) });
    added.unmount();

    const cmo = asPerson(CMO, () => useAgenciesEnv());
    let approved: ReturnType<typeof cmo.result.current.decideFeeApproval> | undefined;
    act(() => { approved = cmo.result.current.decideFeeApproval(fee, 'Approved', ''); });
    expect(approved).toMatchObject({ ok: true });
    cmo.unmount();
  });

  it('R30: whoever confirmed the outcome cannot also release the fee', async () => {
    const { releaseFee } = await import('@/data/enterprise/agencies');
    const fee = { id: 'FEE-9', confirmedByStakeholderId: CAMPAIGN_MANAGER, releasedAt: '', target: 1 } as AgencyFee;
    const record = { ownerStakeholderId: CAMPAIGN_MANAGER, majorPartner: false } as AgencyRecord;
    const cell = { value: 2, confidence: 'Measured' as never };
    expect(releaseFee(fee, record, cell, 'up', { role: 'Campaign Manager', stakeholderId: CAMPAIGN_MANAGER }))
      .toMatchObject({ ok: false, reason: 'You confirmed this outcome, so someone else releases the fee.' });
    expect(releaseFee(fee, record, cell, 'up', { role: 'Finance Analyst' as AppRole, stakeholderId: 'STK-G06' }).ok).toBe(true);
  });

  it('R30: a rate change the Campaign Manager saves is held; the CMO approves it', () => {
    const cm = asPerson(CAMPAIGN_MANAGER, () => useAgenciesEnv());
    const record = cm.result.current.records.records.find((r) => r.id === 'AGY-002') as AgencyRecord;
    const { id: _id, ...draft } = record;
    act(() => { cm.result.current.saveRecord(record, { ...draft, feeTerms: 'Retainer 999,999,999 a month' }); });
    const held = storedRows<AgencyRecord>(AGENCY_COLLECTIONS.records).find((r) => r.id === 'AGY-002') as AgencyRecord;
    expect(held.feeTerms).toBe(record.feeTerms);
    expect(held.pendingFeeTerms).toMatchObject({ terms: 'Retainer 999,999,999 a month', raisedByStakeholderId: CAMPAIGN_MANAGER });
    expect(cm.result.current.rateChangeBlock(held)).toBe(OWN_DECISION_REFUSAL);
    cm.unmount();
    const cmo = asPerson(CMO, () => useAgenciesEnv());
    act(() => { cmo.result.current.decideRateChange(held, 'Approved', ''); });
    expect(storedRows<AgencyRecord>(AGENCY_COLLECTIONS.records).find((r) => r.id === 'AGY-002')?.feeTerms).toBe('Retainer 999,999,999 a month');
    cmo.unmount();
  });
});

/* ------------------------------------------------------------------ */

describe('R34: a program owner cannot activate their own program', () => {
  it('R34: Brand Manager, Beauty & Personal Care registers PRG-008 with 85,000: Activate is a request; the CMO activates it', async () => {
    const { activationDecisionBlock, decideActivation, requestActivation } = await import('@/data/enterprise/programs');
    const base = getLoopSeed('cpg').programs[0];
    const program: Program = {
      ...base, id: 'PRG-008', name: 'Silk Hair repair club', brandId: 'BRD-005', ownerStakeholderId: BM_BPC, registeredByStakeholderId: BM_BPC,
      budget: 85_000, status: 'Draft', reviewDate: '2027-02-01',
    };
    storeRows(LOOP_COLLECTIONS.programs, [program, ...getLoopSeed('cpg').programs]);
    const owner = asPerson(BM_BPC, () => useProgramsEnv());
    const me = { id: owner.result.current.actorId, role: owner.result.current.role };
    expect(me.id).toBe(BM_BPC);
    expect(activationDecisionBlock(program, me)).toMatch(/the CMO approves its activation/);
    expect(decideActivation(program, 'Approved', me, '')).toMatchObject({ ok: false });
    const asked = requestActivation(program, me.id);
    expect(asked.ok).toBe(true);
    act(() => { if (asked.ok) owner.result.current.programs.updateIn('PRG-008', asked.patch); });
    expect(storedRows<Program>(LOOP_COLLECTIONS.programs).find((p) => p.id === 'PRG-008')?.status).toBe('Draft');
    owner.unmount();

    const cmo = asPerson(CMO, () => useProgramsEnv());
    const waiting = storedRows<Program>(LOOP_COLLECTIONS.programs).find((p) => p.id === 'PRG-008') as Program;
    const decided = decideActivation(waiting, 'Approved', { id: cmo.result.current.actorId, role: 'CMO' }, '');
    expect(decided).toMatchObject({ ok: true, patch: { status: 'Active' } });
    cmo.unmount();
  });
});

/* ------------------------------------------------------------------ */

describe('R36: a store photo task is not Done without its photo, and goes to an approver', () => {
  it('R36: the Store Manager\'s shelf photo task with no asset cannot move to Done', () => {
    const seed = getExecutionSeed('cpg');
    const task = seed.tasks.find((t) => isPhotoTask(t)) as (typeof seed.tasks)[number];
    expect(task).toBeDefined();
    expect(task.ownerStakeholderId).toBe(STORE_MANAGER);
    expect(task.assetId).toBeUndefined();
    expect(moveBlockReason(task, 'Done', { tasks: seed.tasks, approvals: seed.approvals, campaignStatus: 'Live' })).toBe(PHOTO_TASK_NEEDS_PHOTO);
    /* With a photo attached it still waits on the approver's decision, as every asset task does. */
    expect(moveBlockReason({ ...task, assetId: 'AST-001' }, 'Done', { tasks: seed.tasks, approvals: [], campaignStatus: 'Live' }))
      .toMatch(/has not been approved/);
  });
});

/* ------------------------------------------------------------------ */

describe('R37: a brief reaches concept stage only after lead review, and closes only after a test', () => {
  it('R37: the Product Marketing Associate saves BRF-009 and is refused "Move to concept stage" until the lead approves', () => {
    const brief = getCreativeSeed('cpg').briefs.find((b) => b.stage === 'Draft') ?? getCreativeSeed('cpg').briefs[0];
    const draft = { ...brief, stage: 'Draft' as const, proofPoint: 'Panel test, 2026', leadReview: undefined };
    expect(moveToConceptBlockers(draft, [], undefined, roleOf(PMA))).toContain(LEAD_REVIEW_FIRST);
    expect(moveToConceptBlockers({ ...draft, leadReview: { submittedBy: PMA, submittedAt: '', leadRole: 'Creative Lead', leadStakeholderId: CREATIVE_LEAD, state: 'Approved' } }, [], undefined, roleOf(PMA)))
      .not.toContain(LEAD_REVIEW_FIRST);
  });

  it('R37: a brief with no test on it cannot close', () => {
    const brief = getCreativeSeed('cpg').briefs[0];
    const decided = { ...brief, id: 'BRF-999', stage: 'Concept' as const, decision: brief.decision ?? ({} as never), claimIds: [] };
    expect(closeBlockers(decided, [])).toContain(NO_TEST_TO_CLOSE);
    expect(BRIEF_COLLECTIONS).toBeDefined();
  });
});

/* ------------------------------------------------------------------ */

describe('R38: the CMO does not approve its own test design or its own review', () => {
  it('R38: the CMO creates EXP-007 and is refused its design approval; the Chief Executive decides it', () => {
    const test = { ownerStakeholderId: CMO };
    expect(testApprovalBlock('design', test, { approvals: [], createdByStakeholderId: CMO }, { id: CMO, role: 'CMO' })).toBe(OWN_DECISION_REFUSAL);
    expect(testApprovalBlock('design', test, { approvals: [], createdByStakeholderId: CMO }, { id: CEO, role: 'Executive' }, 'CMO')).toBeNull();
  });

  it('R38: through /experiments as the CMO, a test the CMO designed offers no Approve', () => {
    const loop = getLoopSeed('cpg');
    const test = { ...loop.tests.find((t) => t.status === 'Planned') ?? loop.tests[0], id: 'EXP-907', status: 'Planned' as const, ownerStakeholderId: CMO };
    storeRows(LOOP_COLLECTIONS.tests, [test, ...loop.tests]);
    storeRows(GOVERNANCE_COLLECTION, [{ id: 'EXP-907', additionalBrandIds: [], approvals: [], createdByStakeholderId: CMO }]);
    const { result } = asPerson(CMO, () => useExperiments());
    expect(result.current.approvalBlockOf(test, 'design')).toBe(OWN_DECISION_REFUSAL);
    let refused: string | null = null;
    act(() => { refused = result.current.decideApproval(test, 'design', 'Approved'); });
    expect(refused).toBe(OWN_DECISION_REFUSAL);
  });

  it('R38: the CMO cannot approve a post-launch review the CMO owns', async () => {
    const { reviewDecisionBlock: learningBlock } = await import('@/data/enterprise/learning');
    expect(learningBlock({ status: 'Submitted', approverStakeholderId: CMO, submittedBy: 'STK-X', ownerStakeholderId: CMO }, 'CMO', CMO)).toBe(OWN_DECISION_REFUSAL);
    const { result } = asPerson(CMO, () => useLearning());
    expect(result.current.me?.id).toBe(CMO);
  });
});

/* ------------------------------------------------------------------ */

describe('R39: runs, designs, reserves and reviews offer Request changes and Reject, with a reason', () => {
  it('R39: a model run can be sent back or rejected with a reason, never by the person who ran it', async () => {
    const { decideRun } = await import('@/data/enterprise/attribution');
    const run = { status: 'Awaiting approval' as const, ranBy: CAMPAIGN_MANAGER };
    expect(decideRun(run, 'Rejected', { id: CMO, role: 'CMO' }, '')).toMatchObject({ ok: false, error: expect.stringMatching(/reason/) });
    expect(decideRun(run, 'Rejected', { id: CMO, role: 'CMO' }, 'The fit is too loose to publish.')).toMatchObject({ ok: true, patch: { status: 'Rejected' } });
    expect(decideRun(run, 'Changes requested', { id: CMO, role: 'CMO' }, 'Add the retail media weeks.')).toMatchObject({ ok: true, patch: { status: 'Changes requested' } });
    expect(decideRun({ ...run, ranBy: CMO }, 'Approved', { id: CMO, role: 'CMO' }, '')).toMatchObject({ ok: false, error: OWN_DECISION_REFUSAL });
  });

  it('R39: the CMO opens an MMM run in /attribution and may Request changes or Reject it', () => {
    const { result } = asPerson(CMO, () => useAttributionEnv(null, CURRENT_MIX_PERIOD.id));
    const run = { ...result.current.runs.records[0], id: 'MRN-901', status: 'Awaiting approval' as const, ranBy: CAMPAIGN_MANAGER };
    act(() => { result.current.runs.createIn(run); });
    expect(result.current.mayDecideRun(run)).toBe(true);
    let refused: string | null = 'not run';
    act(() => { refused = result.current.decideRun(run, 'Rejected', ''); });
    expect(refused).toMatch(/reason/);
    act(() => { refused = result.current.decideRun(run, 'Rejected', 'The fit is too loose to publish.'); });
    expect(refused).toBeNull();
    expect(storedRows<{ id: string; status: string; decisionNote?: string }>(ATTRIBUTION_COLLECTIONS.runs).find((r) => r.id === 'MRN-901'))
      .toMatchObject({ status: 'Rejected', decisionNote: 'The fit is too loose to publish.' });
  });

  it('R39: a reserve sign-off can be rejected with a reason; a review can be rejected', async () => {
    const { decideTestApproval } = await import('@/data/enterprise/experiments');
    const governance = { id: 'EXP-1', additionalBrandIds: [], approvals: [] };
    expect(decideTestApproval('reserve', 'Rejected', { ownerStakeholderId: CMO }, governance, { id: CEO, role: 'Executive', name: 'CEO' }, ''))
      .toMatchObject({ ok: false });
    expect(decideTestApproval('reserve', 'Rejected', { ownerStakeholderId: CMO }, governance, { id: CEO, role: 'Executive', name: 'CEO' }, 'The reserve is spent this quarter.'))
      .toMatchObject({ ok: true, patch: { returns: [{ kind: 'reserve', verdict: 'Rejected' }] } });
    const { rejectReview } = await import('@/data/enterprise/learning');
    const review = { status: 'Submitted', approverStakeholderId: CEO, submittedBy: CMO, ownerStakeholderId: CMO } as never;
    expect(rejectReview(review, 'Executive', CEO, 'Not a post-launch review yet.')).toMatchObject({ ok: true, patch: { status: 'Rejected' } });
  });
});

/* ------------------------------------------------------------------ */

describe('R40: a new KPI is a draft until the Chief Executive approves it', () => {
  it('R40: the CMO adds "Gross margin %": it is a draft, not Current; the CMO cannot approve it; the Chief Executive can', async () => {
    const { createKpi, decideKpi, submitKpi } = await import('@/data/enterprise/scorecard');
    const { result } = asPerson(CMO, () => useScorecard());
    const rows = result.current.ctx.dictionary;
    const draft = { ...emptyKpiDraft(), name: 'Gross margin %', definition: 'Margin over net sales.', formula: 'GM / NS', ownerStakeholderId: CMO, source: rows[0].source, units: ['individual' as const], format: 'percent' as const };
    const created = createKpi(draft, rows, db, 'Chief Marketing Officer, Meridian', undefined, result.current.actorId);
    expect(created.status).toBe('Draft');
    act(() => { result.current.dictionary.createIn(created); });
    expect(currentKpis(storedRows(SCORECARD_COLLECTIONS.dictionary)).some((k) => k.id === created.id)).toBe(false);
    const submitted = { ...created, ...(submitKpi(created, CMO) as { patch: object }).patch };
    expect(decideKpi(submitted, 'Approved', { id: CMO, role: 'CMO' }, '')).toMatchObject({ ok: false, error: OWN_DECISION_REFUSAL });
    expect(decideKpi(submitted, 'Approved', { id: CEO, role: 'Executive' }, '')).toMatchObject({ ok: true, patch: { status: 'Current' } });
  });
});

/* ------------------------------------------------------------------ */

describe('R41: stage gates are enforced', () => {
  const idea = db.ideas.find((i) => /\bG2\b/.test(i.description)) as Idea;
  const fresh = { ...idea, id: 'IDE-901', description: 'A newly captured idea.' };

  it('R41: a newly captured idea is not promoted without a gate decision; a Go moves its gate; a Go after a Kill is refused', () => {
    expect(promotionGateBlock(fresh, [])).toMatch(/no stage-gate decision is on record/);
    const cmo = { id: CMO, role: 'CMO' as AppRole };
    const go = decideStageGate(fresh, 'Go', cmo, [], '');
    expect(go).toMatchObject({ ok: true, nextGate: 'G1' });
    const decisions: GateDecision[] = go.ok ? [{ ...go.decision, id: 'GTD-1' }] : [];
    expect(promotionGateBlock(fresh, decisions)).toBeNull();
    const kill = decideStageGate(fresh, 'Kill', cmo, decisions, 'The concept test missed its bar.');
    const killed: GateDecision[] = kill.ok ? [...decisions, { ...kill.decision, id: 'GTD-2' }] : decisions;
    expect(decideStageGate(fresh, 'Go', cmo, killed, '')).toMatchObject({ ok: false, error: expect.stringMatching(/killed/) });
    expect(promotionGateBlock(fresh, killed)).toMatch(/killed/);
  });

  it('R41: a launch campaign on an idea at G2 cannot reach Planned; at G4 it can', () => {
    const campaign = { ideaId: idea.id, campaignType: 'product-launch' as const };
    const blocked = launchGateBlock(campaign, [idea], []);
    expect(blocked).toMatch(/Planned only at G4/);
    expect(transitionBlockReason('Draft', 'Planned', { startDate: '2027-01-01', endDate: '2027-02-01', hasPendingApproval: false, launchGateBlocked: blocked }))
      .toBe(blocked);
    const cmo = { id: CMO, role: 'CMO' as AppRole };
    const g2 = decideStageGate(idea, 'Go', cmo, [], '');
    const at3: GateDecision[] = g2.ok ? [{ ...g2.decision, id: 'GTD-1' }] : [];
    const g3 = decideStageGate(idea, 'Go', cmo, at3, '');
    const at4: GateDecision[] = g3.ok ? [...at3, { ...g3.decision, id: 'GTD-2' }] : at3;
    expect(launchGateBlock(campaign, [idea], at4)).toBeNull();
  });

  it('R41: as CMO on /ideas, promoting IDE-009 with no gate decision creates no campaign; after a Go it does', async () => {
    const { default: IdeationHub } = await import('@/pages/IdeationHub');
    const promote = () => {
      const row = document.getElementById('idea-IDE-009') as HTMLElement;
      fireEvent.click(within(row).getByRole('button', { name: 'Promote to campaign' }));
      fireEvent.click(screen.getByRole('button', { name: 'Create draft campaign' }));
    };
    const created = () => storedRows<{ id: string; ideaId?: string }>('campaigns').filter((c) => c.ideaId === 'IDE-009' && !db.campaigns.some((s) => s.id === c.id));
    signIn(CMO);
    mountPage(IdeationHub, '/ideas', 'CMO');
    promote();
    expect(created()).toHaveLength(0);
    cleanup();
    storeRows(GATE_COLLECTION, [{ id: 'GTD-1', ideaId: 'IDE-009', gate: 'G0', verdict: 'Go', decidedByStakeholderId: VP_BRAND, decidedOn: '2026-12-01', reason: '' }]);
    signIn(CMO);
    mountPage(IdeationHub, '/ideas', 'CMO');
    promote();
    expect(created()).toHaveLength(1);
  });
});
