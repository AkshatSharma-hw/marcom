/**
 * FR-X4.05 and FR-X4.06. Access reviews, the request flow and the Workday feed.
 *
 * Everything that changes who holds what is a pure function here, so the deadline,
 * the two approvals and the "next login" rule can each be proved without a page.
 */

import { getPackDB } from '@/data/seed';
import type { AppRole, Notification, Stakeholder } from '@/data/types';
import { DEMO_NOW_MS, TODAY } from '@/data/selectors/campaignSelectors';
import { quarterLabelOf } from '@/lib/demoClock';
import { fmtDate, fmtDateShort } from '@/lib/format';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { notify, type DecisionEvent } from '@/lib/notifyItem';
import { stableFraction } from '@/data/enterprise/strategy';
import { reportsOf, type NewOrgRole } from '@/lib/orgRoles';
import { managerIdOf, orgPersonIdOf, overlayIdOf } from '@/data/enterprise/accessUsers';
import {
  accessPeople, focusBrandId, focusRegionId, seedGrants,
  type AccessGrant, type GrantLevel, type PageGrant,
} from '@/data/enterprise/access';

/** The spec's HR partner has no role here. The CEO and CFO seat is the nearest. */
export const HR_ROLE: AppRole = 'Executive';
/** Same seat the integrations module uses for its security review. */
export const SECURITY_ROLE: AppRole = 'Legal/Compliance Reviewer';
/** X4: the platform admin owns the matrix, the review and any re-grant. */
export const ACCESS_OWNER_ROLE: AppRole = 'Platform Admin';
/** Business leads request access for their people. */
export const BUSINESS_LEAD_ROLES: readonly AppRole[] = [
  'CMO',
  'Campaign Manager',
  'Corporate Comms Manager',
  'Brand Manager',
  'Regional Marketing Lead',
];

const isoAt = (ms: number): string => new Date(ms).toISOString();
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/* ------------------------------------------------------------------ */
/* Access review (FR-X4.05)                                            */
/* ------------------------------------------------------------------ */

/** The review runs for today's quarter. */
export const REVIEW_QUARTER = quarterLabelOf(TODAY);
export const REVIEW_DEADLINE = isoAt(DEMO_NOW_MS + 15 * DAY_MS).slice(0, 10);

export type ReviewDecision = 'Pending' | 'Confirmed' | 'Removed';

export interface ReviewLine {
  id: string;
  userId: string;
  role: AppRole;
  /** ISO date. */
  lastLogin: string;
  ownerId: string;
  decision: ReviewDecision;
  decidedBy?: string;
  /** Set when the deadline removed it, which no owner chose. */
  byDeadline?: boolean;
  /** XC-004: why the owner removed it. */
  decisionReason?: string;
  /** ACCESS-003: the day the owner decided it (ISO date). */
  decidedOn?: string;
  /** Report R18: a confirmed line removed before the next review. */
  offCycle?: boolean;
}

/**
 * Each manager confirms or removes their team's access, so a line belongs to the person's
 * manager. ACCESS-002: the CMO's own line goes to the person the CMO answers to, the Chief
 * Executive (HR here), never to the Platform Admin the CMO reviews; a pack with no
 * executive falls back to the Platform Admin. The CMO answers for the roles outside the
 * structure, the Platform Admin among them.
 */
export function reviewOwnerOf(person: Pick<Stakeholder, 'id' | 'role'>, people: readonly Stakeholder[]): string {
  const holder = (role: AppRole): string => people.find((s) => s.role === role && s.id !== person.id)?.id ?? '';
  return person.role === 'CMO' ? holder(HR_ROLE) || holder(ACCESS_OWNER_ROLE) : managerIdOf(person, people) ?? holder('CMO');
}

/** These four see every line and every tab. Anyone else with a team sees that team. */
export const runsAccess = (role: AppRole): boolean =>
  role === ACCESS_OWNER_ROLE || role === 'CMO' || role === SECURITY_ROLE || role === HR_ROLE;

/**
 * ACCESS-012. The review deadline and the role-change sync take access away from other
 * people, so they are the platform's jobs: only the access owner runs them. Security, the
 * CMO and HR keep their view of every line, and their review and decision rights.
 */
export const canRunAccessJobs = (role: AppRole): boolean => role === ACCESS_OWNER_ROLE;
export const ACCESS_JOBS_REFUSAL = 'Only the Platform Admin runs the review deadline and the role-change sync.';

export const managesTeam = (role: AppRole): boolean => reportsOf(role).length > 0;

