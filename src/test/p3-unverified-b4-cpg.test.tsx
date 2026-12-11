/**
 * Unverified checks U-52 to U-63 (FIX_TRACKER, Coverage appendix Table C) on Meridian.
 * Each block performs the row's "How to check" as the persona it names, mounted with the
 * real page and store, and reads what reached the page, the store and the bells.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import { ADTECH_COLLECTIONS, getAdtechSeed, invoiceCheck, type MediaInvoice } from '@/data/enterprise/adtech';
import AdtechPage from '@/pages/AdtechPage';
import { IDENTITY_STATES, PRIVACY_COLLECTIONS, REQUEST_TYPES, getPrivacySeed } from '@/data/enterprise/privacy';
import PrivacyPage from '@/pages/PrivacyPage';
import { PrivacyControls } from '@/components/admin/DemoControls';
import PersonalizationPage from '@/pages/PersonalizationPage';
import ExperimentsPage from '@/pages/ExperimentsPage';
import PerformancePage from '@/pages/PerformancePage';
import ProgramsPage from '@/pages/ProgramsPage';
import BoardPackPage from '@/pages/BoardPackPage';
import FinancePage from '@/pages/FinancePage';
import { FINANCE_COLLECTIONS, getFinanceSeed, ruleForMove, type BudgetLine, type ReallocationRule } from '@/data/enterprise/finance';
import { approvalsRequired } from '@/data/enterprise/programs';
import { canSeeBudgetLine } from '@/lib/budgetAccess';
import { canSeeNav } from '@/lib/rbac';
import { SOCIAL_COLLECTIONS, getSocialSeed, type SocialPost } from '@/data/enterprise/social';
import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import type { AppRole, Notification } from '@/data/types';
import { canOpenContentItem } from '@/lib/pressAccess';
import ContentDetail from '@/pages/ContentDetail';
import PRMediaPage from '@/pages/PRMediaPage';
import SocialPage from '@/pages/SocialPage';
import { LOOP_COLLECTIONS, getLoopSeed, type LoopTest } from '@/data/enterprise/loop';
import { noticeRoute } from '@/lib/notify';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), message: vi.fn(), warning: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts, Toaster: () => null }));

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const named = (name: string) => {
  const found = people.find((p) => p.name === name);
  if (!found) throw new Error(`No ${name} in ${PACK}`);
  return found;
};
type Person = ReturnType<typeof named>;

const as = (person: Person, Page: Parameters<typeof mountPage>[0], path: string) => {
  cleanup();
  localStorage.setItem('marcomm-user', person.id);
  return mountPage(Page, path, person.role as AppRole);
};
const bell = (person: Person) => storedRows<Notification>('notifications').filter((n) => n.recipientStakeholderId === person.id);
const toastTexts = () => [...toasts.success.mock.calls, ...toasts.error.mock.calls, ...toasts.info.mock.calls].map((c) => String(c[0]));

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
  Object.values(toasts).forEach((fn) => fn.mockClear());
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

/* ------------------------------------------------------------------ */
/* U-52 Social calendar drag, as Regional Marketing Lead, India        */
/* ------------------------------------------------------------------ */

