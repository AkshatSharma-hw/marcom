/**
 * The approval rules of the Marketing Department Organizational Structure, as pure
 * functions: who a submission goes to, who may decide it, and what a decision needs.
 *
 * Each module keeps its own record and its own screen. This file holds only what the
 * document says once for all of them, so a rule cannot read differently in two modules.
 * It imports the role table, the config-only rule and the bell item builder (notifyItem,
 * which reads only the demo clock) and nothing else, so any data module may read it at load.
 */

import type { Notification } from '@/data/types';
import { isConfigOnly } from '@/lib/configOnly';
import { MIN_REASON_LENGTH } from '@/lib/decisionConfirm';
import { notifyEach, type DecisionEvent } from '@/lib/notifyItem';
import { orgRoleHas, orgRoleOf } from '@/lib/orgRoles';

/* ------------------------------------------------------------------ */
/* Who a submission goes to                                            */
/* ------------------------------------------------------------------ */

/**
 * Where the document names a reviewer that the reporting line does not reach. A POS
 * Material Designer reports to the Trade Marketing Specialist, and submits "for review
 * by a Creative Lead". A Store Manager's only submission is on M7.1, whose approver is
 * the Store Marketing Manager.
 */
const SUBMITS_TO: Readonly<Record<string, string>> = {
  'POS Material Designer': 'Creative Lead',
  'Store Manager': 'Store Marketing Manager',
};

/** A lead is someone who can decide what lands in the approvals inbox. */
const canLead = (role: string): boolean => orgRoleHas(role, 'approvals', 'A') || role === 'CMO';

/**
 * The role a person's submission goes to: the nearest role up the reporting line that
 * can approve. A Junior Analyst's lead holds no approval right, so it goes one further.
 */
export function leadRoleOf(role: string): string | undefined {
  let next = SUBMITS_TO[role] ?? orgRoleOf(role)?.reportsTo ?? undefined;
  while (next && !canLead(next)) next = orgRoleOf(next)?.reportsTo ?? undefined;
  return next;
}

/** A role's VP: whoever reports to the CMO on its line. A function lead is its own. */
export function functionHeadOf(role: string): string | undefined {
  let current = orgRoleOf(role);
  while (current?.reportsTo && current.reportsTo !== 'CMO') current = orgRoleOf(current.reportsTo);
  return current?.reportsTo === 'CMO' ? current.role : undefined;
}

/** The document: the lead within scope, the VP across the function, the CMO beyond it. */
export type ApprovalReach = 'Scope' | 'Function' | 'Enterprise';

export function approverRoleFor(role: string, reach: ApprovalReach): string | undefined {
  if (reach === 'Enterprise') return 'CMO';
  return reach === 'Function' ? functionHeadOf(role) : leadRoleOf(role);
}

interface RoutedPerson {
  id: string;
  role: string;
  brandIds: readonly string[];
}

/**
 * EXEC-001, AGOV-002, CRE-001. Of the people who hold a brand, the one holding the fewest
 * brands: the brand's own Brand Manager before a head who holds every brand. Ties keep
 * their order, so a route that had one candidate is unchanged.
 */
export function narrowestHolder<T extends { brandIds: readonly string[] }>(people: readonly T[]): T | undefined {
  return people.reduce<T | undefined>((best, p) => (!best || p.brandIds.length < best.brandIds.length ? p : best), undefined);
}

/**
 * The person a submission reaches: the nearest lead who holds the brand. Nobody is their
 * own lead. Where no one on the line holds the brand there is no route, and the caller
 * keeps its own.
 */
export function leadFor<T extends RoutedPerson>(
  submitter: Pick<RoutedPerson, 'id' | 'role'>,
  brandId: string,
  people: readonly T[],
): T | undefined {
  for (let role = leadRoleOf(submitter.role); role; role = leadRoleOf(role)) {
    const found = narrowestHolder(people.filter((p) => p.role === role && p.id !== submitter.id && p.brandIds.includes(brandId)));
    if (found) return found;
  }
  return undefined;
}

/* ------------------------------------------------------------------ */
/* No self-approval                                                    */
/* ------------------------------------------------------------------ */

export const OWN_DECISION_REFUSAL = 'You raised this, so someone else must decide it.';

/** Whether this person raised or owns what they are about to decide. */
export const isOwnDecision = (actorId: string, ...involvedIds: readonly (string | undefined)[]): boolean =>
  actorId !== '' && involvedIds.includes(actorId);

