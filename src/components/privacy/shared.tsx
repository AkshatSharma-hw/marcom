/** Small pieces every tab of the privacy page uses. */


import { Masked } from "@/components/marcomm/Masked";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import type { ConsentState, MaskableValue, RequestStatus, RequestTimer, TimerState } from "@/data/enterprise/privacy";
import { fmtDate, plural } from "@/lib/format";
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

/** The demo clock never moves, so this is the only way time passes on the page. */
export function SimulatedClock({ env }: { env: PrivacyEnv }) {
  const { today, dayOffset } = env.clock;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed p-2 text-xs text-muted-foreground" data-testid="simulated-clock">
      <SimulatedChip>Simulated clock</SimulatedChip>
      <span>
        Demo date {fmtDate(today)}
        {dayOffset > 0 ? `, ${plural(dayOffset, "day")} on from today` : ""}. Timers only move when you press this.
      </span>
      <Button size="sm" variant="outline" className="ml-auto" onClick={env.advanceDay}>Simulate one day passing</Button>
      {dayOffset > 0 && <Button size="sm" variant="ghost" onClick={env.resetClock}>Reset clock</Button>}
    </div>
  );
}
