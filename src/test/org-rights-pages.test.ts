/**
 * The document's approval rules on the pages that enforce them. Each proof mounts a page
 * as a person of the structure and shows that page refusing, then the right person
 * getting through. The rules themselves are proved on all four packs in org-rights.test.ts.
 */

import { createElement as h } from 'react';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useConfigHold } from '@/components/approvals/useConfigHold';
import { getEnterpriseDB } from '@/data/enterprise';
import { focusBrandId, retailBrandIds } from '@/data/enterprise/access';
import { orgPersonIdOf } from '@/data/enterprise/accessUsers';
import { ARCHITECTURE_COLLECTIONS, type ArchitectureVersion } from '@/data/enterprise/architecture';
import { AUTOMATION_COLLECTIONS, getAutomationSeed, type SlaPolicy } from '@/data/enterprise/automation';
import { FINANCE_COLLECTIONS, getFinanceSeed, type BudgetMove } from '@/data/enterprise/finance';
import { getClaimRequestSeed, type ClaimRequest } from '@/data/enterprise/guardrailRequests';
import { GUARDRAILS_COLLECTIONS } from '@/data/enterprise/guardrails';
import { CONFIG_CHANGE_COLLECTION, type ConfigChange, type LeadReview } from '@/data/enterprise/orgApproval';
import type { PlanRequest } from '@/data/enterprise/planning';
import { ESCALATION_QUEUE, SOCIAL_COLLECTIONS, getSocialSeed, type SocialPost } from '@/data/enterprise/social';
import { getPackDB } from '@/data/seed';
import type { AppRole } from '@/data/types';
import type { NewOrgRole } from '@/lib/orgRoles';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import ArchitecturePage from '@/pages/ArchitecturePage';
import AutomationPage from '@/pages/AutomationPage';
import FinancePage from '@/pages/FinancePage';
import GuardrailsPage from '@/pages/GuardrailsPage';
import PlanningPage from '@/pages/PlanningPage';
import SocialPage from '@/pages/SocialPage';
import { useCollection } from '@/store/DataStore';
import { settleOpenItems } from './sweep/architecture';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

const NOW = '2026-08-14T09:00:00.000Z';
const PR_LEAD: NewOrgRole = 'PR Lead / Corporate Communications Manager';

const button = (name: string | RegExp) => screen.queryByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const rowOf = (list: string, id: string) =>
  screen.queryAllByTestId(`${list}-row`).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
const swap = (role: AppRole, mount: (role: AppRole) => void) => {
  cleanup();
  mount(role);
};

const waitingOn = (lead: NewOrgRole, submitter: NewOrgRole): LeadReview => ({
  submittedBy: orgPersonIdOf(submitter), submittedAt: NOW, leadRole: lead, leadStakeholderId: orgPersonIdOf(lead), state: 'Waiting',
});

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('rule 1 on the page', () => {
  it('holds a coordinator\'s request from the CMO until the Store Marketing Manager has cleared it', () => {
    const seed = getEnterpriseDB().intakeRequests as PlanRequest[];
    const request: PlanRequest = {
      /* APPR-004: a store-level approval stays within the store budget, so the request is a local-sized one. */
      /* Report R59: seeded requests now carry their idea's market; this one names none, so the store's lead reads it. */
      ...seed[0], id: 'REQ-900', name: 'Local spring promotion', status: 'Submitted', locked: false, brandId: retailBrandIds()[0], requestedBudget: 5_000,
      regionIds: [],
      requesterStakeholderId: orgPersonIdOf('Local Promotions Coordinator'),
      leadReview: waitingOn('Store Marketing Manager', 'Local Promotions Coordinator'),
    };
    storeRows('intakeRequests', [request, ...seed]);
    const planning = (role: AppRole) => mountPage(PlanningPage, '/planning?tab=intake', role);

    const requestRow = () => screen.getByRole('button', { name: 'Local spring promotion' }).closest('tr') as HTMLElement;

    planning('CMO');
    expect(within(requestRow()).queryByRole('button', { name: 'Approve' })).toBeNull();

    swap('Social Media Manager', (role) => mountPage(ApprovalsInbox, '/approvals', role));
    expect(screen.queryByTestId('lead-queue')).toBeNull();

    swap('Store Marketing Manager', (role) => mountPage(ApprovalsInbox, '/approvals', role));
    expect(rowOf('lead-queue', 'REQ-900')).toBeDefined();
    click('Approve REQ-900');
    /* XC-004: confirmed in the shared dialog. */
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));

    swap('CMO', planning);
    expect(within(requestRow()).getByRole('button', { name: 'Approve' })).toBeInTheDocument();
  });
});

const crossBrandMove = (): BudgetMove => getFinanceSeed().moves.find((m) => m.sourceBrandId !== m.targetBrandId) as BudgetMove;
const reallocation = (role: AppRole) => mountPage(FinancePage, '/finance?tab=reallocation', role);

