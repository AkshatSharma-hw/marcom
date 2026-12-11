/**
 * GOV-001. Declaring a crisis incident: who may declare, who sits in the war room, which
 * sends the declaration pauses, and the notice each war-room member gets.
 *
 * The page used to decide all of this inline: the war room was the declarer plus two
 * fixed ids, the lead was whoever was signed in, the Platform Admin could declare and
 * Legal could not, and the freeze paused sends the declarer never saw listed. The rules
 * live here so the page, the role matrix and the tests read one statement of them.
 *
 * War room, in the order the roster lists it: the declarer, the Corporate Communications
 * Lead (the lead, whoever declares), the CMO, Legal (Claims Counsel on Meridian), the
 * brand's own Brand Manager, the PR lead of the incident's market, the Internal
 * Communications Manager and (WF-006) the brand's Campaign Manager. A seat nobody holds is
 * left out rather than filled by a stand-in.
 */

import type {
  AppRole,
  Approval,
  ChannelExecution,
  Communication,
  CommunicationStatus,
  CrisisIncident,
  Notification,
  SeedDB,
  Stakeholder,
} from '@/data/types';
import { fmtDate, fmtDateShort } from '@/lib/format';
import { isOverlayId } from '@/data/enterprise/accessUsers';
import { narrowestHolder } from '@/data/enterprise/orgApproval';
import {
  declaredBy,
  duplicateIncidentRefusal,
  freezeCovers,
  isIncidentResponse,
  OWN_FREEZE_REFUSAL,
  type FreezeIncident,
  type FreezeSubject,
} from '@/lib/crisisFreeze';

/** Roles that may declare an incident for any brand and market. */
export const DECLARE_ROLES: readonly AppRole[] = ['Corporate Comms Manager', 'CMO', 'Legal/Compliance Reviewer'];

/** PR roles: each may declare, but only for the market they lead PR in. */
export const PR_ROLES: readonly AppRole[] = ['PR Manager', 'PR Lead / Corporate Communications Manager'];

/** The enterprise PR lead, who receives crisis alerts where no market has its own PR lead. */
export const ENTERPRISE_PR_ROLE: AppRole = 'PR Lead / Corporate Communications Manager';

/** The incident lead, whoever declares. */
export const INCIDENT_LEAD_ROLE: AppRole = 'Corporate Comms Manager';

const LEGAL_ROLE: AppRole = 'Legal/Compliance Reviewer';
const BRAND_MANAGER_ROLE: AppRole = 'Brand Manager';
const INTERNAL_COMMS_ROLE: AppRole = 'Internal Comms Manager';
const CAMPAIGN_MANAGER_ROLE: AppRole = 'Campaign Manager';

/** Whether this role is shown "Declare incident" at all. The market check comes on submit. */
export const canOfferDeclare = (role: string): boolean =>
  DECLARE_ROLES.includes(role as AppRole) || PR_ROLES.includes(role as AppRole);

type Person = Pick<Stakeholder, 'id' | 'name' | 'role' | 'brandIds' | 'regionId'>;
type Region = Pick<SeedDB['regions'][number], 'id' | 'name' | 'code'>;

/**
 * The market a PR person leads. A title that names a region ("PR Manager, United States",
 * "PR Lead, Brazil") says it. Otherwise a stakeholder's region on record does; an overlay
 * row's region is a placeholder home address, so it names no market.
 */
export function prMarketOf(person: Pick<Stakeholder, 'id' | 'name' | 'regionId'>, regions: readonly Region[]): string | undefined {
  const tail = person.name.split(',').pop()?.trim().toLowerCase();
  const named = regions.find((r) => r.name.toLowerCase() === tail);
  if (named) return named.id;
  return isOverlayId(person.id) ? undefined : person.regionId;
}

const holding = <T extends Person>(people: readonly T[], role: string, brandId: string): T | undefined =>
  narrowestHolder(people.filter((p) => p.role === role && p.brandIds.includes(brandId))) ??
  people.find((p) => p.role === role);

/**
 * The PR seat: the PR person whose market is the incident's region, else the enterprise
 * PR lead (who receives crisis alerts), else any PR person holding the brand.
 */
