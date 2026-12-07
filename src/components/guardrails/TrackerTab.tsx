/** FR-4.2.04. Studies in scope, then one study's measures as trend lines with intervals. */

import { useState } from "react";
import { LineChart as LineChartIcon, Plus } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import {
  MEASURE_LABEL, studySeries, trendChange, type BrandMeasure, type BrandStudy,
} from "@/data/enterprise/guardrailsHealth";
import { ConfirmDelete, SimulatedLabel } from "./shared";
import { StudyDialog } from "./StudyDialog";
import { TrendChart } from "./TrendChart";
import type { GuardrailsEnv } from "./useGuardrailsEnv";

type Editing = { study?: BrandStudy } | null;

/** The latest wave reads as a change only when it left the previous interval. */
function latestChange(study: BrandStudy, measure: BrandMeasure): string {
  const series = studySeries(study, measure);
  const latest = series[series.length - 1];
  const change = trendChange(series[series.length - 2], latest);
  const figure = `${MEASURE_LABEL[measure]} ${latest.value.toFixed(1)}%`;
  return change ? `${figure} (${change.delta > 0 ? "+" : ""}${change.delta.toFixed(1)} pts)` : figure;
}

export function TrackerTab({ env, studyId, onPick }: { env: GuardrailsEnv; studyId: string | null; onPick: (id: string) => void }) {
  const { scopedStudies, studies } = env.health;
  const [editing, setEditing] = useState<Editing>(null);
  const [removing, setRemoving] = useState<BrandStudy | null>(null);
  const study = scopedStudies.find((s) => s.id === studyId) ?? scopedStudies[0];

  const measures = (s: BrandStudy) => s.measures.map((m) => MEASURE_LABEL[m]).join(", ");
  const columns: Column<BrandStudy>[] = [
    { key: "name", label: "Study", cell: (s) => <><span className="block font-medium">{s.name}</span><span className="font-mono text-xs text-muted-foreground">{s.id}</span></>, sort: (s) => s.name, csv: (s) => s.name },
    { key: "brand", label: "Brand", cell: (s) => env.brandName(s.brandId), sort: (s) => env.brandName(s.brandId), csv: (s) => env.brandName(s.brandId) },
    { key: "market", label: "Market", cell: (s) => env.marketName(s.marketId), sort: (s) => env.marketName(s.marketId), csv: (s) => env.marketName(s.marketId) },
    { key: "measures", label: "Measures", cell: measures, csv: measures },
    { key: "segment", label: "Target segment", cell: (s) => env.segmentName(s.targetSegmentId), sort: (s) => env.segmentName(s.targetSegmentId), csv: (s) => env.segmentName(s.targetSegmentId) },
    { key: "cadence", label: "Cadence", cell: (s) => s.cadence, sort: (s) => s.cadence, csv: (s) => s.cadence },
    { key: "provider", label: "Provider", cell: (s) => s.provider, sort: (s) => s.provider, csv: (s) => s.provider },
    { key: "sample", label: "Sample", right: true, cell: (s) => s.sampleSize, sort: (s) => s.sampleSize, csv: (s) => s.sampleSize },
    {
      key: "latest",
      label: "Latest wave",
      cell: (s) => s.measures.map((m) => <span key={m} className="block whitespace-nowrap text-xs">{latestChange(s, m)}</span>),
      csv: (s) => s.measures.map((m) => latestChange(s, m)).join("; "),
    },
    {
      key: "actions",
      label: "Actions",
      cell: (s) => (
        <div className="flex gap-1">
          <Button variant="ghost" size="sm" aria-label={`Show ${s.id}`} onClick={() => onPick(s.id)}>Show</Button>
          {env.canEditStudies && <Button variant="ghost" size="sm" aria-label={`Edit ${s.id}`} onClick={() => setEditing({ study: s })}>Edit</Button>}
          {env.canEditStudies && <Button variant="ghost" size="sm" aria-label={`Delete ${s.id}`} onClick={() => setRemoving(s)}>Delete</Button>}
        </div>
      ),
    },
  ];

  const add = env.canEditStudies ? (
    <Button size="sm" onClick={() => setEditing({})}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Set up study</Button>
  ) : undefined;

  return (
    <div className="space-y-4">
      <DataList
        id="guardrails-studies"
        rows={scopedStudies}
        columns={columns}
        text={(s) => `${s.id} ${s.name} ${s.provider} ${env.brandName(s.brandId)}`}
        statusOf={(s) => s.cadence}
        statusLabel="cadences"
        defaultHidden={["segment", "sample"]}
        actions={add}
        empty={
          <EmptyState
            icon={LineChartIcon}
            title="A study tracks awareness, consideration and preference for a target segment."
            action={env.canEditStudies ? { label: "Set up study", onClick: () => setEditing({}) } : undefined}
          />
        }
      />
      {study && (
        <section className="space-y-2" aria-label={`Results of ${study.name}`}>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-medium">{study.name}</h2>
            <SimulatedLabel>Simulated results</SimulatedLabel>
            <ExternalDataLabel feed="m4.2-study-results" />
            <span className="text-xs text-muted-foreground">
              {env.segmentName(study.targetSegmentId)}, {env.marketName(study.marketId)}, {study.cadence.toLowerCase()} from {study.provider}, sample {study.sampleSize}. Bands are 95 percent confidence intervals.
            </span>
          </div>
          <div className="grid gap-3 lg:grid-cols-3">
            {study.measures.map((measure) => (
              <TrendChart
                key={measure}
                title={`${MEASURE_LABEL[measure]}, percent of respondents`}
                basis={`${study.cadence} waves from ${study.provider}, sample ${study.sampleSize}`}
                points={studySeries(study, measure)}
                csvName={`${study.id}-${measure}.csv`}
              />
            ))}
          </div>
        </section>
      )}
      {editing && (
        <StudyDialog
          key={editing.study?.id ?? "new"}
          env={env}
          study={editing.study}
          onClose={(savedId) => {
            setEditing(null);
            if (savedId) onPick(savedId);
          }}
        />
      )}
      {removing && (
        <ConfirmDelete
          name={removing.id}
          title={`Delete ${removing.name}?`}
          links={[]}
          linkNote=""
          description="Its results leave the tracker and the brand health index."
          onClose={() => setRemoving(null)}
          onConfirm={() => {
            studies.removeFrom(removing.id);
            toast.success(`${removing.id} deleted`);
            setRemoving(null);
          }}
        />
      )}
    </div>
  );
}
