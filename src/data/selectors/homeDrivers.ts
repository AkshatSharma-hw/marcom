/**
 * XC-008. The values on a role's home (src/lib/homes.ts): "Waiting on me" and one reading
 * per driver tile. Every reading is a rule over rows the caller already holds to the
 * reader's scope, using the module's own helpers, so a tile and the list it links to agree.
 *
 * A driver whose data the company's records do not hold reads null; the tile then says
 * "No data in scope" rather than showing a zero that would read as good news.
 *
 * Pure: src/components/home/useHomeInput.ts gathers the rows.
 */

import { DEFAULT_LOCALE } from '@/lib/i18n';
import { fmtCurrencyShort, fmtDateShort } from '@/lib/format';
import type { DriverKey } from '@/lib/homes';
import type { CampaignActivity, Content, Communication, SeedDB } from '../types';
import type { ApprovalCounts, OpenApproval } from './approvalCounts';
import type { KpiStatusCounts } from './kpiStatus';
import type { OwnedWorkItem } from './ownedWork';
import type { Claim } from '@/data/enterprise/brandMarket';
import type { ClaimRequest } from '@/data/enterprise/guardrailRequests';
import type { TranslationTask } from '@/data/enterprise/localization';
import type { AccountPlan, PlayTask, TradeAccountFacts } from '@/data/enterprise/accounts';
import type { StoreChecklist } from '@/data/enterprise/storeChecklist';
import type { CareCase } from '@/data/enterprise/customerCare';
import type { PreferenceChange } from '@/data/enterprise/privacy';
import type { AssetStage } from '@/data/enterprise/dam';
import type { ContentEntry, ManagedAsset } from '@/data/enterprise/channelCreative';
import type { MediaLine, MonitorRow, BidRule } from '@/data/enterprise/adtech';
import type { InboxItem, SocialPost } from '@/data/enterprise/social';
import type { Escalation, ListeningPost, ListeningTopic } from '@/data/enterprise/listening';
import type { FlaggedAnswer, OutputReview } from '@/data/enterprise/aiContext';
import type { BudgetLine, BudgetMove, TotalChange } from '@/data/enterprise/finance';
import type { AccessRequest } from '@/data/enterprise/accessReview';
import type { RetailSource } from '@/data/enterprise/connectors';

/** What a driver tile shows. `count` is what the spec's threshold is read against. */
export interface DriverReading {
  value: string;
  sub: string;
  count?: number;
}

/** Shown in place of a value when the records hold nothing to compute it from. */
export const NO_DATA_IN_SCOPE = 'No data in scope';

const DAY_MS = 86_400_000;
const dayOf = (iso: string): string => iso.slice(0, 10);
const addDays = (day: string, days: number): string => new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);
const within = (day: string, from: string, to: string): boolean => day >= from && day <= to;
const pct = (part: number, whole: number): string => (whole === 0 ? '—' : `${Math.round((part / whole) * 100)}%`);
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const count = (n: number, sub: string): DriverReading => ({ value: String(n), sub, count: n });

