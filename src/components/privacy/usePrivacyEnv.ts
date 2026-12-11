/** The module's shared reads and rights, built once and handed to each tab. */

import { CUSTOMER_COLLECTIONS, getCustomersSeed, graphConsent, type MergeRecord } from "@/data/enterprise/customers";
import { useCallback, useMemo } from "react";

import { getAccountsSeed } from "@/data/enterprise/accounts";
import { businessModelOf, getEnterpriseDB, showsAccounts } from "@/data/enterprise";
import {
  DATA_COLLECTIONS, getCustomerDataSeed,
  type BrandRelationship, type ConsentNotice, type ConsentRecord, type Connector,
  type EnforcementLogEntry, type Individual,
} from "@/data/enterprise/customerData";
import {
  PRIVACY_COLLECTIONS, consentState, coverageRows, coverageTotals, getPrivacySeed, inScope,
  mergeEnforcementLog, peopleInScope, privacyClock, privacyTiles, scopedBrandIds, scopedMarketIds,
  type ConsentInput, type ConsentWrites, type DataSubjectRequest, type PreferenceChange,
  type RegisterNames, type RetentionRecord, type RetentionRun,
} from "@/data/enterprise/privacy";
import { scopeText } from "@/data/enterprise/programs";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

/* M2.2 and the other gates write this log. This module only reads it, so its
   seed history is merged for display and never stored here. */
const NO_LIVE_ENTRIES: EnforcementLogEntry[] = [];

/** ADMIN-002. The privacy timers' clock: one shared row, moved only from the Admin demo panel. */
export const PRIVACY_CLOCK_COLLECTION = "privacy.clock";
const PRIVACY_CLOCK_ID = "PRIVACY-CLOCK";
interface PrivacyClockRow {
  id: string;
  dayOffset: number;
}
const PRIVACY_CLOCK_SEED: PrivacyClockRow[] = [{ id: PRIVACY_CLOCK_ID, dayOffset: 0 }];

