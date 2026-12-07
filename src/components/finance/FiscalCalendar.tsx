/**
 * FR-X8.05. The fiscal year on one line: which months are closed and how each
 * reconciled, when the month-end runs were made, and when budget moved.
 *
 * The month strip above the spend table answers "what state is July in". This
 * puts the same months on a calendar beside the dated records that explain
 * them, so a reader can see that a move was applied the week before a month
 * came up unreconciled.
 *
 * Every mark is a record the page already reads. A month's bar spans that
 * calendar month and takes the reconciliation state's own colour; a diamond is
 * the day a run, a move or a change to the total was made. Changes to the total
 * are enterprise figures, so they are drawn only for a viewer who may see them.
 */

import { GanttChart, type GanttRow } from "@/components/platform/GanttChart";
import { ganttTone } from "@/components/platform/tones";
import { fiscalMonths, type ReconciliationMonth } from "@/data/enterprise/finance";
import { plural } from "@/lib/format";
import { MOVE_TONE, RECON_TONE, TOTAL_CHANGE_TONE, fmtPctValue, monthLabel } from "./labels";
import type { FinanceEnv } from "./useFinanceEnv";

/** Last day of a YYYY-MM period. Day 0 of the next month is the last of this one. */
const monthEnd = (period: string): string => {
  const [year, month] = period.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
};

export function FiscalCalendar({ env, months, onSelectPeriod }: {
  env: FinanceEnv;
  /** The closed months as the month strip reads them. */
  months: readonly ReconciliationMonth[];
  onSelectPeriod: (period: string) => void;
}) {
  const year = fiscalMonths();
  const closed = new Map(months.map((m) => [m.period, m]));
  const count = (state: ReconciliationMonth["state"]): number => months.filter((m) => m.state === state).length;
  const runs = months.flatMap((m) => (m.run ? [{ month: m, run: m.run }] : []));

  const rows: GanttRow[] = [
    {
      id: "close",
      label: "Month close",
      sub: `${count("Reconciled")} reconciled · ${count("Unreconciled")} unreconciled · ${count("Not run")} not run`,
      bars: year.map((period) => {
        const month = closed.get(period);
        return {
          id: period,
          start: `${period}-01`,
          end: monthEnd(period),
          label: monthLabel(period),
          tone: month ? ganttTone(RECON_TONE[month.state]) : ("neutral" as const),
          detail: month
            ? month.flaggedLineIds.length > 0 ? `${month.state} · ${plural(month.flaggedLineIds.length, "line")} flagged` : month.state
            : "Open month",
          tentative: !month,
          onSelect: month ? () => onSelectPeriod(period) : undefined,
        };
      }),
    },
    {
      id: "runs",
      label: "Reconciliation runs",
      sub: runs.length === 0 ? "None run yet" : plural(runs.length, "run"),
      bars: [],
      milestones: runs.map(({ month, run }) => ({
        id: run.id,
        date: run.runOn,
        label: `${monthLabel(month.period)} run by ${env.personName(run.runByStakeholderId)}, ${plural(run.flaggedLineIds.length, "line")} flagged`,
        tone: run.flaggedLineIds.length > 0 ? ("destructive" as const) : ("success" as const),
      })),
    },
    {
      id: "moves",
      label: "Budget moves",
      sub: env.scopedMoves.length === 0 ? "None in scope" : `${plural(env.scopedMoves.length, "move")} in scope`,
      bars: [],
      milestones: env.scopedMoves.flatMap((m) => [
        { id: `${m.id}-proposed`, date: m.proposedOn, label: `${m.id} proposed, ${m.status.toLowerCase()}`, tone: ganttTone(MOVE_TONE[m.status]) },
        ...(m.appliedOn && m.appliedOn !== m.proposedOn
          ? [{ id: `${m.id}-applied`, date: m.appliedOn, label: `${m.id} applied`, tone: "success" as const }]
          : []),
      ]),
    },
    ...(env.seesEnterprise
      ? [{
          id: "total",
          label: "Changes to the total",
          sub: plural(env.totalChanges.records.length, "change"),
          bars: [],
          milestones: env.totalChanges.records.map((c) => ({
            id: c.id,
            date: c.proposedOn,
            label: `${c.id} proposed, ${fmtPctValue(c.fromPct)} to ${fmtPctValue(c.toPct)} of revenue, ${c.status.toLowerCase()}`,
            tone: ganttTone(TOTAL_CHANGE_TONE[c.status]),
          })),
        }]
      : []),
  ];

  return (
    <GanttChart
      label={`Fiscal calendar for ${env.fiscalYear}`}
      rowHeader="Track"
      start={`${year[0]}-01`}
      end={monthEnd(year[year.length - 1])}
      rows={rows}
      legend={[
        { label: "Reconciled", tone: "success" },
        { label: "Unreconciled", tone: "destructive" },
        { label: "Not run or open", tone: "neutral" },
        { label: "Awaiting approval", tone: "warning" },
      ]}
    />
  );
}