/** Everything a home reads, held to the reader's scope by the caller. */
export interface HomeInput {
  today: string;
  me: { id: string; name: string; role: string };
  db: SeedDB;
  approvals: ApprovalCounts;
  /** Open approvals on campaigns that have not gone live yet. */
  approvalsBlockingLaunch: readonly OpenApproval[];
  owned: readonly OwnedWorkItem[];
  campaignsAtRisk: number;
  activitiesDue14: readonly CampaignActivity[];
  kpiCounts: KpiStatusCounts;
  /** The brand health tile's own reading (useBrandHealth), or null when it has none. */
  brandHealth: { valueText: string; targetText?: string } | null;
  claims: readonly Claim[];
  claimStatus: (claim: Claim) => Claim['status'];
  claimRequests: readonly ClaimRequest[];
  assetsWithClaimConflicts: number;
  brandsWithoutCard: number;
  trackerMovesOutside: number;
  localizationTasks: readonly TranslationTask[];
  contents: readonly Content[];
  communications: readonly Communication[];
  plans: readonly AccountPlan[];
  isPlanReviewDue: (plan: AccountPlan) => boolean;
  overdueMilestoneCount: (plan: AccountPlan) => number;
  nextReviewOn: (plan: AccountPlan) => string;
  playTasks: readonly PlayTask[];
  myAccountIds: ReadonlySet<string>;
  trade: readonly TradeAccountFacts[];
  promoCompliant: (p: TradeAccountFacts['promotions'][number]) => boolean | null;
  retailSources: readonly RetailSource[];
  listeningTopics: readonly ListeningTopic[];
  listeningPosts: readonly ListeningPost[];
  audienceSyncsFailed: number;
  storeNames: readonly string[] | null;
  checklists: readonly StoreChecklist[];
  cases: readonly CareCase[];
  preferenceChanges: readonly PreferenceChange[];
  consentedIndividuals: number;
  upcomingTradeEvents: number;
  runOfShowOpen: number;
  assets: readonly { asset: ManagedAsset; stage: AssetStage; missing: readonly string[] }[];
  entries: readonly ContentEntry[];
  monitor: readonly MonitorRow[];
  ruleOf: (line: MediaLine) => BidRule | null;
  conversions: number;
  posts: readonly SocialPost[];
  inbox: readonly { item: InboxItem; open: boolean; state: string; remainingMinutes: number }[];
  escalations: readonly Escalation[];
  mediaInteractions: readonly { date: string }[];
  outputs: readonly OutputReview[];
  flags: readonly FlaggedAnswer[];
  isUnreadFlag: (flag: FlaggedAnswer) => boolean;
  financeLines: readonly BudgetLine[];
  invoicesAboveTolerance: number;
  moves: readonly BudgetMove[];
  totalChanges: readonly TotalChange[];
  accessRequests: readonly AccessRequest[];
  /** The budget book over the reader's scope: committed against planned. */
  spend: { planned: number; committed: number } | null;
  /** The role that decides total changes and CFO moves, and the one that clears access requests at HR. */
  cfoRole: string;
  hrRole: string;
  tradeSpendRate: { value: number; unit: string } | null;
}

/* ------------------------------------------------------------------ */
/* Waiting on me                                                       */
/* ------------------------------------------------------------------ */

export interface WaitingItem {
  key: string;
  title: string;
  /** What kind of step it is: "Approval", "Brief sign-off", "Budget move". */
  label: string;
  /** When it started waiting (ISO). Oldest first. */
  since: string;
  href: string;
}

/** "Waiting 12 days", "Waiting since today". */
export function ageText(since: string, today: string): string {
  const days = Math.floor((Date.parse(today) - Date.parse(dayOf(since))) / DAY_MS);
  if (days <= 0) return days < 0 ? `Due ${fmtDateShort(since)}` : 'Waiting since today';
  return `Waiting ${plural(days, 'day')}`;
}

/**
 * Items whose current step names the person, oldest first: approvals waiting on them
 * (escalations to them included), the work they own (ownedWork.ts), and the finance and
 * access decisions their role holds.
 */
export function waitingOnMe(
  input: Pick<HomeInput, 'me' | 'approvals' | 'owned' | 'moves' | 'totalChanges' | 'accessRequests' | 'cfoRole' | 'hrRole' | 'posts'>,
  titleOf: (item: OpenApproval) => string,
): WaitingItem[] {
  const { me } = input;
  const approvals = input.approvals.waitingOnYou.map((a): WaitingItem => ({
    key: `approval:${a.id}`,
    title: titleOf(a),
    label: a.escalatedToStakeholderId === me.id ? 'Escalated approval' : 'Approval',
    since: a.approval?.createdAt ?? a.dueAt,
    href: a.approval ? `/approvals/${a.id}` : '/execution?tab=approvals',
  }));
  const owned = input.owned.map((o): WaitingItem => ({ key: o.key, title: o.title, label: o.label, since: o.dueAt, href: o.href }));
  const isCfo = me.role === input.cfoRole;
  const moves = isCfo
    ? input.moves
        .filter((m) => m.status === 'In approval' && m.approvals.some((a) => a.status === 'Pending' && a.gate === 'CFO'))
        .map((m): WaitingItem => ({ key: `move:${m.id}`, title: `Budget move ${m.id}: ${m.reason}`, label: 'Budget move', since: m.proposedOn, href: '/finance?tab=reallocation' }))
    : [];
  const totals = isCfo
    ? input.totalChanges
        .filter((t) => t.status === 'In approval')
        .map((t): WaitingItem => ({ key: `total:${t.id}`, title: `Total change ${t.fromPct}% to ${t.toPct}%, ${t.fiscalYear}`, label: 'Total change', since: t.proposedOn, href: '/finance?tab=total' }))
    : [];
  const access = me.role === input.hrRole
    ? input.accessRequests
        .filter((r) => r.status === 'Awaiting HR')
        .map((r): WaitingItem => ({ key: `access:${r.id}`, title: `Access request ${r.id}: ${r.reason}`, label: 'Access request', since: '', href: '/access?tab=requests' }))
    : [];
  const posts = input.posts
    .filter((p) => p.leadReview?.state === 'Waiting' && p.leadReview.leadStakeholderId === me.id)
    .map((p): WaitingItem => ({ key: `post:${p.id}`, title: p.copy.slice(0, 80), label: 'Social post', since: p.leadReview?.submittedAt ?? p.scheduledAt, href: '/social' }));
  return [...approvals, ...owned, ...moves, ...totals, ...access, ...posts].sort(
    (a, b) => (a.since || '9999').localeCompare(b.since || '9999', DEFAULT_LOCALE) || a.key.localeCompare(b.key, DEFAULT_LOCALE),
  );
}

