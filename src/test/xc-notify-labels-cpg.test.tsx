/**
 * XC-001 and XC-012 on Meridian, as one refactor.
 *
 *  - XC-001: the bell's routes are one declarative table in src/lib/notify.ts. Rows keep the
 *    order the if-chain had, so a narrower prefix still wins over the wider one it starts with;
 *    `notify()` builds a record the same way for every writer and `notifyEach()` never tells the
 *    actor. (The table was checked against the old chain for every prefix, entity, role and
 *    war-room seat before the chain was removed; the bell tests in the notification suites pass
 *    unchanged.)
 *  - XC-012: `labelOf` names a record, `auditSentence` writes an audit row as one sentence, and
 *    `ruleText` reads a segment rule by name. Governance's Audit trail and incident timeline,
 *    the Approvals focus button and the segment rules on /stp and /audiences use them.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import { getEnterpriseDB } from '@/data/enterprise';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { AppRole, Notification } from '@/data/types';
import { diffFields } from '@/lib/auditTrail';
import { auditSentence, labelOf, labelOfId, ruleText } from '@/lib/labels';
import { noticeRoute, noticeRoutes, notify, notifyEach } from '@/lib/notify';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import AudiencesPage from '@/pages/AudiencesPage';
import GovernancePage from '@/pages/GovernancePage';
import { installPageStubs, mountPage } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 120_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const named = (prefix: string) => {
  const found = people.find((p) => p.name.startsWith(prefix));
  if (!found) throw new Error(`No ${prefix} in ${PACK}`);
  return found;
};
const cmo = named('Chief Marketing Officer');
const headOfBrand = named('Head of Brand');
const corpComms = named('Corporate Communications Lead');
const homeCareNode = getEnterpriseDB(PACK).cascadeNodes.find((n) => n.id === 'CAS-BU-HC')!;
const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? id;

const signIn = (personId: string) => localStorage.setItem('marcomm-user', personId);
const openTab = (name: RegExp) => {
  const tab = screen.getByRole('tab', { name });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
};
const runtimeAudit = (entries: { id: string; actor: string; action: string; entityType: string; entityId: string; detail: string }[]) =>
  localStorage.setItem(
    `marcomm-store:${PACK}`,
    JSON.stringify({
      __v: 'v1',
      data: {},
      audit: entries.map((e) => ({
        id: e.id, actorStakeholderId: e.actor, action: e.action, entityType: e.entityType, entityId: e.entityId,
        at: DEMO_NOW_ISO, detail: e.detail, createdAt: DEMO_NOW_ISO, updatedAt: DEMO_NOW_ISO,
      })),
    }),
  );
/* The detail exactly as the store writes it (DataStore.logMutation). */
const ownerDetail = `Created strategy.cascadeOwners CAS-BU-HC. ${diffFields({}, { id: 'CAS-BU-HC', ownerStakeholderId: headOfBrand.id })}`;
const declareDetail = `Created crisisIncident CRI-003. ${diffFields({}, {
  id: 'CRI-003', title: 'Label misprint', affectedBrandIds: ['BRD-001'], createdAt: DEMO_NOW_ISO, updatedAt: DEMO_NOW_ISO,
})}`;

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});
afterEach(cleanup);

