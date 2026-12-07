/** The live studies, weights and index, read the same way by the page and the tile. */

import { useMemo } from "react";

import { GUARDRAILS_COLLECTIONS, inBrandScope, scopedBrandIds } from "@/data/enterprise/guardrails";
import { brandLabel } from "@/data/enterprise/accessUsers";
import {
  BRAND_HEALTH_METRIC, brandHealthScopeNote, brandHealthTileView, getBrandHealthSeed, indexHistory,
  type BrandStudy, type IndexWeights, type WeightChange,
} from "@/data/enterprise/guardrailsHealth";
import { useLiveDB, useHeldCollection } from "@/data/useLiveDB";
import { activeDemoPackId } from "@/lib/demoPack";
import { useScope } from "@/lib/scope";
import { useCollection } from "@/store/DataStore";

/** `brandId` pins one brand; otherwise the active scope decides. */
export function useBrandHealth(brandId?: string) {
  const seed = getBrandHealthSeed();
  const db = useLiveDB();
  const scope = useScope();
  const studies = useHeldCollection<BrandStudy>(GUARDRAILS_COLLECTIONS.studies, seed.studies);
  const weightRows = useHeldCollection<IndexWeights>(GUARDRAILS_COLLECTIONS.weights, seed.weights);
  const weightChanges = useHeldCollection<WeightChange>(GUARDRAILS_COLLECTIONS.weightChanges, seed.weightChanges);
  /* GRD-012: the all-brands figure a scoped viewer reads beside their own. Not held on purpose. */
  const allStudies = useCollection<BrandStudy>(GUARDRAILS_COLLECTIONS.studies, seed.studies).records;

  const activeBrand = brandId ?? scope.brandId;
  const { businessUnitId, regionId } = scope;
  const scopedStudies = useMemo(() => {
    const allowed = scopedBrandIds({ brandId: activeBrand, businessUnitId }, db.campaigns);
    return studies.records.filter(
      (s) => inBrandScope(s.brandId, allowed) && (!regionId || s.marketId === regionId),
    );
  }, [studies.records, activeBrand, businessUnitId, regionId, db.campaigns]);

  const weights = weightRows.records[0] ?? seed.weights[0];
  const history = useMemo(() => indexHistory(scopedStudies, weights), [scopedStudies, weights]);
  /* SCORE-006: the target is the company's own brand health KPI row, where it has one.
     GRD-012: a viewer holding some brands reads which, beside the all-brands figure. */
  const target = db.kpis.find((k) => k.metricKey === BRAND_HEALTH_METRIC)?.target ?? null;
  const tile = useMemo(() => {
    const brandsOf = (rows: readonly BrandStudy[]) => [...new Set(rows.map((s) => s.brandId))];
    const allValue = indexHistory(allStudies, weights).at(-1)?.value ?? null;
    const scopeNote = brandHealthScopeNote(
      brandsOf(scopedStudies).map((id) => brandLabel(db.brands, id)),
      brandsOf(allStudies).length,
      allValue,
    );
    return brandHealthTileView(scopedStudies, weights, undefined, { target, scopeNote });
  }, [scopedStudies, allStudies, weights, db.brands, target]);

  return { studies, weightRows, weightChanges, scopedStudies, weights, history, tile };
}
