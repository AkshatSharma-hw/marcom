/**
 * ADMIN-003. A workflow change is a proposal, not a publish.
 *
 * The admin who edits a workflow cannot make it live alone: Publish stores a
 * `WorkflowChange`, and the workflow does not move until the CMO or a VP approves it on
 * the approvals page. A stage SLA under an hour is refused before anything is stored.
 * Approval writes the new version under the lineage's own id ("WF-001 v2"), so a
 * workflow keeps one id across its versions.
 *
 * Pure functions. The designer and the approvals queue both call them, so a rule cannot
 * read differently in the two places.
 */

import type { AppRole, Workflow, WorkflowStage } from '@/data/types';
import { CONFIG_APPROVER_ROLES, OWN_DECISION_REFUSAL, isOwnDecision } from './orgApproval';

export const WORKFLOW_CHANGE_COLLECTION = 'workflow.changes';

export type WorkflowChangeStatus = 'Waiting' | 'Approved' | 'Rejected';

type Automation = WorkflowStage['automation'];

/** The three fields a published stage lets an editor change. */
export interface StageEdit {
  stageId: string;
  assigneeRole: AppRole;
  slaHours: number;
  automation: Automation;
}

/** A workflow edit held until a second person approves it. */
export interface WorkflowChange {
  id: string;
  /** The version row the edit was made on. */
  workflowId: string;
  /** The id every version of this workflow shares, e.g. "WF-001". */
  lineageId: string;
  name: string;
  fromVersion: number;
  toVersion: number;
  /** Every stage of the version, as it would publish. */
  edits: StageEdit[];
  /** "Standard Content Review v2: Brand approval → Executive, SLA 1 h" */
  summary: string;
  raisedBy: string;
  /** ISO timestamp */
  raisedAt: string;
  status: WorkflowChangeStatus;
  decidedBy?: string;
  decidedAt?: string;
  note?: string;
  /** The version row an approval wrote. */
  publishedId?: string;
}

/* ------------------------------------------------------------------ */
/* Who approves                                                        */
/* ------------------------------------------------------------------ */

/** Said wherever a change waits: the CMO, or one of the VPs a configuration change needs. */
export const WORKFLOW_APPROVERS_LABEL = 'CMO or a VP';

export const canApproveWorkflowChange = (role: string): boolean =>
  role === 'CMO' || CONFIG_APPROVER_ROLES.includes(role);

export const awaitingLabel = (): string => `Awaiting approval by ${WORKFLOW_APPROVERS_LABEL}`;

/* ------------------------------------------------------------------ */
/* Ids                                                                 */
/* ------------------------------------------------------------------ */

const VERSION_SUFFIX = /-v\d+$/;

/** The id a lineage keeps: its first version's, without a version suffix. */
export function lineageIdOf(versions: readonly Pick<Workflow, 'id' | 'version'>[]): string {
  const first = [...versions].sort((a, b) => a.version - b.version)[0];
  return first ? first.id.replace(VERSION_SUFFIX, '') : '';
}

export const versionLabel = (lineageId: string, version: number): string => `${lineageId} v${version}`;

/** The row id of a later version. The store needs one per row; the lineage id stays in front. */
export const versionRowId = (lineageId: string, version: number): string => `${lineageId}-v${version}`;

