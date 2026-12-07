/**
 * FR-X1.06. The annual report. It has no inputs: `buildAuditReport` reads records
 * and logs, and this only lays them out, so nothing on it can be typed in. Printing
 * follows the board pack: an inline print stylesheet and `window.print()`.
 */

import { useMemo, type ReactNode } from "react";
import { Printer } from "lucide-react";

import { CardHeading } from "@/components/platform/CardHeading";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { buildAuditReport, fmtPct1 } from "@/data/enterprise/privacy";
import { fmtDate, fmtStamp, plural } from "@/lib/format";
import type { PrivacyEnv } from "./usePrivacyEnv";

const PRINT_STYLES = `
@media print {
  aside, header, main ~ * { display: none !important; }
  .h-screen { height: auto !important; }
  .overflow-hidden, .overflow-y-auto { overflow: visible !important; height: auto !important; }
  html, body { background: white !important; }
  #privacy-audit-report { background: white !important; color: rgb(17 17 17) !important; }
  #privacy-audit-report .text-muted-foreground { color: rgb(85 85 85) !important; }
  #privacy-audit-report .bg-card, #privacy-audit-report .bg-background { background: white !important; }
  #privacy-audit-report section { break-inside: avoid; page-break-inside: avoid; }
  #privacy-audit-report tr { break-inside: avoid; page-break-inside: avoid; }
  .privacy-no-print { display: none !important; }
}
`;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <Card>
        <CardHeading title={title} className="pb-2" />
        <CardContent className="space-y-2 text-sm">{children}</CardContent>
      </Card>
    </section>
  );
}

function Grid({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>{head.map((label) => <TableHead key={label}>{label}</TableHead>)}</TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((cells, r) => (
          <TableRow key={r}>{cells.map((cell, c) => <TableCell key={c} className="align-top">{cell}</TableCell>)}</TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function AuditTab({ env }: { env: PrivacyEnv }) {
  const { input, requests, preferenceChanges, enforcement, retentionRecords, retentionRuns, seed, brandIds, marketIds, names, clock } = env;
  const report = useMemo(
    () =>
      buildAuditReport({
        ...input,
        requests: requests.records,
        preferenceChanges: preferenceChanges.records,
        enforcement,
        retentionRecords: retentionRecords.records,
        retentionRuns: retentionRuns.records,
        policies: seed.policies,
        brandIds,
        marketIds,
        brandName: names.brandName,
        marketName: names.marketName,
        clock,
      }),
    [input, requests.records, preferenceChanges.records, enforcement, retentionRecords.records, retentionRuns.records, seed.policies, brandIds, marketIds, names, clock],
  );

  return (
    <div className="space-y-4" id="privacy-audit-report">
      <style>{PRINT_STYLES}</style>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-medium">Annual privacy audit report</h2>
          <p className="text-sm text-muted-foreground">
            {fmtDate(report.periodStart)} to {fmtDate(report.periodEnd)} · {env.scopeLabel}
          </p>
          <p className="text-xs text-muted-foreground">
            Generated {fmtStamp(report.generatedAt)} UTC from logs and records. Nothing in this report is typed in.
          </p>
        </div>
        <Button className="privacy-no-print" size="sm" variant="outline" onClick={() => window.print()}>
          <Printer className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Print or save as PDF
        </Button>
      </div>

      <Section title="1. Consent coverage">
        <p data-testid="report-coverage">
          {fmtPct1(report.coverageTotals.pct)} of person and channel pairs are covered ({report.coverageTotals.covered} of {report.coverageTotals.pairs}).{" "}
          {plural(report.validRecords, "valid record")}, {report.notValidRecords} not valid and excluded, {report.withdrawnRecords} withdrawn, {plural(report.preferenceChangesApplied, "preference change")} applied in the period.
        </p>
        <Grid
          head={["Brand", "Market", "People", "Email", "SMS", "Ads"]}
          rows={report.coverage.map((row) => [
            names.brandName(row.brandId),
            names.marketName(row.market),
            row.population,
            ...row.channels.map((c) => fmtPct1(c.pct)),
          ])}
        />
      </Section>

      <Section title="2. Requests handled">
        <p data-testid="report-requests">
          {plural(report.requestsReceived, "request")} in the period: {report.requestsClosedOnTime} closed on time, {report.requestsClosedLate} closed late, {report.requestsOverdue} overdue.
        </p>
        <Grid
          head={["Type", "Received", "Completed", "Refused", "Open"]}
          rows={report.requestLines.map((line) => [line.type, line.received, line.completed, line.refused, line.open])}
        />
      </Section>

      <Section title="3. Enforcement">
        <Grid
          head={["Gate", "Runs", "Checked", "Removed"]}
          rows={report.gates.map((gate) => [gate.label, gate.runs, gate.checked, gate.removed])}
        />
      </Section>

      <Section title="4. Retention">
        <p data-testid="report-retention">
          {plural(report.retentionRuns, "run")} in the period removed {plural(report.retentionRemoved, "record")}.
        </p>
      </Section>

      <Section title="5. Exceptions">
        {report.exceptions.length === 0 ? (
          <p className="text-muted-foreground">No exceptions in the period.</p>
        ) : (
          <div data-testid="report-exceptions">
            <Grid
              head={["Exception", "Record", "Detail", "Source"]}
              rows={report.exceptions.map((e) => [e.kind, e.recordId, e.detail, e.source])}
            />
          </div>
        )}
      </Section>

      <Section title="6. Sources">
        <Grid
          head={["Source", "Collection", "Rows read"]}
          rows={report.sources.map((s) => [s.label, s.collection, s.rows])}
        />
      </Section>
    </div>
  );
}