/** What a manager reviews is their own team, not the whole company's access. */
export function reviewLinesFor<T extends Pick<ReviewLine, 'ownerId'>>(lines: readonly T[], role: AppRole, userId: string): T[] {
  return runsAccess(role) ? [...lines] : lines.filter((l) => l.ownerId === userId);
}

/** A person never decides their own line. The access owner may decide any other. */
export function canDecideLine(line: Pick<ReviewLine, 'userId' | 'ownerId' | 'decision'>, actorId: string, actorRole: AppRole): boolean {
  if (line.decision !== 'Pending' || line.userId === actorId) return false;
  return line.ownerId === actorId || actorRole === ACCESS_OWNER_ROLE;
}

/**
 * Report R18. Access confirmed this quarter can still be removed before the next review:
 * an agency that leaves, a person who moves. The line's owner or the Platform Admin removes
 * it off-cycle, with a reason; nobody removes their own.
 */
export function canRemoveOffCycle(line: Pick<ReviewLine, 'userId' | 'ownerId' | 'decision'>, actorId: string, actorRole: AppRole): boolean {
  if (line.decision !== 'Confirmed' || line.userId === actorId || actorId === '') return false;
  return line.ownerId === actorId || actorRole === ACCESS_OWNER_ROLE;
}

export const grantIdsOf = (userId: string, grants: readonly AccessGrant[]): string[] =>
  grants.filter((g) => g.userId === userId && g.status === 'Active').map((g) => g.id);

export interface DeadlineResult {
  /** Lines that lapse, with every active grant of those people. */
  lineIds: string[];
  grantIds: string[];
  /** Kept so someone can still re-grant. Named on screen rather than skipped silently. */
  keptUserIds: string[];
}

/**
 * FR-X4.05 acceptance. Unconfirmed access is removed after the deadline. One access
 * owner always survives, or nobody could ever restore anything.
 */
export function deadlineRemovals(lines: readonly ReviewLine[], grants: readonly AccessGrant[]): DeadlineResult {
  const pending = lines.filter((l) => l.decision === 'Pending');
  const owners = lines.filter((l) => l.role === ACCESS_OWNER_ROLE);
  const confirmedOwner = owners.some((l) => l.decision === 'Confirmed');
  const kept = confirmedOwner ? [] : pending.filter((l) => l.role === ACCESS_OWNER_ROLE).slice(0, 1);
  const lapsing = pending.filter((l) => !kept.includes(l));
  return {
    lineIds: lapsing.map((l) => l.id),
    grantIds: lapsing.flatMap((l) => grantIdsOf(l.userId, grants)),
    keptUserIds: kept.map((l) => l.userId),
  };
}

/* XC-001: every access bell item is built by the shared builder. */
const accessNotice = (id: string, recipientId: string, subjectId: string, message: string, at: string): Notification =>
  notify({ id, to: recipientId, subjectEntity: 'Stakeholder', subjectId, message, at });

/** A reason quoted inside a sentence, without its own closing stop. */
const asClause = (reason: string | undefined): string => reason?.trim().replace(/[.\s]+$/, '') || 'no reason given';

const unique = (ids: readonly string[]): string[] => [...new Set(ids.filter(Boolean))];

/** ACCESS-012. "Access for <person> lapsed at the Q4 2026 review deadline." to the person and their line owner. */
export function deadlineNotices(
  lineIds: readonly string[],
  lines: readonly ReviewLine[],
  nameOf: (id: string) => string,
  at: string,
): Notification[] {
  return lines
    .filter((l) => lineIds.includes(l.id))
    .flatMap((l) => {
      const message = `Access for ${nameOf(l.userId)} lapsed at the ${REVIEW_QUARTER} review deadline.`;
      return unique([l.userId, l.ownerId]).map((to) => accessNotice(`NTF-ACR-DL-${l.id}-${to}`, to, l.userId, message, at));
    });
}

/**
 * WF-011 step 5. The VP of the function a line sits in: the first "VP of …" up the line
 * owner's reporting line. None when the owner is a VP, or sits outside the functions.
 */
export function functionVpOf(ownerId: string, people: readonly Stakeholder[]): Stakeholder | null {
  const seen = new Set<string>();
  let current = people.find((p) => p.id === ownerId);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    const managerId = managerIdOf(current, people);
    const manager = managerId ? people.find((p) => p.id === managerId) : undefined;
    if (manager?.role.startsWith('VP of')) return manager;
    current = manager;
  }
  return null;
}

/** The id prefix of a review decision notice. Under NTF-ACR-, so the bell opens the review. */
export const REVIEW_NOTICE_PREFIX = 'NTF-ACR-RV-';

