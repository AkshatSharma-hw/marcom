/**
 * AGOV-004. A review chain edit is a proposal, not a save: the rule ADMIN-003 set for
 * workflows (workflowChange.ts), on Approval governance > Chains.
 *
 * "Save chain" stores a `ChainChange`, and the chain does not move until each part is
 * approved by its owner: a legal stage by the legal approver (Claims Counsel), a brand
 * stage by the VP of Brand, anything else (a finance stage, the review mode, the deadline,
 * the reminder, the sample window) by the CMO. Nobody decides a change they raised, so a
 * CMO's own timing change goes to the CMO's manager. Each approver is told when it is
 * raised; on approval each reviewer added or removed is told.
 *
 * Pure functions, so the page and the tests read one rule.
 */

import type { AppRole, Notification, Stakeholder } from '@/data/types';
import { fmtDate } from '@/lib/format';
import {
  MANAGER_ROLE_OF, canEditChain, stageRoleOf, validateChainDraft, chainPatchFromDraft, CHAIN_EDIT_REFUSAL,
  type ApprovalChain, type ChainCategory, type ChainDraft, type GovActor,
} from './approvalGov';
import { BRAND_APPROVER_ROLE, LEGAL_APPROVER_ROLE } from './execution';
import type { DraftErrors } from './programs';
import {
  OWN_DECISION_REFUSAL, allSigned, isOwnDecision, narrowestHolder, signOffBlock, stillToSign, type SignOff,
} from './orgApproval';

export const CHAIN_CHANGE_COLLECTION = 'approvalGov.chainChanges';

export type ChainChangeStatus = 'Waiting' | 'Approved' | 'Rejected';

/** Which approver a part of the change needs. */
export type ChainPart = 'Legal' | 'Brand' | 'Other';

/** The VP of Brand: of the VPs a configuration change needs (`CONFIG_APPROVER_ROLES`), the brand one. */
export const BRAND_CHAIN_APPROVER: AppRole = 'VP of Brand';

/** Who approves each part. Legal and brand stages by their owners; the rest by the CMO. */
export const PART_APPROVER: Readonly<Record<ChainPart, AppRole>> = {
  Legal: LEGAL_APPROVER_ROLE,
  Brand: BRAND_CHAIN_APPROVER,
  Other: 'CMO',
};

/** One reviewer moved on a stage: "Legal review reviewer A → B". */
export interface ReviewerMove {
  label: string;
  fromId: string;
  toId: string;
}

export interface ChainApprover {
  role: AppRole;
  stakeholderId: string;
}

/** A chain edit held until each part's approver says yes. */
export interface ChainChange {
  id: string;
  chainId: string;
  brandId: string;
  category: ChainCategory;
  /** What the chain becomes. Nothing is written to it until every approver has signed. */
  patch: Partial<ApprovalChain>;
  /** "Legal review reviewer Claims Counsel → Head of Brand, deadline 48 h → 72 h" */
  summary: string;
  moves: ReviewerMove[];
  approvers: ChainApprover[];
  signOffs: SignOff[];
  raisedBy: string;
  /** ISO timestamp */
  raisedAt: string;
  status: ChainChangeStatus;
  decidedBy?: string;
  decidedAt?: string;
  note?: string;
}

type Person = Pick<Stakeholder, 'id' | 'name' | 'role' | 'brandIds'>;

const nameOf = (id: string, people: readonly Person[]): string => people.find((p) => p.id === id)?.name ?? (id || 'Nobody');

export const chainLabel = (change: Pick<ChainChange, 'category'>): string => `${change.category} chain`;

/** The waiting change on this chain, if there is one. */
export const waitingChainChangeOf = (changes: readonly ChainChange[], chainId: string): ChainChange | undefined =>
  changes.find((c) => c.status === 'Waiting' && c.chainId === chainId);

export function nextChainChangeId(changes: readonly Pick<ChainChange, 'id'>[]): string {
  const max = changes.reduce((m, c) => Math.max(m, Number(c.id.replace(/^CCH-/, '')) || 0), 0);
  return `CCH-${String(max + 1).padStart(3, '0')}`;
}

/* ------------------------------------------------------------------ */
/* What moved, and who approves it                                     */
/* ------------------------------------------------------------------ */

const partOfStage = (category: ChainCategory, index: number): ChainPart => {
  const role = stageRoleOf(category, index);
  if (role === LEGAL_APPROVER_ROLE) return 'Legal';
  return role === BRAND_APPROVER_ROLE ? 'Brand' : 'Other';
};

interface Diff {
  parts: Set<ChainPart>;
  phrases: string[];
  moves: ReviewerMove[];
}

