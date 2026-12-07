/** FR-4.1.01. The map, its orphans, and the links again as text. */

import { Network } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { Button } from "@/components/ui/button";
import { architectureMap, linkSentence } from "@/data/enterprise/architecture";
import { plural } from "@/lib/format";
import { ArchitectureMap, MapLegend } from "./ArchitectureMap";
import { PortfolioCharts } from "./PortfolioCharts";
import { BusinessModelTag, SectionTitle } from "./shared";
import type { ArchitectureEnv } from "./useArchitectureEnv";

export function MapTab({ env, onOpenCard }: { env: ArchitectureEnv; onOpenCard: (brandId: string) => void }) {
  const view = architectureMap({
    brands: env.scopedBrands,
    cards: env.cards.records,
    roles: env.roles.records,
    edb: env.edb,
    corporateName: env.db.org.name,
  });
  /* ARCH-002: the corporate endorser is named on the links, though it has no card. */
  const name = (id: string) => (id === view.corporate?.id ? view.corporate.name : env.brandName(id));
  const orphans = view.nodes.filter((n) => n.orphan);
  const hidden = env.db.brands.length - env.scopedBrands.length;

  if (view.nodes.length === 0) {
    return <EmptyState icon={Network} title="No brands in this scope" hint="The map shows every brand in the active scope." />;
  }

  return (
    <div className="space-y-4">
      <SectionHeading
        icon={<Network />}
        tone={orphans.length > 0 ? "warning" : "neutral"}
        title="Brand map"
        summary={`${plural(view.nodes.length, "brand")} · ${plural(view.links.length, "link")} · click a brand to open its card`}
      />
      <div className="flex flex-wrap items-center gap-2" data-testid="portfolio-summary">
        {env.scopedPortfolios.map((p) => (
          <span key={p.id} className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs">
            <BusinessModelTag model={p.businessModel} />
            {p.model}, {plural(p.brandIds.length, "brand")}
          </span>
        ))}
      </div>

      <ArchitectureMap view={view} onOpen={onOpenCard} name={name} />
      <MapLegend />
      {hidden > 0 && (
        <p className="text-xs text-muted-foreground">
          {plural(hidden, "brand")} outside this scope {hidden === 1 ? "is" : "are"} hidden, along with their links.
        </p>
      )}

      <PortfolioCharts view={view} portfolios={env.scopedPortfolios} />

      {orphans.length > 0 && (
        <section className="space-y-2" aria-label="Orphan brands">
          <SectionTitle>Orphan brands ({orphans.length})</SectionTitle>
          <ul className="space-y-1.5">
            {orphans.map((node) => (
              <li key={node.brandId} data-testid="orphan-row" className="flex flex-wrap items-center gap-2 rounded-md border border-warning/30 p-2 text-sm">
                <StatusBadge status="At risk">Orphan</StatusBadge>
                <span className="font-medium">{node.name}</span>
                <span className="min-w-40 flex-1 text-xs text-muted-foreground">{node.orphan}. Give it a role on its brand card.</span>
                <Button variant="outline" size="sm" onClick={() => onOpenCard(node.brandId)}>Open card</Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {view.links.length > 0 && (
        <section className="space-y-1" aria-label="Links on the map">
          <SectionTitle>Links ({view.links.length})</SectionTitle>
          <ul className="grid gap-x-6 text-xs text-muted-foreground sm:grid-cols-2">
            {view.links.map((link) => <li key={link.id}>{linkSentence(link, name)}</li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
