/**
 * P1/P2 decisions round on Meridian (cpg): CAL-006, PZN-001, CONT-007, INTEG-003,
 * SHELL-005, GOV-004, DAM-008, COMM-007, CONN-001 and the DAM-005 leftovers, each as the
 * user decided it.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 120_000 });

import { NotificationPopover } from '@/components/marcomm/NotificationPopover';
import { commsTypeLabel } from '@/data/enterprise/commsRules';
import { routablePeople } from '@/data/enterprise/access';
import { seededAllowedSourceIds } from '@/data/enterprise/aiContext';
import { getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import { canEditResults, getConnectorsSeed, templateFor } from '@/data/enterprise/connectors';
import { canOfferDeclare } from '@/data/enterprise/crisis';
import { supportChatComplaints } from '@/data/enterprise/customerCare';
import { getCustomerDataSeed } from '@/data/enterprise/customerData';
import {
  POS_ASSET_KINDS, brandAssetChannelKinds, emptyAssetDraft, isStoreDisplay, storeDisplayScopeLabel, validateAssetDraft,
} from '@/data/enterprise/dam';
import { NOT_RECORDED, feedFieldsText, feedRequestText, incomingRows } from '@/data/enterprise/externalSources';
import { conditionForSurface, getPersonalizationSeed } from '@/data/enterprise/personalization';
import { RULE_FIELDS, parseRule, profileFacts, ruleMatches } from '@/data/enterprise/stp';
import { getPackDB } from '@/data/seed';
import { embargoesInRange, pressEmbargoOf } from '@/data/selectors/calendarSelectors';
import type { Approval, Notification } from '@/data/types';
import { MACHINE_TRANSCREATION_LABEL, localizationTargets } from '@/lib/contentLocalization';
import { MODULE_RIGHTS } from '@/lib/roleMatrix';
import { canSeeNav } from '@/lib/rbac';
import CalendarPage from '@/pages/CalendarPage';
import CommunicationsPage from '@/pages/CommunicationsPage';
import ConnectorsPage from '@/pages/ConnectorsPage';
import DamPage from '@/pages/DamPage';
import GovernancePage from '@/pages/GovernancePage';
import IntegrationsPage from '@/pages/IntegrationsPage';
import { routeIntent } from '@/services/copilot';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const named = (prefix: string) => {
  const found = people.find((p) => p.name.startsWith(prefix));
  if (!found) throw new Error(`No ${prefix} in ${PACK}`);
  return found;
};
const ofRole = (role: string) => {
  const found = people.find((p) => p.role === role);
  if (!found) throw new Error(`No ${role} in ${PACK}`);
  return found;
};
const signIn = (personId: string) => localStorage.setItem('marcomm-user', personId);
const openTab = (name: RegExp) => {
  const tab = screen.getByRole('tab', { name });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
};

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('CAL-006: press releases carry their embargo, and the calendar shows it on the day', () => {
  const label = 'Embargo lifts Oct 27, 09:00 ET: Hearth Tea statement on label questions';

  it('every Meridian press release has an embargo time in its market\'s zone', () => {
    const releases = db.contents.filter((c) => c.contentType === 'PR');
    expect(releases.length).toBeGreaterThan(0);
    expect(releases.every((c) => c.embargoAt && c.embargoTimeZone)).toBe(true);
    const statement = pressEmbargoOf(releases.find((c) => c.id === 'CNT-026')!);
    expect(statement).toMatchObject({ day: '2026-10-27', when: 'Oct 27, 09:00 ET', label });
    expect(pressEmbargoOf(releases.find((c) => c.id === 'CNT-028')!)?.when).toBe('Oct 7, 09:00 IST');
    expect(embargoesInRange(db, { brandId: 'BRD-003' }, '2026-10-01', '2026-10-31').map((e) => e.contentId)).toEqual(['CNT-026']);
  });

  it('as PR Manager, United States the release shows its embargo time on Oct 27, in month and week', () => {
    signIn(named('PR Manager, United States').id);
    mountPage(CalendarPage, '/calendar', 'PR Manager');
    expect(within(screen.getByTestId('day-2026-10-27')).getByText(label)).toBeInTheDocument();
    expect(screen.getAllByText(/1 embargo/).length).toBeGreaterThan(0);
    openTab(/^Week$/);
    expect(screen.getByTestId('embargo-CNT-026')).toHaveTextContent(label);
  });
});

describe('PZN-001: consumer rules on loyalty tier and days since last purchase', () => {
  const seed = getPersonalizationSeed(PACK);
  const customers = getCustomerDataSeed(PACK);

  it('the rule language and the shopper profiles carry both fields', () => {
    expect(RULE_FIELDS.map((f) => f.key)).toEqual(expect.arrayContaining(['loyalty_tier', 'last_purchase_days']));
    const shoppers = customers.individuals.filter((i) => i.lastPurchaseDays !== undefined);
    expect(shoppers.length).toBeGreaterThan(0);
    expect(new Set(shoppers.flatMap((i) => (i.loyaltyTier ? [i.loyaltyTier] : [])))).toEqual(new Set(['Gold', 'Silver', 'Bronze']));
  });

  it('Loyalty page and Refill reminder read them, select shoppers, and no rule names a sales lead', () => {
    const loyalty = seed.rules.find((r) => r.surface === 'Loyalty page')!;
    expect(loyalty.condition).toBe("relationship = 'customer' AND loyalty_tier IN ('Gold', 'Silver')");
    /* The seed plans two rules a brand, so no Refill reminder rule is seeded; its condition is the surface's. */
    const refill = { condition: conditionForSurface('Refill reminder') };
    expect(refill.condition).toBe("relationship = 'customer' AND last_purchase_days BETWEEN 25 AND 40");
    for (const rule of seed.rules) expect(rule.condition).not.toMatch(/account-contact|'Lead'|MQL|SQL/);

    const matched = (condition: string) => {
      const parsed = parseRule(condition);
      if (parsed.readable === false) throw new Error(parsed.reason);
      return customers.individuals.filter((person) => {
        const held = customers.relationships.filter((r) => r.individualId === person.id);
        return ruleMatches(parsed.groups, profileFacts(person, held, { accounts: [], db }));
      });
    };
    const members = matched(loyalty.condition);
    expect(members.length).toBeGreaterThan(0);
    expect(members.every((p) => p.loyaltyTier === 'Gold' || p.loyaltyTier === 'Silver')).toBe(true);
    const due = matched(refill.condition);
    expect(due.length).toBeGreaterThan(0);
    expect(due.every((p) => p.lastPurchaseDays! >= 25 && p.lastPurchaseDays! <= 40)).toBe(true);
  });
});

