/** Small pieces every tab of the attribution page uses. */

import { MaskMark } from "@/components/marcomm/Masked";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { PickList, SimulatedChip } from "@/components/programs/shared";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  NOT_DISTINGUISHABLE, missingSpendWeeks, type ChannelSignal, type MmmInputSet, type MmmRun, type ModelShift,
} from "@/data/enterprise/attribution";
import { fmtMoney } from "@/data/enterprise/accounts";
import { moneyHint } from "@/data/enterprise/channels";
import { exact, inputSetLabel } from "./format";
import type { AttributionEnv } from "./useAttributionEnv";

/**
 * A ChartCard set inside another card: no second border or shadow, and no
 * second run of side padding, so the chart keeps its title, basis and legend
 * while the card around it keeps its own header and grid.
 */
export const INSET_CHART = "border-0 shadow-none [&>div]:px-0 [&>div:first-child]:pt-1 [&>div:last-child]:pb-0";

/** In the reporting currency, with the converted value on hover. */
/** `hidden` is for spend the role may not read: the mask, with no title behind it. */
export function Money({ value, currency, hidden = false }: { value: number; currency: string; hidden?: boolean }) {
  if (hidden) return <MaskMark />;
  return <span title={moneyHint(value, currency)}>{fmtMoney(value, currency)}</span>;
}

/** Awaiting approval waits on a person, so it is amber. */
export function RunStatusBadge({ run }: { run: Pick<MmmRun, "status"> }) {
  if (run.status === "Approved") return <StatusBadge status="Approved">Approved</StatusBadge>;
  if (run.status === "Rejected") return <StatusBadge status="Rejected">Rejected</StatusBadge>;
  if (run.status === "Changes requested") return <StatusBadge status="Changes Requested">Changes requested</StatusBadge>;
  return <StatusBadge status="In Approval">Awaiting approval</StatusBadge>;
}

/** An estimate that says nothing either way is neither good nor bad, so it stays neutral. */
export function SignalBadge({ signal }: { signal: ChannelSignal }) {
  if (signal === NOT_DISTINGUISHABLE) return <Badge variant="outline" className="font-normal" data-testid="signal-zero">{signal}</Badge>;
  return <Badge variant="outline" className={signal === "Positive" ? "font-normal text-success" : "font-normal text-destructive"}>{signal}</Badge>;
}

export function SetStatusBadge({ set }: { set: Pick<MmmInputSet, "channelIds" | "weeks"> }) {
  return missingSpendWeeks(set).length > 0
    ? <StatusBadge status="Blocked">Missing spend weeks</StatusBadge>
    : <StatusBadge status="Completed">Ready to run</StatusBadge>;
}

export function SetPicker(props: { env: AttributionEnv; value: string; onChange: (id: string) => void }) {
  const { env, value, onChange } = props;
  return (
    <PickList
      id="attribution-set"
      label="Input set"
      value={value}
      onChange={onChange}
      options={env.visibleSets.map((s) => ({ value: s.id, label: inputSetLabel(s, env.brandName) }))}
    />
  );
}

export function SimulationNote({ children }: { children: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <SimulatedChip />
      <span>{children}</span>
    </div>
  );
}

/** FR-8.1.01. The before and after for one change of default, channel by channel. */
export function ShiftTable({ shifts }: { shifts: readonly ModelShift[] }) {
  return (
    <div className="overflow-x-auto rounded-md border" data-testid="model-shifts">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Channel</TableHead>
            <TableHead className="text-right">Before</TableHead>
            <TableHead className="text-right">After</TableHead>
            <TableHead className="text-right">Change</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shifts.map((s) => (
            <TableRow key={s.channelId} data-testid="model-shift">
              <TableCell>{s.name}</TableCell>
              <TableCell className="text-right tabular-nums">{exact(s.before)}</TableCell>
              <TableCell className="text-right tabular-nums">{exact(s.after)}</TableCell>
              <TableCell className="text-right tabular-nums">{s.after - s.before >= 0 ? "+" : ""}{exact(s.after - s.before)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

