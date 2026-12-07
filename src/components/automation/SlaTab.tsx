/** FR-7.2.03. Each MQL's response timer, the targets, and the simulated clock. */

import { useState } from "react";
import { Clock, Timer } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  fmtHours, routeLead, salesforceResponsePatch, slaAlertId, slaTargetHours, validateSlaHours,
  type SlaPolicy, type SlaRow, type SlaState,
} from "@/data/enterprise/automation";
import { fmtStamp, plural } from "@/lib/format";
import { FilteredEmpty, OpenRowButton } from "./detailKit";
import { filterTone } from "@/components/platform/tones";
import { LeadDetailSheet } from "./LeadDetailSheet";
import { ConnectorBadge, LeadName, Note, SimulatedChip, SlaBadge, WarningNote } from "./shared";
import { SLA_TONE } from "./tones";
import type { AutomationEnv } from "./useAutomationEnv";

function SimulatedClockCard({ env }: { env: AutomationEnv }) {
  const clock = env.clock.records[0];
  const advanced = clock?.advancedHours ?? 0;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border p-3 text-sm" data-testid="sla-clock">
      <Clock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
      <span>Now: {fmtStamp(env.nowIso)} UTC</span>
      <SimulatedChip>{advanced > 0 ? `Simulated, ${advanced} h past the demo clock` : "Demo clock"}</SimulatedChip>
      {/* ADMIN-002: the SLA clock moves from Administration > Demo controls only. */}
    </div>
  );
}

function TargetRow({ env, policy }: { env: AutomationEnv; policy: SlaPolicy }) {
  const [value, setValue] = useState(String(policy.targetHours));
  const [error, setError] = useState<string | undefined>();
  const label = `Target hours for ${env.brandName(policy.brandId)}`;

  const save = () => {
    const problem = validateSlaHours(value);
    setError(problem);
    if (problem) return;
    env.slaPolicies.updateIn(policy.id, { targetHours: Number(value) });
    if (!env.held) toast.success(`${env.brandName(policy.brandId)} target set to ${value} hours`);
  };

  return (
    <TableRow>
      <TableCell>{env.brandName(policy.brandId)}</TableCell>
      <TableCell>
        {env.canSetSla ? (
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Input className="h-8 w-24" inputMode="decimal" aria-label={label} value={value} onChange={(e) => setValue(e.target.value)} />
              <Button variant="outline" size="sm" onClick={save}>Save target</Button>
            </div>
            {error && <p className="text-xs text-destructive">{error}</p>}
          </div>
        ) : `${policy.targetHours} hours`}
      </TableCell>
    </TableRow>
  );
}

/* Breaches first, as the list itself is ordered. */
const STATES: readonly SlaState[] = ["Breached", "Not routed", "Inside target", "Answered late", "Answered"];
type StateFilter = "all" | SlaState;

