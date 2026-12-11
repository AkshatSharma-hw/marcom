/**
 * XC-001 (Meridian, cpg), the part left after the first round: every hand-off and decision
 * below returns an event naming its routing row, and the bell item its env hook writes
 * reaches the scoped approver or requester, never the person who acted.
 *
 *   submitBrief, submitAsset, decideAssetReview, submitPost, approveRequest,
 *   integrations approveChange / rejectChange, AI context source and output decisions,
 *   market sizing and proposal decisions, decideConfigChange.
 *
 * Identities: the cpg pack's own people (Copywriter, Creative Lead, Social Media
 * Specialist and Manager, the Chief Executive as HR, Claims Counsel as security, the
 * Marketing Technology Admin, the Legal/Compliance Reviewer); synthetic ids where a rule
 * reads only the ids on the record.
 */

import { describe, expect, it, vi } from 'vitest';

import { focusBrandId, seededHeldScope } from '@/data/enterprise/access';
import { socialAccountIdsOf } from '@/data/enterprise/accessProfiles';
import {
  ACCESS_OWNER_ROLE, HR_ROLE, SECURITY_ROLE, approveRequest, decidedNotices, getAccessSeed, holdersOf, type AccessRequest,
} from '@/data/enterprise/accessReview';
import { everyone } from '@/data/enterprise/accessUsers';
import {
  AI_OUTPUT_NOTICE_PREFIX, AI_SOURCE_NOTICE_PREFIX, DATA_GOVERNANCE_ROLE, REMOVAL_APPROVER_ROLES, assistantAccess, decideListing, decideOutput,
  getAiContextSeed, outputDecisionNotice, sourceDecisionNotices, type ContextSource,
} from '@/data/enterprise/aiContext';
import { ASSET_DECISION_PREFIX, ASSET_REQUEST_PREFIX, approvalRequestNotice, reviewDecisionNotices } from '@/data/enterprise/assetNotices';
import { reviewWaitsOn } from '@/data/enterprise/assetRegister';
import { submitBrief } from '@/data/enterprise/creative';
import { BRIEF_NOTICE_PREFIX, briefReviewRequestNotice } from '@/data/enterprise/creativeNotices';
import { brandApproverOf, decideAssetReview, submitAsset, type AssetReview } from '@/data/enterprise/dam';
import {
  CHANGE_DECIDED_NOTICE_PREFIX, approveChange, changeDecidedNotice, getIntegrationsSeed, rejectChange, type ChangeRequest,
} from '@/data/enterprise/integrations';
import {
  PROPOSAL_NOTICE_PREFIX, SIZING_NOTICE_PREFIX, approveProposal, approveSizing, getMarketSeed, proposalDecidedNotice, rejectProposal,
  sizingApprovedNotice, type FigureProposal, type SizingModel,
} from '@/data/enterprise/market';
import {
  CONFIG_NOTICE_PREFIX, configApprovedNotices, configRejectedNotice, decideConfigChange, type ConfigChange,
} from '@/data/enterprise/orgApproval';
import { POST_NOTICE_PREFIX, getSocialSeed, postSubmittedNotice, submitPost } from '@/data/enterprise/social';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, TODAY } from '@/data/selectors/campaignSelectors';
import type { AppRole, Notification } from '@/data/types';
import { noticeRoute, toldFor, whoGetsTold, type DecisionEvent } from '@/lib/notify';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));

const PACK = 'cpg' as const;
const db = getPackDB(PACK);
const allBrands = db.brands.map((b) => b.id);
/* The people the routing rules read, each with the brands the directory holds them to. */
const people = everyone(PACK).map((p) => ({ ...p, brandIds: [...(seededHeldScope(p.id, PACK).brandIds ?? allBrands)] }));
const heldBy = (role: string) => {
  const found = people.find((p) => p.role === role);
  if (!found) throw new Error(`No ${role} on Meridian`);
  return found;
};
const brand = focusBrandId(PACK);

/** The event names a row of the routing table, and that row says who it tells. */
function expectRow(event: DecisionEvent | undefined, notice: string, kind: DecisionEvent['kind'], actorId: string) {
  expect(event).toMatchObject({ notice, kind, actorId });
  const told = event && toldFor(event);
  expect(told, notice).toBeDefined();
  expect(told?.who).toBeTruthy();
}