function maxIdNumber(rows: readonly { id: string }[], prefix: string): number {
  let max = 0;
  for (const r of rows) {
    if (!r.id.startsWith(prefix)) continue;
    const n = parseInt(r.id.slice(prefix.length), 10);
    if (!Number.isNaN(n)) max = Math.max(max, n);
  }
  return max;
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

export const MIN_STAGE_SLA_HOURS = 1;
export const STAGE_SLA_REFUSAL = 'Each stage needs an SLA of at least 1 hour.';

/**
 * Why these stage SLAs cannot publish, or null. A stage that keeps the SLA it was
 * published with is not judged again: the crisis clearances run on half an hour by
 * design, and editing another field of that workflow must not force them up.
 */
export function stageSlaProblem(
  stages: readonly Pick<WorkflowStage, 'id' | 'slaHours'>[],
  edits: Readonly<Record<string, Pick<StageEdit, 'slaHours'> | undefined>>,
): string | null {
  for (const stage of stages) {
    const hours = edits[stage.id]?.slaHours;
    if (hours === undefined || hours === stage.slaHours) continue;
    if (!Number.isFinite(hours) || hours < MIN_STAGE_SLA_HOURS) return STAGE_SLA_REFUSAL;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* What the change says                                                */
/* ------------------------------------------------------------------ */

const AUTOMATION_NAME: Record<string, string> = { 'brand-ai': 'Brand AI', 'compliance-ai': 'Compliance AI' };

const fmtHours = (hours: number): string => (Number.isInteger(hours) ? String(hours) : hours.toFixed(1));

const changed = (stage: WorkflowStage, edit: Omit<StageEdit, 'stageId'>): boolean =>
  edit.slaHours !== stage.slaHours || edit.assigneeRole !== stage.assigneeRole || edit.automation !== (stage.automation ?? null);

/** "Brand approval → Executive, SLA 1 h". Only what moved is named. */
function describeEdit(stage: WorkflowStage, edit: Omit<StageEdit, 'stageId'>): string {
  const head = edit.assigneeRole !== stage.assigneeRole ? `${stage.name} → ${edit.assigneeRole}` : stage.name;
  const rest: string[] = [];
  if (edit.slaHours !== stage.slaHours) rest.push(`SLA ${fmtHours(edit.slaHours)} h`);
  if (edit.automation !== (stage.automation ?? null)) {
    rest.push(edit.automation ? `automation ${AUTOMATION_NAME[edit.automation] ?? edit.automation}` : 'no automation');
  }
  return rest.length > 0 ? `${head}, ${rest.join(', ')}` : head;
}

export function changeSummary(name: string, toVersion: number, stages: readonly WorkflowStage[], edits: readonly StageEdit[]): string {
  const byId = new Map(edits.map((e) => [e.stageId, e]));
  const parts = stages.flatMap((s) => {
    const e = byId.get(s.id);
    return e && changed(s, e) ? [describeEdit(s, e)] : [];
  });
  return `${name} v${toVersion}: ${parts.join('; ')}`;
}

/** What the approver reads. */
export const proposalMessage = (proposerName: string, change: Pick<WorkflowChange, 'summary'>): string =>
  `${proposerName} proposed ${change.summary}. Approve or reject.`;

/* ------------------------------------------------------------------ */
/* Proposing                                                           */
/* ------------------------------------------------------------------ */

export type ProposeOutcome = { ok: true; change: Omit<WorkflowChange, 'id'> } | { ok: false; error: string };

/** The waiting change on this lineage, if there is one. */
export const waitingChangeOf = (changes: readonly WorkflowChange[], lineageId: string): WorkflowChange | undefined =>
  changes.find((c) => c.status === 'Waiting' && c.lineageId === lineageId);

export function proposeWorkflowChange(input: {
  /** Every version of the lineage. */
  versions: readonly Workflow[];
  /** The current version's stages, in order. */
  stages: readonly WorkflowStage[];
  drafts: Readonly<Record<string, Omit<StageEdit, 'stageId'> | undefined>>;
  changes: readonly WorkflowChange[];
  raisedBy: string;
  at: string;
}): ProposeOutcome {
  const current = [...input.versions].sort((a, b) => b.version - a.version)[0];
  if (!current) return { ok: false, error: 'There is no published version to change.' };
  const lineageId = lineageIdOf(input.versions);
  const waiting = waitingChangeOf(input.changes, lineageId);
  if (waiting) return { ok: false, error: `v${waiting.toVersion} is already awaiting approval by the ${WORKFLOW_APPROVERS_LABEL}.` };
  const sla = stageSlaProblem(input.stages, input.drafts);
  if (sla) return { ok: false, error: sla };

  const edits: StageEdit[] = input.stages.map((s) => {
    const d = input.drafts[s.id];
    return {
      stageId: s.id,
      assigneeRole: d?.assigneeRole ?? s.assigneeRole,
      slaHours: d?.slaHours ?? s.slaHours,
      automation: d ? d.automation : s.automation ?? null,
    };
  });
  if (!input.stages.some((s, i) => changed(s, edits[i]))) return { ok: false, error: 'Change a stage before publishing.' };

  const toVersion = current.version + 1;
  return {
    ok: true,
    change: {
      workflowId: current.id,
      lineageId,
      name: current.name,
      fromVersion: current.version,
      toVersion,
      edits,
      summary: changeSummary(current.name, toVersion, input.stages, edits),
      raisedBy: input.raisedBy,
      raisedAt: input.at,
      status: 'Waiting',
    },
  };
}

/* ------------------------------------------------------------------ */
/* Deciding                                                            */
/* ------------------------------------------------------------------ */

/** Why this person cannot decide this change, or null. */
export function workflowChangeBlock(
  change: Pick<WorkflowChange, 'status' | 'raisedBy'>,
  actor: { id: string; role: string },
): string | null {
  if (change.status !== 'Waiting') return 'This change has already been decided.';
  if (!canApproveWorkflowChange(actor.role)) return `A workflow change needs the ${WORKFLOW_APPROVERS_LABEL}.`;
  return isOwnDecision(actor.id, change.raisedBy) ? OWN_DECISION_REFUSAL : null;
}

export interface PublishedVersion {
  workflow: Workflow;
  stages: WorkflowStage[];
}

export type DecideOutcome =
  | { ok: true; patch: Partial<WorkflowChange>; published?: PublishedVersion }
  | { ok: false; error: string };

/**
 * The new version an approval writes. Published rows are never changed: the base
 * version and its stages stay as they are, pinned to the items that started on them.
 */
export function buildWorkflowVersion(
  change: WorkflowChange,
  base: Workflow,
  baseStages: readonly WorkflowStage[],
  allStages: readonly { id: string }[],
  at: string,
): PublishedVersion {
  const workflowId = versionRowId(change.lineageId, change.toVersion);
  const byId = new Map(change.edits.map((e) => [e.stageId, e]));
  let seq = maxIdNumber(allStages, 'WFS-');
  const stages = baseStages.map((s): WorkflowStage => {
    seq += 1;
    const e = byId.get(s.id);
    return {
      id: `WFS-${String(seq).padStart(3, '0')}`,
      workflowId,
      order: s.order,
      name: s.name,
      mode: s.mode,
      assigneeRole: e?.assigneeRole ?? s.assigneeRole,
      slaHours: e?.slaHours ?? s.slaHours,
      automation: e ? e.automation : s.automation ?? null,
      createdAt: at,
      updatedAt: at,
    };
  });
  return {
    stages,
    workflow: {
      id: workflowId,
      name: base.name,
      appliesTo: base.appliesTo,
      version: change.toVersion,
      stageIds: stages.map((s) => s.id),
      /* The sum of the stages just published: the chain is sequential. */
      slaHours: stages.reduce((sum, s) => sum + s.slaHours, 0),
      createdAt: at,
      updatedAt: at,
    },
  };
}

export function decideWorkflowChange(
  change: WorkflowChange,
  decision: 'Approved' | 'Rejected',
  actor: { id: string; role: string },
  note: string,
  at: string,
  lineage: { versions: readonly Workflow[]; stagesOf: (wf: Workflow) => WorkflowStage[]; allStages: readonly { id: string }[] },
): DecideOutcome {
  const blocked = workflowChangeBlock(change, actor);
  if (blocked) return { ok: false, error: blocked };
  if (decision === 'Rejected') {
    if (!note.trim()) return { ok: false, error: 'Say why this change is rejected.' };
    return { ok: true, patch: { status: 'Rejected', decidedBy: actor.id, decidedAt: at, note: note.trim() } };
  }

  const current = [...lineage.versions].sort((a, b) => b.version - a.version)[0];
  if (!current || current.version !== change.fromVersion) {
    return { ok: false, error: `${change.name} is no longer on v${change.fromVersion}. Propose the change again.` };
  }
  const base = lineage.versions.find((v) => v.id === change.workflowId) ?? current;
  const baseStages = lineage.stagesOf(base);
  /* Checked again here, so a stored change cannot carry a zero-hour stage past the designer. */
  const sla = stageSlaProblem(baseStages, Object.fromEntries(change.edits.map((e) => [e.stageId, e])));
  if (sla) return { ok: false, error: sla };

  const published = buildWorkflowVersion(change, base, baseStages, lineage.allStages, at);
  return {
    ok: true,
    published,
    patch: { status: 'Approved', decidedBy: actor.id, decidedAt: at, note: note.trim(), publishedId: published.workflow.id },
  };
}
