/**
 * XC-017 (decision round): "Request access" on the restricted screen is a page-access
 * request to the Platform Admin. A reason is required; it is stored as an access request of
 * kind "page" (scope requests unchanged); the Platform Admin sees it on Roles & access >
 * Requests and in Approvals, approves (the page opens for that person, listed on My access
 * and People and scopes) or rejects with a reason; the requester is told either way.
 * Plus the two grants the entry names: the PR Lead reads CNT-026 (CONT-006, existing test in
 * p1-content-studio-cpg) and the Marketing Finance Analyst settles invoices on Spend tracking.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Toaster } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequireRole } from '@/components/marcomm/RequireRole';
import { ACCESS_COLLECTIONS, accessPeople, holdsPage, type PageGrant } from '@/data/enterprise/access';
import {
  approveRequest, decidedNotices, getAccessSeed, pageRequestRefusal, pageRequestRow, raisedNotices, requestRefusal, waitingLine,
  type AccessRequest,
} from '@/data/enterprise/accessReview';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { AppRole, Notification } from '@/data/types';
import { canSeeNav } from '@/lib/rbac';
import AccessPage from '@/pages/AccessPage';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import MyAccessPage from '@/pages/MyAccessPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const people = accessPeople('cpg');
const byName = (name: string) => {
  const found = people.find((p) => p.name === name);
  if (!found) throw new Error(`No ${name} on Meridian`);
  return found;
};
const TRADE = byName('Trade Marketing Manager, India');
const ADMIN = byName('Marketing Technology Admin, Meridian');
const HR = byName('Chief Executive, Meridian Consumer Group');
const REASON = 'I map retail feeds for the India modern trade launch.';

const names = {
  nameOf: (id: string) => people.find((p) => p.id === id)?.name ?? id,
  scopeOf: (r: Pick<AccessRequest, 'kind' | 'pageKey'>) => (r.kind === 'page' ? 'Integrations' : 'a scope'),
  at: DEMO_NOW_ISO,
  pack: 'cpg' as const,
};

const asPerson = (person: { id: string; role: AppRole }) => localStorage.setItem('marcomm-user', person.id);
const integrations = () => <RequireRole navKey="integrations"><p>Integrations page body</p></RequireRole>;
const mountIntegrations = () => {
  asPerson(TRADE);
  return mountPage(integrations, '/integrations', TRADE.role, <Toaster />);
};
const pageRequest = (status: AccessRequest['status'] = 'Awaiting Platform Admin'): AccessRequest => ({
  ...pageRequestRow({ userId: TRADE.id, pageKey: 'integrations', pagePath: '/integrations', reason: REASON }),
  id: 'ARQ-002',
  status,
});
const requests = () => storedRows<AccessRequest>(ACCESS_COLLECTIONS.requests);
const noticesTo = (id: string) => storedRows<Notification>('notifications').filter((n) => n.recipientStakeholderId === id && n.id.startsWith('NTF-ARQ-'));

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('XC-017: the page-request rules', () => {
  it('stores kind "page", waits on the Platform Admin, and needs a reason', () => {
    const row = pageRequestRow({ userId: TRADE.id, pageKey: 'integrations', reason: `  ${REASON}  ` });
    expect(row).toMatchObject({ kind: 'page', raisedBy: TRADE.id, forUserId: TRADE.id, pageKey: 'integrations', reason: REASON, status: 'Awaiting Platform Admin' });
    expect(waitingLine(row, 'cpg')).toBe(`Waiting on Platform Admin: ${ADMIN.name}`);
    expect(pageRequestRefusal({ userId: TRADE.id, pageKey: 'integrations', reason: '' }, [], [])).toBe('Give a reason of at least 10 characters.');
    expect(pageRequestRefusal({ userId: TRADE.id, pageKey: 'integrations', reason: REASON }, [], [])).toBeNull();
    expect(pageRequestRefusal({ userId: TRADE.id, pageKey: 'integrations', reason: REASON }, [pageRequest()], [])).toBe('ARQ-002 for this page is already waiting on the Platform Admin.');
  });

  it('only the Platform Admin decides it; scope requests keep HR then security', () => {
    expect(requestRefusal(pageRequest(), ADMIN.id, 'Platform Admin')).toBeNull();
    expect(requestRefusal(pageRequest(), HR.id, HR.role)).toBe(`Waiting on Platform Admin: ${ADMIN.name}`);
    expect(requestRefusal(pageRequest(), TRADE.id, TRADE.role)).toBe(`Waiting on Platform Admin: ${ADMIN.name}`);
    expect(approveRequest(pageRequest(), ADMIN.id).patch).toEqual({ status: 'Approved', approvedBy: ADMIN.id });
    const scope = getAccessSeed('cpg').requests[0];
    expect(scope.kind).toBeUndefined();
    expect(approveRequest(scope, HR.id).patch).toEqual({ status: 'Awaiting security', hrBy: HR.id });
  });

  it('tells the Platform Admin when raised and the requester either way', () => {
    expect(raisedNotices(pageRequest(), names).map((n) => [n.recipientStakeholderId, n.message])).toEqual([
      [ADMIN.id, `ARQ-002: ${TRADE.name} asks to open Integrations: ${REASON.replace(/\.$/, '')}.`],
    ]);
    const approved = { ...pageRequest('Approved'), approvedBy: ADMIN.id };
    expect(decidedNotices(approved, names).map((n) => [n.recipientStakeholderId, n.message])).toEqual([
      [TRADE.id, `ARQ-002 approved by ${ADMIN.name}: you can now open Integrations, from Oct 31, 2026.`],
    ]);
    const rejected = { ...pageRequest('Rejected'), rejectedBy: ADMIN.id, rejectionReason: 'Field mapping stays with Marketing Technology.' };
    expect(decidedNotices(rejected, names).map((n) => [n.recipientStakeholderId, n.message])).toEqual([
      [TRADE.id, `ARQ-002 was rejected by ${ADMIN.name}: Field mapping stays with Marketing Technology.`],
    ]);
  });
});

describe('XC-017: Request access on the restricted screen', () => {
  it('as Trade Marketer on /integrations: a reason is required, then the request waits on the Platform Admin', async () => {
    expect(canSeeNav(TRADE.role, 'integrations')).toBe(false);
    mountIntegrations();
    expect(screen.getByText('This area is restricted')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Request access' }));
    const dialog = await screen.findByRole('dialog', { name: 'Request access to Integrations?' });
    expect(dialog).toHaveTextContent(`Your request goes to the Platform Admin, ${ADMIN.name}, who approves or rejects it. You are told either way.`);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Request access' }));
    expect(await within(dialog).findByText(/Give a reason/)).toBeInTheDocument();
    expect(requests().filter((r) => r.kind === 'page')).toHaveLength(0);

    fireEvent.change(within(dialog).getByLabelText('Why you need this page (required)'), { target: { value: REASON } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Request access' }));
    await waitFor(() => expect(requests().some((r) => r.kind === 'page')).toBe(true));
    const stored = requests().find((r) => r.kind === 'page') as AccessRequest;
    expect(stored).toMatchObject({ forUserId: TRADE.id, raisedBy: TRADE.id, pageKey: 'integrations', pagePath: '/integrations', status: 'Awaiting Platform Admin', reason: REASON });
    expect(noticesTo(ADMIN.id).map((n) => n.message)).toEqual([`${stored.id}: ${TRADE.name} asks to open Integrations: ${REASON.replace(/\.$/, '')}.`]);
    expect(await screen.findByTestId('page-request-open')).toHaveTextContent(`${stored.id} is waiting on the Platform Admin, ${ADMIN.name}.`);
    expect(screen.queryByRole('button', { name: 'Request access' })).not.toBeInTheDocument();
  });

  it('a press statement (record rule) offers no page request', () => {
    asPerson(TRADE);
    mountPage(() => <RequireRole navKey="content" rule={() => false}><p>Statement</p></RequireRole>, '/content/CNT-026', TRADE.role);
    expect(screen.getByText('This area is restricted')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Request access' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Switch identity' })).toBeInTheDocument();
  });
});

describe('XC-017: the Platform Admin decides', () => {
  it('on Roles & access > Requests: approve opens the page, listed on My access and People and scopes', async () => {
    storeRows(ACCESS_COLLECTIONS.requests, [...getAccessSeed('cpg').requests, pageRequest()]);
    asPerson(ADMIN);
    mountPage(AccessPage, '/access?tab=requests', ADMIN.role, <Toaster />);
    const row = (await screen.findByText('Page: Integrations')).closest('tr') as HTMLElement;
    expect(row).toHaveTextContent(TRADE.name);
    expect(screen.getByRole('radio', { name: /Waiting on Platform Admin/ })).toBeInTheDocument();
    fireEvent.click(within(row).getByRole('button', { name: 'Approve ARQ-002' }));
    await waitFor(() => expect(requests().find((r) => r.id === 'ARQ-002')?.status).toBe('Approved'));
    expect(requests().find((r) => r.id === 'ARQ-002')?.approvedBy).toBe(ADMIN.id);
    const grants = storedRows<PageGrant>(ACCESS_COLLECTIONS.pageGrants);
    expect(holdsPage(TRADE.id, 'integrations', grants)).toBe(true);
    expect(noticesTo(TRADE.id).map((n) => n.message)).toEqual([`ARQ-002 approved by ${ADMIN.name}: you can now open Integrations, from Oct 31, 2026.`]);
    /* The scope grants are untouched: no new scope grant came from a page request. */
    expect(storedRows<{ requestId?: string }>(ACCESS_COLLECTIONS.grants).some((g) => g.requestId === 'ARQ-002')).toBe(false);

    cleanup();
    mountPage(AccessPage, '/access?tab=people', ADMIN.role);
    const person = (await screen.findAllByText(TRADE.name)).map((el) => el.closest('tr')).find(Boolean) as HTMLElement;
    expect(person).toHaveTextContent('Page: Integrations, from access request ARQ-002, Oct 31, 2026');

    /* The requester: the page opens, and My access lists the grant. */
    cleanup();
    mountIntegrations();
    expect(screen.getByText('Integrations page body')).toBeInTheDocument();
    expect(screen.queryByText('This area is restricted')).not.toBeInTheDocument();
    cleanup();
    asPerson(TRADE);
    mountPage(MyAccessPage, '/my-access', TRADE.role);
    expect(screen.getByLabelText('My grants')).toHaveTextContent('Page: Integrations, from access request ARQ-002, Oct 31, 2026');
    expect(screen.getByRole('link', { name: 'Open Integrations' })).toHaveAttribute('href', '/integrations');
    expect(screen.getByLabelText('My access requests')).toHaveTextContent('Page: Integrations');
  });

  it('in Approvals: reject needs a reason, and the requester is told it', async () => {
    storeRows(ACCESS_COLLECTIONS.requests, [...getAccessSeed('cpg').requests, pageRequest()]);
    asPerson(ADMIN);
    mountPage(ApprovalsInbox, '/approvals', ADMIN.role, <Toaster />);
    const card = await screen.findByTestId('page-requests-waiting');
    expect(card).toHaveTextContent(`${TRADE.name} asks to open Integrations`);
    expect(card).toHaveTextContent('1 waiting');
    fireEvent.click(within(card).getByRole('button', { name: 'Reject ARQ-002' }));
    const dialog = await screen.findByTestId('decision-confirm');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(await within(dialog).findByText(/Give a reason/)).toBeInTheDocument();
    expect(requests().find((r) => r.id === 'ARQ-002')?.status ?? 'Awaiting Platform Admin').toBe('Awaiting Platform Admin');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Field mapping stays with Marketing Technology.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(requests().find((r) => r.id === 'ARQ-002')?.status).toBe('Rejected'));
    expect(noticesTo(TRADE.id).map((n) => n.message)).toEqual([`ARQ-002 was rejected by ${ADMIN.name}: Field mapping stays with Marketing Technology.`]);
    expect(holdsPage(TRADE.id, 'integrations', storedRows<PageGrant>(ACCESS_COLLECTIONS.pageGrants))).toBe(false);
    await waitFor(() => expect(screen.queryByTestId('page-requests-waiting')).not.toBeInTheDocument());
  });

  it('nobody else sees the Approvals card', () => {
    storeRows(ACCESS_COLLECTIONS.requests, [...getAccessSeed('cpg').requests, pageRequest()]);
    asPerson(HR);
    mountPage(ApprovalsInbox, '/approvals', HR.role);
    expect(screen.queryByTestId('page-requests-waiting')).not.toBeInTheDocument();
  });
});
