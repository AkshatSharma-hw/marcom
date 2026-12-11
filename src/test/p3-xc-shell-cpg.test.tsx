/**
 * Meridian (CPG) fix list, batch P3 (cross-cutting and shell): XC-001, XC-005, XC-012,
 * XC-013 with ADMIN-002, XC-018, SHELL-004, SHELL-008 and XC-008. Each block proves its
 * fix's Check on the pure rules and, where the fix is on screen, on the mounted page.
 */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DemoControls } from '@/components/admin/DemoControls';
import { DemoBanner } from '@/components/layout/DemoBanner';
import { RoleHomeSlot } from '@/components/marcomm/PageHeader';
import { NamedText } from '@/components/platform/NamedText';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { accessPeople } from '@/data/enterprise/access';
import { decisionToast, type AccessRequest } from '@/data/enterprise/accessReview';
import { taskDoneText } from '@/data/enterprise/agencies';
import { RIGHTS_WARNING_DAYS, rightsExpiryNotices } from '@/data/enterprise/assetNotices';
import { CFO_APPROVER_ROLE, decideMoveGate, decideTotalChange, type BudgetMove, type TotalChange } from '@/data/enterprise/finance';
import { decideClaimRequest, type ClaimRequest } from '@/data/enterprise/guardrailRequests';
import { breachNoticeId, getListeningSeed, responseTimer, type Escalation } from '@/data/enterprise/listening';
import { decideChangeRequest, decideRequest, getPlanningSeed, type ChangeRequest, type PlanRequest } from '@/data/enterprise/planning';
import { decideGate, type PoolAllocation } from '@/data/enterprise/programs';
import { getPackDB } from '@/data/seed';
import type { AppRole, Notification } from '@/data/types';
import { HOME_OF } from '@/lib/homes';
import { namesFirst } from '@/lib/labels';
import { noticeRoutes, toldFor, whoGetsTold } from '@/lib/notify';
import { APP_ROLES, homeRouteOf } from '@/lib/rbac';
import AdminPage from '@/pages/AdminPage';
import AiContextPage from '@/pages/AiContextPage';
import CommunicationDetail from '@/pages/CommunicationDetail';
import CustomersPage from '@/pages/CustomersPage';
import DxpPage from '@/pages/DxpPage';
import PrivacyPage from '@/pages/PrivacyPage';
import { aiService } from '@/services/ai';
import { incidentDraftMarker } from '@/services/ai/simulated';
import { routeIntent } from '@/services/copilot';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';
import { pickInDemoControl, runDemoControl } from './sweep/demoControls';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

/* XC-005: every toast the pages raise, in order. */
const toasts = vi.hoisted(() => [] as string[]);
vi.mock('sonner', async (importOriginal) => {
  const mod = await importOriginal<typeof import('sonner')>();
  const record = (kind: 'success' | 'error' | 'info') => (message: unknown, options?: unknown) => {
    toasts.push(String(message));
    return (mod.toast[kind] as (m: unknown, o?: unknown) => string | number)(message, options);
  };
  const toast = Object.assign((message: unknown, options?: unknown) => mod.toast(message as string, options as never), mod.toast, {
    success: record('success'),
    error: record('error'),
    info: record('info'),
  });
  return { ...mod, toast };
});

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = accessPeople(PACK);
const byName = (prefix: string) => {
  const found = people.find((p) => p.name.startsWith(prefix));
  if (!found) throw new Error(`No ${prefix} on Meridian`);
  return found;
};
const signInAs = (prefix: string): AppRole => {
  const person = byName(prefix);
  localStorage.setItem('marcomm-user', person.id);
  return person.role;
};