export function marketPrFor<T extends Person>(
  people: readonly T[],
  brandId: string,
  regionId: string,
  regions: readonly Region[],
): T | undefined {
  const pr = people.filter((p) => PR_ROLES.includes(p.role as AppRole));
  const inMarket = pr.filter((p) => prMarketOf(p, regions) === regionId);
  return (
    narrowestHolder(inMarket.filter((p) => p.brandIds.includes(brandId))) ??
    inMarket[0] ??
    pr.find((p) => p.role === ENTERPRISE_PR_ROLE) ??
    narrowestHolder(pr.filter((p) => p.brandIds.includes(brandId)))
  );
}

/** The incident lead: the Corporate Communications Lead holding the brand. */
export const incidentLeadFor = <T extends Person>(people: readonly T[], brandId: string): T | undefined =>
  holding(people, INCIDENT_LEAD_ROLE, brandId);

/** WF-004. An incident's lead: the one it names, else the Corporate Communications Lead of a brand it affects. */
export const incidentLeadIdOf = <T extends Person>(
  incident: { leadStakeholderId?: string; affectedBrandIds: readonly string[] },
  people: readonly T[],
): string | undefined =>
  incident.leadStakeholderId ?? incident.affectedBrandIds.map((b) => incidentLeadFor(people, b)?.id).find(Boolean);

export interface WarRoom {
  leadId: string | undefined;
  /** Declarer first, then the lead and the standing seats; no one twice. */
  memberIds: string[];
}

export function warRoomFor<T extends Person>(input: {
  people: readonly T[];
  declarerId: string;
  brandId: string;
  regionId: string;
  regions: readonly Region[];
}): WarRoom {
  const { people, declarerId, brandId, regionId, regions } = input;
  const lead = incidentLeadFor(people, brandId);
  const seats = [
    declarerId,
    lead?.id,
    holding(people, 'CMO', brandId)?.id,
    holding(people, LEGAL_ROLE, brandId)?.id,
    narrowestHolder(people.filter((p) => p.role === BRAND_MANAGER_ROLE && p.brandIds.includes(brandId)))?.id,
    marketPrFor(people, brandId, regionId, regions)?.id,
    holding(people, INTERNAL_COMMS_ROLE, brandId)?.id,
    // WF-006: the brand's Campaign Manager, who owns the campaigns the freeze stops.
    holding(people, CAMPAIGN_MANAGER_ROLE, brandId)?.id,
  ];
  return { leadId: lead?.id, memberIds: [...new Set(seats.filter((id): id is string => Boolean(id)))] };
}

export const DECLARE_ROLE_REFUSAL =
  'Only the Corporate Communications Lead, the CMO, Legal or the PR lead for the market can declare an incident.';
export const DECLARE_SCOPE_REFUSAL = 'Choose the brand and the region before declaring.';

/** Report R60: a declarer declares only for a brand they hold. */
export const DECLARE_BRAND_REFUSAL =
  "You do not hold this brand, so you cannot declare an incident on it.";

/**
 * Why this person may not declare this incident, or null. The enterprise PR lead
 * (Medium/Low theme var-s9-A17) declares in any market; a market's PR Manager only in
 * their own. Everyone declares only for a brand they hold (R60), and an incident already
 * open is not declared again (V-G06) when the open incidents are passed.
 */
export function declareRefusal<T extends Person>(
  declarer: Pick<Person, 'id' | 'role'>,
  draft: { brandId: string; regionId: string; title?: string; claimId?: string },
  people: readonly T[],
  regions: readonly Region[],
  incidents?: readonly (FreezeIncident & Pick<CrisisIncident, 'title'>)[],
): string | null {
  if (!canOfferDeclare(declarer.role)) return DECLARE_ROLE_REFUSAL;
  if (!draft.brandId || !draft.regionId) return DECLARE_SCOPE_REFUSAL;
  const self = people.find((p) => p.id === declarer.id && p.role === declarer.role);
  if (self && !self.brandIds.includes(draft.brandId)) return DECLARE_BRAND_REFUSAL;
  const duplicate = incidents
    ? duplicateIncidentRefusal({ title: draft.title ?? '', brandId: draft.brandId, regionId: draft.regionId, claimId: draft.claimId }, incidents)
    : null;
  if (DECLARE_ROLES.includes(declarer.role as AppRole) || declarer.role === ENTERPRISE_PR_ROLE) return duplicate;
  const pr = marketPrFor(people, draft.brandId, draft.regionId, regions);
  if (pr?.id === declarer.id) return duplicate;
  const region = regions.find((r) => r.id === draft.regionId)?.code ?? draft.regionId;
  return pr
    ? `${pr.name} leads PR for ${region}, so only they can declare an incident there.`
    : DECLARE_ROLE_REFUSAL;
}

