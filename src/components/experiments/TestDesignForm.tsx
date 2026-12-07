/** FR-8.2.01. Saving stores a planned test; launching happens from the design list. */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  addDays, designOptionsFor, draftBelowMinimum, draftBrandIds, draftFromTest, draftMinimum, draftModels,
  emptyDraft, fmtCount, kpisForBrands, ownerOptions, plannedArms, programOptions, reconcileDraft, validateDraft,
  type DraftContext, type DraftErrors, type TestDraft,
} from "@/data/enterprise/experiments";
import { businessModelOf, kpiUnitLabel } from "@/data/enterprise";
import type { LoopTest } from "@/data/enterprise/loop";
import { fmtDate } from "@/lib/format";
import { ErrorSummary, Field } from "./parts";
import type { ExperimentsEnv } from "./useExperiments";

function Pick(props: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
}) {
  return (
    <Select value={props.value} onValueChange={props.onChange}>
      <SelectTrigger id={props.id}>
        <SelectValue placeholder={props.placeholder ?? "Choose"} />
      </SelectTrigger>
      <SelectContent>
        {props.options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function Row({ children }: { children: ReactNode }) {
  return <div className="grid gap-3 sm:grid-cols-2">{children}</div>;
}

const NO_CAMPAIGN = "none";

export function TestDesignForm(props: {
  env: ExperimentsEnv;
  existing?: LoopTest;
  defaultBrandId?: string;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const { env, existing, defaultBrandId, onClose, onSaved } = props;
  const { db, edb, programs } = env;
  const ctx: DraftContext = {
    edb,
    programs,
    stakeholders: db.stakeholders,
    keepOwnerId: existing?.ownerStakeholderId,
  };

  const myBrands = db.brands.filter((b) => env.myBrandIds.includes(b.id));
  const startBrand =
    myBrands.find((b) => b.id === defaultBrandId && programOptions(b.id, programs).length > 0) ??
    myBrands.find((b) => programOptions(b.id, programs).length > 0) ??
    myBrands[0];

  const [draft, setDraft] = useState<TestDraft>(() =>
    existing
      ? draftFromTest(existing, env.governanceOf(existing.id))
      : reconcileDraft(emptyDraft(startBrand?.id ?? ""), ctx, env.me?.id),
  );
  const [errors, setErrors] = useState<DraftErrors>({});

  /* Save sits at the foot of a scrolling form and the summary at its head. */
  const summary = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (Object.keys(errors).length > 0) summary.current?.scrollIntoView({ block: "nearest" });
  }, [errors]);

  const set = (patch: Partial<TestDraft>): void => setDraft((prev) => ({ ...prev, ...patch }));
  /** A change the other picks depend on. */
  const setLinked = (patch: Partial<TestDraft>): void =>
    setDraft((prev) => reconcileDraft({ ...prev, ...patch }, ctx, env.me?.id));

  const brandIds = draftBrandIds(draft);
  const kpis = kpisForBrands(brandIds, edb);
  const kpi = kpis.find((k) => k.id === draft.primaryKpiId);
  const designs = designOptionsFor(draftModels(draft, edb), kpi);
  const program = programs.find((p) => p.id === draft.programId);
  const campaigns = db.campaigns.filter((c) => program?.campaignIds.includes(c.id));
  const minimum = draftMinimum(draft);
  const below = draftBelowMinimum(draft);
  const arms = plannedArms({
    sampleSizePerArm: Number(draft.sampleSizePerArm) || 0,
    treatmentSplitPct: Number(draft.treatmentSplitPct) || 0,
  });
  const duration = Number(draft.durationDays);
  const endDate = draft.startDate && duration > 0 ? addDays(draft.startDate, duration) : "";

  const save = (): void => {
    const next = validateDraft(draft, ctx);
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    const { id, approvalsCleared } = env.saveDraft(draft, existing);
    toast.success(approvalsCleared ? `${id} saved. The design changed, so its approvals start again.` : `${id} saved as planned.`);
    onSaved(id);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{existing ? `Edit ${existing.id}` : "New test"}</DialogTitle>
          <DialogDescription>
            The designs and measures offered follow each brand's business model. Saving keeps the test as planned.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div ref={summary}>
            <ErrorSummary messages={Object.values(errors).filter((m): m is string => Boolean(m))} />
          </div>

          <Field id="exp-name" label="Name" error={errors.name}>
            <Input id="exp-name" value={draft.name} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <Field id="exp-hypothesis" label="Hypothesis" error={errors.hypothesis}>
            <Textarea id="exp-hypothesis" rows={2} value={draft.hypothesis} onChange={(e) => set({ hypothesis: e.target.value })} />
          </Field>

          <Row>
            <Field id="exp-brand" label="Brand" error={errors.brandId} hint={draft.brandId ? `Business model: ${businessModelOf(draft.brandId, edb)}` : undefined}>
              <Pick
                id="exp-brand"
                value={draft.brandId}
                onChange={(brandId) =>
                  setLinked({ brandId, additionalBrandIds: draft.additionalBrandIds.filter((id) => id !== brandId) })
                }
                options={myBrands.map((b) => ({ value: b.id, label: b.name }))}
              />
            </Field>
            <div className="space-y-1.5">
              <Label>Also runs on</Label>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {myBrands
                  .filter((b) => b.id !== draft.brandId)
                  .map((b) => (
                    <label key={b.id} className="flex items-center gap-1.5 text-sm">
                      <Checkbox
                        checked={draft.additionalBrandIds.includes(b.id)}
                        aria-label={`Also runs on ${b.name}`}
                        onCheckedChange={(on) =>
                          setLinked({
                            additionalBrandIds: on
                              ? [...draft.additionalBrandIds, b.id]
                              : draft.additionalBrandIds.filter((id) => id !== b.id),
                          })
                        }
                      />
                      {b.name}
                    </label>
                  ))}
              </div>
              {draft.additionalBrandIds.length > 0 && (
                <p className="text-xs text-muted-foreground" data-testid="cross-brand-note">
                  A test across brands needs enterprise approval before it can launch.
                </p>
              )}
            </div>
          </Row>

          <Row>
            <Field id="exp-program" label="Programme" error={errors.programId}>
              <Pick
                id="exp-program"
                value={draft.programId}
                onChange={(programId) => setLinked({ programId, campaignId: "" })}
                options={programOptions(draft.brandId, programs).map((p) => ({ value: p.id, label: p.name }))}
              />
            </Field>
            <Field id="exp-campaign" label="Linked campaign" error={errors.campaignId}>
              <Pick
                id="exp-campaign"
                value={draft.campaignId || NO_CAMPAIGN}
                onChange={(value) => set({ campaignId: value === NO_CAMPAIGN ? "" : value })}
                options={[{ value: NO_CAMPAIGN, label: "None" }, ...campaigns.map((c) => ({ value: c.id, label: c.name }))]}
              />
            </Field>
          </Row>

          <Row>
            <Field id="exp-kpi" label="Primary measure" error={errors.primaryKpiId} hint={kpi ? kpiUnitLabel(kpi) : undefined}>
              <Pick
                id="exp-kpi"
                value={draft.primaryKpiId}
                onChange={(primaryKpiId) => setLinked({ primaryKpiId })}
                options={kpis.map((k) => ({ value: k.id, label: k.name }))}
              />
            </Field>
            <Field id="exp-design" label="Design" error={errors.designOptionId}>
              <Pick
                id="exp-design"
                value={draft.designOptionId}
                onChange={(designOptionId) => set({ designOptionId })}
                options={designs.map((o) => ({ value: o.id, label: o.label }))}
              />
            </Field>
          </Row>

          <div className="grid items-end gap-3 sm:grid-cols-3">
            <Field id="exp-baseline" label="Baseline rate (%)" error={errors.baselineRatePct}>
              <Input id="exp-baseline" inputMode="decimal" value={draft.baselineRatePct} onChange={(e) => set({ baselineRatePct: e.target.value })} />
            </Field>
            <Field id="exp-mde" label="Minimum detectable effect (%)" error={errors.minimumDetectableEffectPct}>
              <Input id="exp-mde" inputMode="decimal" value={draft.minimumDetectableEffectPct} onChange={(e) => set({ minimumDetectableEffectPct: e.target.value })} />
            </Field>
            <Field id="exp-split" label="Treatment share (%)" error={errors.treatmentSplitPct}>
              <Input id="exp-split" inputMode="numeric" value={draft.treatmentSplitPct} onChange={(e) => set({ treatmentSplitPct: e.target.value })} />
            </Field>
          </div>

          <div className="rounded-md border bg-muted/40 p-3 text-sm" data-testid="calculated-sample">
            <p>
              <span className="text-muted-foreground">Calculated minimum: </span>
              {minimum > 0 ? `${fmtCount(minimum)} per arm` : "Enter a baseline, effect and split to size the test"}
            </p>
            <p className="text-xs text-muted-foreground">
              80% power at 95% confidence, on the average of the two arms. A split away from 50/50 raises it.
            </p>
          </div>

          <Row>
            <Field
              id="exp-sample"
              label="Planned sample per arm"
              error={errors.sampleSizePerArm}
              hint={`Control ${fmtCount(arms.control)}, treatment ${fmtCount(arms.treatment)}`}
            >
              <div className="flex gap-2">
                <Input id="exp-sample" inputMode="numeric" value={draft.sampleSizePerArm} onChange={(e) => set({ sampleSizePerArm: e.target.value })} />
                <Button
                  type="button"
                  variant="outline"
                  disabled={minimum <= 0}
                  onClick={() => set({ sampleSizePerArm: String(minimum) })}
                >
                  Use minimum
                </Button>
              </div>
              {below && (
                <p className="text-xs text-destructive" data-testid="below-minimum">
                  Below the calculated minimum. This test cannot launch without an override reason.
                </p>
              )}
            </Field>
            <Field id="exp-reserve" label="Test reserve amount" error={errors.reserveAmount} hint="Above 0 needs finance approval.">
              <Input id="exp-reserve" inputMode="numeric" value={draft.reserveAmount} onChange={(e) => set({ reserveAmount: e.target.value })} />
            </Field>
          </Row>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field id="exp-start" label="Start date" error={errors.startDate}>
              <Input id="exp-start" type="date" value={draft.startDate} onChange={(e) => set({ startDate: e.target.value })} />
            </Field>
            <Field id="exp-duration" label="Duration (days)" error={errors.durationDays} hint={endDate ? `Ends ${fmtDate(endDate)}` : undefined}>
              <Input id="exp-duration" inputMode="numeric" value={draft.durationDays} onChange={(e) => set({ durationDays: e.target.value })} />
            </Field>
            <Field id="exp-owner" label="Owner" error={errors.ownerStakeholderId}>
              <Pick
                id="exp-owner"
                value={draft.ownerStakeholderId}
                onChange={(ownerStakeholderId) => set({ ownerStakeholderId })}
                options={ownerOptions(draft.brandId, db.stakeholders, ctx.keepOwnerId).map((s) => ({ value: s.id, label: s.name }))}
              />
            </Field>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>Save as planned</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