describe('XC-001: one routing table and one way to build a bell item', () => {
  const item = (id: string, subjectEntity: Notification['subjectEntity'] = 'Campaign', subjectId = 'CMP-001') =>
    notify({ id, to: cmo.id, subjectEntity, subjectId, message: 'm' });

  it('notify() stamps the demo clock, unread, as an assignment unless told otherwise', () => {
    expect(item('NTF-X-1')).toEqual({
      id: 'NTF-X-1', recipientStakeholderId: cmo.id, notifKind: 'assignment', subjectEntity: 'Campaign', subjectId: 'CMP-001',
      message: 'm', read: false, at: DEMO_NOW_ISO, createdAt: DEMO_NOW_ISO, updatedAt: DEMO_NOW_ISO,
    });
    const at = '2026-10-30T09:00:00Z';
    expect(notify({ id: 'NTF-X-2', to: cmo.id, subjectEntity: 'Budget', subjectId: 'B', message: 'm', kind: 'approval-due', at }))
      .toMatchObject({ notifKind: 'approval-due', at, createdAt: at, updatedAt: at });
  });

  it('notifyEach() tells each person once and never the actor', () => {
    const sent = notifyEach([cmo.id, headOfBrand.id, cmo.id, undefined, corpComms.id], corpComms.id, (to) => `NTF-T-CMP-001-${to}`, {
      subjectEntity: 'Campaign', subjectId: 'CMP-001', message: 'Sent on',
    });
    expect(sent.map((n) => n.recipientStakeholderId)).toEqual([cmo.id, headOfBrand.id]);
    expect(sent.map((n) => n.id)).toEqual([`NTF-T-CMP-001-${cmo.id}`, `NTF-T-CMP-001-${headOfBrand.id}`]);
  });

  it('keeps the order constraints: a narrower prefix wins over the wider one it starts with', () => {
    const rows = noticeRoutes().flatMap((r) => r.prefix);
    const before = (narrow: string, wide: string) => expect(rows.indexOf(narrow), `${narrow} before ${wide}`).toBeLessThan(rows.indexOf(wide));
    before('NTF-CHN-SPL-', 'NTF-CHN-');
    before('NTF-CHN-REG-', 'NTF-CHN-');
    before('NTF-PLN-ASK-', 'NTF-PLN-');
    before('NTF-ADT-ASK-', 'NTF-ADT-');
    before('NTF-ADT-INV-', 'NTF-ADT-');
    before('NTF-ADT-UPL-', 'NTF-ADT-');
    before('NTF-NUDGE-EXE-', 'NTF-NUDGE-');
    before('NTF-LSM-SND-', 'NTF-LSM-PUB-');

    expect(noticeRoute(item('NTF-CHN-SPL-1'), 'CMO')).toBe('/channels?tab=split');
    expect(noticeRoute(item('NTF-CHN-REG-1'), 'CMO')).toBe('/channels?tab=register');
    expect(noticeRoute(item('NTF-CHN-APR-1'), 'CMO')).toBe('/approval-governance?tab=chains');
    expect(noticeRoute(item('NTF-PLN-ASK-1'), 'CMO')).toBe('/approvals');
    expect(noticeRoute(item('NTF-PLN-LINE-1'), 'CMO')).toBe('/planning');
    expect(noticeRoute(item('NTF-NUDGE-EXE-1', 'Approval', 'EXA-1'), 'CMO')).toBe('/execution?tab=approvals');
    expect(noticeRoute(item('NTF-NUDGE-APR-002', 'Approval', 'APR-002'), 'CMO')).toBe('/approvals?focus=APR-002');
  });

  it('a row the role cannot open steps aside or stops, as the chain did', () => {
    /* NTF-ARQ- opens the requests for whoever has Roles & access, and My access for anyone else. */
    expect(noticeRoute(item('NTF-ARQ-1'), 'Platform Admin')).toBe('/access?tab=requests');
    expect(noticeRoute(item('NTF-ARQ-1'), 'Agency User')).toBe('/my-access');
    /* No prefix row: the subject's own page. A war-room seat opens its incident. */
    expect(noticeRoute(item('NTF-OTHER-1', 'Campaign', 'CMP-005'), 'Agency User')).toBe('/campaigns/CMP-005');
    expect(noticeRoute(item('NTF-CRI-1', 'CrisisIncident', 'CRI-002'), 'Agency User', new Set(['CRI-002']))).toBe('/governance?incident=CRI-002');
    expect(noticeRoute(item('NTF-OTHER-1', 'Budget', 'B-1'), 'CMO')).toBeNull();
  });
});

