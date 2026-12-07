/**
 * Steps a run forward over real profiles. The clock never moves, so this control
 * stands in for time passing. No message is sent: each decision writes a ledger row.
 */

import { useState } from "react";
import { FastForward, Hourglass, Users } from "lucide-react";
import { toast } from "sonner";

import { FilteredEmpty, OpenRowButton } from "@/components/automation/detailKit";
import { filterTone } from "@/components/platform/tones";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  SENT, SIMULATE_DAY_OPTIONS, SKIPPED_CAP, SKIPPED_CONSENT, accountEventLabel, dateOfDay, isoOfDay, simulateBlockers,
  waitingAccounts, type JourneyPosition, type OrchestrationJourney, type PositionState, type SimulationResult,
  type WaitingAccount,
} from "@/data/enterprise/orchestration";
import { fmtDateShort, plural } from "@/lib/format";
import { PositionDetailSheet } from "./PositionDetailSheet";
import { MaskedValue, Note, PositionBadge, RoleNote, SectionTitle, SimulatedChip, Stat } from "./shared";
import { POSITION_TONE } from "./tones";
import type { OrchestrationEnv } from "./useOrchestrationEnv";

type Row = JourneyPosition & { id: string };

const STATES = Object.keys(POSITION_TONE) as PositionState[];
type StateFilter = "all" | PositionState;

function summary(result: SimulationResult): string {
  const count = (outcome: string): number => result.entries.filter((e) => e.outcome === outcome).length;
  return `${count(SENT)} passed, ${count(SKIPPED_CONSENT)} consent skips, ${count(SKIPPED_CAP)} cap skips. Nothing was sent.`;
}

