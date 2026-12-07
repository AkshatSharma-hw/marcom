/** FR-X7.01. One connector: its record, owner, enable switch and brand coverage. */

import { useState } from "react";
import { X } from "lucide-react";

import { SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { Connector } from "@/data/enterprise/customerData";
import {
  connectorFocus, consecutiveFailures, coverageBlockers, coverageLabel, enableBlockers,
} from "@/data/enterprise/integrations";
import { fmtCompact, fmtStamp, plural } from "@/lib/format";
import { AlertBadge, ConnectorStatusBadge, FailureNotice } from "./shared";
import type { IntegrationsEnv } from "./useIntegrationsEnv";

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

function OwnerControl({ env, connector }: { env: IntegrationsEnv; connector: Connector }) {
  const [ownerId, setOwnerId] = useState("");
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="space-y-1.5">
        <Label>{connector.ownerStakeholderId === "" ? "Assign an owner" : "Change owner"}</Label>
        <Select value={ownerId} onValueChange={setOwnerId}>
          <SelectTrigger className="h-8 w-64" aria-label="Owner"><SelectValue placeholder="Choose a person" /></SelectTrigger>
          <SelectContent>
            {env.candidates.map((s) => <SelectItem key={s.id} value={s.id}>{s.name} ({s.role})</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <Button
        size="sm"
        variant="outline"
        disabled={ownerId === "" || ownerId === connector.ownerStakeholderId}
        onClick={() => { if (env.write.assignOwner(connector, ownerId)) setOwnerId(""); }}
      >
        Save owner
      </Button>
    </div>
  );
}

function CoverageControl({ env, connector }: { env: IntegrationsEnv; connector: Connector }) {
  const [brandIds, setBrandIds] = useState(connector.brandIds);
  const [blocker] = coverageBlockers(connector, brandIds);
  const toggle = (id: string, on: boolean) =>
    setBrandIds((ids) => (on ? [...ids, id] : ids.filter((b) => b !== id)));
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium">Brand coverage</legend>
      <p className="text-xs text-muted-foreground">Tick none to cover every brand.</p>
      <div className="flex flex-wrap gap-3">
        {env.db.brands.map((brand) => (
          <label key={brand.id} className="flex items-center gap-1.5 text-sm">
            <Checkbox
              aria-label={`Covers ${brand.name}`}
              checked={brandIds.includes(brand.id)}
              onCheckedChange={(on) => toggle(brand.id, on === true)}
            />
            {brand.name}
          </label>
        ))}
      </div>
      {blocker && <p className="text-xs text-destructive">{blocker}</p>}
      <Button size="sm" variant="outline" disabled={Boolean(blocker)} onClick={() => env.write.setCoverage(connector, brandIds)}>
        Save coverage
      </Button>
    </fieldset>
  );
}

export function ConnectorPanel(props: {
  env: IntegrationsEnv;
  connector: Connector;
  onClose: () => void;
  onOpenTab: (tab: string) => void;
  onProposeSchedule: (connectorId: string) => void;
}) {
  const { env, connector, onClose, onOpenTab, onProposeSchedule } = props;
  const blockers = enableBlockers(connector);
  const alert = env.alertOf(connector);
  const error = env.lastErrorFor(connector);
  const switchOff = !env.canConfigure || (!connector.enabled && blockers.length > 0);
  /* The records the other tabs hold for this connector, counted so the panel says what is behind each button. */
  const runs = env.runsFor(connector.id);
  const mapping = env.mappings.records.find((m) => m.connectorId === connector.id);
  const changes = env.changes.records.filter((c) => c.connectorId === connector.id);
  const waiting = changes.filter((c) => c.status === "Pending approval").length;

  return (
    <Card data-testid="connector-panel">
      <CardContent className="space-y-4 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-medium">{connector.name}</h2>
            <p className="text-xs text-muted-foreground">{connector.system}, {connector.category}</p>
          </div>
          <Button size="sm" variant="ghost" aria-label="Close connector" onClick={onClose}><X className="h-4 w-4" aria-hidden="true" /></Button>
        </div>

        {env.needsRecoveryFor(connector) && <FailureNotice env={env} connector={connector} />}

        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Fact label="Source">{connector.source}</Fact>
          <Fact label="Target">{connector.target}</Fact>
          <Fact label="Owner">
            {connector.ownerStakeholderId === ""
              ? <span className="text-destructive">No owner</span>
              : env.personName(connector.ownerStakeholderId)}
          </Fact>
          <Fact label="Schedule">{connector.schedule}</Fact>
          <Fact label="Status"><ConnectorStatusBadge status={connector.status} /></Fact>
          <Fact label="Last error">{error ?? "None"}</Fact>
          <Fact label="Last run">{fmtStamp(connector.lastRunAt)} UTC</Fact>
          <Fact label="Last successful sync">{fmtStamp(connector.lastSuccessAt)} UTC</Fact>
          <Fact label="Brands">{coverageLabel(connector, env.brandName)}</Fact>
          <Fact label="Business model">{connectorFocus(connector)}</Fact>
          <Fact label="Rows held">{fmtCompact(connector.rowCount)}</Fact>
          <Fact label="Feeds the CDP">{connector.feedsCdp ? "Yes" : "No"}</Fact>
        </dl>

        <dl className="grid gap-3 border-t pt-3 sm:grid-cols-3" data-testid="connector-related">
          <Fact label="Run log">
            {plural(runs.length, "run")} on record, {consecutiveFailures(runs)} failed since the last success
          </Fact>
          <Fact label="Field mapping">
            {mapping ? `${plural(mapping.rows.length, "field")} mapped, live version ${mapping.version}` : "No mapping on record"}
          </Fact>
          <Fact label="Change requests">
            {plural(changes.length, "change")} raised, {waiting} waiting on approval
          </Fact>
        </dl>

        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Failure alert:</span>
          <AlertBadge state={alert.state} />
          <span className="text-xs text-muted-foreground">{alert.detail}</span>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t pt-3">
          <div className="flex items-center gap-2">
            <Switch
              id="connector-enabled"
              aria-label="Enabled"
              checked={connector.enabled}
              disabled={switchOff}
              onCheckedChange={(on) => env.write.setEnabled(connector, on)}
            />
            <Label htmlFor="connector-enabled">{connector.enabled ? "Enabled" : "Disabled"}</Label>
          </div>
          <SimulatedChip />
          {blockers.length > 0 && <p data-testid="enable-blockers" className="text-xs text-destructive">{blockers[0]}</p>}
          {!env.canConfigure && <p className="text-xs text-muted-foreground">Only a Platform Admin can enable a connector.</p>}
        </div>

        {env.canConfigure && (
          <div className="grid gap-4 border-t pt-3 md:grid-cols-2">
            <OwnerControl env={env} connector={connector} />
            <CoverageControl key={connector.brandIds.join()} env={env} connector={connector} />
          </div>
        )}

        <div className="flex flex-wrap gap-2 border-t pt-3">
          <Button size="sm" variant="outline" onClick={() => onOpenTab("mapping")}>Open field mapping</Button>
          <Button size="sm" variant="outline" onClick={() => onOpenTab("monitoring")}>Open monitoring</Button>
          <Button size="sm" variant="outline" onClick={() => onOpenTab("replay")}>Open retry and replay</Button>
          {env.canRaise && (
            <Button size="sm" variant="outline" onClick={() => onProposeSchedule(connector.id)}>Propose schedule change</Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