/* ------------------------------------------------------------------ */
/* Send freeze (blueprint §45)                                         */
/* ------------------------------------------------------------------ */

type Lineage = Pick<SeedDB, 'campaignActivities' | 'campaigns' | 'contents' | 'contentVersions'>;

/**
 * Brand lineage of a communication: campaign activity → campaign → brand; otherwise the
 * linked content's brand; otherwise the content version any of its executions references.
 */
export function brandIdForCommunication(
  db: Lineage,
  comm: Communication,
  executions: readonly ChannelExecution[],
): string | undefined {
  if (comm.campaignActivityId) {
    const activity = db.campaignActivities.find((a) => a.id === comm.campaignActivityId);
    const campaign = activity ? db.campaigns.find((c) => c.id === activity.campaignId) : undefined;
    if (campaign) return campaign.brandId;
  }
  if (comm.contentId) {
    const content = db.contents.find((c) => c.id === comm.contentId);
    if (content) return content.brandId;
  }
  for (const x of executions) {
    if (x.communicationId !== comm.id || !x.contentVersionId) continue;
    const version = db.contentVersions.find((v) => v.id === x.contentVersionId);
    const content = version ? db.contents.find((c) => c.id === version.contentId) : undefined;
    if (content) return content.brandId;
  }
  return undefined;
}

/** What the freeze rule reads off a communication: its brand, its campaign's markets and its words. */
export function freezeSubjectOfCommunication(
  db: Lineage,
  comm: Communication,
  executions: readonly ChannelExecution[],
): FreezeSubject {
  const activity = comm.campaignActivityId ? db.campaignActivities.find((a) => a.id === comm.campaignActivityId) : undefined;
  const campaign = activity ? db.campaigns.find((c) => c.id === activity.campaignId) : undefined;
  const content = comm.contentId ? db.contents.find((c) => c.id === comm.contentId) : undefined;
  return {
    brandId: brandIdForCommunication(db, comm, executions),
    regionIds: campaign?.regionIds ?? [],
    texts: [comm.subject, comm.body, content?.title, activity?.name, campaign?.name],
  };
}

/** Report R43. What a freeze covers: brand, market and, when one is named, the claim. */
export interface FreezeScope {
  brandId: string;
  regionId?: string;
  claims?: { id: string; wording: string }[];
}

/**
 * The Scheduled and Live communications a declaration with freeze pauses: the brand's, in
 * the incident's market, leading with the claim when one is named. The incident response
 * (a live holding statement, a note answering an incident) is never paused (R43).
 * A bare brand id covers every market and every claim.
 */
export function sendsToFreeze(
  db: Lineage & { crisisIncidents?: readonly Pick<FreezeIncident, 'holdingStatementContentId'>[] },
  communications: readonly Communication[],
  executions: readonly ChannelExecution[],
  scope: string | FreezeScope,
): Communication[] {
  const { brandId, regionId, claims } = typeof scope === 'string' ? { brandId: scope, regionId: undefined, claims: undefined } : scope;
  if (!brandId) return [];
  const probe: FreezeIncident = {
    id: '',
    status: 'Active',
    declaredAt: '',
    freezesSends: true,
    affectedBrandIds: [brandId],
    affectedRegionIds: regionId ? [regionId] : [],
    affectedClaims: claims,
  };
  return communications.filter(
    (c) =>
      (c.status === 'Scheduled' || c.status === 'Live') &&
      !isIncidentResponse(c, db.crisisIncidents ?? []) &&
      freezeCovers(probe, freezeSubjectOfCommunication(db, c, executions)),
  );
}

/** "COM-001 Multi-buy season: festive social (Live), COM-023 … (Live) will be paused" */
export function freezeSummary(
  sends: readonly Pick<Communication, 'id' | 'subject' | 'status'>[],
  subjectOf: (c: Pick<Communication, 'id' | 'subject' | 'status'>) => string = (c) => c.subject,
): string {
  if (sends.length === 0) return 'No in-flight sends will be paused.';
  const list = sends.map((c) => `${c.id} ${subjectOf(c)} (${c.status})`).join(', ');
  return `${list} will be paused`;
}

