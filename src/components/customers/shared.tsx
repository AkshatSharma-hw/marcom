/** Small pieces the Customer data tabs share. */

import type { ReactNode } from "react";

import { Masked } from "@/components/marcomm/Masked";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import type { ConnectorStatus } from "@/data/enterprise/customerData";
import type { AudienceStatus, MergeState, SyncStatus } from "@/data/enterprise/customers";

/** A restricted value, through the one mask. */
export function RestrictedValue({ text, locked }: { text: string; locked: boolean }) {
  return <Masked value={text} locked={locked} />;
}

export function Panel(props: { title: string; note?: ReactNode; action?: ReactNode; children: ReactNode; testId?: string; icon?: ReactNode }) {
  return (
    <Card data-testid={props.testId}>
      <CardHeading title={props.title} description={props.note} right={props.action} icon={props.icon} className="pb-2" />
      <CardContent className="p-4 pt-2">{props.children}</CardContent>
    </Card>
  );
}

/* Late is the machine's problem until a person has to act, so delayed stays blue. */
const SOURCE_TONE: Record<ConnectorStatus, string> = { Healthy: "On track", Delayed: "Queued", Failed: "Failed" };

export function SourceBadge({ status }: { status: ConnectorStatus }) {
  return <StatusBadge status={SOURCE_TONE[status]}>{status}</StatusBadge>;
}

/* `Active` is the crisis word in the shared tone map, so it borrows `Live`. */
const AUDIENCE_TONE: Record<AudienceStatus, string> = { Draft: "Draft", Active: "Live" };

export function AudienceBadge({ status }: { status: AudienceStatus }) {
  return <StatusBadge status={AUDIENCE_TONE[status]}>{status}</StatusBadge>;
}

const SYNC_TONE: Record<SyncStatus | "Not run", string> = { Completed: "Completed", Failed: "Failed", "Not run": "Draft" };

export function SyncBadge({ status }: { status: SyncStatus | "Not run" }) {
  return <StatusBadge status={SYNC_TONE[status]}>{status}</StatusBadge>;
}

const MERGE_TONE: Record<MergeState, string> = { Reversible: "On track", "Window closed": "Archived", Reversed: "Withdrawn" };

export function MergeBadge({ state }: { state: MergeState }) {
  return <StatusBadge status={MERGE_TONE[state]}>{state}</StatusBadge>;
}

export function ConsentBadge({ allowed }: { allowed: boolean }) {
  return <StatusBadge status={allowed ? "Approved" : "Withdrawn"}>{allowed ? "Allowed" : "Not allowed"}</StatusBadge>;
}
