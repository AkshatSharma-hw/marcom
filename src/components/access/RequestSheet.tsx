/**
 * X4. One access request, read-only: its route from the business lead through HR and
 * security to the grant, and the fields on the record. Deciding stays on the list, so
 * this sheet has no action of its own.
 */

import type { ReactNode } from "react";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { HR_ROLE, PAGE_REQUEST_DECIDER, SECURITY_ROLE, holdersOf, isPageRequest, requestRefusal, type AccessRequest } from "@/data/enterprise/accessReview";

/* ACCESS-006: the route names the people who decide, not only their roles. */
const deciders = (role: typeof HR_ROLE): string => holdersOf(role).map((p) => p.name).join(", ") || role;
import { pageLabel, requestSubject, type AccessEnv } from "./useAccessEnv";

/* Kept in step with the list: a waiting request is amber, a rejected one is closed. */
const STATUS_TONE: Record<AccessRequest["status"], string> = {
  "Awaiting HR": "Pending",
  "Awaiting security": "Pending",
  "Awaiting Platform Admin": "Pending",
  Approved: "On track",
  Rejected: "Archived",
};

/**
 * The route, from the request's own fields. A rejection is placed on the step that was
 * open when it happened: HR's if HR had not yet approved, security's otherwise.
 */
function routeSteps(env: AccessEnv, request: AccessRequest): WorkflowStep[] {
  const { status } = request;
  /* XC-017: a page request has one decision, the Platform Admin's. */
  if (isPageRequest(request)) {
    const rejected = status === "Rejected";
    return [
      { id: "raised", label: "Raised", state: "done", owner: env.personName(request.raisedBy), meta: env.personRole(request.raisedBy) },
      {
        id: "admin",
        label: "Platform Admin approval",
        state: status === "Approved" ? "done" : rejected ? "blocked" : "current",
        owner: request.approvedBy ? env.personName(request.approvedBy) : rejected && request.rejectedBy ? env.personName(request.rejectedBy) : deciders(PAGE_REQUEST_DECIDER),
        meta: status === "Approved" ? "Approved" : rejected ? undefined : "Waiting",
        note: rejected ? "Rejected at this step" : undefined,
      },
      { id: "granted", label: "Page opened", state: status === "Approved" ? "done" : rejected ? "skipped" : "upcoming", owner: env.personName(request.forUserId), meta: pageLabel(request.pageKey) },
    ];
  }
  const rejected = status === "Rejected";
  const rejectedAtHr = rejected && !request.hrBy;
  /* The status is the record of how far it got; the two names say who took it there. */
  const pastHr = Boolean(request.hrBy) || status === "Awaiting security" || status === "Approved";
  const pastSecurity = Boolean(request.securityBy) || status === "Approved";
  const rejector = request.rejectedBy ? env.personName(request.rejectedBy) : undefined;
  const scope = `${request.level}: ${env.scopeName(request.level, request.scopeId)}`;

  return [
    {
      id: "raised",
      label: "Raised",
      state: "done",
      owner: env.personName(request.raisedBy),
      meta: env.personRole(request.raisedBy),
    },
    {
      id: "hr",
      label: "HR approval",
      state: pastHr ? "done" : rejectedAtHr ? "blocked" : "current",
      owner: request.hrBy ? env.personName(request.hrBy) : rejectedAtHr ? rejector : deciders(HR_ROLE),
      meta: pastHr ? "Approved" : rejectedAtHr ? undefined : "Waiting",
      note: rejectedAtHr ? "Rejected at this step" : undefined,
    },
    {
      id: "security",
      label: "Security approval",
      state: pastSecurity
        ? "done"
        : rejectedAtHr
          ? "skipped"
          : rejected
            ? "blocked"
            : status === "Awaiting security"
              ? "current"
              : "upcoming",
      owner: request.securityBy
        ? env.personName(request.securityBy)
        : rejected && !rejectedAtHr
          ? rejector
          : deciders(SECURITY_ROLE),
      meta: pastSecurity ? "Approved" : status === "Awaiting security" ? "Waiting" : undefined,
      note: rejected && !rejectedAtHr ? "Rejected at this step" : undefined,
    },
    {
      id: "granted",
      label: "Access granted",
      state: status === "Approved" ? "done" : rejected ? "skipped" : "upcoming",
      owner: env.personName(request.forUserId),
      meta: scope,
    },
  ];
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

export function RequestSheet({ env, request, onClose }: { env: AccessEnv; request: AccessRequest; onClose: () => void }) {
  const refusal = requestRefusal(request, env.userId, env.role);
  const forRole = env.personRole(request.forUserId);
  const held = env.activeGrantsOf(request.forUserId);

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full space-y-4 overflow-y-auto sm:max-w-lg" data-testid="access-request-detail">
        <SheetHeader>
          <SheetTitle className="font-mono text-base">{request.id}</SheetTitle>
          <SheetDescription>
            Access for {env.personName(request.forUserId)}, raised by {env.personName(request.raisedBy)}.
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={STATUS_TONE[request.status]}>{request.status}</StatusBadge>
          <span className="text-xs text-muted-foreground">
            {refusal ?? "It waits on you. Approve or reject it from the list."}
          </span>
        </div>

        <section className="space-y-1.5">
          <h3 className="text-sm font-medium">Route</h3>
          <div className="rounded-md border bg-muted/30 p-3">
            <WorkflowPreview steps={routeSteps(env, request)} label={`Route of ${request.id}`} orientation="vertical" />
          </div>
        </section>

        <dl className="grid gap-3 sm:grid-cols-2">
          <Fact label="For">
            {env.personName(request.forUserId)}
            {forRole && <span className="ml-1 text-xs text-muted-foreground">{forRole}</span>}
          </Fact>
          <Fact label="Raised by">{env.personName(request.raisedBy)}</Fact>
          {isPageRequest(request) ? (
            <>
              <Fact label="Asks for">{requestSubject(request, env.scopeName)}</Fact>
              <Fact label="Platform Admin">{request.approvedBy ? env.personName(request.approvedBy) : "Not decided"}</Fact>
            </>
          ) : (
            <>
              <Fact label="Level">{request.level}</Fact>
              <Fact label="Scope">{env.scopeName(request.level, request.scopeId)}</Fact>
              <Fact label="HR">{request.hrBy ? env.personName(request.hrBy) : "Not decided"}</Fact>
              <Fact label="Security">{request.securityBy ? env.personName(request.securityBy) : "Not decided"}</Fact>
            </>
          )}
          {request.rejectedBy && <Fact label="Rejected by">{env.personName(request.rejectedBy)}</Fact>}
        </dl>

        <section className="space-y-1.5">
          <h3 className="text-sm font-medium">Request reason</h3>
          <p className="text-sm">{request.reason}</p>
        </section>

        {/* ACCESS-005: the rejection's own reason, never the requester's in its place. */}
        {request.status === "Rejected" && (
          <section className="space-y-1.5" data-testid="access-request-rejection">
            <h3 className="text-sm font-medium">Rejection reason</h3>
            <p className="text-sm">{request.rejectionReason ?? "No reason was recorded."}</p>
          </section>
        )}

        <section className="space-y-1.5">
          <h3 className="text-sm font-medium">Scope they hold today</h3>
          {held.length === 0 ? (
            <p className="text-sm text-muted-foreground">No active grant.</p>
          ) : (
            <ul className="flex flex-wrap gap-1">
              {[...new Set(held.map((g) => (g.level === "Enterprise" ? "Enterprise" : `${g.level}: ${env.scopeName(g.level, g.scopeId)}`)))].map((text) => (
                <li key={text} className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{text}</li>
              ))}
            </ul>
          )}
        </section>
      </SheetContent>
    </Sheet>
  );
}
