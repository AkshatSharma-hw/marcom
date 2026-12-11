/** FR-7.3.03. Each line's controls, and the per-program guardrails they sit inside. */

import { useState } from "react";
import { Gauge } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { fmtMoney } from "@/data/enterprise/accounts";
import { fmtBid, type BidRule, type MediaLine } from "@/data/enterprise/adtech";
import type { Program } from "@/data/enterprise/loop";
import { plural } from "@/lib/format";
import { BidRuleDialog } from "./BidRuleDialog";
import { BlockedLine, LineStatusBadge, TabNote } from "./shared";
import type { AdtechEnv } from "./useAdtechEnv";

interface RuleRow {
  id: string;
  program: Program;
  rule?: BidRule;
}

export function BidTab({ env, onOpenControls }: { env: AdtechEnv; onOpenControls: (lineId: string) => void }) {
  const [editing, setEditing] = useState<RuleRow | null>(null);

  const lineColumns: Column<MediaLine>[] = [
    {
      key: "line",
      label: "Line",
      sort: (l) => l.name,
      csv: (l) => l.name,
      cell: (l) => (
        <div className="min-w-48">
          <div className="font-medium">{l.name}</div>
          <div className="text-xs text-muted-foreground">{env.brandName(l.brandId)}, {l.buyType}</div>
        </div>
      ),
    },
    {
      key: "program",
      label: "Program rules",
      sort: (l) => env.ruleFor(l)?.program.name ?? "",
      csv: (l) => env.ruleFor(l)?.program.name ?? "None",
      cell: (l) => {
        const resolved = env.ruleFor(l);
        return resolved ? resolved.program.name : <BlockedLine>No open program: bids blocked</BlockedLine>;
      },
    },
    { key: "strategy", label: "Strategy", sort: (l) => l.bidStrategy, csv: (l) => l.bidStrategy, cell: (l) => l.bidStrategy },
    { key: "bid", label: "Bid ceiling", right: true, money: (l) => env.currencyFor(l.brandId), moneyDigits: 2, sort: (l) => l.bidAmount, csv: (l) => l.bidAmount, cell: (l) => fmtBid(l.bidAmount, env.currencyFor(l.brandId)) },
    { key: "daily", label: "Daily cap", right: true, money: (l) => env.currencyFor(l.brandId), sort: (l) => l.dailyCap, csv: (l) => l.dailyCap, cell: (l) => fmtMoney(l.dailyCap, env.currencyFor(l.brandId)) },
    { key: "frequency", label: "Frequency cap", right: true, sort: (l) => l.frequencyCap, csv: (l) => l.frequencyCap, cell: (l) => `${l.frequencyCap} a week` },
    { key: "status", label: "Status", sort: (l) => l.status, csv: (l) => l.status, cell: (l) => <LineStatusBadge status={l.status} frozen={env.freezeOf(l)} /> },
    {
      key: "actions",
      label: "Actions",
      cell: (l) => (
        <Button size="sm" variant="outline" aria-label={`Open controls for ${l.name}`} onClick={() => onOpenControls(l.id)}>
          {env.canControl(l) ? "Controls" : "View"}
        </Button>
      ),
    },
  ];

  const ruleRows: RuleRow[] = env.scopedPrograms.map((program) => ({
    id: program.id,
    program,
    rule: env.rules.records.find((r) => r.programId === program.id),
  }));
  const currencyOfRow = (r: RuleRow) => env.currencyFor(r.program.brandId);
  const ruleColumns: Column<RuleRow>[] = [
    { key: "program", label: "Program", sort: (r) => r.program.name, csv: (r) => r.program.name, cell: (r) => r.program.name },
    { key: "brand", label: "Brand", sort: (r) => env.brandName(r.program.brandId), csv: (r) => env.brandName(r.program.brandId), cell: (r) => env.brandName(r.program.brandId) },
    { key: "bid", label: "Maximum bid", right: true, money: currencyOfRow, moneyDigits: 2, sort: (r) => r.rule?.maxBid ?? 0, csv: (r) => r.rule?.maxBid ?? "", cell: (r) => (r.rule ? fmtBid(r.rule.maxBid, currencyOfRow(r)) : "No rules yet") },
    { key: "daily", label: "Maximum daily cap", right: true, money: currencyOfRow, sort: (r) => r.rule?.maxDailyCap ?? 0, csv: (r) => r.rule?.maxDailyCap ?? "", cell: (r) => (r.rule ? fmtMoney(r.rule.maxDailyCap, currencyOfRow(r)) : "") },
    { key: "frequency", label: "Maximum frequency", right: true, sort: (r) => r.rule?.maxFrequency ?? 0, csv: (r) => r.rule?.maxFrequency ?? "", cell: (r) => (r.rule ? `${r.rule.maxFrequency} a week` : "") },
    { key: "strategies", label: "Strategies", csv: (r) => r.rule?.strategies.join("; ") ?? "", cell: (r) => <span className="text-xs">{r.rule?.strategies.join(", ")}</span> },
    {
      key: "actions",
      label: "Actions",
      cell: (r) =>
        env.canSetRules ? (
          <Button size="sm" variant="outline" aria-label={`Edit rules for ${r.program.name}`} onClick={() => setEditing(r)}>
            {r.rule ? "Edit" : "Add rules"}
          </Button>
        ) : (
          <span className="text-xs text-muted-foreground">View only</span>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <TabNote>Controls open in a side panel. A line reaches its guardrails through its campaign's open program, and a bid above the guardrail is blocked.</TabNote>
      <DataList
        id="adtech-bids"
        rows={env.scopedLines}
        columns={lineColumns}
        text={(l) => `${l.name} ${env.brandName(l.brandId)} ${l.bidStrategy}`}
        statusOf={(l) => l.bidStrategy}
        statusLabel="strategies"
        empty={<EmptyState icon={Gauge} title="Controls appear here for each media line in scope." />}
      />
      {!env.hidesBrandTabs && (
        <div className="space-y-2">
          <SectionHeading
            icon={<Gauge />}
            title="Program bid rules"
            summary={`${plural(ruleRows.length, "open program")} · ${ruleRows.filter((r) => r.rule).length} with rules`}
          />
          <p className="text-xs text-muted-foreground">The ceilings a line's controls must stay inside, kept per open program.</p>
          <DataList
            id="adtech-rules"
            rows={ruleRows}
            columns={ruleColumns}
            text={(r) => `${r.program.name} ${env.brandName(r.program.brandId)}`}
            empty={<EmptyState icon={Gauge} title="Bid rules are kept per open program, and none is in scope." />}
          />
        </div>
      )}
      {editing && <BidRuleDialog env={env} program={editing.program} rule={editing.rule} onClose={() => setEditing(null)} />}
    </div>
  );
}
