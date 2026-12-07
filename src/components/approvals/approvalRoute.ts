/**
 * The route an approval sits on, as steps a WorkflowPreview can draw.
 *
 * Two shapes of record hold a route. A governed item (FR-X3) keeps its own
 * steps, each with a reviewer, a state and its dates, so those are drawn as
 * they stand. Every other approval sits at a stage of its subject's workflow,
 * and the route is that workflow's stages with the approvals raised on the
 * same subject laid over them.
 *
 * Nothing is decided here. A step's state is read from an approval's status or
 * a governed step's state; a stage with no approval on record says so.
 */

import type { WorkflowStep, WorkflowStepState } from "@/components/platform/WorkflowPreview";
import type { GovItem, StepState } from "@/data/enterprise/approvalGov";
import type { Approval, ApprovalStatus, WorkflowStage } from "@/data/types";
import { fmtDate } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";

const STATE_OF_STATUS: Record<ApprovalStatus, WorkflowStepState> = {
  Requested: "current",
  "In Review": "current",
  Escalated: "current",
  Approved: "done",
  // Work sent back stops the route until a new request is raised.
  "Changes Requested": "blocked",
  Rejected: "blocked",
  Withdrawn: "skipped",
  Expired: "skipped",
};

const STATE_OF_STEP: Record<StepState, WorkflowStepState> = {
  Waiting: "upcoming",
  Active: "current",
  Approved: "done",
  "Changes requested": "blocked",
  Rejected: "blocked",
  Withdrawn: "skipped",
  Lapsed: "skipped",
};

export interface ApprovalRoute {
  steps: WorkflowStep[];
  /** One line saying what kind of route this is. */
  basis: string;
}

interface RouteInput {
  approval: Approval;
  /** Other approvals raised on the same subject. */
  siblings: readonly Approval[];
  /** The stages of the approval's workflow, in running order. */
  stages: readonly WorkflowStage[];
  /** The governed item this approval is a step of, when it is one. */
  item: GovItem | undefined;
  approverName: (stakeholderId: string) => string;
  /** Whether a pending approval is past its SLA on the demo clock. */
  pastSla: (approval: Approval) => boolean;
  /**
   * How the step this approval sits on is marked. The approval's own page says
   * "This approval"; a page about the subject passes null and gets the id.
   */
  selfLabel?: string | null;
}

function metaOf(approval: Approval): string {
  const state = STATE_OF_STATUS[approval.status];
  if (state === "current") return `Due ${fmtDate(approval.slaDueAt)}`;
  return approval.decidedAt ? `${approval.status} ${fmtDate(approval.decidedAt)}` : approval.status;
}

function governedRoute(item: GovItem, { approval, approverName, selfLabel = "This approval" }: RouteInput): ApprovalRoute {
  const steps = item.steps
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((step): WorkflowStep => {
      const state = STATE_OF_STEP[step.state];
      const meta =
        state === "current" && step.dueAt
          ? `Due ${fmtDate(step.dueAt)}`
          : step.decidedAt
            ? `${step.state} ${fmtDate(step.decidedAt)}`
            : state === "upcoming"
              ? step.role
              : step.state;
      return {
        id: `${item.id}-${step.order}`,
        label: step.label,
        state,
        owner: approverName(step.reviewerStakeholderId),
        meta,
        note: step.approvalId === approval.id ? selfLabel ?? undefined : undefined,
      };
    });
  return {
    steps,
    basis: `${item.route}, ${item.mode === "Parallel" ? "reviewers in parallel" : "reviewers in sequence"}, round ${item.round}. Each step is read from the governed item ${item.id}.`,
  };
}

function stageRoute({ approval, siblings, stages, approverName, pastSla, selfLabel = "This approval" }: RouteInput): ApprovalRoute {
  const onSubject = [approval, ...siblings];
  const recordsAt = (stageId: string): Approval[] =>
    onSubject
      .filter((a) => a.workflowStageId === stageId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt, DEFAULT_LOCALE));
  /* The furthest stage that holds an approval. A stage before it with none on
     record was passed without one being raised; a stage after it is still ahead. */
  const reached = Math.max(0, ...stages.filter((s) => recordsAt(s.id).length > 0).map((s) => s.order));

  const steps = stages.map((stage): WorkflowStep => {
    const records = recordsAt(stage.id);
    const record = records.find((a) => a.id === approval.id) ?? records[0];
    if (!record) {
      const behind = stage.order < reached;
      return {
        id: stage.id,
        label: stage.name,
        state: behind ? "done" : "upcoming",
        owner: stage.assigneeRole,
        meta: `${stage.slaHours}h SLA`,
        note: behind ? "No approval on record" : undefined,
      };
    }
    const open = STATE_OF_STATUS[record.status] === "current";
    // An open approval past its SLA is held on its approver: amber, not the
    // plain current step, so a late stage shows on the route without reading the note.
    const state: WorkflowStepState = open && pastSla(record) ? "waiting" : STATE_OF_STATUS[record.status];
    const notes = [
      record.id === approval.id ? selfLabel ?? record.id : record.id,
      open && pastSla(record) ? "past SLA" : null,
      records.length > 1 ? `${records.length} approvals at this stage` : null,
    ].filter(Boolean);
    return {
      id: stage.id,
      label: stage.name,
      state,
      owner: approverName(record.approverStakeholderId),
      meta: metaOf(record),
      note: notes.join(" · "),
    };
  });
  return {
    steps,
    basis: "The workflow's stages in order, with the approvals raised on this subject laid over them.",
  };
}

export function approvalRoute(input: RouteInput): ApprovalRoute {
  return input.item ? governedRoute(input.item, input) : stageRoute(input);
}
