/**
 * WF-011 on Meridian: an access request from raise to grant, and the quarterly review,
 * walked step by step as the people the chain names, with each step's notice in the
 * chain table's words.
 *
 *  0. ACCESS-001: no "Sign in as" for the Regional Retail Manager; a "View as" offers no decision.
 *  1. Brand Manager, Beauty & Personal Care requests Silk Hair for a direct report: HR and the person are told.
 *  2. The Chief Executive (HR) approves: Claims Counsel (security) is told, with a toast.
 *  3. Claims Counsel cannot reject without a reason; approves: the raiser, the person and the Platform Admin are told.
 *  4. People and scopes shows where the grant came from.
 *  5. The Regional Retail Manager removes a line with a reason: the person, the VP of Retail and the Platform Admin are told.
 *  6. The removed person's sidebar shows only "Switch identity".
 *
 * **Assumption**: the fix list's check has the Head of Brand request for a direct report.
 * On Meridian the Head of Brand has none (the brand team reports to Brand Manager, Beauty
 * & Personal Care), so the walk is raised by that Brand Manager, as in the chain table's
 * HR notice, and the Head of Brand is shown to be limited to themselves.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Toaster } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DecisionButtons } from '@/components/approvalgov/shared';
import { AppSidebar } from '@/components/layout/AppSidebar';
import { DecisionConfirm } from '@/components/marcomm/DecisionConfirm';
import { ACCESS_COLLECTIONS, accessPeople, type AccessGrant } from '@/data/enterprise/access';
import {
  REVIEW_QUARTER, functionVpOf, requestForRefusal, requestableFor, type AccessRequest, type ReviewLine,
} from '@/data/enterprise/accessReview';
import { TODAY } from '@/data/selectors/campaignSelectors';
import type { AppRole, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { canSeeNav, VIEW_AS_STORAGE_KEY } from '@/lib/rbac';
import { viewOnlyLine } from '@/lib/viewAs';
import AccessPage from '@/pages/AccessPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const people = accessPeople('cpg');
const byName = (name: string) => {
  const found = people.find((p) => p.name === name);
  if (!found) throw new Error(`No ${name} on Meridian`);
  return found;
};

const CMO = byName('Chief Marketing Officer, Meridian');
const HEAD_OF_BRAND = byName('Head of Brand, Meridian');
const RAISER = byName('Brand Manager, Beauty & Personal Care');
const REPORT = byName('Assistant Brand Manager, Beauty & Personal Care');
const HR = byName('Chief Executive, Meridian Consumer Group');
const SECURITY = byName('Claims Counsel, Enterprise Legal');
const ADMIN = byName('Marketing Technology Admin, Meridian');
const RETAIL_MANAGER = byName('Regional Retail Manager, India');
const STORE_MANAGER = byName('Store Manager, Bazaar Square account');
const VP_RETAIL = byName('VP of Retail, Meridian');
const SEO_MANAGER = byName('SEO Manager, Brand Websites');
const SEO_SPECIALIST = byName('SEO Specialist, Brand Websites');

const sentTo = (personId: string, prefix: string) =>
  storedRows<Notification>('notifications').filter((n) => n.recipientStakeholderId === personId && n.id.startsWith(prefix));
const messagesTo = (personId: string, prefix: string) => sentTo(personId, prefix).map((n) => n.message);

/** Mount Roles & access as one named person, with toasts on screen. */
const openAs = (person: { id: string; role: AppRole }, tab: string) => {
  cleanup();
  localStorage.setItem('marcomm-user', person.id);
  return mountPage(AccessPage, `/access?tab=${tab}`, person.role, <Toaster />);
};

