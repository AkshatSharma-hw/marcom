/** FR-8.1.03. The econometrician sets the inputs, runs the model and reviews the fit. */

import { useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Calculator, ChevronRight, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { WorkflowPreview } from "@/components/platform/WorkflowPreview";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ECONOMETRICIAN_ROLE, MMM_WEEKS, missingSpendWeeks, mmmRunBlockers, runsNewestFirst, spendFillKey, validateMmmSettings, validateSpendFills,
  type DraftErrors, type MmmInputSet, type MmmRun, type MmmSettingsDraft, type RunBlocker,
} from "@/data/enterprise/attribution";
import { CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { fmtCompact, fmtDateShort, fmtStamp, plural } from "@/lib/format";
import { num, pct } from "./format";
import { RunDetailSheet } from "./RunDetailSheet";
import { runWorkflowSteps } from "./runWorkflow";
import { INSET_CHART, RunStatusBadge, SetPicker, SetStatusBadge, SimulationNote } from "./shared";
import type { AttributionEnv } from "./useAttributionEnv";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import type { ReviewVerdict } from "@/data/enterprise/orgApproval";

const draftOf = (set: MmmInputSet): MmmSettingsDraft => ({
  adstockDecay: String(set.adstockDecay),
  usePrice: set.usePrice,
  useDistribution: set.useDistribution,
  useSeasonality: set.useSeasonality,
});

function Toggle(props: { id: string; label: string; checked: boolean; disabled: boolean; onChange: (checked: boolean) => void }) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={props.id} checked={props.checked} disabled={props.disabled} onCheckedChange={(v) => props.onChange(v === true)} />
      <Label htmlFor={props.id} className="font-normal">{props.label}</Label>
    </div>
  );
}

