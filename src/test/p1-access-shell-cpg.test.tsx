/**
 * P1/P2 wave on Meridian: Roles & access, the shell, the login picker, People & capability
 * and Administration. One describe per fix-list entry, each proving its Check.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppSidebar } from '@/components/layout/AppSidebar';
import { tabsFor } from '@/components/access/useAccessEnv';
import { RequireRole } from '@/components/marcomm/RequireRole';
import { ACCESS_COLLECTIONS, accessPeople, seededHeldScope, type AccessGrant } from '@/data/enterprise/access';
import {
  closedLine, getAccessSeed, grantFromRequest, grantSourceLine, requestableFor, waitingLine, type AccessRequest, type ReviewLine,
} from '@/data/enterprise/accessReview';
import { approverFor } from '@/data/enterprise/execution';
import { PEOPLE_COLLECTIONS, getPeopleSeed, type CapabilityRow, type DevelopmentPlan, type OpenRole } from '@/data/enterprise/people';
import { getPackDB } from '@/data/seed';
import type { AppRole, Notification } from '@/data/types';
import { NAV_KEYS, canSeeNav } from '@/lib/rbac';
import AccessPage from '@/pages/AccessPage';
import AdminPage from '@/pages/AdminPage';
import LoginPicker from '@/pages/LoginPicker';
import MyAccessPage from '@/pages/MyAccessPage';
import PeoplePage from '@/pages/PeoplePage';
import { routeIntent } from '@/services/copilot';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = accessPeople(PACK);
const seed = getAccessSeed(PACK);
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
const settle = () => new Promise((resolve) => setTimeout(resolve, 350));

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ACCESS-002: Remove asks a reason, and the CMO line is owned by the Chief Executive', () => {
  it('gives the CMO line to "Chief Executive, Meridian Consumer Group"', () => {
    const cmo = byName('Chief Marketing Officer');
    const line = seed.reviewLines.find((l) => l.userId === cmo.id) as ReviewLine;
    expect(people.find((p) => p.id === line.ownerId)?.name).toBe('Chief Executive, Meridian Consumer Group');
  });

  it('cannot remove without a reason; the reason stays on the line', async () => {
    const role = signInAs('SEO Manager');
    mountPage(AccessPage, '/access?tab=review', role);
    const specialist = byName('SEO Specialist').name;
    fireEvent.click(await screen.findByRole('button', { name: `Remove ${specialist}` }));
    const box = await screen.findByTestId('decision-confirm');
    expect(box).toHaveTextContent(`Remove access for ${specialist}?`);
    expect(within(box).getByText('Reason for removing (required)')).toBeInTheDocument();
    fireEvent.click(within(box).getByRole('button', { name: 'Remove' }));
    expect(within(box).getByText(/Give a reason/)).toBeInTheDocument();
    fireEvent.change(within(box).getByRole('textbox'), { target: { value: 'Moved to the agency team in November.' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('Reason: Moved to the agency team in November.')).toBeInTheDocument();
  });
});

describe('ACCESS-003: removals by a VP\'s reports reach the VP', () => {
  it('the VP of Retail sees "Removed by your reports: 1" after the Regional Retail Manager removes the Store Manager', async () => {
    let role = signInAs('Regional Retail Manager');
    const first = mountPage(AccessPage, '/access?tab=review', role);
    const store = byName('Store Manager,').name;
    fireEvent.click(await screen.findByRole('button', { name: `Remove ${store}` }));
    const box = await screen.findByTestId('decision-confirm');
    fireEvent.change(within(box).getByRole('textbox'), { target: { value: 'The store account closed in October.' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Remove' }));
    await settle();
    first.unmount();
    role = signInAs('VP of Retail');
    mountPage(AccessPage, '/access?tab=review', role);
    const rollup = await screen.findByTestId('removed-by-reports');
    expect(rollup).toHaveTextContent('Removed by your reports: 1');
    expect(rollup).toHaveTextContent(`${store}, removed by Regional Retail Manager, India`);
  });
});

describe('ACCESS-004: "For" lists the requester and their reports', () => {
  it('as Brand Manager, Beauty & Personal Care: themselves and the three reports only', () => {
    const bm = byName('Brand Manager, Beauty');
    const names = requestableFor(bm, people).map((p) => p.name);
    expect(names.filter((n) => n !== bm.name).sort()).toEqual([
      'Assistant Brand Manager, Beauty & Personal Care', 'Digital Marketing Specialist, Enterprise Marketing', 'Product Marketing Associate, Beauty & Personal Care',
    ]);
    expect(names).not.toContain('Chief Marketing Officer, Meridian');
  });
});

describe('ACCESS-005: Reject needs a reason, and the sheet shows both reasons', () => {
  it('the Chief Executive cannot reject empty; the sheet labels the request reason and the rejection reason', async () => {
    const role = signInAs('Chief Executive');
    mountPage(AccessPage, '/access?tab=requests', role);
    fireEvent.click(await screen.findByRole('button', { name: 'Reject ARQ-001' }));
    const box = await screen.findByTestId('decision-confirm');
    fireEvent.click(within(box).getByRole('button', { name: 'Reject' }));
    expect(within(box).getByText(/Give a reason/)).toBeInTheDocument();
    fireEvent.change(within(box).getByRole('textbox'), { target: { value: 'No second brand this round.' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Reject' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open ARQ-001' }));
    expect(await screen.findByText('Request reason')).toBeInTheDocument();
    expect(screen.getByTestId('access-request-rejection')).toHaveTextContent('Rejection reasonNo second brand this round.');
  });
});

describe('ACCESS-006: closed rows say who closed them; routes name people', () => {
  it('names the people', () => {
    const counsel = byName('Claims Counsel');
    expect(closedLine({ status: 'Approved', securityBy: counsel.id }, PACK)).toBe('Closed: approved by Claims Counsel, Enterprise Legal');
    expect(waitingLine({ status: 'Awaiting HR' }, PACK)).toBe('Waiting on HR: Chief Executive, Meridian Consumer Group');
    expect(waitingLine({ status: 'Awaiting security' }, PACK)).toBe('Waiting on security: Claims Counsel, Enterprise Legal');
  });

  it('as CMO, an approved request reads "Closed: approved by …"', async () => {
    const approved: AccessRequest = { ...seed.requests[0], raisedBy: byName('Chief Marketing Officer').id, status: 'Approved', hrBy: byName('Chief Executive').id, securityBy: byName('Claims Counsel').id };
    storeRows(ACCESS_COLLECTIONS.requests, [approved]);
    const role = signInAs('Chief Marketing Officer');
    mountPage(AccessPage, '/access?tab=requests', role);
    expect(await screen.findByText('Closed: approved by Claims Counsel, Enterprise Legal')).toBeInTheDocument();
    expect(screen.queryByText(/You cannot decide/)).not.toBeInTheDocument();
  });
});

describe('ACCESS-007: My access, open to every role', () => {
  it('as Trade Marketing Manager, India, My access shows ARQ-001 "Awaiting HR"', async () => {
    const role = signInAs('Trade Marketing Manager, India');
    expect(canSeeNav(role, 'access')).toBe(false);
    mountPage(MyAccessPage, '/my-access', role);
    const requests = await screen.findByRole('region', { name: 'My access requests' });
    expect(requests).toHaveTextContent('ARQ-001');
    expect(requests).toHaveTextContent('Awaiting HR');
    expect(requests).toHaveTextContent('Waiting on HR: Chief Executive, Meridian Consumer Group');
    expect(screen.getByRole('region', { name: 'My grants' })).toHaveTextContent('Brand: Silk Hair');
  });
});

describe('ACCESS-008: grants say where they came from', () => {
  it('the Content Lead\'s Hearth Tea grant reads "from access request ARQ-002"', async () => {
    const lead = byName('Content Lead');
    const hearth = db.brands.find((b) => b.name === 'Hearth Tea')?.id as string;
    const request: AccessRequest = { id: 'ARQ-002', raisedBy: byName('Chief Marketing Officer').id, forUserId: lead.id, level: 'Brand', scopeId: hearth, reason: 'Covers the Hearth Tea launch content.', status: 'Approved' };
    const grant = { ...grantFromRequest(request, '2026-10-31'), id: 'GRT-900' } as AccessGrant;
    expect(grantSourceLine(grant, 'Hearth Tea')).toBe('Hearth Tea, from access request ARQ-002, Oct 31, 2026');
    storeRows(ACCESS_COLLECTIONS.grants, [...seed.grants, grant]);
    const role = signInAs('Marketing Technology Admin');
    mountPage(AccessPage, '/access?tab=people', role);
    expect(await screen.findByText('Brand: Hearth Tea, from access request ARQ-002, Oct 31, 2026')).toBeInTheDocument();
  });
});

describe('ACCESS-010: the Creative Lead sees only its own team', () => {
  it('shows Profiles and Access review only, and Profiles lists the three reports', async () => {
    expect(tabsFor('Creative Lead' as AppRole)).toEqual(['profiles', 'review']);
    const role = signInAs('Creative Lead');
    mountPage(AccessPage, '/access', role);
    expect(await screen.findByRole('tab', { name: 'Profiles' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^Access review/ })).toBeInTheDocument();
    for (const hidden of ['Role matrix', 'Requests', 'Masking', 'People and scopes']) expect(screen.queryByRole('tab', { name: hidden })).not.toBeInTheDocument();
    expect(screen.getByText('People in the structure').closest('div')?.parentElement).toHaveTextContent('3');
    for (const name of ['Copywriter, Enterprise Marketing', 'Graphic Designer, Enterprise Marketing', 'Multimedia Specialist, Enterprise Marketing']) {
      expect(screen.getAllByText(name).length).toBeGreaterThan(0);
    }
    expect(screen.queryByText('Chief Marketing Officer, Meridian')).not.toBeInTheDocument();
  });
});

describe('ACCESS-011: one title for the POS designer', () => {
  it('reads "POS Material Designer, India" everywhere', () => {
    expect(people.some((p) => p.name === 'POS Material Designer, India')).toBe(true);
    expect(people.some((p) => p.name.startsWith('Point of Sale Designer'))).toBe(false);
    const line = seed.reviewLines.find((l) => l.userId === byName('POS Material Designer').id);
    expect(line?.role).toBe('POS Material Designer');
  });
});

describe('LOGIN-001 and LOGIN-002: the picker cards', () => {
  it('Head of Brand reads "Head of Brand", all regions; Sparkle Dish approvals route to Brand Manager, Home Care', async () => {
    mountPage(LoginPicker, '/login', 'CMO');
    const card = await screen.findByRole('button', { name: 'Sign in as Head of Brand, Meridian, Brand Manager' });
    expect(card).toHaveTextContent('Head of Brand, MeridianHead of Brand');
    expect(card).toHaveTextContent('All regions');
    const roster = people.map((p) => ({ ...p, brandIds: p.brandIds.length > 0 ? p.brandIds : [...(seededHeldScope(p.id, PACK).brandIds ?? db.brands.map((b) => b.id))] }));
    const sparkle = db.brands.find((b) => b.name === 'Sparkle Dish')?.id as string;
    const routed = approverFor('low', sparkle, [], roster);
    expect(people.find((p) => p.id === routed?.stakeholderId)?.name).toBe('Brand Manager, Home Care');
  });

  it('Trade Marketing Manager, India holds Silk Hair in India only, with initials TG', async () => {
    const trade = byName('Trade Marketing Manager, India');
    expect(trade.avatar).toBe('TG');
    expect(byName('Trade Marketing Specialist, India').avatar).toBe('TM');
    const held = seededHeldScope(trade.id, PACK);
    expect(held.regionIds?.map((id) => db.regions.find((r) => r.id === id)?.name)).toEqual(['India']);
    mountPage(LoginPicker, '/login', 'CMO');
    const card = await screen.findByRole('button', { name: `Sign in as ${trade.name}, Trade Marketer` });
    expect(card).toHaveTextContent('India');
    expect(card).toHaveTextContent('Silk Hair');
    expect(card).not.toHaveTextContent('All regions');
  });
});

describe('SHELL-001: a removed person\'s sidebar holds only "Switch identity"', () => {
  it('after the SEO Specialist loses every grant', async () => {
    const specialist = byName('SEO Specialist');
    storeRows(ACCESS_COLLECTIONS.grants, seed.grants.map((g) => (g.userId === specialist.id ? { ...g, status: 'Removed' } : g)));
    const role = signInAs('SEO Specialist');
    mountPage(AppSidebar, '/dashboard', role);
    await waitFor(() => expect(screen.getAllByRole('link').map((l) => l.textContent)).toEqual(['Switch identity']));
  });
});

describe('SHELL-002: Meridian nav is an allow-list for the Finance Analyst and the Content Lead', () => {
  const visible = (role: AppRole) => NAV_KEYS.filter((k) => canSeeNav(role, k, PACK));

  it('the Marketing Finance Analyst sees the money pages (and Planning, PLAN-001), and /ideas is restricted', async () => {
    expect(visible('Finance Analyst').sort()).toEqual(
      ['approvals', 'attribution', 'budget', 'campaigns', 'dashboard', 'finance', 'performance', 'planning', 'programs', 'scorecard'],
    );
    const role = signInAs('Marketing Finance Analyst');
    mountPage(() => <RequireRole navKey="ideas"><p>Ideation hub</p></RequireRole>, '/ideas', role);
    expect(await screen.findByText('This area is restricted')).toBeInTheDocument();
  });

  it('the Content Lead sees the content pages', () => {
    expect(visible('Content Manager').sort()).toEqual(
      ['approvals', 'assets', 'calendar', 'communications', 'content', 'creative', 'dam', 'dashboard', 'dxp', 'localization', 'personalization', 'rulebook', 'social'],
    );
  });
});

describe('SHELL-004: Ask MarCom does not pass a market budget off as a store answer', () => {
  it('as Store Marketing Manager: says it cannot see a store budget, at low confidence', () => {
    const smm = byName('Store Marketing Manager');
    const answer = routeIntent('Which stores have the in-store sampling next month and what budget is left for my stores?', db, { role: smm.role, stakeholderId: smm.id });
    expect(answer.answer).toMatch(/^I cannot see a store-level budget for your role\. /);
    /* PLAN-008 store scope leaves the store role no India budget line, so no market figure is quoted either. */
    expect(answer.answer).toContain('No budget line in your scope is open to your role either');
    expect(answer.confidence).toBe('low');
  });

  it('a reader who holds budget lines gets the market figure, still at low confidence', () => {
    const cmo = byName('Chief Marketing Officer');
    const answer = routeIntent('What budget is left for my stores?', db, { role: cmo.role, stakeholderId: cmo.id });
    expect(answer.answer).toMatch(/^I cannot see a store-level budget for your role\. Retail budget across your markets: €[\d,.]+M? planned, €[\d,.]+M? committed\.$/);
    expect(answer.confidence).toBe('low');
  });
});

