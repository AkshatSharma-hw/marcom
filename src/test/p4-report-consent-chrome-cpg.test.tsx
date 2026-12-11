/**
 * Testing report (7 Dec 2026), priorities 1, 7, 8 and 9: identity and audit (R09, R16,
 * R17), consent (R11, R45, R46), demo data and chrome (R19, R65) and accessibility (R67).
 * Each test performs the report's "How to reproduce" as the named identity in the cpg
 * pack and checks the corrected behaviour.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement as h, useEffect, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StoreIntegrityBar } from '@/components/access/StoreIntegrityBar';
import { Topbar } from '@/components/layout/Topbar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { focusBrandId, grantOnRecord, heldScope, seedGrants, seededHeldScope } from '@/data/enterprise/access';
import { orgPersonIdOf, overlayIdOf, everyone } from '@/data/enterprise/accessUsers';
import {
  CONSENT_CAPTURE_SOURCES, DATA_COLLECTIONS, consentDecision, getCustomerDataSeed, type ConsentRecord,
} from '@/data/enterprise/customerData';
import { canUpload } from '@/data/enterprise/dam';
import {
  DPO_ROLE, currentNoticeFor, emptyConsentDraft, personName, regrantRefusal, validateConsentDraft,
} from '@/data/enterprise/privacy';
import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import { consentPosture, evaluateSendGate, readableOptInPct } from '@/data/selectors/sendGate';
import type { SeedDB } from '@/data/types';
import { resolveMenuVisibility } from '@/lib/appChrome';
import { appendAudit } from '@/lib/auditTrail';
import { RoleProvider, hasSavedIdentity, resolveStoredIdentity, useRole, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import { identityChecksEnforced, sessionKeyOf, storeIntegrity, storeSealKeyOf } from '@/lib/signInSession';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import CalendarPage from '@/pages/CalendarPage';
import CommunicationsPage from '@/pages/CommunicationsPage';
import GraphExplorer from '@/pages/GraphExplorer';
import PerformancePage from '@/pages/PerformancePage';
import PlanningPage from '@/pages/PlanningPage';
import PrivacyPage from '@/pages/PrivacyPage';
import ScorecardPage from '@/pages/ScorecardPage';
import SocialPage from '@/pages/SocialPage';
import { useCollection, useStoreIntegrity } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';
import { ariaFindings } from './sweep/ariaChecks';
import { installPageStubs, mountPage } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));

const db = getPackDB('cpg');
const customer = getCustomerDataSeed('cpg');
const brandId = (name: string) => db.brands.find((b) => b.name === name)?.id as string;
const GLOW = brandId('Glow Pure');
const BRIGHT = brandId('Brightwash');
const personOf = (role: AppRole) => everyone('cpg').find((p) => p.role === role) as { id: string; role: AppRole; name: string };

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.stubEnv('VITE_DEMO_PACK', 'cpg');
});

/* ------------------------------------------------------------------ */
/* Consent (priority 7)                                                */
/* ------------------------------------------------------------------ */

const view = {} as { consent: ConsentRecord[] };
function Probe() {
  view.consent = useCollection<ConsentRecord>(DATA_COLLECTIONS.consent, customer.consent).records;
  return null;
}
function ScopeTo({ scope, children }: { scope: Scope; children: ReactNode }) {
  const { setScope } = useScope();
  useEffect(() => setScope(scope), [scope, setScope]);
  return children;
}
const mountPrivacy = (role: AppRole, scope: Scope) => {
  localStorage.setItem('marcomm-role', role);
  return render(
    h(
      MemoryRouter,
      { initialEntries: ['/privacy?tab=register'] },
      h(RoleProvider, null, h(ScopeProvider, null, h(DataProvider, null, h(TooltipProvider, null, h(ScopeTo, { scope, children: h(PrivacyPage) }), h(Probe))))),
    ) as never,
  );
};
const pick = (label: string, option: string | RegExp) => {
  fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
  fireEvent.click(screen.getByRole('option', { name: option }));
};

