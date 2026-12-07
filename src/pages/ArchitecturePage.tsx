/**
 * M4.1 Brand Architecture. Every rule lives in `src/data/enterprise/architecture.ts`;
 * this page holds the URL state and hands each tab its reads.
 */

import { useSearchParams } from "react-router-dom";
import { FileSearch, IdCard, Network, TriangleAlert } from "lucide-react";

import { BrandCardDialog } from "@/components/architecture/BrandCardDialog";
import { CardsTab } from "@/components/architecture/CardsTab";
import { MapTab } from "@/components/architecture/MapTab";
import { ModelTab } from "@/components/architecture/ModelTab";
import { NamingTab } from "@/components/architecture/NamingTab";
import { RolesTab } from "@/components/architecture/RolesTab";
import { LockNotice, VersionBadge } from "@/components/architecture/shared";
import { useArchitectureEnv } from "@/components/architecture/useArchitectureEnv";
import { VersionsTab } from "@/components/architecture/VersionsTab";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { architectureMap, cardApprovalBlockers } from "@/data/enterprise/architecture";
import { plural } from "@/lib/format";

const TABS = ["map", "cards", "roles", "model", "naming", "versions"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

function ArchitectureContent() {
  const env = useArchitectureEnv();
  const [params, setParams] = useSearchParams();

  const rawTab = params.get("tab");
  const tab: TabId = isTab(rawTab) ? rawTab : "map";
  const openCard = env.cards.records.find((c) => c.brandId === params.get("brand"));

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };
  const showCard = (brandId: string) => update({ brand: brandId });
  const showVersions = () => update({ tab: "versions", brand: null });

  const scopeIgnored = env.scope.businessUnitId || env.scope.regionId;

  /* Headline figures, each read off the same scoped records the tabs list, so a
     tile and its tab cannot disagree. */
  const map = architectureMap({ brands: env.scopedBrands, cards: env.cards.records, roles: env.roles.records, edb: env.edb, corporateName: env.db.org.name });
  const orphans = map.nodes.filter((n) => n.orphan).length;
  const drafts = env.scopedCards.filter((c) => c.status === "Draft");
  const blockedCards = drafts.filter((c) => cardApprovalBlockers(c, env.cardContext).length > 0).length;
  const approvedCards = env.scopedCards.filter((c) => c.status === "Approved").length;
  const namesInReview = env.scopedNaming.filter((n) => n.status === "Review").length;
  const namesInConflict = env.scopedNaming.filter((n) => n.status === "Conflict").length;

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Brand architecture"
        description={`Scope: ${env.scopeLabel}`}
        actions={
          env.published ? (
            <span className="flex items-center gap-2 text-xs text-muted-foreground">
              Published version {env.published.version}
              <VersionBadge status={env.published.status} locked={env.published.locked} />
            </span>
          ) : undefined
        }
      />
      {scopeIgnored && (
        <p className="text-xs text-muted-foreground">
          Brand architecture is set for the enterprise, so only the brand filter changes this page.
        </p>
      )}
      {env.canEdit && env.lockReason && <LockNotice reason={env.lockReason} onOpenVersions={showVersions} />}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile
          label="Brands on the map"
          value={map.nodes.length}
          icon={<Network />}
          sub={`${plural(map.links.length, "link")} across ${plural(env.scopedPortfolios.length, "portfolio")}`}
        />
        <KpiTile
          label="Orphan brands"
          value={orphans}
          tone={orphans > 0 ? "warning" : "neutral"}
          alert={orphans > 0}
          icon={<TriangleAlert />}
          sub={orphans > 0 ? "Each needs a role, a parent or an endorser" : "Every brand has a place on the map"}
        />
        <KpiTile
          label="Brand cards in draft"
          value={drafts.length}
          tone={blockedCards > 0 ? "warning" : "neutral"}
          icon={<IdCard />}
          sub={`${blockedCards} blocked from approval · ${approvedCards} approved`}
        />
        <KpiTile
          label="Names in legal review"
          value={namesInReview}
          tone={namesInReview > 0 ? "warning" : "neutral"}
          icon={<FileSearch />}
          sub={`${namesInConflict} in conflict · ${plural(env.scopedNaming.length, "naming request")}`}
        />
      </div>

      <Tabs value={tab} onValueChange={(next) => update({ tab: next })}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="map">Map</TabsTrigger>
          <TabsTrigger value="cards">Brand cards</TabsTrigger>
          <TabsTrigger value="roles">Brand roles</TabsTrigger>
          <TabsTrigger value="model">Model</TabsTrigger>
          <TabsTrigger value="naming">Naming</TabsTrigger>
          <TabsTrigger value="versions">Versions</TabsTrigger>
        </TabsList>
        <TabsContent value="map"><MapTab env={env} onOpenCard={showCard} /></TabsContent>
        <TabsContent value="cards"><CardsTab env={env} onOpenCard={showCard} /></TabsContent>
        <TabsContent value="roles"><RolesTab env={env} onOpenCard={showCard} /></TabsContent>
        <TabsContent value="model"><ModelTab env={env} onOpenCard={showCard} /></TabsContent>
        <TabsContent value="naming"><NamingTab env={env} /></TabsContent>
        <TabsContent value="versions"><VersionsTab env={env} /></TabsContent>
      </Tabs>

      {openCard && (
        <BrandCardDialog
          key={openCard.id}
          env={env}
          card={openCard}
          onClose={() => update({ brand: null })}
          onOpenVersions={showVersions}
        />
      )}
    </div>
  );
}

export default function ArchitecturePage() {
  return (
    <ErrorBoundary>
      <ArchitectureContent />
    </ErrorBoundary>
  );
}
