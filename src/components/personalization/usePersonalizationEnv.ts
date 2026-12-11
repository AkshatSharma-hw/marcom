/** The module's shared reads and rights, built once and handed to each tab. */

import { useMemo } from "react";

import { getEnterpriseDB, businessModelOf } from "@/data/enterprise";
import { getAccountsSeed } from "@/data/enterprise/accounts";
import { brandBusinessUnits, brandInScope, type AutomationScope } from "@/data/enterprise/automation";
import { BRAND_COLLECTIONS, getBrandMarketSeed, type PersonaProfile } from "@/data/enterprise/brandMarket";
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, type ContentEntry } from "@/data/enterprise/channelCreative";
import {
  DATA_COLLECTIONS, canSeePii, getCustomerDataSeed,
  type BrandRelationship, type ConsentNotice, type ConsentRecord, type Individual,
} from "@/data/enterprise/customerData";
import { CUSTOMER_COLLECTIONS, getCustomersSeed, graphConsent, type MergeRecord } from "@/data/enterprise/customers";
import type { RuleRecord } from "@/data/enterprise/guardrails";
import {
  PERSONALIZATION_COLLECTIONS, canEditDecisionRules, canIntegrate, canOperateVariants, canSimulateBandit,
  canSupplyVariants, canTuneBandit, decisionRuleInScope, getPersonalizationSeed, heldBrandIds, liftUnit,
  personEligibility, personalizationTiles, roleNote, samplePeople,
  type BanditTest, type DecisionRule, type SampleContext, type Variant, type VariantContext,
} from "@/data/enterprise/personalization";
import { scopeText } from "@/data/enterprise/programs";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

export function usePersonalizationEnv() {
  const seed = getPersonalizationSeed();
  const customer = getCustomerDataSeed();
  const { accounts } = getAccountsSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope = useMemo<AutomationScope>(
    () => ({ brandId, businessUnitId, regionId }),
    [brandId, businessUnitId, regionId],
  );

  const rules = useHeldCollection<DecisionRule>(PERSONALIZATION_COLLECTIONS.rules, seed.rules);
  const variants = useHeldCollection<Variant>(PERSONALIZATION_COLLECTIONS.variants, seed.variants);
  const tests = useHeldCollection<BanditTest>(PERSONALIZATION_COLLECTIONS.tests, seed.tests);
  const entries = useHeldCollection<ContentEntry>(CREATIVE_COLLECTIONS.entries, getChannelCreativeSeed().entries);
  const guardrails = useHeldCollection<RuleRecord>(BRAND_COLLECTIONS.rules, getBrandMarketSeed().rules);
  const personaProfiles = useHeldCollection<PersonaProfile>(BRAND_COLLECTIONS.personas, getBrandMarketSeed().personas);
  const individuals = useHeldCollection<Individual>(DATA_COLLECTIONS.individuals, customer.individuals);
  const relationships = useHeldCollection<BrandRelationship>(DATA_COLLECTIONS.relationships, customer.relationships);
  const consent = useHeldCollection<ConsentRecord>(DATA_COLLECTIONS.consent, customer.consent);
  const notices = useHeldCollection<ConsentNotice>(DATA_COLLECTIONS.notices, customer.notices);
  const merges = useHeldCollection<MergeRecord>(CUSTOMER_COLLECTIONS.merges, getCustomersSeed().merges);

  const me = signedInPersonIn(db.stakeholders, role, userId);
  const actorId = me?.id ?? db.stakeholders[0].id;
  const actorBrandIds = useMemo(() => me?.brandIds ?? [], [me]);

  const units = useMemo(() => brandBusinessUnits(db.campaigns, accounts), [db.campaigns, accounts]);
  /* SC-04. Only held brands are ever on offer, and the switcher narrows them further. */
  const brandIds = useMemo(
    () => heldBrandIds(db.brands, actorBrandIds).filter((id) => brandInScope(id, scope, units)),
    [db.brands, actorBrandIds, scope, units],
  );

  const ctx = useMemo<VariantContext>(
    () => ({
      rules: rules.records,
      variants: variants.records,
      tests: tests.records,
      entries: entries.records,
      guardrails: guardrails.records,
      offers: edb.offers,
    }),
    [rules.records, variants.records, tests.records, entries.records, guardrails.records, edb.offers],
  );

  /* Read through the identity graph, so a withdrawal on a merged profile still counts. */
  const sample = useMemo<SampleContext>(
    () => ({
      individuals: individuals.records,
      relationships: relationships.records,
      consent: graphConsent(consent.records, merges.records),
      notices: notices.records,
      accounts,
      db,
    }),
    [individuals.records, relationships.records, consent.records, merges.records, notices.records, accounts, db],
  );

  const scopedRules = useMemo(
    () => rules.records.filter((r) => brandIds.includes(r.brandId) && decisionRuleInScope(r, scope, units)),
    [rules.records, brandIds, scope, units],
  );
  const scopedVariants = useMemo(() => {
    const ids = new Set(scopedRules.map((r) => r.id));
    return variants.records.filter((v) => ids.has(v.ruleId));
  }, [variants.records, scopedRules]);
  const scopedTests = useMemo(() => {
    const ids = new Set(scopedRules.map((r) => r.id));
    return tests.records.filter((t) => ids.has(t.ruleId));
  }, [tests.records, scopedRules]);

  const modelOf = (id: string) => businessModelOf(id, edb);

  const tiles = useMemo(() => {
    const people = brandIds.flatMap((id) => samplePeople(id, sample, regionId).map((p) => ({ p, id })));
    return personalizationTiles({
      rules: scopedRules,
      variants: scopedVariants,
      tests: scopedTests,
      ctx,
      people: people.length,
      eligible: people.filter(({ p, id }) => personEligibility(p, id, sample).eligible).length,
      units: [...new Set(brandIds.map((id) => liftUnit(businessModelOf(id, edb))))],
    });
  }, [brandIds, sample, regionId, scopedRules, scopedVariants, scopedTests, ctx, edb]);

  return {
    seed, edb, db, role, scope, me, actorId, actorBrandIds, regionId,
    rules, variants, tests, entries, guardrails, personaProfiles, ctx, sample,
    brandIds, scopedRules, scopedVariants, scopedTests, tiles, modelOf,
    scopeLabel: scopeText(scope, db),
    roleText: roleNote(role),
    showPii: canSeePii(role),
    canEditRules: (id: string) => canEditDecisionRules(role, id, actorBrandIds),
    canSupply: (id: string) => canSupplyVariants(role, id, actorBrandIds),
    canOperate: (id: string) => canOperateVariants(role, id, actorBrandIds),
    canTune: canTuneBandit(role),
    canSimulate: canSimulateBandit(role),
    canIntegrate: canIntegrate(role),
    brandName: (id: string) => brandLabel(db.brands, id),
    regionName: (id: string) => db.regions.find((r) => r.id === id)?.name ?? "All regions",
    personaName: (id: string) => db.customerPersonas.find((p) => p.id === id)?.name ?? "All personas",
    ruleName: (id: string) => rules.records.find((r) => r.id === id)?.name ?? id,
    variantName: (id: string) => variants.records.find((v) => v.id === id)?.name ?? id,
    entryOf: (id: string) => entries.records.find((e) => e.id === id),
  };
}

export type PersonalizationEnv = ReturnType<typeof usePersonalizationEnv>;