/** Each bell item lands with someone, never the person who acted, and carries the row's prefix. */
function expectReceivers(notices: readonly (Notification | null)[], prefix: string, actorId: string, expected: readonly string[]) {
  const written = notices.filter((n): n is Notification => n !== null);
  const to = written.map((n) => n.recipientStakeholderId);
  expect(to).not.toContain(actorId);
  expect(to.sort()).toEqual([...expected].sort());
  for (const n of written) {
    expect(n.id.startsWith(prefix), n.id).toBe(true);
    expect(n.read).toBe(false);
  }
}

describe('XC-001: the rows the remaining decisions name are on "Who gets told"', () => {
  it('lists each new row once, with its event and who it tells', () => {
    const lines = whoGetsTold();
    for (const prefix of [CHANGE_DECIDED_NOTICE_PREFIX, AI_SOURCE_NOTICE_PREFIX, AI_OUTPUT_NOTICE_PREFIX, SIZING_NOTICE_PREFIX, PROPOSAL_NOTICE_PREFIX, CONFIG_NOTICE_PREFIX]) {
      expect(lines.some((l) => l.prefixes.includes(prefix)), prefix).toBe(true);
    }
    expect(lines).toContainEqual(expect.objectContaining({ page: 'Integrations', who: 'The person who raised the change' }));
    expect(lines).toContainEqual(expect.objectContaining({ page: 'Market intelligence', who: 'The person who proposed it' }));
    expect(new Set(lines.map((l) => `${l.page}|${l.event}`)).size).toBe(lines.length);
  });
});