/** XC-004: "Declare Label misprint and freeze 2 live sends (COM-001, COM-023)?" */
export function declareConfirmTitle(title: string, sends: readonly Pick<Communication, 'id' | 'status'>[]): string {
  if (sends.length === 0) return `Declare ${title}?`;
  const kind = sends.every((c) => c.status === 'Live') ? 'live' : 'in-flight';
  return `Declare ${title} and freeze ${sends.length} ${kind} send${sends.length === 1 ? '' : 's'} (${sends.map((c) => c.id).join(', ')})?`;
}

/** What the freeze writes: each send to Paused, each queued execution back to draft. */
export function freezePatches(
  sends: readonly Pick<Communication, 'id'>[],
  executions: readonly ChannelExecution[],
): { communicationIds: string[]; executionIds: string[] } {
  const ids = new Set(sends.map((c) => c.id));
  return {
    communicationIds: [...ids],
    executionIds: executions.filter((x) => ids.has(x.communicationId) && x.status === 'queued').map((x) => x.id),
  };
}

/* ------------------------------------------------------------------ */
/* Members and their notices                                           */
/* ------------------------------------------------------------------ */

/** XC-RESTRICT. A war-room member reads their own incident, whatever their role. */
export const isWarRoomMember = (
  incident: Pick<CrisisIncident, 'warRoomStakeholderIds'>,
  personId: string | undefined,
): boolean => Boolean(personId) && incident.warRoomStakeholderIds.includes(personId as string);

export const warRoomIncidentsOf = <T extends Pick<CrisisIncident, 'warRoomStakeholderIds'>>(
  incidents: readonly T[],
  personId: string | undefined,
): T[] => incidents.filter((i) => isWarRoomMember(i, personId));

export const warRoomNoticeId = (incidentId: string, memberId: string): string => `NTF-CRI-${incidentId}-${memberId}`;

/** "You are on the war room for <incident> (<brand>, <region>), declared by <lead>" */
export function warRoomMessage(input: {
  title: string;
  brandName: string;
  regionCode: string;
  declarerName: string;
  leadName: string | undefined;
}): string {
  const { title, brandName, regionCode, declarerName, leadName } = input;
  const base = `You are on the war room for ${title} (${brandName}, ${regionCode}), declared by ${declarerName}`;
  return leadName && leadName !== declarerName ? `${base}. ${leadName} leads it.` : base;
}

/** One bell item per war-room member. */
export function warRoomNotices(input: {
  incident: Pick<CrisisIncident, 'id' | 'title' | 'warRoomStakeholderIds'>;
  brandName: string;
  regionCode: string;
  declarerName: string;
  leadName: string | undefined;
  at: string;
}): Notification[] {
  const message = warRoomMessage({ ...input, title: input.incident.title });
  return input.incident.warRoomStakeholderIds.map((memberId) => ({
    id: warRoomNoticeId(input.incident.id, memberId),
    recipientStakeholderId: memberId,
    notifKind: 'crisis',
    subjectEntity: 'CrisisIncident',
    subjectId: input.incident.id,
    message,
    read: false,
    at: input.at,
    createdAt: input.at,
    updatedAt: input.at,
  }));
}

/* ------------------------------------------------------------------ */
/* WF-006: the rest of the thread                                      */
/* ------------------------------------------------------------------ */
/*
 * The Hearth Tea thread (CRI-002) runs past the declaration: each frozen send's owner,
 * Claims Counsel and the mentions watcher are told; a frozen send is released only after
 * Claims Counsel clears it, by the CMO or the Corporate Communications Lead; and the
 * incident is resolved with a note, then taken to its post-mortem.
 */

const SOCIAL_WATCH_ROLE: AppRole = 'Social Media Specialist';

const notice = (
  id: string,
  recipientStakeholderId: string,
  subjectEntity: Notification['subjectEntity'],
  subjectId: string,
  message: string,
  at: string,
  notifKind: Notification['notifKind'] = 'crisis',
): Notification => ({
  id, recipientStakeholderId, notifKind, subjectEntity, subjectId, message, read: false, at, createdAt: at, updatedAt: at,
});

const asSentence = (text: string): string => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);

/** The person who watches the brand's mentions: the Social Media Specialist holding it. */
export const watcherFor = <T extends Person>(people: readonly T[], brandId: string): T | undefined =>
  narrowestHolder(people.filter((p) => p.role === SOCIAL_WATCH_ROLE && p.brandIds.includes(brandId)));

