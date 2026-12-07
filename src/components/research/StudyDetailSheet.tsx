/**
 * One study, read only: where it stands, what it was set up to answer and what
 * hangs off it.
 *
 * The Studies grid can only carry a line per study, and the edit form opens for
 * drafts alone, so a study in field or completed had no place to be read in
 * full. This sheet is that place. It writes nothing: starting, completing and
 * editing stay on the grid and in the form.
 */

import type { ReactNode } from "react";
import { Lock } from "lucide-react";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  METHOD_LABELS, STUDY_BADGE, SURVEY_BADGE,
  type Insight, type ResearchStudy, type Survey,
} from "@/data/enterprise/research";
import { fmtDate, fmtDateShort, plural } from "@/lib/format";

/** What the study has produced. `null` when the role may not see inside the study. */
export interface StudyOutputs {
  surveys: Survey[];
  transcriptCount: number;
}

function Fact({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "min-w-0 sm:col-span-2" : "min-w-0"}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm">{children}</dd>
    </div>
  );
}

/** The study's three stages, read from its status. Nothing here is inferred beyond it. */
function studySteps(study: ResearchStudy, ownerName: string, blockers: readonly string[]): WorkflowStep[] {
  /* RES-001. A setup waiting on its approval has not started, so it is held at draft. */
  const awaiting = study.status === "Awaiting setup approval";
  const started = study.status === "In field" || study.status === "Completed";
  const completed = study.status === "Completed";
  return [
    {
      id: "draft",
      label: "Draft",
      // A draft with something missing is held on its owner, which is amber.
      state: started ? "done" : awaiting || blockers.length > 0 ? "waiting" : "current",
      owner: ownerName,
      note: awaiting ? "Waiting on setup approval" : !started && blockers.length > 0 ? `Needs ${blockers.join(" and ")} before it can start` : undefined,
    },
    {
      id: "field",
      label: "In field",
      state: completed ? "done" : started ? "current" : "upcoming",
      meta: `${fmtDateShort(study.fieldStart)} to ${fmtDateShort(study.fieldEnd)}`,
    },
    {
      id: "completed",
      label: "Completed",
      state: completed ? "done" : "upcoming",
    },
  ];
}

export function StudyDetailSheet({
  study,
  ownerName,
  goalTitle,
  reach,
  segmentNames,
  blockers,
  outputs,
  hiddenOutputCount,
  insights,
  onClose,
}: {
  study: ResearchStudy;
  ownerName: string;
  goalTitle: string;
  reach: string;
  segmentNames: string[];
  /** What the study still needs before it can start; empty once it has started. */
  blockers: string[];
  outputs: StudyOutputs | null;
  /** Surveys and transcripts the role may not see, counted so the gap is stated. */
  hiddenOutputCount: number;
  insights: Insight[];
  onClose: () => void;
}) {
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="overflow-y-auto sm:max-w-lg" data-testid="study-detail">
        <SheetHeader>
          <SheetTitle>{study.name}</SheetTitle>
          <SheetDescription>{study.researchQuestion}</SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-5 text-sm">
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Progress</h3>
              <StatusBadge status={STUDY_BADGE[study.status]}>{study.status}</StatusBadge>
            </div>
            <WorkflowPreview label={`Stages of ${study.name}`} steps={studySteps(study, ownerName, blockers)} />
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Study set-up</h3>
            <dl className="grid gap-3 sm:grid-cols-2">
              <Fact label="Study ID"><span className="font-mono text-xs">{study.id}</span></Fact>
              <Fact label="Owner">{ownerName}</Fact>
              <Fact label="Method">{METHOD_LABELS[study.method]}</Fact>
              <Fact label="Design">{study.design}</Fact>
              <Fact label="Reach">{reach}</Fact>
              <Fact label="Classification">{study.classification}</Fact>
              <Fact label="Field start">{fmtDate(study.fieldStart)}</Fact>
              <Fact label="Field end">{fmtDate(study.fieldEnd)}</Fact>
              <Fact label="Sample size"><span className="tabular-nums">{study.sampleSize}</span></Fact>
              <Fact label="Sample definition">{study.sampleDefinition || "Not set"}</Fact>
              <Fact label="Linked goal" wide>{goalTitle}</Fact>
              <Fact label="Target segments" wide>
                {segmentNames.length === 0 ? (
                  "None yet"
                ) : (
                  <span className="flex flex-wrap gap-1.5 pt-0.5">
                    {segmentNames.map((name) => <Badge key={name} variant="outline" className="font-normal">{name}</Badge>)}
                  </span>
                )}
              </Fact>
            </dl>
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Surveys and interviews</h3>
              {outputs && <CountChip>{plural(outputs.surveys.length, "survey")} · {plural(outputs.transcriptCount, "transcript")}</CountChip>}
            </div>
            {outputs === null ? (
              <p className="inline-flex select-none items-center gap-1 text-xs text-muted-foreground">
                <Lock className="h-3 w-3" aria-hidden="true" />
                {plural(hiddenOutputCount, "survey or transcript", "surveys and transcripts")} hidden by your role
              </p>
            ) : outputs.surveys.length === 0 ? (
              <p className="text-xs text-muted-foreground">No survey belongs to this study yet.</p>
            ) : (
              <ul className="divide-y rounded-md border">
                {outputs.surveys.map((survey) => (
                  <li key={survey.id} className="flex items-center justify-between gap-2 p-2">
                    <span className="min-w-0">
                      <span className="block truncate">{survey.title}</span>
                      <span className="block text-xs text-muted-foreground">{survey.provider} · {plural(survey.questions.length, "question")}</span>
                    </span>
                    <StatusBadge status={SURVEY_BADGE[survey.status]}>{survey.status}</StatusBadge>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Insights from this study</h3>
              <CountChip>{plural(insights.length, "insight")}</CountChip>
            </div>
            {insights.length === 0 ? (
              <p className="text-xs text-muted-foreground">Nothing from this study is in the repository yet.</p>
            ) : (
              <ul className="divide-y rounded-md border">
                {insights.map((insight) => (
                  <li key={insight.id} className="flex items-baseline justify-between gap-2 p-2">
                    <span className="min-w-0">{insight.title}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{insight.confidence} · {fmtDateShort(insight.capturedOn)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
