/**
 * The Marketing Department Organizational Structure, held to each module's own rules.
 *
 * `src/lib/orgRoles.ts` states what a role may do. This file asks each module whether it
 * agrees: for every new role, on every module, the rule the page enforces must answer as
 * the table does. It then proves the document's approval rules and its budget mask, on
 * all four packs. The mask is proved on mounted pages here, and each approval rule on its
 * own page in org-rights-pages.test.ts, which keeps both files a readable length.
 */

import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { canSeeField } from '@/data/enterprise/accessMasking';
import { focusBrandId, retailBrandIds, seededHeldScope } from '@/data/enterprise/access';
import { everyone } from '@/data/enterprise/accessUsers';
import { fmtMoney } from '@/data/enterprise/accounts';
import { adtechTiles, budgetDecisionBlock, canDecideBudget, canEditControls, fundingProblem, getAdtechSeed, planBudgetChange } from '@/data/enterprise/adtech';
import { BUDGET_REVIEWER_ROLES, CLAIM_REVIEWER_ROLES, canEditSources, reviewBlocker, type OutputReview } from '@/data/enterprise/aiContext';
import { MANAGER_ROLE_OF, managerOf, raiseApproval, type ApprovalChain, type ChainCategory } from '@/data/enterprise/approvalGov';
import { GATE_ROLE, getArchitectureSeed, requiredGates, signOffBlocker, signOffPatch, workingVersion } from '@/data/enterprise/architecture';
import { canApproveLine } from '@/data/enterprise/channels';
import { canSeeChannelCost, channelTiles } from '@/data/enterprise/connectors';
import { submitBrief } from '@/data/enterprise/creative';
import { decideAssetReview, submitAsset, type AssetReview } from '@/data/enterprise/dam';
import { approverFor, budgetVisibleTo } from '@/data/enterprise/execution';
import {
  ENTERPRISE_MOVE_ROLES, allocationOf, approveLine, canDecideMoveGate, canProposeMove, decideMoveGate, decideTotalChange, getFinanceSeed,
  lineBudget, moveTierOf, type BudgetLine, type BudgetMove, type SpendSources, type TotalChange,
} from '@/data/enterprise/finance';
import { MISSING_PROOF_REFUSAL, decideClaimRequest, type ClaimRequest } from '@/data/enterprise/guardrailRequests';
import { assetRoute } from '@/data/enterprise/guardrails';
import { decisionBlockers, raiseChange } from '@/data/enterprise/integrations';
import { canAnswerEscalation, crisisAlert, escalationOwnerFor } from '@/data/enterprise/listening';
import {
  CONFIG_APPROVER_ROLES, approverRoleFor, configChangeBlock, decideConfigChange, decideLeadReview, functionHeadOf, leadDecisionBlock, leadReviewFor,
  leadRoleOf, needsVpApproval,
} from '@/data/enterprise/orgApproval';
import { decideRequest, lineApprovalBlock, planningRights, type PlanRequest } from '@/data/enterprise/planning';
import { decideGate, type PoolAllocation } from '@/data/enterprise/programs';
import {
  canApprovePost, canDraftPost, canEscalate, canPublishPost, decidePost, getSocialSeed, postDecisionBlock, publishBlock, publishPost, submitPost,
  type SocialPost,
} from '@/data/enterprise/social';
import { socialAccountIdsOf } from '@/data/enterprise/accessProfiles';
import { getPackDB } from '@/data/seed';
import type { AppRole } from '@/data/types';
import { DEMO_PACKS, type DemoPackId } from '@/lib/demoPack';
import { BUDGET_VIEW_ROLES, NEW_ORG_ROLES, budgetHiddenFrom, orgRoleHas, orgRoleOf, type RightCode } from '@/lib/orgRoles';
import { NAV_KEYS } from '@/lib/rbac';
import { MODULE_RIGHTS } from '@/lib/roleMatrix';
import AdtechPage from '@/pages/AdtechPage';
import AttributionPage from '@/pages/AttributionPage';
import ChannelsPage from '@/pages/ChannelsPage';
import ConnectorsPage from '@/pages/ConnectorsPage';
import ExecutionPage from '@/pages/ExecutionPage';
import { MODULE_RULES } from './sweep/moduleRules';
import { installPageStubs, mountPage } from './sweep/orgMount';

type Action = 'create' | 'edit' | 'approve' | 'submit' | 'publish' | 'configure';

const CODE_OF: Readonly<Record<Action, RightCode>> = { create: 'C', edit: 'E', approve: 'A', submit: 'S', publish: 'P', configure: 'M' };
const ACTIONS = Object.keys(CODE_OF) as Action[];
const PACKS = Object.keys(DEMO_PACKS) as DemoPackId[];
const NOW = '2026-08-14T09:00:00.000Z';

const person = (role: AppRole, brandIds: string[] = ['B']) => ({ id: `P-${role}`, role, brandIds });

/** Everyone in a pack, holding what their grants give them. */
const peopleOf = (pack: DemoPackId) => {
  const all = getPackDB(pack).brands.map((b) => b.id);
  return everyone(pack).map((p) => ({ ...p, brandIds: [...(seededHeldScope(p.id, pack).brandIds ?? all)] }));
};
const heldBy = (people: ReturnType<typeof peopleOf>, role: AppRole) => people.find((p) => p.role === role) as ReturnType<typeof peopleOf>[number];

