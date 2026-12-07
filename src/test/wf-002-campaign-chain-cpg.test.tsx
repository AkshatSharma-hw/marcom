/**
 * WF-002 and WF-012 on Meridian: the campaign brief → creative → asset → approval →
 * go-live → close-out → learning chain, and the escalated go-live, walked as the people
 * the chain tables name. Each step checks its receiver and the line in their bell.
 *
 * Steps that other walks prove already are named, not repeated: the asset approval
 * (asset-lifecycle-wf004-cpg, dam), the decision facts on APR-011 (approvals-decision-
 * context-cpg) and the clock control (approval-gov-clock-cpg).
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { BlockerLine } from '@/components/marcomm/BlockerLine';
import { routablePeople } from '@/data/enterprise/access';
import {
  escalationAlertsDue, escalationFollowUpsDue, escalationsDue, getApprovalGovSeed, goLiveDecisionNotices, goLiveRequestNotice,
  managerOf, spentApprovalNotices, type QueueRow,
} from '@/data/enterprise/approvalGov';
import { approvalRequestNotice } from '@/data/enterprise/assetNotices';
import {
  BRIEF_COLLECTIONS, LEAD_APPROVAL_WAIT, decisionBlock, getCreativeSeed, moveToConceptBlockers, validateConceptDraft,
  type CreativeBrief, type CreativeConcept,
} from '@/data/enterprise/creative';
import {
  claimsReviewOutcomeNotice, claimsReviewRequestNotice, conceptsReadyNotice, decisionRecordedNotices, resultsInNotices,
} from '@/data/enterprise/creativeNotices';
import { activityStatusOf, taskBlockedNotices, type ExecutionTask } from '@/data/enterprise/execution';
import {
  LEARNING_COLLECTIONS, approveReview, getLearningSeed, learningKpis, reviewApproverFor, reviewOwnerOptions, reviewStatusLine,
  suggestForIntake, type LearningReview,
} from '@/data/enterprise/learning';
import { leadDecisionBlock } from '@/data/enterprise/orgApproval';
import { getPackDB } from '@/data/seed';
import type { AppRole, Approval, CampaignActivity, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { canReachPath } from '@/lib/rbac';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import { GO_LIVE_NOT_READY, transitionBlockReason } from '@/pages/CampaignDetail';
import CreativePage from '@/pages/CreativePage';
import ExecutionPage from '@/pages/ExecutionPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const person = (id: string) => people.find((p) => p.id === id) as (typeof people)[number];
const AT = '2026-10-31T23:59:59Z';

const SILK_HAIR = 'BRD-005';
const PMA = 'STK-O15';
const BM_BPC = 'STK-G08';
const HEAD_OF_BRAND = 'STK-006';
const CREATIVE_LEAD = 'STK-O17';
const COPYWRITER = 'STK-O18';
const DESIGNER = 'STK-O19';
const COUNSEL = 'STK-003';
const CMO = 'STK-001';
const CEO = 'STK-005';
const CAMPAIGN_MANAGER = 'STK-007';
const VP_BRAND = 'STK-O02';
const VP_DIGITAL = 'STK-O03';
const PERF_ANALYST = 'STK-O32';

/* BRF-009, the Product Marketing Associate's Silk Hair relaunch brief on CMP-006. */
const template = getCreativeSeed(PACK).briefs.find((b) => b.brandId === SILK_HAIR) as CreativeBrief;
const BRIEF: CreativeBrief = {
  ...template,
  id: 'BRF-009',
  title: 'Silk Hair Repair Ritual relaunch brief',
  campaignId: 'CMP-006',
  ownerStakeholderId: PMA,
  claimIds: [],
  claimReview: { state: 'Awaiting review' },
  deadline: '2026-12-15',
  stage: 'Draft',
  leadReview: undefined,
  decision: undefined,
};

