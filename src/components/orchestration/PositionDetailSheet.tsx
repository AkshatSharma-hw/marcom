/**
 * One profile in one journey: who it is, where it stands, the route it has
 * taken through the steps and every send decision made for it here. The email
 * goes through the same mask as the grid it was opened from.
 */

import { DetailSection, Fact, FactGrid } from "@/components/automation/detailKit";
import { WorkflowPreview } from "@/components/platform/WorkflowPreview";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { dateOfDay, type JourneyPosition, type JourneyRun, type OrchestrationJourney } from "@/data/enterprise/orchestration";
import { fmtDateShort, plural } from "@/lib/format";
import { positionRoute } from "./route";
import { MaskedValue, Note, OutcomeBadge, PositionBadge } from "./shared";
import type { OrchestrationEnv } from "./useOrchestrationEnv";

interface PositionDetailSheetProps {
  env: OrchestrationEnv;
  journey: OrchestrationJourney;
  run: JourneyRun;
  position: JourneyPosition;
  onClose: () => void;
}

export function PositionDetailSheet({ env, journey, run, position, onClose }: PositionDetailSheetProps) {
  const profile = env.profileText(position.individualId);
  const decisions = env.scopedLedger.filter((r) => r.journeyId === journey.id && r.individualId === position.individualId);
  const lastIn = position.visits[position.visits.length - 1]?.inDay ?? position.enteredDay;
  const heldOut = position.state === "Held out";

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl" data-testid="position-detail">
        <SheetHeader>
          <SheetTitle>{profile.name}</SheetTitle>
          <SheetDescription>In {journey.name}</SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-4">
          <PositionBadge state={position.state} />

          <FactGrid>
            <Fact label="Email"><MaskedValue value={profile.email} masked={env.emailMasked} /></Fact>
            <Fact label="Account">{env.accountName(position.accountId)}</Fact>
            <Fact label="Persona">{env.personaName(position.personaId)}</Fact>
            <Fact label="Region">{env.regionName(position.regionId)}</Fact>
            <Fact label="Arm">{position.arm}</Fact>
            <Fact label="Entered">{fmtDateShort(dateOfDay(position.enteredDay))}</Fact>
            {!heldOut && (
              <Fact label="Days in step"><span className="tabular-nums">{run.day - lastIn}</span></Fact>
            )}
            <Fact label="Passed sends"><span className="tabular-nums">{position.sends}</span></Fact>
            {position.reason && <Fact label="Reason" wide>{position.reason}</Fact>}
          </FactGrid>

          <DetailSection title="Route through the journey" chip={plural(journey.steps.length, "step")}>
            <Note>
              {heldOut
                ? "Held out for measurement, so this profile never enters a step."
                : `Simulated dates, up to ${fmtDateShort(dateOfDay(run.day))}.`}
            </Note>
            <WorkflowPreview steps={positionRoute(env, journey, position)} label={`Route of ${profile.name}`} orientation="vertical" />
          </DetailSection>

          <DetailSection title="Send decisions" chip={plural(decisions.length, "decision")}>
            {decisions.length === 0 ? (
              <Note>No message step has been reached for this profile.</Note>
            ) : (
              <ul className="divide-y rounded-md border">
                {decisions.map((d) => (
                  <li key={d.id} className="space-y-1 p-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{d.stepLabel}</span>
                      <OutcomeBadge outcome={d.outcome} />
                    </div>
                    <div className="text-muted-foreground">
                      {fmtDateShort(d.at)} · {env.channelName(d.channelId)} · consent read: {d.channel}
                    </div>
                    <div className="text-muted-foreground">{d.reason}</div>
                  </li>
                ))}
              </ul>
            )}
            <Note>Simulated: no message was sent.</Note>
          </DetailSection>
        </div>
      </SheetContent>
    </Sheet>
  );
}
