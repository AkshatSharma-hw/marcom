/**
 * FR-X7.05. A change request's route: raised, decided by the system owner (or a VP),
 * then deployed. Every state comes from the request's own status and history, so the
 * picture and the change log cannot disagree.
 */

import { changeApprover, changeApproverName } from "@/data/enterprise/integrations";
import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import type { ChangeAction, ChangeRequest } from "@/data/enterprise/integrations";
import { fmtDateShort } from "@/lib/format";
import type { IntegrationsEnv } from "./useIntegrationsEnv";

function changeRouteSteps(env: IntegrationsEnv, change: ChangeRequest): WorkflowStep[] {
  const event = (action: ChangeAction) => change.history.find((e) => e.action === action);
  const ownerId = env.connectorOf(change.connectorId).ownerStakeholderId;
  /* Who the request waits on, named the way the change list names them. */
  const route = changeApprover(change, env.connectorOf(change.connectorId));
  const approver = changeApproverName(change, env.connectorOf(change.connectorId), env.personName, env.personOfRole);
  const rejected = event("Rejected");
  const withdrawn = event("Withdrawn");
  const deployed = event("Deployed");
  const pending = change.status === "Pending approval";
  /* The page's own rule: with no owner on the connector, nobody can decide. */
  const stuck = pending && !change.needsVpApproval && ownerId === "";

  return [
    {
      id: "raised",
      label: "Raised",
      state: "done",
      owner: env.personName(change.raisedBy),
      meta: fmtDateShort(change.raisedAt),
    },
    {
      id: "decision",
      label: route.kind === "vp" ? "VP approval" : route.kind === "owner-raised" ? "VP of Digital Marketing approval (the owner raised it)" : "System owner approval",
      state: stuck
        ? "blocked"
        : pending
          ? "current"
          : change.status === "Deployed"
            ? "done"
            : change.status === "Rejected"
              ? "blocked"
              : "skipped",
      owner: change.decidedBy ? env.personName(change.decidedBy) : approver,
      meta: change.decidedAt ? fmtDateShort(change.decidedAt) : pending ? "Waiting" : undefined,
      note:
        change.status === "Rejected"
          ? `Rejected${rejected?.note ? `: ${rejected.note}` : ""}`
          : change.status === "Withdrawn"
            ? `Withdrawn by ${env.personName(withdrawn?.actorStakeholderId ?? change.raisedBy)} before a decision`
            : stuck
              ? "No one can approve until the connector has an owner"
              : undefined,
    },
    {
      id: "deployed",
      label: "Deployed",
      state: change.status === "Deployed" ? "done" : pending ? "upcoming" : "skipped",
      meta: deployed ? fmtDateShort(deployed.at) : undefined,
      note: deployed?.note,
    },
  ];
}

export function ChangeRoute({ env, change }: { env: IntegrationsEnv; change: ChangeRequest }) {
  return (
    <div className="rounded-md border bg-muted/30 p-3" data-testid="change-route">
      <WorkflowPreview steps={changeRouteSteps(env, change)} label={`Route of ${change.id}`} />
    </div>
  );
}
