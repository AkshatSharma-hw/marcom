/**
 * FR-X7.04. A failed run can be retried, and a date range replayed. Target rows
 * are held by natural key, so what a replay would do is shown before it runs.
 */

import { useState } from "react";
import { Cable, RotateCw } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field, SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { Connector } from "@/data/enterprise/customerData";
import {
  previewReplay, replayBounds, targetIntegrity, validateReplay,
  type ConnectorRun, type DraftErrors, type ReplayDraft,
} from "@/data/enterprise/integrations";
import { fmtDate, fmtStamp, plural } from "@/lib/format";
import { ConnectorPicker, FailureNotice } from "./shared";
import type { IntegrationsEnv } from "./useIntegrationsEnv";

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-normal tabular-nums">{value}</div>
    </div>
  );
}

function ReplayForm({ env, connector }: { env: IntegrationsEnv; connector: Connector }) {
  const runs = env.runsFor(connector.id);
  const bounds = replayBounds(runs);
  const [draft, setDraft] = useState<ReplayDraft>(bounds ?? { from: "", to: "" });
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<ReplayDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const mapping = env.mappingOf(connector.id);
  const table = env.tableOf(connector.id);
  const integrity = targetIntegrity(table.rows);
  const valid = Object.keys(validateReplay(draft, runs)).length === 0;
  const preview = valid ? previewReplay(runs, mapping, table, draft) : null;
  const [blocker] = env.operateBlockersFor(connector);

  return (
    <Card>
      <CardContent className="space-y-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-medium">Replay a date range</h2>
          <SimulatedChip />
        </div>
        <ErrorSummary errors={errors} />
        <div className="grid gap-3 sm:grid-cols-4" data-testid="target-integrity">
          <Stat label={`Target rows, keyed on ${mapping.naturalKeyField}`} value={integrity.rows} />
          <Stat label="Unique natural keys" value={integrity.uniqueKeys} />
          <Stat label="Duplicate keys" value={integrity.duplicates} />
          <Stat label="Feed size" value={connector.rowCount.toLocaleString("en-US")} />
        </div>
        <p className="text-xs text-muted-foreground">
          Target rows are a simulated sample of this feed, so a duplicate check can run on real keys.
          {bounds && ` The run log holds ${fmtDate(bounds.from)} to ${fmtDate(bounds.to)}.`}
        </p>
        <div className="flex flex-wrap items-start gap-3">
          <Field id="replay-from" label="From" error={errors.from}>
            <Input id="replay-from" type="date" className="h-8 w-44" value={draft.from} onChange={(e) => change({ from: e.target.value })} />
          </Field>
          <Field id="replay-to" label="To" error={errors.to}>
            <Input id="replay-to" type="date" className="h-8 w-44" value={draft.to} onChange={(e) => change({ to: e.target.value })} />
          </Field>
        </div>
        {preview && (
          <p className="text-sm" data-testid="replay-preview">
            This range holds {preview.read} rows: {preview.inserted} to write, {preview.skipped} to skip as duplicates.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={Boolean(blocker)} onClick={() => setErrors(env.write.replay(connector, draft))}>Run replay</Button>
          {blocker && <span className="text-xs text-muted-foreground">{blocker}</span>}
        </div>
      </CardContent>
    </Card>
  );
}

export function ReplayTab(props: {
  env: IntegrationsEnv;
  connector?: Connector;
  onPick: (connectorId: string) => void;
  onOpenTab: (tab: string) => void;
}) {
  const { env, connector, onPick, onOpenTab } = props;
  if (!connector) {
    return <EmptyState icon={Cable} title="No connector in this scope. Retry and replay recover what a failed run missed." action={{ label: "Open the registry", onClick: () => onOpenTab("registry") }} />;
  }

  const recoveries = env.scopedRuns
    .filter((r) => r.kind === "Retry" || r.kind === "Replay")
    .sort((a, b) => (a.id < b.id ? 1 : -1));
  const windowOf = (r: ConnectorRun) => (r.windowFrom ? `${fmtDate(r.windowFrom)} to ${fmtDate(r.windowTo ?? r.windowFrom)}` : "Since the last success");
  const byName = (r: ConnectorRun) => env.personName(r.actorStakeholderId ?? "");
  const columns: Column<ConnectorRun>[] = [
    { key: "at", label: "Run", cell: (r) => <span className="whitespace-nowrap text-xs"><span className="font-mono">{r.id}</span>, {fmtStamp(r.startedAt)} UTC</span>, sort: (r) => r.id, csv: (r) => r.startedAt },
    { key: "connector", label: "Connector", cell: (r) => env.connectorName(r.connectorId), sort: (r) => env.connectorName(r.connectorId), csv: (r) => env.connectorName(r.connectorId) },
    { key: "kind", label: "Kind", cell: (r) => r.kind, sort: (r) => r.kind, csv: (r) => r.kind },
    { key: "window", label: "Window", cell: windowOf, csv: windowOf },
    { key: "by", label: "Run by", cell: byName, sort: byName, csv: byName },
    { key: "read", label: "Rows read", cell: (r) => r.rowsRead, sort: (r) => r.rowsRead, csv: (r) => r.rowsRead, right: true },
    { key: "written", label: "Rows written", cell: (r) => r.rowsWritten, sort: (r) => r.rowsWritten, csv: (r) => r.rowsWritten, right: true },
    { key: "skipped", label: "Skipped as duplicates", cell: (r) => r.rowsSkipped, sort: (r) => r.rowsSkipped, csv: (r) => r.rowsSkipped, right: true },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <ConnectorPicker connectors={env.scoped} value={connector.id} onChange={onPick} />
        {!env.needsRecoveryFor(connector) && <span className="text-muted-foreground">The latest run succeeded, so there is nothing to retry.</span>}
      </div>
      {env.needsRecoveryFor(connector) && <FailureNotice env={env} connector={connector} />}
      <ReplayForm key={connector.id} env={env} connector={connector} />
      <div className="space-y-2">
        <SectionHeading
          icon={<RotateCw />}
          title="Retries and replays"
          summary={`${plural(recoveries.filter((r) => r.kind === "Retry").length, "retry", "retries")} · ${plural(recoveries.filter((r) => r.kind === "Replay").length, "replay")} in scope`}
        />
        <DataList
          id="recoveries"
          rows={recoveries}
          columns={columns}
          text={(r) => [r.kind, env.connectorName(r.connectorId), byName(r)].join(" ")}
          statusOf={(r) => r.kind}
          statusLabel="kinds"
          empty={<EmptyState icon={Cable} title="No retries or replays yet. Each one reports the rows it skipped as duplicates." />}
        />
      </div>
    </div>
  );
}
