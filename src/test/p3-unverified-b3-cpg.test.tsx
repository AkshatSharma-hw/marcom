/**
 * Coverage appendix, Table C, U-64 to U-75 on Meridian: each unverified check performed
 * as its persona on the mounted page. Where a check found a defect, the test proves the fix.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CopilotPanel } from '@/components/marcomm/CopilotPanel';
import { ExportButton } from '@/components/marcomm/ExportButton';
import { ACCESS_COLLECTIONS, heldScope, routablePeople, type AccessGrant } from '@/data/enterprise/access';
import { AI_CONTEXT_COLLECTIONS, assistantAccess, getAiContextSeed, reviewBlocker, reviewDraft, type OutputReview } from '@/data/enterprise/aiContext';
import { getAccessSeed, type RoleChange } from '@/data/enterprise/accessReview';
import { DATA_COLLECTIONS, getCustomerDataSeed, type Connector } from '@/data/enterprise/customerData';
import { INTEGRATION_COLLECTIONS, type ConnectorRun } from '@/data/enterprise/integrations';
import { PEOPLE_COLLECTIONS, getPeopleSeed, type DevelopmentPlan } from '@/data/enterprise/people';
import { feedOwnerNotice } from '@/data/enterprise/retailHandoffs';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { canReachPath, canSeeNav, exportsByDefault, type AppRole } from '@/lib/rbac';
import AccessPage from '@/pages/AccessPage';
import AdminPage from '@/pages/AdminPage';
import AgentsPage from '@/pages/AgentsPage';
import AiContextPage from '@/pages/AiContextPage';
import GraphExplorer from '@/pages/GraphExplorer';
import IntegrationsPage from '@/pages/IntegrationsPage';
import PeoplePage from '@/pages/PeoplePage';
import StrategyPage from '@/pages/StrategyPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';
import { LIST_ROUTES } from './sweep/routes';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const toasts = vi.hoisted(() => {
  const fn = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() });
  return fn;
});
vi.mock('sonner', () => ({ toast: toasts, Toaster: () => null }));

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const named = (prefix: string) => {
  const found = people.find((p) => p.name.startsWith(prefix));
  if (!found) throw new Error(`No ${prefix} in ${PACK}`);
  return found;
};
const rmlIndia = named('Regional Marketing Lead, India');
const admin = named('Marketing Technology Admin');
const tradeMarketer = named('Trade Marketing Manager, India');
const specialist = named('Marketing Automation Specialist');
const aiOps = named('AI Operations Lead');
const claimsCounsel = named('Claims Counsel');
const corpComms = named('Corporate Communications Lead');
const ceo = named('Chief Executive');
const cmo = named('Chief Marketing Officer');
const INDIA = db.regions.find((r) => r.name === 'India')?.id as string;

/** Signs in as the person: their id, and the role the mount sets. */
function mountAs(person: { id: string; role: string }, Page: Parameters<typeof mountPage>[0], path: string, extra?: Parameters<typeof mountPage>[3]) {
  localStorage.setItem('marcomm-user', person.id);
  return mountPage(Page, path, person.role as AppRole, extra);
}

