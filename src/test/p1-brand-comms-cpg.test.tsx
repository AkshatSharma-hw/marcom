/**
 * P1/P2 batch on Meridian: brand architecture (ARCH-002 to ARCH-005), the Rulebook's
 * published-architecture line (RULE-001), segmentation (STP-001 to STP-003), internal comms
 * (INT-001, INT-002), agency risk tiles (AGY-001), the overdue data-subject request notice
 * (PRIV-001) and the review gate of the headless content loop (WF-008, DXP-002).
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

import ShellWatchers from '@/components/marcomm/ShellWatchers';
import { routablePeople } from '@/data/enterprise/access';
import {
  ARCHITECTURE_COLLECTIONS, architectureMap, getArchitectureSeed, ownerOptions, publishedCoverage, publishedVersion,
  type ArchitectureVersion,
} from '@/data/enterprise/architecture';
import { BRAND_COLLECTIONS, getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { getEnterpriseDB } from '@/data/enterprise';
import { reviewGateRefusal } from '@/data/enterprise/dxp';
import { getStpSeed, stpRoleNote } from '@/data/enterprise/stp';
import { getPackDB } from '@/data/seed';
import type { ChannelExecution, Communication, Notification } from '@/data/types';
import AgenciesPage from '@/pages/AgenciesPage';
import ArchitecturePage from '@/pages/ArchitecturePage';
import InternalCommsPage from '@/pages/InternalCommsPage';
import RulebookPage from '@/pages/RulebookPage';
import StpPage from '@/pages/StpPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

const PACK = 'cpg';
const db = getPackDB(PACK);
const market = getBrandMarketSeed(PACK);
const arch = getArchitectureSeed(PACK);
const brand = (name: string) => db.brands.find((b) => b.name === name)!;
const SILK = brand('Silk Hair');
const segmentName = (id: string) => market.targetSegments.find((s) => s.id === id)?.name;
const personaName = (id: string) => db.customerPersonas.find((p) => p.id === id)?.name;

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ARCH-002: a house of product brands endorsed by Meridian Consumer Group', () => {
  it('maps the corporate endorser over five product brands, with no orphan', () => {
    const view = architectureMap({
      brands: db.brands, cards: market.brandCards, roles: arch.roles, edb: getEnterpriseDB(PACK), corporateName: db.org.name,
    });
    expect(view.corporate).toMatchObject({ name: 'Meridian Consumer Group', endorses: 5 });
    expect(view.nodes.map((n) => n.roleLabel)).toEqual(Array(5).fill('Product brand'));
    expect(view.nodes.filter((n) => n.orphan)).toEqual([]);
    expect(view.links.every((l) => l.from === view.corporate?.id && l.kind === 'endorsement')).toBe(true);
    const published = publishedVersion(arch.versions) as ArchitectureVersion;
    expect(published.portfolios.map((p) => `${p.name} ${p.businessModel} ${p.model}`)).toEqual([
      'Home Care B2C Hybrid', 'Beauty & Personal Care B2C Hybrid', 'Foods & Refreshment B2C Hybrid',
    ]);
  });

  it('on the page: the corporate box, "Meridian Consumer Group endorses Silk Hair", and no Orphan brands section', () => {
    mountPage(ArchitecturePage, '/architecture', 'VP of Brand');
    expect(screen.getByTestId('arch-corporate')).toHaveTextContent('Meridian Consumer Group');
    expect(screen.getByTestId('arch-corporate')).toHaveTextContent('Endorses 5 brands');
    expect(screen.getAllByTestId('arch-node')).toHaveLength(5);
    expect(screen.queryByLabelText('Orphan brands')).not.toBeInTheDocument();
    expect(within(screen.getByLabelText('Links on the map')).getByText('Meridian Consumer Group endorses Silk Hair')).toBeInTheDocument();
  });
});

describe('ARCH-003: each card carries its own segment and personas', () => {
  it('no two cards share a segment, and no template job', () => {
    const cards = market.brandCards;
    expect(new Set(cards.map((c) => c.targetSegmentId)).size).toBe(5);
    expect(cards.every((c) => !c.job.startsWith('Earn everyday preference'))).toBe(true);
    const of = (name: string) => cards.find((c) => c.brandId === brand(name).id)!;
    expect(segmentName(of('Silk Hair').targetSegmentId)).toMatch(/^Salon-quality hair shoppers/);
    expect(segmentName(of('Brightwash').targetSegmentId)).toMatch(/^Value-seeking laundry shoppers/);
    expect(segmentName(of('Glow Pure').targetSegmentId)).toMatch(/^Daily skincare routine builders, India and Brazil/);
    const personas = (name: string) => arch.roles.find((r) => r.brandId === brand(name).id)!.personaIds.map(personaName);
    expect(personas('Sparkle Dish')).toEqual(['Time-pressed household cook', 'Refill subscriber']);
    expect(personas('Glow Pure')).toEqual(['Premium skincare enthusiast', 'Daily skincare routine builder']);
    expect(personas('Hearth Tea')).toEqual(['Ingredient-conscious shopper', 'Household purchaser']);
    expect(personas('Brightwash')).toEqual(['Value-seeking laundry shopper']);
    expect(personas('Silk Hair')).toEqual(['Salon-quality hair shopper']);
  });
});

describe('ARCH-004: the owner list is brand management for the brand', () => {
  it('Silk Hair offers two names, and its owner is its Brand Manager', () => {
    const silkCard = market.brandCards.find((c) => c.brandId === SILK.id)!;
    expect(ownerOptions(routablePeople(PACK), SILK.id).map((s) => s.name)).toEqual([
      'Brand Manager, Beauty & Personal Care', 'Head of Brand, Meridian',
    ]);
    expect(routablePeople(PACK).find((p) => p.id === silkCard.ownerStakeholderId)?.name).toBe('Brand Manager, Beauty & Personal Care');
  });

  it('a card with no owner opens with nothing preselected', () => {
    storeRows(BRAND_COLLECTIONS.brandCards, market.brandCards.map((c) => (c.brandId === SILK.id ? { ...c, ownerStakeholderId: '', status: 'Draft' } : c)));
    mountPage(ArchitecturePage, `/architecture?brand=${SILK.id}`, 'VP of Brand');
    const owner = screen.getByRole('combobox', { name: 'Owner' });
    expect(owner).toHaveTextContent('Choose an owner');
    fireEvent.keyDown(owner, { key: 'ArrowDown' });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Brand Manager, Beauty & Personal Care', 'Head of Brand, Meridian',
    ]);
  });
});

describe('ARCH-005: the roles button says what the role can do', () => {
  it('reads "View role for" for the VP of Retail and "Edit role for" for the VP of Brand', () => {
    mountPage(ArchitecturePage, '/architecture?tab=roles', 'VP of Retail');
    expect(screen.getByRole('button', { name: 'View role for Silk Hair' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Edit role for/ })).not.toBeInTheDocument();
    cleanup();
    mountPage(ArchitecturePage, '/architecture?tab=roles', 'VP of Brand');
    expect(screen.getByRole('button', { name: 'Edit role for Silk Hair' })).toBeInTheDocument();
  });
});

describe('RULE-001: the published line counts the map, and shows a summary only when it is in the version', () => {
  it('reads "covering 5 brands (1 without a role: Silk Hair)" for the seeded version 2', () => {
    const v2 = publishedVersion(arch.versions) as ArchitectureVersion;
    expect(v2.version).toBe(2);
    expect(publishedCoverage(v2, db.brands)).toEqual({
      coverage: 'covering 5 brands (1 without a role: Silk Hair)',
      summary: 'Home Care moved to an endorsed brand model.',
    });
    /* A version 3 published without Silk Hair would not repeat "Bring Silk Hair…". */
    const v3 = arch.versions.find((v) => v.id === 'ARV-003')!;
    expect(v3.summary).toBe('Bring Silk Hair into the architecture.');
    expect(publishedCoverage({ ...v3, roles: v2.roles }, db.brands).summary).toBeUndefined();
    expect(publishedCoverage({ ...v3, roles: arch.roles }, db.brands)).toEqual({
      coverage: 'covering 5 brands', summary: 'Bring Silk Hair into the architecture.',
    });
  });

  it('on the Rulebook', () => {
    mountPage(RulebookPage, '/rulebook', 'VP of Brand');
    const card = screen.getByTestId('published-architecture');
    expect(card).toHaveTextContent('covering 5 brands (1 without a role: Silk Hair).');
    expect(card).toHaveTextContent('Home Care moved to an endorsed brand model.');
    expect(card).not.toHaveTextContent('Bring');
  });
});

