/**
 * Testing report, priority 4: a crisis freeze that covers campaigns, journeys, media lines
 * and social posts, targets the claim and region, blocks resume, and can be lifted by the
 * incident lead (R07, R08, R42, R43, R60; R44 stays fixed). Each test performs the report's
 * "How to reproduce" as the named identity on Meridian, then tries the obvious way around.
 * The one rule is src/lib/crisisFreeze.ts.
 */

import { Route, Routes } from 'react-router-dom';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GovernanceRoute } from '@/components/governance/GovernanceRoute';
import { routablePeople } from '@/data/enterprise/access';
import { getAdtechSeed, lineFreezeRefusal, simulateDay, ADTECH_COLLECTIONS, type MediaLine } from '@/data/enterprise/adtech';
import { getChannelsSeed } from '@/data/enterprise/channels';
import {
  DECLARE_ROLE_REFUSAL,
  LEGAL_CLEARANCE_STAGE_ID,
  canOfferDeclare,
  declareRefusal,
  liftRefusal,
  sendsToFreeze,
  warRoomFor,
} from '@/data/enterprise/crisis';
import { journeySendBlock } from '@/data/enterprise/journeyLifecycle';
import {
  ORCHESTRATION_COLLECTIONS,
  activationReport,
  flattenLedger,
  getOrchestrationSeed,
  journeyFreezeRefusal,
  orchestrationContext,
  type OrchestrationJourney,
} from '@/data/enterprise/orchestration';
import { getEnterpriseDB } from '@/data/enterprise';
import { getAccountsSeed } from '@/data/enterprise/accounts';
import { getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import { getCustomerDataSeed } from '@/data/enterprise/customerData';
import { getCustomersSeed } from '@/data/enterprise/customers';
import { getPersonasSeed } from '@/data/enterprise/personas';
import { getSocialSeed, postStatusLabel, publishPost, type SocialPost } from '@/data/enterprise/social';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { Approval, Campaign, Communication, CrisisIncident, Journey } from '@/data/types';
import {
  FREEZE_LIFT_ROLE_REFUSAL,
  OWN_FREEZE_REFUSAL,
  duplicateIncidentRefusal,
  freezeCovers,
  freezeInForce,
  freezeOn,
  freezeRefusal,
  freezesByDefault,
  incidentLiftRefusal,
  isOwnCrisisDecision,
} from '@/lib/crisisFreeze';
import { activeDemoPackId } from '@/lib/demoPack';
import AdtechPage from '@/pages/AdtechPage';
import CampaignDetail from '@/pages/CampaignDetail';
import { transitionBlockReason } from '@/lib/campaignRules';
import GovernancePage from '@/pages/GovernancePage';
import JourneysChannels from '@/pages/JourneysChannels';
import OrchestrationPage from '@/pages/OrchestrationPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const toastError = vi.hoisted(() => vi.fn());
vi.mock('sonner', async (importOriginal) => {
  const actual = await importOriginal<typeof import('sonner')>();
  const toast = Object.assign((...args: unknown[]) => (actual.toast as (...a: unknown[]) => unknown)(...args), actual.toast, {
    error: (...args: unknown[]) => {
      toastError(...args);
      return (actual.toast.error as (...a: unknown[]) => unknown)(...args);
    },
  });
  return { ...actual, toast };
});

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const byName = (prefix: string) => {
  const found = people.find((p) => p.name.startsWith(prefix));
  if (!found) throw new Error(`No ${prefix} in ${PACK}`);
  return found;
};
const brandOf = (name: string) => db.brands.find((b) => b.name === name)?.id as string;
const regionOf = (code: string) => db.regions.find((r) => r.code === code)?.id as string;

const SPARKLE = brandOf('Sparkle Dish');
const HEARTH = brandOf('Hearth Tea');
const IN = regionOf('IN');
const US = regionOf('US');

const corpComms = byName('Corporate Communications Lead');
const cmo = byName('Chief Marketing Officer');
const counsel = byName('Claims Counsel');
const campaignManager = byName('Campaign Manager, Meridian');
const admin = byName('Marketing Technology Admin');
const prBrazil = byName('PR Lead, Brazil');
const prUs = byName('PR Manager, United States');

const CRI_002 = () => db.crisisIncidents.find((i) => i.id === 'CRI-002') as CrisisIncident;
const FROZEN_CRI_002 = ['COM-006', 'COM-009', 'COM-010', 'COM-011'];

const signIn = (personId: string) => localStorage.setItem('marcomm-user', personId);
const pick = (label: string | RegExp, option: string) => {
  fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
  fireEvent.click(screen.getByRole('option', { name: option }));
};
const confirmDialog = () => within(screen.getByTestId('decision-confirm'));

/** Claims Counsel cleared each send frozen under CRI-002 (WF-006 step 6). */
const clearances = (ids: readonly string[]): Approval[] =>
  ids.map((id, n) => ({
    id: `APR-9${String(n).padStart(2, '0')}`,
    subjectEntity: 'Communication',
    subjectId: id,
    workflowStageId: LEGAL_CLEARANCE_STAGE_ID,
    approverStakeholderId: counsel.id,
    requestedByStakeholderId: corpComms.id,
    status: 'Approved',
    slaDueAt: DEMO_NOW_ISO,
    createdAt: DEMO_NOW_ISO,
    updatedAt: DEMO_NOW_ISO,
  }));

/** Declares on /governance through the dialog, as the person and role given. */
function declare(
  person: { id: string },
  role: Parameters<typeof mountPage>[2],
  draft: { title: string; brand: string; region: string; severity?: string; freeze?: boolean },
): void {
  signIn(person.id);
  mountPage(GovernancePage, '/governance', role);
  fireEvent.click(screen.getByRole('button', { name: /Declare incident/ }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText(/^Title/), { target: { value: draft.title } });
  fireEvent.change(dialog.getByLabelText(/^Summary/), { target: { value: 'Complaints in market about the pack.' } });
  if (draft.severity) pick('Severity', draft.severity);
  pick(/^Brand/, draft.brand);
  pick(/^Region/, draft.region);
  if (draft.freeze === false) fireEvent.click(dialog.getByRole('checkbox', { name: /Freeze sends/ }));
  fireEvent.click(dialog.getByRole('button', { name: /Declare incident/ }));
  fireEvent.click(confirmDialog().getByRole('button', { name: 'Declare' }));
}

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
  toastError.mockClear();
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

it('runs on Meridian', () => {
  expect(activeDemoPackId()).toBe(PACK);
});

/* ------------------------------------------------------------------ */
/* R07                                                                 */
/* ------------------------------------------------------------------ */

describe('R07: a paused campaign does not go back to Live while an incident freezes it', () => {
  const Detail = () => (
    <Routes>
      <Route path="/campaigns/:id" element={<CampaignDetail />} />
    </Routes>
  );
  const liveOption = () => {
    fireEvent.keyDown(screen.getByRole('button', { name: /Change status/ }), { key: 'Enter' });
    return screen.getByRole('menuitem', { name: /^Live/ });
  };

  it('R07: as Campaign Manager, CMP-005 Paused -> Live is refused while CRI-002 is Active, and says why', () => {
    signIn(campaignManager.id);
    mountPage(Detail, '/campaigns/CMP-005', 'Campaign Manager');
    const live = liveOption();
    expect(live).toHaveAttribute('aria-disabled', 'true');
    expect(live).toHaveTextContent('Blocked: CMP-005 is frozen under CRI-002. Only the incident lead or the CMO can lift the freeze, after legal clearance.');
    expect(storedRows<Campaign>('campaigns').find((c) => c.id === 'CMP-005')?.status ?? 'Paused').toBe('Paused');
  });

  it('R07: the gate itself refuses Live, however the move is reached', () => {
    const cmp = db.campaigns.find((c) => c.id === 'CMP-005') as Campaign;
    const crisisFreeze = freezeRefusal(db.crisisIncidents, { brandId: cmp.brandId, regionIds: cmp.regionIds, texts: [cmp.name] }, cmp.id);
    expect(crisisFreeze).not.toBeNull();
    const input = { startDate: cmp.startDate, endDate: cmp.endDate, hasPendingApproval: false, crisisFreeze, today: '2026-10-31' };
    expect(transitionBlockReason('Paused', 'Live', input)).toBe(crisisFreeze);
    expect(transitionBlockReason('Approved', 'Live', input)).toBe(crisisFreeze);
    // Pausing, completing or cancelling is never stopped by a freeze.
    expect(transitionBlockReason('Paused', 'Cancelled', input)).toBeNull();
  });

  it('R07 (R44 kept): resolving CRI-002 does not release CMP-005; lifting the freeze does', () => {
    const resolved = { ...CRI_002(), status: 'Resolved' as const, resolvedAt: DEMO_NOW_ISO };
    expect(freezeInForce(resolved)).toBe(true);
    const cmp = db.campaigns.find((c) => c.id === 'CMP-005') as Campaign;
    const subject = { brandId: cmp.brandId, regionIds: cmp.regionIds, texts: [cmp.name] };
    expect(freezeOn([resolved], subject)?.id).toBe('CRI-002');
    const lifted = { ...resolved, freezeLift: { byStakeholderId: cmo.id, at: DEMO_NOW_ISO, reason: 'Claim cleared by counsel' } };
    expect(freezeOn([lifted], subject)).toBeUndefined();
  });

  it('R07: the incident lead or the CMO lifts the freeze only after legal clearance; then CMP-005 may go Live', async () => {
    // The CMO, with nothing cleared yet: refused, naming the sends.
    signIn(cmo.id);
    mountPage(() => <GovernanceRoute><GovernancePage /></GovernanceRoute>, '/governance?incident=CRI-002', 'CMO');
    fireEvent.click(screen.getByRole('button', { name: 'Lift incident freeze' }));
    expect(confirmDialog().getByRole('status')).toHaveTextContent(
      `Claims Counsel has not cleared ${FROZEN_CRI_002.join(', ')}; the freeze is lifted only after legal clearance.`,
    );
    cleanup();

    // Claims Counsel has cleared every frozen send: the CMO lifts it, with a reason.
    storeRows('approvals', [...db.approvals, ...clearances(FROZEN_CRI_002)]);
    signIn(cmo.id);
    mountPage(() => <GovernanceRoute><GovernancePage /></GovernanceRoute>, '/governance?incident=CRI-002', 'CMO');
    fireEvent.click(screen.getByRole('button', { name: 'Lift incident freeze' }));
    expect(confirmDialog().queryByRole('status')).toBeNull();
    fireEvent.change(confirmDialog().getByLabelText(/Reason/), { target: { value: 'Counsel cleared the claim wording on every send' } });
    fireEvent.click(confirmDialog().getByRole('button', { name: 'Lift freeze' }));
    await waitFor(() =>
      expect(storedRows<CrisisIncident>('crisisIncidents').find((i) => i.id === 'CRI-002')?.freezeLift).toMatchObject({ byStakeholderId: cmo.id }),
    );
    cleanup();

    signIn(campaignManager.id);
    mountPage(Detail, '/campaigns/CMP-005', 'Campaign Manager');
    expect(liveOption()).not.toHaveTextContent('frozen');
  });
});

/* ------------------------------------------------------------------ */
/* R08                                                                 */
/* ------------------------------------------------------------------ */

describe('R08: an active freeze stops paid media lines and social posts', () => {
  const declareSparkleIndia = async () => {
    declare(cmo, 'CMO', { title: 'Pump closure leak', brand: 'Sparkle Dish', region: 'IN' });
    await waitFor(() => expect(storedRows<CrisisIncident>('crisisIncidents').some((i) => i.title === 'Pump closure leak')).toBe(true));
    cleanup();
    return storedRows<CrisisIncident>('crisisIncidents');
  };

  it('R08: as Campaign Manager, the Sparkle Dish India programmatic line reads Frozen and cannot be resumed', async () => {
    await declareSparkleIndia();
    const seedLines = getAdtechSeed(PACK).lines;
    storeRows(ADTECH_COLLECTIONS.lines, seedLines.map((l) => (l.id === 'MDL-001' ? { ...l, status: 'Paused' } : l)));

    signIn(campaignManager.id);
    mountPage(AdtechPage, '/adtech', 'Campaign Manager');
    const row = screen.getAllByText('Sparkle Dish Multi-buy Season — India programmatic')[0].closest('tr') as HTMLElement;
    expect(within(row).getByText('Frozen')).toBeInTheDocument();
    fireEvent.click(within(row).getByRole('button', { name: /^Resume / }));
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/is frozen under CRI-003/));
    expect(storedRows<MediaLine>(ADTECH_COLLECTIONS.lines).find((l) => l.id === 'MDL-001')?.status).toBe('Paused');

    // The UK line of the same brand is outside the India incident.
    const uk = screen.getAllByText('Sparkle Dish Festive Price-off — UK retail media')[0].closest('tr') as HTMLElement;
    expect(within(uk).queryByText('Frozen')).toBeNull();
  });

  it('R08: a frozen line spends nothing on a simulated day, even if its status still reads Active', async () => {
    const incidents = await declareSparkleIndia();
    const seed = getAdtechSeed(PACK);
    const lines = seed.lines;
    const frozenLineIds = new Set(lines.filter((l) => lineFreezeRefusal(l, db.campaigns, incidents) !== null).map((l) => l.id));
    expect([...frozenLineIds]).toEqual(['MDL-001']);
    const facts = simulateDay({ lines, facts: seed.dailyFacts, channelLines: getChannelsSeed(PACK).lines, frozenLineIds });
    expect(facts.some((f) => f.lineId === 'MDL-001')).toBe(false);
    const before = simulateDay({ lines, facts: seed.dailyFacts, channelLines: getChannelsSeed(PACK).lines });
    expect(before.some((f) => f.lineId === 'MDL-001')).toBe(true);
  });

  it('R08: the publish code checks the freeze, and scheduled posts in scope are held', async () => {
    const incidents = await declareSparkleIndia();
    const freeze = { incidents, campaigns: db.campaigns };
    const posts = getSocialSeed(PACK).posts;
    const indiaScheduled = posts.find((p) => p.id === 'SPO-005') as SocialPost;
    const ukScheduled = posts.find((p) => p.id === 'SPO-004') as SocialPost;
    expect(postStatusLabel(indiaScheduled, freeze)).toBe('Held under CRI-003');
    expect(postStatusLabel(ukScheduled, freeze)).not.toMatch(/Held/);

    const manager = people.find((p) => p.role === 'Social Media Manager' && p.brandIds.includes(SPARKLE));
    const draft: SocialPost = {
      ...indiaScheduled,
      status: 'Draft',
      leadReview: { submittedBy: campaignManager.id, submittedAt: DEMO_NOW_ISO, leadRole: 'Social Media Manager', leadStakeholderId: manager?.id ?? '', state: 'Approved' },
    };
    const actor = { id: manager?.id ?? 'x', role: 'Social Media Manager' as const, brandIds: [SPARKLE], accountIds: [draft.accountId] };
    const refused = publishPost(draft, actor, undefined, undefined, freeze);
    expect(refused).toEqual({ ok: false, error: expect.stringMatching(/^This post is frozen under CRI-003/) });
  });

  it('R08: CRI-002 holds the Hearth Tea zero added sugar posts and spares the Club Pack ones', () => {
    const freeze = { incidents: db.crisisIncidents, campaigns: db.campaigns };
    const posts = getSocialSeed(PACK).posts;
    expect(postStatusLabel(posts.find((p) => p.id === 'SPO-045') as SocialPost, freeze)).toBe('Held under CRI-002');
    expect(postStatusLabel(posts.find((p) => p.id === 'SPO-044') as SocialPost, freeze)).not.toMatch(/Held/);
  });
});

