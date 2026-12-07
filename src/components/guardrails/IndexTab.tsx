/** FR-4.2.05. The index history, the CMO's weights and the log of every change. */

import { useState } from "react";
import { History } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  BRAND_MEASURES, MEASURE_LABEL, validateWeightDraft, weightChangeFor, weightDraftOf, weightSummary, weightTotal,
  type WeightChange, type WeightDraft, type WeightSet,
} from "@/data/enterprise/guardrailsHealth";
import type { DraftErrors } from "@/data/enterprise/programs";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import { fmtDate } from "@/lib/format";
import { nextId } from "@/store/DataStore";
import { SimulatedLabel } from "./shared";
import { TrendChart } from "./TrendChart";
import { hasErrors, type GuardrailsEnv } from "./useGuardrailsEnv";

const indexText = (value: number | null): string => (value === null ? "No figure" : value.toFixed(1));

function WeightsCard({ env }: { env: GuardrailsEnv }) {
  const { weights, weightRows, weightChanges, studies } = env.health;
  const [draft, setDraft] = useState<WeightDraft>(() => weightDraftOf(weights));
  const [errors, setErrors] = useState<DraftErrors>({});
  const readOnly = !env.canSetIndexWeights;

  const save = () => {
    const found = validateWeightDraft(draft, weights);
    setErrors(found);
    if (hasErrors(found)) return;
    const after: WeightSet = {
      awareness: Number(draft.awareness),
      consideration: Number(draft.consideration),
      preference: Number(draft.preference),
    };
    const change = weightChangeFor(weights, after, {
      studies: studies.records,
      reason: draft.reason,
      actorId: env.actorId,
      changedOn: DEMO_NOW_ISO,
    });
    weightRows.updateIn(weights.id, after);
    weightChanges.createIn({ ...change, id: nextId(weightChanges.records, "WCH-") });
    setDraft((d) => ({ ...d, reason: "" }));
    toast.success(`Index history recalculated across ${change.periodsRecalculated} periods`);
  };

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div>
          <h2 className="text-sm font-medium">Index weights</h2>
          <p className="text-xs text-muted-foreground">
            {readOnly ? "Only the CMO sets the weights." : "A change re-runs the whole index history and is logged."}
          </p>
        </div>
        <ErrorSummary errors={errors} />
        <div className="grid gap-3 sm:grid-cols-3">
          {BRAND_MEASURES.map((measure) => (
            <Field key={measure} id={`weight-${measure}`} label={`${MEASURE_LABEL[measure]} weight`} error={errors[measure]}>
              <Input
                id={`weight-${measure}`}
                inputMode="numeric"
                disabled={readOnly}
                value={draft[measure]}
                onChange={(e) => setDraft((d) => ({ ...d, [measure]: e.target.value }))}
              />
            </Field>
          ))}
        </div>
        <p className={errors.total ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
          {errors.total ?? `Total ${weightTotal(draft)} of 100`}
        </p>
        {!readOnly && (
          <>
            <Field id="weight-reason" label="Reason for the change" error={errors.reason}>
              <Input id="weight-reason" value={draft.reason} onChange={(e) => setDraft((d) => ({ ...d, reason: e.target.value }))} />
            </Field>
            <Button size="sm" onClick={save}>Save weights</Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function IndexTab({ env }: { env: GuardrailsEnv }) {
  const { history, weights, weightChanges, scopedStudies } = env.health;

  const columns: Column<WeightChange>[] = [
    { key: "on", label: "Changed", cell: (c) => <span className="whitespace-nowrap">{fmtDate(c.changedOn)}</span>, sort: (c) => c.changedOn, csv: (c) => c.changedOn },
    { key: "by", label: "By", cell: (c) => env.personName(c.changedByStakeholderId), csv: (c) => env.personName(c.changedByStakeholderId) },
    { key: "before", label: "Before", cell: (c) => weightSummary(c.before), csv: (c) => weightSummary(c.before) },
    { key: "after", label: "After", cell: (c) => weightSummary(c.after), csv: (c) => weightSummary(c.after) },
    { key: "index", label: "Latest index", cell: (c) => `${indexText(c.indexBefore)} to ${indexText(c.indexAfter)}`, csv: (c) => `${indexText(c.indexBefore)} to ${indexText(c.indexAfter)}` },
    { key: "periods", label: "Periods recalculated", right: true, cell: (c) => c.periodsRecalculated, csv: (c) => c.periodsRecalculated },
    { key: "reason", label: "Reason", cell: (c) => c.reason, csv: (c) => c.reason },
  ];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 lg:grid-cols-2">
        {history.length > 0 ? (
          <TrendChart
            title={`Brand health index, ${weightSummary(weights)}`}
            basis={`Weighted from ${scopedStudies.length} ${scopedStudies.length === 1 ? "study" : "studies"} in this scope, each quarter on every study's latest wave`}
            points={history}
            csvName="brand-health-index.csv"
          />
        ) : (
          <EmptyState icon={History} title="The index needs a study in this scope." />
        )}
        <div className="space-y-3">
          <WeightsCard env={env} />
          <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <SimulatedLabel />
            <ExternalDataLabel feed="m4.2-index-waves" />
            From {scopedStudies.length} {scopedStudies.length === 1 ? "study" : "studies"} in this scope. Each quarter uses every study's latest wave.
          </p>
        </div>
      </div>
      <section className="space-y-2" aria-label="Weight change log">
        <h2 className="text-sm font-medium">Weight change log</h2>
        <DataList
          id="guardrails-weight-log"
          rows={weightChanges.records}
          columns={columns}
          text={(c) => `${c.reason} ${env.personName(c.changedByStakeholderId)}`}
          empty={<p className="text-sm text-muted-foreground">No weight changes yet.</p>}
        />
      </section>
    </div>
  );
}