describe('CONT-007 (keep): English text marked for local review, no Hindi seed', () => {
  it('hi-IN is offered, no Hindi copy is seeded, and the provenance label says it needs local review', () => {
    expect(localizationTargets(db.regions)).toContain('hi-IN');
    expect(db.contentVersions.some((v) => v.locale === 'hi-IN')).toBe(false);
    expect(MACHINE_TRANSCREATION_LABEL).toBe('Machine transcreation, needs local review');
  });
});

describe('INTEG-003: feeds say "Not recorded" for what they do not record', () => {
  it('no feed invents a request or a field list', () => {
    const rows = incomingRows(PACK);
    expect(rows.length).toBeGreaterThan(100);
    expect(rows.every((r) => feedRequestText(r) === NOT_RECORDED && feedFieldsText(r) === NOT_RECORDED)).toBe(true);
    expect(feedRequestText({ request: { query: 'actual spend by budget line' } })).toBe(
      'Query: actual spend by budget line · Period: Not recorded · Filters: Not recorded',
    );
    expect(feedFieldsText({ fields: ['line_id', 'period'] })).toBe('line_id, period');
  });

  it('Incoming data shows Request and Fields beside Frequency and Connection owner', () => {
    signIn(named('Marketing Technology Admin').id);
    mountPage(IntegrationsPage, '/integrations?tab=incoming', 'Platform Admin');
    const tab = screen.getByRole('tabpanel');
    for (const header of ['Request', 'Fields', 'Frequency', 'Connection owner']) {
      expect(within(tab).getByRole('columnheader', { name: new RegExp(header) })).toBeInTheDocument();
    }
    expect(within(tab).getAllByText(NOT_RECORDED).length).toBeGreaterThan(1);
  });
});

