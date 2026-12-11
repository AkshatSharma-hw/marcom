/**
 * FR-X6.04 Development plans. The list holds only what `env.openablePlans` hands it,
 * so a plan its viewer cannot open is never on this screen, in the export or the DOM.
 */

import { useState } from "react";
import { CircleCheck, FilePen, Hourglass, Lock, NotebookText } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import {
  canApprovePlan, canEditPlan, canSharePlan, planApprovedNotices, planApproverOf, planSentNotices, reviewState, skillName, submitPlanBlock,
  type DevelopmentPlan, type PlanStatus,
} from "@/data/enterprise/people";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { useCollection } from "@/store/DataStore";
import { TODAY } from "@/data/selectors/campaignSelectors";
import { fmtDateShort } from "@/lib/format";
import { PlanDialog } from "./PlanDialog";
import { ShareDialog } from "./ShareDialog";
import { PlanStatusBadge, ReviewBadge, RowAction } from "./shared";
import type { PeopleEnv } from "./usePeopleEnv";

type StatusFilter = "all" | PlanStatus;

export function DevelopmentTab({ env, onOpen }: { env: PeopleEnv; onOpen: (personId: string) => void }) {
  const [editing, setEditing] = useState<DevelopmentPlan | null>(null);
  const [sharing, setSharing] = useState<DevelopmentPlan | null>(null);
  /* Which status card is chosen. View state only, and only over the plans this viewer may open. */
  const [status, setStatus] = useState<StatusFilter>("all");
  const { actor, lineManagers } = env;
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const plans = env.openablePlans;
  const shown = status === "all" ? plans : plans.filter((p) => p.status === status);
  const countOf = (s: PlanStatus) => plans.filter((p) => p.status === s).length;
  const name = (p: DevelopmentPlan) => env.personName(p.personId);
  const approverLine = (p: DevelopmentPlan) => `${env.personName(p.approverId ?? planApproverOf(env.seed.people)?.id)} (HR)`;
  const skills = (p: DevelopmentPlan) => p.content.skillsToBuild.map(skillName).join(", ");

  const submit = (plan: DevelopmentPlan) => {
    const blocked = submitPlanBlock(actor, plan, lineManagers);
    if (blocked) {
      toast.error(blocked);
      return;
    }
    /* PEOPLE-001: the plan names its approver, who is told, and so is the person. */
    const approver = planApproverOf(env.seed.people);
    env.plans.updateIn(plan.id, { status: "In approval", ...(approver ? { approverId: approver.id } : {}) });
    for (const notice of planSentNotices({ plan, senderId: actor.personId, people: env.seed.people })) notifications.createIn(notice);
    toast.success(`Plan for ${name(plan)} sent to HR${approver ? `: ${approver.name} approves it` : ""}`);
  };
  const approve = (plan: DevelopmentPlan) => {
    if (!canApprovePlan(actor, plan)) return;
    env.plans.updateIn(plan.id, { status: "Approved", approvedById: actor.personId, approvedOn: TODAY });
    /* U-73: the line manager who sent it, and the person, hear it was approved. */
    for (const notice of planApprovedNotices({ plan, approverId: actor.personId, lineManagers, people: env.seed.people })) notifications.createIn(notice);
    toast.success(`Plan for ${name(plan)} approved`);
  };

  const columns: Column<DevelopmentPlan>[] = [
    {
      key: "person", label: "Person",
      cell: (p) => <button type="button" className="text-left text-info underline-offset-2 hover:underline" onClick={() => onOpen(p.personId)}>{name(p)}</button>,
      sort: name,
      csv: name,
    },
    {
      key: "goals", label: "Goals",
      cell: (p) => <ul className="list-disc space-y-0.5 pl-4">{p.content.goals.map((goal) => <li key={goal}>{goal}</li>)}</ul>,
      csv: (p) => p.content.goals.join("; "),
    },
    { key: "skills", label: "Skills to build", cell: skills, csv: skills },
    { key: "review", label: "Review date", cell: (p) => fmtDateShort(p.content.reviewDate), sort: (p) => p.content.reviewDate, csv: (p) => p.content.reviewDate },
    {
      key: "state", label: "Review",
      cell: (p) => <ReviewBadge state={reviewState(p.content.reviewDate)} />,
      sort: (p) => reviewState(p.content.reviewDate),
      csv: (p) => reviewState(p.content.reviewDate),
    },
    {
      key: "status", label: "Status",
      cell: (p) => (
        <div className="space-y-0.5">
          <PlanStatusBadge status={p.status} />
          {/* PEOPLE-001: a plan in approval names who it waits on. */}
          {p.status === "In approval" && <p className="text-xs text-muted-foreground">{approverLine(p)}</p>}
        </div>
      ),
      sort: (p) => p.status,
      csv: (p) => (p.status === "In approval" ? `In approval · ${approverLine(p)}` : p.status),
    },
    {
      key: "actions", label: "Actions",
      cell: (p) => (
        <div className="flex flex-wrap gap-1">
          {canEditPlan(actor, p, lineManagers) && <RowAction label="Edit" name={name(p)} onClick={() => setEditing(p)} />}
          {canEditPlan(actor, p, lineManagers) && p.status === "Draft" && <RowAction label="Send to HR" name={name(p)} onClick={() => submit(p)} />}
          {canApprovePlan(actor, p) && <RowAction label="Approve" name={name(p)} onClick={() => approve(p)} />}
          {canSharePlan(actor, p, lineManagers) && <RowAction label="Share" name={name(p)} onClick={() => setSharing(p)} />}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-2 pt-2">
      <p className="text-sm text-muted-foreground" data-testid="plan-access-note">
        You can open {env.openablePlans.length} of {env.people.length} plans in this scope. A plan is visible only to HR and the person's line manager.
      </p>
      {plans.length > 0 && (
        <div className="space-y-2">
          <StatusFilterCards<StatusFilter>
            label="Filter plans by status"
            value={status}
            onChange={setStatus}
            options={[
              { value: "all", label: "All plans", count: plans.length, icon: <NotebookText /> },
              { value: "Draft", label: "Draft", count: countOf("Draft"), icon: <FilePen /> },
              { value: "In approval", label: "In approval", count: countOf("In approval"), tone: "warning", icon: <Hourglass /> },
              { value: "Approved", label: "Approved", count: countOf("Approved"), tone: "success", icon: <CircleCheck /> },
            ]}
          />
          <p className="text-xs text-muted-foreground tabular-nums">
            Showing {shown.length} of the {plans.length} you can open. A name opens the person's profile, with the plan's road to approval.
          </p>
        </div>
      )}
      {plans.length > 0 && shown.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          None of the plans you can open has this status.{" "}
          <button type="button" className="text-info hover:underline" onClick={() => setStatus("all")}>
            Show all plans
          </button>
        </p>
      ) : (
        <DataList
          id="people-plans"
          rows={shown}
          outside={{ total: plans.length, active: status !== "all", onClear: () => setStatus("all") }}
          columns={columns}
          text={(p) => `${name(p)} ${p.content.goals.join(" ")} ${skills(p)}`}
          statusOf={(p) => p.status}
          statusLabel="statuses"
          empty={
            <EmptyState
              icon={Lock}
              title="Development plans show here for HR and each person's line manager. You have none to open in this scope."
              action={env.me ? { label: "Open my profile", onClick: () => onOpen(env.me?.id ?? "") } : { label: "Clear scope", onClick: env.clearScope }}
            />
          }
        />
      )}
      {editing && <PlanDialog env={env} plan={editing} onClose={() => setEditing(null)} />}
      {sharing && <ShareDialog env={env} plan={sharing} onClose={() => setSharing(null)} />}
    </div>
  );
}
