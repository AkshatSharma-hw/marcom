/** FR-3.3.04. Every crossing, per persona per brand, with the simulate control. */

import { useState } from "react";
import { Activity, CircleCheck, Eye, Hourglass, SearchCheck } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { PickList, SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DRIFT_BASELINE_WEEKS, DRIFT_CONFIRM_WEEKS, REVIEW_OUTCOMES, closeReviewBlockers, driftActionBlockers, fmtChange,
  fmtRate, liveSeries, simulateWeek, type DriftCase, type DriftDecision, type ReviewOutcome, type SimulatedWeek,
} from "@/data/enterprise/personas";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import { fmtDate } from "@/lib/format";
import { AudiencesLink, DriftBadge } from "./shared";
import type { PersonasActions, PersonasEnv } from "./usePersonasEnv";

function CloseReviewDialog(props: { env: PersonasEnv; decision: DriftDecision; onClose: () => void }) {
  const { env, decision, onClose } = props;
  const [outcome, setOutcome] = useState("");
  const [error, setError] = useState("");
  const profile = env.profileOf(decision.personaId);

  const save = () => {
    const blockers = profile ? closeReviewBlockers(decision, profile, env.actorId, outcome) : ["No profile."];
    if (blockers.length > 0) {
      setError(blockers[0]);
      return;
    }
    env.decisions.updateIn(decision.id, { outcome: outcome as ReviewOutcome, closedAt: DEMO_NOW_ISO });
    toast.success("Review closed");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Close review</DialogTitle>
          <DialogDescription>{env.personaName(decision.personaId)} on {env.brandName(decision.brandId)}, {env.metricLabel(decision.eventName)}.</DialogDescription>
        </DialogHeader>
        <PickList
          label="Outcome"
          value={outcome}
          onChange={setOutcome}
          options={REVIEW_OUTCOMES.map((o) => ({ value: o, label: o }))}
          error={error}
          hint="A re-cut is made on the customer personas tab, which bumps the version on the card."
        />
        {outcome === "Persona re-cut needed" && <AudiencesLink className="text-sm" />}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Close review</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SimulatePanel({ env }: { env: PersonasEnv }) {
  const targets = env.views.flatMap((view) =>
    view.brands.flatMap((brand) =>
      liveSeries(view.id, brand.brandId, env.ctx).map((series) => ({
        value: series.id,
        label: `${view.persona.name}, ${env.brandName(brand.brandId)}, ${env.metricLabel(series.eventName)}`,
        series,
      })),
    ),
  );
  /* Open alerts first, because that is where a simulated week says the most. */
  const open = new Set(env.scopedCases.filter((c) => c.state === "Open" || c.state === "Watching").map((c) => c.seriesId));
  const sorted = [...targets].sort((a, b) => Number(open.has(b.value)) - Number(open.has(a.value)));
  const [targetId, setTargetId] = useState("");
  const target = sorted.find((t) => t.value === targetId) ?? sorted[0];
  if (!target) return null;

  const add = (outcome: SimulatedWeek) => {
    const { series } = target;
    const definition = env.events.records.find(
      (e) => e.personaId === series.personaId && e.name === series.eventName && e.status === "Active",
    );
    if (!definition) return;
    const rows = env.series.records.filter((s) => s.personaId === series.personaId && s.brandId === series.brandId);
    const last = env.cases.filter((c) => c.seriesId === series.id).pop();
    simulateWeek(rows, series.id, outcome, definition.threshold, last?.direction).forEach(({ id, patch }) => env.series.updateIn(id, patch));
    toast.success("Simulated week added", { description: target.label });
  };

  return (
    <div className="space-y-2 rounded-md border p-3" data-testid="simulate-panel">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-medium">Add a week</h3>
        <SimulatedChip />
        <p className="text-xs text-muted-foreground">The demo clock never moves, so a week is added by hand. It writes a local record and nothing else.</p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-72 flex-1">
          <PickList label="Simulate on" value={target.value} onChange={setTargetId} options={sorted.map(({ value, label }) => ({ value, label }))} />
        </div>
        <Button variant="outline" size="sm" disabled={!env.canSimulate} onClick={() => add("beyond")}>Week beyond the threshold</Button>
        <Button variant="outline" size="sm" disabled={!env.canSimulate} onClick={() => add("within")}>Week back within the threshold</Button>
      </div>
      {!env.canSimulate && <p className="text-xs text-muted-foreground">Read only. A marketing analyst or CRM admin adds a simulated week.</p>}
    </div>
  );
}

type DriftFilter = "all" | "waiting" | "review" | "watching" | "settled";

/** Which card a case counts under. The three settled states need nobody, so they share one. */
const driftGroup = (c: DriftCase): Exclude<DriftFilter, "all"> =>
  c.state === "Open" ? "waiting" : c.state === "In review" ? "review" : c.state === "Watching" ? "watching" : "settled";

export function DriftTab({ env, actions }: { env: PersonasEnv; actions: PersonasActions }) {
  const [closing, setClosing] = useState<DriftDecision | null>(null);
  /* Which cases the list is narrowed to. View state only. */
  const [filter, setFilter] = useState<DriftFilter>("all");
  const inGroup = (group: Exclude<DriftFilter, "all">) => env.scopedCases.filter((c) => driftGroup(c) === group).length;
  const shownCases = filter === "all" ? env.scopedCases : env.scopedCases.filter((c) => driftGroup(c) === filter);
  const ownerOf = (c: DriftCase): string => env.personName(env.profileOf(c.personaId)?.ownerStakeholderId ?? "");

  const columns: Column<DriftCase>[] = [
    { key: "persona", label: "Persona", cell: (c) => env.personaName(c.personaId), sort: (c) => env.personaName(c.personaId), csv: (c) => env.personaName(c.personaId) },
    { key: "brand", label: "Brand", cell: (c) => env.brandName(c.brandId), sort: (c) => env.brandName(c.brandId), csv: (c) => env.brandName(c.brandId) },
    { key: "metric", label: "Metric", cell: (c) => env.metricLabel(c.eventName), sort: (c) => c.eventName, csv: (c) => env.metricLabel(c.eventName) },
    { key: "change", label: "Change", right: true, cell: (c) => fmtChange(c.changePct), sort: (c) => Math.abs(c.changePct), csv: (c) => fmtChange(c.changePct) },
    { key: "threshold", label: "Threshold", right: true, cell: (c) => fmtRate(c.thresholdPct), sort: (c) => c.thresholdPct, csv: (c) => fmtRate(c.thresholdPct) },
    { key: "weeks", label: "Weeks beyond", right: true, cell: (c) => c.weeksBeyond, sort: (c) => c.weeksBeyond, csv: (c) => c.weeksBeyond },
    { key: "from", label: "First week", cell: (c) => fmtDate(c.firstWeekEnding), sort: (c) => c.firstWeekEnding, csv: (c) => fmtDate(c.firstWeekEnding) },
    { key: "state", label: "State", cell: (c) => <DriftBadge state={c.state} />, sort: (c) => c.state, csv: (c) => c.state },
    { key: "owner", label: "Owner", cell: ownerOf, sort: ownerOf, csv: ownerOf },
    { key: "outcome", label: "Outcome", cell: (c) => c.decision?.outcome || "None yet", csv: (c) => c.decision?.outcome || "" },
    {
      key: "actions",
      label: "Actions",
      cell: (c) => {
        const profile = env.profileOf(c.personaId);
        if (!profile) return null;
        if (c.state === "Open" && driftActionBlockers(c, profile, env.actorId).length === 0) {
          return (
            <div className="flex gap-1">
              <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => env.answerAlert(c, "Acknowledged")}>Acknowledge</Button>
              <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => env.answerAlert(c, "Review opened")}>Open review</Button>
            </div>
          );
        }
        if (c.state === "In review" && c.decision && profile.ownerStakeholderId === env.actorId) {
          const { decision } = c;
          return <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setClosing(decision)}>Close review</Button>;
        }
        return null;
      },
    },
  ];

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <ExternalDataLabel feed="m3.3-weekly-events" />
        <p className="text-xs text-muted-foreground">
          A metric is each active event&apos;s weekly count, per persona per brand, against the mean of its first {DRIFT_BASELINE_WEEKS} weeks.
          An alert fires after {DRIFT_CONFIRM_WEEKS} weeks in a row beyond the threshold. An answer holds for that run. The metric has to come back and cross again to alert again.
        </p>
      </div>
      <SimulatePanel env={env} />
      {env.scopedCases.length > 0 && (
        <StatusFilterCards<DriftFilter>
          label="Filter drift cases by state"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All cases", count: env.scopedCases.length, icon: <Activity /> },
            { value: "waiting", label: "Waiting on owner", count: inGroup("waiting"), tone: "warning", icon: <Hourglass /> },
            { value: "review", label: "In review", count: inGroup("review"), tone: "warning", icon: <SearchCheck /> },
            { value: "watching", label: "Watching", count: inGroup("watching"), icon: <Eye /> },
            { value: "settled", label: "Answered or closed", count: inGroup("settled"), tone: "success", icon: <CircleCheck /> },
          ]}
        />
      )}
      <DataList
        id="personas-drift"
        rows={shownCases}
        outside={{ total: env.scopedCases.length, active: filter !== "all", onClear: () => setFilter("all"), keepStatusFilter: true }}
        columns={columns}
        text={(c) => `${env.personaName(c.personaId)} ${env.brandName(c.brandId)} ${env.metricLabel(c.eventName)}`}
        statusOf={(c) => c.state}
        statusLabel="states"
        defaultHidden={["outcome"]}
        empty={
          env.scopedCases.length > 0 ? (
            <p className="rounded-md border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
              No drift case in this scope is in that state.{" "}
              <button type="button" className="text-info hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setFilter("all")}>
                Show all cases
              </button>
            </p>
          ) : (
            <EmptyState
              icon={Activity}
              title="Drift lists every metric that has moved beyond its threshold. None has in this scope."
              action={{ label: "Open events", onClick: () => actions.openTab("events") }}
            />
          )
        }
      />
      {closing && <CloseReviewDialog env={env} decision={closing} onClose={() => setClosing(null)} />}
    </div>
  );
}