/* ------------------------------------------------------------------ */
/* R42                                                                 */
/* ------------------------------------------------------------------ */

describe('R42: a journey cannot be resumed during an active incident, from any page', () => {
  it('R42: as Campaign Manager, Resume on JRN-001 is refused on Journeys & channels while CRI-002 is Active', () => {
    signIn(campaignManager.id);
    mountPage(JourneysChannels, '/journeys', 'Campaign Manager');
    expect(screen.getByRole('button', { name: 'Resume' })).toBeDisabled();
    expect(screen.getByTestId('journey-send-block')).toHaveTextContent(
      'Blocked: CRI-002 is active on Hearth Tea; Autumn zero added sugar email (COM-006) is frozen.',
    );
    expect(storedRows<Journey>('journeys').find((j) => j.id === 'JRN-001')?.status ?? 'Paused').toBe('Paused');
  });

  it('R42: on Journey orchestration the copy of JRN-001 is refused too, by Resume and by any status write', () => {
    const jny = getOrchestrationSeed(PACK).journeys.find((j) => j.sourceJourneyId === 'JRN-001') as OrchestrationJourney;
    expect(jny.status).toBe('Paused');
    expect(journeyFreezeRefusal(jny, { incidents: db.crisisIncidents })).toBe(
      `${jny.name} is frozen under CRI-002. Only the incident lead or the CMO can lift the freeze, after legal clearance.`,
    );

    signIn(campaignManager.id);
    mountPage(OrchestrationPage, `/orchestration?tab=canvas&journey=${jny.id}`, 'Campaign Manager');
    fireEvent.click(within(screen.getByTestId('journey-bar')).getByRole('button', { name: /Resume/ }));
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/^Cannot resume: .* is frozen under CRI-002/));
    const stored = storedRows<OrchestrationJourney>(ORCHESTRATION_COLLECTIONS.journeys).find((j) => j.id === jny.id);
    expect(stored?.status ?? 'Paused').toBe('Paused');
  });

  it('R42: activation reports the freeze as a blocker', () => {
    const jny = getOrchestrationSeed(PACK).journeys.find((j) => j.sourceJourneyId === 'JRN-001') as OrchestrationJourney;
    const seed = getOrchestrationSeed(PACK);
    const customer = getCustomerDataSeed(PACK);
    const customers = getCustomersSeed(PACK);
    const creative = getChannelCreativeSeed(PACK);
    const ctx = orchestrationContext({
      pack: PACK,
      edb: getEnterpriseDB(PACK),
      individuals: customer.individuals,
      relationships: customer.relationships,
      consent: customer.consent,
      notices: customer.notices,
      accounts: getAccountsSeed(PACK).accounts,
      contacts: getAccountsSeed(PACK).contacts,
      audiences: customers.audiences,
      shares: seed.shares,
      series: getPersonasSeed(PACK).series,
      trackingPlan: getPersonasSeed(PACK).trackingPlan,
      channels: creative.channels,
      assets: creative.assets,
      merges: customers.merges,
      accountEvents: seed.accountEvents,
      capPolicies: seed.capPolicies,
      ledger: flattenLedger(seed.ledger),
      incidents: db.crisisIncidents,
    });
    const report = activationReport({ ...jny, status: 'Draft' }, ctx);
    expect(report.freezeProblems).toHaveLength(1);
    expect(report.blocked).toBe(true);
  });

  it('R42 (R44 kept): resolving CRI-002 does not release JRN-001; lifting its freeze does', () => {
    const hearth = db.journeys.find((j) => j.id === 'JRN-001') as Journey;
    const resolved = db.crisisIncidents.map((i) => (i.id === 'CRI-002' ? { ...i, status: 'Resolved' as const } : i));
    expect(journeySendBlock({ ...db, crisisIncidents: resolved }, hearth)).toMatch(/^Blocked: CRI-002 freezes Hearth Tea/);
    const lifted = resolved.map((i) => (i.id === 'CRI-002' ? { ...i, freezeLift: { byStakeholderId: cmo.id, at: DEMO_NOW_ISO, reason: 'Cleared' } } : i));
    expect(journeySendBlock({ ...db, crisisIncidents: lifted }, hearth)).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* R43                                                                 */
/* ------------------------------------------------------------------ */

describe('R43: the freeze targets brand, region and claim, spares the holding statement, and asks first', () => {
  it('R43: as Corporate Communications Lead, the dialog preselects no brand, and a Sparkle Dish India declaration freezes India sends only', async () => {
    signIn(corpComms.id);
    mountPage(GovernancePage, '/governance', 'Corporate Comms Manager');
    fireEvent.click(screen.getByRole('button', { name: /Declare incident/ }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText(/^Title/), { target: { value: 'Label misprint' } });
    fireEvent.change(dialog.getByLabelText(/^Summary/), { target: { value: 'Wrong dosage printed on the refill pack.' } });
    // Without changing the pickers, nothing can be declared.
    expect(dialog.getByRole('button', { name: /Declare incident/ })).toBeDisabled();
    pick(/^Brand/, 'Sparkle Dish');
    pick(/^Region/, 'IN');
    fireEvent.click(dialog.getByRole('button', { name: /Declare incident/ }));

    // Confirmation first, naming the India send only.
    const confirm = screen.getByTestId('decision-confirm');
    expect(confirm).toHaveTextContent('Declare Label misprint and freeze 1 live send (COM-001)?');
    expect(confirm).not.toHaveTextContent('COM-023');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Declare' }));

    await waitFor(() => expect(storedRows<CrisisIncident>('crisisIncidents').some((i) => i.title === 'Label misprint')).toBe(true));
    const comms = storedRows<Communication>('communications');
    expect(comms.find((c) => c.id === 'COM-001')?.status).toBe('Paused');
    // COM-023 is the UK festive social: outside an India incident.
    expect(comms.find((c) => c.id === 'COM-023')?.status ?? 'Live').toBe('Live');
    expect(storedRows<CrisisIncident>('crisisIncidents').find((i) => i.title === 'Label misprint')).toMatchObject({
      affectedRegionIds: [IN],
      declaredByStakeholderId: corpComms.id,
      freezesSends: true,
    });
  });

  it('R43: a declaration with nothing to freeze still asks first', () => {
    declare(corpComms, 'Corporate Comms Manager', { title: 'Retailer rumour', brand: 'Glow Pure', region: 'BR', severity: 'Low' });
    expect(storedRows<CrisisIncident>('crisisIncidents').find((i) => i.title === 'Retailer rumour')).toMatchObject({ freezesSends: false });
  });

  it('R43: the claim narrows the freeze, and the live holding statement is never paused', () => {
    const all = sendsToFreeze(db, db.communications, db.channelExecutions, { brandId: HEARTH, regionId: US });
    expect(all.map((c) => c.id)).not.toContain('COM-026');
    expect(all.map((c) => c.id)).toContain('COM-007');
    const claim = sendsToFreeze(db, db.communications, db.channelExecutions, {
      brandId: HEARTH,
      regionId: US,
      claims: [{ id: 'CLM-005', wording: 'Zero added sugar' }],
    });
    expect(claim.map((c) => c.id)).not.toContain('COM-007');
    // CRI-002's frozen sends are exactly the four that lead with the claim.
    const frozen = db.communications.filter(
      (c) => c.status === 'Paused' && freezeCovers(CRI_002(), { brandId: HEARTH, regionIds: [US], texts: [c.subject, c.body] }),
    );
    expect(frozen.map((c) => c.id).sort()).toEqual(FROZEN_CRI_002);
  });

  it('R43 (V-G01, V-G06): a Low incident does not freeze by default, and the same incident is not declared twice', () => {
    expect(freezesByDefault('Low')).toBe(false);
    expect(freezesByDefault('Medium')).toBe(false);
    expect(freezesByDefault('High')).toBe(true);
    expect(duplicateIncidentRefusal({ title: 'Hearth Tea label claim complaints — US', brandId: HEARTH, regionId: US }, db.crisisIncidents)).toMatch(
      /^CRI-002 is already open/,
    );
    expect(duplicateIncidentRefusal({ title: 'Other', brandId: HEARTH, regionId: US, claimId: 'CLM-005' }, db.crisisIncidents)).toMatch(/^CRI-002/);

    signIn(corpComms.id);
    mountPage(GovernancePage, '/governance', 'Corporate Comms Manager');
    fireEvent.click(screen.getByRole('button', { name: /Declare incident/ }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('checkbox', { name: /Freeze sends/ })).toBeChecked();
    pick('Severity', 'Low');
    expect(dialog.getByRole('checkbox', { name: /Freeze sends/ })).not.toBeChecked();
    fireEvent.change(dialog.getByLabelText(/^Title/), { target: { value: 'Hearth Tea label claim complaints — US' } });
    fireEvent.change(dialog.getByLabelText(/^Summary/), { target: { value: 'Same complaints again.' } });
    pick(/^Brand/, 'Hearth Tea');
    pick(/^Region/, 'US');
    expect(dialog.getByRole('alert')).toHaveTextContent('CRI-002 is already open for this brand and market');
    expect(dialog.getByRole('button', { name: /Declare incident/ })).toBeDisabled();
  });
});

/* ------------------------------------------------------------------ */
/* R60                                                                 */
/* ------------------------------------------------------------------ */

describe('R60: incident roles', () => {
  it('R60: as Marketing Technology Admin, /governance offers no Declare incident for any brand or region', () => {
    signIn(admin.id);
    mountPage(GovernancePage, '/governance', 'Platform Admin');
    expect(screen.queryByRole('button', { name: /Declare incident/ })).toBeNull();
    expect(canOfferDeclare('Platform Admin')).toBe(false);
    for (const brand of db.brands) {
      for (const region of db.regions) {
        expect(declareRefusal(admin, { brandId: brand.id, regionId: region.id }, people, db.regions)).toBe(DECLARE_ROLE_REFUSAL);
      }
    }
  });

  it('R60: the war room seats Claims Counsel, and a member outside the governance roles opens the incident', () => {
    const room = warRoomFor({ people, declarerId: corpComms.id, brandId: HEARTH, regionId: US, regions: db.regions });
    expect(room.memberIds).toContain(counsel.id);
    expect(CRI_002().warRoomStakeholderIds).toContain(counsel.id);

    signIn(prUs.id);
    mountPage(() => <GovernanceRoute><GovernancePage /></GovernanceRoute>, '/governance?incident=CRI-002', 'PR Manager');
    expect(screen.queryByText('This area is restricted')).toBeNull();
    expect(screen.getAllByText('Hearth Tea label claim complaints — US').length).toBeGreaterThan(0);
  });

  it('R60: the declarer cannot lift their own freeze alone, on the incident or on a send', () => {
    storeRows('approvals', [...db.approvals, ...clearances(FROZEN_CRI_002)]);
    signIn(corpComms.id);
    mountPage(() => <GovernanceRoute><GovernancePage /></GovernanceRoute>, '/governance?incident=CRI-002', 'Corporate Comms Manager');
    fireEvent.click(screen.getByRole('button', { name: 'Lift incident freeze' }));
    expect(confirmDialog().getByRole('status')).toHaveTextContent(OWN_FREEZE_REFUSAL('CRI-002'));
    expect(confirmDialog().getByRole('button', { name: 'Lift freeze' })).toBeDisabled();

    expect(incidentLiftRefusal(corpComms, CRI_002(), [])).toBe(OWN_FREEZE_REFUSAL('CRI-002'));
    expect(incidentLiftRefusal(counsel, CRI_002(), [])).toBe(FREEZE_LIFT_ROLE_REFUSAL);
    expect(incidentLiftRefusal(cmo, CRI_002(), [])).toBeNull();
    const cleared = { id: 'APR-900', status: 'Approved' as const };
    expect(liftRefusal(corpComms, { id: 'COM-010' }, CRI_002(), cleared)).toBe(OWN_FREEZE_REFUSAL('CRI-002'));
    expect(liftRefusal(cmo, { id: 'COM-010' }, CRI_002(), cleared)).toBeNull();
  });

  it('R60: the declarer does not approve their own incident\'s holding statement', () => {
    expect(isOwnCrisisDecision({ deciderId: corpComms.id, contentId: 'CNT-026', incidents: db.crisisIncidents })).toBe(true);
    expect(isOwnCrisisDecision({ deciderId: cmo.id, contentId: 'CNT-026', incidents: db.crisisIncidents })).toBe(false);
    expect(isOwnCrisisDecision({ deciderId: corpComms.id, contentId: 'CNT-001', incidents: db.crisisIncidents })).toBe(false);
  });

  it('R60 (var-s9-A17): the PR Lead declares in any market for a brand they hold; a market PR Manager only in their own', () => {
    const brand = prBrazil.brandIds.includes(HEARTH) ? HEARTH : prBrazil.brandIds[0];
    expect(declareRefusal(prBrazil, { brandId: brand, regionId: US }, people, db.regions)).toBeNull();
    expect(declareRefusal(prUs, { brandId: HEARTH, regionId: IN }, people, db.regions)).toMatch(/leads PR for IN|only they can declare/);
  });
});
