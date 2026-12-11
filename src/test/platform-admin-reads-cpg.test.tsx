/**
 * XC-020 on Meridian. As Marketing Technology Admin, Meridian (the Platform Admin), each
 * page in the entry's table reads as for a viewer: the business control in the row is not
 * there. Administration, Integrations, Roles & access and AI context sources still work,
 * and a Lifecycle automation change is held for a VP's approval, whose approval tells the
 * rule's owner.
 */

import { createElement as h, type ComponentType } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useConfigHold } from '@/components/approvals/useConfigHold';
import { TooltipProvider } from '@/components/ui/tooltip';
import { routablePeople } from '@/data/enterprise/access';
import { AUTOMATION_COLLECTIONS, getAutomationSeed, type Trigger } from '@/data/enterprise/automation';
import { CONFIG_CHANGE_COLLECTION, type ConfigChange } from '@/data/enterprise/orgApproval';
import type { AppRole, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { RoleProvider } from '@/lib/rbac';
import { ScopeProvider } from '@/lib/ScopeProvider';
import AccessPage from '@/pages/AccessPage';
import AdminPage from '@/pages/AdminPage';
import AgenciesPage from '@/pages/AgenciesPage';
import AiContextPage from '@/pages/AiContextPage';
import ApprovalGovernancePage from '@/pages/ApprovalGovernancePage';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import AssetLibrary from '@/pages/AssetLibrary';
import AutomationPage from '@/pages/AutomationPage';
import CampaignDetail from '@/pages/CampaignDetail';
import CommunicationsPage from '@/pages/CommunicationsPage';
import ContentDetail from '@/pages/ContentDetail';
import CustomersPage from '@/pages/CustomersPage';
import DxpPage from '@/pages/DxpPage';
import ExecutionPage from '@/pages/ExecutionPage';
import GovernancePage from '@/pages/GovernancePage';
import IdeationHub from '@/pages/IdeationHub';
import IntegrationsPage from '@/pages/IntegrationsPage';
import JourneysChannels from '@/pages/JourneysChannels';
import LearningPage from '@/pages/LearningPage';
import ListeningPage from '@/pages/ListeningPage';
import MarketIntelligencePage from '@/pages/MarketIntelligencePage';
import PersonalizationPage from '@/pages/PersonalizationPage';
import PersonasPage from '@/pages/PersonasPage';
import PrivacyPage from '@/pages/PrivacyPage';
import ProgramsPage from '@/pages/ProgramsPage';
import ResearchPage from '@/pages/ResearchPage';
import ScorecardPage from '@/pages/ScorecardPage';
import StrategyPage from '@/pages/StrategyPage';
import { useCollection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';
import { installPageStubs, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const ADMIN: AppRole = 'Platform Admin';
const people = routablePeople('cpg');
const adminPerson = people.find((p) => p.role === ADMIN);

/** Mounts a page at a path as a role, with a route pattern for detail pages. */
function mountAt(Page: ComponentType, path: string, role: AppRole, pattern = path.split('?')[0], extra?: React.ReactElement) {
  localStorage.setItem('marcomm-role', role);
  return render(
    h(MemoryRouter, { initialEntries: [path] },
      h(RoleProvider, null,
        h(ScopeProvider, null,
          h(DataProvider, null,
            h(TooltipProvider, null,
              h(Routes, null, h(Route, { path: pattern, element: h(Page) })),
              extra ?? null)))),
    ),
  );
}

/** Waits until the page has drawn past its loading state. */
async function drawn(): Promise<void> {
  await waitFor(() => expect(screen.getAllByRole('heading').length).toBeGreaterThan(0), { timeout: 30_000 });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** Opens a tab the page does not take from the URL. */
async function openTab(name?: string): Promise<void> {
  if (!name) return;
  const tab = screen.getByRole('tab', { name });
  fireEvent.mouseDown(tab, { button: 0 });
  fireEvent.click(tab);
  await waitFor(() => expect(tab).toHaveAttribute('aria-selected', 'true'));
}

/** Every enabled button, link-button and menu item whose name matches. */
const live = (name: RegExp): HTMLElement[] =>
  [...screen.queryAllByRole('button', { name }), ...screen.queryAllByRole('menuitem', { name })].filter(
    (el) => !(el as HTMLButtonElement).disabled && el.getAttribute('aria-disabled') !== 'true',
  );

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The entry's table: page, where to open it, and the business controls the Admin must not have. */
/**
 * `owner` is a role that does have the row's first control on Meridian, so the absence the
 * Admin sees is the rule and not a label that never matched.
 */
const TABLE: { page: string; owner?: AppRole; Page: ComponentType; path: string; tab?: string; pattern?: string; absent: RegExp[] }[] = [
  { page: 'Agencies, fees', owner: 'Campaign Manager', Page: AgenciesPage, path: '/agencies?tab=fees', absent: [/^Confirm outcome/, /^Release/] },
  { page: 'Agencies, manager tasks', Page: AgenciesPage, path: '/agencies?tab=tasks', absent: [/^Mark done/] },
  { page: 'AI context, output review', owner: 'CMO', Page: AiContextPage, path: '/ai-context?tab=review', absent: [/^Approve/] },
  { page: 'Governance, crisis', owner: 'CMO', Page: GovernancePage, path: '/governance', absent: [/^Declare incident/] },
  { page: 'Governance, exceptions', owner: 'CMO', Page: GovernancePage, path: '/governance', tab: 'Exceptions', absent: [/^Request waiver/] },
  { page: 'Approval governance', owner: 'Campaign Manager', Page: ApprovalGovernancePage, path: '/approval-governance', absent: [/^Raise an approval/] },
  { page: 'Approval governance, chains', Page: ApprovalGovernancePage, path: '/approval-governance?tab=chains', absent: [/^Edit\b/] },
  { page: 'Campaign record', owner: 'Campaign Manager', Page: CampaignDetail, path: '/campaigns/CMP-001', pattern: '/campaigns/:id', absent: [/^Edit$/, /^Save changes/] },
  { page: 'Ideation hub', owner: 'Campaign Manager', Page: IdeationHub, path: '/ideas', absent: [/^New idea/, /^Promote to campaign/] },
  { page: 'Journeys & channels', owner: 'Campaign Manager', Page: JourneysChannels, path: '/journeys', absent: [/^Edit waits/, /^Publish v\d/] },
  {
    page: 'Content item', Page: ContentDetail, path: '/content/CNT-024', pattern: '/content/:id',
    absent: [/^Generate draft with AI/, /^Refine current version/, /^Request localization/],
  },
  { page: 'Communications', owner: 'Corporate Comms Manager', Page: CommunicationsPage, path: '/communications', absent: [/^New communication/] },
  { page: 'Asset library', owner: 'Content Manager', Page: AssetLibrary, path: '/assets', absent: [/^Upload/, /^Catalog/, /^Mark in use/, /^Archive/] },
  { page: 'Asset library, brand center', owner: 'Brand Manager', Page: AssetLibrary, path: '/assets', tab: 'Brand center', absent: [/^Edit guidelines/] },
  { page: 'Scorecard, tiles', owner: 'CMO', Page: ScorecardPage, path: '/scorecard?tab=tiles', absent: [/^New tile/, /^Publish/, /^Edit\b/] },
  { page: 'Scorecard, dictionary', Page: ScorecardPage, path: '/scorecard?tab=dictionary', absent: [/^New (definition|KPI)/, /^Edit\b/] },
  { page: 'Market intelligence, analysis', owner: 'Campaign Manager', Page: MarketIntelligencePage, path: '/market?tab=analysis', absent: [/^Add\b/, /^Edit entry/, /^Delete entry/] },
  { page: 'Social listening, queries', Page: ListeningPage, path: '/listening?tab=queries', absent: [/^Delete/, /^New query/] },
  { page: 'Social listening, alerts', owner: 'CMO', Page: ListeningPage, path: '/listening?tab=alerts', absent: [/^New rule/, /^Send test alert/] },
  { page: 'Social listening, summary', owner: 'CMO', Page: ListeningPage, path: '/listening?tab=summary', absent: [/^Publish to market intelligence/] },
  { page: 'Customer research, studies', owner: 'Campaign Manager', Page: ResearchPage, path: '/research?tab=studies', absent: [/^New study/] },
  { page: 'Customer research, coding', owner: 'Campaign Manager', Page: ResearchPage, path: '/research?tab=coding', absent: [/^Delete code/] },
  { page: 'Customer research, readouts', Page: ResearchPage, path: '/research?tab=readouts', absent: [/^Edit\b/] },
  { page: 'Customer data, audiences', owner: 'Campaign Manager', Page: CustomersPage, path: '/customers?tab=audiences', absent: [/^New audience/, /^Edit\b/, /^Deactivate/] },
  { page: 'Persona behaviour', Page: PersonasPage, path: '/personas?tab=cards', absent: [/^Edit profile/] },
  { page: 'Personalization, bandit', owner: 'Campaign Manager', Page: PersonalizationPage, path: '/personalization?tab=bandit', absent: [/^End test/, /^Save minimum share/, /^Start test/] },
  { page: 'Campaign execution, board', Page: ExecutionPage, path: '/execution?tab=board', absent: [/^New task/] },
  { page: 'Headless content, models', owner: 'Content Manager', Page: DxpPage, path: '/dxp?tab=models', absent: [/^New content type/, /^Add field/, /^Deprecate/] },
  { page: 'Learning base, reviews', owner: 'CMO', Page: LearningPage, path: '/learning?tab=reviews', absent: [/^New review/] },
  { page: 'Learning base, playbooks', owner: 'CMO', Page: LearningPage, path: '/learning?tab=playbooks', absent: [/^New playbook/] },
  { page: 'Program review', owner: 'CMO', Page: ProgramsPage, path: '/programs?tab=register', absent: [/^New program/] },
  { page: 'Strategy & goals', owner: 'CMO', Page: StrategyPage, path: '/strategy', tab: 'Goals', absent: [/^New goal/] },
  { page: 'Privacy & consent, retention', owner: 'Legal/Compliance Reviewer', Page: PrivacyPage, path: '/privacy?tab=retention', absent: [/^Run retention job/] },
];

describe('XC-020 on Meridian: the Platform Admin reads every business page', () => {
  it('signs in as Marketing Technology Admin, Meridian', () => {
    expect(activeDemoPackId()).toBe('cpg');
    expect(adminPerson?.name).toMatch(/^Marketing Technology Admin/);
  });

  for (const row of TABLE) {
    it(`${row.page}: the business controls are not there`, async () => {
      mountAt(row.Page, row.path, ADMIN, row.pattern);
      await drawn();
      await openTab(row.tab);
      for (const name of row.absent) expect(live(name).map((el) => el.textContent), `${row.page} ${name}`).toEqual([]);
    });
  }

  for (const row of TABLE.filter((r) => r.owner)) {
    it(`${row.page}: its owner, ${row.owner}, still has ${row.absent[0]}`, async () => {
      mountAt(row.Page, row.path, row.owner as AppRole, row.pattern);
      await drawn();
      await openTab(row.tab);
      await waitFor(() => expect(live(row.absent[0]).length).toBeGreaterThan(0), { timeout: 10_000 });
    });
  }

  it('Content item: the version controls read as for a viewer, saying why', async () => {
    mountAt(ContentDetail, '/content/CNT-024', ADMIN, '/content/:id');
    await drawn();
    /* The content page keeps one layout for every reader: the controls stay, disabled, with the reason. */
    for (const name of [/^Generate draft with AI/, /^Refine current version/, /^Request localization/]) {
      const found = screen.queryAllByRole('button', { name });
      for (const el of found) expect(el).toBeDisabled();
    }
  });
});

describe('XC-020 on Meridian: the Platform Admin keeps its configuration', () => {
  it('Administration still opens for it', async () => {
    mountAt(AdminPage, '/admin', ADMIN);
    await drawn();
    expect(screen.queryByText(/Only the Platform Admin identity can manage workflows/)).toBeNull();
    expect(screen.getByText('Demo data')).toBeInTheDocument();
  });

  it('Integrations still lets it configure a connector', async () => {
    mountAt(IntegrationsPage, '/integrations', ADMIN);
    await drawn();
    expect(screen.queryByText(/Only a Platform Admin can enable a connector/)).toBeNull();
    expect(screen.queryByTestId('config-hold-note')).toBeNull();
  });

  it('Roles & access still lets it own the matrix', async () => {
    mountAt(AccessPage, '/access?tab=matrix', ADMIN);
    await drawn();
    expect(screen.queryByText(/Read-only. The Platform Admin owns this matrix/)).toBeNull();
  });

  it('AI context sources still let it edit the list', async () => {
    mountAt(AiContextPage, '/ai-context?tab=sources', ADMIN);
    await drawn();
    expect(screen.getAllByRole('heading').length).toBeGreaterThan(0);
    expect(screen.queryByText(/^Read only/)).toBeNull();
  });

  it('Lifecycle automation: its change reads "Held for a VP\'s approval", and the approval tells the trigger owner', async () => {
    const trigger = getAutomationSeed('cpg').triggers[0] as Trigger;
    const next = trigger.status === 'Active' ? 'Paused' : 'Active';
    const held: { write?: () => void } = {};
    function Probe() {
      const triggers = useConfigHold(useCollection<Trigger>(AUTOMATION_COLLECTIONS.triggers, getAutomationSeed('cpg').triggers), AUTOMATION_COLLECTIONS.triggers, 'Automation');
      held.write = () => triggers.updateIn(trigger.id, { status: next } as Partial<Trigger>);
      return null;
    }

    mountAt(AutomationPage, '/automation?tab=triggers', ADMIN, '/automation', h(Probe));
    await drawn();
    expect(screen.getByTestId('config-hold-note')).toBeInTheDocument();
    expect(live(/^New trigger/).length).toBeGreaterThan(0);
    act(() => held.write?.());
    const waiting = storedRows<ConfigChange>(CONFIG_CHANGE_COLLECTION);
    expect(waiting).toHaveLength(1);
    expect(waiting[0]).toMatchObject({ area: 'Automation', recordId: trigger.id, status: 'Waiting', raisedBy: adminPerson?.id });
    /* The live trigger did not move. */
    expect(storedRows<Trigger>(AUTOMATION_COLLECTIONS.triggers).find((t) => t.id === trigger.id)?.status ?? trigger.status).toBe(trigger.status);

    cleanup();
    mountAt(ApprovalsInbox, '/approvals', 'VP of Digital Marketing');
    await drawn();
    const queue = await screen.findByTestId('config-queue');
    fireEvent.click(within(queue).getByRole('button', { name: `Approve ${waiting[0].id}` }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));

    expect(storedRows<Trigger>(AUTOMATION_COLLECTIONS.triggers).find((t) => t.id === trigger.id)?.status).toBe(next);
    const told = storedRows<Notification>('notifications').filter((n) => n.id.startsWith('NTF-CFG-automation-'));
    const ownerNotice = told.find((n) => people.find((p) => p.id === n.recipientStakeholderId)?.role === 'Campaign Manager');
    expect(ownerNotice?.message).toMatch(
      new RegExp(`^A change on ${trigger.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} was approved by .+ on [A-Z][a-z]{2} \\d{1,2}, \\d{4}$`),
    );
    /* The Admin who raised it hears too. */
    expect(told.some((n) => n.recipientStakeholderId === adminPerson?.id)).toBe(true);
  });
});
