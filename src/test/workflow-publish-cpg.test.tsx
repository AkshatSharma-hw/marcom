/**
 * ADMIN-003 on Meridian, the entry's own Check: Publish v2 shows "Awaiting approval by
 * CMO"; SLA 0 blocks Publish; the CMO approves and v2 becomes current.
 *
 * Before this, Publish wrote v2 at once under a new id (WF-006) and an SLA of 0 was
 * quietly turned into 1 hour. No earlier test encoded that behaviour.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));

import { WORKFLOW_CHANGE_COLLECTION, type WorkflowChange } from '@/data/enterprise/workflowChange';
import type { Workflow } from '@/data/types';
import AdminPage from '@/pages/AdminPage';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* WF-001's third stage, "Brand approval", on the shared seed. */
const BRAND_STAGE = 'WFS-003';
const field = (id: string) => document.getElementById(id) as HTMLElement;
const publish = () => screen.getByRole('button', { name: 'Publish v2' });

function editBrandApproval(slaHours: string) {
  mountPage(AdminPage, '/admin', 'Platform Admin');
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.keyDown(field(`stage-${BRAND_STAGE}-assignee`), { key: 'ArrowDown' });
  fireEvent.click(screen.getByRole('option', { name: 'Executive' }));
  fireEvent.change(field(`stage-${BRAND_STAGE}-sla`), { target: { value: slaHours } });
}

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ADMIN-003 on the cpg pack', () => {
  it('blocks Publish with a stage SLA of 0 and says why', () => {
    editBrandApproval('0');
    expect(screen.getByTestId('workflow-sla-problem')).toHaveTextContent('Each stage needs an SLA of at least 1 hour.');
    expect(publish()).toBeDisabled();
    expect(publish()).toHaveAccessibleDescription('Each stage needs an SLA of at least 1 hour.');
    fireEvent.change(field(`stage-${BRAND_STAGE}-sla`), { target: { value: '1' } });
    expect(screen.queryByTestId('workflow-sla-problem')).not.toBeInTheDocument();
    expect(publish()).toBeEnabled();
  });

  it('holds v2 for the CMO, and publishes it as WF-001 v2 once the CMO approves', () => {
    editBrandApproval('1');
    fireEvent.click(publish());

    /* Nothing published: v1 is current and the change waits. */
    expect(screen.getByTestId('workflow-pending')).toHaveTextContent(
      'Awaiting approval by CMO or a VP: Standard Content Review v2: Brand approval → Executive, SLA 1 h. v1 stays current until then.',
    );
    expect(screen.getByText('v1 · current')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled();
    expect(storedRows<Workflow>('workflows').filter((w) => w.name === 'Standard Content Review')).toHaveLength(0);
    const [change] = storedRows<WorkflowChange>(WORKFLOW_CHANGE_COLLECTION);
    expect(change).toMatchObject({ status: 'Waiting', lineageId: 'WF-001', toVersion: 2 });
    cleanup();

    /* The admin who proposed it has no queue to approve it from. */
    mountPage(ApprovalsInbox, '/approvals', 'Platform Admin');
    expect(screen.queryByTestId('workflow-queue')).not.toBeInTheDocument();
    cleanup();

    mountPage(ApprovalsInbox, '/approvals', 'CMO');
    const row = within(screen.getByTestId('workflow-queue'));
    expect(row.getByText(
      'Marketing Technology Admin, Meridian proposed Standard Content Review v2: Brand approval → Executive, SLA 1 h. Approve or reject.',
    )).toBeInTheDocument();
    fireEvent.click(row.getByRole('button', { name: 'Approve Standard Content Review v2' }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    expect(storedRows<WorkflowChange>(WORKFLOW_CHANGE_COLLECTION)[0]).toMatchObject({ status: 'Approved', publishedId: 'WF-001-v2' });
    cleanup();

    mountPage(AdminPage, '/admin', 'Platform Admin');
    expect(screen.getByText('v2 · current')).toBeInTheDocument();
    expect(screen.queryByTestId('workflow-pending')).not.toBeInTheDocument();
    expect(screen.getByText('WF-001 v2')).toBeInTheDocument();
    expect(screen.getByText('WF-001 v1')).toBeInTheDocument();
    const v2 = storedRows<Workflow>('workflows').find((w) => w.id === 'WF-001-v2');
    expect(v2).toMatchObject({ version: 2, slaHours: 27 });
  });
});
