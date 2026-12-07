/**
 * AGOV-001. The approval clock's only control, in the Administration demo panel. Moving
 * it escalates every overdue approval for everyone, so it is the Platform Admin's, and it
 * asks first. `moveClock` refuses anyone else, whatever renders this.
 */

import { useState } from "react";
import { FastForward } from "lucide-react";
import { toast } from "sonner";

import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { Button } from "@/components/ui/button";
import {
  APPROVAL_GOV_COLLECTIONS, CLOCK_ID, CLOCK_MOVE_CONSEQUENCE, SIMULATE_STEPS, canMoveClock, clockIso, clockMoveObject, getApprovalGovSeed, moveClock,
  type GovClock,
} from "@/data/enterprise/approvalGov";
import { useHeldCollection } from "@/data/useLiveDB";
import { fmtStamp } from "@/lib/format";
import { useRole } from "@/lib/rbac";
import { SimulatedClockChip } from "./shared";

export function DemoClockControl() {
  const { role } = useRole();
  const clock = useHeldCollection<GovClock>(APPROVAL_GOV_COLLECTIONS.clock, getApprovalGovSeed().clock);
  const [asking, setAsking] = useState<number | null>(null);
  if (!canMoveClock(role)) return null;

  const offsetHours = clock.records[0]?.offsetHours ?? 0;
  const move = (hours: number) => {
    const result = moveClock(role, clock.records, hours);
    if (result.ok === false) return void toast.error(result.reason);
    clock.updateIn(CLOCK_ID, { offsetHours: result.offsetHours });
    toast.success(`Demo clock moved ${hours} hours`, { description: `It reads ${fmtStamp(clockIso([{ offsetHours: result.offsetHours }]))} UTC for everyone.` });
  };

  return (
    <div role="group" aria-label="Demo clock" className="space-y-2 rounded-md border p-3" data-testid="demo-clock-control">
      <div className="flex flex-wrap items-center gap-2">
        <SimulatedClockChip offsetHours={offsetHours} />
        <span className="text-xs text-muted-foreground">
          It reads {fmtStamp(clockIso(clock.records))} UTC for every person. Approval sample windows, reminders and deadlines run on it. It only goes forward.
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {SIMULATE_STEPS.map((hours) => (
          <Button key={hours} size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setAsking(hours)}>
            <FastForward className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Move the clock {hours} hours
          </Button>
        ))}
      </div>
      <DecisionConfirm
        open={asking !== null}
        verb="Move"
        object={clockMoveObject(asking ?? 0)}
        consequence={CLOCK_MOVE_CONSEQUENCE}
        onConfirm={() => {
          const hours = asking;
          setAsking(null);
          if (hours !== null) move(hours);
        }}
        onCancel={() => setAsking(null)}
      />
    </div>
  );
}
