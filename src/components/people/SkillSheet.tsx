/**
 * FR-X6.01. One skill on one brand, read-only: where the team stands against the
 * target, what the stage needs and the open roles raised against the gap. Setting a
 * target and editing levels stay on the list, where each checks who is asking.
 */

import type { ReactNode } from "react";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { disciplineName, type CapabilityView } from "@/data/enterprise/people";
import { fmtDate, plural } from "@/lib/format";
import { LevelBar, RoleStatusBadge } from "./shared";
import type { PeopleEnv } from "./usePeopleEnv";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

export function SkillSheet({ env, view, onClose }: { env: PeopleEnv; view: CapabilityView; onClose: () => void }) {
  /* The roles in scope raised against this row, the same link the hiring plan shows. */
  const roles = env.scopedRoles.filter((r) => r.gapId === view.id);

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full space-y-4 overflow-y-auto sm:max-w-lg" data-testid="skill-detail">
        <SheetHeader>
          <SheetTitle>{view.skill.name}</SheetTitle>
          <SheetDescription>
            {disciplineName(view.skill.disciplineId)}, {env.brandName(view.brandId)}. {view.skill.stage} stage.
          </SheetDescription>
        </SheetHeader>

        <div className="grid grid-cols-2 gap-4 rounded-md border p-3">
          <div>
            <div className="text-xs text-muted-foreground">Current</div>
            <div className="mt-1 text-sm"><LevelBar level={view.currentLevel} /></div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Target</div>
            <div className="mt-1 text-sm">
              {view.targetLevel === null
                ? <StatusBadge status="At risk">No target</StatusBadge>
                : <LevelBar level={view.targetLevel} muted />}
            </div>
          </div>
        </div>

        <dl className="grid gap-3 sm:grid-cols-2">
          <Fact label="Discipline">{disciplineName(view.skill.disciplineId)}</Fact>
          <Fact label="Brand">{env.brandName(view.brandId)}</Fact>
          <Fact label="Stage">{view.skill.stage}</Fact>
          <Fact label="Focus">{view.skill.model ? `${view.skill.model} focus` : "Every brand"}</Fact>
          <Fact label="Gap">
            {view.counted
              ? <span className="tabular-nums">{plural(view.gap, "level")} below target</span>
              : <span className="text-muted-foreground">Not counted until a target is set</span>}
          </Fact>
          <Fact label="People">
            <span className="tabular-nums">{plural(view.holders, "holder")}, {view.peopleBelow.length} below target</span>
          </Fact>
          <Fact label="Target set by">{view.targetSetById ? env.personName(view.targetSetById) : "Not set"}</Fact>
          <Fact label="Target set on">{view.targetSetOn ? fmtDate(view.targetSetOn) : "Not set"}</Fact>
        </dl>

        <section className="space-y-1.5">
          <h3 className="text-sm font-medium">Stage need</h3>
          <p className={view.stageNeed ? "text-sm" : "text-sm text-muted-foreground"}>{view.stageNeed || "Not set"}</p>
        </section>

        <section className="space-y-1.5">
          <h3 className="text-sm font-medium">Open roles on this gap</h3>
          {roles.length === 0 ? (
            <p className="text-sm text-muted-foreground">No role in scope is linked to this skill.</p>
          ) : (
            <ul className="space-y-1.5">
              {roles.map((role) => (
                <li key={role.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="font-medium">{role.title}</span>
                    <span className="ml-1.5 text-xs text-muted-foreground">{env.personName(role.hiringManagerId)}</span>
                  </span>
                  <RoleStatusBadge status={role.status} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </SheetContent>
    </Sheet>
  );
}
