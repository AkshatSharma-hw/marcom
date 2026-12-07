/**
 * WF-006 on Meridian: the Hearth Tea crisis thread (CRI-002), walked as its Check reads.
 *
 *  - The Social Media Specialist watches Hearth Tea: its bell has the watch line and
 *    Escalations list the CRI-002 posts.
 *  - Every war-room member and each frozen send's owner has its line, and each member
 *    opens CRI-002 on /governance.
 *  - Legal clearance of COM-010 is requested by the Corporate Communications Lead, cleared
 *    by Claims Counsel in Approvals and lifted by the CMO: COM-010 reads Scheduled and the
 *    PR Manager, United States (its owner) is told.
 *  - CRI-002 is resolved with a note, then taken to its post-mortem; the stage strip follows.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GovernanceRoute } from '@/components/governance/GovernanceRoute';
import { NotificationPopover } from '@/components/marcomm/NotificationPopover';
import { routablePeople, seededHeldScope } from '@/data/enterprise/access';
import { orgPersonIdOf } from '@/data/enterprise/accessUsers';
import {
  LIFT_ROLE_REFUSAL,
  MOVE_INCIDENT_REFUSAL,
  REQUEST_CLEARANCE_ROLE_REFUSAL,
  clearanceDecidedNotices,
  clearanceFor,
  declarationNotices,
  freezeIncidentFor,
  incidentStepRefusal,
  liftPatches,
  liftQuestion,
  liftRefusal,
  requestClearanceRefusal,
  sendsToFreeze,
  warRoomFor,
} from '@/data/enterprise/crisis';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { Approval, ChannelExecution, Communication, CrisisIncident, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import type { AppRole } from '@/lib/rbac';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import CommunicationDetail from '@/pages/CommunicationDetail';
import GovernancePage from '@/pages/GovernancePage';
import ListeningPage from '@/pages/ListeningPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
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
const HT = db.brands.find((b) => b.name === 'Hearth Tea')?.id as string;
const US = db.regions.find((r) => r.code === 'US')?.id as string;
const CRI = db.crisisIncidents.find((i) => i.id === 'CRI-002') as CrisisIncident;
const COM_010 = db.communications.find((c) => c.id === 'COM-010') as Communication;

const corpComms = named('Corporate Communications Lead');
const cmo = named('Chief Marketing Officer');
const counsel = named('Claims Counsel');
const headOfBrand = named('Head of Brand');
const campaignManager = named('Campaign Manager, Meridian');
const prUs = named('PR Manager, United States');
const internal = named('Internal Communications Manager');
const prLead = named('PR Lead, Brazil');
const specialist = named('Social Media Specialist');
const contentLead = named('Content Lead');

const WAR_ROOM_LINE =
  'CRI-002 declared: Hearth Tea label claim complaints, US. Severity High. Holding statement CNT-026 is live. You are in the war room.';
const FROZEN_LINES: Record<string, { owner: string; line: string }> = {
  'COM-006': { owner: prUs.id, line: "Your send 'Autumn at the club: zero added sugar' (COM-006) was frozen under CRI-002: it leads with the claim under complaint." },
  'COM-009': { owner: prUs.id, line: "Your send 'Zero added sugar product page' (COM-009) was frozen under CRI-002: it leads with the claim under complaint." },
  'COM-010': { owner: prUs.id, line: "Your send 'Zero added sugar social burst' (COM-010) was frozen under CRI-002: it leads with the claim under complaint." },
  'COM-011': { owner: campaignManager.id, line: "Your send 'Zero added sugar email' (COM-011) was frozen under CRI-002: it leads with the claim under complaint." },
};
const COUNSEL_LINE = '4 Hearth Tea sends are frozen under CRI-002; legal clearance is needed before any can be released.';
const WATCH_LINE = 'CRI-002 is active: watch Hearth Tea mentions and escalate any new label claim posts.';

const signIn = (personId: string) => localStorage.setItem('marcomm-user', personId);
const bellOnly = () => null;
const openBell = () => fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
const comPage = () => (
  <Routes>
    <Route path="/communications/:id" element={<CommunicationDetail />} />
  </Routes>
);
const confirmDialog = () => within(screen.getByTestId('decision-confirm'));

describe('WF-006: the chain as rules', () => {
  it('runs on Meridian', () => {
    expect(activeDemoPackId()).toBe(PACK);
  });

  it('seats the CRI-002 war room warRoomFor assembles for Hearth Tea in the US, Campaign Manager included', () => {
    const room = warRoomFor({ people, declarerId: corpComms.id, brandId: HT, regionId: US, regions: db.regions });
    expect(room.leadId).toBe(corpComms.id);
    expect(room.memberIds).toEqual([corpComms.id, cmo.id, counsel.id, headOfBrand.id, prUs.id, internal.id, campaignManager.id]);
    expect([...CRI.warRoomStakeholderIds].sort()).toEqual([...room.memberIds].sort());
    expect(CRI.leadStakeholderId).toBe(corpComms.id);
  });

  it('gives the mentions watcher Hearth Tea while CRI-002 is open (LIST-003, Assumption)', () => {
    expect(specialist.id).toBe(orgPersonIdOf('Social Media Specialist'));
    expect(CRI.watcherStakeholderIds).toEqual([specialist.id]);
    expect(seededHeldScope(specialist.id, PACK).brandIds).toContain(HT);
    expect(specialist.brandIds).toContain(HT);
  });

  it('writes the owner, Claims Counsel, watcher and PR lead lines on a new declaration', () => {
    const sparkle = db.brands.find((b) => b.name === 'Sparkle Dish')?.id as string;
    const sends = sendsToFreeze(db, db.communications, db.channelExecutions, sparkle);
    const room = warRoomFor({ people, declarerId: corpComms.id, brandId: sparkle, regionId: US, regions: db.regions });
    const notices = declarationNotices({
      incident: { id: 'CRI-009', title: 'Label misprint', severity: 'High', warRoomStakeholderIds: room.memberIds },
      people,
      brandId: sparkle,
      brandName: 'Sparkle Dish',
      regionCode: 'US',
      frozen: sends,
      at: DEMO_NOW_ISO,
    });
    const lines = notices.map((n) => [n.recipientStakeholderId, n.message]);
    for (const c of sends) expect(lines).toContainEqual([c.ownerStakeholderId, `Your send '${c.subject}' (${c.id}) was frozen under CRI-009.`]);
    expect(lines).toContainEqual([counsel.id, '2 Sparkle Dish sends are frozen under CRI-009; legal clearance is needed before any can be released.']);
    expect(lines).toContainEqual([specialist.id, 'CRI-009 is active: watch Sparkle Dish mentions and escalate any new posts about it.']);
    expect(lines).toContainEqual([prLead.id, 'CRI-009 declared: Label misprint, US. Severity High.']);
  });

  it('finds the incident COM-010 is frozen under, and refuses clearance and release out of turn', () => {
    const incident = freezeIncidentFor(db, db.crisisIncidents, COM_010, db.channelExecutions);
    expect(incident?.id).toBe('CRI-002');
    expect(clearanceFor(db.approvals, 'COM-010', CRI)).toBeUndefined();

    expect(requestClearanceRefusal(contentLead, COM_010, incident, undefined)).toBe(REQUEST_CLEARANCE_ROLE_REFUSAL);
    expect(requestClearanceRefusal(prUs, COM_010, incident, undefined)).toBeNull();
    expect(requestClearanceRefusal(corpComms, COM_010, incident, undefined)).toBeNull();
    expect(requestClearanceRefusal(corpComms, COM_010, incident, { id: 'APR-099', status: 'Requested' })).toBe(
      'Legal clearance of COM-010 is already requested (APR-099).',
    );

    expect(liftRefusal(cmo, COM_010, incident, undefined)).toBe('COM-010 needs legal clearance under CRI-002 before the freeze can be lifted.');
    expect(liftRefusal(cmo, COM_010, incident, { id: 'APR-099', status: 'Requested' })).toBe('Claims Counsel has not cleared COM-010 yet (APR-099).');
    expect(liftRefusal(counsel, COM_010, incident, { id: 'APR-099', status: 'Approved' })).toBe(LIFT_ROLE_REFUSAL);
    expect(liftRefusal(prUs, COM_010, incident, { id: 'APR-099', status: 'Approved' })).toBe(LIFT_ROLE_REFUSAL);
    expect(liftRefusal(cmo, COM_010, incident, { id: 'APR-099', status: 'Approved' })).toBeNull();
    expect(liftRefusal(cmo, { id: 'COM-001' }, undefined, undefined)).toBe('COM-001 is not frozen under an incident.');

    expect(liftQuestion(COM_010, 'CRI-002', DEMO_NOW_ISO)).toBe('Resume COM-010 on Nov 1? It was frozen under CRI-002.');
    expect(liftPatches(COM_010, db.channelExecutions, DEMO_NOW_ISO).status).toBe('Scheduled');

    // A clearance sent back tells the requester; the owner already has the returned-work notice.
    const back = clearanceDecidedNotices({
      approval: { id: 'APR-099', requestedByStakeholderId: corpComms.id },
      decision: 'Changes Requested',
      comm: COM_010,
      deciderName: counsel.name,
      comment: 'Drop the label line',
      at: DEMO_NOW_ISO,
    });
    expect(back.map((n) => [n.recipientStakeholderId, n.message])).toEqual([
      [corpComms.id, `COM-010 was not cleared by ${counsel.name} (Changes Requested): Drop the label line.`],
    ]);
  });

  it('lets only the incident lead and the CMO resolve, with a note, and start the post-mortem after', () => {
    expect(incidentStepRefusal(campaignManager, CRI, 'resolve', 'Done')).toBe(MOVE_INCIDENT_REFUSAL);
    expect(incidentStepRefusal(counsel, CRI, 'resolve', 'Done')).toBe(MOVE_INCIDENT_REFUSAL);
    expect(incidentStepRefusal(corpComms, CRI, 'resolve', '  ')).toBe('A resolution note is needed.');
    expect(incidentStepRefusal(corpComms, CRI, 'resolve', 'Done')).toBeNull();
    expect(incidentStepRefusal(cmo, CRI, 'resolve', 'Done')).toBeNull();
    expect(incidentStepRefusal(corpComms, CRI, 'post-mortem')).toBe('CRI-002 has to be resolved before its post-mortem starts.');
    expect(incidentStepRefusal(corpComms, { ...CRI, status: 'Resolved' }, 'post-mortem')).toBeNull();
    expect(incidentStepRefusal(corpComms, { ...CRI, status: 'Resolved' }, 'resolve', 'Again')).toBe('CRI-002 is already Resolved.');
  });
});

describe('WF-006: walking the Check across the pages', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('step 1: the Social Media Specialist has the watch line and CRI-002 in Escalations', async () => {
    signIn(specialist.id);
    mountPage(ListeningPage, '/listening?tab=escalations', 'Social Media Specialist', <NotificationPopover />);
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Escalations/ }));
    fireEvent.click(screen.getByRole('tab', { name: /Escalations/ }));
    expect(await screen.findByText('Label claim complaints about Hearth Tea from club shoppers')).toBeInTheDocument();
    expect(screen.queryByText('No escalations in this scope')).toBeNull();

    openBell();
    const item = await screen.findByText(WATCH_LINE);
    // The line opens the escalations it asks the watcher to work.
    expect(item.closest('button')).not.toHaveAttribute('title');
  });

  it('step 2: every war-room member and each frozen-send owner has its line, and each member opens CRI-002', async () => {
    const roles = new Map<string, AppRole>(people.map((p) => [p.id, p.role as AppRole]));
    const expected = new Map<string, string[]>();
    const add = (id: string, line: string) => expected.set(id, [...(expected.get(id) ?? []), line]);
    for (const id of CRI.warRoomStakeholderIds) add(id, WAR_ROOM_LINE);
    for (const { owner, line } of Object.values(FROZEN_LINES)) add(owner, line);
    add(counsel.id, COUNSEL_LINE);
    add(prLead.id, 'CRI-002 declared: Hearth Tea label claim complaints, US. Severity High. Holding statement CNT-026 is live.');

    for (const [personId, lines] of expected) {
      signIn(personId);
      mountPage(bellOnly, '/', roles.get(personId) as AppRole, <NotificationPopover />);
      openBell();
      for (const line of lines) expect(await screen.findByText(line), `${personId}: ${line}`).toBeInTheDocument();
      cleanup();
    }

    // XC-017: the members outside the governance roles open their incident.
    for (const member of [headOfBrand, campaignManager, internal, prUs]) {
      signIn(member.id);
      mountPage(() => <GovernanceRoute><GovernancePage /></GovernanceRoute>, '/governance?incident=CRI-002', member.role as AppRole);
      expect(screen.queryByText('This area is restricted'), member.name).toBeNull();
      expect(screen.getByText('War room roster')).toBeInTheDocument();
      expect(screen.getByText('7 members')).toBeInTheDocument();
      cleanup();
    }
  });

  it('steps 5 to 7: clearance requested, cleared by Claims Counsel, lifted by the CMO; COM-010 reads Scheduled and its owner is told', async () => {
    /* 5. The Corporate Communications Lead asks for clearance on the frozen send. */
    signIn(corpComms.id);
    mountPage(comPage, '/communications/COM-010', 'Corporate Comms Manager');
    expect(screen.getByTestId('freeze-line')).toHaveTextContent('Frozen under CRI-002. Legal clearance: Waiting on legal clearance.');
    fireEvent.click(screen.getByRole('tab', { name: 'Delivery' }));
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Delivery' }));
    expect((await screen.findAllByText('Held (CRI-002)')).length).toBeGreaterThan(0);
    // The lift waits for Claims Counsel.
    fireEvent.click(screen.getByRole('button', { name: 'Lift freeze' }));
    expect(confirmDialog().getByRole('status')).toHaveTextContent('COM-010 needs legal clearance under CRI-002 before the freeze can be lifted.');
    expect(confirmDialog().getByRole('button', { name: 'Lift freeze' })).toBeDisabled();
    fireEvent.click(confirmDialog().getByRole('button', { name: 'Cancel' }));

    fireEvent.click(screen.getByRole('button', { name: 'Request legal clearance' }));
    expect(screen.getByText('Request legal clearance of COM-010?')).toBeInTheDocument();
    fireEvent.click(confirmDialog().getByRole('button', { name: 'Request clearance' }));
    await waitFor(() => expect(screen.getByTestId('freeze-line')).toHaveTextContent('Legal clearance: Clearance requested'));
    const request = storedRows<Approval>('approvals').find((a) => a.subjectId === 'COM-010' && a.workflowStageId === 'WFS-017');
    expect(request).toMatchObject({ status: 'Requested', approverStakeholderId: counsel.id, requestedByStakeholderId: corpComms.id });
    cleanup();

    /* 6. Claims Counsel finds it in the bell and in Approvals, and clears it. */
    signIn(counsel.id);
    mountPage(ApprovalsInbox, '/approvals', 'Legal/Compliance Reviewer', <NotificationPopover />);
    openBell();
    expect(
      await screen.findByText(`COM-010 Zero added sugar social burst needs legal clearance under CRI-002, requested by ${corpComms.name}.`),
    ).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Approve: Zero added sugar social burst' }));
    const decision = within(screen.getByRole('dialog'));
    const comment = decision.queryByLabelText(/^Comment/);
    if (comment) fireEvent.change(comment, { target: { value: 'Cleared: the corrected copy no longer leads with the claim.' } });
    fireEvent.click(decision.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(storedRows<Approval>('approvals').find((a) => a.id === request?.id)?.status).toBe('Approved'));
    // Cleared, not released: the send is still paused until the freeze is lifted.
    expect(storedRows<Communication>('communications').find((c) => c.id === 'COM-010')?.status ?? 'Paused').toBe('Paused');
    const cleared = storedRows<Notification>('notifications').filter((n) => n.message.startsWith('COM-010 was cleared by'));
    expect(cleared.map((n) => [n.recipientStakeholderId, n.message]).sort()).toEqual(
      [
        [corpComms.id, `COM-010 was cleared by ${counsel.name} on Oct 31, 2026.`],
        [prUs.id, `COM-010 was cleared by ${counsel.name} on Oct 31, 2026.`],
      ].sort(),
    );
    cleanup();

    /* 7. The CMO lifts the freeze. */
    signIn(cmo.id);
    mountPage(comPage, '/communications/COM-010', 'CMO');
    expect(screen.getByTestId('freeze-line')).toHaveTextContent(`Legal clearance: Cleared (${request?.id})`);
    expect(screen.queryByRole('button', { name: 'Request legal clearance' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Lift freeze' }));
    expect(screen.getByText('Resume COM-010 on Nov 1? It was frozen under CRI-002.')).toBeInTheDocument();
    fireEvent.click(confirmDialog().getByRole('button', { name: 'Lift freeze' }));
    await waitFor(() => expect(storedRows<Communication>('communications').find((c) => c.id === 'COM-010')?.status).toBe('Scheduled'));
    expect(screen.queryByTestId('freeze-line')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Lift freeze' })).toBeNull();
    // Its Nov 1 send is no longer held.
    const executions = storedRows<ChannelExecution>('channelExecutions').filter((x) => x.communicationId === 'COM-010');
    expect(executions.every((x) => x.status !== 'draft')).toBe(true);
    cleanup();

    /* The PR Manager, United States owns COM-010 and is told. */
    signIn(prUs.id);
    mountPage(comPage, '/communications/COM-010', 'PR Manager', <NotificationPopover />);
    expect(screen.getAllByText('Scheduled').length).toBeGreaterThan(0);
    openBell();
    expect(
      await screen.findByText(
        `COM-010 Zero added sugar social burst was released from the CRI-002 freeze by ${cmo.name}; it is scheduled for Nov 1, 2026.`,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(`COM-010 was cleared by ${counsel.name} on Oct 31, 2026.`)).toBeInTheDocument();
  });

  it('step 8: CRI-002 is resolved with a note, then taken to its post-mortem', async () => {
    const stageNow = () =>
      within(screen.getByRole('list', { name: 'Response stages for CRI-002' }))
        .getAllByRole('listitem')
        .find((li) => li.getAttribute('aria-current') === 'step');

    signIn(corpComms.id);
    mountPage(GovernancePage, '/governance?incident=CRI-002', 'Corporate Comms Manager');
    expect(stageNow()).toHaveTextContent('Active');
    fireEvent.click(screen.getByRole('button', { name: 'Move to Resolved' }));
    expect(screen.getByText('Move CRI-002 to Resolved?')).toBeInTheDocument();
    // The note is required.
    fireEvent.click(confirmDialog().getByRole('button', { name: 'Resolve' }));
    expect(storedRows<CrisisIncident>('crisisIncidents').find((i) => i.id === 'CRI-002')?.status ?? 'Active').toBe('Active');
    const NOTE = 'Label wording corrected on new stock; CS-2026-0412 answered';
    fireEvent.change(confirmDialog().getByLabelText('Resolution note (required)'), { target: { value: NOTE } });
    fireEvent.click(confirmDialog().getByRole('button', { name: 'Resolve' }));

    await waitFor(() => expect(stageNow()).toHaveTextContent('Resolved'));
    expect(storedRows<CrisisIncident>('crisisIncidents').find((i) => i.id === 'CRI-002')).toMatchObject({
      status: 'Resolved',
      resolvedAt: DEMO_NOW_ISO,
      resolutionNote: NOTE,
    });
    const told = storedRows<Notification>('notifications').filter((n) => n.message === `CRI-002 resolved: ${NOTE}.`);
    expect(told.map((n) => n.recipientStakeholderId).sort()).toEqual([...CRI.warRoomStakeholderIds].sort());

    fireEvent.click(screen.getByRole('button', { name: 'Start post-mortem' }));
    fireEvent.click(confirmDialog().getByRole('button', { name: 'Start post-mortem' }));
    await waitFor(() => expect(stageNow()).toHaveTextContent('Post-mortem'));
    expect(screen.queryByRole('button', { name: 'Start post-mortem' })).toBeNull();
    cleanup();

    // The Campaign Manager sits in the war room and reads it, but does not move it on.
    signIn(campaignManager.id);
    mountPage(() => <GovernanceRoute><GovernancePage /></GovernanceRoute>, '/governance?incident=CRI-002', 'Campaign Manager');
    expect(screen.getByText('War room roster')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move to Resolved' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Start post-mortem' })).toBeNull();
  });
});