const pick = (label: string, option: string) => {
  fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
  fireEvent.click(screen.getByRole('option', { name: option }));
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

describe('WF-011: the rules behind the chain', () => {
  it('runs on Meridian on Oct 31, 2026, in the Q4 2026 review', () => {
    expect(activeDemoPackId()).toBe('cpg');
    expect(TODAY).toBe('2026-10-31');
    expect(REVIEW_QUARTER).toBe('Q4 2026');
  });

  it('step 1: a person requests for themselves and their direct reports; only the CMO for anyone', () => {
    expect(requestableFor(RAISER, people).map((p) => p.name).sort()).toEqual([
      'Assistant Brand Manager, Beauty & Personal Care',
      'Brand Manager, Beauty & Personal Care',
      'Digital Marketing Specialist, Enterprise Marketing',
      'Product Marketing Associate, Beauty & Personal Care',
    ]);
    expect(requestableFor(HEAD_OF_BRAND, people).map((p) => p.id)).toEqual([HEAD_OF_BRAND.id]);
    expect(requestForRefusal(HEAD_OF_BRAND, CMO.id, people)).toBe('You can request access for yourself and your direct reports only.');
    expect(requestForRefusal(RAISER, REPORT.id, people)).toBeNull();
    expect(requestableFor(CMO, people)).toHaveLength(people.length);
  });

  it('step 5: the VP of the function is found up the line owner\'s reporting line', () => {
    expect(functionVpOf(RETAIL_MANAGER.id, people)?.id).toBe(VP_RETAIL.id);
    expect(functionVpOf(SEO_MANAGER.id, people)?.name).toBe('VP of Digital Marketing, Meridian');
    expect(functionVpOf(VP_RETAIL.id, people)).toBeNull();
  });
});

describe('WF-011: the chain, step by step', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('walks request, HR, security, grant source, review removal and the shell', async () => {
    /* 0. ACCESS-001: as Regional Retail Manager, the CMO profile offers no "Sign in as". */
    expect(canSeeNav(RETAIL_MANAGER.role, 'access')).toBe(true);
    openAs(RETAIL_MANAGER, 'profiles');
    fireEvent.click((await screen.findAllByRole('button', { name: new RegExp(`^Open the profile of ${CMO.name}`) }))[0]);
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).queryByRole('button', { name: /Sign in as|View as/ })).not.toBeInTheDocument();

    /* 1. The Brand Manager requests Silk Hair for a direct report. The CMO is not on the list. */
    openAs(RAISER, 'requests');
    fireEvent.click(await screen.findByRole('button', { name: 'Request access' }));
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'For' }), { key: 'ArrowDown' });
    expect(screen.queryByRole('option', { name: new RegExp(CMO.name) })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: `${REPORT.name}, ${REPORT.role}` }));
    pick('Scope', 'Silk Hair');
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Covers Silk Hair launches while the lead is on leave.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Raise request' }));
    await waitFor(() => expect(storedRows<AccessRequest>(ACCESS_COLLECTIONS.requests).some((r) => r.forUserId === REPORT.id)).toBe(true));
    const raised = storedRows<AccessRequest>(ACCESS_COLLECTIONS.requests).find((r) => r.forUserId === REPORT.id) as AccessRequest;
    const id = raised.id;
    expect(id).toBe('ARQ-002');
    expect(await screen.findByText(`${id} raised. Waiting on HR: ${HR.name}, then security.`)).toBeInTheDocument();
    await waitFor(() => expect(messagesTo(HR.id, 'NTF-ARQ-')).toEqual([`${id}: ${RAISER.name} requests Silk Hair access for ${REPORT.name}.`]));
    expect(messagesTo(REPORT.id, 'NTF-ARQ-')).toEqual([`Access to Silk Hair was requested for you by ${RAISER.name}; awaiting HR.`]);
    /* The raiser's own row names whom it waits on. */
    expect(screen.getAllByText(`Waiting on HR: ${HR.name}`).length).toBeGreaterThan(0);

    /* 2. HR approves: a toast, and Claims Counsel is told. */
    openAs(HR, 'requests');
    fireEvent.click(await screen.findByRole('button', { name: `Approve ${id}` }));
    expect(await screen.findByText(`${id} approved. It now waits on security.`)).toBeInTheDocument();
    await waitFor(() => expect(messagesTo(SECURITY.id, 'NTF-ARQ-')).toEqual([
      `${id}: access for ${REPORT.name} to Silk Hair waits on your security approval.`,
    ]));
    expect(messagesTo(RAISER.id, 'NTF-ARQ-')).toEqual([`${id} was approved by ${HR.name} for HR. It now waits on security.`]);

    /* 3. Claims Counsel cannot reject without a reason, then approves. */
    openAs(SECURITY, 'requests');
    fireEvent.click(await screen.findByRole('button', { name: `Reject ${id}` }));
    const box = await screen.findByTestId('decision-confirm');
    expect(within(box).getByLabelText('Reason for rejecting (required)')).toBeInTheDocument();
    fireEvent.click(within(box).getByRole('button', { name: 'Reject' }));
    expect(within(box).getByText(/Give a reason/)).toBeInTheDocument();
    fireEvent.click(within(box).getByRole('button', { name: 'Cancel' }));
    await settle();
    expect(storedRows<AccessRequest>(ACCESS_COLLECTIONS.requests).find((r) => r.id === id)?.status).toBe('Awaiting security');
    fireEvent.click(screen.getByRole('button', { name: `Approve ${id}` }));
    expect(await screen.findByText(`${id} approved. ${REPORT.name} now has Silk Hair.`)).toBeInTheDocument();
    await waitFor(() => expect(messagesTo(REPORT.id, 'NTF-ARQ-')).toContain(`You now have Silk Hair access, from request ${id}, Oct 31, 2026.`));
    expect(messagesTo(RAISER.id, 'NTF-ARQ-')).toContain(`${id} approved: ${REPORT.name} now has Silk Hair.`);
    expect(messagesTo(ADMIN.id, 'NTF-ARQ-')).toEqual([`${id} approved: ${REPORT.name} now has Silk Hair access, granted from the request.`]);
    /* ACCESS-006: the closed row names who closed it. */
    expect(screen.getAllByText(`Closed: approved by ${SECURITY.name}`).length).toBeGreaterThan(0);

    /* 4. People and scopes shows the source of the grant. */
    const grant = storedRows<AccessGrant>(ACCESS_COLLECTIONS.grants).find((g) => g.requestId === id);
    expect(grant).toMatchObject({ userId: REPORT.id, source: 'Access request', grantedOn: '2026-10-31', status: 'Active' });
    openAs(ADMIN, 'people');
    expect(await screen.findByText(`Brand: Silk Hair, from access request ${id}, Oct 31, 2026`)).toBeInTheDocument();

    /* 5. The Regional Retail Manager removes the Store Manager's line, with a reason. */
    openAs(RETAIL_MANAGER, 'review');
    fireEvent.click(await screen.findByRole('button', { name: `Remove ${STORE_MANAGER.name}` }));
    const remove = await screen.findByTestId('decision-confirm');
    fireEvent.change(within(remove).getByLabelText(/Reason/), { target: { value: 'Left the Chain A account in October.' } });
    fireEvent.click(within(remove).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(sentTo(STORE_MANAGER.id, 'NTF-ACR-RV-')).toHaveLength(1));
    expect(messagesTo(STORE_MANAGER.id, 'NTF-ACR-RV-')).toEqual([
      `Your access was removed by ${RETAIL_MANAGER.name} on Oct 31, 2026: Left the Chain A account in October. Contact the Platform Admin to restore it.`,
    ]);
    expect(messagesTo(VP_RETAIL.id, 'NTF-ACR-RV-')).toEqual([
      `${RETAIL_MANAGER.name} removed ${STORE_MANAGER.name} from the Q4 2026 review on Oct 31.`,
    ]);
    expect(messagesTo(ADMIN.id, 'NTF-ACR-RV-')).toEqual([
      `Access removed: ${STORE_MANAGER.name} (by ${RETAIL_MANAGER.name}). Re-grant from Roles & access if this was a mistake.`,
    ]);
    const line = storedRows<ReviewLine>(ACCESS_COLLECTIONS.reviewLines).find((l) => l.userId === STORE_MANAGER.id);
    expect(line).toMatchObject({ decision: 'Removed', decisionReason: 'Left the Chain A account in October.' });

    /* 6. The removed person's sidebar shows only "Switch identity". */
    cleanup();
    localStorage.setItem('marcomm-user', STORE_MANAGER.id);
    mountPage(AppSidebar, '/execution', STORE_MANAGER.role);
    const nav = await screen.findByRole('navigation');
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual(['Switch identity']);
  });

  it('a confirmation tells the person their access stands', async () => {
    openAs(SEO_MANAGER, 'review');
    fireEvent.click(await screen.findByRole('button', { name: `Confirm ${SEO_SPECIALIST.name}` }));
    await waitFor(() => expect(messagesTo(SEO_SPECIALIST.id, 'NTF-ACR-RV-')).toEqual([
      `Your access as SEO Specialist was confirmed by ${SEO_MANAGER.name} for the Q4 2026 review.`,
    ]));
    /* Only the person: a confirmation changes nothing for the VP or the Platform Admin. */
    expect(sentTo(ADMIN.id, 'NTF-ACR-RV-')).toHaveLength(0);
  });

  it('a rejection carries its own reason to the raiser and the person, and the sheet keeps both reasons apart', async () => {
    openAs(HR, 'requests');
    fireEvent.click(await screen.findByRole('button', { name: 'Reject ARQ-001' }));
    const box = await screen.findByTestId('decision-confirm');
    fireEvent.change(within(box).getByLabelText('Reason for rejecting (required)'), { target: { value: 'The retail round is covered by the brand team.' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Reject' }));
    expect(await screen.findByText(/^ARQ-001 rejected\./)).toBeInTheDocument();
    const request = storedRows<AccessRequest>(ACCESS_COLLECTIONS.requests).find((r) => r.id === 'ARQ-001') as AccessRequest;
    expect(request).toMatchObject({ status: 'Rejected', rejectedBy: HR.id, rejectionReason: 'The retail round is covered by the brand team.' });
    const message = `ARQ-001 was rejected by ${HR.name}: The retail round is covered by the brand team.`;
    await waitFor(() => expect(messagesTo(request.raisedBy, 'NTF-ARQ-')).toEqual([message]));
    expect(messagesTo(request.forUserId, 'NTF-ARQ-')).toEqual([message]);

    fireEvent.click(screen.getByRole('button', { name: 'Open ARQ-001' }));
    const sheet = await screen.findByTestId('access-request-detail');
    expect(within(sheet).getByText(request.reason)).toBeInTheDocument();
    expect(within(screen.getByTestId('access-request-rejection')).getByText('The retail round is covered by the brand team.')).toBeInTheDocument();
    expect(within(sheet).getAllByText(`Closed: rejected by ${HR.name}`).length).toBeGreaterThan(0);
  });

  it('the CMO requests for anyone, and the person sees the request about them', async () => {
    openAs(CMO, 'requests');
    fireEvent.click(await screen.findByRole('button', { name: 'Request access' }));
    pick('For', `${HEAD_OF_BRAND.name}, ${HEAD_OF_BRAND.role}`);
    pick('Scope', 'Hearth Tea');
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Leads the Hearth Tea relaunch from November.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Raise request' }));
    await waitFor(() => expect(messagesTo(HEAD_OF_BRAND.id, 'NTF-ARQ-')).toEqual([
      `Access to Hearth Tea was requested for you by ${CMO.name}; awaiting HR.`,
    ]));
    /* Head of Brand did not raise it, and still sees it among their requests. */
    openAs(HEAD_OF_BRAND, 'requests');
    expect(await screen.findByRole('button', { name: 'Open ARQ-002' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve ARQ-002' })).not.toBeInTheDocument();
  });

  it('ACCESS-001: viewing as the Chief Executive offers no Approve, and the bar is read only', async () => {
    localStorage.setItem(VIEW_AS_STORAGE_KEY, JSON.stringify({
      adminRole: 'Platform Admin', adminUserId: ADMIN.id, adminName: ADMIN.name, name: HR.name, reason: 'Checking the HR queue',
    }));
    openAs(HR, 'requests');
    expect((await screen.findAllByText(viewOnlyLine(HR.name))).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Approve ARQ-001' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject ARQ-001' })).not.toBeInTheDocument();
  });

  it('ACCESS-001: while viewing, the shared decision buttons and confirm offer no decision', () => {
    localStorage.setItem(VIEW_AS_STORAGE_KEY, JSON.stringify({
      adminRole: 'Platform Admin', adminUserId: ADMIN.id, adminName: ADMIN.name, name: SECURITY.name, reason: 'Checking the legal queue',
    }));
    localStorage.setItem('marcomm-user', SECURITY.id);
    const onPick = vi.fn();
    const onConfirm = vi.fn();
    const Both = () => (
      <>
        <DecisionButtons title="Hearth Tea claim" onPick={onPick} />
        <DecisionConfirm open verb="Approve" object="CLM-001" consequence="The claim goes live." onConfirm={onConfirm} onCancel={() => undefined} />
      </>
    );
    mountPage(Both, '/approvals', SECURITY.role);
    expect(screen.queryByRole('button', { name: 'Approve: Hearth Tea claim' })).not.toBeInTheDocument();
    expect(screen.getByTestId('view-only-decision')).toHaveTextContent(viewOnlyLine(SECURITY.name));
    const box = screen.getByTestId('decision-confirm');
    expect(within(box).getByRole('button', { name: 'Approve' })).toBeDisabled();
    expect(within(box).getByText(viewOnlyLine(SECURITY.name))).toBeInTheDocument();
  });
});