function diffChain(chain: ApprovalChain, patch: Partial<ApprovalChain>, people: readonly Person[]): Diff {
  const parts = new Set<ChainPart>();
  const phrases: string[] = [];
  const moves: ReviewerMove[] = [];
  (patch.reviewers ?? chain.reviewers).forEach((next, index) => {
    const before = chain.reviewers[index];
    if (!before || before.stakeholderId === next.stakeholderId) return;
    parts.add(partOfStage(chain.category, index));
    moves.push({ label: `${before.label} reviewer`, fromId: before.stakeholderId, toId: next.stakeholderId });
    phrases.push(`${before.label} reviewer ${nameOf(before.stakeholderId, people)} → ${nameOf(next.stakeholderId, people)}`);
  });
  if (patch.samplerStakeholderId !== undefined && patch.samplerStakeholderId !== chain.samplerStakeholderId) {
    /* The sample step is the brand's own check of a fast-track item. */
    parts.add('Brand');
    moves.push({ label: 'sample reviewer', fromId: chain.samplerStakeholderId, toId: patch.samplerStakeholderId });
    phrases.push(`sample reviewer ${nameOf(chain.samplerStakeholderId, people)} → ${nameOf(patch.samplerStakeholderId, people)}`);
  }
  const plain: [keyof ApprovalChain, string, (v: unknown) => string][] = [
    ['mode', 'review', String],
    ['deadlineHours', 'deadline', (v) => `${v} h`],
    ['reminderHours', 'reminder', (v) => `${v} h before`],
    ['sampleHours', 'sample window', (v) => `${v} h`],
  ];
  for (const [key, label, show] of plain) {
    if (patch[key] === undefined || patch[key] === chain[key]) continue;
    parts.add('Other');
    phrases.push(`${label} ${show(chain[key])} → ${show(patch[key])}`);
  }
  return { parts, phrases, moves };
}

/**
 * The role each part needs, and the person of that role who holds the brand. The
 * proposer never approves their own change, so a role they hold steps up to its manager.
 */
export function chainApprovers(parts: Iterable<ChainPart>, brandId: string, proposer: Pick<Person, 'id' | 'role'>, people: readonly Person[]): ChainApprover[] {
  const roles = new Set<AppRole>();
  for (const part of parts) {
    const role = PART_APPROVER[part];
    roles.add(role === proposer.role ? MANAGER_ROLE_OF[role] ?? 'CMO' : role);
  }
  return [...roles].map((role) => {
    const holders = people.filter((p) => p.role === role && p.id !== proposer.id);
    const person = narrowestHolder(holders.filter((p) => p.brandIds.includes(brandId))) ?? holders[0];
    return { role, stakeholderId: person?.id ?? '' };
  });
}

const approverRoles = (change: Pick<ChainChange, 'approvers'>): string[] => change.approvers.map((a) => a.role);

/** "Claims Counsel, Enterprise Legal": whoever has still to sign. */
export function awaitingNames(change: Pick<ChainChange, 'approvers' | 'signOffs'>, people: readonly Person[]): string {
  const left = stillToSign(change.signOffs, approverRoles(change));
  return change.approvers
    .filter((a) => left.includes(a.role))
    .map((a) => (a.stakeholderId ? nameOf(a.stakeholderId, people) : `the ${a.role}`))
    .join(' and ');
}

/** "Change awaiting approval by Claims Counsel, Enterprise Legal" */
export const awaitingText = (change: Pick<ChainChange, 'approvers' | 'signOffs'>, people: readonly Person[]): string =>
  `Change awaiting approval by ${awaitingNames(change, people)}`;

/* ------------------------------------------------------------------ */
/* Notices                                                             */
/* ------------------------------------------------------------------ */

const notice = (id: string, recipientId: string, brandId: string, message: string, at: string, kind: Notification['notifKind']): Notification => ({
  id,
  recipientStakeholderId: recipientId,
  notifKind: kind,
  subjectEntity: 'Brand',
  subjectId: brandId,
  message,
  read: false,
  at,
  createdAt: at,
  updatedAt: at,
});

/** "<name> proposed a change to <chain> for <brand>: <stage> reviewer <old> → <new>, deadline <old> → <new>. Approve or reject." */
export const proposalText = (proposerName: string, change: Pick<ChainChange, 'category' | 'summary'>, brandName: string): string =>
  `${proposerName} proposed a change to ${chainLabel(change)} for ${brandName}: ${change.summary}. Approve or reject.`;

export function proposalNotices(change: ChainChange, people: readonly Person[], brandName: string): Notification[] {
  const message = proposalText(nameOf(change.raisedBy, people), change, brandName);
  return change.approvers
    .filter((a) => a.stakeholderId)
    .map((a) => notice(`NTF-CHN-${change.id}-ASK-${a.stakeholderId}`, a.stakeholderId, change.brandId, message, change.raisedAt, 'approval-due'));
}

