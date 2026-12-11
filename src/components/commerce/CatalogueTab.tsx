/** FR-7.5.02. Which products go to which ad platform, and what the price and availability checks hold back. */

import { useState } from "react";
import { Plus } from "lucide-react";

import { OpenRowButton } from "@/components/automation/detailKit";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Panel } from "@/components/customers/shared";
import { CountChip } from "@/components/platform/CountChip";
import { DesignThumb } from "@/components/platform/DesignPreview";
import { DataList, type Column } from "@/components/programs/DataList";
import { SimulatedChip } from "@/components/programs/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { fmtCost, moneyHint } from "@/data/enterprise/channels";
import type { CatalogueItem, CatalogueRule, ExcludedItem } from "@/data/enterprise/commerce";
import { fmtCount } from "@/data/enterprise/personas";
import { plural } from "@/lib/format";
import { PriceChangesList } from "@/components/pricing/PriceChangesList";
import { PriceDialog, RuleDialog } from "./CatalogueDialogs";
import { ItemDetailSheet } from "./ItemDetailSheet";
import { ScopeEmpty } from "./shared";
import type { CommerceEnv } from "./useCommerceEnv";

function Price({ env, item }: { env: CommerceEnv; item: CatalogueItem }) {
  /* Report R05: a price waiting on its decider says so beside the price it keeps until then. */
  const waiting = env.waitingPriceFor(item.id);
  const pending = waiting && <span className="ml-1 text-xs text-muted-foreground">({waiting.id} waits on the {waiting.routedRole})</span>;
  if (item.price === null) return <span className="text-destructive">No price{pending}</span>;
  return <span title={moneyHint(item.price, item.currency)}>{fmtCost(item.price, item.currency)}{pending}</span>;
}