describe('U-52: dragging a post on the social calendar', () => {
  const RML = named('Regional Marketing Lead, India');
  const CM = named('Campaign Manager, Meridian Marketing');
  const drag = (chip: HTMLElement, day: string) => {
    const store = new Map<string, string>();
    const dataTransfer = { setData: (k: string, v: string) => store.set(k, v), getData: (k: string) => store.get(k) ?? '' };
    fireEvent.dragStart(chip, { dataTransfer });
    const target = document.querySelector(`[data-testid="calendar-day"][data-day="${day}"]`) as HTMLElement;
    fireEvent.dragOver(target, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });
  };

  it('posts are found by data id in month view; the Regional Marketing Lead cannot drag them and a drop moves nothing', () => {
    as(RML, SocialPage, '/social');
    const chips = screen.getAllByTestId('calendar-post');
    expect(chips.length).toBeGreaterThan(0);
    for (const chip of chips) {
      expect(chip.getAttribute('data-post-id')).toMatch(/^[A-Z]+-\d+/);
      expect(chip.getAttribute('draggable')).toBe('false');
      expect(chip.getAttribute('aria-label')).toMatch(/Press Enter for details\.$/);
    }
    const chip = chips[0];
    const id = chip.getAttribute('data-post-id') as string;
    const before = getSocialSeed(PACK).posts.find((p) => p.id === id)?.scheduledAt;
    const day = chip.closest('[data-testid="calendar-day"]')?.getAttribute('data-day') as string;
    const other = [...document.querySelectorAll('[data-testid="calendar-day"]')]
      .map((d) => d.getAttribute('data-day') as string)
      .find((d) => d > TODAY && d !== day) as string;
    drag(chip, other);
    expect(toasts.success).not.toHaveBeenCalled();
    const stored = storedRows<SocialPost>(SOCIAL_COLLECTIONS.posts).find((p) => p.id === id);
    expect(stored?.scheduledAt ?? before).toBe(before);
  });

  it('for a calendar editor (Campaign Manager) the same drag moves the post, toasts the new time and keeps the clock', () => {
    as(CM, SocialPage, '/social');
    const chip = screen.getAllByTestId('calendar-post').find((c) => c.getAttribute('draggable') === 'true') as HTMLElement;
    expect(chip).toBeTruthy();
    const id = chip.getAttribute('data-post-id') as string;
    const from = chip.closest('[data-testid="calendar-day"]')?.getAttribute('data-day') as string;
    const before = getSocialSeed(PACK).posts.find((p) => p.id === id)?.scheduledAt as string;
    const to = [...document.querySelectorAll('[data-testid="calendar-day"]')]
      .map((d) => d.getAttribute('data-day') as string)
      .find((d) => d > TODAY && d !== from) as string;
    expect(to).toBeTruthy();
    drag(chip, to);
    const after = storedRows<SocialPost>(SOCIAL_COLLECTIONS.posts).find((p) => p.id === id)?.scheduledAt as string;
    expect(after.slice(0, 10)).toBe(to);
    expect(after.slice(10)).toBe(before.slice(10));
    expect(toasts.success.mock.calls.map((c) => String(c[0]))).toEqual([expect.stringMatching(/^Moved to .+ UTC\. Simulated: nothing is posted\.$/)]);
    const moved = document.querySelector(`[data-testid="calendar-day"][data-day="${to}"] [data-post-id="${id}"]`);
    expect(moved).not.toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* U-53 Press-release title, as PR Lead, Brazil                        */
/* ------------------------------------------------------------------ */

describe('U-53: a press-release title opens its content record', () => {
  const PR_LEAD = named('PR Lead, Brazil');
  function Where() {
    const location = useLocation();
    return <div data-testid="where">{location.pathname}</div>;
  }
  const routes = () => (
    <>
      <Routes>
        <Route path="/pr" element={<PRMediaPage />} />
        <Route path="/content/:id" element={<ContentDetail />} />
      </Routes>
      <Where />
    </>
  );

  it('the title is a link to /content/<id>; the PR Lead is let through the press-statement gate and the record opens', async () => {
    as(PR_LEAD, routes, '/pr?tab=releases');
    const tab = screen.getByRole('tab', { name: 'Press releases' });
    fireEvent.mouseDown(tab);
    fireEvent.click(tab);
    const release = db.contents.filter((c) => c.contentType === 'PR').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt, DEFAULT_LOCALE))[0];
    const link = await screen.findByRole('link', { name: release.title });
    expect(link.getAttribute('href')).toBe(`/content/${release.id}`);
    /* The shell's gate for /content/<id> (AppLayout) lets the PR roles read a press statement. */
    expect(canOpenContentItem(PR_LEAD.role as AppRole, 'PR')).toBe(true);
    fireEvent.click(link);
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(`/content/${release.id}`));
    expect(await screen.findByRole('heading', { level: 1, name: release.title })).toBeInTheDocument();
    expect(screen.queryByText(/This area is restricted|not part of your role/i)).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* U-54 AdTech invoices, as Chief Executive                            */
/* ------------------------------------------------------------------ */

describe('U-54: Invoices tab finance actions as the Chief Executive', () => {
  const CEO = named('Chief Executive, Meridian Consumer Group');
  const seed = getAdtechSeed(PACK);

  const stored = (id: string) => storedRows<MediaInvoice>(ADTECH_COLLECTIONS.invoices).find((i) => i.id === id);

  it('INV-002 is the one bill above tolerance (+6.0%), awaiting review', () => {
    const inv = seed.invoices.find((i) => i.id === 'INV-002') as MediaInvoice;
    expect(inv.status).toBe('Awaiting review');
    expect(invoiceCheck(inv, seed.dailyFacts)).toMatchObject({ aboveTolerance: true });
    expect(invoiceCheck(inv, seed.dailyFacts).differencePct.toFixed(1)).toBe('6.0');
    expect(seed.invoices.filter((i) => invoiceCheck(i, seed.dailyFacts).aboveTolerance).map((i) => i.id)).toEqual(['INV-002']);
  });

  it('fixed: on INV-002 the Chief Executive has no one-click Review/Query (it would clear the line flag with no reason); finance settles it', () => {
    as(CEO, AdtechPage, '/adtech?tab=invoices');
    expect(screen.queryByRole('button', { name: 'Mark INV-002 reviewed' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Query INV-002' })).toBeNull();
    expect(screen.getByText('Above tolerance: finance settles it with a reason on Budget governance > Spend tracking.')).toBeInTheDocument();
    /* The bill stays awaiting review, so its budget line keeps the "Unreconciled" flag (finance invoiceRows). */
    expect(stored('INV-002')?.status ?? 'Awaiting review').toBe('Awaiting review');
  });

  it('a bill within tolerance: Reviewed and Query act at once, with no dialog, a toast and the reviewer recorded', () => {
    as(CEO, AdtechPage, '/adtech?tab=invoices');
    fireEvent.click(screen.getByRole('button', { name: 'Mark INV-001 reviewed' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(toasts.success).toHaveBeenLastCalledWith('INV-001 reviewed');
    expect(stored('INV-001')).toMatchObject({ status: 'Reviewed', reviewerStakeholderId: CEO.id, reviewedOn: TODAY });
    fireEvent.click(screen.getByRole('button', { name: 'Query INV-004' }));
    expect(toasts.success).toHaveBeenLastCalledWith('INV-004 queried');
    expect(stored('INV-004')).toMatchObject({ status: 'Queried', reviewerStakeholderId: CEO.id });
    /* The decided rows now name the reviewer instead of offering buttons. */
    expect(screen.queryByRole('button', { name: 'Mark INV-001 reviewed' })).toBeNull();
    expect(screen.getAllByText(CEO.name).length).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------ */
/* U-55 Privacy & consent, as Claims Counsel and Platform Admin        */
/* ------------------------------------------------------------------ */

describe('U-55: every Privacy & consent control as Claims Counsel and as Platform Admin', () => {
  const COUNSEL = named('Claims Counsel, Enterprise Legal');
  const ADMIN = named('Marketing Technology Admin, Meridian');
  const pick = (label: string, index = 0) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    fireEvent.click(screen.getAllByRole('option')[index]);
  };
  const buttonNames = () => screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim() ?? '');

  it('Consent register: Claims Counsel opens Record consent, an empty save is refused inline, Cancel closes; the admin has no Record consent', async () => {
    as(COUNSEL, PrivacyPage, '/privacy?tab=register');
    fireEvent.click(screen.getByRole('button', { name: 'Record consent' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save record' }));
    expect(within(dialog).getAllByText(/Choose|Enter|Give|Say/).length).toBeGreaterThan(0);
    expect(toasts.success).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    as(ADMIN, PrivacyPage, '/privacy?tab=register');
    expect(screen.queryByRole('button', { name: 'Record consent' })).toBeNull();
  });

  it('Preference centre: a switch records a pending change and the sync window applies it (both roles see the simulated customer view)', () => {
    as(COUNSEL, PrivacyPage, '/privacy?tab=preferences');
    const switches = screen.getAllByRole('switch');
    expect(switches.length).toBeGreaterThan(0);
    const pendingBefore = storedRows<{ status: string }>(PRIVACY_COLLECTIONS.preferenceChanges).filter((c) => c.status === 'Pending').length;
    /* The seed holds a waiting change on the first line: a press cancels it, the next asks again. */
    fireEvent.click(switches[0]);
    expect(toasts.success).toHaveBeenLastCalledWith('Pending change cancelled');
    fireEvent.click(screen.getAllByRole('switch')[0]);
    expect(toasts.success).toHaveBeenLastCalledWith(expect.stringMatching(/^Change pending, applies within \d+ hours$/));
    /* ADMIN-002: the sync window is run from Administration > Demo controls, by the Platform Admin, through a confirm. */
    expect(screen.queryByRole('button', { name: /Simulate the sync window/ })).toBeNull();
    as(ADMIN, PrivacyControls, '/admin?tab=demo');
    fireEvent.click(screen.getByRole('button', { name: /Simulate the sync window/ }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Apply' }));
    expect(toasts.success).toHaveBeenLastCalledWith(expect.stringMatching(/^\d+ changes? applied$/));
    const after = storedRows<{ status: string }>(PRIVACY_COLLECTIONS.preferenceChanges);
    expect(after.filter((c) => c.status === 'Pending')).toHaveLength(0);
    expect(after.length).toBeGreaterThanOrEqual(pendingBefore);

    as(ADMIN, PrivacyPage, '/privacy?tab=preferences');
    expect(screen.getAllByRole('switch').length).toBeGreaterThan(0);
  });

  it('Enforcement: a "Load a case" example runs the consent gate and shows the decision', () => {
    for (const person of [COUNSEL, ADMIN]) {
      as(person, PrivacyPage, '/privacy?tab=enforcement');
      const loadCase = screen.getAllByRole('button').filter((b) => b.className.includes('h-7'));
      expect(loadCase.length, person.name).toBeGreaterThan(0);
      fireEvent.click(loadCase[0]);
      expect(screen.getByTestId('gate-result')).toHaveTextContent(/Basis:/);
    }
  });

  it('Requests: Claims Counsel logs a request (toast), opens it and completes it; the simulated clock moves and resets', async () => {
    as(COUNSEL, PrivacyPage, '/privacy?tab=requests');
    fireEvent.click(screen.getByRole('button', { name: 'Log request' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Log request' }));
    expect(toasts.success).not.toHaveBeenCalled();
    pick('Person');
    pick('Request type', REQUEST_TYPES.indexOf('Access'));
    pick('Brand');
    pick('Identity check method');
    pick('Identity check result', IDENTITY_STATES.indexOf('Passed'));
    fireEvent.change(within(dialog).getByLabelText('Details'), { target: { value: 'Asked by email for a copy of their data.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Log request' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const logged = String(toasts.success.mock.calls.at(-1)?.[0]);
    expect(logged).toMatch(/^Request DSR-\d+ logged$/);
    const id = logged.split(' ')[1];
    expect(storedRows<{ id: string; status: string }>(PRIVACY_COLLECTIONS.requests).find((r) => r.id === id)?.status).toBe('Open');

    fireEvent.click(screen.getByRole('button', { name: id }));
    const detail = await screen.findByRole('dialog');
    fireEvent.click(within(detail).getByRole('button', { name: 'Complete request' }));
    await waitFor(() => expect(toasts.success).toHaveBeenLastCalledWith(`Request ${id} completed`));
    expect(storedRows<{ id: string; status: string }>(PRIVACY_COLLECTIONS.requests).find((r) => r.id === id)?.status).not.toBe('Open');

    /* ADMIN-002: the privacy page only reads the clock; it moves from Administration > Demo controls. */
    const clockBefore = screen.getByTestId('simulated-clock').textContent;
    expect(screen.queryByRole('button', { name: 'Simulate one day passing' })).toBeNull();
    as(ADMIN, PrivacyControls, '/admin?tab=demo');
    fireEvent.click(screen.getByRole('button', { name: 'Simulate one day passing' }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Move' }));
    expect(toasts.success).toHaveBeenLastCalledWith('Privacy timers moved on one day');
    as(COUNSEL, PrivacyPage, '/privacy?tab=requests');
    expect(screen.getByTestId('simulated-clock').textContent).not.toBe(clockBefore);
    as(ADMIN, PrivacyControls, '/admin?tab=demo');
    fireEvent.click(screen.getByRole('button', { name: 'Reset the privacy clock' }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Reset' }));
    expect(toasts.success).toHaveBeenLastCalledWith('Privacy clock reset');
    as(COUNSEL, PrivacyPage, '/privacy?tab=requests');
    expect(screen.getByTestId('simulated-clock').textContent).toBe(clockBefore);
  });

  it('Requests as Platform Admin: no Log request; a request opens read-only with the DPO line', async () => {
    as(ADMIN, PrivacyPage, '/privacy?tab=requests');
    expect(screen.queryByRole('button', { name: 'Log request' })).toBeNull();
    const open = getPrivacySeed().requests.find((r) => r.status === 'Open') as { id: string };
    fireEvent.click(screen.getByRole('button', { name: open.id }));
    const detail = await screen.findByRole('dialog');
    expect(within(detail).queryByRole('button', { name: 'Complete request' })).toBeNull();
    expect(within(detail).queryByRole('button', { name: 'Refuse request' })).toBeNull();
    expect(within(detail).getByText(/Closing a request is for the data protection officer/)).toBeInTheDocument();
  });

  it('Retention: Claims Counsel runs the job through the confirm (toast, run logged, Platform Admin told); the admin only reads who runs it', async () => {
    as(COUNSEL, PrivacyPage, '/privacy?tab=retention');
    fireEvent.click(screen.getByRole('button', { name: /Run retention job/ }));
    const confirm = await screen.findByRole('dialog');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Run' }));
    await waitFor(() => expect(toasts.success).toHaveBeenLastCalledWith(expect.stringMatching(/^Run RRN-\d+: \d+ records? removed$/)));
    expect(storedRows(PRIVACY_COLLECTIONS.retentionRuns).length).toBeGreaterThan(0);
    expect(bell(ADMIN).some((n) => /retention/i.test(n.message))).toBe(true);

    as(ADMIN, PrivacyPage, '/privacy?tab=retention');
    expect(screen.queryByRole('button', { name: /Run retention job/ })).toBeNull();
    expect(screen.getByText(/^Retention runs are started by Claims Counsel, Enterprise Legal/)).toBeInTheDocument();
  });

  it('Audit report: Print calls the browser print for both roles; the controls are marked privacy-no-print', () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    window.print = print;
    for (const person of [COUNSEL, ADMIN]) {
      as(person, PrivacyPage, '/privacy?tab=audit');
      const button = screen.getAllByRole('button').find((b) => /Print/.test(b.textContent ?? '')) as HTMLElement;
      expect(button.className, person.name).toContain('privacy-no-print');
      fireEvent.click(button);
    }
    expect(print).toHaveBeenCalledTimes(2);
    expect(buttonNames().length).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------ */
/* U-56 Personalization tiles, as Content Lead                         */
/* ------------------------------------------------------------------ */

describe('U-56: the full Personalization tile text as Content Lead', () => {
  const CONTENT_LEAD = named('Content Lead, Enterprise Marketing');

  it('reads each tile whole: name, definition, value, unit, and the period, refresh and source lines; no "No target" pill', () => {
    as(CONTENT_LEAD, PersonalizationPage, '/personalization');
    const tiles = screen.getAllByTestId('governed-tile').map((t) => t.textContent ?? '');
    const common = 'Trend: No trendConfidence: (Modelled|Tested)(v\\d+)?Period: Test to date, Oct 31Last refresh: Oct 31, 2026, 11:59 PM UTCSource: Seeded and simulated';
    expect(tiles).toHaveLength(4);
    expect(tiles[0]).toMatch(new RegExp(`^Published rulesDecision rules in this scope that passed the publish check\\.4of 7 rules, no target${common}$`));
    expect(tiles[1]).toMatch(new RegExp(`^Off trackVariants blockedVariants whose content breaks a brand rule, so they cannot be published or activated\\.1of 18 variants, no target${common}$`));
    expect(tiles[2]).toMatch(new RegExp(`^Best significant liftThe highest lift over the control that clears the minimum exposures and the significance test\\.\\+73\\.0%per individual, no target${common}$`));
    expect(tiles[3]).toMatch(new RegExp(`^Eligible profilesSample people with valid consent on at least one channel\\. Everyone else gets the fallback\\.98\\.5%67 of 68, per individual, no target${common}$`));
    /* PZN-002: no tile carries a "No target" pill. */
    for (const tile of tiles) expect(tile).not.toContain('No target');
    /* Keep as is: the Content Lead reads the rules; it does not set them. */
    expect(screen.getAllByText('Read only').length).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------ */
/* U-57 / U-58 Performance KPI drill-down                              */
/* ------------------------------------------------------------------ */

describe('U-57 and U-58: the KPI detail sheet matches its row', () => {
  const CEO = named('Chief Executive, Meridian Consumer Group');
  const FINANCE = named('Marketing Finance Analyst, Meridian');
  const fact = (sheet: HTMLElement, label: string) =>
    [...sheet.querySelectorAll('dt')].find((dt) => dt.textContent === label)?.nextElementSibling?.textContent ?? null;

  const checkEveryRow = async (person: Person) => {
    as(person, PerformancePage, '/performance');
    const opens = await screen.findAllByRole('button', { name: /^Open / });
    const kpiOpens = opens.filter((b) => b.closest('tr')?.querySelectorAll('td').length === 8);
    expect(kpiOpens.length, person.name).toBeGreaterThan(0);
    for (const open of kpiOpens) {
      const cells = [...(open.closest('tr') as HTMLElement).querySelectorAll('td')].map((td) => td.textContent ?? '');
      const [name, tier, owner, target, actual, attainment, status] = cells;
      fireEvent.click(open);
      const sheet = await screen.findByTestId('kpi-detail');
      const label = `${person.name}: ${open.getAttribute('aria-label')}`;
      expect(within(sheet).getByRole('heading', { name: open.getAttribute('aria-label')?.replace(/^Open /, '') })).toBeInTheDocument();
      expect(name, label).toContain(open.getAttribute('aria-label')?.replace(/^Open /, '') ?? '');
      expect(fact(sheet, 'Tier'), label).toBe(tier);
      expect(fact(sheet, 'Target'), label).toBe(target);
      expect(fact(sheet, 'Attainment'), label).toBe(attainment);
      const ownerFact = fact(sheet, 'Campaign') ?? fact(sheet, 'Strategy') ?? fact(sheet, 'Owner');
      expect(ownerFact, label).toBe(owner);
      const actualBox = within(sheet).getByLabelText('Actual against target');
      expect(actual.replace('all campaigns', '')).toBe(actualBox.querySelector('.text-2xl')?.textContent);
      expect(actualBox).toHaveTextContent(status);
      expect(fact(sheet, 'Source'), label).toMatch(/^(Illustrative: target and results set for the demo|Weekly results, \d+ fact rows?|No result reported yet)$/);
      if (name.includes('Illustrative')) expect(fact(sheet, 'Source'), label).toMatch(/^Illustrative/);
      if (actual !== '—') expect(within(sheet).getByText('Week of')).toBeInTheDocument();
      fireEvent.keyDown(sheet, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByTestId('kpi-detail')).toBeNull());
    }
  };

  it('U-57: as Chief Executive every KPI row opens a sheet with its results, target, owner and source, equal to the row', async () => {
    await checkEveryRow(CEO);
  });

  it('U-58: the same as Marketing Finance Analyst; spend is shown unmasked, as its budget rights allow', async () => {
    expect(canSeeBudgetLine(FINANCE.role as AppRole)).toBe(true);
    await checkEveryRow(FINANCE);
    expect(document.querySelectorAll('[data-masked="true"]')).toHaveLength(0);
    /* A role without budget rights on the same page reads the spend masked. */
    const masked = people.find((p) => !canSeeBudgetLine(p.role as AppRole) && canSeeNav(p.role as AppRole, 'performance'));
    if (masked) {
      as(masked, PerformancePage, '/performance');
      await screen.findAllByRole('button', { name: /^Open / });
      expect(document.querySelectorAll('[data-masked="true"]').length, masked.name).toBeGreaterThan(0);
    }
  });
});

/* ------------------------------------------------------------------ */
/* U-59 Experiments actions, as Campaign Manager and Chief Executive   */
/* ------------------------------------------------------------------ */

describe('U-59: create, approve, launch and close a test', () => {
  const CM = named('Campaign Manager, Meridian Marketing');
  const CEO = named('Chief Executive, Meridian Consumer Group');
  const CMO = named('Chief Marketing Officer, Meridian');
  const ANALYST = named('Performance Marketing Analyst, Meridian');
  const reserveTile = () => (document.body.textContent ?? '').match(/Test reserve in play(€[\d,]+)/)?.[1];
  const euros = (text: string | undefined) => Number((text ?? '').replace(/[€,]/g, ''));
  const cardOf = (id: string) =>
    [...document.querySelectorAll('[data-testid^="approval-"]')].map((el) => el.closest('.rounded-lg, [class*="card"]') as HTMLElement)
      .find((card) => card?.textContent?.includes(id)) as HTMLElement;
  const approve = (id: string, kind: string) => {
    const row = within(cardOf(id)).getByTestId(`approval-${kind}`);
    /* Report R38, R39: Approve, Request changes and Reject sit side by side; each goes through the shared confirm. */
    expect(within(row).getByRole('button', { name: 'Request changes' })).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Reject' })).toBeInTheDocument();
    fireEvent.click(within(row).getByRole('button', { name: 'Approve' }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
  };

  it('the Campaign Manager saves a new test, the Executive and CMO approve it, the Campaign Manager launches it, and the brand owner and analyst are told', async () => {
    /* 1. Create, as Campaign Manager. */
    as(CM, ExperimentsPage, '/experiments');
    const reserveBefore = euros(reserveTile());
    fireEvent.click(screen.getByRole('button', { name: 'New test' }));
    const form = await screen.findByRole('dialog');
    fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'Sparkle Dish refill nudge test' } });
    fireEvent.change(within(form).getByLabelText('Hypothesis'), { target: { value: 'A refill reminder lifts repeat purchase.' } });
    fireEvent.change(within(form).getByLabelText('Baseline rate (%)'), { target: { value: '5' } });
    fireEvent.change(within(form).getByLabelText('Minimum detectable effect (%)'), { target: { value: '20' } });
    fireEvent.change(within(form).getByLabelText('Treatment share (%)'), { target: { value: '50' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Use minimum' }));
    fireEvent.change(within(form).getByLabelText('Test reserve amount'), { target: { value: '4000' } });
    fireEvent.change(within(form).getByLabelText('Start date'), { target: { value: '2026-11-09' } });
    fireEvent.change(within(form).getByLabelText('Duration (days)'), { target: { value: '28' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save as planned' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const saved = String(toasts.success.mock.calls.at(-1)?.[0]);
    expect(saved).toMatch(/^EXP-\d+ saved as planned\.$/);
    const id = saved.split(' ')[0];
    /* The planned test draws its reserve into "Test reserve in play" (shown in euros). */
    expect(euros(reserveTile())).toBeGreaterThan(reserveBefore);
    /* Report R38: the designer never signs their own test. */
    as(CM, ExperimentsPage, '/experiments?tab=design');
    for (const kind of ['reserve', 'design']) {
      const row = within(cardOf(id)).queryByTestId(`approval-${kind}`);
      if (row) expect(within(row).queryByRole('button', { name: 'Approve' })).toBeNull();
    }

    /* 2. The Executive signs the reserve (finance) and has no New test of its own. */
    as(CEO, ExperimentsPage, '/experiments?tab=design');
    expect(screen.queryByRole('button', { name: 'New test' })).toBeNull();
    approve(id, 'reserve');
    expect(toasts.success).toHaveBeenLastCalledWith(`Reserve approval recorded for ${id}.`);
    expect(within(cardOf(id)).queryByRole('button', { name: 'Launch' })).toBeNull();

    /* 3. The CMO signs the design. */
    as(CMO, ExperimentsPage, '/experiments?tab=design');
    approve(id, 'design');
    expect(toasts.success).toHaveBeenLastCalledWith(`Design approval recorded for ${id}.`);

    /* 4. The Campaign Manager launches it. */
    as(CM, ExperimentsPage, '/experiments?tab=design');
    fireEvent.click(within(cardOf(id)).getByRole('button', { name: 'Launch' }));
    const launch = await screen.findByRole('dialog');
    fireEvent.click(within(launch).getByRole('button', { name: 'Launch test' }));
    await waitFor(() => expect(toasts.success).toHaveBeenLastCalledWith(`${id} is running. Exposure comes from the simulated feed.`));
    const test = storedRows<LoopTest>(LOOP_COLLECTIONS.tests).find((t) => t.id === id) as LoopTest;
    expect(test).toMatchObject({ status: 'Running', startDate: TODAY });

    /* Fixed (XC-001 row for Launch): the brand owner and the analyst hear it; the launcher does not. */
    const brandOwner = people.find((p) => p.role === 'Brand Manager' && p.brandIds.includes(test.brandId)
      && p.brandIds.length === Math.min(...people.filter((q) => q.role === 'Brand Manager' && q.brandIds.includes(test.brandId)).map((q) => q.brandIds.length))) as Person;
    const line = `${id} Sparkle Dish refill nudge test is live, launched by Campaign Manager, Meridian Marketing on Oct 31, 2026.`;
    expect(bell(brandOwner).map((n) => n.message)).toContain(line);
    expect(bell(ANALYST).map((n) => n.message)).toContain(line);
    expect(bell(CM).some((n) => n.message === line)).toBe(false);
    /* The brand owner's item opens the running test; the analyst has no Experiments page, so its item marks as read only. */
    expect(noticeRoute(bell(brandOwner).find((n) => n.message === line) as Notification, brandOwner.role as AppRole)).toBe(`/experiments?tab=monitor&test=${id}`);
    expect(noticeRoute(bell(ANALYST).find((n) => n.message === line) as Notification, ANALYST.role as AppRole)).toBeNull();
  });

  it('recording the result: a running test past its end is closed as complete by its owner; the Executive cannot close it', async () => {
    const seeded = getLoopSeed().tests.map((t) => (t.id === 'EXP-003' ? { ...t, endDate: '2026-10-30' } : t));
    storeRows(LOOP_COLLECTIONS.tests, seeded);
    as(CEO, ExperimentsPage, '/experiments?tab=monitor');
    expect(screen.queryByRole('button', { name: 'Close as complete' })).toBeNull();
    as(CM, ExperimentsPage, '/experiments?tab=monitor');
    fireEvent.click(await screen.findByRole('button', { name: 'Close as complete' }));
    expect(toasts.success).toHaveBeenLastCalledWith('EXP-003 is complete. Its result is now visible.');
    expect(storedRows<LoopTest>(LOOP_COLLECTIONS.tests).find((t) => t.id === 'EXP-003')?.status).toBe('Complete');
  });
});

/* ------------------------------------------------------------------ */
/* U-61 Program timeline, as Chief Executive                           */
/* ------------------------------------------------------------------ */

describe('U-61: the program timeline has no drag; dates change through Edit and survive a reload', () => {
  const CEO = named('Chief Executive, Meridian Consumer Group');
  const CMO = named('Chief Marketing Officer, Meridian');
  const showTimeline = () => fireEvent.click(screen.getByRole('radio', { name: 'Timeline' }));

  it('as Chief Executive the timeline is read-only: nothing is draggable, test bars open the test, and there is no Edit', () => {
    as(CEO, ProgramsPage, '/programs');
    showTimeline();
    const timeline = screen.getByTestId('program-timeline');
    expect(timeline.querySelectorAll('[draggable="true"]')).toHaveLength(0);
    const bars = within(timeline).getAllByRole('link').filter((a) => (a.getAttribute('href') ?? '').startsWith('/experiments?test='));
    expect(bars.length).toBeGreaterThan(0);
    /* A drag gesture on a bar changes nothing in the store and raises no toast. */
    const before = JSON.stringify(storedRows(LOOP_COLLECTIONS.programs));
    fireEvent.dragStart(bars[0]);
    fireEvent.drop(bars[0]);
    expect(JSON.stringify(storedRows(LOOP_COLLECTIONS.programs))).toBe(before);
    expect(toastTexts()).toEqual([]);
    /* The Executive does not edit programs (CMO for all brands, program owners for theirs). */
    const name = getLoopSeed().programs.find((p) => p.reviewDate && p.status === 'Active')?.name as string;
    fireEvent.click(screen.getByRole('radio', { name: 'Grid' }));
    fireEvent.click(screen.getAllByRole('button', { name })[0]);
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('as CMO, Edit moves the review date: toast, the timeline diamond moves, and the change survives a remount', async () => {
    const program = getLoopSeed().programs.find((p) => p.reviewDate && p.status === 'Active') as { id: string; name: string; reviewDate: string };
    as(CMO, ProgramsPage, '/programs');
    fireEvent.click(screen.getAllByRole('button', { name: program.name })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Review date'), { target: { value: '2026-12-15' } });
    fireEvent.click(within(dialog).getAllByRole('button').find((b) => /^Save/.test(b.textContent ?? '')) as HTMLElement);
    await waitFor(() => expect(toasts.success).toHaveBeenLastCalledWith('Program saved'));
    expect(storedRows<{ id: string; reviewDate: string }>(LOOP_COLLECTIONS.programs).find((p) => p.id === program.id)?.reviewDate).toBe('2026-12-15');

    as(CMO, ProgramsPage, '/programs');
    showTimeline();
    const diamond = document.querySelector(`[data-gantt-milestone="${program.id}-review"]`) as HTMLElement;
    expect(diamond.getAttribute('aria-label')).toMatch(/Program review · Dec 15/);
  });
});

/* ------------------------------------------------------------------ */
/* U-62 Reallocation rules, as Chief Executive                         */
/* ------------------------------------------------------------------ */

describe('U-62: reallocation rule Edit, Turn off and Add rule as Chief Executive (Budget governance > Reallocation)', () => {
  const CEO = named('Chief Executive, Meridian Consumer Group');
  const rules = () => storedRows<ReallocationRule>(FINANCE_COLLECTIONS.rules);
  const brand = db.brands[0].id;
  const line: Pick<BudgetLine, 'brandId' | 'category'> = { brandId: brand, category: 'Brand' };

  it('the rules live on /finance, not /programs; Add rule validates, saves with a toast; Edit lowers a limit; Turn off and on toast; the next move reads the new limit', async () => {
    as(CEO, ProgramsPage, '/programs?tab=reallocation');
    expect(screen.queryByRole('button', { name: /Add rule/ })).toBeNull();

    as(CEO, FinancePage, '/finance?tab=reallocation');
    /* Add rule: an empty name and note are refused inline. */
    fireEvent.click(screen.getByRole('button', { name: /Add rule/ }));
    let dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Rule name'), { target: { value: '' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));
    expect(within(dialog).getAllByText('Name this rule.').length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText('Say what this rule is for.').length).toBeGreaterThan(0);
    fireEvent.change(within(dialog).getByLabelText('Rule name'), { target: { value: 'Media to trade' } });
    fireEvent.change(within(dialog).getByLabelText('Most of a line per move (%)'), { target: { value: '20' } });
    fireEvent.change(within(dialog).getByLabelText(/^Approval limit/), { target: { value: '10000' } });
    fireEvent.change(within(dialog).getByLabelText('What this rule is for'), { target: { value: 'Small shifts from media to trade.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));
    await waitFor(() => expect(toasts.success).toHaveBeenLastCalledWith('Rule saved'));
    expect(rules().map((r) => r.name)).toContain('Media to trade');

    /* Edit "Within a brand": a lower limit. */
    const seedLimit = getFinanceSeed().rules.find((r) => r.id === 'RUL-002')?.limit as number;
    expect(approvalsRequired({ amount: 5000, sourceBrandId: brand, targetBrandId: brand }, ruleForMove(line, line, getFinanceSeed().rules)?.limit as number)).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Within a brand' }));
    dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Approval limit/), { target: { value: '1000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));
    await waitFor(() => expect(toasts.success).toHaveBeenLastCalledWith('Rule saved'));
    const edited = rules().find((r) => r.id === 'RUL-002') as ReallocationRule;
    expect(edited.limit).toBeLessThan(seedLimit);
    /* The next move within a brand reads the stored rule (moveVerdict → ruleForMove → approvalsRequired): 5,000 now goes to the CFO. */
    expect(ruleForMove(line, line, rules())?.id).toBe('RUL-002');
    expect(approvalsRequired({ amount: 5000, sourceBrandId: brand, targetBrandId: brand }, ruleForMove(line, line, rules())?.limit as number)).toEqual(['CFO']);

    /* Turn off, then on: a toast each time, and an inactive rule no longer decides a move. */
    /* Report R20: Turn off goes through the shared confirm and needs a reason of at least 10 characters. */
    fireEvent.click(screen.getByRole('button', { name: 'Turn off Within a brand' }));
    let confirm = within(screen.getByTestId('decision-confirm'));
    fireEvent.click(confirm.getByRole('button', { name: 'Turn off' }));
    expect(rules().find((r) => r.id === 'RUL-002')?.active).not.toBe(false);
    fireEvent.change(confirm.getByLabelText('Why turn this rule off? (required)'), { target: { value: 'Brand lines are frozen for Q4 close.' } });
    fireEvent.click(confirm.getByRole('button', { name: 'Turn off' }));
    expect(toasts.success).toHaveBeenLastCalledWith('Within a brand turned off', expect.objectContaining({ description: expect.any(String) }));
    expect(rules().find((r) => r.id === 'RUL-002')?.active).toBe(false);
    expect(ruleForMove(line, line, rules())?.id).not.toBe('RUL-002');
    fireEvent.click(screen.getByRole('button', { name: 'Turn on Within a brand' }));
    confirm = within(screen.getByTestId('decision-confirm'));
    fireEvent.click(confirm.getByRole('button', { name: 'Turn on' }));
    expect(toasts.success).toHaveBeenLastCalledWith('Within a brand turned on', { description: 'The next move follows the most specific active rule.' });
    expect(rules().find((r) => r.id === 'RUL-002')?.active).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* U-63 Board pack print, as Chief Executive                           */
/* ------------------------------------------------------------------ */

describe('U-63: "Print or save as PDF" on the board pack', () => {
  it('calls the browser print; the print sheet hides the app chrome and every screen-only control, and keeps all five sections', () => {
    const print = vi.fn();
    window.print = print;
    as(named('Chief Executive, Meridian Consumer Group'), BoardPackPage, '/reports');
    const root = document.getElementById('board-pack') as HTMLElement;

    /* Every section is in the page that prints. */
    const sections = [...root.querySelectorAll('section.board-pack-section')];
    expect(sections).toHaveLength(5);
    expect(sections.map((s) => s.querySelector('h2, h3')?.textContent)).toEqual([
      '1.Executive summary', '2.Portfolio', '3.Performance', '4.Budget', '5.Risk & governance',
    ]);

    /* The print sheet: chrome off, no-print controls off, sections kept whole. */
    const sheet = root.querySelector('style')?.textContent ?? '';
    expect(sheet).toContain('@media print');
    expect(sheet).toContain('aside, header, main ~ * { display: none !important; }');
    expect(sheet).toContain('.board-pack-no-print { display: none !important; }');
    expect(sheet).toContain('#board-pack section { break-inside: avoid;');

    /* Only two controls exist in the report: Print (no-print) and the page-notes toggle, which stays
       hidden because the board pack has no page notes for it to open. */
    const controls = [...root.querySelectorAll('button, a, input, select, textarea, [role="button"], [role="combobox"], [role="tab"]')];
    expect(controls.map((c) => c.getAttribute('aria-label') ?? c.textContent?.trim())).toEqual(['About this page', 'Print or save as PDF']);
    expect(controls[0].className.split(' ')).toContain('hidden');
    expect(root.querySelectorAll('[data-page-info]')).toHaveLength(0);
    expect(controls[1].closest('.board-pack-no-print')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Print or save as PDF/ }));
    expect(print).toHaveBeenCalledTimes(1);
  });
});

/* ------------------------------------------------------------------ */
/* U-60 Experiments tiles, as Content Lead                             */
/* ------------------------------------------------------------------ */

describe('U-60: Experiments tiles as Content Lead', () => {
  it('"Hit rate 50.0%" and "Test reserve in play" with its euro figure are in the DOM (upper case is styling only)', () => {
    as(named('Content Lead, Enterprise Marketing'), ExperimentsPage, '/experiments');
    const text = document.body.textContent ?? '';
    expect(text).toMatch(/Hit rate50\.0%Per completed test/);
    expect(text).toMatch(/Test reserve in play€[\d,]+Planned and running tests/);
    expect(screen.getByText('Hit rate')).toBeInTheDocument();
    expect(screen.getByText('Test reserve in play')).toBeInTheDocument();
    expect(screen.getByText('50.0%')).toBeInTheDocument();
  });
});
