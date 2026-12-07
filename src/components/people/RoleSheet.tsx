/**
 * FR-X6.03. One open role, read-only: where it stands on the road from requisition to
 * start date, the gap it closes and the fields on the record. Approving, moving on and
 * editing stay on the list, where each one checks who is asking.
 */

import type { ReactNode } from "react";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  ROLE_STATUSES, disciplineName, isOpenRole, levelLabel, liveGap, needsJustification, nextRoleStatus,
  type OpenRole, type RoleStatus,
} from "@/data/enterprise/people";
import { fmtDate, fmtDateShort } from "@/lib/format";
import { RoleStatusBadge } from "./shared";
import type { PeopleEnv } from "./usePeopleEnv";

/* Who holds each stage, in the words the hiring plan uses for them. */
const STAGE_HOLDER: Record<RoleStatus, string> = {
  Requisition: "Hiring manager",
  Approved: "HR business partner",
  Sourcing: "Recruiter or talent lead",
  Interviewing: "Recruiter or talent lead",
  Offer: "Recruiter or talent lead",
  "Start date set": "Recruiter or talent lead",
};

function routeSteps(env: PeopleEnv, role: OpenRole): WorkflowStep[] {
  const reached = ROLE_STATUSES.indexOf(role.status);
  const manager = env.personName(role.hiringManagerId);
  /* The page's own rule: with no live gap and no justification, the role cannot move on. */
  const stuck = nextRoleStatus(role.status) !== null && needsJustification(role, env.allViews);
  const arrived = !isOpenRole(role);

  return ROLE_STATUSES.map((status, index): WorkflowStep => {
    const here = index === reached;
    return {
      id: status,
      label: status,
      // Stuck is held on the manager, not broken: amber, as the page's own
      // "Roles needing justification" tile is.
      state: index < reached || (here && arrived) ? "done" : here ? (stuck ? "waiting" : "current") : "upcoming",
      owner: status === "Requisition" ? manager : STAGE_HOLDER[status],
      meta:
        status === "Requisition"
          ? `Raised ${fmtDateShort(role.requisitionDate)}`
          : status === "Start date set" && role.startDate
            ? `Starts ${fmtDateShort(role.startDate)}`
            : undefined,
      note: here && stuck ? `No linked gap. Waiting on ${manager} to justify this role.` : undefined,
    };
  });
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

export function RoleSheet({ env, role, onClose }: { env: PeopleEnv; role: OpenRole; onClose: () => void }) {
  const gap = liveGap(role, env.allViews);
  const unjustified = needsJustification(role, env.allViews);

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full space-y-4 overflow-y-auto sm:max-w-lg" data-testid="role-detail">
        <SheetHeader>
          <SheetTitle>{role.title}</SheetTitle>
          <SheetDescription>
            {disciplineName(role.disciplineId)}, {env.brandName(role.brandId)}. <span className="font-mono text-xs">{role.id}</span>
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-wrap items-center gap-2">
          <RoleStatusBadge status={role.status} />
          {unjustified && <StatusBadge status="At risk">Needs justification</StatusBadge>}
        </div>

        <section className="space-y-1.5">
          <h3 className="text-sm font-medium">Route</h3>
          <div className="rounded-md border bg-muted/30 p-3">
            <WorkflowPreview steps={routeSteps(env, role)} label={`Hiring route of ${role.title}`} orientation="vertical" />
          </div>
        </section>

        <dl className="grid gap-3 sm:grid-cols-2">
          <Fact label="Brand">{env.brandName(role.brandId)}</Fact>
          <Fact label="Discipline">{disciplineName(role.disciplineId)}</Fact>
          <Fact label="Region">{env.regionName(role.regionId)}</Fact>
          <Fact label="Hiring manager">{env.personName(role.hiringManagerId)}</Fact>
          <Fact label="Requisition">{fmtDate(role.requisitionDate)}</Fact>
          <Fact label="Start date">
            {role.startDate ? fmtDate(role.startDate) : <span className="text-muted-foreground">Not set</span>}
          </Fact>
        </dl>

        <section className="space-y-1.5">
          <h3 className="text-sm font-medium">Linked gap</h3>
          {gap ? (
            <div className="rounded-md border p-3 text-sm">
              <div className="font-medium">{gap.skill.name}</div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                {gap.gap} below target on {env.brandName(gap.brandId)}. Current {levelLabel(gap.currentLevel)}
                {gap.targetLevel !== null && `, target ${levelLabel(gap.targetLevel)}`}.
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No linked gap.</p>
          )}
        </section>

        <section className="space-y-1.5">
          <h3 className="text-sm font-medium">Justification</h3>
          {unjustified ? (
            <p className="text-sm text-muted-foreground">
              Waiting on {env.personName(role.hiringManagerId)}. A role with no linked gap cannot move on without it.
            </p>
          ) : gap ? (
            <p className="text-sm text-muted-foreground">Not needed. The linked gap is the case for this role.</p>
          ) : (
            <p className="text-sm">{role.justification}</p>
          )}
        </section>
      </SheetContent>
    </Sheet>
  );
}
