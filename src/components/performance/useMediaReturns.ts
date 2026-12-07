/**
 * PERF-001. Paid media's spend and return, read live from AdTech's collections, for a
 * company that sells to consumers (no brand of its own is B2B). Such a company measures a
 * campaign by its purchases, its cost per purchase, CPM and ROAS, not by leads and
 * acquisitions, so Performance shows these in place of CPL and CAC.
 */

import { useMemo } from "react";

import { businessModelOf, getEnterpriseDB } from "@/data/enterprise";
import {
  ADTECH_COLLECTIONS, campaignMediaReturn, getAdtechSeed,
  type AdDailyFact, type CampaignMediaReturn, type ConversionRecord, type MediaLine,
} from "@/data/enterprise/adtech";
import { currencyOf } from "@/data/enterprise/scorecard";
import { useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import type { Campaign, SeedDB } from "@/data/types";
import { usdPerUnit } from "@/lib/money";

export function useMediaReturns(db: SeedDB, campaigns: readonly Campaign[]) {
  const seed = getAdtechSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const lines = useHeldCollection<MediaLine>(ADTECH_COLLECTIONS.lines, seed.lines);
  const facts = useHeldCollection<AdDailyFact>(ADTECH_COLLECTIONS.dailyFacts, seed.dailyFacts);
  const conversions = useHeldCollection<ConversionRecord>(ADTECH_COLLECTIONS.conversions, seed.conversions);

  const consumerOnly = useMemo(
    () => db.brands.length > 0 && db.brands.every((b) => businessModelOf(b.id, edb) !== "B2B"),
    [db.brands, edb],
  );

  const returns = useMemo(() => {
    const input = {
      lines: lines.records,
      facts: facts.records,
      conversions: conversions.records,
      heldPerUnit: (brandId: string) => usdPerUnit(currencyOf([brandId], edb)),
    };
    return new Map<string, CampaignMediaReturn>(campaigns.map((c) => [c.id, campaignMediaReturn(c.id, input)]));
  }, [campaigns, lines.records, facts.records, conversions.records, edb]);

  return { consumerOnly, returns };
}
