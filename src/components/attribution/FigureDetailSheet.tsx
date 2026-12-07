/**
 * One figure heading for the scorecard, opened from the publish grid.
 *
 * The grid row has room for the figure and its gate. This adds what a person
 * signing it off wants beside them: what the number rests on, the model run
 * behind it and where that run stands, and every time this figure has already
 * been published. Published rows are records and show what was published.
 */

import type { ReactNode } from "react";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { WorkflowPreview } from "@/components/platform/WorkflowPreview";
import { ConfidenceChip } from "@/components/scorecard/GovernedKpiTile";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  figureBlockers, figureConfidence, type FigureAdjustment, type PublishableFigure,
} from "@/data/enterprise/attribution";
import { unitWord } from "@/data/enterprise/vocabulary";
import { fmtDate, fmtStamp, plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { runWorkflowSteps } from "./runWorkflow";
import { Money } from "./shared";
import type { AttributionEnv } from "./useAttributionEnv";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

export function FigureDetailSheet(props: {
  env: AttributionEnv;
  figure: PublishableFigure;
  /** The analyst's own record, when the figure is a manual one. */
  adjustment?: FigureAdjustment;
  onClose: () => void;
}) {
  const { env, figure, adjustment, onClose } = props;
  const label = figureConfidence(figure, env.tests);
  /* The role line is about the reader, not the figure, so it stays out of the gate. */
  const blockers = figureBlockers(figure, env.publishContext).filter((b) => b.field !== "role");
  const onScorecard = blockers.some((b) => b.field === "published");
  const open = blockers.filter((b) => b.field !== "published");
  const kpi = env.dictionary.find((k) => k.kpiId === figure.kpiId && k.status === "Current");
  const run = figure.runId ? env.runs.records.find((r) => r.id === figure.runId) : undefined;
  const history = env.publications.records
    .filter((p) => p.figureId === figure.id)
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt, DEFAULT_LOCALE));

  return (
    <Sheet open onOpenChange={(next) => !next && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl" data-testid="figure-detail">
        <SheetHeader>
          <SheetTitle>{figure.title}</SheetTitle>
          <SheetDescription>
            <span className="font-mono text-xs">{figure.id}</span> · {figure.kind} · {env.brandName(figure.brandId)}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            {onScorecard ? (
              <StatusBadge status="Published">On the scorecard</StatusBadge>
            ) : open.length === 0 ? (
              <StatusBadge status="Completed">Ready</StatusBadge>
            ) : (
              <StatusBadge status="Blocked">Held at the gate</StatusBadge>
            )}
            <ConfidenceChip label={label} />
          </div>

          <dl className="grid gap-3 sm:grid-cols-2">
            <Fact label="Value">
              {figure.value === null ? "None" : <Money value={figure.value} currency={figure.currency} />}
            </Fact>
            <Fact label="Unit">{figure.unit ? `Per ${unitWord(figure.unit)}` : "None"}</Fact>
            <Fact label="Period">{figure.periodLabel}</Fact>
            <Fact label="Source">{figure.kind}</Fact>
            <Fact label="Scorecard KPI">
              {kpi ? (
                <>
                  {kpi.name} <span className="font-mono text-xs text-muted-foreground">{kpi.kpiId}</span>
                </>
              ) : (
                "None"
              )}
            </Fact>
            <Fact label="Brand">{env.brandName(figure.brandId)}</Fact>
            {adjustment && (
              <Fact label="Entered">
                {env.personName(adjustment.enteredBy)}, {fmtDate(adjustment.enteredOn)}
              </Fact>
            )}
          </dl>

          {figure.kind === "Adjustment" && (
            <section className="space-y-1">
              <h3 className="text-sm font-medium">What it rests on</h3>
              <p className="text-sm text-muted-foreground">
                {figure.rationale.trim() || "Nothing recorded yet. A manual figure needs this before it can be published."}
              </p>
            </section>
          )}

          {open.length > 0 && (
            <section className="space-y-1" aria-label="What holds this figure back">
              <h3 className="text-sm font-medium">Held at the gate by</h3>
              <ul className="list-disc space-y-0.5 pl-4 text-xs text-destructive">
                {open.map((b) => <li key={`${b.field}-${b.message}`}>{b.message}</li>)}
              </ul>
            </section>
          )}

          {run && (
            <section className="space-y-2">
              <h3 className="text-sm font-medium">Model run behind it</h3>
              <p className="text-xs text-muted-foreground">
                <span className="font-mono">{run.id}</span> · run {fmtStamp(run.ranAt)} · R-squared {run.fit.rSquared.toFixed(3)} over {plural(run.fit.observations, "week")}
              </p>
              <WorkflowPreview label="Model run sign-off" steps={runWorkflowSteps(run, env)} />
            </section>
          )}

          <section className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-medium">Publication history</h3>
              <CountChip>{plural(history.length, "publication")}</CountChip>
            </div>
            {history.length === 0 ? (
              <p className="rounded-lg border border-dashed px-4 py-6 text-center text-xs text-muted-foreground">
                This figure has not been published.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Published</TableHead>
                      <TableHead className="text-right">Value</TableHead>
                      <TableHead>Label</TableHead>
                      <TableHead>By</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {history.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell className="text-sm">{fmtStamp(p.publishedAt)}</TableCell>
                        <TableCell className="text-right tabular-nums"><Money value={p.value} currency={p.currency} /></TableCell>
                        <TableCell><ConfidenceChip label={p.label} /></TableCell>
                        <TableCell className="text-sm">{env.personName(p.publishedBy)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