describe('XC-001: creative, assets and social hand-offs', () => {
  it('submitBrief: waits on the Creative Lead, who is told; the Copywriter is not', () => {
    const writer = heldBy('Copywriter');
    const result = submitBrief({ id: 'BRF-T', brandId: brand, stage: 'Draft' }, { ...writer, agencyCampaignIds: null }, people, DEMO_NOW_ISO);
    if (result.ok === false) throw new Error(result.error);
    expectRow(result.event, BRIEF_NOTICE_PREFIX, 'waiting', writer.id);
    expect(result.event.subjectId).toBe('BRF-T');
    const lead = heldBy('Creative Lead');
    expect(result.leadReview.leadStakeholderId).toBe(lead.id);
    const notice = briefReviewRequestNotice({ id: 'BRF-T', title: 'Test brief', brandId: brand, ownerStakeholderId: writer.id }, result.leadReview, writer.name);
    expectReceivers([notice], BRIEF_NOTICE_PREFIX, writer.id, [lead.id]);
    expect(noticeRoute(notice, 'Creative Lead' as AppRole)).toBe('/approvals');
  });

  it('submitAsset: a no-claim asset waits on the brand\'s Brand Manager, who is told', () => {
    const designer = heldBy('Graphic Designer');
    const manager = brandApproverOf(brand, people, designer.id);
    expect(manager).toBeDefined();
    const asset = { id: 'AST-T', name: 'test.png', brandId: brand, version: 1, claimIds: [], markets: [], channelKinds: [] };
    const made = submitAsset(asset as never, { claimIds: [], citedRuleIds: [], usageTags: [], marketIds: [], personaIds: [], copy: '' }, { rules: [], claims: [] } as never, designer.id, DEMO_NOW_ISO, { brandApproverId: manager?.id });
    expectRow(made.event, ASSET_REQUEST_PREFIX, 'waiting', designer.id);
    const [next] = reviewWaitsOn(made.review, asset, people, [designer.id]);
    expect(next.stakeholderId).toBe(manager?.id);
    const notice = approvalRequestNotice({
      reviewId: 'REV-T', assetId: asset.id, filename: asset.name, brandName: 'Brand', submitterName: designer.name,
      recipientId: next.stakeholderId, dueAt: DEMO_NOW_ISO, at: DEMO_NOW_ISO,
    });
    expectReceivers([notice], ASSET_REQUEST_PREFIX, designer.id, [manager?.id ?? '']);
  });

  it('submitAsset: with a claim, the Creative Lead who submitted it is never the one asked to sign', () => {
    const lead = heldBy('Creative Lead');
    const asset = { id: 'AST-C', brandId: brand, version: 1, claimIds: ['CLM-T'], markets: [], channelKinds: [] };
    const review = { signOffs: [], conflicts: [] } as Pick<AssetReview, 'signOffs' | 'conflicts'>;
    /* Without the exclusion the narrowest Creative Lead would be the submitter themself. */
    const [asked] = reviewWaitsOn(review, asset, people, [lead.id]);
    expect(asked.role).toBe('Creative Lead');
    expect(asked.stakeholderId).not.toBe(lead.id);
  });

  it('decideAssetReview: a release tells the uploader and the brand owner, never the decider; a signature asks the next signer', () => {
    const uploader = heldBy('Graphic Designer');
    const manager = brandApproverOf(brand, people, uploader.id);
    const review = {
      id: 'REV-T', assetId: 'AST-T', version: 1, route: 'Fast track', reason: '', conflicts: [], state: 'In review',
      submittedOn: DEMO_NOW_ISO, submittedByStakeholderId: uploader.id, decidedOn: '', decidedByStakeholderId: '', note: '',
      approverStakeholderId: manager?.id,
    } as unknown as AssetReview;
    const released = decideAssetReview(review, { claimIds: [], uploadedByStakeholderId: uploader.id }, 'Approved', { id: manager?.id ?? '', role: 'Brand Manager' as AppRole }, '');
    if (released.ok === false) throw new Error(released.error);
    expectRow(released.event, ASSET_DECISION_PREFIX, 'decided', manager?.id ?? '');
    const notices = reviewDecisionNotices({
      reviewId: review.id, assetId: review.assetId, decision: 'Approved', deciderId: manager?.id ?? '', deciderName: 'Brand Manager',
      note: '', uploaderIds: [uploader.id], brandOwnerId: manager?.id, at: DEMO_NOW_ISO,
    });
    /* The brand owner decided it, so only the uploader is told. */
    expectReceivers(notices, ASSET_DECISION_PREFIX, manager?.id ?? '', [uploader.id]);

    const lead = heldBy('Creative Lead');
    const signed = decideAssetReview({ ...review, approverStakeholderId: undefined }, { claimIds: ['CLM-T'], uploadedByStakeholderId: uploader.id }, 'Approved', { id: lead.id, role: 'Creative Lead' as AppRole }, '');
    if (signed.ok === false) throw new Error(signed.error);
    expect(signed.released).toBe(false);
    expectRow(signed.event, ASSET_REQUEST_PREFIX, 'waiting', lead.id);
    expect(signed.event.outcome).toBe('Signed');
    const [next] = reviewWaitsOn({ ...review, ...signed.patch }, { brandId: brand, claimIds: ['CLM-T'] }, people, [uploader.id, lead.id]);
    expect(next.role).toBe('VP of Brand');
    expect(next.stakeholderId).toBeTruthy();
    expect([uploader.id, lead.id]).not.toContain(next.stakeholderId);
  });

  it('submitPost: waits on the Social Media Manager, who is told; the specialist is not', () => {
    const specialist = heldBy('Social Media Specialist');
    const accountIds = socialAccountIdsOf(specialist.id, PACK);
    const account = getSocialSeed(PACK).accounts.find((a) => a.id === accountIds[0]);
    if (!account) throw new Error('The specialist holds no account');
    const post = { id: 'SPO-T', brandId: account.brandId, status: 'Draft' as const, accountId: account.id };
    const result = submitPost(post, { ...specialist, accountIds }, people, DEMO_NOW_ISO);
    if (result.ok === false) throw new Error(result.error);
    expectRow(result.event, POST_NOTICE_PREFIX, 'waiting', specialist.id);
    const leadReview = result.patch.leadReview;
    if (!leadReview) throw new Error('no lead review');
    const manager = heldBy('Social Media Manager');
    expect(leadReview.leadStakeholderId).toBe(manager.id);
    const notice = postSubmittedNotice({ id: post.id, brandId: post.brandId, copy: 'A test post for the calendar', scheduledAt: DEMO_NOW_ISO, leadReview }, specialist.name);
    expectReceivers([notice], POST_NOTICE_PREFIX, specialist.id, [manager.id]);
  });
});

