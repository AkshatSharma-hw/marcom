/** Scenario coverage. Purchase history is per individual; B2B reads as partner and CRM orders per account. */

import { useState } from "react";

import { Panel, RestrictedValue } from "@/components/customers/shared";
import { CountChip } from "@/components/platform/CountChip";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { SimulatedChip } from "@/components/programs/shared";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { orderTiles, purchaseHistory, type BuyerRow, type PartnerOrder } from "@/data/enterprise/commerce";
import { displayEmail } from "@/data/enterprise/customers";
import { personName } from "@/data/enterprise/privacy";
import { fmtDateShort, plural } from "@/lib/format";
import { Money, ScopeEmpty, TileGrid } from "./shared";
import type { CommerceEnv } from "./useCommerceEnv";

function PurchaseList({ env, row }: { env: CommerceEnv; row: BuyerRow }) {
  const purchases = purchaseHistory(env.scopedPurchases, row, env.merges);
  return (
    <div className="overflow-x-auto rounded-md border" data-testid="purchase-history">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Ordered</TableHead>
            <TableHead>Product</TableHead>
            <TableHead>Bought through</TableHead>
            <TableHead className="text-right">Units</TableHead>
            <TableHead className="text-right">Amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {purchases.map((p) => (
            <TableRow key={p.id}>
              <TableCell className="whitespace-nowrap">{fmtDateShort(p.orderedOn)}</TableCell>
              <TableCell>{env.productName(p.productId)}</TableCell>
              <TableCell>{p.source}</TableCell>
              <TableCell className="text-right tabular-nums">{p.units}</TableCell>
              <TableCell className="text-right tabular-nums"><Money value={p.amount} currency={p.currency} /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function OrdersTab({ env }: { env: CommerceEnv }) {
  const [picked, setPicked] = useState<string | null>(null);
  const pickedRow = env.buyers.find((b) => b.id === picked);

  const person = (b: BuyerRow) => personName(env.individualOf(b.individualId));
  const email = (b: BuyerRow) => {
    const found = env.individualOf(b.individualId);
    return found && !found.anonymised ? displayEmail(found.email, env.showPii) : "";
  };
  const brand = (row: { brandId: string }) => env.brandName(row.brandId);
  const product = (row: { productId: string }) => env.productName(row.productId);
  const account = (o: PartnerOrder) => env.accountName(o.accountId);

  const buyerColumns: Column<BuyerRow>[] = [
    {
      key: "person",
      label: "Person",
      cell: (b) => <button type="button" className="rounded-sm text-left text-info underline-offset-2 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setPicked(b.id)}>{person(b)}</button>,
      sort: person,
      csv: person,
    },
    { key: "email", label: "Email", cell: (b) => <RestrictedValue text={email(b)} locked={!env.showPii} />, csv: email },
    { key: "brand", label: "Brand", cell: brand, sort: brand, csv: brand },
    { key: "orders", label: "Orders", right: true, cell: (b) => b.orders, sort: (b) => b.orders, csv: (b) => b.orders },
    { key: "units", label: "Units", right: true, cell: (b) => b.units, sort: (b) => b.units, csv: (b) => b.units },
    { key: "spend", label: "Spend", right: true, money: (b) => b.currency, cell: (b) => <Money value={b.spend} currency={b.currency} />, sort: (b) => b.spend, csv: (b) => b.spend },
    { key: "last", label: "Last order", cell: (b) => <span className="whitespace-nowrap">{fmtDateShort(b.lastOrderOn)}</span>, sort: (b) => b.lastOrderOn, csv: (b) => b.lastOrderOn },
  ];

  const orderColumns: Column<PartnerOrder>[] = [
    { key: "account", label: "Account", cell: account, sort: account, csv: account },
    { key: "source", label: "Partner or CRM", cell: (o) => o.source, sort: (o) => o.source, csv: (o) => o.source },
    { key: "brand", label: "Brand", cell: brand, sort: brand, csv: brand },
    { key: "product", label: "Product", cell: product, sort: product, csv: product },
    { key: "ordered", label: "Ordered", cell: (o) => <span className="whitespace-nowrap">{fmtDateShort(o.orderedOn)}</span>, sort: (o) => o.orderedOn, csv: (o) => o.orderedOn },
    { key: "units", label: "Units", right: true, cell: (o) => o.units, sort: (o) => o.units, csv: (o) => o.units },
    { key: "amount", label: "Amount", right: true, money: (o) => o.currency, cell: (o) => <Money value={o.amount} currency={o.currency} />, sort: (o) => o.amount, csv: (o) => o.amount },
  ];

  return (
    <div className="space-y-4">
      <TileGrid tiles={orderTiles(env.buyers, env.scopedOrders, env.view)} />

      {env.view.consumer && (
        <Panel
          title="Purchase history"
          note="Storefront, marketplace and retail purchases, per individual. Open a person to see each purchase."
          action={<CountChip>{plural(env.buyers.length, "buyer")}</CountChip>}
        >
          <div className="space-y-3">
            <DataList
              id="commerce-buyers"
              rows={env.buyers}
              columns={buyerColumns}
              text={(b) => [person(b), brand(b)].join(" ")}
              empty={<ScopeEmpty title="No purchases in this scope. This list holds each person's purchase history." />}
            />
            {pickedRow && (
              <div className="space-y-1.5">
                <p className="text-sm font-medium">{person(pickedRow)}, {brand(pickedRow)}</p>
                <PurchaseList env={env} row={pickedRow} />
              </div>
            )}
          </div>
        </Panel>
      )}

      {env.view.partner && (
        <Panel
          title="Partner orders"
          note="CRM and partner orders, per account."
          action={<CountChip>{plural(env.scopedOrders.length, "order")}</CountChip>}
        >
          <DataList
            id="commerce-partner-orders"
            rows={env.scopedOrders}
            columns={orderColumns}
            text={(o) => [account(o), o.source, brand(o), product(o)].join(" ")}
            statusOf={(o) => o.channel}
            statusLabel="sources"
            empty={<ScopeEmpty title="No partner orders in this scope. This list holds CRM and partner orders by account." />}
          />
        </Panel>
      )}

      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {env.view.consumer && (
          <>
            <ExternalDataLabel feed="m7.5-storefront-purchases" />
            <ExternalDataLabel feed="m7.5-retail-purchases" />
          </>
        )}
        {env.view.partner && (
          <>
            <ExternalDataLabel feed="m7.5-partner-orders" />
            <ExternalDataLabel feed="m7.5-crm-orders" />
          </>
        )}
        <SimulatedChip>Orders are seeded</SimulatedChip>
        <span>Records are read from the simulated feeds, so nothing here reflects a live order system.</span>
      </div>
    </div>
  );
}
