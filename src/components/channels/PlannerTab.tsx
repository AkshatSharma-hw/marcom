/** FR-5.1.02. Segments by stages. Every figure on this table comes from `mixGrid`. */

import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, Plus, TriangleAlert, Users } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  MIX_STAGES, STAGE_LABELS, canReceiveBudget, fmtShare, gridBalances, mixGrid, parseWeight, validateSegmentBudget,
  type MixChip, type MixRow, type MixStage,
} from "@/data/enterprise/channels";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";
import { LineDialog, type LineTarget } from "./LineDialog";
import { Money } from "./shared";
import type { ChannelsEnv } from "./useChannelsEnv";

const EVERY_PERSONA = "all";

function BudgetDialog(props: { env: ChannelsEnv; row: MixRow; onClose: () => void }) {
  const { env, row, onClose } = props;
  const [text, setText] = useState(row.hasBudget ? String(row.segmentBudget) : "");
  const [error, setError] = useState<string>();

  const save = () => {
    const approved = env.plan.filter((l) => l.segmentId === row.segment.id && l.status === "Approved");
    const found = validateSegmentBudget(text, approved);
    setError(found);
    if (found) return;
    env.setSegmentBudget(row.segment.id, Number(text));
    toast.success(`Budget set for ${row.segment.name}`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Segment budget</DialogTitle>
          <DialogDescription>{row.segment.name}, for {env.brandName(env.brandId)} in {env.currency}.</DialogDescription>
        </DialogHeader>
        <ErrorSummary errors={{ total: error }} />
        <Field id="segment-budget" label="Budget" error={error}>
          <Input id="segment-budget" inputMode="numeric" value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save budget</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Chip(props: {
  env: ChannelsEnv;
  chip: MixChip;
  draft: string | undefined;
  onDraft: (text: string) => void;
  onCommit: () => void;
  onOpen: () => void;
}) {
  const { env, chip, draft, onDraft, onCommit, onOpen } = props;
  const { line, channelName, peso, amount, sharePct, blockers } = chip;
  const blocked = blockers.length > 0;
  const weightEditable = !blocked && line.status === "Draft" && env.canEditLineOf(line.channelId);
  const invalid = draft !== undefined && parseWeight(draft) === null;
  return (
    <div
      className={cn("space-y-0.5 rounded-md border bg-card p-1.5 text-xs", blocked && "border-destructive/40")}
      data-testid={`mix-chip-${line.id}`}
    >
      <button type="button" className="block w-full text-left font-medium text-info underline" onClick={onOpen}>
        {channelName}
      </button>
      <div className="text-muted-foreground">
        {peso}
        {line.personaId && `, ${env.personaName(line.personaId)}`}
      </div>
      {blocked ? (
        <p className="text-destructive">No budget: {blockers[0].toLowerCase().replace(/\.$/, "")}</p>
      ) : (
        <div className="flex items-center justify-between gap-1 tabular-nums">
          <span data-testid={`mix-share-${line.id}`}>{fmtShare(sharePct)}</span>
          <Money env={env} value={amount} />
        </div>
      )}
      {line.status === "Approved" && <div className="text-success">Approved, amount held</div>}
      {weightEditable && (
        <div className="flex items-center gap-1 text-muted-foreground">
          <label htmlFor={`weight-${line.id}`}>Weight</label>
          <Input
            id={`weight-${line.id}`}
            aria-label={`Weight for ${channelName}, ${line.id}`}
            aria-invalid={invalid}
            inputMode="numeric"
            className="h-6 w-14 px-1 text-xs"
            value={draft ?? String(line.weight)}
            onChange={(e) => onDraft(e.target.value)}
            onBlur={onCommit}
          />
        </div>
      )}
      {/* CHAN-006: anyone outside the plan's owners reads the weight as plain text. */}
      {!weightEditable && !blocked && line.status === "Draft" && (
        <div className="text-muted-foreground" data-testid={`mix-weight-${line.id}`}>Weight {line.weight}</div>
      )}
      {invalid && <p className="text-destructive">Enter a whole number above zero.</p>}
    </div>
  );
}

export function PlannerTab({ env, onOpenTab }: { env: ChannelsEnv; onOpenTab: (tab: string) => void }) {
  const [personaId, setPersonaId] = useState("");
  /* Typed weights, applied to the table as they are typed and saved on leaving the field. */
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [target, setTarget] = useState<LineTarget | null>(null);
  const [budgetRow, setBudgetRow] = useState<MixRow | null>(null);

  const liveLines = env.plan.map((line) => {
    const weight = parseWeight(typed[line.id] ?? "");
    return weight === null ? line : { ...line, weight };
  });
  const rows = personaId ? env.rows.filter((r) => r.personaIds.includes(personaId)) : env.rows;
  const grid = mixGrid({
    rows,
    brandId: env.brandId,
    lines: liveLines,
    budgets: env.budgets.records,
    channels: env.channels.records,
    personaId: personaId || undefined,
  });
  const balanced = gridBalances(grid);
  const personaIds = [...new Set(env.rows.flatMap((r) => r.personaIds))];
  const waiting = env.budgetRows.filter((r) => r.reserve === "Needs approver");
  const blocked = env.plan.filter((l) => !canReceiveBudget(l));

  const commitWeight = (lineId: string, current: number) => {
    const text = typed[lineId];
    if (text === undefined) return;
    const weight = parseWeight(text);
    if (weight === null) return;
    setTyped((all) => Object.fromEntries(Object.entries(all).filter(([id]) => id !== lineId)));
    if (weight === current) return;
    /* CHAN-006: the rule refuses anyone outside the plan's owners, whatever the page showed. */
    const outcome = env.saveLine(lineId, { weight });
    if (outcome.ok === false) return void toast.error(outcome.error);
    toast.success(`Weights saved for the ${env.brandName(env.brandId)} plan`);
  };

  if (env.rows.length === 0) {
    return (
      <EmptyState
        icon={Users}
        title="The mix planner lists this brand's target segments"
        hint="Add a segment for this brand first."
        actionSlot={<Button asChild size="sm"><Link to="/stp">Open segments</Link></Button>}
      />
    );
  }

  const stageCell = (row: MixRow, stage: MixStage) => {
    const cell = row.cells[stage];
    return (
      <TableCell key={stage} className="min-w-44 space-y-1 align-top" data-testid={`mix-cell-${row.segment.id}-${stage}`}>
        {cell.chips.map((chip) => (
          <Chip
            key={chip.line.id}
            env={env}
            chip={chip}
            draft={typed[chip.line.id]}
            onDraft={(text) => setTyped((t) => ({ ...t, [chip.line.id]: text }))}
            onCommit={() => commitWeight(chip.line.id, env.plan.find((l) => l.id === chip.line.id)?.weight ?? 0)}
            onOpen={() => setTarget({ segmentId: row.segment.id, stage, line: chip.line })}
          />
        ))}
        {cell.chips.length > 1 && (
          <div className="text-right text-xs tabular-nums text-muted-foreground"><Money env={env} value={cell.total} /></div>
        )}
        {row.hasBudget && env.offered.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-1 text-xs"
            aria-label={`Add channel to ${row.segment.name}, ${STAGE_LABELS[stage]}`}
            onClick={() => setTarget({ segmentId: row.segment.id, stage, personaId })}
          >
            <Plus className="mr-0.5 h-3 w-3" aria-hidden="true" /> Add
          </Button>
        )}
      </TableCell>
    );
  };

  return (
    <div className="space-y-3 pt-2">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-64">
          <PickList
            label="Persona mix"
            value={personaId || EVERY_PERSONA}
            onChange={(value) => setPersonaId(value === EVERY_PERSONA ? "" : value)}
            options={[
              { value: EVERY_PERSONA, label: "All personas" },
              ...personaIds.map((id) => ({ value: id, label: env.personaName(id) })),
            ]}
          />
        </div>
        <p className="pb-2 text-xs text-muted-foreground">
          {personaId
            ? `Showing the lines set for ${env.personaName(personaId)}. Totals are this persona's part of each segment budget.`
            : "Each channel shows its share of the segment budget. Change a weight and the table recalculates as you type."}
        </p>
      </div>

      {waiting.length > 0 && (
        <p className="flex flex-wrap items-center gap-1 rounded-md border border-warning/30 bg-warning/5 p-2 text-xs text-warning" data-testid="planner-limit-warning">
          <TriangleAlert className="h-3 w-3" aria-hidden="true" />
          {plural(waiting.length, "channel")} above the reserve limit of {env.money(env.limit)} and waiting on an approver:
          {" "}{waiting.map((r) => r.channelName).join(", ")}.
          <button type="button" className="text-info underline" onClick={() => onOpenTab("split")}>Open budget split</button>
        </p>
      )}
      {blocked.length > 0 && (
        <p className="rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">
          {plural(blocked.length, "line")} cannot receive budget until the success criteria are complete.
        </p>
      )}

      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-40">Segment</TableHead>
              {MIX_STAGES.map((stage) => <TableHead key={stage}>{STAGE_LABELS[stage]}</TableHead>)}
              {grid.unallocated > 0 && <TableHead className="text-right">Unallocated</TableHead>}
              <TableHead className="text-right">{personaId ? "Persona budget" : "Segment budget"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {grid.rows.map((row) => (
              <TableRow key={row.segment.id} data-testid={`mix-row-${row.segment.id}`}>
                <TableCell className="align-top text-sm">
                  <div className="font-medium">{row.segment.name}</div>
                  {row.segment.isTarget && <Badge variant="outline" className="mt-1 font-normal">Target</Badge>}
                </TableCell>
                {MIX_STAGES.map((stage) => stageCell(row, stage))}
                {grid.unallocated > 0 && (
                  <TableCell className="text-right align-top tabular-nums"><Money env={env} value={row.unallocated} /></TableCell>
                )}
                <TableCell className="whitespace-nowrap text-right align-top tabular-nums" data-testid={`mix-row-budget-${row.segment.id}`}>
                  {row.hasBudget ? <Money env={env} value={row.budget} /> : <span className="text-muted-foreground">No budget set</span>}
                  {personaId && row.hasBudget && (
                    <div className="text-xs text-muted-foreground">of <Money env={env} value={row.segmentBudget} /></div>
                  )}
                  {env.canBudget && !personaId && (
                    <div>
                      <Button
                        variant="link"
                        size="sm"
                        className="h-6 px-0 text-xs"
                        aria-label={`${row.hasBudget ? "Change" : "Set"} budget for ${row.segment.name}`}
                        onClick={() => setBudgetRow(row)}
                      >
                        {row.hasBudget ? "Change" : "Set budget"}
                      </Button>
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell className="font-medium">Stage totals</TableCell>
              {MIX_STAGES.map((stage) => (
                <TableCell key={stage} className="tabular-nums" data-testid={`mix-stage-total-${stage}`}>
                  <Money env={env} value={grid.stageTotals[stage]} />
                </TableCell>
              ))}
              {grid.unallocated > 0 && (
                <TableCell className="text-right tabular-nums" data-testid="mix-unallocated"><Money env={env} value={grid.unallocated} /></TableCell>
              )}
              <TableCell className="text-right font-medium tabular-nums" data-testid="mix-budget-total">
                <Money env={env} value={grid.budgetTotal} />
              </TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </div>

      <p
        className={cn("flex items-center gap-1 text-xs", balanced ? "text-success" : "text-destructive")}
        data-testid="mix-reconcile"
      >
        {balanced ? <Check className="h-3 w-3" aria-hidden="true" /> : <TriangleAlert className="h-3 w-3" aria-hidden="true" />}
        {balanced
          ? `The columns add up to the budget total of ${env.money(grid.budgetTotal)}, for every segment.`
          : "The columns do not add up to the budget total."}
      </p>

      {target && <LineDialog key={target.line?.id ?? "new"} env={env} target={target} onClose={() => setTarget(null)} />}
      {budgetRow && <BudgetDialog env={env} row={budgetRow} onClose={() => setBudgetRow(null)} />}
    </div>
  );
}
