/**
 * A person's profile. FR-X6.05: the next level's requirements are here. FR-X6.04: the
 * plan section renders from `env.planFor`, which returns nothing to anyone outside
 * HR and the line manager, so the locked view has no plan content to hide.
 */

import type { ReactNode } from "react";
import { CheckCircle2, Circle, Lock } from "lucide-react";

import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  disciplineName, ladderOf, nextLevelView, reviewState, skillName,
  type DevelopmentPlan, type NextLevelView, type Person,
} from "@/data/enterprise/people";
import { fmtDateShort } from "@/lib/format";
import { LevelBar, PersonEmail, PlanStatusBadge, ReviewBadge } from "./shared";
import type { PeopleEnv } from "./usePeopleEnv";

function NextLevel({ view }: { view: NextLevelView }) {
  if (!view.next) return <p className="text-sm text-muted-foreground">Already at the top of the {view.ladder?.name.toLowerCase()} ladder.</p>;
  return (
    <div className="space-y-2" data-testid="next-level">
      <p className="text-sm">
        Next level: <span className="font-medium">{view.next.title}</span> (level {view.next.level})
        {view.ready && <span className="text-muted-foreground">. All requirements met.</span>}
      </p>
      <ul className="space-y-1 text-sm">
        {view.requirements.map((need) => (
          <li key={need.skillId} className="flex items-start gap-2">
            {need.met
              ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />
              : <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
            <span>
              {need.name}: needs level {need.required}, holds {need.held}
              <span className="sr-only">{need.met ? ", met" : ", not met"}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

/**
 * The plan's road to approval, from its status and approver. It is built only from a
 * plan `env.planFor` has already agreed to hand over, and it names no goal.
 */
function planRoute(env: PeopleEnv, plan: DevelopmentPlan): WorkflowStep[] {
  const managerId = env.lineManagers[plan.personId];
  return [
    {
      id: "draft",
      label: "Draft",
      state: plan.status === "Draft" ? "current" : "done",
      owner: managerId ? env.personName(managerId) : "Line manager",
    },
    {
      id: "approval",
      label: "In approval",
      state: plan.status === "Draft" ? "upcoming" : plan.status === "In approval" ? "current" : "done",
      owner: "HR business partner",
    },
    {
      id: "approved",
      label: "Approved",
      state: plan.status === "Approved" ? "done" : "upcoming",
      owner: plan.approvedById ? env.personName(plan.approvedById) : undefined,
      meta: plan.approvedOn ? fmtDateShort(plan.approvedOn) : undefined,
    },
  ];
}

function PlanSection({ env, person }: { env: PeopleEnv; person: Person }) {
  const plan = env.planFor(person.id);
  if (!plan) {
    return (
      <p className="flex items-start gap-2 rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground" data-testid="plan-locked">
        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        This development plan is visible only to HR and the line manager.
      </p>
    );
  }
  return (
    <div className="space-y-2 text-sm" data-testid="plan-content">
      <div className="flex flex-wrap items-center gap-2">
        <PlanStatusBadge status={plan.status} />
        <ReviewBadge state={reviewState(plan.content.reviewDate)} />
        <span className="text-muted-foreground">Review on {fmtDateShort(plan.content.reviewDate)}</span>
      </div>
      <div className="rounded-md border bg-muted/30 p-3">
        <WorkflowPreview steps={planRoute(env, plan)} label="Development plan approval" />
      </div>
      <ul className="list-disc space-y-0.5 pl-4">
        {plan.content.goals.map((goal) => <li key={goal}>{goal}</li>)}
      </ul>
      <p className="text-muted-foreground">Skills to build: {plan.content.skillsToBuild.map(skillName).join(", ")}</p>
    </div>
  );
}

export function ProfileSheet({ env, personId, onClose }: { env: PeopleEnv; personId: string; onClose: () => void }) {
  /* SC-04: `reachable` is what the viewer's brands allow, whatever the scope switcher says. */
  const person = env.reachable.find((p) => p.id === personId);
  const skills = env.personSkills.records.filter(
    (s) => s.personId === personId && s.level > 0 && env.actor.brandIds.includes(s.brandId),
  );

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full space-y-5 overflow-y-auto sm:max-w-lg" data-testid="person-profile">
        {!person ? (
          <SheetHeader>
            <SheetTitle>Profile not available</SheetTitle>
            <SheetDescription>This person is not on a brand you hold.</SheetDescription>
          </SheetHeader>
        ) : (
          <>
            <SheetHeader>
              <SheetTitle>{person.name}</SheetTitle>
              <SheetDescription>{person.title}, {disciplineName(person.disciplineId)}</SheetDescription>
            </SheetHeader>
            <div className="flex flex-wrap items-center gap-2">
              <ExternalDataLabel feed="x6-people-directory" compact />
            </div>
            <dl className="grid gap-3 sm:grid-cols-2">
              <Fact label="Email"><PersonEmail email={person.email} showPii={env.showPii} /></Fact>
              <Fact label="Line manager">{env.lineManagers[person.id] ? env.personName(env.lineManagers[person.id]) : "None"}</Fact>
              <Fact label="Brands">{env.heldBrandNames(person)}</Fact>
              <Fact label="Region">{env.regionName(person.regionId)}</Fact>
              <Fact label="Discipline">{disciplineName(person.disciplineId)}</Fact>
              <Fact label="Level">
                <span className="tabular-nums">{person.level}</span>
                {ladderOf(person.disciplineId) && (
                  <span className="ml-1 text-xs text-muted-foreground">
                    of {ladderOf(person.disciplineId)?.levels.length} on the {ladderOf(person.disciplineId)?.name.toLowerCase()} ladder
                  </span>
                )}
              </Fact>
            </dl>
            <section className="space-y-1.5">
              <h3 className="text-sm font-medium">Skills</h3>
              {skills.length === 0
                ? <p className="text-sm text-muted-foreground">No skills recorded on the brands you hold.</p>
                : (
                  <ul className="space-y-1.5 text-sm">
                    {skills.map((s) => (
                      <li key={s.id} className="flex items-center justify-between gap-3">
                        <span>{skillName(s.skillId)}, {env.brandName(s.brandId)}</span>
                        <span className="shrink-0 text-muted-foreground"><LevelBar level={s.level} /></span>
                      </li>
                    ))}
                  </ul>
                )}
            </section>
            <section className="space-y-1.5">
              <h3 className="text-sm font-medium">Career path</h3>
              <NextLevel view={nextLevelView(person, env.personSkills.records)} />
            </section>
            <section className="space-y-1.5">
              <h3 className="text-sm font-medium">Development plan</h3>
              <PlanSection env={env} person={person} />
            </section>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