/** Every detail path the app routes, by its first segment. */
const DETAIL_PREFIXES = ['/campaigns/', '/content/', '/assets/', '/ideas/', '/events/', '/communications/', '/journeys/', '/pr/contacts/', '/agencies/', '/accounts/'];
const isRoutedPath = (href: string) => {
  const path = href.split(/[?#]/)[0];
  return LIST_ROUTES.includes(path) || DETAIL_PREFIXES.some((p) => path.startsWith(p));
};

const notices = () => storedRows<Notification>('notifications');
const auditLog = () =>
  (JSON.parse(localStorage.getItem(`marcomm-store:${activeDemoPackId()}`) ?? 'null')?.audit ?? []) as {
    action: string; entityId: string; detail: string; actorStakeholderId: string;
  }[];
const openTab = (name: string | RegExp) => {
  const tab = screen.getByRole('tab', { name });
  fireEvent.mouseDown(tab, { button: 0 });
  fireEvent.click(tab);
};

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  toasts.mockClear();
  toasts.success.mockClear();
  toasts.error.mockClear();
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

/* ------------------------------------------------------------------ */
/* U-64, U-65 Graph explorer                                           */
/* ------------------------------------------------------------------ */

/** A bare record id where a name should be. */
const RAW_ID = /^[A-Z]{2,5}(-[A-Z0-9]+)+$/;
const ENTITY_LABEL: Record<string, string> = { Campaign: 'Campaigns', Stakeholder: 'Stakeholders', KPI: 'KPIs', Asset: 'Assets' };

function pickEntity(label: string) {
  const trigger = screen.getAllByRole('combobox')[0];
  fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.click(screen.getByRole('option', { name: label }));
}

/** The ids the record picker offers, read from its list. */
function pickerIds(): string[] {
  fireEvent.click(screen.getAllByRole('combobox')[1]);
  const ids = screen.getAllByRole('option').map((o) => o.querySelector('.font-mono')?.textContent ?? '');
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' });
  return ids;
}

function pickRecord(id: string) {
  fireEvent.click(screen.getAllByRole('combobox')[1]);
  const option = screen.getAllByRole('option').find((o) => o.querySelector('.font-mono')?.textContent === id) as HTMLElement;
  fireEvent.click(option);
}

/** Link titles and hrefs in the two relationship panels. */
function panelLinks() {
  const panels = ['References', 'Referenced by'].map((t) => screen.getByText(t, { selector: 'span' }).closest('.rounded-lg, [class*="card"]') as HTMLElement);
  const titles = panels.flatMap((p) => Array.from(p.querySelectorAll('.divide-y > div > span:first-child')).map((s) => s.textContent ?? ''));
  const hrefs = panels.flatMap((p) => Array.from(p.querySelectorAll('a')).map((a) => a.getAttribute('href') ?? ''));
  return { titles, hrefs };
}

describe('U-64: Graph explorer as Regional Marketing Lead, India', () => {
  it('campaign, person and KPI records load, and the picker offers India records only', () => {
    expect(canSeeNav(rmlIndia.role as AppRole, 'graph')).toBe(true);
    mountAs(rmlIndia, GraphExplorer, '/graph');

    pickEntity(ENTITY_LABEL.Campaign);
    const campaignIds = pickerIds();
    expect(campaignIds.length).toBeGreaterThan(0);
    for (const id of campaignIds) {
      expect(db.campaigns.find((c) => c.id === id)?.regionIds, id).toContain(INDIA);
    }
    const outside = db.campaigns.filter((c) => !c.regionIds.includes(INDIA)).map((c) => c.id);
    expect(outside.length).toBeGreaterThan(0);
    for (const id of outside) expect(campaignIds).not.toContain(id);
    pickRecord(campaignIds[0]);
    expect(screen.getByText('Relationships')).toBeInTheDocument();
    const campaign = panelLinks();
    expect(campaign.titles.length).toBeGreaterThan(0);
    expect(campaign.titles.filter((t) => RAW_ID.test(t))).toEqual([]);
    expect(campaign.titles).toContain(`Approval of ${db.campaigns.find((c) => c.id === campaignIds[0])?.name}`);

    pickEntity(ENTITY_LABEL.Stakeholder);
    const personIds = pickerIds();
    expect(personIds).toContain(rmlIndia.id);
    pickRecord(rmlIndia.id);
    expect(screen.getByText('Relationships')).toBeInTheDocument();
    expect(panelLinks().titles.filter((t) => RAW_ID.test(t))).toEqual([]);

    pickEntity(ENTITY_LABEL.KPI);
    const kpiIds = pickerIds();
    expect(kpiIds.length).toBeGreaterThan(0);
    /* A KPI on a campaign outside India is not offered. */
    for (const id of kpiIds) {
      const on = db.kpis.find((k) => k.id === id)?.attachedTo.campaignId;
      if (on) expect(db.campaigns.find((c) => c.id === on)?.regionIds, id).toContain(INDIA);
    }
    const hidden = db.kpis.filter((k) => k.attachedTo.campaignId && !db.campaigns.find((c) => c.id === k.attachedTo.campaignId)?.regionIds.includes(INDIA));
    expect(hidden.length).toBeGreaterThan(0);
    for (const k of hidden) expect(kpiIds).not.toContain(k.id);
    pickRecord(kpiIds[0]);
    const kpi = panelLinks();
    expect(kpi.titles.filter((t) => RAW_ID.test(t))).toEqual([]);
    for (const href of kpi.hrefs) expect(canReachPath(rmlIndia.role as AppRole, href), href).toBe(true);
  });
});

const GRAPH_ENTITIES = [
  'Organization', 'BusinessUnit', 'Brand', 'Region', 'Stakeholder', 'Agency', 'Idea', 'Strategy', 'Campaign', 'CampaignActivity',
  'Brief', 'Communication', 'ChannelExecution', 'Channel', 'Content', 'ContentVersion', 'Asset', 'Audience', 'Segment', 'Workflow',
  'WorkflowStage', 'Approval', 'Policy', 'Notification', 'Budget', 'KPI', 'MetricResult', 'AuditRecord', 'MarcomAgent', 'AgentRun',
  'CustomerPersona', 'Journey', 'Event', 'CrisisIncident', 'MediaContact', 'CoverageItem', 'SuppressionEntry', 'ConsentSummary',
  'Competitor', 'LifecycleStage', 'Jurisdiction', 'LegalClause', 'GlossaryTerm',
] as const;

describe('U-65: Graph explorer as Marketing Technology Admin', () => {
  it('a record of each type loads; links read by name and lead to a page the admin opens', () => {
    const rawTitles: string[] = [];
    for (const entity of GRAPH_ENTITIES) {
      mountAs(admin, GraphExplorer, `/graph?entity=${entity}`);
      const id = screen.queryAllByText(RAW_ID, { selector: 'span.font-mono' })[0]?.textContent;
      if (id) {
        const { titles, hrefs } = panelLinks();
        for (const t of titles) if (RAW_ID.test(t)) rawTitles.push(`${entity}: ${t}`);
        for (const href of hrefs) {
          expect(isRoutedPath(href), `${entity} ${id}: ${href}`).toBe(true);
          expect(canReachPath(admin.role as AppRole, href), `${entity} ${id}: ${href}`).toBe(true);
        }
      }
      cleanup();
    }
    expect(rawTitles).toEqual([]);
  });
});

describe('U-66: Agent catalogue', () => {
  it('every link on every card resolves and opens for the role', () => {
    for (const person of [rmlIndia, admin]) {
      mountAs(person, AgentsPage, '/agents');
      const hrefs = Array.from(document.querySelectorAll('a')).map((a) => a.getAttribute('href') ?? '');
      for (const href of hrefs) {
        expect(isRoutedPath(href), `${person.name}: ${href}`).toBe(true);
        expect(canReachPath(person.role as AppRole, href), `${person.name}: ${href}`).toBe(true);
      }
      /* A read-only catalogue: no run, pause or approve control for any role; only the page help. */
      expect(screen.queryAllByRole('button').map((b) => b.textContent)).toEqual(['About this page']);
      cleanup();
    }
  });
});


/* ------------------------------------------------------------------ */
/* U-67 Integrations: Retry on Commerce orders                         */
/* ------------------------------------------------------------------ */

describe('U-67: after INTEG-002 the Marketing Automation Specialist retries Commerce orders', () => {
  it('the retry runs, toasts, and the Trade Marketer who was waiting hears the feed is back', () => {
    const feed = getCustomerDataSeed(PACK).connectors.find((c) => c.name === 'Commerce orders') as Connector;
    expect(feed.status).toBe('Failed');
    /* The Trade Marketer cannot open Integrations, so it told the owner (CMRC-001). */
    expect(canSeeNav(tradeMarketer.role as AppRole, 'integrations')).toBe(false);
    const ask = feedOwnerNotice(feed, tradeMarketer, [], DEMO_NOW_ISO);
    storeRows('notifications', [ask, ...db.notifications]);

    mountAs(specialist, IntegrationsPage, '/integrations');
    const retry = screen.getByRole('button', { name: 'Retry Commerce orders' });
    expect(retry).toBeEnabled();
    fireEvent.click(retry);

    const run = storedRows<ConnectorRun>(INTEGRATION_COLLECTIONS.runs).find((r) => r.connectorId === feed.id && r.kind === 'Retry');
    expect(run).toBeDefined();
    expect(storedRows<Connector>(DATA_COLLECTIONS.connectors).find((c) => c.id === feed.id)?.status).toBe('Healthy');
    expect(toasts.success).toHaveBeenCalledWith(expect.stringMatching(/^Commerce orders is healthy\. \d+ rows written/));
    const back = notices().filter((n) => n.recipientStakeholderId === tradeMarketer.id && n.subjectId === feed.id);
    expect(back.map((n) => n.message)).toEqual(['Storefront orders are syncing again.']);
  });
});

/* ------------------------------------------------------------------ */
/* U-68 AI context: the AI Operations Lead's own claims output          */
/* ------------------------------------------------------------------ */

describe('U-68: the AI Operations Lead asks a claims question with Claim library listed', () => {
  it('the role does not read the claim library, so the answer is refused and no output is raised', () => {
    const seed = getAiContextSeed(PACK);
    storeRows(AI_CONTEXT_COLLECTIONS.sources, seed.sources.map((src) => (src.id === 'claims' ? { ...src, status: 'On list' } : src)));
    /* Its only right is AI context: the claim library lives on Guardrails, which it cannot open. */
    expect(canSeeNav('AI Ops Lead', 'guardrails')).toBe(false);
    mountAs(aiOps, AiContextPage, '/ai-context?tab=review', <CopilotPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Ask MarCom copilot' }));
    fireEvent.change(screen.getByLabelText('Ask the MarCom copilot a question'), { target: { value: 'What can we claim for Sparkle Dish?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send question' }));

    const log = within(screen.getByRole('log'));
    expect(log.getByText(/cannot read Claim library, so I will not report it here/)).toBeInTheDocument();
    expect(log.queryByRole('button', { name: 'Copy into asset' })).toBeNull();
    expect(storedRows<OutputReview>(AI_CONTEXT_COLLECTIONS.reviews)).toEqual([]);
    expect(screen.queryAllByTestId('aicontext.review-row').filter((r) => r.textContent?.includes(aiOps.name))).toHaveLength(0);
  });

  it('were it to raise a claims output, Claims Counsel would review it and the asker could not', () => {
    const answer = { answer: 'Sparkle Dish: cuts grease in one wash.', intent: 'claims-lookup', sources: ['claims'], brandIds: [], confidence: 'high' };
    const access = assistantAccess({ ...db, stakeholders: people }, 'AI Ops Lead', aiOps.id);
    const draft = reviewDraft('What can we claim?', answer as unknown as Parameters<typeof reviewDraft>[1], access, DEMO_NOW_ISO, people);
    expect(draft).toMatchObject({ topics: ['claims'], requestedBy: aiOps.id, assigneeId: claimsCounsel.id, status: 'Awaiting review' });
    expect(reviewBlocker({ ...draft, id: 'AOR-099' }, access)).toMatch(/^A claim output needs the /);
  });
});

/* ------------------------------------------------------------------ */
/* U-69 to U-72 Roles & access                                          */
/* ------------------------------------------------------------------ */

/** As the Platform Admin, removes the first pending line with a reason and returns the name. */
function removeFirstPendingLine(): string {
  /* Report R18 added "Remove <name> off-cycle" on confirmed lines; this takes a pending line's Remove. */
  const remove = screen.getAllByRole('button', { name: /^Remove / }).filter((b) => !/ off-cycle$/.test(b.textContent ?? ''))[0];
  const name = (remove.textContent ?? '').replace(/^Remove /, '');
  fireEvent.click(remove);
  const dialog = within(screen.getByTestId('decision-confirm'));
  fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'Left the brand team in October' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Remove' }));
  return name;
}

describe('U-69: re-grant from the Access review "Removed" line', () => {
  const grants = () => storedRows<AccessGrant>(ACCESS_COLLECTIONS.grants);

  it('the removed line offers Re-grant to the Platform Admin, and the person\'s access returns', () => {
    mountAs(admin, AccessPage, '/access?tab=review');
    const name = removeFirstPendingLine();
    const userId = grants().find((g) => g.status === 'Removed' && g.removedReason === 'Access review')?.userId as string;
    expect(userId).toBeTruthy();
    expect(heldScope(userId, grants()).removed).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: `Re-grant ${name}` }));
    expect(heldScope(userId, grants()).removed).toBe(false);
    expect(toasts.success).toHaveBeenLastCalledWith(`Access restored for ${name}.`);
    expect(screen.queryByRole('button', { name: `Re-grant ${name}` })).toBeNull();
  });

  it('no other role is offered Re-grant on a removed line', () => {
    mountAs(admin, AccessPage, '/access?tab=review');
    const name = removeFirstPendingLine();
    cleanup();
    mountAs(cmo, AccessPage, '/access?tab=review');
    expect(screen.getAllByText(name).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: `Re-grant ${name}` })).toBeNull();
  });
});

