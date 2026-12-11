/**
 * FR-3.1.02. Outputs recompute from what is typed, before anything is saved. A
 * locked summary has no editable field, and the only way back in is a reopen that
 * logs a reason.
 */

import { useState } from "react";
import { Calculator, Lock } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { isStale } from "@/data/enterprise/brandMarket";
import {
  FINANCE_ROLE, MARKET_ANALYST_NAME, SIZING_METHOD_LABEL, STRATEGY_LEAD_ROLE, applyDriverValues, approveSizing,
  driversOf, figurePatchFromSizing, fmtDriverValue, fmtMarketMoney, hasErrors, headlinePatch, isSizingLocked, lensOfModel, methodVariancePct,
  recordFinanceReview, reopenSizing, reportingCurrencyHint, saveDrivers, sizingApprovedNotice, sizingOutputs, sourceById, submitSizing,
  validateDriverValues,
  type DriverKey, type DriverValues, type MarketCategory, type MarketErrors, type SizingDriver, type SizingMethod,
  type SizingModel, type SizingOutputs, type SizingResult,
} from "@/data/enterprise/market";
import { fmtDate } from "@/lib/format";
import { FreshnessBadge, LockedNote, NoSourceBadge, ReadOnlyNote, SourcedFigure } from "./shared";
import type { MarketEnv } from "./useMarketEnv";

const METHODS: readonly SizingMethod[] = ["top-down", "bottom-up"];
const OUTPUT_LABELS: readonly [keyof SizingOutputs, string][] = [
  ["tam", "Total addressable market"],
  ["sam", "Serviceable addressable market"],
  ["som", "Serviceable obtainable market"],
];

type MethodValues = Record<SizingMethod, DriverValues>;
type MethodSources = Record<SizingMethod, Partial<Record<DriverKey, string>>>;

