/** FR-X8.02. The total as a share of revenue, with the benchmark and each category's impact. */

import { useState, type ReactNode } from "react";
import { History, Scale } from "lucide-react";
import { toast } from "sonner";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { WorkflowPreview } from "@/components/platform/WorkflowPreview";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import {
  NO_BENCHMARK, decideTotalChange, hasErrors, nextFinanceId, resubmitTotalChange, totalChangeFromDraft, totalFromPct, totalImpact, validateTotalDraft,
  type DraftErrors, type TotalChange, type TotalDraft,
} from "@/data/enterprise/finance";
import { fmtDate, fmtDateShort, plural } from "@/lib/format";
import { AllocationPanel } from "./AllocationPanel";
import { TOTAL_CHANGE_TONE as TONE, fmtPctValue } from "./labels";
import { Masked, Money } from "./shared";
import { useMoveNotices } from "./useMoveNotices";
import { CARD_HEAD, GRID_HEAD } from "./styles";
import type { FinanceEnv } from "./useFinanceEnv";

function Figure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="text-sm font-medium">{children}</div>
    </div>
  );
}

function ImpactTable({ env, pct }: { env: FinanceEnv; pct: number }) {
  const next = totalFromPct(env.liveRevenue, pct);
  const rows = totalImpact(env.total, next, env.lines, env.allMoves);
  return (
    <div className="space-y-2" data-testid="total-impact">
      <SectionHeading
        icon={<Scale />}
        title="Impact on each category"
        summary={`${fmtPctValue(env.pct)} to ${fmtPctValue(pct)} of revenue · ${plural(rows.length, "category", "categories")}`}
      />
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow className={GRID_HEAD}>
              <TableHead>Category</TableHead>
              <TableHead className="text-right">Share</TableHead>
              <TableHead className="text-right">Approved lines</TableHead>
              <TableHead className="text-right">Now</TableHead>
              <TableHead className="text-right">After</TableHead>
              <TableHead className="text-right">Change</TableHead>
              <TableHead className="text-right">Headroom after</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.category} data-testid="impact-row" data-category={row.category}>
                <TableCell className="font-medium">{row.category}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtPctValue(row.sharePct)}</TableCell>
                <TableCell className="text-right"><Money held={row.held} /></TableCell>
                <TableCell className="text-right"><Money held={row.before} /></TableCell>
                <TableCell className="text-right"><Money held={row.after} /></TableCell>
                <TableCell className="text-right">{row.change > 0 ? "+" : ""}<Money held={row.change} /></TableCell>
                <TableCell className="text-right">
                  {row.headroom < 0 ? <span className="text-destructive"><Money held={row.headroom} /></span> : <Money held={row.headroom} />}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">Nothing changes until the CFO approves. Brand allocations stay as set, and the difference sits with the enterprise.</p>
    </div>
  );
}

type TotalVerdict = "Approved" | "Rejected" | "Changes requested";
const TOTAL_VERB: Record<TotalVerdict, string> = { Approved: "Approve change", "Changes requested": "Request changes", Rejected: "Reject change" };

