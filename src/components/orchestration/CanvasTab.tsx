/**
 * FR-5.2.01. The journey canvas. Dragging from the palette or between steps is one
 * way to work; every action also has a keyboard path: palette items are buttons, and
 * a focused step moves with Alt and an arrow key.
 */

import { useState, type DragEvent, type KeyboardEvent } from "react";
import { Clock, DoorOpen, Flag, GitFork, Hourglass, Send, type LucideIcon } from "lucide-react";
import { toast } from "sonner";

import {
  insertStep, insertionIndex, isEditable, journeyShapeProblems, journeyStepProblems, moveStep,
  newStep, nextStepId, patchStep, removeStep, stepKindLabel, stepKindsFor, stepLanes, type JourneyStep,
  type OrchestrationJourney, type StepKind,
} from "@/data/enterprise/orchestration";
import { cn } from "@/lib/utils";
import { stepDetail } from "./route";
import { CycleBadge, Note, RoleNote, SectionTitle, StepProblemList } from "./shared";
import { StepInspector } from "./StepInspector";
import type { OrchestrationEnv } from "./useOrchestrationEnv";

const KIND_ICON: Record<StepKind, LucideIcon> = {
  stage: Flag,
  message: Send,
  wait: Clock,
  "event-wait": Hourglass,
  split: GitFork,
  exit: DoorOpen,
};

type Dragged = { type: "new"; kind: StepKind } | { type: "move"; stepId: string };