describe('U-70: Brazil as a role-change move target', () => {
  it('a Workday change opens with its scopes by name, and a move to Brazil reads "Region: Brazil"', () => {
    const seeded = getAccessSeed().roleChanges[0];
    const BRAZIL = db.regions.find((r) => r.name === 'Brazil')?.id as string;
    expect(BRAZIL).toBeTruthy();
    const toBrazil: RoleChange = { ...seeded, id: 'WDC-002', summary: 'Moved from India to Brazil', adds: [{ level: 'Region', scopeId: BRAZIL }] };
    storeRows(ACCESS_COLLECTIONS.roleChanges, [seeded, toBrazil]);
    mountAs(admin, AccessPage, '/access?tab=changes');
    /* The seeded change moves the India lead to the first other region; any region, Brazil too, is a target the feed can name. */
    expect(seeded.summary).toBe('Moved from India to United Kingdom');
    fireEvent.click(screen.getByRole('button', { name: 'Open WDC-002' }));
    const detail = within(screen.getByTestId('role-change-detail'));
    expect(detail.getByText('Region: Brazil')).toBeInTheDocument();
    expect(detail.getByText('Region: India')).toBeInTheDocument();
  });
});

describe('U-71: Platform Admin controls on Roles & access', () => {
  /* A person whose role exports campaigns by default. */
  const exporter = people.find((p) => canSeeNav(p.role as AppRole, 'campaigns') && exportsByDefault(p.role as AppRole, 'campaigns') && p.role !== 'Platform Admin') as (typeof people)[number];
  const target = exporter.role as AppRole;
  const Probe = () => <ExportButton navKey="campaigns" filename="x.csv" rows={() => []} />;
  const flipCampaignsExport = () => {
    mountAs(admin, AccessPage, '/access?tab=matrix');
    fireEvent.keyDown(screen.getByLabelText('Role'), { key: 'Enter' });
    fireEvent.click(screen.getByRole('option', { name: target }));
    fireEvent.click(screen.getByRole('switch', { name: `Export Campaigns for ${target}` }));
    cleanup();
  };
  const exportShown = () => {
    localStorage.setItem('marcomm-user', exporter.id);
    mountPage(Probe, '/campaigns', target);
    const shown = screen.queryByRole('button', { name: /Export CSV/ }) !== null;
    cleanup();
    return shown;
  };

  it('an export change in the matrix toasts, is audited, and changes the Export button on the page', () => {
    expect(exportsByDefault(target, 'campaigns')).toBe(true);
    expect(exportShown()).toBe(true);
    flipCampaignsExport();
    expect(toasts.success).toHaveBeenLastCalledWith(`${target} can no longer export from Campaigns. This applies on every page at once.`);
    expect(storedRows(ACCESS_COLLECTIONS.matrixOverrides)).toEqual([expect.objectContaining({ role: target, navKey: 'campaigns', allowed: false })]);
    expect(auditLog().some((a) => a.actorStakeholderId === admin.id && a.detail.includes('MXO-'))).toBe(true);
    expect(exportShown()).toBe(false);

    flipCampaignsExport();
    expect(toasts.success).toHaveBeenLastCalledWith(`${target} can now export from Campaigns. This applies on every page at once.`);
    expect(storedRows(ACCESS_COLLECTIONS.matrixOverrides)).toEqual([]);
    expect(exportShown()).toBe(true);
  });

  it('Requests > Open shows the request; Profiles "View as" needs a reason and is audited', () => {
    mountAs(admin, AccessPage, '/access?tab=requests');
    fireEvent.click(screen.getByRole('button', { name: 'Open ARQ-001' }));
    expect(within(screen.getByTestId('access-request-detail')).getAllByText(/ARQ-001/).length).toBeGreaterThan(0);
    cleanup();

    mountAs(admin, AccessPage, '/access?tab=profiles');
    expect(screen.queryByText(/to sign in as them/)).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: /^Open the profile of Head of Brand, Meridian/ })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'View as Head of Brand, Meridian, read only' }));
    const dialog = within(screen.getByRole('dialog', { name: 'View as Head of Brand, Meridian' }));
    fireEvent.click(dialog.getByRole('button', { name: 'View as Head of Brand, Meridian' }));
    expect(dialog.getByText('Say why you need to view as this person. It goes in the audit trail.')).toBeInTheDocument();
    expect(auditLog().some((a) => a.action === 'access.viewed_as')).toBe(false);
    fireEvent.change(dialog.getByLabelText('Reason'), { target: { value: 'Checking the brand team approvals queue' } });
    fireEvent.click(dialog.getByRole('button', { name: 'View as Head of Brand, Meridian' }));
    expect(auditLog().find((a) => a.action === 'access.viewed_as')).toMatchObject({ actorStakeholderId: admin.id });
  });
});