/* FIN-002: a move between brands is decided by the CFO (the Executive), no longer by the CMO, so the
   self-approval rule is shown for the Executive proposing one. */
describe('rule 2 on the page', () => {
  it('offers the CFO no decision on a move the CFO proposed', () => {
    const move = crossBrandMove();
    const cfo = getPackDB('default').stakeholders.find((s) => s.role === 'Executive')?.id ?? '';
    const own = { ...move, proposedByStakeholderId: cfo };
    storeRows(FINANCE_COLLECTIONS.moves, getFinanceSeed().moves.map((m) => (m.id === move.id ? own : m)));
    reallocation('Executive');
    expect(button(new RegExp(`^Approve ${move.id} as `))).toBeNull();
    expect(within(rowOf('finance-moves', move.id)).getByText('You proposed this, so someone else decides it.')).toBeInTheDocument();
  });
});

describe('rule 3 on the page', () => {
  /* GRD-001: the second signature used to enter the claim. Legal now approves it too. */
  it('leaves a claim in review after one signature and after two, and enters it once Legal approves', () => {
    const seed = getClaimRequestSeed();
    const request: ClaimRequest = { ...seed[0], id: 'CRQ-900', brandId: focusBrandId() };
    storeRows(GUARDRAILS_COLLECTIONS.claimRequests, [request, ...seed]);
    const claims = (role: AppRole) => mountPage(GuardrailsPage, '/guardrails?tab=claims', role);
    const stored = () => storedRows<ClaimRequest>(GUARDRAILS_COLLECTIONS.claimRequests).find((r) => r.id === 'CRQ-900');

    claims('Copywriter');
    expect(button('Approve CRQ-900')).toBeNull();

    swap('Creative Lead', claims);
    click('Approve CRQ-900');
    /* GRD-006: an approval carries a note on the evidence. */
    fireEvent.change(within(screen.getByTestId('decision-confirm')).getByLabelText(/Reason|Note/), { target: { value: 'Evidence read: proof and markets checked.' } });
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    expect(stored()).toMatchObject({ status: 'In review', signOffs: [{ role: 'Creative Lead' }] });
    expect(stored()?.claimId).toBeUndefined();
    expect(button('Approve CRQ-900')).toBeNull();

    swap('VP of Brand', claims);
    click('Approve CRQ-900');
    /* GRD-006: an approval carries a note on the evidence. */
    fireEvent.change(within(screen.getByTestId('decision-confirm')).getByLabelText(/Reason|Note/), { target: { value: 'Evidence read: proof and markets checked.' } });
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    expect(stored()).toMatchObject({ status: 'In review', signOffs: [{ role: 'Creative Lead' }, { role: 'VP of Brand' }] });
    expect(stored()?.claimId).toBeUndefined();

    swap('Legal/Compliance Reviewer', claims);
    click('Approve CRQ-900');
    /* GRD-006: an approval carries a note on the evidence. */
    fireEvent.change(within(screen.getByTestId('decision-confirm')).getByLabelText(/Reason|Note/), { target: { value: 'Evidence read: proof and markets checked.' } });
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    expect(stored()).toMatchObject({ status: 'Approved' });
    expect(stored()?.claimId).toBeTruthy();
  });
});

describe('rule 4 on the page', () => {
  it('keeps a version open after the CMO signs, and locks it once the VP of Brand has', () => {
    const versions = (role: AppRole) => mountPage(ArchitecturePage, '/architecture?tab=versions', role);
    const open = () => storedRows<ArchitectureVersion>(ARCHITECTURE_COLLECTIONS.versions).find((v) => v.id === 'ARV-003');
    const sign = (gate: string) => {
      click(`Approve as ${gate}`);
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Approve' }));
    };

    /* ARCH-001: the seeded orphan blocks every gate, so resolve it first. */
    settleOpenItems();
    versions('CMO');
    sign('CMO');
    expect(open()).toMatchObject({ status: 'In approval', locked: false });
    expect(button(/^Approve as/)).toBeNull();

    swap('VP of Brand', versions);
    sign('VP of Brand');
    expect(open()).toMatchObject({ status: 'Approved', locked: true });
  });
});