function PendingChange({ env, change }: { env: FinanceEnv; change: TotalChange }) {
  const notices = useMoveNotices(env);
  /* XC-004: each decision on the total is confirmed, with a reason to send back or reject. */
  const [confirming, setConfirming] = useState<TotalVerdict | null>(null);
  const decide = (verdict: TotalVerdict, note: string) => {
    const result = decideTotalChange(change, verdict, { role: env.role, actorId: env.actorId, note });
    if (result.ok === false) {
      toast.error(result.error);
      return;
    }
    env.totalChanges.updateIn(change.id, result.patch);
    /* WF-005 step 5: the proposer hears the decision, with the CFO's note. */
    notices.total({ ...change, ...result.patch }, "decided");
    toast.success(
      verdict === "Approved" ? "The total has changed"
        : verdict === "Changes requested" ? `${change.id} sent back for changes, and the total stands`
          : "The change was rejected, and the total stands",
    );
  };

  return (
    <div data-testid="pending-total" className="space-y-2 rounded-md border border-warning/30 bg-warning/10 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status="In approval" />
        <span>{`${fmtPctValue(change.fromPct)} to ${fmtPctValue(change.toPct)} of revenue, proposed by ${env.personName(change.proposedByStakeholderId)}.`}</span>
      </div>
      <p className="text-xs text-muted-foreground">{change.reason}</p>
      {/* The change's own route: who proposed it and when, and that the CFO's decision is what moves the total. */}
      <WorkflowPreview
        label={`Approval route for ${change.id}`}
        className="rounded-md bg-card/60 p-2"
        steps={[
          { id: "proposed", label: "Proposed", state: "done", owner: env.personName(change.proposedByStakeholderId), meta: fmtDate(change.proposedOn) },
          { id: "decision", label: "CFO decision", state: "current", owner: "CFO", meta: "In approval" },
          { id: "applied", label: "Total changes", state: "upcoming", meta: `${fmtPctValue(change.toPct)} of revenue` },
        ]}
      />
      {env.canDecideTotal && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setConfirming("Approved")}>Approve change</Button>
          <Button size="sm" variant="outline" onClick={() => setConfirming("Changes requested")}>Request changes</Button>
          <Button size="sm" variant="outline" onClick={() => setConfirming("Rejected")}>Reject change</Button>
        </div>
      )}
      {confirming && (
        <DecisionConfirm
          open
          verb={TOTAL_VERB[confirming]}
          object={change.id}
          title={confirming === "Changes requested" ? `Request changes on ${change.id}?` : undefined}
          destructive={confirming === "Rejected"}
          consequence={
            confirming === "Approved"
              ? `The total moves from ${fmtPctValue(change.fromPct)} to ${fmtPctValue(change.toPct)} of revenue, and ${env.personName(change.proposedByStakeholderId)} is told.`
              : confirming === "Changes requested"
                ? `The total stands at ${fmtPctValue(change.fromPct)}. ${env.personName(change.proposedByStakeholderId)} sees your note, edits the change and sends it back to you.`
                : `The total stands at ${fmtPctValue(change.fromPct)}, and ${env.personName(change.proposedByStakeholderId)} sees your reason.`
          }
          onConfirm={(note) => {
            const verdict = confirming;
            setConfirming(null);
            decide(verdict, note);
          }}
          onCancel={() => setConfirming(null)}
        />
      )}
    </div>
  );
}

