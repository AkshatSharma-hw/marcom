/** FR-X6.03 The hiring plan: open roles, their gaps, and status from requisition to start date. */

import { useState } from "react";
import { Briefcase, CalendarCheck, ChevronRight, FileClock, Plus, UserSearch } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import {
  advanceBlocker, advancePatch, canManageHiring, canRaiseRole, disciplineName, hasHiringCover, liveGap, needsJustification,
  nextRoleStatus, type OpenRole,
} from "@/data/enterprise/people";
import { fmtDateShort, plural } from "@/lib/format";
import { HiringTimeline } from "./HiringTimeline";
import { RoleDialog } from "./RoleDialog";
import { RoleSheet } from "./RoleSheet";
import { StartDateDialog } from "./StartDateDialog";
import { RoleStatusBadge, RowAction } from "./shared";
import type { PeopleEnv } from "./usePeopleEnv";

type Editing = { role: OpenRole | null };

/**
 * The six statuses fall into three holders: HR holds a requisition, the recruiter or
 * talent lead holds everything up to the offer, and a set start date is the end of it.
 */
type Phase = "all" | "requisition" | "hiring" | "dated";
const phaseOf = (role: OpenRole): Exclude<Phase, "all"> =>
  role.status === "Requisition" ? "requisition" : role.status === "Start date set" ? "dated" : "hiring";

type HiringView = "list" | "timeline";

