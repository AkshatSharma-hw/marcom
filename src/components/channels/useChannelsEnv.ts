/** The module's shared reads, rights and writes, built once and handed to each tab. */

import { useMemo } from "react";

import { businessModelOf, getEnterpriseDB } from "@/data/enterprise";
import { routablePeople } from "@/data/enterprise/access";
import { MASK } from "@/data/enterprise/accessMasking";
import { fmtMoney } from "@/data/enterprise/accounts";
import { BRAND_COLLECTIONS, getBrandMarketSeed, type TargetSegment } from "@/data/enterprise/brandMarket";
import {
  CREATIVE_COLLECTIONS, getChannelCreativeSeed, selectableChannels, type ChannelRegisterEntry,
} from "@/data/enterprise/channelCreative";
import {
  BLANK_SIGNOFF, CHANNEL_COLLECTIONS, FINANCE_PARTNER_ROLE, LINE_REOPENED, PLAN_EDIT_REFUSAL, approveChannelBudget, brandLines,
  brandsInScope, budgetPatches, canAddChannel, canApprove, canApproveAboveLimit, canApproveLine, canEditChannel, canEditLine,
  canReviewBudget, canSetBudget, canSetReserveLimit, channelBudgetBlock, channelBudgetRows, channelChangeNotice, channelRaisers,
  channelSaveRefusal, getChannelsSeed, lineApproval, planRows, registerRows, reserveLimitAuditDetail, reserveLimitChange, saveSplit,
  splitChangeNotice, splitFinanceNotices, visibleBrandIds,
  type ChannelBudgetRow, type ChannelLine, type ChannelScope, type ChannelSignoff, type ChannelSplit, type ReserveLimit,
  type ReserveOutcome, type SegmentBudget,
} from "@/data/enterprise/channels";
import { scopeText } from "@/data/enterprise/programs";
import { getSeedDB } from "@/data/seed";
import { DEMO_NOW_ISO, TODAY } from "@/data/selectors/campaignSelectors";
import type { Notification } from "@/data/types";
import { canSeeBudgetLine } from "@/lib/budgetAccess";
import { segmentInRegions } from "@/data/enterprise/accessView";
import { useAccessView, useLiveDB, useHeldCollection, useHeldSeed, useWholeLiveDB } from "@/data/useLiveDB";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { nextId, useAuditLogger, useCollection } from "@/store/DataStore";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";
import { canSeeTradeView, getTradePlanSeed, tradePlansInReach } from "@/data/enterprise/tradePlan";