describe('PEOPLE-001: Send to HR reaches the approver and the person', () => {
  it('the CMO sends the Head of Brand\'s plan: both bells, and the row names the approver', async () => {
    const hob = byName('Head of Brand');
    const plans = getPeopleSeed(PACK).plans.map((p): DevelopmentPlan => (p.personId === hob.id ? { ...p, status: 'Draft' } : p));
    storeRows(PEOPLE_COLLECTIONS.plans, plans);
    const role = signInAs('Chief Marketing Officer');
    mountPage(PeoplePage, '/people?tab=development', role);
    fireEvent.click(await screen.findByRole('button', { name: `Send to HR: ${hob.name}` }));
    await waitFor(() => {
      const row = screen.getAllByRole('button', { name: hob.name })[0].closest('tr') as HTMLElement;
      expect(row).toHaveTextContent('In approval');
      expect(row).toHaveTextContent('Chief Executive, Meridian Consumer Group (HR)');
    });
    await settle();
    const sent = storedRows<Notification>('notifications').filter((n) => n.id.startsWith('NTF-PPL-'));
    expect(sent.find((n) => n.recipientStakeholderId === byName('Chief Executive').id)?.message)
      .toBe(`Development plan for ${hob.name} from Chief Marketing Officer, Meridian is waiting on your approval.`);
    expect(sent.find((n) => n.recipientStakeholderId === hob.id)?.message).toMatch(/^Your development plan was sent to HR for approval on /);
  });
});

