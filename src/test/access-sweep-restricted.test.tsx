/**
 * Restricted records stay masked on every page, not only on their own.
 *
 * Overall requirements, section 7: a Restricted communication shows its subject only
 * to the Corporate Comms Manager, the CMO, the Executive and the Platform Admin.
 * Everyone else sees "Restricted communication". A Restricted crisis incident's title
 * is masked the same way, for a read set that adds the Legal/Compliance Reviewer.
 *
 * The communications pages and the crisis page applied that from the start. The rule
 * is about the record, though, and a record surfaces wherever something refers to it:
 * an approval raised on it, the campaign it belongs to, an event, the lifecycle
 * pipeline, an audit line, a notification. Each of those drew the real subject. So
 * this sweep does not test the pages that are known to mask. It opens every route
 * and every tab as roles outside the read set and fails on the name appearing
 * anywhere.
 *
 * Two of the default pack's five Restricted communications share their subject with
 * a content item of the same title ("Volt5 battery-safety holding statement", "H1
 * results investor letter"). A content title is a different field, on a different
 * record, and the requirements state no masking rule for it, so those two subjects
 * are left out here: Content studio would report them for a reason this rule does
 * not cover.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getPackDB } from '@/data/seed';
import type { AppRole } from '@/data/types';

import { findLeaks, installDomStubs, loadApp, mountRoute } from './sweep/harness';
import { LIST_ROUTES } from './sweep/routes';

const PACK = 'default';
const COMMUNICATION_READERS: readonly AppRole[] = ['Corporate Comms Manager', 'CMO', 'Executive', 'Platform Admin'];
const INCIDENT_READERS: readonly AppRole[] = [...COMMUNICATION_READERS, 'Legal/Compliance Reviewer'];

/* Roles outside one or both read sets that reach the most pages between them. */
const ROLES: readonly AppRole[] = ['Campaign Manager', 'PR Manager', 'Brand Manager', 'Legal/Compliance Reviewer'];

const db = getPackDB(PACK);
const contentTitles = new Set(db.contents.map((c) => c.title));
const restrictedComms = db.communications.filter((c) => c.classification === 'Restricted');
const subjects = restrictedComms.map((c) => c.subject).filter((subject) => !contentTitles.has(subject));
const incidentTitles = db.crisisIncidents.filter((i) => i.classification === 'Restricted').map((i) => i.title);

/* The records' own pages, and the pages of what refers to them. */
const restrictedIds = new Set(restrictedComms.map((c) => c.id));
const activityIds = new Set(restrictedComms.flatMap((c) => (c.campaignActivityId ? [c.campaignActivityId] : [])));
const campaignIds = new Set(db.campaignActivities.filter((a) => activityIds.has(a.id)).map((a) => a.campaignId));
const DETAIL_ROUTES: string[] = [
  ...restrictedComms.map((c) => `/communications/${c.id}`),
  ...db.approvals.filter((a) => a.subjectEntity === 'Communication' && restrictedIds.has(a.subjectId)).map((a) => `/approvals/${a.id}`),
  ...[...campaignIds].map((id) => `/campaigns/${id}`),
  ...db.events.filter((e) => e.campaignId !== undefined && campaignIds.has(e.campaignId)).map((e) => `/events/${e.id}`),
];
const ROUTES = [...LIST_ROUTES, ...DETAIL_ROUTES];

describe('the pack holds what this sweep looks for', () => {
  it('has Restricted communications and a Restricted incident to mask', () => {
    // If the seed loses them, every case below would pass without checking anything.
    expect(subjects.length).toBeGreaterThanOrEqual(3);
    expect(incidentTitles.length).toBeGreaterThanOrEqual(1);
    expect(DETAIL_ROUTES.length).toBeGreaterThan(restrictedComms.length);
  });
});

describe(`Restricted names stay masked on every route, ${PACK} pack`, () => {
  let app: Awaited<ReturnType<typeof loadApp>>;

  beforeAll(async () => {
    installDomStubs();
    app = await loadApp(PACK);
  }, 60_000);

  afterAll(() => {
    localStorage.clear();
  });

  describe.each(ROLES.map((role) => [role]))('%s', (role) => {
    const forbidden = [
      ...(COMMUNICATION_READERS.includes(role) ? [] : subjects),
      ...(INCIDENT_READERS.includes(role) ? [] : incidentTitles),
    ];

    it.each(ROUTES.map((route) => [route]))('%s', async (route) => {
      localStorage.clear();
      localStorage.setItem('marcomm-role', role);
      if (!app.rbac.canReachPath(role, route)) return;
      const { texts, crashed } = await mountRoute(app.App, route, true);
      expect(crashed).toBe(false);
      const offences = texts.flatMap(({ tab, text }) =>
        findLeaks(text, forbidden, []).map((leak) => `${route} [${tab}] shows "${leak.name}": ...${leak.context.trim()}...`),
      );
      expect(offences).toEqual([]);
    }, 60_000);
  });
});
