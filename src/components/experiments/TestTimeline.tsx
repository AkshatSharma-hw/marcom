/**
 * The test portfolio against the calendar: one bar per test from its start to
 * its end date, banded by status.
 *
 * It draws the registry's own rows, so the search and filters above it cut the
 * timeline exactly as they cut the grid, and a hidden estimate stays hidden:
 * a row holds exposure, never a lift that may not be shown yet.
 */

import { CountChip } from "@/components/platform/CountChip";
import { GanttChart, type GanttGroup, type GanttLegendItem } from "@/components/platform/GanttChart";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { linkedDecision, type RegistryRow } from "@/data/enterprise/experiments";
import type { TestStatus } from "@/data/enterprise/loop";
import { fmtCompact, plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { testGanttTone } from "./testStage";
import type { ExperimentsEnv } from "./useExperiments";

/** In flight first: that is the work a reader can still act on. */
const STATUS_ORDER: readonly TestStatus[] = ["Running", "Planned", "Complete", "Stopped"];

export function TestTimeline(props: { rows: readonly RegistryRow[]; env: ExperimentsEnv; onOpen: (id: string) => void }) {
  const { rows, env, onOpen } = props;

  const decisionOf = (row: RegistryRow) => {
    const test = env.scoped.find((t) => t.id === row.id);
    return test ? linkedDecision(test, env.decisions) : undefined;
  };

  const groups: GanttGroup[] = STATUS_ORDER.flatMap((status) => {
    const inStatus = rows
      .filter((row) => row.status === status)
      .sort((a, b) => a.startDate.localeCompare(b.startDate, DEFAULT_LOCALE));
    if (inStatus.length === 0) return [];
    return [
      {
        id: status,
        label: status,
        summary: plural(inStatus.length, "test"),
        rows: inStatus.map((row) => {
          const decision = decisionOf(row);
          return {
            id: row.id,
            label: row.name,
            sub: `${row.designName} · ${row.ownerName}`,
            bars: [
              {
                id: row.id,
                start: row.startDate,
                end: row.endDate,
                label: row.name,
                tone: testGanttTone(row.status),
                detail: `${row.status} · ${fmtCompact(row.exposed)} of ${fmtCompact(row.plannedExposed)} exposed`,
                onSelect: () => onOpen(row.id),
              },
            ],
            milestones: decision
              ? [{ id: decision.id, date: decision.decidedOn, label: `Decision: ${decision.decision}`, tone: "success" as const }]
              : undefined,
          };
        }),
      },
    ];
  });

  /* The window is the tests' own span, stretched to any decision recorded after the last end date. */
  const dates = rows.flatMap((row) => {
    const decision = decisionOf(row);
    return [row.startDate, row.endDate, ...(decision ? [decision.decidedOn] : [])];
  });
  const sorted = [...dates].sort((a, b) => a.localeCompare(b, DEFAULT_LOCALE));
  const legend: GanttLegendItem[] = STATUS_ORDER.filter((status) => rows.some((row) => row.status === status)).map(
    (status) => ({ label: status, tone: testGanttTone(status) }),
  );

  return (
    <Card data-testid="test-timeline">
      <CardHeading
        title="Test timeline"
        description={
          <>
            Each test from its start to its end date, coloured by status. A diamond marks a recorded decision. Select
            a bar to open the test.
          </>
        }
        right={
          <>
            <CountChip className="shrink-0">{plural(rows.length, "test")}</CountChip>
          </>
        }
        className="pb-2"
      />
      <CardContent className="pb-4">
        <GanttChart
          label="Test portfolio timeline"
          rowHeader="Test"
          start={sorted[0] ?? ""}
          end={sorted[sorted.length - 1] ?? ""}
          groups={groups}
          legend={legend}
          emptyText="No test falls in this window."
        />
      </CardContent>
    </Card>
  );
}