/* ------------------------------------------------------------------ */
/* Drivers                                                             */
/* ------------------------------------------------------------------ */

const NOT_HELD = (): null => null;

const OPEN_COMMS: readonly string[] = ['Completed', 'Archived', 'Killed', 'Withdrawn'];

function tradeSpend(trade: HomeInput['trade']): { spent: number; budget: number } {
  const spent = trade.flatMap((t) => t.promotions).reduce((sum, p) => sum + (p.actualSpendUsd ?? 0), 0);
  const budget = trade.reduce((sum, t) => sum + (t.terms.agreedSpendUsd ?? t.terms.plannedSpendUsd), 0);
  return { spent, budget };
}

function promoCompliance(input: HomeInput): DriverReading | null {
  const read = input.trade.flatMap((t) => t.promotions).map(input.promoCompliant).filter((v): v is boolean => v !== null);
  if (read.length === 0) return null;
  const ok = read.filter(Boolean).length;
  return { value: pct(ok, read.length), sub: `${ok} of ${read.length} run promotions within 10% of plan` };
}

const myChecklists = (input: HomeInput) => input.checklists;
const openChecklist = (c: StoreChecklist) => c.status === 'Open' || c.status === 'Changes requested';

export const DRIVERS: Readonly<Record<DriverKey, (input: HomeInput) => DriverReading | null>> = {
  waitingOnMe: (i) => count(i.approvals.waitingOnYou.length, `${i.approvals.waitingOnYouPastSla.length} past SLA`),
  awaitingMyDecision: (i) => count(i.approvals.waitingOnYou.length, `${i.approvals.waitingOnYouPastSla.length} past SLA`),
  approvalsOpen: (i) => count(i.approvals.openOnYourBrands.length, `${i.approvals.waitingOnYou.length} waiting on you · ${i.approvals.pastSla.length} past SLA`),
  approvalsPastSla: (i) => count(i.approvals.pastSla.length, `of ${i.approvals.openOnYourBrands.length} open · threshold 0`),
  approvalsBlockingLaunch: (i) => count(i.approvalsBlockingLaunch.length, 'Open on campaigns not yet live'),
  myTasks: (i) => {
    const tasks = i.owned.filter((o) => o.kind === 'task');
    const late = tasks.filter((t) => dayOf(t.dueAt) < i.today).length;
    return count(tasks.length, `${late} past due`);
  },

  campaignsAtRisk: (i) => count(i.campaignsAtRisk, 'Rated at risk, off track or late · threshold 0'),
  activitiesDue14: (i) => count(i.activitiesDue14.length, `Running or starting by ${fmtDateShort(addDays(i.today, 14))}`),
  kpisOffTrack: (i) => {
    const total = Object.values(i.kpiCounts).reduce((a, b) => a + b, 0);
    const n = i.kpiCounts['At risk'] + i.kpiCounts['Off track'];
    return count(n, `${i.kpiCounts['Off track']} off track · of ${total} KPIs`);
  },
  kpisOnTrack: (i) => {
    const total = Object.values(i.kpiCounts).reduce((a, b) => a + b, 0);
    return { value: `${i.kpiCounts['On track']} of ${total}`, sub: `${i.kpiCounts['At risk']} at risk · ${i.kpiCounts['Off track']} off track · ${i.kpiCounts['No data yet']} with no data yet` };
  },
  brandHealth: (i) =>
    i.brandHealth ? { value: i.brandHealth.valueText, sub: i.brandHealth.targetText ? `Target ${i.brandHealth.targetText}` : 'No target set' } : null,

  claimsAwaitingReview: (i) => count(i.claims.filter((c) => c.status === 'In review' || c.status === 'Under review').length, 'Claims in review or under review'),
  claimRequestsInReview: (i) => count(i.claimRequests.filter((r) => r.status === 'In review').length, 'Requests waiting on a signer'),
  claimsExpiring90: (i) => {
    const until = addDays(i.today, 90);
    return count(i.claims.filter((c) => i.claimStatus(c) === 'Approved' && within(c.expiresOn, i.today, until)).length, `Approved claims expiring by ${fmtDateShort(until)}`);
  },
  assetsClaimConflicts: (i) => count(i.assetsWithClaimConflicts, 'Assets citing a claim they cannot use'),
  brandsWithoutCard: (i) => count(i.brandsWithoutCard, `of ${i.db.brands.length} brands`),
  assetsBlocked: (i) => {
    const blocked = i.assets.filter((a) => a.stage === 'Held in intake' || a.stage === 'Sent back');
    const intake = blocked.filter((a) => a.stage === 'Held in intake').length;
    return count(blocked.length, `${intake} held in intake · ${blocked.length - intake} sent back`);
  },
  trackerMovesOutside: (i) => count(i.trackerMovesOutside, 'Wave-on-wave moves outside the interval'),

  itemsInRework: (i) => count(i.contents.filter((c) => c.status === 'Rework').length, 'Content sent back for changes'),
  awaitingLocalization: (i) => {
    const open = i.localizationTasks.filter((t) => t.status !== 'Approved');
    return count(open.length, `${open.filter((t) => t.status === 'In review').length} in review`);
  },
  localizationDueThisWeek: (i) => {
    const until = addDays(i.today, 7);
    return count(i.localizationTasks.filter((t) => t.status !== 'Approved' && within(t.dueDate, i.today, until)).length, `Due by ${fmtDateShort(until)}`);
  },

  internalInFlight: (i) =>
    count(i.communications.filter((c) => c.commsType === 'internal' && !OPEN_COMMS.includes(c.status)).length, 'Internal messages not yet completed'),
  employeeReach: NOT_HELD,
  readRate: NOT_HELD,

  overdueMilestones: (i) => count(i.plans.reduce((sum, p) => sum + i.overdueMilestoneCount(p), 0), `Across ${plural(i.plans.length, 'plan')}`),
  listingsAgreed: (i) => {
    const listings = i.trade.flatMap((t) => t.listings);
    if (listings.length === 0) return null;
    const listed = listings.filter((l) => l.status === 'Listed').length;
    return { value: `${listed} of ${listings.length}`, sub: `${listings.filter((l) => l.status === 'Proposed').length} proposed` };
  },
  openTradeTerms: (i) => (i.trade.length === 0 ? null : count(i.trade.filter((t) => t.terms.status !== 'Active').length, `of ${plural(i.trade.length, 'account')}`)),
  nextCustomerReview: (i) => {
    const next = i.plans.map((p) => i.nextReviewOn(p)).sort((a, b) => a.localeCompare(b, DEFAULT_LOCALE))[0];
    return next ? { value: fmtDateShort(next), sub: `${i.plans.filter(i.isPlanReviewDue).length} review due now` } : null;
  },
  planReviewsOverdue: (i) => count(i.plans.filter(i.isPlanReviewDue).length, `of ${plural(i.plans.length, 'plan')}`),
  openPlayTasks: (i) => count(i.playTasks.filter((t) => t.status === 'Open' && i.myAccountIds.has(t.accountId)).length, 'On my accounts'),
  negativeRetailerTerms: (i) => {
    const topicIds = new Set(i.listeningTopics.filter((t) => t.name === 'Retailer terms').map((t) => t.id));
    if (topicIds.size === 0) return null;
    const from = addDays(i.today, -6);
    const week = i.listeningPosts.filter((p) => topicIds.has(p.topicId) && within(p.date, from, i.today));
    const negative = week.filter((p) => p.sentiment === 'negative').length;
    return { value: pct(negative, week.length), sub: `${negative} of ${plural(week.length, 'post')}, last 7 days` };
  },
  audienceSyncsFailed: (i) => count(i.audienceSyncsFailed, 'Latest run failed'),

  distributorCoverage: (i) => {
    const d = i.trade.filter((t) => t.distributor);
    if (d.length === 0) return null;
    const avg = d.reduce((s, t) => s + t.numericDistributionPct, 0) / d.length;
    return { value: `${Math.round(avg)}%`, sub: 'Numeric distribution' };
  },
  distributorStock: NOT_HELD,
  distributorOrders: (i) => {
    const orders = i.trade.filter((t) => t.distributor).flatMap((t) => t.orders);
    const latest = orders.map((o) => o.period).sort((a, b) => b.localeCompare(a, DEFAULT_LOCALE))[0];
    if (!latest) return null;
    const units = orders.filter((o) => o.period === latest).reduce((s, o) => s + o.units, 0);
    return { value: units.toLocaleString(DEFAULT_LOCALE), sub: `Units sold in, ${latest}` };
  },
  distributorSchemes: (i) => {
    const d = i.trade.filter((t) => t.distributor);
    if (d.length === 0) return null;
    return count(d.flatMap((t) => t.promotions).filter((p) => p.status !== 'Run').length, 'Proposed or agreed');
  },
  distributorPayment: NOT_HELD,
  numericDistribution: (i) => {
    if (i.trade.length === 0) return null;
    const avg = i.trade.reduce((s, t) => s + t.numericDistributionPct, 0) / i.trade.length;
    return { value: `${Math.round(avg)}%`, sub: `Average over ${plural(i.trade.length, 'account')}` };
  },
  sellThrough: NOT_HELD,
  tradeSpendRate: (i) => (i.tradeSpendRate ? { value: `${i.tradeSpendRate.value.toFixed(1)}${i.tradeSpendRate.unit}`, sub: 'Trade intensity, latest reading' } : null),
  tradeSpendVsBudget: (i) => {
    if (i.trade.length === 0) return null;
    const { spent, budget } = tradeSpend(i.trade);
    return { value: pct(spent, budget), sub: `${fmtCurrencyShort(spent)} of ${fmtCurrencyShort(budget)} agreed` };
  },
  retailerSales: NOT_HELD,
  promoCompliance,
  promotionsNext30: (i) => {
    if (i.trade.length === 0) return null;
    const until = addDays(i.today, 30);
    return count(i.trade.flatMap((t) => t.promotions).filter((p) => p.start <= until && p.end >= i.today).length, `Running by ${fmtDateShort(until)}`);
  },
  listingStatus: (i) => {
    const listings = i.trade.flatMap((t) => t.listings);
    if (listings.length === 0) return null;
    const listed = listings.filter((l) => l.status === 'Listed').length;
    return { value: pct(listed, listings.length), sub: `${listed} of ${listings.length} listed · ${listings.filter((l) => l.status === 'Not listed').length} not listed` };
  },
  retailerFeedHealth: (i) =>
    i.retailSources.length === 0
      ? null
      : count(i.retailSources.filter((s) => s.status === 'Failed').length, `${i.retailSources.filter((s) => s.status === 'Connected').length} of ${i.retailSources.length} connected`),

  assignedStores: (i) => (i.storeNames === null ? null : { value: String(i.storeNames.length), sub: i.storeNames.join(', ') || 'No store assigned' }),
  storeChecklistOpen: (i) => count(myChecklists(i).filter(openChecklist).length, `of ${plural(myChecklists(i).length, 'checklist')}`),
  storeActivation: (i) => {
    const all = myChecklists(i);
    if (all.length === 0) return null;
    const done = all.filter((c) => c.status === 'Approved').length;
    return { value: pct(done, all.length), sub: `${done} of ${all.length} store checklists approved` };
  },
  displayWorkOpen: (i) => count(myChecklists(i).filter((c) => openChecklist(c) && !c.done.includes('display')).length, 'Checklists with the display step open'),
  storeSalesVsTarget: NOT_HELD,
  outOfStockRate: NOT_HELD,
  samplingContacts: NOT_HELD,

  openCases: (i) => {
    const open = i.cases.filter((c) => c.status === 'Open');
    const brands = new Set(open.map((c) => c.brandId)).size;
    return count(open.length, `Across ${plural(brands, 'brand')}`);
  },
  optOutsToProcess: (i) => count(i.preferenceChanges.filter((c) => c.status === 'Pending' && c.to === 'Withdrawn').length, 'Withdrawals pending'),
  consentedCustomers: (i) => ({ value: i.consentedIndividuals.toLocaleString(DEFAULT_LOCALE), sub: 'With valid contact consent' }),

  upcomingTradeEvents: (i) => count(i.upcomingTradeEvents, 'Activations, sampling and trade shows'),
  eventBudget: NOT_HELD,
  runOfShowOpen: (i) => count(i.runOfShowOpen, 'Activities in upcoming event windows'),
  ordersAtEvents: NOT_HELD,

  assetsInIntake: (i) => count(i.assets.filter((a) => a.stage === 'Held in intake' || a.stage === 'Ready for approval').length, 'Held or ready for approval'),
  assetsAwaitingApproval: (i) => count(i.assets.filter((a) => a.stage === 'Ready for approval' || a.stage === 'In full review').length, 'Ready or in full review'),
  assetsSentBack: (i) => count(i.assets.filter((a) => a.stage === 'Sent back').length, 'The reason is on the asset'),
  assetsExpiring60: (i) => {
    const until = addDays(i.today, 60);
    const soon = i.assets.filter((a) => a.stage === 'Approved' && a.asset.expiryDate && within(a.asset.expiryDate, i.today, until));
    return count(soon.length, soon[0] ? `First: ${soon[0].asset.id}, ${fmtDateShort(soon[0].asset.expiryDate)}` : `None before ${fmtDateShort(until)}`);
  },
  assetsMissingLicence: (i) => count(i.assets.filter((a) => a.missing.includes('usage rights')).length, 'No usage rights recorded'),
  assetsMissingCaptions: NOT_HELD,
  posKitsExpiring30: NOT_HELD,

  linesOffPace: (i) => count(i.monitor.filter((r) => r.pace.flagged).length, `of ${plural(i.monitor.length, 'running line')}`),
  linesAtFrequencyCap: (i) =>
    count(i.monitor.filter((r) => { const rule = i.ruleOf(r.line); return rule !== null && r.line.frequencyCap >= rule.maxFrequency; }).length, 'Cap at the guardrail maximum'),
  bidsNearGuardrail: (i) =>
    count(i.monitor.filter((r) => { const rule = i.ruleOf(r.line); return rule !== null && r.line.bidAmount >= 0.9 * rule.maxBid; }).length, 'Bid at 90% of the maximum or more'),
  pausedLines: (i) => count(i.monitor.filter((r) => r.line.status === 'Paused').length, `of ${plural(i.monitor.length, 'line')}`),
  mediaSpendVsPlan: (i) => {
    const spent = i.monitor.reduce((s, r) => s + r.spent, 0);
    const expected = i.monitor.reduce((s, r) => s + r.pace.expected, 0);
    if (i.monitor.length === 0) return null;
    return { value: pct(spent, expected), sub: `${fmtCurrencyShort(spent)} spent of ${fmtCurrencyShort(expected)} expected to date` };
  },
  conversions: (i) => count(i.conversions, 'Recorded conversions'),
  costPerConversion: (i) => {
    const spent = i.monitor.reduce((s, r) => s + r.spent, 0);
    if (i.conversions === 0) return null;
    return { value: String(i.conversions), sub: `${fmtCurrencyShort(spent / i.conversions)} per conversion` };
  },
  shareOfSearch: NOT_HELD,
  dxpEntries: (i) => {
    const live = i.entries.filter((e) => e.state === 'Published').length;
    const review = i.entries.filter((e) => e.state === 'In review').length;
    return { value: `${live} / ${review}`, sub: `${live} live · ${review} waiting on review`, count: review };
  },

  postsAwaitingMyApproval: (i) => count(i.posts.filter((p) => p.leadReview?.state === 'Waiting' && p.leadReview.leadStakeholderId === i.me.id).length, 'Routed to you'),
  postsDueToday: (i) => count(i.posts.filter((p) => p.status === 'Scheduled' && dayOf(p.scheduledAt) === i.today).length, `Scheduled for ${fmtDateShort(i.today)}`),
  inboxNearTarget: (i) => count(i.inbox.filter((x) => x.open && x.state !== 'breached' && x.remainingMinutes <= 60).length, 'Under an hour left'),
  inboxPastTarget: (i) => count(i.inbox.filter((x) => x.open && x.state === 'breached').length, 'Open past the response target'),
  disclosuresAwaitingLegal: (i) => count(i.posts.filter((p) => p.disclosureReview === 'Awaiting review').length, 'Paid or partner posts'),
  negativeShare7d: (i) => {
    const from = addDays(i.today, -6);
    const week = i.inbox.filter((x) => within(dayOf(x.item.receivedAt), from, i.today));
    if (week.length === 0) return null;
    const negative = week.filter((x) => x.item.sentiment === 'negative').length;
    return { value: pct(negative, week.length), sub: `${negative} of ${plural(week.length, 'inbox item')} · threshold 20%`, count: Math.round((negative / week.length) * 100) };
  },
  myDrafts: (i) => count(i.posts.filter((p) => p.status === 'Draft' && p.authorStakeholderId === i.me.id).length, 'Posts not yet submitted'),
  sentBackToMe: (i) =>
    count(i.posts.filter((p) => p.authorStakeholderId === i.me.id && (p.leadReview?.state === 'Changes requested' || p.disclosureReview === 'Returned')).length, 'Posts returned with a note'),
  alertsOverThreshold: NOT_HELD,

  escalationsAwaiting: (i) => count(i.escalations.filter((e) => !e.respondedAt).length, 'No response yet'),
  releasesPendingApproval: (i) => count(i.contents.filter((c) => c.contentType === 'PR' && c.status === 'In Review').length, 'Press releases in review'),
  mediaInteractionsMonth: (i) => count(i.mediaInteractions.filter((m) => m.date.slice(0, 7) === i.today.slice(0, 7)).length, 'Logged this month'),

  refusalRate: NOT_HELD,
  claimsAnswersBlocked: (i) => count(i.outputs.filter((o) => o.topics.includes('claims') && o.status !== 'Approved').length, 'Claims answers held or rejected'),
  outputsAwaitingReview: (i) => {
    const waiting = i.outputs.filter((o) => o.status === 'Awaiting review').sort((a, b) => a.askedAt.localeCompare(b.askedAt, DEFAULT_LOCALE));
    return count(waiting.length, waiting[0] ? `Oldest: ${ageText(waiting[0].askedAt, i.today).replace('Waiting ', '')}` : 'Nothing waiting');
  },
  flagsUnread: (i) => count(i.flags.filter(i.isUnreadFlag).length, `of ${plural(i.flags.length, 'flag')}`),

  linesAwaitingFinance: (i) => count(i.financeLines.filter((l) => l.status === 'Draft').length, 'Draft lines'),
  invoicesAboveTolerance: (i) => count(i.invoicesAboveTolerance, 'Not yet reviewed'),
  movesWaiting: (i) => count(i.moves.filter((m) => m.status === 'In approval').length, 'In approval'),
  spendVsPlan: (i) => (i.spend && i.spend.planned > 0 ? { value: pct(i.spend.committed, i.spend.planned), sub: `${fmtCurrencyShort(i.spend.committed)} committed of ${fmtCurrencyShort(i.spend.planned)}` } : null),
  totalChangesWaiting: (i) => count(i.totalChanges.filter((t) => t.status === 'In approval').length, 'In approval'),
  accessRequestsWaiting: (i) => count(i.accessRequests.filter((r) => r.status === 'Awaiting HR').length, 'Awaiting HR'),
};

export function readDriver(key: DriverKey, input: HomeInput): DriverReading | null {
  return DRIVERS[key](input);
}

/** The drivers a set of specs names that no data in the records can compute. */
export const DRIVERS_WITHOUT_DATA: readonly DriverKey[] = (Object.keys(DRIVERS) as DriverKey[]).filter((k) => DRIVERS[k] === NOT_HELD);