/** One step of a route: the person it is routed to, and who raised the item. */
export interface RoutedStep {
  routedTo: string;
  raisedBy?: string;
}

export const NOT_ROUTED_TO_YOU = 'Only the person this step is routed to can decide it.';

/**
 * XC-002. The one test for a routed step: only the person it is routed to decides it, and
 * never the person who raised the item. Modules whose steps are a person and a submitter
 * ask this; the ones with signer sets and role routes keep their own rule.
 */
export function stepDecisionRefusal(step: RoutedStep, actorId: string): string | null {
  if (isOwnDecision(actorId, step.raisedBy)) return OWN_DECISION_REFUSAL;
  return actorId !== '' && actorId === step.routedTo ? null : NOT_ROUTED_TO_YOU;
}

export const canDecideStep = (step: RoutedStep, actorId: string): boolean => stepDecisionRefusal(step, actorId) === null;

/**
 * What everyone else reads in place of the buttons: the submitter "You raised this, so
 * <name> decides it.", anyone else "Waiting on <name>". Null for the person who decides.
 */
export function stepWaitingLine(step: RoutedStep, viewerId: string, routedName: string): string | null {
  if (canDecideStep(step, viewerId)) return null;
  return isOwnDecision(viewerId, step.raisedBy) ? `You raised this, so ${routedName} decides it.` : `Waiting on ${routedName}`;
}

/**
 * Report R20. One person never decides two gates of the same item: whoever decided one
 * gate leaves the next to someone else, whatever roles they hold. Null when this person
 * has decided no other gate of it.
 */
export function otherGateDecidedBy(
  approvals: readonly { gate: string; status: string; decidedByStakeholderId?: string }[],
  gate: string,
  actorId: string,
): string | null {
  const other = approvals.find((a) => a.gate !== gate && a.status !== 'Pending' && actorId !== '' && a.decidedByStakeholderId === actorId);
  return other ? `You decided the ${other.gate} gate on this, so another person must decide the ${gate} gate.` : null;
}

/**
 * Report R29. The approver of a request is set by the rules, never picked by the person
 * asking: of the people in an approving role who hold the item's brand and work its
 * market, the narrowest holder. Never the requester. `marketsOf` gives the regions a
 * person works, or null for every region.
 */
export function scopedApproverFor<T extends { id: string; role: string; brandIds: readonly string[] }>(
  people: readonly T[],
  roles: readonly string[],
  target: { brandId: string; regionIds: readonly string[] },
  marketsOf: (person: T) => readonly string[] | null,
  requesterId: string,
): T | undefined {
  const inMarket = (p: T): boolean => {
    const markets = marketsOf(p);
    return markets === null || target.regionIds.length === 0 || target.regionIds.some((r) => markets.includes(r));
  };
  return narrowestHolder(
    people.filter((p) => roles.includes(p.role) && p.id !== requesterId && (!target.brandId || p.brandIds.includes(target.brandId)) && inMarket(p)),
  );
}

/** Report R39. The three answers a decision offers: approve, send back for changes, or reject with a reason. */
export type ReviewVerdict = 'Approved' | 'Changes requested' | 'Rejected';

/**
 * Report R39. Why this verdict cannot be recorded with this note, or null. Sending back
 * and rejecting say why (the shared reason rule); an approval's note stays optional.
 */
export function verdictNoteProblem(verdict: ReviewVerdict, note: string): string | null {
  if (verdict === 'Approved') return null;
  const text = note.trim();
  if (text.length >= MIN_REASON_LENGTH) return null;
  return verdict === 'Rejected'
    ? `Give the reason for rejecting, of at least ${MIN_REASON_LENGTH} characters.`
    : `Say what needs to change, in at least ${MIN_REASON_LENGTH} characters.`;
}

/* ------------------------------------------------------------------ */
/* A decision that must say why                                        */
/* ------------------------------------------------------------------ */

/**
 * APPR-001. An escalated item and a high-risk item are decided with a comment, whatever
 * the decision, so the record says why a senior approver let it through or stopped it.
 * Null when a comment stays optional. Every decision path reads this one rule.
 */
export function decisionCommentRequirement(ctx: { escalated?: boolean; tier?: string | null }): string | null {
  if (ctx.escalated) return 'This approval was escalated, so the decision needs a comment.';
  if (ctx.tier === 'high') return 'This is a high-risk item, so the decision needs a comment.';
  return null;
}

/* ------------------------------------------------------------------ */
/* A lead's review of a submission                                     */
/* ------------------------------------------------------------------ */