export function CatalogueTab({ env }: { env: CommerceEnv }) {
  const [pricing, setPricing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState("");
  const pricingItem = env.scopedItems.find((i) => i.id === pricing);
  /* Read from the live catalogue by id, so the sheet follows a price set behind it. */
  const opened = env.scopedItems.find((i) => i.id === openId);
  const sku = (item: CatalogueItem) => <span className="font-mono text-xs">{item.sku}</span>;
  const thumb = (item: CatalogueItem) => <DesignThumb format="web" seed={item.id} className="w-14" />;

  const canPrice = (item: CatalogueItem) => env.catalogueBlockersFor(item.brandId).length === 0;
  const platformsOf = (e: ExcludedItem) => e.platformIds.map(env.platformName).join(", ") || "No rule yet";
  const reasons = (e: ExcludedItem) => e.reasons.join(", ");
  const sentTo = (item: CatalogueItem) =>
    env.lines.filter((l) => l.itemId === item.id && l.included).map((l) => env.platformName(l.platformId)).join(", ") || "Not sent";
  const inFeed = (rule: CatalogueRule) => env.lines.filter((l) => l.ruleId === rule.id && l.included).length;
  const brand = (row: { brandId: string }) => env.brandName(row.brandId);
  const product = (row: { productId: string }) => env.productName(row.productId);

  const excludedColumns: Column<ExcludedItem>[] = [
    { key: "preview", label: "Preview", cell: (e) => thumb(e.item) },
    { key: "name", label: "Item", cell: (e) => e.item.name, sort: (e) => e.item.name, csv: (e) => e.item.name },
    { key: "sku", label: "SKU", cell: (e) => sku(e.item), sort: (e) => e.item.sku, csv: (e) => e.item.sku },
    { key: "brand", label: "Brand", cell: (e) => brand(e.item), sort: (e) => brand(e.item), csv: (e) => brand(e.item) },
    {
      key: "reasons",
      label: "Why it is excluded",
      cell: (e) => <div className="flex flex-wrap gap-1">{e.reasons.map((r) => <StatusBadge key={r} status="Blocked">{r}</StatusBadge>)}</div>,
      sort: reasons,
      csv: reasons,
    },
    { key: "platforms", label: "Held back from", cell: platformsOf, sort: platformsOf, csv: platformsOf },
    {
      key: "actions",
      label: "Actions",
      cell: (e) => e.reasons.includes("Missing price") && canPrice(e.item) && (
        <Button size="sm" variant="outline" aria-label={`Set price of ${e.item.name}`} onClick={() => setPricing(e.item.id)}>Set price</Button>
      ),
    },
    {
      key: "details",
      label: "Details",
      cell: (e) => <OpenRowButton label={`Open details of ${e.item.name}`} onClick={() => setOpenId(e.item.id)} />,
    },
  ];

  const itemColumns: Column<CatalogueItem>[] = [
    { key: "preview", label: "Preview", cell: thumb },
    { key: "name", label: "Item", cell: (i) => i.name, sort: (i) => i.name, csv: (i) => i.name },
    { key: "sku", label: "SKU", cell: sku, sort: (i) => i.sku, csv: (i) => i.sku },
    { key: "product", label: "Product", cell: product, sort: product, csv: product },
    { key: "brand", label: "Brand", cell: brand, sort: brand, csv: brand },
    { key: "price", label: "Price", right: true, money: (i) => i.currency, moneyDigits: 2, cell: (i) => <Price env={env} item={i} />, sort: (i) => i.price ?? -1, csv: (i) => i.price ?? "No price" },
    { key: "stock", label: "Stock", right: true, cell: (i) => fmtCount(i.stock), sort: (i) => i.stock, csv: (i) => i.stock },
    { key: "sent", label: "Goes to", cell: sentTo, sort: sentTo, csv: sentTo },
    {
      key: "actions",
      label: "Actions",
      cell: (i) => canPrice(i) && <Button size="sm" variant="ghost" aria-label={`Edit price of ${i.name}`} onClick={() => setPricing(i.id)}>Edit price</Button>,
    },
    {
      key: "details",
      label: "Details",
      cell: (i) => <OpenRowButton label={`Open details of ${i.name}`} onClick={() => setOpenId(i.id)} />,
    },
  ];

  const ruleColumns: Column<CatalogueRule>[] = [
    { key: "product", label: "Product", cell: product, sort: product, csv: product },
    { key: "brand", label: "Brand", cell: brand, sort: brand, csv: brand },
    { key: "platform", label: "Ad platform", cell: (r) => env.platformName(r.platformId), sort: (r) => env.platformName(r.platformId), csv: (r) => env.platformName(r.platformId) },
    { key: "minStock", label: "Minimum stock", right: true, cell: (r) => fmtCount(r.minStock), sort: (r) => r.minStock, csv: (r) => r.minStock },
    { key: "inFeed", label: "Items in feed", right: true, cell: inFeed, sort: inFeed, csv: inFeed },
    {
      key: "state",
      label: "State",
      cell: (r) => <StatusBadge status={r.active ? "Live" : "Paused"}>{r.active ? "On" : "Off"}</StatusBadge>,
      sort: (r) => (r.active ? "On" : "Off"),
      csv: (r) => (r.active ? "On" : "Off"),
    },
    {
      key: "actions",
      label: "Actions",
      cell: (r) => env.catalogueBlockersFor(r.brandId).length === 0 && (
        <Button size="sm" variant="ghost" aria-label={`Turn ${r.active ? "off" : "on"} ${r.id}`} onClick={() => env.write.setRuleActive(r, !r.active)}>
          Turn {r.active ? "off" : "on"}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2" data-testid="platform-feeds">
        {env.platformRows.map((p) => (
          <Card key={p.id}>
            <CardContent className="flex items-center justify-between gap-3 p-4">
              <div>
                <p className="text-sm font-medium">{p.name}</p>
                <p className="text-xs text-muted-foreground">{p.included} in the feed, {p.excluded} excluded</p>
              </div>
              <Badge variant="outline" className="font-normal text-muted-foreground">Preview</Badge>
            </CardContent>
          </Card>
        ))}
      </div>

      <Panel
        title="Excluded products"
        note="Held back by a price or availability check. Nothing here reaches an ad platform until it passes."
        action={
          <span className="flex flex-wrap items-center justify-end gap-2">
            <ExternalDataLabel feed="m7.5-catalogue" compact />
            <CountChip>{plural(env.excluded.length, "item")}</CountChip>
          </span>
        }
      >
        <DataList
          id="commerce-excluded"
          rows={env.excluded}
          columns={excludedColumns}
          text={(e) => [e.item.name, e.item.sku, brand(e.item), reasons(e)].join(" ")}
          statusOf={(e) => e.reasons[0]}
          statusLabel="reasons"
          empty={<ScopeEmpty title="No product is excluded in this scope. Anything that fails a check would be listed here." held={(where) => `No product is excluded ${where}.`} />}
        />
      </Panel>

      <Panel
        title="Catalogue"
        note="Every offer on the product hierarchy, with its seeded price and stock. Open an offer to see how it would be listed."
        action={
          <span className="flex flex-wrap items-center justify-end gap-2">
            <ExternalDataLabel feed="m7.5-catalogue" />
            <CountChip>{plural(env.scopedItems.length, "offer")}</CountChip>
          </span>
        }
      >
        <DataList
          id="commerce-catalogue"
          rows={env.scopedItems}
          columns={itemColumns}
          text={(i) => [i.name, i.sku, product(i), brand(i)].join(" ")}
          empty={<ScopeEmpty title="This scope has no offers. The catalogue lists each brand's products and offers." />}
        />
      </Panel>

      {/* Report R05: every marketplace price change, applied or waiting, and who decided it. */}
      <Panel
        title="Price changes"
        note="A price inside its SKU's band applies at once. One outside the band, or a step above the limit, waits for the VP of Brand. Each change is kept here."
        action={<CountChip>{plural(env.priceChanges.filter((c) => c.status === "Waiting").length, "waiting change")}</CountChip>}
      >
        <PriceChangesList
          id="commerce-price-changes"
          changes={env.priceChanges}
          personName={env.personName}
          canDecide={env.canDecidePrice}
          refusalFor={env.priceRefusalFor}
          onDecide={env.write.decidePrice}
        />
      </Panel>

      <Panel
        title="Catalogue rules"
        note="A product with no rule on a platform does not go there."
        action={<CountChip>{plural(env.scopedRules.length, "rule")}</CountChip>}
      >
        <DataList
          id="commerce-rules"
          rows={env.scopedRules}
          columns={ruleColumns}
          text={(r) => [product(r), brand(r), env.platformName(r.platformId)].join(" ")}
          statusOf={(r) => (r.active ? "On" : "Off")}
          statusLabel="states"
          actions={env.canConfigure && (
            <Button size="sm" onClick={() => setAdding(true)}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Add rule</Button>
          )}
          empty={<ScopeEmpty title="No catalogue rule covers this scope. A rule sends a product to an ad platform." />}
        />
      </Panel>

      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <SimulatedChip />
        <span>No ad platform receives anything. The feeds above are a local preview of what the rules would send.</span>
      </div>

      {opened && <ItemDetailSheet env={env} item={opened} onClose={() => setOpenId("")} />}
      {pricingItem && <PriceDialog key={pricingItem.id} env={env} item={pricingItem} onClose={() => setPricing(null)} />}
      {adding && <RuleDialog env={env} onClose={() => setAdding(false)} />}
    </div>
  );
}
