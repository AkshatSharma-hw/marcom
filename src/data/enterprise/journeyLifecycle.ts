/**
 * JRN-002. Who may activate, pause, resume or republish a journey on Journeys & channels,
 * what stops a journey from sending again during an incident, and who is told.
 *
 * Ownership follows the journey's audience and channels:
 *   - a consumer journey belongs to the Campaign Manager, the lifecycle manager;
 *   - an employee journey (an employee audience, or every send on the Employee intranet)
 *     belongs to the Internal Communications Manager, who acts on no other journey.
 * The Campaign Manager runs every channel (JRN-001), so it may act on an employee journey
 * too. The PR Manager runs the press desk only and acts on no journey; the Platform Admin
 * reads the page (XC-020).
 *
 * Resume, Activate and Publish put a journey back in front of people, so they are refused
 * while an active incident covers one of the journey's brands. A send node whose
 * communication the incident froze (GOV-001: the freeze sets it to Paused) is named in the
 * refusal. Pause is never refused for an incident: stopping sends is what a crisis needs.
 */

import type { AppRole, Communication, CrisisIncident, Journey, Notification, SeedDB, Stakeholder } from '@/data/types';
import { brandIdForCommunication, freezeSubjectOfCommunication, incidentLeadFor } from '@/data/enterprise/crisis';
import { freezeCovers, freezeInForce } from '@/lib/crisisFreeze';
import { narrowestHolder } from '@/data/enterprise/orgApproval';
import { fmtDate } from '@/lib/format';

/** The roles that ever run a journey's lifecycle, each on the journeys it owns. */
export const JOURNEY_LIFECYCLE_ROLES: readonly AppRole[] = ['Campaign Manager', 'Internal Comms Manager'];

const CONSUMER_OWNER_ROLE: AppRole = 'Campaign Manager';
const EMPLOYEE_OWNER_ROLE: AppRole = 'Internal Comms Manager';
const BRAND_MANAGER_ROLE: AppRole = 'Brand Manager';

/** Whether this role runs the lifecycle of at least one kind of journey. */
export const mayRunJourneys = (role: string): boolean => JOURNEY_LIFECYCLE_ROLES.includes(role as AppRole);

type JourneyDB = Pick<
  SeedDB,
  'audiences' | 'channels' | 'channelExecutions' | 'communications' | 'campaignActivities' | 'campaigns' | 'contents' | 'contentVersions'
>;
type JourneyLike = Pick<Journey, 'id' | 'name' | 'audienceId' | 'nodes'>;
type Person = Pick<Stakeholder, 'id' | 'name' | 'role' | 'brandIds' | 'regionId'>;

/** The communications the journey's send nodes point to, with the node that sends each. */
export function journeySends(
  db: Pick<SeedDB, 'communications'>,
  journey: Pick<Journey, 'nodes'>,
): { nodeLabel: string; communication: Communication }[] {
  return journey.nodes.flatMap((n) => {
    if (n.type !== 'send' || !n.config?.communicationId) return [];
    const communication = db.communications.find((c) => c.id === n.config?.communicationId);
    return communication ? [{ nodeLabel: n.label, communication }] : [];
  });
}

/** The brands the journey sends for, read from its sends' lineage. */
export function journeyBrandIds(db: JourneyDB, journey: Pick<Journey, 'nodes'>): string[] {
  const brands = journeySends(db, journey).map(({ communication }) =>
    brandIdForCommunication(db, communication, db.channelExecutions),
  );
  return [...new Set(brands.filter((b): b is string => Boolean(b)))];
}

/** An employee journey: an employee audience, or every send goes out on the Employee intranet. */
export function isEmployeeJourney(db: JourneyDB, journey: Pick<Journey, 'audienceId' | 'nodes'>): boolean {
  if (db.audiences.find((a) => a.id === journey.audienceId)?.audienceKind === 'employee') return true;
  const commIds = new Set(journeySends(db, journey).map((s) => s.communication.id));
  const channelIds = new Set(db.channelExecutions.filter((x) => commIds.has(x.communicationId)).map((x) => x.channelId));
  const kinds = db.channels.filter((c) => channelIds.has(c.id)).map((c) => c.channelKind);
  return kinds.length > 0 && kinds.every((k) => k === 'intranet');
}

export const JOURNEY_READ_ONLY = (role: string): string =>
  `The ${role} reads journeys only; a journey is run by its owner.`;
export const CONSUMER_JOURNEY_REFUSAL =
  'Consumer journeys are run by the Campaign Manager; the Internal Communications Manager runs employee journeys only.';

/**
 * Why this role may not activate, pause, resume or republish this journey, or `null`.
 * The page shows the controls only when this is `null`, and every handler re-checks it.
 */
export function journeyControlRefusal(db: JourneyDB, role: AppRole, journey: JourneyLike): string | null {
  if (role === CONSUMER_OWNER_ROLE) return null;
  if (role === EMPLOYEE_OWNER_ROLE) return isEmployeeJourney(db, journey) ? null : CONSUMER_JOURNEY_REFUSAL;
  return JOURNEY_READ_ONLY(role);
}

export const canControlJourney = (db: JourneyDB, role: AppRole, journey: JourneyLike): boolean =>
  journeyControlRefusal(db, role, journey) === null;

type JourneyRef = Pick<Journey, 'nodes'> & Partial<Pick<Journey, 'audienceId' | 'name'>>;

/**
 * Incidents whose freeze holds the journey (src/lib/crisisFreeze.ts, report R42, R43): one
 * of its brands, in its audience's markets, and the claim under complaint in what it sends.
 * A freeze lifted, or an older incident no longer Active, blocks nothing.
 */