/** Claims Counsel for the incident: the war room's Legal seat, else Legal holding the brand. */
export function counselFor<T extends Person>(
  people: readonly T[],
  incident: Pick<CrisisIncident, 'warRoomStakeholderIds'>,
  brandId: string | undefined,
): T | undefined {
  return (
    people.find((p) => p.role === LEGAL_ROLE && incident.warRoomStakeholderIds.includes(p.id)) ??
    (brandId ? holding(people, LEGAL_ROLE, brandId) : people.find((p) => p.role === LEGAL_ROLE))
  );
}

export const frozenSendNoticeId = (incidentId: string, communicationId: string): string =>
  `NTF-FRZ-${incidentId}-${communicationId}`;

/** "Your send 'Autumn at the club: zero added sugar' (COM-006) was frozen under CRI-002: it leads with …" */
export const frozenSendMessage = (
  send: Pick<Communication, 'id' | 'subject'>,
  incidentId: string,
  why?: string,
): string => `Your send '${send.subject}' (${send.id}) was frozen under ${incidentId}${why ? `: ${why}` : ''}.`;

/** One bell item per frozen send, to its owner. */
export function frozenSendNotices(input: {
  incidentId: string;
  sends: readonly Pick<Communication, 'id' | 'subject' | 'ownerStakeholderId'>[];
  at: string;
  why?: string;
}): Notification[] {
  return input.sends.map((c) =>
    notice(
      frozenSendNoticeId(input.incidentId, c.id),
      c.ownerStakeholderId,
      'Communication',
      c.id,
      frozenSendMessage(c, input.incidentId, input.why),
      input.at,
    ),
  );
}

/** "4 Hearth Tea sends are frozen under CRI-002; legal clearance is needed before any can be released." */
export const clearanceNeededMessage = (count: number, brandName: string, incidentId: string): string =>
  count === 1
    ? `1 ${brandName} send is frozen under ${incidentId}; legal clearance is needed before it can be released.`
    : `${count} ${brandName} sends are frozen under ${incidentId}; legal clearance is needed before any can be released.`;

/** "CRI-002 is active: watch Hearth Tea mentions and escalate any new label claim posts." */
export const watchMessage = (incidentId: string, brandName: string, topic?: string): string =>
  `${incidentId} is active: watch ${brandName} mentions and escalate any new ${topic ? `${topic} posts` : 'posts about it'}.`;

export const watchNoticeId = (incidentId: string, watcherId: string): string => `NTF-WCH-${incidentId}-${watcherId}`;

/** GOV-003: "CRI-002 declared: Hearth Tea label claim complaints, US. Severity High." */
export const crisisAlertMessage = (
  incident: Pick<CrisisIncident, 'id' | 'title' | 'severity'>,
  regionCode: string,
  holdingStatementId?: string,
): string =>
  `${incident.id} declared: ${incident.title}, ${regionCode}. Severity ${incident.severity}.${
    holdingStatementId ? ` Holding statement ${holdingStatementId} is live.` : ''
  }`;

/**
 * What a declaration tells everyone outside the war-room notice: each frozen send's owner,
 * Claims Counsel (once, when anything is frozen), the brand's mentions watcher, and the
 * enterprise PR lead when they are not seated (GOV-003).
 */
export function declarationNotices<T extends Person>(input: {
  incident: Pick<CrisisIncident, 'id' | 'title' | 'severity' | 'warRoomStakeholderIds'>;
  people: readonly T[];
  brandId: string;
  brandName: string;
  regionCode: string;
  frozen: readonly Pick<Communication, 'id' | 'subject' | 'ownerStakeholderId'>[];
  at: string;
}): Notification[] {
  const { incident, people, brandId, brandName, regionCode, frozen, at } = input;
  const out = frozenSendNotices({ incidentId: incident.id, sends: frozen, at });
  const counsel = counselFor(people, incident, brandId);
  if (counsel && frozen.length > 0) {
    out.push(
      notice(`NTF-FRZ-${incident.id}-LEGAL`, counsel.id, 'CrisisIncident', incident.id, clearanceNeededMessage(frozen.length, brandName, incident.id), at),
    );
  }
  const watcher = watcherFor(people, brandId);
  if (watcher) {
    out.push(notice(watchNoticeId(incident.id, watcher.id), watcher.id, 'CrisisIncident', incident.id, watchMessage(incident.id, brandName), at));
  }
  const prLead = people.find((p) => p.role === ENTERPRISE_PR_ROLE);
  if (prLead && !incident.warRoomStakeholderIds.includes(prLead.id)) {
    out.push(notice(`NTF-CRA-${incident.id}-${prLead.id}`, prLead.id, 'CrisisIncident', incident.id, crisisAlertMessage(incident, regionCode), at));
  }
  return out;
}

