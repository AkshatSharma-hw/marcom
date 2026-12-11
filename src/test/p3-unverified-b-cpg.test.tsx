/**
 * Unverified checks U-24 to U-27 (Coverage appendix, Table C) on Meridian (cpg), each run
 * as its persona with the "How to check" steps.
 *  - U-24: the Campaign Manager creates and moves a task, edits a content draft and sends it
 *    for review; toasts and the owner's and reviewer's bells.
 *  - U-25: the Field and Store Team and the Visual Merchandiser drag a card they own; the
 *    dependency guard and the own-card rule hold on a drag as on the "Move to" list.
 *  - U-26: the Event Executive's approvals queue and Brand to Demand event campaigns.
 *  - U-27: the agency's Account Director uploads, opens tasks, reads Approvals, localizes.
 */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { routablePeople } from '@/data/enterprise/access';
import { getExecutionSeed, type ExecutionTask } from '@/data/enterprise/execution';
import { getPackDB } from '@/data/seed';
import type { AppRole, Content, ContentVersion, Notification } from '@/data/types';
import { CONTENT_STAGE_NOTICE_PREFIX } from '@/lib/contentRoute';
import { orgRoleOf } from '@/lib/orgRoles';
import { RoleProvider } from '@/lib/rbac';
import { ScopeProvider } from '@/lib/ScopeProvider';
import ApprovalGovernancePage from '@/pages/ApprovalGovernancePage';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import AssetLibrary from '@/pages/AssetLibrary';
import ContentDetail from '@/pages/ContentDetail';
import ExecutionPage from '@/pages/ExecutionPage';
import LifecyclePage from '@/pages/LifecyclePage';
import LocalizationPage from '@/pages/LocalizationPage';
import { DataProvider } from '@/store/DataProvider';
import { holdEveryBrand } from './sweep/grants';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), message: vi.fn(), warning: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts, Toaster: () => null }));

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const person = (id: string) => people.find((p) => p.id === id) as (typeof people)[number];
const execSeed = getExecutionSeed(PACK);

const CAMPAIGN_MANAGER = 'STK-007';
const CONTENT_LEAD = 'STK-002';
const BM_HOME = 'STK-G09';
const FIELD_STORE = 'STK-G05';
const VISUAL_MERCH = 'STK-O07';
const EVENT_EXEC = 'STK-O10';
const AGENCY = 'STK-010';

const signIn = (userId: string) => {
  localStorage.setItem('marcomm-scope', JSON.stringify({}));
  localStorage.setItem('marcomm-user', userId);
  localStorage.setItem('marcomm-role', person(userId).role);
};
const mountAs = (Page: () => ReactElement | null, path: string, userId: string) => {
  signIn(userId);
  return mountPage(Page as never, path, person(userId).role as AppRole);
};
const mountRoute = (route: string, Page: () => ReactElement | null, path: string, userId: string) => {
  signIn(userId);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <RoleProvider>
        <ScopeProvider>
          <DataProvider>
            <TooltipProvider>
              <Routes>
                <Route path={route} element={<Page />} />
              </Routes>
            </TooltipProvider>
          </DataProvider>
        </ScopeProvider>
      </RoleProvider>
    </MemoryRouter>,
  );
};
const bell = (userId: string, prefix: string) =>
  storedRows<Notification>('notifications').filter((n) => n.recipientStakeholderId === userId && n.id.startsWith(prefix));
const taskNow = (id: string) => storedRows<ExecutionTask>('execution.tasks').find((t) => t.id === id);
const pick = async (combobox: string | RegExp, option: string | RegExp) => {
  fireEvent.keyDown(await screen.findByRole('combobox', { name: combobox }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: option }));
};
const successTexts = () => toasts.success.mock.calls.map((c) => String(c[0]));
/** One task given to a role, so it owns a card on the board. */
const giveTask = (taskId: string, ownerId: string) =>
  storeRows('execution.tasks', execSeed.tasks.map((t) => (t.id === taskId ? { ...t, ownerStakeholderId: ownerId } : t)));
