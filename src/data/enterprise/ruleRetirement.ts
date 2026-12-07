/**
 * GRD-015. A corporate or claim rule is a legal protection for every brand, so it is
 * never deleted in one step. The owner asks to retire it, with a reason; the rule stays
 * active until Claims Counsel approves, and a retired rule stays listed so the assets
 * citing it still resolve. Every edit to such a rule tells Claims Counsel what changed.
 * A brand's own usage rule keeps its plain Delete.
 */

import type { Notification, Stakeholder } from '@/data/types';
import { fmtDate } from '@/lib/format';
import type { AppRole } from '@/lib/rbac';
import type { GuardrailRule, RuleRetirement } from './brandMarket';
import { LEGAL_REVIEWER_ROLE } from './guardrails';

export const RULE_NOTICE_PREFIX = 'NTF-GRD-RULE-';

type Person = Pick<Stakeholder, 'id' | 'name' | 'role'>;
type Rule = Pick<GuardrailRule, 'id' | 'brandId' | 'type' | 'wording' | 'condition' | 'claimId' | 'retirement'>;

/** Corporate rules and every claim rule go through Legal; a brand's usage rule does not. */
export const retiresThroughLegal = (rule: Pick<GuardrailRule, 'brandId' | 'type'>): boolean =>
  rule.brandId === '' || rule.type !== 'Usage rule';

export const isRetired = (rule: Pick<GuardrailRule, 'retirement'>): boolean => Boolean(rule.retirement?.approvedAt);
export const retirementPending = (rule: Pick<GuardrailRule, 'retirement'>): boolean =>
  Boolean(rule.retirement) && !rule.retirement?.approvedAt;

/** "Prohibited claim 'guaranteed results'" */
export const ruleSummary = (rule: Pick<GuardrailRule, 'type' | 'wording'>): string => `${rule.type} '${rule.wording}'`;

export const RETIREMENT_WAITING = 'Retirement awaiting Claims Counsel';

/** The line under a rule's id while it waits, or once retired. */
export function retirementLine(rule: Pick<GuardrailRule, 'retirement'>): string | null {
  if (!rule.retirement) return null;
  return rule.retirement.approvedAt ? `Retired ${fmtDate(rule.retirement.approvedAt)}` : RETIREMENT_WAITING;
}

const counselOf = (people: readonly Person[]): Person | undefined => people.find((p) => p.role === LEGAL_REVIEWER_ROLE);

const notice = (id: string, recipient: string, ruleId: string, message: string, at: string): Notification => ({
  id, recipientStakeholderId: recipient, notifKind: 'approval-due', subjectEntity: 'Policy', subjectId: ruleId,
  message, read: false, at, createdAt: at, updatedAt: at,
});

export type RetirementPlan =
  | { ok: false; error: string }
  | { ok: true; patch: { retirement: RuleRetirement }; notices: Notification[] };

/** The request: the rule stays active and Claims Counsel is asked. */
export function planRetirementRequest(
  rule: Rule,
  input: { actor: Person; reason: string; at: string; people: readonly Person[] },
): RetirementPlan {
  if (!retiresThroughLegal(rule)) return { ok: false, error: `${rule.id} is a brand usage rule: delete it instead.` };
  if (rule.retirement) return { ok: false, error: `${rule.id}: ${retirementLine(rule)}.` };
  const reason = input.reason.trim();
  if (reason.length < 10) return { ok: false, error: 'Say why the rule should be retired (at least 10 characters).' };
  const counsel = counselOf(input.people);
  const retirement: RuleRetirement = { requestedByStakeholderId: input.actor.id, requestedAt: input.at, reason };
  return {
    ok: true,
    patch: { retirement },
    notices: counsel
      ? [notice(`${RULE_NOTICE_PREFIX}RET-${rule.id}`, counsel.id, rule.id,
          `${input.actor.name} asked to retire ${rule.id} (${ruleSummary(rule)}): ${reason}.`, input.at)]
      : [],
  };
}

/** Only Claims Counsel approves, and never their own request. */
export function retirementApprovalBlock(rule: Rule, actor: Pick<Person, 'id' | 'role'>): string | null {
  if (!retirementPending(rule)) return `${rule.id} has no retirement waiting.`;
  if ((actor.role as AppRole) !== LEGAL_REVIEWER_ROLE) return 'Only Claims Counsel approves a retirement.';
  if (rule.retirement?.requestedByStakeholderId === actor.id) return 'You asked for this, so another reviewer decides it.';
  return null;
}

/** Claims Counsel approves: the rule is retired and the requester is told. */
export function planRetirementApproval(
  rule: Rule,
  input: { actor: Person; at: string },
): RetirementPlan {
  const blocked = retirementApprovalBlock(rule, input.actor);
  if (blocked) return { ok: false, error: blocked };
  const retirement: RuleRetirement = { ...(rule.retirement as RuleRetirement), approvedByStakeholderId: input.actor.id, approvedAt: input.at };
  return {
    ok: true,
    patch: { retirement },
    notices: [notice(`${RULE_NOTICE_PREFIX}DONE-${rule.id}`, retirement.requestedByStakeholderId, rule.id,
      `${input.actor.name} approved retiring ${rule.id} (${ruleSummary(rule)}).`, input.at)],
  };
}

/** "<name> changed GRD-002 on Oct 31, 2026: <old> → <new>." Null when nothing Legal reads changed. */
export function ruleEditNotice(
  before: Rule,
  after: Pick<GuardrailRule, 'type' | 'wording' | 'condition' | 'claimId'>,
  input: { actor: Person; at: string; people: readonly Person[] },
): Notification | null {
  if (!retiresThroughLegal(before) && !retiresThroughLegal({ brandId: before.brandId, type: after.type })) return null;
  const counsel = counselOf(input.people);
  if (!counsel || counsel.id === input.actor.id) return null;
  const parts = (r: Pick<GuardrailRule, 'type' | 'wording' | 'condition' | 'claimId'>) =>
    `${ruleSummary(r)}, ${r.condition}${r.claimId ? `, proof ${r.claimId}` : ''}`;
  const old = parts(before);
  const next = parts(after);
  if (old === next) return null;
  return notice(`${RULE_NOTICE_PREFIX}EDIT-${before.id}-${input.at}`, counsel.id, before.id,
    `${input.actor.name} changed ${before.id} on ${fmtDate(input.at)}: ${old} → ${next}.`, input.at);
}