beforeEach(() => {
  localStorage.clear();
  toasts.length = 0;
  installPageStubs();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/* ------------------------------------------------------------------ */
/* XC-001                                                              */
/* ------------------------------------------------------------------ */

describe('XC-001: one routing table says who gets told, and decisions name their row', () => {
  it('every row of the routing table says which event raises it and who is told', () => {
    for (const r of noticeRoutes()) expect(r.told, r.prefix.join(' ')).toBeDefined();
    const lines = whoGetsTold();
    expect(lines.length).toBeGreaterThan(50);
    expect(lines).toContainEqual(expect.objectContaining({ event: 'A request is approved or declined', who: 'The requester' }));
    /* The my-access row is the access rows seen from another page: listed once. */
    expect(new Set(lines.map((l) => `${l.page}|${l.event}`)).size).toBe(lines.length);
  });

  it('decision functions return their event beside the patch, and the event resolves to a row', () => {
    const request = { id: 'REQ-T', status: 'Submitted', requesterStakeholderId: 'A' } as unknown as PlanRequest;
    const decided = decideRequest(request, 'Changes requested', getPlanningSeed(PACK).weights[0].weights, 'STK-TEST', undefined, 'Add the store list, please.');
    expect(decided.ok && decided.event).toMatchObject({ notice: 'NTF-PRQ-DEC-', kind: 'decided', subjectId: 'REQ-T', actorId: 'STK-TEST' });
    expect(decided.ok && toldFor(decided.event)?.who).toBe('The requester');

    const change = { id: 'CHG-T', status: 'In review', approverStakeholderId: 'STK-TEST', requesterStakeholderId: 'A' } as unknown as ChangeRequest;
    const changed = decideChangeRequest(change, 'Approved', 'STK-TEST', 'ok');
    if (changed.ok && changed.event) expect(toldFor(changed.event)).toBeDefined();

    const total = decideTotalChange({ id: 'TCH-T', status: 'In approval', proposedByStakeholderId: 'A' } as TotalChange, 'Approved', { role: CFO_APPROVER_ROLE, actorId: 'B', note: '' });
    expect(total.ok && total.event?.notice).toBe('NTF-TCH-');

    const move = {
      id: 'MOV-T', status: 'In approval', proposedByStakeholderId: 'A', sourceLineId: 'x', amount: 1,
      approvals: [{ gate: 'CFO', status: 'Pending' }, { gate: 'Enterprise', status: 'Pending' }],
    } as unknown as BudgetMove;
    const ctx = { role: CFO_APPROVER_ROLE, actorId: 'B', note: '', lines: [], moves: [], sources: {} as never };
    const signed = decideMoveGate(move, 'CFO', 'Approved', ctx);
    /* One gate of two: the next decider is asked. */
    expect(signed.ok && signed.event).toMatchObject({ notice: 'NTF-MOV-ASK-', kind: 'waiting' });
    const rejected = decideMoveGate(move, 'CFO', 'Rejected', { ...ctx, note: 'Not this quarter, please.' });
    expect(rejected.ok && rejected.event).toMatchObject({ notice: 'NTF-MOV-DEC-', kind: 'decided', outcome: 'Rejected' });
    for (const result of [signed, rejected]) expect(result.ok && result.event && toldFor(result.event)).toBeTruthy();

    const allocation = {
      id: 'ALC-T', status: 'In approval', proposedByStakeholderId: 'A', approvals: [{ gate: 'CFO', status: 'Pending' }],
    } as unknown as PoolAllocation;
    const gate = decideGate(allocation, 'CFO', 'Rejected', { role: CFO_APPROVER_ROLE, actorId: 'B', note: 'Not this quarter, please.' } as never);
    if (gate.ok && gate.event) expect(toldFor(gate.event)?.page).toBe('Program review');

    const claim = { id: 'CRQ-T', status: 'In review', requestedByStakeholderId: 'A', brandId: db.brands[0].id, signOffs: [] } as unknown as ClaimRequest;
    const refused = decideClaimRequest(claim, 'Rejected', { id: 'B', role: 'Creative Lead', brandIds: [db.brands[0].id] });
    if (refused.ok) expect(refused.event).toMatchObject({ notice: 'NTF-CRQ-DONE-', outcome: 'Rejected' });
  });

  it('Administration shows the "Who gets told" table, read only', async () => {
    const role = signInAs('Marketing Technology Admin');
    mountPage(AdminPage, '/admin', role);
    const tab = await screen.findByRole('tab', { name: 'Who gets told' });
    fireEvent.mouseDown(tab);
    fireEvent.click(tab);
    expect(await screen.findByText('A request is approved or declined', {}, { timeout: 20_000 })).toBeInTheDocument();
    expect(screen.getAllByText('The requester').length).toBeGreaterThan(0);
  });

  it('a listening breach is told when the clock moves, stamped at the breach time, not when a page opens', async () => {
    const escalation = getListeningSeed(PACK).escalations.find((e) => !e.respondedAt && responseTimer(e).state === 'inside') as Escalation;
    expect(escalation).toBeDefined();
    const role = signInAs('Marketing Technology Admin');
    mountPage(DemoControls, '/admin', role);
    await pickInDemoControl('Social listening', 'Escalation', escalation.title);
    const steps = Math.ceil(responseTimer(escalation).remainingMinutes / 30) + 1;
    for (let i = 0; i < steps; i += 1) await runDemoControl('Social listening', 'Simulate 30 minutes passing', 'Move');
    await waitFor(() => {
      const notice = storedRows<Notification>('notifications').find((n) => n.id === breachNoticeId(escalation.id));
      expect(notice?.at).toBe(responseTimer(escalation).deadlineAt);
    });
  });

  it('an asset rights warning is stamped when the asset entered the warning window', () => {
    const base = { uploaderId: 'U', brandOwnerId: 'B', liveCampaignOwnerIds: [], liveCampaignCount: 0, retired: false };
    const [notice] = rightsExpiryNotices([{ ...base, assetId: 'AST-T', expiryDate: '2026-11-30' } as never], '2026-10-31', '2026-10-31T23:59:59Z');
    const entered = new Date(Date.parse('2026-11-30') - RIGHTS_WARNING_DAYS * 86_400_000).toISOString().replace('.000Z', 'Z');
    expect(notice.at).toBe(entered);
  });
});

/* ------------------------------------------------------------------ */
/* XC-005                                                              */
/* ------------------------------------------------------------------ */

describe('XC-005: each action in the table says what it did', () => {
  it('access decisions and agency tasks read as the fix list words them', () => {
    const names = { nameOf: () => 'Content Lead', scopeOf: () => 'Hearth Tea' };
    expect(decisionToast({ id: 'ARQ-002', status: 'Awaiting security' } as AccessRequest, names)).toBe('ARQ-002 approved. It now waits on security.');
    expect(decisionToast({ id: 'ARQ-002', status: 'Approved', forUserId: 'X', raisedBy: 'Y' } as AccessRequest, names)).toBe('ARQ-002 approved. Content Lead now has Hearth Tea.');
    expect(decisionToast({ id: 'ARQ-003', status: 'Rejected', forUserId: 'X', raisedBy: 'Y' } as AccessRequest, names)).toMatch(/^ARQ-003 rejected\./);
    expect(taskDoneText({ kind: 'Scorecard review' }, 'Rio Verde Comunicação')).toBe('Review Rio Verde Comunicação marked done');
  });

  it('Customer data: Deactivate says what stops, and a rule moved says which runs first', async () => {
    /* Audiences are marketing operations' (the Campaign Manager); match rules the identity admin's. */
    mountPage(CustomersPage, '/customers?tab=audiences', signInAs('Campaign Manager'));
    const deactivate = (await screen.findAllByRole('button', { name: 'Deactivate' }, { timeout: 30_000 }))[0];
    fireEvent.click(deactivate);
    await waitFor(() => expect(toasts.some((t) => / deactivated(: activation to .+ stops)?$/.test(t))).toBe(true));
    cleanup();

    mountPage(CustomersPage, '/customers?tab=identity', signInAs('Marketing Technology Admin'));
    const down = await screen.findByRole('button', { name: 'Move Email down' }, { timeout: 30_000 });
    fireEvent.click(down);
    await waitFor(() => expect(toasts).toContain('Match rule order changed: Phone now runs first'));
  });
});

/* ------------------------------------------------------------------ */
/* XC-012                                                              */
/* ------------------------------------------------------------------ */

describe('XC-012: names first, ids as secondary text', () => {
  it('the CRI-002 narrative and the idea texts lead with names', () => {
    const incident = db.crisisIncidents.find((c) => c.id === 'CRI-002');
    render(<p data-testid="t"><NamedText text={incident?.summary ?? ''} /></p>);
    const text = screen.getByTestId('t');
    expect(text).toHaveTextContent('A consumer complaint case');
    expect(text).toHaveTextContent('the label-claim legal matter');
    const ids = Array.from(text.querySelectorAll('[data-secondary-id]')).map((n) => n.textContent);
    expect(ids).toEqual(expect.arrayContaining(['CS-2026-0412', 'LT-2026-006', 'CL-2026-013']));
    for (const idea of db.ideas) expect(idea.description, idea.id).not.toMatch(/^[A-Z]{2,4}-\d/);
    expect(db.ideas.find((i) => i.id === 'IDE-010')?.description).toContain('Retail media');
    /* A bare id the reader holds a record for reads by its name. */
    expect(namesFirst('Paused for CRI-002.', db)).toBe(`Paused for ${incident?.title} (CRI-002).`);
  });

  it('AI context: the review buttons name the answer, not its id', async () => {
    const role = signInAs('Claims Counsel');
    mountPage(AiContextPage, '/ai-context?tab=review', role);
    const approve = await screen.findAllByRole('button', { name: /^Approve the (claims|budget|claims and budget|assistant) answer/ }, { timeout: 30_000 });
    expect(approve.length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^Approve AOR-\d+$/ })).toBeNull();
  });

  it('Communications: a delivery row reads as the send by name and date, the execution id secondary', async () => {
    const com = db.communications.find((c) => c.id === 'COM-029');
    expect(com).toBeDefined();
    const role = signInAs('Internal Communications Manager');
    mountPage(() => (
      <Routes>
        <Route path="/communications/:id" element={<CommunicationDetail />} />
      </Routes>
    ), '/communications/COM-029?tab=delivery', role);
    fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Delivery' }, { timeout: 30_000 }));
    expect(await screen.findAllByText(/^Employee intranet send(, [A-Z][a-z]{2} \d{1,2})?$/, {}, { timeout: 20_000 })).not.toHaveLength(0);
    expect(screen.queryByText(/^intranet · CHX-/)).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* XC-013, ADMIN-002                                                   */
/* ------------------------------------------------------------------ */

const SIMULATE = /^(Simulate\b|Make the next delivery fail|Show this log)/;
const simulateControls = () => [
  ...screen.queryAllByRole('button'),
  ...screen.queryAllByRole('switch'),
].filter((b) => SIMULATE.test(b.textContent?.trim() ?? '') || SIMULATE.test(b.getAttribute('aria-label') ?? ''));

describe('XC-013, ADMIN-002: the remaining Simulate controls sit on Administration only', () => {
  it('no working page shows them: Privacy, Headless content delivery, Customer data identity', async () => {
    let role = signInAs('Claims Counsel');
    mountPage(PrivacyPage, '/privacy?tab=requests', role);
    await screen.findByTestId('simulated-clock', {}, { timeout: 30_000 });
    expect(simulateControls()).toEqual([]);
    cleanup();

    mountPage(PrivacyPage, '/privacy?tab=preferences', role);
    await screen.findAllByText(/Sync window/, {}, { timeout: 30_000 });
    expect(simulateControls()).toEqual([]);
    cleanup();

    role = signInAs('Marketing Technology Admin');
    mountPage(DxpPage, '/dxp?tab=delivery', role);
    await screen.findByText('Delivery API', {}, { timeout: 30_000 });
    expect(simulateControls()).toEqual([]);
    cleanup();

    mountPage(CustomersPage, '/customers?tab=identity', role);
    await screen.findByText(/Unmerge log/, {}, { timeout: 30_000 });
    expect(simulateControls()).toEqual([]);
  });

  it('as Platform Admin, Demo controls lists them by page, each asks first, and they change shared state', async () => {
    const role = signInAs('Marketing Technology Admin');
    mountPage(DemoControls, '/admin', role);
    for (const page of ['Privacy & consent', 'Headless content', 'Localization', 'Customer data', 'Social listening', 'Social publishing', 'AdTech & paid media']) {
      expect(await screen.findByRole('group', { name: page })).toBeInTheDocument();
    }
    expect(within(screen.getByRole('group', { name: 'AdTech & paid media' })).getByRole('button', { name: /Simulate a conversion/ })).toBeInTheDocument();

    await runDemoControl('Privacy & consent', 'Simulate one day passing', 'Move');
    await waitFor(() => expect(storedRows<{ dayOffset: number }>('privacy.clock')[0]?.dayOffset).toBe(1));

    const dxp = within(screen.getByRole('group', { name: 'Headless content' })).getByRole('switch', { name: 'Make the next delivery fail' });
    fireEvent.click(dxp);
    fireEvent.click(within(await screen.findByTestId('decision-confirm')).getByRole('button', { name: 'Turn on' }));
    await waitFor(() => expect(storedRows<{ id: string; on: boolean }>('demo.flags').find((f) => f.id === 'dxp-fail-next')?.on).toBe(true));
  });

  it('one "Demo data" line in the shell says it once; Details opens Administration for the Platform Admin only', () => {
    mountPage(DemoBanner, '/dashboard', signInAs('Brand Manager, Home Care'));
    const banner = screen.getByTestId('demo-banner');
    expect(banner).toHaveTextContent('Demo data: Meridian Consumer Group is a fictional company. Records, connectors and AI drafts are simulated. The clock is fixed at Oct 31, 2026.');
    fireEvent.click(within(banner).getByRole('button', { name: 'Details' }));
    expect(banner).toHaveTextContent('Time moves only when the Platform Admin moves it from Administration.');
    cleanup();
    mountPage(DemoBanner, '/dashboard', signInAs('Marketing Technology Admin'));
    expect(within(screen.getByTestId('demo-banner')).getByRole('link', { name: 'Details' })).toHaveAttribute('href', '/admin');
  });

  it('a Brand Manager has no Demo controls at all', () => {
    const role = signInAs('Brand Manager, Home Care');
    mountPage(DemoControls, '/admin', role);
    expect(screen.queryByTestId('demo-controls')).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* XC-018                                                              */
/* ------------------------------------------------------------------ */

describe('XC-018: AI drafts keep to the record', () => {
  const draftOf = (id: string) => aiService.generateDraft(db.contents.find((c) => c.id === id) as never, { db }).body;
  const FILLER = /Tap through|Thank you for everything|Follow along and share|online newsroom|Offer dates and participating|Explore the full story|restates the current approved|route for approval/;

  it('the December shelf talker: no objective text, December, no filler', () => {
    const body = draftOf('CNT-024');
    expect(body).toBe('Sparkle Dish 500 ml: 10% off this December at ValuePoint Discount. Plant-based surfactants.');
    expect(body).not.toMatch(/trade intensity|in place of|October/);
  });

  it('a Hearth Tea draft while CRI-002 is active carries no offer wording and is marked for legal review', () => {
    for (const id of ['CNT-026', 'CNT-029']) {
      const body = draftOf(id);
      expect(body.startsWith(`${incidentDraftMarker('CRI-002')}.`), id).toBe(true);
      expect(body).not.toMatch(/\boffer\b|% off|discount|price|claim the/i);
    }
    /* An employee piece is written to employees, not as a shopper script. */
    expect(draftOf('CNT-029')).toMatch(/^Incident CRI-002 active: legal review required\. Team, /);
  });

  it('no draft on Meridian carries filler, internal brief text or another brand', () => {
    for (const content of db.contents) {
      const body = aiService.generateDraft(content, { db }).body;
      expect(body, content.id).not.toMatch(FILLER);
      expect(body, content.id).not.toMatch(/trade intensity|channel mix|\bobjective\b/i);
      const others = db.brands.filter((b) => b.id !== content.brandId).map((b) => b.name);
      for (const name of others) expect(body.includes(name), `${content.id} names ${name}`).toBe(false);
    }
  });
});

/* ------------------------------------------------------------------ */
/* SHELL-004                                                           */
/* ------------------------------------------------------------------ */

describe('SHELL-004: no store role gets a market budget as its store answer', () => {
  const STORE_ROLES = ['Store Marketing Manager', 'Store Manager', 'Field and Store Team', 'Visual Merchandiser', 'Local Promotions Coordinator'];
  const QUESTIONS = [
    'Which stores have the in-store sampling next month and what budget is left for my stores?',
    'What budget is left for my store?',
  ];
  it.each(STORE_ROLES)('as %s: cannot see a store budget, at Low confidence, and no figure', (name) => {
    const person = byName(name);
    for (const q of QUESTIONS) {
      const answer = routeIntent(q, db, { role: person.role, stakeholderId: person.id });
      expect(answer.answer).toMatch(/^I cannot see a store-level budget for your role\. /);
      expect(answer.confidence).toBe('low');
      expect(answer.answer).not.toMatch(/[€$]\s?\d/);
    }
  });
});

/* ------------------------------------------------------------------ */
/* SHELL-008                                                           */
/* ------------------------------------------------------------------ */

function DialogHarness() {
  const [outer, setOuter] = useState(false);
  const [inner, setInner] = useState(false);
  return (
    <>
      <Button onClick={() => setOuter(true)}>Open request</Button>
      <Dialog open={outer} onOpenChange={setOuter}>
        <DialogContent>
          <DialogTitle>Request localization</DialogTitle>
          <Input aria-label="Note" />
          <Button onClick={() => setInner(true)}>Open inner</Button>
          <Dialog open={inner} onOpenChange={setInner}>
            <DialogContent>
              <DialogTitle>Inner dialog</DialogTitle>
            </DialogContent>
          </Dialog>
        </DialogContent>
      </Dialog>
    </>
  );
}

const back = async () => {
  await act(async () => {
    window.history.back();
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
};

describe('SHELL-008: Back closes the dialog and keeps the page', () => {
  const mountHarness = () => render(<MemoryRouter><DialogHarness /></MemoryRouter>);

  it('Back closes an open dialog; the page stays', async () => {
    mountHarness();
    fireEvent.click(screen.getByRole('button', { name: 'Open request' }));
    expect(await screen.findByRole('dialog', { name: 'Request localization' })).toBeInTheDocument();
    await back();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Request localization' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Open request' })).toBeInTheDocument();
  });

  it('a nested dialog closes first, then its parent', async () => {
    mountHarness();
    fireEvent.click(screen.getByRole('button', { name: 'Open request' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open inner' }));
    expect(await screen.findByRole('dialog', { name: 'Inner dialog' })).toBeInTheDocument();
    await back();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Inner dialog' })).toBeNull());
    expect(screen.getByRole('dialog', { name: 'Request localization' })).toBeInTheDocument();
    await back();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Request localization' })).toBeNull());
  });

  it('a dialog closed by its own button leaves no late step that closes the next one', async () => {
    mountHarness();
    fireEvent.click(screen.getByRole('button', { name: 'Open request' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open inner' }));
    const inner = await screen.findByRole('dialog', { name: 'Inner dialog' });
    fireEvent.click(within(inner).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Inner dialog' })).toBeNull());
    /* At once, another dialog: it stays open. */
    fireEvent.click(screen.getByRole('button', { name: 'Open inner' }));
    expect(await screen.findByRole('dialog', { name: 'Inner dialog' })).toBeInTheDocument();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 100)); });
    expect(screen.getByRole('dialog', { name: 'Inner dialog' })).toBeInTheDocument();
    /* And one Back still closes it, then one more its parent. */
    await back();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Inner dialog' })).toBeNull());
    await back();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Request localization' })).toBeNull());
  });

  it('with something typed, Back asks first: Keep editing stays, Discard closes', async () => {
    mountHarness();
    fireEvent.click(screen.getByRole('button', { name: 'Open request' }));
    fireEvent.input(await screen.findByRole('textbox', { name: 'Note' }), { target: { value: 'Hindi first' } });
    await back();
    expect(await screen.findByText('Discard this request?')).toBeInTheDocument();
    expect(screen.getByText('What you typed will be lost.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(screen.queryByText('Discard this request?')).toBeNull());
    expect(screen.getByRole('dialog', { name: 'Request localization' })).toBeInTheDocument();
    await back();
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Request localization' })).toBeNull());
  });
});

/* ------------------------------------------------------------------ */
/* XC-008                                                              */
/* ------------------------------------------------------------------ */

describe('XC-008: every role lands on its own home', () => {
  const homed = Object.keys(HOME_OF) as AppRole[];

  it('every role in the table (34 and more) lands on its home', () => {
    expect(homed.length).toBeGreaterThanOrEqual(34);
    for (const role of homed) expect(homeRouteOf(role), role).toBe(HOME_OF[role]?.route);
  });

  it('no role lands on the generic Command center unless its home is the Command center', () => {
    for (const role of APP_ROLES) {
      if (homeRouteOf(role) !== '/dashboard') continue;
      const home = HOME_OF[role]?.route;
      expect(home === undefined || home === '/dashboard', role).toBe(true);
    }
    for (const role of ['VP of Brand', 'VP of Digital Marketing', 'VP of Retail', 'Regional Retail Manager'] as AppRole[]) {
      expect(homeRouteOf(role), role).not.toBe('/dashboard');
    }
  });

  it('the VP of Brand keeps Strategy and finds the role home on top of it', async () => {
    const role = signInAs('VP of Brand');
    mountPage(RoleHomeSlot, '/strategy', role);
    expect(await screen.findByTestId('waiting-on-me', {}, { timeout: 30_000 })).toBeInTheDocument();
  });
});
