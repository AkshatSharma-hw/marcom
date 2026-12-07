/** Small pieces every tab of the page uses. */

import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import type { SegmentSize, TestState } from "@/data/enterprise/stp";
import { fmtCompact } from "@/lib/format";

/** A computed figure and a seeded one are not the same claim, so each says which it is. */
export function SizeCell({ size }: { size: SegmentSize }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1" title={size.note}>
      <span className="tabular-nums">{size.count === null ? "Unknown" : fmtCompact(size.count)}</span>
      <SizeSourceBadge size={size} />
    </span>
  );
}

export function SizeSourceBadge({ size }: { size: SegmentSize }) {
  return (
    <Badge
      variant="outline"
      className={size.source === "Computed" ? "border-primary/40 font-normal text-primary" : "border-dashed font-normal text-muted-foreground"}
    >
      {size.source}
    </Badge>
  );
}

export function SimulatedBadge() {
  return <Badge variant="outline" className="border-dashed font-normal text-muted-foreground">Simulated</Badge>;
}

/* A test run by a process is blue, not amber: no person is holding it up. */
const TEST_TONE: Record<TestState, string> = {
  "Not tested": "Draft",
  "Awaiting result": "Running",
  Passed: "Completed",
  Failed: "Failed",
};

export function TestBadge({ state }: { state: TestState }) {
  return <StatusBadge status={TEST_TONE[state]}>{state}</StatusBadge>;
}
