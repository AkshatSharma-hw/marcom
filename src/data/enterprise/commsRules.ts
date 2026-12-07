/**
 * Communications rules (COMM-001 to COMM-010). Pure over the seed shapes, so the list,
 * the record page and the tests read one rule.
 */

import type {
  Audience,
  ChannelExecution,
  Classification,
  CommsType,
  Communication,
  ContentVersion,
  CrisisIncident,
  Notification,
  SeedDB,
} from '../types';
import { fmtDate } from '@/lib/format';

/* ---- COMM-001: New communication defaults ---- */

/** Classification follows the type; it stays editable. */
export function classificationForType(type: CommsType): Classification {
  /* COMM-007: in-store material is seen by every shopper. */
  if (type === 'external' || type === 'corporate' || type === 'in-store') return 'Public';
  if (type === 'investor') return 'Confidential';
  return 'Internal';
}

const isEmployee = (a: Pick<Audience, 'audienceKind'>): boolean => a.audienceKind === 'employee';

/** An internal note goes to employee audiences only; every other type never does. */
/** COMM-007: a type's name as the list shows it. */
export const commsTypeLabel = (commsType: CommsType): string =>
  commsType === 'in-store' ? 'In-store / POS' : commsType.charAt(0).toUpperCase() + commsType.slice(1);

export function audiencesForType<A extends Pick<Audience, 'audienceKind'>>(audiences: readonly A[], type: CommsType): A[] {
  return audiences.filter((a) => (type === 'internal' ? isEmployee(a) : !isEmployee(a)));
}

export interface NewCommDefaults {
  commsType: CommsType;
  classification: Classification;
  audienceId: string;
}

/**
 * Where the dialog opens for the signed-in role. The Internal Comms Manager writes to
 * employees; everyone else opens on an external, public draft with the audience left to
 * choose (a preselected shopper audience was how employee notes reached shoppers).
 */
export function newCommDefaults(role: string, audiences: readonly Pick<Audience, 'id' | 'audienceKind'>[]): NewCommDefaults {
  if (role === 'Internal Comms Manager') {
    const employees = audiences.filter(isEmployee);
    return { commsType: 'internal', classification: 'Internal', audienceId: employees[0]?.id ?? '' };
  }
  return { commsType: 'external', classification: 'Public', audienceId: '' };
}

/** The audience to keep after the type changes: the same one if it still fits, else the only fitting one, else none. */
export function audienceAfterTypeChange(
  audiences: readonly Pick<Audience, 'id' | 'audienceKind'>[],
  type: CommsType,
  current: string,
): string {
  const fitting = audiencesForType(audiences, type);
  if (fitting.some((a) => a.id === current)) return current;
  return type === 'internal' && fitting.length === 1 ? fitting[0].id : '';
}

/* ---- COMM-010: subject length ---- */

export const SUBJECT_MAX = 120;
export const SUBJECT_LIMIT_MESSAGE = `Keep the subject under ${SUBJECT_MAX} characters`;

/* ---- COMM-002: Draft with AI ---- */

type DraftDB = Pick<SeedDB, 'brands' | 'communications' | 'campaignActivities' | 'campaigns' | 'crisisIncidents' | 'contents' | 'contentVersions'>;

/** The brand an audience is written to: the one brand its communications run for, if exactly one. */
export function brandForAudience(db: DraftDB, audienceId: string): string | undefined {
  const brands = new Set<string>();
  for (const c of db.communications) {
    if (c.audienceId !== audienceId || !c.campaignActivityId) continue;
    const activity = db.campaignActivities.find((a) => a.id === c.campaignActivityId);
    const campaign = activity ? db.campaigns.find((k) => k.id === activity.campaignId) : undefined;
    if (campaign) brands.add(campaign.brandId);
  }
  return brands.size === 1 ? [...brands][0] : undefined;
}

