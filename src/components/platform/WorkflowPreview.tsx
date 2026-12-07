/**
 * A record's route through a workflow, drawn as numbered steps on a line.
 *
 * It answers the two questions a person has about anything waiting on a
 * process: where is it now, and what is left. Done steps carry a tick, the
 * current step is filled, later steps are outlined and a blocked step is red
 * with its reason beside it, so position and trouble are both readable without
 * opening the record.
 *
 * It is a picture of state the caller already holds. It decides nothing: which
 * step is current, who owns it and whether it is blocked all come in as props
 * from the record's own workflow.
 */

import type { ReactNode } from "react";
import { AlertTriangle, Check, Clock, Minus } from "lucide-react";
import { cn } from "@/lib/utils";

/* `waiting` is a step that has been reached and is held on a person: late, or
   sent back for an answer. It is amber because someone has to act, where
   `blocked` is red because the route cannot proceed at all. */
export type WorkflowStepState = "done" | "current" | "waiting" | "upcoming" | "blocked" | "skipped";

export interface WorkflowStep {
  id: string;
  label: string;
  state: WorkflowStepState;
  /** Who holds the step: a role or a person. */
  owner?: ReactNode;
  /** A date, an SLA or a duration ("Due Nov 14", "SLA 2 days"). */
  meta?: ReactNode;
  /** Why a blocked step is blocked, or what a skipped step was skipped for. */
  note?: ReactNode;
}

const nodeStyles: Record<WorkflowStepState, string> = {
  done: "border-success/30 bg-success/10 text-success",
  current: "border-primary bg-primary text-primary-foreground",
  waiting: "border-warning/30 bg-warning/10 text-warning",
  upcoming: "border-border bg-card text-muted-foreground",
  blocked: "border-destructive/30 bg-destructive/10 text-destructive",
  skipped: "border-dashed border-border bg-muted text-muted-foreground",
};

const labelStyles: Record<WorkflowStepState, string> = {
  done: "text-foreground",
  current: "text-foreground",
  waiting: "text-warning",
  upcoming: "text-muted-foreground",
  blocked: "text-destructive",
  skipped: "text-muted-foreground line-through",
};

/** Said after the label for assistive tech, where colour and icon cannot reach. */
const stateWords: Record<WorkflowStepState, string> = {
  done: "done",
  current: "current step",
  waiting: "waiting on someone",
  upcoming: "not started",
  blocked: "blocked",
  skipped: "skipped",
};

function StepNode({ state, index }: { state: WorkflowStepState; index: number }) {
  return (
    <span
      className={cn(
        "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-medium tabular-nums",
        nodeStyles[state],
      )}
      aria-hidden="true"
    >
      {state === "done" ? (
        <Check className="h-3.5 w-3.5" />
      ) : state === "blocked" ? (
        <AlertTriangle className="h-3 w-3" />
      ) : state === "waiting" ? (
        <Clock className="h-3 w-3" />
      ) : state === "skipped" ? (
        <Minus className="h-3 w-3" />
      ) : (
        index + 1
      )}
    </span>
  );
}

export function WorkflowPreview({
  steps,
  label,
  orientation = "horizontal",
  className,
}: {
  steps: readonly WorkflowStep[];
  /** Names the workflow for assistive tech, e.g. "Approval route". */
  label: string;
  /** Horizontal reads as a pipeline; vertical suits a narrow side panel. */
  orientation?: "horizontal" | "vertical";
  className?: string;
}) {
  if (steps.length === 0) return null;
  const vertical = orientation === "vertical";

  return (
    <ol
      aria-label={label}
      data-testid="workflow-preview"
      className={cn(
        vertical ? "flex flex-col" : "flex flex-col sm:flex-row sm:items-start sm:overflow-x-auto",
        className,
      )}
    >
      {steps.map((step, index) => {
        const last = index === steps.length - 1;
        // The line after a step is solid once that step is behind the record.
        const passed = step.state === "done" || step.state === "skipped";
        return (
          <li
            key={step.id}
            // A waiting step is still the step the record is at.
            aria-current={step.state === "current" || step.state === "waiting" ? "step" : undefined}
            className={cn(
              "relative flex gap-2.5",
              vertical ? "pb-4 last:pb-0" : "pb-4 last:pb-0 sm:min-w-[7.5rem] sm:flex-1 sm:flex-col sm:gap-1.5 sm:pb-0 sm:pr-3",
            )}
          >
            {/* Connector to the next step */}
            {!last && (
              <span
                aria-hidden="true"
                className={cn(
                  "absolute",
                  passed ? "bg-success/40" : "bg-border",
                  vertical
                    ? "bottom-0 left-3 top-6 w-px -translate-x-1/2"
                    : "bottom-0 left-3 top-6 w-px -translate-x-1/2 sm:bottom-auto sm:left-6 sm:right-0 sm:top-3 sm:h-px sm:w-auto sm:translate-x-0 sm:-translate-y-1/2",
                )}
              />
            )}
            <StepNode state={step.state} index={index} />
            <div className="min-w-0">
              <div className={cn("text-xs font-medium", labelStyles[step.state])}>
                {step.label}
                <span className="sr-only">, {stateWords[step.state]}</span>
              </div>
              {(step.owner || step.meta) && (
                <div className="mt-0.5 text-[11px] text-muted-foreground">
                  {step.owner}
                  {step.owner && step.meta && " · "}
                  {step.meta}
                </div>
              )}
              {step.note && (
                <div
                  className={cn(
                    "mt-0.5 text-[11px]",
                    step.state === "blocked"
                      ? "text-destructive"
                      : step.state === "waiting"
                        ? "text-warning"
                        : "text-muted-foreground",
                  )}
                >
                  {step.note}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
