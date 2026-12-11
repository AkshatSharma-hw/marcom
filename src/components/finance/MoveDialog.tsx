/** FR-X8.04 and SC-14. Propose a move. The route shows before it is sent. */

import { shownCurrency } from "@/lib/money";
import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  EMPTY_MOVE_DRAFT, amountIn, budgetLineInScope, fmtAmount, hasErrors, lineAvailable, movableLines, moveFromDraft, moveVerdict, resubmitMove,
  type BudgetLine, type BudgetMove, type DraftErrors, type MoveDraft, type MoveVerdict,
} from "@/data/enterprise/finance";
import { ENTERPRISE_CURRENCY } from "@/data/enterprise/scorecard";
import { nextMoveId } from "@/data/enterprise/programs";
import { GATE_LABEL } from "./labels";
import { useMoveNotices } from "./useMoveNotices";
import type { FinanceEnv } from "./useFinanceEnv";

function routeText(verdict: MoveVerdict): string {
  if (verdict.gates.length === 0) return "Within the limit and inside one brand, so this applies at once.";
  /* "CFO approval" keeps its capitals; only the enterprise gate reads in lower case. */
  const needs = verdict.gates.map((g) => (g === "CFO" ? GATE_LABEL[g] : GATE_LABEL[g].toLowerCase())).join(" and ");
  return `Needs ${needs}. It is not applied until then, and no figure changes while it waits.`;
}

export function MoveDialog({ env, onClose, move }: { env: FinanceEnv; onClose: () => void; move?: BudgetMove }) {
  /* XC-015: a move sent back opens with its own values, to edit and resubmit as the same move. */
  const [draft, setDraft] = useState<MoveDraft>(() =>
    move
      ? {
          sourceLineId: move.sourceLineId,
          targetLineId: move.targetLineId,
          amount: String(Math.round(amountIn(move.amount, env.currencyOfBrand(move.sourceBrandId)))),
          reason: move.reason,
        }
      : EMPTY_MOVE_DRAFT,
  );
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<MoveDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const notices = useMoveNotices(env);

  /* A move being resubmitted does not count against its own source line. */
  const context = { lines: env.lines, moves: env.allMoves.filter((m) => m.id !== move?.id), rules: env.rules.records, sources: env.sources };
  const verdict = moveVerdict(draft, context);
  const visible = movableLines(env.lines).filter((l) => env.visibleBrands.includes(l.brandId));
  const sources = visible.filter((l) => env.canPropose(l.brandId) && budgetLineInScope(l, env.scope));
  const source = env.lineById(draft.sourceLineId);
  const currency = source ? env.currencyOfBrand(source.brandId) : ENTERPRISE_CURRENCY;
  const option = (line: BudgetLine) => ({ value: line.id, label: `${line.name}, ${env.brandName(line.brandId)}` });
  const readyToRoute = verdict.rule?.allowed && !verdict.errors.rule && Number(draft.amount) > 0;

  const save = () => {
    const checked = moveVerdict(draft, context);
    setErrors(checked.errors);
    if (hasErrors(checked.errors) || !source || !env.canPropose(source.brandId)) return;
    if (move) {
      const result = resubmitMove(move, draft, checked, { actorId: env.actorId, lines: env.lines });
      if (result.ok === false) return void toast.error(result.error);
      env.moves.updateIn(move.id, result.patch);
      const resent = { ...move, ...result.patch } as BudgetMove;
      notices.proposed(resent);
      toast.success(resent.status === "Applied" ? `Move ${move.id} applied` : `Move ${move.id} resubmitted`);
      onClose();
      return;
    }
    const record = moveFromDraft(draft, checked, {
      /* FIN-004: one MOV- sequence across line moves and pool allocations. */
      id: nextMoveId([...env.moves.records, ...env.pool.records].map((r) => r.id)),
      lines: env.lines,
      proposerId: env.actorId,
    });
    env.moves.createIn(record);
    /* WF-005 step 1: a move that waits on the CFO is in the CFO's bell at once. */
    notices.proposed(record);
    if (record.status === "Applied") toast.success("Move applied");
    else toast.info("Sent for approval", { description: "Nothing moves until it is approved." });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{move ? `Resubmit ${move.id}` : "Propose a move"}</DialogTitle>
          <DialogDescription>Between two approved lines. The rule that applies sets when it can move and who approves it.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <ErrorSummary errors={errors} />
          <PickList label="From line" value={draft.sourceLineId} onChange={(sourceLineId) => change({ sourceLineId })} options={sources.map(option)} error={errors.sourceLineId} />
          <PickList label="To line" value={draft.targetLineId} onChange={(targetLineId) => change({ targetLineId })} options={visible.map(option)} error={errors.targetLineId} />
          <Field
            id="move-amount"
            label={`Amount (${shownCurrency(currency)})`}
            error={errors.amount}
            hint={source ? `This line can give ${fmtAmount(Math.max(lineAvailable(source, env.allMoves, env.sources), 0), currency)}.` : undefined}
          >
            <Input id="move-amount" inputMode="decimal" value={draft.amount} onChange={(e) => change({ amount: e.target.value })} />
          </Field>
          <Field id="move-reason" label="Reason" error={errors.reason}>
            <Textarea id="move-reason" rows={3} value={draft.reason} onChange={(e) => change({ reason: e.target.value })} />
          </Field>
          {verdict.errors.rule && (
            <p data-testid="move-rule-error" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">{verdict.errors.rule}</p>
          )}
          {readyToRoute && (
            <p data-testid="move-route" className="rounded-md border border-warning/30 bg-warning/10 p-3 text-xs">
              {verdict.rule?.name}: {routeText(verdict)}
              {/* Report R22: the limit reads this move with the related moves of the month. */}
              {(verdict.related ?? 0) > 0 && (
                <span className="block" data-testid="move-related">
                  {`Read with ${fmtAmount(verdict.related ?? 0, currency)} already moved between these brands this month: ${fmtAmount((verdict.related ?? 0) + verdict.amount, currency)} in all.`}
                </span>
              )}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>{move ? "Resubmit move" : "Send move"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
