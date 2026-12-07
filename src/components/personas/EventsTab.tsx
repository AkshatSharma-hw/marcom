/** FR-3.3.02. Event definitions per persona, each checked against the tracking plan. */

import { useState } from "react";
import { ListChecks, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import {
  activationBlockers, checkAgainstPlan, fmtRate, hasEventData, type EventDefinition, type TrackingPlanEntry,
} from "@/data/enterprise/personas";
import { EventDialog } from "./EventDialog";
import { EventStatusBadge, PlanCheckCell } from "./shared";
import type { PersonasEnv } from "./usePersonasEnv";

export function EventsTab({ env }: { env: PersonasEnv }) {
  const plan = env.seed.trackingPlan;
  const [dialog, setDialog] = useState<{ editing: EventDefinition | null } | null>(null);

  const toggle = (definition: EventDefinition) => {
    if (definition.status === "Draft") {
      /* The same check as the form, so the list is not a way around it. */
      if (activationBlockers(definition, plan).length > 0) return;
      env.events.updateIn(definition.id, { status: "Active" });
      toast.success(`${definition.name} is active`);
    } else {
      env.events.updateIn(definition.id, { status: "Draft" });
      toast.success(`${definition.name} moved back to draft`);
    }
  };

  const hasData = (d: EventDefinition): boolean =>
    env.series.records.some((s) => s.personaId === d.personaId && s.eventName === d.name);

  const columns: Column<EventDefinition>[] = [
    { key: "persona", label: "Persona", cell: (d) => env.personaName(d.personaId), sort: (d) => env.personaName(d.personaId), csv: (d) => env.personaName(d.personaId) },
    { key: "name", label: "Event", cell: (d) => <span className="font-mono text-xs">{d.name}</span>, sort: (d) => d.name, csv: (d) => d.name },
    { key: "property", label: "Property", cell: (d) => <span className="font-mono text-xs">{d.property}</span>, sort: (d) => d.property, csv: (d) => d.property },
    { key: "threshold", label: "Threshold", right: true, cell: (d) => fmtRate(d.threshold), sort: (d) => d.threshold, csv: (d) => fmtRate(d.threshold) },
    { key: "status", label: "Status", cell: (d) => <EventStatusBadge status={d.status} />, sort: (d) => d.status, csv: (d) => d.status },
    {
      key: "plan",
      label: "Tracking plan",
      cell: (d) => <PlanCheckCell definition={d} plan={plan} />,
      sort: (d) => (checkAgainstPlan(d, plan).warning ? 0 : 1),
      csv: (d) => checkAgainstPlan(d, plan).warning || "In the plan",
    },
    {
      key: "data",
      label: "Event data",
      cell: (d) => (hasData(d) ? "Weekly counts" : "None yet"),
      sort: (d) => (hasData(d) ? 1 : 0),
      csv: (d) => (hasData(d) ? "Weekly counts" : "None yet"),
    },
    {
      key: "actions",
      label: "Actions",
      cell: (d) => {
        if (!env.canEditEvents) return null;
        const blocked = d.status === "Draft" && activationBlockers(d, plan).length > 0;
        return (
          <div className="flex gap-1">
            <Button size="sm" variant="ghost" className="h-7 px-2" aria-label={`Edit ${d.name}`} onClick={() => setDialog({ editing: d })}>
              <Pencil className="h-3 w-3" aria-hidden="true" />
            </Button>
            <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={blocked} onClick={() => toggle(d)}>
              {d.status === "Draft" ? "Activate" : "Move to draft"}
            </Button>
          </div>
        );
      },
    },
  ];

  const usedBy = (entry: TrackingPlanEntry): number =>
    new Set(env.scopedEvents.filter((e) => e.name === entry.name && e.status === "Active").map((e) => e.personaId)).size;

  const planColumns: Column<TrackingPlanEntry>[] = [
    { key: "name", label: "Event", cell: (e) => <span className="font-mono text-xs">{e.name}</span>, sort: (e) => e.name, csv: (e) => e.name },
    { key: "label", label: "Label", cell: (e) => e.label, sort: (e) => e.label, csv: (e) => e.label },
    { key: "applies", label: "Applies to", cell: (e) => (e.applies === "both" ? "B2B and B2C" : e.applies), sort: (e) => e.applies, csv: (e) => e.applies },
    { key: "properties", label: "Properties", cell: (e) => <span className="font-mono text-xs">{e.properties.join(", ")}</span>, csv: (e) => e.properties.join(" ") },
    { key: "used", label: "Active definitions", right: true, cell: usedBy, sort: usedBy, csv: usedBy },
  ];

  const missing = env.views.filter((v) => v.brands.every((b) => !hasEventData(v.id, b.brandId, env.ctx))).length;

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <ExternalDataLabel feed="m3.3-weekly-events" />
        <p className="text-xs text-muted-foreground">
          The threshold is how far a weekly count may move from its baseline before it counts as beyond. Only an active event feeds behaviour fields, the timeline and drift.
          {missing > 0 && ` ${missing} persona${missing === 1 ? " has" : "s have"} definitions but no event data yet.`}
        </p>
        <DataList
          id="personas-events"
          rows={env.scopedEvents}
          columns={columns}
          text={(d) => `${d.name} ${d.property} ${env.personaName(d.personaId)}`}
          statusOf={(d) => d.status}
          empty={
            <EmptyState
              icon={ListChecks}
              title="Events tell a persona card what to count. None is defined in this scope."
              action={env.canEditEvents ? { label: "New event", onClick: () => setDialog({ editing: null }) } : undefined}
            />
          }
          actions={
            env.canEditEvents ? (
              <Button size="sm" onClick={() => setDialog({ editing: null })}>
                <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New event
              </Button>
            ) : (
              <span className="text-xs text-muted-foreground">Read only. A marketing analyst edits events.</span>
            )
          }
        />
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-medium">Tracking plan</h3>
          <ExternalDataLabel feed="m3.3-tracking-plan" />
        </div>
        <DataList
          id="personas-plan"
          rows={plan}
          columns={planColumns}
          text={(e) => `${e.name} ${e.label}`}
          statusOf={(e) => (e.applies === "both" ? "B2B and B2C" : e.applies)}
          statusLabel="audiences"
          empty={<EmptyState icon={ListChecks} title="The tracking plan lists every event a definition may use." />}
        />
      </section>

      {dialog && <EventDialog env={env} editing={dialog.editing} onClose={() => setDialog(null)} />}
    </div>
  );
}