describe('XC-001: access requests', () => {
  const access = getAccessSeed(PACK);
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? id;
  const names = { nameOf, scopeOf: () => 'a scope', at: DEMO_NOW_ISO, pack: PACK };
  const open = access.requests.find((r) => r.status === 'Awaiting HR' && r.kind === undefined) as AccessRequest;

  it('approveRequest by HR waits on security: each security holder and the raiser are told, never HR', () => {
    expect(open).toBeDefined();
    const [hr] = holdersOf(HR_ROLE, PACK).filter((p) => p.id !== open.raisedBy && p.id !== open.forUserId);
    const { patch, event } = approveRequest(open, hr.id);
    expect(patch.status).toBe('Awaiting security');
    expectRow(event, 'NTF-ARQ-', 'waiting', hr.id);
    const after = { ...open, ...patch };
    const security = holdersOf(SECURITY_ROLE, PACK).map((p) => p.id).filter((id) => id !== open.raisedBy && id !== open.forUserId);
    expectReceivers(decidedNotices(after, names), 'NTF-ARQ-', hr.id, [...security, open.raisedBy].filter((id) => id !== hr.id));
  });

  it('the last approval tells the person, the raiser and the Platform Admin, never the approver', () => {
    const waiting = { ...open, status: 'Awaiting security' as const, hrBy: 'HR-T' };
    const [security] = holdersOf(SECURITY_ROLE, PACK).filter((p) => p.id !== open.raisedBy && p.id !== open.forUserId);
    const { patch, event } = approveRequest(waiting, security.id);
    expect(patch.status).toBe('Approved');
    expectRow(event, 'NTF-ARQ-', 'decided', security.id);
    const admins = holdersOf(ACCESS_OWNER_ROLE, PACK).map((p) => p.id);
    const expected = [...new Set([open.forUserId, open.raisedBy, ...admins])].filter((id) => id !== security.id);
    expectReceivers(decidedNotices({ ...waiting, ...patch }, names), 'NTF-ARQ-', security.id, expected);
    /* An approver who is also told by role (a Platform Admin approving) is still left out. */
    const [admin] = holdersOf(ACCESS_OWNER_ROLE, PACK);
    const byAdmin = approveRequest(waiting, admin.id);
    const told = decidedNotices({ ...waiting, ...byAdmin.patch }, names).map((n) => n.recipientStakeholderId);
    expect(told).not.toContain(admin.id);
  });
});

describe('XC-001: integrations change control', () => {
  const seed = getIntegrationsSeed(PACK);
  const change = seed.changes.find((c) => c.status === 'Pending approval') as ChangeRequest;
  const mapping = seed.mappings.find((m) => m.connectorId === change.connectorId) ?? { version: 1 };
  const decider = 'STK-DECIDER';

  it('approveChange and rejectChange name the decided-change row; the raiser is told, the decider is not', () => {
    expect(change).toBeDefined();
    expect(change.raisedBy).toBeTruthy();
    const approved = approveChange(change, mapping, decider, 'Fine');
    expectRow(approved.event, CHANGE_DECIDED_NOTICE_PREFIX, 'decided', decider);
    const yes = changeDecidedNotice({ change, connectorName: 'Feed', event: approved.event, deciderName: 'VP', note: 'Fine', at: DEMO_NOW_ISO });
    expectReceivers([yes], CHANGE_DECIDED_NOTICE_PREFIX, decider, [change.raisedBy]);
    expect(yes?.message).toMatch(/approved and deployed by VP/);

    const rejected = rejectChange(change, decider, 'Not before the launch.');
    expect(rejected.change.status).toBe('Rejected');
    expectRow(rejected.event, CHANGE_DECIDED_NOTICE_PREFIX, 'decided', decider);
    const no = changeDecidedNotice({ change, connectorName: 'Feed', event: rejected.event, deciderName: 'VP', note: 'Not before the launch.', at: DEMO_NOW_ISO });
    expectReceivers([no], CHANGE_DECIDED_NOTICE_PREFIX, decider, [change.raisedBy]);
    expect(no?.message).toBe(`${change.id} (${change.kind.toLowerCase()} on Feed) was rejected by VP: Not before the launch.`);
    expect(noticeRoute(no as Notification, 'Platform Admin' as AppRole)).toBe(`/integrations?tab=changes&connector=${change.connectorId}`);

    /* A raiser never hears of their own decision. */
    expect(changeDecidedNotice({ change, connectorName: 'Feed', event: { ...rejected.event, actorId: change.raisedBy }, deciderName: 'VP', note: 'x', at: DEMO_NOW_ISO })).toBeNull();
  });
});

