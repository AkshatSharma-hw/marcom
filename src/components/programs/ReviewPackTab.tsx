/** FR-9.2.02. A pack built from the live records, with a source date on every figure. */

import type { ReactNode } from "react";
import { FileText, Printer } from "lucide-react";
import {
  CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CardHeading } from "@/components/platform/CardHeading";
import { ChartCard } from "@/components/platform/ChartCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  buildReviewPack, fmtKpiValue, followUpState, measureQualifier, undatedFigures,
  type PackCriterionRow, type PackFigure, type ReviewPack,
} from "@/data/enterprise/programs";
import { CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { fmtDateShort, plural } from "@/lib/format";
import { DecisionBadge, FollowUpBadge, PickList, ProgramStatusBadge, SimulatedChip } from "./shared";
import type { ProgramsEnv } from "./useProgramsEnv";

const PRINT_STYLES = `
@media print {
  aside, header, main ~ * { display: none !important; }
  .h-screen { height: auto !important; }
  .overflow-hidden, .overflow-y-auto { overflow: visible !important; height: auto !important; }
  html, body { background: white !important; }
  #review-pack { background: white !important; color: rgb(17 17 17) !important; }
  #review-pack .text-muted-foreground { color: rgb(85 85 85) !important; }
  #review-pack .bg-card, #review-pack .bg-background { background: white !important; }
  #review-pack section, #review-pack tr { break-inside: avoid; page-break-inside: avoid; }
  .programs-no-print { display: none !important; }
}
`;

const CHART_TOOLTIP_STYLE = {
  backgroundColor: "hsl(var(--popover))",
  border: "1px solid hsl(var(--border))",
  borderRadius: "0.5rem",
  fontSize: "12px",
  color: "hsl(var(--popover-foreground))",
} as const;

const AXIS_TICK = { fill: CHART_MUTED, fontSize: 11 } as const;

function PackSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <Card>
        <CardHeading title={title} className="pb-2" />
        <CardContent>{children}</CardContent>
      </Card>
    </section>
  );
}

function DateCell({ date }: { date: string }) {
  if (date) return <span className="whitespace-nowrap">{fmtDateShort(date)}</span>;
  return <StatusBadge status="Blocked">Missing</StatusBadge>;
}

