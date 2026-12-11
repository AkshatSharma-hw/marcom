/**
 * CHAN-008. The trade view: a market's trade plan by retailer, split into retailer
 * promotions, listing fees, shelf and display, and retail media, in the company's currency.
 * Read-only; the lines below name the brand and what each amount buys.
 */

import { Store } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { MaskMark } from "@/components/marcomm/Masked";
import { DataList, type Column } from "@/components/programs/DataList";
import { PickList } from "@/components/programs/shared";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { MASK } from "@/data/enterprise/accessMasking";
import {
  TRADE_SPEND_KINDS, tradeByRetailer, tradeLinesOf, type RetailerRow, type TradeChannelLine, type TradePlan,
} from "@/data/enterprise/tradePlan";
import { HELD_CURRENCY, fmtMoneyIn } from "@/lib/money";
import type { ChannelsEnv } from "./useChannelsEnv";

export function TradeTab({ env, planId, onPick }: { env: ChannelsEnv; planId: string | null; onPick: (planId: string) => void }) {
  const plans = env.tradePlans;
  const plan: TradePlan | undefined = plans.find((p) => p.id === planId) ?? plans[0];
  if (!plan) {
    return <EmptyState icon={Store} title="No trade plan in your markets" hint="Trade plans are kept per market. Yours shows here once one is set up." />;
  }
  const lines = tradeLinesOf(env.tradeLines, plan.id, env.heldBrandIds);
  const rows = tradeByRetailer(lines);
  const total = lines.reduce((sum, l) => sum + l.amount, 0);
  const owner = env.db.stakeholders.find((s) => s.role === plan.ownerRole);
  const money = (value: number) => (env.budgetHidden ? <MaskMark /> : fmtMoneyIn(value, HELD_CURRENCY));
  const csvMoney = (value: number): number | string => (env.budgetHidden ? MASK : value);

  const retailerColumns: Column<RetailerRow>[] = [
    { key: "retailer", label: "Retailer", cell: (r) => <span className="font-medium">{r.retailerName}</span>, sort: (r) => r.retailerName, csv: (r) => r.retailerName },
    { key: "channel", label: "Retail channel", cell: (r) => r.retailChannel, sort: (r) => r.retailChannel, csv: (r) => r.retailChannel },
    ...TRADE_SPEND_KINDS.map((kind): Column<RetailerRow> => ({
      key: kind, label: kind, right: true, money: HELD_CURRENCY,
      cell: (r) => money(r.byKind[kind]), sort: (r) => (env.budgetHidden ? 0 : r.byKind[kind]), csv: (r) => csvMoney(r.byKind[kind]),
    })),
    { key: "total", label: "Trade spend", right: true, money: HELD_CURRENCY, cell: (r) => <span className="font-medium">{money(r.total)}</span>, sort: (r) => (env.budgetHidden ? 0 : r.total), csv: (r) => csvMoney(r.total) },
  ];

  const lineColumns: Column<TradeChannelLine>[] = [
    { key: "id", label: "Line", cell: (l) => <span className="font-mono text-xs">{l.id}</span>, sort: (l) => l.id, csv: (l) => l.id },
    { key: "retailer", label: "Retailer", cell: (l) => l.retailerName, sort: (l) => l.retailerName, csv: (l) => l.retailerName },
    { key: "kind", label: "Spend type", cell: (l) => l.kind, sort: (l) => l.kind, csv: (l) => l.kind },
    { key: "brand", label: "Brand", cell: (l) => env.brandName(l.brandId), sort: (l) => env.brandName(l.brandId), csv: (l) => env.brandName(l.brandId) },
    { key: "what", label: "What it buys", cell: (l) => l.description, sort: (l) => l.description, csv: (l) => l.description },
    { key: "amount", label: "Amount", right: true, money: HELD_CURRENCY, cell: (l) => money(l.amount), sort: (l) => (env.budgetHidden ? 0 : l.amount), csv: (l) => csvMoney(l.amount) },
    { key: "status", label: "Status", cell: (l) => <StatusBadge status={l.status} />, sort: (l) => l.status, csv: (l) => l.status },
  ];

  return (
    <div className="space-y-4 pt-2" data-testid="trade-view">
      <div className="flex flex-wrap items-end gap-3">
        {plans.length > 1 && (
          <div className="w-72">
            <PickList id="trade-plan" label="Trade plan" value={plan.id} onChange={onPick} options={plans.map((p) => ({ value: p.id, label: p.name }))} />
          </div>
        )}
        <p className="pb-2 text-sm" data-testid="trade-plan-line">
          <span className="font-medium">{plan.name}</span>, {plan.period}. Segment: {plan.segmentName}. Owner: {owner?.name ?? plan.ownerRole}.{" "}
          Trade spend {env.budgetHidden ? MASK : fmtMoneyIn(total, HELD_CURRENCY)} with {rows.length} {rows.length === 1 ? "retailer" : "retailers"}.
        </p>
      </div>
      <DataList
        id="channels-trade-retailers"
        rows={rows}
        columns={retailerColumns}
        text={(r) => `${r.retailerName} ${r.retailChannel}`}
        empty={<EmptyState icon={Store} title="No trade lines on your brands in this plan" />}
      />
      <DataList
        id="channels-trade-lines"
        rows={lines}
        columns={lineColumns}
        text={(l) => `${l.id} ${l.retailerName} ${l.kind} ${env.brandName(l.brandId)} ${l.description}`}
        statusOf={(l) => l.status}
        statusLabel="statuses"
        empty={<EmptyState icon={Store} title="No trade lines on your brands in this plan" />}
      />
    </div>
  );
}