export type LeadReviewState = 'Waiting' | 'Approved' | 'Changes requested';

/** Rides on the record it reviews, so the module's own record says where it stands. */
export interface LeadReview {
  submittedBy: string;
  /** ISO timestamp */
  submittedAt: string;
  leadRole: string;
  leadStakeholderId: string;
  state: LeadReviewState;
  decidedBy?: string;
  decidedAt?: string;
  note?: string;
  /** APPR-004. Set when the first lead could not clear it and passed it up. */
  escalatedFrom?: { stakeholderId: string; role: string; at: string; reason: string };
  /** WF-007 (PLAN-006). Set when a first lead cleared it and it moved on to a second lead. */
  clearedBy?: { stakeholderId: string; role: string; at: string };
  /** WF-007 (PLAN-005). Set when the submitter sent it back to the lead after a send-back. */
  resubmittedAt?: string;
}

/** Null when nobody on the line holds the brand, which the caller says on screen. */
export function leadReviewFor<T extends RoutedPerson>(
  submitter: Pick<RoutedPerson, 'id' | 'role'>,
  brandId: string,
  people: readonly T[],
  at: string,
): LeadReview | null {
  const lead = leadFor(submitter, brandId, people);
  if (!lead) return null;
  return { submittedBy: submitter.id, submittedAt: at, leadRole: lead.role, leadStakeholderId: lead.id, state: 'Waiting' };
}

/** Why this person cannot decide this review, or null. The review names who decides it. */
export function leadDecisionBlock(review: LeadReview, actorId: string): string | null {
  if (review.state !== 'Waiting') return 'This review has already been decided.';
  if (isOwnDecision(actorId, review.submittedBy)) return OWN_DECISION_REFUSAL;
  return actorId === review.leadStakeholderId ? null : `This is routed to the ${review.leadRole}.`;
}

export function decideLeadReview(
  review: LeadReview,
  decision: Exclude<LeadReviewState, 'Waiting'>,
  actorId: string,
  note: string,
  at: string,
): LeadReview {
  return { ...review, state: decision, decidedBy: actorId, decidedAt: at, note: note.trim() };
}

/* ------------------------------------------------------------------ */
/* Two people on one decision                                          */
/* ------------------------------------------------------------------ */

/** The document: a Creative Lead and the VP of Brand approve a claim together. */
export const CLAIM_SIGNERS: readonly string[] = ['Creative Lead', 'VP of Brand'];

export interface SignOff {
  role: string;
  stakeholderId: string;
  /** ISO date */
  on: string;
  /** DAM-002. Why the signer approved over an open conflict. */
  note?: string;
}

/** Why this person cannot add their name, or null. One person never fills two places. */
export function signOffBlock(
  signOffs: readonly SignOff[],
  actor: { id: string; role: string },
  signers: readonly string[],
): string | null {
  if (!signers.includes(actor.role)) return `This needs the ${signers.join(' and the ')}.`;
  if (signOffs.some((s) => s.stakeholderId === actor.id)) return 'You have already signed this, so another approver must sign.';
  return signOffs.some((s) => s.role === actor.role) ? `The ${actor.role} has already signed this.` : null;
}

export const allSigned = (signOffs: readonly SignOff[], signers: readonly string[]): boolean =>
  signers.every((role) => signOffs.some((s) => s.role === role));

export const stillToSign = (signOffs: readonly SignOff[], signers: readonly string[]): string[] =>
  signers.filter((role) => !signOffs.some((s) => s.role === role));

/**
 * N4 and R13. A route signed in order: the Creative Lead, then the VP of Brand (then Claims
 * Counsel where the route has it). Null when this person may sign now; otherwise why not,
 * "Waiting on Creative Lead." when someone earlier in the route has yet to sign.
 */
export function orderedSignOffBlock(
  signOffs: readonly SignOff[],
  actor: { id: string; role: string },
  route: readonly string[],
  label: (role: string) => string = (role) => role,
): string | null {
  const blocked = signOffBlock(signOffs, actor, route);
  if (blocked) return blocked;
  const next = stillToSign(signOffs, route)[0];
  return next && next !== actor.role ? `Waiting on ${label(next)}.` : null;
}

/* ------------------------------------------------------------------ */
/* Configuration                                                       */
/* ------------------------------------------------------------------ */

/** The document names three VPs. A configuration change needs one of them (proposed). */
export const CONFIG_APPROVER_ROLES: readonly string[] = ['VP of Retail', 'VP of Brand', 'VP of Digital Marketing'];

