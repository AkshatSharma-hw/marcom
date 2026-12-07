/**
 * One goal, read only: its metric and definition, where it stands against
 * target, the review decisions taken on it, and the requests raised against it.
 *
 * The goals table has room for the name of a metric but not what it means, and
 * the review history sits on another tab. A person asked "why did this target
 * change" needs the goal, its metric's definition and its decisions in one
 * place. Nothing here edits a goal: decisions are recorded on the Quarterly
 * review tab, which is where the reason is required.
 */

import type { ReactNode } from "react";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { Progress } from "@/components/ui/progress";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { kpiUnitLabel, type FocusArea, type Goal, type IntakeRequest, type KpiDefinition } from "@/data/enterprise";
import { goalAttainment } from "@/data/enterprise/strategy";
import { fmtDate, plural } from "@/lib/format";
import { GOAL_TONE, formatKpiValue, pct1 } from "./goalShared";

/** The same colours the intake list gives a request status. */
const REQUEST_TONE: Record<IntakeRequest["status"], string> = { Draft: "Draft", Submitted: "In Review", Approved: "Approved", Declined: "Rejected" };

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm">{children}</dd>
    </div>
  );
}

function Section({ title, chip, children }: { title: string; chip?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{title}</h3>
        {chip}
      </div>
      {children}
    </section>
  );
}

export function GoalSheet({
  goal, kpi, focusArea, ownerName, requests, onClose,
}: {
  goal: Goal;
  kpi: KpiDefinition | undefined;
  focusArea: FocusArea | undefined;
  ownerName: string;
  /** Intake requests raised against this goal, as the viewer may see them. */
  requests: readonly IntakeRequest[];
  onClose: () => void;
}) {
  const attainment = goalAttainment(goal, kpi);
  /* Newest first: the latest decision is the one a reader came for. */
  const history = [...goal.history].reverse();

  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="pr-6 text-base font-medium">{goal.title}</SheetTitle>
          <SheetDescription>
            <span className="font-mono text-xs">{goal.id}</span>
            {focusArea && <> · {focusArea.name}</>}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-6">
          <StatusBadge status={GOAL_TONE[goal.status]}>{goal.status}</StatusBadge>

          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span>
                <span className="tabular-nums">{formatKpiValue(goal.currentValue, kpi)}</span>
                <span className="text-muted-foreground"> of </span>
                <span className="tabular-nums">{formatKpiValue(goal.targetValue, kpi)}</span>
              </span>
              <span className="tabular-nums text-muted-foreground">{pct1(attainment * 100)} of target</span>
            </div>
            <Progress value={Math.min(100, Math.max(0, attainment * 100))} className="h-1.5" aria-label={`Attainment ${pct1(attainment * 100)}`} />
            {kpi?.direction === "down" && (
              <p className="text-[11px] text-muted-foreground">Lower is better for this metric, so attainment is target over current.</p>
            )}
          </div>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Fact label="Owner">{ownerName}</Fact>
            <Fact label="Focus area">{focusArea?.name ?? "Not set"}</Fact>
            <Fact label="Start"><span className="tabular-nums">{fmtDate(goal.startDate)}</span></Fact>
            <Fact label="End"><span className="tabular-nums">{fmtDate(goal.endDate)}</span></Fact>
            <Fact label="Metric">{kpi ? [kpi.name, kpiUnitLabel(kpi), `v${kpi.version}`].filter(Boolean).join(" · ") : "Not in the KPI dictionary"}</Fact>
            <Fact label="Metric source">{kpi ? `${kpi.source} · ${kpi.refresh}` : "Not set"}</Fact>
            {kpi && <div className="col-span-2"><Fact label="Definition">{kpi.definition}</Fact></div>}
            <div className="col-span-2"><Fact label="Commentary">{goal.commentary}</Fact></div>
            {goal.source && <div className="col-span-2"><Fact label="Source">{goal.source}</Fact></div>}
          </dl>

          <Section title="Decision history" chip={<CountChip>{plural(history.length, "entry", "entries")}</CountChip>}>
            <ol className="space-y-2">
              {history.map((entry, index) => (
                <li key={`${entry.at}-${index}`} className="grid grid-cols-[5.5rem_1fr] gap-3 text-sm">
                  <span className="pt-0.5 text-xs tabular-nums text-muted-foreground">{fmtDate(entry.at)}</span>
                  <span>
                    <span className="font-medium">{entry.decision}</span>
                    <span className="text-muted-foreground"> · {entry.actor}</span>
                    <span className="block text-xs text-muted-foreground">{entry.note}</span>
                  </span>
                </li>
              ))}
            </ol>
          </Section>

          <Section title="Requests linked to this goal" chip={<CountChip>{requests.length === 0 ? "None" : plural(requests.length, "request")}</CountChip>}>
            {requests.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {goal.status === "Retired" ? "A retired goal cannot take new requests." : "No intake request names this goal yet."}
              </p>
            ) : (
              <ul className="divide-y rounded-md border">
                {requests.map((request) => (
                  <li key={request.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="font-mono text-xs">{request.id}</span>
                      <span className="ml-2">{request.name || "Untitled draft"}</span>
                    </span>
                    <StatusBadge status={REQUEST_TONE[request.status]}>{request.status}</StatusBadge>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