describe('PEOPLE-003: only the functional heads set targets', () => {
  it('a Brand Manager has no "Set target"; "Suggest a target" reaches the Head of Brand', async () => {
    const role = signInAs('Brand Manager, Home Care');
    mountPage(PeoplePage, '/people?tab=capability', role);
    const suggest = await screen.findAllByRole('button', { name: /^Suggest a target/ });
    expect(screen.queryAllByRole('button', { name: /^Set target/ })).toHaveLength(0);
    fireEvent.click(suggest[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send suggestion' }));
    expect(within(dialog).getAllByText(/Give a reason/).length).toBeGreaterThan(0);
    fireEvent.change(within(dialog).getByLabelText('Reason (required)'), { target: { value: 'The Sparkle Dish team is short of analysts.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send suggestion' }));
    await settle();
    const notice = storedRows<Notification>('notifications').find((n) => n.id.startsWith('NTF-PPL-TGS-'));
    expect(notice?.recipientStakeholderId).toBe(byName('Head of Brand').id);
    expect(notice?.message).toMatch(/^Brand Manager, Home Care suggests .+, Sparkle Dish: target .+ → .+\. Reason: The Sparkle Dish team is short of analysts\.$/);
  });

  it('the Head of Brand sets a target and the record names them', async () => {
    const hob = byName('Head of Brand');
    const role = signInAs('Head of Brand');
    mountPage(PeoplePage, '/people?tab=capability', role);
    const set = await screen.findAllByRole('button', { name: /^Set target/ });
    fireEvent.click(set[0]);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save target' }));
    await settle();
    const rows = storedRows<CapabilityRow>(PEOPLE_COLLECTIONS.capability);
    expect(rows.some((r) => r.targetSetById === hob.id)).toBe(true);
  });
});

describe('PEOPLE-004: a Brand Manager raises a role for its own brand', () => {
  it('as Brand Manager, Home Care: one success toast, the role is stored in scope, and the Head of Brand is told', async () => {
    const role = signInAs('Brand Manager, Home Care');
    mountPage(PeoplePage, '/people?tab=hiring', role);
    fireEvent.click((await screen.findAllByRole('button', { name: /Raise a role/ }))[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Role title'), { target: { value: 'Sparkle Dish shopper insights manager' } });
    /* CAMP-002: the Brand Manager is its own default hiring manager; here it names the Head of Brand instead. */
    fireEvent.keyDown(within(dialog).getByLabelText('Hiring manager'), { key: 'Enter' });
    fireEvent.click(screen.getByRole('option', { name: 'Head of Brand, Meridian' }));
    /* No linked gap: the Brand Manager cannot write the justification, so the role waits on the hiring manager's. */
    fireEvent.keyDown(within(dialog).getByLabelText('Discipline'), { key: 'Enter' });
    fireEvent.click(screen.getAllByRole('option')[0]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save role' }));
    await settle();
    const stored = storedRows<OpenRole>(PEOPLE_COLLECTIONS.roles).find((r) => r.title === 'Sparkle Dish shopper insights manager');
    expect(stored?.businessUnitId).toBe('BU-HC');
    expect(stored?.hiringManagerId).toBe(byName('Head of Brand').id);
    expect(screen.queryByText('This record belongs to a scope you do not hold, so the change was refused.')).not.toBeInTheDocument();
    expect(await screen.findByText('Sparkle Dish shopper insights manager')).toBeInTheDocument();
    const notice = storedRows<Notification>('notifications').find((n) => n.id.startsWith('NTF-PPL-ROL-'));
    expect(notice?.recipientStakeholderId).toBe(byName('Head of Brand').id);
    expect(notice?.message).toMatch(/^Brand Manager, Home Care raised the role 'Sparkle Dish shopper insights manager' for Sparkle Dish on .+; it needs your justification\.$/);
  });
});

describe('ADMIN-001: one identity count', () => {
  it('Administration counts the same people as Roles & access', async () => {
    const role = signInAs('Marketing Technology Admin');
    mountPage(AdminPage, '/admin', role);
    const tile = (await screen.findByText('Identities')).closest('div')?.parentElement as HTMLElement;
    expect(tile).toHaveTextContent(String(people.length));
    expect(tile).toHaveTextContent(`40 in the structure, ${people.length - 40} outside`);
  });
});
