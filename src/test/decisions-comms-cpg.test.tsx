/**
 * Decisions round on Meridian (cpg), communications and content: COMM-003 (a submitted
 * communication is reviewed by the Corporate Communications Lead, in their Approvals and
 * bell; Approve or Request changes with a reason; the author is told), CONT-005 (the shared
 * review line reads "In review · Brand approval (Head of Brand)"; Claims Counsel is told of the
 * Claims review stage) and DXP-005 (kept: entries keep the Content studio item names).
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NotificationPopover } from '@/components/marcomm/NotificationPopover';
import { routablePeople } from '@/data/enterprise/access';
import { COMMS_REVIEW_STAGE_ID, commsReviewDecidedNotices, commsReviewerFor } from '@/data/enterprise/commsReview';
import { getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import { getPackDB } from '@/data/seed';
import { blockerFor, blockerSummary } from '@/data/selectors/blockerSelectors';
import { CONTENT_STAGE_NOTICE_PREFIX } from '@/lib/contentRoute';
import ContentList from '@/pages/ContentList';
import type { Approval, Communication, Notification } from '@/data/types';
import CommunicationDetail from '@/pages/CommunicationDetail';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 120_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const named = (prefix: string) => {
  const found = people.find((p) => p.name.startsWith(prefix));
  if (!found) throw new Error(`No ${prefix} in ${PACK}`);
  return found;
};
const corpComms = named('Corporate Communications Lead');
const prLead = named('PR Lead, Brazil');
const PR_LEAD_ROLE = 'PR Lead / Corporate Communications Manager';
const COM_025 = db.communications.find((c) => c.id === 'COM-025') as Communication;
const REASON = 'Name the salon partners in the first paragraph.';

const signIn = (personId: string) => localStorage.setItem('marcomm-user', personId);
const comPage = () => (
  <Routes>
    <Route path="/communications/:id" element={<CommunicationDetail />} />
  </Routes>
);
const confirmDialog = () => within(screen.getByTestId('decision-confirm'));
const openBell = () => fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
const review = () => storedRows<Approval>('approvals').find((a) => a.subjectId === 'COM-025' && a.workflowStageId === COMMS_REVIEW_STAGE_ID);
const stored = () => storedRows<Communication>('communications').find((c) => c.id === 'COM-025');

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function submitAsPrLead() {
  signIn(prLead.id);
  mountPage(comPage, '/communications/COM-025', PR_LEAD_ROLE);
  fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }));
  expect(confirmDialog().getByText(/goes to the Corporate Communications Lead/)).toBeInTheDocument();
  fireEvent.click(confirmDialog().getByRole('button', { name: 'Submit for review' }));
  await waitFor(() => expect(stored()?.status).toBe('In Review'));
  cleanup();
}

describe('COMM-003: the Corporate Communications Lead reviews a submitted communication', () => {
  it('routes to the Corporate Communications Lead, never to the author', () => {
    expect(COM_025.status).toBe('Drafting');
    expect(commsReviewerFor(people, undefined, prLead.id)?.id).toBe(corpComms.id);
    expect(commsReviewerFor(people, undefined, corpComms.id)?.role).toBe('CMO');
  });

  it('tells the author either way; a send-back carries the reason', () => {
    const approval = { id: 'APR-900', requestedByStakeholderId: prLead.id };
    const comm = { id: 'COM-025', ownerStakeholderId: prLead.id };
    const base = { approval, comm, deciderId: corpComms.id, deciderName: corpComms.name, at: '2026-10-31T12:00:00Z' };
    expect(commsReviewDecidedNotices({ ...base, decision: 'Approved' }).map((n) => [n.recipientStakeholderId, n.message]))
      .toEqual([[prLead.id, `COM-025 was approved by ${corpComms.name} on Oct 31, 2026.`]]);
    /* The owner-author already hears a send-back through the shared returned-work notice. */
    expect(commsReviewDecidedNotices({ ...base, decision: 'Changes Requested', comment: REASON })).toEqual([]);
    const other = commsReviewDecidedNotices({ ...base, comm: { ...comm, ownerStakeholderId: corpComms.id }, deciderId: 'STK-X', decision: 'Changes Requested', comment: REASON });
    expect(other.map((n) => n.message)).toEqual([`COM-025 needs changes from ${corpComms.name}: ${REASON}`]);
  });

  it('submit puts it in the lead’s Approvals and bell; Request changes needs a reason and the author is told', async () => {
    await submitAsPrLead();
    expect(review()).toMatchObject({ status: 'Requested', approverStakeholderId: corpComms.id, requestedByStakeholderId: prLead.id });

    signIn(corpComms.id);
    mountPage(ApprovalsInbox, '/approvals', 'Corporate Comms Manager', <NotificationPopover />);
    openBell();
    expect(await screen.findByText(`COM-025 ${COM_025.subject} was submitted for review by ${prLead.name}.`)).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: `Request changes: ${COM_025.subject}` }));
    const decision = within(screen.getByRole('dialog'));
    fireEvent.click(decision.getByRole('button', { name: 'Request changes' }));
    expect(review()?.status).toBe('Requested');
    fireEvent.change(decision.getByLabelText(/^(Comment|Reason)/), { target: { value: REASON } });
    fireEvent.click(decision.getByRole('button', { name: 'Request changes' }));
    await waitFor(() => expect(review()?.status).toBe('Changes Requested'));
    expect(stored()?.status).toBe('Rework');
    const told = storedRows<Notification>('notifications').filter((n) => n.recipientStakeholderId === prLead.id && n.subjectId === 'COM-025');
    expect(told.map((n) => n.message).join('\n')).toContain(REASON);
    cleanup();

    /* Sent back, the author edits and submits it again. */
    signIn(prLead.id);
    mountPage(comPage, '/communications/COM-025', PR_LEAD_ROLE);
    expect(screen.getByRole('button', { name: 'Edit draft' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Submit for review' })).toBeInTheDocument();
  });

  it('Approve moves it to Approved and the author hears it', async () => {
    await submitAsPrLead();
    signIn(corpComms.id);
    mountPage(ApprovalsInbox, '/approvals', 'Corporate Comms Manager');
    fireEvent.click(screen.getByRole('button', { name: `Approve: ${COM_025.subject}` }));
    const decision = within(screen.getByRole('dialog'));
    const comment = decision.queryByLabelText(/^Comment/);
    if (comment) fireEvent.change(comment, { target: { value: 'Clear, on brand, and the partners are named.' } });
    fireEvent.click(decision.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(review()?.status).toBe('Approved'));
    expect(stored()?.status).toBe('Approved');
    expect(storedRows<Notification>('notifications').filter((n) => n.recipientStakeholderId === prLead.id).map((n) => n.message))
      .toContain(`COM-025 was approved by ${corpComms.name} on Oct 31, 2026.`);
  });
});