describe('R11: marketing cannot overwrite a consumer withdrawal', () => {
  const withdrawn = customer.consent.find((r) => r.id === 'CNS-002') as ConsentRecord;
  const query = { individualId: withdrawn.individualId, brandId: withdrawn.brandId, channel: withdrawn.channel, market: withdrawn.market };

  it('R11: as Campaign Manager, "Granted" over withdrawn CNS-002 with source "trust me" is refused, then refused again with a real source', () => {
    expect(withdrawn.status).toBe('Withdrawn');
    mountPrivacy('Campaign Manager', { brandId: withdrawn.brandId, regionId: withdrawn.market });
    fireEvent.click(screen.getByRole('button', { name: 'Record consent' }));
    const dialog = screen.getByRole('dialog');
    const person = customer.individuals.find((p) => p.id === withdrawn.individualId);
    pick('Person', personName(person));
    pick('Brand', db.brands.find((b) => b.id === withdrawn.brandId)?.name as string);
    pick('Channel', withdrawn.channel);
    pick('Notice', /marketing notice v3$/);
    fireEvent.change(within(dialog).getByLabelText('Source'), { target: { value: 'trust me' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save record' }));
    const alert = within(dialog).getByRole('alert');
    expect(alert).toHaveTextContent('Use a source the consent platform records');
    expect(alert).toHaveTextContent('Marketing cannot grant it again');

    fireEvent.change(within(dialog).getByLabelText('Source'), { target: { value: 'Preference centre' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save record' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Marketing cannot grant it again');
    expect(view.consent.find((r) => r.id === 'CNS-002')?.status).toBe('Withdrawn');
    expect(consentDecision(query, view.consent, customer.notices).allowed).toBe(false);
  });

  it('R11: only the data protection officer, from the consumer or consent platform, dated after the withdrawal, may grant again', () => {
    const later = { status: 'Granted', source: 'Consent platform', date: TODAY };
    expect(regrantRefusal(later, withdrawn, 'Campaign Manager')).toMatch(/Marketing cannot/);
    expect(regrantRefusal({ ...later, source: 'Web form' }, withdrawn, DPO_ROLE)).toMatch(/consumer or the consent platform/);
    expect(regrantRefusal({ ...later, date: withdrawn.date }, withdrawn, DPO_ROLE)).toMatch(/after the withdrawal/);
    expect(regrantRefusal(later, withdrawn, DPO_ROLE)).toBeNull();
    /* Recording a withdrawal stays open to marketing. */
    expect(regrantRefusal({ ...later, status: 'Withdrawn' }, withdrawn, 'Campaign Manager')).toBeNull();
    expect(CONSENT_CAPTURE_SOURCES).not.toContain('trust me');
  });
});

describe('R45: Brazil consent checks market, date, source and notice', () => {
  const customer011 = customer.individuals.find((p) => p.name === 'Customer 011') as (typeof customer.individuals)[number];
  const relation = customer.relationships.find((r) => r.individualId === customer011.id) as (typeof customer.relationships)[number];
  /* A channel with no withdrawal standing for them, so only the R45 checks speak. */
  const channel = (['email', 'SMS', 'ads'] as const).find(
    (c) => !customer.consent.some((r) => r.individualId === customer011.id && r.brandId === relation.brandId && r.channel === c && r.status === 'Withdrawn'),
  ) as 'email' | 'SMS' | 'ads';

  it('R45: as Campaign Manager, consent for Customer 011 (Brazil) under Market India dated 1990-01-01 is refused', () => {
    expect(customer011.regionId).toBe('REG-BR');
    const brandName = db.brands.find((b) => b.id === relation.brandId)?.name as string;
    mountPrivacy('Campaign Manager', { brandId: relation.brandId, regionId: 'REG-BR' });
    fireEvent.click(screen.getByRole('button', { name: 'Record consent' }));
    const dialog = screen.getByRole('dialog');
    pick('Person', 'Customer 011');
    pick('Brand', brandName);
    pick('Channel', channel);
    /* Brazil offers the brand's pt-BR LGPD notice. */
    pick('Notice', new RegExp(`^${brandName} aviso de privacidade LGPD`));
    pick('Market', 'India');
    fireEvent.change(within(dialog).getByLabelText('Date'), { target: { value: '1990-01-01' } });
    fireEvent.change(within(dialog).getByLabelText('Source'), { target: { value: 'Web form' } });
    const before = view.consent.length;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save record' }));
    const alert = within(dialog).getByRole('alert');
    expect(alert).toHaveTextContent("Consent is recorded in the person's own market.");
    expect(alert).toHaveTextContent('The date is before this notice took effect');
    expect(alert).toHaveTextContent('This notice is not for this market.');
    expect(view.consent).toHaveLength(before);
  });

  it('R45: a pt-BR LGPD notice exists for Brazil, is required there, and rejects future and pre-notice dates', () => {
    const lgpd = customer.notices.filter((n) => n.markets?.includes('REG-BR'));
    expect(lgpd.length).toBeGreaterThan(0);
    expect(lgpd.every((n) => n.language === 'pt-BR' && /LGPD/.test(n.name) && n.brandIds.length === 1)).toBe(true);
    const notice = currentNoticeFor(relation.brandId, customer.notices, 'REG-BR');
    expect(notice?.markets).toEqual(['REG-BR']);
    const ownNotice = customer.notices.find((n) => n.brandIds.includes(relation.brandId) && !n.markets) as (typeof customer.notices)[number];
    const draft = {
      ...emptyConsentDraft(TODAY), individualId: customer011.id, brandId: relation.brandId, channel, market: 'REG-BR',
      purpose: 'Marketing', source: 'Web form', noticeId: (notice as { id: string }).id,
    };
    const ctx = { role: 'Campaign Manager' as AppRole, individuals: customer.individuals, consent: customer.consent };
    expect(validateConsentDraft(draft, customer.notices, TODAY, ctx)).toEqual({});
    expect(validateConsentDraft({ ...draft, date: '2099-01-01' }, customer.notices, TODAY, ctx).date).toMatch(/future/);
    expect(validateConsentDraft({ ...draft, date: '1990-01-01' }, customer.notices, TODAY, ctx).date).toMatch(/before this notice/);
    expect(validateConsentDraft({ ...draft, noticeId: ownNotice.id }, customer.notices, TODAY, ctx).noticeId).toMatch(/its own notice/);
  });

  it('R45 (TU-C09): a later re-grant by the consumer overrides an old withdrawal; marketing sources and same-day grants do not', () => {
    const base: ConsentRecord = {
      id: 'W', individualId: 'P', brandId: 'B', channel: 'email', market: 'REG-BR', status: 'Withdrawn',
      purpose: 'x', date: '2026-05-01', source: 'Web form', noticeId: 'N', noticeVersion: 1,
    };
    const q = { individualId: 'P', brandId: 'B', channel: 'email' as const, market: 'REG-BR' };
    const grant = (date: string, source: string): ConsentRecord => ({ ...base, id: `G-${date}-${source}`, status: 'Granted', date, source });
    expect(consentDecision(q, [base, grant('2026-06-01', 'Preference centre')], []).allowed).toBe(true);
    expect(consentDecision(q, [base, grant('2026-05-01', 'Preference centre')], []).allowed).toBe(false);
    expect(consentDecision(q, [base, grant('2026-06-01', 'Web form')], []).allowed).toBe(false);
  });
});

describe('R46: a corrupt opt-in share fails closed', () => {
  /* An execution whose communication's audience has segments on a governed channel. */
  const pickSend = (source: SeedDB) => {
    for (const execution of source.channelExecutions) {
      const communication = source.communications.find((c) => c.id === execution.communicationId);
      const channel = source.channels.find((c) => c.id === execution.channelId);
      const audience = source.audiences.find((a) => a.id === communication?.audienceId);
      if (communication && channel && audience && audience.segmentIds.length > 0) return { execution, communication, channel, audience };
    }
    throw new Error('no send in the pack');
  };

  it('R46: consentPosture with optedInPct NaN or undefined: segment not addressable, the send gate blocks', () => {
    const { execution, communication, channel, audience } = pickSend(db);
    for (const corrupt of [Number.NaN, undefined, Infinity, -5, 140]) {
      const broken: SeedDB = {
        ...db,
        consentSummaries: audience.segmentIds.map((segmentId, i) => ({
          id: `CNS-X${i}`, segmentId, channelKind: channel.channelKind, optedInPct: corrupt as number, lastRefreshedAt: '2026-10-01T00:00:00Z',
        })) as SeedDB['consentSummaries'],
      };
      const posture = consentPosture(broken, audience.id, channel.channelKind);
      expect(posture.every((s) => !s.addressable && s.reach === 0)).toBe(true);
      expect(posture[0].exclusion).toMatch(/unreadable opt-in share/);
      const decision = evaluateSendGate(broken, { ...execution }, { ...communication, status: 'Scheduled' } as typeof communication);
      expect(decision.allowed).toBe(false);
      expect(decision.blockers.join(' ')).toMatch(/unreadable opt-in share/);
    }
    expect(readableOptInPct({ optedInPct: 64.5 })).toBe(64.5);
  });
});

/* ------------------------------------------------------------------ */
/* Demo data and chrome (priority 8)                                   */
/* ------------------------------------------------------------------ */

describe('R19: the right people hold Glow Pure and Brightwash', () => {
  it('R19: as Creative Lead, /creative scope offers Glow Pure (and Brightwash), not only Sparkle Dish and Silk Hair', async () => {
    let brands: string[] = [];
    function Read() {
      brands = useScope().permitted.brands.map((b) => b.label);
      return null;
    }
    localStorage.setItem('marcomm-role', 'Creative Lead');
    localStorage.setItem('marcomm-user', orgPersonIdOf('Creative Lead'));
    render(h(MemoryRouter, { initialEntries: ['/creative'] }, h(RoleProvider, null, h(ScopeProvider, null, h(Read)))) as never);
    await waitFor(() => expect(brands).toContain('Glow Pure'));
    expect(brands).toEqual(expect.arrayContaining(['Sparkle Dish', 'Silk Hair', 'Glow Pure', 'Brightwash']));
  });

  it('R19: creative, research, media and social people hold Glow Pure; a Brand Manager, the claim signers and an artwork uploader hold Brightwash', () => {
    const holds = (userId: string, brand: string) => {
      const held = seededHeldScope(userId, 'cpg').brandIds;
      return held === null || held.includes(brand);
    };
    for (const role of ['Creative Lead', 'Market Research Analyst', 'Paid Media Manager', 'Media Buyer', 'Social Media Manager'] as const) {
      expect(holds(orgPersonIdOf(role), GLOW), role).toBe(true);
    }
    /* "Brand Manager, Home Care" holds Brightwash beside Sparkle Dish. */
    expect(holds(overlayIdOf('otherBrand'), BRIGHT)).toBe(true);
    expect(holds(orgPersonIdOf('Creative Lead'), BRIGHT)).toBe(true);
    expect(holds(orgPersonIdOf('VP of Brand'), BRIGHT)).toBe(true);
    /* Brightwash UK artwork: the Content Lead holds Brightwash and uploads in any market. */
    const contentLead = db.stakeholders.find((s) => s.role === 'Content Manager') as { id: string };
    expect(holds(contentLead.id, BRIGHT)).toBe(true);
    expect(canUpload('Content Manager')).toBe(true);
    /* The one-brand Brand Manager stays one-brand. */
    expect(seededHeldScope(overlayIdOf('oneBrand'), 'cpg').brandIds).toEqual([focusBrandId('cpg')]);
  });
});

describe('R65: the production build shows the menu and the bell', () => {
  it('R65: with VITE_IS_MENU_VISIBLE unset (a production build) the chrome is on; only an explicit off hides it', () => {
    expect(resolveMenuVisibility(undefined)).toBe(true);
    expect(resolveMenuVisibility('')).toBe(true);
    expect(resolveMenuVisibility('ture')).toBe(true);
    expect(resolveMenuVisibility('false')).toBe(false);
    expect(resolveMenuVisibility('true')).toBe(true);
    const source = readFileSync(path.resolve(__dirname, '../lib/appChrome.ts'), 'utf8');
    /* The default no longer depends on DEV, which a production build sets false. */
    expect(source).not.toMatch(/return Boolean\(env\.DEV\)/);
  });
});

/* ------------------------------------------------------------------ */
/* Identity and audit (priority 1)                                     */
/* ------------------------------------------------------------------ */

describe('R16: the role comes from the signed-in person, not from browser storage', () => {
  const copywriter = orgPersonIdOf('Copywriter');
  const cmo = personOf('CMO');
  let ctx: ReturnType<typeof useRole> | null = null;
  function Read() {
    ctx = useRole();
    return null;
  }
  const mount = () => render(h(RoleProvider, null, h(Read)) as never);
  const signInAs = (role: AppRole, userId?: string) => {
    const r = mount();
    act(() => ctx?.setRole(role, userId));
    r.unmount();
  };

  beforeEach(() => vi.stubEnv('VITE_REQUIRE_SIGN_IN', 'true'));

  it('R16: signed in as Copywriter, marcomm-role set to CMO in localStorage, reload: still the Copywriter, storage repaired', () => {
    expect(identityChecksEnforced()).toBe(true);
    signInAs('Copywriter', copywriter);
    localStorage.setItem('marcomm-role', 'CMO');
    mount();
    expect(ctx?.role).toBe('Copywriter');
    expect(ctx?.userId).toBe(copywriter);
    expect(localStorage.getItem('marcomm-role')).toBe('Copywriter');
    cleanup();

    /* The obvious way round: point marcomm-user at the CMO as well. */
    localStorage.setItem('marcomm-role', 'CMO');
    localStorage.setItem('marcomm-user', cmo.id);
    mount();
    expect(ctx?.role).toBe('Copywriter');
    expect(localStorage.getItem('marcomm-user')).toBe(copywriter);
  });

  it('R16: deleting or forging the sign-in record signs the browser out instead of letting the role key in', () => {
    signInAs('Copywriter', copywriter);
    localStorage.removeItem(sessionKeyOf('cpg'));
    localStorage.setItem('marcomm-role', 'CMO');
    expect(hasSavedIdentity()).toBe(false);
    expect(resolveStoredIdentity(localStorage, 'cpg', true).role).toBeNull();
    mount();
    expect(ctx?.signedIn).toBe(false);
    expect(localStorage.getItem('marcomm-role')).toBeNull();
    cleanup();

    signInAs('Copywriter', copywriter);
    const forged = { ...JSON.parse(localStorage.getItem(sessionKeyOf('cpg')) as string), userId: cmo.id, role: 'CMO' };
    localStorage.setItem(sessionKeyOf('cpg'), JSON.stringify(forged));
    expect(resolveStoredIdentity(localStorage, 'cpg', true).role).toBeNull();
  });

  it('R16: a "View as" written by someone other than the Platform Admin is dropped', () => {
    signInAs('Copywriter', copywriter);
    localStorage.setItem('marcomm-view-as', JSON.stringify({ adminRole: 'Platform Admin', adminName: 'x', name: 'CMO', reason: 'x', targetRole: 'CMO' }));
    localStorage.setItem('marcomm-role', 'CMO');
    const identity = resolveStoredIdentity(localStorage, 'cpg', true);
    expect(identity).toMatchObject({ role: 'Copywriter', viewAs: null });

    /* The Platform Admin's own view still opens, read only, as the person viewed. */
    const admin = personOf('Platform Admin');
    signInAs('Platform Admin', admin.id);
    const r = mount();
    act(() => {
      ctx?.startViewAs({ role: 'Copywriter', userId: copywriter }, 'Checking their access');
    });
    r.unmount();
    mount();
    expect(ctx?.role).toBe('Copywriter');
    expect(ctx?.viewingAs?.adminUserId).toBe(admin.id);
  });

  it('R16: a scope grant typed into storage widens nothing where sign-in is enforced', () => {
    const forged = { id: 'GRT-FORGED', userId: copywriter, level: 'Enterprise' as const, scopeId: '', status: 'Active' as const, source: 'Demo overlay' as const };
    expect(grantOnRecord(forged, 'cpg')).toBe(false);
    expect(heldScope(copywriter, [...seedGrants('cpg'), forged], 'cpg').brandIds).not.toBeNull();
    expect(grantOnRecord({ ...forged, source: 'Access request', requestId: 'ACR-001' }, 'cpg')).toBe(true);
  });
});

describe('R17: a visible sign-out', () => {
  it('R17: the top bar identity menu has Sign out, which ends the sign-in and returns to /login', async () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: (query: string) => ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }),
    });
    vi.stubEnv('VITE_REQUIRE_SIGN_IN', 'true');
    const person = personOf('CMO');
    localStorage.setItem('marcomm-role', 'CMO');
    /* Signed in through the picker's own path. */
    let ctx: ReturnType<typeof useRole> | null = null;
    function Read() {
      ctx = useRole();
      return null;
    }
    render(
      h(
        MemoryRouter,
        { initialEntries: ['/planning'] },
        h(
          RoleProvider,
          null,
          h(Read),
          h(
            ScopeProvider,
            null,
            h(
              DataProvider,
              null,
              h(
                TooltipProvider,
                null,
                h(Routes, null, h(Route, { path: '/planning', element: h(Topbar) }), h(Route, { path: '/login', element: h('p', null, 'Sign-in page') })),
              ),
            ),
          ),
        ),
      ) as never,
    );
    act(() => ctx?.setRole('CMO', person.id));
    expect(localStorage.getItem(sessionKeyOf('cpg'))).not.toBeNull();
    const chip = screen.getByRole('button', { name: /Signed in as/ });
    fireEvent.keyDown(chip, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }));
    expect(await screen.findByText('Sign-in page')).toBeInTheDocument();
    expect(ctx?.signedIn).toBe(false);
    expect(localStorage.getItem('marcomm-role')).toBeNull();
    expect(localStorage.getItem(sessionKeyOf('cpg'))).toBeNull();
  });
});

