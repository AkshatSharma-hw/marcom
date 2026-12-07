/**
 * Where a campaign stands on its approval workflow, drawn stage by stage.
 *
 * Each step is read off the approvals actually raised against the campaign at
 * that stage: an open one makes the stage current, a decided one closes it,
 * and a stage nobody has raised an approval at is shown as not started. Nothing
 * is inferred from the campaign's status, because the status says only that an
 * approval was given, not which stages it passed through.
 */

import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import type { Approval, ApprovalStatus, WorkflowStage } from "@/data/types";
import { fmtDate } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";

/** Statuses that end an approval. Every other status is still waiting on its approver. */
const DECIDED: ReadonlySet<ApprovalStatus> = new Set<ApprovalStatus>([
  "Approved",
  "Rejected",
  "Withdrawn",
  "Expired",
]);

function stepFor(
  stage: WorkflowStage,
  approvals: readonly Approval[],
  personName: (stakeholderId: string) => string,
  nowIso: string,
): WorkflowStep {
  const here = approvals
    .filter((a) => a.workflowStageId === stage.id)
    .slice()
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt, DEFAULT_LOCALE));
  const open = here.filter((a) => !DECIDED.has(a.status));
  const base = { id: stage.id, label: stage.name };

  if (open.length > 0) {
    const due = open.map((a) => a.slaDueAt).sort()[0];
    const statuses = [...new Set(open.map((a) => a.status))].join(", ");
    return {
      ...base,
      state: "current",
      owner: [...new Set(open.map((a) => personName(a.approverStakeholderId)))].join(", "),
      meta: `${statuses} · due ${fmtDate(due)}`,
      note:
        Date.parse(due) < Date.parse(nowIso) ? (
          <span className="font-medium text-destructive">SLA breached</span>
        ) : undefined,
    };
  }

  const latest = here[here.length - 1];
  if (!latest) {
    // The role is all that is known of a stage until an approval names a person.
    return { ...base, state: "upcoming", owner: stage.assigneeRole, meta: `SLA ${stage.slaHours} hours` };
  }

  const owner = personName(latest.approverStakeholderId);
  const when = fmtDate(latest.decidedAt ?? latest.updatedAt);
  if (latest.status === "Approved") return { ...base, state: "done", owner, meta: `Approved ${when}` };
  if (latest.status === "Rejected") return { ...base, state: "blocked", owner, note: `Rejected ${when}` };
  return { ...base, state: "skipped", owner, note: `${latest.status} ${when}` };
}

export function CampaignApprovalRoute({
  stages,
  approvals,
  personName,
  nowIso,
}: {
  /** The campaign workflow's stages, in order. */
  stages: readonly WorkflowStage[];
  /** Every approval raised against this campaign. */
  approvals: readonly Approval[];
  personName: (stakeholderId: string) => string;
  /** The demo clock, which an SLA is measured against. */
  nowIso: string;
}) {
  return (
    <WorkflowPreview
      label="Approval route"
      steps={stages.map((stage) => stepFor(stage, approvals, personName, nowIso))}
    />
  );
}
