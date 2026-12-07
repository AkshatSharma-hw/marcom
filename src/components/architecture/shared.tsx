/** Small pieces every tab of the brand architecture page uses. */

import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Lock } from "lucide-react";

import { Field } from "@/components/programs/shared";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ModelChangeStatus, NamingStatus, VersionStatus } from "@/data/enterprise/architecture";
import type { BusinessModel } from "@/data/enterprise/types";
import { canReachPath, type AppRole } from "@/lib/rbac";

export function BusinessModelTag({ model }: { model: BusinessModel }) {
  return <Badge variant="outline" className="font-normal">{model}</Badge>;
}

/* Review waits on legal, so it is amber. Conflict blocks approval, so it is red. */
const NAMING_TONE: Record<NamingStatus, string> = { Clear: "Completed", Conflict: "Blocked", Review: "In review" };

export function NamingBadge({ status }: { status: NamingStatus }) {
  return <StatusBadge status={NAMING_TONE[status]}>{status}</StatusBadge>;
}

export function VersionBadge({ status, locked }: { status: VersionStatus; locked: boolean }) {
  return (
    <StatusBadge status={status}>
      {locked && <Lock className="mr-1 inline h-3 w-3" aria-hidden="true" />}
      {locked ? "Approved and locked" : status}
    </StatusBadge>
  );
}

const CHANGE_TONE: Record<ModelChangeStatus, string> = {
  "Awaiting approval": "In approval",
  Approved: "Approved",
  Superseded: "Archived",
  Reverted: "Archived",
};

export function ChangeBadge({ status }: { status: ModelChangeStatus }) {
  return <StatusBadge status={CHANGE_TONE[status]}>{status}</StatusBadge>;
}

/** A cross-link a role cannot open reads as plain text rather than a dead link. */
export function GatedLink(props: { role: AppRole; to: string; className?: string; children: ReactNode }) {
  if (!canReachPath(props.role, props.to)) return <span className={props.className}>{props.children}</span>;
  return <Link className={props.className ?? "text-info underline"} to={props.to}>{props.children}</Link>;
}

/** The same pick list as program review, with a read-only state. */
export function PickList(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
  placeholder?: string;
  error?: string;
  hint?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <Field label={props.label} error={props.error}>
      <Select value={props.value} onValueChange={props.onChange} disabled={props.disabled}>
        <SelectTrigger aria-label={props.label} aria-invalid={Boolean(props.error)}>
          <SelectValue placeholder={props.placeholder ?? "Choose"} />
        </SelectTrigger>
        <SelectContent>
          {props.options.map((option) => (
            <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      {props.hint && <p className="text-xs text-muted-foreground">{props.hint}</p>}
    </Field>
  );
}

/** Says why nothing here can be changed, and where to go instead. */
export function LockNotice(props: { reason: string; onOpenVersions?: () => void }) {
  return (
    <div role="status" data-testid="lock-notice" className="flex flex-wrap items-center gap-2 rounded-md border border-warning/30 bg-warning/10 p-3 text-xs">
      <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="flex-1">{props.reason}</span>
      {props.onOpenVersions && (
        <Button variant="outline" size="sm" onClick={props.onOpenVersions}>Open versions</Button>
      )}
    </div>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="text-sm font-medium">{children}</h2>;
}
