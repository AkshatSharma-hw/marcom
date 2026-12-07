/** FR-7.5.04. Cart, checkout and partner order events against the tracking plan. An unmapped event waits here. */

import { useState, type FormEvent } from "react";

import { Panel } from "@/components/customers/shared";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, PickList, SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { eventTiles, type CheckoutEvent, type DraftErrors } from "@/data/enterprise/commerce";
import { eventLabel, fmtCount } from "@/data/enterprise/personas";
import { fmtStamp, plural } from "@/lib/format";
import { ScopeEmpty, TileGrid } from "./shared";
import type { CommerceEnv } from "./useCommerceEnv";

function MapDialog({ env, event, onClose }: { env: CommerceEnv; event: CheckoutEvent; onClose: () => void }) {
  const [name, setName] = useState(event.mappedTo);
  const [errors, setErrors] = useState<DraftErrors>({});

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found = env.write.mapEvent(event, name);
    setErrors(found);
    if (!Object.values(found).some(Boolean)) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>Map {event.sourceName}</DialogTitle>
            <DialogDescription>{env.brandName(event.brandId)}. {fmtCount(event.volume)} received in the last seven days stay held until this is saved.</DialogDescription>
          </DialogHeader>
          <ErrorSummary errors={errors} />
          <PickList
            label="Tracking plan event"
            value={name}
            onChange={setName}
            options={env.entriesFor(event.brandId).map((entry) => ({ value: entry.name, label: `${entry.label} (${entry.name})` }))}
            error={errors.mappedTo}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit">Save mapping</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function EventsTab({ env }: { env: CommerceEnv }) {
  const [mapping, setMapping] = useState<string | null>(null);
  const event = env.scopedEvents.find((e) => e.id === mapping);
  const brand = (e: CheckoutEvent) => env.brandName(e.brandId);
  const canMap = (e: CheckoutEvent) => env.mappingBlockersFor(e).length === 0;

  const base: Column<CheckoutEvent>[] = [
    { key: "name", label: "Event as sent", cell: (e) => <span className="font-mono text-xs">{e.sourceName}</span>, sort: (e) => e.sourceName, csv: (e) => e.sourceName },
    { key: "stage", label: "Stage", cell: (e) => e.stage, sort: (e) => e.stage, csv: (e) => e.stage },
    { key: "brand", label: "Brand", cell: brand, sort: brand, csv: brand },
    { key: "volume", label: "Received, 7 days", right: true, cell: (e) => fmtCount(e.volume), sort: (e) => e.volume, csv: (e) => e.volume },
    { key: "seen", label: "Last seen", cell: (e) => <span className="whitespace-nowrap text-xs">{fmtStamp(e.lastSeenAt)} UTC</span>, sort: (e) => e.lastSeenAt, csv: (e) => e.lastSeenAt },
  ];

  const unmappedColumns: Column<CheckoutEvent>[] = [
    ...base,
    { key: "state", label: "State", cell: () => <StatusBadge status="At risk">Held for mapping</StatusBadge> },
    {
      key: "actions",
      label: "Actions",
      cell: (e) => canMap(e) && <Button size="sm" variant="outline" aria-label={`Map ${e.sourceName} on ${brand(e)}`} onClick={() => setMapping(e.id)}>Map</Button>,
    },
  ];

  const planName = (e: CheckoutEvent) => eventLabel(e.mappedTo, env.plan);
  const mappedColumns: Column<CheckoutEvent>[] = [
    ...base,
    {
      key: "plan",
      label: "Tracking plan event",
      cell: (e) => (
        <span>
          {planName(e)}
          {e.mappedBy && <span className="block text-xs text-muted-foreground">Mapped by {env.personName(e.mappedBy)}</span>}
        </span>
      ),
      sort: planName,
      csv: (e) => e.mappedTo,
    },
    {
      key: "actions",
      label: "Actions",
      cell: (e) => canMap(e) && <Button size="sm" variant="ghost" aria-label={`Change mapping of ${e.sourceName} on ${brand(e)}`} onClick={() => setMapping(e.id)}>Change</Button>,
    },
  ];

  const text = (e: CheckoutEvent) => [e.sourceName, e.stage, brand(e), e.mappedTo].join(" ");

  return (
    <div className="space-y-4">
      <TileGrid tiles={eventTiles(env.coverage, env.scopedEvents)} />

      <Panel
        title="Listed for mapping"
        note="An event with no mapping is kept here with its volume. It is not dropped."
        action={<CountChip>{plural(env.unmapped.length, "event")}</CountChip>}
      >
        <DataList
          id="commerce-unmapped"
          rows={env.unmapped}
          columns={unmappedColumns}
          text={text}
          empty={<ScopeEmpty title="Every event in this scope is mapped. An unmapped event would wait here." />}
        />
      </Panel>

      <Panel
        title="Mapped events"
        note="Events that already reach the tracking plan, with who mapped each one."
        action={<CountChip>{plural(env.mapped.length, "event")}</CountChip>}
      >
        <DataList
          id="commerce-mapped"
          rows={env.mapped}
          columns={mappedColumns}
          text={text}
          statusOf={(e) => e.stage}
          statusLabel="stages"
          empty={<ScopeEmpty title="No event in this scope is mapped yet. Mapped events are listed here." />}
        />
      </Panel>

      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {env.view.consumer && <ExternalDataLabel feed="m7.5-checkout-events" />}
        {env.view.partner && <ExternalDataLabel feed="m7.5-partner-events" />}
        <SimulatedChip>Event volumes are simulated</SimulatedChip>
        <span>This is the tracking plan behind persona behaviour, with cart, checkout and partner order events added because it held none.</span>
      </div>

      {event && <MapDialog key={event.id} env={env} event={event} onClose={() => setMapping(null)} />}
    </div>
  );
}