function DropSlot(props: { slot: number; dragging: boolean; onDrop: (slot: number) => void }) {
  const { slot, dragging, onDrop } = props;
  const [over, setOver] = useState(false);
  return (
    <div
      data-testid={`drop-slot-${slot}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); onDrop(slot); }}
      className={cn(
        "w-2 shrink-0 self-stretch rounded",
        dragging && "w-6 border border-dashed border-primary/40",
        over && "bg-primary/20",
      )}
    />
  );
}

interface StepCardProps {
  env: OrchestrationEnv;
  journey: OrchestrationJourney;
  step: JourneyStep;
  position: number;
  selected: boolean;
  problems: readonly string[];
  editable: boolean;
  onSelect: () => void;
  onDragStart: (e: DragEvent) => void;
  onDragEnd: () => void;
  onKeyDown: (e: KeyboardEvent) => void;
}

function StepCard({ env, journey, step, position, selected, problems, editable, onSelect, onDragStart, onDragEnd, onKeyDown }: StepCardProps) {
  const Icon = KIND_ICON[step.kind];
  const stage = step.kind === "stage";
  return (
    <button
      type="button"
      draggable={editable}
      data-testid="step-card"
      data-step-id={step.id}
      aria-pressed={selected}
      aria-label={`Step ${position}, ${stepKindLabel(step.kind)}: ${step.label}${problems.length > 0 ? `. ${problems.join(", ")}` : ""}`}
      onClick={onSelect}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onKeyDown={onKeyDown}
      className={cn(
        "w-44 shrink-0 rounded-md border bg-card p-2 text-left text-xs shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selected && "border-primary ring-1 ring-primary",
        problems.length > 0 && "border-destructive/60",
        stage && "bg-muted",
        editable && "cursor-grab",
      )}
    >
      <span className="flex items-center gap-1 text-muted-foreground">
        <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
        {position}. {stepKindLabel(step.kind)}
      </span>
      <span className="mt-1 block truncate text-sm font-medium" title={step.label}>{step.label}</span>
      {!stage && <span className="mt-0.5 block truncate text-muted-foreground" title={stepDetail(env, journey, step)}>{stepDetail(env, journey, step)}</span>}
      {problems.length > 0 && <span className="mt-1 block text-destructive">{problems.join(", ")}</span>}
    </button>
  );
}

interface CanvasTabProps {
  env: OrchestrationEnv;
  journey: OrchestrationJourney;
  selectedId: string;
  onSelect: (stepId: string) => void;
}

export function CanvasTab({ env, journey, selectedId, onSelect }: CanvasTabProps) {
  const [dragged, setDragged] = useState<Dragged | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const editable = env.canEditJourney(journey) && isEditable(journey);
  const { steps } = journey;
  const problems = journeyStepProblems(journey, env.context);
  const shape = journeyShapeProblems(steps);
  const problemsOf = (id: string): string[] => problems.find((p) => p.stepId === id)?.problems ?? [];
  const selected = steps.find((s) => s.id === selectedId);
  const write = (next: JourneyStep[]) => env.saveJourney(journey.id, { steps: next });

  const add = (kind: StepKind, slot?: number) => {
    if (!editable) return;
    const id = nextStepId(steps);
    const index = slot ?? insertionIndex(steps, selectedId);
    write(insertStep(steps, newStep(kind, id), index));
    onSelect(id);
    setAnnouncement(`${stepKindLabel(kind)} added at position ${index + 1}.`);
  };

  const move = (stepId: string, slot: number) => {
    if (!editable) return;
    const next = moveStep(steps, stepId, slot);
    write(next);
    const moved = next.findIndex((s) => s.id === stepId);
    setAnnouncement(`${next[moved]?.label} moved to position ${moved + 1} of ${next.length}.`);
  };

  const nudge = (stepId: string, direction: -1 | 1) => {
    const index = steps.findIndex((s) => s.id === stepId);
    move(stepId, direction < 0 ? index - 1 : index + 2);
  };

  const drop = (slot: number) => {
    if (dragged?.type === "new") add(dragged.kind, slot);
    if (dragged?.type === "move") move(dragged.stepId, slot);
    setDragged(null);
  };

  const onCardKey = (stepId: string) => (e: KeyboardEvent) => {
    if (!editable || !e.altKey) return;
    if (e.key === "ArrowLeft") { e.preventDefault(); nudge(stepId, -1); }
    if (e.key === "ArrowRight") { e.preventDefault(); nudge(stepId, 1); }
  };

  const remove = (stepId: string) => {
    write(removeStep(steps, stepId));
    onSelect("");
    toast.success("Step removed");
  };

  return (
    <div className="space-y-3">
      <RoleNote env={env} />
      {env.canEditJourney(journey) && !isEditable(journey) && (
        <Note>This journey has launched, so its steps are locked. Create a new version to change them.</Note>
      )}
      {journey.status === "Draft" && (problems.length > 0 || shape.length > 0) && (
        <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive" data-testid="canvas-blockers">
          <p className="font-medium">This journey cannot be activated yet</p>
          {shape.map((text) => <p key={text}>{text}</p>)}
          <StepProblemList problems={problems} onPick={onSelect} />
        </div>
      )}

      <div className="flex flex-col gap-3 lg:flex-row">
        {editable && (
          <div className="w-full shrink-0 space-y-2 lg:w-44" data-testid="step-palette">
            <SectionTitle>Add a step</SectionTitle>
            <Note>Drag onto the canvas, or press a button to add after the selected step.</Note>
            <div className="grid grid-cols-2 gap-1 lg:grid-cols-1">
              {stepKindsFor(env.modelOf(journey.brandId)).map(({ kind, label, hint }) => {
                const Icon = KIND_ICON[kind];
                return (
                  <button
                    key={kind}
                    type="button"
                    draggable
                    title={hint}
                    aria-label={`Add ${label}`}
                    onClick={() => add(kind)}
                    onDragStart={(e) => {
                      e.dataTransfer?.setData("text/plain", kind);
                      setDragged({ type: "new", kind });
                    }}
                    onDragEnd={() => setDragged(null)}
                    className="flex cursor-grab items-center gap-2 rounded-md border bg-card px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="min-w-0 flex-1 space-y-2" data-testid="journey-canvas">
          <div className="flex flex-wrap items-center gap-2">
            <SectionTitle>Canvas</SectionTitle>
            <CycleBadge steps={steps} />
            {editable && <Note>Keyboard: tab to a step, then hold Alt and press an arrow key to move it.</Note>}
          </div>
          <Note>Each message needs a channel and an asset. Stages, waits, splits and exits send nothing, so they need neither.</Note>
          <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
          {stepLanes(steps).map((lane) => (
            <section key={lane.id} aria-label={lane.title} className="rounded-md border bg-muted/30 p-2">
              <h3 className="mb-1 text-xs font-medium text-muted-foreground">{lane.title}</h3>
              <div className="flex flex-wrap items-stretch gap-y-2">
                {lane.steps.map((step, offset) => {
                  const position = lane.start + offset;
                  return (
                    <div key={step.id} className="flex items-stretch">
                      <DropSlot slot={position} dragging={dragged !== null} onDrop={drop} />
                      <StepCard
                        env={env}
                        journey={journey}
                        step={step}
                        position={position + 1}
                        selected={selectedId === step.id}
                        problems={problemsOf(step.id)}
                        editable={editable}
                        onSelect={() => onSelect(step.id)}
                        onDragStart={(e) => {
                          e.dataTransfer?.setData("text/plain", step.id);
                          setDragged({ type: "move", stepId: step.id });
                        }}
                        onDragEnd={() => setDragged(null)}
                        onKeyDown={onCardKey(step.id)}
                      />
                    </div>
                  );
                })}
                <DropSlot slot={lane.start + lane.steps.length} dragging={dragged !== null} onDrop={drop} />
              </div>
            </section>
          ))}
        </div>

        <div className="w-full shrink-0 lg:w-72">
          {selected ? (
            <StepInspector
              env={env}
              journey={journey}
              step={selected}
              editable={editable}
              onPatch={(patch) => write(patchStep(steps, selected.id, patch))}
              onNudge={(direction) => nudge(selected.id, direction)}
              onRemove={() => remove(selected.id)}
            />
          ) : (
            <div className="rounded-md border border-dashed p-3"><Note>Select a step to see its channel, asset and timing.</Note></div>
          )}
        </div>
      </div>
    </div>
  );
}