describe('XC-001: AI context governance (existing assistant only)', () => {
  const governance = people.find((p) => p.role === DATA_GOVERNANCE_ROLE);
  const admin = people.find((p) => p.role === 'Platform Admin');

  it('a listing decision tells whoever asked for it, never the decider', () => {
    expect(governance).toBeDefined();
    const source: ContextSource = { id: 'consumer-data', status: 'Awaiting approval', requestedBy: 'STK-ASKER', decidedBy: '', decidedOn: '', note: 'For personas' };
    const result = decideListing(source, 'Approve', DATA_GOVERNANCE_ROLE, governance?.id ?? '', '');
    expectRow(result.event, AI_SOURCE_NOTICE_PREFIX, 'decided', governance?.id ?? '');
    const notices = sourceDecisionNotices({
      before: source, after: { ...source, ...result.patch }, event: result.event as DecisionEvent,
      deciderName: 'Counsel', deciderRole: DATA_GOVERNANCE_ROLE, people,
    });
    expectReceivers(notices, AI_SOURCE_NOTICE_PREFIX, governance?.id ?? '', ['STK-ASKER']);
    expect(notices[0].message).toMatch(/is on the AI context list/);
  });

  it('a removal with one approval of two asks the other approver role, never the asker or the decider', () => {
    expect(admin).toBeDefined();
    const source: ContextSource = {
      id: 'claims', status: 'Awaiting approval', requestedBy: '', decidedBy: '', decidedOn: '', note: '',
      removal: { requestedBy: 'STK-ASKER', requestedOn: TODAY, note: 'Retired library', approvals: [] },
    };
    const first = decideListing(source, 'Approve', 'Platform Admin' as AppRole, admin?.id ?? '', '');
    expectRow(first.event, AI_SOURCE_NOTICE_PREFIX, 'waiting', admin?.id ?? '');
    const notices = sourceDecisionNotices({
      before: source, after: { ...source, ...first.patch }, event: first.event as DecisionEvent,
      deciderName: 'Admin', deciderRole: 'Platform Admin' as AppRole, people,
    });
    const remaining = REMOVAL_APPROVER_ROLES.filter((r) => r !== 'Platform Admin');
    const expected = people.filter((p) => (remaining as readonly string[]).includes(p.role)).map((p) => p.id);
    expect(expected.length).toBeGreaterThan(0);
    expectReceivers(notices, AI_SOURCE_NOTICE_PREFIX, admin?.id ?? '', expected);
    expect(notices.map((n) => n.recipientStakeholderId)).not.toContain('STK-ASKER');
  });

  it('an output decision tells the person who asked, never the reviewer', () => {
    const queued = getAiContextSeed(PACK).reviews.find((r) => r.status === 'Awaiting review' && r.topics.includes('claims'));
    expect(queued).toBeDefined();
    if (!queued) return;
    const legal = assistantAccess(db, DATA_GOVERNANCE_ROLE);
    const decided = decideOutput(queued, 'Rejected', 'The claim wording is out of date.', legal);
    expect(decided.error).toBeNull();
    expectRow(decided.event, AI_OUTPUT_NOTICE_PREFIX, 'decided', legal.stakeholderId);
    const notice = outputDecisionNotice({ review: queued, event: decided.event as DecisionEvent, deciderName: 'Counsel', note: 'The claim wording is out of date.' });
    expectReceivers([notice], AI_OUTPUT_NOTICE_PREFIX, legal.stakeholderId, [queued.requestedBy]);
    expect(notice?.message).toMatch(/rejected by Counsel: The claim wording is out of date\. It cannot be used\./);
  });
});