const bellOf = (recipient: string) => storedRows<Notification>('notifications').filter((n) => n.recipientStakeholderId === recipient);
const briefNow = () => storedRows<CreativeBrief>(BRIEF_COLLECTIONS.briefs).find((b) => b.id === BRIEF.id) as CreativeBrief;
const mountAs = (Page: () => ReactElement | null, path: string, userId: string, brandId?: string, extra?: ReactElement) => {
  localStorage.setItem('marcomm-scope', JSON.stringify(brandId ? { brandId } : {}));
  localStorage.setItem('marcomm-user', userId);
  return mountPage(Page as never, path, person(userId).role as AppRole, extra);
};

beforeAll(() => installPageStubs());
afterEach(() => cleanup());

describe('WF-002 steps 1-2: brief sign-off, on Meridian', () => {
  beforeAll(() => {
    localStorage.clear();
    storeRows(BRIEF_COLLECTIONS.briefs, [BRIEF, ...getCreativeSeed(PACK).briefs]);
  });

  it('runs on Meridian, with the people the chain names', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(person(PMA)).toMatchObject({ role: 'Product Marketing Associate', brandIds: [SILK_HAIR] });
    expect(person(BM_BPC).name).toBe('Brand Manager, Beauty & Personal Care');
  });

  it('1. As Product Marketing Associate, Send for review reaches the Silk Hair Brand Manager, with the due date', async () => {
    mountAs(CreativePage, '/creative?tab=briefs', PMA, SILK_HAIR);
    fireEvent.click(await screen.findByRole('button', { name: BRIEF.title }));
    const dialog = await screen.findByTestId('brief-dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send for review' }));
    await waitFor(() => expect(briefNow().leadReview).toMatchObject({ state: 'Waiting', leadStakeholderId: BM_BPC, submittedBy: PMA }));
    expect(bellOf(BM_BPC)).toContainEqual(expect.objectContaining({
      subjectId: BRIEF.id,
      message: 'BRF-009 Silk Hair Repair Ritual relaunch brief from Product Marketing Associate, Beauty & Personal Care is waiting on your review, due Nov 2.',
    }));
    /* The Head of Brand holds the brand too, but is not the lead it goes to. */
    expect(bellOf(HEAD_OF_BRAND).some((n) => n.subjectId === BRIEF.id)).toBe(false);
  });

  it('1. The list reads "In review", and Move to concept stage waits on the lead', async () => {
    mountAs(CreativePage, '/creative?tab=briefs', PMA, SILK_HAIR);
    const row = (await screen.findByRole('button', { name: BRIEF.title })).closest('tr') as HTMLElement;
    expect(within(row).getByText('In review')).toBeInTheDocument();
    fireEvent.click(within(row).getByRole('button', { name: BRIEF.title }));
    const dialog = await screen.findByTestId('brief-dialog');
    expect(within(dialog).getByTestId('brief-lead-review')).toHaveTextContent('With Brand Manager, Beauty & Personal Care');
    expect(within(dialog).getByRole('button', { name: 'Move to concept stage' })).toBeDisabled();
    expect(within(dialog).queryByRole('button', { name: 'Send for review' })).toBeNull();
    expect(moveToConceptBlockers(briefNow(), [])).toContain(LEAD_APPROVAL_WAIT);
  });

  it('2. As Brand Manager, Beauty & Personal Care: Request changes in Approvals; the author reads the note', async () => {
    expect(leadDecisionBlock(briefNow().leadReview!, HEAD_OF_BRAND)).toMatch(/routed to the Brand Manager/);
    mountAs(ApprovalsInbox, '/approvals', BM_BPC, SILK_HAIR);
    const queue = await screen.findByTestId('lead-queue');
    fireEvent.click(within(queue).getByRole('button', { name: `Request changes ${BRIEF.id}` }));
    const confirm = await screen.findByTestId('decision-confirm');
    fireEvent.change(within(confirm).getByLabelText(/Reason/), { target: { value: 'Add the proof source beside the proof point' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Request changes' }));
    await waitFor(() => expect(briefNow().leadReview?.state).toBe('Changes requested'));
    expect(bellOf(PMA)).toContainEqual(expect.objectContaining({
      message: 'Your brief BRF-009 needs changes from Brand Manager, Beauty & Personal Care: Add the proof source beside the proof point.',
    }));

    cleanup();
    mountAs(CreativePage, '/creative?tab=briefs', PMA, SILK_HAIR);
    fireEvent.click(await screen.findByRole('button', { name: BRIEF.title }));
    expect(within(await screen.findByTestId('brief-dialog')).getByTestId('brief-lead-review'))
      .toHaveTextContent('Sent back by Brand Manager, Beauty & Personal Care');
  });

  it('2. Sent again and approved: the author is told, and Move to concept stage opens', async () => {
    mountAs(CreativePage, '/creative?tab=briefs', PMA, SILK_HAIR);
    fireEvent.click(await screen.findByRole('button', { name: BRIEF.title }));
    fireEvent.click(within(await screen.findByTestId('brief-dialog')).getByRole('button', { name: 'Send for review' }));
    await waitFor(() => expect(briefNow().leadReview?.state).toBe('Waiting'));

    cleanup();
    mountAs(ApprovalsInbox, '/approvals', BM_BPC, SILK_HAIR);
    const queue = await screen.findByTestId('lead-queue');
    fireEvent.click(within(queue).getByRole('button', { name: `Approve ${BRIEF.id}` }));
    fireEvent.click(within(await screen.findByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(briefNow().leadReview?.state).toBe('Approved'));
    expect(bellOf(PMA)).toContainEqual(expect.objectContaining({
      message: 'Your brief BRF-009 was approved by Brand Manager, Beauty & Personal Care on Oct 31, 2026.',
    }));
    expect(moveToConceptBlockers(briefNow(), [])).toEqual([]);
  });

  it('4. Move to concept stage tells the brand\'s Creative Lead, Copywriter and Graphic Designer', async () => {
    mountAs(CreativePage, '/creative?tab=briefs', PMA, SILK_HAIR);
    fireEvent.click(await screen.findByRole('button', { name: BRIEF.title }));
    const dialog = await screen.findByTestId('brief-dialog');
    expect(within(dialog).queryByRole('button', { name: 'Send for review' })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to concept stage' }));
    await waitFor(() => expect(briefNow().stage).toBe('Concept'));
    for (const id of [CREATIVE_LEAD, COPYWRITER, DESIGNER]) {
      expect(bellOf(id), id).toContainEqual(expect.objectContaining({
        message: 'BRF-009 Silk Hair Repair Ritual relaunch brief is ready for concepts, due Dec 15.',
      }));
    }
  });

  it('5. As Copywriter, a copy-only concept needs no file, and the Creative Lead hears it is ready to test', async () => {
    expect(validateConceptDraft({ headline: 'Shine that lasts', rationale: 'One wash', fileName: '', assetId: '', copyOnly: true })).toEqual({});
    expect(validateConceptDraft({ headline: 'Shine that lasts', rationale: 'One wash', fileName: '', assetId: '' }).fileName).toBeTruthy();

    mountAs(CreativePage, `/creative?tab=concepts&brief=${BRIEF.id}`, COPYWRITER, SILK_HAIR);
    fireEvent.click((await screen.findAllByRole('button', { name: /Add concept/ }))[0]);
    const dialog = await screen.findByTestId('concept-dialog');
    fireEvent.click(within(dialog).getByLabelText('Copy only (no image or file)'));
    fireEvent.change(within(dialog).getByLabelText('Headline *'), { target: { value: 'Shine that lasts' } });
    fireEvent.change(within(dialog).getByLabelText('Rationale *'), { target: { value: 'One wash, salon shine.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save concept' }));
    await waitFor(() =>
      expect(storedRows<CreativeConcept>(BRIEF_COLLECTIONS.concepts).some((c) => c.briefId === BRIEF.id && c.copyOnly)).toBe(true),
    );
    expect(bellOf(CREATIVE_LEAD)).toContainEqual(expect.objectContaining({ message: '1 concept on BRF-009 is ready to test.' }));
    /* The count follows: a second concept rewrites the same line. */
    const second = conceptsReadyNotice(BRIEF, 2, people, COPYWRITER, AT);
    expect(second).toMatchObject({ recipientStakeholderId: CREATIVE_LEAD, message: '2 concepts on BRF-009 are ready to test.' });
    expect(second?.id).toBe(bellOf(CREATIVE_LEAD).find((n) => n.message.startsWith('1 concept'))?.id);
  });
});

describe('WF-002 steps 3, 6-9: claims, results, decision and the asset, in the chain table\'s words', () => {
  it('3. Claims Counsel hears a brief needs a claims review; the owner hears the outcome', () => {
    const withClaim = { ...BRIEF, claimIds: ['CLM-007'] };
    expect(claimsReviewRequestNotice(withClaim, COUNSEL, PMA, AT)).toMatchObject({
      recipientStakeholderId: COUNSEL, message: 'BRF-009 needs a claims review (CLM-007).',
    });
    expect(claimsReviewRequestNotice({ ...BRIEF, claimIds: [] }, COUNSEL, PMA, AT)).toBeNull();
    const counsel = { id: COUNSEL, name: person(COUNSEL).name };
    expect(claimsReviewOutcomeNotice(withClaim, 'Cleared', counsel, '', AT)?.message).toBe('Claims on BRF-009 cleared by Claims Counsel, Enterprise Legal.');
    const hearth = { ...BRIEF, id: 'BRF-003', title: 'Hearth Tea club value', ownerStakeholderId: CAMPAIGN_MANAGER };
    expect(claimsReviewOutcomeNotice(hearth, 'Sent back', counsel, 'Cite the club pack price study', AT)).toMatchObject({
      recipientStakeholderId: CAMPAIGN_MANAGER, message: 'Claims on BRF-003 Hearth Tea club value were sent back: Cite the club pack price study.',
    });
  });

  it('6. Results in: the brief owner and the Creative Lead', () => {
    const notices = resultsInNotices({ id: 'CTS-004', briefId: BRIEF.id }, BRIEF, 'Shine that lasts', people, 'STK-X', AT);
    expect(notices.map((n) => n.recipientStakeholderId)).toEqual([PMA, CREATIVE_LEAD]);
    expect(notices[0].message).toBe('CTS-004 results are in: Shine that lasts leads.');
  });

  it('7. The decision waits for results, and then tells the owner, the Copywriter and the Graphic Designer', () => {
    const concepts = [{ id: 'CON-X', briefId: BRIEF.id }];
    const atConcept = { ...BRIEF, stage: 'Concept' as const };
    expect(decisionBlock(atConcept, concepts, [{ id: 'CTS-004', briefId: BRIEF.id, status: 'Running' }])).toBe('Wait for CTS-004 results.');
    expect(decisionBlock(atConcept, concepts, [{ id: 'CTS-004', briefId: BRIEF.id, status: 'Results in' }])).toBeNull();
    const notices = decisionRecordedNotices(BRIEF, 'Shine that lasts', { id: CREATIVE_LEAD, name: person(CREATIVE_LEAD).name }, people, AT);
    expect(notices.map((n) => n.recipientStakeholderId)).toEqual([PMA, COPYWRITER, DESIGNER]);
    expect(notices[0].message).toBe('Creative Lead, Enterprise Marketing chose Shine that lasts on BRF-009; produce the asset.');
  });

  it('8. A claim-bearing master: the Creative Lead hears of the full review, the VP of the first signature', () => {
    const base = { reviewId: 'REV-9', assetId: 'AST-021', filename: 'g4-silk-one-wash-key-visual.jpg', brandName: 'Silk Hair', submitterName: person(DESIGNER).name, dueAt: '2026-11-02T12:00:00Z', at: AT };
    expect(approvalRequestNotice({ ...base, recipientId: CREATIVE_LEAD, claimStep: { kind: 'full review' } }).message)
      .toBe('g4-silk-one-wash-key-visual.jpg (AST-021) was submitted for full review by Graphic Designer, Enterprise Marketing, due Nov 2.');
    expect(approvalRequestNotice({ ...base, recipientId: VP_BRAND, claimStep: { kind: 'signed', signerName: person(CREATIVE_LEAD).name } }).message)
      .toBe('AST-021 signed by Creative Lead, Enterprise Marketing; waiting on your decision.');
  });
});

describe('WF-002 step 10: a blocked task reaches the campaign and the Calendar', () => {
  beforeAll(() => localStorage.clear());

  it('the activity status follows the task, In approval reading In Progress', () => {
    expect(activityStatusOf('To do')).toBe('Planned');
    expect(activityStatusOf('In progress')).toBe('In Progress');
    expect(activityStatusOf('In approval')).toBe('In Progress');
    expect(activityStatusOf('Blocked')).toBe('Blocked');
    expect(activityStatusOf('Done')).toBe('Completed');
  });

  it('as Campaign Manager, moving "Multi-buy season social" to Blocked asks why, and CMP-001\'s activity reads Blocked', async () => {
    mountAs(ExecutionPage, '/execution?tab=board&campaign=CMP-001', CAMPAIGN_MANAGER);
    const trigger = await screen.findByRole('combobox', { name: 'Move Multi-buy season social to' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'Blocked' }));
    const confirm = await screen.findByTestId('decision-confirm');
    expect(confirm).toHaveTextContent('What is blocking it?');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Mark blocked' }));
    expect(storedRows<ExecutionTask>('execution.tasks').find((t) => t.id === 'TSK-001')?.status ?? 'In progress').toBe('In progress');
    fireEvent.change(within(confirm).getByLabelText(/What is blocking it/), { target: { value: 'Creative for the festive burst is not approved' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Mark blocked' }));
    await waitFor(() => expect(storedRows<ExecutionTask>('execution.tasks').find((t) => t.id === 'TSK-001')?.status).toBe('Blocked'));
    /* The Calendar and the campaign page read this one live row. */
    expect(storedRows<CampaignActivity>('campaignActivities').find((a) => a.id === 'ACT-003')?.status).toBe('Blocked');
  });

  it('the owners hear "<task> on <campaign> is blocked: <reason>", never the mover', () => {
    const campaign = db.campaigns.find((c) => c.id === 'CMP-001')!;
    const task = { id: 'TSK-001', title: 'Multi-buy season social', ownerStakeholderId: CAMPAIGN_MANAGER };
    const [notice] = taskBlockedNotices({ task, campaign, reason: 'Creative is not approved', actorStakeholderId: 'STK-G09', at: AT });
    expect(notice).toMatchObject({
      recipientStakeholderId: CAMPAIGN_MANAGER,
      message: 'Multi-buy season social on Sparkle Dish Multi-buy Season — India is blocked: Creative is not approved.',
    });
    /* CAMP-007: CMP-001 is owned by Brand Manager, Home Care, who hears when the task owner blocks it. */
    expect(taskBlockedNotices({ task, campaign, reason: 'x', actorStakeholderId: CAMPAIGN_MANAGER, at: AT }).map((n) => n.recipientStakeholderId)).toEqual(['STK-G09']);
    expect(taskBlockedNotices({ task: { ...task, ownerStakeholderId: 'STK-G09' }, campaign, reason: 'x', actorStakeholderId: 'STK-G09', at: AT })).toEqual([]);
  });
});

describe('WF-002 step 11 and WF-012 step 1: the go-live is asked for only when it could go live', () => {
  const ready = { startDate: '2027-01-11', endDate: '2027-05-31', hasPendingApproval: false, approvalRouteAvailable: true };

  it('needs a focus area, a product and a KPI, and the brief sign-off closed', () => {
    expect(transitionBlockReason('Planned', 'In Approval', { ...ready, focusAreaMissing: true })).toBe(GO_LIVE_NOT_READY);
    expect(transitionBlockReason('Planned', 'In Approval', { ...ready, productLinkMissing: true })).toBe(GO_LIVE_NOT_READY);
    expect(transitionBlockReason('Planned', 'In Approval', { ...ready, kpiMissing: true })).toBe(GO_LIVE_NOT_READY);
    expect(GO_LIVE_NOT_READY).toBe('Set a focus area, product and KPI before asking for approval');
    expect(transitionBlockReason('Planned', 'In Approval', { ...ready, openBriefSignOffId: 'APR-002' }))
      .toBe('Blocked: the brief sign-off APR-002 is still open');
    expect(transitionBlockReason('Planned', 'In Approval', ready)).toBeNull();
  });

  it('the CMO is told it waits on them, with the due date', () => {
    const campaign = db.campaigns.find((c) => c.id === 'CMP-002')!;
    expect(goLiveRequestNotice({ approvalId: 'APR-035', campaign, approverId: CMO, dueAt: '2026-11-01T23:59:59Z', at: AT })).toMatchObject({
      recipientStakeholderId: CMO,
      subjectEntity: 'Approval',
      message: 'Glow Pure Lightweight Serum Launch — India (CMP-002) is waiting on your go-live approval, due Nov 1, 2026.',
    });
  });
});

describe('WF-012 and AGOV-002: escalation after the SLA', () => {
  const gov = getApprovalGovSeed(PACK);
  const nameOf = (id: string) => person(id)?.name ?? id;

  it('AGOV-002: a one-brand Brand Manager escalates to the Head of Brand, the Head of Brand to the CMO', () => {
    expect(managerOf(BM_BPC, people)?.id).toBe(HEAD_OF_BRAND);
    expect(managerOf('STK-G09', people)?.id).toBe(HEAD_OF_BRAND);
    expect(managerOf(HEAD_OF_BRAND, people)?.id).toBe(CMO);
    expect(managerOf(CMO, people)?.id).toBe(CEO);

    const row = {
      id: 'EXA-T', source: 'Execution', subjectEntity: 'Asset', subjectId: 'AST-010', title: 'silk-hair-salon-routine.mp4', brandId: SILK_HAIR,
      campaignId: '', route: 'Single approver', approverStakeholderId: BM_BPC, open: true, paused: false, stepKind: null,
      requestedAt: '2026-10-29T00:00:00Z', dueAt: '2026-10-30T00:00:00Z',
    } as unknown as QueueRow;
    const [escalation] = escalationsDue([row], [], [], people, Date.parse(AT));
    expect(escalation).toMatchObject({ fromStakeholderId: BM_BPC, toStakeholderId: HEAD_OF_BRAND });
    const [told] = escalationFollowUpsDue([escalation], [row], [], nameOf, () => undefined);
    expect(told).toMatchObject({
      recipientStakeholderId: BM_BPC, message: 'silk-hair-salon-routine.mp4 was escalated to Head of Brand, Meridian after the SLA.',
    });
  });

  it('WF-012 step 2: CMP-002 past SLA with the CMO goes to the Chief Executive; the CMO and the owner hear where', () => {
    const escalation = gov.escalations.find((e) => e.rowId === 'APR-011')!;
    expect(escalation).toMatchObject({ fromStakeholderId: CMO, toStakeholderId: CEO });
    const row = { id: 'APR-011', open: true, subjectEntity: 'Campaign' as const, subjectId: 'CMP-002' };
    const [alert] = escalationAlertsDue([escalation], [row], [], nameOf);
    expect(alert).toMatchObject({
      recipientStakeholderId: CEO,
      message: 'CMP-002 go-live sign-off is past SLA with Chief Marketing Officer, Meridian. It is escalated to you.',
      at: escalation.raisedAt,
    });
    const follow = escalationFollowUpsDue([escalation], [row], db.notifications, nameOf, () => CAMPAIGN_MANAGER);
    /* The CMO's seeded note already says it, so only the owner is told now. */
    expect(db.notifications.find((n) => n.id === 'NTF-010')?.message).toBe('CMP-002 go-live was escalated to Chief Executive, Meridian Consumer Group after the SLA.');
    expect(follow).toEqual([expect.objectContaining({
      recipientStakeholderId: CAMPAIGN_MANAGER, message: 'CMP-002 go-live was escalated to Chief Executive, Meridian Consumer Group after the SLA.',
    })]);
  });

  it('WF-012 step 3: the decision tells the CMO and the owner, in the chain table\'s words', () => {
    const campaign = db.campaigns.find((c) => c.id === 'CMP-002')!;
    const notices = goLiveDecisionNotices({
      approvalId: 'APR-011', campaign, decision: 'Approved', decider: { id: CEO, role: 'Executive', title: 'Chief Executive' },
      escalatedFromId: CMO, comment: 'Launch once stability passes.', at: AT,
    });
    expect(notices.map((n) => [n.recipientStakeholderId, n.message])).toEqual([
      [CMO, 'Chief Executive approved CMP-002 go-live (escalated from you).'],
      [CAMPAIGN_MANAGER, 'CMP-002 Glow Pure Lightweight Serum Launch — India was approved by the Chief Executive on Oct 31, 2026.'],
    ]);
    /* With no escalation the CMO decides, and the owner hears it. */
    const direct = goLiveDecisionNotices({ approvalId: 'APR-035', campaign, decision: 'Approved', decider: { id: CMO, role: 'CMO', title: 'Chief Marketing Officer' }, comment: '', at: AT });
    expect(direct.map((n) => n.message)).toEqual(['Chief Marketing Officer approved go-live of Glow Pure Lightweight Serum Launch — India on Oct 31, 2026.']);
    expect(spentApprovalNotices('APR-011', { entity: 'Campaign', id: 'CMP-002' }, db.notifications)).toContain('NTF-010');
  });

  it('WF-012 Check: as Chief Executive, approving APR-011 once APR-002 is signed tells the CMO and the Campaign Manager, and the CMO\'s escalation notice is gone', async () => {
    localStorage.clear();
    storeRows('approvals', db.approvals.map((a): Approval => (a.id === 'APR-002' ? { ...a, status: 'Approved' } : a)));
    mountAs(ApprovalsInbox, '/approvals', CEO);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve: Glow Pure Lightweight Serum Launch — India' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.queryByTestId('decision-blocked')).toBeNull();
    fireEvent.change(dialog.getByLabelText('Comment (required)'), { target: { value: 'Go once stability passes on Dec 18.' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(storedRows<Approval>('approvals').find((a) => a.id === 'APR-011')?.status).toBe('Approved'));
    expect(bellOf(CMO).map((n) => n.message)).toContain('Chief Executive approved CMP-002 go-live (escalated from you).');
    expect(bellOf(CAMPAIGN_MANAGER).map((n) => n.message))
      .toContain('CMP-002 Glow Pure Lightweight Serum Launch — India was approved by the Chief Executive on Oct 31, 2026.');
    expect(storedRows<Notification>('notifications').some((n) => n.id === 'NTF-010')).toBe(false);
  });

  it('WF-012 step 4: the at-risk line on the Command center opens the campaign, not an approval that waits on someone else', () => {
    const blocker = { reason: 'awaiting Go-live sign-off', ownerName: 'Chief Marketing Officer, Meridian', ageDays: 4, slaBreached: true, approvalId: 'APR-011' };
    mountAs(() => <BlockerLine blocker={blocker as never} href="/campaigns/CMP-002" />, '/dashboard', 'STK-G03');
    expect(screen.getByRole('link')).toHaveAttribute('href', '/campaigns/CMP-002');
  });
});

describe('WF-002 steps 12-13 and LRN-003, LRN-005: the lesson waits for its VP before it feeds planning', () => {
  const seed = getLearningSeed(PACK);

  it('the fresh seed reads Published 23, Awaiting 5', () => {
    const kpis = learningKpis(seed.reviews, seed.playbooks, []);
    expect([kpis.published, kpis.awaitingApproval]).toEqual([23, 5]);
  });

  it('routes each author to their VP or head, and the Owner field offers no one above the author', () => {
    expect(reviewApproverFor(person(HEAD_OF_BRAND), people)?.id).toBe(VP_BRAND);
    expect(reviewApproverFor(person(BM_BPC), people)?.id).toBe(HEAD_OF_BRAND);
    expect(reviewApproverFor(person(CAMPAIGN_MANAGER), people)?.id).toBe(CMO);
    expect(reviewApproverFor(person(VP_BRAND), people)?.id).toBe(CMO);
    expect(reviewApproverFor(person(PERF_ANALYST), people)?.id).toBe(VP_DIGITAL);
    const owners = reviewOwnerOptions(person(HEAD_OF_BRAND), people).map((p) => p.id);
    expect(owners[0]).toBe(HEAD_OF_BRAND);
    expect(owners).not.toContain(CMO);
    expect(owners).toContain(BM_BPC);
    expect(reviewOwnerOptions(person(BM_BPC), people).map((p) => p.id)).not.toContain(HEAD_OF_BRAND);
  });

  it('LRN-005: the Performance Marketing Analyst opens /learning', () => {
    expect(canReachPath('Performance Marketing Analyst' as AppRole, '/learning')).toBe(true);
  });

  it('13. As Head of Brand submit; it counts only as awaiting, is not in intake, and the VP of Brand approves it from Approvals', async () => {
    localStorage.clear();
    const submitted: LearningReview = {
      ...seed.reviews.find((r) => r.status === 'Approved')!,
      id: 'PLR-030',
      title: 'Silk Hair relaunch lessons',
      status: 'Submitted',
      approvedBy: undefined,
      approvedOn: undefined,
      ownerStakeholderId: HEAD_OF_BRAND,
      submittedBy: HEAD_OF_BRAND,
      approverStakeholderId: VP_BRAND,
    };
    const all = [...seed.reviews, submitted];
    expect(learningKpis(all, seed.playbooks, [])).toMatchObject({ published: 23, awaitingApproval: 6 });
    expect(suggestForIntake(all, submitted.tags.focusArea[0], submitted.tags.channel[0]).map((r) => r.id)).not.toContain('PLR-030');
    expect(reviewStatusLine(submitted, nameOf)).toBe('Submitted · waiting on VP of Brand, Meridian');
    /* Nobody else decides it, the CMO included. */
    expect(approveReview(submitted, 'CMO', CMO).ok).toBe(false);

    storeRows(LEARNING_COLLECTIONS.reviews, all);
    mountAs(ApprovalsInbox, '/approvals', VP_BRAND);
    const queue = await screen.findByTestId('lead-queue');
    fireEvent.click(within(queue).getByRole('button', { name: 'Approve PLR-030' }));
    fireEvent.click(within(await screen.findByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(storedRows<LearningReview>(LEARNING_COLLECTIONS.reviews).find((r) => r.id === 'PLR-030')?.status).toBe('Approved'));
    expect(bellOf(HEAD_OF_BRAND).map((n) => n.message))
      .toContain('Your review PLR-030 was approved by VP of Brand, Meridian and is now in the learning base.');
    const after = storedRows<LearningReview>(LEARNING_COLLECTIONS.reviews);
    expect(learningKpis(after, seed.playbooks, [])).toMatchObject({ published: 24, awaitingApproval: 5 });
    expect(suggestForIntake(after, submitted.tags.focusArea[0], submitted.tags.channel[0]).map((r) => r.id)).toContain('PLR-030');
  });
});

function nameOf(id: string): string {
  return person(id)?.name ?? id;
}