/**
 * WF-011 step 5. A removal tells the person ("Your access was removed by <name> on Oct 31,
 * 2026: <reason>. Contact the Platform Admin to restore it."), the VP of the function
 * ("Regional Retail Manager, India removed Store Manager, … from the Q4 2026 review on
 * Oct 31.") and the Platform Admin ("Access removed: <person> (by <name>). Re-grant from
 * Roles & access if this was a mistake."). A confirmation tells the person ("Your access as
 * SEO Specialist was confirmed by SEO Manager, Brand Websites for the Q4 2026 review.").
 */
export function reviewDecisionNotices(
  line: Pick<ReviewLine, 'id' | 'userId' | 'ownerId' | 'role'>,
  decision: Exclude<ReviewDecision, 'Pending'>,
  input: { actorId: string; reason?: string; people: readonly Stakeholder[]; nameOf: (id: string) => string; at: string; today?: string },
): Notification[] {
  const actor = input.nameOf(input.actorId);
  const person = input.nameOf(line.userId);
  const today = input.today ?? TODAY;
  const out: Notification[] = [];
  const add = (to: string | undefined, message: string) => {
    if (!to || to === input.actorId || out.some((n) => n.recipientStakeholderId === to)) return;
    out.push(accessNotice(`${REVIEW_NOTICE_PREFIX}${line.id}-${to}`, to, line.userId, message, input.at));
  };
  if (decision === 'Confirmed') {
    add(line.userId, `Your access as ${line.role} was confirmed by ${actor} for the ${REVIEW_QUARTER} review.`);
    return out;
  }
  add(line.userId, `Your access was removed by ${actor} on ${fmtDate(today)}: ${asClause(input.reason)}. Contact the Platform Admin to restore it.`);
  add(functionVpOf(line.ownerId, input.people)?.id, `${actor} removed ${person} from the ${REVIEW_QUARTER} review on ${fmtDateShort(today)}.`);
  for (const admin of input.people.filter((p) => p.role === ACCESS_OWNER_ROLE)) {
    add(admin.id, `Access removed: ${person} (by ${actor}). Re-grant from Roles & access if this was a mistake.`);
  }
  return out;
}

/** Removed grants a re-grant restores: this review's removal, not older history. */
export const restorableGrantIds = (userId: string, grants: readonly AccessGrant[]): string[] =>
  grants.filter((g) => g.userId === userId && g.status === 'Removed' && g.removedReason !== 'Workday role change').map((g) => g.id);

export const canRegrant = (role: AppRole): boolean => role === ACCESS_OWNER_ROLE;

/* ------------------------------------------------------------------ */
/* Access requests                                                     */
/* ------------------------------------------------------------------ */

export type RequestStatus = 'Awaiting HR' | 'Awaiting security' | 'Awaiting Platform Admin' | 'Approved' | 'Rejected';

/**
 * XC-017. A scope request (a brand, business unit or region, decided by HR then security)
 * or a page request (one page the person's role does not open, decided by the Platform
 * Admin). Rows saved before page requests existed carry no kind and are scope requests.
 */
export type RequestKind = 'scope' | 'page' | 'agency-user';

/**
 * Report R63. A new agency user: a person who is not yet anyone in the app, requested by
 * a business lead for one brand of an agency's contract, and decided by HR then security
 * as any scope request is. Approved, they are onboarded with that brand only.
 */
export interface NewAgencyPerson {
  name: string;
  email: string;
  agencyId: string;
}

/** Report R63. An agency user onboarded through an approved request. */
export interface OnboardedAgencyUser {
  id: string;
  name: string;
  email: string;
  role: AppRole;
  agencyId: string;
  brandIds: string[];
  requestId: string;
  onboardedOn: string;
}

export const AGENCY_USERS_COLLECTION = 'access.agencyUsers';

export interface AgencyUserDraft {
  agencyId: string;
  name: string;
  email: string;
  brandId: string;
  reason: string;
}

export function validateAgencyUserDraft(draft: AgencyUserDraft): Partial<Record<keyof AgencyUserDraft, string>> {
  const errors: Partial<Record<keyof AgencyUserDraft, string>> = {};
  if (!draft.agencyId) errors.agencyId = 'Choose the agency.';
  if (draft.name.trim().length < 3) errors.name = "Enter the person's full name.";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(draft.email.trim())) errors.email = 'Enter a work email address.';
  if (!draft.brandId) errors.brandId = 'Choose the brand they work on.';
  if (draft.reason.trim().length < 10) errors.reason = 'Give a reason of at least 10 characters.';
  return errors;
}

export const isAgencyUserRequest = (request: Pick<AccessRequest, 'kind'>): boolean => request.kind === 'agency-user';

