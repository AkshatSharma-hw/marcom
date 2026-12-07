/**
 * Where one test stands: designed, signed off, run, read, decided.
 *
 * Every state is read from the test's own record, its governance sign-offs and
 * the decision linked to it. Nothing here is an estimate, and nothing here says
 * how the test came out: a running test's effect stays hidden until its end
 * date, so the Result step only ever says whether a result may be read yet.
 */

import type { GanttTone } from "@/components/platform/GanttChart";
import { ganttTone } from "@/components/platform/tones";
import type { WorkflowStep } from "@/components/platform/WorkflowPreview";
import {
  APPROVAL_LABELS, linkedDecision, missingApprovals, needsDecision, requiredApprovals, visibleResult,
  type TestGovernance,
} from "@/data/enterprise/experiments";
import type { LoopTest, ProgramDecision, TestStatus } from "@/data/enterprise/loop";
import { fmtDateShort } from "@/lib/format";

/* The badge's tone map has no entry for these words, and an unmapped status
   reads as inert, so each is drawn with the state it means in the taxonomy. */
export const TEST_STATUS_TONE: Record<TestStatus, string> = {
  Planned: "Planned",
  Running: "Running",
  Complete: "Completed",
  Stopped: "Withdrawn",
};

/** A test's bar on a timeline wears the colour of its status pill. */
export function testGanttTone(status: TestStatus): GanttTone {
  return ganttTone(TEST_STATUS_TONE[status]);
}

export interface TestStageInput {
  test: LoopTest;
  governance: TestGovernance;
  decisions: readonly ProgramDecision[];
  ownerName: string;
}

export function testWorkflowSteps(input: TestStageInput): WorkflowStep[] {
  const { test, governance, decisions, ownerName } = input;
  const planned = test.status === "Planned";
  const required = requiredApprovals(test, governance);
  const missing = missingApprovals(test, governance);
  const recorded = required.length - missing.length;
  const resultReadable = visibleResult(test) !== null;
  const decision = linkedDecision(test, decisions);

  const run: WorkflowStep =
    test.status === "Planned"
      ? { id: "run", label: "Run", state: "upcoming", meta: `Starts ${fmtDateShort(test.startDate)}` }
      : test.status === "Running"
        ? { id: "run", label: "Run", state: "current", meta: `Ends ${fmtDateShort(test.endDate)}` }
        : test.status === "Stopped"
          ? { id: "run", label: "Run", state: "done", meta: "Stopped early", note: test.stopReason }
          : { id: "run", label: "Run", state: "done", meta: `Ended ${fmtDateShort(test.endDate)}` };

  return [
    { id: "design", label: "Design", state: "done", owner: ownerName },
    {
      id: "signoff",
      label: "Sign-offs",
      /* A test that has started got past the launch gate, whatever the seed kept of it. */
      state: !planned || missing.length === 0 ? "done" : "current",
      meta: `${recorded} of ${required.length} recorded`,
      note:
        planned && missing.length > 0
          ? `Waiting on ${missing.map((kind) => APPROVAL_LABELS[kind].label.toLowerCase()).join(", ")}`
          : undefined,
    },
    run,
    {
      id: "result",
      label: "Result",
      state: resultReadable ? "done" : "upcoming",
      meta: resultReadable
        ? test.status === "Stopped"
          ? "Readable after an approved early stop"
          : "Readable"
        : planned
          ? undefined
          : "Held back until the end date",
    },
    {
      id: "decision",
      label: "Decision",
      state: decision ? "done" : needsDecision(test, decisions) ? "current" : "upcoming",
      meta: decision
        ? `${decision.decision}, ${fmtDateShort(decision.decidedOn)}`
        : needsDecision(test, decisions)
          ? "On the review agenda"
          : undefined,
    },
  ];
}