describe('STP-001 to STP-003', () => {
  it('STP-001: consumer types only, household cooks is Lifestyle and computed from its persona', () => {
    const details = getStpSeed(PACK).segmentDetails;
    expect(details.some((d) => d.basis === 'Firmographic')).toBe(false);
    const cooks = market.targetSegments.find((s) => s.name.startsWith('Time-pressed household cooks'))!;
    expect(details.find((d) => d.id === cooks.id)?.basis).toBe('Lifestyle');
    expect(cooks.rule).toBe("persona IN ('Time-pressed household cook')");
    expect(market.targetSegments.every((s) => s.applies === 'B2C')).toBe(true);
  });

  it('STP-001 on the page: no Firmographic and no unknown size', () => {
    mountPage(StpPage, '/stp', 'CMO');
    const list = screen.getAllByTestId('stp-segments-row');
    expect(list.length).toBeGreaterThan(0);
    for (const row of list) expect(row).not.toHaveTextContent('Firmographic');
    const cooks = list.find((r) => r.textContent?.includes('Time-pressed household cooks')) as HTMLElement;
    expect(cooks).toHaveTextContent('Lifestyle');
    expect(cooks).not.toHaveTextContent('Unknown');
  });

  it('STP-002: the role note names the Market Research Analyst', () => {
    expect(stpRoleNote(PACK)).toBe('Strategy lead is the CMO. Brand strategist is the Brand Manager. Insights analyst is the Market Research Analyst. The CMO approves targets.');
    mountPage(StpPage, '/stp', 'Market Research Analyst');
    expect(screen.getByText(stpRoleNote(PACK))).toBeInTheDocument();
  });

  it('STP-003: as the Market Research Analyst the empty positioning reads "No Silk Hair positioning yet"', () => {
    /* Report R19 (merged) seats Glow Pure beside Silk Hair on the analyst, so across both
       brands the empty state names no brand; narrowed to Silk Hair it names that brand. */
    mountPage(StpPage, '/stp?tab=positioning', 'Market Research Analyst');
    expect(screen.getByText('No positioning in this scope')).toBeInTheDocument();
    cleanup();
    localStorage.setItem('marcomm-scope', JSON.stringify({ brandId: SILK.id }));
    mountPage(StpPage, '/stp?tab=positioning', 'Market Research Analyst');
    expect(screen.getByText('No Silk Hair positioning yet')).toBeInTheDocument();
  });
});