/* ---- Legal clearance of a frozen send (COMM-004, as WF-006 needs it) ---- */

/** WF-005's "Legal & regulatory clearance" stage: Claims Counsel, half an hour. */
export const LEGAL_CLEARANCE_STAGE_ID = 'WFS-017';

/** Who lifts a freeze once Claims Counsel has cleared the send. */
export const LIFT_ROLES: readonly AppRole[] = ['CMO', INCIDENT_LEAD_ROLE];

type FrozenUnder = Pick<CrisisIncident, 'id' | 'status' | 'affectedBrandIds' | 'declaredAt'> &
  Partial<Pick<CrisisIncident, 'affectedRegionIds' | 'affectedClaims'>>;

const notBefore = (a: string, b: string): boolean => Date.parse(a) >= Date.parse(b);

/**
 * The incident a paused send is frozen under: one naming the send's brand, an Active one
 * first, then the latest declared. A send that is not paused is frozen under nothing.
 */
export function freezeIncidentFor<T extends FrozenUnder>(
  db: Lineage,
  incidents: readonly T[],
  comm: Communication,
  executions: readonly ChannelExecution[],
): T | undefined {
  if (comm.status !== 'Paused') return undefined;
  const subject = freezeSubjectOfCommunication(db, comm, executions);
  if (!subject.brandId) return undefined;
  /* R43: the incident's market and claim, not its brand alone. */
  const naming = incidents.filter(
    (i) => i.status !== 'Monitoring' && freezeCovers({ ...i, affectedRegionIds: i.affectedRegionIds ?? [] }, subject),
  );
  const newest = (list: readonly T[]) =>
    list.reduce<T | undefined>((best, i) => (!best || notBefore(i.declaredAt, best.declaredAt) ? i : best), undefined);
  return newest(naming.filter((i) => i.status === 'Active')) ?? newest(naming);
}

export const isFreezeClearance = (a: Pick<Approval, 'subjectEntity' | 'workflowStageId'>): boolean =>
  a.subjectEntity === 'Communication' && a.workflowStageId === LEGAL_CLEARANCE_STAGE_ID;

/** The latest legal clearance raised on this send since the incident was declared. */
export function clearanceFor<A extends Pick<Approval, 'subjectEntity' | 'subjectId' | 'workflowStageId' | 'createdAt'>>(
  approvals: readonly A[],
  communicationId: string,
  incident: Pick<CrisisIncident, 'declaredAt'>,
): A | undefined {
  return approvals
    .filter((a) => isFreezeClearance(a) && a.subjectId === communicationId && notBefore(a.createdAt, incident.declaredAt))
    .reduce<A | undefined>((best, a) => (!best || notBefore(a.createdAt, best.createdAt) ? a : best), undefined);
}

export type ClearanceState = 'Waiting on legal clearance' | 'Clearance requested' | 'Cleared' | 'Changes requested' | 'Rejected';

export function clearanceState(clearance: Pick<Approval, 'status'> | undefined): ClearanceState {
  switch (clearance?.status) {
    case 'Approved':
      return 'Cleared';
    case 'Changes Requested':
      return 'Changes requested';
    case 'Rejected':
      return 'Rejected';
    case 'Requested':
    case 'In Review':
    case 'Escalated':
      return 'Clearance requested';
    default:
      return 'Waiting on legal clearance';
  }
}

export const REQUEST_CLEARANCE_ROLE_REFUSAL =
  "Only the send's owner or the Corporate Communications Lead can request legal clearance.";

/** Why this person may not ask Claims Counsel to clear this send, or null. */
export function requestClearanceRefusal(
  actor: Pick<Person, 'id' | 'role'>,
  comm: Pick<Communication, 'id' | 'ownerStakeholderId'>,
  incident: Pick<CrisisIncident, 'id'> | undefined,
  clearance: Pick<Approval, 'id' | 'status'> | undefined,
): string | null {
  if (!incident) return `${comm.id} is not frozen under an incident.`;
  if (actor.role !== INCIDENT_LEAD_ROLE && actor.id !== comm.ownerStakeholderId) return REQUEST_CLEARANCE_ROLE_REFUSAL;
  const state = clearanceState(clearance);
  if (state === 'Clearance requested') return `Legal clearance of ${comm.id} is already requested (${clearance?.id}).`;
  if (state === 'Cleared') return `${comm.id} is already cleared (${clearance?.id}).`;
  return null;
}

