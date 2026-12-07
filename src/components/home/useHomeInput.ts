/**
 * XC-008. Gathers the rows a role home reads, each held to the reader's scope the way its
 * own page holds it. The cheap collections are read here; the module environments that
 * cost more (guardrails, AdTech, finance, brand health, the budget book) are read by
 * RoleHome only for a role whose drivers need them (see `partsFor`).
 */

import { useMemo } from "react";

import { useOpenApprovals } from "@/components/approvals/useOpenApprovals";
import { useHeldCollection, useLiveDB, useStoreScope } from "@/data/useLiveDB";
import { accountsForViewer, plansWithAccountOwner } from "@/data/enterprise/access";
import { getAccessSeed, HR_ROLE, type AccessRequest } from "@/data/enterprise/accessReview";
import { ACCESS_COLLECTIONS } from "@/data/enterprise/access";
import {
  getAccountsSeed,
  isPlanReviewDue,
  nextReviewOn,
  overdueMilestones,
  promoCompliant,
  type Account,
  type AccountPlan,
  type PlayTask,
} from "@/data/enterprise/accounts";
import { AI_CONTEXT_COLLECTIONS, getAiContextSeed, isUnreadFlag, type FlaggedAnswer, type OutputReview } from "@/data/enterprise/aiContext";
import { BRAND_COLLECTIONS, getBrandMarketSeed, type BrandCard, type Claim } from "@/data/enterprise/brandMarket";
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, missingAssetMetadata, type ContentEntry, type ManagedAsset } from "@/data/enterprise/channelCreative";
import { CONNECTOR_COLLECTIONS, getConnectorsSeed, type RetailSource } from "@/data/enterprise/connectors";
import { BRIEF_COLLECTIONS, getCreativeSeed, type CreativeBrief } from "@/data/enterprise/creative";
import { CASE_SEED, type CareCase } from "@/data/enterprise/customerCare";
import { DATA_COLLECTIONS, getCustomerDataSeed, isValidConsent, type ConsentRecord } from "@/data/enterprise/customerData";
import { CUSTOMER_COLLECTIONS, getCustomersSeed, type SyncRun } from "@/data/enterprise/customers";
import { DAM_COLLECTIONS, assetStage, getDamSeed, type AssetReview } from "@/data/enterprise/dam";
import { EXECUTION_COLLECTIONS, campaignHealthOf, getExecutionSeed, isClosedStatus, recordOf, type ExecutionRecord, type ExecutionTask } from "@/data/enterprise/execution";
import { CFO_APPROVER_ROLE, FINANCE_COLLECTIONS, getFinanceSeed, type BudgetLine, type BudgetMove, type TotalChange } from "@/data/enterprise/finance";
import { getListeningSeed, type Escalation } from "@/data/enterprise/listening";
import { LOCALIZATION_COLLECTIONS, getLocalizationSeed, type TranslationTask } from "@/data/enterprise/localization";
import { PR_COLLECTIONS, type MediaInteraction } from "@/data/enterprise/prRecords";
import { PRIVACY_COLLECTIONS, getPrivacySeed, type PreferenceChange } from "@/data/enterprise/privacy";
import { ESCALATION_QUEUE, SOCIAL_COLLECTIONS, getSocialSeed, inboxState, inboxTimer, type InboxItem, type SocialPost } from "@/data/enterprise/social";
import { STORE_CHECKLIST_COLLECTION, checklistsFor, storeChecklistSeed, type StoreChecklist } from "@/data/enterprise/storeChecklist";
import { claimStatusOf } from "@/data/enterprise/guardrails";
import {
  atRiskCampaigns,
  campaignsInScope,
  kpiAttainment,
  TODAY,
  upcomingActivities,
  type Scope,
} from "@/data/selectors";
import { kpiStatusCounts, kpiStatusRows } from "@/data/selectors/kpiStatus";
import { ownedWork } from "@/data/selectors/ownedWork";
import type { HomeInput } from "@/data/selectors/homeDrivers";
import { TRADE_EVENT_TYPES } from "@/data/types";
import { runOfShow } from "@/lib/eventWindow";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";

/** Campaign statuses before launch: an open approval on one of these holds the launch. */
const PRE_LAUNCH = new Set(["Draft", "Planned", "In Approval", "Approved"]);

/** The part of the input the module environments fill, when RoleHome reads them. */
export type HomeExtras = Partial<
  Pick<
    HomeInput,
    | "brandHealth"
    | "trackerMovesOutside"
    | "claims"
    | "claimRequests"
    | "assetsWithClaimConflicts"
    | "monitor"
    | "ruleOf"
    | "conversions"
    | "invoicesAboveTolerance"
    | "spend"
  >
>;

