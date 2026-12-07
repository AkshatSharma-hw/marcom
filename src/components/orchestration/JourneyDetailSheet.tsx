/**
 * One journey, opened from the list. It shows what a row cannot: the steps in
 * order, how far the run has carried people through them, and what the gates
 * decided on the way. Read only: every change is made on the journey's own tabs.
 */

import { ArrowRight } from "lucide-react";

import { Code, DetailSection, Fact, FactGrid } from "@/components/automation/detailKit";
import { WorkflowPreview } from "@/components/platform/WorkflowPreview";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  SENT, SKIPPED_CAP, SKIPPED_CONSENT, cycleText, dateOfDay, fmtPercent, journeyReport, type OrchestrationJourney,
} from "@/data/enterprise/orchestration";
import { fmtDateShort, plural } from "@/lib/format";
import { journeyRoute } from "./route";
import { CycleBadge, JourneyStatusBadge, Note } from "./shared";
import type { OrchestrationEnv } from "./useOrchestrationEnv";

interface JourneyDetailSheetProps {
  env: OrchestrationEnv;
  journey: OrchestrationJourney;
  onClose: () => void;
  /** Opens the journey on the canvas, where its steps are edited. */
  onOpenCanvas: (journeyId: string) => void;
}

export function JourneyDetailSheet({ env, journey, onClose, onOpenCanvas }: JourneyDetailSheetProps) {
  const run = env.runOf(journey.id);
  const regionId = env.scope.regionId;
  const report = run ? journeyReport(journey, run, env.unitOf(journey), regionId) : null;
  const steps = journeyRoute(env, journey, report?.rows ?? null);
  const decisions = env.scopedLedger.filter((r) => r.journeyId === journey.id);
  const count = (outcome: string): number => decisions.filter((r) => r.outcome === outcome).length;
  const { entry } = journey;
  const here = (state: string): number =>
    run ? run.positions.filter((p) => (!regionId || p.regionId === regionId) && p.state === state).length : 0;

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl" data-testid="journey-detail">
        <SheetHeader>
          <SheetTitle>{journey.name}</SheetTitle>
          <SheetDescription>
            <Code>{journey.id}</Code> · version {journey.version} · {journey.origin}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <JourneyStatusBadge status={journey.status} />
            <CycleBadge steps={journey.steps} />
          </div>

          <FactGrid>
            <Fact label="Brand">{env.brandName(journey.brandId)}</Fact>
            <Fact label="Owner">{env.personName(journey.ownerStakeholderId)}</Fact>
            <Fact label="Regions">
              {journey.regionIds.length === 0 ? "Every region" : journey.regionIds.map(env.regionName).join(", ")}
            </Fact>
            <Fact label="Length">{cycleText(journey.steps)}</Fact>
            <Fact label={entry.kind === "audience" ? "Entry audience" : "Entry event"}>
              {entry.kind === "audience" ? env.audienceName(entry.audienceId) : entry.eventName || "No event"}
            </Fact>
            <Fact label="Personas admitted">
              {entry.personaIds.length === 0 ? "Every persona" : entry.personaIds.map(env.personaName).join(", ")}
            </Fact>
            <Fact label="Daily limit">
              <span className="tabular-nums">{entry.dailyLimit}</span> a day
              {entry.kind === "audience" && `, admitted over ${plural(entry.admitOverDays, "day")}`}
            </Fact>
            <Fact label="Holdout">
              <span className="tabular-nums">{fmtPercent(journey.holdoutPct)}</span>, per {env.unitOf(journey)}
            </Fact>
            <Fact label="Launched">{journey.launchedAt ? fmtDateShort(journey.launchedAt) : "Not launched"}</Fact>
            <Fact label="Consent rules">
              {journey.consentReview
                ? `Reviewed by ${env.personName(journey.consentReview.byStakeholderId)}, ${fmtDateShort(journey.consentReview.at)}`
                : "Not reviewed yet"}
            </Fact>
            {journey.overLimit && (
              <Fact label="Over the daily limit" wide>
                Confirmed by {env.personName(journey.overLimit.byStakeholderId)} on {fmtDateShort(journey.overLimit.at)}:{" "}
                {journey.overLimit.perDay.toFixed(1)} a day against a limit of {journey.overLimit.limit}
              </Fact>
            )}
          </FactGrid>

          <DetailSection title="Steps" chip={plural(journey.steps.length, "step")}>
            <Note>
              {report
                ? `Where the simulated run has carried people, up to ${fmtDateShort(dateOfDay(run?.day ?? 0))}.`
                : "Not launched, so nobody has reached a step yet."}
            </Note>
            <WorkflowPreview steps={steps} label={`Steps of ${journey.name}`} orientation="vertical" />
          </DetailSection>

          {report && (
            <DetailSection title="Run so far" chip={`${plural(report.entryTotal, "profile")} entered`}>
              <FactGrid>
                <Fact label="In steps"><span className="tabular-nums">{here("In step")}</span></Fact>
                <Fact label="Waiting on event"><span className="tabular-nums">{here("Waiting on event")}</span></Fact>
                <Fact label="Completed"><span className="tabular-nums">{here("Completed")}</span></Fact>
                <Fact label="Held out"><span className="tabular-nums">{report.holdout}</span></Fact>
              </FactGrid>
            </DetailSection>
          )}

          <DetailSection title="Send decisions" chip={plural(decisions.length, "decision")}>
            {decisions.length === 0 ? (
              <Note>The ledger fills as a simulated run reaches a message step.</Note>
            ) : (
              <FactGrid>
                <Fact label="Passed"><span className="tabular-nums">{count(SENT)}</span></Fact>
                <Fact label="Consent skips"><span className="tabular-nums">{count(SKIPPED_CONSENT)}</span></Fact>
                <Fact label="Cap skips"><span className="tabular-nums">{count(SKIPPED_CAP)}</span></Fact>
              </FactGrid>
            )}
            <Note>Simulated: no message was sent.</Note>
          </DetailSection>

          <div className="flex justify-end gap-2 border-t pt-3">
            <Button variant="outline" onClick={onClose}>Close</Button>
            <Button onClick={() => onOpenCanvas(journey.id)}>
              Open on the canvas <ArrowRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
