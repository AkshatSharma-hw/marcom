/**
 * FR-X4.06. One role change from the simulated Workday feed, read-only: how far it has
 * travelled (in the feed, synced, applied at sign-in) and the scopes it takes and gives.
 */

import type { ReactNode } from "react";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import { SimulatedChip } from "@/components/programs/shared";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { syncDueBy, type RoleChange } from "@/data/enterprise/accessReview";
import { fmtStamp } from "@/lib/format";
import type { AccessEnv } from "./useAccessEnv";

function routeSteps(change: RoleChange): WorkflowStep[] {
  const landed = change.status !== "Pending";
  return [
    { id: "feed", label: "In the feed", state: "done", owner: "Workday feed", meta: fmtStamp(change.receivedAt) },
    {
      id: "synced",
      label: "Synced",
      state: landed ? "done" : "current",
      owner: "Hourly job",
      meta: change.syncedAt ? fmtStamp(change.syncedAt) : landed ? undefined : `Due by ${fmtStamp(syncDueBy(change))}`,
    },
    {
      id: "applied",
      label: "Applied at login",
      state: change.status === "Applied" ? "done" : landed ? "current" : "upcoming",
      note: change.status === "Synced" ? "Takes effect when this person signs in again" : undefined,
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

function ScopeList({ env, scopes, empty }: { env: AccessEnv; scopes: RoleChange["adds"]; empty: string }) {
  if (scopes.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="flex flex-wrap gap-1">
      {scopes.map((scope) => {
        const text = scope.level === "Enterprise" ? "Enterprise" : `${scope.level}: ${env.scopeName(scope.level, scope.scopeId)}`;
        return <li key={`${scope.level}|${scope.scopeId}`} className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{text}</li>;
      })}
    </ul>
  );
}

export function RoleChangeSheet(props: {
  env: AccessEnv;
  change: RoleChange;
  statusTone: string;
  statusText: string;
  onClose: () => void;
}) {
  const { env, change, statusTone, statusText, onClose } = props;
  const role = env.personRole(change.userId);

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full space-y-4 overflow-y-auto sm:max-w-lg" data-testid="role-change-detail">
        <SheetHeader>
          <SheetTitle>{env.personName(change.userId)}</SheetTitle>
          <SheetDescription>
            <span className="font-mono text-xs">{change.id}</span>. {change.summary}
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={statusTone}>{statusText}</StatusBadge>
          <SimulatedChip>Simulated Workday feed</SimulatedChip>
        </div>

        <section className="space-y-1.5">
          <h3 className="text-sm font-medium">Route</h3>
          <div className="rounded-md border bg-muted/30 p-3">
            <WorkflowPreview steps={routeSteps(change)} label={`Route of ${change.id}`} orientation="vertical" />
          </div>
        </section>

        <dl className="grid gap-3 sm:grid-cols-2">
          <Fact label="Person">{env.personName(change.userId)}</Fact>
          <Fact label="Role">{role ?? "Not in the directory"}</Fact>
          <Fact label="Received">{fmtStamp(change.receivedAt)}</Fact>
          <Fact label="Lands in app by">{fmtStamp(syncDueBy(change))}</Fact>
          <Fact label="Synced">{change.syncedAt ? fmtStamp(change.syncedAt) : "Not yet"}</Fact>
        </dl>

        <section className="space-y-1.5">
          <h3 className="text-sm font-medium">Scopes removed</h3>
          <ScopeList env={env} scopes={change.removes} empty="This change removes no scope." />
        </section>
        <section className="space-y-1.5">
          <h3 className="text-sm font-medium">Scopes added</h3>
          <ScopeList env={env} scopes={change.adds} empty="This change adds no scope." />
        </section>
      </SheetContent>
    </Sheet>
  );
}
