/** Small pieces every tab of the lifecycle automation page uses. */

import type { ReactNode } from "react";
import { TriangleAlert } from "lucide-react";

import { Masked } from "@/components/marcomm/Masked";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Badge } from "@/components/ui/badge";
import type { SlaState, TriggerStatus } from "@/data/enterprise/automation";
import type { Connector, ConnectorStatus, LifecycleStageName } from "@/data/enterprise/customerData";
import type { BusinessModel } from "@/data/enterprise";
import { fmtStamp } from "@/lib/format";
import { cn } from "@/lib/utils";
import { SLA_TONE, TRIGGER_TONE } from "./tones";

export { ErrorSummary, Field, PickList, SimulatedChip } from "@/components/programs/shared";

export function TriggerStatusBadge({ status }: { status: TriggerStatus }) {
  return <StatusBadge status={TRIGGER_TONE[status]}>{status}</StatusBadge>;
}

/* A slow feed is a machine's problem, so delayed is blue, never amber. */
const CONNECTOR_TONE: Record<ConnectorStatus, string> = { Healthy: "Completed", Delayed: "In progress", Failed: "Failed" };

export function ConnectorBadge({ status }: { status: ConnectorStatus }) {
  return <StatusBadge status={CONNECTOR_TONE[status]}>{status}</StatusBadge>;
}

/** The state of a feed, with the last good sync when it is not healthy. */
export function ConnectorState({ connector }: { connector?: Connector }) {
  if (!connector) return <span className="text-xs text-destructive">Source missing</span>;
  return (
    <div className="space-y-0.5">
      <div className="flex flex-wrap items-center gap-1">
        <span>{connector.name}</span>
        <ConnectorBadge status={connector.status} />
      </div>
      {connector.status !== "Healthy" && (
        <p className="text-xs text-muted-foreground">Last good sync {fmtStamp(connector.lastSuccessAt)} UTC</p>
      )}
    </div>
  );
}

export function SlaBadge({ state }: { state: SlaState }) {
  return <StatusBadge status={SLA_TONE[state]}>{state}</StatusBadge>;
}

export function StageBadge({ stage }: { stage: LifecycleStageName }) {
  return <Badge variant="outline" className="font-normal">{stage}</Badge>;
}

export function ModelBadge({ model }: { model: BusinessModel }) {
  return <Badge variant="outline" className="font-normal text-muted-foreground">{model === "mixed" ? "Mixed" : model}</Badge>;
}

/** FR-X4.04. Only the masked text reaches the DOM. */
export function MaskedValue({ value, masked }: { value: string; masked: boolean }) {
  return <Masked value={value} locked={masked} />;
}

/** A lead's name, red once its SLA is breached. */
export function LeadName({ name, state }: { name: string; state?: SlaState }) {
  const breached = state === "Breached";
  return <span className={cn(breached && "font-medium text-destructive")} data-sla={state}>{name}</span>;
}

/** Needs a person to act, so amber. */
export function WarningNote({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div role="status" data-testid={testId} className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning/10 p-3 text-xs">
      <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
      <div className="space-y-1">{children}</div>
    </div>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="text-sm font-medium">{children}</h2>;
}