function InputsCard({ env, set }: { env: AttributionEnv; set: MmmInputSet }) {
  const [draft, setDraft] = useState<MmmSettingsDraft>(draftOf(set));
  const [errors, setErrors] = useState<DraftErrors>({});
  const last = set.weeks[set.weeks.length - 1];
  const actualWeeks = set.weeks.filter((w) => w.actual).length;
  const save = () => {
    const found = validateMmmSettings(draft);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    env.saveMmmSettings(set, draft);
    toast.success("Inputs saved");
  };
  return (
    <Card data-testid="mmm-inputs">
      <CardHeading
        title="Inputs"
        right={
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              <ExternalDataLabel feed="m8.1-sales-history" compact />
              <ExternalDataLabel feed="m8.1-distribution" compact />
              <SetStatusBadge set={set} />
            </div>
          </>
        }
        className="pb-2"
      />
      <CardContent className="space-y-3 text-sm">
        <ErrorSummary errors={errors} />
        <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <div><dt className="text-xs text-muted-foreground">Sales</dt><dd>{actualWeeks} actual weeks, {set.weeks.length - actualWeeks} earlier weeks of history</dd></div>
          <div><dt className="text-xs text-muted-foreground">Weeks</dt><dd>{set.weeks.length} weeks to {fmtDateShort(last.weekStart)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Spend by channel</dt><dd>{set.channelIds.length} channels, from weekly media spend{set.spendShare < 1 ? `, ${pct(set.spendShare * 100)} product share` : ""}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Scope</dt><dd>{set.productId ? `Product: ${env.productName(set.productId)}` : `Brand: ${env.brandName(set.brandId)}`}</dd></div>
        </dl>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field id="mmm-decay" label="Carry-over (adstock)" error={errors.adstockDecay} hint="Share of a week's effect that lasts to the next, 0 to 0.9.">
            <Input id="mmm-decay" inputMode="decimal" value={draft.adstockDecay} disabled={!env.canEditInputs} onChange={(e) => setDraft((d) => ({ ...d, adstockDecay: e.target.value }))} />
          </Field>
          <div className="space-y-2 pt-6">
            <Toggle id="mmm-price" label="Price" checked={draft.usePrice} disabled={!env.canEditInputs} onChange={(usePrice) => setDraft((d) => ({ ...d, usePrice }))} />
            <Toggle id="mmm-distribution" label="Distribution" checked={draft.useDistribution} disabled={!env.canEditInputs} onChange={(useDistribution) => setDraft((d) => ({ ...d, useDistribution }))} />
            <Toggle id="mmm-seasonality" label="Seasonality" checked={draft.useSeasonality} disabled={!env.canEditInputs} onChange={(useSeasonality) => setDraft((d) => ({ ...d, useSeasonality }))} />
          </div>
        </div>
        {env.canEditInputs
          ? <Button size="sm" variant="outline" onClick={save}>Save inputs</Button>
          : <p className="text-xs text-muted-foreground">The econometrician, here the {ECONOMETRICIAN_ROLE}, sets the inputs.</p>}
      </CardContent>
    </Card>
  );
}

/** The weeks listed by channel. Blanks stay missing, so a part-filled set stays blocked. */
function MissingWeeksCard({ env, set }: { env: AttributionEnv; set: MmmInputSet }) {
  const [fills, setFills] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<DraftErrors>({});
  const missing = missingSpendWeeks(set);
  const save = () => {
    const found = validateSpendFills(fills);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    env.saveSpendFills(set, fills);
    setFills({});
    toast.success("Spend saved");
  };
  return (
    <Card data-testid="missing-weeks">
      <CardHeading title="Missing spend weeks" className="pb-2" />
      <CardContent className="space-y-3">
        <ErrorSummary errors={errors} />
        {missing.map(({ channelId, weeks }) => (
          <div key={channelId} className="space-y-2">
            <p className="text-sm font-medium">{env.channelName(channelId)}</p>
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {weeks.map((week) => {
                const key = spendFillKey(channelId, week);
                return (
                  <Field key={key} id={key} label={`Week of ${fmtDateShort(week)}`} error={errors[key]}>
                    <Input
                      id={key}
                      inputMode="decimal"
                      disabled={!env.canEditInputs}
                      aria-label={`Spend, ${env.channelName(channelId)}, week of ${week}`}
                      value={fills[key] ?? ""}
                      onChange={(e) => setFills((f) => ({ ...f, [key]: e.target.value }))}
                    />
                  </Field>
                );
              })}
            </div>
          </div>
        ))}
        {env.canEditInputs && <Button size="sm" variant="outline" onClick={save}>Save spend</Button>}
      </CardContent>
    </Card>
  );
}

function Blockers({ blockers }: { blockers: readonly RunBlocker[] }) {
  return (
    <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive" data-testid="run-blocked">
      <p className="inline-flex items-center gap-1 font-medium"><TriangleAlert className="h-3 w-3" aria-hidden="true" /> This run is blocked</p>
      <ul className="mt-1 list-disc pl-4">
        {blockers.map((b) => <li key={b.message}>{b.message}</li>)}
      </ul>
    </div>
  );
}

function FitCard({ env, run }: { env: AttributionEnv; run: MmmRun }) {
  const [deciding, setDeciding] = useState<ReviewVerdict | null>(null);
  const decide = (note: string) => {
    if (!deciding) return;
    const verdict = deciding;
    setDeciding(null);
    const refused = env.decideRun(run, verdict, note);
    if (refused) return void toast.error(refused);
    toast.success(verdict === "Approved" ? "Model run approved" : verdict === "Rejected" ? "Model run rejected" : "Model run sent back for changes");
  };
  const stat = (label: string, value: string, id: string) => (
    <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="tabular-nums" data-testid={id}>{value}</dd></div>
  );
  const { fit } = run;
  return (
    <Card data-testid="fit-card">
      <CardHeading
        title={<>Fit statistics, run of {fmtStamp(run.ranAt)}</>}
        right={
          <>
            <RunStatusBadge run={run} />
          </>
        }
        className="pb-2"
      />
      <CardContent className="space-y-3">
        <dl className="grid gap-2 text-sm sm:grid-cols-3 lg:grid-cols-6">
          {stat("R-squared", fit.rSquared.toFixed(3), "fit-r2")}
          {stat("Adjusted R-squared", fit.adjustedRSquared.toFixed(3), "fit-adj")}
          {stat("RMSE", env.money(fit.rmse, run.currency), "fit-rmse")}
          {stat("MAPE", pct(fit.mapePct), "fit-mape")}
          {stat("Durbin-Watson", fit.durbinWatson.toFixed(2), "fit-dw")}
          {stat("Weeks and terms", `${fit.observations} and ${fit.parameters}`, "fit-n")}
        </dl>
        <WorkflowPreview label="Model run sign-off" steps={runWorkflowSteps(run, env)} className="rounded-md border p-3" />
        <ChartCard
          className={INSET_CHART}
          title="Weekly sales, actual against fitted"
          basis={`What was sold each week and what the model says it should have been, over ${plural(run.series.length, "week")}${
            run.series.length > 0 ? ` to ${fmtDateShort(run.series[run.series.length - 1].weekStart)}` : ""
          }. The closer the two lines, the better the fit.`}
          legend={[
            { label: "Actual sales", colour: CHART_PRIMARY },
            { label: "Fitted sales (dashed)", colour: CHART_MUTED },
          ]}
        >
          <div className="h-56" aria-label="Actual and fitted weekly sales">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={run.series} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                <XAxis dataKey="weekStart" tick={{ fontSize: 11 }} tickFormatter={fmtDateShort} minTickGap={48} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={fmtCompact} width={56} />
                <Tooltip formatter={(value: number) => env.money(value, run.currency)} />
                {/* The measure is solid and the model's reading of it is dashed, as on every other chart. */}
                <Line isAnimationActive={false} type="monotone" dataKey="actual" name="Actual sales" stroke={CHART_PRIMARY} strokeWidth={2} dot={false} />
                <Line isAnimationActive={false} type="monotone" dataKey="fitted" name="Fitted sales" stroke={CHART_MUTED} strokeWidth={2} strokeDasharray="4 4" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
        {run.dropped.length > 0 && (
          <ul className="list-disc pl-4 text-xs text-muted-foreground">
            {run.dropped.map((d) => <li key={d.channelId}>{env.channelName(d.channelId)} left out: {d.reason}</li>)}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {/* Report R39: Approve, Request changes or Reject (with a reason), never by the person who ran it. */}
          {run.status === "Awaiting approval" && env.mayDecideRun(run) && (
            <>
              <Button size="sm" onClick={() => setDeciding("Approved")}>Approve run</Button>
              <Button size="sm" variant="outline" onClick={() => setDeciding("Changes requested")}>Request changes</Button>
              <Button size="sm" variant="outline" onClick={() => setDeciding("Rejected")}>Reject run</Button>
            </>
          )}
          {run.status === "Awaiting approval" && !env.mayDecideRun(run) && <span>Waiting on {env.signoffNames.director} to approve.</span>}
          {(run.status === "Rejected" || run.status === "Changes requested") && (
            <span>{run.status} by {env.personName(run.decidedBy ?? "")}: {run.decisionNote}</span>
          )}
          {run.status === "Approved" && <span>Approved by {env.personName(run.approvedBy)} on {fmtDateShort(run.approvedOn)}.</span>}
          {run.validatedBy
            ? <span>Validated by {env.personName(run.validatedBy)} on {fmtDateShort(run.validatedOn)}.</span>
            : env.canValidate
              ? <Button size="sm" variant="outline" onClick={() => { env.validateRun(run); toast.success("Run validated"); }}>Validate for finance</Button>
              : <span>{env.role === "Finance Analyst"
                ? `Finance validation is done by the CFO: ${env.signoffNames.finance.replace(" (acting as CFO)", "")}.`
                : `Not yet validated by ${env.signoffNames.finance}.`}</span>}
          <span>Finance validation is a record for information and does not hold up publishing.</span>
        </div>
        <DecisionConfirm
          open={deciding !== null}
          verb={deciding === "Approved" ? "Approve" : deciding === "Rejected" ? "Reject" : "Request changes"}
          object={`the model run of ${fmtStamp(run.ranAt)}`}
          consequence={deciding === "Approved" ? "Its results can be published." : "Its results are not published, and the person who ran it reads your reason."}
          onCancel={() => setDeciding(null)}
          onConfirm={decide}
        />
      </CardContent>
    </Card>
  );
}

export function MmmRunTab(props: { env: AttributionEnv; setId: string; onSet: (id: string) => void; onOpenResults: () => void; onOpenModels: () => void }) {
  const { env, setId, onSet, onOpenResults, onOpenModels } = props;
  const [refused, setRefused] = useState<RunBlocker[]>([]);
  const [openRunId, setOpenRunId] = useState<string | null>(null);
  const set = env.visibleSets.find((s) => s.id === setId);

  if (!set) {
    return <EmptyState icon={Calculator} title="This scope has no MMM inputs." hint="An input set needs sales from Commerce. Widen the scope or pick a brand that sells." action={{ label: "Open attribution models", onClick: onOpenModels }} />;
  }

  const blockers = mmmRunBlockers(set, env.channelName, fmtDateShort);
  const shown = blockers.length > 0 ? blockers : refused;
  const ownRuns = runsNewestFirst(env.runs.records.filter((r) => r.inputSetId === set.id));
  const latest = ownRuns[0];

  const run = () => {
    const result = env.runModel(set);
    if (result.ok === false) {
      setRefused(result.blockers);
      return;
    }
    setRefused([]);
    toast.success(`Model run. R-squared ${result.run.fit.rSquared.toFixed(3)}`);
  };

  const columns: Column<MmmRun>[] = [
    { key: "at", label: "Run", cell: (r) => fmtStamp(r.ranAt), sort: (r) => r.ranAt, csv: (r) => r.ranAt },
    { key: "by", label: "By", cell: (r) => env.personName(r.ranBy), sort: (r) => env.personName(r.ranBy), csv: (r) => env.personName(r.ranBy) },
    { key: "status", label: "Status", cell: (r) => <RunStatusBadge run={r} />, sort: (r) => r.status, csv: (r) => r.status },
    { key: "decay", label: "Carry-over", right: true, cell: (r) => r.adstockDecay.toFixed(2), sort: (r) => r.adstockDecay, csv: (r) => r.adstockDecay },
    { key: "r2", label: "R-squared", right: true, cell: (r) => r.fit.rSquared.toFixed(3), sort: (r) => r.fit.rSquared, csv: (r) => r.fit.rSquared },
    { key: "rmse", label: "RMSE", right: true, cell: (r) => num(r.fit.rmse), sort: (r) => r.fit.rmse, csv: (r) => r.fit.rmse },
    {
      key: "open",
      label: "Open",
      right: true,
      cell: (r) => (
        <button
          type="button"
          aria-label={`Open the run of ${fmtStamp(r.ranAt)}`}
          onClick={() => setOpenRunId(r.id)}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      ),
    },
  ];
  const openRun = ownRuns.find((r) => r.id === openRunId);

  return (
    <div className="space-y-4" data-testid="mmm-run" data-set={set.id}>
      <div className="grid gap-3 md:grid-cols-3"><SetPicker env={env} value={set.id} onChange={onSet} /></div>
      <SimulationNote>{`No model service exists, so the regression runs here: ordinary least squares over ${MMM_WEEKS} weeks with carry-over and saturation on each channel.`}</SimulationNote>
      <InputsCard key={`${set.id}-inputs`} env={env} set={set} />
      {missingSpendWeeks(set).length > 0 && <MissingWeeksCard key={`${set.id}-gaps`} env={env} set={set} />}
      {shown.length > 0 && <Blockers blockers={shown} />}
      <div className="flex flex-wrap items-center gap-2">
        {env.canEditInputs
          ? <Button size="sm" disabled={blockers.length > 0} onClick={run}>Run model</Button>
          : <p className="text-xs text-muted-foreground">Only the econometrician runs the model.</p>}
        {latest && <Button size="sm" variant="outline" onClick={onOpenResults}>Open results</Button>}
      </div>
      {latest && <FitCard env={env} run={latest} />}
      <Card>
        <CardHeading
          title="Run history"
          description="Every run of this input set, newest first, with its fit. Open a run for its channels and sign-offs."
          right={
            <>
              {ownRuns.length > 0 && <CountChip className="shrink-0">{plural(ownRuns.length, "run")}</CountChip>}
            </>
          }
          className="pb-2"
        />
        <CardContent>
          <DataList
            id="attribution-runs"
            rows={ownRuns}
            columns={columns}
            text={(r) => r.ranAt}
            statusOf={(r) => r.status}
            empty={<p className="text-sm text-muted-foreground">This set has not been run yet. Each run lists here with its fit.</p>}
          />
        </CardContent>
      </Card>
      {openRun && <RunDetailSheet env={env} run={openRun} onClose={() => setOpenRunId(null)} />}
    </div>
  );
}