export interface AccessRequest {
  id: string;
  kind?: RequestKind;
  raisedBy: string;
  forUserId: string;
  /** A page request holds 'Enterprise' and '' here; its subject is `pageKey`. */
  level: GrantLevel;
  scopeId: string;
  /** XC-017: the nav key of the page asked for, on a page request. */
  pageKey?: string;
  /** XC-017: the address the person was on when they asked. */
  pagePath?: string;
  reason: string;
  status: RequestStatus;
  hrBy?: string;
  securityBy?: string;
  /** XC-017: the Platform Admin who approved a page request. */
  approvedBy?: string;
  rejectedBy?: string;
  /** XC-004: why it was rejected, as the person who rejected it wrote it. */
  rejectionReason?: string;
  /** Report R63: the person an agency-user request onboards. */
  newPerson?: NewAgencyPerson;
}

export const isPageRequest = (request: Pick<AccessRequest, 'kind'>): boolean => request.kind === 'page';

/** XC-017: who decides a page request. */
export const PAGE_REQUEST_DECIDER: AppRole = ACCESS_OWNER_ROLE;

export const canRequestAccess = (role: AppRole): boolean => BUSINESS_LEAD_ROLES.includes(role);

export interface RequestDraft {
  forUserId: string;
  level: GrantLevel;
  scopeId: string;
  reason: string;
}

export function validateRequest(draft: RequestDraft): Partial<Record<keyof RequestDraft, string>> {
  const errors: Partial<Record<keyof RequestDraft, string>> = {};
  if (!draft.forUserId) errors.forUserId = 'Choose who the access is for.';
  if (draft.level !== 'Enterprise' && !draft.scopeId) errors.scopeId = 'Choose the scope to grant.';
  if (draft.reason.trim().length < 10) errors.reason = 'Give a reason of at least 10 characters.';
  return errors;
}

/**
 * WF-011 step 1 (ACCESS-004). Whom a person may request access for: themselves and their
 * direct reports. The CMO may request for anyone (**Assumption**, per the fix list), so
 * nobody below the CMO can raise a request for the CMO.
 */
export const REQUEST_FOR_ANYONE_ROLES: readonly AppRole[] = ['CMO'];

export function requestableFor<T extends Stakeholder>(actor: Pick<Stakeholder, 'id' | 'role'>, people: readonly T[]): T[] {
  if (REQUEST_FOR_ANYONE_ROLES.includes(actor.role)) return [...people];
  return people.filter((p) => p.id === actor.id || managerIdOf(p, people) === actor.id);
}

/** Null when `actor` may raise a request for `forUserId`, or why not. Enforced on raise, not only in the picker. */
export function requestForRefusal(actor: Pick<Stakeholder, 'id' | 'role'>, forUserId: string, people: readonly Stakeholder[]): string | null {
  if (!canRequestAccess(actor.role)) return 'Your role cannot raise access requests.';
  if (requestableFor(actor, people).some((p) => p.id === forUserId)) return null;
  return 'You can request access for yourself and your direct reports only.';
}

/** The people who hold a role in this pack: who "HR" and "security" are here. */
export function holdersOf(role: AppRole, pack: DemoPackId = activeDemoPackId()): Stakeholder[] {
  return accessPeople(pack).filter((p) => p.role === role);
}

const namesOf = (role: AppRole, pack?: DemoPackId): string => holdersOf(role, pack).map((p) => p.name).join(', ') || role;
const nameIn = (id: string, pack?: DemoPackId): string => accessPeople(pack).find((p) => p.id === id)?.name ?? id;

/** ACCESS-006. Where an open request waits, by name: "Waiting on HR: Chief Executive, Meridian Consumer Group". */
export function waitingLine(request: Pick<AccessRequest, 'status'>, pack?: DemoPackId): string | null {
  if (request.status === 'Awaiting Platform Admin') return `Waiting on Platform Admin: ${namesOf(PAGE_REQUEST_DECIDER, pack)}`;
  if (request.status === 'Awaiting HR') return `Waiting on HR: ${namesOf(HR_ROLE, pack)}`;
  if (request.status === 'Awaiting security') return `Waiting on security: ${namesOf(SECURITY_ROLE, pack)}`;
  return null;
}

/** ACCESS-006. Who closed a request: "Closed: approved by Claims Counsel, Enterprise Legal". */
export function closedLine(request: Pick<AccessRequest, 'status' | 'securityBy' | 'approvedBy' | 'rejectedBy'>, pack?: DemoPackId): string | null {
  const approver = request.securityBy ?? request.approvedBy;
  if (request.status === 'Approved') return `Closed: approved by ${approver ? nameIn(approver, pack) : 'security'}`;
  if (request.status === 'Rejected') return `Closed: rejected by ${request.rejectedBy ? nameIn(request.rejectedBy, pack) : 'a decider'}`;
  return null;
}