export function useChannelsEnv(pickedBrandId: string | null) {
  const creative = getChannelCreativeSeed();
  const market = getBrandMarketSeed();
  const seed = getChannelsSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const wholeAudiences = useWholeLiveDB().audiences;
  const view = useAccessView();
  const { role, userId } = useRole();
  const log = useAuditLogger();
  const { brandId: scopeBrandId, businessUnitId, regionId } = useScope();
  const scope = useMemo<ChannelScope>(
    () => ({ brandId: scopeBrandId, businessUnitId, regionId }),
    [scopeBrandId, businessUnitId, regionId],
  );

  const channels = useHeldCollection<ChannelRegisterEntry>(CREATIVE_COLLECTIONS.channels, creative.channels);
  const segments = useHeldCollection<TargetSegment>(BRAND_COLLECTIONS.targetSegments, market.targetSegments);
  const lines = useHeldCollection<ChannelLine>(CHANNEL_COLLECTIONS.lines, seed.lines);
  const budgets = useHeldCollection<SegmentBudget>(CHANNEL_COLLECTIONS.segmentBudgets, seed.segmentBudgets);
  const splits = useHeldCollection<ChannelSplit>(CHANNEL_COLLECTIONS.splits, seed.splits);
  const limits = useHeldCollection<ReserveLimit>(CHANNEL_COLLECTIONS.limits, seed.limits);
  const signoffs = useHeldCollection<ChannelSignoff>(CHANNEL_COLLECTIONS.signoffs, seed.signoffs);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);

  const me = signedInPersonIn(db.stakeholders, role, userId);
  const actorId = me?.id ?? "";
  const actorBrandIds = me?.brandIds ?? [];

  /* SC-04. Budgets belong to a brand, so only held brands are ever on offer. */
  const heldBrandIds = visibleBrandIds(role, actorBrandIds, db.brands);
  const brandOptions = brandsInScope(heldBrandIds, scope, db.campaigns);
  const brandId = brandOptions.find((id) => id === pickedBrandId) ?? brandOptions[0] ?? "";
  const model = businessModelOf(brandId, edb);
  const currency = edb.brandProfiles.find((p) => p.brandId === brandId)?.reportingCurrency ?? "USD";

  /* XC-003: a target segment names no region; the audiences built on it do. A region role
     plans only segments that reach its regions, so an India lead sees no UK-only list. */
  const segmentsInReach = segments.records.filter((s) => segmentInRegions(s.segmentId, wholeAudiences, view));
  const rows = brandId ? planRows(segmentsInReach, brandId, model) : [];
  const plan = brandLines(lines.records, brandId, rows);
  const limit = limits.records.find((l) => l.brandId === brandId)?.amount ?? 0;
  const budgetRows = channelBudgetRows({
    lines: plan, brandId, channels: channels.records, splits: splits.records, limit, signoffs: signoffs.records,
  });

  /* SC-09 and FR-5.1.01: what this brand may pick, then what this person may place. */
  const selectable = selectableChannels(channels.records, model);
  const budgetHidden = !canSeeBudgetLine(role);
  const offered = selectable.filter((c) => canEditLine(role, c, actorId, brandId, actorBrandIds));

  const channelOf = (id: string) => channels.records.find((c) => c.id === id);

  /** Writes the moved budgets of every other line. A line's own save carries its own. */
  const rebalance = (next: ChannelLine[], skipId?: string, nextBudgets = budgets.records) => {
    const patches = budgetPatches(next, nextBudgets);
    for (const patch of patches) {
      if (patch.id !== skipId) lines.updateIn(patch.id, { budget: patch.budget });
    }
    return patches.find((p) => p.id === skipId)?.budget;
  };

  /* CHAN-002, CHAN-006: one owner rule for every plan write, checked here as well as on the page. */
  const mayEditLine = (channelId: string) => {
    const channel = channelOf(channelId);
    return channel !== undefined && canEditLine(role, channel, actorId, brandId, actorBrandIds);
  };
  const refused = (error: string): ReserveOutcome<null> => ({ ok: false, error });
  const done: ReserveOutcome<null> = { ok: true, value: null };

  /** Unchecked: approval and reopening are decisions, not edits, and carry their own rules. */
  const writeLine = (id: string, patch: Partial<ChannelLine>) => {
    const next = lines.records.map((l) => (l.id === id ? { ...l, ...patch } : l));
    const budget = rebalance(next, id);
    lines.updateIn(id, budget === undefined ? patch : { ...patch, budget });
  };

  const addLine = (line: ChannelLine): ReserveOutcome<null> => {
    if (line.brandId !== brandId || !mayEditLine(line.channelId)) return refused(PLAN_EDIT_REFUSAL);
    const budget = rebalance([...lines.records, line], line.id);
    lines.createIn({ ...line, raisedByStakeholderId: actorId, budget: budget ?? line.budget });
    return done;
  };

  const saveLine = (id: string, patch: Partial<ChannelLine>): ReserveOutcome<null> => {
    const line = lines.records.find((l) => l.id === id);
    if (!line || !mayEditLine(line.channelId) || (patch.channelId && !mayEditLine(patch.channelId))) return refused(PLAN_EDIT_REFUSAL);
    writeLine(id, patch);
    return done;
  };

  const removeLine = (id: string): ReserveOutcome<null> => {
    const line = lines.records.find((l) => l.id === id);
    if (!line || !mayEditLine(line.channelId)) return refused(PLAN_EDIT_REFUSAL);
    rebalance(lines.records.filter((l) => l.id !== id));
    lines.removeFrom(id);
    return done;
  };

  const setSegmentBudget = (segmentId: string, total: number) => {
    const existing = budgets.records.find((b) => b.brandId === brandId && b.segmentId === segmentId);
    const record = existing ? { ...existing, total } : { id: nextId(budgets.records, "SGB-"), brandId, segmentId, total };
    if (existing) budgets.updateIn(existing.id, { total });
    else budgets.createIn(record);
    rebalance(lines.records, undefined, [...budgets.records.filter((b) => b.id !== record.id), record]);
  };

  const money = (value: number) => (budgetHidden ? MASK : fmtMoney(value, currency));
  const brandName = (id: string) => brandLabel(db.brands, id);

  /** CHAN-009. Refused for anyone but the CMO; a change is written to the audit trail. */
  const setLimit = (text: string): ReserveOutcome<number> => {
    const outcome = reserveLimitChange(role, limit, text);
    if (outcome.ok === false) return outcome;
    const amount = outcome.value;
    const existing = limits.records.find((l) => l.brandId === brandId);
    if (existing) limits.updateIn(existing.id, { amount });
    else limits.createIn({ id: `RLM-${brandId}`, brandId, amount });
    log({
      action: "channels.reserve_limit_changed",
      entityType: "Budget",
      entityId: existing?.id ?? `RLM-${brandId}`,
      detail: reserveLimitAuditDetail(me?.name ?? role, brandName(brandId), limit, amount, money),
    });
    return outcome;
  };

  const sign = (channelId: string, patch: Partial<ChannelSignoff>) => {
    const existing = signoffs.records.find((s) => s.brandId === brandId && s.channelId === channelId);
    if (existing) {
      signoffs.updateIn(existing.id, patch);
      return;
    }
    signoffs.createIn({ brandId, channelId, ...BLANK_SIGNOFF, ...patch }, "CSO-");
  };

  const approver = db.stakeholders.find((s) => s.role === "CMO");
  const personName = (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? (id || "Unassigned");

  /** CHAN-002. The owners' split; a change after submission takes the signature away and tells the approver. */
  const setSplit = (row: ChannelBudgetRow, pcts: Pick<ChannelSplit, "brandPct" | "performancePct" | "testPct">): ReserveOutcome<null> => {
    const outcome = saveSplit({ row, pcts, allowed: mayEditLine(row.id), actorId });
    if (outcome.ok === false) return outcome;
    /* WF-010 step 1: finance hears of every change to a split. */
    for (const notice of splitFinanceNotices({
      from: { brandPct: row.brandPct, performancePct: row.performancePct, testPct: row.testPct }, to: pcts, actorId,
      brandId, brandName: brandName(brandId), channelId: row.id, channelName: row.channelName, people: routablePeople(),
      personName, existingIds: notifications.records.map((n) => n.id), at: DEMO_NOW_ISO,
    })) notifications.createIn(notice);
    const existing = splits.records.find((s) => s.brandId === brandId && s.channelId === row.id);
    if (existing) splits.updateIn(existing.id, pcts);
    else splits.createIn({ brandId, channelId: row.id, ...pcts }, "CSP-");
    const { signoff } = outcome.value;
    if (signoff?.splitChange) {
      sign(row.id, signoff);
      const notice = splitChangeNotice({
        change: signoff.splitChange,
        approverId: approver?.id,
        channelId: row.id,
        channelName: row.channelName,
        brandId,
        brandName: brandName(brandId),
        personName,
        existingIds: notifications.records.map((n) => n.id),
        at: DEMO_NOW_ISO,
      });
      if (notice) notifications.createIn(notice);
    }
    return done;
  };

  /** CHAN-012. Only the channel's owner and the CMO change a register channel; the owner hears of anyone else's change. */
  const saveChannel = (record: ChannelRegisterEntry, before?: ChannelRegisterEntry): ReserveOutcome<null> => {
    const refusal = channelSaveRefusal(role, actorId, before);
    if (refusal) return refused(refusal);
    if (!before) {
      channels.createIn(record);
      return done;
    }
    channels.updateIn(record.id, record);
    const notice = channelChangeNotice({
      before,
      after: record,
      actorId,
      actorName: me?.name ?? role,
      personName,
      existingIds: notifications.records.map((n) => n.id),
      at: DEMO_NOW_ISO,
    });
    if (notice) notifications.createIn(notice);
    return done;
  };

  /* CHAN-008: the trade plans of the markets this person reaches, for the trade roles. */
  const trade = getTradePlanSeed();
  const showsTrade = canSeeTradeView(role, trade);
  const tradePlans = showsTrade ? tradePlansInReach(trade.plans, view.regionIds) : [];

  const actor = { id: actorId, role };
  const raisersOf = (channelId: string) => channelRaisers(plan, channelId);

  return {
    seed, edb, db, role, scope, me, actorId, actorBrandIds,
    channels, segments, lines, budgets, splits, limits, signoffs,
    showsTrade, tradePlans, tradeLines: trade.lines,
    heldBrandIds, brandOptions, brandId, model, currency, rows, plan, limit, budgetRows, selectable, offered,
    scopeLabel: scopeText(scope, db),
    registerRows: registerRows(
      channels.records,
      scope.brandId ? businessModelOf(scope.brandId, edb) : undefined,
    ),
    /* CHAN-007: "Applies to" only tells channels apart where the register holds both business-only and consumer-only ones. */
    showsApplies: channels.records.some((c) => c.applies === "B2B") && channels.records.some((c) => c.applies === "B2C"),
    /* Only held brands count, so a count cannot hint at another brand's plan. */
    linesOnChannel: (channelId: string) =>
      lines.records.filter((l) => l.channelId === channelId && heldBrandIds.includes(l.brandId)).length,
    channelOf,
    canAdd: canAddChannel(role),
    canEditChannelRecord: (channel: ChannelRegisterEntry) => canEditChannel(role, channel, actorId),
    canEditLineOf: mayEditLine,
    canBudget: canSetBudget(role, brandId, actorBrandIds),
    canApproveHere: canApprove(role),
    /* CHAN-001 and CHAN-009: above the reserve limit, and the limit itself, are the CMO's. */
    canApproveAboveLimit: canApproveAboveLimit(role),
    canSetLimit: canSetReserveLimit(role),
    budgetBlockOf: (row: ChannelBudgetRow) => channelBudgetBlock(row, actor, raisersOf(row.id)),
    canApproveThis: (line: ChannelLine) => canApproveLine(role, line, actorId),
    canReview: canReviewBudget(role),
    budgetHidden,
    /* Every sentence and tooltip reads through here, so none of them can print a figure. */
    money,
    csvMoney: (value: number): number | string => (budgetHidden ? MASK : value),
    personName,
    brandName,
    personaName: (id: string) => db.customerPersonas.find((p) => p.id === id)?.name ?? id,
    segmentName: (id: string) => rows.find((r) => r.id === id)?.name ?? id,
    approver,
    /* CHAN-002: who finance review waits on. */
    financeReviewer: db.stakeholders.find((s) => s.role === FINANCE_PARTNER_ROLE),
    addLine, saveLine, removeLine, setSegmentBudget, setSplit, setLimit, saveChannel,
    approveLine: (id: string) => writeLine(id, lineApproval(actorId)),
    reopenLine: (id: string) => writeLine(id, LINE_REOPENED),
    /** CHAN-001. The rule decides: only the CMO, never on their own lines, and with a reason. */
    approveChannel: (row: ChannelBudgetRow, reason: string): ReserveOutcome<Partial<ChannelSignoff>> => {
      const outcome = approveChannelBudget(row, actor, raisersOf(row.id), reason);
      if (outcome.ok) sign(row.id, outcome.value);
      return outcome;
    },
    reviewChannel: (channelId: string, amount: number) =>
      sign(channelId, { reviewedAmount: amount, reviewerStakeholderId: actorId, reviewedOn: TODAY }),
  };
}

export type ChannelsEnv = ReturnType<typeof useChannelsEnv>;
