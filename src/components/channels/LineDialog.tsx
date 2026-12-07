/** FR-5.1.03. One channel line: its channel, weight, hypothesis, criteria and review date. */

import { useState } from "react";
import { Plus, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { kpisForBrand } from "@/data/enterprise";
import { canUseInPlan } from "@/data/enterprise/channelCreative";
import {
  STAGE_LABELS, approvalBlockers, budgetBlockers, draftFromLine, emptyLineDraft, fmtShare, hasErrors, lineFromDraft,
  lineState, percentShares, registerRows, reserveState, segmentTotal, validateLineDraft, withAllocatedBudgets,
  type ChannelLine, type DraftErrors, type LineDraft, type MixStage,
} from "@/data/enterprise/channels";
import { fmtDateShort } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { nextId } from "@/store/DataStore";
import { LineStateBadge, Money } from "./shared";
import type { ChannelsEnv } from "./useChannelsEnv";

const ALL_PERSONAS = "all";

export interface LineTarget {
  segmentId: string;
  stage: MixStage;
  line?: ChannelLine;
  personaId?: string;
}

/** What saving would do, worked out from the same rule the table uses. */
function previewOf(env: ChannelsEnv, target: LineTarget, draft: LineDraft) {
  const { segmentId, stage, line } = target;
  const slot = { brandId: env.brandId, segmentId, stage };
  const candidate = lineFromDraft(draft, line?.id ?? "NEW", slot, line);
  const others = env.plan.filter((l) => l.id !== line?.id);
  const next = withAllocatedBudgets([...others, candidate], env.budgets.records);
  const inSegment = next.filter((l) => l.segmentId === segmentId);
  const planned = next.find((l) => l.id === candidate.id) ?? candidate;
  const total = segmentTotal(env.budgets.records, env.brandId, segmentId);
  const shares = percentShares([
    ...inSegment.map((l) => l.budget),
    Math.max(0, total - inSegment.reduce((a, l) => a + l.budget, 0)),
  ]);
  const channelBudget = next.filter((l) => l.channelId === candidate.channelId).reduce((a, l) => a + l.budget, 0);
  const signoff = env.signoffs.records.find((s) => s.brandId === env.brandId && s.channelId === candidate.channelId);
  return {
    slot,
    candidate,
    amount: planned.budget,
    sharePct: shares[inSegment.findIndex((l) => l.id === candidate.id)] ?? 0,
    channelBudget,
    needsApprover: candidate.channelId !== "" && reserveState(channelBudget, env.limit, signoff) === "Needs approver",
  };
}

function LineFacts({ env, line }: { env: ChannelsEnv; line: ChannelLine }) {
  const facts: [string, string][] = [
    ["Channel", env.channelOf(line.channelId)?.name ?? line.channelId],
    ["Persona", line.personaId ? env.personaName(line.personaId) : "All personas in the segment"],
    ["Review date", line.reviewDate ? fmtDateShort(line.reviewDate) : "Not set"],
    ["Approved by", line.approverStakeholderId ? env.personName(line.approverStakeholderId) : "Not approved"],
  ];
  const kpiName = (id: string) => env.edb.kpiDefinitions.find((k) => k.id === id)?.name ?? id;
  return (
    <div className="space-y-3 text-sm">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
        <div>
          <dt className="text-xs text-muted-foreground">Budget</dt>
          <dd><Money env={env} value={line.budget} /></dd>
        </div>
      </dl>
      <div>
        <p className="text-xs text-muted-foreground">Hypothesis</p>
        <p>{line.hypothesis || "None yet"}</p>
      </div>
      <div>
        <p className="text-xs text-muted-foreground">Success criteria</p>
        <ul className="list-disc pl-4">
          {line.criteria.map((c) => <li key={c.kpiId}>{kpiName(c.kpiId)}: {c.target.toLocaleString(DEFAULT_LOCALE)}</li>)}
        </ul>
      </div>
    </div>
  );
}

export function LineDialog(props: { env: ChannelsEnv; target: LineTarget; onClose: () => void }) {
  const { env, target, onClose } = props;
  const { line, segmentId, stage } = target;
  const [draft, setDraft] = useState<LineDraft>(() => (line ? draftFromLine(line) : emptyLineDraft(target.personaId)));
  const [errors, setErrors] = useState<DraftErrors>({});
  const [removing, setRemoving] = useState(false);
  const change = (patch: Partial<LineDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const changeRow = (index: number, patch: Partial<LineDraft["criteria"][number]>) =>
    change({ criteria: draft.criteria.map((row, i) => (i === index ? { ...row, ...patch } : row)) });

  const segment = env.rows.find((r) => r.id === segmentId);
  const preview = previewOf(env, target, draft);
  const editable = line ? env.canEditLineOf(line.channelId) && line.status !== "Approved" : env.offered.length > 0;
  /* A saved line keeps its channel on offer even for an owner who may place only their own. */
  const options = line && !env.offered.some((c) => c.id === line.channelId)
    ? [...env.offered, ...env.selectable.filter((c) => c.id === line.channelId)]
    : env.offered;
  const unclassified = registerRows(env.channels.records, env.model).filter((c) => !canUseInPlan(c));
  const blockers = budgetBlockers(preview.candidate);
  const toApprove = line ? approvalBlockers(line, env.budgetRows) : [];

  const save = () => {
    const found = validateLineDraft(draft, {
      slot: preview.slot,
      offered: env.selectable,
      lines: env.lines.records,
      segmentPersonaIds: segment?.personaIds ?? [],
      lineId: line?.id,
    });
    setErrors(found);
    if (hasErrors(found)) return;
    const outcome = line
      ? env.saveLine(line.id, lineFromDraft(draft, line.id, preview.slot, line))
      : env.addLine(lineFromDraft(draft, nextId(env.lines.records, "CLN-"), preview.slot));
    if (outcome.ok === false) return void setErrors({ channelId: outcome.error });
    toast.success("Channel line saved");
    onClose();
  };

  const approve = () => {
    if (!line || approvalBlockers(line, env.budgetRows).length > 0 || !env.canApproveThis(line)) return;
    env.approveLine(line.id);
    toast.success("Channel line approved");
    onClose();
  };

  const remove = () => {
    const outcome = line ? env.removeLine(line.id) : null;
    if (outcome?.ok === false) {
      setRemoving(false);
      return void setErrors({ channelId: outcome.error });
    }
    toast.success("Channel line removed");
    onClose();
  };

  const title = `${segment?.name ?? segmentId}, ${STAGE_LABELS[stage].toLowerCase()}`;

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{line ? "Channel line" : "Add channel line"}</DialogTitle>
          <DialogDescription>{title}</DialogDescription>
        </DialogHeader>

        {line && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <LineStateBadge state={lineState(line, env.budgetRows)} />
            {line.id}
          </div>
        )}

        {!editable && line ? (
          <div className="space-y-3">
            <LineFacts env={env} line={line} />
            {line.status === "Approved" && (
              <p className="text-xs text-muted-foreground">
                An approved line holds its budget, and campaigns can draw on it. The CMO can reopen it to change it.
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <ErrorSummary errors={errors} />
            <div className="grid gap-3 sm:grid-cols-2">
              <PickList
                label="Channel"
                value={draft.channelId}
                onChange={(channelId) => change({ channelId })}
                options={options.map((c) => ({ value: c.id, label: `${c.name} (${c.peso})` }))}
                placeholder="Choose a channel"
                error={errors.channelId}
                hint={
                  unclassified.length > 0
                    ? `Not offered, no PESO class: ${unclassified.map((c) => c.name).join(", ")}. Classify it in the register first.`
                    : undefined
                }
              />
              <PickList
                label="Persona"
                value={draft.personaId || ALL_PERSONAS}
                onChange={(value) => change({ personaId: value === ALL_PERSONAS ? "" : value })}
                options={[
                  { value: ALL_PERSONAS, label: "All personas in the segment" },
                  ...(segment?.personaIds ?? []).map((id) => ({ value: id, label: env.personaName(id) })),
                ]}
                error={errors.personaId}
              />
            </div>
            <Field id="line-hypothesis" label="Hypothesis" error={errors.hypothesis}>
              <Textarea id="line-hypothesis" rows={2} value={draft.hypothesis} onChange={(e) => change({ hypothesis: e.target.value })} />
            </Field>

            <div className="space-y-2">
              <p className="text-sm font-medium">Success criteria</p>
              {errors.criteria && <p className="text-xs text-destructive">{errors.criteria}</p>}
              {draft.criteria.map((row, index) => (
                <div key={index} className="grid items-start gap-2 sm:grid-cols-[1fr_8rem_auto]">
                  <PickList
                    label={`Measure ${index + 1}`}
                    value={row.kpiId}
                    onChange={(kpiId) => changeRow(index, { kpiId })}
                    options={kpisForBrand(env.brandId, env.edb).map((k) => ({ value: k.id, label: k.name }))}
                    placeholder="Choose a measure"
                    error={errors[`criteria.${index}.kpiId`]}
                  />
                  <Field id={`line-target-${index}`} label={`Target ${index + 1}`} error={errors[`criteria.${index}.target`]}>
                    <Input
                      id={`line-target-${index}`}
                      inputMode="decimal"
                      value={row.target}
                      onChange={(e) => changeRow(index, { target: e.target.value })}
                    />
                  </Field>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="mt-6"
                    aria-label={`Remove measure ${index + 1}`}
                    onClick={() => change({ criteria: draft.criteria.filter((_, i) => i !== index) })}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => change({ criteria: [...draft.criteria, { kpiId: "", target: "" }] })}
              >
                <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Add measure
              </Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="line-review" label="Review date" error={errors.reviewDate}>
                <Input id="line-review" type="date" value={draft.reviewDate} onChange={(e) => change({ reviewDate: e.target.value })} />
              </Field>
              <Field
                id="line-weight"
                label="Weight"
                error={errors.weight}
                hint="The line's share among the segment's open lines. Approved lines hold their amount."
              >
                <Input id="line-weight" inputMode="numeric" value={draft.weight} onChange={(e) => change({ weight: e.target.value })} />
              </Field>
            </div>

            <div className="rounded-md border p-3 text-sm" data-testid="line-preview">
              {blockers.length > 0 ? (
                <p className="text-muted-foreground">
                  No budget yet. A channel receives budget once it has a hypothesis, a success criterion with a target and a review date.
                </p>
              ) : (
                <p>
                  Share of segment budget: <span className="font-medium tabular-nums">{fmtShare(preview.sharePct)}</span>
                  {" "}(<Money env={env} value={preview.amount} />)
                </p>
              )}
              {preview.needsApprover && (
                <p className="mt-1 flex items-start gap-1 text-xs text-warning" data-testid="line-limit-warning">
                  <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                  This takes the channel to {env.money(preview.channelBudget)}, above the reserve limit of {env.money(env.limit)}.
                  It needs an approver before this line can be approved.
                </p>
              )}
            </div>
          </div>
        )}

        {line && line.status === "Draft" && env.canApproveHere && toApprove.length > 0 && (
          <ul className="list-disc pl-4 text-xs text-destructive" data-testid="approval-blockers">
            {toApprove.map((b) => <li key={b}>{b}</li>)}
          </ul>
        )}

        <DialogFooter className="flex-wrap gap-2 sm:justify-between">
          <div>
            {line && editable && (
              <Button variant="ghost" onClick={() => setRemoving(true)}>
                <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Remove line
              </Button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={onClose}>{editable ? "Cancel" : "Close"}</Button>
            {line?.status === "Approved" && env.canApproveHere && (
              <Button variant="outline" onClick={() => { env.reopenLine(line.id); toast.success("Channel line reopened"); onClose(); }}>
                Reopen line
              </Button>
            )}
            {line?.status === "Draft" && env.canApproveThis(line) && (
              <Button variant="outline" disabled={toApprove.length > 0} onClick={approve}>Approve line</Button>
            )}
            {editable && <Button onClick={save}>Save line</Button>}
          </div>
        </DialogFooter>

        <AlertDialog open={removing} onOpenChange={setRemoving}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remove this channel line?</AlertDialogTitle>
              <AlertDialogDescription>
                Its budget goes back to the other open lines in the segment.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={remove}>Remove line</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}
