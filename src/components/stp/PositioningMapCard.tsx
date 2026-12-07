/**
 * FR-3.2.03, part 3. Points are dragged on the canvas, or moved with the arrow
 * keys. Moves stay on screen until saved, so a drag writes one audit entry and
 * not one per pixel.
 */

import { useRef, useState, type KeyboardEvent } from "react";
import { Map as MapIcon } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  AXIS_SUGGESTIONS, hasErrors, nudgePoint, pointFor, pointFromPixels, validateAxes,
  type MapAxis, type MapPoint, type StpErrors,
} from "@/data/enterprise/stp";
import { cn } from "@/lib/utils";
import type { StpEnv } from "./useStpEnv";

function AxisFields(props: { id: string; title: string; axis: MapAxis; error?: string; disabled: boolean; onChange: (axis: MapAxis) => void }) {
  const { id, title, axis, error, disabled, onChange } = props;
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      <Field id={`${id}-name`} label={`${title} axis`} error={error}>
        <Input id={`${id}-name`} list="stp-axis-suggestions" disabled={disabled} value={axis.name} onChange={(e) => onChange({ ...axis, name: e.target.value })} />
      </Field>
      <Field id={`${id}-low`} label={`${title} low end`}>
        <Input id={`${id}-low`} disabled={disabled} value={axis.low} onChange={(e) => onChange({ ...axis, low: e.target.value })} />
      </Field>
      <Field id={`${id}-high`} label={`${title} high end`}>
        <Input id={`${id}-high`} disabled={disabled} value={axis.high} onChange={(e) => onChange({ ...axis, high: e.target.value })} />
      </Field>
    </div>
  );
}