describe('XC-001: market decisions', () => {
  const seed = getMarketSeed(PACK);

  it('approveSizing tells whoever submitted the sizing, never the approver', () => {
    const model: SizingModel = {
      ...seed.sizingModels[0],
      status: 'In review',
      log: [{ on: TODAY, actorStakeholderId: 'STK-ANALYST', action: 'Submitted', reason: 'Sent for approval.' }, ...seed.sizingModels[0].log],
    };
    const result = approveSizing(model, 'STK-LEAD', TODAY);
    if (!result.ok) throw new Error('not approved');
    expectRow(result.event, SIZING_NOTICE_PREFIX, 'decided', 'STK-LEAD');
    const notice = sizingApprovedNotice({ model, label: 'Test', event: result.event as DecisionEvent, deciderName: 'Lead' });
    expectReceivers([notice], SIZING_NOTICE_PREFIX, 'STK-LEAD', ['STK-ANALYST']);
    /* An approver who also submitted it hears nothing of their own approval. */
    expect(sizingApprovedNotice({ model, label: 'Test', event: { ...(result.event as DecisionEvent), actorId: 'STK-ANALYST' }, deciderName: 'Lead' })).toBeNull();
  });

  it('approveProposal and rejectProposal tell the proposer, never the reviewer', () => {
    const proposal = { id: 'PRP-T', proposedByStakeholderId: 'STK-ANALYST', proposedValue: 5, sourceId: 's', date: TODAY, confidence: 'High' } as FigureProposal;
    const figure = seed.figures[0];
    const approved = approveProposal(proposal, figure, 'STK-LEAD', 'Sourced and checked.', TODAY);
    expectRow(approved.event, PROPOSAL_NOTICE_PREFIX, 'decided', 'STK-LEAD');
    const rejected = rejectProposal(proposal, 'STK-LEAD', 'No source yet.', TODAY);
    expect(rejected.proposal.status).toBe('Rejected');
    expectRow(rejected.event, PROPOSAL_NOTICE_PREFIX, 'decided', 'STK-LEAD');
    for (const event of [approved.event, rejected.event]) {
      const notice = proposalDecidedNotice({ proposal, figureName: figure.name, event, deciderName: 'Lead', reason: 'Because.' });
      expectReceivers([notice], PROPOSAL_NOTICE_PREFIX, 'STK-LEAD', ['STK-ANALYST']);
    }
    expect(noticeRoute(proposalDecidedNotice({ proposal, figureName: figure.name, event: rejected.event, deciderName: 'Lead', reason: 'x' }) as Notification, 'CMO' as AppRole))
      .toBe('/market?tab=refinement');
  });
});

describe('XC-001: held configuration changes', () => {
  const change: ConfigChange = {
    id: 'CFG-T', area: 'Automation', summary: 'Glow Pure: Sign-up — status Active → Paused', collectionId: 'automation.triggers',
    recordId: 'TRG-T', patch: { status: 'Paused' }, raisedBy: 'STK-RAISER', raisedAt: DEMO_NOW_ISO, status: 'Waiting',
  };
  const vp = { id: 'STK-VP', role: 'VP of Retail', name: 'VP of Retail, Meridian' };

  it('decideConfigChange names the configuration row; a rejection tells the raiser why, never the VP', () => {
    const rejected = decideConfigChange(change, 'Rejected', vp, 'Not during the launch week.', DEMO_NOW_ISO);
    if (rejected.ok === false) throw new Error(rejected.error);
    expectRow(rejected.event, CONFIG_NOTICE_PREFIX, 'decided', vp.id);
    expect(rejected.event.outcome).toBe('Rejected');
    const notice = configRejectedNotice({ change, approver: vp, note: 'Not during the launch week.', at: DEMO_NOW_ISO });
    expectReceivers([notice], CONFIG_NOTICE_PREFIX, vp.id, [change.raisedBy]);
    expect(notice?.message).toMatch(/rejected by VP of Retail, Meridian on .*: Not during the launch week\. The live setting stays as it was\./);
    expect(configRejectedNotice({ change: { ...change, raisedBy: vp.id }, approver: vp, note: 'x', at: DEMO_NOW_ISO })).toBeNull();
  });

  it('an approval tells the record owner and the raiser, never the VP', () => {
    const approved = decideConfigChange(change, 'Approved', vp, '', DEMO_NOW_ISO);
    if (approved.ok === false) throw new Error(approved.error);
    expectRow(approved.event, CONFIG_NOTICE_PREFIX, 'decided', vp.id);
    const notices = configApprovedNotices({ change, record: { name: 'Glow Pure: Sign-up' }, ownerId: 'STK-OWNER', approver: vp, at: DEMO_NOW_ISO });
    expectReceivers(notices, CONFIG_NOTICE_PREFIX, vp.id, ['STK-OWNER', change.raisedBy]);
    const byOwner = configApprovedNotices({ change, record: undefined, ownerId: vp.id, approver: vp, at: DEMO_NOW_ISO });
    expectReceivers(byOwner, CONFIG_NOTICE_PREFIX, vp.id, [change.raisedBy]);
  });
});
