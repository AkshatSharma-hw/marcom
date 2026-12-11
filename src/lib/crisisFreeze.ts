/**
 * The crisis freeze, as one rule (testing report, priority 4: R07, R08, R42, R43, R60).
 *
 * A declaration with freeze stops everything that would put the brand's message in front
 * of people in the incident's market: communications (paused at declaration, released one
 * by one after legal clearance, crisis.ts), campaigns (no move to Live), paid media lines
 * (no resume, no spend), social posts (no publish, scheduled posts held) and journeys (no
 * resume, activate or republish, on Journeys & channels and on Journey orchestration).
 * Every page asks this module; none keeps its own copy of the rule.
 *
 * What a freeze covers (R43): the incident's brand, AND its market, AND, when the incident
 * names the claim under complaint, only what leads with that claim. Something with no
 * market of its own runs everywhere, so a market-bound freeze still covers it. The
 * incident's own response (the holding statement, a note answering it) is never frozen.
 *
 * How long it holds: an incident declared with freeze holds it until the incident lead or
 * the CMO lifts it, after Claims Counsel has cleared the frozen sends, and never by the
 * person who declared it (R60). Resolving the incident does not lift it (R44). An older
 * record that says nothing about a freeze holds one while it is Active.
 */

import type { AppRole, Communication, CrisisIncident, CrisisSeverity } from '@/data/types';

export type FreezeIncident = Pick<CrisisIncident, 'id' | 'status' | 'affectedBrandIds' | 'affectedRegionIds' | 'declaredAt'> &
  Partial<
    Pick<
      CrisisIncident,
      'affectedClaims' | 'freezesSends' | 'freezeLift' | 'holdingStatementContentId' | 'leadStakeholderId' | 'declaredByStakeholderId'
    >
  >;

/** What a page asks about: whose brand it is, where it runs and what it says. */
export interface FreezeSubject {
  brandId: string | undefined;
  /** The markets it runs in. Empty or absent: every market. */
  regionIds?: readonly (string | undefined)[];
  /** What it leads with (name, subject line, copy); a claim is found by its wording. */
  texts?: readonly (string | undefined)[];
  /** Claims it cites by id. */
  claimIds?: readonly string[];
}

/** Whether this incident's freeze is in force now. */
export function freezeInForce(incident: FreezeIncident): boolean {
  if (incident.freezeLift) return false;
  if (incident.freezesSends === false) return false;
  if (incident.freezesSends === true) return true;
  return incident.status === 'Active';
}

const norm = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Whether the freeze reaches this subject: brand, then market, then claim. */
export function freezeCovers(incident: FreezeIncident, subject: FreezeSubject): boolean {
  if (!subject.brandId || !incident.affectedBrandIds.includes(subject.brandId)) return false;
  const regions = (subject.regionIds ?? []).filter((r): r is string => Boolean(r));
  if (incident.affectedRegionIds.length > 0 && regions.length > 0 && !regions.some((r) => incident.affectedRegionIds.includes(r))) {
    return false;
  }
  const claims = incident.affectedClaims ?? [];
  if (claims.length === 0) return true;
  if (subject.claimIds?.some((id) => claims.some((c) => c.id === id))) return true;
  const text = ` ${norm((subject.texts ?? []).filter(Boolean).join(' '))} `;
  return claims.some((c) => norm(c.wording) !== '' && text.includes(` ${norm(c.wording)} `));
}

/** The freeze in force on this subject: the newest incident that covers it, or undefined. */
export function freezeOn<T extends FreezeIncident>(incidents: readonly T[], subject: FreezeSubject): T | undefined {
  return incidents
    .filter((i) => freezeInForce(i) && freezeCovers(i, subject))
    .reduce<T | undefined>((best, i) => (!best || Date.parse(i.declaredAt) >= Date.parse(best.declaredAt) ? i : best), undefined);
}

/** "Hearth Tea, US, "Zero added sugar"": what a freeze covers, in the words a refusal uses. */
export function freezeScopeText(
  incident: FreezeIncident,
  names: { brand: (id: string) => string; region: (id: string) => string },
): string {
  const parts = [
    incident.affectedBrandIds.map(names.brand).join(' and '),
    incident.affectedRegionIds.length > 0 ? incident.affectedRegionIds.map(names.region).join(' and ') : 'every market',
    ...(incident.affectedClaims ?? []).map((c) => `"${c.wording}"`),
  ];
  return parts.filter(Boolean).join(', ');
}

/**
 * Why this subject may not start (or start again) sending, or null.
 * "CMP-005 is frozen under CRI-002. Only the incident lead or the CMO can lift the freeze, after legal clearance."
 */
export function freezeRefusal(incidents: readonly FreezeIncident[], subject: FreezeSubject, what: string): string | null {
  const incident = freezeOn(incidents, subject);
  return incident ? frozenText(what, incident.id) : null;
}

