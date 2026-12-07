/**
 * Where a model run stands, read from the run's own approval and validation
 * fields and from the figures published off it. Kept apart from the sheet that
 * draws it so the run tab, the run sheet and the figure sheet share one reading.
 */

import type { WorkflowStep } from "@/components/platform/WorkflowPreview";
import type { FigurePublication, MmmRun } from "@/data/enterprise/attribution";
import { fmtDateShort, plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import type { AttributionEnv } from "./useAttributionEnv";

type StepEnv = Pick<AttributionEnv, "personName" | "publications" | "signoffNames">;

/** Figures that reached the scorecard from this run, newest first. */
export function publishedFrom(run: MmmRun, env: Pick<AttributionEnv, "publications">): FigurePublication[] {
  return env.publications.records
    .filter((p) => p.runId === run.id)
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt, DEFAULT_LOCALE));
}

/**
 * Run, approved, validated, published. Approval gates the scorecard;
 * validation is finance's own sign-off and may come before or after it.
 */
export function runWorkflowSteps(run: MmmRun, env: StepEnv): WorkflowStep[] {
  const approved = run.status === "Approved";
  const validated = Boolean(run.validatedBy);
  const published = publishedFrom(run, env);
  return [
    { id: "run", label: "Model run", state: "done", owner: env.personName(run.ranBy), meta: fmtDateShort(run.ranAt) },
    {
      id: "approval",
      label: "Director approval",
      state: approved ? "done" : "current",
      owner: approved ? env.personName(run.approvedBy) : env.signoffNames.director,
      meta: approved ? fmtDateShort(run.approvedOn) : "Waiting",
    },
    {
      id: "validation",
      label: "Finance validation",
      state: validated ? "done" : approved ? "current" : "upcoming",
      owner: validated ? env.personName(run.validatedBy) : env.signoffNames.finance,
      meta: validated ? fmtDateShort(run.validatedOn) : undefined,
      note: "For information only",
    },
    {
      id: "scorecard",
      label: "On the scorecard",
      state: published.length > 0 ? "done" : "upcoming",
      meta:
        published.length > 0
          ? `${plural(published.length, "figure")}, ${fmtDateShort(published[0].publishedAt)}`
          : approved
            ? "Ready to publish"
            : "Needs approval first",
    },
  ];
}