/**
 * Null when the actor may decide this request now, or why they may not. A closed request
 * says who closed it; an open one says whom it waits on, and the decider is told only
 * when it is their own request.
 */
export function requestRefusal(request: AccessRequest, actorId: string, actorRole: AppRole): string | null {
  const closed = closedLine(request);
  if (closed) return closed;
  const decider = request.status === 'Awaiting HR' ? HR_ROLE : request.status === 'Awaiting Platform Admin' ? PAGE_REQUEST_DECIDER : SECURITY_ROLE;
  const waiting = waitingLine(request) ?? 'This request is closed.';
  if (request.raisedBy === actorId || request.forUserId === actorId) {
    return actorRole === decider ? 'You cannot decide a request you raised or one for your own access.' : waiting;
  }
  return actorRole === decider ? null : waiting;
}

/**
 * The approval's patch and, XC-001, its event on the access request row: HR's approval
 * waits on security (each security holder told, and the raiser); the last approval is
 * decided (the person, the raiser and the Platform Admin told). `decidedNotices` writes them.
 */
export function approveRequest(request: AccessRequest, actorId: string): { patch: Partial<AccessRequest>; event: DecisionEvent } {
  const patch: Partial<AccessRequest> =
    request.status === 'Awaiting Platform Admin'
      ? { status: 'Approved', approvedBy: actorId }
      : request.status === 'Awaiting HR'
        ? { status: 'Awaiting security', hrBy: actorId }
        : { status: 'Approved', securityBy: actorId };
  const waiting = patch.status === 'Awaiting security';
  return {
    patch,
    event: { notice: REQUEST_NOTICE_PREFIX, kind: waiting ? 'waiting' : 'decided', subjectId: request.id, actorId, outcome: waiting ? 'Approved by HR' : 'Approved' },
  };
}

/** The person whose decision `after` records: never told of it (XC-001). */
const deciderOf = (after: AccessRequest): string | undefined =>
  after.status === 'Awaiting security' ? after.hrBy
    : after.status === 'Approved' ? (after.securityBy ?? after.approvedBy)
      : after.status === 'Rejected' ? after.rejectedBy : undefined;

/** The grant a request lands, carrying the request and the day (ACCESS-008). */
export function grantFromRequest(request: AccessRequest, on: string = TODAY): Omit<AccessGrant, 'id'> {
  return {
    userId: request.forUserId, level: request.level, scopeId: request.scopeId, status: 'Active', source: 'Access request',
    requestId: request.id, grantedOn: on,
  };
}

/* ------------------------------------------------------------------ */
/* Page-access requests (XC-017)                                       */
/* ------------------------------------------------------------------ */

export const PAGE_REASON_ERROR = 'Give a reason of at least 10 characters.';

/** A reason is required, by the same measure as a scope request's. */
export const pageReasonError = (reason: string): string | null => (reason.trim().length < 10 ? PAGE_REASON_ERROR : null);

/** The request this person already has open for this page, if any: a second one is not raised. */
export const openPageRequestOf = (userId: string, pageKey: string, requests: readonly AccessRequest[]): AccessRequest | undefined =>
  requests.find((r) => isPageRequest(r) && r.forUserId === userId && r.pageKey === pageKey && r.status === 'Awaiting Platform Admin');

/**
 * The row a page request stores. A person asks for themselves only, from the restricted
 * screen of the page they were refused; it waits on the Platform Admin.
 */
export function pageRequestRow(input: { userId: string; pageKey: string; pagePath?: string; reason: string }): Omit<AccessRequest, 'id'> {
  return {
    kind: 'page',
    raisedBy: input.userId,
    forUserId: input.userId,
    level: 'Enterprise',
    scopeId: '',
    pageKey: input.pageKey,
    ...(input.pagePath ? { pagePath: input.pagePath } : {}),
    reason: input.reason.trim(),
    status: 'Awaiting Platform Admin',
  };
}

/** Null when this person may raise a page request now, or why not. */
export function pageRequestRefusal(
  input: { userId: string; pageKey: string; reason: string },
  requests: readonly AccessRequest[],
  pageGrants: readonly PageGrant[],
): string | null {
  if (!input.userId) return 'Sign in to request access.';
  if (pageGrants.some((g) => g.userId === input.userId && g.pageKey === input.pageKey && g.status === 'Active')) return 'You already hold this page.';
  const open = openPageRequestOf(input.userId, input.pageKey, requests);
  if (open) return `${open.id} for this page is already waiting on the Platform Admin.`;
  return pageReasonError(input.reason);
}