export function TotalTab({ env }: { env: FinanceEnv }) {
  const notices = useMoveNotices(env);
  const [draft, setDraft] = useState<TotalDraft>({ pct: String(env.pct), reason: "" });
  const [errors, setErrors] = useState<DraftErrors>({});
  const pending = env.totalChanges.records.find((c) => c.status === "In approval");
  /* XC-015: a change the CFO sent back is edited here and resubmitted as the same record. */
  const returned = env.totalChanges.records.find((c) => c.status === "Changes requested" && c.proposedByStakeholderId === env.actorId);
  const allocated = env.allocations.records.reduce((sum, a) => sum + a.amount, 0);
  const pct = Number(draft.pct);
  const previewable = pct > 0 && pct <= 100;
  const gap = env.pct - env.benchmark.pct;

  const save = () => {
    const found = validateTotalDraft(draft, { revenue: env.liveRevenue, currentPct: env.pct, allocated, open: Boolean(pending) });
    setErrors(found);
    if (hasErrors(found) || !env.canProposeTotal) return;
    if (returned) {
      const result = resubmitTotalChange(returned, draft, { actorId: env.actorId, currentPct: env.pct });
      if (result.ok === false) return void toast.error(result.error);
      env.totalChanges.updateIn(returned.id, result.patch);
      notices.total({ ...returned, ...result.patch }, "proposed");
      setDraft((d) => ({ ...d, reason: "" }));
      toast.info(`${returned.id} resubmitted to the CFO`, { description: "The total stays as it is until the change is approved." });
      return;
    }
    const change = totalChangeFromDraft(draft, {
      id: nextFinanceId("TCH", env.totalChanges.records),
      fiscalYear: env.fiscalYear,
      currentPct: env.pct,
      proposerId: env.actorId,
      /* Report R23: the change is approved on the planning revenue as it reads now. */
      revenue: env.liveRevenue,
    });
    env.totalChanges.createIn(change);
    /* WF-005 step 5: the CFO is asked in the bell. */
    notices.total(change, "proposed");
    setDraft((d) => ({ ...d, reason: "" }));
    toast.info("Sent to the CFO", { description: "The total stays as it is until the change is approved." });
  };

  const columns: Column<TotalChange>[] = [
    { key: "id", label: "Change", sort: (c) => c.id, csv: (c) => c.id, cell: (c) => <span className="font-mono text-xs">{c.id}</span> },
    { key: "from", label: "From", right: true, sort: (c) => c.fromPct, csv: (c) => fmtPctValue(c.fromPct), cell: (c) => fmtPctValue(c.fromPct) },
    { key: "to", label: "To", right: true, sort: (c) => c.toPct, csv: (c) => fmtPctValue(c.toPct), cell: (c) => fmtPctValue(c.toPct) },
    { key: "reason", label: "Reason", csv: (c) => c.reason, cell: (c) => <span className="text-xs">{c.reason}</span> },
    { key: "by", label: "Proposed by", sort: (c) => env.personName(c.proposedByStakeholderId), csv: (c) => env.personName(c.proposedByStakeholderId), cell: (c) => env.personName(c.proposedByStakeholderId) },
    { key: "on", label: "Proposed", sort: (c) => c.proposedOn, csv: (c) => c.proposedOn, cell: (c) => fmtDateShort(c.proposedOn) },
    {
      key: "decided", label: "Decided", sort: (c) => c.decidedOn ?? "", csv: (c) => c.decidedOn ?? "",
      cell: (c) => c.decidedOn
        ? <span>{fmtDateShort(c.decidedOn)}{c.decidedByStakeholderId && <span className="block text-xs text-muted-foreground">{env.personName(c.decidedByStakeholderId)}</span>}</span>
        : <span className="text-xs text-muted-foreground">{c.status === "In approval" ? "Awaiting the CFO" : "Not recorded"}</span>,
    },
    { key: "status", label: "Status", sort: (c) => c.status, csv: (c) => c.status, cell: (c) => <StatusBadge status={TONE[c.status]} /> },
    /* FIN-013: the CFO's note, in the row the CMO reads. */
    {
      key: "note", label: "Decision note", csv: (c) => c.note ?? "",
      cell: (c) => c.note
        ? <span className="block max-w-64 text-xs" data-testid="total-decision-note">{c.status === "Changes requested" ? "Changes requested" : c.status === "Rejected" ? "Rejected" : "Approved"} by {env.personName(c.decidedByStakeholderId ?? "")}: {c.note}</span>
        : <span className="text-xs text-muted-foreground">None</span>,
    },
  ];

  if (!env.seesEnterprise) {
    return (
      <div className="space-y-4">
        <Card>
          <CardHeading title="Total budget" className="pb-4" />
          <CardContent className="text-sm"><Masked /> <span className="text-muted-foreground">The enterprise total spans brands you do not hold.</span></CardContent>
        </Card>
        <AllocationPanel env={env} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 lg:grid-cols-2">
        <Card>
          <CardHeading
            title="Where the total stands"
            description="The total as a share of planned revenue, beside the benchmark it is checked against."
            right={
              <>
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  <ExternalDataLabel feed="x8-planning-revenue" compact />
                  {env.benchmark.external && <ExternalDataLabel feed="x8-benchmark" compact />}
                  <CountChip>{env.fiscalYear}</CountChip>
                </div>
              </>
            }
            className="pb-2"
          />
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Figure label="Revenue, planning model"><Money held={env.revenue} /></Figure>
              {/* Report R23: a revenue change reaches the total only through a change the CFO approves. */}
              {Math.round(env.liveRevenue) !== Math.round(env.revenue) && (
                <p className="col-span-2 text-xs text-muted-foreground" data-testid="total-revenue-moved">
                  Planning revenue now reads <Money held={env.liveRevenue} />. The total stays on the revenue it was approved against until the CFO approves a change.
                </p>
              )}
              <Figure label="Total budget"><span data-testid="total-amount"><Money held={env.total} /></span></Figure>
              <Figure label="Set at"><span data-testid="total-pct">{fmtPctValue(env.pct)}</span></Figure>
              {/* FIN-015: the plan is never benchmarked against itself. */}
              {env.benchmark.external ? (
                <>
                  <Figure label="Benchmark">{fmtPctValue(env.benchmark.pct)}</Figure>
                  <Figure label="Against benchmark">{`${gap > 0 ? "+" : ""}${gap.toFixed(1)} points`}</Figure>
                  <Figure label="At benchmark"><Money held={env.benchmark.amount} /></Figure>
                </>
              ) : (
                <Figure label="Benchmark">{NO_BENCHMARK}</Figure>
              )}
            </div>
            <p data-testid="benchmark-source" className="text-xs text-muted-foreground">
              {env.benchmark.external ? `Benchmark source: ${env.benchmark.sourceLabel}` : `${NO_BENCHMARK}. The share is set in the planning model.`}
            </p>
            {env.db.benchmarks.length > 0 && (
              <p className="text-xs text-muted-foreground">
                Reference benchmarks held for this pack cover channel measures: {[...new Set(env.db.benchmarks.map((b) => b.metricKey.replace(/_/g, " ")))].join(", ")}.
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeading
            title={<>{env.canProposeTotal ? "Propose a change" : "Model a change"}</>}
            description={
              <>
                {env.canProposeTotal
                ? "Enter a percentage to see each category's impact before anything is sent. The total moves only when the CFO approves."
                : "Enter a percentage to see each category's impact. Nothing is saved."}
              </>
            }
            right={
              <>
                {pending && <CountChip className="shrink-0">1 in approval</CountChip>}
              </>
            }
            className="pb-2"
          />
          <CardContent className="space-y-3">
            <ErrorSummary errors={errors} />
            {pending && <PendingChange env={env} change={pending} />}
            <Field id="total-pct-input" label="Percentage of revenue" error={errors.pct}>
              <Input id="total-pct-input" inputMode="decimal" value={draft.pct} onChange={(e) => setDraft((d) => ({ ...d, pct: e.target.value }))} />
            </Field>
            {previewable && (
              <p data-testid="total-next" className="text-sm">New total: <Money held={totalFromPct(env.liveRevenue, pct)} /></p>
            )}
            {env.canProposeTotal ? (
              <>
                <Field id="total-reason" label="Reason" error={errors.reason}>
                  <Textarea id="total-reason" rows={2} value={draft.reason} onChange={(e) => setDraft((d) => ({ ...d, reason: e.target.value }))} />
                </Field>
                {returned && (
                  <p className="text-xs text-muted-foreground" data-testid="total-returned">
                    {returned.id} came back from {env.personName(returned.decidedByStakeholderId ?? "")}: {returned.note}
                  </p>
                )}
                <Button size="sm" onClick={save}>{returned ? `Resubmit ${returned.id} to the CFO` : "Send to the CFO"}</Button>
              </>
            ) : (
              <p className="text-xs text-muted-foreground" data-testid="total-proposer-note">Only the CMO proposes a change to the total. Modelling here changes no figure.</p>
            )}
          </CardContent>
        </Card>
      </div>

      {previewable && <ImpactTable env={env} pct={pct} />}
      <AllocationPanel env={env} />
      <div className="space-y-2">
        <SectionHeading
          icon={<History />}
          title="Changes to the total"
          tone={pending ? "warning" : "neutral"}
          summary={`${plural(env.totalChanges.records.length, "change")} · ${pending ? "1 awaiting the CFO" : "none awaiting a decision"}`}
        />
        <DataList id="finance-total-changes" rows={env.totalChanges.records} columns={columns} text={(c) => `${c.id} ${c.reason}`} statusOf={(c) => c.status} statusLabel="statuses" empty={null} />
      </div>
    </div>
  );
}