describe('rule 5 on the page', () => {
  /* FIN-002: the CMO proposes and no longer decides; the CFO (the Executive) applies a move between brands. */
  it('gives a VP and the CMO nothing on a move between brands, and the CFO the decision that applies it', () => {
    const move = crossBrandMove();
    const stored = () => storedRows<BudgetMove>(FINANCE_COLLECTIONS.moves).find((m) => m.id === move.id);
    reallocation('VP of Retail');
    expect(button(new RegExp(`^Approve ${move.id} as `))).toBeNull();
    expect(stored()).toBeUndefined();

    swap('CMO', reallocation);
    expect(button(new RegExp(`^Approve ${move.id} as `))).toBeNull();

    swap('Executive', reallocation);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Approve ${move.id} as `) }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: /^Approve/ }));
    expect(stored()).toMatchObject({ status: 'Applied' });
  });
});

describe('rule 6 on the page', () => {
  const seed = getSocialSeed();
  const base = seed.posts.find((p) => p.brandId === focusBrandId() && p.kind === 'organic') as SocialPost;
  const draft: SocialPost = {
    ...base, id: 'SPO-900', status: 'Draft', authorStakeholderId: orgPersonIdOf('Social Media Specialist'),
    leadReview: waitingOn('Social Media Manager', 'Social Media Specialist'),
  };
  const openPost = (role: AppRole) => {
    mountPage(SocialPage, '/social', role);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'List' }));
    fireEvent.click(within(rowOf('social-posts', 'SPO-900')).getByRole('button'));
  };

  it('lets the Social Media Manager publish only once a post is approved, and nobody below approve it', () => {
    storeRows(SOCIAL_COLLECTIONS.posts, [draft, ...seed.posts]);
    openPost('Social Media Specialist');
    expect(button('Approve post')).toBeNull();
    expect(button('Publish post')).toBeNull();

    swap('Content Strategist / Copywriter', openPost);
    expect(button('Approve post')).toBeNull();
    expect(button('Publish post')).toBeNull();

    swap('Social Media Manager', openPost);
    expect(button('Publish post')).toBeNull();
    click('Approve post');

    swap('Social Media Manager', openPost);
    expect(button('Publish post')).toBeInTheDocument();
  });
});

describe('rule 7 on the page', () => {
  const seed = getAutomationSeed();
  const policy = seed.slaPolicies[0];
  const held: { write?: () => void } = {};

  function Probe() {
    const slas = useConfigHold(useCollection<SlaPolicy>(AUTOMATION_COLLECTIONS.slaPolicies, seed.slaPolicies), AUTOMATION_COLLECTIONS.slaPolicies, 'Automation');
    held.write = () => slas.updateIn(policy.id, { targetHours: 99 });
    return null;
  }

  it('holds the MarTech specialist\'s change until a VP approves it, and only a VP can', () => {
    mountPage(AutomationPage, '/automation', 'MarTech / Marketing Automation Specialist', h(Probe));
    expect(screen.getByTestId('config-hold-note')).toBeInTheDocument();
    act(() => held.write?.());
    const waiting = storedRows<ConfigChange>(CONFIG_CHANGE_COLLECTION);
    expect(waiting).toHaveLength(1);
    expect(storedRows<SlaPolicy>(AUTOMATION_COLLECTIONS.slaPolicies)).toEqual([]);

    swap('Social Media Manager', (role) => mountPage(ApprovalsInbox, '/approvals', role));
    expect(screen.queryByTestId('config-queue')).toBeNull();

    swap('VP of Digital Marketing', (role) => mountPage(ApprovalsInbox, '/approvals', role));
    click(`Approve ${waiting[0].id}`);
    /* XC-004: confirmed in the shared dialog. */
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    expect(storedRows<SlaPolicy>(AUTOMATION_COLLECTIONS.slaPolicies).find((p) => p.id === policy.id)?.targetHours).toBe(99);
  });
});

describe('rule 8 on the page', () => {
  const item = getSocialSeed().inbox.find((i) => i.brandId === focusBrandId() && !i.escalationId);
  const openItem = (role: AppRole) => {
    mountPage(SocialPage, '/social?tab=inbox', role);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'All items' }));
    fireEvent.click(screen.getAllByRole('button', { name: `Open ${item?.handle}` })[0]);
  };

  it('lets the Social Media Manager escalate to the PR Lead, and not a Content Strategist', () => {
    openItem('Social Media Manager');
    fireEvent.change(screen.getByLabelText('Note for corporate communications'), { target: { value: 'This is turning into a crisis.' } });
    click('Escalate to corporate communications');
    const [escalation] = storedRows<{ id: string; ownerStakeholderId: string }>(ESCALATION_QUEUE.escalations);
    expect(escalation.ownerStakeholderId).toBe(orgPersonIdOf(PR_LEAD));
    /* WF-009: the owner's notice names the escalator and the deadline (it was a "Crisis alert"). */
    const alert = storedRows<{ id: string; recipientStakeholderId: string }>('notifications').find((n) => n.id === `NTF-SES-${escalation.id}`);
    expect(alert?.recipientStakeholderId).toBe(orgPersonIdOf(PR_LEAD));

    swap('Content Strategist / Copywriter', (role) => mountPage(SocialPage, '/social?tab=inbox', role));
    expect(screen.queryByRole('tab', { name: 'All items' })).toBeNull();
    expect(button('Escalate to corporate communications')).toBeNull();
  });
});
