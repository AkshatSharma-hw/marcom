/**
 * FR-7.3.04. Spend, delivery and conversion by line, from the seeded daily facts.
 * Pacing is always flight to date, whatever period the figures show, so a highlight
 * does not come and go with the filter.
 */

import { useState } from "react";
import { MonitorPlay } from "lucide-react";
import { toast } from "sonner";

import { FilteredEmpty, OpenRowButton } from "@/components/automation/detailKit";
import { filterTone } from "@/components/platform/tones";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { GanttChart, type GanttGroup } from "@/components/platform/GanttChart";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { ganttTone } from "@/components/platform/tones";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fmtMoney } from "@/data/enterprise/accounts";
import {
  MONITOR_PERIODS, PACE_TOLERANCE_PCT, monitorRows, type MonitorPeriod, type MonitorRow, type PaceState,
} from "@/data/enterprise/adtech";
import { fmtCompact, fmtDateShort, plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { DeliveryChart } from "./DeliveryChart";
import { LineDetailSheet } from "./LineDetailSheet";
import { LineStatusBadge, Money, PaceBadge, PaceBar, TabNote } from "./shared";
import { LINE_TONE, PACE_TONE } from "./tones";
import { adtechActions, type AdtechEnv } from "./useAdtechEnv";

const ALL = "all";

const PACE_STATES: readonly PaceState[] = ["Over pace", "Under pace", "On pace", "Not started"];
type PaceFilter = typeof ALL | PaceState;
type View = "list" | "timeline";

const signed = (pct: number): string => `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;

interface MonitorTabProps {
  env: AdtechEnv;
  onOpenControls: (lineId: string) => void;
  onOpenBudgets: () => void;
}

export function MonitorTab({ env, onOpenControls, onOpenBudgets }: MonitorTabProps) {
  const [period, setPeriod] = useState<MonitorPeriod>("flight");
  const [productId, setProductId] = useState(ALL);
  const [pace, setPace] = useState<PaceFilter>(ALL);
  const [view, setView] = useState<View>("list");
  const [openId, setOpenId] = useState("");
  const actions = adtechActions(env);

  const products = [...new Set(env.scopedLines.map((l) => l.productId).filter(Boolean))];
  const lines = env.scopedLines.filter((l) => productId === ALL || l.productId === productId);
  const rows = monitorRows(lines, env.facts.records, env.conversions.records, period, env.asOf);
  const money = (row: MonitorRow, value: number) => <Money value={value} currency={env.currencyFor(row.line.brandId)} hidden={env.budgetHidden} />;
  const shown = pace === ALL ? rows : rows.filter((r) => r.pace.state === pace);
  /* Read from the live lines by id, so the sheet follows a pause or a simulated day. */
  const opened = env.scopedLines.find((l) => l.id === openId);

  /* One bar per flight, filled to the share of its budget spent. A role that may
     not read budgets gets the bar and the pacing word, and no amount: the
     read-out under the chart is text like any other. */
  const flights = (): { groups: GanttGroup[]; start: string; end: string } => {
    const byCampaign = new Map<string, MonitorRow[]>();
    for (const row of shown) byCampaign.set(row.line.campaignId, [...(byCampaign.get(row.line.campaignId) ?? []), row]);
    const groups = [...byCampaign.entries()]
      .sort(([a], [b]) => {
        const first = env.campaignName(a);
        const second = env.campaignName(b);
        return first.localeCompare(second, DEFAULT_LOCALE);
      })
      .map(([campaignId, campaignRows]): GanttGroup => ({
        id: campaignId,
        label: env.campaignName(campaignId),
        summary: plural(campaignRows.length, "line"),
        rows: [...campaignRows]
          .sort((a, b) => a.line.flightStart.localeCompare(b.line.flightStart, DEFAULT_LOCALE))
          .map((row) => {
            const { line } = row;
            const currency = env.currencyFor(line.brandId);
            const pacing = row.pace.deviationPct === null ? row.pace.state : `${row.pace.state} ${signed(row.pace.deviationPct)}`;
            const amounts = env.budgetHidden ? "" : ` · ${fmtMoney(row.spent, currency)} of ${fmtMoney(line.budget, currency)} spent`;
            return {
              id: line.id,
              label: line.name,
              sub: `${env.brandName(line.brandId)}, ${line.buyType}`,
              bars: [{
                id: line.id,
                start: line.flightStart,
                end: line.flightEnd,
                label: pacing,
                // A flagged line is amber whatever its status, as its row in the list is.
                tone: ganttTone(row.pace.flagged ? PACE_TONE[row.pace.state] : LINE_TONE[line.status]),
                progress: line.budget > 0 ? Math.min(1, row.spent / line.budget) : undefined,
                detail: `${line.status} · ${pacing}${amounts}`,
                onSelect: () => setOpenId(line.id),
              }],
            };
          }),
      }));
    const starts = shown.map((r) => r.line.flightStart).sort((a, b) => a.localeCompare(b, DEFAULT_LOCALE));
    const ends = shown.map((r) => r.line.flightEnd).sort((a, b) => a.localeCompare(b, DEFAULT_LOCALE));
    return { groups, start: starts[0] ?? env.asOf, end: ends[ends.length - 1] ?? env.asOf };
  };

  /* XC-004: pausing a live line is confirmed, with a reason kept on the line. */
  const [pausing, setPausing] = useState<MonitorRow | null>(null);
  const toggle = (row: MonitorRow) => {
    if (row.line.status === "Paused") {
      const refused = actions.resume(row.line);
      if (refused) toast.error(refused);
      else toast.success(`${row.line.name} resumed`);
      return;
    }
    setPausing(row);
  };
  const pause = (row: MonitorRow, reason: string) => {
    setPausing(null);
    const refused = actions.pause(row.line, reason);
    if (refused) toast.error(refused);
    else toast.success(`${row.line.name} paused: ${reason}`);
  };

  const columns: Column<MonitorRow>[] = [
    {
      key: "line",
      label: "Line",
      sort: (r) => r.line.name,
      csv: (r) => r.line.name,
      cell: (r) => (
        <div className="min-w-48">
          <div className="font-medium">{r.line.name}</div>
          <div className="text-xs text-muted-foreground">{env.brandName(r.line.brandId)}, {r.line.buyType}</div>
          {r.pace.flagged && <span data-off-pace="true" className="sr-only">Off pace</span>}
        </div>
      ),
    },
    { key: "spend", label: "Spend", right: true, money: (r) => env.currencyFor(r.line.brandId), sort: (r) => env.budgetSort(r.figures.spend), csv: (r) => env.budgetCsv(r.figures.spend), cell: (r) => money(r, r.figures.spend) },
    { key: "delivery", label: "Delivery", right: true, sort: (r) => r.figures.impressions, csv: (r) => r.figures.impressions, cell: (r) => fmtCompact(r.figures.impressions) },
    { key: "clicks", label: "Clicks", right: true, sort: (r) => r.figures.clicks, csv: (r) => r.figures.clicks, cell: (r) => r.figures.clicks.toLocaleString(DEFAULT_LOCALE) },
    {
      key: "conversions",
      label: "Conversions",
      right: true,
      sort: (r) => r.figures.conversions,
      csv: (r) => r.figures.conversions,
      cell: (r) => (
        <div>
          {r.figures.conversions}
          {r.figures.viewThrough > 0 && <div className="text-xs text-muted-foreground">{r.figures.viewThrough} view-through</div>}
        </div>
      ),
    },
    {
      key: "pace",
      label: "Pacing, flight to date",
      sort: (r) => r.pace.deviationPct ?? 0,
      csv: (r) => `${r.pace.state} ${r.pace.deviationPct?.toFixed(1) ?? ""}`.trim(),
      cell: (r) => (
        <div>
          <PaceBadge pace={r.pace} />
          <PaceBar spent={r.spent} expected={r.pace.expected} budget={r.line.budget} />
          <div className="mt-1 text-xs text-muted-foreground">
            {money(r, r.spent)} of {money(r, Math.round(r.pace.expected))} planned
          </div>
        </div>
      ),
    },
    { key: "status", label: "Status", sort: (r) => r.line.status, csv: (r) => (env.freezeOf(r.line) ? "Frozen" : r.line.status), cell: (r) => <LineStatusBadge status={r.line.status} frozen={env.freezeOf(r.line)} /> },
    {
      key: "actions",
      label: "Actions",
      cell: (r) =>
        env.canPause(r.line) ? (
          <div className="flex gap-1">
            <Button size="sm" variant="outline" aria-label={`${r.line.status === "Paused" ? "Resume" : "Pause"} ${r.line.name}`} onClick={() => toggle(r)}>
              {r.line.status === "Paused" ? "Resume" : "Pause"}
            </Button>
            {env.canControl(r.line) && <Button size="sm" variant="ghost" onClick={() => onOpenControls(r.line.id)}>Controls</Button>}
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

  const chart = view === "timeline" && shown.length > 0 ? flights() : null;
  const filteredEmpty = <FilteredEmpty onClear={() => setPace(ALL)}>No line in this view is {pace.toLowerCase()}.</FilteredEmpty>;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={period} onValueChange={(v) => setPeriod(v as MonitorPeriod)}>
          <SelectTrigger className="h-8 w-40" aria-label="Period"><SelectValue /></SelectTrigger>
          <SelectContent>
            {MONITOR_PERIODS.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {products.length > 0 && (
          <Select value={productId} onValueChange={setProductId}>
            <SelectTrigger className="h-8 w-48" aria-label="Product"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All products</SelectItem>
              {products.map((id) => <SelectItem key={id} value={id}>{env.productName(id)}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        <span className="text-xs text-muted-foreground">Delivery to {fmtDateShort(env.asOf)}</span>
        <ExternalDataLabel feed="m7.3-delivery" />
        <ExternalDataLabel feed="m7.3-line-conversions" />
        <SimulatedChip />
      </div>
      <TabNote>
        A line more than {PACE_TOLERANCE_PCT.toFixed(1)}% over or under straight-line pace is highlighted. Delivery stops at the line's budget and at the approved maximum.
      </TabNote>
      {rows.length > 0 && (
        <>
          <StatusFilterCards<PaceFilter>
            label="Filter lines by pacing"
            value={pace}
            onChange={setPace}
            options={[
              { value: ALL, label: "All lines", count: rows.length },
              ...PACE_STATES.map((value) => ({
                value,
                label: value,
                count: rows.filter((r) => r.pace.state === value).length,
                // The card takes the colour of the pacing pill in the grid.
                tone: filterTone(PACE_TONE[value]),
              })),
            ]}
          />
          <DeliveryChart lines={shown.map((r) => r.line)} facts={env.facts.records} asOf={env.asOf} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <TabNote>
              {view === "timeline"
                ? "Each line's flight, filled to the share of its budget spent. Select a bar to open the line."
                : "Spend, delivery and conversions by line, with pacing for the flight to date."}
            </TabNote>
            <SegmentedToggle<View>
              label="Monitor view"
              value={view}
              onChange={setView}
              options={[{ value: "list", label: "List" }, { value: "timeline", label: "Flights" }]}
            />
          </div>
        </>
      )}
      {view === "timeline" && rows.length > 0 ? (
        chart ? (
          <GanttChart
            label="Media line flights"
            rowHeader="Line"
            start={chart.start}
            end={chart.end}
            groups={chart.groups}
            legend={[
              { label: "Running", tone: "success" },
              { label: "Off pace", tone: "warning" },
              { label: "Paused", tone: "info" },
            ]}
          />
        ) : (
          filteredEmpty
        )
      ) : (
        <div className="[&_tr:has([data-off-pace])]:bg-warning/10">
          <DataList
            id="adtech-monitor"
            rows={shown}
            outside={{ total: rows.length, active: pace !== ALL, onClear: () => setPace(ALL) }}
            columns={columns}
            text={(r) => `${r.line.name} ${env.brandName(r.line.brandId)} ${r.line.buyType}`}
            statusOf={(r) => r.pace.state}
            statusLabel="pacing"
            defaultHidden={["clicks"]}
            empty={
              rows.length > 0 ? (
                filteredEmpty
              ) : (
                <EmptyState
                  icon={MonitorPlay}
                  title="The monitor shows lines once they have started delivering."
                  hint={env.hidesBrandTabs ? "No line on your assigned campaigns has started yet." : "Nothing in this scope has started."}
                  {...(env.hidesBrandTabs ? {} : { action: { label: "Go to budget set-up", onClick: onOpenBudgets } })}
                />
              )
            }
          />
        </div>
      )}
      {opened && <LineDetailSheet env={env} line={opened} onClose={() => setOpenId("")} />}
      {pausing && (
        <DecisionConfirm
          open
          verb="Pause"
          object={pausing.line.name}
          consequence={env.budgetHidden
            ? "It stops delivering until someone resumes it."
            : `It stops delivering, up to ${fmtMoney(pausing.line.dailyCap, env.currencyFor(pausing.line.brandId))} a day, until someone resumes it.`}
          onConfirm={(reason) => pause(pausing, reason)}
          onCancel={() => setPausing(null)}
        />
      )}
    </div>
  );
}