export function SlaTab({ env, onOpenTab }: { env: AutomationEnv; onOpenTab: (tab: string) => void }) {
  const [state, setState] = useState<StateFilter>("all");
  const [openId, setOpenId] = useState("");

  if (!env.showsLeads) {
    return (
      <EmptyState
        className="mt-2"
        icon={Timer}
        title="Sales SLAs are for B2B and mixed brands"
        hint="This scope holds only B2C brands, which have no MQLs to answer."
        action={{ label: "Open triggers", onClick: () => onOpenTab("triggers") }}
      />
    );
  }

  const { crm, salesOwner, salesManager } = env;
  const crmDown = crm?.status === "Failed";
  const policies = env.slaPolicies.records.filter((p) => env.scopedBrands.some((b) => b.id === p.brandId));
  const sent = new Set(env.notifications.records.map((n) => n.id));
  const timers = env.scopedSlaRows;
  const shown = state === "all" ? timers : timers.filter((r) => r.status.state === state);
  /* Read from the live rows by id, so the sheet follows the clock and a logged response. */
  const opened = timers.find((r) => r.id === openId);
  const breachedCount = timers.filter((r) => r.status.state === "Breached").length;

  const respond = (row: SlaRow) => {
    if (crmDown || row.lead.respondedAt) return;
    env.leads.updateIn(row.lead.id, salesforceResponsePatch(env.nowIso));
    toast.success(`Simulated Salesforce response logged for ${row.person.name}. The timer stopped.`);
  };

  const route = (row: SlaRow) => {
    const rule = routeLead(row.lead, env.rules.records);
    if (!rule) {
      toast.error("No enabled rule matches this lead. Add or change a rule in Lead routing.");
      return;
    }
    env.leads.updateIn(row.lead.id, { routedAt: env.nowIso, ruleId: rule.id, ownerStakeholderId: rule.ownerStakeholderId });
    toast.success(`${row.person.name} routed by ${rule.name}`);
  };

  const notified = (row: SlaRow): string => {
    if (!row.lead.routedAt) return "";
    const names = [
      sent.has(slaAlertId(row.lead, "owner")) ? env.personName(row.lead.ownerStakeholderId) : "",
      sent.has(slaAlertId(row.lead, "manager")) ? salesManager?.name ?? "" : "",
    ].filter(Boolean);
    return names.join(", ");
  };

  const left = (row: SlaRow): string => {
    if (!row.lead.routedAt) return "No timer";
    if (!row.status.running) return "Stopped";
    return row.status.remainingMs >= 0 ? `${fmtHours(row.status.remainingMs)} left` : `${fmtHours(-row.status.remainingMs)} over`;
  };

  const columns: Column<SlaRow>[] = [
    { key: "name", label: "MQL", sort: (r) => r.person.name, csv: (r) => r.person.name, cell: (r) => <LeadName name={r.person.name} state={r.status.state} /> },
    { key: "account", label: "Account", sort: (r) => env.accountName(r.lead.accountId), csv: (r) => env.accountName(r.lead.accountId), cell: (r) => env.accountName(r.lead.accountId) },
    { key: "brand", label: "Brand", sort: (r) => env.brandName(r.lead.brandId), csv: (r) => env.brandName(r.lead.brandId), cell: (r) => env.brandName(r.lead.brandId) },
    { key: "owner", label: "Sales owner", csv: (r) => env.personName(r.lead.ownerStakeholderId), cell: (r) => env.personName(r.lead.ownerStakeholderId) },
    { key: "routed", label: "Routed", sort: (r) => r.lead.routedAt ?? "", csv: (r) => r.lead.routedAt ?? "", cell: (r) => (r.lead.routedAt ? `${fmtStamp(r.lead.routedAt)} UTC` : "Not routed") },
    { key: "target", label: "Target", right: true, sort: (r) => r.targetHours, csv: (r) => r.targetHours, cell: (r) => `${r.targetHours} h` },
    { key: "elapsed", label: "Elapsed", right: true, sort: (r) => r.status.elapsedMs, csv: (r) => fmtHours(r.status.elapsedMs), cell: (r) => fmtHours(r.status.elapsedMs) },
    { key: "left", label: "Timer", sort: (r) => r.status.remainingMs, csv: left, cell: left },
    { key: "state", label: "SLA", sort: (r) => r.status.state, csv: (r) => r.status.state, cell: (r) => <SlaBadge state={r.status.state} /> },
    { key: "response", label: "Response", csv: (r) => r.lead.responseSource, cell: (r) => (r.lead.respondedAt ? `${r.lead.responseSource}, ${fmtStamp(r.lead.respondedAt)} UTC` : "None logged") },
    {
      key: "notified", label: "Notified", csv: notified,
      cell: (r) => notified(r) || <span className="text-xs text-muted-foreground">{r.status.running ? "No one yet" : "Not needed"}</span>,
    },
    {
      key: "actions", label: "Actions",
      cell: (r) => {
        if (!env.canLogResponse) return null;
        if (r.status.state === "Not routed") return <Button variant="outline" size="sm" onClick={() => route(r)}>Route now</Button>;
        if (!r.status.running) return null;
        return (
          <Button variant="outline" size="sm" disabled={crmDown} aria-label={`Simulate Salesforce response for ${r.person.name}`} onClick={() => respond(r)}>
            Simulate response
          </Button>
        );
      },
    },
    {
      key: "details", label: "Details",
      cell: (r) => <OpenRowButton label={`Open the route of ${r.person.name}`} onClick={() => setOpenId(r.id)} />,
    },
  ];

  return (
    <div className="space-y-4 pt-2">
      <Note>
        The sales roles do not exist in this demo. Sales owner maps to Campaign Manager ({salesOwner?.name ?? "unassigned"}) and
        manager maps to CMO ({salesManager?.name ?? "unassigned"}). A breach notifies each of them once.
      </Note>
      <SimulatedClockCard env={env} />
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" data-testid="crm-state">
        <span>Salesforce feed</span>
        {crm ? <ConnectorBadge status={crm.status} /> : <span>Not connected</span>}
        {crm && <span>Last good sync {fmtStamp(crm.lastSuccessAt)} UTC</span>}
      </div>
      {crmDown && <WarningNote>Salesforce has failed, so no response can arrive. Open Integrations to retry the feed.</WarningNote>}

      <div className="space-y-2">
        <SectionHeading
          icon={<Timer />}
          title="Response timers"
          tone={breachedCount > 0 ? "destructive" : "neutral"}
          summary={`${plural(timers.length, "MQL")} · ${breachedCount} breached`}
          action={<ExternalDataLabel feed="m7.2-salesforce-responses" />}
        />
        {timers.length > 0 && (
          <StatusFilterCards<StateFilter>
            label="Filter response timers by SLA state"
            value={state}
            onChange={setState}
            options={[
              { value: "all", label: "All timers", count: timers.length },
              ...STATES.map((value) => ({
                value,
                label: value,
                count: timers.filter((r) => r.status.state === value).length,
                // The card takes the colour of the SLA pill in the grid.
                tone: filterTone(SLA_TONE[value]),
              })),
            ]}
          />
        )}
        <DataList
          id="automation-sla"
          rows={shown}
          outside={{ total: timers.length, active: state !== "all", onClear: () => setState("all") }}
          columns={columns}
          text={(r) => `${r.person.name} ${env.accountName(r.lead.accountId)}`}
          statusOf={(r) => r.status.state}
          statusLabel="SLA states"
          defaultHidden={["brand", "response"]}
          empty={
            timers.length > 0 ? (
              <FilteredEmpty onClear={() => setState("all")}>No response timer in this scope is in that state.</FilteredEmpty>
            ) : (
              <EmptyState icon={Timer} title="Each MQL shows its response timer here" hint="No MQL sits in this scope." action={{ label: "Open lifecycle stages", onClick: () => onOpenTab("stages") }} />
            )
          }
        />
      </div>
      {opened && <LeadDetailSheet env={env} lead={opened.lead} person={opened.person} onClose={() => setOpenId("")} />}

      <div className="space-y-2">
        <SectionHeading icon={<Clock />} title="Response targets" summary={plural(policies.length, "brand")} />
        <div className="max-w-md overflow-x-auto rounded-md border">
          <Table>
            <TableHeader><TableRow><TableHead>Brand</TableHead><TableHead>Target</TableHead></TableRow></TableHeader>
            <TableBody>
              {policies.map((p) => <TargetRow key={`${p.id}-${slaTargetHours(p.brandId, env.slaPolicies.records)}`} env={env} policy={p} />)}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
}
