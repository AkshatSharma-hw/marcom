/**
 * FR-6.2.03. Where every entry in scope stands, the moves the workflow allows and
 * every state change. The clock never moves, so a scheduled publish runs from a
 * labelled control.
 */

import { CalendarClock, GitBranch, History } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import { SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ENTRY_STATES } from "@/data/enterprise/channelCreative";
import { ENTRY_MOVES, logForEntry, type ScheduleRecord, type StateChange } from "@/data/enterprise/dxp";
import { fmtDate, fmtStamp, plural } from "@/lib/format";

import { StateBadge } from "./shared";
import type { DxpActions, DxpEnv } from "./useDxpEnv";

export function WorkflowTab({ env, actions }: { env: DxpEnv; actions: DxpActions }) {
  const runSchedule = (row: ScheduleRecord) => {
    const result = env.publishEntry(row.id);
    if (result.refusal) toast.error(result.refusal);
    else if (result.check) toast.error(`Stayed scheduled. ${result.check.summary.join(" ")}`);
    else if (result.delivered) toast.success(`Version ${result.version} delivered to web and app (simulated)`);
    else toast.error(`Version ${result.version} failed to deliver. The live version has not changed.`);
  };

  const scheduleColumns: Column<ScheduleRecord>[] = [
    {
      key: "entry",
      label: "Entry",
      sort: (r) => env.entryTitle(r.id),
      csv: (r) => env.entryTitle(r.id),
      cell: (r) => <button type="button" className="text-left font-medium text-info hover:underline" onClick={() => actions.openEntry(r.id)}>{env.entryTitle(r.id)}</button>,
    },
    { key: "brand", label: "Brand", sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId), cell: (r) => env.brandName(r.brandId) },
    { key: "date", label: "Publishes on", sort: (r) => r.publishOn, csv: (r) => r.publishOn, cell: (r) => fmtDate(r.publishOn) },
    { key: "by", label: "Scheduled by", sort: (r) => env.personName(r.actorId), csv: (r) => env.personName(r.actorId), cell: (r) => env.personName(r.actorId) },
    {
      key: "run",
      label: "Run",
      cell: (r) => <Button size="sm" variant="outline" className="h-7" aria-label={`Run the scheduled publish for ${env.entryTitle(r.id)}`} onClick={() => runSchedule(r)}>Run scheduled publish</Button>,
    },
  ];

  const logColumns: Column<StateChange>[] = [
    {
      key: "entry",
      label: "Entry",
      sort: (r) => env.entryTitle(r.entryId),
      csv: (r) => env.entryTitle(r.entryId),
      cell: (r) => <button type="button" className="text-left text-info hover:underline" onClick={() => actions.openEntry(r.entryId)}>{env.entryTitle(r.entryId)}</button>,
    },
    { key: "from", label: "From", sort: (r) => r.from, csv: (r) => r.from, cell: (r) => r.from },
    { key: "to", label: "To", sort: (r) => r.to, csv: (r) => r.to, cell: (r) => <StateBadge state={r.to} /> },
    { key: "by", label: "By", sort: (r) => env.personName(r.actorId), csv: (r) => env.personName(r.actorId), cell: (r) => env.personName(r.actorId) },
    { key: "at", label: "When (UTC)", sort: (r) => r.at, csv: (r) => r.at, cell: (r) => fmtStamp(r.at) },
    { key: "note", label: "Note", csv: (r) => r.note, cell: (r) => r.note },
  ];

  return (
    <div className="space-y-4">
      <SectionHeading
        icon={<GitBranch />}
        title="Where entries stand"
        summary={`${plural(env.scopedEntries.length, "entry", "entries")} in scope · ${env.scopedSchedules.length} with a publish date`}
      />
      <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6" data-testid="state-board">
        {ENTRY_STATES.map((state) => {
          const inState = env.scopedEntries.filter((e) => e.state === state);
          return (
            <Card key={state} data-state={state}>
              <CardContent className="space-y-1.5 p-3">
                <div className="flex items-center justify-between gap-2">
                  <StateBadge state={state} />
                  <span className="text-lg font-normal tabular-nums">{inState.length}</span>
                </div>
                <ul className="space-y-0.5">
                  {inState.slice(0, 3).map((entry) => (
                    <li key={entry.id} className="truncate text-xs">
                      <button type="button" className="text-info hover:underline" onClick={() => actions.openEntry(entry.id)}>{entry.title}</button>
                    </li>
                  ))}
                  {inState.length > 3 && <li className="text-xs text-muted-foreground">and {inState.length - 3} more</li>}
                </ul>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeading
          title="Scheduled to publish"
          right={
            <>
              <SimulatedChip>Simulated clock</SimulatedChip>
            </>
          }
          className="pb-2"
        />
        <CardContent className="space-y-2">
          <p className="text-xs text-muted-foreground">The demo clock does not move, so run each publish by hand. It runs the same checks and delivery as publishing now.</p>
          <DataList
            id="dxp-schedules"
            rows={env.scopedSchedules}
            columns={scheduleColumns}
            text={(r) => env.entryTitle(r.id)}
            empty={<EmptyState icon={CalendarClock} title="Approved entries given a publish date appear here." action={{ label: "Go to entries", onClick: () => actions.openTab("entries") }} />}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeading title="Legal moves" className="pb-2" />
        <CardContent>
          <div className="overflow-x-auto rounded-md border">
            <Table data-testid="legal-moves">
              <TableHeader><TableRow><TableHead>From</TableHead><TableHead>Can move to</TableHead></TableRow></TableHeader>
              <TableBody>
                {ENTRY_STATES.map((state) => (
                  <TableRow key={state}>
                    <TableCell><StateBadge state={state} /></TableCell>
                    <TableCell className="text-sm">{ENTRY_MOVES[state].join(", ")}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeading title="State log" className="pb-2" />
        <CardContent>
          <DataList
            id="dxp-log"
            rows={logForEntry(env.scopedLog)}
            columns={logColumns}
            text={(r) => `${env.entryTitle(r.entryId)} ${r.note}`}
            statusOf={(r) => r.to}
            statusLabel="states"
            empty={<EmptyState icon={History} title="Every change of state is logged here." action={{ label: "Go to entries", onClick: () => actions.openTab("entries") }} />}
          />
        </CardContent>
      </Card>
    </div>
  );
}