export function HiringTab({ env }: { env: PeopleEnv }) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const [dating, setDating] = useState<OpenRole | null>(null);
  /* View state only: the phase card chosen, list or timeline, and which role's detail is open. */
  const [phase, setPhase] = useState<Phase>("all");
  const [view, setView] = useState<HiringView>("list");
  const [detailId, setDetailId] = useState<string | null>(null);
  const { actor, allViews } = env;
  const shown = phase === "all" ? env.scopedRoles : env.scopedRoles.filter((r) => phaseOf(r) === phase);
  const countIn = (p: Exclude<Phase, "all">) => env.scopedRoles.filter((r) => phaseOf(r) === p).length;
  const detail = env.scopedRoles.find((r) => r.id === detailId);
  const canRaise = env.brandIds.some((id) => canRaiseRole(actor, id));
  const raise = () => setEditing({ role: null });
  /* CAMP-002: a Brand Manager off the roster can be the hiring manager of its own brand's role. */
  const isManager = (role: OpenRole) => (actor.personId ?? env.selfId) === role.hiringManagerId;
  const gapText = (role: OpenRole) => {
    const gap = liveGap(role, allViews);
    return gap ? `${gap.skill.name}, ${gap.gap} below target` : "";
  };

  const moveOn = (role: OpenRole) => {
    const managerName = env.personName(role.hiringManagerId);
    const blocker = advanceBlocker(role, { actor, views: allViews, managerName });
    if (blocker) {
      toast.error(blocker);
      return;
    }
    if (nextRoleStatus(role.status) === "Start date set") {
      setDating(role);
      return;
    }
    const patch = advancePatch(role);
    env.roles.updateIn(role.id, patch);
    env.tellHiringMove(role, { ...role, ...patch });
    toast.success(`${role.title} moved to ${nextRoleStatus(role.status)}`);
  };

  const actionsOf = (role: OpenRole) => {
    const next = nextRoleStatus(role.status);
    const blocked = needsJustification(role, allViews);
    const allowed = !advanceBlocker(role, { actor, views: allViews, managerName: "" });
    const canEdit = canManageHiring(actor, role.brandId) || isManager(role);
    return (
      <div className="flex flex-wrap gap-1">
        {next && (allowed || blocked) && (
          <RowAction
            label={next === "Approved" ? "Approve" : "Move on"}
            name={role.title}
            disabled={blocked}
            onClick={() => moveOn(role)}
          />
        )}
        {blocked && isManager(role) && <RowAction label="Justify" name={role.title} onClick={() => setEditing({ role })} />}
        {canEdit && !(blocked && isManager(role)) && <RowAction label="Edit" name={role.title} onClick={() => setEditing({ role })} />}
        {next && next !== "Approved" && !hasHiringCover(env.seed.people, role.brandId) && (
          <span className="text-xs text-muted-foreground">No recruiter or talent lead holds this brand.</span>
        )}
      </div>
    );
  };

  const columns: Column<OpenRole>[] = [
    { key: "title", label: "Role", cell: (r) => r.title, sort: (r) => r.title, csv: (r) => r.title },
    { key: "brand", label: "Brand", cell: (r) => env.brandName(r.brandId), sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId) },
    { key: "discipline", label: "Discipline", cell: (r) => disciplineName(r.disciplineId), sort: (r) => disciplineName(r.disciplineId), csv: (r) => disciplineName(r.disciplineId) },
    {
      key: "gap", label: "Linked gap",
      cell: (r) => gapText(r) || <span className="text-muted-foreground">No linked gap</span>,
      sort: gapText,
      csv: (r) => gapText(r) || "No linked gap",
    },
    {
      key: "justification", label: "Justification",
      cell: (r) => {
        if (needsJustification(r, allViews)) {
          return (
            <span className="space-y-1">
              <StatusBadge status="At risk">Needs justification</StatusBadge>
              <span className="block text-xs text-muted-foreground">Waiting on {env.personName(r.hiringManagerId)}</span>
            </span>
          );
        }
        return liveGap(r, allViews) ? <span className="text-muted-foreground">Not needed</span> : r.justification;
      },
      csv: (r) => (needsJustification(r, allViews) ? "Needs justification" : r.justification),
    },
    { key: "manager", label: "Hiring manager", cell: (r) => env.personName(r.hiringManagerId), sort: (r) => env.personName(r.hiringManagerId), csv: (r) => env.personName(r.hiringManagerId) },
    { key: "status", label: "Status", cell: (r) => <RoleStatusBadge status={r.status} />, sort: (r) => r.status, csv: (r) => r.status },
    { key: "requisition", label: "Requisition", cell: (r) => fmtDateShort(r.requisitionDate), sort: (r) => r.requisitionDate, csv: (r) => r.requisitionDate },
    {
      key: "start", label: "Start date",
      cell: (r) => (r.startDate ? fmtDateShort(r.startDate) : <span className="text-muted-foreground">Not set</span>),
      sort: (r) => r.startDate ?? "",
      csv: (r) => r.startDate ?? "",
    },
    { key: "actions", label: "Actions", cell: actionsOf },
    {
      key: "open",
      label: "Open",
      cell: (r) => (
        <button
          type="button"
          aria-label={`Open role: ${r.title}`}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setDetailId(r.id)}
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      ),
    },
  ];
  const raiseButton = canRaise ? (
    <Button size="sm" onClick={raise}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Raise a role</Button>
  ) : undefined;

  return (
    <div className="space-y-2 pt-2">
      <p className="text-sm text-muted-foreground">
        The HR business partner approves each requisition. A role with no linked gap cannot move on without its hiring manager's justification.
      </p>
      {env.scopedRoles.length > 0 && (
        <div className="space-y-2">
          <StatusFilterCards<Phase>
            label="Filter roles by hiring phase"
            value={phase}
            onChange={setPhase}
            options={[
              { value: "all", label: "All roles", count: env.scopedRoles.length, icon: <Briefcase /> },
              { value: "requisition", label: "Requisition", count: countIn("requisition"), tone: "warning", icon: <FileClock /> },
              { value: "hiring", label: "Approved to offer", count: countIn("hiring"), icon: <UserSearch /> },
              /* The pill for these two is blue, which the cards do not have, so they stay neutral. */
              { value: "dated", label: "Start date set", count: countIn("dated"), icon: <CalendarCheck /> },
            ]}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground tabular-nums">
              Showing {shown.length} of {plural(env.scopedRoles.length, "role")} in scope. Open one to see its route and linked gap.
            </p>
            <div className="flex items-center gap-2">
              <SegmentedToggle<HiringView>
                label="Hiring plan view"
                value={view}
                onChange={setView}
                options={[{ value: "list", label: "List" }, { value: "timeline", label: "Timeline" }]}
              />
              {/* The list carries this button in its own toolbar; the timeline has none. */}
              {view === "timeline" && raiseButton}
            </div>
          </div>
        </div>
      )}
      {env.scopedRoles.length > 0 && shown.length === 0 ? (
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          <span>
            No role in this scope is in this phase.{" "}
            <button type="button" className="text-info hover:underline" onClick={() => setPhase("all")}>
              Show all roles
            </button>
          </span>
          {view === "list" && raiseButton}
        </div>
      ) : view === "timeline" && env.scopedRoles.length > 0 ? (
        <HiringTimeline env={env} roles={shown} onOpen={setDetailId} />
      ) : (
        <DataList
          id="people-roles"
          rows={shown}
          outside={{ total: env.scopedRoles.length, active: phase !== "all", onClear: () => setPhase("all"), keepStatusFilter: true }}
          columns={columns}
          text={(r) => `${r.title} ${env.brandName(r.brandId)} ${env.personName(r.hiringManagerId)}`}
          statusOf={(r) => r.status}
          statusLabel="statuses"
          defaultHidden={["requisition"]}
          empty={
            <EmptyState
              icon={Plus}
              title="The hiring plan lists open roles and the gaps they are raised against. None are in this scope."
              action={canRaise ? { label: "Raise a role", onClick: raise } : { label: "Clear scope", onClick: env.clearScope }}
            />
          }
          actions={raiseButton}
        />
      )}
      {detail && <RoleSheet env={env} role={detail} onClose={() => setDetailId(null)} />}
      {editing && <RoleDialog env={env} role={editing.role} onClose={() => setEditing(null)} />}
      {dating && <StartDateDialog env={env} role={dating} onClose={() => setDating(null)} />}
    </div>
  );
}
