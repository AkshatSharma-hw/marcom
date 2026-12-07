/**
 * FR-7.3.05. What simulated server-side tracking returned. M8.1 reads these rows from
 * `adtech.conversions`. A row with no matching click counts as view-through and says so.
 */

import { useState } from "react";
import { Target } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field, PickList, SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  CLICK_LOOKBACK_DAYS, conversionSummary, validateConversionValue, type ConversionRecord, type MediaLine,
} from "@/data/enterprise/adtech";
import { fmtStamp } from "@/lib/format";
import { ConversionKindBadge, Money, TabNote } from "./shared";
import { adtechActions, type AdtechEnv } from "./useAdtechEnv";

const NO_CLICK = "none";

function SimulateDialog({ env, lines, onClose }: { env: AdtechEnv; lines: MediaLine[]; onClose: () => void }) {
  const [lineId, setLineId] = useState(lines[0]?.id ?? "");
  const [clickId, setClickId] = useState(NO_CLICK);
  const [value, setValue] = useState("100");
  const [error, setError] = useState<string>();
  const clicks = env.clicks.records.filter((c) => c.lineId === lineId).slice(-8);

  const save = () => {
    const line = lines.find((l) => l.id === lineId);
    const found = validateConversionValue(value);
    setError(found);
    if (found || !line) return;
    const record = adtechActions(env).simulateConversion(line, clickId === NO_CLICK ? "" : clickId, Number(value));
    toast.success(`Returned as ${record.kind.toLowerCase()} (simulated)`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Simulate a conversion</DialogTitle>
          <DialogDescription>Stands in for one server-side event. Nothing arrives from a real tracker.</DialogDescription>
        </DialogHeader>
        <ErrorSummary errors={{ value: error }} />
        <div className="space-y-3">
          <PickList
            label="Line"
            value={lineId}
            onChange={(id) => { setLineId(id); setClickId(NO_CLICK); }}
            options={lines.map((l) => ({ value: l.id, label: l.name }))}
          />
          <PickList
            label="Click carried by the event"
            value={clickId}
            onChange={setClickId}
            options={[{ value: NO_CLICK, label: "No click" }, ...clicks.map((c) => ({ value: c.id, label: `${c.id}, ${fmtStamp(c.at)}` }))]}
          />
          <Field id="conversion-value" label="Value" error={error}>
            <Input id="conversion-value" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Return conversion</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ConversionTab({ env }: { env: AdtechEnv }) {
  const [simulating, setSimulating] = useState(false);
  const started = env.scopedLines.filter((l) => l.status !== "Draft" && env.canControl(l));
  const rows = [...env.scopedConversions].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const summary = conversionSummary(rows);

  const columns: Column<ConversionRecord>[] = [
    { key: "at", label: "Returned", sort: (r) => Date.parse(r.at), csv: (r) => r.at, cell: (r) => <span className="whitespace-nowrap">{fmtStamp(r.at)}</span> },
    {
      key: "line",
      label: "Line",
      sort: (r) => env.lineName(r.lineId),
      csv: (r) => env.lineName(r.lineId),
      cell: (r) => (
        <div className="min-w-48">
          <div>{env.lineName(r.lineId)}</div>
          <div className="text-xs text-muted-foreground">{env.brandName(r.brandId)}, {env.channelName(r.channelId)}</div>
        </div>
      ),
    },
    { key: "kind", label: "Type", sort: (r) => r.kind, csv: (r) => r.kind, cell: (r) => <ConversionKindBadge kind={r.kind} /> },
    { key: "click", label: "Click id", csv: (r) => r.clickId, cell: (r) => <span className="font-mono text-xs">{r.clickId || "None"}</span> },
    { key: "value", label: "Value", right: true, money: (r) => env.currencyFor(r.brandId), sort: (r) => r.value, csv: (r) => r.value, cell: (r) => <Money value={r.value} currency={env.currencyFor(r.brandId)} /> },
    {
      key: "unit",
      label: "Counted per",
      sort: (r) => r.unit,
      csv: (r) => r.unit,
      cell: (r) => (r.accountId ? `${r.unit}, ${env.accountName(r.accountId)}` : r.unit),
    },
    { key: "source", label: "Source", csv: (r) => r.source, cell: (r) => <span className="text-xs text-muted-foreground">{r.source}</span> },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm">{summary.clickThrough} click-through, {summary.viewThrough} view-through</span>
        <ExternalDataLabel feed="m7.3-conversions" />
        <SimulatedChip />
      </div>
      <TabNote>
        These rows return to attribution. A conversion with no click on the same line in the {CLICK_LOOKBACK_DAYS} days before it is counted as view-through, even if the event carried a click id.
      </TabNote>
      <DataList
        id="adtech-conversions"
        rows={rows}
        columns={columns}
        text={(r) => `${env.lineName(r.lineId)} ${env.brandName(r.brandId)} ${r.kind} ${r.clickId}`}
        statusOf={(r) => r.kind}
        statusLabel="types"
        defaultHidden={["source"]}
        actions={started.length > 0 ? <Button size="sm" variant="outline" onClick={() => setSimulating(true)}>Simulate a conversion</Button> : undefined}
        empty={
          <EmptyState
            icon={Target}
            title="Server-side conversions return here for attribution."
            {...(started.length > 0 ? { action: { label: "Simulate a conversion", onClick: () => setSimulating(true) } } : {})}
          />
        }
      />
      {simulating && <SimulateDialog env={env} lines={started} onClose={() => setSimulating(false)} />}
    </div>
  );
}
