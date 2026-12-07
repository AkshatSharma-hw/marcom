/**
 * One model run in full, opened from the run history.
 *
 * A run is a record: its fit, its channels and its sign-offs stay as they were
 * when it ran, so this reads the run and nothing newer. The route at the top is
 * drawn from the run's own approval and validation fields and from the figures
 * published off it, never from a guess at where it ought to be.
 */

import type { ReactNode } from "react";

import { CountChip } from "@/components/platform/CountChip";
import { WorkflowPreview } from "@/components/platform/WorkflowPreview";
import { ConfidenceChip } from "@/components/scorecard/GovernedKpiTile";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { MmmRun } from "@/data/enterprise/attribution";
import { fmtStamp, plural } from "@/lib/format";
import { pct } from "./format";
import { publishedFrom, runWorkflowSteps } from "./runWorkflow";
import { Money, RunStatusBadge, SignalBadge } from "./shared";
import type { AttributionEnv } from "./useAttributionEnv";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm tabular-nums">{children}</dd>
    </div>
  );
}

export function RunDetailSheet({ env, run, onClose }: { env: AttributionEnv; run: MmmRun; onClose: () => void }) {
  const set = env.inputSets.records.find((s) => s.id === run.inputSetId);
  const published = publishedFrom(run, env);
  const channels = [...run.channels].sort((a, b) => b.contribution - a.contribution);
  const { fit } = run;

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl" data-testid="run-detail">
        <SheetHeader>
          <SheetTitle>Model run of {fmtStamp(run.ranAt)}</SheetTitle>
          <SheetDescription>
            <span className="font-mono text-xs">{run.id}</span> · {set?.name ?? run.inputSetId} · {env.brandName(run.brandId)}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-5">
          <div className="space-y-3">
            <RunStatusBadge run={run} />
            <WorkflowPreview label="Model run sign-off" steps={runWorkflowSteps(run, env)} />
          </div>

          <dl className="grid gap-3 sm:grid-cols-3">
            <Fact label="Scope">
              {run.productId ? `Product: ${env.productName(run.productId)}` : `Brand: ${env.brandName(run.brandId)}`}
            </Fact>
            <Fact label="Run by">{env.personName(run.ranBy)}</Fact>
            <Fact label="Carry-over">{run.adstockDecay.toFixed(2)}</Fact>
            <Fact label="R-squared">{fit.rSquared.toFixed(3)}</Fact>
            <Fact label="Adjusted R-squared">{fit.adjustedRSquared.toFixed(3)}</Fact>
            <Fact label="MAPE">{pct(fit.mapePct)}</Fact>
            <Fact label="RMSE">{env.money(fit.rmse, run.currency)}</Fact>
            <Fact label="Durbin-Watson">{fit.durbinWatson.toFixed(2)}</Fact>
            <Fact label="Weeks and terms">{fit.observations} and {fit.parameters}</Fact>
            <Fact label="Sales in the window">{env.money(run.totalSales, run.currency)}</Fact>
            <Fact label="Baseline sales">{env.money(run.baseSales, run.currency)}</Fact>
          </dl>

          <section className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-medium">Channels in the model</h3>
              <CountChip>{plural(channels.length, "channel")}</CountChip>
            </div>
            {channels.length === 0 ? (
              <p className="rounded-lg border border-dashed px-4 py-6 text-center text-xs text-muted-foreground">
                This run used no channels.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Channel</TableHead>
                      <TableHead className="text-right">Spend</TableHead>
                      <TableHead className="text-right">Sales explained</TableHead>
                      <TableHead className="text-right">Share of sales</TableHead>
                      <TableHead>Reading</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {channels.map((channel) => (
                      <TableRow key={channel.channelId}>
                        <TableCell className="text-sm font-medium">{env.channelName(channel.channelId)}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          <Money value={channel.spend} currency={run.currency} hidden={env.spendHidden} />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          <Money value={channel.contribution} currency={run.currency} />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{pct(channel.sharePct)}</TableCell>
                        <TableCell><SignalBadge signal={channel.signal} /></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            {run.dropped.length > 0 && (
              <ul className="list-disc pl-4 text-xs text-muted-foreground">
                {run.dropped.map((d) => <li key={d.channelId}>{env.channelName(d.channelId)} left out: {d.reason}</li>)}
              </ul>
            )}
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-medium">Figures published from this run</h3>
              <CountChip>{plural(published.length, "figure")}</CountChip>
            </div>
            {published.length === 0 ? (
              <p className="rounded-lg border border-dashed px-4 py-6 text-center text-xs text-muted-foreground">
                Nothing from this run is on the scorecard yet.
              </p>
            ) : (
              <ul className="divide-y rounded-md border">
                {published.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="font-medium">{p.title}</span>
                      <span className="block text-xs text-muted-foreground">
                        {fmtStamp(p.publishedAt)} by {env.personName(p.publishedBy)}
                      </span>
                    </span>
                    <span className="flex items-center gap-2 tabular-nums">
                      <Money value={p.value} currency={p.currency} />
                      <ConfidenceChip label={p.label} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
