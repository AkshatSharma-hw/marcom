/**
 * LIST-004 on Meridian. Edit and Delete on a listening query show only when every brand on
 * it is held; shared category queries are the CMO's and the Social Media Manager's. A
 * delete takes its alert rules with it, writes the query log and tells the Social Media
 * Manager and the Brand Manager of each brand on the query.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import {
  SHARED_QUERY_NOTE, canManageQuery, deleteQuery, getListeningSeed, linkedRulesLine, queryChangeRefusal,
  type AlertRule, type ListeningQuery,
} from '@/data/enterprise/listening';
import { getPackDB } from '@/data/seed';
import type { Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import type { AppRole } from '@/lib/rbac';
import ListeningPage from '@/pages/ListeningPage';
import { useAuditRecords, useCollection } from '@/store/DataStore';
import { installPageStubs, mountPage } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const seed = getListeningSeed(PACK);
const people = routablePeople(PACK);
const personNamed = (name: string) => people.find((p) => p.name === name)!;
const queryNamed = (name: string) => seed.queries.find((q) => q.name === name) as ListeningQuery;

const SPECIALIST = personNamed('Social Media Specialist, Meridian');
const MANAGER = personNamed('Social Media Manager, Meridian');
const HOME_CARE_BM = personNamed('Brand Manager, Home Care');
const BEAUTY_BM = personNamed('Brand Manager, Beauty & Personal Care');
const HOME_CARE = queryNamed('Home care category');
const BEAUTY_TEA = queryNamed('Beauty and tea category');
const SPARKLE = queryNamed('Sparkle Dish brand mentions');
const SILK = queryNamed('Silk Hair brand mentions');

const view = {} as { queries: ListeningQuery[]; rules: AlertRule[]; notifications: Notification[]; log: string[] };
function Probe() {
  view.queries = useCollection<ListeningQuery>('listening.queries', seed.queries).records;
  view.rules = useCollection<AlertRule>('listening.alertRules', seed.alertRules).records;
  view.notifications = useCollection<Notification>('notifications', db.notifications).records;
  view.log = useAuditRecords().map((r) => r.detail);
  return null;
}

const mount = (role: AppRole) => mountPage(ListeningPage, '/listening?tab=queries', role, <Probe />);

describe('LIST-004: who changes a listening query on Meridian', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('runs on Meridian, with the shared queries and people the entry names', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect([HOME_CARE, BEAUTY_TEA].map((q) => q.kind)).toEqual(['category', 'category']);
    expect(SPARKLE.kind).toBe('brand');
    /* On this pack Sparkle Dish carries two rules and Silk Hair one, so both wordings show. */
    expect(seed.alertRules.filter((r) => r.queryId === SPARKLE.id)).toHaveLength(2);
    expect(seed.alertRules.filter((r) => r.queryId === SILK.id)).toHaveLength(1);
  });

  it('holds the right in the rule: every brand held, and shared queries for the CMO and the Social Media Manager', () => {
    const role = SPECIALIST.role as AppRole;
    expect(canManageQuery(role, SPECIALIST.brandIds, HOME_CARE)).toBe(false);
    expect(canManageQuery(role, SPECIALIST.brandIds, BEAUTY_TEA)).toBe(false);
    expect(queryChangeRefusal(role, SPECIALIST.brandIds, HOME_CARE)).toBe(`${SHARED_QUERY_NOTE}.`);
    expect(canManageQuery(role, SPECIALIST.brandIds, SPARKLE)).toBe(true);
    /* A one-brand manager no longer edits a shared query that lists its brand. */
    expect(canManageQuery('Brand Manager', HOME_CARE_BM.brandIds, HOME_CARE)).toBe(false);
    expect(canManageQuery('PR Manager', [SPARKLE.brandIds[0]], { kind: 'competitor', brandIds: [...SPARKLE.brandIds, 'OTHER'] })).toBe(false);
    expect(canManageQuery('CMO', [], HOME_CARE)).toBe(true);
    expect(canManageQuery(MANAGER.role as AppRole, MANAGER.brandIds, HOME_CARE)).toBe(true);
  });

  it('refuses a delete in the rule, and tells the Social Media Manager and each Brand Manager of one that goes ahead', () => {
    const refused = deleteQuery({ role: SPECIALIST.role as AppRole, actor: SPECIALIST, query: HOME_CARE, rules: seed.alertRules, people });
    expect(refused).toEqual({ ok: false, reason: `${SHARED_QUERY_NOTE}.` });

    const done = deleteQuery({ role: 'CMO', actor: personNamed('Chief Marketing Officer, Meridian'), query: HOME_CARE, rules: seed.alertRules, people });
    expect(done.ok).toBe(true);
    if (done.ok === false) return;
    const told = done.notices.map((n) => n.recipientStakeholderId);
    expect(told).toContain(MANAGER.id);
    expect(told).toContain(HOME_CARE_BM.id);
    expect(done.logLine).toBe('Chief Marketing Officer, Meridian deleted query Home care category on Oct 31, 2026');
  });

  it('reads the linked-rule line in the singular and the plural', () => {
    expect(linkedRulesLine(1)).toBe('1 alert rule depends on this query and is deleted with it');
    expect(linkedRulesLine(3)).toBe('3 alert rules depend on this query and are deleted with it');
  });

  it('shows the Social Media Specialist no Edit or Delete on the shared queries, and both on Sparkle Dish brand mentions', () => {
    mount('Social Media Specialist' as AppRole);
    for (const q of [HOME_CARE, BEAUTY_TEA]) {
      expect(screen.queryByRole('button', { name: `Edit ${q.name}` }), q.name).toBeNull();
      expect(screen.queryByRole('button', { name: `Delete ${q.name}` }), q.name).toBeNull();
    }
    expect(screen.getAllByText(SHARED_QUERY_NOTE).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('button', { name: `Edit ${SPARKLE.name}` })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Delete ${SPARKLE.name}` })).toBeInTheDocument();
  });

  it('lets the Social Media Manager delete a brand query, and the Brand Manager hears of it', () => {
    mount('Social Media Manager' as AppRole);
    fireEvent.click(screen.getByRole('button', { name: `Delete ${SPARKLE.name}` }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('2 alert rules depend on this query and are deleted with it');
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));

    fireEvent.click(screen.getByRole('button', { name: `Delete ${SILK.name}` }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('1 alert rule depends on this query and is deleted with it');
    fireEvent.change(within(dialog).getByLabelText('Type the name to confirm'), { target: { value: SILK.name } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    expect(view.queries.some((q) => q.id === SILK.id)).toBe(false);
    expect(view.rules.some((r) => r.queryId === SILK.id)).toBe(false);
    expect(view.log).toContain(`${MANAGER.name} deleted query ${SILK.name} on Oct 31, 2026`);

    const rule = seed.alertRules.find((r) => r.queryId === SILK.id)!;
    const notice = view.notifications.find((n) => n.recipientStakeholderId === BEAUTY_BM.id && n.id.startsWith('NTF-LQD-'));
    expect(notice?.message).toBe(`${MANAGER.name} deleted the listening query '${SILK.name}' and its alert rule '${rule.name}' on Oct 31, 2026.`);
    expect(view.notifications.some((n) => n.recipientStakeholderId === MANAGER.id && n.id.startsWith('NTF-LQD-'))).toBe(false);
  });
});
