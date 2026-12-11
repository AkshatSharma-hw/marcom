/** Small pieces every tab of the privacy page uses. */


import { Masked } from "@/components/marcomm/Masked";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import type { ConsentState, MaskableValue, RequestStatus, RequestTimer, TimerState } from "@/data/enterprise/privacy";
import { fmtDate } from "@/lib/format";
import type { PrivacyEnv } from "./usePrivacyEnv";

/* The badge's tone map is fixed, so each state borrows the status with its meaning. */
const CONSENT_TONE: Record<ConsentState, string> = {
  Valid: "Approved",
  "Not valid": "Failed",
  Withdrawn: "Withdrawn",
  "Not given": "Draft",
};

export function ConsentStateBadge({ state }: { state: ConsentState }) {
  return <StatusBadge status={CONSENT_TONE[state]}>{state}</StatusBadge>;
}

export function GateBadge({ allowed }: { allowed: boolean }) {
  return <StatusBadge status={allowed ? "Approved" : "Blocked"}>{allowed ? "Allowed" : "Blocked"}</StatusBadge>;
}

/* Amber waits on a person, red is a breach: the two the taxonomy never bends. */
const TIMER_TONE: Record<TimerState, string> = {
  "Within deadline": "In progress",
  "Near deadline": "At risk",
  Overdue: "SLA breached",
  Closed: "Completed",
};

export function TimerBadge({ timer, status }: { timer: RequestTimer; status: RequestStatus }) {
  if (status === "Refused") return <StatusBadge status="Archived">Refused</StatusBadge>;
  return <StatusBadge status={TIMER_TONE[timer.state]}>{timer.state === "Closed" ? status : timer.state}</StatusBadge>;
}

/** FR-X4.04: only the masked string reaches the DOM, and it cannot be selected. */
export function MaskedText({ value }: { value: MaskableValue }) {
  if (!value.text) return <span className="text-muted-foreground">Not held</span>;
  return <Masked value={value.text} locked={value.masked} />;
}

/** The date the timers are read against. ADMIN-002: it moves only from Administration > Demo controls. */
export function SimulatedClock({ env }: { env: PrivacyEnv }) {
  const { today } = env.clock;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed p-2 text-xs text-muted-foreground" data-testid="simulated-clock">
      <span>Timers read against {fmtDate(today)}.</span>
    </div>
  );
}
