/** FR-3.1.01. Six PESTEL factors and four SWOT quadrants for each segment. */

import { useState } from "react";
import { Grid2x2, List, Pencil, Plus, Trash2, Layers } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { CardHeading } from "@/components/platform/CardHeading";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { SourceConfidence, TargetSegment } from "@/data/enterprise/brandMarket";
import {
  PESTEL_FACTORS, SOURCE_CONFIDENCE_LEVELS, SWOT_QUADRANTS, analysisWriteRefusal, categoryOfSegment, defaultSegment, draftFromEntry,
  emptyAnalysisDraft, entryFromDraft, factorPrompt, freshnessTile, hasErrors, isEntryStale, lensOfModel, nextMarketId,
  sourceById, validateAnalysisDraft,
  type AnalysisDraft, type AnalysisEntry, type AnalysisFactor, type AnalysisFramework, type MarketErrors,
} from "@/data/enterprise/market";
import type { BusinessModel } from "@/data/enterprise/types";
import { fmtDate, plural } from "@/lib/format";
import { FreshnessBadge, ReadOnlyNote, SourcedFigure } from "./shared";
import type { MarketEnv } from "./useMarketEnv";

const ALL_REGIONS = "all";

interface EntryTarget {
  segmentId: string;
  framework: AnalysisFramework;
  factor: AnalysisFactor;
  entry?: AnalysisEntry;
}