/** The approval a request raises, in Claims Counsel's queue at WF-005's legal stage. */
export function clearanceApproval(input: {
  communicationId: string;
  approverId: string;
  requesterId: string;
  at: string;
  slaHours?: number;
}): Omit<Approval, 'id'> {
  const { communicationId, approverId, requesterId, at, slaHours = 0.5 } = input;
  return {
    subjectEntity: 'Communication',
    subjectId: communicationId,
    workflowStageId: LEGAL_CLEARANCE_STAGE_ID,
    approverStakeholderId: approverId,
    requestedByStakeholderId: requesterId,
    status: 'Requested',
    slaDueAt: new Date(Date.parse(at) + slaHours * 3_600_000).toISOString(),
    createdAt: at,
    updatedAt: at,
  };
}

/** "COM-010 Zero added sugar social burst needs legal clearance under CRI-002, requested by …" */
export const clearanceRequestMessage = (
  comm: Pick<Communication, 'id' | 'subject'>,
  incidentId: string,
  requesterName: string,
): string => `${comm.id} ${comm.subject} needs legal clearance under ${incidentId}, requested by ${requesterName}.`;

export const clearanceRequestNotice = (input: {
  approvalId: string;
  approverId: string;
  comm: Pick<Communication, 'id' | 'subject'>;
  incidentId: string;
  requesterName: string;
  at: string;
}): Notification =>
  notice(
    `NTF-CLR-REQ-${input.approvalId}`,
    input.approverId,
    'Approval',
    input.approvalId,
    clearanceRequestMessage(input.comm, input.incidentId, input.requesterName),
    input.at,
    'approval-due',
  );

/**
 * What a decided clearance tells. Cleared: the requester and the send's owner, "COM-010 was
 * cleared by Claims Counsel, Enterprise Legal on Oct 31, 2026." Sent back: the requester
 * where they are not the owner (the owner already has the returned-work notice).
 */
export function clearanceDecidedNotices(input: {
  approval: Pick<Approval, 'id' | 'requestedByStakeholderId'>;
  decision: Approval['status'];
  comm: Pick<Communication, 'id' | 'ownerStakeholderId'>;
  deciderName: string;
  comment?: string;
  at: string;
}): Notification[] {
  const { approval, decision, comm, deciderName, comment, at } = input;
  const requester = approval.requestedByStakeholderId;
  const recipients =
    decision === 'Approved'
      ? [...new Set([requester, comm.ownerStakeholderId].filter((id): id is string => Boolean(id)))]
      : requester && requester !== comm.ownerStakeholderId
        ? [requester]
        : [];
  const message =
    decision === 'Approved'
      ? `${comm.id} was cleared by ${deciderName} on ${fmtDate(at)}.`
      : `${comm.id} was not cleared by ${deciderName} (${decision})${comment ? `: ${asSentence(comment)}` : '.'}`;
  return recipients.map((id) => notice(`NTF-CLR-DEC-${approval.id}-${id}`, id, 'Communication', comm.id, message, at));
}

export const LIFT_ROLE_REFUSAL = 'Only the CMO or the Corporate Communications Lead can lift a freeze.';

/** Why this person may not release this send from its freeze, or null. */
export function liftRefusal(
  actor: Pick<Person, 'role'> & { id?: string },
  comm: Pick<Communication, 'id'>,
  incident: (Pick<CrisisIncident, 'id'> & Partial<Pick<CrisisIncident, 'declaredByStakeholderId'>>) | undefined,
  clearance: Pick<Approval, 'id' | 'status'> | undefined,
): string | null {
  if (!incident) return `${comm.id} is not frozen under an incident.`;
  if (!LIFT_ROLES.includes(actor.role as AppRole)) return LIFT_ROLE_REFUSAL;
  switch (clearanceState(clearance)) {
    case 'Cleared':
      /* R60: once cleared, the person who declared the incident still does not release its sends alone. */
      return declaredBy(incident, actor.id) ? OWN_FREEZE_REFUSAL(incident.id) : null;
    case 'Clearance requested':
      return `Claims Counsel has not cleared ${comm.id} yet (${clearance?.id}).`;
    case 'Waiting on legal clearance':
      return `${comm.id} needs legal clearance under ${incident.id} before the freeze can be lifted.`;
    default:
      return `Claims Counsel did not clear ${comm.id} (${clearance?.id}); revise it and request clearance again.`;
  }
}