const card = (taskId: string) => document.querySelector(`[data-testid="task-card"][data-task-id="${taskId}"]`) as HTMLElement;
const drag = (taskId: string, to: string) => {
  fireEvent.dragStart(card(taskId));
  const column = screen.getByTestId(`board-column-${to}`);
  fireEvent.dragOver(column);
  fireEvent.drop(column);
};

beforeAll(() => installPageStubs());
beforeEach(() => {
  localStorage.clear();
  Object.values(toasts).forEach((fn) => fn.mockClear());
});
afterEach(() => cleanup());

/* ------------------------------------------------------------------ */
/* U-24                                                                */
/* ------------------------------------------------------------------ */

describe('U-24: the Campaign Manager creates and moves a task, edits a draft and sends it for review', () => {
  it('New task on CMP-001 owned by Brand Manager, Home Care: toast, her bell; then moved to In progress with a toast', async () => {
    mountAs(ExecutionPage, '/execution?tab=board&campaign=CMP-001', CAMPAIGN_MANAGER);
    fireEvent.click(await screen.findByRole('button', { name: /New task/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Task'), { target: { value: 'Festive shelf strip check' } });
    await pick('Owner', 'Brand Manager, Home Care');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save task' }));
    const made = await waitFor(() => {
      const found = storedRows<ExecutionTask>('execution.tasks').find((t) => t.title === 'Festive shelf strip check');
      expect(found).toBeDefined();
      return found as ExecutionTask;
    });
    expect(made).toMatchObject({ campaignId: 'CMP-001', ownerStakeholderId: BM_HOME, status: 'To do' });
    expect(successTexts()).toContain('Task Festive shelf strip check added to Sparkle Dish Multi-buy Season — India, Brand Manager, Home Care is told');
    expect(bell(BM_HOME, 'NTF-TSK-OWN-').map((n) => n.message)).toEqual([
      'Campaign Manager, Meridian Marketing made you the owner of Festive shelf strip check on Sparkle Dish Multi-buy Season — India.',
    ]);

    await pick('Move Festive shelf strip check to', 'In progress');
    await waitFor(() => expect(taskNow(made.id)?.status).toBe('In progress'));
    expect(successTexts()).toContain('Festive shelf strip check moved to In progress');
  });

  it('edits the Content Lead\'s draft CNT-025 (Save as version): toast, and the owner is told', () => {
    holdEveryBrand('Campaign Manager');
    storeRows('notifications', db.notifications);
    mountRoute('/content/:id', ContentDetail, '/content/CNT-025', CAMPAIGN_MANAGER);
    fireEvent.click(screen.getByRole('button', { name: /Generate variants/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getAllByRole('checkbox')[0]);
    act(() => { fireEvent.click(within(dialog).getByRole('button', { name: /^Generate/ })); });
    act(() => { fireEvent.click(screen.getByRole('button', { name: 'Save as version' })); });
    expect(storedRows<ContentVersion>('contentVersions').some((v) => v.contentId === 'CNT-025' && v.versionNumber === 'V1.1')).toBe(true);
    expect(successTexts().some((t) => t.startsWith('V1.1 saved from the'))).toBe(true);
    expect(bell(CONTENT_LEAD, 'NTF-version-saved-').map((n) => n.message)).toEqual([
      'Campaign Manager, Meridian Marketing saved V1.1 on Scalp-care concept test invitation',
    ]);
  });

  it('sends CNT-025 for review ("Raise for approval"): toast, In Review, and the first reviewer is told on the bell', async () => {
    mountRoute('/content/:id', ContentDetail, '/content/CNT-025', CAMPAIGN_MANAGER);
    expect(screen.getByRole('link', { name: 'Raise for approval' })).toHaveAttribute('href', '/approval-governance?raise=CNT-025');
    cleanup();

    mountAs(ApprovalGovernancePage, '/approval-governance?raise=CNT-025', CAMPAIGN_MANAGER);
    const dialog = await screen.findByRole('dialog', {}, { timeout: 4000 });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Raise approval' }));
    await waitFor(() => expect(successTexts().some((t) => /^Raised GOV-\d+ on Scalp-care concept test invitation$/.test(t))).toBe(true));
    expect(storedRows<Content>('contents').find((c) => c.id === 'CNT-025')?.status).toBe('In Review');
    const told = storedRows<Notification>('notifications').filter((n) => n.id.startsWith(CONTENT_STAGE_NOTICE_PREFIX));
    expect(told.length).toBeGreaterThan(0);
    for (const notice of told) {
      expect(notice.recipientStakeholderId).not.toBe(CAMPAIGN_MANAGER);
      expect(notice.message).toMatch(/^CNT-025 Scalp-care concept test invitation is waiting on your /);
    }
  });
});

/* ------------------------------------------------------------------ */
/* U-25                                                                */
/* ------------------------------------------------------------------ */

describe('U-25: a store role drags the card it owns; the guards hold on a drag', () => {
  it('Field and Store Team: dragging its own "In-store sampling at Bazaar Square" to In progress asks first, then moves with a toast', async () => {
    giveTask('TSK-033', FIELD_STORE);
    mountAs(ExecutionPage, '/execution?tab=board&campaign=CMP-006', FIELD_STORE);
    await screen.findByRole('button', { name: 'In-store sampling at Bazaar Square' });
    expect(card('TSK-033')).toHaveAttribute('draggable', 'true');
    /* Somebody else's card is not draggable, and a drop of it is refused with the reason. */
    expect(card('TSK-031')).toHaveAttribute('draggable', 'false');
    drag('TSK-031', 'Done');
    expect(await screen.findByTestId('board-refused')).toHaveTextContent('You can update only your own tasks.');
    expect(toasts.error).toHaveBeenCalledWith('Not moved', { description: 'You can update only your own tasks.' });

    drag('TSK-033', 'In progress');
    const confirm = await screen.findByTestId('decision-confirm');
    expect(confirm).toHaveTextContent(/depends on is not done/);
    expect(taskNow('TSK-033')?.status ?? 'To do').toBe('To do');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Start anyway' }));
    await waitFor(() => expect(taskNow('TSK-033')?.status).toBe('In progress'));
    expect(successTexts()).toContain('In-store sampling at Bazaar Square moved to In progress');
  });

  it('Visual Merchandiser: its own Brightwash India card (no open dependency) drags to Done at once; the change log names the drag', async () => {
    giveTask('TSK-066', VISUAL_MERCH);
    mountAs(ExecutionPage, '/execution?tab=board&campaign=CMP-014', VISUAL_MERCH);
    await screen.findByRole('button', { name: 'Big pack value social' });
    expect(card('TSK-066')).toHaveAttribute('draggable', 'true');
    drag('TSK-066', 'Done');
    await waitFor(() => expect(taskNow('TSK-066')?.status).toBe('Done'));
    expect(successTexts()).toContain('Big pack value social moved to Done');
    const log = storedRows<{ taskId: string; via: string; actorStakeholderId: string }>('execution.taskLog').find((e) => e.taskId === 'TSK-066');
    expect(log).toMatchObject({ via: 'Drag', actorStakeholderId: VISUAL_MERCH });
  });
});

/* ------------------------------------------------------------------ */
/* U-26                                                                */
/* ------------------------------------------------------------------ */

describe('U-26: the Event Executive reads Approvals and Brand to Demand', () => {
  it('the role submits event budget requests and approves nothing, so the queue is empty and says what is open on its brands', async () => {
    expect(orgRoleOf('Event Executive')?.limits).toContain('Submits event budget requests; does not approve them.');
    mountAs(ApprovalsInbox, '/approvals', EVENT_EXEC);
    expect(await screen.findByText(/Nothing is assigned to Event Executive, Enterprise Marketing\. \d+ approvals are open on your brands/, {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();
  });

  it('Brand to Demand lists the India event campaigns (EVT-002 on CMP-001, EVT-005 on CMP-006) and not the Brazil one (EVT-001 on CMP-008)', async () => {
    const india = db.events.filter((e) => e.regionId === 'REG-IN' && e.campaignId).map((e) => e.campaignId);
    expect(india.sort()).toEqual(['CMP-001', 'CMP-006']);
    mountAs(LifecyclePage, '/lifecycle?stage=activate', EVENT_EXEC);
    await screen.findAllByText(/Records at/);
    const ids = [...document.querySelectorAll('li span.font-mono')].map((s) => s.textContent ?? '');
    expect(ids).toEqual(expect.arrayContaining(['CMP-001', 'CMP-006']));
    expect(ids).not.toContain('CMP-008');
    for (const id of ids.filter((i) => i.startsWith('CMP-'))) {
      expect(db.campaigns.find((c) => c.id === id)?.regionIds).toContain('REG-IN');
    }
  });
});

/* ------------------------------------------------------------------ */
/* U-27                                                                */
/* ------------------------------------------------------------------ */

describe('U-27: the Account Director, Saltmarsh Creative', () => {
  it('uploads an asset for an agency brand: toast, held in intake, tagged with the agency', async () => {
    mountAs(AssetLibrary, '/assets', AGENCY);
    fireEvent.click(await screen.findByRole('button', { name: /Upload asset/ }, { timeout: 4000 }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Filename'), { target: { value: 'saltmarsh-festive-shelf.png' } });
    const brand = within(dialog).getByRole('combobox', { name: 'Brand' });
    fireEvent.keyDown(brand, { key: 'ArrowDown' });
    const brands = (await screen.findAllByRole('option')).map((o) => o.textContent);
    expect(brands).not.toContain('Silk Hair');
    expect(brands).not.toContain('Hearth Tea');
    fireEvent.click(screen.getByRole('option', { name: 'Sparkle Dish' }));
    /* DAM-005 (merged): the asset type is chosen on upload, never defaulted. */
    fireEvent.keyDown(within(dialog).getByRole('combobox', { name: 'Asset type' }), { key: 'ArrowDown' });
    fireEvent.click(screen.getAllByRole('option')[0]);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Upload asset' }));
    expect(toasts.success).toHaveBeenCalledWith('Asset uploaded — pending cataloging');
    const card = storedRows<{ filename: string; brandId: string; uploadedByAgencyId?: string }>('assets').find((a) => a.filename === 'saltmarsh-festive-shelf.png');
    expect(card).toMatchObject({ brandId: 'BRD-001', uploadedByAgencyId: 'AGY-001' });
  });

  it('sees only Saltmarsh\'s tasks on CMP-001 (FR-X5.04) and opens its task with Save task; it creates none', async () => {
    mountAs(ExecutionPage, '/execution?tab=board&campaign=CMP-001', AGENCY);
    await screen.findByRole('button', { name: 'Multi-buy season social' });
    const shown = [...document.querySelectorAll('[data-testid="task-card"]')].map((c) => c.getAttribute('data-task-id'));
    expect(shown).toEqual(execSeed.tasks.filter((t) => t.campaignId === 'CMP-001' && t.agencyId === 'AGY-001').map((t) => t.id));
    expect(screen.queryByRole('button', { name: /New task/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Multi-buy season social' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Save task' })).toBeInTheDocument();
    expect(card('TSK-001')).toHaveAttribute('draggable', 'true');
  });

  it('reads Approvals: nothing waits on the agency, and the line says how many are open on its brands', async () => {
    mountAs(ApprovalsInbox, '/approvals', AGENCY);
    expect(await screen.findByText(/Nothing is assigned to Account Director, Saltmarsh Creative\. \d+ approvals are open on your brands/, {}, { timeout: 4000 })).toBeInTheDocument();
  });

  it('requests localization from its assigned draft CNT-004; /localization offers it no translation request', async () => {
    mountRoute('/content/:id', ContentDetail, '/content/CNT-004', AGENCY);
    fireEvent.click(screen.getByRole('button', { name: /Request localization/ }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.keyDown(dialog.getByRole('combobox', { name: 'Target locale' }), { key: 'ArrowDown' });
    fireEvent.click(screen.getAllByRole('option').find((o) => /hi-IN/.test(o.textContent ?? '')) as HTMLElement);
    fireEvent.keyDown(dialog.getByRole('combobox', { name: 'Target region' }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: /India/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Create localization draft' }));
    expect(storedRows<ContentVersion>('contentVersions').some((v) => v.contentId === 'CNT-004' && v.locale === 'hi-IN')).toBe(true);
    expect(toasts.success).toHaveBeenCalled();
    cleanup();

    mountAs(LocalizationPage, '/localization', AGENCY);
    await screen.findAllByRole('tab');
    expect(screen.queryByRole('button', { name: /New translation request/ })).toBeNull();
  });
});