/** The page grant an approved page request lands. */
export function pageGrantFromRequest(request: AccessRequest, on: string = TODAY): Omit<PageGrant, 'id'> {
  return { userId: request.forUserId, pageKey: request.pageKey ?? '', status: 'Active', requestId: request.id, grantedOn: on };
}

/** ACCESS-008. "Sparkle Dish, from access request ARQ-002, Oct 31, 2026"; null for a grant no request made. */
export function grantSourceLine(grant: Pick<AccessGrant, 'requestId' | 'grantedOn'>, scope: string): string | null {
  if (!grant.requestId) return null;
  return `${scope}, from access request ${grant.requestId}${grant.grantedOn ? `, ${fmtDate(grant.grantedOn)}` : ''}`;
}

/* WF-011 notices (XC-001): each step of a request tells whoever acts next, and the person. */

/** What a notice names: people, and the scope in the page's words ("Sparkle Dish", "India"). */
export interface NoticeNames {
  nameOf: (id: string) => string;
  scopeOf: (request: Pick<AccessRequest, 'kind' | 'pageKey' | 'level' | 'scopeId'>) => string;
  at: string;
  pack?: DemoPackId;
}

const requestNotice = (request: AccessRequest, step: string, to: string, message: string, at: string): Notification =>
  accessNotice(`${REQUEST_NOTICE_PREFIX}${request.id}-${step}-${to}`, to, request.forUserId, message, at);

/** The id prefix the bell routes to Roles & access > Requests. */
export const REQUEST_NOTICE_PREFIX = 'NTF-ARQ-';

/**
 * Step 1. HR: "ARQ-002: Brand Manager, Beauty & Personal Care requests Sparkle Dish access
 * for <name>." The person, unless they raised it themselves: "Access to Sparkle Dish was
 * requested for you by <raiser>; awaiting HR."
 */
export function raisedNotices(request: AccessRequest, names: NoticeNames): Notification[] {
  if (isPageRequest(request)) {
    /* XC-017: "ARQ-002: Trade Marketer, India asks to open Integrations: <reason>." to each Platform Admin. */
    const message = `${request.id}: ${names.nameOf(request.forUserId)} asks to open ${names.scopeOf(request)}: ${asClause(request.reason)}.`;
    return holdersOf(PAGE_REQUEST_DECIDER, names.pack)
      .filter((p) => p.id !== request.raisedBy)
      .map((p) => requestNotice(request, 'ADM', p.id, message, names.at));
  }
  const raiser = names.nameOf(request.raisedBy);
  const person = names.nameOf(request.forUserId);
  const scope = names.scopeOf(request);
  const hr = holdersOf(HR_ROLE, names.pack)
    .filter((p) => p.id !== request.raisedBy)
    .map((p) => requestNotice(request, 'HR', p.id, `${request.id}: ${raiser} requests ${scope} access for ${person}.`, names.at));
  const subject = request.forUserId === request.raisedBy
    ? []
    : [requestNotice(request, 'FOR', request.forUserId, `Access to ${scope} was requested for you by ${raiser}; awaiting HR.`, names.at)];
  return [...hr, ...subject];
}

/**
 * Steps 2 and 3, once the decision is stored on `after`. HR approved: security ("ARQ-002:
 * access for <person> to <scope> waits on your security approval.") and the raiser.
 * Security approved: the person ("You now have <scope> access, from request ARQ-002, Oct
 * 31, 2026."), the raiser ("ARQ-002 approved: <person> now has <scope>.") and the Platform
 * Admin. Rejected at either step: the raiser and the person ("ARQ-003 was rejected by
 * <name>: <reason>.").
 */
