/** Edits the selected step. Pickers offer only what the shared rules allow. */

import { useState } from "react";
import { ArrowLeft, ArrowRight, Trash2 } from "lucide-react";

import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ACCOUNT_EVENT_TYPES, WAIT_UNITS, accountEventLabel, assetOptions, channelOptions, consentChannelFor, fmtPercent, stepKindLabel,
  stepProblemsOf, waitDaysOf, type JourneyStep, type OrchestrationJourney, type WaitUnit,
} from "@/data/enterprise/orchestration";
import { Field, Note, PickList, SectionTitle } from "./shared";
import type { OrchestrationEnv } from "./useOrchestrationEnv";

interface StepInspectorProps {
  env: OrchestrationEnv;
  journey: OrchestrationJourney;
  step: JourneyStep;
  editable: boolean;
  onPatch: (patch: Partial<JourneyStep>) => void;
  onNudge: (direction: -1 | 1) => void;
  onRemove: () => void;
}

function Facts({ env, step }: { env: OrchestrationEnv; step: JourneyStep }) {
  const rows: [string, string][] = [];
  if (step.kind === "message") rows.push(["Channel", env.channelName(step.channelId)], ["Asset", env.assetName(step.assetId)]);
  if (step.kind === "wait") rows.push(["Wait", `${step.waitAmount} ${step.waitUnit} (${waitDaysOf(step)} days)`]);
  if (step.kind === "event-wait") rows.push(["Pauses until", accountEventLabel(step.eventTypeId)]);
  if (step.kind === "split") rows.push(["Asks", step.condition || "Not set"], ["Stays on the main path", fmtPercent(step.splitPct)]);
  if (rows.length === 0) return null;
  return (
    <dl className="space-y-1 text-xs">
      {rows.map(([label, value]) => (
        <div key={label}><dt className="text-muted-foreground">{label}</dt><dd>{value}</dd></div>
      ))}
    </dl>
  );
}

export function StepInspector({ env, journey, step, editable, onPatch, onNudge, onRemove }: StepInspectorProps) {
  const [confirming, setConfirming] = useState(false);
  const index = journey.steps.findIndex((s) => s.id === step.id);
  const problems = stepProblemsOf(step, index, journey, env.context);
  const channels = channelOptions(journey.brandId, env.context);
  const assets = assetOptions(journey.brandId, env.context);
  const register = channels.find((c) => c.id === step.channelId);
  const later = journey.steps.slice(index + 1);
  const about = (word: RegExp): string | undefined => problems.find((p) => word.test(p));

  return (
    <div className="space-y-3 rounded-md border p-3" data-testid="step-inspector">
      <div>
        <SectionTitle>Step {index + 1} of {journey.steps.length}</SectionTitle>
        <Note>{stepKindLabel(step.kind)}</Note>
      </div>

      {!editable ? (
        <>
          <p className="text-sm">{step.label}</p>
          <Facts env={env} step={step} />
        </>
      ) : (
        <>
          <Field id={`label-${step.id}`} label="Step name">
            <Input
              key={step.id}
              id={`label-${step.id}`}
              defaultValue={step.label}
              onBlur={(e) => {
                const label = e.target.value.trim();
                if (label && label !== step.label) onPatch({ label });
              }}
            />
          </Field>

          {step.kind === "message" && (
            <>
              <PickList
                label="Channel"
                value={step.channelId}
                onChange={(channelId) => onPatch({ channelId })}
                options={channels.map((c) => ({ value: c.id, label: c.name }))}
                error={about(/channel/i)}
                hint={register ? `Reads ${consentChannelFor(register.kind)} consent at send time.` : undefined}
              />
              <PickList
                label="Message asset"
                value={step.assetId}
                onChange={(assetId) => onPatch({ assetId })}
                options={assets.map((a) => ({ value: a.id, label: `${a.name} (${a.channelKinds.join(", ")})` }))}
                error={about(/asset/i)}
                hint="Approved and in date only. Expired, held and other brands' assets are not offered."
              />
            </>
          )}

          {step.kind === "wait" && (
            <div className="grid grid-cols-2 gap-2">
              <Field id={`wait-${step.id}`} label="Wait for" error={about(/wait/i)}>
                <Input
                  key={step.id}
                  id={`wait-${step.id}`}
                  type="number"
                  min={1}
                  defaultValue={step.waitAmount}
                  onBlur={(e) => onPatch({ waitAmount: Number(e.target.value) })}
                />
              </Field>
              <PickList
                label="Unit"
                value={step.waitUnit}
                onChange={(waitUnit) => onPatch({ waitUnit: waitUnit as WaitUnit })}
                options={WAIT_UNITS.map((u) => ({ value: u, label: u }))}
              />
            </div>
          )}

          {step.kind === "event-wait" && (
            <PickList
              label="Pause until"
              value={step.eventTypeId}
              onChange={(eventTypeId) => onPatch({ eventTypeId })}
              options={ACCOUNT_EVENT_TYPES.map((t) => ({ value: t.id, label: t.label }))}
              error={about(/event|accounts/i)}
              hint="Time alone never moves a profile past this step. It resumes when the event is recorded for its account."
            />
          )}

          {step.kind === "split" && (
            <>
              <Field id={`condition-${step.id}`} label="The decision">
                <Input
                  key={step.id}
                  id={`condition-${step.id}`}
                  defaultValue={step.condition}
                  onBlur={(e) => {
                    if (e.target.value !== step.condition) onPatch({ condition: e.target.value });
                  }}
                />
              </Field>
              <Field id={`split-${step.id}`} label="Stay on the main path (%)" hint="Simulated engagement. Nothing is measured from a real send.">
                <Input
                  key={step.id}
                  id={`split-${step.id}`}
                  type="number"
                  min={0}
                  max={100}
                  defaultValue={step.splitPct}
                  onBlur={(e) => onPatch({ splitPct: Number(e.target.value) })}
                />
              </Field>
              <PickList
                label="The rest go to"
                value={step.branchStepId}
                onChange={(branchStepId) => onPatch({ branchStepId })}
                options={later.map((s) => ({ value: s.id, label: s.label }))}
                error={about(/split/i)}
              />
            </>
          )}

          <div className="flex flex-wrap gap-1 border-t pt-2">
            <Button variant="outline" size="sm" disabled={index === 0} onClick={() => onNudge(-1)}>
              <ArrowLeft className="mr-1 h-3 w-3" aria-hidden="true" /> Move earlier
            </Button>
            <Button variant="outline" size="sm" disabled={index === journey.steps.length - 1} onClick={() => onNudge(1)}>
              Move later <ArrowRight className="ml-1 h-3 w-3" aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>
              <Trash2 className="mr-1 h-3 w-3" aria-hidden="true" /> Remove step
            </Button>
          </div>
        </>
      )}

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {step.label}?</AlertDialogTitle>
            <AlertDialogDescription>A split that leads to this step will lose its path until you choose another.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={onRemove}>Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
