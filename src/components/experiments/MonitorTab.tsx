/** FR-8.2.03. Running tests, plus stopped tests whose estimate is still hidden. */

import { Activity, FlaskConical } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { monitorCsvRows, monitorTests } from "@/data/enterprise/experiments";
import { ExportButton } from "@/components/marcomm/ExportButton";
import { fmtDateShort, plural } from "@/lib/format";
import { MonitorPanel } from "./MonitorPanel";
import { SimulatedChip, TestStatusBadge } from "./parts";
import type { ExperimentsEnv } from "./useExperiments";

export function MonitorTab(props: { env: ExperimentsEnv; onOpen: (id: string) => void; onDesign: () => void }) {
  const { env, onOpen, onDesign } = props;
  const tests = monitorTests(env.scoped);

  if (tests.length === 0) {
    return (
      <EmptyState
        icon={Activity}
        title="No tests are running in this scope"
        hint={`The live monitor follows tests in progress, and none matches ${env.scopeLabel}.`}
        action={{ label: "Open test design", onClick: onDesign }}
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">{plural(tests.length, "test")} on the monitor</span>
        <ExternalDataLabel feed="m8.2-live-exposure" />
        <SimulatedChip>Simulated exposure feed</SimulatedChip>
        <ExportButton className="ml-auto" filename="experiments-monitor.csv" rows={() => monitorCsvRows(tests, env.kpiName)} />
      </div>
      {tests.map((test) => (
        <Card key={test.id} data-testid={`monitor-${test.id}`}>
          <CardHeading
            icon={<FlaskConical />}
            title={
              <button type="button" className="text-left hover:underline" onClick={() => onOpen(test.id)}>
                {test.name}
              </button>
            }
            beside={<TestStatusBadge status={test.status} />}
            description={
              <>
                {test.id} · {env.context.personName(test.ownerStakeholderId)} · {fmtDateShort(test.startDate)} to{" "}
                {fmtDateShort(test.endDate)}
              </>
            }
            className="pb-2"
          />
          <CardContent>
            <MonitorPanel test={test} env={env} />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
