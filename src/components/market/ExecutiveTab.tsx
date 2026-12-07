/** FR-3.1.05. Read-only: nothing here writes, and every tile links to its source log entry. */

import { Link } from "react-router-dom";
import { Boxes, LayoutDashboard, Megaphone } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import {
  PORTFOLIO_GROUP, executiveTiles, lensOfModel, type ExecutiveTile,
} from "@/data/enterprise/market";
import { FreshnessBadge, NoSourceBadge } from "./shared";
import type { MarketEnv } from "./useMarketEnv";

function ExecutiveKpi({ tile }: { tile: ExecutiveTile }) {
  return (
    <div data-tile-id={tile.id} data-freshness={tile.freshness}>
      <GovernedKpiTile
        {...tile.view}
        className="h-full"
        footer={
          <div className="space-y-1 text-xs">
            {tile.note && <p className="text-muted-foreground">{tile.note}</p>}
            <div className="flex flex-wrap items-center gap-2">
              {tile.freshness === "No source" ? <NoSourceBadge /> : <FreshnessBadge stale={tile.freshness === "Stale"} />}
              {tile.confidence && <span className="text-muted-foreground">{tile.confidence} confidence</span>}
            </div>
            <p className="text-muted-foreground">{tile.freshnessNote}</p>
            <Link to={tile.link} className="text-info hover:underline">{tile.linkLabel}</Link>
          </div>
        }
      />
    </div>
  );
}

export function ExecutiveTab({ env }: { env: MarketEnv }) {
  const tiles = executiveTiles({
    categories: env.categories,
    figures: env.scopedFigures,
    sources: env.allSources,
    feed: env.scopedFeed,
    entries: env.scopedEntries,
    personas: env.db.customerPersonas,
    reportingCurrency: env.reportingCurrency,
  });
  const tilesOf = (groupId: string) => tiles.filter((t) => t.groupId === groupId);
  /* A band's own total: how many of its tiles rest on a source that is still in date. */
  const summaryOf = (group: ExecutiveTile[]): string => {
    const stale = group.filter((t) => t.freshness === "Stale").length;
    const unsourced = group.filter((t) => t.freshness === "No source").length;
    return `${group.length} measures · ${stale} stale · ${unsourced} with no source`;
  };

  if (env.categories.length === 0) {
    return <EmptyState icon={LayoutDashboard} title="Market figures are held per category, and none is in this scope." action={{ label: "Show all brands", onClick: env.clearScope }} />;
  }

  return (
    <div className="space-y-6" data-testid="executive-view">
      <p className="text-sm text-muted-foreground">
        Read-only summary of the market, built from the seeded figures. Changes go through Market sizing or Refinement.
      </p>
      <section className="space-y-2" aria-label="Portfolio">
        <SectionHeading
          icon={<Megaphone />}
          title="Share of voice, competitor moves and freshness"
          summary={summaryOf(tilesOf(PORTFOLIO_GROUP))}
          action={
            <>
              <ExternalDataLabel feed="m3.1-share-of-voice" compact />
              <ExternalDataLabel feed="m3.1-klue" compact />
              <ExternalDataLabel feed="m3.1-crayon" compact />
            </>
          }
        />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {tilesOf(PORTFOLIO_GROUP).map((tile) => <ExecutiveKpi key={tile.id} tile={tile} />)}
        </div>
      </section>
      {env.categories.map((category) => (
        <section key={category.id} className="space-y-2" aria-label={category.name}>
          <div>
            <SectionHeading icon={<Boxes />} title={category.name} summary={summaryOf(tilesOf(category.id))} />
            <p className="mt-1 text-xs text-muted-foreground">
              {lensOfModel(category.model).title}. Shared by {env.sharedBy(category.brandIds)}.
            </p>
          </div>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {tilesOf(category.id).map((tile) => <ExecutiveKpi key={tile.id} tile={tile} />)}
          </div>
        </section>
      ))}
    </div>
  );
}