function FigureTable({ figures, testId }: { figures: PackFigure[]; testId: string }) {
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table data-testid={testId}>
        <TableHeader>
          <TableRow>
            <TableHead>Figure</TableHead>
            <TableHead className="text-right">Value</TableHead>
            <TableHead>Source</TableHead>
            <TableHead>Source date</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {figures.map((f) => (
            <TableRow key={f.id} data-testid={`${testId}-row`}>
              <TableCell>{f.label}</TableCell>
              <TableCell className="text-right tabular-nums">{f.value}</TableCell>
              <TableCell className="text-muted-foreground">{f.source}</TableCell>
              <TableCell><DateCell date={f.sourceDate} /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function TrendChart({ row, target }: { row: PackCriterionRow; target: number }) {
  const heading = row.personaName ? `${row.kpiName}, ${row.personaName}` : row.kpiName;
  const values = [...row.points.map((p) => p.value), target];
  const spread = Math.max(...values) - Math.min(...values) || Math.abs(target) || 1;
  const first = row.points[0]?.date;
  const last = row.points[row.points.length - 1]?.date;
  return (
    <ChartCard
      className="shadow-none"
      title={heading}
      basis={
        <>
          {row.trend}, target {row.target}
          {first && last ? ` · ${plural(row.points.length, "reading")}, ${fmtDateShort(first)} to ${fmtDateShort(last)}` : ""}
        </>
      }
      legend={
        row.points.length < 2
          ? undefined
          : [
              { label: "Reading at each source date", colour: CHART_PRIMARY },
              { label: "Target, dashed", colour: CHART_MUTED },
            ]
      }
    >
      {row.points.length < 2 ? (
        <p className="text-xs text-muted-foreground">Not enough readings to show a trend yet.</p>
      ) : (
        <div className="h-36">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={row.points} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey="date" tickFormatter={fmtDateShort} tick={AXIS_TICK} tickLine={false} axisLine={false} minTickGap={24} />
              <YAxis hide domain={[Math.min(...values) - spread * 0.2, Math.max(...values) + spread * 0.2]} />
              <Tooltip
                contentStyle={CHART_TOOLTIP_STYLE}
                labelFormatter={(date) => fmtDateShort(String(date))}
                formatter={(value) => [fmtKpiValue(Number(value), row.kpi), row.kpiName]}
              />
              <ReferenceLine y={target} stroke={CHART_MUTED} strokeDasharray="4 4" />
              <Line type="monotone" dataKey="value" stroke={CHART_PRIMARY} strokeWidth={2} dot={{ r: 4 }} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartCard>
  );
}

function MetBadge({ met }: { met: boolean | null }) {
  if (met === null) return <StatusBadge status="No data yet">No result yet</StatusBadge>;
  return met ? <StatusBadge status="On track">Met</StatusBadge> : <StatusBadge status="Off track">Missed</StatusBadge>;
}

function PackBody({ env, pack }: { env: ProgramsEnv; pack: ReviewPack }) {
  const program = env.programs.records.find((p) => p.id === pack.programId);
  if (!program) return null;
  const { latest } = pack;
  const met = pack.rows.filter((r) => r.met === true).length;
  const gaps = undatedFigures(pack);
  const hasSimulated = pack.rows.some((r) => r.points.some((p) => p.simulated));

  return (
    <div className="space-y-4">
      <PackSection title="Summary">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <span className="font-medium">{program.name}</span>
          <ProgramStatusBadge status={program.status} />
          <span>Owner: {env.personName(program.ownerStakeholderId)}</span>
          <span>Review: {program.reviewDate ? fmtDateShort(program.reviewDate) : "Not set"}</span>
          <span>{met} of {plural(pack.rows.length, "criterion", "criteria")} met</span>
          <span className="text-muted-foreground">Generated {fmtDateShort(pack.generatedOn)} from the live records</span>
        </div>
        {gaps.length > 0 && (
          <p role="alert" className="mt-2 text-xs text-destructive">
            {plural(gaps.length, "figure")} in this pack has no source date. Fix the criterion before the review.
          </p>
        )}
      </PackSection>

      <PackSection title="Criteria and actual results">
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Measure</TableHead>
                <TableHead className="text-right">Target</TableHead>
                <TableHead className="text-right">Actual</TableHead>
                <TableHead className="text-right">Of target</TableHead>
                <TableHead>Result</TableHead>
                <TableHead>Confidence</TableHead>
                <TableHead>Trend</TableHead>
                <TableHead>Source date</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pack.rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    {row.kpiName}
                    {row.personaName && <div className="text-xs text-muted-foreground">{row.personaName}</div>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{row.target}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.actual ?? "None"}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.attainmentPct === null ? "None" : `${row.attainmentPct.toFixed(1)}%`}</TableCell>
                  <TableCell><MetBadge met={row.met} /></TableCell>
                  <TableCell><Badge variant="outline" className="font-normal">{row.confidence}</Badge></TableCell>
                  <TableCell className="whitespace-nowrap">{row.trend}</TableCell>
                  <TableCell>{row.actual === null ? "No result yet" : <DateCell date={row.sourceDate} />}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </PackSection>

      <PackSection title="Trend">
        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>The dashed line is the target.</span>
          {hasSimulated && <SimulatedChip>Earlier readings are estimates</SimulatedChip>}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {pack.rows.map((row) => (
            <TrendChart key={row.id} row={row} target={program.criteria.find((c) => c.id === row.id)?.target ?? 0} />
          ))}
        </div>
      </PackSection>

      {pack.tests.length > 0 && (
        <PackSection title="Tests">
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Test</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Result</TableHead>
                  <TableHead className="text-right">Lift</TableHead>
                  <TableHead>Source date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pack.tests.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell>{t.name}</TableCell>
                    <TableCell>{t.status}</TableCell>
                    <TableCell>{t.verdict}</TableCell>
                    <TableCell className="text-right tabular-nums">{t.lift ?? "None"}</TableCell>
                    <TableCell><DateCell date={t.sourceDate} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </PackSection>
      )}

      <PackSection title="Budget">
        <FigureTable figures={pack.budget} testId="pack-budget" />
      </PackSection>

      {latest && (
        <PackSection title="Standing decision">
          <div className="space-y-1 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <DecisionBadge decision={latest.decision} />
              <span>{fmtDateShort(latest.decidedOn)}, {env.personName(latest.ownerStakeholderId)}</span>
              <FollowUpBadge state={followUpState(latest)} />
            </div>
            <p>{latest.reason}</p>
            {latest.outcome && <p className="text-muted-foreground">Outcome: {latest.outcome}</p>}
          </div>
        </PackSection>
      )}

      <PackSection title="Source dates for every figure">
        <FigureTable figures={pack.figures} testId="pack-sources" />
      </PackSection>
    </div>
  );
}

export function ReviewPackTab(props: {
  env: ProgramsEnv;
  programId: string | null;
  onPick: (programId: string) => void;
  onOpenTab: (tab: string) => void;
}) {
  const { env, onPick, onOpenTab } = props;
  const options = env.scopedPrograms;
  const program = options.find((p) => p.id === props.programId) ?? options[0];

  if (!program) {
    return (
      <EmptyState
        icon={FileText}
        title="No programs in this scope"
        hint="A review pack is built from a program's criteria, results, confidence labels and trend."
        action={{ label: "Open the register", onClick: () => onOpenTab("register") }}
      />
    );
  }

  const pack = buildReviewPack({
    program,
    tests: env.tests.records,
    decisions: env.decisions.records,
    entries: env.pool.records,
    readings: env.readings.records,
    seed: env.seed,
    edb: env.edb,
    /* PROG-005: a measure is qualified by its audience and market, not a persona's name. */
    personaName: (id: string) => measureQualifier(id, program, env.db),
  });

  return (
    <div id="review-pack" className="space-y-4" data-testid="review-pack">
      <style>{PRINT_STYLES}</style>
      <div className="programs-no-print flex flex-wrap items-end justify-between gap-3">
        <div className="w-full max-w-md">
          <PickList label="Program" value={program.id} onChange={onPick} options={options.map((p) => ({ value: p.id, label: p.name }))} />
        </div>
        <Button onClick={() => window.print()} disabled={program.criteria.length === 0}>
          <Printer className="mr-2 h-4 w-4" aria-hidden="true" /> Print or save as PDF
        </Button>
      </div>
      {program.criteria.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="This program has no criteria yet"
          hint="A pack compares results with criteria, so add them in the register first."
          action={{ label: "Open the register", onClick: () => onOpenTab("register") }}
        />
      ) : (
        <PackBody env={env} pack={pack} />
      )}
    </div>
  );
}
