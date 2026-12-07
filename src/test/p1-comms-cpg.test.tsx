/**
 * Meridian P1/P2 batch, Communications (COMM-001 to COMM-010), proved as each Check reads.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NotificationPopover } from '@/components/marcomm/NotificationPopover';
import { routablePeople } from '@/data/enterprise/access';
import {
  SUBJECT_MAX,
  activeIncidentFor,
  audienceAfterTypeChange,
  audiencesForType,
  brandForAudience,
  classificationForType,
  disclosureMismatch,
  draftCommunicationBody,
  newCommDefaults,
  nextMajorVersion,
  rescheduleConflict,
} from '@/data/enterprise/commsRules';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import { agencyBlockerView, blockerFor, blockerSummary } from '@/data/selectors/blockerSelectors';
import type { ChannelExecution, Communication, ContentVersion, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { canDo } from '@/lib/rbac';
import CommunicationDetail from '@/pages/CommunicationDetail';
import CommunicationsPage from '@/pages/CommunicationsPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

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
const comm = (id: string) => db.communications.find((c) => c.id === id) as Communication;

const corpComms = named('Corporate Communications Lead');
const prUs = named('PR Manager, United States');
const internal = named('Internal Communications Manager');
const prLead = named('PR Lead, Brazil');

const PR_LEAD_ROLE = 'PR Lead / Corporate Communications Manager';
const signIn = (personId: string) => localStorage.setItem('marcomm-user', personId);
const comPage = () => (
  <Routes>
    <Route path="/communications/:id" element={<CommunicationDetail />} />
  </Routes>
);
const confirmDialog = () => within(screen.getByTestId('decision-confirm'));
const openBell = () => fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));

describe('Communications batch: the rules', () => {
  it('runs on Meridian', () => {
    expect(activeDemoPackId()).toBe(PACK);
  });

  it('COMM-001: classification follows the type; internal reaches employees only, external never', () => {
    expect(classificationForType('external')).toBe('Public');
    expect(classificationForType('internal')).toBe('Internal');
    const employees = audiencesForType(db.audiences, 'internal').map((a) => a.name);
    expect(employees).toEqual(['Meridian employees']);
    expect(audiencesForType(db.audiences, 'external').map((a) => a.name)).not.toContain('Meridian employees');
    expect(newCommDefaults('Internal Comms Manager', db.audiences)).toEqual({
      commsType: 'internal',
      classification: 'Internal',
      audienceId: 'AUD-008',
    });
    for (const role of ['PR Manager', 'Corporate Comms Manager', 'Brand Manager']) {
      expect(newCommDefaults(role, db.audiences)).toEqual({ commsType: 'external', classification: 'Public', audienceId: '' });
    }
    // Switching an employee note to External drops the employee audience; back to Internal picks it again.
    expect(audienceAfterTypeChange(db.audiences, 'external', 'AUD-008')).toBe('');
    expect(audienceAfterTypeChange(db.audiences, 'internal', 'AUD-001')).toBe('AUD-008');
  });

  it('COMM-002: a Hearth Tea draft under CRI-002 starts from the CNT-026 holding statement, with no offer or tone', () => {
    expect(brandForAudience(db, 'AUD-001')).toBe(HT);
    expect(activeIncidentFor(db.crisisIncidents, HT)?.id).toBe('CRI-002');
    const holding = db.contentVersions.find((v) => v.id === db.contents.find((c) => c.id === 'CNT-026')?.currentVersionId)?.body as string;
    const body = draftCommunicationBody(db, { subject: 'Hearth Tea label update', commsType: 'external', brandId: HT }, () => 'Tap through to claim the offer before the window closes.');
    expect(body.startsWith(holding.slice(0, 40))).toBe(true);
    for (const banned of ['offer', 'window closes', 'Mid tier', 'Brand voice', 'Prepared for']) expect(body).not.toContain(banned);
  });

  it('COMM-002: an internal note names no brand, no shopper audience and has no consumer call to action', () => {
    const body = draftCommunicationBody(db, { subject: 'Test leadership note', commsType: 'internal', brandId: HT });
    expect(body.startsWith('Team, Test leadership note.')).toBe(true);
    for (const brand of db.brands) expect(body).not.toContain(brand.name);
    for (const a of db.audiences) expect(body).not.toContain(a.name);
    expect(body).not.toMatch(/offer|tap through|Mass tier/i);
  });

  it('COMM-002: a brand without an incident goes through the AI seam, with nothing appended', () => {
    const sparkle = db.brands.find((b) => b.name === 'Sparkle Dish')?.id as string;
    const body = draftCommunicationBody(db, { subject: 'Festive tips', commsType: 'external', brandId: sparkle }, (b) => `seam:${b}`);
    expect(body).toBe(`seam:${sparkle}`);
  });

  it('COMM-003: the PR Lead creates and edits communications', () => {
    expect(canDo(PR_LEAD_ROLE, 'communications', 'create')).toBe(true);
    expect(canDo(PR_LEAD_ROLE, 'communications', 'edit')).toBe(true);
  });

  it('COMM-005: COM-029 is linked to CRI-002 and its approval is on its audit trail', () => {
    expect(comm('COM-029').crisisIncidentId).toBe('CRI-002');
    const approved = db.auditRecords.find((a) => a.entityId === 'COM-029' && a.action === 'communication.approved');
    expect(approved?.detail).toMatch(/^Approved by Corporate Communications Lead, Meridian/);
  });

  it('COMM-005: a reschedule onto another send on the same channel and hour is refused, a past time too', () => {
    const rows: Pick<ChannelExecution, 'id' | 'communicationId' | 'channelId' | 'scheduledAt' | 'status'>[] = [
      { id: 'A', communicationId: 'COM-029', channelId: 'CHN-005', scheduledAt: '2026-11-01T08:00:00.000Z', status: 'queued' },
      { id: 'B', communicationId: 'COM-099', channelId: 'CHN-005', scheduledAt: '2026-11-03T09:00:00.000Z', status: 'queued' },
    ];
    const name = () => 'Employee intranet';
    expect(rescheduleConflict('COM-029', '2026-11-03T09:30:00.000Z', rows, DEMO_NOW_ISO, name)).toBe(
      'Employee intranet already sends COM-099 at that time.',
    );
    expect(rescheduleConflict('COM-029', '2026-01-01T09:00:00.000Z', rows, DEMO_NOW_ISO, name)).toMatch(/^Choose a time after/);
    expect(rescheduleConflict('COM-029', '2026-11-04T09:00:00.000Z', rows, DEMO_NOW_ISO, name)).toBeNull();
  });

  it('COMM-006: COM-015 versions carry the same disclosure; a gifted en-US version fails the brand check', () => {
    const versions = db.contentVersions.filter((v) => v.contentId === 'CNT-015');
    expect(versions.map((v) => v.body).every((b) => /Paid partnership|Parceria paga/.test(b))).toBe(true);
    expect(disclosureMismatch(versions)).toBeNull();
    const edited = versions.map((v) => (v.locale === 'en-US' ? { ...v, body: v.body.replace('Paid partnership', 'Gifted product') } : v));
    expect(disclosureMismatch(edited)).toBe('Disclosure differs between pt-BR (paid) and en-US (gifted)');
  });

  it('COMM-007: COM-024 is Public, COM-025 Internal until launch', () => {
    expect(comm('COM-024').classification).toBe('Public');
    expect(comm('COM-025').classification).toBe('Internal');
  });

  it('COMM-008: a frozen row reads "by send freeze (CRI-002)" after the Paused chip, incident kept; an agency loses the id', () => {
    const blocker = blockerFor(db, 'Communication', 'COM-010', 'Paused');
    expect(blocker?.reason).toBe('by send freeze (CRI-002) · Hearth Tea label claim complaints — US');
    expect(blockerSummary(blocker!)).toMatch(/^by send freeze \(CRI-002\) · Hearth Tea label claim complaints — US · \d+ days$/);
    expect(agencyBlockerView(blocker)?.reason).toBe('by send freeze');
  });

  it('COMM-004: a revision is the next major version', () => {
    expect(nextMajorVersion(['V1'])).toBe('V2');
    expect(nextMajorVersion(['V1', 'V1.1'])).toBe('V2');
  });
});

describe('Communications batch: walking the Checks', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('COMM-001: the Internal Communications Manager opens on Internal, Meridian employees, Internal', () => {
    signIn(internal.id);
    mountPage(CommunicationsPage, '/communications', 'Internal Comms Manager');
    fireEvent.click(screen.getByRole('button', { name: 'New communication' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('combobox', { name: 'Type' })).toHaveTextContent('internal');
    expect(dialog.getByRole('combobox', { name: 'Classification' })).toHaveTextContent('Internal');
    expect(dialog.getByRole('combobox', { name: 'Audience' })).toHaveTextContent('Meridian employees');
    // An internal note names no brand.
    expect(dialog.queryByRole('combobox', { name: 'Brand' })).toBeNull();
  });

  it('COMM-001: the PR Manager opens on External, Public and no audience', () => {
    signIn(prUs.id);
    mountPage(CommunicationsPage, '/communications', 'PR Manager');
    fireEvent.click(screen.getByRole('button', { name: 'New communication' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('combobox', { name: 'Type' })).toHaveTextContent('external');
    expect(dialog.getByRole('combobox', { name: 'Classification' })).toHaveTextContent('Public');
    expect(dialog.getByRole('combobox', { name: 'Audience' })).toHaveTextContent('Choose an audience');
    expect(dialog.getByRole('button', { name: 'Create draft' })).toBeDisabled();
  });

  it('COMM-010: the subject stops at 120 characters with a counter; a long row is clamped with the full subject on hover', () => {
    signIn(corpComms.id);
    mountPage(CommunicationsPage, '/communications', 'Corporate Comms Manager');
    fireEvent.click(screen.getByRole('button', { name: 'New communication' }));
    const dialog = within(screen.getByRole('dialog'));
    const input = dialog.getByLabelText('Subject');
    expect(input).toHaveAttribute('maxLength', String(SUBJECT_MAX));
    fireEvent.change(input, { target: { value: 'x'.repeat(121) } });
    expect((input as HTMLInputElement).value).toHaveLength(120);
    expect(dialog.getByTestId('subject-counter')).toHaveTextContent('120 / 120');
    expect(dialog.getByText('Keep the subject under 120 characters.')).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    const row = screen.getAllByRole('link', { name: 'Zero added sugar social burst' })[0];
    expect(row).toHaveClass('line-clamp-2');
    expect(row).toHaveAttribute('title', 'Zero added sugar social burst');
  });

  it('COMM-003: the PR Lead, Brazil has New communication; a drafting record offers Edit and Submit for review', async () => {
    signIn(prLead.id);
    mountPage(CommunicationsPage, '/communications', PR_LEAD_ROLE);
    expect(screen.getByRole('button', { name: 'New communication' })).toBeInTheDocument();
    cleanup();

    signIn(prLead.id);
    mountPage(comPage, '/communications/COM-025', PR_LEAD_ROLE);
    expect(screen.getByRole('button', { name: 'Edit draft' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }));
    fireEvent.click(confirmDialog().getByRole('button', { name: 'Submit for review' }));
    await waitFor(() => expect(storedRows<Communication>('communications').find((c) => c.id === 'COM-025')?.status).toBe('In Review'));
  });

  it('COMM-003: the proposed counter is hidden from a role that does not review', () => {
    signIn(prUs.id);
    mountPage(CommunicationsPage, '/communications', 'PR Manager');
    expect(screen.queryByText(/proposed awaiting review/)).toBeNull();
  });

  it('COMM-004: the owner of COM-010 has the three actions; Withdraw needs a reason and reads Withdrawn', async () => {
    signIn(prUs.id);
    mountPage(comPage, '/communications/COM-010', 'PR Manager');
    for (const name of ['Request legal clearance', 'Revise copy', 'Withdraw send']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw send' }));
    // No reason, no withdrawal.
    fireEvent.click(confirmDialog().getByRole('button', { name: 'Withdraw' }));
    expect(screen.getByTestId('decision-confirm')).toBeInTheDocument();
    expect(storedRows<Communication>('communications').find((c) => c.id === 'COM-010')?.status ?? 'Paused').toBe('Paused');
    fireEvent.change(confirmDialog().getByLabelText(/^Reason/), { target: { value: 'The claim cannot run while CRI-002 is open.' } });
    fireEvent.click(confirmDialog().getByRole('button', { name: 'Withdraw' }));
    await waitFor(() => expect(storedRows<Communication>('communications').find((c) => c.id === 'COM-010')?.status).toBe('Withdrawn'));
    const told = storedRows<Notification>('notifications').filter((n) => n.id.startsWith('NTF-COM-WD-COM-010'));
    expect(told.map((n) => n.recipientStakeholderId)).toContain(corpComms.id);
    expect(told[0].message).toBe('COM-010 Zero added sugar social burst was withdrawn by PR Manager, United States: The claim cannot run while CRI-002 is open.');
  });

  it('COMM-004: Revise copy saves V2 and the pending send carries it', async () => {
    signIn(prUs.id);
    mountPage(comPage, '/communications/COM-010', 'PR Manager');
    fireEvent.click(screen.getByRole('button', { name: 'Revise copy' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('button', { name: 'Save as V2' })).toBeDisabled();
    fireEvent.change(dialog.getByLabelText('Revised copy'), { target: { value: 'Hearth Tea Classic: tea, the way you like it.' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save as V2' }));
    await waitFor(() => expect(storedRows<ContentVersion>('contentVersions').some((v) => v.contentId === 'CNT-010' && v.versionNumber === 'V2')).toBe(true));
    const v2 = storedRows<ContentVersion>('contentVersions').find((v) => v.contentId === 'CNT-010' && v.versionNumber === 'V2');
    expect(v2?.body).toBe('Hearth Tea Classic: tea, the way you like it.');
    const send = storedRows<ChannelExecution>('channelExecutions').find((x) => x.communicationId === 'COM-010');
    expect(send?.contentVersionId).toBe(v2?.id);
    // Still frozen: revising releases nothing.
    expect(storedRows<Communication>('communications').find((c) => c.id === 'COM-010')?.status ?? 'Paused').toBe('Paused');
  });

  it('COMM-009: COM-010 Delivery reads "Held (CRI-002)", never Queued', () => {
    signIn(corpComms.id);
    mountPage(comPage, '/communications/COM-010', 'Corporate Comms Manager');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Delivery' }));
    expect(screen.getAllByText('Held (CRI-002)').length).toBeGreaterThan(0);
    expect(screen.queryByText(/queued/i)).toBeNull();
  });

  it('COMM-005: COM-029 shows the linked incident and its approval; Reschedule moves the date and tells the Corporate Communications Lead', async () => {
    signIn(internal.id);
    mountPage(comPage, '/communications/COM-029', 'Internal Comms Manager');
    expect(screen.getByRole('link', { name: 'Hearth Tea label claim complaints — US (CRI-002)' })).toHaveAttribute('href', '/governance?incident=CRI-002');
    fireEvent.click(screen.getByRole('button', { name: /Audit trail/ }));
    expect(await screen.findByText(/Approved by Corporate Communications Lead, Meridian/)).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Delivery' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reschedule' }));
    fireEvent.change(confirmDialog().getByLabelText('New send time'), { target: { value: '2026-11-04T09:00' } });
    fireEvent.click(confirmDialog().getByRole('button', { name: 'Reschedule' }));
    const expected = new Date('2026-11-04T09:00').toISOString();
    await waitFor(() => expect(storedRows<Communication>('communications').find((c) => c.id === 'COM-029')?.scheduledAt).toBe(expected));
    expect(storedRows<ChannelExecution>('channelExecutions').find((x) => x.communicationId === 'COM-029')?.scheduledAt).toBe(expected);
    cleanup();

    signIn(corpComms.id);
    mountPage(() => null, '/', 'Corporate Comms Manager', <NotificationPopover />);
    openBell();
    expect(await screen.findByText(/^Employee note rescheduled to .*: COM-029 Employee note: Hearth Tea label questions, by Internal Communications Manager, Meridian\.$/)).toBeInTheDocument();
  });

  it('COMM-005: a person who is neither owner nor incident lead gets no Reschedule', () => {
    signIn(prUs.id);
    mountPage(comPage, '/communications/COM-029', 'PR Manager');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Delivery' }));
    expect(screen.queryByRole('button', { name: 'Reschedule' })).toBeNull();
  });
});