/** The active incident on a brand, if any. */
export const activeIncidentFor = (
  incidents: readonly CrisisIncident[],
  brandId: string | undefined,
): CrisisIncident | undefined =>
  brandId ? incidents.find((i) => i.status === 'Active' && i.affectedBrandIds.includes(brandId)) : undefined;

/** The approved holding statement's current copy. */
function holdingCopy(db: DraftDB, incident: CrisisIncident): string | undefined {
  const content = db.contents.find((c) => c.id === incident.holdingStatementContentId);
  if (!content) return undefined;
  return db.contentVersions.find((v) => v.id === content.currentVersionId)?.body;
}

export interface DraftInput {
  subject: string;
  commsType: CommsType;
  /** Explicit brand, or the audience's. None for an internal note. */
  brandId?: string;
}

/**
 * The deterministic draft. The brand's tone is guidance for the writer, never pasted into
 * the copy, and neither is the audience's name. An internal note names no brand and has no
 * consumer call to action. A brand under an active incident starts from the approved
 * holding statement and adds nothing promotional.
 */
export function draftCommunicationBody(
  db: DraftDB,
  input: DraftInput,
  /** The AI seam's draft for a brand with no incident (aiService.generateDraft). */
  generate?: (brandId: string) => string,
): string {
  const subject = input.subject.trim().replace(/[.!?]+$/, '');
  if (input.commsType === 'internal') {
    return [
      `Team, ${subject}.`,
      'Here is what we can share today; Internal Communications will send the next update.',
      'If anyone outside the company asks you about it, please pass the question on rather than answering it.',
    ].join(' ');
  }
  const brand = db.brands.find((b) => b.id === input.brandId);
  const incident = activeIncidentFor(db.crisisIncidents, brand?.id);
  if (incident) {
    const holding = holdingCopy(db, incident);
    if (holding) return holding;
    return `${brand?.name ?? 'We'}: we are reviewing the questions customers have raised and will share more when we can.`;
  }
  if (brand && generate) return generate(brand.id);
  const name = brand?.name ?? 'Meridian';
  return [
    `${subject}.`,
    `What is new from ${name}, said plainly and in the words the approved claims allow.`,
    'Find out more where you shop.',
  ].join(' ');
}

/* ---- COMM-006: disclosure across locale versions ---- */

export type DisclosureType = 'paid' | 'gifted' | 'none';

const PAID = /\b(paid partnership|parceria paga|sponsored|patrocinado)\b/i;
const GIFTED = /\b(gifted product|gifted|produto recebido|presente)\b/i;

export function disclosureOf(body: string): DisclosureType {
  if (PAID.test(body)) return 'paid';
  if (GIFTED.test(body)) return 'gifted';
  return 'none';
}

/**
 * Locale versions of one communication carry the same disclosure. The newest version per
 * locale is compared; "Disclosure differs between pt-BR (paid) and en-US (gifted)".
 */
export function disclosureMismatch(versions: readonly Pick<ContentVersion, 'locale' | 'body' | 'createdAt'>[]): string | null {
  const latest = new Map<string, Pick<ContentVersion, 'locale' | 'body' | 'createdAt'>>();
  for (const v of versions) {
    const seen = latest.get(v.locale);
    if (!seen || v.createdAt > seen.createdAt) latest.set(v.locale, v);
  }
  const typed = [...latest.values()]
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .map((v) => ({ locale: v.locale, type: disclosureOf(v.body) }));
  const disclosed = typed.filter((t) => t.type !== 'none');
  if (disclosed.length === 0) return null;
  const first = disclosed[0];
  const other = typed.find((t) => t.type !== first.type);
  return other ? `Disclosure differs between ${first.locale} (${first.type}) and ${other.locale} (${other.type})` : null;
}

/* ---- COMM-004: withdraw and revise a frozen send ---- */

/** The next major version number after the ones a content already has: V1, V1.1 → V2. */
export function nextMajorVersion(versionNumbers: readonly string[]): string {
  const majors = versionNumbers.map((n) => Number.parseInt(n.replace(/^V/i, ''), 10)).filter(Number.isFinite);
  return `V${(majors.length ? Math.max(...majors) : 0) + 1}`;
}