/** Who needs that approval: a structure role that configures, and no one outside it. */
export const needsVpApproval = (role: string): boolean =>
  ['automation', 'integrations', 'customers'].some((key) => orgRoleHas(role, key, 'M'));

/** XC-020, AUTO-004: where the Platform Admin's configuration waits for a VP as well. */
export const CONFIG_ONLY_HELD_AREAS: readonly string[] = ['Automation'];

/**
 * Whether a configuration change by this role in this area is held for a VP. The MarTech
 * specialist's always is; the Platform Admin's is in lifecycle automation, so a trigger,
 * routing or SLA change it makes reads "Held for a VP's approval" as the specialist's does.
 */
export const holdsForVp = (role: string, area: string): boolean =>
  needsVpApproval(role) || (isConfigOnly(role) && CONFIG_ONLY_HELD_AREAS.includes(area));

/** The one sentence a held change is told with, on every page that holds one. */
export const HELD_FOR_VP = "Held for a VP's approval. Nothing changes until one approves it.";

export const CONFIG_CHANGE_COLLECTION = 'config.changes';

export type ConfigChangeStatus = 'Waiting' | 'Approved' | 'Rejected';

/** A setting the MarTech specialist changed, held until a VP says yes. */
export interface ConfigChange {
  id: string;
  area: string;
  summary: string;
  /** Where the change lands. Nothing is written there until it is approved. */
  collectionId: string;
  /** Empty for a new record. */
  recordId: string;
  patch: Record<string, unknown>;
  raisedBy: string;
  /** ISO timestamp */
  raisedAt: string;
  status: ConfigChangeStatus;
  decidedBy?: string;
  decidedAt?: string;
  note?: string;
}

/**
 * AUTO-004. What a held edit says, on the VP's approvals item and the raiser's pending
 * list: the record by name and each changed value, "Glow Pure: Sign-up — status Active →
 * Paused". A record with no name keeps its id; an edit that changes nothing keeps the old line.
 */
export function configChangeSummary(record: object | undefined, patch: Record<string, unknown>, recordId: string): string {
  const r = (record ?? {}) as Record<string, unknown>;
  const name = typeof r.name === 'string' && r.name ? r.name : recordId;
  const shown = (v: unknown): boolean => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
  const changed = Object.entries(patch).filter(([key, value]) => key !== 'id' && shown(value) && r[key] !== value);
  if (!record || changed.length === 0) return `Change to ${name}`;
  return `${name} — ${changed.map(([key, value]) => `${key} ${shown(r[key]) ? String(r[key]) : 'none'} → ${String(value)}`).join(', ')}`;
}

/** AUTO-004. The change a held edit waits on for one record, if any (the row's pending marker). */
export const waitingChangeFor = (changes: readonly ConfigChange[], collectionId: string, recordId: string): ConfigChange | undefined =>
  changes.find((c) => c.status === 'Waiting' && c.collectionId === collectionId && c.recordId === recordId);

/** Why this person cannot decide this change, or null. */
export function configChangeBlock(change: Pick<ConfigChange, 'status' | 'raisedBy'>, actor: { id: string; role: string }): string | null {
  if (change.status !== 'Waiting') return 'This change has already been decided.';
  if (!CONFIG_APPROVER_ROLES.includes(actor.role)) return `A configuration change needs the ${CONFIG_APPROVER_ROLES.join(', the ')}.`;
  return isOwnDecision(actor.id, change.raisedBy) ? OWN_DECISION_REFUSAL : null;
}

/** XC-001. Bell items about a held configuration change, read by the routing table. */
export const CONFIG_NOTICE_PREFIX = 'NTF-CFG-';

/**
 * XC-001: `event` names the configuration row. Approved: the record's owner and the person
 * who raised it are told (`configApprovedNotices`); rejected: the person who raised it,
 * with the reason (`configRejectedNotice`). Never the VP who decided.
 */
export type ConfigOutcome = { ok: true; patch: Partial<ConfigChange>; event: DecisionEvent } | { ok: false; error: string };

export function decideConfigChange(
  change: Pick<ConfigChange, 'status' | 'raisedBy'> & { id?: string },
  decision: 'Approved' | 'Rejected',
  actor: { id: string; role: string },
  note: string,
  at: string,
): ConfigOutcome {
  const blocked = configChangeBlock(change, actor);
  if (blocked) return { ok: false, error: blocked };
  if (decision === 'Rejected' && !note.trim()) return { ok: false, error: 'Say why this change is rejected.' };
  return {
    ok: true,
    patch: { status: decision, decidedBy: actor.id, decidedAt: at, note: note.trim() },
    event: { notice: CONFIG_NOTICE_PREFIX, kind: 'decided', subjectId: change.id ?? '', actorId: actor.id, outcome: decision },
  };
}