describe('SHELL-005: Ask MarCom answers complaint counts from support chats and crisis records', () => {
  const countLine = (brandId: string) => {
    const chats = supportChatComplaints(PACK).filter((c) => c.brandId === brandId && c.at >= '2026-10-01');
    const consumers = new Set(chats.map((c) => c.relationshipId)).size;
    return `Support chats: ${consumers} consumer${consumers === 1 ? '' : 's'} raised ${chats.length} complaint${chats.length === 1 ? '' : 's'} since Oct 1, 2026`;
  };

  /* The specialist is an organization-structure person, so the graph the page passes carries them. */
  const care = ofRole('Customer Relationship Specialist');
  const liveDb = { ...db, stakeholders: [...db.stakeholders, care] };
  const ask = (allowed?: string[]) =>
    routeIntent('How many Hearth Tea complaints since October?', liveDb, {
      role: care.role,
      stakeholderId: care.id,
      ...(allowed ? { allowedSourceIds: allowed as never } : {}),
    });

  it('as Customer Relationship Specialist: a count from support chats and from CRI-002, each with its source', () => {
    const answer = ask([...seededAllowedSourceIds(PACK), 'consumer-data']);
    expect(answer.intent).toBe('consumer-complaints');
    expect(answer.answer).toMatch(/^Hearth Tea complaints since Oct 1, 2026:/);
    expect(answer.answer).toContain(`${countLine('BRD-003')} (`);
    expect(answer.answer).toContain('Source: consumer data, support chat events.');
    expect(answer.answer).toContain('Crisis register: Hearth Tea label claim complaints — US (CRI-002), Active since Oct 27, 2026.');
    expect(answer.answer).toContain('Its record reads: "Hearth Tea US complaints reached 88 in October');
    expect(answer.answer).toContain('Source: Governance & crisis.');
    expect(answer.sources).toEqual(['crisis', 'consumer-data']);
    expect(answer.answer).not.toMatch(/could not match/);
  });

  it('while consumer data waits on the source list, the chats are not counted and the crisis record still answers', () => {
    expect(seededAllowedSourceIds(PACK)).not.toContain('consumer-data');
    const answer = ask();
    expect(answer.answer).toContain("Support chats: not counted. Consumer data is not on the assistant's source list yet.");
    expect(answer.answer).toContain('(CRI-002)');
    expect(answer.sources).toEqual(['crisis']);
  });
});

