/** Small pieces every tab of the commerce connectors page uses. */

import { RotateCw, Store } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Button } from "@/components/ui/button";
import { fmtMoney } from "@/data/enterprise/accounts";
import { moneyHint } from "@/data/enterprise/channels";
import type { FeedStatusRow, ReconState } from "@/data/enterprise/commerce";
import type { GovernedTileView } from "@/data/enterprise/scorecard";
import { fmtStamp } from "@/lib/format";
import { useScope } from "@/lib/scope";
import { RECON_TONE } from "./tones";
import type { CommerceEnv } from "./useCommerceEnv";

export function ReconBadge({ state }: { state: ReconState }) {
  return <StatusBadge status={RECON_TONE[state]}>{state}</StatusBadge>;
}

/** An amount in the brand's currency, with the converted value on hover. */
export function Money({ value, currency }: { value: number; currency: string }) {
  return <span title={moneyHint(value, currency)}>{fmtMoney(value, currency)}</span>;
}

export function TileGrid({ tiles }: { tiles: readonly GovernedTileView[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {tiles.map((tile) => <GovernedKpiTile key={tile.name} {...tile} />)}
    </div>
  );
}

/**
 * The one action an empty list offers: widen the scope. CMRC-003: only when widening would
 * show more; a person whose scope is already all they hold reads one plain sentence, naming
 * their brand where `held` says how ("No product is excluded for Silk Hair.").
 */
export function ScopeEmpty({ title, held }: { title: string; held?: (where: string) => string }) {
  const { brandId, businessUnitId, regionId, permitted, setScope } = useScope();
  const widens =
    (brandId !== undefined && permitted.brands.length > 1) ||
    (businessUnitId !== undefined && permitted.businessUnits.length > 1) ||
    (regionId !== undefined && permitted.regions.length > 1);
  const onlyBrand = permitted.brands.length === 1 ? permitted.brands[0].label : null;
  return (
    <EmptyState
      icon={Store}
      title={!widens && held && onlyBrand ? held(`for ${onlyBrand}`) : title}
      action={widens ? { label: "Show all brands", onClick: () => setScope({ brandId: undefined, businessUnitId: undefined, regionId: undefined }) } : undefined}
    />
  );
}

/** Global convention: a failed integration shows its last good sync and a retry button. */
export function FailedFeedNotice({ env, row }: { env: CommerceEnv; row: FeedStatusRow }) {
  const blockers = env.retryBlockersFor(row);
  return (
    <div
      data-testid="feed-failure"
      data-feed-id={row.id}
      className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm"
    >
      <div className="min-w-0 space-y-0.5">
        <p className="font-medium">{row.name} failed</p>
        <p>Last successful sync: {fmtStamp(row.lastSuccessAt)} UTC</p>
        {row.lastError && <p className="text-xs text-muted-foreground">{row.lastError}</p>}
        {blockers[0] && <p className="text-xs text-muted-foreground">{blockers[0]}</p>}
      </div>
      <Button size="sm" disabled={blockers.length > 0} title={blockers[0]} aria-label={`Retry ${row.name}`} onClick={() => env.write.retry(row)}>
        <RotateCw className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Retry
      </Button>
    </div>
  );
}
