/** Scenario coverage: product feeds run per product. Retail media lines need a live one. */

import { Boxes } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { SimulatedChip } from "@/components/programs/shared";
import { feedState, type FeedState, type ProductFeed } from "@/data/enterprise/adtech";
import { fmtStamp } from "@/lib/format";
import { FeedBadge, TabNote } from "./shared";
import type { AdtechEnv } from "./useAdtechEnv";

interface FeedRow extends ProductFeed {
  state: FeedState;
  lines: number;
}

export function FeedsTab({ env }: { env: AdtechEnv }) {
  const rows: FeedRow[] = env.scopedFeeds.map((feed) => ({
    ...feed,
    state: feedState(env.edb.products.find((p) => p.id === feed.productId)),
    lines: env.scopedLines.filter((l) => l.productId === feed.productId).length,
  }));

  const columns: Column<FeedRow>[] = [
    { key: "product", label: "Product", sort: (r) => env.productName(r.productId), csv: (r) => env.productName(r.productId), cell: (r) => env.productName(r.productId) },
    { key: "brand", label: "Brand", sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId), cell: (r) => env.brandName(r.brandId) },
    { key: "items", label: "Offers in feed", right: true, sort: (r) => r.items, csv: (r) => r.items, cell: (r) => r.items },
    { key: "lines", label: "Lines using it", right: true, sort: (r) => r.lines, csv: (r) => r.lines, cell: (r) => r.lines },
    { key: "sync", label: "Last sync", sort: (r) => r.lastSyncAt, csv: (r) => r.lastSyncAt, cell: (r) => fmtStamp(r.lastSyncAt) },
    { key: "state", label: "State", sort: (r) => r.state, csv: (r) => r.state, cell: (r) => <FeedBadge state={r.state} /> },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <ExternalDataLabel feed="m7.3-product-feeds" />
        <SimulatedChip />
      </div>
      <TabNote>A feed is live while its product is active. Retail media lines can only use a live feed.</TabNote>
      <DataList
        id="adtech-feeds"
        rows={rows}
        columns={columns}
        text={(r) => `${env.productName(r.productId)} ${env.brandName(r.brandId)}`}
        statusOf={(r) => r.state}
        statusLabel="states"
        empty={<EmptyState icon={Boxes} title="Each product in scope gets a feed here. This scope has no products." />}
      />
    </div>
  );
}