function EntryDialog(props: { env: MarketEnv; target: EntryTarget; model: BusinessModel; onClose: () => void }) {
  const { env, target, model, onClose } = props;
  const [draft, setDraft] = useState<AnalysisDraft>(() => (target.entry ? draftFromEntry(target.entry) : emptyAnalysisDraft()));
  const [errors, setErrors] = useState<MarketErrors>({});
  const change = (patch: Partial<AnalysisDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const pickSource = (sourceId: string) => {
    const level = sourceById(env.allSources, sourceId)?.confidence;
    change({ sourceId, confidence: draft.confidence || level || "" });
  };

  const save = () => {
    const found = validateAnalysisDraft(draft);
    setErrors(found);
    if (hasErrors(found)) return;
    const refusal = env.analysisRefusal(target.segmentId);
    if (refusal) {
      toast.error("Entry not saved", { description: refusal });
      onClose();
      return;
    }
    const { segmentId, framework, factor } = target;
    const record = entryFromDraft(draft, { segmentId, framework, factor }, target.entry?.authorStakeholderId ?? env.actorId);
    if (target.entry) env.analysis.updateIn(target.entry.id, record);
    else env.analysis.createIn({ id: nextMarketId("ANL", env.analysis.records), ...record });
    toast.success(`${target.factor} entry saved`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{target.entry ? "Edit" : "Add"} {target.factor.toLowerCase()} entry</DialogTitle>
          <DialogDescription>{factorPrompt(target.factor, model)}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <Field id="entry-text" label="Finding" error={errors.text}>
            <Textarea id="entry-text" value={draft.text} onChange={(e) => change({ text: e.target.value })} />
          </Field>
          <PickList id="entry-source" label="Source" value={draft.sourceId} onChange={pickSource} options={env.sourceOptions} error={errors.sourceId} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="entry-date" label="Date" error={errors.date}>
              <Input id="entry-date" type="date" value={draft.date} onChange={(e) => change({ date: e.target.value })} />
            </Field>
            <PickList
              id="entry-confidence"
              label="Confidence"
              value={draft.confidence}
              onChange={(value) => change({ confidence: value as SourceConfidence })}
              options={SOURCE_CONFIDENCE_LEVELS.map((level) => ({ value: level, label: level }))}
              error={errors.confidence}
            />
          </div>
          <PickList
            id="entry-region"
            label="Region"
            value={draft.regionId || ALL_REGIONS}
            onChange={(value) => change({ regionId: value === ALL_REGIONS ? "" : value })}
            options={[{ value: ALL_REGIONS, label: "All regions" }, ...env.db.regions.map((r) => ({ value: r.id, label: r.name }))]}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save entry</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FactorCard(props: {
  env: MarketEnv;
  canWrite: boolean;
  factor: AnalysisFactor;
  model: BusinessModel;
  entries: AnalysisEntry[];
  onAdd: () => void;
  onEdit: (entry: AnalysisEntry) => void;
  onRemove: (entry: AnalysisEntry) => void;
}) {
  const { env, canWrite, factor, model, entries, onAdd, onEdit, onRemove } = props;
  return (
    <Card data-testid={`factor-${factor}`}>
      <CardHeading
        icon={<List />}
        title={factor}
        description={factorPrompt(factor, model)}
        right={canWrite && (
          <Button variant="ghost" size="sm" className="h-7" aria-label={`Add ${factor.toLowerCase()} entry`} onClick={onAdd}>
            <Plus className="mr-1 h-3 w-3" aria-hidden="true" /> Add
          </Button>
        )}
        className="pb-2"
      />
      <CardContent className="space-y-2">
        {entries.length === 0 && <p className="text-xs text-muted-foreground">No entries yet.</p>}
        {entries.map((entry) => (
          <div key={entry.id} className="space-y-1 rounded-md border p-2 text-sm" data-testid="analysis-entry">
            <p>{entry.text}</p>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <SourcedFigure sourceName={env.sourceName(entry.sourceId)} date={entry.date} confidence={entry.confidence}>
                {env.sourceName(entry.sourceId) || "Source"}
              </SourcedFigure>
              <span>{entry.confidence} confidence</span>
              {entry.regionId && <span>{env.regionName(entry.regionId)}</span>}
              <FreshnessBadge stale={isEntryStale(entry, env.allSources)} />
              {canWrite && (
                <span className="ml-auto flex gap-1">
                  <Button variant="ghost" size="icon" className="h-6 w-6" aria-label={`Edit entry ${entry.id}`} onClick={() => onEdit(entry)}>
                    <Pencil className="h-3 w-3" aria-hidden="true" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-6 w-6" aria-label={`Delete entry ${entry.id}`} onClick={() => onRemove(entry)}>
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                  </Button>
                </span>
              )}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

const frameworkOf = (factor: AnalysisFactor): AnalysisFramework =>
  (PESTEL_FACTORS as readonly string[]).includes(factor) ? "PESTEL" : "SWOT";

export function AnalysisTab({ env }: { env: MarketEnv }) {
  const [picked, setPicked] = useState("");
  const [target, setTarget] = useState<EntryTarget | null>(null);
  const [removing, setRemoving] = useState<AnalysisEntry | null>(null);

  /* MKT-003: open on a segment of the reader's own brand, not the first shared one. */
  const segment: TargetSegment | undefined =
    env.scopedSegments.find((s) => s.id === picked) ?? defaultSegment(env.scopedSegments, env.scope);
  if (!segment) {
    return <EmptyState icon={Layers} title="PESTEL and SWOT entries are held per target segment, and none is in this scope." action={{ label: "Show all brands", onClick: env.clearScope }} />;
  }

  const category = categoryOfSegment(segment, env.seed.categories);
  /* MKT-003: write controls follow the brands of the category the entries read against. */
  const writeRefusal = analysisWriteRefusal(env.role, segment, env.scope, env.seed.categories);
  const canWrite = writeRefusal === null;
  const model: BusinessModel = segment.applies === "both" ? (category?.model ?? "mixed") : segment.applies;
  const here = env.scopedEntries.filter((e) => e.segmentId === segment.id);
  const entriesIn = (factors: readonly AnalysisFactor[]): string =>
    plural(here.filter((e) => factors.includes(e.factor)).length, "entry", "entries");
  const staleEntries = env.scopedEntries.filter((e) => isEntryStale(e, env.allSources)).length;
  const card = (factor: AnalysisFactor) => (
    <FactorCard
      key={factor}
      env={env}
      canWrite={canWrite}
      factor={factor}
      model={model}
      entries={here.filter((e) => e.factor === factor)}
      onAdd={() => setTarget({ segmentId: segment.id, framework: frameworkOf(factor), factor })}
      onEdit={(entry) => setTarget({ segmentId: entry.segmentId, framework: entry.framework, factor: entry.factor, entry })}
      onRemove={setRemoving}
    />
  );

  const columns: Column<AnalysisEntry>[] = [
    { key: "segment", label: "Segment", cell: (e) => env.segmentName(e.segmentId), sort: (e) => env.segmentName(e.segmentId), csv: (e) => env.segmentName(e.segmentId) },
    { key: "factor", label: "Factor", cell: (e) => `${e.framework}: ${e.factor}`, sort: (e) => e.factor, csv: (e) => `${e.framework}: ${e.factor}` },
    { key: "text", label: "Finding", cell: (e) => <span className="block max-w-md">{e.text}</span>, csv: (e) => e.text },
    { key: "source", label: "Source", cell: (e) => env.sourceName(e.sourceId), sort: (e) => env.sourceName(e.sourceId), csv: (e) => env.sourceName(e.sourceId) },
    { key: "date", label: "Date", cell: (e) => fmtDate(e.date), sort: (e) => e.date, csv: (e) => e.date },
    { key: "confidence", label: "Confidence", cell: (e) => e.confidence, sort: (e) => e.confidence, csv: (e) => e.confidence },
    { key: "region", label: "Region", cell: (e) => env.regionName(e.regionId), sort: (e) => env.regionName(e.regionId), csv: (e) => env.regionName(e.regionId) },
    {
      key: "freshness",
      label: "Freshness",
      cell: (e) => <FreshnessBadge stale={isEntryStale(e, env.allSources)} />,
      sort: (e) => (isEntryStale(e, env.allSources) ? 0 : 1),
      csv: (e) => (isEntryStale(e, env.allSources) ? "Stale" : "Fresh"),
    },
  ];

  const remove = () => {
    if (!removing) return;
    const refusal = env.analysisRefusal(removing.segmentId);
    if (refusal) {
      toast.error("Entry not deleted", { description: refusal });
      setRemoving(null);
      return;
    }
    env.analysis.removeFrom(removing.id);
    toast.success("Entry deleted");
    setRemoving(null);
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-2">
          <PickList
            id="analysis-segment"
            label="Segment"
            value={segment.id}
            onChange={setPicked}
            options={env.scopedSegments.map((s) => ({ value: s.id, label: s.name }))}
          />
          <p className="text-sm text-muted-foreground">
            {lensOfModel(model).title}. {category ? `Reads against ${category.name}.` : ""}
            {segment.personaIds.length > 0 && ` Personas: ${segment.personaIds.map(env.personaName).join(", ")}.`}
          </p>
          {writeRefusal && <ReadOnlyNote who={writeRefusal} />}
        </div>
        <GovernedKpiTile {...freshnessTile(env.scopedEntries, env.allSources).view} />
      </div>

      <section className="space-y-2" aria-label="PESTEL">
        <SectionHeading icon={<Layers />} title="PESTEL" summary={`${entriesIn(PESTEL_FACTORS)} for this segment · ${PESTEL_FACTORS.length} factors`} />
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{PESTEL_FACTORS.map(card)}</div>
      </section>
      <section className="space-y-2" aria-label="SWOT">
        <SectionHeading icon={<Grid2x2 />} title="SWOT" summary={`${entriesIn(SWOT_QUADRANTS)} for this segment · ${SWOT_QUADRANTS.length} quadrants`} />
        <div className="grid gap-3 md:grid-cols-2">{SWOT_QUADRANTS.map(card)}</div>
      </section>

      <section className="space-y-2" aria-label="All entries">
        <SectionHeading
          icon={<List />}
          title="All entries in scope"
          tone={staleEntries > 0 ? "destructive" : "neutral"}
          summary={`${plural(env.scopedEntries.length, "entry", "entries")} · ${staleEntries} stale`}
        />
        <DataList
          id="market-analysis"
          rows={env.scopedEntries}
          columns={columns}
          text={(e) => `${e.text} ${e.factor} ${env.segmentName(e.segmentId)}`}
          statusOf={(e) => (isEntryStale(e, env.allSources) ? "Stale" : "Fresh")}
          statusLabel="freshness"
          defaultHidden={["region"]}
          empty={
            <EmptyState
              icon={Layers}
              title="Every PESTEL and SWOT entry in scope is listed here."
              action={canWrite ? { label: "Add an entry", onClick: () => setTarget({ segmentId: segment.id, framework: "PESTEL", factor: PESTEL_FACTORS[0] }) } : undefined}
            />
          }
        />
      </section>

      {target && <EntryDialog key={target.entry?.id ?? target.factor} env={env} target={target} model={model} onClose={() => setTarget(null)} />}

      <AlertDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this entry?</AlertDialogTitle>
            <AlertDialogDescription>{removing?.text}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep entry</AlertDialogCancel>
            <AlertDialogAction onClick={remove}>Delete entry</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
