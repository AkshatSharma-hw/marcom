/** FR-6.1.03. Launched tests and the labelled control that returns their results. */

import { HELD_CURRENCY } from "@/lib/money";
import { MASKED_FIELD } from "@/lib/restricted";
import { useState } from "react";
import { FlaskConical, Plus } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { minimumSample, resultVerdict, sampleShortfall, sampleWarning, winnerOf, type CreativeTest } from "@/data/enterprise/creative";
import type { ConceptTestOutcome } from "@/data/enterprise/stp";
import { fmtCurrency, fmtDateShort } from "@/lib/format";
import { TestWindows } from "./previews";
import { Masked, SimulateControl, TestStatusBadge } from "./shared";
import { TestSetupDialog } from "./TestSetupDialog";
import type { CreativeEnv } from "./useCreativeEnv";

interface TabProps {
  env: CreativeEnv;
  startBriefId: string;
  onResults: (id: string) => void;
}

export function TestsTab({ env, startBriefId, onResults }: TabProps) {
  const [setting, setSetting] = useState(false);
  const testable = env.scopedBriefs.filter((b) => b.stage === "Concept" && env.canTest(b.brandId));

  const targetOf = (t: CreativeTest) =>
    t.personaId ? `${env.personaName(t.personaId)} in ${env.segmentName(t.targetSegmentId)}` : env.segmentName(t.targetSegmentId);

  const simulate = (test: CreativeTest, shape: "clear" | "close") => {
    env.simulate(test, shape);
    toast.success(`Simulated results returned for ${test.id}.`);
    onResults(test.id);
  };

  const returnStatement = (test: CreativeTest, outcome: ConceptTestOutcome) => {
    const record = env.scopedRecords.find((r) => r.id === test.conceptTestId);
    if (!record) return;
    const result = env.returnStatement(test, record, outcome);
    if (result) toast.success(`Simulated result returned to ${record.positioningId}, now ${result.status.toLowerCase()}.`);
  };

  const columns: Column<CreativeTest>[] = [
    { key: "id", label: "Test", sort: (t) => t.id, csv: (t) => t.id, cell: (t) => <span className="font-mono text-xs">{t.id}</span> },
    { key: "name", label: "Name", sort: (t) => t.name, csv: (t) => t.name, cell: (t) => t.name },
    { key: "type", label: "Type", sort: (t) => t.type, csv: (t) => t.type, cell: (t) => t.type },
    {
      key: "target",
      label: "Target",
      sort: (t) => (env.seesTestDetail ? targetOf(t) : ""),
      csv: (t) => (env.seesTestDetail ? targetOf(t) : MASKED_FIELD),
      cell: (t) => (env.seesTestDetail ? targetOf(t) : <Masked />),
    },
    {
      key: "sample",
      label: "Sample per concept",
      right: true,
      sort: (t) => t.sampleSize,
      csv: (t) => t.sampleSize,
      cell: (t) => {
        const warning = sampleWarning(t.sampleSize, t.measures);
        return (
          <span title={warning ?? undefined} className={warning ? "text-warning" : undefined}>
            {t.sampleSize}{warning ? ` (below ${minimumSample(t.measures)})` : ""}
            {/* CRE-008: the shortfall said in words, so readers can judge the test's strength. */}
            {warning && <span className="block max-w-[16rem] text-xs" data-testid="sample-shortfall">{sampleShortfall(t.sampleSize, t.measures)}</span>}
          </span>
        );
      },
    },
    {
      key: "cost",
      label: "Estimated cost",
      right: true,
      money: HELD_CURRENCY,
      sort: (t) => (env.seesTestCost ? t.estimatedCost : 0),
      csv: (t) => (env.seesTestCost ? t.estimatedCost : MASKED_FIELD),
      cell: (t) => (env.seesTestCost ? fmtCurrency(t.estimatedCost) : <Masked />),
    },
    { key: "launched", label: "Launched", sort: (t) => t.launchedOn, csv: (t) => t.launchedOn, cell: (t) => fmtDateShort(t.launchedOn) },
    { key: "source", label: "Source", csv: () => "Simulated", cell: () => "Simulated" },
    { key: "status", label: "Status", sort: (t) => t.status, csv: (t) => t.status, cell: (t) => <TestStatusBadge status={t.status} /> },
    {
      key: "outcome",
      label: "Outcome",
      csv: (t) => (t.cells.length > 0 ? resultVerdict(t) : ""),
      cell: (t) =>
        t.status === "Results in" ? (
          <Button size="sm" variant="ghost" className="h-7" aria-label={`Open results for ${t.id}`} onClick={() => onResults(t.id)}>
            {winnerOf(t) ? "Winner named" : "No winner"}
          </Button>
        ) : (
          <SimulateControl
            env={env}
            test={t}
            record={env.scopedRecords.find((r) => r.id === t.conceptTestId)}
            onSimulated={(shape) => simulate(t, shape)}
            onReturned={(outcome) => returnStatement(t, outcome)}
          />
        ),
    },
  ];

  const canSetUp = testable.length > 0;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <ExternalDataLabel feed="m6.1-test-status" />
        <p className="text-xs text-muted-foreground">
          No panel is connected, so nobody is contacted. A launched test waits for the simulate control, and every result here is labelled simulated.
        </p>
      </div>
      <DataList
        id="creative-tests"
        rows={env.scopedTests}
        columns={columns}
        text={(t) => `${t.id} ${t.name} ${t.type}`}
        statusOf={(t) => t.status}
        defaultHidden={["launched"]}
        actions={canSetUp && <Button size="sm" onClick={() => setSetting(true)}><Plus className="mr-1 h-3 w-3" aria-hidden="true" /> Set up a test</Button>}
        empty={
          <EmptyState
            icon={FlaskConical}
            title="No tests in this scope"
            hint="A test compares a brief's concepts with a target segment before anything is decided."
            action={canSetUp ? { label: "Set up a test", onClick: () => setSetting(true) } : undefined}
          />
        }
      />
      <TestWindows tests={env.scopedTests} onResults={onResults} />
      {setting && (
        <TestSetupDialog
          env={env}
          briefs={testable}
          startBriefId={testable.some((b) => b.id === startBriefId) ? startBriefId : undefined}
          onClose={() => setSetting(false)}
          onLaunched={() => setSetting(false)}
        />
      )}
    </div>
  );
}
