/**
 * APPR-001 on Meridian. A decision dialog shows what is being approved and what blocks it:
 * the Chief Executive approving the escalated go-live APR-011 sees the rejected launch
 * page, the serum still in stability testing and the open brief sign-off APR-002, and
 * cannot approve while APR-002 is open; Claims Counsel approving the high-risk serum
 * render EXA-002 sees its preview, claims and rule-check findings, and must comment.
 * The rules are proved on their own, then on the approvals inbox.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { decisionCommentError, unversionedDecisionLabel } from '@/data/enterprise/approvalGov';
import { decisionFacts } from '@/data/enterprise/decisionContext';
import { decideApproval, getExecutionSeed, type ExecutionApproval } from '@/data/enterprise/execution';
import { decisionCommentRequirement } from '@/data/enterprise/orgApproval';
import { getPackDB } from '@/data/seed';
import type { Approval } from '@/data/types';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const approvalOf = (id: string) => db.approvals.find((a) => a.id === id) as Approval;
const sources = { campaigns: db.campaigns, contents: db.contents, contentVersions: db.contentVersions, briefs: db.briefs, approvals: db.approvals };
const execution = getExecutionSeed(PACK);
const exa002 = execution.approvals.find((a) => a.id === 'EXA-002') as ExecutionApproval;
const CAMPAIGN_TITLE = 'Glow Pure Lightweight Serum Launch — India';

describe('APPR-001: the decision rules on Meridian', () => {
  it('lists the three blocking facts on the CMP-002 go-live and blocks Approve while APR-002 is open', () => {
    const { facts, approveBlock } = decisionFacts(approvalOf('APR-011'), sources, PACK);
    expect(facts).toEqual([
      'Glow Pure serum launch page CNT-003 rejected (APR-009)',
      'Glow Pure lightweight serum in stability testing: ST-2026-034 runs to Dec 18, 2026',
      'Brief BRF-002 sign-off APR-002 still open',
    ]);
    expect(approveBlock).toBe('Blocked: the brief sign-off APR-002 is still open');
  });

  it('lifts the block once the brief is signed, and leaves other subjects alone', () => {
    const signed = db.approvals.map((a) => (a.id === 'APR-002' ? { ...a, status: 'Approved' as const } : a));
    const after = decisionFacts(approvalOf('APR-011'), { ...sources, approvals: signed }, PACK);
    expect(after.approveBlock).toBeNull();
    expect(after.facts).toHaveLength(2);
    expect(decisionFacts(approvalOf('APR-024'), sources, PACK)).toEqual({ facts: [], approveBlock: null });
  });

  it('requires a comment on an escalated or high-risk item, whatever the decision', () => {
    expect(decisionCommentRequirement({ escalated: true })).toMatch(/escalated/);
    expect(decisionCommentRequirement({ tier: 'high' })).toMatch(/high-risk/);
    expect(decisionCommentRequirement({ tier: 'medium' })).toBeNull();
    const required = decisionCommentRequirement({ escalated: true });
    expect(decisionCommentError('Approved', '  ', required)).toBe(required);
    expect(decisionCommentError('Approved', 'Signed off with the CEO.', required)).toBeNull();
    /* Unchanged: an ordinary approval may still go without a comment. */
    expect(decisionCommentError('Approved', '')).toBeNull();
  });

  it('refuses to decide the high-risk EXA-002 without a comment', () => {
    expect(exa002).toMatchObject({ tier: 'high', status: 'Pending', approverStakeholderId: 'STK-003' });
    const task = execution.tasks.find((t) => t.id === exa002.taskId);
    if (!task) throw new Error('no task behind EXA-002');
    const counsel = db.stakeholders.find((s) => s.id === 'STK-003');
    if (!counsel) throw new Error('no Claims Counsel');
    const actor = { role: counsel.role, stakeholderId: counsel.id, brandIds: counsel.brandIds, agency: null };
    const input = { approval: exa002, task, tasks: execution.tasks, decision: 'Approved' as const, actor };
    const refused = decideApproval({ ...input, comment: '' });
    expect(refused.ok).toBe(false);
    if (refused.ok === false) expect(refused.errors.comment).toMatch(/high-risk/);
    expect(decideApproval({ ...input, comment: 'Cleared: CLM-004 is not on the render.' }).ok).toBe(true);
  });

  it('says what an unversioned decision covers', () => {
    expect(unversionedDecisionLabel()).toBe('No version: decision applies to the record as of Oct 31, 2026');
  });
});

describe('APPR-001 on the Meridian approvals inbox', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const dialog = () => within(screen.getByRole('dialog'));

  it('as Chief Executive, Approve on APR-011 shows the three blocking facts and is blocked while APR-002 is open', () => {
    mountPage(ApprovalsInbox, '/approvals', 'Executive');
    fireEvent.click(screen.getByRole('button', { name: `Approve: ${CAMPAIGN_TITLE}` }));

    const facts = within(dialog().getByTestId('decision-facts')).getAllByRole('listitem').map((li) => li.textContent);
    expect(facts).toEqual([
      'Glow Pure serum launch page CNT-003 rejected (APR-009)',
      'Glow Pure lightweight serum in stability testing: ST-2026-034 runs to Dec 18, 2026',
      'Brief BRF-002 sign-off APR-002 still open',
    ]);
    expect(dialog().getByTestId('decision-blocked')).toHaveTextContent('Blocked: the brief sign-off APR-002 is still open');
    expect(dialog().getByText('No version: decision applies to the record as of Oct 31, 2026.')).toBeInTheDocument();
    expect(dialog().queryByText(/Not versioned/)).toBeNull();
    /* Escalated: the comment is required, and Approve itself is held back. */
    expect(dialog().getByLabelText('Comment (required)')).toBeInTheDocument();
    const approve = dialog().getByRole('button', { name: 'Approve' });
    expect(approve).toBeDisabled();
    fireEvent.change(dialog().getByLabelText('Comment (required)'), { target: { value: 'Go.' } });
    fireEvent.click(approve);
    expect(storedRows<Approval>('approvals').find((a) => a.id === 'APR-011')?.status ?? 'Escalated').toBe('Escalated');
  });

  it('as Chief Executive, Reject on APR-011 needs a comment and is not blocked', () => {
    mountPage(ApprovalsInbox, '/approvals', 'Executive');
    fireEvent.click(screen.getByRole('button', { name: `Reject: ${CAMPAIGN_TITLE}` }));
    expect(dialog().queryByTestId('decision-blocked')).toBeNull();
    expect(dialog().getByRole('button', { name: 'Reject' })).toBeEnabled();
  });

  it('as Claims Counsel, Approve on EXA-002 shows the preview, claims and findings, and requires a comment', () => {
    mountPage(ApprovalsInbox, '/approvals', 'Legal/Compliance Reviewer');
    fireEvent.click(screen.getByRole('button', { name: 'Approve: glow-pure-serum-30ml-render.png' }));

    expect(dialog().getByTestId('approval-subject-preview')).toBeInTheDocument();
    expect(within(dialog().getByTestId('decision-claims')).getByText(/^CLM-004 /)).toBeInTheDocument();
    expect(within(dialog().getByTestId('decision-findings')).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(dialog().getByTestId('decision-comment-rule')).toHaveTextContent(/high-risk/);

    fireEvent.click(dialog().getByRole('button', { name: 'Approve' }));
    expect(dialog().getAllByText('This is a high-risk item, so the decision needs a comment.').length).toBeGreaterThan(0);
    expect(storedRows<ExecutionApproval>('execution.approvals').find((a) => a.id === 'EXA-002')?.status ?? 'Pending').toBe('Pending');
  });
});