export function usePrivacyEnv() {
  const customer = getCustomerDataSeed();
  const seed = getPrivacySeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  /* ADMIN-002: the privacy clock is shared, moved from Administration > Demo controls only. */
  const clockRows = useHeldCollection<PrivacyClockRow>(PRIVACY_CLOCK_COLLECTION, PRIVACY_CLOCK_SEED);
  const dayOffset = clockRows.records[0]?.dayOffset ?? 0;
  const clock = useMemo(() => privacyClock(dayOffset), [dayOffset]);
  const setDayOffset = (next: number) => {
    if (clockRows.records[0]) clockRows.updateIn(PRIVACY_CLOCK_ID, { dayOffset: next });
    else clockRows.createIn({ id: PRIVACY_CLOCK_ID, dayOffset: next });
  };

  const individuals = useHeldCollection<Individual>(DATA_COLLECTIONS.individuals, customer.individuals);
  const relationships = useHeldCollection<BrandRelationship>(DATA_COLLECTIONS.relationships, customer.relationships);
  const consent = useHeldCollection<ConsentRecord>(DATA_COLLECTIONS.consent, customer.consent);
  const notices = useHeldCollection<ConsentNotice>(DATA_COLLECTIONS.notices, customer.notices);
  const connectors = useHeldCollection<Connector>(DATA_COLLECTIONS.connectors, customer.connectors);
  const liveLog = useHeldCollection<EnforcementLogEntry>(DATA_COLLECTIONS.enforcementLog, NO_LIVE_ENTRIES);
  const requests = useHeldCollection<DataSubjectRequest>(PRIVACY_COLLECTIONS.requests, seed.requests);
  const preferenceChanges = useHeldCollection<PreferenceChange>(PRIVACY_COLLECTIONS.preferenceChanges, seed.preferenceChanges);
  const retentionRecords = useHeldCollection<RetentionRecord>(PRIVACY_COLLECTIONS.retentionRecords, seed.retentionRecords);
  const retentionRuns = useHeldCollection<RetentionRun>(PRIVACY_COLLECTIONS.retentionRuns, seed.retentionRuns);

  /* Read through the identity graph, so a withdrawal left on a merged-away
     profile still stops its survivor. M2.2's sync gate reads the same view. */
  const merges = useHeldCollection<MergeRecord>(CUSTOMER_COLLECTIONS.merges, getCustomersSeed().merges);
  const input = useMemo<ConsentInput>(
    () => ({
      individuals: individuals.records,
      relationships: relationships.records,
      consent: graphConsent(consent.records, merges.records),
      notices: notices.records,
    }),
    [individuals.records, relationships.records, consent.records, notices.records, merges.records],
  );

  const brandIds = useMemo(
    () => scopedBrandIds({ brandId, businessUnitId }, db),
    [brandId, businessUnitId, db],
  );
  const marketIds = useMemo(() => scopedMarketIds({ regionId }, db), [regionId, db]);

  const names = useMemo<RegisterNames>(() => {
    const accounts = getAccountsSeed().accounts;
    return {
      brandName: (id) => brandLabel(db.brands, id),
      marketName: (id) => db.regions.find((r) => r.id === id)?.name ?? id,
      accountName: (id) => accounts.find((a) => a.id === id)?.name ?? id,
      personaName: (id) => db.customerPersonas.find((p) => p.id === id)?.name ?? id,
    };
  }, [db]);

  const enforcement = useMemo(
    () => mergeEnforcementLog(seed.enforcementHistory, liveLog.records),
    [seed.enforcementHistory, liveLog.records],
  );
  const scopedConsent = useMemo(
    () => consent.records.filter((r) => inScope(r, brandIds, marketIds)),
    [consent.records, brandIds, marketIds],
  );
  const scopedRequests = useMemo(
    () => requests.records.filter((r) => inScope(r, brandIds, marketIds)),
    [requests.records, brandIds, marketIds],
  );
  const scopedEnforcement = useMemo(
    () => enforcement.filter((e) => inScope(e, brandIds, marketIds)),
    [enforcement, brandIds, marketIds],
  );
  const scopedRetention = useMemo(
    () => retentionRecords.records.filter((r) => inScope(r, brandIds, marketIds)),
    [retentionRecords.records, brandIds, marketIds],
  );
  const scopedPeople = useMemo(
    () => peopleInScope(individuals.records, relationships.records, brandIds, marketIds),
    [individuals.records, relationships.records, brandIds, marketIds],
  );
  const coverage = useMemo(() => coverageRows(brandIds, marketIds, input), [brandIds, marketIds, input]);

  const tiles = useMemo(
    () =>
      privacyTiles({
        totals: coverageTotals(coverage),
        notValid: scopedConsent.filter((r) => consentState(r) === "Not valid").length,
        requests: scopedRequests,
        removed: scopedEnforcement.reduce((n, e) => n + e.removed, 0),
        clock,
      }),
    [coverage, scopedConsent, scopedRequests, scopedEnforcement, clock],
  );

  const applyWrites = useCallback(
    (writes: ConsentWrites) => {
      writes.updates.forEach((u) => consent.updateIn(u.id, u.patch));
      writes.creates.forEach((record) => consent.createIn(record));
    },
    [consent],
  );

  const me = signedInPersonIn(db.stakeholders, role, userId);

  return {
    seed, db, role, clock, input, names, brandIds, marketIds, coverage, tiles, me,
    individuals, consent, notices, connectors, requests, preferenceChanges, retentionRecords, retentionRuns,
    enforcement, scopedConsent, scopedRequests, scopedEnforcement, scopedRetention, scopedPeople,
    applyWrites,
    actorId: me?.id ?? db.stakeholders[0].id,
    scopeLabel: scopeText({ brandId, businessUnitId, regionId }, db),
    /* SC-01: market rules are a B2B matter, so a B2C-only view does not show them. */
    showsB2b: brandIds.some((id) => showsAccounts(businessModelOf(id, edb))),
    advanceDay: () => setDayOffset(dayOffset + 1),
    resetClock: () => setDayOffset(0),
  };
}

export type PrivacyEnv = ReturnType<typeof usePrivacyEnv>;
