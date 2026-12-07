/**
 * Who may read a Restricted record, and what everyone else sees in its place.
 *
 * Overall requirements, section 7: a Restricted communication shows its subject
 * only to the Corporate Comms Manager, the CMO, the Executive and the Platform
 * Admin; everyone else sees "Restricted communication". A Restricted crisis
 * incident's title is masked the same way, for a read set that adds the
 * Legal/Compliance Reviewer.
 *
 * The rule is about the record, not about one page. A record surfaces wherever
 * something refers to it: an approval raised on it, the campaign it belongs to,
 * a blocker that names the incident behind a send freeze, an audit line, a
 * notification. Each page used to state the rule for itself, and the pages that
 * forgot showed the real name. This file is the one statement of it, in two
 * forms:
 *
 *   - with the record in hand, ask `subjectFor` or `incidentTitleFor`;
 *   - with only text that was assembled elsewhere and may name a record (a
 *     blocker reason, an audit detail, a notification), pass it through a
 *     redactor from `restrictedRedactor`.
 *
 * `src/test/access-sweep-restricted.test.tsx` opens every route and tab as roles
 * outside the read sets and fails on a Restricted name appearing anywhere.
 */

import type { Communication, CrisisIncident } from '@/data/types';

export const COMMUNICATION_READ_ROLES: readonly string[] = [
  'Corporate Comms Manager',
  'CMO',
  'Executive',
  'Platform Admin',
];

export const INCIDENT_READ_ROLES: readonly string[] = [...COMMUNICATION_READ_ROLES, 'Legal/Compliance Reviewer'];

export const MASKED_SUBJECT = 'Restricted communication';
export const MASKED_INCIDENT = 'Restricted incident';

/**
 * XC-019. The one word a masked field reads, on every page and in every export: a
 * budget line on Campaigns, Planning, Performance and Execution, a cost on Channel
 * connectors, an email on Customer data. The state is the same everywhere, so the word is.
 */
export const MASKED_FIELD = 'Restricted';

/** XC-003, SCORE-003. What an agency reads in place of the client's money and results. */
export const AGENCY_MASKED_FIELD = 'Restricted for agencies';

export const canReadRestrictedCommunications = (role: string): boolean => COMMUNICATION_READ_ROLES.includes(role);
export const canReadRestrictedIncidents = (role: string): boolean => INCIDENT_READ_ROLES.includes(role);

/** Whether this role sees the mask in place of this communication's subject and body. */
export const communicationMasked = (communication: Pick<Communication, 'classification'>, role: string): boolean =>
  communication.classification === 'Restricted' && !canReadRestrictedCommunications(role);

/** The subject this role may see. */
export const subjectFor = (communication: Pick<Communication, 'classification' | 'subject'>, role: string): string =>
  communicationMasked(communication, role) ? MASKED_SUBJECT : communication.subject;

type IncidentRef = Pick<CrisisIncident, 'classification'> & { warRoomStakeholderIds?: readonly string[] };

/** XC-RESTRICT, GOV-001. A war-room member reads their own incident, whatever their role. */
const seatedIn = (incident: IncidentRef, viewerId?: string): boolean =>
  Boolean(viewerId) && (incident.warRoomStakeholderIds ?? []).includes(viewerId as string);

/** Whether this viewer sees the mask in place of this incident's title. */
export const incidentMasked = (incident: IncidentRef, role: string, viewerId?: string): boolean =>
  incident.classification === 'Restricted' && !canReadRestrictedIncidents(role) && !seatedIn(incident, viewerId);

/** The incident title this viewer may see. */
export const incidentTitleFor = (incident: IncidentRef & Pick<CrisisIncident, 'title'>, role: string, viewerId?: string): string =>
  incidentMasked(incident, role, viewerId) ? MASKED_INCIDENT : incident.title;

interface RestrictedSources {
  communications: readonly Pick<Communication, 'classification' | 'subject'>[];
  crisisIncidents: readonly (IncidentRef & Pick<CrisisIncident, 'title'>)[];
}

const unchanged = (text: string): string => text;

/**
 * A function that swaps every Restricted name this role may not read for its
 * mask, wherever it sits inside a longer string.
 *
 * For text built away from the page, where the record is no longer in hand:
 * "paused by send freeze · <incident title> · 7 days", "Crisis CRI-001 (<title>)
 * declared at severity High". A role inside both read sets gets the text back
 * untouched.
 */
export function restrictedRedactor(sources: RestrictedSources, role: string, viewerId?: string): (text: string) => string {
  const swaps: [string, string][] = [];
  if (!canReadRestrictedCommunications(role)) {
    for (const c of sources.communications) {
      if (c.classification === 'Restricted' && c.subject) swaps.push([c.subject, MASKED_SUBJECT]);
    }
  }
  if (!canReadRestrictedIncidents(role)) {
    for (const i of sources.crisisIncidents) {
      if (incidentMasked(i, role, viewerId) && i.title) swaps.push([i.title, MASKED_INCIDENT]);
    }
  }
  if (swaps.length === 0) return unchanged;
  // Longest first, so a name that contains another is replaced whole.
  swaps.sort((a, b) => b[0].length - a[0].length);
  return (text) => {
    let out = text;
    for (const [name, mask] of swaps) {
      if (out.includes(name)) out = out.split(name).join(mask);
    }
    return out;
  };
}
