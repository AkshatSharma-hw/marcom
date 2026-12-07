/**
 * FR-4.1.01. The shape of the portfolio in two small charts: how many brands
 * hold each role, and how many sit in each portfolio. Both count the nodes the
 * map draws, so the bars and the map cannot disagree.
 */

import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import type { ArchitectureMapView, PortfolioModel } from "@/data/enterprise/architecture";
import { CHART_PRIMARY, CHART_SERIES } from "@/lib/chartPalette";
import { plural } from "@/lib/format";

interface Bar {
  label: string;
  /** Grey line under the label. */
  sub?: string;
  count: number;
}

/** Ranked horizontal bars with the value at the bar end, sized against the largest. */
function BarList({ bars, colour, label }: { bars: readonly Bar[]; colour: string; label: string }) {
  const largest = Math.max(1, ...bars.map((bar) => bar.count));
  return (
    <ul className="space-y-2.5" aria-label={label}>
      {bars.map((bar) => (
        <li key={bar.label}>
          <div className="flex items-baseline justify-between gap-3 text-xs">
            <span className="min-w-0 truncate">
              <span className="font-medium">{bar.label}</span>
              {bar.sub && <span className="text-muted-foreground"> · {bar.sub}</span>}
            </span>
            <span className="shrink-0 tabular-nums">{bar.count}</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <div className="h-full rounded-full" style={{ width: `${(bar.count / largest) * 100}%`, backgroundColor: colour }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function PortfolioCharts({ view, portfolios }: { view: ArchitectureMapView; portfolios: readonly PortfolioModel[] }) {
  const onMap = new Set(view.nodes.map((n) => n.brandId));

  const byRole = new Map<string, number>();
  for (const node of view.nodes) byRole.set(node.roleLabel, (byRole.get(node.roleLabel) ?? 0) + 1);
  const roles: Bar[] = [...byRole].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);

  /* A portfolio can hold brands outside the scope; only those on the map are counted. */
  const inPortfolio: Bar[] = portfolios
    .map((p) => ({ label: p.name, sub: `${p.model}, ${p.businessModel}`, count: p.brandIds.filter((id) => onMap.has(id)).length }))
    .sort((a, b) => b.count - a.count);

  const brands = plural(view.nodes.length, "brand");

  return (
    <div className="grid gap-3 lg:grid-cols-2" data-testid="portfolio-charts">
      <ChartCard
        title="Brands by role"
        basis={`How many of the ${brands} on the map hold each role, read from the brand roles as they stand now.`}
        action={<CountChip>{plural(roles.length, "role")}</CountChip>}
        legend={[{ label: "Brands holding the role", colour: CHART_PRIMARY, value: view.nodes.length }]}
      >
        <BarList bars={roles} colour={CHART_PRIMARY} label="Brands by role" />
      </ChartCard>
      <ChartCard
        title="Brands by portfolio"
        basis="Each portfolio runs one brand model. Counts are the brands on the map."
        action={<CountChip>{plural(inPortfolio.length, "portfolio")}</CountChip>}
        legend={[{ label: "Brands in the portfolio", colour: CHART_SERIES[0], value: inPortfolio.reduce((n, bar) => n + bar.count, 0) }]}
      >
        {inPortfolio.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">No portfolio in this scope.</p>
        ) : (
          <BarList bars={inPortfolio} colour={CHART_SERIES[0]} label="Brands by portfolio" />
        )}
      </ChartCard>
    </div>
  );
}