export const frozenText = (what: string, incidentId: string): string =>
  `${what} is frozen under ${incidentId}. Only the incident lead or the CMO can lift the freeze, after legal clearance.`;

/** The incident's own response: its holding statement, or a send answering an incident. */
export function isIncidentResponse(
  comm: Pick<Communication, 'contentId'> & { crisisIncidentId?: string },
  incidents: readonly Pick<FreezeIncident, 'holdingStatementContentId'>[],
): boolean {
  if (comm.crisisIncidentId) return true;
  return Boolean(comm.contentId) && incidents.some((i) => i.holdingStatementContentId === comm.contentId);
}

/* ------------------------------------------------------------------ */
/* Declaring: what a severity freezes by default, and the duplicate     */
/* ------------------------------------------------------------------ */

/** Medium/Low theme V-G01: only a High or Critical incident freezes sends unless asked to. */
export const freezesByDefault = (severity: CrisisSeverity): boolean => severity === 'High' || severity === 'Critical';

/**
 * Medium/Low theme V-G06: the same incident is not declared twice. An open incident on the
 * same brand and market with the same title, or naming the same claim, is that incident.
 */
export function duplicateIncidentRefusal(
  draft: { title: string; brandId: string; regionId: string; claimId?: string },
  incidents: readonly (FreezeIncident & Pick<CrisisIncident, 'title'>)[],
): string | null {
  const open = incidents.filter(
    (i) =>
      (i.status === 'Active' || i.status === 'Monitoring') &&
      i.affectedBrandIds.includes(draft.brandId) &&
      (i.affectedRegionIds.length === 0 || i.affectedRegionIds.includes(draft.regionId)),
  );
  const same = open.find(
    (i) =>
      (draft.title.trim() !== '' && norm(i.title) === norm(draft.title)) ||
      (draft.claimId !== undefined && draft.claimId !== '' && (i.affectedClaims ?? []).some((c) => c.id === draft.claimId)),
  );
  return same ? `${same.id} is already open for this brand and market; work in it rather than declaring it again.` : null;
}

/* ------------------------------------------------------------------ */
/* Lifting the incident's freeze                                       */
/* ------------------------------------------------------------------ */

export const FREEZE_LIFT_ROLES: readonly AppRole[] = ['CMO', 'Corporate Comms Manager'];

export const FREEZE_LIFT_ROLE_REFUSAL = 'Only the incident lead or the CMO can lift a freeze.';

/** Whether this person declared the incident. */
export const declaredBy = (incident: Pick<FreezeIncident, 'declaredByStakeholderId'>, personId: string | undefined): boolean =>
  Boolean(personId) && incident.declaredByStakeholderId === personId;

export const OWN_FREEZE_REFUSAL = (incidentId: string): string =>
  `You declared ${incidentId}, so its freeze is lifted by someone else: the incident lead or the CMO.`;

/**
 * Why this person may not lift the incident's freeze, or null. `uncleared` are the sends
 * still frozen under it that Claims Counsel has not cleared.
 */
export function incidentLiftRefusal(
  actor: { id: string; role: string },
  incident: FreezeIncident,
  uncleared: readonly string[],
): string | null {
  if (!freezeInForce(incident)) return `${incident.id} has no freeze in force.`;
  const isLead = incident.leadStakeholderId ? actor.id === incident.leadStakeholderId : actor.role === 'Corporate Comms Manager';
  if (!(actor.role === 'CMO' || (isLead && FREEZE_LIFT_ROLES.includes(actor.role as AppRole)))) return FREEZE_LIFT_ROLE_REFUSAL;
  if (declaredBy(incident, actor.id)) return OWN_FREEZE_REFUSAL(incident.id);
  if (uncleared.length > 0) {
    return `Claims Counsel has not cleared ${uncleared.join(', ')}; the freeze is lifted only after legal clearance.`;
  }
  return null;
}

export const freezeLiftPatch = (actorId: string, reason: string, at: string): Partial<CrisisIncident> => ({
  freezeLift: { byStakeholderId: actorId, at, reason: reason.trim() },
  updatedAt: at,
});

/* ------------------------------------------------------------------ */
/* R60: the declarer does not decide their own incident's work         */
/* ------------------------------------------------------------------ */

/**
 * Whether deciding this approval is the declarer approving their own incident's holding
 * statement. Lifting their own freeze is refused in `incidentLiftRefusal` and crisis.ts.
 */
export function isOwnCrisisDecision(input: {
  deciderId: string | undefined;
  contentId: string | undefined;
  incidents: readonly FreezeIncident[];
}): boolean {
  const { deciderId, contentId, incidents } = input;
  if (!deciderId || !contentId) return false;
  return incidents.some((i) => i.holdingStatementContentId === contentId && declaredBy(i, deciderId));
}