export const withdrawnNotice = (input: {
  comm: Pick<Communication, 'id' | 'subject'>;
  recipientId: string;
  actorName: string;
  reason: string;
  at: string;
}): Notification => ({
  id: `NTF-COM-WD-${input.comm.id}-${input.recipientId}`,
  recipientStakeholderId: input.recipientId,
  notifKind: 'crisis',
  subjectEntity: 'Communication',
  subjectId: input.comm.id,
  message: `${input.comm.id} ${input.comm.subject} was withdrawn by ${input.actorName}: ${input.reason}`,
  read: false,
  at: input.at,
  createdAt: input.at,
  updatedAt: input.at,
});

/* ---- COMM-005: linked incident, reschedule and hold ---- */

export const linkedIncidentOf = (
  comm: Pick<Communication, 'crisisIncidentId'>,
  incidents: readonly CrisisIncident[],
): CrisisIncident | undefined => (comm.crisisIncidentId ? incidents.find((i) => i.id === comm.crisisIncidentId) : undefined);

/** The owner and the linked incident's lead move a send's delivery. */
export function deliveryRefusal(
  actorId: string,
  comm: Pick<Communication, 'id' | 'status' | 'ownerStakeholderId'>,
  incident: Pick<CrisisIncident, 'leadStakeholderId'> | undefined,
): string | null {
  if (actorId !== comm.ownerStakeholderId && actorId !== incident?.leadStakeholderId) {
    return `Only the owner of ${comm.id} or the incident lead moves its delivery.`;
  }
  if (!['Approved', 'Scheduled'].includes(comm.status)) return `${comm.id} is ${comm.status.toLowerCase()}, so it has no send to move.`;
  return null;
}

/** A send at the same channel and hour as another communication's pending send conflicts with it. */
export function rescheduleConflict(
  commId: string,
  when: string,
  executions: readonly Pick<ChannelExecution, 'id' | 'communicationId' | 'channelId' | 'scheduledAt' | 'status'>[],
  nowIso: string,
  channelName: (id: string) => string,
): string | null {
  if (!when || Number.isNaN(Date.parse(when))) return 'Choose a date and time.';
  if (Date.parse(when) <= Date.parse(nowIso)) return `Choose a time after ${fmtDate(nowIso)}.`;
  const hour = when.slice(0, 13);
  const channels = new Set(executions.filter((x) => x.communicationId === commId).map((x) => x.channelId));
  const clash = executions.find(
    (x) =>
      x.communicationId !== commId &&
      channels.has(x.channelId) &&
      (x.status === 'queued' || x.status === 'draft') &&
      (x.scheduledAt ?? '').slice(0, 13) === hour,
  );
  return clash ? `${channelName(clash.channelId)} already sends ${clash.communicationId} at that time.` : null;
}

export const deliveryNotice = (input: {
  kind: 'rescheduled' | 'held';
  comm: Pick<Communication, 'id' | 'subject' | 'commsType'>;
  recipientId: string;
  actorName: string;
  when?: string;
  at: string;
}): Notification => {
  const noun = input.comm.commsType === 'internal' ? 'Employee note' : 'Communication';
  const message =
    input.kind === 'rescheduled'
      ? `${noun} rescheduled to ${fmtDate(input.when ?? input.at)}: ${input.comm.id} ${input.comm.subject}, by ${input.actorName}.`
      : `${noun} held: ${input.comm.id} ${input.comm.subject}, by ${input.actorName}. It does not send until it is rescheduled.`;
  return {
    id: `NTF-COM-${input.kind === 'rescheduled' ? 'RS' : 'HD'}-${input.comm.id}-${input.recipientId}-${input.at}`,
    recipientStakeholderId: input.recipientId,
    notifKind: 'crisis',
    subjectEntity: 'Communication',
    subjectId: input.comm.id,
    message,
    read: false,
    at: input.at,
    createdAt: input.at,
    updatedAt: input.at,
  };
};
