/** The module's shared reads and rights, built once and handed to each tab. */

import { useMemo } from "react";

import { getEnterpriseDB } from "@/data/enterprise";
import { getAccountsSeed } from "@/data/enterprise/accounts";
import {
  BRAND_COLLECTIONS, getBrandMarketSeed,
  type PersonaProfile, type Positioning, type TargetSegment,
} from "@/data/enterprise/brandMarket";
import {
  DATA_COLLECTIONS, getCustomerDataSeed,
  type BrandRelationship, type Individual,
} from "@/data/enterprise/customerData";
import { brandIdsInScope } from "@/data/enterprise/customers";
import { scopeText } from "@/data/enterprise/programs";
import { getResearchSeed } from "@/data/enterprise/research";
import {
  MAP_ID, SCORING_MODEL_ID, STP_COLLECTIONS, canAddSegment, canApproveTargets, canEditMapAxes, canEditPositioning,
  canEditSegment, canRunScoring, computeSegmentSize, getStpSeed, positioningInScope, rankSegments, segmentInScope, stpTiles,
  type ConceptTest, type PositioningMap, type ProofContext, type RankedSegment, type ScoringModel, type SegmentDetail,
  type SegmentSize, type SizingContext, type TargetApproval,
} from "@/data/enterprise/stp";
import { canOverrideObject, ownerScopeOf } from "@/data/enterprise/accessOwnerScope";
import { useAccessView, useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

export interface SegmentRow extends RankedSegment {
  detail?: SegmentDetail;
  size: SegmentSize;
}

export function useStpEnv() {
  const market = getBrandMarketSeed();
  const seed = getStpSeed();
  const customer = getCustomerDataSeed();
  const accounts = getAccountsSeed().accounts;
  const insights = getResearchSeed().insights;
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope = useMemo(() => ({ brandId, businessUnitId, regionId }), [brandId, businessUnitId, regionId]);

  const segments = useHeldCollection<TargetSegment>(BRAND_COLLECTIONS.targetSegments, market.targetSegments);
  const positionings = useHeldCollection<Positioning>(BRAND_COLLECTIONS.positionings, market.positionings);
  const personas = useHeldCollection<PersonaProfile>(BRAND_COLLECTIONS.personas, market.personas);
  const individuals = useHeldCollection<Individual>(DATA_COLLECTIONS.individuals, customer.individuals);
  const relationships = useHeldCollection<BrandRelationship>(DATA_COLLECTIONS.relationships, customer.relationships);
  const details = useHeldCollection<SegmentDetail>(STP_COLLECTIONS.segmentDetails, seed.segmentDetails);
  const scoring = useHeldCollection<ScoringModel>(STP_COLLECTIONS.scoring, seed.scoring);
  const approvals = useHeldCollection<TargetApproval>(STP_COLLECTIONS.targetApprovals, seed.targetApprovals);
  const maps = useHeldCollection<PositioningMap>(STP_COLLECTIONS.maps, seed.maps);
  const tests = useHeldCollection<ConceptTest>(STP_COLLECTIONS.conceptTests, seed.conceptTests);

  const me = signedInPersonIn(db.stakeholders, role, userId);
  const actorId = me?.id ?? db.stakeholders[0].id;
  const actorBrandIds = me?.brandIds ?? [];
  const holdsEnterprise = useAccessView().brandIds === null;

  const scopeBrandIds = brandIdsInScope(scope, db);
  const scopedSegments = segments.records.filter((s) => segmentInScope(s, scopeBrandIds));
  const scopedPositionings = positionings.records.filter((p) => positioningInScope(p, scopeBrandIds));
  const scopedIds = new Set(scopedPositionings.map((p) => p.id));
  const scopedTests = tests.records.filter((t) => scopedIds.has(t.positioningId));

  const model = scoring.records.find((m) => m.id === SCORING_MODEL_ID) ?? seed.scoring[0];
  const map = maps.records.find((m) => m.id === MAP_ID) ?? seed.maps[0];

  const sizing: SizingContext = { individuals: individuals.records, relationships: relationships.records, accounts, db };
  const proof: ProofContext = { insights, tests: tests.records };

  /* Ranked within the scope on screen, so the preview and the saved ranks read the same list. */
  const rows: SegmentRow[] = rankSegments(scopedSegments, model.weights).map((ranked) => ({
    ...ranked,
    detail: details.records.find((d) => d.id === ranked.id),
    size: computeSegmentSize(ranked.segment, sizing),
  }));

  const personaLabel = (id: string): string => {
    const name = db.customerPersonas.find((p) => p.id === id)?.name ?? id;
    const profile = personas.records.find((p) => p.id === id);
    return profile ? `${name} (${profile.businessModel}, ${profile.roleType})` : name;
  };
  const brandName = (id: string): string => brandLabel(db.brands, id);

  return {
    edb, db, role, scope, actorId, actorBrandIds, insights, accounts,
    segments, positionings, details, scoring, approvals, maps, tests,
    scopeBrandIds, scopedSegments, scopedPositionings, scopedTests,
    model, map, sizing, proof, rows,
    scopeLabel: scopeText(scope, db),
    tiles: stpTiles({
      allSegments: segments.records,
      sizes: rows.map((r) => r.size),
      positionings: scopedPositionings,
      tests: scopedTests,
      proof,
    }),
    canRun: canRunScoring(role),
    canAdd: canAddSegment(role),
    canApproveTargets: canApproveTargets(role),
    canEditAxes: canEditMapAxes(role),
    /* SC-05. A shared segment is enterprise-owned: a brand uses it, the owner changes it. */
    canEditSegment: (segment: Pick<TargetSegment, "brandIds">) =>
      canEditSegment(role, segment, actorBrandIds) && canOverrideObject(segment, holdsEnterprise),
    /** A strategy lead by role, stopped only because the object is the enterprise's. */
    overrideBlocked: (segment: Pick<TargetSegment, "brandIds">) =>
      canEditSegment(role, segment, actorBrandIds) && !canOverrideObject(segment, holdsEnterprise),
    canEditPositioning: (id: string) => canEditPositioning(role, id, actorBrandIds),
    brandName,
    personaLabel,
    personName: (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? id,
    segmentName: (id: string) => segments.records.find((s) => s.id === id)?.name ?? id,
    ownerText: (segment: Pick<TargetSegment, "brandIds">) =>
      ownerScopeOf(segment) === "Enterprise" ? "Enterprise (shared)" : `Brand: ${segment.brandIds.map(brandName).join(", ")}`,
  };
}

export type StpEnv = ReturnType<typeof useStpEnv>;