function OutputGrid(props: { env: MarketEnv; model: SizingModel; outputs: SizingOutputs; label: string; primary: SizingDriver | undefined }) {
  const { env, model, outputs, label, primary } = props;
  const source = sourceById(env.allSources, primary?.sourceId ?? "");
  return (
    <dl className="grid gap-3 sm:grid-cols-3" aria-label={label} data-testid={`outputs-${label}`}>
      {OUTPUT_LABELS.map(([key, name]) => (
        <div key={key} className="rounded-md border p-3">
          <dt className="text-xs text-muted-foreground">{name}</dt>
          <dd className="text-xl font-normal" data-testid={`output-${key}`}>
            <SourcedFigure
              sourceName={source?.name ?? ""}
              date={primary?.reviewedOn ?? ""}
              confidence={source?.confidence ?? ""}
              hint={reportingCurrencyHint(outputs[key], model.currency, env.reportingCurrency)}
            >
              {fmtMarketMoney(outputs[key], model.currency)}
            </SourcedFigure>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function DriverRow(props: {
  env: MarketEnv;
  driver: SizingDriver;
  currency: string;
  text: string;
  sourceId: string;
  editable: boolean;
  error?: string;
  onValue: (text: string) => void;
  onSource: (sourceId: string) => void;
}) {
  const { env, driver, currency, text, sourceId, editable, error, onValue, onSource } = props;
  const source = sourceById(env.allSources, sourceId);
  return (
    <TableRow data-testid={`driver-${driver.key}`}>
      <TableCell className="align-top">
        <div className="font-medium">{driver.label}</div>
        <p className="max-w-sm text-xs text-muted-foreground">{driver.note}</p>
      </TableCell>
      <TableCell className="w-44 align-top">
        <div className="flex items-center gap-1">
          <Input
            aria-label={driver.label}
            aria-invalid={error ? true : undefined}
            inputMode="decimal"
            className="h-8"
            value={text}
            disabled={!editable}
            onChange={(e) => onValue(e.target.value)}
          />
          {driver.unit === "percent" && <span className="text-xs text-muted-foreground">%</span>}
        </div>
        {driver.unit !== "percent" && !error && <p className="mt-1 text-xs text-muted-foreground">{fmtDriverValue({ ...driver, value: Number(text) }, currency)}</p>}
        {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
      </TableCell>
      <TableCell className="align-top">
        {editable ? (
          <Select value={sourceId} onValueChange={onSource}>
            <SelectTrigger className="h-8 w-52" aria-label={`Source for ${driver.label}`}><SelectValue placeholder="Choose" /></SelectTrigger>
            <SelectContent>
              {env.sourceOptions.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
            </SelectContent>
          </Select>
        ) : source ? (
          <SourcedFigure sourceName={source.name} date={source.date} confidence={source.confidence}>{source.name}</SourcedFigure>
        ) : <NoSourceBadge />}
      </TableCell>
      <TableCell className="align-top whitespace-nowrap">{fmtDate(driver.reviewedOn)}</TableCell>
      <TableCell className="align-top">{source ? <FreshnessBadge stale={isStale(source)} /> : <NoSourceBadge />}</TableCell>
    </TableRow>
  );
}

function ReopenDialog(props: { onCancel: () => void; onReopen: (reason: string) => MarketErrors }) {
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<MarketErrors>({});
  const submit = () => setErrors(props.onReopen(reason));
  return (
    <Dialog open onOpenChange={(open) => { if (!open) props.onCancel(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reopen this summary</DialogTitle>
          <DialogDescription>The summary goes back to draft and the reason stays in the sizing log. It needs approval again before it locks.</DialogDescription>
        </DialogHeader>
        <ErrorSummary errors={errors} />
        <Field id="reopen-reason" label="Reason for reopening" error={errors.reason}>
          <Textarea id="reopen-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={props.onCancel}>Keep locked</Button>
          <Button onClick={submit}>Reopen summary</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Workbench({ env, model, category }: { env: MarketEnv; model: SizingModel; category: MarketCategory }) {
  const [method, setMethod] = useState<SizingMethod>(model.headlineMethod);
  const [values, setValues] = useState<MethodValues>({ "top-down": {}, "bottom-up": {} });
  const [picked, setPicked] = useState<MethodSources>({ "top-down": {}, "bottom-up": {} });
  const [reopening, setReopening] = useState(false);

  const locked = isSizingLocked(model);
  const editable = env.canEdit && !locked;
  const textOf = (driver: SizingDriver, m: SizingMethod) => values[m][driver.key] ?? String(driver.value);
  const dirty = METHODS.some(
    (m) =>
      Object.entries(values[m]).some(([key, text]) => text !== String(driversOf(model, m).find((d) => d.key === key)?.value)) ||
      Object.entries(picked[m]).some(([key, id]) => id !== driversOf(model, m).find((d) => d.key === key)?.sourceId),
  );
  const errors = validateDriverValues(driversOf(model, method), values[method]);
  const liveOutputs = (m: SizingMethod) => sizingOutputs(applyDriverValues(driversOf(model, m), values[m]), m);
  const headline = model.headlineMethod;
  const summaryOutputs: SizingOutputs = locked && model.summary ? model.summary : liveOutputs(headline);
  const variance = methodVariancePct(model);

  const apply = (result: SizingResult, message: string): MarketErrors => {
    if (result.ok === false) {
      toast.error(Object.values(result.errors).find(Boolean) ?? "That change was not saved");
      return result.errors;
    }
    env.models.updateIn(model.id, result.patch);
    toast.success(message);
    return {};
  };

  const save = () => {
    /* Only a method that was touched saves, so the log shows what really changed. */
    let next = model;
    const touched = METHODS.filter((m) => Object.keys(values[m]).length > 0 || Object.keys(picked[m]).length > 0);
    for (const m of touched) {
      const result = saveDrivers(next, m, values[m], picked[m], env.actorId);
      if (result.ok === false) {
        toast.error(`Fix the ${SIZING_METHOD_LABEL[m].toLowerCase()} errors before saving`);
        setMethod(m);
        return;
      }
      next = { ...next, ...result.patch };
    }
    env.models.updateIn(model.id, { topDown: next.topDown, bottomUp: next.bottomUp, financeReview: next.financeReview, log: next.log });
    setValues({ "top-down": {}, "bottom-up": {} });
    setPicked({ "top-down": {}, "bottom-up": {} });
    toast.success("Sizing saved");
  };

  const approve = () => {
    const result = approveSizing(model, env.actorId);
    apply(result, "Summary approved and locked");
    if (result.ok === false || !result.patch.summary) return;
    /* XC-001: whoever submitted the sizing hears it is approved. */
    if (result.event) env.tell(sizingApprovedNotice({ model, label: category.name, event: result.event, deciderName: env.personName(env.actorId) }));
    const figure = env.figures.records.find((f) => f.sizingId === model.id);
    const patch = figure ? figurePatchFromSizing(figure, result.patch.summary, model) : null;
    if (figure && patch) env.figures.updateIn(figure.id, patch);
  };

  const reopen = (reason: string): MarketErrors => {
    const result = reopenSizing(model, reason, env.actorId);
    if (result.ok === false) return result.errors;
    env.models.updateIn(model.id, result.patch);
    toast.success("Summary reopened");
    setReopening(false);
    return {};
  };

  const lens = lensOfModel(category.model);
  const primary = driversOf(model, headline)[0];

  /* The route a sizing takes, read from the model: its status, the finance
     review on record and the approval that locked it. Nothing here decides
     anything; the buttons above still do. */
  const approvalSteps: WorkflowStep[] = [
    {
      id: "draft",
      label: "Drafted",
      state: model.status === "Draft" ? "current" : "done",
      owner: "Market Research Analyst",
      meta: dirty ? "Unsaved edits" : undefined,
    },
    {
      id: "finance",
      label: "Finance review",
      state: model.financeReview ? "done" : model.status === "Approved" ? "skipped" : model.status === "In review" ? "current" : "upcoming",
      owner: model.financeReview ? env.personName(model.financeReview.reviewedByStakeholderId) : FINANCE_ROLE,
      meta: model.financeReview ? fmtDate(model.financeReview.reviewedOn) : undefined,
    },
    {
      id: "approval",
      label: "Approval and lock",
      state: model.status === "Approved" ? "done" : model.status === "In review" && model.financeReview ? "current" : "upcoming",
      owner: locked && model.summary ? env.personName(model.summary.approvedByStakeholderId) : STRATEGY_LEAD_ROLE,
      meta: locked && model.summary ? fmtDate(model.summary.approvedOn) : undefined,
    },
  ];

  return (
    <div className="space-y-4">
      <Card data-testid="sizing-summary">
        <CardHeading
          title="Output summary"
          beside={
            <>
              <StatusBadge status={model.status} />
              {locked && <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-label="Locked" />}
            </>
          }
          description={
            <>
              {SIZING_METHOD_LABEL[headline]} is the headline method. {lens.title}. Shared by {env.sharedBy(category.brandIds)}.
            </>
          }
          right={
            <>
              {env.canEdit && model.status === "Draft" && (
                <Button size="sm" disabled={dirty} onClick={() => apply(submitSizing(model, env.actorId), "Sent for approval")}>Submit for approval</Button>
              )}
              {env.canFinanceReview && !locked && !model.financeReview && (
                <Button size="sm" variant="outline" disabled={dirty} onClick={() => apply(recordFinanceReview(model, env.actorId), "Finance review recorded")}>Record finance review</Button>
              )}
              {env.canApprove && model.status === "In review" && (
                <Button size="sm" disabled={dirty} onClick={approve}>Approve and lock</Button>
              )}
              {env.canReopen && locked && (
                <Button size="sm" variant="outline" onClick={() => setReopening(true)}>Reopen summary</Button>
              )}
            </>
          }
          className="pb-2"
        />
        <CardContent className="space-y-3">
          <WorkflowPreview label="Sizing approval route" steps={approvalSteps} />
          <OutputGrid env={env} model={model} outputs={summaryOutputs} label="Summary" primary={primary} />
          <div className="space-y-0.5 text-xs text-muted-foreground">
            {locked && model.summary && (
              <LockedNote>
                Locked on {fmtDate(model.summary.approvedOn)} by {env.personName(model.summary.approvedByStakeholderId)}. Reopen it to edit; the reason is logged.
              </LockedNote>
            )}
            {!locked && model.summary && (
              <p>Last approved on {fmtDate(model.summary.approvedOn)} at {fmtMarketMoney(model.summary.tam, model.currency)}. The live market size figure stays there until this is approved again.</p>
            )}
            <p>
              {model.financeReview
                ? `Finance reviewed on ${fmtDate(model.financeReview.reviewedOn)} by ${env.personName(model.financeReview.reviewedByStakeholderId)}.`
                : "Finance has not reviewed this version."}
            </p>
            {variance !== null && <p>The other method lands {Math.abs(variance).toFixed(1)}% {variance < 0 ? "below" : "above"} the headline obtainable market, on saved values.</p>}
            <p>Citation: {model.citation}</p>
          </div>
          {!env.canEdit && !locked && <ReadOnlyNote who={`${MARKET_ANALYST_NAME} edits, the ${FINANCE_ROLE} reviews and the ${STRATEGY_LEAD_ROLE} approves.`} />}
        </CardContent>
      </Card>

      <ErrorSummary errors={errors} />

      <Tabs value={method} onValueChange={(next) => setMethod(next as SizingMethod)}>
        <TabsList>
          {METHODS.map((m) => <TabsTrigger key={m} value={m}>{SIZING_METHOD_LABEL[m]}</TabsTrigger>)}
        </TabsList>
        {METHODS.map((m) => {
          const drivers = driversOf(model, m);
          const row = (driver: SizingDriver) => (
            <DriverRow
              key={driver.key}
              env={env}
              driver={driver}
              currency={model.currency}
              text={textOf(driver, m)}
              sourceId={picked[m][driver.key] ?? driver.sourceId}
              editable={editable}
              error={m === method ? errors[driver.key] : undefined}
              onValue={(text) => setValues((v) => ({ ...v, [m]: { ...v[m], [driver.key]: text } }))}
              onSource={(id) => setPicked((p) => ({ ...p, [m]: { ...p[m], [driver.key]: id } }))}
            />
          );
          const group = (kind: SizingDriver["kind"], heading: string) => (
            <div className="overflow-x-auto rounded-md border">
              <Table aria-label={heading}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{heading}</TableHead>
                    <TableHead>Value</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>Last reviewed</TableHead>
                    <TableHead>Freshness</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>{drivers.filter((d) => d.kind === kind).map(row)}</TableBody>
              </Table>
            </div>
          );
          return (
            <TabsContent key={m} value={m} className="space-y-3">
              {group("Input", "Inputs")}
              {group("Assumption", "Assumptions")}
              <div className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-medium">Outputs</h3>
                  {editable && headline !== m && (
                    <Button variant="outline" size="sm" onClick={() => apply(headlinePatch(model, m), `${SIZING_METHOD_LABEL[m]} is now the headline method`)}>
                      Use for the summary
                    </Button>
                  )}
                </div>
                <OutputGrid env={env} model={model} outputs={liveOutputs(m)} label={SIZING_METHOD_LABEL[m]} primary={drivers[0]} />
              </div>
            </TabsContent>
          );
        })}
      </Tabs>

      {editable && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={!dirty || hasErrors(errors)} onClick={save}>Save changes</Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!dirty}
            onClick={() => { setValues({ "top-down": {}, "bottom-up": {} }); setPicked({ "top-down": {}, "bottom-up": {} }); }}
          >
            Discard
          </Button>
          {dirty && <span className="text-xs text-muted-foreground">Unsaved changes. The outputs above already reflect them.</span>}
        </div>
      )}

      <Card>
        <CardHeading
          title="Worded assumptions"
          description="The context the drivers rest on, each with its source and last review."
          right={
            <>
              <CountChip>{model.context.length} on record</CountChip>
            </>
          }
          className="pb-2"
        />
        <CardContent className="space-y-2 text-sm">
          <p className="text-xs text-muted-foreground">{model.methodology}</p>
          {model.context.map((item) => (
            <div key={item.id} className="rounded-md border p-2">
              <p>{item.text}</p>
              <p className="text-xs text-muted-foreground">Source: {env.sourceName(item.sourceId) || "None"}. Last reviewed {fmtDate(item.reviewedOn)}.</p>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeading
          title="Sizing log"
          description="Every submit, review, approval and reopen, with who and why."
          right={
            <>
              <CountChip>{model.log.length} logged</CountChip>
            </>
          }
          className="pb-2"
        />
        <CardContent className="space-y-1 text-sm" data-testid="sizing-log">
          {model.log.map((entry, index) => (
            <p key={`${entry.on}-${index}`}>
              <span className="text-muted-foreground">{fmtDate(entry.on)}, {env.personName(entry.actorStakeholderId)}:</span> {entry.action}. {entry.reason}
            </p>
          ))}
        </CardContent>
      </Card>

      {reopening && <ReopenDialog onCancel={() => setReopening(false)} onReopen={reopen} />}
    </div>
  );
}

export function SizingTab({ env }: { env: MarketEnv }) {
  const [picked, setPicked] = useState("");
  const model = env.scopedModels.find((m) => m.categoryId === picked) ?? env.scopedModels[0];
  const category = env.categories.find((c) => c.id === model?.categoryId);
  if (!model || !category) {
    return <EmptyState icon={Calculator} title="A sizing model is held for each category, and none is in this scope." action={{ label: "Show all brands", onClick: env.clearScope }} />;
  }
  return (
    <div className="space-y-3">
      <div className="max-w-sm">
        <PickList
          id="sizing-category"
          label="Category"
          value={category.id}
          onChange={setPicked}
          options={env.categories.map((c) => ({ value: c.id, label: c.name }))}
        />
      </div>
      <Workbench key={model.id} env={env} model={model} category={category} />
    </div>
  );
}
