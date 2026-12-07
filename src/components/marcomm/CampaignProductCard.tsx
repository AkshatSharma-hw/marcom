/**
 * The product a campaign promotes (SC-03) and its brand's business model
 * (SC-01). A product launch must carry a link before it can go live; the gate
 * itself is `transitionBlockReason`, this card is where the user satisfies it.
 */

import { Package } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  businessModelOf,
  getEnterpriseDB,
  needsProductLink,
  productsOfBrand,
  type CampaignProductLink,
} from "@/data/enterprise";
import type { Campaign } from "@/data/types";
import { useHeldCollection, useHeldSeed } from "@/data/useLiveDB";

interface CampaignProductCardProps {
  campaign: Campaign;
  canEdit: boolean;
}

export function CampaignProductCard({ campaign, canEdit }: CampaignProductCardProps) {
  const edb = useHeldSeed(getEnterpriseDB());
  const links = useHeldCollection<CampaignProductLink>("campaignProducts", edb.campaignProducts);
  const products = productsOfBrand(campaign.brandId, edb);
  const link = links.records.find((l) => l.id === campaign.id);
  const product = edb.products.find((p) => p.id === link?.productId);
  const line = edb.productLines.find((l) => l.id === product?.productLineId);
  const missing = needsProductLink(campaign, links.records);

  const choose = (productId: string) => {
    if (link) links.updateIn(campaign.id, { productId });
    else links.createIn({ id: campaign.id, productId });
  };

  return (
    <Card>
      <CardContent className="flex flex-wrap items-center gap-3 p-4 text-sm">
        <Package className="h-4 w-4 text-muted-foreground" aria-hidden />
        <span className="font-medium">Product</span>
        <Badge variant="outline">{businessModelOf(campaign.brandId, edb)}</Badge>
        {canEdit && products.length > 0 ? (
          <Select value={link?.productId ?? ""} onValueChange={choose}>
            <SelectTrigger className="h-8 w-64" aria-label="Campaign product">
              <SelectValue placeholder="Choose a product" />
            </SelectTrigger>
            <SelectContent>
              {products.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <span className="text-muted-foreground">
            {product?.name ?? "No product linked"}
          </span>
        )}
        {line && <span className="text-muted-foreground">{line.name}</span>}
        {missing && (
          <span className="text-destructive">
            Required: a product launch cannot go live without a product link.
          </span>
        )}
      </CardContent>
    </Card>
  );
}
