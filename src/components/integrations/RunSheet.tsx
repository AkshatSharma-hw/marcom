/**
 * FR-X7.03. One run of a connector, read-only: what it read and wrote, how long it
 * took against the connector's limit, and the error it recorded. It shows the stored
 * run and nothing else, so there is no action here to retry or replay.
 */

import type { ReactNode } from "react";

import { SimulatedChip } from "@/components/programs/shared";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { ConnectorRun } from "@/data/enterprise/integrations";
import { fmtDate, fmtStamp } from "@/lib/format";
import { ConnectorStatusBadge, RunOutcomeBadge } from "./shared";
import type { IntegrationsEnv } from "./useIntegrationsEnv";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

export function RunSheet({ env, run, onClose }: { env: IntegrationsEnv; run: ConnectorRun; onClose: () => void }) {
  const connector = env.connectorOf(run.connectorId);
  const threshold = env.thresholdOf(run.connectorId);
  const slow = run.latencySeconds > threshold.maxLatencySeconds;

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full space-y-4 overflow-y-auto sm:max-w-lg" data-testid="run-detail">
        <SheetHeader>
          <SheetTitle className="font-mono text-base">{run.id}</SheetTitle>
          <SheetDescription>
            {run.kind} run of {connector.name}, started {fmtStamp(run.startedAt)} UTC.
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-wrap items-center gap-2">
          <RunOutcomeBadge outcome={run.outcome} />
          <SimulatedChip />
        </div>

        <dl className="grid gap-3 sm:grid-cols-2">
          <Fact label="Connector">{connector.name}</Fact>
          <Fact label="Kind">{run.kind}</Fact>
          <Fact label="Source">{connector.source}</Fact>
          <Fact label="Target">{connector.target}</Fact>
          <Fact label="Started">{fmtStamp(run.startedAt)} UTC</Fact>
          <Fact label="Latency">
            <span className={slow ? "text-destructive tabular-nums" : "tabular-nums"}>{run.latencySeconds}s</span>
            <span className="ml-1 text-xs text-muted-foreground">
              {slow ? "Over the limit. " : ""}No more than {threshold.maxLatencySeconds}s
            </span>
          </Fact>
          <Fact label="Rows read"><span className="tabular-nums">{run.rowsRead}</span></Fact>
          <Fact label="Rows written"><span className="tabular-nums">{run.rowsWritten}</span></Fact>
          <Fact label="Skipped as duplicates"><span className="tabular-nums">{run.rowsSkipped}</span></Fact>
          <Fact label="Run by">
            {run.actorStakeholderId ? env.personName(run.actorStakeholderId) : "No person. The schedule started it."}
          </Fact>
          {run.windowFrom && (
            <Fact label="Replay window">
              {fmtDate(run.windowFrom)} to {fmtDate(run.windowTo ?? run.windowFrom)}
            </Fact>
          )}
        </dl>

        <section className="space-y-1.5">
          <h3 className="text-sm font-medium">Error</h3>
          {run.error ? (
            <p className="whitespace-pre-wrap break-words rounded-md border border-destructive/30 bg-destructive/5 p-3 font-mono text-xs">
              {run.error}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">None recorded.</p>
          )}
        </section>

        <section className="space-y-1.5">
          <h3 className="text-sm font-medium">Connector now</h3>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <ConnectorStatusBadge status={connector.status} />
            <span className="text-muted-foreground">
              {connector.schedule}. Last successful sync {fmtStamp(connector.lastSuccessAt)} UTC.
            </span>
          </div>
        </section>
      </SheetContent>
    </Sheet>
  );
}
