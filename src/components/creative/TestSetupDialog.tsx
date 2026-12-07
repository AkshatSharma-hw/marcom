/**
 * FR-6.1.03. Test setup, for a brief's concepts or, from the positioning tab, for one
 * statement. The cost and any sample warning are on screen before launch.
 */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  MEASURES, MEASURE_LABELS, TEST_TYPES, conceptsOf, emptyTestDraft, estimateSampleCost, minimumSample, personaOptions,
  positioningTestDraft, sampleOf, sampleWarning, testLaunchBlock, validateTestDraft,
  type BriefSide, type CreativeBrief, type Measure, type TestDraft, type TestType,
} from "@/data/enterprise/creative";
import type { DraftErrors } from "@/data/enterprise/programs";
import { hasErrors, type ConceptTest } from "@/data/enterprise/stp";
import { fmtCurrency } from "@/lib/format";
import { BlockedNote, BriefPicker, CheckList, WarningNote } from "./shared";
import type { CreativeEnv } from "./useCreativeEnv";

interface DialogProps {
  env: CreativeEnv;
  /** The briefs this person may test, when the test is for a brief. */
  briefs?: readonly CreativeBrief[];
  startBriefId?: string;
  /** Set when the test answers an M3.2 record. */
  record?: ConceptTest;
  onClose: () => void;
  onLaunched: (id: string) => void;
}

export function TestSetupDialog({ env, briefs = [], startBriefId, record, onClose, onLaunched }: DialogProps) {
  const [briefId, setBriefId] = useState(startBriefId ?? briefs[0]?.id ?? "");
  const [draft, setDraft] = useState<TestDraft>(() => {
    if (!record) return emptyTestDraft();
    const targetSegmentId = env.positioningOf(record.positioningId)?.targetSegmentId ?? "";
    return positioningTestDraft(record, targetSegmentId, personaOptions(env.personas.records, env.sideOfRecord(record)));
  });
  const [errors, setErrors] = useState<DraftErrors>({});
  const [refused, setRefused] = useState<string | null>(null);
  const change = (patch: Partial<TestDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const brief = briefs.find((b) => b.id === briefId);
  const side: BriefSide = record ? env.sideOfRecord(record) : (brief?.side ?? "B2B");
  const brandId = record?.brandId ?? brief?.brandId ?? "";
  const concepts = brief ? conceptsOf(brief.id, env.concepts.records) : [];
  const sample = sampleOf(draft);
  const cells = record ? 1 : draft.conceptIds.length;
  const cost = estimateSampleCost(draft.type, side, sample, cells);
  const warning = sampleWarning(sample, draft.measures);

  const changeMeasures = (next: string[]) => {
    const measures = MEASURES.filter((m) => next.includes(m));
    change({ measures, decisionMeasure: measures.includes(draft.decisionMeasure) ? draft.decisionMeasure : (measures[0] ?? draft.decisionMeasure) });
  };

  const launch = () => {
    const found = validateTestDraft(draft, { standalone: record !== undefined });
    setErrors(found);
    const blocked = brief ? testLaunchBlock(brief) : null;
    setRefused(blocked);
    if (hasErrors(found) || blocked) return;
    const id = record ? env.launchPositioningTest(record, draft) : brief ? env.launchTest(brief, draft) : "";
    if (!id) return;
    toast.success(`${id} launched. Simulated: no panel exists, so nobody was contacted.`);
    onLaunched(id);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl" data-testid="test-setup">
        <DialogHeader>
          <DialogTitle>{record ? `Run ${record.id} here` : "Set up a test"}</DialogTitle>
          <DialogDescription>
            {record ? record.statement : "Fields marked * are required. No panel exists, so results come from the labelled simulate control."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          {refused && <BlockedNote title="Test not launched" items={[refused]} />}
          {!record && (
            <Field label="Brief *">
              <BriefPicker briefs={briefs} value={briefId} onChange={(id) => { setBriefId(id); change({ conceptIds: [], targetSegmentId: "", personaId: "" }); }} />
            </Field>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {record ? (
              <Field label="Test type"><p className="text-sm">Concept</p></Field>
            ) : (
              <PickList label="Test type *" value={draft.type} onChange={(type) => change({ type: type as TestType })} options={TEST_TYPES.map((t) => ({ value: t, label: t }))} />
            )}
            <Field id="test-sample" label="Sample size per concept *" error={errors.sampleSize} hint={`Minimum for the chosen measures: ${minimumSample(draft.measures)}.`}>
              <Input id="test-sample" inputMode="numeric" value={draft.sampleSize} onChange={(e) => change({ sampleSize: e.target.value })} />
            </Field>
            <PickList label="Target segment *" value={draft.targetSegmentId} onChange={(targetSegmentId) => change({ targetSegmentId })} options={env.segmentOptionsFor(brandId, side)} error={errors.targetSegmentId} />
            {draft.type === "Concept" && (
              <PickList label="Target persona *" value={draft.personaId} onChange={(personaId) => change({ personaId })} options={env.personaOptionsFor(side)} error={errors.personaId} hint="Concept tests run against the target persona." />
            )}
          </div>
          <CheckList
            label="Measures *"
            options={MEASURES.map((m) => ({ value: m, label: MEASURE_LABELS[m] }))}
            selected={draft.measures}
            onChange={changeMeasures}
            error={errors.measures}
          />
          {draft.measures.length > 1 && (
            <PickList
              label="Name a winner on *"
              value={draft.decisionMeasure}
              onChange={(m) => change({ decisionMeasure: m as Measure })}
              options={draft.measures.map((m) => ({ value: m, label: MEASURE_LABELS[m] }))}
              error={errors.decisionMeasure}
            />
          )}
          {!record && (
            <CheckList
              label="Concepts *"
              hint={concepts.length < 2 ? "This brief needs at least two concepts on its board." : undefined}
              options={concepts.map((c) => ({ value: c.id, label: `${c.id}: ${c.headline}` }))}
              selected={draft.conceptIds}
              onChange={(conceptIds) => change({ conceptIds })}
              error={errors.conceptIds}
            />
          )}
          {warning && <WarningNote>{warning}</WarningNote>}
          <div className="rounded-md bg-muted/40 p-3 text-xs" data-testid="cost-estimate">
            <p className="font-medium">Estimated sample cost: {fmtCurrency(cost.total)}</p>
            <p className="text-muted-foreground">
              {cost.completes} completes at {fmtCurrency(cost.perComplete)} each for {side} respondents, plus {fmtCurrency(cost.setupFee)} setup. A planning rate, not a panel quote.
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={launch}>Launch test</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