export function decidedNotices(after: AccessRequest, names: NoticeNames, on: string = TODAY): Notification[] {
  const person = names.nameOf(after.forUserId);
  const scope = names.scopeOf(after);
  const out: Notification[] = [];
  const decider = deciderOf(after);
  const add = (step: string, to: string, message: string) => {
    if (to && to !== decider && !out.some((n) => n.recipientStakeholderId === to)) out.push(requestNotice(after, step, to, message, names.at));
  };
  if (after.status === 'Awaiting security') {
    for (const p of holdersOf(SECURITY_ROLE, names.pack)) {
      if (p.id !== after.raisedBy && p.id !== after.forUserId) add('SEC', p.id, `${after.id}: access for ${person} to ${scope} waits on your security approval.`);
    }
    add('HROK', after.raisedBy, `${after.id} was approved by ${after.hrBy ? names.nameOf(after.hrBy) : 'HR'} for HR. It now waits on security.`);
  } else if (after.status === 'Approved' && isPageRequest(after)) {
    /* XC-017: the requester is told the page is open, and from which request. */
    add('GRANT', after.forUserId, `${after.id} approved by ${after.approvedBy ? names.nameOf(after.approvedBy) : 'the Platform Admin'}: you can now open ${scope}, from ${fmtDate(on)}.`);
  } else if (after.status === 'Approved') {
    add('GRANT', after.forUserId, `You now have ${scope} access, from request ${after.id}, ${fmtDate(on)}.`);
    add('DONE', after.raisedBy, `${after.id} approved: ${person} now has ${scope}.`);
    for (const p of holdersOf(ACCESS_OWNER_ROLE, names.pack)) {
      add('ADMIN', p.id, `${after.id} approved: ${person} now has ${scope} access, granted from the request.`);
    }
  } else if (after.status === 'Rejected') {
    const by = after.rejectedBy ? names.nameOf(after.rejectedBy) : 'a decider';
    const message = `${after.id} was rejected by ${by}: ${asClause(after.rejectionReason)}.`;
    add('REJ', after.raisedBy, message);
    add('REJ', after.forUserId, message);
  }
  return out;
}

/** XC-005. The toast after a decision: "ARQ-002 approved. It now waits on security." */
export function decisionToast(after: AccessRequest, names: Pick<NoticeNames, 'nameOf' | 'scopeOf'>): string {
  if (after.status === 'Awaiting security') return `${after.id} approved. It now waits on security.`;
  if (after.status === 'Approved' && isPageRequest(after)) return `${after.id} approved. ${names.nameOf(after.forUserId)} can now open ${names.scopeOf(after)}.`;
  if (after.status === 'Approved') return `${after.id} approved. ${names.nameOf(after.forUserId)} now has ${names.scopeOf(after)}.`;
  if (after.raisedBy === after.forUserId) return `${after.id} rejected. ${names.nameOf(after.forUserId)} is told why.`;
  return `${after.id} rejected. ${names.nameOf(after.raisedBy)} and ${names.nameOf(after.forUserId)} are told why.`;
}

/* ------------------------------------------------------------------ */
/* Workday role change sync (FR-X4.06)                                 */
/* ------------------------------------------------------------------ */

export const SYNC_WINDOW_MINUTES = 60;

/** Pending in the feed, synced by the hourly job, applied at the person's next login. */
export type RoleChangeStatus = 'Pending' | 'Synced' | 'Applied';

export interface RoleChange {
  id: string;
  userId: string;
  summary: string;
  /** ISO timestamp the feed delivered it. */
  receivedAt: string;
  removes: { level: GrantLevel; scopeId: string }[];
  adds: { level: GrantLevel; scopeId: string }[];
  status: RoleChangeStatus;
  syncedAt?: string;
}

/** FR-X4.06. The latest a change may land in app. */
export const syncDueBy = (change: Pick<RoleChange, 'receivedAt'>): string =>
  isoAt(Date.parse(change.receivedAt) + SYNC_WINDOW_MINUTES * 60_000);

/** The hourly job: every pending row is stamped no later than its due time. */
export function runSync(changes: readonly RoleChange[]): { id: string; patch: Pick<RoleChange, 'status' | 'syncedAt'> }[] {
  return changes
    .filter((c) => c.status === 'Pending')
    .map((c) => ({ id: c.id, patch: { status: 'Synced' as const, syncedAt: syncDueBy(c) } }));
}

/**
 * ACCESS-012. "<person> moved from India to United Kingdom; access changes at next login."
 * to the moved person and their old and new line owners. The owner before the move is
 * the one on their review line; after it, whoever `ownerAfter` names.
 */
export function syncNotices(input: {
  changeIds: readonly string[];
  changes: readonly RoleChange[];
  lines: readonly Pick<ReviewLine, 'userId' | 'ownerId'>[];
  ownerAfter: (userId: string) => string;
  nameOf: (id: string) => string;
  regionName: (id: string) => string;
  at: string;
}): Notification[] {
  return input.changes
    .filter((c) => input.changeIds.includes(c.id))
    .flatMap((c) => {
      const from = c.removes.find((r) => r.level === 'Region');
      const to = c.adds.find((a) => a.level === 'Region');
      const move = from && to ? `moved from ${input.regionName(from.scopeId)} to ${input.regionName(to.scopeId)}` : c.summary.toLowerCase();
      const message = `${input.nameOf(c.userId)} ${move}; access changes at next login.`;
      const before = input.lines.find((l) => l.userId === c.userId)?.ownerId ?? '';
      return unique([c.userId, before, input.ownerAfter(c.userId)]).map((rcpt) =>
        accessNotice(`NTF-ACR-WD-${c.id}-${rcpt}`, rcpt, c.userId, message, input.at));
    });
}