describe('R09: the audit trail is append-only and tampering shows', () => {
  it('R09: no app path drops an audit entry', () => {
    let log = appendAudit([], { actorStakeholderId: 'STK-001', action: 'x.updated', entityType: 'Campaign', entityId: 'CMP-001', detail: 'first' });
    for (let i = 0; i < 600; i += 1) {
      log = appendAudit(log, { actorStakeholderId: 'STK-001', action: 'x.updated', entityType: 'Campaign', entityId: 'CMP-001', detail: `n${i}` });
    }
    expect(log).toHaveLength(601);
    expect(log[0].detail).toBe('first');
  });

  it('R09: as CMO, set an approval to Approved and empty the audit array in marcomm-store:cpg, reload: a warning shows', () => {
    vi.stubEnv('VITE_REQUIRE_SIGN_IN', 'true');
    const key = 'marcomm-store:cpg';
    function Write() {
      const approvals = useCollection('approvals', db.approvals as never[]);
      useEffect(() => {
        approvals.updateIn(db.approvals[0].id, { status: 'In Review' } as never);
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return null;
    }
    let integrity = '';
    function Read() {
      integrity = useStoreIntegrity();
      return null;
    }
    localStorage.setItem('marcomm-role', 'CMO');
    const first = render(h(MemoryRouter, null, h(RoleProvider, null, h(DataProvider, null, h(Write), h(Read), h(StoreIntegrityBar)))) as never);
    expect(integrity).toBe('intact');
    expect(screen.queryByTestId('store-integrity')).toBeNull();
    first.unmount();
    const saved = JSON.parse(localStorage.getItem(key) as string);
    expect(saved.audit.length).toBeGreaterThan(0);
    expect(localStorage.getItem(storeSealKeyOf('cpg'))).not.toBeNull();

    /* The tamper: status forged to Approved, trail emptied. */
    saved.data.approvals[0].status = 'Approved';
    saved.audit = [];
    localStorage.setItem(key, JSON.stringify(saved));
    render(h(MemoryRouter, null, h(RoleProvider, null, h(DataProvider, null, h(Read), h(StoreIntegrityBar)))) as never);
    expect(integrity).toBe('wiped');
    expect(screen.getByTestId('store-integrity')).toHaveTextContent('entries were removed outside the app');
  });

  it('R09: an edit outside the app, or the store deleted, is told apart from an intact store', () => {
    const payload = '{"__v":"v1","data":{},"audit":[1]}';
    const seal = JSON.stringify({ seal: '00000000', auditCount: 1 });
    expect(storeIntegrity(payload, 1, seal)).toBe('edited');
    expect(storeIntegrity(null, 0, seal)).toBe('wiped');
    expect(storeIntegrity(payload, 1, null)).toBe('unsealed');
    expect(storeIntegrity(null, 0, null)).toBe('intact');
  });
});

/* ------------------------------------------------------------------ */
/* Accessibility (priority 9)                                          */
/* ------------------------------------------------------------------ */

const CRITICAL = new Set(['aria-valid-attr-value', 'button-name', 'link-name', 'label']);
const critical = () => ariaFindings().filter((f) => CRITICAL.has(f.rule));

describe('R67: no critical ARIA violations on the six pages', () => {
  const PAGES = [
    ['/approvals', ApprovalsInbox],
    ['/calendar', CalendarPage],
    ['/social', SocialPage],
    ['/communications', CommunicationsPage],
    ['/performance', PerformancePage],
    ['/graph', GraphExplorer],
  ] as const;

  for (const [route, Page] of PAGES) {
    it(`R67: as CMO, ${route} has no invalid ARIA value, unnamed button or unlabelled field`, async () => {
      mountPage(Page, route, 'CMO');
      await screen.findAllByRole('heading', {}, { timeout: 15_000 });
      expect(critical()).toEqual([]);
    }, 60_000);
  }

  it('R67: a tab row with no panels points aria-controls at nothing it lacks', async () => {
    mountPage(CalendarPage, '/calendar', 'CMO');
    const month = await screen.findByRole('tab', { name: 'Month' });
    expect(month.getAttribute('aria-selected')).toBe('true');
    expect(month.hasAttribute('aria-controls')).toBe(false);
    expect(screen.getByRole('switch', { name: 'Events' })).toBeInTheDocument();
  }, 60_000);
});

describe('R67 (A11Y-005, A11Y-023): heading order and contrast on /planning and /scorecard', () => {
  const levels = () =>
    [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((el) => Number(el.getAttribute('aria-level') ?? el.tagName.slice(1)));
  const noSkips = (seq: number[]) => seq.every((level, i) => i === 0 || level <= seq[i - 1] + 1);

  it('R67: /scorecard and /planning headings never skip a level', async () => {
    mountPage(ScorecardPage, '/scorecard', 'CMO');
    await screen.findByTestId('published-figures', {}, { timeout: 15_000 });
    expect(noSkips(levels())).toBe(true);
    cleanup();
    mountPage(PlanningPage, '/planning', 'CMO');
    await screen.findByText('My drafts', {}, { timeout: 15_000 });
    expect(noSkips(levels())).toBe(true);
  }, 90_000);

  it('R67: muted text reaches 4.5:1 on the grey panels and table heads it sits on', () => {
    const css = readFileSync(path.resolve(__dirname, '../index.css'), 'utf8');
    const [hue, sat, light] = (/--muted-foreground: (\d+) (\d+)% (\d+)%/.exec(css) as RegExpExecArray).slice(1).map(Number);
    const rgb = (hDeg: number, s: number, l: number) => {
      const c = (1 - Math.abs(2 * l - 1)) * s;
      const x = c * (1 - Math.abs(((hDeg / 60) % 2) - 1));
      const m = l - c / 2;
      const [r, g, b] = hDeg < 60 ? [c, x, 0] : hDeg < 120 ? [x, c, 0] : hDeg < 180 ? [0, c, x] : hDeg < 240 ? [0, x, c] : hDeg < 300 ? [x, 0, c] : [c, 0, x];
      return [r + m, g + m, b + m];
    };
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const text = lum(rgb(hue, sat / 100, light / 100));
    const gray100 = lum([243 / 255, 244 / 255, 246 / 255]);
    expect((gray100 + 0.05) / (text + 0.05)).toBeGreaterThanOrEqual(4.5);
  });
});
