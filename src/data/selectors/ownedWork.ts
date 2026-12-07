/**
 * DASH-001. The work a person owns, beside the approvals waiting on them: sign-offs open
 * on briefs they own, execution tasks assigned to them, and account-plan milestones past
 * their date (and plan reviews due) on plans they own. The Command center's "Work in hand"
 * line and its "My tasks" card read this one list.
 *
 * Pure: the caller hands in the rows it reads (held to the reader's scope).
 */

import { DEFAULT_LOCALE } from '@/lib/i18n';
import { fmtDateShort } from '@/lib/format';
import { isPlanReviewDue, nextReviewOn, overdueMilestones, type AccountPlan } from '@/data/enterprise/accounts';
import type { ExecutionTask } from '@/data/enterprise/execution';

export type OwnedWorkKind = 'sign-off' | 'task' | 'milestone' | 'review';

export interface OwnedWorkItem {
  key: string;
  kind: OwnedWorkKind;
  title: string;
  /** ISO date or timestamp. */
  dueAt: string;
  /** Where the work is done. */
  href: string;
  /** "Sign-off", "Task", "Account milestone", "Plan review": the module, as the row names it. */
  label: string;
}

export interface OwnedWorkInput {
  briefs: readonly { id: string; title: string; ownerStakeholderId: string }[];
  /** Open approvals the reader may see. */
  openApprovals: readonly { id: string; subjectEntity: string; subjectId: string; dueAt: string }[];
  tasks: readonly Pick<ExecutionTask, 'id' | 'title' | 'ownerStakeholderId' | 'status' | 'dueDate' | 'campaignId'>[];
  plans: readonly AccountPlan[];
  accounts: readonly { id: string; name: string }[];
}

export function ownedWork(personId: string, input: OwnedWorkInput, today: string): OwnedWorkItem[] {
  if (personId === '') return [];
  const myBriefs = new Map(input.briefs.filter((b) => b.ownerStakeholderId === personId).map((b) => [b.id, b]));
  const signOffs = input.openApprovals
    .filter((a) => a.subjectEntity === 'Brief' && myBriefs.has(a.subjectId))
    .map((a): OwnedWorkItem => ({
      key: `sign-off:${a.id}`,
      kind: 'sign-off',
      title: myBriefs.get(a.subjectId)?.title ?? a.subjectId,
      dueAt: a.dueAt,
      href: `/creative?tab=briefs`,
      label: 'Brief sign-off',
    }));
  const tasks = input.tasks
    .filter((t) => t.ownerStakeholderId === personId && t.status !== 'Done')
    .map((t): OwnedWorkItem => ({
      key: `task:${t.id}`,
      kind: 'task',
      title: t.title,
      dueAt: t.dueDate,
      href: '/execution?tab=board',
      label: `Task · ${t.status}`,
    }));
  const myPlans = input.plans.filter((p) => p.ownerStakeholderId === personId);
  const accountName = (id: string) => input.accounts.find((a) => a.id === id)?.name ?? id;
  const milestones = myPlans.flatMap((plan) =>
    overdueMilestones(plan, today).map((m): OwnedWorkItem => ({
      key: `milestone:${m.id}`,
      kind: 'milestone',
      title: `${m.title}, ${accountName(plan.accountId)}`,
      dueAt: m.dueDate,
      href: `/accounts/${plan.accountId}`,
      label: 'Account milestone · past its date',
    })),
  );
  const reviews = myPlans
    .filter((plan) => isPlanReviewDue(plan, today))
    .map((plan): OwnedWorkItem => ({
      key: `review:${plan.id}`,
      kind: 'review',
      title: `Monthly review, ${accountName(plan.accountId)}`,
      dueAt: nextReviewOn(plan),
      href: `/accounts/${plan.accountId}`,
      label: 'Plan review due',
    }));
  /* Newest due date first, as the fix list asks. */
  return [...signOffs, ...tasks, ...milestones, ...reviews].sort(
    (a, b) => b.dueAt.localeCompare(a.dueAt, DEFAULT_LOCALE) || a.key.localeCompare(b.key, DEFAULT_LOCALE),
  );
}

const NOUNS: Record<OwnedWorkKind, [string, string]> = {
  'sign-off': ['sign-off due', 'sign-offs due'],
  task: ['task due', 'tasks due'],
  milestone: ['overdue milestone', 'overdue milestones'],
  review: ['plan review due', 'plan reviews due'],
};

/**
 * "1 sign-off due: Sparkle Dish festive price-off, UK, Nov 1 · 3 tasks due": one item is
 * named with its date, several are counted. Empty when the person owns nothing open.
 */
export function ownedWorkLine(items: readonly OwnedWorkItem[]): string {
  return (Object.keys(NOUNS) as OwnedWorkKind[])
    .flatMap((kind) => {
      const own = items.filter((i) => i.kind === kind);
      if (own.length === 0) return [];
      const [one, many] = NOUNS[kind];
      return [own.length === 1 ? `1 ${one}: ${own[0].title}, ${fmtDateShort(own[0].dueAt)}` : `${own.length} ${many}`];
    })
    .join(' · ');
}
