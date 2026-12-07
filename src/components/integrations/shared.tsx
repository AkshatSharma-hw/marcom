/** Small pieces every tab of the Integrations page uses. */

import { RotateCw } from "lucide-react";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Connector, ConnectorStatus } from "@/data/enterprise/customerData";
import type { AlertState, ChangeStatus, RunOutcome } from "@/data/enterprise/integrations";
import { fmtStamp } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { IntegrationsEnv } from "./useIntegrationsEnv";

/* Delayed is machine lateness, so it is blue: amber is only ever a waiting person. */
const STATUS_TONE: Record<ConnectorStatus, string> = { Healthy: "On track", Delayed: "In progress", Failed: "Failed" };

export function ConnectorStatusBadge({ status }: { status: ConnectorStatus }) {
  return <StatusBadge status={STATUS_TONE[status]}>{status}</StatusBadge>;
}

const CHANGE_TONE: Record<ChangeStatus, string> = {
  "Pending approval": "In approval",
  Deployed: "Approved",
  Rejected: "Rejected",
  Withdrawn: "Withdrawn",
};

export function ChangeStatusBadge({ status }: { status: ChangeStatus }) {
  return <StatusBadge status={CHANGE_TONE[status]}>{status}</StatusBadge>;
}

/* An unread alert waits on its owner, so it is amber. */
const ALERT_TONE: Record<AlertState, string> = {
  "Not raised": "Draft",
  "No owner to alert": "Blocked",
  Due: "Queued",
  Sent: "At risk",
  Read: "Archived",
};

export function AlertBadge({ state }: { state: AlertState }) {
  return <StatusBadge status={ALERT_TONE[state]}>{state}</StatusBadge>;
}

export function RunOutcomeBadge({ outcome }: { outcome: RunOutcome }) {
  return <StatusBadge status={outcome === "Failed" ? "Failed" : "Succeeded"}>{outcome}</StatusBadge>;
}

export function ConnectorPicker(props: {
  connectors: readonly Connector[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <Select value={props.value} onValueChange={props.onChange}>
      <SelectTrigger className="h-8 w-64" aria-label="Connector"><SelectValue placeholder="Choose a connector" /></SelectTrigger>
      <SelectContent>
        {props.connectors.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/** Global convention: a failed integration shows its last good sync and a retry button. */
export function FailureNotice({ env, connector }: { env: IntegrationsEnv; connector: Connector }) {
  const failed = connector.status === "Failed";
  const blockers = env.retryBlockersFor(connector);
  const error = env.lastErrorFor(connector);
  return (
    <div
      data-testid="failure-notice"
      className={cn(
        "flex flex-wrap items-start justify-between gap-3 rounded-md border p-3 text-sm",
        failed ? "border-destructive/30 bg-destructive/5" : "border-info/30 bg-info/5",
      )}
    >
      <div className="min-w-0 space-y-0.5">
        <p className="font-medium">{connector.name} {failed ? "failed" : "is delayed"}</p>
        <p>Last successful sync: {fmtStamp(connector.lastSuccessAt)} UTC</p>
        {error && <p className="text-xs text-muted-foreground">{error}</p>}
        {blockers[0] && <p className="text-xs text-muted-foreground">{blockers[0]}</p>}
      </div>
      <Button size="sm" variant={failed ? "default" : "outline"} disabled={blockers.length > 0} onClick={() => env.write.retry(connector)}>
        <RotateCw className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Retry
      </Button>
    </div>
  );
}
