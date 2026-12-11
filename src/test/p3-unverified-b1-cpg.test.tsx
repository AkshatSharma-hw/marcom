/**
 * Unverified checks U-39 to U-51 (Coverage appendix, Table C) on Meridian. Each block
 * performs the row's "How to check" as the persona it names, mounted page by page.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import { assetFromDraft, emptyAssetDraft, type DamAsset } from '@/data/enterprise/dam';
import { SEEDED_MISSING_RULE_ID, getGuardrailsSeed } from '@/data/enterprise/guardrails';
import { getSocialSeed } from '@/data/enterprise/social';
import { getPackDB } from '@/data/seed';
import type { AppRole, Campaign, Notification } from '@/data/types';
import { agencyScopeForRole } from '@/lib/agencyScope';
import { activeDemoPackId } from '@/lib/demoPack';
import { noticeRoute } from '@/lib/notify';
import AgenciesPage from '@/pages/AgenciesPage';
import CommunicationDetail from '@/pages/CommunicationDetail';
import CommunicationsPage from '@/pages/CommunicationsPage';
import ArchitecturePage from '@/pages/ArchitecturePage';
import ConnectorsPage from '@/pages/ConnectorsPage';
import ContentList from '@/pages/ContentList';
import DamPage from '@/pages/DamPage';
import ExecutionPage from '@/pages/ExecutionPage';
import GovernancePage from '@/pages/GovernancePage';
import GuardrailsPage from '@/pages/GuardrailsPage';
import JourneysChannels from '@/pages/JourneysChannels';
import SocialPage from '@/pages/SocialPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const person = (id: string) => {
  const found = people.find((p) => p.id === id);
  if (!found) throw new Error(`No ${id} in ${PACK}`);
  return found;
};

const CMO = 'STK-001';
const CONTENT_LEAD = 'STK-002';
const HEAD_OF_BRAND = 'STK-006';
const CAMPAIGN_MANAGER = 'STK-007';
const PR_MANAGER = 'STK-008';
const TRADE_SPECIALIST = 'STK-O11';
const DISTRIBUTOR_LEAD = 'STK-O12';
const DESIGNER = 'STK-O19';
const SILK_HAIR = 'BRD-005';
const INDIA = db.regions.find((r) => r.code === 'IN')?.id as string;

/** Signs in as one person, with a top-bar scope, and mounts the page with a toaster. */
const mountAs = (Page: Parameters<typeof mountPage>[0], path: string, userId: string, scope: Record<string, string> = {}) => {
  localStorage.setItem('marcomm-user', userId);
  localStorage.setItem('marcomm-scope', JSON.stringify(scope));
  return mountPage(Page, path, person(userId).role as AppRole, <Toaster />);
};
const pick = (label: string, option: string, root: HTMLElement = document.body) => {
  fireEvent.keyDown(within(root).getByRole('combobox', { name: label }), { key: 'ArrowDown' });
  fireEvent.click(screen.getByRole('option', { name: option }));
};
const bellOf = (id: string) => storedRows<Notification>('notifications').filter((n) => n.recipientStakeholderId === id);

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('runs on Meridian', () => expect(activeDemoPackId()).toBe(PACK));

/* ------------------------------------------------------------------ */
/* U-39 and U-40: AST-021, approved in Asset operations                */
/* ------------------------------------------------------------------ */

const register = getChannelCreativeSeed(PACK).assets as DamAsset[];
/** AST-021 as gap_4 Thread 4 left it: the Graphic Designer's Silk Hair key visual, approved, India, paid and organic social. */
const ast21: DamAsset = {
  ...assetFromDraft(
    {
      ...emptyAssetDraft(SILK_HAIR),
      name: 'g4-silk-one-wash-key-visual.jpg',
      markets: [INDIA],
      channelKinds: ['social'],
      noClaim: true,
      usageRights: 'Worldwide, all media',
      expiryDate: '2028-03-14',
    },
    DESIGNER,
    '2026-10-31T09:00:00.000Z',
  ),
  id: 'AST-021',
  status: 'Approved',
};

