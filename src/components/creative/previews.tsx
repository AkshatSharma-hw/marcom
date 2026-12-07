/**
 * Pictures of what the briefs page already holds: a brief's route from draft to
 * closed, a concept in the frame its file belongs in, and the fieldwork window of
 * each test. Nothing here decides anything. Every step, bar and line of copy is read
 * from the brief, concept or test as the page's own lists return them, so a role
 * that cannot see a record cannot see its picture either.
 */

import { CountChip } from "@/components/platform/CountChip";
import { DesignPreview, DesignThumb } from "@/components/platform/DesignPreview";
import { GanttChart, type GanttRow } from "@/components/platform/GanttChart";
import { ganttTone } from "@/components/platform/tones";
import { WorkflowPreview, type WorkflowStep, type WorkflowStepState } from "@/components/platform/WorkflowPreview";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  MAX_CONCEPTS, MEASURES, MEASURE_LABELS, conceptsOf, fmtRate, rateOf, winnerOf,
  type BriefProgress, type CreativeBrief, type CreativeConcept, type CreativeTest,
} from "@/data/enterprise/creative";
import { DEMO_TODAY, daysAfter } from "@/lib/demoClock";
import { fmtDateShort, plural } from "@/lib/format";
import { TEST_TONE, conceptFormat } from "./previewRules";
import { ConceptBadge } from "./shared";
import type { CreativeEnv } from "./useCreativeEnv";

const ROUTE: readonly BriefProgress[] = ["Draft", "Concepts", "In test", "Results in", "Decided", "Closed"];

/**
 * A brief's route. Testing is optional in the rules (a decision needs concepts, not
 * a test), so a brief decided without one shows its two test steps as skipped
 * rather than done.
 */
export function BriefRoute({ env, brief }: { env: CreativeEnv; brief: CreativeBrief }) {
  const progress = env.progressOf(brief);
  const at = ROUTE.indexOf(progress);
  const concepts = conceptsOf(brief.id, env.concepts.records);
  const tests = env.tests.records.filter((t) => t.briefId === brief.id);
  const finished = tests.filter((t) => t.status === "Results in");

  const stateOf = (step: BriefProgress, index: number): WorkflowStepState => {
    if (progress === "Closed") {
      if (step === "In test" && tests.length === 0) return "skipped";
      if (step === "Results in" && finished.length === 0) return "skipped";
      if (step === "Decided" && !brief.decision) return "skipped";
      return "done";
    }
    if (index === at) return "current";
    if (index > at) return "upcoming";
    if (step === "In test" && tests.length === 0) return "skipped";
    if (step === "Results in" && finished.length === 0) return "skipped";
    return "done";
  };

  const metaOf = (step: BriefProgress): string | undefined => {
    if (step === "Concepts" && concepts.length > 0) return `${concepts.length} of ${MAX_CONCEPTS} concepts`;
    if (step === "In test" && tests.length > 0) return plural(tests.length, "test");
    if (step === "Results in" && finished.length > 0) return `${finished.length} returned`;
    if (step === "Decided" && brief.decision) return fmtDateShort(brief.decision.decidedOn);
    if (step === "Closed" && progress !== "Closed") return `Deadline ${fmtDateShort(brief.deadline)}`;
    return undefined;
  };

  const steps: WorkflowStep[] = ROUTE.map((step, index) => ({
    id: step,
    label: step,
    state: stateOf(step, index),
    owner: step === "Decided" && brief.decision ? env.personName(brief.decision.approverStakeholderId) : undefined,
    meta: metaOf(step),
    note: stateOf(step, index) === "skipped" ? "Not used on this brief" : undefined,
  }));

  return (
    <div className="rounded-md border p-3" data-testid="brief-route">
      <WorkflowPreview steps={steps} label={`Progress of ${brief.id}`} />
    </div>
  );
}

export function ConceptThumb({ concept, className }: { concept: CreativeConcept; className?: string }) {
  /* No label: the file name is printed beside every thumbnail, and saying it twice helps nobody. */
  return <DesignThumb format={conceptFormat(concept.fileName)} seed={concept.id} className={className} />;
}

/**
 * One concept, full size, with the record beside it. The headline is the concept's
 * own. A concept holds no body copy, so the message and call to action are the
 * brief's, which is what every concept on the brief has to carry.
 */