describe('U-72: Roles & access as the Corporate Communications Lead', () => {
  it('sees only the tabs its rights give, and can change nothing it does not own', () => {
    mountAs(corpComms, AccessPage, '/access');
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(canSeeNav(corpComms.role as AppRole, 'access')).toBe(true);
    expect(tabs.slice(0, 4)).toEqual(['Profiles', 'Role matrix', 'Requests', 'Masking']);
    expect(tabs).not.toContain('People and scopes');
    expect(tabs).not.toContain('Access review');
    expect(tabs).not.toContain('Role changes');
    openTab('Role matrix');
    expect(screen.getByText('Read-only. The Platform Admin owns this matrix.')).toBeInTheDocument();
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
    openTab('Requests');
    expect(screen.queryAllByRole('button', { name: /^(Approve|Reject) ARQ-/ })).toHaveLength(0);
    openTab('Profiles');
    expect(screen.queryAllByRole('button', { name: /View as/ })).toHaveLength(0);
    expect(screen.queryAllByRole('button', { name: /^Re-grant/ })).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/* U-73 People & capability                                            */
/* ------------------------------------------------------------------ */

describe('U-73: People & capability as the Chief Executive (HR) and the Corporate Communications Lead (recruiter)', () => {
  it('HR approves a plan in approval; the line manager and the person hear it', () => {
    const seed = getPeopleSeed();
    const plan = seed.plans.find((p) => p.status === 'In approval') ?? { ...seed.plans[0], status: 'In approval' as const };
    storeRows(PEOPLE_COLLECTIONS.plans, seed.plans.map((p) => (p.id === plan.id ? plan : p)));
    mountAs(ceo, PeoplePage, '/people?tab=development');
    const person = seed.people.find((p) => p.id === plan.personId)?.name as string;
    fireEvent.click(screen.getAllByRole('button', { name: new RegExp(`Approve.*${person}`) })[0]);
    expect(storedRows<DevelopmentPlan>(PEOPLE_COLLECTIONS.plans).find((p) => p.id === plan.id)?.status).toBe('Approved');
    expect(toasts.success).toHaveBeenLastCalledWith(`Plan for ${person} approved`);
    const manager = seed.lineManagers[plan.personId];
    const told = notices().filter((n) => n.id.startsWith('NTF-PPL-PLA-'));
    expect(told.find((n) => n.recipientStakeholderId === manager)?.message).toBe(`Development plan for ${person} was approved by ${ceo.name} on Oct 31, 2026.`);
    expect(told.every((n) => n.recipientStakeholderId !== ceo.id)).toBe(true);
  });

  it('the recruiter works the hiring plan and sees no plan it is not party to', () => {
    mountAs(corpComms, PeoplePage, '/people?tab=hiring');
    expect(screen.getByRole('button', { name: /Raise a role/ })).toBeInTheDocument();
    const moveOn = screen.getAllByRole('button', { name: /^Move on: / }).find((b) => !b.hasAttribute('disabled')) as HTMLElement;
    const title = (moveOn.getAttribute('aria-label') ?? '').replace(/^Move on: /, '').replace(/, [^,]+$/, '');
    fireEvent.click(moveOn);
    expect(toasts.success.mock.calls.at(-1)?.[0] ?? toasts.error.mock.calls.at(-1)?.[0]).toMatch(new RegExp(`^${title}`));
    cleanup();
    mountAs(corpComms, PeoplePage, '/people?tab=development');
    expect(screen.queryAllByRole('button', { name: /Approve/ })).toHaveLength(0);
    expect(screen.getByTestId('plan-access-note')).toHaveTextContent(/^You can open 0 of \d+ plans in this scope\./);
  });
});

/* ------------------------------------------------------------------ */
/* U-74 Administration                                                 */
/* ------------------------------------------------------------------ */

describe('U-74: Administration Org structure and Users & roles as the Platform Admin', () => {
  it('both tabs are read-only; the one user control is View as, with a reason and an audit entry', () => {
    mountAs(admin, AdminPage, '/admin');
    openTab('Org structure');
    const org = within(screen.getByRole('tabpanel'));
    expect(org.getByText(/^Read-only — brands attach to the organization/)).toBeInTheDocument();
    /* No edit control on a node: the structure is read from the seed and the HR feed. */
    expect(org.queryAllByRole('button')).toHaveLength(0);
    expect(org.queryAllByRole('textbox')).toHaveLength(0);

    openTab('Users & roles');
    const users = within(screen.getByRole('tabpanel'));
    /* ADMIN-001: the same people as Roles & access lists. */
    const viewAs = users.getAllByRole('button', { name: /^View as .*, read only$/ });
    expect(viewAs).toHaveLength(people.length);
    expect(users.queryAllByRole('combobox')).toHaveLength(0);
    expect(users.queryAllByRole('textbox')).toHaveLength(0);
    expect(users.getAllByRole('button').filter((b) => !/^View as /.test(b.getAttribute('aria-label') ?? ''))).toHaveLength(0);

    /* The one action: a reason is required, then it is audited under the admin. */
    fireEvent.click(users.getByRole('button', { name: `View as ${ceo.name}, read only` }));
    const dialog = within(screen.getByRole('dialog', { name: `View as ${ceo.name}` }));
    fireEvent.click(dialog.getByRole('button', { name: `View as ${ceo.name}` }));
    expect(dialog.getByText('Say why you need to view as this person. It goes in the audit trail.')).toBeInTheDocument();
    fireEvent.change(dialog.getByLabelText('Reason'), { target: { value: 'Checking the HR approvals queue' } });
    fireEvent.click(dialog.getByRole('button', { name: `View as ${ceo.name}` }));
    expect(auditLog().find((a) => a.action === 'access.viewed_as')).toMatchObject({ actorStakeholderId: admin.id, entityId: ceo.id });
  });
});

/* ------------------------------------------------------------------ */
/* U-75 Strategy import                                                */
/* ------------------------------------------------------------------ */

describe('U-75: an FY2027 import as the CMO does not overwrite the live cascade', () => {
  const companyTarget = () => (screen.getByText('Company target').closest('[class*="card"], .rounded-lg') as HTMLElement).textContent;

  it('FY2027 rows are refused in the preview, cannot be imported, and the company target is unchanged', () => {
    mountAs(cmo, StrategyPage, '/strategy');
    const before = companyTarget();
    expect(before).toMatch(/^Company target€[\d.]+MRevenue, FY2026/);
    openTab('Import targets');
    const codes = db.brands.map((b) => b.id);
    fireEvent.change(screen.getByLabelText('Target CSV'), { target: { value: `brand_code,metric,period,target\n${codes[0]},revenue,FY2027,99000000\n${codes[1]},revenue,FY2027,88000000` } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview mapping' }));
    expect(screen.getAllByText(/period FY2027 is not the current plan year FY2026/)).toHaveLength(2);
    expect(screen.getByRole('button', { name: /^Import 0 targets/ })).toBeDisabled();
    openTab('Cascade');
    expect(companyTarget()).toBe(before);
  });

  it('a mixed file imports only the FY2026 row; the FY2027 row never reaches the cascade', () => {
    mountAs(cmo, StrategyPage, '/strategy');
    const before = companyTarget();
    openTab('Import targets');
    const codes = db.brands.map((b) => b.id);
    fireEvent.change(screen.getByLabelText('Target CSV'), { target: { value: `brand_code,metric,period,target\n${codes[0]},margin,FY2026,31\n${codes[1]},revenue,FY2027,88000000` } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview mapping' }));
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /^Import 1 target/ }));
    /* Report R23: the toast now carries an options object (a note when a margin row moves no revenue it is empty). */
    expect(toasts.success).toHaveBeenLastCalledWith('Imported 1 target', { description: undefined });
    openTab('Cascade');
    expect(companyTarget()).toBe(before);
  });
});