export function incidentsOnJourney(
  db: JourneyDB & Pick<SeedDB, 'crisisIncidents'>,
  journey: JourneyRef,
): CrisisIncident[] {
  const brands = journeyBrandIds(db, journey);
  const regionIds = db.audiences.find((a) => a.id === journey.audienceId)?.regionIds ?? [];
  const texts = [
    journey.name,
    ...journey.nodes.map((n) => n.label),
    ...journeySends(db, journey).flatMap(({ communication }) => [communication.subject, communication.body]),
  ];
  return db.crisisIncidents.filter(
    (i) => freezeInForce(i) && brands.some((brandId) => freezeCovers(i, { brandId, regionIds, texts })),
  );
}

/** A node label without the "(frozen)" the seed writes on a held send. */
const sendName = (label: string): string => label.replace(/\s*\(frozen\)\s*$/i, '');

/**
 * Why this journey may not start sending again (Activate, Resume, Publish), or `null`:
 * "Blocked: CRI-002 is active on Hearth Tea; Autumn zero added sugar email (COM-006) is frozen."
 * A send is frozen when the incident's freeze paused its communication (GOV-001).
 */
export function journeySendBlock(
  db: JourneyDB & Pick<SeedDB, 'crisisIncidents' | 'brands'>,
  journey: JourneyRef,
): string | null {
  const incidents = incidentsOnJourney(db, journey);
  if (incidents.length === 0) return null;
  const brandName = (id: string) => db.brands.find((b) => b.id === id)?.name ?? id;
  const brands = journeyBrandIds(db, journey);
  const on = incidents
    .map(
      (i) =>
        `${i.id} ${i.status === 'Active' ? 'is active on' : 'freezes'} ${i.affectedBrandIds.filter((b) => brands.includes(b)).map(brandName).join(' and ')}`,
    )
    .join('; ');
  const frozen = journeySends(db, journey).filter(
    ({ communication }) =>
      communication.status === 'Paused' &&
      incidents.some((i) => freezeCovers(i, freezeSubjectOfCommunication(db, communication, db.channelExecutions))),
  );
  const frozenText = frozen.map(({ nodeLabel, communication }) => `${sendName(nodeLabel)} (${communication.id})`).join(', ');
  return frozen.length > 0
    ? `Blocked: ${on}; ${frozenText} ${frozen.length === 1 ? 'is' : 'are'} frozen.`
    : `Blocked: ${on}.`;
}

/* ------------------------------------------------------------------ */
/* Who is told                                                         */
/* ------------------------------------------------------------------ */

/** The journey's owner: the Internal Communications Manager for an employee journey, else the Campaign Manager. */
export function journeyOwnerOf<T extends Person>(db: JourneyDB, people: readonly T[], journey: JourneyLike): T | undefined {
  const role = isEmployeeJourney(db, journey) ? EMPLOYEE_OWNER_ROLE : CONSUMER_OWNER_ROLE;
  const brands = journeyBrandIds(db, journey);
  return (
    narrowestHolder(people.filter((p) => p.role === role && brands.some((b) => p.brandIds.includes(b)))) ??
    people.find((p) => p.role === role)
  );
}

/** The owner, each brand's own Brand Manager and, during an incident, its lead. No one twice. */
export function journeyNoticeRecipients<T extends Person>(
  db: JourneyDB & Pick<SeedDB, 'crisisIncidents'>,
  people: readonly T[],
  journey: JourneyLike,
): string[] {
  const brands = journeyBrandIds(db, journey);
  const ids = [
    journeyOwnerOf(db, people, journey)?.id,
    ...brands.map((b) => narrowestHolder(people.filter((p) => p.role === BRAND_MANAGER_ROLE && p.brandIds.includes(b)))?.id),
    ...incidentsOnJourney(db, journey).flatMap((i) => [
      i.leadStakeholderId ?? i.affectedBrandIds.map((b) => incidentLeadFor(people, b)?.id).find(Boolean),
    ]),
  ];
  return [...new Set(ids.filter((id): id is string => Boolean(id)))];
}

/** "<person> resumed Hearth Tea club member nurture (JRN-001) on Oct 31, 2026: <reason>." */
export function journeyActionMessage(input: {
  actorName: string;
  /** "resumed", "paused", "activated", "published v4 of" */
  action: string;
  journey: Pick<Journey, 'id' | 'name'>;
  at: string;
  reason?: string;
}): string {
  const { actorName, action, journey, at } = input;
  const reason = input.reason?.trim().replace(/[.\s]+$/, '');
  const base = `${actorName} ${action} ${journey.name} (${journey.id}) on ${fmtDate(at)}`;
  return reason ? `${base}: ${reason}.` : `${base}.`;
}

/**
 * One bell item per recipient. `seq` keeps ids apart when the same journey is acted on
 * twice; the page passes the count of notifications it holds.
 */
export function journeyActionNotices(input: {
  recipientIds: readonly string[];
  journey: Pick<Journey, 'id' | 'name'>;
  message: string;
  at: string;
  seq: number;
}): Notification[] {
  const { recipientIds, journey, message, at, seq } = input;
  return recipientIds.map((recipientStakeholderId) => ({
    id: `NTF-JRN-${journey.id}-${seq}-${recipientStakeholderId}`,
    recipientStakeholderId,
    notifKind: 'assignment',
    subjectEntity: 'Journey',
    subjectId: journey.id,
    message,
    read: false,
    at,
    createdAt: at,
    updatedAt: at,
  }));
}