export function PositioningMapCard({ env, onOpenTab }: { env: StpEnv; onOpenTab: (tab: string) => void }) {
  const { map } = env;
  const canvas = useRef<HTMLDivElement>(null);
  const [xAxis, setXAxis] = useState(map.xAxis);
  const [yAxis, setYAxis] = useState(map.yAxis);
  const [moved, setMoved] = useState<Record<string, MapPoint>>({});
  const [dragging, setDragging] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [errors, setErrors] = useState<StpErrors>({});

  const canMove = (brandId: string) => env.canEditPositioning(brandId);
  const canEditMap = env.scopedPositionings.some((p) => canMove(p.brandId));
  const pointOf = (id: string): MapPoint => moved[id] ?? pointFor(map, id);
  const dirty =
    Object.keys(moved).length > 0 ||
    JSON.stringify([xAxis, yAxis]) !== JSON.stringify([map.xAxis, map.yAxis]);

  const placeAt = (id: string, clientX: number, clientY: number) => {
    const rect = canvas.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    setMoved((current) => ({ ...current, [id]: pointFromPixels(clientX, clientY, rect) }));
  };

  const onKey = (event: KeyboardEvent, id: string, label: string) => {
    const next = nudgePoint(pointOf(id), event.key, event.shiftKey);
    if (!next) return;
    event.preventDefault();
    setMoved((current) => ({ ...current, [id]: next }));
    setAnnouncement(`${label} moved to ${next.x}, ${next.y}.`);
  };

  const save = () => {
    const found = validateAxes(xAxis, yAxis);
    setErrors(found);
    if (hasErrors(found)) return;
    /* Merged, so points outside this scope keep their place. */
    env.maps.updateIn(map.id, { xAxis, yAxis, points: { ...map.points, ...moved } });
    setMoved({});
    toast.success("Positioning map saved.");
  };

  const reset = () => {
    setXAxis(map.xAxis);
    setYAxis(map.yAxis);
    setMoved({});
    setErrors({});
  };

  return (
    <section className="space-y-2" aria-labelledby="stp-part-3">
      <h2 id="stp-part-3" className="text-base font-medium">Part 3: positioning map</h2>
      <Card>
        <CardHeader className="space-y-3 pb-3">
          <datalist id="stp-axis-suggestions">
            {AXIS_SUGGESTIONS.map((name) => <option key={name} value={name} />)}
          </datalist>
          <AxisFields id="axis-x" title="Horizontal" axis={xAxis} error={errors.xName} disabled={!env.canEditAxes} onChange={setXAxis} />
          <AxisFields id="axis-y" title="Vertical" axis={yAxis} error={errors.yName} disabled={!env.canEditAxes} onChange={setYAxis} />
        </CardHeader>
        <CardContent className="space-y-2">
          {env.scopedPositionings.length === 0 ? (
            <EmptyState icon={MapIcon} title="No positioning to place in this scope" hint="Each positioning statement in scope becomes a point on this map." action={{ label: "Go to positioning", onClick: () => onOpenTab("positioning") }} />
          ) : (
            <>
              <p id="stp-map-help" className="text-xs text-muted-foreground">
                Drag a point to place it. With the keyboard, focus a point and use the arrow keys; hold Shift to move five steps.
              </p>
              <div className="grid grid-cols-[auto_1fr] gap-2">
                <div className="flex w-5 flex-col items-center justify-between text-xs text-muted-foreground">
                  <span className="[writing-mode:vertical-rl] rotate-180">{yAxis.high}</span>
                  <span className="[writing-mode:vertical-rl] rotate-180 font-medium">{yAxis.name}</span>
                  <span className="[writing-mode:vertical-rl] rotate-180">{yAxis.low}</span>
                </div>
                <div
                  ref={canvas}
                  role="group"
                  aria-label={`Positioning map: ${xAxis.name} across, ${yAxis.name} up`}
                  aria-describedby="stp-map-help"
                  data-testid="map-canvas"
                  className="relative h-80 touch-none overflow-hidden rounded-md border bg-muted/30"
                >
                  <div className="absolute inset-y-0 left-1/2 border-l border-dashed" aria-hidden="true" />
                  <div className="absolute inset-x-0 top-1/2 border-t border-dashed" aria-hidden="true" />
                  {env.scopedPositionings.map((positioning) => {
                    const label = positioning.category;
                    const point = pointOf(positioning.id);
                    const movable = canMove(positioning.brandId);
                    /* The label reads toward the middle, so a point near the edge stays legible. */
                    const flipped = point.x > 60;
                    return (
                      <button
                        key={positioning.id}
                        type="button"
                        data-testid="map-point"
                        data-point-id={positioning.id}
                        data-x={point.x}
                        data-y={point.y}
                        aria-disabled={!movable}
                        aria-label={`${label}, ${xAxis.name} ${point.x}, ${yAxis.name} ${point.y}${movable ? ". Use the arrow keys to move it." : ""}`}
                        style={flipped ? { right: `${100 - point.x}%`, bottom: `${point.y}%` } : { left: `${point.x}%`, bottom: `${point.y}%` }}
                        className={cn(
                          "absolute z-10 flex translate-y-1/2 select-none items-center gap-1 rounded-sm text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          flipped ? "translate-x-1.5 flex-row-reverse" : "-translate-x-1.5",
                          movable ? (dragging === positioning.id ? "cursor-grabbing" : "cursor-grab") : "cursor-default",
                        )}
                        onPointerDown={(event) => {
                          if (!movable) return;
                          event.currentTarget.setPointerCapture?.(event.pointerId);
                          setDragging(positioning.id);
                        }}
                        onPointerMove={(event) => {
                          if (dragging === positioning.id) placeAt(positioning.id, event.clientX, event.clientY);
                        }}
                        onPointerUp={() => setDragging(null)}
                        onPointerCancel={() => setDragging(null)}
                        onKeyDown={(event) => {
                          if (movable) onKey(event, positioning.id, label);
                        }}
                      >
                        <span className="h-3 w-3 shrink-0 rounded-full border-2 border-background bg-primary" aria-hidden="true" />
                        <span className="max-w-40 truncate rounded-sm bg-background/80 px-1">{label}</span>
                      </button>
                    );
                  })}
                </div>
                <span />
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>{xAxis.low}</span>
                  <span className="font-medium">{xAxis.name}</span>
                  <span>{xAxis.high}</span>
                </div>
              </div>
              <p className="sr-only" aria-live="polite">{announcement}</p>
            </>
          )}
          {canEditMap && (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={save} disabled={!dirty}>Save map</Button>
              <Button size="sm" variant="outline" onClick={reset} disabled={!dirty}>Discard changes</Button>
              {dirty && <span className="text-xs text-muted-foreground" data-testid="map-dirty">Unsaved changes</span>}
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
