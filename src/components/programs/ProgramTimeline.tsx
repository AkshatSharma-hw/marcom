/**
 * The register against the calendar.
 *
 * A program holds one date of its own, its review date, so it has no bar to
 * draw. What does run over time is the work hung on it: its tests, and the
 * test window a fix decision sets. Each program is a band with one row for its
 * review and decisions, marked as diamonds, and one row per test. Everything
 * is read from the scoped lists the register already shows.
 */

import { CountChip } from "@/components/platform/CountChip";
import { GanttChart, type GanttGroup, type GanttMilestone, type GanttTone } from "@/components/platform/GanttChart";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { testGanttTone } from "@/components/experiments/testStage";
import { followUpState, type FollowUpState } from "@/data/enterprise/programs";
import { TODAY } from "@/data/selectors/campaignSelectors";
import { fmtDateShort, plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { canReachPath } from "@/lib/rbac";
import type { ProgramsEnv } from "./useProgramsEnv";

/* Late waits on a person, so it is amber, as on the follow-up badge. */
const FOLLOW_UP_TONE: Record<FollowUpState, GanttTone> = {
  Overdue: "warning",
  "Outcome recorded": "success",
  "Awaiting review": "neutral",
};

const byDate = (a: string, b: string): number => a.localeCompare(b, DEFAULT_LOCALE);

export function ProgramTimeline({ env }: { env: ProgramsEnv }) {
  const canOpenTests = canReachPath(env.role, "/experiments");
  const dates: string[] = [];

  const groups: GanttGroup[] = env.scopedPrograms.map((program) => {
    const decisions = env.scopedDecisions
      .filter((d) => d.programId === program.id)
      .sort((a, b) => byDate(a.decidedOn, b.decidedOn));
    const tests = env.scopedTests
      .filter((t) => t.programId === program.id)
      .sort((a, b) => byDate(a.startDate, b.startDate));

    const milestones: GanttMilestone[] = [
      ...(program.reviewDate
        ? [{
            id: `${program.id}-review`,
            date: program.reviewDate,
            label: program.status === "Active" && program.reviewDate < TODAY ? "Program review, past due" : "Program review",
            tone: (program.status === "Active" && program.reviewDate < TODAY ? "warning" : "info") as GanttTone,
          }]
        : []),
      ...decisions.map((d) => ({
        id: `${d.id}-decided`,
        date: d.decidedOn,
        label: `${d.decision} decision ${d.id}`,
        tone: "neutral" as GanttTone,
      })),
      ...decisions
        .filter((d) => d.nextReviewDate)
        .map((d) => ({
          id: `${d.id}-follow-up`,
          date: d.nextReviewDate,
          label: `Follow-up on ${d.id}: ${followUpState(d).toLowerCase()}`,
          tone: FOLLOW_UP_TONE[followUpState(d)],
        })),
    ];
    const windows = decisions.flatMap((d) =>
      d.testWindow
        ? [{
            id: `${d.id}-window`,
            start: d.testWindow.startDate,
            end: d.testWindow.endDate,
            label: `Fix window, ${d.id}`,
            tone: "info" as GanttTone,
            detail: "Test window set by a fix decision",
          }]
        : [],
    );

    dates.push(
      ...milestones.map((m) => m.date),
      ...windows.flatMap((w) => [w.start, w.end]),
      ...tests.flatMap((t) => [t.startDate, t.endDate]),
    );

    return {
      id: program.id,
      label: program.name,
      summary: `${program.status} · ${plural(tests.length, "test")} · ${plural(decisions.length, "decision")}`,
      rows: [
        {
          id: `${program.id}-review-row`,
          label: "Review and decisions",
          sub: program.reviewDate ? `Review ${fmtDateShort(program.reviewDate)}` : "No review date set",
          bars: windows,
          milestones,
        },
        ...tests.map((test) => ({
          id: test.id,
          label: test.name,
          sub: `${test.design} test · ${test.status}`,
          bars: [{
            id: test.id,
            start: test.startDate,
            end: test.endDate,
            label: test.name,
            tone: testGanttTone(test.status),
            detail: test.status,
            href: canOpenTests ? `/experiments?test=${test.id}` : undefined,
          }],
        })),
      ],
    };
  });

  const sorted = [...dates].sort(byDate);

  return (
    <Card data-testid="program-timeline">
      <CardHeading
        title="Program timeline"
        description={
          <>
            Each program's review date, decisions and follow-ups as diamonds, with its tests and fix windows as bars
            coloured by status.{canOpenTests ? " Select a test to open it." : ""}
          </>
        }
        right={
          <>
            <CountChip className="shrink-0">{plural(env.scopedPrograms.length, "program")}</CountChip>
          </>
        }
        className="pb-2"
      />
      <CardContent className="pb-4">
        {sorted.length === 0 ? (
          <p className="rounded-lg border border-dashed px-4 py-8 text-center text-xs text-muted-foreground">
            No program in this scope has a review date, a test or a decision to place on the calendar yet.
          </p>
        ) : (
          <GanttChart
            label="Program review timeline"
            rowHeader="Program"
            start={sorted[0]}
            end={sorted[sorted.length - 1]}
            groups={groups}
            legend={[
              { label: "Planned or awaiting", tone: "neutral" },
              { label: "Running or scheduled", tone: "info" },
              { label: "Complete or outcome recorded", tone: "success" },
              { label: "Past due or overdue", tone: "warning" },
            ]}
          />
        )}
      </CardContent>
    </Card>
  );
}