export function useHomeInput(): HomeInput {
  const { role, userId } = useRole();
  const db = useLiveDB();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope = useMemo<Scope>(() => ({ brandId, businessUnitId, regionId }), [brandId, businessUnitId, regionId]);
  /* The signed-in person comes first among their role (accessView.ts `stakeholdersFor`). */
  const me = useMemo(() => db.stakeholders.find((s) => s.role === role), [db, role]);
  const meId = me?.id ?? "";

  const { counts } = useOpenApprovals(meId);

  /* Work the person owns (DASH-001), read as the Command center reads it. */
  const execTasks = useHeldCollection<ExecutionTask>(EXECUTION_COLLECTIONS.tasks, getExecutionSeed().tasks).records;
  const execRecords = useHeldCollection<ExecutionRecord>(EXECUTION_COLLECTIONS.records, getExecutionSeed().records).records;
  const briefs = useHeldCollection<CreativeBrief>(BRIEF_COLLECTIONS.briefs, getCreativeSeed().briefs).records;
  const accountsSeed = getAccountsSeed();
  const accountRows = useHeldCollection<Account>("accounts.records", accountsSeed.accounts).records;
  const planRows = useHeldCollection<AccountPlan>("accounts.plans", accountsSeed.plans).records;
  const playTasks = useHeldCollection<PlayTask>("accounts.tasks", accountsSeed.tasks).records;

  const localizationTasks = useHeldCollection<TranslationTask>(LOCALIZATION_COLLECTIONS.tasks, getLocalizationSeed().tasks).records;
  const market = getBrandMarketSeed();
  const claimRows = useHeldCollection<Claim>(BRAND_COLLECTIONS.claims, market.claims).records;
  const cards = useHeldCollection<BrandCard>(BRAND_COLLECTIONS.brandCards, market.brandCards).records;
  const retailSources = useHeldCollection<RetailSource>(CONNECTOR_COLLECTIONS.retailSources, getConnectorsSeed().retailSources).records;
  const syncRuns = useHeldCollection<SyncRun>(CUSTOMER_COLLECTIONS.syncRuns, getCustomersSeed().syncRuns).records;
  const checklistRows = useHeldCollection<StoreChecklist>(STORE_CHECKLIST_COLLECTION, storeChecklistSeed()).records;
  const cases = useHeldCollection<CareCase>(CUSTOMER_COLLECTIONS.cases, CASE_SEED).records;
  const preferenceChanges = useHeldCollection<PreferenceChange>(PRIVACY_COLLECTIONS.preferenceChanges, getPrivacySeed().preferenceChanges).records;
  const consent = useHeldCollection<ConsentRecord>(DATA_COLLECTIONS.consent, getCustomerDataSeed().consent).records;
  const creative = getChannelCreativeSeed();
  const assetRows = useHeldCollection<ManagedAsset>(CREATIVE_COLLECTIONS.assets, creative.assets).records;
  const entries = useHeldCollection<ContentEntry>(CREATIVE_COLLECTIONS.entries, creative.entries).records;
  const reviews = useHeldCollection<AssetReview>(DAM_COLLECTIONS.reviews, getDamSeed().reviews).records;
  const social = getSocialSeed();
  const posts = useHeldCollection<SocialPost>(SOCIAL_COLLECTIONS.posts, social.posts).records;
  const inboxRows = useHeldCollection<InboxItem>(SOCIAL_COLLECTIONS.inbox, social.inbox).records;
  const listening = getListeningSeed();
  const escalations = useHeldCollection<Escalation>(ESCALATION_QUEUE.escalations, listening.escalations).records;
  const mediaInteractions = useHeldCollection<MediaInteraction>(PR_COLLECTIONS.interactions, []).records;
  const ai = getAiContextSeed();
  const outputs = useHeldCollection<OutputReview>(AI_CONTEXT_COLLECTIONS.reviews, ai.reviews).records;
  const flags = useHeldCollection<FlaggedAnswer>(AI_CONTEXT_COLLECTIONS.flags, ai.flags).records;
  const finance = getFinanceSeed();
  const financeLines = useHeldCollection<BudgetLine>(FINANCE_COLLECTIONS.lines, finance.lines).records;
  const moves = useHeldCollection<BudgetMove>(FINANCE_COLLECTIONS.moves, finance.moves).records;
  const totalChanges = useHeldCollection<TotalChange>(FINANCE_COLLECTIONS.totalChanges, finance.totalChanges).records;
  const accessRequests = useHeldCollection<AccessRequest>(ACCESS_COLLECTIONS.requests, getAccessSeed().requests).records;
  const { storeIds, storeNames } = useStoreScope();

  return useMemo((): HomeInput => {
    const inScope = campaignsInScope(db, scope);
    const rated = new Set(atRiskCampaigns(db, scope).map(({ campaign }) => campaign.id));
    /* DASH-002: a campaign past a milestone counts as at risk, as on the Command center card. */
    for (const campaign of inScope) {
      if (isClosedStatus(campaign.status)) continue;
      if (campaignHealthOf(campaign, recordOf(campaign.id, execRecords), [], TODAY).status === "Late") rated.add(campaign.id);
    }

    const campaignOfSubject = (entity: string, id: string): string | undefined => {
      if (entity === "Campaign") return id;
      if (entity === "Content") return db.contents.find((c) => c.id === id)?.campaignId;
      if (entity === "Brief") return briefs.find((b) => b.id === id)?.campaignId;
      if (entity === "Communication") {
        const activityId = db.communications.find((c) => c.id === id)?.campaignActivityId;
        return db.campaignActivities.find((a) => a.id === activityId)?.campaignId;
      }
      return undefined;
    };
    const blocking = counts.openOnYourBrands.filter((a) => {
      const campaignId = campaignOfSubject(a.subjectEntity, a.subjectId);
      const status = inScope.find((c) => c.id === campaignId)?.status;
      return status !== undefined && PRE_LAUNCH.has(status);
    });

    const visibleAccounts = accountsForViewer(accountRows, role, userId);
    const myAccountIds = new Set(visibleAccounts.map((a) => a.id));
    const myPlans = plansWithAccountOwner(planRows, accountsSeed.accounts).filter((p) => p.ownerStakeholderId === meId);

    const owned = ownedWork(meId, {
      briefs,
      openApprovals: counts.openOnYourBrands,
      tasks: execTasks,
      plans: plansWithAccountOwner(planRows, accountsSeed.accounts),
      accounts: accountsSeed.accounts,
    }, TODAY);

    /* The latest run per audience and destination: a failure a later run fixed is not failing. */
    const latestRuns = new Map<string, SyncRun>();
    for (const run of syncRuns) {
      const key = `${run.audienceId}:${run.destinationId}`;
      const held = latestRuns.get(key);
      if (!held || run.at > held.at) latestRuns.set(key, run);
    }

    const upcomingEvents = db.events.filter((e) => e.endDate >= TODAY && TRADE_EVENT_TYPES.includes(e.eventType));
    const tradeKpi = db.kpis.find((k) => k.metricKey.startsWith("trade_intensity"));
    const tradeReading = tradeKpi ? kpiAttainment(db, tradeKpi.id, tradeKpi.attachedTo?.campaignId) : null;

    return {
      today: TODAY,
      me: { id: meId, name: me?.name ?? "", role },
      db,
      approvals: counts,
      approvalsBlockingLaunch: blocking,
      owned,
      campaignsAtRisk: rated.size,
      activitiesDue14: upcomingActivities(db, scope, 14),
      kpiCounts: kpiStatusCounts(kpiStatusRows(db, inScope)),
      brandHealth: null,
      claims: claimRows,
      claimStatus: (claim) => claimStatusOf(claim),
      claimRequests: [],
      assetsWithClaimConflicts: 0,
      brandsWithoutCard: db.brands.filter((b) => !cards.some((c) => c.brandId === b.id && c.status === "Approved" && c.targetSegmentId && c.ownerStakeholderId)).length,
      trackerMovesOutside: 0,
      localizationTasks,
      contents: db.contents,
      communications: db.communications,
      plans: myPlans,
      isPlanReviewDue: (plan) => isPlanReviewDue(plan, TODAY),
      overdueMilestoneCount: (plan) => overdueMilestones(plan, TODAY).length,
      nextReviewOn: (plan) => nextReviewOn(plan),
      playTasks,
      myAccountIds,
      trade: accountsSeed.trade.filter((t) => myAccountIds.has(t.accountId)),
      promoCompliant,
      retailSources,
      listeningTopics: listening.topics,
      listeningPosts: listening.posts,
      audienceSyncsFailed: [...latestRuns.values()].filter((r) => r.status === "Failed").length,
      storeNames: storeIds === null ? null : storeNames,
      checklists: checklistsFor(me, checklistRows),
      cases,
      preferenceChanges,
      consentedIndividuals: new Set(consent.filter(isValidConsent).map((r) => r.individualId)).size,
      upcomingTradeEvents: upcomingEvents.length,
      runOfShowOpen: upcomingEvents.reduce((sum, e) => sum + runOfShow(db, e).filter((a) => a.status !== "Completed").length, 0),
      assets: assetRows.map((asset) => ({ asset, stage: assetStage(asset, reviews, TODAY), missing: missingAssetMetadata(asset) })),
      entries,
      monitor: [],
      ruleOf: () => null,
      conversions: 0,
      posts,
      inbox: inboxRows.map((item) => {
        const timer = inboxTimer(item);
        return { item, open: inboxState(item) === "Open", state: timer.state, remainingMinutes: timer.remainingMinutes };
      }),
      escalations,
      mediaInteractions,
      outputs,
      flags,
      isUnreadFlag,
      financeLines,
      invoicesAboveTolerance: 0,
      moves,
      totalChanges,
      accessRequests,
      spend: null,
      cfoRole: CFO_APPROVER_ROLE,
      hrRole: HR_ROLE,
      tradeSpendRate: tradeReading ? { value: tradeReading.actual, unit: tradeKpi?.unit ?? "" } : null,
    };
  }, [
    db, scope, role, userId, me, meId, counts, execTasks, execRecords, briefs, accountRows, planRows, playTasks, accountsSeed,
    localizationTasks, claimRows, cards, retailSources, syncRuns, checklistRows, cases, preferenceChanges, consent, assetRows,
    entries, reviews, posts, inboxRows, listening, escalations, mediaInteractions, outputs, flags, financeLines, moves,
    totalChanges, accessRequests, storeIds, storeNames,
  ]);
}
