/** FR-5.1.04. Each channel budget split three ways, against the brand's reserve limit. */

import { useState } from "react";
import { PieChart, TriangleAlert } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  CHANGED_AFTER_SUBMISSION, RESERVE_APPROVER_ROLE, SPLIT_PARTS, fmtShare, hasErrors, reserveLimitChange, reserveLimitQuestion,
  splitAmounts, splitChangeText, splitIsSubmitted, validateSplitDraft, type ChannelBudgetRow, type DraftErrors,
} from "@/data/enterprise/channels";
import { CHART_SERIES } from "@/lib/chartPalette";
import { fmtCompact, fmtDateShort, plural } from "@/lib/format";
import { Money, ReserveBadge, ReviewBadge } from "./shared";
import type { ChannelsEnv } from "./useChannelsEnv";
import { useBudgetBook } from "@/components/finance/useBudgetBook";
import { allocationOf } from "@/data/enterprise/finance";
import { usdPerUnit } from "@/lib/money";

type SplitText = Record<"brandPct" | "performancePct" | "testPct", string>;

function SplitDialog(props: { env: ChannelsEnv; row: ChannelBudgetRow; onClose: () => void }) {
  const { env, row, onClose } = props;
  const [draft, setDraft] = useState<SplitText>({
    brandPct: String(row.brandPct),
    performancePct: String(row.performancePct),
    testPct: String(row.testPct),
  });
  const [errors, setErrors] = useState<DraftErrors>({});
  const numbers = {
    brandPct: Number(draft.brandPct) || 0,
    performancePct: Number(draft.performancePct) || 0,
    testPct: Number(draft.testPct) || 0,
  };
  const amounts = splitAmounts(row.budget, numbers);

  const save = () => {
    const found = validateSplitDraft(draft);
    setErrors(found);
    if (hasErrors(found)) return;
    const outcome = env.setSplit(row, numbers);
    if (outcome.ok === false) return void setErrors({ total: outcome.error });
    toast.success(`Split saved for ${row.channelName}`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Split {row.channelName}</DialogTitle>
          <DialogDescription>{env.money(row.budget)} across brand, performance and test reserve.</DialogDescription>
        </DialogHeader>
        <ErrorSummary errors={errors} />
        {splitIsSubmitted(row) && (
          <p className="text-xs text-muted-foreground" data-testid="split-resubmit-note">
            This budget is with the approver. Saving a different split sets it to "{CHANGED_AFTER_SUBMISSION}" and asks finance to review it again.
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          {SPLIT_PARTS.map((part) => (
            <Field
              key={part.key}
              id={`split-${part.key}`}
              label={`${part.label} %`}
              error={errors[part.pct]}
              hint={env.money(amounts[part.key])}
            >
              <Input
                id={`split-${part.key}`}
                inputMode="decimal"
                value={draft[part.pct]}
                onChange={(e) => setDraft((d) => ({ ...d, [part.pct]: e.target.value }))}
              />
            </Field>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save split</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** CHAN-001. Signing above the limit asks for a reason; the rule refuses anyone but the CMO. */
function ApproveBudgetDialog(props: { env: ChannelsEnv; row: ChannelBudgetRow; onClose: () => void }) {
  const { env, row, onClose } = props;
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const confirm = () => {
    const outcome = env.approveChannel(row, reason);
    if (outcome.ok === false) {
      setError(outcome.error);
      return;
    }
    toast.success(`${row.channelName} budget approved at ${env.money(row.budget)}`);
    onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Approve {env.money(row.budget)} for {row.channelName}?</DialogTitle>
          <DialogDescription>
            This is {env.money(row.budget - env.limit)} above the {env.money(env.limit)} reserve limit.
            {row.signoff?.splitChange && ` ${splitChangeText(row.signoff.splitChange, env.personName)}.`}
          </DialogDescription>
        </DialogHeader>
        <Field id="reserve-reason" label="Reason" error={error}>
          <Textarea id="reserve-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={confirm}>Approve budget</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** CHAN-009. Only the CMO sees this. A change is confirmed first, then audited. */
function LimitField({ env }: { env: ChannelsEnv }) {
  const [text, setText] = useState(String(env.limit));
  const [error, setError] = useState<string>();
  const [asking, setAsking] = useState(false);
  const check = () => {
    const outcome = reserveLimitChange(env.role, env.limit, text);
    if (outcome.ok === false) return void setError(outcome.error);
    setError(undefined);
    setAsking(true);
  };
  const save = () => {
    const outcome = env.setLimit(text);
    setAsking(false);
    if (outcome.ok === false) return void setError(outcome.error);
    toast.success("Reserve limit saved");
  };
  return (
    <div className="flex items-end gap-2">
      <div className="w-44">
        <Field id="reserve-limit" label={`Reserve limit (${env.currency})`} error={error}>
          <Input id="reserve-limit" inputMode="numeric" value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
      </div>
      <Button variant="outline" size="sm" className={error ? "mb-5" : undefined} onClick={check}>Save limit</Button>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Change the reserve limit?</AlertDialogTitle>
            <AlertDialogDescription>
              {reserveLimitQuestion(env.brandName(env.brandId), env.limit, Number(text), env.money)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={save}>Change limit</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** One stacked bar per channel. The list below it is the same data as a table. */
function SplitChart({ env }: { env: ChannelsEnv }) {
  /* The axis prints the amounts, so a role with no budget view reads the masked list below. */
  if (env.budgetHidden) return null;
  const data = env.budgetRows.map((row) => ({
    name: row.channelName,
    brand: row.parts.brand,
    performance: row.parts.performance,
    test: row.parts.test,
  }));
  return (
    <ChartCard
      title="Budget split by channel"
      basis={`Each channel's budget in the ${env.brandName(env.brandId)} plan, split into brand, performance and test reserve, in ${env.currency}.`}
      action={<CountChip>{plural(data.length, "channel")}</CountChip>}
    >
      <div style={{ height: 64 + data.length * 34 }} role="img" aria-label="Stacked bar of brand, performance and test reserve for each channel">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16, top: 4, bottom: 4 }} barCategoryGap="28%">
            <CartesianGrid horizontal={false} stroke="hsl(var(--border))" />
            <XAxis type="number" tickFormatter={(v: number) => fmtCompact(v)} tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
            <YAxis type="category" dataKey="name" width={170} tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
            <Tooltip
              formatter={(value: number) => env.money(value)}
              contentStyle={{ backgroundColor: "hsl(var(--popover))", borderColor: "hsl(var(--border))", fontSize: 12 }}
              cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }}
            />
            {/* The chart keeps its own legend rather than the card's: it is drawn
                from the same series as the bars, so the two cannot drift. */}
            <Legend wrapperStyle={{ fontSize: 12 }} />
            {SPLIT_PARTS.map((part, index) => (
              <Bar
                key={part.key}
                dataKey={part.key}
                name={part.label}
                stackId="split"
                fill={CHART_SERIES[index]}
                stroke="hsl(var(--background))"
                strokeWidth={2}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}

export function SplitTab({ env, onOpenTab }: { env: ChannelsEnv; onOpenTab: (tab: string) => void }) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const editing = env.budgetRows.find((r) => r.id === editingId);
  const approving = env.budgetRows.find((r) => r.id === approvingId && r.reserve === "Needs approver");
  const waiting = env.budgetRows.filter((r) => r.reserve === "Needs approver");
  const approverName = env.approver?.name ?? "The CMO";
  /* CHAN-005: the channel plan against the brand's allocation on Budget governance
     ("Allocated", after moves between brands), so the two figures reconcile. Channel
     amounts are stated in the brand's reporting currency; the allocation is held in USD
     and is restated in that currency at the company's rate. */
  const { allocations, moves } = useBudgetBook();
  const allocated = env.brandId ? allocationOf(env.brandId, allocations, moves) / usdPerUnit(env.currency) : 0;
  const splitTotal = env.budgetRows.reduce((sum, r) => sum + r.budget, 0);

  const review = (row: ChannelBudgetRow) => {
    env.reviewChannel(row.id, row.budget);
    toast.success(`${row.channelName} marked as reviewed`);
  };

  const approverText = (row: ChannelBudgetRow) => {
    if (row.signoff?.splitChange && splitIsSubmitted(row)) return `Needed: ${approverName}. ${splitChangeText(row.signoff.splitChange, env.personName)}`;
    if (row.reserve === "Within limit") return "Not needed";
    if (row.reserve === "Needs approver") return `Needed: ${approverName}`;
    const { approverStakeholderId = "", approvedOn = "" } = row.signoff ?? {};
    return `${env.personName(approverStakeholderId)}, ${fmtDateShort(approvedOn)}`;
  };

  /* CHAN-002: a change after submission asks finance again, by name. */
  const reviewText = (row: ChannelBudgetRow) =>
    row.review === "Waiting on review" ? `Waiting on ${env.financeReviewer?.name ?? "finance"}` : row.review;

  const partColumn = (part: (typeof SPLIT_PARTS)[number]): Column<ChannelBudgetRow> => ({
    key: part.key,
    label: part.label,
    right: true,
    cell: (r) => (
      <>
        <Money env={env} value={r.parts[part.key]} />
        <div className="text-xs text-muted-foreground">{fmtShare(r[part.pct])}</div>
      </>
    ),
    sort: (r) => r.parts[part.key],
    money: env.currency,
    csv: (r) => env.csvMoney(r.parts[part.key]),
  });

  const columns: Column<ChannelBudgetRow>[] = [
    {
      key: "channel",
      label: "Channel",
      cell: (r) => (
        <>
          {r.channelName}
          {r.usesDefaultSplit && <div className="text-xs text-muted-foreground">Default split for {r.peso || "this class"}</div>}
        </>
      ),
      sort: (r) => r.channelName,
      csv: (r) => r.channelName,
    },
    { key: "budget", label: "Channel budget", right: true, money: env.currency, cell: (r) => <Money env={env} value={r.budget} />, sort: (r) => (env.budgetHidden ? 0 : r.budget), csv: (r) => env.csvMoney(r.budget) },
    ...SPLIT_PARTS.map(partColumn),
    {
      key: "reserve",
      label: "Reserve check",
      cell: (r) => (
        <>
          <ReserveBadge state={r.reserve} />
          {r.signoff?.splitChange && splitIsSubmitted(r) && (
            <div className="mt-1 flex items-start gap-1 text-xs text-warning" data-testid={`split-changed-${r.id}`}>
              <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
              {CHANGED_AFTER_SUBMISSION}
            </div>
          )}
          {r.reserve === "Needs approver" && (
            <div className="mt-1 flex items-start gap-1 text-xs text-warning">
              <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
              {env.money(r.budget - env.limit)} above the limit
            </div>
          )}
        </>
      ),
      sort: (r) => r.reserve,
      csv: (r) => r.reserve,
    },
    { key: "approver", label: "Approver", cell: approverText, sort: approverText, csv: approverText },
    { key: "review", label: "Finance review", cell: (r) => <ReviewBadge state={r.review} label={reviewText(r)} />, sort: reviewText, csv: reviewText },
    {
      key: "actions",
      label: "",
      cell: (r) => (
        <div className="flex flex-wrap justify-end gap-1">
          {env.canEditLineOf(r.id) && (
            <Button size="sm" variant="outline" aria-label={`Edit split for ${r.channelName}`} onClick={() => setEditingId(r.id)}>Edit split</Button>
          )}
          {r.reserve === "Needs approver" && !env.canApproveAboveLimit && (
            <span className="self-center text-xs text-muted-foreground">Waiting on {approverName}</span>
          )}
          {r.reserve === "Needs approver" && env.canApproveAboveLimit && (env.budgetBlockOf(r) ? (
            <span className="self-center text-xs text-muted-foreground">{env.budgetBlockOf(r)}</span>
          ) : (
            <Button size="sm" aria-label={`Approve budget for ${r.channelName}`} onClick={() => setApprovingId(r.id)}>Approve budget</Button>
          ))}
          {env.canReview && r.review !== "Reviewed" && (
            <Button size="sm" variant="outline" aria-label={`Mark ${r.channelName} as reviewed`} onClick={() => review(r)}>Mark reviewed</Button>
          )}
        </div>
      ),
    },
  ];

  if (env.budgetRows.length === 0) {
    return (
      <EmptyState
        icon={PieChart}
        title="The split shows once a channel line holds budget"
        action={{ label: "Open the mix planner", onClick: () => onOpenTab("planner") }}
      />
    );
  }

  return (
    <div className="space-y-3 pt-2">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-2xl text-xs text-muted-foreground">
          The reserve limit is the most one channel may hold in this brand's plan before an approver must sign.
          Limit: <span className="font-medium text-foreground">{env.money(env.limit)}</span>. Approver: {approverName}, as budget approver.
        </p>
        {env.canSetLimit ? (
          <LimitField key={`${env.brandId}-${env.limit}`} env={env} />
        ) : (
          <p className="text-xs text-muted-foreground" data-testid="reserve-limit-readonly">
            Limit {env.money(env.limit)}, set by the {RESERVE_APPROVER_ROLE}
          </p>
        )}
      </div>
      {!env.budgetHidden && allocated > 0 && (
        <p className="text-xs text-muted-foreground" data-testid="split-allocation">
          {env.money(splitTotal)} of the {env.money(allocated)} {env.brandName(env.brandId)} allocation is split by channel;{" "}
          {splitTotal <= allocated
            ? `${env.money(allocated - splitTotal)} is not yet split.`
            : `${env.money(splitTotal - allocated)} more than the allocation is planned.`}
        </p>
      )}
      {waiting.length > 0 && (
        <p className="flex items-start gap-1 rounded-md border border-warning/30 bg-warning/5 p-2 text-xs text-warning" data-testid="split-limit-warning">
          <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
          {plural(waiting.length, "channel budget")} above the reserve limit: {waiting.map((r) => r.channelName).join(", ")}.
          Lines on these channels cannot be approved until an approver signs.
        </p>
      )}
      <SplitChart env={env} />
      <DataList
        id="channels-split"
        rows={env.budgetRows}
        columns={columns}
        text={(r) => r.channelName}
        statusOf={(r) => r.reserve}
        statusLabel="reserve checks"
        empty={null}
      />
      {editing && <SplitDialog key={editing.id} env={env} row={editing} onClose={() => setEditingId(null)} />}
      {approving && <ApproveBudgetDialog key={approving.id} env={env} row={approving} onClose={() => setApprovingId(null)} />}
    </div>
  );
}