describe('INT-001 and INT-002 on Internal comms', () => {
  const comms = () => storedRows<Communication>('communications');

  it('INT-001: "New employee message" opens New communication as internal, to Meridian employees, on the intranet', async () => {
    mountPage(InternalCommsPage, '/internal', 'Internal Comms Manager');
    fireEvent.click(screen.getByRole('button', { name: 'New employee message' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('combobox', { name: 'Type' })).toHaveTextContent('internal');
    expect(dialog.getByRole('combobox', { name: 'Audience' })).toHaveTextContent('Meridian employees');
    expect(dialog.getByRole('combobox', { name: 'Channel' })).toHaveTextContent('Employee intranet');
    fireEvent.change(dialog.getByLabelText('Subject'), { target: { value: 'Canteen menu changes' } });
    fireEvent.click(dialog.getByRole('button', { name: /Create draft/ }));
    await waitFor(() => expect(comms().some((c) => c.subject === 'Canteen menu changes')).toBe(true));
    const made = comms().find((c) => c.subject === 'Canteen menu changes')!;
    expect(made).toMatchObject({ commsType: 'internal', audienceId: 'AUD-008', status: 'Drafting' });
    const chx = storedRows<ChannelExecution>('channelExecutions').find((x) => x.communicationId === made.id);
    expect(chx).toMatchObject({ channelId: db.channels.find((c) => c.name === 'Employee intranet')?.id, status: 'draft' });
  });

  it('INT-002: a shopper audience typed internal is not listed; COM-029 shows CRI-002 with Reschedule and Hold', () => {
    const shopper = db.audiences.find((a) => a.audienceKind !== 'employee')!;
    storeRows('communications', [
      ...db.communications,
      { ...db.communications.find((c) => c.id === 'COM-029')!, id: 'COM-032', subject: 'Test leadership note', audienceId: shopper.id, crisisIncidentId: undefined, status: 'Drafting' },
    ]);
    mountPage(InternalCommsPage, '/internal', 'Internal Comms Manager');
    expect(screen.queryByText('Test leadership note')).not.toBeInTheDocument();
    const row = screen.getByText('COM-029').closest('tr') as HTMLElement;
    expect(within(row).getByTestId('linked-incident')).toHaveTextContent('Linked incident: CRI-002');
    fireEvent.click(within(row).getByRole('button', { name: 'Hold' }));
    const confirm = within(screen.getByTestId('decision-confirm'));
    fireEvent.click(confirm.getByRole('button', { name: 'Hold' }));
    expect(comms().find((c) => c.id === 'COM-029')?.status ?? 'Approved').toBe('Approved');
    fireEvent.change(confirm.getByLabelText(/Reason/), { target: { value: 'Waiting on the label review outcome.' } });
    fireEvent.click(confirm.getByRole('button', { name: 'Hold' }));
    expect(comms().find((c) => c.id === 'COM-029')).toMatchObject({ status: 'Paused', holdReason: 'Waiting on the label review outcome.' });
  });

  it('INT-002: Reschedule moves the message and its queued intranet send', () => {
    mountPage(InternalCommsPage, '/internal', 'Internal Comms Manager');
    const row = screen.getByText('COM-029').closest('tr') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Reschedule' }));
    const confirm = within(screen.getByTestId('decision-confirm'));
    fireEvent.change(confirm.getByLabelText('New send time'), { target: { value: '2026-11-03T09:30' } });
    fireEvent.click(confirm.getByRole('button', { name: 'Reschedule' }));
    const at = new Date('2026-11-03T09:30').toISOString();
    expect(comms().find((c) => c.id === 'COM-029')?.scheduledAt).toBe(at);
    expect(storedRows<ChannelExecution>('channelExecutions').find((x) => x.communicationId === 'COM-029')?.scheduledAt).toBe(at);
  });
});

describe('AGY-001: each risk tile opens its list', () => {
  it('"Fees held" lists the held fees, each with Release fee', async () => {
    mountPage(AgenciesPage, '/agencies', 'Campaign Manager');
    fireEvent.click(await screen.findByRole('button', { name: 'Show fees held' }));
    expect(screen.getByTestId('agency-focus')).toHaveTextContent('Showing fees held.');
    const rows = await screen.findAllByTestId('agencies-fees-row');
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toHaveTextContent('Held');
      expect(within(row).getByRole('button', { name: /^Release / })).toHaveTextContent('Release fee');
    }
  });

  it('"Agencies under contract" lists the agencies without a reference, each with Add contract reference', async () => {
    mountPage(AgenciesPage, '/agencies?tab=roster&focus=no-contract', 'Campaign Manager');
    const rows = await screen.findAllByTestId('agencies-roster-row');
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(within(row).getByRole('button', { name: /^Add contract reference for / })).toBeInTheDocument();
  });

  it('exits and the threshold open their own lists, with Plan exit and Open scorecard', async () => {
    mountPage(AgenciesPage, '/agencies?tab=renewals&focus=exits', 'Campaign Manager');
    const exits = await screen.findAllByTestId('agencies-dates-row');
    expect(exits).toHaveLength(1);
    expect(within(exits[0]).getByRole('button', { name: /^Plan exit for / })).toBeInTheDocument();
    cleanup();
    mountPage(AgenciesPage, '/agencies?tab=scorecards&focus=below-threshold', 'Campaign Manager');
    const below = await screen.findAllByTestId('agencies-scorecards-row');
    expect(below).toHaveLength(1);
    expect(within(below[0]).getByRole('link', { name: /^Open scorecard for / })).toBeInTheDocument();
  });
});

describe('PRIV-001: the overdue request reaches Claims Counsel without a visit to Privacy', () => {
  it('the shell writes the DSR-003 notice on a fresh sign-in, once', async () => {
    const counsel = db.stakeholders.find((s) => s.name === 'Claims Counsel, Enterprise Legal')!;
    localStorage.setItem('marcomm-user', counsel.id);
    mountPage(() => null, '/', 'Legal/Compliance Reviewer', <ShellWatchers />);
    const line = 'Data subject request DSR-003 is overdue: access request, deadline Oct 29, 2026.';
    await waitFor(() => expect(storedRows<Notification>('notifications').filter((n) => n.message === line)).toHaveLength(1));
    expect(storedRows<Notification>('notifications').find((n) => n.message === line)?.recipientStakeholderId).toBe(counsel.id);
  });
});

describe('WF-008 (DXP-002): an empty entry neither goes to review nor is approved', () => {
  const missing = { missing: [{ key: 'summary', label: 'Summary', message: '' }, { key: 'body', label: 'Body', message: '' }], invalid: [] };
  it('names the fields to fill', () => {
    expect(reviewGateRefusal('Draft', 'In review', missing)).toBe('Fill Summary and Body before sending for review.');
    expect(reviewGateRefusal('In review', 'Approved', missing)).toBe('Fill Summary and Body before approving.');
    expect(reviewGateRefusal('Draft', 'In review', { missing: [], invalid: [] })).toBeNull();
    expect(reviewGateRefusal('In review', 'Draft', missing)).toBeNull();
  });
});

/* The live store key is per pack, so nothing above leaks the cpg seed's architecture rows. */
it('keeps the architecture seed collections untouched when nothing is written', () => {
  expect(storedRows(ARCHITECTURE_COLLECTIONS.roles)).toEqual([]);
});