export function ConceptPreviewDialog(props: {
  env: CreativeEnv;
  brief: CreativeBrief;
  concept: CreativeConcept;
  onClose: () => void;
}) {
  const { env, brief, concept, onClose } = props;
  /* Named only from the list the concept form offers, so an asset outside this brand is never named here. */
  const asset = env.assetOptionsFor(brief.brandId).find((a) => a.id === concept.assetId);
  const tested = env.tests.records.filter((t) => t.briefId === brief.id && t.conceptIds.includes(concept.id));
  const rows: [string, string][] = [
    ["Concept", concept.id],
    ["Brief", `${brief.id}: ${brief.title}`],
    ["Image or file", concept.fileName],
    ["Managed asset", asset?.name ?? (concept.assetId || "None linked")],
    ["Rationale", concept.rationale],
  ];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl" data-testid="concept-preview">
        <DialogHeader>
          <DialogTitle>Preview of {concept.id}</DialogTitle>
          <DialogDescription>{env.brandName(brief.brandId)} · {env.productName(brief.productId)}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 md:grid-cols-[minmax(0,20rem)_1fr]">
          <DesignPreview
            format={conceptFormat(concept.fileName)}
            seed={concept.id}
            brand={env.brandName(brief.brandId)}
            headline={concept.headline}
            body={brief.message}
            cta={brief.callToAction}
            caption="Layout mock-up. Headline from the concept; message and call to action from the brief."
          />
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <ConceptBadge status={concept.status} />
              {brief.decision?.conceptId === concept.id && <CountChip>Recorded decision</CountChip>}
            </div>
            <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[8rem_1fr]">
              {rows.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className={label === "Concept" ? "font-mono text-xs" : undefined}>{value}</dd>
                </div>
              ))}
            </dl>
            <div className="space-y-1.5">
              <h3 className="text-xs font-medium">Tests this concept was in</h3>
              {tested.length === 0 && <p className="text-xs text-muted-foreground">Not tested yet.</p>}
              <ul className="space-y-1.5">
                {tested.map((test) => {
                  const cell = test.cells.find((c) => c.conceptId === concept.id);
                  return (
                    <li key={test.id} className="rounded-md border p-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span><span className="font-mono">{test.id}</span> · {test.type}</span>
                        <span className="text-muted-foreground">
                          {test.status}{winnerOf(test) === concept.id ? " · winner" : ""}
                        </span>
                      </div>
                      {cell && (
                        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-muted-foreground">
                          {MEASURES.filter((m) => test.measures.includes(m)).map((m) => (
                            <span key={m}>{MEASURE_LABELS[m]} <span className="tabular-nums text-foreground">{fmtRate(rateOf(cell, m).ratePct)}</span></span>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * When each test was in the field. A finished test runs from launch to the day its
 * results returned. A running one has no end yet, so its bar stops at today and is
 * dashed to say so.
 */
export function TestWindows({ tests, onResults }: { tests: readonly CreativeTest[]; onResults: (id: string) => void }) {
  if (tests.length === 0) return null;
  const endOf = (test: CreativeTest) => test.resultsOn ?? DEMO_TODAY;
  const first = tests.reduce((min, t) => (t.launchedOn < min ? t.launchedOn : min), tests[0].launchedOn);
  const last = tests.reduce((max, t) => (endOf(t) > max ? endOf(t) : max), DEMO_TODAY);
  const running = tests.filter((t) => t.status === "Running").length;

  const rows: GanttRow[] = [...tests]
    .sort((a, b) => (a.launchedOn < b.launchedOn ? -1 : a.launchedOn > b.launchedOn ? 1 : 0))
    .map((test) => ({
      id: test.id,
      label: <span className="font-mono">{test.id}</span>,
      sub: test.name,
      bars: [{
        id: test.id,
        start: test.launchedOn,
        end: endOf(test),
        label: test.status === "Running" ? "In the field" : winnerOf(test) ? "Winner named" : "No winner",
        tone: ganttTone(TEST_TONE[test.status]),
        detail: `${test.id} · ${test.status} · Simulated`,
        tentative: test.status === "Running",
        onSelect: test.status === "Results in" ? () => onResults(test.id) : undefined,
      }],
    }));

  return (
    <Card data-testid="test-windows">
      <CardHeading
        title="Fieldwork windows"
        description="Launch to results returned, per test. A running test is drawn to today. Click a finished test to open its results."
        right={
          <>
            <CountChip>{plural(tests.length, "test")} · {running} running</CountChip>
          </>
        }
      />
      <CardContent className="pt-0">
        <GanttChart
          rows={rows}
          start={daysAfter(first, -2)}
          end={daysAfter(last, 2)}
          label="Test fieldwork windows"
          rowHeader="Test"
          legend={[
            { label: "Running", tone: ganttTone(TEST_TONE.Running) },
            { label: "Results in", tone: ganttTone(TEST_TONE["Results in"]) },
          ]}
        />
      </CardContent>
    </Card>
  );
}