export function SimulateTab({ env, journey }: { env: OrchestrationEnv; journey: OrchestrationJourney }) {
  const [days, setDays] = useState("1");
  const [state, setState] = useState<StateFilter>("all");
  const [openId, setOpenId] = useState("");
  const run = env.runOf(journey.id);
  const blockers = simulateBlockers(journey);
  const unit = env.unitOf(journey);
  const stepLabel = (id: string): string => journey.steps.find((s) => s.id === id)?.label ?? "Not in a step";

  if (!run) {
    return (
      <EmptyState
        icon={Users}
        title="This journey has not launched"
        hint="A simulated run steps real profiles through a live journey. Activate it first."
      />
    );
  }

  const inRegion = (p: JourneyPosition): boolean => !env.scope.regionId || p.regionId === env.scope.regionId;
  const positions = run.positions.filter(inRegion);
  const rows: Row[] = positions.map((p) => ({ ...p, id: p.individualId }));
  const shown = state === "all" ? rows : rows.filter((p) => p.state === state);
  /* Read from the live run by id, so the sheet follows the next simulated day. */
  const opened = positions.find((p) => p.individualId === openId);
  const waiting = waitingAccounts(journey, positions);
  const daysInStep = (p: JourneyPosition): number => run.day - (p.visits[p.visits.length - 1]?.inDay ?? p.enteredDay);

  const step = () => {
    const result = env.simulate(journey, Number(days));
    if (result) toast.success(`Simulated to ${fmtDateShort(isoOfDay(result.run.day))}. ${summary(result)}`);
  };

  const record = (row: WaitingAccount) => {
    const result = env.recordAccountEvent(journey, {
      accountId: row.accountId,
      brandId: journey.brandId,
      eventTypeId: row.eventTypeId,
      at: isoOfDay(run.day),
      recordedByStakeholderId: env.actorId,
    });
    if (result) toast.success(`${accountEventLabel(row.eventTypeId)} recorded for ${env.accountName(row.accountId)}. ${plural(row.profiles, "profile")} resumed.`);
  };

  const columns: Column<Row>[] = [
    { key: "name", label: "Profile", sort: (p) => env.profileText(p.individualId).name, csv: (p) => env.profileText(p.individualId).name, cell: (p) => env.profileText(p.individualId).name },
    { key: "email", label: "Email", csv: (p) => env.profileText(p.individualId).email, cell: (p) => <MaskedValue value={env.profileText(p.individualId).email} masked={env.emailMasked} /> },
    { key: "account", label: "Account", sort: (p) => env.accountName(p.accountId), csv: (p) => env.accountName(p.accountId), cell: (p) => env.accountName(p.accountId) },
    { key: "persona", label: "Persona", sort: (p) => env.personaName(p.personaId), csv: (p) => env.personaName(p.personaId), cell: (p) => env.personaName(p.personaId) },
    { key: "region", label: "Region", sort: (p) => env.regionName(p.regionId), csv: (p) => env.regionName(p.regionId), cell: (p) => env.regionName(p.regionId) },
    { key: "arm", label: "Arm", sort: (p) => p.arm, csv: (p) => p.arm, cell: (p) => p.arm },
    { key: "step", label: "Step", sort: (p) => stepLabel(p.stepId), csv: (p) => stepLabel(p.stepId), cell: (p) => stepLabel(p.stepId) },
    { key: "state", label: "State", sort: (p) => p.state, csv: (p) => p.state, cell: (p) => <PositionBadge state={p.state} /> },
    { key: "days", label: "Days in step", right: true, sort: daysInStep, csv: daysInStep, cell: daysInStep },
    { key: "sends", label: "Passed sends", right: true, sort: (p) => p.sends, csv: (p) => p.sends, cell: (p) => p.sends },
    {
      key: "details",
      label: "Details",
      cell: (p) => (
        <OpenRowButton label={`Open the route of ${env.profileText(p.individualId).name}`} onClick={() => setOpenId(p.individualId)} />
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-3 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <SimulatedChip>Simulated: no message is sent</SimulatedChip>
            <span className="text-sm" data-testid="simulated-date">Simulated date {fmtDateShort(dateOfDay(run.day))}</span>
            {env.canEditJourney(journey) && (
              <>
                <Select value={days} onValueChange={setDays}>
                  <SelectTrigger className="h-8 w-28" aria-label="Days to simulate"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {SIMULATE_DAY_OPTIONS.map((d) => <SelectItem key={d} value={String(d)}>{plural(d, "day")}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Button size="sm" disabled={blockers.length > 0} onClick={step}>
                  <FastForward className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Simulate {plural(Number(days), "day")}
                </Button>
              </>
            )}
          </div>
          {blockers.map((text) => <p key={text} className="text-xs text-muted-foreground">{text}</p>)}
          <RoleNote env={env} />
          <Note>
            Each simulated day admits new entrants, moves real profiles on, and takes every message through consent and the frequency
            cap. Time passes for the whole brand, so all of {env.brandName(journey.brandId)}'s active journeys step together: a cap
            counts a profile's messages across them. Each decision writes to the send ledger and the privacy enforcement log.
          </Note>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <Stat label="Entered" value={positions.length} />
            <Stat label="In steps" value={positions.filter((p) => p.state === "In step").length} />
            <Stat label="Waiting on event" value={positions.filter((p) => p.state === "Waiting on event").length} testId="waiting-count" />
            <Stat label="Completed" value={positions.filter((p) => p.state === "Completed").length} />
            <Stat label={`Held out, chosen per ${unit}`} value={positions.filter((p) => p.state === "Held out").length} />
          </div>
        </CardContent>
      </Card>

      {journey.steps.some((s) => s.kind === "event-wait") && (
        <div className="space-y-1">
          <SectionTitle>Paused on an account event</SectionTitle>
          <Note>These profiles stay in their step however many days pass. They resume when the event is recorded for their account.</Note>
          {waiting.length === 0 ? (
            <div className="flex items-center gap-2 rounded-md border border-dashed p-3 text-xs text-muted-foreground">
              <Hourglass className="h-3.5 w-3.5" aria-hidden="true" /> No account is waiting on an event right now.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table data-testid="waiting-accounts">
                <TableHeader>
                  <TableRow>
                    <TableHead>Account</TableHead>
                    <TableHead>Step</TableHead>
                    <TableHead>Waiting for</TableHead>
                    <TableHead>Since</TableHead>
                    <TableHead className="text-right">Profiles</TableHead>
                    <TableHead>Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {waiting.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>{env.accountName(row.accountId)}</TableCell>
                      <TableCell>{row.stepLabel}</TableCell>
                      <TableCell>{accountEventLabel(row.eventTypeId)}</TableCell>
                      <TableCell>{fmtDateShort(dateOfDay(row.sinceDay))}</TableCell>
                      <TableCell className="text-right tabular-nums">{row.profiles}</TableCell>
                      <TableCell>
                        {env.canEditJourney(journey) ? (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={blockers.length > 0}
                            aria-label={`Record event for ${env.accountName(row.accountId)}`}
                            onClick={() => record(row)}
                          >
                            Record event (simulated)
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">Read only</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      )}

      <div className="space-y-1">
        <SectionTitle>Profiles in this journey</SectionTitle>
        {rows.length > 0 && (
          <StatusFilterCards<StateFilter>
            label="Filter profiles by state"
            value={state}
            onChange={setState}
            options={[
              { value: "all", label: "All profiles", count: rows.length },
              ...STATES.map((value) => ({
                value,
                label: value,
                count: rows.filter((p) => p.state === value).length,
                // The card takes the colour of the position pill beside each row.
                tone: filterTone(POSITION_TONE[value]),
              })),
            ]}
          />
        )}
        <DataList
          id="orchestration-positions"
          rows={shown}
          outside={{ total: rows.length, active: state !== "all", onClear: () => setState("all") }}
          columns={columns}
          text={(p) => `${env.profileText(p.individualId).name} ${stepLabel(p.stepId)}`}
          statusOf={(p) => p.state}
          statusLabel="states"
          defaultHidden={["email", "persona", "region"]}
          empty={
            rows.length > 0 ? (
              <FilteredEmpty onClear={() => setState("all")}>No profile in this journey is {state.toLowerCase()}.</FilteredEmpty>
            ) : (
              <EmptyState icon={Users} title="No profile has entered yet" hint="Simulate a day to admit the first entrants." action={env.canEditJourney(journey) && blockers.length === 0 ? { label: "Admit the first entrants", onClick: () => env.simulate(journey, 1) } : undefined} />
            )
          }
        />
      </div>
      {opened && (
        <PositionDetailSheet env={env} journey={journey} run={run} position={opened} onClose={() => setOpenId("")} />
      )}
    </div>
  );
}
