/** The module's shared reads and rights, built once and handed to each tab. */

import { useCallback, useMemo } from "react";

import {
  AI_CONTEXT_COLLECTIONS, COMPANY_LEVEL_LABEL, accessMatrix, aiContextTiles, assistantAccess, getAiContextSeed, reviewInScope,
  type ContextSource, type FlaggedAnswer, type OutputReview,
} from "@/data/enterprise/aiContext";
import { scopeText } from "@/data/enterprise/programs";
import { useLiveDB } from "@/data/useLiveDB";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { useCollection } from "@/store/DataStore";
import { brandLabel } from "@/data/enterprise/accessUsers";

export function useAiContextEnv() {
  const seed = getAiContextSeed();
  const db = useLiveDB();
  const { role } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();

  const sources = useCollection<ContextSource>(AI_CONTEXT_COLLECTIONS.sources, seed.sources);
  const reviews = useCollection<OutputReview>(AI_CONTEXT_COLLECTIONS.reviews, seed.reviews);
  const flags = useCollection<FlaggedAnswer>(AI_CONTEXT_COLLECTIONS.flags, seed.flags);

  /* Who you are does not move with the scope switcher, which only filters these lists. */
  const access = useMemo(() => assistantAccess(db, role), [db, role]);
  const scope = useMemo(() => ({ brandId, businessUnitId, regionId }), [brandId, businessUnitId, regionId]);

  const scopedReviews = useMemo(() => reviews.records.filter((r) => reviewInScope(r, scope)), [reviews.records, scope]);
  const scopedFlags = useMemo(() => flags.records.filter((f) => reviewInScope(f, scope)), [flags.records, scope]);
  const tiles = useMemo(
    () => aiContextTiles({ sources: sources.records, reviews: scopedReviews, flags: scopedFlags }),
    [sources.records, scopedReviews, scopedFlags],
  );
  const matrix = useMemo(() => accessMatrix(db, sources.records), [db, sources.records]);

  const personName = useCallback(
    (id: string): string => db.stakeholders.find((s) => s.id === id)?.name ?? "Nobody yet",
    [db.stakeholders],
  );
  const brandNames = useCallback(
    (ids: readonly string[]): string =>
      ids.length === 0 ? COMPANY_LEVEL_LABEL : ids.map((id) => brandLabel(db.brands, id)).join(", "),
    [db.brands],
  );

  return {
    db,
    role,
    access,
    scopeLabel: scopeText(scope, db),
    sources,
    reviews,
    flags,
    scopedReviews,
    scopedFlags,
    tiles,
    matrix,
    personName,
    brandNames,
  };
}

export type AiContextEnv = ReturnType<typeof useAiContextEnv>;