describe('XC-012: records by name, audit rows as one sentence', () => {
  it('labelOf names people, brands, personas, segments, regions and approvals; an unknown id stays an id', () => {
    expect(labelOf('Stakeholder', headOfBrand.id, db)).toBe(headOfBrand.name);
    expect(labelOf('Brand', 'BRD-001', db)).toBe('Sparkle Dish');
    expect(labelOf('CustomerPersona', 'PER-001', db)).toBe('Time-pressed household cook');
    expect(labelOf('Segment', 'SEG-001', db)).toBe('Time-pressed household cooks, UK and US');
    expect(labelOf('Region', 'REG-IN', db)).toBe('India');
    expect(labelOf('CascadeNode', 'CAS-BU-HC', db)).toBe('Home Care');
    const approval = db.approvals.find((a) => a.id === 'APR-011')!;
    expect(labelOf('Approval', 'APR-011', db)).toBe(labelOf(approval.subjectEntity, approval.subjectId, db));
    expect(labelOfId('PER-002', db)).toBe('Ingredient-conscious shopper');
    expect(labelOf('Brand', 'BRD-999', db)).toBe('BRD-999');
    /* The organizational structure's people too, though they are not seed rows. */
    expect(labelOf('Stakeholder', homeCareNode.ownerStakeholderId, db)).toBe(nameOf(homeCareNode.ownerStakeholderId));
    expect(nameOf(homeCareNode.ownerStakeholderId)).not.toBe(homeCareNode.ownerStakeholderId);
  });

  it('an owner change reads "Owner changed | Home Care target | <actor> changed the owner from <old> to <new>"', () => {
    const line = auditSentence({ action: 'strategy.cascadeOwners.created', entityType: 'AuditRecord', entityId: 'CAS-BU-HC', detail: ownerDetail, actorName: cmo.name }, db);
    expect(line).toEqual({
      what: 'Owner changed',
      record: 'Home Care target',
      sentence: `${cmo.name} changed the owner from ${nameOf(homeCareNode.ownerStakeholderId)} to ${headOfBrand.name}`,
    });
    expect(line.sentence).not.toMatch(/STK-|ownerStakeholderId|→/);
  });

  it('a declared incident reads "Incident declared by <actor>", and an update names the field and values', () => {
    expect(auditSentence({ action: 'create', entityType: 'CrisisIncident', entityId: 'CRI-003', detail: declareDetail, actorName: corpComms.name }, db))
      .toMatchObject({ what: 'Incident declared', sentence: `Incident declared by ${corpComms.name}` });
    const update = `Updated crisisIncident CRI-002. ${diffFields({ status: 'Active', updatedAt: 'a' }, { status: 'Resolved', updatedAt: 'b' })}`;
    expect(auditSentence({ action: 'update', entityType: 'CrisisIncident', entityId: 'CRI-002', detail: update, actorName: corpComms.name }, db)).toEqual({
      what: 'Status changed',
      record: db.crisisIncidents.find((i) => i.id === 'CRI-002')!.title,
      sentence: `${corpComms.name} changed the status from Active to Resolved`,
    });
  });

  it('a seeded row keeps its prose and gains a headline and the record name', () => {
    const seeded = db.auditRecords.find((r) => r.action === 'campaign.approved' && r.entityId === 'CMP-001')!;
    expect(auditSentence({ ...seeded, actorName: 'x' }, db)).toEqual({
      what: 'Campaign approved',
      record: db.campaigns.find((c) => c.id === 'CMP-001')!.name,
      sentence: seeded.detail,
    });
    expect(auditSentence({ action: 'crisis.declared', entityType: 'CrisisIncident', entityId: 'CRI-002', detail: 'x', actorName: 'y' }, db).what).toBe('Incident declared');
  });

  it('segment rules read by name', () => {
    expect(ruleText('persona = PS-004 AND account.shared = true', db)).toBe(`Persona: ${labelOf('CustomerPersona', 'PER-004', db)}; account shared`);
    expect(ruleText('persona = PS-001 AND market IN (GB, US) AND marketing.consent = true', db))
      .toBe('Persona: Time-pressed household cook; Markets: United Kingdom, United States; marketing consent');
    expect(ruleText('persona = PS-006 AND market = IN AND tier.affinity = premium', db))
      .toBe(`Persona: ${labelOf('CustomerPersona', 'PER-006', db)}; Market: India; tier affinity: premium`);
    expect(labelOf('CustomerPersona', 'PER-006', db)).not.toBe('PER-006');
  });

  it('on /governance > Audit trail the owner change is one sentence; the id is secondary text only', () => {
    runtimeAudit([{ id: 'ADT-RT-0001', actor: cmo.id, action: 'AuditRecord.created', entityType: 'AuditRecord', entityId: 'CAS-BU-HC', detail: ownerDetail }]);
    signIn(cmo.id);
    mountPage(GovernancePage, '/governance', 'CMO');
    openTab(/Audit trail/);
    const row = screen.getAllByText((_, el) => el?.tagName === 'TR' && (el.textContent ?? '').includes('Home Care target'))[0];
    expect(within(row).getByText('Owner changed')).toBeInTheDocument();
    expect(within(row).getByText('Home Care target')).toBeInTheDocument();
    expect(within(row).getByText(`${cmo.name} changed the owner from ${nameOf(homeCareNode.ownerStakeholderId)} to ${headOfBrand.name}`)).toBeInTheDocument();
    expect(within(row).getByText('· CAS-BU-HC')).toHaveClass('font-mono', 'text-xs');
    expect(row.textContent).not.toMatch(/ownerStakeholderId|STK-|AuditRecord\.create|→/);
  });

  it('the incident timeline reads "Incident declared by …", not the stored diff', () => {
    runtimeAudit([{ id: 'ADT-RT-0001', actor: corpComms.id, action: 'crisisIncident.created', entityType: 'CrisisIncident', entityId: 'CRI-002', detail: declareDetail.replace(/CRI-003/g, 'CRI-002') }]);
    signIn(corpComms.id);
    mountPage(GovernancePage, '/governance?incident=CRI-002', 'Corporate Comms Manager');
    const feed = screen.getByTestId('incident-feed');
    expect(within(feed).getByText(`Incident declared by ${corpComms.name}`)).toBeInTheDocument();
    expect(feed.textContent).not.toMatch(/affectedBrandIds|createdAt: |→/);
  });

  it('on /audiences the segment criteria read by name, the rule kept on hover', async () => {
    signIn(cmo.id);
    localStorage.setItem('marcomm-scope', JSON.stringify({}));
    mountPage(AudiencesPage, '/audiences', 'CMO');
    fireEvent.mouseDown(await screen.findByRole('tab', { name: /^Segments/ }));
    const text = 'Persona: Time-pressed household cook; Markets: United Kingdom, United States; marketing consent';
    const cell = (await screen.findAllByText(text))[0];
    expect(cell).toHaveAttribute('title', 'persona = PS-001 AND market IN (GB, US) AND marketing.consent = true');
    expect(screen.queryByText(/persona = PS-/)).toBeNull();
  });
});

describe('XC-012 on Approvals', () => {
  it('the focus button on a decided approval names the item, its id small after it', async () => {
    const decided = db.approvals.find((a) => a.id === 'APR-009')!;
    expect(decided.status).toBe('Rejected');
    signIn(cmo.id);
    mountPage(ApprovalsInbox, '/approvals?focus=APR-009', 'CMO' as AppRole);
    const link = await screen.findByRole('link', { name: new RegExp(`^Open ${labelOf('Approval', 'APR-009', db)}`) });
    expect(link).toHaveAttribute('href', '/approvals/APR-009');
    expect(within(link).getByText('APR-009')).toHaveClass('font-mono');
  });
});
