/** FR-7.1.01. One campaign record: the facts, the fields this module owns, and its milestones. */

import { useState } from "react";
import { Link } from "react-router-dom";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { ErrorSummary, Field, PickList, SimulatedChip } from "@/components/programs/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { businessModelOf } from "@/data/enterprise";
import {
  byDueDate, calendarOf, draftFromRecord, focusAreaMissing, isClosedStatus, isCrossBrand, leadBrandOf, milestoneFromDraft,
  reachMilestone, uncoveredPersonas, validateMilestoneDraft, validateRecordDraft,
  type MilestoneDraft, type RecordDraft,
} from "@/data/enterprise/execution";
import type { DraftErrors } from "@/data/enterprise/programs";
import { fmtCurrency, fmtDate, fmtDateShort } from "@/lib/format";
import { HealthBadge, Masked, ReasonList } from "./shared";
import type { ExecutionEnv, ExecutionRow } from "./useExecutionEnv";

const NONE = "none";
const BLANK_MILESTONE: MilestoneDraft = { name: "", dueOn: "" };

function toggled(list: readonly string[], id: string, on: boolean): string[] {
  return on ? [...list, id] : list.filter((item) => item !== id);
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

function CheckList(props: {
  legend: string;
  options: { id: string; label: string }[];
  value: string[];
  onChange: (next: string[]) => void;
  disabled: boolean;
  error?: string;
  hint?: string;
}) {
  return (
    <Field label={props.legend} error={props.error} hint={props.hint}>
      <div className="grid gap-1 sm:grid-cols-2">
        {props.options.map((option) => (
          <label key={option.id} className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={props.value.includes(option.id)}
              disabled={props.disabled}
              onCheckedChange={(on) => props.onChange(toggled(props.value, option.id, on === true))}
              aria-label={option.label}
            />
            {option.label}
          </label>
        ))}
      </div>
    </Field>
  );
}

export function RecordDialog({ env, row, onClose }: { env: ExecutionEnv; row: ExecutionRow; onClose: () => void }) {
  const { campaign, record, health } = row;
  const [draft, setDraft] = useState<RecordDraft>(() => draftFromRecord(record));
  const [errors, setErrors] = useState<DraftErrors>({});
  const [milestone, setMilestone] = useState<MilestoneDraft>(BLANK_MILESTONE);
  const [milestoneErrors, setMilestoneErrors] = useState<DraftErrors>({});

  const editable = env.canEdit && !isClosedStatus(campaign.status);
  const blocked = focusAreaMissing(campaign.id, env.records.records, env.focusAreas);
  const model = businessModelOf(campaign.brandId, env.edb);
  const calendar = calendarOf(model, campaign.campaignType);
  const gaps = uncoveredPersonas(record, env.tasks.records);
  const change = (patch: Partial<RecordDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const save = () => {
    const found = validateRecordDraft(draft, campaign, env.goals);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    env.saveRecord(campaign.id, draft);
    onClose();
  };

  const addMilestone = () => {
    const found = validateMilestoneDraft(milestone, campaign);
    setMilestoneErrors(found);
    if (Object.keys(found).length > 0) return;
    env.saveRecord(campaign.id, { milestones: [...record.milestones, milestoneFromDraft(milestone, record, calendar)] });
    setMilestone(BLANK_MILESTONE);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{campaign.name}</DialogTitle>
          <DialogDescription>Campaign record, {campaign.id}. Name, owner and dates are edited on the <Link className="text-info underline" to={`/campaigns/${campaign.id}`}>campaign page</Link>.</DialogDescription>
        </DialogHeader>

        {blocked && !isClosedStatus(campaign.status) && (
          <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive" data-testid="activation-block">
            No focus area, so this campaign cannot go live. Choose one below.
          </p>
        )}

        <dl className="grid gap-3 sm:grid-cols-3">
          <Fact label="Status"><StatusBadge status={campaign.status} /></Fact>
          <Fact label="Health"><HealthBadge status={health.status} /></Fact>
          <Fact label="Owner">{env.personName(campaign.ownerStakeholderId)}</Fact>
          <Fact label="Budget link">
            {!env.budgetVisible(campaign) ? <Masked /> : env.budgetLinked(campaign.id)
              ? <Link className="text-info underline" to="/planning">{fmtCurrency(health.planned)} planned</Link>
              : "No budget line"}
          </Fact>
          <Fact label="Dates">{fmtDateShort(campaign.startDate)} to {fmtDateShort(campaign.endDate)}</Fact>
          <Fact label="Channels">{env.channelsOf(campaign.id).join(", ") || "None yet"}</Fact>
          <Fact label="Owning brand">
            {env.brandName(leadBrandOf(campaign))}
            {isCrossBrand(record) ? " (lead brand)" : ""}
          </Fact>
          <Fact label="Calendar">{calendar}</Fact>
          <Fact label="Business model">{model === "mixed" ? "Mixed" : model}</Fact>
        </dl>
        <ReasonList reasons={health.reasons} budgetVisible={env.budgetVisible(campaign)} />

        <div className="space-y-3 border-t pt-3">
          <ErrorSummary errors={errors} />
          {env.agency ? (
            <Fact label="Focus area">{env.focusName(record.focusAreaId) || "None"}</Fact>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <PickList
                id="exec-focus"
                label="Focus area"
                value={draft.focusAreaId || NONE}
                error={errors.focusAreaId}
                onChange={(value) => change({ focusAreaId: value === NONE ? "" : value, goalId: "" })}
                options={[{ value: NONE, label: "No focus area" }, ...env.focusAreas.map((f) => ({ value: f.id, label: f.name }))]}
              />
              <PickList
                id="exec-goal"
                label="Goal"
                value={draft.goalId || NONE}
                error={errors.goalId}
                onChange={(value) => change({ goalId: value === NONE ? "" : value })}
                options={[
                  { value: NONE, label: "No goal" },
                  ...env.goals.filter((g) => g.focusAreaId === draft.focusAreaId).map((g) => ({ value: g.id, label: env.goalText(g.id) })),
                ]}
              />
            </div>
          )}
          <CheckList
            legend="Partner brands"
            hint="A campaign has one owning brand, which leads it. Partners see the work, not the lead brand's budget. Assets route to the lead brand's approvers."
            options={env.db.brands.filter((b) => b.id !== campaign.brandId).map((b) => ({ id: b.id, label: b.name }))}
            value={draft.partnerBrandIds}
            onChange={(partnerBrandIds) => change({ partnerBrandIds })}
            disabled={!editable}
            error={errors.partnerBrandIds}
          />
          <CheckList
            legend="Personas"
            hint={gaps.length > 0 ? `No task owner yet for ${gaps.map(env.personaName).join(", ")}.` : "Each persona here needs a task owner on the board."}
            options={env.personasFor(campaign.brandId)}
            value={draft.personaIds}
            onChange={(personaIds) => change({ personaIds })}
            disabled={!editable}
          />
        </div>

        <div className="space-y-2 border-t pt-3">
          <h3 className="text-sm font-medium">Milestones</h3>
          {record.milestones.length === 0 && <p className="text-xs text-muted-foreground">No milestones yet, so this record has no dates to track.</p>}
          <ul className="space-y-1">
            {[...record.milestones].sort(byDueDate).map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-2 text-sm" data-testid="milestone-row">
                <span className="min-w-0 flex-1">{m.name}</span>
                <Badge variant="outline" className="font-normal">{m.calendar}</Badge>
                {m.simulated && <SimulatedChip>Simulated slip</SimulatedChip>}
                <span className="whitespace-nowrap text-xs text-muted-foreground">
                  {m.reachedOn ? `Reached ${fmtDate(m.reachedOn)}` : `Due ${fmtDate(m.dueOn)}`}
                </span>
                {editable && !m.reachedOn && (
                  <Button size="sm" variant="outline" className="h-7" onClick={() => env.saveRecord(campaign.id, { milestones: reachMilestone(record.milestones, m.id) })}>
                    Mark reached
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {editable && <ErrorSummary errors={milestoneErrors} />}
          {editable && (
            <div className="grid items-start gap-2 sm:grid-cols-[1fr_10rem_auto]">
              <Field id="exec-ms-name" label="New milestone" error={milestoneErrors.name}>
                <Input id="exec-ms-name" value={milestone.name} onChange={(e) => setMilestone((d) => ({ ...d, name: e.target.value }))} />
              </Field>
              <Field id="exec-ms-due" label="Due date" error={milestoneErrors.dueOn}>
                <Input id="exec-ms-due" type="date" value={milestone.dueOn} onChange={(e) => setMilestone((d) => ({ ...d, dueOn: e.target.value }))} />
              </Field>
              <Button size="sm" variant="outline" className="mt-6" onClick={addMilestone}>Add milestone</Button>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{editable ? "Cancel" : "Close"}</Button>
          {editable && <Button onClick={save}>Save record</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
