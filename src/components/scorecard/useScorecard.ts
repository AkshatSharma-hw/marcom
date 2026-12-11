/** Everything the scorecard tabs read, assembled once from live records and scope. */

import { useMemo } from "react";
import { toast } from "sonner";

import { getEnterpriseDB, type EnterpriseDB } from "@/data/enterprise";
import { LOOP_COLLECTIONS, getLoopSeed, type LoopTest } from "@/data/enterprise/loop";
import {
  SCORECARD_COLLECTIONS,
  columnsFor,
  factsInView,
  getScorecardSeed,
  lastRefreshOverall,
  retryRun,
  scorecardAccess,
  staleFeedsFor,
  type GovernedKpi,
  type JudgementFigure,
  type RefreshFeed,
  type RefreshRun,
  type ScorecardAccess,
  type ScorecardContext,
  type ScorecardScope,
  type ScorecardTile,
  type StaleFeed,
} from "@/data/enterprise/scorecard";
import type { SeedDB } from "@/data/types";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import { useRole, type AppRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { type Collection } from "@/store/DataStore";

export interface ScorecardModel {
  db: SeedDB;
  edb: EnterpriseDB;
  role: AppRole;
  actor: string;
  /** Report R40. The signed-in person's id, so nobody approves a KPI they added. */
  actorId: string;
  scope: ScorecardScope;
  access: ScorecardAccess;
  ctx: ScorecardContext;
  dictionary: Collection<GovernedKpi>;
  tiles: Collection<ScorecardTile>;
  refreshLog: Collection<RefreshRun>;
  judgements: Collection<JudgementFigure>;
  staleFeeds: StaleFeed[];
  lastRefreshAt: string | null;
}

export function useScorecard(): ScorecardModel {
  const db = useLiveDB();
  const { role, currentUser, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  const edb = useHeldSeed(getEnterpriseDB());
  const seed = getScorecardSeed();

  const tests = useHeldCollection<LoopTest>(LOOP_COLLECTIONS.tests, getLoopSeed().tests);
  const dictionary = useHeldCollection<GovernedKpi>(SCORECARD_COLLECTIONS.dictionary, seed.dictionary);
  const tiles = useHeldCollection<ScorecardTile>(SCORECARD_COLLECTIONS.tiles, seed.tiles);
  const refreshLog = useHeldCollection<RefreshRun>(SCORECARD_COLLECTIONS.refreshLog, seed.refreshLog);
  const judgements = useHeldCollection<JudgementFigure>(SCORECARD_COLLECTIONS.judgements, seed.judgements);

  const scope = useMemo(() => ({ brandId, businessUnitId, regionId }), [brandId, businessUnitId, regionId]);
  const access = useMemo(() => scorecardAccess(role, db), [role, db]);
  const ctx = useMemo<ScorecardContext>(
    () => ({
      facts: factsInView([...seed.facts, ...judgements.records], access, scope),
      dictionary: dictionary.records,
      tests: tests.records,
      refreshLog: refreshLog.records,
      edb,
      access,
    }),
    [seed.facts, judgements.records, access, scope, dictionary.records, tests.records, refreshLog.records, edb],
  );
  const staleFeeds = useMemo(
    () => staleFeedsFor(columnsFor(ctx), ctx.dictionary, ctx.refreshLog),
    [ctx],
  );

  return {
    db,
    edb,
    role,
    actor: currentUser.name,
    actorId: userId,
    scope,
    access,
    ctx,
    dictionary,
    tiles,
    refreshLog,
    judgements,
    staleFeeds,
    lastRefreshAt: lastRefreshOverall(refreshLog.records),
  };
}

/** No connector exists, so a retry writes a local run and says it was simulated. */
export function useRetryRefresh(model: ScorecardModel): (feed: RefreshFeed) => void {
  const { refreshLog, actor } = model;
  return (feed) => {
    refreshLog.createIn(retryRun(feed, actor), "RFR");
    toast.success(`${feed.source} refreshed (simulated)`);
  };
}