describe('U-39: the channel picker lists AST-021 once its channel and market are set', () => {
  it('as Content Lead, Silk Hair · Paid and organic social, India in the top bar: AST-021 is offered', () => {
    storeRows(CREATIVE_COLLECTIONS.assets, [ast21, ...register]);
    mountAs(DamPage, '/dam?tab=picker', CONTENT_LEAD, { regionId: INDIA });
    const offered = () => screen.queryAllByTestId('dam-picker-item').map((el) => el.getAttribute('data-row-id'));

    /* The default view is the first brand of the person's list; AST-021 is Silk Hair. */
    const brand = screen.getByRole('combobox', { name: 'Brand' });
    if (!brand.textContent?.includes('Silk Hair')) {
      expect(offered()).not.toContain('AST-021');
      pick('Brand', 'Silk Hair');
    }
    pick('Channel', 'Paid and organic social');
    expect(offered()).toContain('AST-021');
    expect(screen.getByText('g4-silk-one-wash-key-visual.jpg')).toBeInTheDocument();

    /* A channel the asset is not cleared for leaves it out. */
    const other = within(document.body).getByRole('combobox', { name: 'Channel' });
    fireEvent.keyDown(other, { key: 'ArrowDown' });
    const options = screen.getAllByRole('option').map((o) => o.textContent ?? '');
    const notSocial = options.find((o) => o !== 'Any channel' && o !== 'Paid and organic social');
    if (notSocial) {
      fireEvent.click(screen.getByRole('option', { name: notSocial }));
      expect(offered()).not.toContain('AST-021');
    }
  });
});

describe('U-40: Content studio has no asset field; approved assets attach where they are placed', () => {
  it('as Content Lead, Content studio has no "New content" and no asset control; the list and a record offer no AST-021', () => {
    storeRows(CREATIVE_COLLECTIONS.assets, [ast21, ...register]);
    mountAs(ContentList, '/content', CONTENT_LEAD);
    expect(screen.getByRole('heading', { name: 'Content studio' })).toBeInTheDocument();
    /* Content items are created from briefs and campaigns, not from this list. */
    expect(screen.queryByRole('button', { name: /New content/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /attach|asset/i })).toBeNull();
    expect(document.body.textContent).not.toContain('g4-silk-one-wash-key-visual.jpg');
  });
});

/* ------------------------------------------------------------------ */
/* U-41: close-out notice to the owner                                 */
/* ------------------------------------------------------------------ */

