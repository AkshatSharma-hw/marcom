/**
 * FR-6.1.04. Each concept on each measure with its confidence interval. The winner
 * label comes only from `winnerOf`, so a difference that is not significant gets none.
 */

import { BarChart3 } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { DesignThumb } from "@/components/platform/DesignPreview";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { SimulatedBadge } from "@/components/stp/shared";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  MEASURES, MEASURE_LABELS, fmtRate, measureLead, rateOf, resultVerdict, winnerOf, type CreativeTest,
} from "@/data/enterprise/creative";
import { ExportButton } from "@/components/marcomm/ExportButton";
import { fmtDateShort } from "@/lib/format";
import { conceptFormat } from "./previewRules";
import type { CreativeEnv } from "./useCreativeEnv";

interface TabProps {
  env: CreativeEnv;
  test: CreativeTest | undefined;
  onPick: (id: string) => void;
  onTests: () => void;
}

export function ResultsTab({ env, test, onPick, onTests }: TabProps) {
  const finished = env.scopedTests.filter((t) => t.status === "Results in");
  if (finished.length === 0) {
    return <EmptyState icon={BarChart3} title="No results in this scope" hint="Results appear here once a test returns them." action={{ label: "Open tests", onClick: onTests }} />;
  }
  const shown = test?.status === "Results in" ? test : finished[0];
  const winner = winnerOf(shown);
  const measures = MEASURES.filter((m) => shown.measures.includes(m));
  const leads = new Map(measures.map((m) => [m, measureLead(shown.cells, m)]));

  const csvRows = () =>
    shown.cells.map((cell) => ({
      Concept: cell.headline,
      Respondents: cell.respondents,
      Winner: winner === cell.conceptId ? "Yes" : "No",
      Source: "Simulated",
      ...Object.fromEntries(measures.flatMap((m) => {
        const rate = rateOf(cell, m);
        return [[MEASURE_LABELS[m], fmtRate(rate.ratePct)], [`${MEASURE_LABELS[m]} interval`, `${fmtRate(rate.lowPct)} to ${fmtRate(rate.highPct)}`]];
      })),
    }));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Select value={shown.id} onValueChange={onPick}>
          <SelectTrigger className="h-9 w-full max-w-md" aria-label="Choose a test"><SelectValue /></SelectTrigger>
          <SelectContent>
            {finished.map((t) => <SelectItem key={t.id} value={t.id}>{t.id}: {t.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <ExportButton filename={`${shown.id}-results.csv`} rows={csvRows} />
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-md border p-3 text-sm" data-testid="result-verdict">
        <ExternalDataLabel feed="m6.1-test-results" />
        <SimulatedBadge />
        <span>{resultVerdict(shown)}</span>
      </div>

      <div className="overflow-x-auto rounded-md border">
        <Table data-testid="results-table">
          <TableHeader>
            <TableRow>
              <TableHead>Concept</TableHead>
              <TableHead className="text-right">Respondents</TableHead>
              {measures.map((m) => (
                <TableHead key={m} className="text-right">{MEASURE_LABELS[m]}{m === shown.decisionMeasure ? " (decides the winner)" : ""}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.cells.map((cell) => (
              <TableRow key={cell.conceptId} data-testid="result-row" data-concept-id={cell.conceptId}>
                <TableCell className="align-top text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    {/* Same artwork as the concept board, so a result reads back to its card. */}
                    <DesignThumb
                      format={conceptFormat(env.concepts.records.find((c) => c.id === cell.conceptId)?.fileName ?? "")}
                      seed={cell.conceptId}
                      className="aspect-auto h-8 w-12 shrink-0"
                    />
                    <span>{cell.headline}</span>
                    {winner === cell.conceptId && <Badge data-testid="winner-label">Winner</Badge>}
                  </div>
                </TableCell>
                <TableCell className="text-right align-top tabular-nums">{cell.respondents}</TableCell>
                {measures.map((m) => {
                  const rate = rateOf(cell, m);
                  const lead = leads.get(m);
                  return (
                    <TableCell key={m} className="text-right align-top tabular-nums">
                      <div>{fmtRate(rate.ratePct)}</div>
                      <div className="text-xs text-muted-foreground">{fmtRate(rate.lowPct)} to {fmtRate(rate.highPct)}</div>
                      {lead?.significant && lead.leaderId === cell.conceptId && m !== shown.decisionMeasure && (
                        <div className="text-xs text-muted-foreground">Significantly ahead</div>
                      )}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">
        Ranges are 95 percent confidence intervals. The leader is compared with every other concept using a two-proportion test, with the threshold divided by the number of comparisons.
        {shown.resultsOn ? ` Returned ${fmtDateShort(shown.resultsOn)}.` : ""}
        {env.seesTestDetail && ` Target: ${shown.personaId ? `${env.personaName(shown.personaId)} in ` : ""}${env.segmentName(shown.targetSegmentId)}.`}
      </p>
    </div>
  );
}
