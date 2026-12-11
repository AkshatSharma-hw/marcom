/**
 * The module's shared reads, rights and writes, built once and handed to each tab.
 * Every rule is in `src/data/enterprise/commerce.ts`; each write here checks it again,
 * so a blocked action stays blocked however it is reached.
 *
 * The storefront is X7's connector, so it reads and writes X7's own collections with
 * X7's own rules. A retry at /integrations shows here, and one here shows there.
 */

import { useMemo } from "react";
import { toast } from "sonner";

import { businessModelOf, getEnterpriseDB } from "@/data/enterprise";
import { getAccountsSeed } from "@/data/enterprise/accounts";
import {
  COMMERCE_COLLECTIONS, adPlatforms, buyerRows, canConfigureCatalogue, canMapEvents, canMaintainFeeds, canReconcile,
  catalogueBlockers, commerceBrandIds, eventCoverage, excludedItems, failedFeeds, feedLines, feedRetryBlockers,
  feedStatusRows, flaggedRows, getCommerceSeed, inCommerceScope, mapEvent, mappableEntries, mappedEvents, mappingBlockers,
  confirmReviewBlockers, platformFeeds, reconciliationRows, retryFeed, reviewBlockers, reviewFrom, ruleFromDraft, salesInFilter, salesViewOf,
  sortReconRows, storefrontFor, unmappedEvents, validateMapping, validatePrice, validateReview, validateRuleDraft,
  type CatalogueItem, type CatalogueRule, type CheckoutEvent, type CommerceFeed, type CommerceScope, type DraftErrors,
  type FeedStatusRow, type ReconRow, type ReconciliationReview, type ReviewDraft, type RuleDraft, type SalesFact,
} from "@/data/enterprise/commerce";
import { DATA_COLLECTIONS, canSeePii, getCustomerDataSeed, type Connector, type Individual } from "@/data/enterprise/customerData";
import { CUSTOMER_COLLECTIONS, getCustomersSeed, type MergeRecord } from "@/data/enterprise/customers";
import {
  INTEGRATION_COLLECTIONS, getIntegrationsSeed, retryBlockers, runRetry, runsOf, stakeholderForRole,
  type ConnectorMapping, type ConnectorRun, type TargetTable,
} from "@/data/enterprise/integrations";
import { scopeText } from "@/data/enterprise/programs";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import { canReachPath, useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { routablePeople } from "@/data/enterprise/access";
import { feedNotifyBlock, feedOwnerNotice, feedRecoveredNotices, hasAskedOwner } from "@/data/enterprise/retailHandoffs";
import {
  PRICE_CHANGE_COLLECTION, canDecidePriceChange, changeSummary, decidePriceChange, historyOf, priceAskNotices, priceBand,
  priceDecidedNotices, priceDecisionRefusal, priceVerdict, reasonProblem as priceReasonProblem, routedRoleFor, waitingChangeOn,
  type PriceChange,
} from "@/data/enterprise/priceChange";
import { getSeedDB } from "@/data/seed";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import type { Notification } from "@/data/types";
import { useCollection } from "@/store/DataStore";

const hasErrors = (errors: DraftErrors): boolean => Object.values(errors).some(Boolean);
const NO_PRICE_CHANGES: PriceChange[] = [];

export function useCommerceEnv() {
  const seed = getCommerceSeed();
  const x7 = getIntegrationsSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const { accounts } = getAccountsSeed();
  const db = useLiveDB();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope = useMemo<CommerceScope>(() => ({ brandId, businessUnitId, regionId }), [brandId, businessUnitId, regionId]);

  const feeds = useHeldCollection<CommerceFeed>(COMMERCE_COLLECTIONS.feeds, seed.feeds);
  const catalogue = useHeldCollection<CatalogueItem>(COMMERCE_COLLECTIONS.catalogue, seed.catalogue);
  const rules = useHeldCollection<CatalogueRule>(COMMERCE_COLLECTIONS.rules, seed.rules);
  const facts = useHeldCollection<SalesFact>(COMMERCE_COLLECTIONS.salesFacts, seed.salesFacts);
  const reviews = useHeldCollection<ReconciliationReview>(COMMERCE_COLLECTIONS.reviews, seed.reviews);
  const events = useHeldCollection<CheckoutEvent>(COMMERCE_COLLECTIONS.events, seed.checkoutEvents);

  const connectors = useHeldCollection<Connector>(DATA_COLLECTIONS.connectors, getCustomerDataSeed().connectors);
  const runs = useHeldCollection<ConnectorRun>(INTEGRATION_COLLECTIONS.runs, x7.runs);
  const mappings = useHeldCollection<ConnectorMapping>(INTEGRATION_COLLECTIONS.mappings, x7.mappings);
  const targets = useHeldCollection<TargetTable>(INTEGRATION_COLLECTIONS.targets, x7.targets);
  const individuals = useHeldCollection<Individual>(DATA_COLLECTIONS.individuals, getCustomerDataSeed().individuals);
  const merges = useHeldCollection<MergeRecord>(CUSTOMER_COLLECTIONS.merges, getCustomersSeed().merges);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const priceChanges = useCollection<PriceChange>(PRICE_CHANGE_COLLECTION, NO_PRICE_CHANGES);

  /* The signed-in person where they hold the role, so a decision names who took it. */
  const actorId = db.stakeholders.some((s) => s.id === userId && s.role === role) ? userId : stakeholderForRole(role, db.stakeholders);
  const heldBrandIds = db.stakeholders.find((s) => s.id === actorId)?.brandIds ?? [];
  const brandIds = commerceBrandIds(heldBrandIds, scope, db.campaigns);
  const view = salesViewOf(brandIds, edb);
  const plan = seed.trackingPlan;

  const storefront = storefrontFor(connectors.records, brandIds, edb);
  const storefrontRuns = storefront ? runsOf(storefront.id, runs.records) : [];
  const feedRows = feedStatusRows(feeds.records.filter((f) => inCommerceScope(f, brandIds, regionId)), storefront, storefrontRuns);

  const scopedFacts = salesInFilter(facts.records, { brandIds, regionId });
  const reconRows = sortReconRows(reconciliationRows(scopedFacts, reviews.records));

  const inBrands = <T extends { brandId: string }>(rows: readonly T[]): T[] => rows.filter((r) => brandIds.includes(r.brandId));
  /* XC-003: an offer sold in one market follows the region filter too; grants are applied by the held collection. */
  const scopedItems = inBrands(catalogue.records).filter((item) => inCommerceScope(item, brandIds, regionId));
  const scopedRules = inBrands(rules.records);
  /* Report R05: the band's middle, from the item or, on a row saved before bands, its seed. */
  const referenceOf = (item: CatalogueItem): number | null => {
    const seeded = seed.catalogue.find((i) => i.id === item.id);
    return item.referencePrice ?? seeded?.referencePrice ?? seeded?.price ?? null;
  };
  const scopedItemIds = new Set(scopedItems.map((i) => i.id));
  const scopedPriceChanges = historyOf(priceChanges.records, "Marketplace catalogue").filter((c) => scopedItemIds.has(c.recordId));
  const lines = feedLines(scopedItems, scopedRules, edb.products);
  const excluded = excludedItems(scopedItems, lines, edb.products);
  const platforms = adPlatforms(connectors.records);

  const scopedEvents = inBrands(events.records);
  const scopedPurchases = seed.purchases.filter((p) => inCommerceScope(p, brandIds, regionId));
  const scopedOrders = seed.partnerOrders.filter(
    (o) => inCommerceScope(o, brandIds, regionId) && (!businessUnitId || o.businessUnitId === businessUnitId),
  );

  const personName = (id: string): string => db.stakeholders.find((s) => s.id === id)?.name ?? id;
  const brandName = (id: string): string => brandLabel(db.brands, id);
  const regionName = (id: string): string => db.regions.find((r) => r.id === id)?.name ?? id;
  const productName = (id: string): string => edb.products.find((p) => p.id === id)?.name ?? id;
  const platformName = (id: string): string => platforms.find((p) => p.id === id)?.system ?? id;
  const accountName = (id: string): string => accounts.find((a) => a.id === id)?.name ?? id;
  const individualOf = (id: string): Individual | undefined => individuals.records.find((p) => p.id === id);
  const modelOf = (id: string) => businessModelOf(id, edb);

  const blockersFor = (row: FeedStatusRow): string[] => {
    /* CMRC-002: the refusal names the owner, so both Retry buttons say who can run it. */
    if (storefront && row.id === storefront.id) {
      return retryBlockers(role, actorId, storefront, storefrontRuns, storefront.ownerStakeholderId ? personName(storefront.ownerStakeholderId) : "");
    }
    const feed = feeds.records.find((f) => f.id === row.id);
    return feed ? feedRetryBlockers(role, feed) : ["This feed is not in the register."];
  };

  const refuse = (message: string): false => {
    toast.error(message);
    return false;
  };

  const write = {
    /** FR-7.5.01. The storefront goes through X7 so its run log stays whole. */
    retry(row: FeedStatusRow) {
      const [blocker] = blockersFor(row);
      if (blocker) return refuse(blocker);
      if (storefront && row.id === storefront.id) {
        const mapping = mappings.records.find((m) => m.connectorId === storefront.id) as ConnectorMapping;
        const table = targets.records.find((t) => t.connectorId === storefront.id) as TargetTable;
        const result = runRetry({ connector: storefront, runs: runs.records, mapping, table, actorId });
        runs.createIn(result.run);
        targets.updateIn(table.id, { rows: result.rows });
        connectors.updateIn(storefront.id, result.connectorPatch);
        /* CMRC-001, WF-007 step 7: whoever waited on the feed hears it is back. */
        for (const n of feedRecoveredNotices(storefront, notifications.records, DEMO_NOW_ISO)) notifications.createIn(n);
        toast.success(`${storefront.name} is healthy (simulated). ${result.run.rowsWritten} rows written.`);
        return true;
      }
      const feed = feeds.records.find((f) => f.id === row.id) as CommerceFeed;
      const { feedPatch, factPatches } = retryFeed(feed, facts.records, actorId);
      feeds.updateIn(feed.id, feedPatch);
      for (const { id, patch } of factPatches) facts.updateIn(id, patch);
      toast.success(`${feed.source} is healthy (simulated). ${feedPatch.lastRunRows} rows recovered.`);
      return true;
    },

    /**
     * FR-7.5.02, report R05. A price inside the SKU's band and step applies at once; one
     * outside waits for the VP of Brand; a value that is no price for the SKU is refused.
     * Either way the change is a record, which is the history and the audit trail.
     */
    setPrice(item: CatalogueItem, text: string, reason = ""): DraftErrors {
      const [blocker] = catalogueBlockers(role, heldBrandIds, item.brandId);
      if (blocker) return { price: blocker };
      const waiting = waitingChangeOn(priceChanges.records, "Marketplace catalogue", item.id);
      if (waiting) return { price: `${waiting.id} already waits on the ${waiting.routedRole} for this SKU. Nothing changes until it is decided.` };
      const errors = validatePrice(text);
      if (hasErrors(errors)) return errors;
      const verdict = priceVerdict({ text, current: item.price, reference: referenceOf(item), currency: item.currency });
      if (verdict.ok === false) return { price: verdict.error };
      if (verdict.value === item.price) return { price: "That is the price already set." };
      const base = {
        where: "Marketplace catalogue" as const, recordId: item.id, sku: item.sku, brandId: item.brandId, field: "price" as const,
        from: item.price, to: verdict.value, currency: item.currency, reason: reason.trim(), raisedBy: actorId, raisedAt: DEMO_NOW_ISO,
      };
      if (verdict.waitsBecause) {
        const reasonError = priceReasonProblem(reason);
        if (reasonError) return { reason: `${verdict.waitsBecause} ${reasonError}` };
        const routedRole = routedRoleFor(role);
        const row: Omit<PriceChange, "id"> = { ...base, status: "Waiting", routedRole, waitsBecause: verdict.waitsBecause };
        const id = priceChanges.createIn(row, "PCH-");
        for (const n of priceAskNotices({ ...row, id }, everyone, DEMO_NOW_ISO)) notifications.createIn(n);
        toast.success(`${id} waits on the ${routedRole}: ${verdict.waitsBecause} ${item.name} keeps its price until then.`);
        return {};
      }
      catalogue.updateIn(item.id, { price: verdict.value });
      priceChanges.createIn({ ...base, status: "Applied" }, "PCH-");
      toast.success(`Price saved on ${item.name}.`);
      return {};
    },

    /** Report R05. The VP of Brand (or the CMO, for the VP's own) decides a waiting price. */
    decidePrice(change: PriceChange, decision: "Approved" | "Rejected", note: string): boolean {
      const outcome = decidePriceChange(change, decision, { id: actorId, role }, note, DEMO_NOW_ISO);
      if (outcome.ok === false) return refuse(outcome.error);
      const item = catalogue.records.find((i) => i.id === change.recordId);
      if (decision === "Approved" && item && typeof change.to === "number") catalogue.updateIn(item.id, { price: change.to });
      priceChanges.updateIn(change.id, outcome.patch);
      for (const n of priceDecidedNotices({ ...change, ...outcome.patch }, personName(actorId), DEMO_NOW_ISO)) notifications.createIn(n);
      toast.success(`${change.id} ${decision.toLowerCase()}: ${changeSummary(change)}.`);
      return true;
    },
    addRule(draft: RuleDraft): DraftErrors {
      const product = edb.products.find((p) => p.id === draft.productId);
      const [blocker] = product ? catalogueBlockers(role, heldBrandIds, product.brandId) : [];
      if (blocker) return { productId: blocker };
      const errors = validateRuleDraft(draft, rules.records);
      if (hasErrors(errors) || !product) return errors;
      rules.createIn(ruleFromDraft(draft, product.brandId), "CRL-");
      toast.success(`${product.name} now goes to ${platformName(draft.platformId)}.`);
      return {};
    },
    setRuleActive(rule: CatalogueRule, active: boolean) {
      const [blocker] = catalogueBlockers(role, heldBrandIds, rule.brandId);
      if (blocker) return refuse(blocker);
      rules.updateIn(rule.id, { active });
      toast.success(`${productName(rule.productId)} ${active ? "now goes to" : "no longer goes to"} ${platformName(rule.platformId)}.`);
      return true;
    },

    /** FR-7.5.03 */
    recordReview(row: ReconRow, draft: ReviewDraft): DraftErrors {
      const [blocker] = reviewBlockers(role, heldBrandIds, row);
      if (blocker) return { outcome: blocker };
      const errors = validateReview(draft);
      if (hasErrors(errors)) return errors;
      reviews.createIn(reviewFrom(row, draft, actorId), "CRR-");
      toast.success(`Review recorded for ${row.source}.`);
      return {};
    },

    /** Report R27: a second person confirms closing a gap above tolerance. */
    confirmReview(row: ReconRow): string | null {
      const [blocker] = confirmReviewBlockers(role, actorId, row);
      if (blocker) return blocker;
      if (!row.review) return "There is no review to confirm.";
      reviews.updateIn(row.review.id, { confirmedByStakeholderId: actorId, confirmedAt: DEMO_NOW_ISO });
      toast.success(`Review of ${row.source} confirmed: the gap is closed.`);
      return null;
    },

    /** FR-7.5.04 */
    mapEvent(event: CheckoutEvent, name: string): DraftErrors {
      const [blocker] = mappingBlockers(role, heldBrandIds, event);
      if (blocker) return { mappedTo: blocker };
      const errors = validateMapping(name, plan, modelOf(event.brandId));
      if (hasErrors(errors)) return errors;
      events.updateIn(event.id, mapEvent(name, actorId));
      toast.success(`${event.sourceName} now maps to ${name}.`);
      return {};
    },
  };

  /* CMRC-001, WF-007 step 7. A role that cannot open Integrations tells the storefront feed's owner. */
  const everyone = routablePeople();
  const ownerOf = (row: FeedStatusRow): string | null =>
    storefront && row.id === storefront.id ? everyone.find((p) => p.id === storefront.ownerStakeholderId)?.name ?? null : null;
  const notifyOwnerBlock = (row: FeedStatusRow): string | null => {
    if (!storefront || row.id !== storefront.id) return "Only the storefront feed has a connector owner to notify.";
    if (hasAskedOwner(storefront.id, actorId, notifications.records)) return "Owner notified. You will hear when it syncs again.";
    return feedNotifyBlock(storefront, actorId);
  };
  const notifyOwner = (row: FeedStatusRow): boolean => {
    const blocked = notifyOwnerBlock(row);
    const raiser = everyone.find((p) => p.id === actorId);
    if (blocked || !storefront || !raiser) return refuse(blocked ?? "Sign in as a person to notify the owner.");
    notifications.createIn(feedOwnerNotice(storefront, raiser, notifications.records, DEMO_NOW_ISO));
    toast.success("Owner notified");
    return true;
  };

  return {
    db, edb, role, scope, actorId, heldBrandIds, brandIds, view, plan, write,
    canOpenIntegrations: canReachPath(role, "/integrations"),
    feedOwnerOf: ownerOf,
    notifyOwnerBlockFor: notifyOwnerBlock,
    notifyOwner,
    feedRows, reconRows, scopedFacts, scopedItems, scopedRules, lines, excluded, platforms,
    scopedEvents, scopedPurchases, scopedOrders,
    failed: failedFeeds(feedRows),
    flagged: flaggedRows(reconRows),
    unmapped: unmappedEvents(scopedEvents, plan),
    mapped: mappedEvents(scopedEvents, plan),
    coverage: eventCoverage(scopedEvents, plan),
    platformRows: platformFeeds(platforms, lines),
    buyers: buyerRows(scopedPurchases, merges.records),
    merges: merges.records,
    scopeLabel: scopeText(scope, db),
    showPii: canSeePii(role),
    canConfigure: canConfigureCatalogue(role),
    canMap: canMapEvents(role),
    canReview: canReconcile(role),
    canMaintain: canMaintainFeeds(role),
    entriesFor: (id: string) => mappableEntries(plan, modelOf(id)),
    retryBlockersFor: blockersFor,
    reviewBlockersFor: (row: ReconRow) => reviewBlockers(role, heldBrandIds, row),
    confirmBlockersFor: (row: ReconRow) => confirmReviewBlockers(role, actorId, row),
    mappingBlockersFor: (event: CheckoutEvent) => mappingBlockers(role, heldBrandIds, event),
    catalogueBlockersFor: (id: string) => catalogueBlockers(role, heldBrandIds, id),
    /* Report R05: the price change record, its band and who decides it. */
    priceChanges: scopedPriceChanges,
    waitingPriceFor: (itemId: string) => waitingChangeOn(priceChanges.records, "Marketplace catalogue", itemId),
    bandOf: (item: CatalogueItem) => {
      const reference = referenceOf(item);
      return reference && reference > 0 ? priceBand(reference) : null;
    },
    canDecidePrice: canDecidePriceChange(role),
    priceRefusalFor: (change: PriceChange) => priceDecisionRefusal(change, { id: actorId, role }),
    personName, brandName, regionName, productName, platformName, accountName, individualOf,
  };
}

export type CommerceEnv = ReturnType<typeof useCommerceEnv>;
