/**
 * The M3.2 link (FR-3.2.05). Shows `stp.conceptTests`, the stand-ins M3.2 created, and
 * runs one here. The result returns through M3.2's own functions, so the record and
 * its positioning update at once on the Segmentation page too.
 */

import { useState } from "react";
import { Link } from "react-router-dom";
import { Target } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DataList, type Column } from "@/components/programs/DataList";
import { SimulatedBadge, TestBadge } from "@/components/stp/shared";
import { Button } from "@/components/ui/button";
import { fmtRate, runFor } from "@/data/enterprise/creative";
import { CONCEPT_TEST_PASS_PCT, testStateOf, type ConceptTest, type ConceptTestOutcome } from "@/data/enterprise/stp";
import { fmtDateShort } from "@/lib/format";
import { canReachPath } from "@/lib/rbac";
import { SimulateControl } from "./shared";
import { TestSetupDialog } from "./TestSetupDialog";
import type { CreativeEnv } from "./useCreativeEnv";

export function PositioningTab({ env, onTests }: { env: CreativeEnv; onTests: () => void }) {
  const [running, setRunning] = useState<ConceptTest | null>(null);

  const statusOf = (r: ConceptTest) => env.positioningOf(r.positioningId)?.status ?? "Unknown";

  const returnResult = (record: ConceptTest, outcome: ConceptTestOutcome) => {
    const run = runFor(record, env.tests.records);
    const result = run && env.returnStatement(run, record, outcome);
    if (result) toast.success(`Simulated result returned to ${record.positioningId}, now ${result.status.toLowerCase()}.`);
  };

  const columns: Column<ConceptTest>[] = [
    { key: "id", label: "Record", sort: (r) => r.id, csv: (r) => r.id, cell: (r) => <span className="font-mono text-xs">{r.id}</span> },
    {
      key: "positioning",
      label: "Positioning",
      sort: (r) => r.positioningId,
      csv: (r) => r.positioningId,
      cell: (r) => (canReachPath(env.role, "/stp")
        ? <Link className="text-info underline-offset-2 hover:underline" to={`/stp?tab=positioning&positioning=${r.positioningId}`}>{r.positioningId}</Link>
        : r.positioningId),
    },
    { key: "brand", label: "Brand", sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId), cell: (r) => env.brandName(r.brandId) },
    { key: "statement", label: "Statement", csv: (r) => r.statement, cell: (r) => <span className="text-xs">{r.statement}</span> },
    { key: "source", label: "Source", csv: () => "Simulated", cell: () => <SimulatedBadge /> },
    {
      key: "state",
      label: "Test",
      sort: (r) => r.outcome ?? r.status,
      csv: (r) => r.outcome ?? r.status,
      cell: (r) => <TestBadge state={r.outcome ?? "Awaiting result"} />,
    },
    {
      key: "result",
      label: "Top-two-box",
      right: true,
      sort: (r) => r.topBoxPct ?? -1,
      csv: (r) => r.topBoxPct?.toFixed(1) ?? "",
      cell: (r) => (r.topBoxPct === undefined ? "Pending" : `${fmtRate(r.topBoxPct)} of ${r.respondents}`),
    },
    {
      key: "status",
      label: "Positioning status",
      sort: statusOf,
      csv: statusOf,
      cell: (r) => <span data-testid="positioning-status"><StatusBadge status={statusOf(r)} /></span>,
    },
    { key: "sent", label: "Sent", sort: (r) => r.sentOn, csv: (r) => r.sentOn, cell: (r) => fmtDateShort(r.sentOn) },
    {
      key: "action",
      label: "Action",
      cell: (r) => {
        if (r.outcome) return r.returnedOn ? `Returned ${fmtDateShort(r.returnedOn)}` : "";
        const run = runFor(r, env.tests.records);
        if (run) {
          return <SimulateControl env={env} test={run} record={r} onSimulated={() => undefined} onReturned={(outcome) => returnResult(r, outcome)} />;
        }
        return env.canTest(r.brandId)
          ? <Button size="sm" variant="outline" className="h-7" aria-label={`Run ${r.id} here`} onClick={() => setRunning(r)}>Run here</Button>
          : <span className="text-xs text-muted-foreground">Waiting on the insights analyst</span>;
      },
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <ExternalDataLabel feed="m6.1-positioning-results" />
        <p className="text-xs text-muted-foreground">
          These records come from positioning statements sent to test in M3.2. Run one here and its result returns to the positioning: a share of {CONCEPT_TEST_PASS_PCT.toFixed(1)}% or more on the winner measure passes. Results are simulated because no panel exists.
        </p>
      </div>
      <DataList
        id="creative-positioning"
        rows={env.scopedRecords}
        columns={columns}
        text={(r) => `${r.id} ${r.positioningId} ${r.statement}`}
        statusOf={(r) => testStateOf(r.positioningId, [r])}
        statusLabel="tests"
        defaultHidden={["sent"]}
        empty={<EmptyState icon={Target} title="No positioning tests in this scope" hint="A positioning sent to a concept test from M3.2 appears here." action={{ label: "Open tests", onClick: onTests }} />}
      />
      {running && (
        <TestSetupDialog
          env={env}
          record={running}
          onClose={() => setRunning(null)}
          onLaunched={() => setRunning(null)}
        />
      )}
    </div>
  );
}
