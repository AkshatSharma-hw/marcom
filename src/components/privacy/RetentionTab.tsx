/**
 * FR-X1.05. The rules, the job and its log. The rule itself is `runRetention`;
 * this holds the button that stands in for the schedule.
 */

import { useState } from "react";
import { Archive, Play } from "lucide-react";
import { toast } from "sonner";

import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { GanttChart, type GanttGroup } from "@/components/platform/GanttChart";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import { ganttTone } from "@/components/platform/tones";
import { DataList, type Column } from "@/components/programs/DataList";
import { SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import {
  canRunRetention, isPastRetention, personName, policyStatuses, retentionExpiry, retentionOwnerLine,
  retentionPreview, retentionRunNotices, startRetentionRun, type PolicyStatus, type RetentionRecord, type RetentionRun,
} from "@/data/enterprise/privacy";
import type { Notification } from "@/data/types";
import { getSeedDB } from "@/data/seed";
import { useCollection } from "@/store/DataStore";
import { daysAfter } from "@/lib/demoClock";
import { fmtDate, fmtStamp, plural } from "@/lib/format";
import { SimulatedClock } from "./shared";
import type { PrivacyEnv } from "./usePrivacyEnv";

const POLICY_COLUMNS: Column<PolicyStatus>[] = [
  { key: "type", label: "Data type", cell: (p) => p.dataType, sort: (p) => p.dataType, csv: (p) => p.dataType },
  { key: "period", label: "Retention", right: true, cell: (p) => `${p.periodDays} days`, sort: (p) => p.periodDays, csv: (p) => p.periodDays },
  { key: "action", label: "At expiry", cell: (p) => p.action, sort: (p) => p.action, csv: (p) => p.action },
  { key: "held", label: "Held", right: true, cell: (p) => p.held, sort: (p) => p.held, csv: (p) => p.held },
  { key: "past", label: "Past retention", right: true, cell: (p) => p.pastRetention, sort: (p) => p.pastRetention, csv: (p) => p.pastRetention },
  { key: "next", label: "Next expiry", cell: (p) => (p.nextExpiry ? fmtDate(p.nextExpiry) : "None"), sort: (p) => p.nextExpiry ?? "", csv: (p) => p.nextExpiry ?? "" },
];

const RUN_COLUMNS: Column<RetentionRun>[] = [
  { key: "id", label: "Run", cell: (r) => <span className="font-mono text-xs">{r.id}</span>, sort: (r) => r.id, csv: (r) => r.id },
  { key: "at", label: "Ran at", cell: (r) => <span className="whitespace-nowrap tabular-nums">{fmtStamp(r.ranAt)} UTC</span>, sort: (r) => r.ranAt, csv: (r) => r.ranAt },
  { key: "by", label: "Ran by", cell: (r) => r.ranBy, sort: (r) => r.ranBy, csv: (r) => r.ranBy },
  { key: "scanned", label: "Scanned", right: true, cell: (r) => r.scanned, sort: (r) => r.scanned, csv: (r) => r.scanned },
  { key: "deleted", label: "Deleted", right: true, cell: (r) => r.deleted, sort: (r) => r.deleted, csv: (r) => r.deleted },
  { key: "anon", label: "Anonymised", right: true, cell: (r) => r.anonymised, sort: (r) => r.anonymised, csv: (r) => r.anonymised },
  { key: "kept", label: "Output", right: true, cell: (r) => r.kept, sort: (r) => r.kept, csv: (r) => r.kept },
  /* XC-004: the DPO's note from the confirm stays on the run. */
  { key: "note", label: "Note", cell: (r) => <span className="text-xs text-muted-foreground">{r.note ?? ""}</span>, csv: (r) => r.note ?? "" },
];

interface HeldRow extends RetentionRecord {
  dataType: string;
  expiresOn: string;
  past: boolean;
  person: string;
}

/* The same two words and colours as the State column of the records list. */
const stateWord = (past: boolean): string => (past ? "Past retention" : "Within retention");
const stateTone = (past: boolean) => ganttTone(past ? "Expired" : "In use");

type TimelineWindow = "near" | "year" | "all";

const WINDOWS: readonly { value: TimelineWindow; label: string }[] = [
  { value: "near", label: "6 months" },
  { value: "year", label: "2 years" },
  { value: "all", label: "All" },
];

/** Days either side of the simulated today that each window shows. */
const WINDOW_DAYS: Record<Exclude<TimelineWindow, "all">, number> = { near: 91, year: 365 };

export function RetentionTab({ env }: { env: PrivacyEnv }) {
  const { seed, clock, retentionRecords, retentionRuns, names, role } = env;
  const [timelineWindow, setTimelineWindow] = useState<TimelineWindow>("near");
  const [confirming, setConfirming] = useState(false);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const allowed = canRunRetention(role);
  const ownerLine = retentionOwnerLine(env.db.stakeholders);
  /* PRIV-002. The run as a dry run, read before the DPO says Run. */
  const preview = retentionPreview(retentionRecords.records, seed.policies, clock.nowMs);
  const people = new Map(env.input.individuals.map((p) => [p.id, p]));

  const held: HeldRow[] = env.scopedRetention.flatMap((record) => {
    const policy = seed.policies.find((p) => p.id === record.policyId);
    if (!policy) return [];
    return [{
      ...record,
      dataType: policy.dataType,
      expiresOn: retentionExpiry(record, policy),
      past: isPastRetention(record, policy, clock.nowMs),
      person: personName(people.get(record.individualId)),
    }];
  });

  const heldColumns: Column<HeldRow>[] = [
    { key: "id", label: "Record", cell: (r) => <span className="font-mono text-xs">{r.id}</span>, sort: (r) => r.id, csv: (r) => r.id },
    { key: "type", label: "Data type", cell: (r) => r.dataType, sort: (r) => r.dataType, csv: (r) => r.dataType },
    { key: "brand", label: "Brand", cell: (r) => names.brandName(r.brandId), sort: (r) => names.brandName(r.brandId), csv: (r) => names.brandName(r.brandId) },
    { key: "market", label: "Market", cell: (r) => names.marketName(r.market), sort: (r) => names.marketName(r.market), csv: (r) => names.marketName(r.market) },
    { key: "person", label: "Person", cell: (r) => r.person, sort: (r) => r.person, csv: (r) => r.person },
    { key: "created", label: "Created", cell: (r) => fmtDate(r.createdOn), sort: (r) => r.createdOn, csv: (r) => r.createdOn },
    { key: "expires", label: "Expires", cell: (r) => fmtDate(r.expiresOn), sort: (r) => r.expiresOn, csv: (r) => r.expiresOn },
    {
      key: "state",
      label: "State",
      sort: (r) => (r.past ? 1 : 0),
      csv: (r) => stateWord(r.past),
      cell: (r) => <StatusBadge status={r.past ? "Expired" : "In use"}>{stateWord(r.past)}</StatusBadge>,
    },
  ];

  const run = (note: string) => {
    setConfirming(false);
    const start = startRetentionRun({
      role,
      records: retentionRecords.records,
      policies: seed.policies,
      nowMs: clock.nowMs,
      ranAt: clock.nowIso,
      ranBy: env.me?.name ?? role,
      stakeholders: env.db.stakeholders,
      note: note || undefined,
    });
    if (start.ok === false) {
      toast.error(start.reason);
      return;
    }
    start.result.removed.forEach((record) => retentionRecords.removeFrom(record.id));
    const id = retentionRuns.createIn(start.log, "RRN-");
    /* PRIV-002, XC-001. The Platform Admin and the head of brand hear of it. */
    for (const notice of retentionRunNotices({ run: { ...start.log, id }, actorId: env.me?.id, stakeholders: env.db.stakeholders })) {
      notifications.createIn(notice);
    }
    toast.success(`Run ${id}: ${plural(start.result.removed.length, "record")} removed`);
  };

  const runs = [...retentionRuns.records].sort((a, b) => (a.ranAt < b.ranAt ? 1 : -1));
  const statuses = policyStatuses(env.scopedRetention, seed.policies, clock.nowMs);

  /* Each held record from the day it was created to the day its rule expires
     it, against the simulated today. The job's runs sit on a row of their own. */
  const pastCount = held.filter((r) => r.past).length;
  const dates = [...held.flatMap((r) => [r.createdOn, r.expiresOn]), ...runs.map((r) => r.ranAt.slice(0, 10)), clock.today].sort();
  const windowStart = timelineWindow === "all" ? dates[0] : daysAfter(clock.today, -WINDOW_DAYS[timelineWindow]);
  const windowEnd = timelineWindow === "all" ? dates[dates.length - 1] : daysAfter(clock.today, WINDOW_DAYS[timelineWindow]);
  const timeline: GanttGroup[] = [
    {
      id: "job",
      label: "Job runs",
      summary: plural(runs.length, "run"),
      rows: [{
        id: "runs",
        label: "Retention job runs",
        sub: runs[0] ? `Last ran ${fmtDate(runs[0].ranAt)}` : "Not run yet",
        bars: [],
        milestones: runs.map((r) => ({
          id: r.id,
          date: r.ranAt,
          label: `${r.id}: ${plural(r.deleted + r.anonymised, "record")} removed of ${r.scanned} scanned`,
          tone: "info" as const,
        })),
      }],
    },
    ...statuses.flatMap((policy) => {
      const mine = held.filter((r) => r.policyId === policy.id);
      if (mine.length === 0) return [];
      return [{
        id: policy.id,
        label: policy.dataType,
        summary: `${policy.periodDays} days, then ${policy.action.toLowerCase()} · ${policy.held} held · ${policy.pastRetention} past retention`,
        rows: mine.map((r) => ({
          id: r.id,
          label: <span className="font-mono">{r.id}</span>,
          sub: `${names.brandName(r.brandId)} · ${names.marketName(r.market)}`,
          bars: [{
            id: r.id,
            start: r.createdOn,
            end: r.expiresOn,
            label: stateWord(r.past),
            tone: stateTone(r.past),
            detail: `${r.id}, ${r.dataType}`,
          }],
        })),
      }];
    }),
  ];

  return (
    <div className="space-y-4">
      <SimulatedClock env={env} />

      <Card>
        <CardHeading
          title="Retention rules"
          description="How long each data type is kept, what happens at expiry, and what is held under it in this scope."
          right={
            <>
              <CountChip className="shrink-0">{plural(statuses.length, "rule")}</CountChip>
            </>
          }
          className="pb-2"
        />
        <CardContent>
          <DataList
            id="privacy-retention-rules"
            rows={statuses}
            columns={POLICY_COLUMNS}
            text={(p) => `${p.dataType} ${p.action}`}
            empty={<EmptyState icon={Archive} title="No retention rules" hint="Each data type needs a retention period." />}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeading
          title="Scheduled job"
          beside={
            <>
              <SimulatedChip>Simulated run</SimulatedChip>
            </>
          }
          description="In production this runs on a schedule. Here the button stands in for it. It covers every brand you hold, whatever the active scope, and removes only local records."
          className="pb-2"
        />
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            {allowed ? (
              <Button size="sm" onClick={() => setConfirming(true)}>
                <Play className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Run retention job
              </Button>
            ) : (
              <span className="text-xs text-muted-foreground">{ownerLine}</span>
            )}
          </div>
          <DecisionConfirm
            open={confirming}
            verb="Run"
            object="retention job"
            consequence={preview.text}
            blocked={preview.blocked}
            destructive
            onConfirm={run}
            onCancel={() => setConfirming(false)}
          />
          <DataList
            id="privacy-retention-runs"
            rows={runs}
            columns={RUN_COLUMNS}
            text={(r) => `${r.id} ${r.ranBy}`}
            empty={<EmptyState icon={Archive} title="The job has not run" hint="Each run logs what it scanned and removed." />}
          />
        </CardContent>
      </Card>

      {held.length > 0 && (
        <Card>
          <CardHeading
            title="Retention timeline"
            description="Each bar runs from the day a record was created to the day its rule expires it. A bar that ends left of the line is past retention and leaves at the next run."
            right={
              <>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <CountChip>{held.length} held · {pastCount} past retention</CountChip>
                  <SegmentedToggle label="Timeline window" options={WINDOWS} value={timelineWindow} onChange={(value) => setTimelineWindow(value)} />
                </div>
              </>
            }
            className="pb-2"
          />
          <CardContent>
            <GanttChart
              label="Retention of held records"
              rowHeader="Record"
              start={windowStart}
              end={windowEnd}
              today={clock.today}
              groups={timeline}
              legend={[
                { label: stateWord(false), tone: stateTone(false) },
                { label: stateWord(true), tone: stateTone(true) },
                { label: "Run of the retention job", tone: "info" },
              ]}
            />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeading
          title="Records held"
          description="What the next run reads in this scope. The run also covers records outside this scope. A record past retention leaves this list when the job runs, and is absent from that run's output."
          className="pb-2"
        />
        <CardContent>
          <DataList
            id="privacy-retention-held"
            rows={held}
            columns={heldColumns}
            text={(r) => `${r.id} ${r.dataType} ${names.brandName(r.brandId)} ${r.person}`}
            statusOf={(r) => (r.past ? "Past retention" : "Within retention")}
            statusLabel="states"
            empty={<EmptyState icon={Archive} title="Nothing held in this scope" hint="This list shows records under a retention rule." />}
          />
        </CardContent>
      </Card>
    </div>
  );
}
