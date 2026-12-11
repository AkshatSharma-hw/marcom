/** FR-X8.04. When and how budget can move, with the approval limits. */

import { HELD_CURRENCY, shownCurrency } from "@/lib/money";
import { useState } from "react";
import { Plus, Scale } from "lucide-react";
import { toast } from "sonner";

import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { TODAY } from "@/data/selectors/campaignSelectors";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  RULE_CATEGORIES, RULE_SCOPES, draftFromRule, emptyRuleDraft, hasErrors, nextFinanceId, ruleFromDraft, ruleToggleProblem, ruleTogglePatch, validateRuleDraft,
  type DraftErrors, type ReallocationRule, type RuleCategory, type RuleDraft, type RuleScope,
} from "@/data/enterprise/finance";
import { ENTERPRISE_CURRENCY } from "@/data/enterprise/scorecard";
import { fmtPctValue } from "./labels";
import { Money } from "./shared";
import type { FinanceEnv } from "./useFinanceEnv";

function RuleDialog({ env, rule, onClose }: { env: FinanceEnv; rule?: ReallocationRule; onClose: () => void }) {
  const [draft, setDraft] = useState<RuleDraft>(() => (rule ? draftFromRule(rule) : emptyRuleDraft()));
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<RuleDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const categories = RULE_CATEGORIES.map((c) => ({ value: c, label: c === "Any" ? "Any category" : c }));

  const save = () => {
    const found = validateRuleDraft(draft);
    setErrors(found);
    if (hasErrors(found) || !env.canEditRules) return;
    const id = rule?.id ?? nextFinanceId("RUL", env.rules.records);
    /* Report R20: every rule change names who made it, so the trail says who and when. */
    const record = { ...ruleFromDraft(draft, id, rule?.active ?? true), changedByStakeholderId: env.actorId, changedOn: TODAY };
    if (rule) env.rules.updateIn(rule.id, record);
    else env.rules.createIn(record);
    toast.success("Rule saved");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{rule ? "Edit rule" : "Add rule"}</DialogTitle>
          <DialogDescription>The most specific active rule decides a move. A move above the limit routes to the CFO.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <ErrorSummary errors={errors} />
          <Field id="rule-name" label="Rule name" error={errors.name}>
            <Input id="rule-name" value={draft.name} onChange={(e) => change({ name: e.target.value })} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <PickList label="From category" value={draft.from} onChange={(v) => change({ from: v as RuleCategory })} options={categories} />
            <PickList label="To category" value={draft.to} onChange={(v) => change({ to: v as RuleCategory })} options={categories} />
            <PickList label="Applies" value={draft.scope} onChange={(v) => change({ scope: v as RuleScope })} options={RULE_SCOPES.map((s) => ({ value: s, label: s === "Any" ? "Any move" : s }))} />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="rule-allowed" checked={draft.allowed} onCheckedChange={(on) => change({ allowed: on === true })} />
            <Label htmlFor="rule-allowed">Allow these moves</Label>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="rule-from" label="Open from (YYYY-MM)" error={errors.openFrom}>
              <Input id="rule-from" value={draft.openFrom} onChange={(e) => change({ openFrom: e.target.value })} />
            </Field>
            <Field id="rule-to" label="Open to (YYYY-MM)" error={errors.openTo}>
              <Input id="rule-to" value={draft.openTo} onChange={(e) => change({ openTo: e.target.value })} />
            </Field>
            {draft.allowed && (
              <>
                <Field id="rule-share" label="Most of a line per move (%)" error={errors.maxSharePct}>
                  <Input id="rule-share" inputMode="decimal" value={draft.maxSharePct} onChange={(e) => change({ maxSharePct: e.target.value })} />
                </Field>
                <Field id="rule-limit" label={`Approval limit (${shownCurrency(ENTERPRISE_CURRENCY)})`} error={errors.limit}>
                  <Input id="rule-limit" inputMode="decimal" value={draft.limit} onChange={(e) => change({ limit: e.target.value })} />
                </Field>
              </>
            )}
          </div>
          <Field id="rule-note" label="What this rule is for" error={errors.note}>
            <Textarea id="rule-note" rows={2} value={draft.note} onChange={(e) => change({ note: e.target.value })} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save rule</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RulesPanel({ env }: { env: FinanceEnv }) {
  const [editing, setEditing] = useState<ReallocationRule | "new" | null>(null);
  /* Report R20: turning a rule off is confirmed with a reason; turning it on is confirmed too.
     U-21: it changes how the next move routes, so the toast says so. */
  const [toggling, setToggling] = useState<ReallocationRule | null>(null);
  const toggle = (rule: ReallocationRule, reason: string) => {
    setToggling(null);
    const problem = ruleToggleProblem(rule, reason);
    if (problem) return void toast.error(problem);
    env.rules.updateIn(rule.id, ruleTogglePatch(rule, env.actorId, reason));
    const waiting = env.allMoves.filter((m) => m.status === "In approval" && m.ruleId === rule.id).length;
    toast.success(rule.active ? `${rule.name} turned off` : `${rule.name} turned on`, {
      description: rule.active && waiting > 0 ? `${waiting} waiting move${waiting === 1 ? "" : "s"} under it can no longer be applied.` : "The next move follows the most specific active rule.",
    });
  };

  const columns: Column<ReallocationRule>[] = [
    { key: "name", label: "Rule", sort: (r) => r.name, csv: (r) => r.name, cell: (r) => <div><div className="font-medium">{r.name}</div><div className="max-w-72 text-xs text-muted-foreground">{r.note}</div></div> },
    { key: "how", label: "From and to", csv: (r) => `${r.from} to ${r.to}`, cell: (r) => `${r.from} to ${r.to}` },
    { key: "scope", label: "Applies", sort: (r) => r.scope, csv: (r) => r.scope, cell: (r) => r.scope },
    { key: "when", label: "Open", sort: (r) => r.openFrom, csv: (r) => `${r.openFrom} to ${r.openTo}`, cell: (r) => `${r.openFrom} to ${r.openTo}` },
    { key: "share", label: "Most per move", right: true, sort: (r) => r.maxSharePct, csv: (r) => (r.allowed ? fmtPctValue(r.maxSharePct) : "Not allowed"), cell: (r) => (r.allowed ? fmtPctValue(r.maxSharePct) : "Not allowed") },
    { key: "limit", label: "Approval limit", right: true, money: HELD_CURRENCY, sort: (r) => r.limit, csv: (r) => r.limit, cell: (r) => (r.allowed ? <Money held={r.limit} /> : "None") },
    { key: "state", label: "State", sort: (r) => (r.active ? 1 : 0), csv: (r) => (r.active ? "Active" : "Off"), cell: (r) => (
      <span className="inline-flex flex-col gap-1">
        <StatusBadge status={r.active ? "On track" : "Archived"}>{r.active ? "Active" : "Off"}</StatusBadge>
        {!r.active && r.offReason && <span className="max-w-48 text-xs text-muted-foreground">{r.offReason}</span>}
      </span>
    ) },
    {
      key: "actions", label: "Actions",
      cell: (r) => env.canEditRules ? (
        <div className="flex gap-1">
          <Button size="sm" variant="outline" className="h-7" onClick={() => setEditing(r)} aria-label={`Edit ${r.name}`}>Edit</Button>
          <Button size="sm" variant="outline" className="h-7" onClick={() => setToggling(r)} aria-label={`${r.active ? "Turn off" : "Turn on"} ${r.name}`}>{r.active ? "Turn off" : "Turn on"}</Button>
        </div>
      ) : null,
    },
  ];

  return (
    <div className="space-y-2">
      <SectionHeading
        icon={<Scale />}
        title="Reallocation rules"
        summary={`${env.rules.records.filter((r) => r.active).length} active of ${env.rules.records.length}`}
      />
      <DataList
        id="finance-rules"
        rows={env.rules.records}
        columns={columns}
        text={(r) => `${r.name} ${r.note}`}
        statusOf={(r) => (r.active ? "Active" : "Off")}
        statusLabel="states"
        actions={env.canEditRules ? <Button size="sm" variant="outline" onClick={() => setEditing("new")}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Add rule</Button> : undefined}
        empty={
          <EmptyState
            icon={Scale}
            title="No reallocation rules"
            hint="Rules say when and how budget can move between lines."
            action={env.canEditRules ? { label: "Add rule", onClick: () => setEditing("new") } : undefined}
          />
        }
      />
      {editing && <RuleDialog env={env} rule={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
      <DecisionConfirm
        open={toggling !== null}
        verb={toggling?.active ? "Turn off" : "Turn on"}
        object={toggling?.name ?? ""}
        consequence={toggling?.active
          ? "No new move can use this rule, and a move already waiting under it can no longer be applied: its approver rejects it or sends it back."
          : "Moves can use this rule again."}
        reasonRequired={toggling?.active ?? false}
        reasonLabel={toggling?.active ? "Why turn this rule off? (required)" : undefined}
        onCancel={() => setToggling(null)}
        onConfirm={(reason) => toggling && toggle(toggling, reason)}
      />
    </div>
  );
}