/** The module each held area lives on, so a bell item about it opens there. */
export const CONFIG_AREA_NAV: Readonly<Record<string, string>> = {
  Automation: 'automation',
  'Customer data': 'customers',
  Integrations: 'integrations',
};

/**
 * Who answers for a record in a held area when the record names no owner of its own: a
 * lifecycle trigger or an SLA target belongs to the lifecycle marketer holding its brand.
 */
export const CONFIG_AREA_OWNER_ROLE: Readonly<Record<string, string>> = { Automation: 'Campaign Manager' };

/** The owner of a held record: the one it names, else the area's owner role on its brand. */
export function configRecordOwner(
  area: string,
  record: object | undefined,
  people: readonly { id: string; role: string; brandIds: readonly string[] }[],
): string {
  const r = record as { ownerStakeholderId?: unknown; brandId?: unknown } | undefined;
  if (typeof r?.ownerStakeholderId === 'string' && r.ownerStakeholderId) return r.ownerStakeholderId;
  const role = CONFIG_AREA_OWNER_ROLE[area];
  const brandId = typeof r?.brandId === 'string' ? r.brandId : '';
  if (!role || !brandId) return '';
  return narrowestHolder(people.filter((p) => p.role === role && p.brandIds.includes(brandId)))?.id ?? '';
}

const dayOf = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** What a held change did to its record, in the owner's words. */
export function configChangeKind(change: Pick<ConfigChange, 'recordId' | 'patch'>): string {
  if (change.recordId === '') return 'A new record';
  return change.patch.removed === true ? 'Removal' : 'A change';
}

/**
 * XC-020, AUTO-004. When a VP approves a held change, the record's owner hears of it, and
 * so does whoever raised it: "<change> on <rule> was approved by <VP> on <date>". Nobody
 * is told of their own approval. The ids are stable per change and recipient.
 */
export function configApprovedNotices(input: {
  change: Pick<ConfigChange, 'id' | 'area' | 'recordId' | 'patch' | 'raisedBy'>;
  /** The record as it stood before the change, or undefined for a new one. */
  record: object | undefined;
  /** Who answers for the record (`configRecordOwner`), or '' when no one does. */
  ownerId: string;
  approver: { id: string; name: string };
  at: string;
}): Notification[] {
  const { change, ownerId: owner, approver, at } = input;
  const record = input.record as { name?: unknown } | undefined;
  const nameOf = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined);
  const name = nameOf(record?.name) ?? nameOf(change.patch.name) ?? (change.recordId || change.area.toLowerCase());
  const message = `${configChangeKind(change)} on ${name} was approved by ${approver.name} on ${dayOf(at)}`;
  const navKey = CONFIG_AREA_NAV[change.area] ?? 'approvals';
  return notifyEach([owner, change.raisedBy], approver.id, (recipient) => `${CONFIG_NOTICE_PREFIX}${navKey}-${change.id}-${recipient}`, {
    subjectEntity: 'Policy',
    subjectId: change.recordId || change.id,
    message,
    at,
  });
}

/**
 * XC-001. "Pause on Glow Pure: Sign-up was rejected by <VP> on Oct 31, 2026: <reason>. The
 * live setting stays as it was." To the person who raised it, never the VP who decided.
 */
export function configRejectedNotice(input: {
  change: Pick<ConfigChange, 'id' | 'area' | 'recordId' | 'patch' | 'raisedBy' | 'summary'>;
  approver: { id: string; name: string };
  note: string;
  at: string;
}): Notification | null {
  const { change, approver, at } = input;
  const navKey = CONFIG_AREA_NAV[change.area] ?? 'approvals';
  const reason = input.note.trim().replace(/[.!?]$/, '');
  const [notice] = notifyEach([change.raisedBy], approver.id, (recipient) => `${CONFIG_NOTICE_PREFIX}${navKey}-${change.id}-rejected-${recipient}`, {
    subjectEntity: 'Policy',
    subjectId: change.recordId || change.id,
    message: `${change.area}: ${change.summary} was rejected by ${approver.name} on ${dayOf(at)}: ${reason}. The live setting stays as it was.`,
    at,
  });
  return notice ?? null;
}
