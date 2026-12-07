/**
 * One catalogue offer, opened from the catalogue: how it would be listed, its
 * price and stock, where the rules send it and what holds it back. Read only:
 * a price is still set, and a rule switched, from the lists.
 */

import { Code, DetailSection, Fact, FactGrid } from "@/components/automation/detailKit";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DesignPreview } from "@/components/platform/DesignPreview";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { fmtCost } from "@/data/enterprise/channels";
import type { CatalogueItem } from "@/data/enterprise/commerce";
import { fmtCount } from "@/data/enterprise/personas";
import { plural } from "@/lib/format";
import type { CommerceEnv } from "./useCommerceEnv";

export function ItemDetailSheet({ env, item, onClose }: { env: CommerceEnv; item: CatalogueItem; onClose: () => void }) {
  const price = item.price === null ? "" : fmtCost(item.price, item.currency);
  const lines = env.lines.filter((l) => l.itemId === item.id);
  const excluded = env.excluded.find((e) => e.item.id === item.id);
  const product = env.productName(item.productId);

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl" data-testid="item-detail">
        <SheetHeader>
          <SheetTitle>{item.name}</SheetTitle>
          <SheetDescription>
            SKU <Code>{item.sku}</Code> · {env.brandName(item.brandId)}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-4">
          {/* The listing a product feed would carry: the offer's own name, product and price. */}
          <DesignPreview
            format="web"
            seed={item.id}
            brand={env.brandName(item.brandId)}
            headline={item.name}
            body={`${product}. ${fmtCount(item.stock)} in stock.`}
            cta={price || undefined}
            meta={`SKU ${item.sku}`}
            caption="Product listing mock-up. No ad platform receives it."
          />

          <FactGrid>
            <Fact label="Product">{product}</Fact>
            <Fact label="Brand">{env.brandName(item.brandId)}</Fact>
            <Fact label="Price">
              {item.price === null ? <span className="text-destructive">No price</span> : <span className="tabular-nums">{price}</span>}
            </Fact>
            <Fact label="Stock"><span className="tabular-nums">{fmtCount(item.stock)}</span></Fact>
          </FactGrid>

          {excluded && (
            <DetailSection title="Why it is excluded" chip={plural(excluded.reasons.length, "check")}>
              <div className="flex flex-wrap gap-1">
                {excluded.reasons.map((reason) => <StatusBadge key={reason} status="Blocked">{reason}</StatusBadge>)}
              </div>
            </DetailSection>
          )}

          <DetailSection title="Ad platform feeds" chip={plural(lines.length, "rule")}>
            {lines.length === 0 ? (
              <p className="text-xs text-muted-foreground">No catalogue rule names this product, so it goes to no platform.</p>
            ) : (
              <ul className="divide-y rounded-md border">
                {lines.map((line) => (
                  <li key={line.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5 text-xs">
                    <span>{env.platformName(line.platformId)}</span>
                    {line.included
                      ? <StatusBadge status="On track">In the feed</StatusBadge>
                      : <StatusBadge status="Blocked">{line.reasons.join(", ") || "Held back"}</StatusBadge>}
                  </li>
                ))}
              </ul>
            )}
          </DetailSection>
        </div>
      </SheetContent>
    </Sheet>
  );
}