describe('U-41: the owner is told when Hearth Tea Club Pack Value — US is closed', () => {
  const pages = () => (
    <Routes>
      <Route path="/execution" element={<ExecutionPage />} />
    </Routes>
  );
  const row = (id: string) =>
    screen.getAllByTestId('execution-closeout-row').find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
  /* gap_4 found the PR Manager owning CMP-003; CAMP-007 has since given it to the Campaign Manager. */
  const withPrOwner = () =>
    storeRows('campaigns', db.campaigns.map((c) => (c.id === 'CMP-003' ? { ...c, ownerStakeholderId: PR_MANAGER } : c)));

  it('as Head of Brand there is no Close on CMP-003: it waits on the owner (EXEC-013)', () => {
    withPrOwner();
    mountAs(pages, '/execution?tab=closeout', HEAD_OF_BRAND);
    const hearth = row('CMP-003');
    expect(within(hearth).queryByRole('button', { name: /^Close / })).toBeNull();
    expect(within(hearth).getByTestId('close-waiting')).toHaveTextContent('Waiting on the campaign owner (PR Manager, United States)');
    expect(bellOf(PR_MANAGER).filter((n) => n.subjectId === 'CMP-003')).toEqual([]);
  });

  it('when the CMO closes it early, the PR Manager (owner) and the Campaign Manager get the line', () => {
    withPrOwner();
    mountAs(pages, '/execution?tab=closeout', CMO);
    fireEvent.click(within(row('CMP-003')).getByRole('button', { name: 'Close Hearth Tea Club Pack Value — US' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('Owner: PR Manager, United States.');
    fireEvent.change(within(dialog).getByLabelText(/^Why close before/), { target: { value: 'Club pack stock ends in November.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close campaign' }));
    expect(storedRows<Campaign>('campaigns').find((c) => c.id === 'CMP-003')?.status).toBe('Completed');
    const line = 'Hearth Tea Club Pack Value — US was closed early by Chief Marketing Officer, Meridian on Oct 31, 2026: Club pack stock ends in November.';
    expect(bellOf(PR_MANAGER).map((n) => n.message)).toContain(line);
    expect(bellOf(CAMPAIGN_MANAGER).map((n) => n.message)).toContain(line);
    expect(bellOf(CMO).filter((n) => n.subjectId === 'CMP-003')).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* U-42 and U-43: Channel connectors                                   */
/* ------------------------------------------------------------------ */

describe('U-42: Retail media feed as Trade Marketing Specialist, India', () => {
  it('Report R59: the seeded weekly-export feed is Costwise Club (United States), so the India specialist has no export card', () => {
    mountAs(ConnectorsPage, '/connectors?tab=retail', TRADE_SPECIALIST);
    expect(screen.queryByRole('textbox', { name: 'Weekly export CSV' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Use sample file' })).toBeNull();
    expect(screen.queryByText('Costwise Club')).toBeNull();
  });

  it('"Use sample file" fills the export, "Check export" stages it, Import saves it with a toast (as the CMO, who uploads to every channel in every market)', async () => {
    mountAs(ConnectorsPage, '/connectors?tab=retail', CMO);
    const csv = screen.getByRole('textbox', { name: 'Weekly export CSV' }) as HTMLTextAreaElement;
    const checkExport = screen.getByRole('button', { name: 'Check export' });
    /* Disabled until there is something to check: the click that "timed out". */
    expect(checkExport).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Use sample file' }));
    /* No dialog and no toast: the sample lands in the text box. */
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(csv.value).toMatch(/campaign_code/);
    expect(checkExport).toBeEnabled();
    fireEvent.click(checkExport);
    const importButton = await screen.findByRole('button', { name: /^Import \d+ rows?$/ });
    const staged = Number(/\d+/.exec(importButton.textContent ?? '')?.[0]);
    fireEvent.click(importButton);
    expect(await screen.findByText(/rows? imported/)).toBeInTheDocument();
    /* The import lands in the store; the seed rows are not there until something writes. */
    await waitFor(() => expect(storedRows<{ id: string }>('connectors.retailRows').length).toBeGreaterThanOrEqual(staged));
  });

  it('"Pull latest week" on a connected portal row, and "Retry" on a failed one, answer with a toast and re-read the row', async () => {
    mountAs(ConnectorsPage, '/connectors?tab=retail', TRADE_SPECIALIST);
    const pulls = screen.queryAllByRole('button', { name: /^(Pull|Retry) / });
    expect(pulls.length).toBeGreaterThan(0);
    for (const button of pulls) fireEvent.click(button);
    expect(await screen.findAllByText(/for the week of|is up to date/)).not.toHaveLength(0);
    /* A retried portal reads Connected afterwards, and so offers "Pull latest week". */
    await waitFor(() => expect(screen.queryAllByRole('button', { name: /^Retry / })).toHaveLength(0));
    expect(screen.queryAllByRole('button', { name: /^Pull / }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('U-43: "Edit" on CSU-003 as Distributor Account Lead', () => {
  it('as Distributor Account Lead the setup tab lists its distributor feeds, and no media connector (CONN-004)', () => {
    mountAs(ConnectorsPage, '/connectors?tab=setup', DISTRIBUTOR_LEAD);
    expect(screen.getByTestId('distributor-feeds')).toHaveTextContent('Distributor feeds: Shree Ganesh Distributors');
    expect(screen.queryByRole('button', { name: /^Open connector / })).toBeNull();
    expect(screen.queryByText('CSU-003')).toBeNull();
  });

  it('for a retail media owner the "Edit" text is the button "Open connector CSU-003": it opens the connector and Save keeps it', async () => {
    mountAs(ConnectorsPage, '/connectors?tab=setup', TRADE_SPECIALIST);
    const edit = screen.getByRole('button', { name: 'Open connector CSU-003' });
    expect(edit).toHaveTextContent('Edit');
    fireEvent.click(edit);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading')).toHaveTextContent(/connector$/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Connector saved')).toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/* U-44: PR Manager and lifecycle email pushes (product decision)      */
/* ------------------------------------------------------------------ */

describe('U-44: the PR Manager pushes to Press relations only (JRN-001 assumption kept)', () => {
  it('as PR Manager, United States: no "Push as draft to Lifecycle email"', () => {
    /* A press release draft, so the one push the PR Manager keeps has a row to appear on. */
    const press = db.channelExecutions.find((e) => e.channelId === db.channels.find((c) => c.name === 'Press relations')?.id);
    if (press) storeRows('channelExecutions', [...db.channelExecutions, { ...press, id: 'CHX-901', status: 'draft' }]);
    mountAs(JourneysChannels, '/journeys', PR_MANAGER);
    const pushes = screen.queryAllByRole('button', { name: /^Push as draft to / }).map((b) => b.textContent?.trim());
    expect(pushes).not.toContain('Push as draft to Lifecycle email');
    expect(new Set(pushes)).toEqual(new Set(['Push as draft to Press relations']));
  });
});

/* ------------------------------------------------------------------ */
/* U-45 and U-46: Communications, Journeys, Agencies                    */
/* ------------------------------------------------------------------ */

const CORP_COMMS = 'STK-004';
const commsPages = () => (
  <Routes>
    <Route path="/communications" element={<CommunicationsPage />} />
    <Route path="/communications/:id" element={<CommunicationDetail />} />
  </Routes>
);
type StoredComm = { id: string; subject: string; status: string; ownerStakeholderId: string; body?: string };
type StoredApproval = { id: string; subjectId: string; approverStakeholderId: string; status: string };

/** Create, edit and submit one communication as `userId`; returns its id. */
async function createEditSubmit(userId: string, subject: string): Promise<string> {
  mountAs(commsPages, '/communications', userId);
  fireEvent.click(screen.getAllByRole('button', { name: /New communication/ })[0]);
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Subject'), { target: { value: subject } });
  fireEvent.keyDown(within(dialog).getByRole('combobox', { name: 'Audience' }), { key: 'ArrowDown' });
  fireEvent.click(screen.getAllByRole('option')[0]);
  fireEvent.click(within(dialog).getByRole('button', { name: /Create draft/ }));
  expect(await screen.findByText(`Created draft '${subject}'`)).toBeInTheDocument();
  const created = storedRows<StoredComm>('communications').find((c) => c.subject === subject);
  expect(created).toMatchObject({ status: 'Drafting', ownerStakeholderId: userId });
  cleanup();

  const id = created!.id;
  mountAs(commsPages, `/communications/${id}`, userId);
  fireEvent.click(screen.getByRole('button', { name: /Edit draft/ }));
  const edit = await screen.findByRole('dialog');
  fireEvent.change(within(edit).getByLabelText('Subject'), { target: { value: `${subject} (edited)` } });
  fireEvent.change(within(edit).getByLabelText('Message body'), { target: { value: 'Holding line for the retailer briefing.' } });
  fireEvent.click(within(edit).getByRole('button', { name: /Save changes/ }));
  expect(await screen.findByText(`Updated draft '${subject} (edited)'`)).toBeInTheDocument();
  expect(storedRows<StoredComm>('communications').find((c) => c.id === id)).toMatchObject({
    subject: `${subject} (edited)`, body: 'Holding line for the retailer briefing.',
  });

  fireEvent.click(screen.getByRole('button', { name: /Submit for review/ }));
  const confirm = await screen.findByTestId('decision-confirm');
  fireEvent.click(within(confirm).getByRole('button', { name: /Submit for review/ }));
  expect(await screen.findByText(`${id} submitted for review`)).toBeInTheDocument();
  expect(storedRows<StoredComm>('communications').find((c) => c.id === id)?.status).toBe('In Review');
  /* Once in review it cannot be edited until the reviewer answers. */
  await waitFor(() => expect(screen.queryByRole('button', { name: /Edit draft/ })).toBeNull());
  return id;
}

describe('U-45: Campaign Manager on Communications, Journeys & channels and Agencies', () => {
  it('Communications: create, edit and submit; the Corporate Communications Lead gets the review and the bell line', async () => {
    const id = await createEditSubmit(CAMPAIGN_MANAGER, 'Sparkle Dish refill retailer note');
    const review = storedRows<StoredApproval>('approvals').find((a) => a.subjectId === id);
    expect(review).toMatchObject({ approverStakeholderId: CORP_COMMS });
    expect(bellOf(CORP_COMMS).filter((n) => n.message.includes(id))).toHaveLength(1);
    expect(bellOf(CAMPAIGN_MANAGER).filter((n) => n.message.includes(id))).toEqual([]);
  });

  it('Journeys & channels: "Push as draft to Lifecycle email" queues the send with a toast', async () => {
    const email = db.channels.find((c) => c.name === 'Lifecycle email')?.id;
    expect(db.channelExecutions.some((e) => e.channelId === email && e.status === 'draft')).toBe(true);
    mountAs(JourneysChannels, '/journeys', CAMPAIGN_MANAGER);
    /* Rows already queued keep a disabled button; the draft row's is live. */
    const push = screen.getAllByRole('button', { name: 'Push as draft to Lifecycle email' }).find((b) => !(b as HTMLButtonElement).disabled);
    expect(push).toBeDefined();
    fireEvent.click(push!);
    expect(await screen.findByText('Lifecycle email — draft created, awaiting launch in the channel tool')).toBeInTheDocument();
    expect(storedRows<{ status: string }>('channelExecutions').filter((e) => e.status === 'queued').length).toBeGreaterThan(
      db.channelExecutions.filter((e) => e.status === 'queued').length,
    );
  });

  it('Agencies: Edit on the roster opens the record, and Save record keeps the change with a toast', async () => {
    mountAs(AgenciesPage, '/agencies?tab=roster', CAMPAIGN_MANAGER);
    /* The page shows a short loading state first. */
    const [edit] = await screen.findAllByRole('button', { name: /^Edit / }, { timeout: 3000 });
    const name = edit.getAttribute('aria-label')!.slice('Edit '.length);
    fireEvent.click(edit);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Renewal date'), { target: { value: '2027-06-30' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save record' }));
    expect(await screen.findByText(`${name} saved.`)).toBeInTheDocument();
    const saved = storedRows<{ name: string; renewalDate: string; ownerStakeholderId: string }>('agencies.records').find((r) => r.name === name);
    expect(saved?.renewalDate).toBe('2027-06-30');
    /* The agency manager edits its own record: nobody else waits on it, so no bell line. */
    expect(saved?.ownerStakeholderId).toBe(CAMPAIGN_MANAGER);
    expect(storedRows<Notification>('notifications').filter((n) => n.message.includes(name))).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* U-47 to U-49: Guardrails and Governance as Legal and the VP of Brand */
/* ------------------------------------------------------------------ */

const CLAIMS_COUNSEL = 'STK-003';
const VP_BRAND = 'STK-O02';
type StoredClaim = { id: string; status: string; expiresOn: string; markets: string[] };
const openTab = (name: string | RegExp) => {
  const tab = screen.getByRole('tab', { name });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
};

describe('U-47: Claims Counsel on the claim library', () => {
  const CREATIVE_LEAD = 'STK-O17';
  type StoredRequest = { id: string; kind: string; changesClaimId?: string; status: string; expiresOn: string; markets: string[] };
  const requestFor = (claimId: string, kind: string) =>
    storedRows<StoredRequest>('guardrails.claimRequests').find((r) => r.changesClaimId === claimId && r.kind === kind);

  it('Renew CLM-008 (expired) and CLM-009 (withdrawn): Report R47 asks a date after today and a reason, then raises a Renewal request the Creative Lead signs next', async () => {
    mountAs(GuardrailsPage, '/guardrails?tab=claims', CLAIMS_COUNSEL);
    for (const id of ['CLM-008', 'CLM-009']) {
      fireEvent.click(await screen.findByRole('button', { name: `Renew ${id}` }));
      const dialog = await screen.findByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Send for signature' }));
      expect(within(dialog).getAllByText('Choose an expiry date after today.').length).toBeGreaterThan(0);
      fireEvent.change(within(dialog).getByLabelText('New expiry date'), { target: { value: '2027-10-31' } });
      /* A date alone is not enough: the renewal carries the reason and new evidence. */
      fireEvent.click(within(dialog).getByRole('button', { name: 'Send for signature' }));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(requestFor(id, 'Renewal')).toBeUndefined();
      fireEvent.change(within(dialog).getByLabelText('Reason and new evidence (required)'), { target: { value: 'Fresh 2026 panel study supports the claim again' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Send for signature' }));
      expect(await screen.findByText(/^CRQ-\d+ sent for signature$/)).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      const request = requestFor(id, 'Renewal');
      expect(request).toMatchObject({ status: 'In review', expiresOn: '2027-10-31' });
      /* The library claim is untouched until the signers have signed: Counsel never renews alone. */
      expect(storedRows<StoredClaim>('guardrails.claims').find((c) => c.id === id)?.status).not.toBe('Approved');
      expect(bellOf(CREATIVE_LEAD).some((n) => n.subjectId === request?.id)).toBe(true);
      expect(bellOf(CLAIMS_COUNSEL).some((n) => n.subjectId === request?.id)).toBe(false);
    }
  });

  it('Applicability needs a market, then Report R15 raises a change for the signers; "New claim" is not Legal\'s: claims are proposed by the brand\'s Brand Manager', async () => {
    mountAs(GuardrailsPage, '/guardrails?tab=claims', CLAIMS_COUNSEL);
    const [applicability] = await screen.findAllByRole('button', { name: /^Set applicability of / });
    const id = applicability.getAttribute('aria-label')!.replace('Set applicability of ', '');
    fireEvent.click(applicability);
    const dialog = await screen.findByRole('dialog');
    for (const box of within(dialog).getAllByRole('checkbox')) if (box.getAttribute('aria-checked') === 'true' || (box as HTMLInputElement).checked) fireEvent.click(box);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send for signature' }));
    expect(within(dialog).getAllByText('Choose at least one market where the claim is valid.').length).toBeGreaterThan(0);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'India' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send for signature' }));
    expect(await screen.findByText(/^CRQ-\d+ sent to /)).toBeInTheDocument();
    const request = requestFor(id, 'Applicability');
    expect(request).toMatchObject({ status: 'In review', markets: [INDIA] });
    /* The library claim keeps its markets until every signer has signed. */
    expect(storedRows<StoredClaim>('guardrails.claims').find((c) => c.id === id)?.markets).not.toEqual([INDIA]);
    expect(bellOf(CREATIVE_LEAD).some((n) => n.subjectId === request?.id)).toBe(true);
    expect(screen.queryByRole('button', { name: /Propose claim|New claim/ })).toBeNull();
  });
});

describe('U-48: Claims Counsel on Governance & crisis and the brand health tracker', () => {
  it('Exceptions: Legal reads the waivers and raises none (waivers come from the campaign owner and are decided in Approvals)', () => {
    mountAs(GovernancePage, '/governance', CLAIMS_COUNSEL);
    openTab('Exceptions');
    expect(screen.getByTestId('waiver-owner-line')).toHaveTextContent('Waiver requests are raised by the campaign owner.');
    expect(screen.queryByRole('button', { name: /Request waiver/ })).toBeNull();
    expect(screen.getByText(/Only the Legal\/Compliance Reviewer may waive one/)).toBeInTheDocument();
  });

  it('Brand health tracker: Legal can show each study and edits none', async () => {
    mountAs(GuardrailsPage, '/guardrails?tab=tracker', CLAIMS_COUNSEL);
    const shows = await screen.findAllByRole('button', { name: /^Show / });
    expect(shows.length).toBeGreaterThan(0);
    fireEvent.click(shows[0]);
    expect(screen.queryByRole('button', { name: /^Edit |^Delete |Set up study/ })).toBeNull();
  });
});

describe('U-49: AST-003 and GRD-404 (seed intent)', () => {
  it('as VP of Brand: no asset cites GRD-404 on Meridian; AST-003 cites GRD-001 (GRD-010); GRD-404 stays the other packs\' showcase', () => {
    const cited = getGuardrailsSeed(PACK).assetClaims.find((a) => a.id === 'AST-003');
    expect(cited?.citedRuleIds).toContain('GRD-001');
    expect(SEEDED_MISSING_RULE_ID).toBe('GRD-404');
    mountAs(GuardrailsPage, '/guardrails?tab=rules', VP_BRAND);
    expect(document.body.textContent).not.toContain('GRD-404');
    cleanup();
    mountAs(GuardrailsPage, '/guardrails?tab=assets', VP_BRAND);
    expect(document.body.textContent).not.toContain('GRD-404');
  });
});

describe('U-46: Corporate Communications Lead creates, edits and submits a communication', () => {
  it('the review goes to the CMO (nobody reviews their own), whose bell has the line', async () => {
    const id = await createEditSubmit(CORP_COMMS, 'Meridian results day holding statement');
    const review = storedRows<StoredApproval>('approvals').find((a) => a.subjectId === id);
    expect(review).toMatchObject({ approverStakeholderId: CMO });
    expect(bellOf(CMO).filter((n) => n.message.includes(id))).toHaveLength(1);
    expect(bellOf(CORP_COMMS).filter((n) => n.message.includes(id))).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* U-50 and U-51: business-unit Brand Managers and the Agency User     */
/* ------------------------------------------------------------------ */

const BM_BPC = 'STK-G08';
const BM_HOME = 'STK-G09';
const AGENCY_USER = 'STK-010';
const brandNameOf = (id: string) => db.brands.find((b) => b.id === id)?.name ?? id;
type StoredNaming = { id: string; proposedName: string; brandId: string; requestedByStakeholderId: string; approvedOn?: string };

describe('U-50: New naming request as each business-unit Brand Manager', () => {
  it.each([BM_BPC, BM_HOME])('%s: the brand list is the person\'s own, the request is theirs, and Legal is told', async (userId) => {
    const me = person(userId);
    mountAs(ArchitecturePage, '/architecture?tab=naming', userId);
    fireEvent.click(screen.getAllByRole('button', { name: /New naming request/ })[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send to legal' }));
    expect(within(dialog).queryAllByRole('alert').length + within(dialog).queryAllByText(/Enter|Choose/).length).toBeGreaterThan(0);

    fireEvent.keyDown(within(dialog).getByRole('combobox', { name: 'Brand' }), { key: 'ArrowDown' });
    const offered = screen.getAllByRole('option').map((o) => o.textContent ?? '');
    expect(new Set(offered)).toEqual(new Set(me.brandIds.map(brandNameOf)));
    fireEvent.click(screen.getAllByRole('option')[0]);
    const name = `Test name ${userId}`;
    fireEvent.change(within(dialog).getByLabelText('Proposed name'), { target: { value: name } });
    fireEvent.change(within(dialog).getByLabelText('Category'), { target: { value: 'Sub-brand' } });
    fireEvent.change(within(dialog).getByLabelText('Trademark search result'), { target: { value: 'No live marks in class 3 or 21.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send to legal' }));

    const saved = await waitFor(() => {
      const found = storedRows<StoredNaming>('brandarch.naming').find((r) => r.proposedName === name);
      if (!found) throw new Error('not saved');
      return found;
    });
    expect(await screen.findByText(`Naming request ${saved.id} sent to legal`)).toBeInTheDocument();
    expect(saved.requestedByStakeholderId).toBe(userId);
    expect(me.brandIds).toContain(saved.brandId);
    expect(bellOf(CLAIMS_COUNSEL).map((n) => n.message)).toContain(
      `Naming request ${saved.id} '${name}' (${brandNameOf(saved.brandId)}) from ${me.name} is waiting on your trademark check.`,
    );
    expect(bellOf(userId).filter((n) => n.message.includes(saved.id))).toEqual([]);
    /* The bell line opens the naming list, where Legal sets the status. */
    const [ask] = bellOf(CLAIMS_COUNSEL).filter((n) => n.message.includes(saved.id));
    expect(noticeRoute(ask, person(CLAIMS_COUNSEL).role as AppRole)).toBe('/architecture?tab=naming');
  });

  it('the CMO\'s approval of a clear name tells the requester (chain table)', async () => {
    storeRows('brandarch.naming', [
      { id: 'NMG-901', proposedName: 'Silk Hair Bond Ritual', category: 'Sub-brand', brandId: SILK_HAIR, trademarkResult: 'Clear in IN, US, BR.', status: 'Clear', requestedByStakeholderId: BM_BPC, requestedOn: '2026-10-20T09:00:00Z', reviewedByStakeholderId: CLAIMS_COUNSEL },
    ]);
    mountAs(ArchitecturePage, '/architecture?tab=naming', CMO);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve name Silk Hair Bond Ritual' }));
    expect(await screen.findByText('Silk Hair Bond Ritual approved')).toBeInTheDocument();
    expect(bellOf(BM_BPC).map((n) => n.message)).toContain(
      "Your name request 'Silk Hair Bond Ritual' was approved by Chief Marketing Officer, Meridian on Oct 31, 2026.",
    );
    const [told] = bellOf(BM_BPC).filter((n) => n.message.includes('Silk Hair Bond Ritual'));
    expect(noticeRoute(told, 'Brand Manager')).toBe('/architecture?tab=naming');
    expect(bellOf(CMO).filter((n) => n.message.includes('Silk Hair Bond Ritual'))).toEqual([]);
  });

  it.each([BM_BPC, BM_HOME])('%s on Social publishing: replies only on its own brands, and the reply is signed by them', async (userId) => {
    const me = person(userId);
    mountAs(SocialPage, '/social?tab=inbox', userId);
    const allItems = screen.queryByRole('tab', { name: 'All items' });
    if (allItems) fireEvent.mouseDown(allItems);
    const opens = screen.getAllByRole('button', { name: /^Open / });
    expect(opens.length).toBeGreaterThan(0);
    let replied = false;
    for (const open of opens) {
      fireEvent.click(open);
      const dialog = screen.getByRole('dialog');
      const brand = db.brands.find((b) => within(dialog).queryAllByText(new RegExp(b.name)).length > 0)?.id;
      const send = within(dialog).queryByRole('button', { name: 'Send reply' });
      if (brand && !me.brandIds.includes(brand)) expect(send, `${userId} on ${brand}`).toBeNull();
      if (send && !replied) {
        fireEvent.change(within(dialog).getByRole('textbox', { name: /reply/i }), { target: { value: 'Thanks, we have passed this to the team.' } });
        fireEvent.click(send);
        replied = true;
        await waitFor(() =>
          expect(storedRows<{ repliedBy?: string; replyText?: string }>('social.inbox').find((i) => i.replyText === 'Thanks, we have passed this to the team.')?.repliedBy).toBe(userId),
        );
      }
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    }
    expect(replied).toBe(true);
  });
});

describe('U-51: the Agency User on Social publishing', () => {
  /* The agency works on the campaigns it is assigned, whatever brand they carry. */
  const scope = agencyScopeForRole(db, 'Agency User');
  const assignedBrands = new Set(db.campaigns.filter((c) => scope?.campaignIds.has(c.id)).map((c) => c.brandId));
  const theirs = getSocialSeed(PACK).posts.filter((p) => scope?.campaignIds.has(p.campaignId));

  it('the List holds only posts of its assigned campaigns; a post opens with no approve, publish or send-back', () => {
    expect(scope).not.toBeNull();
    mountAs(SocialPage, '/social', AGENCY_USER);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'List' }));
    const visible = screen.queryAllByTestId('social-posts-row').map((r) => r.getAttribute('data-row-id'));
    expect(new Set(visible)).toEqual(new Set(theirs.map((p) => p.id)));
    expect(visible.length).toBeGreaterThan(0);
    const row = screen.getAllByTestId('social-posts-row')[0];
    fireEvent.click(within(row).getByRole('button'));
    const panel = screen.getByRole('dialog');
    expect(within(panel).queryByRole('button', { name: /Approve post|Publish|Request changes|Unschedule/ })).toBeNull();
  });

  it("the Composer offers only accounts of those campaigns' brands, and schedules nothing itself", () => {
    mountAs(SocialPage, '/social?tab=composer', AGENCY_USER);
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Account' }), { key: 'ArrowDown' });
    const offered = screen.getAllByRole('option').map((o) => o.textContent ?? '');
    const names = [...assignedBrands].map(brandNameOf);
    expect(offered.length).toBeGreaterThan(0);
    for (const label of offered) expect(names.some((b) => label.startsWith(b)), label).toBe(true);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(screen.queryByRole('button', { name: /^Schedule/ })).toBeNull();
  });
});