/** Where the send resumes: its own schedule if that is still ahead, else live now. */
export function liftPatches(
  comm: Pick<Communication, 'id' | 'scheduledAt'>,
  executions: readonly ChannelExecution[],
  now: string,
): { status: CommunicationStatus; executionIds: string[] } {
  const ahead = (iso: string | undefined) => iso !== undefined && Date.parse(iso) > Date.parse(now);
  return {
    status: ahead(comm.scheduledAt) ? 'Scheduled' : 'Live',
    // The freeze sent queued executions back to draft; the ones still ahead queue again.
    executionIds: executions
      .filter((x) => x.communicationId === comm.id && x.status === 'draft' && ahead(x.scheduledAt))
      .map((x) => x.id),
  };
}

/** "Resume COM-010 on Nov 1? It was frozen under CRI-002." */
export const liftQuestion = (comm: Pick<Communication, 'id' | 'scheduledAt'>, incidentId: string, now: string): string => {
  const at = comm.scheduledAt && Date.parse(comm.scheduledAt) > Date.parse(now) ? comm.scheduledAt : now;
  return `Resume ${comm.id} on ${fmtDateShort(at)}? It was frozen under ${incidentId}.`;
};

/** "COM-010 Zero added sugar social burst was released from the CRI-002 freeze by <name>; it is scheduled for <date>." */
export function releasedNotice(input: {
  comm: Pick<Communication, 'id' | 'subject' | 'ownerStakeholderId' | 'scheduledAt'>;
  status: CommunicationStatus;
  incidentId: string;
  actorName: string;
  at: string;
}): Notification {
  const { comm, status, incidentId, actorName, at } = input;
  const when = status === 'Scheduled' && comm.scheduledAt ? `it is scheduled for ${fmtDate(comm.scheduledAt)}` : 'it is live again';
  return notice(
    `NTF-CLR-REL-${incidentId}-${comm.id}`,
    comm.ownerStakeholderId,
    'Communication',
    comm.id,
    `${comm.id} ${comm.subject} was released from the ${incidentId} freeze by ${actorName}; ${when}.`,
    at,
  );
}

/* ---- Resolve and post-mortem (GOV-002, as WF-006 needs it) ---- */

export type IncidentStep = 'resolve' | 'post-mortem';

/** The incident lead and the CMO move an incident on. */
export const canMoveIncident = (
  actor: Pick<Person, 'id' | 'role'>,
  incident: Pick<CrisisIncident, 'leadStakeholderId'>,
): boolean =>
  actor.role === 'CMO' ||
  (incident.leadStakeholderId ? actor.id === incident.leadStakeholderId : actor.role === INCIDENT_LEAD_ROLE);

export const MOVE_INCIDENT_REFUSAL = 'Only the incident lead or the CMO can move an incident on.';

/** Why this person may not take this step, or null. A resolution needs its note. */
export function incidentStepRefusal(
  actor: Pick<Person, 'id' | 'role'>,
  incident: Pick<CrisisIncident, 'id' | 'status' | 'leadStakeholderId'>,
  step: IncidentStep,
  note = '',
): string | null {
  if (!canMoveIncident(actor, incident)) return MOVE_INCIDENT_REFUSAL;
  if (step === 'resolve') {
    if (incident.status !== 'Active' && incident.status !== 'Monitoring') return `${incident.id} is already ${incident.status}.`;
    if (!note.trim()) return 'A resolution note is needed.';
    return null;
  }
  return incident.status === 'Resolved' ? null : `${incident.id} has to be resolved before its post-mortem starts.`;
}

export function incidentStepPatch(step: IncidentStep, at: string, note = ''): Partial<CrisisIncident> {
  return step === 'resolve'
    ? { status: 'Resolved', resolvedAt: at, resolutionNote: note.trim(), updatedAt: at }
    : { status: 'Post-mortem', updatedAt: at };
}

/** "CRI-002 resolved: <note>." to each war-room member. */
export function resolvedNotices(input: {
  incident: Pick<CrisisIncident, 'id' | 'warRoomStakeholderIds'>;
  note: string;
  at: string;
}): Notification[] {
  const { incident, note, at } = input;
  return incident.warRoomStakeholderIds.map((m) =>
    notice(`NTF-CRI-RES-${incident.id}-${m}`, m, 'CrisisIncident', incident.id, `${incident.id} resolved: ${asSentence(note)}`, at),
  );
}