describe('the table against each module', () => {
  it('every new role on every module, for every code a rule exists for', () => {
    const wrong: string[] = [];
    for (const role of NEW_ORG_ROLES as readonly AppRole[]) {
      for (const navKey of NAV_KEYS) {
        for (const action of ACTIONS) {
          const rule = MODULE_RULES[navKey]?.[action];
          const says = orgRoleHas(role, navKey, CODE_OF[action]);
          const grants = rule?.(role) ?? false;
          if (says !== grants) wrong.push(`${role} | ${navKey} | ${action}: table ${says}, rule ${rule ? grants : 'none'}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  /* FIN-002 replaced "and the CMO the finance approval": the CMO proposes on budget governance and approves nothing. */
  it('gives the Brand Manager what its row adds, and the CMO no finance approval', () => {
    for (const navKey of ['channels', 'execution'] as const) {
      expect(MODULE_RIGHTS[navKey].create).toContain('Brand Manager');
      expect(MODULE_RIGHTS[navKey].edit).toContain('Brand Manager');
      expect(MODULE_RULES[navKey]?.create?.('Brand Manager')).toBe(true);
      expect(MODULE_RULES[navKey]?.edit?.('Brand Manager')).toBe(true);
    }
    expect(MODULE_RIGHTS.planning.approve).toContain('Brand Manager');
    expect(MODULE_RULES.planning?.approve?.('Brand Manager')).toBe(true);
    expect(MODULE_RIGHTS.finance.approve).not.toContain('CMO');
    expect(MODULE_RULES.finance?.approve?.('CMO')).toBe(false);
  });

  it('lets an older page follow its module only for a role that already opens it', () => {
    /* CAMP-010: campaigns no longer follow execution's edit, so the Event Executive (execution edit) reads campaigns only. */
    expect(orgRoleHas('Event Executive', 'campaigns', 'E')).toBe(false);
    expect(orgRoleHas('Graphic Designer', 'assets', 'C')).toBe(true);
    /* BUDG-002: budget no longer follows planning's edit, so a planning editor with budget on view only views it. */
    expect(orgRoleHas('Regional Retail Manager', 'budget', 'E')).toBe(false);
    expect(orgRoleHas('Visual Merchandiser', 'campaigns', 'E')).toBe(false);
    /* Report R61: the Copywriter now holds content edit on its own row, so the example is another creative role. */
    expect(orgRoleHas('Product Marketing Associate', 'content', 'E')).toBe(false);
  });

  /* Each is a right on one record, so the role's module cell stays as the table has it. */
  it('proves the rights the document gives on a record rather than on a module', () => {
    /* FIN-001: the VP of Retail no longer decides a CFO gate, even on a brand they hold. */
    expect(orgRoleHas('VP of Retail', 'finance', 'A')).toBe(false);
    expect(canDecideMoveGate('VP of Retail', 'CFO')).toBe(false);
    expect(orgRoleHas('VP of Brand', 'dam', 'A')).toBe(false);
    expect(orgRoleHas('PR Lead / Corporate Communications Manager', 'listening', 'E')).toBe(false);
    expect(canAnswerEscalation('PR Lead / Corporate Communications Manager', { ownerStakeholderId: 'X' }, 'Y')).toBe(true);
    expect(orgRoleHas('Store Marketing Manager', 'planning', 'A')).toBe(false);
  });
});

describe('rule 1: the reporting line', () => {
  it('builds MANAGER_ROLE_OF from reportsTo for every new role', () => {
    for (const role of NEW_ORG_ROLES) expect(MANAGER_ROLE_OF[role as AppRole]).toBe(orgRoleOf(role)?.reportsTo);
  });

  it('sends a specialist to their lead, across the function to the VP, and beyond it to the CMO', () => {
    expect(leadRoleOf('Copywriter')).toBe('Creative Lead');
    expect(leadRoleOf('Social Media Specialist')).toBe('Social Media Manager');
    expect(leadRoleOf('Local Promotions Coordinator')).toBe('Store Marketing Manager');
    expect(leadRoleOf('POS Material Designer')).toBe('Creative Lead');
    expect(leadRoleOf('Junior Analyst')).toBe('VP of Brand');
    expect(functionHeadOf('Copywriter')).toBe('VP of Brand');
    expect(approverRoleFor('Media Buyer', 'Scope')).toBe('Paid Media Manager');
    expect(approverRoleFor('Media Buyer', 'Function')).toBe('VP of Digital Marketing');
    expect(approverRoleFor('Media Buyer', 'Enterprise')).toBe('CMO');
  });

  it.each(PACKS)('reaches the right person on the %s pack', (pack) => {
    const people = peopleOf(pack);
    const brand = focusBrandId(pack);
    const retail = retailBrandIds(pack)[0];

    const writer = heldBy(people, 'Copywriter');
    const brief = submitBrief({ brandId: brand, stage: 'Draft' }, { ...writer, agencyCampaignIds: null }, people, NOW);
    expect(brief).toMatchObject({ ok: true, leadReview: { leadStakeholderId: heldBy(people, 'Creative Lead').id, state: 'Waiting' } });

    /* SOC-002: the specialist writes on the accounts the directory assigns it. */
    const specialist = heldBy(people, 'Social Media Specialist');
    const accountIds = socialAccountIdsOf(specialist.id, pack);
    const account = getSocialSeed(pack).accounts.find((a) => a.id === accountIds[0])!;
    const post = submitPost({ brandId: account.brandId, status: 'Draft', accountId: account.id }, { ...specialist, accountIds }, people, NOW);
    expect(post).toMatchObject({ ok: true, patch: { leadReview: { leadStakeholderId: heldBy(people, 'Social Media Manager').id } } });

    const coordinator = heldBy(people, 'Local Promotions Coordinator');
    expect(leadReviewFor(coordinator, retail, people, NOW)?.leadStakeholderId).toBe(heldBy(people, 'Store Marketing Manager').id);

    expect(approverFor('low', retail, [], people, coordinator)).toEqual({ stakeholderId: heldBy(people, 'Store Marketing Manager').id, role: 'Store Marketing Manager' });
    expect(managerOf(writer.id, people)?.role).toBe('Creative Lead');
  });

  it('leaves a role outside the structure on the route it had', () => {
    const people = [person('Brand Manager'), person('Campaign Manager'), person('Creative Lead')];
    expect(approverFor('low', 'B', [], people, people[1])).toEqual({ stakeholderId: 'P-Brand Manager', role: 'Brand Manager' });
  });

  it('lets only the named lead decide, and holds the plan approver until they have', () => {
    const review = leadReviewFor(person('Local Promotions Coordinator'), 'B', [person('Store Marketing Manager')], NOW);
    if (!review) throw new Error('no route');
    expect(leadDecisionBlock(review, 'P-Store Marketing Manager')).toBeNull();
    expect(leadDecisionBlock(review, 'P-CMO')).toContain('Store Marketing Manager');
    const request = { status: 'Submitted', requesterStakeholderId: 'P-Local Promotions Coordinator', scores: {}, leadReview: review } as unknown as PlanRequest;
    const weights = {} as never;
    expect(decideRequest(request, 'Approved', weights, 'P-CMO')).toMatchObject({ ok: false });
    const cleared = decideLeadReview(review, 'Approved', 'P-Store Marketing Manager', '', NOW);
    expect(decideRequest({ ...request, leadReview: cleared, name: 'x' } as PlanRequest, 'Declined', weights, 'P-CMO', undefined, 'Not in this year’s plan.').ok).toBe(true);
  });
});

describe('rule 2: nobody decides their own', () => {
  const weights = {} as never;
  const asked = { status: 'Submitted', requesterStakeholderId: 'ME', scores: {} } as unknown as PlanRequest;
  const line = { id: 'L', brandId: 'B', amount: 1, status: 'Draft', category: 'Brand', raisedByStakeholderId: 'ME' } as unknown as BudgetLine;

  it('closes the request, the budget lines and the totals', () => {
    expect(decideRequest(asked, 'Approved', weights, 'ME')).toMatchObject({ ok: false, error: expect.stringContaining('someone else') });
    expect(lineApprovalBlock({ requestId: 'R', budgetApproved: false }, [{ id: 'R', requesterStakeholderId: 'ME' }], { canApproveBudget: true }, 'ME')).toContain('someone else');
    expect(lineApprovalBlock({ requestId: 'R', budgetApproved: false }, [{ id: 'R', requesterStakeholderId: 'ME' }], { canApproveBudget: true }, 'OTHER')).toBeNull();
    const context = { role: 'Executive' as AppRole, actorId: 'ME', actorBrandIds: [], position: { headroom: 10 }, moves: [] };
    expect(approveLine(line, context)).toMatchObject({ ok: false, error: expect.stringContaining('someone else') });
    expect(canApproveLine('CMO', { raisedByStakeholderId: 'ME' }, 'ME')).toBe(false);
    expect(canApproveLine('CMO', { raisedByStakeholderId: 'OTHER' }, 'ME')).toBe(true);
    const total = { status: 'In approval', proposedByStakeholderId: 'ME' } as TotalChange;
    expect(decideTotalChange(total, 'Approved', { role: 'Executive', actorId: 'ME', note: '' })).toMatchObject({ ok: false });
  });

  it('closes a budget change, a pool allocation and a media change', () => {
    const allocation = { status: 'In approval', approvals: [{ gate: 'CFO', status: 'Pending' }], proposedByStakeholderId: 'ME' } as unknown as PoolAllocation;
    expect(decideGate(allocation, 'CFO', 'Approved', { role: 'Executive', actorId: 'ME', note: '', programs: [], decisions: [] })).toMatchObject({ ok: false });
    expect(budgetDecisionBlock({ requestedBy: 'ME', brandId: 'B' }, { role: 'Paid Media Manager', actorBrandIds: ['B'] }, 'ME')).toContain('someone else');
    expect(budgetDecisionBlock({ requestedBy: 'X', brandId: 'B' }, { role: 'Paid Media Manager', actorBrandIds: ['B'] }, 'ME')).toBeNull();
    expect(budgetDecisionBlock({ requestedBy: 'X', brandId: 'OTHER' }, { role: 'Paid Media Manager', actorBrandIds: ['B'] }, 'ME')).toContain('do not hold');
    const change = { id: 'C', line: { id: 'L', brandId: 'B', budget: 1 }, toAmount: 2, reason: 'r', role: 'Paid Media Manager' as AppRole, actorId: 'ME' };
    expect(planBudgetChange({ ...change, hasBudgetApprover: true }).change.status).toBe('Pending');
    expect(planBudgetChange({ ...change, hasBudgetApprover: false }).change.status).toBe('Approved');
  });

  it('holds across the claim, the asset and the post', () => {
    const claim = { status: 'In review', brandId: 'B', requestedByStakeholderId: 'P-Creative Lead' } as ClaimRequest;
    expect(decideClaimRequest(claim, 'Approved', person('Creative Lead'))).toMatchObject({ ok: false });
    const review = { submittedByStakeholderId: 'P-Creative Lead', state: 'In review' } as AssetReview;
    expect(decideAssetReview(review, { claimIds: [] }, 'Approved', person('Creative Lead'), '')).toMatchObject({ ok: false });
    const post = { brandId: 'B', authorStakeholderId: 'P-Social Media Manager', leadReview: { state: 'Waiting', submittedBy: 'X' } } as SocialPost;
    expect(postDecisionBlock(post, person('Social Media Manager'))).toContain('someone else');
  });
});

describe('rule 3: claims need two, and Legal (GRD-001)', () => {
  const claim = { id: 'CRQ', status: 'In review', brandId: 'B', requestedByStakeholderId: 'BM', proofLink: '/research' } as ClaimRequest;
  const creative = person('Creative Lead');
  const vp = person('VP of Brand');
  const legal = person('Legal/Compliance Reviewer');

  /* WF-003: these used to sign in any order. The Creative Lead signs first, then the VP of
     Brand, and Legal last, so a signer out of turn is told who the claim waits on. */
  it('holds a claim until the Creative Lead, then the VP of Brand, then Legal have signed', () => {
    const order = [creative, vp, legal];
    const labels = ['Creative Lead', 'VP of Brand', 'Claims Counsel'];
    let current = claim;
    order.forEach((signer, index) => {
      for (const early of order.slice(index + 1)) {
        expect(decideClaimRequest(current, 'Approved', early, '2026-08-14')).toEqual({ ok: false, error: `Waiting on ${labels[index]}.` });
      }
      const outcome = decideClaimRequest(current, 'Approved', signer, '2026-08-14');
      if (outcome.ok === false) throw new Error(outcome.error);
      const last = index === order.length - 1;
      expect(outcome).toMatchObject({ complete: last, waitingOn: labels.slice(index + 1) });
      expect(outcome.patch.status).toBe(last ? 'Approved' : undefined);
      current = { ...current, ...outcome.patch };
      if (!last) expect(decideClaimRequest(current, 'Approved', signer, '2026-08-14')).toMatchObject({ ok: false });
    });
  });

  it('lets nobody sign a claim whose proof is not attached', () => {
    expect(decideClaimRequest({ ...claim, proofLink: '' }, 'Approved', creative)).toEqual({ ok: false, error: MISSING_PROOF_REFUSAL });
  });

  /* GRD-001 replaces the old rule, where one Legal approval moved a claim straight into the library. */
  it('never lets Legal approve alone, and one no ends it', () => {
    expect(decideClaimRequest(claim, 'Approved', legal)).toEqual({ ok: false, error: 'Waiting on Creative Lead.' });
    expect(decideClaimRequest(claim, 'Rejected', legal)).toMatchObject({ ok: true, patch: { status: 'Rejected' } });
    expect(decideClaimRequest(claim, 'Rejected', creative)).toMatchObject({ ok: true, patch: { status: 'Rejected' } });
    expect(decideClaimRequest(claim, 'Approved', person('Copywriter'))).toMatchObject({ ok: false });
    expect(decideClaimRequest(claim, 'Approved', person('Creative Lead', ['OTHER']))).toMatchObject({ ok: false });
  });

  it('keeps an asset with a claim off the fast track, and holds it for both', () => {
    expect(assetRoute([], ['CLM-1'])).toMatchObject({ route: 'Full review', fastTrackBlocked: true });
    expect(assetRoute([], [])).toMatchObject({ route: 'Fast track', fastTrackBlocked: false });
    const review = { submittedByStakeholderId: 'X', state: 'In review' } as AssetReview;
    const asset = { claimIds: ['CLM-1'] };
    const one = decideAssetReview(review, asset, 'Approved', creative, '');
    expect(one).toMatchObject({ ok: true, released: false, waitingOn: ['VP of Brand'] });
    if (one.ok === false) throw new Error(one.error);
    expect(decideAssetReview({ ...review, ...one.patch }, asset, 'Approved', vp, '')).toMatchObject({ ok: true, released: true });
    expect(decideAssetReview(review, { claimIds: [] }, 'Approved', creative, '')).toMatchObject({ ok: true, released: true });
    expect(decideAssetReview(review, { claimIds: [] }, 'Approved', vp, '')).toMatchObject({ ok: false });
  });

  it('lets the legal reviewer sign an asset with a claim, but never release it alone (DAM-001)', () => {
    const review = { submittedByStakeholderId: 'X', state: 'In review' } as AssetReview;
    const asset = { claimIds: ['CLM-1'] };
    const legal = person('Legal/Compliance Reviewer');
    const signed = decideAssetReview(review, asset, 'Approved', legal, '');
    expect(signed).toMatchObject({ ok: true, released: false, waitingOn: ['Creative Lead', 'VP of Brand'] });
    if (signed.ok === false) throw new Error(signed.error);
    expect(signed.patch).toEqual({ signOffs: [expect.objectContaining({ role: legal.role, stakeholderId: legal.id })] });
    const held = { ...review, ...signed.patch };
    expect(decideAssetReview(held, asset, 'Approved', legal, '')).toMatchObject({ ok: false });
    const one = decideAssetReview(held, asset, 'Approved', creative, '');
    expect(one).toMatchObject({ ok: true, released: false, waitingOn: ['VP of Brand'] });
    if (one.ok === false) throw new Error(one.error);
    expect(decideAssetReview({ ...held, ...one.patch }, asset, 'Approved', vp, '')).toMatchObject({ ok: true, released: true });
    /* Only a conflict and no claim: the legal reviewer or a Creative Lead decides alone. */
    expect(decideAssetReview(review, { claimIds: [] }, 'Approved', legal, '')).toMatchObject({ ok: true, released: true });
  });

  it('adds both approvers to a governed claim or pricing chain, on top of who the chain names', () => {
    const people = [person('Legal/Compliance Reviewer'), person('Brand Manager'), person('Campaign Manager'), creative, vp];
    const steps = (category: ChainCategory) => {
      const chain = {
        id: 'CHN', brandId: 'B', side: 'B2C', category, mode: 'Sequence', deadlineHours: 48, reminderHours: 24, sampleHours: 24, samplerStakeholderId: 'P-Brand Manager',
        reviewers: [{ label: 'Claims review', role: 'Legal/Compliance Reviewer', stakeholderId: 'P-Legal/Compliance Reviewer' }, { label: 'Brand review', role: 'Brand Manager', stakeholderId: 'P-Brand Manager' }],
      } as ApprovalChain;
      const made = raiseApproval({
        id: 'GOV-900', chain, stakeholders: people, at: NOW, openRows: [], stageOf: () => 'WFS',
        subject: { entity: 'Asset', id: 'A', title: 'T', brandId: 'B', campaignId: '', ownerStakeholderId: 'P-Campaign Manager' },
        version: { id: 'V', label: 'v1' },
        assessment: { conflicts: [], tier: 'medium', reasons: [], route: 'Full review', routeReason: '' },
        actor: { role: 'Campaign Manager', stakeholderId: 'P-Campaign Manager', brandIds: ['B'] },
      });
      if (made.ok === false) throw new Error(made.reason);
      return made.item.steps.map((step) => step.role);
    };
    const named = ['Legal/Compliance Reviewer', 'Brand Manager'];
    expect(steps('Claims')).toEqual([...named, 'Creative Lead', 'VP of Brand']);
    expect(steps('Pricing')).toEqual([...named, 'Creative Lead', 'VP of Brand']);
    expect(steps('Promotion')).toEqual(named);
  });

  it('does not route any submitted asset with a claim past a person', () => {
    const made = submitAsset({ id: 'A', brandId: 'B', version: 1, claimIds: ['C'], markets: [], channelKinds: [] } as never, { claimIds: ['C'], citedRuleIds: [], usageTags: [], marketIds: [], personaIds: [], copy: '' }, { rules: [], claims: [{ id: 'C', status: 'Approved', expiresOn: '2099-01-01', brandId: 'B', markets: [], personaIds: [], ownerScope: 'Brand', wording: '' }] } as never, 'X');
    expect(made.review.route).toBe('Full review');
    expect(made.status).toBe('Intake');
  });
});

describe('rule 4: architecture needs two', () => {
  it.each(PACKS)('holds the open version on the %s pack until the CMO and the VP of Brand sign, then locks it', (pack) => {
    const { versions } = getArchitectureSeed(pack);
    const working = workingVersion(versions);
    if (!working) throw new Error('no open version');
    const required = requiredGates(working, undefined);
    expect(required).toEqual(expect.arrayContaining(['CMO', 'VP of Brand']));
    expect(GATE_ROLE['VP of Brand']).toBe('VP of Brand');
    const input = { on: NOW, required: ['CMO', 'VP of Brand'] as const, cards: [], roles: [] };
    const one = signOffPatch({ ...input, required: [...input.required], version: working, gate: 'CMO', actorId: 'A' });
    expect(one).toMatchObject({ status: 'In approval' });
    expect(one.locked).toBeUndefined();
    const half = { ...working, ...one };
    expect(signOffBlocker(half, 'VP of Brand', 'VP of Brand', [...input.required], 'A')).toContain('already signed');
    expect(signOffBlocker(half, 'VP of Brand', 'CMO', [...input.required], 'B')).toContain('Only the VP of Brand');
    const two = signOffPatch({ ...input, required: [...input.required], version: half, gate: 'VP of Brand', actorId: 'B' });
    expect(two).toMatchObject({ status: 'Approved', locked: true });
    expect(signOffBlocker({ ...half, ...two }, 'CMO', 'CMO', [...input.required], 'C')).toContain('locked');
  });
});

describe('rule 5: the budget tier', () => {
  const sources: SpendSources = {
    planLines: [], commitments: [], extract: [], mediaLines: [], dailyFacts: [], invoices: [], reserveSpends: [], tolerancePct: 0, currencyOf: () => 'USD',
  };
  const context = (role: AppRole, actorId: string, lines: readonly BudgetLine[], moves: readonly BudgetMove[]) =>
    ({ role, actorId, note: '', lines, moves, sources });

  /* FIN-002 replaced "names the CMO beside the Executive on the enterprise gate": the CMO holds no gate. */
  it('leaves every move gate to the Executive, with no CMO and no VP', () => {
    expect(ENTERPRISE_MOVE_ROLES).toEqual(['Executive']);
    expect(canDecideMoveGate('CMO', 'Enterprise')).toBe(false);
    expect(canDecideMoveGate('CMO', 'CFO')).toBe(false);
    for (const vp of ['VP of Retail', 'VP of Digital Marketing', 'VP of Brand'] as AppRole[]) {
      expect(canDecideMoveGate(vp, 'Enterprise')).toBe(false);
      expect(canDecideMoveGate(vp, 'CFO')).toBe(false);
      expect(canProposeMove(vp, 'A', ['A', 'B'])).toBe(false);
    }
  });

  /* FIN-001 replaced "gives the two function VPs moves inside a brand they hold": the CFO gate is the CFO's alone. */
  it('leaves the CFO gate inside a brand to the CFO, no VP, and plan lines to finance', () => {
    const within = { sourceBrandId: 'A', targetBrandId: 'A' };
    expect(moveTierOf(within)).toBe('Within function');
    for (const vp of ['VP of Retail', 'VP of Digital Marketing', 'VP of Brand'] as AppRole[]) {
      expect(canDecideMoveGate(vp, 'CFO')).toBe(false);
    }
    expect(canDecideMoveGate('Executive', 'CFO')).toBe(true);
    /* PLAN-001 replaced "and managers their lines": plan budget lines are finance's alone. A
       manager keeps its A on M1.2 as a decision on a plan change. */
    for (const manager of ['Brand Manager', 'Regional Retail Manager', 'Trade Marketing Specialist', 'Corporate Event Manager', 'VP of Retail'] as AppRole[]) {
      expect(planningRights(manager).canApproveBudget).toBe(false);
      expect(planningRights(manager).canApproveChange).toBe(true);
    }
    expect(planningRights('Finance Analyst').canApproveBudget).toBe(true);
    expect(planningRights('Executive').canApproveBudget).toBe(true);
    expect(planningRights('Store Marketing Manager').canApproveBudget).toBe(false);
    expect(planningRights('CMO').canApproveBudget).toBe(false);
    expect(canDecideBudget('VP of Digital Marketing')).toBe(true);
    expect(canDecideBudget('Paid Media Manager')).toBe(true);
  });

  /* FIN-002 replaced "until the CMO approves": a move between brands waits on the CFO, and the CMO cannot decide it. */
  it.each(PACKS)('moves no figure between brands on the %s pack until the CFO approves', (pack) => {
    const seed = getFinanceSeed(pack);
    const db = getPackDB(pack);
    const cmo = db.stakeholders.find((s) => s.role === 'CMO')?.id ?? '';
    const cfo = db.stakeholders.find((s) => s.role === 'Executive')?.id ?? '';
    const move = seed.moves.find((m) => m.sourceBrandId !== m.targetBrandId) as BudgetMove;
    expect(move.status).toBe('In approval');
    expect(move.approvals.map((a) => a.gate)).toEqual(['CFO']);
    expect(move.proposedByStakeholderId).not.toBe(cmo);
    expect(move.proposedByStakeholderId).not.toBe(cfo);

    const source = seed.lines.find((l) => l.id === move.sourceLineId) as BudgetLine;
    const target = seed.lines.find((l) => l.id === move.targetLineId) as BudgetLine;
    const figures = (moves: readonly BudgetMove[]) => [
      lineBudget(source, moves).current,
      lineBudget(target, moves).current,
      allocationOf(move.sourceBrandId, seed.allocations, moves),
      allocationOf(move.targetBrandId, seed.allocations, moves),
    ];
    const before = figures(seed.moves);
    expect(figures(seed.moves.filter((m) => m.id !== move.id))).toEqual(before);

    expect(decideMoveGate(move, 'CFO', 'Approved', context('VP of Retail', 'VP', seed.lines, seed.moves))).toMatchObject({ ok: false });
    expect(decideMoveGate(move, 'CFO', 'Approved', context('CMO', cmo, seed.lines, seed.moves))).toMatchObject({ ok: false });
    expect(decideMoveGate({ ...move, proposedByStakeholderId: cfo }, 'CFO', 'Approved', context('Executive', cfo, seed.lines, seed.moves))).toMatchObject({ ok: false });

    const decided = decideMoveGate(move, 'CFO', 'Approved', context('Executive', cfo, seed.lines, seed.moves));
    if (decided.ok === false) throw new Error(decided.error);
    expect(decided.patch.status).toBe('Applied');
    const after = figures(seed.moves.map((m) => (m.id === move.id ? { ...m, ...decided.patch } : m)));
    expect(after).toEqual([before[0] - move.amount, before[1] + move.amount, before[2] - move.amount, before[3] + move.amount]);
  });
});

describe('rule 6: social publishing', () => {
  const approved = { brandId: 'B', status: 'Draft', kind: 'organic', disclosureReview: 'Not needed', authorStakeholderId: 'X', scheduledAt: '2020-01-01T00:00:00.000Z', leadReview: { state: 'Approved' } } as SocialPost;
  const waiting = { ...approved, leadReview: { state: 'Waiting', submittedBy: 'X', leadStakeholderId: 'P-Social Media Manager' } } as SocialPost;
  const manager = person('Social Media Manager');

  it('lets the Social Media Manager publish approved content only', () => {
    expect(publishBlock(approved, manager)).toBeNull();
    expect(publishPost(approved, manager)).toMatchObject({ ok: true, patch: { status: 'Published' } });
    expect(publishPost({ ...approved, scheduledAt: '2099-01-01T00:00:00.000Z' }, manager)).toMatchObject({ ok: true, patch: { status: 'Scheduled' } });
    expect(publishBlock(waiting, manager)).toContain('Only approved content');
    expect(publishBlock({ ...approved, leadReview: undefined }, manager)).toContain('Only approved content');
    expect(publishBlock({ ...approved, kind: 'paid', disclosureReview: 'Awaiting review' } as SocialPost, manager)).toContain('disclosure');
  });

  it('stops a Content Creator and a Content Strategist publishing, and a Specialist approving', () => {
    for (const role of ['Content Creator', 'Content Strategist / Copywriter', 'Social Media Specialist'] as AppRole[]) {
      expect(canPublishPost(person(role), 'B')).toBe(false);
      expect(publishBlock(approved, person(role))).toContain('Only the Social Media Manager');
    }
    expect(canApprovePost(person('Social Media Specialist'), 'B')).toBe(false);
    expect(decidePost(waiting, 'Approved', person('Social Media Specialist'), '')).toMatchObject({ ok: false });
    expect(canDraftPost(person('Content Creator'), 'B')).toBe(false);
    expect(decidePost(waiting, 'Approved', manager, '')).toMatchObject({ ok: true });
    expect(decidePost(waiting, 'Changes requested', manager, ' ')).toMatchObject({ ok: false });
  });

  it('holds the rights to the brands a person holds', () => {
    expect(canPublishPost(person('Social Media Manager', ['OTHER']), 'B')).toBe(false);
    expect(canApprovePost(person('VP of Digital Marketing', ['OTHER']), 'B')).toBe(false);
  });
});

describe('rule 7: configuration', () => {
  const change = { status: 'Waiting' as const, raisedBy: 'MT' };

  it('holds the MarTech specialist for a VP, and nobody outside the structure', () => {
    expect(needsVpApproval('MarTech / Marketing Automation Specialist')).toBe(true);
    expect(needsVpApproval('Platform Admin')).toBe(false);
    expect(needsVpApproval('AI Ops Lead')).toBe(false);
    for (const role of CONFIG_APPROVER_ROLES) expect(configChangeBlock(change, { id: 'V', role })).toBeNull();
    expect(configChangeBlock(change, { id: 'V', role: 'CMO' })).toContain('configuration change');
    expect(configChangeBlock(change, { id: 'MT', role: 'VP of Retail' })).toContain('someone else');
    expect(decideConfigChange(change, 'Rejected', { id: 'V', role: 'VP of Retail' }, ' ', NOW)).toMatchObject({ ok: false });
    expect(decideConfigChange(change, 'Approved', { id: 'V', role: 'VP of Retail' }, '', NOW)).toMatchObject({ ok: true, patch: { status: 'Approved', decidedBy: 'V' } });
  });

  it('sends a connector change the MarTech specialist raised to a VP, not the system owner', () => {
    const mapping = { rows: [] };
    const made = raiseChange({ reason: 'r', proposed: { kind: 'Schedule', schedule: 'Hourly' } }, { id: 'C', schedule: 'Daily' } as never, mapping as never, [], 'MT', 'MarTech / Marketing Automation Specialist');
    expect(made.needsVpApproval).toBe(true);
    const owner = { ownerStakeholderId: 'OWN' };
    const name = (id: string) => id;
    expect(decisionBlockers(made, owner, 'OWN', name, 'Campaign Manager')[0]).toContain('configuration change');
    expect(decisionBlockers(made, owner, 'V', name, 'VP of Digital Marketing')).toEqual([]);
    expect(decisionBlockers(made, owner, 'MT', name, 'VP of Brand')[0]).toContain('someone else');
    const outside = raiseChange({ reason: 'r', proposed: { kind: 'Schedule', schedule: 'Hourly' } }, { id: 'C', schedule: 'Daily' } as never, mapping as never, [], 'PA', 'Platform Admin');
    expect(outside.needsVpApproval).toBeUndefined();
    expect(decisionBlockers(outside, owner, 'OWN', name, 'Campaign Manager')).toEqual([]);
  });

  it('gives the AI Ops Lead the sources, and a VP the outputs that touch claims or budget', () => {
    expect(canEditSources('AI Ops Lead')).toBe(true);
    const vps = ['VP of Retail', 'VP of Brand', 'VP of Digital Marketing'];
    expect(CLAIM_REVIEWER_ROLES).toEqual(expect.arrayContaining(vps));
    expect(BUDGET_REVIEWER_ROLES).toEqual(expect.arrayContaining(vps));
    const review = { status: 'Awaiting review', topics: ['budget'], brandIds: [], requestedBy: 'X' } as unknown as OutputReview;
    const access = (role: AppRole) => ({ role, stakeholderId: 'V', brandIds: [], agency: null }) as never;
    expect(reviewBlocker(review, access('VP of Retail'))).toBeNull();
    expect(reviewBlocker(review, access('AI Ops Lead'))).toContain('budget output');
  });
});

describe('rule 8: crisis', () => {
  it.each(PACKS)('sends a crisis to the PR Lead on the %s pack, by alert as well as by queue', (pack) => {
    const people = peopleOf(pack);
    const brand = focusBrandId(pack);
    const lead = heldBy(people, 'PR Lead / Corporate Communications Manager');
    const ownerStakeholderId = escalationOwnerFor({ stakeholders: people }, brand);
    expect(ownerStakeholderId).toBe(lead.id);
    const alert = crisisAlert({ id: 'LES-1', brandId: brand, ownerStakeholderId, title: 'T', openedAt: NOW });
    expect(alert).toMatchObject({ recipientStakeholderId: lead.id, id: 'NTF-CRS-LES-1' });
  });

  it('keeps corporate comms where no one holds the PR Lead role', () => {
    const stakeholders = [{ ...person('Corporate Comms Manager'), id: 'CC' }] as never;
    expect(escalationOwnerFor({ stakeholders }, 'B')).toBe('CC');
  });

  it('lets the Social Media Manager escalate, and not a Content Strategist', () => {
    expect(canEscalate(person('Social Media Manager'), 'B')).toBe(true);
    expect(canEscalate(person('Social Media Manager', ['OTHER']), 'B')).toBe(false);
    expect(canEscalate(person('Content Strategist / Copywriter'), 'B')).toBe(false);
  });
});

describe('budget actuals and committed spend', () => {
  it('agrees with the field rule for every new role, and leaves every other role alone', () => {
    for (const role of NEW_ORG_ROLES as readonly AppRole[]) {
      expect(budgetHiddenFrom(role), role).toBe(!canSeeField(role, 'budget.line'));
      expect(budgetHiddenFrom(role), role).toBe(!BUDGET_VIEW_ROLES.includes(role));
    }
    for (const role of ['Content Manager', 'PR Manager', 'Internal Comms Manager', 'Executive', 'CMO', 'Brand Manager'] as AppRole[]) {
      expect(budgetHiddenFrom(role), role).toBe(false);
    }
  });

  it('closes each module rule that reads it', () => {
    const campaign = { brandId: 'B', ownerStakeholderId: 'X' };
    const actor = (role: AppRole) => ({ role, stakeholderId: 'X', brandIds: ['B'], agency: null });
    for (const role of ['Store Manager', 'Visual Merchandiser', 'Event Executive', 'Assistant Brand Manager'] as AppRole[]) {
      expect(budgetVisibleTo(campaign, actor(role)), role).toBe(false);
    }
    expect(budgetVisibleTo(campaign, actor('Regional Retail Manager'))).toBe(true);
    /* XC-019: a role without budget view is masked on every page, not only on Campaigns. */
    expect(budgetVisibleTo(campaign, actor('Content Manager'))).toBe(false);
    expect(canSeeChannelCost('Distributor Account Lead')).toBe(false);
    expect(canSeeChannelCost('PR Lead / Corporate Communications Manager')).toBe(false);
    expect(canSeeChannelCost('Corporate Event Manager')).toBe(true);
    expect(canSeeChannelCost('PR Manager')).toBe(false);
  });

  it('keeps the figure out of a refusal, and out of the tiles', () => {
    const line = { brandId: 'B', channelId: 'C' } as never;
    const ctx = { channelLines: [{ brandId: 'B', channelId: 'C', status: 'Approved', budget: 100 }], mediaLines: [{ brandId: 'B', channelId: 'C', budget: 500 }] } as never;
    expect(fundingProblem(line, ctx, 'USD')).toMatch(/\d/);
    expect(fundingProblem(line, ctx, 'USD', true)).not.toMatch(/\d/);
    const tile = adtechTiles({ rows: [], conversions: [], asOf: '2026-08-01', edb: { brandProfiles: [] } as never, budgetHidden: true })[0];
    expect(tile).toMatchObject({ name: 'Media spend', masked: true });
    expect(tile.valueHint).toBeUndefined();
    expect(tile.targetText).toBeUndefined();
    const totals = { budgetPlanned: 1234, budgetApproved: 1000, spend: 800, periodId: '2026-07' } as never;
    const coverage = { pct: 1, consentChannel: false } as never;
    const tiles = channelTiles({ totals, coverage, currency: 'USD', masked: false, moneyMasked: true, conversionLabel: 'sales' });
    const [budget, spend, ...rest] = tiles;
    expect(budget).toMatchObject({ masked: true, unitLabel: 'USD' });
    expect(spend).toMatchObject({ masked: true });
    expect(JSON.stringify([budget, spend])).not.toMatch(/1,234|800/);
    expect(rest.every((t) => !t.masked)).toBe(true);
  });

  it('leaves a Media Buyer the controls they work with', () => {
    expect(budgetHiddenFrom('Media Buyer')).toBe(true);
    expect(canEditControls({ role: 'Media Buyer', actorBrandIds: ['B'], agency: null }, { brandId: 'B', campaignId: '' })).toBe(true);
  });
});

describe('the mask on a mounted page', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const planLinks = () => [...document.querySelectorAll('a[href="/planning"]')].map((a) => a.textContent ?? '').filter((t) => /\d/.test(t));
  const masks = () => document.querySelectorAll('[data-masked="true"]').length;

  it('/execution: the same campaigns, and a Store Manager reads no budget of theirs', () => {
    mountPage(ExecutionPage, '/execution?tab=campaigns', 'Regional Retail Manager');
    const figures = planLinks();
    expect(figures.length).toBeGreaterThan(0);
    cleanup();
    for (const role of ['Store Manager', 'Event Executive'] as AppRole[]) {
      mountPage(ExecutionPage, '/execution?tab=campaigns', role);
      expect(planLinks(), role).toEqual([]);
      for (const figure of figures) expect(document.body.innerHTML, role).not.toContain(figure);
      expect(screen.getAllByText('Restricted').length).toBeGreaterThan(0);
      cleanup();
    }
    mountPage(ExecutionPage, '/execution?tab=campaigns', 'Campaign Manager');
    expect(planLinks().length).toBeGreaterThan(0);
  });

  /* ADT-006 and PERF-002 (an assumption in the fix list): the Media Buyer and the Performance
     Marketing Analyst read the money of the lines in their scope (budget, spend), and the
     channel plan's figures behind them (approved maximum, what is left) stay masked. */
  it('/adtech: a Media Buyer and a Performance Marketing Analyst read their line budgets, and the channel plan stays masked', () => {
    const brand = focusBrandId('default');
    const lines = getAdtechSeed('default').lines.filter((l) => l.brandId === brand && l.budget > 0);
    expect(lines.length).toBeGreaterThan(0);
    const currency = ['USD', 'EUR', 'GBP'];
    for (const role of ['Media Buyer', 'Performance Marketing Analyst'] as AppRole[]) {
      mountPage(AdtechPage, '/adtech?tab=budgets', role);
      expect(masks(), role).toBeGreaterThan(0);
      const html = document.body.innerHTML;
      expect(lines.some((line) => currency.some((code) => html.includes(fmtMoney(line.budget, code)))), role).toBe(true);
      cleanup();
    }
    mountPage(AdtechPage, '/adtech?tab=budgets', 'VP of Digital Marketing');
    expect(masks()).toBe(0);
  });

  it('/channels: an Assistant Brand Manager reads the planner with no amount, and a VP with them', () => {
    mountPage(ChannelsPage, '/channels?tab=lines', 'Assistant Brand Manager');
    expect(masks()).toBeGreaterThan(0);
    cleanup();
    mountPage(ChannelsPage, '/channels?tab=lines', 'VP of Digital Marketing');
    expect(masks()).toBe(0);
  });

  it('/attribution: spend is masked for a role with no budget or media view, and the sales it drove are not', () => {
    mountPage(AttributionPage, '/attribution?tab=results', 'SEO Manager');
    expect(masks()).toBeGreaterThan(0);
    expect(screen.getByText('Contribution')).toBeInTheDocument();
    cleanup();
    /* PERF-002: the Performance Marketing Analyst reads media spend, view only. */
    for (const role of ['Performance Marketing Analyst', 'VP of Digital Marketing'] as AppRole[]) {
      mountPage(AttributionPage, '/attribution?tab=results', role);
      expect(masks(), role).toBe(0);
      cleanup();
    }
  });

  it('/connectors: a PR Lead reads results with the budget masked', () => {
    mountPage(ConnectorsPage, '/connectors?tab=channels', 'PR Lead / Corporate Communications Manager');
    const column = screen.getAllByRole('columnheader').findIndex((c) => c.textContent?.includes('Budget'));
    expect(column).toBeGreaterThan(-1);
    const row = screen.getAllByRole('row')[1];
    expect(within(row).getAllByRole('cell')[column].textContent).toContain('Restricted');
  });

  it('/adtech: the Media Buyer keeps the bid controls they work with', () => {
    mountPage(AdtechPage, '/adtech?tab=bids', 'Media Buyer');
    expect(screen.getAllByText('Daily cap').length).toBeGreaterThan(0);
    expect(masks()).toBe(0);
  });
});
