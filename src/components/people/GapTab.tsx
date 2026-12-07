/** FR-X6.02 The gap report: by discipline, by stage and by both, from one report. */

import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { DataList, type Column } from "@/components/programs/DataList";
import { STAGES, cellKey, type GapLine } from "@/data/enterprise/people";
import { TODAY } from "@/data/selectors/campaignSelectors";
import { CHART_PRIMARY } from "@/lib/chartPalette";
import { fmtDate, plural } from "@/lib/format";
import { ScopeEmpty } from "./shared";
import type { PeopleEnv } from "./usePeopleEnv";

const lineColumns = (name: string): Column<GapLine>[] => [
  { key: "name", label: name, cell: (l) => l.name, sort: (l) => l.name, csv: (l) => l.name },
  { key: "gap", label: "Gap (levels)", right: true, cell: (l) => l.gap, sort: (l) => l.gap, csv: (l) => l.gap },
  { key: "people", label: "People below target", right: true, cell: (l) => l.people, sort: (l) => l.people, csv: (l) => l.people },
  { key: "roles", label: "Open roles", right: true, cell: (l) => l.openRoles, sort: (l) => l.openRoles, csv: (l) => l.openRoles },
];

/**
 * The report's own lines as ranked bars, each sized against the largest gap in its
 * card. They draw the same numbers as the tables under them and add none.
 */
function GapBars({ lines }: { lines: readonly GapLine[] }) {
  const ranked = [...lines].sort((a, b) => b.gap - a.gap);
  const largest = Math.max(1, ...ranked.map((l) => l.gap));
  if (ranked.length === 0) return <p className="py-6 text-center text-xs text-muted-foreground">Nothing is in this scope.</p>;
  return (
    <ul className="space-y-2.5">
      {ranked.map((line) => (
        <li key={line.id}>
          <div className="flex items-baseline justify-between gap-3 text-xs">
            <span className="truncate">{line.name}</span>
            <span className="shrink-0 tabular-nums">
              {line.gap}
              <span className="ml-1.5 text-muted-foreground">{plural(line.people, "person", "people")} below</span>
            </span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <div className="h-full rounded-full" style={{ width: `${(line.gap / largest) * 100}%`, backgroundColor: CHART_PRIMARY }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function GapTab({ env }: { env: PeopleEnv }) {
  const { report } = env;
  const empty = <ScopeEmpty title="The gap report shows where levels fall short of target. Nothing is in this scope." onClear={env.clearScope} />;
  const stages = STAGES.filter((stage) => report.byStage.some((s) => s.id === stage));
  const matrix: Column<GapLine>[] = [
    { key: "name", label: "Discipline", cell: (l) => l.name, sort: (l) => l.name, csv: (l) => l.name },
    ...stages.map((stage): Column<GapLine> => {
      const value = (l: GapLine) => report.cells[cellKey(l.id, stage)] ?? 0;
      return { key: stage, label: stage, right: true, cell: (l) => value(l) || "", sort: value, csv: value };
    }),
  ];

  const basis = `Levels below target, summed over the skills in scope, as of ${fmtDate(TODAY)}.`;
  const legend = [{ label: "Gap in levels", colour: CHART_PRIMARY, value: report.total }];

  return (
    <div className="space-y-6 pt-2">
      {report.byDiscipline.length > 0 && (
        <div className="grid gap-3 lg:grid-cols-2">
          <ChartCard
            title="Gap by discipline"
            basis={basis}
            action={<CountChip>{plural(report.byDiscipline.length, "discipline")}</CountChip>}
            legend={legend}
            footnote="The same lines as the By discipline table below, largest gap first."
          >
            <GapBars lines={report.byDiscipline} />
          </ChartCard>
          <ChartCard
            title="Gap by stage"
            basis={basis}
            action={<CountChip>{plural(report.byStage.length, "stage")}</CountChip>}
            legend={legend}
            footnote="The same lines as the By stage table below, largest gap first."
          >
            <GapBars lines={report.byStage} />
          </ChartCard>
        </div>
      )}
      <section className="space-y-2">
        <h3 className="text-sm font-medium">By discipline</h3>
        <DataList id="people-gaps-discipline" rows={report.byDiscipline} columns={lineColumns("Discipline")} text={(l) => l.name} empty={empty} />
        <dl className="flex flex-wrap gap-x-6 gap-y-1 rounded-md border bg-muted/40 px-3 py-2 text-sm" data-testid="gap-total-line">
          <div className="flex gap-1"><dt className="font-medium">Gap total:</dt><dd data-testid="gap-total" className="tabular-nums">{report.total}</dd></div>
          <div className="flex gap-1"><dt>People below target:</dt><dd className="tabular-nums">{report.people}</dd></div>
          <div className="flex gap-1"><dt>Open roles on these gaps:</dt><dd className="tabular-nums">{report.linkedRoles}</dd></div>
          <div className="flex gap-1"><dt>Open roles with no linked gap:</dt><dd className="tabular-nums">{report.unlinkedRoles}</dd></div>
        </dl>
        <p className="text-xs text-muted-foreground">
          The total is the sum of the discipline gaps. People are counted once, so that total can be lower than the sum of the lines.
          {report.notCounted > 0 && ` ${plural(report.notCounted, "skill has", "skills have")} no target level and ${report.notCounted === 1 ? "does" : "do"} not count.`}
        </p>
      </section>
      <section className="space-y-2">
        <h3 className="text-sm font-medium">By stage</h3>
        <DataList id="people-gaps-stage" rows={report.byStage} columns={lineColumns("Stage")} text={(l) => l.name} empty={empty} />
      </section>
      <section className="space-y-2">
        <h3 className="text-sm font-medium">Discipline by stage</h3>
        <DataList id="people-gaps-matrix" rows={report.byDiscipline} columns={matrix} text={(l) => l.name} empty={empty} />
      </section>
    </div>
  );
}