export interface LoginApplication {
  appliedChangeIds: string[];
  removeGrantIds: string[];
  addGrants: Omit<AccessGrant, 'id'>[];
}

/**
 * FR-X4.06 acceptance. A synced change bites when its person next signs in, and not
 * before, so nobody loses a page they are in the middle of.
 */
export function applyAtLogin(userId: string, changes: readonly RoleChange[], grants: readonly AccessGrant[]): LoginApplication {
  const due = changes.filter((c) => c.userId === userId && c.status === 'Synced');
  const mine = grants.filter((g) => g.userId === userId && g.status === 'Active');
  return {
    appliedChangeIds: due.map((c) => c.id),
    removeGrantIds: due.flatMap((c) =>
      c.removes.flatMap((r) => mine.filter((g) => g.level === r.level && g.scopeId === r.scopeId).map((g) => g.id)),
    ),
    addGrants: due.flatMap((c) =>
      c.adds.map((a) => ({ userId, level: a.level, scopeId: a.scopeId, status: 'Active' as const, source: 'Workday sync' as const })),
    ),
  };
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

export interface AccessSeed {
  grants: AccessGrant[];
  reviewLines: ReviewLine[];
  requests: AccessRequest[];
  roleChanges: RoleChange[];
}

/** Left pending so the deadline has something to bite on. Never the owners. */
const PENDING_OVERLAY: readonly Parameters<typeof overlayIdOf>[0][] = ['trade', 'field'];
/** One line waiting on a manager in each function, so a manager has a decision to make. */
const PENDING_TEAM: readonly NewOrgRole[] = ['Store Manager', 'Copywriter', 'SEO Specialist', 'Media Buyer'];

const seedCache = new Map<DemoPackId, AccessSeed>();

export function getAccessSeed(pack: DemoPackId = activeDemoPackId()): AccessSeed {
  const cached = seedCache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const people = accessPeople(pack);
  const pending = new Set([...PENDING_OVERLAY.map(overlayIdOf), ...PENDING_TEAM.map(orgPersonIdOf)]);

  const reviewLines = people.map((person, index): ReviewLine => {
    const daysAgo = 1 + Math.floor(stableFraction(`${pack}:${person.id}:login`) * 58);
    const isPending = pending.has(person.id);
    const ownerId = reviewOwnerOf(person, people);
    return {
      id: `ARL-${String(index + 1).padStart(3, '0')}`,
      userId: person.id,
      role: person.role,
      lastLogin: isoAt(DEMO_NOW_MS - daysAgo * DAY_MS).slice(0, 10),
      ownerId,
      decision: isPending ? 'Pending' : 'Confirmed',
      decidedBy: isPending ? undefined : ownerId,
    };
  });

  /* A lead requests what they hold, which a one-brand reader of the queue may not. */
  const leadPerson = db.stakeholders.find((s) => s.role === 'Brand Manager') ?? people[0];
  const lead = leadPerson.id;
  const second = leadPerson.brandIds.find((id) => id !== focusBrandId(pack)) ?? leadPerson.brandIds[0] ?? '';
  const requests: AccessRequest[] = [
    {
      id: 'ARQ-001',
      raisedBy: lead,
      forUserId: overlayIdOf('trade'),
      level: 'Brand',
      scopeId: second,
      reason: 'Covering a second brand for the retail planning round.',
      status: 'Awaiting HR',
    },
  ];

  /* One pending change per pack: the regional lead moves out of their region. */
  const from = focusRegionId(pack);
  const to = db.regions.find((r) => r.id !== from)?.id ?? from;
  const regionName = (id: string): string => db.regions.find((r) => r.id === id)?.name ?? id;
  const roleChanges: RoleChange[] = [
    {
      id: 'WDC-001',
      userId: overlayIdOf('regional'),
      summary: `Moved from ${regionName(from)} to ${regionName(to)}`,
      receivedAt: isoAt(DEMO_NOW_MS - HOUR_MS / 3),
      removes: [{ level: 'Region', scopeId: from }],
      adds: [{ level: 'Region', scopeId: to }],
      status: 'Pending',
    },
  ];

  const seed = { grants: seedGrants(pack), reviewLines, requests, roleChanges };
  seedCache.set(pack, seed);
  return seed;
}
