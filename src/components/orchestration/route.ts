/**
 * A journey's steps as a route for the workflow preview.
 *
 * Two readings of the same steps. For a journey, a step's state is where its
 * run has carried people: someone is in it now, people have passed through it,
 * or nobody has reached it. For one profile, it is that profile's own visits.
 * Neither reading stores anything: both come from the run on every render.
 */

import type { WorkflowStep, WorkflowStepState } from "@/components/platform/WorkflowPreview";
import {
  accountEventLabel, dateOfDay, fmtPercent, journeyStepProblems, stepKindLabel, waitDaysOf, type JourneyPosition,
  type JourneyStep, type OrchestrationJourney, type StepReportRow,
} from "@/data/enterprise/orchestration";
import { fmtDateShort, plural } from "@/lib/format";
import type { OrchestrationEnv } from "./useOrchestrationEnv";

/** What a step does, in one line. The canvas card and the route say it the same way. */
export function stepDetail(env: OrchestrationEnv, journey: OrchestrationJourney, step: JourneyStep): string {
  if (step.kind === "message") return `${env.channelName(step.channelId)} · ${env.assetName(step.assetId)}`;
  if (step.kind === "wait") return step.waitUnit === "days" ? `${step.waitAmount} days` : `${step.waitAmount} ${step.waitUnit}, ${waitDaysOf(step)} days`;
  if (step.kind === "event-wait") return `Paused until ${accountEventLabel(step.eventTypeId)}`;
  if (step.kind === "split") {
    const target = journey.steps.find((s) => s.id === step.branchStepId);
    return `${fmtPercent(step.splitPct)} stay; the rest go to ${target?.label ?? "no step yet"}`;
  }
  return stepKindLabel(step.kind);
}

/** A stage and an exit are named by their kind alone, so they carry no second line. */
const detailOf = (env: OrchestrationEnv, journey: OrchestrationJourney, step: JourneyStep): string | undefined =>
  step.kind === "stage" || step.kind === "exit" ? undefined : stepDetail(env, journey, step);

/**
 * The journey's own route. A step the canvas marks as a problem is blocked here
 * too, with the same words. `rows` is the report's step rows, or null before launch.
 */
export function journeyRoute(
  env: OrchestrationEnv,
  journey: OrchestrationJourney,
  rows: readonly StepReportRow[] | null,
): WorkflowStep[] {
  const problems = journeyStepProblems(journey, env.context);
  return journey.steps.map((step) => {
    const problem = problems.find((p) => p.stepId === step.id);
    const row = rows?.find((r) => r.stepId === step.id);
    const state: WorkflowStepState = problem
      ? "blocked"
      : !row
        ? "upcoming"
        : row.stillHere > 0
          ? "current"
          : row.reached > 0
            ? "done"
            : "upcoming";
    return {
      id: step.id,
      label: step.label,
      state,
      owner: stepKindLabel(step.kind),
      meta: detailOf(env, journey, step),
      note: problem
        ? problem.problems.join("; ")
        : row && row.reached > 0
          ? `${plural(row.reached, "profile")} reached, ${row.nowHere} here now`
          : undefined,
    };
  });
}

/** One profile's route: the steps it visited, the one it is in, and the ones a split took it past. */
export function positionRoute(
  env: OrchestrationEnv,
  journey: OrchestrationJourney,
  position: JourneyPosition,
): WorkflowStep[] {
  const currentIndex = journey.steps.findIndex((s) => s.id === position.stepId);
  const finished = position.state === "Completed" || position.state === "Dropped" || position.state === "Held out";
  return journey.steps.map((step, index) => {
    const visit = [...position.visits].reverse().find((v) => v.stepId === step.id);
    const open = visit !== undefined && visit.outDay === null;
    const dropped = visit?.outcome === "dropped" || (position.state === "Dropped" && step.id === position.stepId);
    const state: WorkflowStepState = !visit
      ? finished || (currentIndex >= 0 && index < currentIndex)
        ? "skipped"
        : "upcoming"
      : dropped
        ? "skipped"
        : open && !finished
          ? "current"
          : "done";
    const dates = visit
      ? visit.outDay === null || visit.outDay === visit.inDay
        ? fmtDateShort(dateOfDay(visit.inDay))
        : `${fmtDateShort(dateOfDay(visit.inDay))} to ${fmtDateShort(dateOfDay(visit.outDay))}`
      : undefined;
    return {
      id: step.id,
      label: step.label,
      state,
      owner: stepKindLabel(step.kind),
      meta: dates ?? detailOf(env, journey, step),
      note: dropped
        ? position.reason || "Dropped here"
        : state === "current" && position.state === "Waiting on event"
          ? `Waiting for ${accountEventLabel(step.eventTypeId)}`
          : visit?.outcome === "branch"
            ? "Took the split's other path"
            : undefined,
    };
  });
}