describe('GOV-004: a brand policy marketing may waive, and governance view for campaign owners', () => {
  it('the seed holds a brand-level block policy; Campaign Manager and Brand Manager view governance and do not declare', () => {
    const brandPolicy = db.policies.find((p) => p.id === 'POL-012')!;
    expect(brandPolicy).toMatchObject({ policyKind: 'brand', enforcement: 'block', brandIds: ['BRD-001'] });
    for (const role of ['Campaign Manager', 'Brand Manager'] as const) {
      expect(canSeeNav(role, 'governance')).toBe(true);
      expect(canOfferDeclare(role)).toBe(false);
      expect(MODULE_RIGHTS.governance.create).not.toContain(role);
    }
  });

  it('as Campaign Manager: Exceptions is reachable and a waiver on the brand policy reaches the Head of Brand\'s bell', async () => {
    const cm = named('Campaign Manager, Meridian');
    const headOfBrand = named('Head of Brand');
    signIn(cm.id);
    mountPage(GovernancePage, '/governance', 'Campaign Manager');
    openTab(/Exceptions/);
    fireEvent.click(screen.getByRole('button', { name: /Request waiver/ }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.keyDown(dialog.getByRole('combobox', { name: /Policy to waive|Policy/ }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: /Sparkle Dish pack and logo on promotional material/ }));
    fireEvent.change(dialog.getByLabelText(/Justification/), { target: { value: 'The festive pack is the only one on shelf this month.' } });
    fireEvent.click(dialog.getByRole('button', { name: /Submit waiver request/ }));

    await waitFor(() => expect(storedRows<Notification>('notifications').some((n) => n.id.startsWith('NTF-WVR-'))).toBe(true));
    const notice = storedRows<Notification>('notifications').find((n) => n.id.startsWith('NTF-WVR-'))!;
    expect(notice.recipientStakeholderId).toBe(headOfBrand.id);
    expect(notice.message).toMatch(new RegExp(`: Sparkle Dish pack and logo on promotional material\\. Requested by ${cm.name}, due `));
    expect(storedRows<Approval>('approvals').some((a) => a.id === notice.subjectId && a.workflowStageId === 'WFS-014')).toBe(true);
    cleanup();

    signIn(headOfBrand.id);
    mountPage(() => null, '/', 'Brand Manager', <NotificationPopover />);
    fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
    expect(await screen.findByText(notice.message)).toBeInTheDocument();
  });
});

describe('DAM-008: a store-display marker, and the POS designer and Visual Merchandiser views', () => {
  const register = getChannelCreativeSeed(PACK).assets;

  it('marks the pack shots the shelf talker and the in-store announcement carry, and every POS type', () => {
    expect(register.filter((a) => isStoreDisplay(a)).map((a) => a.id)).toEqual(['AST-014', 'AST-015']);
    expect(POS_ASSET_KINDS.every((kind) => isStoreDisplay({ kind }))).toBe(true);
    expect(isStoreDisplay({ kind: 'Pack shot' })).toBe(false);
    expect(storeDisplayScopeLabel('POS Material Designer', ['Sparkle Dish', 'Silk Hair'], 'India')).toBe('Sparkle Dish, Silk Hair · India · POS');
  });

  it('as POS designer: the POS header and tiles, and only store-display pieces', async () => {
    const designer = ofRole('POS Material Designer');
    signIn(designer.id);
    mountPage(DamPage, '/dam', 'POS Material Designer');
    expect(await screen.findByText(/^Scope: .+ · POS$/)).toBeInTheDocument();
    const tiles = screen.getAllByTestId('governed-tile').map((t) => t.textContent ?? '');
    expect(tiles.some((t) => t.includes('POS pieces in intake'))).toBe(true);
    expect(tiles.some((t) => t.includes('Awaiting Creative Lead / VP of Brand'))).toBe(true);
    expect(tiles.some((t) => t.includes('Approved POS kits expiring in 30 days'))).toBe(true);
    const shown = screen.queryAllByTestId('dam-card').map((c) => c.getAttribute('data-row-id'));
    expect(shown.every((id) => id === 'AST-014' || id === 'AST-015')).toBe(true);
  });

  it('as Visual Merchandiser: India store-display assets only', async () => {
    const vm = ofRole('Visual Merchandiser');
    signIn(vm.id);
    mountPage(DamPage, '/dam', 'Visual Merchandiser');
    expect(await screen.findByText(/^Scope: .+ · Store display$/)).toBeInTheDocument();
    const shown = screen.queryAllByTestId('dam-card').map((c) => c.getAttribute('data-row-id'));
    expect(shown.every((id) => id === 'AST-014' || id === 'AST-015')).toBe(true);
  });
});

describe('DAM-005 leftovers: channels per brand and a required type', () => {
  it('Sparkle Dish and Silk Hair list their own channels; the others keep their model\'s', () => {
    expect(brandAssetChannelKinds('BRD-001', PACK)).toEqual(['retail-media', 'out-of-home', 'sampling', 'social', 'loyalty', 'direct-mail']);
    expect(brandAssetChannelKinds('BRD-005', PACK)).toEqual(['social', 'email', 'retail-media', 'sampling', 'influencer', 'out-of-home', 'loyalty']);
    expect(brandAssetChannelKinds('BRD-003', PACK)).toBeNull();
    expect(brandAssetChannelKinds('BRD-001', 'default')).toBeNull();
  });

  it('an upload with no type is refused, not saved as "Social asset"', () => {
    const draft = { ...emptyAssetDraft('BRD-001'), name: 'talker.png' };
    expect(validateAssetDraft(draft, { claims: [], channelKinds: [] }).kind).toBe('Choose the asset type.');
    expect(validateAssetDraft({ ...draft, kind: 'Shelf talker' }, { claims: [], channelKinds: [] }).kind).toBeUndefined();
  });

  it('as POS designer: a Sparkle Dish upload offers only its channels, and needs a type', async () => {
    const designer = ofRole('POS Material Designer');
    signIn(designer.id);
    mountPage(DamPage, '/dam?tab=intake', 'POS Material Designer');
    fireEvent.click((await screen.findAllByRole('button', { name: /Upload a master/ }))[0]);
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('File name'), { target: { value: 'sparkle-dish-talker.png' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Upload to intake' }));
    expect(dialog.getAllByText('Choose the asset type.').length).toBeGreaterThan(0);
    /* The form opens on the designer's first brand, Sparkle Dish. */
    expect(designer.brandIds[0]).toBe('BRD-001');
    for (const name of ['Retail media', 'Out-of-home', 'Sampling', 'Paid and organic social', 'Loyalty programme', 'Direct mail']) {
      expect(dialog.getByRole('checkbox', { name })).toBeInTheDocument();
    }
    for (const name of ['Trade shows', 'Lifecycle email', 'Podcast', 'Affiliate', 'Employee intranet', 'PR portal distribution']) {
      expect(dialog.queryByRole('checkbox', { name })).toBeNull();
    }
  });
});

describe('COMM-007: the shelf talker is an In-store / POS communication', () => {
  it('COM-024 is typed in-store and reads "In-store / POS" with a print thumbnail', () => {
    expect(db.communications.find((c) => c.id === 'COM-024')?.commsType).toBe('in-store');
    expect(commsTypeLabel('in-store')).toBe('In-store / POS');
    signIn(named('Corporate Communications Lead').id);
    mountPage(CommunicationsPage, '/communications', 'Corporate Comms Manager');
    expect(screen.getByRole('tab', { name: 'In-store / POS' })).toBeInTheDocument();
    expect(screen.getAllByText('In-store / POS').length).toBeGreaterThan(1);
  });
});

describe('CONN-001: a press tracking template gives the PR Lead an Edit on the PR portal row', () => {
  const seed = getConnectorsSeed(PACK);
  const channels = getChannelCreativeSeed(PACK).channels;
  const kindOf = (channelId: string) => channels.find((c) => c.id === channelId)?.kind;

  it('Meridian tracks press distribution; the default company does not change', () => {
    expect(templateFor('press', PACK)?.fields.map((f) => f.key)).toEqual(['distribution_service', 'outlets_reached', 'pickups', 'coverage_items', 'cost']);
    expect(templateFor('press', 'default')).toBeUndefined();
    const press = seed.setups.filter((s) => kindOf(s.channelId) === 'press');
    expect(press.length).toBe(db.brands.length);
    /* Seeded after every other connector, so the earlier ids stay where they were. */
    expect(seed.setups.slice(-press.length).every((s) => kindOf(s.channelId) === 'press')).toBe(true);
  });

  it('as PR Lead, Brazil the PR portal distribution row shows Edit', () => {
    const prLead = named('PR Lead, Brazil');
    const press = seed.setups.filter((s) => kindOf(s.channelId) === 'press' && prLead.brandIds.includes(s.brandId));
    expect(press.length).toBeGreaterThan(0);
    const channel = channels.find((c) => c.id === press[0].channelId)!;
    expect(canEditResults(prLead.role, channel, prLead.id, press[0].brandId, prLead.brandIds)).toBe(true);
    signIn(prLead.id);
    mountPage(ConnectorsPage, '/connectors?tab=setup', prLead.role);
    expect(screen.getByRole('button', { name: `Open connector ${press[0].id}` })).toHaveTextContent('Edit');
  });
});