describe('CONT-005 (decided): one review line, and Claims Counsel hears of the Claims review', () => {
  /* CNT-017 at its last stage, Brand approval with the Head of Brand, as in the fix list's run. */
  const headOfBrand = named('Head of Brand');
  const brandStage = db.workflowStages.find((w) => w.name === 'Brand approval') as (typeof db.workflowStages)[number];
  const waiting: Approval = {
    id: 'APR-917', subjectEntity: 'Content', subjectId: 'CNT-017', workflowStageId: brandStage.id, approverStakeholderId: headOfBrand.id,
    status: 'Requested', slaDueAt: '2026-11-03T12:00:00Z', createdAt: '2026-10-31T09:00:00Z', updatedAt: '2026-10-31T09:00:00Z',
  };
  const live = { ...db, stakeholders: people, approvals: [...db.approvals, waiting] };

  it('CNT-017 reads "In review · Brand approval (Head of Brand)", the owner not repeated', () => {
    const blocker = blockerFor(live, 'Content', 'CNT-017', 'In Review');
    expect(blocker?.reason).toBe('In review · Brand approval (Head of Brand)');
    expect(blockerSummary(blocker!)).toMatch(/^In review · Brand approval \(Head of Brand\) · \d+ days?( · SLA breached)?$/);
  });

  it('the Content studio row shows the same line', async () => {
    storeRows('approvals', live.approvals);
    mountPage(ContentList, '/content', 'CMO');
    const lines = await screen.findAllByText(/^In review · Brand approval \(Head of Brand\)/);
    expect(lines.length).toBeGreaterThan(0);
    expect(screen.queryByText(/awaiting Brand approval/)).toBeNull();
  });

  it('approving CNT-024 at peer review tells Claims Counsel on the bell', async () => {
    const counsel = people.find((p) => p.id === 'STK-003') as (typeof people)[number];
    mountPage(ApprovalsInbox, '/approvals', 'Content Manager');
    fireEvent.click(screen.getAllByRole('button', { name: /^Approve: December price-off shelf talker/ })[0]);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }));
    const claims = storedRows<Approval>('approvals').find((a) => a.subjectId === 'CNT-024' && a.workflowStageId === 'WFS-030') as Approval;
    expect(claims).toMatchObject({ approverStakeholderId: counsel.id, status: 'Requested' });
    const told = storedRows<Notification>('notifications').filter((n) => n.id.startsWith(CONTENT_STAGE_NOTICE_PREFIX));
    expect(told.map((n) => [n.recipientStakeholderId, n.subjectEntity, n.subjectId, n.message])).toEqual([
      [counsel.id, 'Approval', claims.id, `CNT-024 ${db.contents.find((c) => c.id === 'CNT-024')?.title} is waiting on your Claims review.`],
    ]);
  });
});

describe('DXP-005 (kept): entries keep the names of the Content studio items they share ids with', () => {
  it('every seed entry with a Content studio id carries that item’s title', () => {
    const shared = getChannelCreativeSeed(PACK).entries.filter((e) => db.contents.some((c) => c.id === e.id));
    expect(shared.length).toBeGreaterThan(0);
    for (const entry of shared) expect(entry.title, entry.id).toBe(db.contents.find((c) => c.id === entry.id)?.title);
  });
});
