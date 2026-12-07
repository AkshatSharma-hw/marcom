/**
 * FR-X1.04. A request's path from receipt to its close, drawn from the fields the
 * request holds: when it came in, how its identity check stands, and whether it
 * is open, completed or refused. The timer is the list's own, so a step is red
 * here exactly when the row's badge is.
 */

import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import { DPO_ROLE, type DataSubjectRequest, type RequestTimer } from "@/data/enterprise/privacy";
import { fmtDate } from "@/lib/format";

export function RequestRoute(props: {
  request: DataSubjectRequest;
  timer: RequestTimer;
  /** Who logged it, already resolved to a name. */
  loggedBy: string;
  className?: string;
}) {
  const { request, timer, loggedBy, className } = props;
  const open = request.status === "Open";
  const overdue = timer.state === "Overdue";
  const identityDone = request.identityCheck === "Passed";

  const identity: WorkflowStep = {
    id: "identity",
    label: "Identity check",
    owner: request.identityMethod,
    state:
      request.identityCheck === "Passed" ? "done"
      : request.identityCheck === "Failed" ? "blocked"
      /* A request closed without a check never reached this step. */
      : !open ? "skipped"
      : overdue ? "blocked" : "current",
    note:
      request.identityCheck === "Failed" ? "The identity check failed"
      : open && !identityDone && overdue ? "Not started, and the request is past its deadline"
      : undefined,
  };

  const close: WorkflowStep = open
    ? {
        id: "close",
        label: `Complete the ${request.type.toLowerCase()} request`,
        owner: DPO_ROLE,
        meta: `Due ${fmtDate(request.dueOn)} · ${timer.text}`,
        state: !identityDone ? "upcoming" : overdue ? "blocked" : "current",
        note: identityDone && overdue ? "Past its deadline" : undefined,
      }
    : {
        id: "close",
        label: request.status,
        owner: DPO_ROLE,
        meta: request.closedOn ? `${fmtDate(request.closedOn)} · ${timer.text}` : timer.text,
        state: "done",
        note: request.outcome,
      };

  const steps: WorkflowStep[] = [
    { id: "received", label: "Received", state: "done", owner: loggedBy, meta: fmtDate(request.receivedOn) },
    identity,
    close,
  ];

  return <WorkflowPreview label={`Steps of request ${request.id}`} steps={steps} orientation="vertical" className={className} />;
}
