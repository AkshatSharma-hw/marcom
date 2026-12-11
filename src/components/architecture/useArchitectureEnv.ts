/** The module's shared reads and rights, built once and handed to each tab. */

import { useMemo } from "react";

import { getEnterpriseDB } from "@/data/enterprise";
import {
  ARCHITECTURE_COLLECTIONS, architectureLockReason, canEditArchitecture, getArchitectureSeed, inBrandScope,
  publishedVersion, workingVersion,
  type ArchitectureVersion, type BrandRoleRecord, type CardContext, type ModelChange, type NamingRequest,
} from "@/data/enterprise/architecture";
import {
  BRAND_COLLECTIONS, getBrandMarketSeed,
  type BrandCard, type Positioning, type PersonaProfile, type TargetSegment,
} from "@/data/enterprise/brandMarket";
import { scopeText } from "@/data/enterprise/programs";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

export function useArchitectureEnv() {
  const market = getBrandMarketSeed();
  const seed = getArchitectureSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();

  const cards = useHeldCollection<BrandCard>(BRAND_COLLECTIONS.brandCards, market.brandCards);
  const segments = useHeldCollection<TargetSegment>(BRAND_COLLECTIONS.targetSegments, market.targetSegments);
  const positionings = useHeldCollection<Positioning>(BRAND_COLLECTIONS.positionings, market.positionings);
  const personas = useHeldCollection<PersonaProfile>(BRAND_COLLECTIONS.personas, market.personas);
  const roles = useHeldCollection<BrandRoleRecord>(ARCHITECTURE_COLLECTIONS.roles, seed.roles);
  const versions = useHeldCollection<ArchitectureVersion>(ARCHITECTURE_COLLECTIONS.versions, seed.versions);
  const modelChanges = useHeldCollection<ModelChange>(ARCHITECTURE_COLLECTIONS.modelChanges, seed.modelChanges);
  const naming = useHeldCollection<NamingRequest>(ARCHITECTURE_COLLECTIONS.naming, seed.naming);

  const actorId = (signedInPersonIn(db.stakeholders, role, userId) ?? db.stakeholders[0]).id;
  const working = workingVersion(versions.records);
  const published = publishedVersion(versions.records);
  const portfolios = (working ?? published)?.portfolios ?? [];
  const scopedPortfolios = portfolios.filter((p) => !brandId || p.brandIds.includes(brandId));
  const scopedPortfolioIds = new Set(scopedPortfolios.map((p) => p.id));

  const cardContext = useMemo<CardContext>(
    () => ({ segments: segments.records, stakeholders: db.stakeholders }),
    [segments.records, db.stakeholders],
  );

  return {
    edb, db, role, actorId, cards, segments, positionings, personas, roles, versions, modelChanges, naming,
    working, published, portfolios, scopedPortfolios, cardContext,
    scope: { brandId, businessUnitId, regionId },
    scopeLabel: scopeText({ brandId, businessUnitId, regionId }, db),
    scopedBrands: db.brands.filter((b) => inBrandScope(b.id, brandId)),
    scopedCards: cards.records.filter((c) => inBrandScope(c.brandId, brandId)),
    scopedRoles: roles.records.filter((r) => inBrandScope(r.brandId, brandId)),
    scopedNaming: naming.records.filter((n) => inBrandScope(n.brandId, brandId)),
    scopedChanges: modelChanges.records.filter((c) => scopedPortfolioIds.has(c.portfolioId)),
    canEdit: canEditArchitecture(role),
    /** Why cards, roles and models cannot change. Undefined while a draft is open. */
    lockReason: architectureLockReason(versions.records),
    personName: (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? id,
    brandName: (id: string) => brandLabel(db.brands, id),
    segmentName: (id: string) => segments.records.find((s) => s.id === id)?.name ?? id,
    personaName: (id: string) => db.customerPersonas.find((p) => p.id === id)?.name ?? id,
  };
}

export type ArchitectureEnv = ReturnType<typeof useArchitectureEnv>;