/** "The <chain> for <brand> changed on Oct 31, 2026: <stage> reviewer <old> → <new>." One per reviewer added or removed. */
export function appliedNotices(change: ChainChange, people: readonly Person[], brandName: string, at: string): Notification[] {
  const byPerson = new Map<string, string[]>();
  for (const move of change.moves) {
    const phrase = `${move.label} ${nameOf(move.fromId, people)} → ${nameOf(move.toId, people)}`;
    for (const id of [move.fromId, move.toId]) if (id) byPerson.set(id, [...(byPerson.get(id) ?? []), phrase]);
  }
  return [...byPerson].map(([id, phrases]) =>
    notice(
      `NTF-CHN-${change.id}-SET-${id}`, id, change.brandId,
      `The ${chainLabel(change)} for ${brandName} changed on ${fmtDate(at)}: ${[...new Set(phrases)].join('; ')}.`, at, 'assignment',
    ));
}

/* ------------------------------------------------------------------ */
/* Proposing                                                           */
/* ------------------------------------------------------------------ */

export type ChainProposeOutcome = { ok: true; change: ChainChange; notices: Notification[] } | { ok: false; errors: DraftErrors };

export function proposeChainChange(input: {
  id: string;
  chain: ApprovalChain;
  draft: ChainDraft;
  actor: GovActor;
  people: readonly Person[];
  changes: readonly ChainChange[];
  brandName: string;
  at: string;
  /** The Head of Brand's id; defaults to the running pack's. */
  headId?: string;
}): ChainProposeOutcome {
  const { chain, draft, actor, people } = input;
  const allowed = input.headId === undefined ? canEditChain(actor, chain.brandId) : canEditChain(actor, chain.brandId, input.headId);
  if (!allowed) return { ok: false, errors: { reviewers: CHAIN_EDIT_REFUSAL } };
  const waiting = waitingChainChangeOf(input.changes, chain.id);
  if (waiting) return { ok: false, errors: { reviewers: `A change to this chain is already awaiting approval by ${awaitingNames(waiting, people)}.` } };
  const errors = validateChainDraft(draft, chain.brandId, people);
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const patch = chainPatchFromDraft(draft, chain, people);
  const diff = diffChain(chain, patch, people);
  if (diff.phrases.length === 0) return { ok: false, errors: { reviewers: 'Change something before saving the chain.' } };

  const change: ChainChange = {
    id: input.id,
    chainId: chain.id,
    brandId: chain.brandId,
    category: chain.category,
    patch,
    summary: diff.phrases.join(', '),
    moves: diff.moves,
    approvers: chainApprovers(diff.parts, chain.brandId, { id: actor.stakeholderId, role: actor.role }, people),
    signOffs: [],
    raisedBy: actor.stakeholderId,
    raisedAt: input.at,
    status: 'Waiting',
  };
  return { ok: true, change, notices: proposalNotices(change, people, input.brandName) };
}

/* ------------------------------------------------------------------ */
/* Deciding                                                            */
/* ------------------------------------------------------------------ */

/** Why this person cannot decide this change, or null. */
export function chainChangeBlock(change: Pick<ChainChange, 'status' | 'raisedBy' | 'approvers' | 'signOffs'>, actor: { id: string; role: string }): string | null {
  if (change.status !== 'Waiting') return 'This change has already been decided.';
  if (isOwnDecision(actor.id, change.raisedBy)) return OWN_DECISION_REFUSAL;
  return signOffBlock(change.signOffs, actor, approverRoles(change));
}

export const canDecideChainChange = (change: ChainChange, actor: { id: string; role: string }): boolean => chainChangeBlock(change, actor) === null;

export type ChainDecideOutcome =
  | { ok: true; patch: Partial<ChainChange>; chainPatch?: Partial<ApprovalChain>; notices: Notification[] }
  | { ok: false; error: string };

export function decideChainChange(input: {
  change: ChainChange;
  decision: 'Approved' | 'Rejected';
  actor: { id: string; role: string };
  note: string;
  at: string;
  people: readonly Person[];
  brandName: string;
}): ChainDecideOutcome {
  const { change, decision, actor, note, at, people, brandName } = input;
  const blocked = chainChangeBlock(change, actor);
  if (blocked) return { ok: false, error: blocked };
  if (decision === 'Rejected') {
    if (!note.trim()) return { ok: false, error: 'Say why this change is rejected.' };
    const message = `${nameOf(actor.id, people)} rejected your change to the ${chainLabel(change)} for ${brandName}: ${note.trim()}`;
    return {
      ok: true,
      patch: { status: 'Rejected', decidedBy: actor.id, decidedAt: at, note: note.trim() },
      notices: change.raisedBy ? [notice(`NTF-CHN-${change.id}-NO`, change.raisedBy, change.brandId, message, at, 'assignment')] : [],
    };
  }
  const signOffs = [...change.signOffs, { role: actor.role, stakeholderId: actor.id, on: at }];
  if (!allSigned(signOffs, approverRoles(change))) return { ok: true, patch: { signOffs }, notices: [] };
  const approved = { ...change, signOffs };
  return {
    ok: true,
    patch: { signOffs, status: 'Approved', decidedBy: actor.id, decidedAt: at, ...(note.trim() ? { note: note.trim() } : {}) },
    chainPatch: change.patch,
    notices: appliedNotices(approved, people, brandName, at),
  };
}
