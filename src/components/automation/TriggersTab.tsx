/** FR-7.2.01. The trigger library, what consent lets through, and simulated runs. */

import { useState } from "react";
import { Pencil, Play, Plus, Zap } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { CountChip } from "@/components/platform/CountChip";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { waitingChangeFor } from "@/data/enterprise/orgApproval";
import {
  AUTOMATION_COLLECTIONS, runBlockers, simulateTriggerRun, triggerFamiliesFor, triggerTypeOf,
  type Trigger, type TriggerRun, type TriggerStatus,
} from "@/data/enterprise/automation";
import { fmtStamp, plural } from "@/lib/format";
import { FilteredEmpty } from "./detailKit";
import { filterTone } from "@/components/platform/tones";
import {
  ConnectorState, ModelBadge, Note, SectionTitle, SimulatedChip, TriggerStatusBadge, WarningNote,
} from "./shared";
import { TRIGGER_TONE } from "./tones";
import { TriggerDialog } from "./TriggerDialog";
import type { AutomationEnv } from "./useAutomationEnv";

function ConsentCheckDialog(props: { env: AutomationEnv; trigger: Trigger; onClose: () => void }) {
  const { env, trigger, onClose } = props;
  const preview = env.previews.get(trigger.id);
  const blockers = runBlockers(trigger, env.connectors.records);

  const run = () => {
    if (runBlockers(trigger, env.connectors.records).length > 0) return;
    const result = simulateTriggerRun(trigger, env.context, env.nowIso, env.scope.regionId);
    env.runs.createIn(result.run, "RUN-");
    env.enforcement.createIn(result.enforcement, "ENF-LIVE-");
    toast.success(`Simulated run: ${result.preview.receive} would receive, ${result.preview.skipped} skipped`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{trigger.name}</DialogTitle>
          <DialogDescription>
            {trigger.message} by {trigger.channel}, for {env.personaName(trigger.personaId)} on {env.brandName(trigger.brandId)}.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="grid grid-cols-3 gap-2" data-testid="consent-counts">
            {[["Matching", preview?.matched], ["Would receive", preview?.receive], ["Skipped", preview?.skipped]].map(([label, value]) => (
              <div key={label} className="rounded-md border p-2">
                <div className="text-xs text-muted-foreground">{label}</div>
                <div className="text-xl font-normal tabular-nums">{value ?? 0}</div>
              </div>
            ))}
          </div>
          {(preview?.reasons.length ?? 0) > 0 && (
            <div>
              <SectionTitle>Why people are skipped</SectionTitle>
              <ul className="mt-1 space-y-0.5 text-xs">
                {preview?.reasons.map((r) => <li key={r.reason}>{r.reason} {plural(r.count, "person", "people")}</li>)}
              </ul>
            </div>
          )}
          <Note>
            Each person passes the shared consent rule for this brand, channel and market first.
            Personas not yet confirmed on a profile use the suggestion from Customer data.
          </Note>
          {blockers.length > 0 && <WarningNote testId="run-blockers">{blockers.map((b) => <p key={b}>{b}</p>)}</WarningNote>}
        </div>
        <DialogFooter className="items-center gap-2">
          <SimulatedChip>Simulated, nothing is sent</SimulatedChip>
          {env.canEditTriggers && (
            <Button onClick={run} disabled={blockers.length > 0}>
              <Play className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Run simulated message
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const STATUSES = Object.keys(TRIGGER_TONE) as TriggerStatus[];
type StatusFilter = "all" | TriggerStatus;

export function TriggersTab({ env }: { env: AutomationEnv }) {
  const [editing, setEditing] = useState<Trigger | "new" | null>(null);
  const [status, setStatus] = useState<StatusFilter>("all");
  const triggers = env.scopedTriggers;
  const shown = status === "all" ? triggers : triggers.filter((t) => t.status === status);
  const [checking, setChecking] = useState<string | null>(null);
  const familyOf = (t: Trigger) => triggerTypeOf(t.typeId)?.family ?? "Unknown";
  const count = (t: Trigger, key: "matched" | "receive" | "skipped") => env.previews.get(t.id)?.[key] ?? 0;
  const mixed = env.scopedBrands.filter((b) => env.funnelModelOf(b.id) === "mixed");
  const offered = env.scopedBrands.flatMap((b) => triggerFamiliesFor(env.funnelModelOf(b.id)));
  /* AUTO-004: a held change shows on its row until a VP decides it. */
  const pendingText = (t: Trigger): string => {
    const waiting = waitingChangeFor(env.configChanges.records, AUTOMATION_COLLECTIONS.triggers, t.id);
    if (!waiting) return "";
    const to = waiting.patch.status;
    return typeof to === "string" && to !== t.status ? ` · change to ${to} awaiting VP` : " · change awaiting VP";
  };

  const columns: Column<Trigger>[] = [
    {
      key: "name", label: "Trigger", sort: (t) => t.name, csv: (t) => t.name,
      cell: (t) => (
        <button
          type="button"
          className="rounded-sm text-left text-info transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setChecking(t.id)}
        >
          {t.name}
        </button>
      ),
    },
    { key: "type", label: "Type", sort: (t) => triggerTypeOf(t.typeId)?.name ?? "", csv: (t) => triggerTypeOf(t.typeId)?.name ?? "", cell: (t) => triggerTypeOf(t.typeId)?.name },
    { key: "family", label: "Family", sort: familyOf, csv: familyOf, cell: familyOf },
    {
      key: "brand", label: "Brand", sort: (t) => env.brandName(t.brandId), csv: (t) => env.brandName(t.brandId),
      cell: (t) => <span className="inline-flex items-center gap-1">{env.brandName(t.brandId)} <ModelBadge model={env.modelOf(t.brandId)} /></span>,
    },
    { key: "product", label: "Product", sort: (t) => env.productName(t.productId), csv: (t) => env.productName(t.productId), cell: (t) => env.productName(t.productId) },
    { key: "persona", label: "Persona", sort: (t) => env.personaName(t.personaId), csv: (t) => env.personaName(t.personaId), cell: (t) => env.personaName(t.personaId) },
    {
      key: "source", label: "Event source", sort: (t) => env.connector(t.eventSource)?.name ?? "", csv: (t) => env.connector(t.eventSource)?.name ?? "",
      cell: (t) => <ConnectorState connector={env.connector(t.eventSource)} />,
    },
    { key: "channel", label: "Channel", sort: (t) => t.channel, csv: (t) => t.channel, cell: (t) => t.channel },
    { key: "message", label: "Message", sort: (t) => t.message, csv: (t) => t.message, cell: (t) => t.message },
    { key: "matched", label: "Matching", right: true, sort: (t) => count(t, "matched"), csv: (t) => count(t, "matched"), cell: (t) => count(t, "matched") },
    { key: "receive", label: "Would receive", right: true, sort: (t) => count(t, "receive"), csv: (t) => count(t, "receive"), cell: (t) => count(t, "receive") },
    { key: "skipped", label: "Skipped", right: true, sort: (t) => count(t, "skipped"), csv: (t) => count(t, "skipped"), cell: (t) => count(t, "skipped") },
    {
      key: "status", label: "Status", sort: (t) => t.status, csv: (t) => `${t.status}${pendingText(t)}`,
      cell: (t) => (
        <span className="inline-flex flex-wrap items-center gap-1" data-testid="trigger-status">
          <TriggerStatusBadge status={t.status} />
          {pendingText(t) && <span className="text-xs text-muted-foreground">{pendingText(t)}</span>}
        </span>
      ),
    },
    {
      key: "actions", label: "Actions",
      cell: (t) => (
        <div className="flex gap-1">
          <Button variant="outline" size="sm" onClick={() => setChecking(t.id)}>Consent check</Button>
          {env.canEditTriggers && (
            <Button variant="ghost" size="sm" aria-label={`Edit ${t.name}`} onClick={() => setEditing(t)}>
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  const runColumns: Column<TriggerRun>[] = [
    { key: "at", label: "Run at", sort: (r) => r.at, csv: (r) => r.at, cell: (r) => `${fmtStamp(r.at)} UTC` },
    {
      key: "trigger", label: "Trigger",
      sort: (r) => env.triggers.records.find((t) => t.id === r.triggerId)?.name ?? r.triggerId,
      csv: (r) => env.triggers.records.find((t) => t.id === r.triggerId)?.name ?? r.triggerId,
      cell: (r) => env.triggers.records.find((t) => t.id === r.triggerId)?.name ?? r.triggerId,
    },
    { key: "channel", label: "Channel", csv: (r) => r.channel, cell: (r) => r.channel },
    { key: "matched", label: "Matching", right: true, sort: (r) => r.matched, csv: (r) => r.matched, cell: (r) => r.matched },
    { key: "received", label: "Would receive", right: true, sort: (r) => r.received, csv: (r) => r.received, cell: (r) => r.received },
    { key: "skipped", label: "Skipped", right: true, sort: (r) => r.skipped, csv: (r) => r.skipped, cell: (r) => r.skipped },
  ];

  const checked = env.triggers.records.find((t) => t.id === checking);
  const add = () => setEditing("new");

  return (
    <div className="space-y-4 pt-2">
      <Note>
        Showing {[...new Set(offered)].join(", ") || "no"} triggers for this scope.
        {mixed.length > 0 && ` ${mixed.map((b) => b.name).join(", ")} ${mixed.length > 1 ? "are mixed brands" : "is a mixed brand"}, so B2C and B2B triggers both show, labelled by family.`}
      </Note>
      <div className="flex flex-wrap items-center gap-1.5">
        <ExternalDataLabel feed="m7.2-tag-events" compact />
        <ExternalDataLabel feed="m7.2-storefront-events" compact />
        <ExternalDataLabel feed="m7.2-loyalty-events" compact />
        {!env.consumerLifecycle && <ExternalDataLabel feed="m7.2-salesforce-mql-events" compact />}
      </div>
      {triggers.length > 0 && (
        <StatusFilterCards<StatusFilter>
          label="Filter triggers by status"
          value={status}
          onChange={setStatus}
          options={[
            { value: "all", label: "All triggers", count: triggers.length },
            ...STATUSES.map((value) => ({
              value,
              label: value,
              count: triggers.filter((t) => t.status === value).length,
              // The card takes the colour of the status pill in the grid.
              tone: filterTone(TRIGGER_TONE[value]),
            })),
          ]}
        />
      )}
      <DataList
        id="automation-triggers"
        rows={shown}
        outside={{ total: triggers.length, active: status !== "all", onClear: () => setStatus("all") }}
        columns={columns}
        text={(t) => `${t.name} ${t.message} ${env.personaName(t.personaId)}`}
        statusOf={familyOf}
        statusLabel="families"
        defaultHidden={["type", "product", "message"]}
        empty={
          triggers.length > 0 ? (
            <FilteredEmpty onClear={() => setStatus("all")}>No trigger in this scope is {status.toLowerCase()}.</FilteredEmpty>
          ) : (
            <EmptyState
              icon={Zap}
              title="The trigger library holds the events that start a message"
              hint="No trigger is set up for this scope yet."
              action={env.canEditTriggers ? { label: "New trigger", onClick: add } : undefined}
            />
          )
        }
        actions={env.canEditTriggers && (
          <Button size="sm" onClick={add}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New trigger</Button>
        )}
      />

      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <SectionTitle>Simulated runs</SectionTitle>
          <SimulatedChip />
          <CountChip className="ml-auto">{plural(env.scopedRuns.length, "run")}</CountChip>
        </div>
        <DataList
          id="automation-runs"
          rows={env.scopedRuns}
          columns={runColumns}
          text={(r) => env.triggers.records.find((t) => t.id === r.triggerId)?.name ?? ""}
          empty={<Note>A simulated run appears here and in the Privacy enforcement log. Open a trigger's consent check to run one.</Note>}
        />
      </div>

      {editing && (
        <TriggerDialog
          key={editing === "new" ? "new" : editing.id}
          env={env}
          trigger={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {checked && <ConsentCheckDialog env={env} trigger={checked} onClose={() => setChecking(null)} />}
    </div>
  );
}
