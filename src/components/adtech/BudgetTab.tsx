/**
 * FR-7.3.01. Every media line against the approved channel line that funds it. The
 * budget reads from M5.1 live, so a line reopened there shows here as blocked.
 */

import { useState } from "react";
import { Wallet } from "lucide-react";
import { toast } from "sonner";

import { FilteredEmpty, OpenRowButton } from "@/components/automation/detailKit";
import { filterTone } from "@/components/platform/tones";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { fmtMoney } from "@/data/enterprise/accounts";
import { decisionLine, type BudgetChange, type BudgetRow, type MediaLineStatus } from "@/data/enterprise/adtech";
import { plural } from "@/lib/format";
import { BudgetChangeDialog } from "./BudgetChangeDialog";
import { LineDetailSheet } from "./LineDetailSheet";
import { BlockedLine, LineStatusBadge, Money, TabNote } from "./shared";
import { LINE_TONE } from "./tones";
import { adtechActions, type AdtechEnv } from "./useAdtechEnv";

const STATUSES: readonly MediaLineStatus[] = ["Active", "Draft", "Paused"];
/* A change waiting on an approver is the one thing on this tab that needs a person. */
const WAITING = "Change waiting";
type LineFilter = "all" | MediaLineStatus | typeof WAITING;

export function BudgetTab({ env, onSetUp }: { env: AdtechEnv; onSetUp: () => void }) {
  const [changing, setChanging] = useState<BudgetRow | null>(null);
  const [filter, setFilter] = useState<LineFilter>("all");
  const [openId, setOpenId] = useState("");
  const all = env.budgetList;
  const shown =
    filter === "all" ? all : filter === WAITING ? all.filter((r) => r.pending) : all.filter((r) => r.line.status === filter);
  /* Read from the live lines by id, so the sheet follows an approval made behind it. */
  const opened = env.scopedLines.find((l) => l.id === openId);
  const actions = adtechActions(env);
  const money = (row: BudgetRow, value: number) => <Money value={value} currency={env.currencyFor(row.line.brandId)} hidden={env.budgetHidden} />;
  /* The channel plan's figures are budget figures, which the Media Buyer does not read (ADT-006). */
  const planMoney = (row: BudgetRow, value: number) => <Money value={value} currency={env.currencyFor(row.line.brandId)} hidden={env.planHidden} />;
  const currency = (row: BudgetRow) => env.currencyFor(row.line.brandId);
  /* ADT-005: the campaign's media booking on Planning, against what its lines hold. */
  const bookingText = (row: BudgetRow): string | null => {
    if (env.planHidden) return null;
    const booking = env.bookingFor(row.line.campaignId, row.line.brandId);
    if (!booking) return null;
    const head = `Plan books ${fmtMoney(booking.booked, currency(row))} of media; its lines hold ${fmtMoney(booking.onLines, currency(row))}.`;
    return booking.unplaced > 0
      ? `${head} ${fmtMoney(booking.unplaced, currency(row))} is not on a line: the channel plan approves no more for these channels.`
      : head;
  };
  const canChange = (row: BudgetRow) => env.setUpBrandIds.includes(row.line.brandId);

  /* WF-010: both decisions are confirmed, and a rejection says why. */
  const [deciding, setDeciding] = useState<{ row: BudgetRow; change: BudgetChange; decision: "Approved" | "Rejected" } | null>(null);
  const decide = (change: BudgetChange, decision: "Approved" | "Rejected", note: string) => {
    setDeciding(null);
    const refused = actions.decideChange(change, decision, note);
    if (refused) toast.error(refused);
    else toast.success(`Budget change ${decision.toLowerCase()}`);
  };

  const activate = (row: BudgetRow) => {
    const blockers = actions.activate(row.line);
    if (blockers.length > 0) toast.error(blockers.join(" "));
    else toast.success(`${row.line.name} is running`);
  };

  const columns: Column<BudgetRow>[] = [
    {
      key: "line",
      label: "Line",
      sort: (r) => r.line.name,
      csv: (r) => r.line.name,
      cell: (r) => (
        <div className="min-w-48">
          <div className="font-medium">{r.line.name}</div>
          <div className="text-xs text-muted-foreground">{env.campaignName(r.line.campaignId)}</div>
          {bookingText(r) && <div className="max-w-72 text-xs text-muted-foreground" data-testid="media-booking">{bookingText(r)}</div>}
          {r.problem && <BlockedLine>{r.problem}</BlockedLine>}
        </div>
      ),
    },
    { key: "brand", label: "Brand", sort: (r) => env.brandName(r.line.brandId), csv: (r) => env.brandName(r.line.brandId), cell: (r) => env.brandName(r.line.brandId) },
    { key: "buy", label: "Buy type", sort: (r) => r.line.buyType, csv: (r) => r.line.buyType, cell: (r) => r.line.buyType },
    { key: "channel", label: "Funded from", sort: (r) => env.channelName(r.line.channelId), csv: (r) => env.channelName(r.line.channelId), cell: (r) => env.channelName(r.line.channelId) },
    { key: "product", label: "Product feed", sort: (r) => env.productName(r.line.productId), csv: (r) => env.productName(r.line.productId), cell: (r) => env.productName(r.line.productId) },
    { key: "budget", label: "Budget", right: true, money: currency, sort: (r) => env.budgetSort(r.line.budget), csv: (r) => env.budgetCsv(r.line.budget), cell: (r) => money(r, r.line.budget) },
    { key: "maximum", label: "Approved maximum", right: true, money: currency, sort: (r) => env.planSort(r.maximum), csv: (r) => env.planCsv(r.maximum), cell: (r) => planMoney(r, r.maximum) },
    {
      key: "left",
      label: "Left on channel",
      right: true,
      money: currency,
      sort: (r) => env.planSort(r.left),
      csv: (r) => env.planCsv(r.left),
      /* ADT-002: a waiting change already holds its increase, and says so. */
      cell: (r) => (
        <div>
          {planMoney(r, r.left)}
          {r.heldForChange > 0 && !env.planHidden && (
            <div className="text-xs text-muted-foreground" data-testid="budget-held">
              {fmtMoney(r.heldForChange, env.currencyFor(r.line.brandId))} held for a waiting change
            </div>
          )}
        </div>
      ),
    },
    { key: "spent", label: "Spent", right: true, money: currency, sort: (r) => env.budgetSort(r.spent), csv: (r) => env.budgetCsv(r.spent), cell: (r) => money(r, r.spent) },
    { key: "status", label: "Status", sort: (r) => r.line.status, csv: (r) => r.line.status, cell: (r) => <LineStatusBadge status={r.line.status} frozen={env.freezeOf(r.line)} /> },
    {
      key: "change",
      label: "Budget change",
      money: currency,
      sort: (r) => env.budgetSort(r.pending?.toAmount ?? 0),
      csv: (r) => (r.pending ? env.budgetCsv(r.pending.toAmount) : ""),
      cell: (r) =>
        r.pending ? (
          <div className="space-y-1">
            <StatusBadge status="In approval">{env.budgetHidden ? "Change waiting" : `To ${fmtMoney(r.pending.toAmount, env.currencyFor(r.line.brandId))}`}</StatusBadge>
            <div className="max-w-56 text-xs text-muted-foreground">{r.pending.reason}</div>
            <div className="max-w-56 text-xs text-muted-foreground" data-testid="budget-change-requester">Requested by {env.personName(r.pending.requestedBy)}</div>
            {env.canDecideChange(r.pending) && (
              <div className="flex gap-1">
                <Button size="sm" aria-label={`Approve change on ${r.line.name}`} onClick={() => r.pending && setDeciding({ row: r, change: r.pending, decision: "Approved" })}>Approve</Button>
                <Button size="sm" variant="outline" aria-label={`Reject change on ${r.line.name}`} onClick={() => r.pending && setDeciding({ row: r, change: r.pending, decision: "Rejected" })}>Reject</Button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-1">
            <span className="text-xs text-muted-foreground">None waiting</span>
            {/* ADT-002: the last decision stays on the line, with its decider and reason. */}
            {r.lastDecision && (
              <div className="max-w-56 text-xs text-muted-foreground" data-testid="budget-last-decision">
                {decisionLine(r.lastDecision, env.personName)}
              </div>
            )}
          </div>
        ),
    },
    {
      key: "actions",
      label: "Actions",
      cell: (r) =>
        canChange(r) ? (
          <div className="flex gap-1">
            <Button size="sm" variant="outline" aria-label={`Change budget on ${r.line.name}`} onClick={() => setChanging(r)}>Change budget</Button>
            {r.line.status === "Draft" && (() => {
              /* ADT-010: Start is offered only when nothing blocks it; otherwise the first blocker says why. */
              const blocker = actions.startBlockers(r.line)[0];
              return (
                <div className="flex flex-col">
                  <Button size="sm" variant="ghost" aria-label={`Start ${r.line.name}`} disabled={Boolean(blocker)} onClick={() => activate(r)}>Start</Button>
                  {blocker && <span className="max-w-48 text-xs text-muted-foreground" data-testid="start-blocker">{blocker}</span>}
                </div>
              );
            })()}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">View only</span>
        ),
    },
    {
      key: "details",
      label: "Details",
      cell: (r) => <OpenRowButton label={`Open details of ${r.line.name}`} onClick={() => setOpenId(r.line.id)} />,
    },
  ];

  const waiting = env.budgetList.filter((r) => r.pending).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <ExternalDataLabel feed="m7.3-spend-to-date" />
      </div>
      <TabNote>
        {plural(waiting, "budget change")} waiting. Budgets are per brand, and every line on a channel shares that channel's approved maximum from the channel plan. Only paid channels with an approved line can fund media.
      </TabNote>
      {all.length > 0 && (
        <StatusFilterCards<LineFilter>
          label="Filter media lines by status"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All lines", count: all.length },
            ...STATUSES.map((value) => ({
              value,
              label: value,
              count: all.filter((r) => r.line.status === value).length,
              // The card takes the colour of the status pill in the grid.
              tone: filterTone(LINE_TONE[value]),
            })),
            { value: WAITING, label: WAITING, count: waiting, tone: "warning" as const },
          ]}
        />
      )}
      <DataList
        id="adtech-budgets"
        rows={shown}
        outside={{ total: all.length, active: filter !== "all", onClear: () => setFilter("all") }}
        columns={columns}
        text={(r) => `${r.line.name} ${env.brandName(r.line.brandId)} ${env.campaignName(r.line.campaignId)}`}
        statusOf={(r) => r.line.status}
        defaultHidden={["spent", "product"]}
        actions={env.setUpBrandIds.length > 0 ? <Button size="sm" onClick={onSetUp}>Set up media line</Button> : undefined}
        empty={
          all.length > 0 ? (
            <FilteredEmpty onClear={() => setFilter("all")}>No media line in this scope matches that filter.</FilteredEmpty>
          ) : (
            <EmptyState
              icon={Wallet}
              title="Media lines draw a budget from an approved channel line."
              {...(env.setUpBrandIds.length > 0 ? { action: { label: "Set up media line", onClick: onSetUp } } : {})}
            />
          )
        }
      />
      {opened && <LineDetailSheet env={env} line={opened} onClose={() => setOpenId("")} />}
      {changing && <BudgetChangeDialog env={env} row={changing} onClose={() => setChanging(null)} />}
      {deciding && (
        <DecisionConfirm
          open
          verb={deciding.decision === "Approved" ? "Approve" : "Reject"}
          object={`the budget change on ${deciding.row.line.name}`}
          consequence={
            deciding.decision === "Approved"
              ? `The line's budget becomes ${env.budgetHidden ? "the requested amount" : fmtMoney(deciding.change.toAmount, env.currencyFor(deciding.row.line.brandId))}, and ${env.personName(deciding.change.requestedBy)} is told.`
              : `The budget stays as it is, and ${env.personName(deciding.change.requestedBy)} sees your reason.`
          }
          reasonRequired={deciding.decision === "Rejected"}
          onConfirm={(note) => decide(deciding.change, deciding.decision, note)}
          onCancel={() => setDeciding(null)}
        />
      )}
    </div>
  );
}
