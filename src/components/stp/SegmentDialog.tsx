/**
 * FR-3.2.02. Define a segment. The size follows the rule as it is typed, and a
 * rule that returns nobody needs a second, deliberate save.
 */

import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SEGMENT_CRITERIA, type TargetSegment } from "@/data/enterprise/brandMarket";
import {
  CRITERION_HINTS, CRITERION_LABELS, RULE_FIELDS, appliesOf, basesFor, computeSegmentSize, draftFromSegment,
  emptySegmentDraft, exampleRule, hasErrors, segmentFieldsFromDraft, sizeWarning, validateSegmentDraft,
  type SegmentBasis, type SegmentDraft, type StpErrors,
} from "@/data/enterprise/stp";
import { nextId } from "@/store/DataStore";
import { SizeCell } from "./shared";
import type { StpEnv } from "./useStpEnv";

const toggled = (list: string[], id: string, on: boolean): string[] =>
  on ? [...list, id] : list.filter((item) => item !== id);

export function SegmentDialog(props: { env: StpEnv; segment?: TargetSegment; onClose: () => void }) {
  const { env, segment, onClose } = props;
  const detail = env.details.records.find((d) => d.id === segment?.id);
  const [draft, setDraft] = useState<SegmentDraft>(() => (segment ? draftFromSegment(segment, detail) : emptySegmentDraft()));
  const [errors, setErrors] = useState<StpErrors>({});
  /* Tied to the rule on screen: changing the rule withdraws the offer to save anyway. */
  const [warned, setWarned] = useState(false);
  const change = (patch: Partial<SegmentDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const changeRule = (rule: string) => {
    change({ rule });
    setWarned(false);
  };

  const brandIds = draft.shared ? [] : draft.brandIds;
  const applies = appliesOf(brandIds, env.edb);
  const bases = basesFor(applies);
  const hasRule = draft.rule.trim() !== "";
  const size = computeSegmentSize({ rule: draft.rule, segmentId: segment?.segmentId ?? "", brandIds }, env.sizing);
  const savedSize = segment ? computeSegmentSize(segment, env.sizing) : null;
  const warning = hasRule ? sizeWarning(size) : null;
  const others = env.segments.records.filter((s) => s.id !== segment?.id);

  const save = (acknowledged: boolean) => {
    const found = validateSegmentDraft(draft, others, applies, segment?.isTarget ?? false);
    setErrors(found);
    if (hasErrors(found)) return;
    if (warning && !acknowledged) {
      setWarned(true);
      return;
    }
    const fields = segmentFieldsFromDraft(draft, applies);
    const about = {
      description: draft.description.trim(),
      basis: draft.basis as SegmentBasis,
      sizeWarningAcknowledged: Boolean(warning),
    };
    if (segment) {
      env.segments.updateIn(segment.id, fields);
      if (detail) env.details.updateIn(segment.id, about);
      else env.details.createIn({ id: segment.id, ...about });
    } else {
      const id = nextId(env.segments.records, "TSG-");
      env.segments.createIn({ id, segmentId: "", isTarget: false, ...fields });
      env.details.createIn({ id, ...about });
    }
    toast.success(`${fields.name} saved.`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{segment ? `Edit ${segment.name}` : "New segment"}</DialogTitle>
          <DialogDescription>A segment is a rule, the size that rule returns, a description and its linked personas.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <ErrorSummary errors={errors} />
          {warned && warning && (
            <div role="alert" className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning/5 p-3 text-xs text-warning">
              <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-medium">{warning} Not saved yet.</p>
                <p>Change the rule, or save anyway if a segment with no profiles is what you intend.</p>
              </div>
            </div>
          )}

          <Field id="segment-name" label="Name" error={errors.name}>
            <Input id="segment-name" value={draft.name} onChange={(e) => change({ name: e.target.value })} />
          </Field>
          <Field id="segment-description" label="Description" error={errors.description}>
            <Textarea id="segment-description" rows={2} value={draft.description} onChange={(e) => change({ description: e.target.value })} />
          </Field>

          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Checkbox
                id="segment-shared"
                checked={draft.shared}
                onCheckedChange={(on) => change({ shared: on === true })}
              />
              <Label htmlFor="segment-shared">Shared across every brand</Label>
            </div>
            {!draft.shared && (
              <fieldset className="space-y-1.5">
                <legend className="text-sm font-medium">Brands</legend>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {env.db.brands.filter((b) => env.canEditPositioning(b.id) || draft.brandIds.includes(b.id)).map((brand) => (
                    <div key={brand.id} className="flex items-center gap-2">
                      <Checkbox
                        id={`segment-brand-${brand.id}`}
                        checked={draft.brandIds.includes(brand.id)}
                        onCheckedChange={(on) => change({ brandIds: toggled(draft.brandIds, brand.id, on === true) })}
                      />
                      <Label htmlFor={`segment-brand-${brand.id}`} className="font-normal">{brand.name}</Label>
                    </div>
                  ))}
                </div>
              </fieldset>
            )}
            {errors.brandIds && <p className="text-xs text-destructive">{errors.brandIds}</p>}
          </div>

          <PickList
            id="segment-basis"
            label="Segment type"
            value={bases.includes(draft.basis as SegmentBasis) ? draft.basis : ""}
            onChange={(basis) => change({ basis: basis as SegmentBasis })}
            options={bases.map((basis) => ({ value: basis, label: basis }))}
            hint={applies === "B2B" ? "A B2B segment is firmographic." : applies === "B2C" ? "A B2C segment is demographic, lifestyle or need-based." : undefined}
            error={errors.basis}
          />

          <Field id="segment-rule" label="Rule" error={errors.rule}>
            <Textarea id="segment-rule" rows={2} className="font-mono text-xs" value={draft.rule} onChange={(e) => changeRule(e.target.value)} />
          </Field>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>Machine-readable fields: {RULE_FIELDS.map((f) => f.key).join(", ")}.</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7"
              onClick={() => changeRule(exampleRule((draft.basis || bases[0]) as SegmentBasis, env.sizing))}
            >
              Use an example rule
            </Button>
          </div>

          <div className="rounded-md border p-3 text-sm" data-testid="size-preview" aria-live="polite">
            {hasRule ? (
              <>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="inline-flex items-center gap-1.5">New size <SizeCell size={size} /></span>
                  {savedSize && <span className="inline-flex items-center gap-1.5 text-muted-foreground">Saved size <SizeCell size={savedSize} /></span>}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{size.note}</p>
                {warning && (
                  <p className="mt-1 flex items-center gap-1 text-xs text-warning">
                    <TriangleAlert className="h-3 w-3" aria-hidden="true" /> {warning}
                  </p>
                )}
              </>
            ) : (
              <p className="text-xs text-muted-foreground">Write a rule to see its size before saving.</p>
            )}
          </div>

          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Linked personas</legend>
            {segment?.isTarget && <p className="text-xs text-muted-foreground">This segment is a target, so it keeps at least one persona.</p>}
            <div className="grid gap-1.5 sm:grid-cols-2">
              {env.db.customerPersonas.map((persona) => (
                <div key={persona.id} className="flex items-center gap-2">
                  <Checkbox
                    id={`segment-persona-${persona.id}`}
                    checked={draft.personaIds.includes(persona.id)}
                    onCheckedChange={(on) => change({ personaIds: toggled(draft.personaIds, persona.id, on === true) })}
                  />
                  <Label htmlFor={`segment-persona-${persona.id}`} className="font-normal">{env.personaLabel(persona.id)}</Label>
                </div>
              ))}
            </div>
            {errors.personaIds && <p className="text-xs text-destructive">{errors.personaIds}</p>}
          </fieldset>

          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Criterion scores, 0 to 10</legend>
            <p className="text-xs text-muted-foreground">A higher score is always better. {CRITERION_HINTS.competition}</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {SEGMENT_CRITERIA.map((criterion) => (
                <Field key={criterion} id={`segment-score-${criterion}`} label={`${CRITERION_LABELS[criterion]} score`} error={errors[`scores.${criterion}`]}>
                  <Input
                    id={`segment-score-${criterion}`}
                    inputMode="numeric"
                    value={draft.scores[criterion]}
                    onChange={(e) => change({ scores: { ...draft.scores, [criterion]: e.target.value } })}
                  />
                </Field>
              ))}
            </div>
          </fieldset>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          {warned && warning ? (
            <Button variant="outline" onClick={() => save(true)}>Save anyway</Button>
          ) : (
            <Button onClick={() => save(false)}>Save segment</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
