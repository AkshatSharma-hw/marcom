/** FR-5.2.01 and FR-5.2.02. The last check before launch, and the only way to launch. */

import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { activationReport, brandClockDay, fmtPercent, planActivation, type OrchestrationJourney } from "@/data/enterprise/orchestration";
import { plural } from "@/lib/format";
import { Note, Stat, StepProblemList, WarningNote } from "./shared";
import type { OrchestrationEnv } from "./useOrchestrationEnv";

interface ActivateDialogProps {
  env: OrchestrationEnv;
  journey: OrchestrationJourney;
  onClose: () => void;
  onPickStep: (stepId: string) => void;
}

export function ActivateDialog({ env, journey, onClose, onPickStep }: ActivateDialogProps) {
  const [confirmed, setConfirmed] = useState(false);
  const report = activationReport(journey, env.context);
  const { volume } = report;
  const canLaunch = !report.blocked && (!report.needsConfirmation || confirmed);

  const activate = () => {
    const day = brandClockDay(journey.brandId, env.runs.records);
    const plan = planActivation(journey, env.context, { day, byStakeholderId: env.actorId }, confirmed);
    if (!plan.ok) return;
    env.saveJourney(journey.id, plan.patch);
    env.runs.createIn(plan.run);
    toast.success(`${journey.name} activated. No message is sent: use Simulate to step it forward.`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Activate {journey.name}</DialogTitle>
          <DialogDescription>Activation starts entry. The holdout is fixed from this point.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          {report.blocked && (
            <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive" data-testid="activation-blockers">
              <p className="font-medium">
                {report.stepProblems.length > 0
                  ? `${plural(report.stepProblems.length, "step")} must be fixed before this journey can go live`
                  : "This must be fixed before this journey can go live"}
              </p>
              <StepProblemList problems={report.stepProblems} onPick={(id) => { onPickStep(id); onClose(); }} />
              {[...report.freezeProblems, ...report.shapeProblems, ...report.entryProblems].map((text) => <p key={text}>{text}</p>)}
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            <Stat label="Expected per day" value={volume.perDay.toFixed(1)} testId="expected-volume" />
            <Stat label="Daily limit" value={volume.limit} />
            <Stat label="Holdout" value={fmtPercent(journey.holdoutPct)} />
          </div>
          <Note>{volume.basis}. Holdout is measured per {env.unitOf(journey)}.</Note>

          {volume.overLimit && (
            <WarningNote testId="volume-warning">
              <p>{volume.message}</p>
              <div className="flex items-center gap-2">
                <Checkbox id="confirm-over-limit" checked={confirmed} onCheckedChange={(on) => setConfirmed(on === true)} />
                <Label htmlFor="confirm-over-limit" className="text-xs font-normal">
                  I confirm entering more than the daily limit
                </Label>
              </div>
            </WarningNote>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!canLaunch} onClick={activate}>Activate journey</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
