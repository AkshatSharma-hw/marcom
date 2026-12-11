/**
 * X8 Finance and Budget Governance, with SC-14: seed builders and every rule behind
 * /finance. The page calls these and re-implements none of them.
 *
 * What it reads rather than holds: plan lines, actuals, the SAP extract and the
 * tolerance (M1.2), the channel split and approved maximum (M5.1), the central pool
 * and its approval gates (M9.2), tests and the hit rate (M8.2), media invoices
 * (M7.3) and the revenue cascade (M1.1). `/budget` stays as it is.
 *
 * Money is held in the enterprise currency, as the plan lines, the pool and the tests
 * already are, so a total never adds euros to dollars. It reads in the brand's
 * reporting currency through `fmtAmount`, with the held value on hover. Figures from
 * M5.1 and M7.3 are in the brand's currency, so they convert on the way in.
 *
 * One rule carries SC-14: `lineBudget` counts applied moves and nothing else, so a
 * move waiting on a person changes no figure anywhere.
 *
 * Seeded states exist so each acceptance check has something to show on every pack:
 *   - a draft line with no category, which cannot be approved (FR-X8.01)
 *   - a move above the limit waiting on the CFO (FR-X8.04)
 *   - a move between two brands waiting on the CFO, whatever its size (SC-14, FIN-002)
 *   - a line whose actuals and SAP differ above tolerance (FR-X8.05), from M1.2's seed
 *   - a media invoice above tolerance (FR-X8.05), from M7.3's seed
 *   - a reserve posting with no linked test, held back (FR-X8.06)
 *
 * Determinism: figures come from `stableFraction`, dates from the demo clock.
 */

import type { DecisionEvent } from "@/lib/notify";
import { MASKED_FIELD } from '@/lib/restricted';
import { heldToShown, shownCurrency, shownToHeld } from '@/lib/money';
import { amountProblem } from '@/lib/approvalLimits';
import { fmtCurrency } from '@/lib/format';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, TODAY } from '@/data/selectors/campaignSelectors';
import { demoDate, demoYearDate } from '@/lib/demoClock';
import type { AppRole, Benchmark, Campaign, CampaignType, Notification, SeedDB, Stakeholder } from '@/data/types';
import { DEMO_PACKS, activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { OWN_DECISION_REFUSAL, isOwnDecision, otherGateDecidedBy } from './orgApproval';
import { reasonProblem } from '@/lib/decisionConfirm';
import { fmtMoney } from './accounts';
import {
  getAdtechSeed,
  invoiceCheck,
  type AdDailyFact,
  type MediaInvoice,
  type MediaLine,
} from './adtech';
import { getChannelCreativeSeed, selectableChannels, type ChannelRegisterEntry } from './channelCreative';
import {
  channelBudgetRows,
  defaultSplit,
  getChannelsSeed,
  moneyHint,
  percentShares,
  type ChannelBudgetRow,
  type ChannelLine,
  type ChannelSignoff,
  type ChannelSplit,
  type ReserveLimit,
} from './channels';
import { toEnterpriseCurrency } from './commerce';
import { hitRate } from './experiments';
import { businessModelOf, getEnterpriseDB } from './index';
import { getLoopSeed, type LoopTest } from './loop';
import {
  YEAR_TO_DATE,
  actualForPeriod,
  budgetRow,
  closedPeriods,
  getPlanningSeed,
  reconcile,
  sapForPeriod,
  varianceOf,
  type Commitment,
  type PlanLine,
  type Reconciliation,
  type SapExtractRow,
} from './planning';
import {
  CFO_ROLE,
  ENTERPRISE_APPROVER_ROLE,
  approvalsRequired,
  canDecideGate,
  cfoHolderName,
  getProgramsSeed,
  nextPoolId,
  testReserveAllocated,
  type GateStatus,
  type PoolApproval,
  type PoolEntry,
  type PoolGate,
  type PoolRelease,
  type ProgramScope,
} from './programs';
import { ENTERPRISE_CURRENCY, type GovernedTileView } from './scorecard';
import { MARKETING_SHARE_OF_REVENUE, budgetNeed, resolveCascade, splitExact, stableFraction } from './strategy';
import type { BusinessModel, CascadeNode, EnterpriseDB, IntakeRequest, KpiDefinition } from './types';

export const FINANCE_COLLECTIONS = {
  lines: 'finance.lines',
  allocations: 'finance.allocations',
  totalChanges: 'finance.totalChanges',
  forecast: 'finance.forecast',
  rules: 'finance.rules',
  moves: 'finance.moves',
  reconciliations: 'finance.reconciliations',
  reserveSpends: 'finance.reserveSpends',
} as const;

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

/** The spec's CFO approves totals, moves above a limit and any line. */
export const CFO_APPROVER_ROLE: AppRole = CFO_ROLE;
/** The CMO proposes: totals, lines and moves on any brand. */
export const PROPOSER_ROLE: AppRole = 'CMO';
/** The finance business partner models, so the same role as the CFO holds forecasts. */
export const FINANCE_MODELLER_ROLE: AppRole = 'Executive';
/** A budget owner manages spend, and only on brands they hold (SC-16). */
export const BUDGET_OWNER_ROLE: AppRole = 'Campaign Manager';
/** SC-14's brand approver. The brand manager has no route to this page, so the owner stands in. */
export const BRAND_APPROVER_ROLE: AppRole = BUDGET_OWNER_ROLE;

/**
 * FIN-002: a move between brands needs the CFO, so the CMO holds no gate. New moves carry
 * only the CFO gate; this decides an 'Enterprise' gate stored before that rule.
 */
export const ENTERPRISE_MOVE_ROLES: readonly AppRole[] = [ENTERPRISE_APPROVER_ROLE];

/** FIN-008: the Marketing Finance Analyst reconciles spend and settles what finance owns. */
export const FINANCE_ANALYST_ROLE: AppRole = 'Finance Analyst';

/**
 * FIN-006. The page's role note, in the rules the page enforces, for example "The CFO is the
 * Chief Executive, Meridian Consumer Group, who approves totals, lines and moves above
 * €51,354 or between brands. …"
 */
export function financeRoleNote(limit: number, people: readonly NamedPerson[]): string {
  const cfo = cfoHolderName(people) ?? `the ${CFO_ROLE} role`;
  return [
    `The CFO is the ${cfo}, who approves totals, lines and moves above ${fmtCurrency(limit)} or between brands.`,
    `The ${PROPOSER_ROLE} proposes.`,
    `A ${BUDGET_OWNER_ROLE} raises lines on their brands; another budget owner of the brand or the CFO approves them.`,
    'The Marketing Finance Analyst reconciles spend, reviews invoices and approves lines awaiting finance.',
  ].join(' ');
}

/** FIN-006: what an owner reads beside the Approve they cannot use on a line they raised. */
export const OWN_LINE_REFUSAL = 'You raised this line, so another approver must decide it.';

const holds = (brandId: string, held: readonly string[]): boolean => held.includes(brandId);

/** SC-16: the owner's right stops at the brands they hold. */
export function canEditBudgetLine(role: AppRole, brandId: string, held: readonly string[]): boolean {
  return role === PROPOSER_ROLE || (role === BUDGET_OWNER_ROLE && holds(brandId, held));
}

/** SC-14: brand approvers approve their own lines. The CFO can approve any. */
export function canApproveBudgetLine(role: AppRole, brandId: string, held: readonly string[]): boolean {
  return role === CFO_APPROVER_ROLE || (role === BRAND_APPROVER_ROLE && holds(brandId, held));
}

export const canProposeTotal = (role: AppRole): boolean => role === PROPOSER_ROLE;
export const canDecideTotal = (role: AppRole): boolean => role === CFO_APPROVER_ROLE;
/** SC-14: the enterprise allocates to brands. */
export const canSetAllocations = (role: AppRole): boolean => role === ENTERPRISE_APPROVER_ROLE;

/** The document's tiers. No line names its function, so a move inside one brand stays in it. */
export type MoveTier = 'Within function' | 'Between brands';
export const moveTierOf = (move: Pick<BudgetMove, 'sourceBrandId' | 'targetBrandId'>): MoveTier =>
  move.sourceBrandId === move.targetBrandId ? 'Within function' : 'Between brands';

/**
 * Who may decide one gate on one move. FIN-001: the CFO gate is the CFO's alone, so no
 * VP decides it, not even on a move inside a brand they hold.
 */
export function canDecideMoveGate(role: AppRole, gate: PoolGate): boolean {
  if (gate === 'Enterprise') return ENTERPRISE_MOVE_ROLES.includes(role);
  return canDecideGate(role, gate);
}

type NamedPerson = Parameters<typeof cfoHolderName>[0][number];

/**
 * FIN-001. What a move waiting on someone else shows in place of buttons, for example
 * "Waiting on CFO (Chief Executive, Meridian Consumer Group)". Null when nothing waits.
 */
export function moveWaitingOn(move: Pick<BudgetMove, 'status' | 'approvals'>, people: readonly NamedPerson[]): string | null {
  if (move.status !== 'In approval') return null;
  const pending = move.approvals.filter((a) => a.status === 'Pending');
  if (pending.length === 0) return null;
  const who = cfoHolderName(people) ?? `the ${CFO_ROLE} role`;
  return `Waiting on ${pending.map((a) => `${a.gate === 'CFO' ? 'CFO' : 'enterprise approval'} (${who})`).join(' and ')}`;
}
export const canEditRules = (role: AppRole): boolean => role === CFO_APPROVER_ROLE;
/** FIN-008: the Finance Analyst runs month-end reconciliation beside the finance business partner. */
export const canRunReconciliation = (role: AppRole): boolean => role === FINANCE_MODELLER_ROLE || role === FINANCE_ANALYST_ROLE;
/** FIN-017: the Finance Analyst (and the CFO) set the tolerance and reload actuals on Spend tracking. */
export const canManageActuals = (role: AppRole): boolean => role === CFO_APPROVER_ROLE || role === FINANCE_ANALYST_ROLE;
/** FIN-021: finance settles a blocked reserve posting: links a test or recodes it to a line. */
export const canSettleReservePosting = (role: AppRole): boolean => role === FINANCE_ANALYST_ROLE;

export function canEditForecast(role: AppRole, brandId: string, held: readonly string[]): boolean {
  return role === FINANCE_MODELLER_ROLE || (role === BUDGET_OWNER_ROLE && holds(brandId, held));
}

export function canProposeMove(role: AppRole, sourceBrandId: string, held: readonly string[]): boolean {
  return role === PROPOSER_ROLE || (role === BUDGET_OWNER_ROLE && holds(sourceBrandId, held));
}

export function canPostReserveSpend(role: AppRole, brandId: string, held: readonly string[]): boolean {
  return role === PROPOSER_ROLE || (role === BUDGET_OWNER_ROLE && holds(brandId, held));
}

/** SC-04: a brand-scoped owner sees no figure that spans other brands' budgets. */
export const seesEnterpriseFigures = (role: AppRole): boolean => role !== BUDGET_OWNER_ROLE;

/* ------------------------------------------------------------------ */
/* Records                                                             */
/* ------------------------------------------------------------------ */

export const BUDGET_CATEGORIES = ['Brand', 'Performance', 'Reserve'] as const;
export type BudgetCategory = (typeof BUDGET_CATEGORIES)[number];
export type BudgetBasis = 'Pipeline' | 'Revenue share' | 'Promotion';
export type BudgetLineStatus = 'Draft' | 'Approved';

/** FR-X8.01. `amount` is the set budget. Read what it stands at with `lineBudget`. */
export interface BudgetLine {
  id: string;
  name: string;
  source: 'Plan' | 'Reserve' | 'Manual';
  /** The M1.2 line behind this one, which supplies amount, actuals and commitments. */
  planLineId?: string;
  campaignId?: string;
  brandId: string;
  /** Empty when the line covers the whole brand. */
  productId: string;
  businessUnitId: string;
  /** Empty covers every region. */
  regionIds: string[];
  /** ChannelRegisterEntry id. Empty only on a reserve line, which spans the brand's channels. */
  channelId: string;
  /** Empty blocks approval. */
  category: BudgetCategory | '';
  basis: BudgetBasis;
  amount: number;
  status: BudgetLineStatus;
  ownerStakeholderId: string;
  /** Who raised a line by hand. They do not approve it, even on a brand they answer for. */
  raisedByStakeholderId?: string;
  approverStakeholderId: string;
  approvedOn: string;
  /** FIN-010. Set once a cancelled campaign's unspent budget is released to the pool. */
  release?: LineRelease;
}

/** FIN-010. The decided release of a cancelled campaign's unspent budget. */
export interface LineRelease {
  amount: number;
  decidedByStakeholderId: string;
  decidedOn: string;
  /** The pool ledger entry the money became. */
  poolEntryId: string;
}

/** SC-14. What the enterprise has given a brand. */
export interface BrandAllocation {
  id: string;
  brandId: string;
  amount: number;
  setByStakeholderId: string;
  setOn: string;
}

/** XC-015: "Changes requested" leaves the total as it stands and returns the change to its proposer. */
export type TotalChangeStatus = 'In approval' | 'Approved' | 'Rejected' | 'Changes requested';

/** FR-X8.02. The last approved row is the standing percentage. */
export interface TotalChange {
  id: string;
  fiscalYear: string;
  fromPct: number;
  toPct: number;
  reason: string;
  status: TotalChangeStatus;
  proposedByStakeholderId: string;
  proposedOn: string;
  decidedByStakeholderId?: string;
  decidedOn?: string;
  note?: string;
  /**
   * Report R23. The planning revenue the total is approved against, held. Set on every change
   * proposed since; a seeded change predates it and stands on the cascade as seeded.
   */
  revenue?: number;
}

/** FR-X8.03. One row per budget line. A closed month keeps what was forecast for it. */
export interface ForecastRow {
  id: string;
  lineId: string;
  /** YYYY-MM to forecast amount. */
  months: Record<string, number>;
}

export type RuleCategory = BudgetCategory | 'Any';
export type RuleScope = 'Within a brand' | 'Between brands' | 'Any';

/** FR-X8.04. When and how budget can move, and the approval limit. */
export interface ReallocationRule {
  id: string;
  name: string;
  from: RuleCategory;
  to: RuleCategory;
  scope: RuleScope;
  /** False means the rule forbids the move outright. */
  allowed: boolean;
  /** When: the months the rule is open, YYYY-MM inclusive. */
  openFrom: string;
  openTo: string;
  /** How: the most of the source line one move may take. */
  maxSharePct: number;
  /** A move above this routes to the CFO. Exactly at it does not. */
  limit: number;
  active: boolean;
  note: string;
  /** Report R20. Why the rule was last turned off: required, kept on the rule and in the trail. */
  offReason?: string;
  /** Report R20. Who last changed the rule, and when (the trail keeps every change). */
  changedByStakeholderId?: string;
  changedOn?: string;
}

/** XC-015: "Changes requested" moves nothing and returns the move to its proposer to resubmit. */
export type MoveStatus = 'In approval' | 'Applied' | 'Rejected' | 'Changes requested';

export interface BudgetMove {
  id: string;
  sourceLineId: string;
  targetLineId: string;
  sourceBrandId: string;
  targetBrandId: string;
  amount: number;
  reason: string;
  ruleId: string;
  status: MoveStatus;
  approvals: PoolApproval[];
  proposedOn: string;
  proposedByStakeholderId: string;
  /** Empty until every gate is approved. */
  appliedOn?: string;
  /** WF-005 (XC-015, FIN-013): the decider's note on a rejection or a send-back, shown in the row. */
  decisionNote?: string;
  decidedByStakeholderId?: string;
}

/** FR-X8.05. One simulated month-end run. */
export interface ReconciliationRun {
  id: string;
  /** YYYY-MM */
  period: string;
  runOn: string;
  runByStakeholderId: string;
  tolerancePct: number;
  linesChecked: number;
  flaggedLineIds: string[];
}

/** FIN-021: 'Recoded' left the reserve for an ordinary budget line, so it counts there, not as reserve used. */
export type ReserveSpendStatus = 'Posted' | 'Blocked' | 'Recoded';

/** FR-X8.06. A posting against the test reserve. */
export interface ReserveSpend {
  id: string;
  brandId: string;
  /** The reserve line it draws on. */
  lineId: string;
  /** Empty blocks the posting: it counts in no figure until a test is linked. */
  testId: string;
  amount: number;
  description: string;
  reference: string;
  postedOn: string;
  status: ReserveSpendStatus;
  /** FIN-021: who settled a blocked posting, when, and why. */
  settledByStakeholderId?: string;
  settledOn?: string;
  settleNote?: string;
}

export interface FinanceSeed {
  lines: BudgetLine[];
  allocations: BrandAllocation[];
  totalChanges: TotalChange[];
  forecast: ForecastRow[];
  rules: ReallocationRule[];
  moves: BudgetMove[];
  reconciliations: ReconciliationRun[];
  reserveSpends: ReserveSpend[];
}

export type DraftErrors = Record<string, string | undefined>;

export const hasErrors = (errors: DraftErrors): boolean => Object.values(errors).some(Boolean);

const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);
const roundTo = (value: number, unit: number): number => Math.round(value / unit) * unit;
const cents = (value: number): number => Math.round(value * 100) / 100;
const pad = (value: number, width = 3): string => String(value).padStart(width, '0');

/** The next id in a series, so a new record never collides with a seeded one. */
export function nextFinanceId(prefix: string, rows: readonly { id: string }[], width = 3): string {
  const used = rows.map((row) => Number(row.id.slice(prefix.length + 1))).filter(Number.isFinite);
  return `${prefix}-${pad(Math.max(0, ...used) + 1, width)}`;
}

/* ------------------------------------------------------------------ */
/* Currency                                                            */
/* ------------------------------------------------------------------ */

/** A held amount in the currency it reads in: the brand's, or the company's (XC-006). */
export const amountIn = (held: number, currency: string): number => heldToShown(held, currency);

/** Global convention: money reads in the brand's reporting currency, or the company's. */
export const fmtAmount = (held: number, currency: string): string => fmtMoney(amountIn(held, currency), shownCurrency(currency));

/** Global convention: the converted value on hover. Nothing when no conversion happened. */
export const amountHint = (held: number, currency: string): string | undefined =>
  moneyHint(amountIn(held, currency), shownCurrency(currency));

/** What a user typed in the currency the field is labelled in, as held. */
export const heldAmount = (typed: number, currency: string): number => cents(shownToHeld(typed, currency));

/* ------------------------------------------------------------------ */
/* FR-X8.01 Budget structure                                           */
/* ------------------------------------------------------------------ */

/** Scenario coverage: B2B reads as pipeline, B2C as revenue share and promotion. */
/**
 * FIN-011 and FIN-012. A company that sells through retailers (its config names what
 * Attribution credits, XC-B2B) has no pipeline, so a brand the data set marks "mixed"
 * (consumers plus retailer trade accounts) is budgeted as a consumer brand.
 */
export function financeModel(model: BusinessModel, pack: DemoPackId = activeDemoPackId()): BusinessModel {
  return model === 'mixed' && DEMO_PACKS[pack].attributionWording ? 'B2C' : model;
}

export function budgetBasis(model: BusinessModel, type: CampaignType | undefined): BudgetBasis {
  if (model === 'B2B') return 'Pipeline';
  if (type === 'seasonal' || type === 'product-launch') return 'Promotion';
  return model === 'B2C' ? 'Revenue share' : 'Pipeline';
}

/**
 * A launch or a promotion sells, and thought leadership builds the brand. Anything else
 * leans the way FR-5.1.04's split leans for its lead channel.
 */
export function seededCategory(
  type: CampaignType | undefined,
  split: Pick<ChannelSplit, 'brandPct' | 'performancePct'>,
): BudgetCategory {
  if (type === 'product-launch' || type === 'seasonal') return 'Performance';
  if (type === 'thought-leadership' || type === 'internal') return 'Brand';
  return split.brandPct >= split.performancePct ? 'Brand' : 'Performance';
}

export interface BudgetPosition {
  set: number;
  movedIn: number;
  movedOut: number;
  /** FIN-010: given back to the pool when the line's campaign was cancelled. */
  released: number;
  current: number;
}

/**
 * SC-14 and FR-X8.04. Only an applied move counts, so a pending one changes no figure.
 * FIN-010: a decided release counts too, so released money is not held twice.
 */
export function lineBudget(line: Pick<BudgetLine, 'id' | 'amount' | 'release'>, moves: readonly BudgetMove[]): BudgetPosition {
  const applied = moves.filter((m) => m.status === 'Applied');
  const movedIn = sum(applied.filter((m) => m.targetLineId === line.id).map((m) => m.amount));
  const movedOut = sum(applied.filter((m) => m.sourceLineId === line.id).map((m) => m.amount));
  const released = line.release?.amount ?? 0;
  return { set: line.amount, movedIn, movedOut, released, current: line.amount + movedIn - movedOut - released };
}

/**
 * The lines as they stand: a plan line's amount and approval are M1.2's, so a change
 * there reads here. A line with no category stays a draft whatever M1.2 says.
 */
export function liveLines(lines: readonly BudgetLine[], planLines: readonly PlanLine[]): BudgetLine[] {
  return lines.map((line) => {
    const plan = planLines.find((p) => p.id === line.planLineId);
    if (!plan) return line;
    const approved = line.status === 'Approved' || (plan.budgetApproved && line.category !== '');
    /* WF-001: a plan line funded on either page names who funded it and when, here too. */
    const funded = approved && line.status !== 'Approved' && plan.budgetApprovedBy
      ? { approverStakeholderId: plan.budgetApprovedBy, approvedOn: (plan.budgetApprovedAt ?? '').slice(0, 10) }
      : {};
    return {
      ...line,
      amount: plan.planned,
      status: approved ? 'Approved' : line.status,
      ...funded,
      /* WF-001 step 4: the campaign made from a funded line reads its money from this line. */
      ...(plan.campaignId && !line.campaignId ? { campaignId: plan.campaignId } : {}),
    };
  });
}

export function budgetLineInScope(line: Pick<BudgetLine, 'brandId' | 'businessUnitId' | 'regionIds'>, scope: ProgramScope): boolean {
  if (scope.brandId && line.brandId !== scope.brandId) return false;
  if (scope.businessUnitId && line.businessUnitId !== scope.businessUnitId) return false;
  return !(scope.regionId && line.regionIds.length > 0 && !line.regionIds.includes(scope.regionId));
}

export type CategoryTotals = Record<BudgetCategory, number>;

/** What approved lines hold in each category. A draft has not been granted anything. */
export function categoryTotals(lines: readonly BudgetLine[], moves: readonly BudgetMove[]): CategoryTotals {
  const totals: CategoryTotals = { Brand: 0, Performance: 0, Reserve: 0 };
  for (const line of lines) {
    if (line.status === 'Approved' && line.category !== '') totals[line.category] += lineBudget(line, moves).current;
  }
  return totals;
}

export interface BrandPosition {
  brandId: string;
  allocated: number;
  approved: number;
  draft: number;
  /** What approval can still draw on. */
  headroom: number;
}

/** SC-14. A move between brands carries the allocation with it, once applied. */
export function allocationOf(
  brandId: string,
  allocations: readonly BrandAllocation[],
  moves: readonly BudgetMove[],
): number {
  const base = allocations.find((a) => a.brandId === brandId)?.amount ?? 0;
  const between = moves.filter((m) => m.status === 'Applied' && m.sourceBrandId !== m.targetBrandId);
  return (
    base +
    sum(between.filter((m) => m.targetBrandId === brandId).map((m) => m.amount)) -
    sum(between.filter((m) => m.sourceBrandId === brandId).map((m) => m.amount))
  );
}

export function brandPosition(
  brandId: string,
  allocations: readonly BrandAllocation[],
  lines: readonly BudgetLine[],
  moves: readonly BudgetMove[],
): BrandPosition {
  const own = lines.filter((l) => l.brandId === brandId);
  const amountOf = (status: BudgetLineStatus) =>
    sum(own.filter((l) => l.status === status).map((l) => lineBudget(l, moves).current));
  const allocated = allocationOf(brandId, allocations, moves);
  const approved = amountOf('Approved');
  return { brandId, allocated, approved, draft: amountOf('Draft'), headroom: allocated - approved };
}

/** FR-X8.01's acceptance check, with what SC-14 adds. Empty means it can be approved. */
export function approvalBlockers(
  line: BudgetLine,
  position: Pick<BrandPosition, 'headroom'>,
  moves: readonly BudgetMove[],
  currency: string = ENTERPRISE_CURRENCY,
): string[] {
  if (line.status === 'Approved') return ['This line is already approved.'];
  const blockers: string[] = [];
  if (line.category === '') blockers.push('Choose a category first: a budget line without one cannot be approved.');
  const { current } = lineBudget(line, moves);
  if (current <= 0) blockers.push('This line has no budget to approve.');
  if (current > position.headroom) {
    blockers.push(
      `This line takes the brand ${fmtAmount(current - position.headroom, currency)} over its allocation. Raise the allocation or move budget first.`,
    );
  }
  return blockers;
}

export type LineDecision = { ok: true; patch: Partial<BudgetLine> } | { ok: false; error: string };

/**
 * Report R24. A budget owner approves another person's line only up to the approval
 * limit; above it the line waits on the CFO. Null when this person may approve this amount.
 */
export function lineLimitBlock(
  line: Pick<BudgetLine, 'id' | 'amount' | 'release'>,
  role: AppRole,
  moves: readonly BudgetMove[],
  limit: number,
  currency: string = ENTERPRISE_CURRENCY,
): string | null {
  if (role === CFO_APPROVER_ROLE) return null;
  const { current } = lineBudget(line, moves);
  return current > limit
    ? `This line is above ${fmtAmount(limit, currency)}, the budget owner's approval limit, so the CFO approves it.`
    : null;
}

export function approveLine(
  line: BudgetLine,
  context: {
    role: AppRole;
    actorId: string;
    actorBrandIds: readonly string[];
    position: Pick<BrandPosition, 'headroom'>;
    moves: readonly BudgetMove[];
    currency?: string;
    /** Report R24. The budget owner's approval limit; above it the line needs the CFO. Defaults to the company's. */
    limit?: number;
    today?: string;
  },
): LineDecision {
  const { role, actorId, actorBrandIds, position, moves, currency, today = TODAY } = context;
  if (!canApproveBudgetLine(role, line.brandId, actorBrandIds)) {
    return { ok: false, error: 'Only this brand’s approver or the CFO can approve this line.' };
  }
  if (isOwnDecision(actorId, line.raisedByStakeholderId)) return { ok: false, error: OWN_DECISION_REFUSAL };
  const overLimit = lineLimitBlock(line, role, moves, context.limit ?? getProgramsSeed().approvalLimit, currency);
  if (overLimit) return { ok: false, error: overLimit };
  const blockers = approvalBlockers(line, position, moves, currency);
  if (blockers.length > 0) return { ok: false, error: blockers[0] };
  return { ok: true, patch: { status: 'Approved', approverStakeholderId: actorId, approvedOn: today } };
}

/** The form's value for a line that covers every region. Stored as no region ids. */
export const ALL_REGIONS = 'all';

export interface LineDraft {
  name: string;
  brandId: string;
  productId: string;
  businessUnitId: string;
  /** Empty until chosen. `ALL_REGIONS` covers every region. */
  regionId: string;
  channelId: string;
  category: BudgetCategory | '';
  amount: string;
  ownerStakeholderId: string;
}

export function emptyLineDraft(ownerStakeholderId: string, brandId = ''): LineDraft {
  return {
    name: '',
    brandId,
    productId: '',
    businessUnitId: '',
    regionId: '',
    channelId: '',
    category: '',
    amount: '',
    ownerStakeholderId,
  };
}

export function draftFromLine(line: BudgetLine, currency: string): LineDraft {
  return {
    name: line.name,
    brandId: line.brandId,
    productId: line.productId,
    businessUnitId: line.businessUnitId,
    regionId: line.regionIds[0] ?? ALL_REGIONS,
    channelId: line.channelId,
    category: line.category,
    amount: String(Math.round(amountIn(line.amount, currency))),
    ownerStakeholderId: line.ownerStakeholderId,
  };
}

/**
 * Only an approved line holds spend: no purchase order, booking or forecast sits on a
 * draft, because nothing has been granted to it yet.
 */
export const holdsSpend = (line: Pick<BudgetLine, 'status'>): boolean => line.status === 'Approved';

export const UNAPPROVED_FORECAST_ERROR = 'Approve this line before forecasting spend on it.';

/** What Spend tracking says when something is committed on a line that is not approved. */
export const unapprovedSpendFlag = (committed: number, currency: string): string =>
  `PO raised against an unapproved line (${fmtAmount(committed, currency)})`;

const NAME_FILLER = new Set(['a', 'an', 'and', 'at', 'for', 'in', 'of', 'on', 'the', 'to', 'with']);

/** The words a line's name turns on, in any order: case, punctuation and filler aside. */
function nameWords(name: string): string {
  const words = name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w && !NAME_FILLER.has(w));
  return [...new Set(words)].sort().join(' ');
}

/** The approved line on the same brand that this one repeats in other words, if any. */
export function repeatedLine(
  line: Pick<BudgetLine, 'name' | 'brandId'> & { id?: string },
  lines: readonly BudgetLine[],
): BudgetLine | undefined {
  const words = nameWords(line.name);
  if (!words || !line.brandId) return undefined;
  return lines.find(
    (l) => l.id !== line.id && holdsSpend(l) && l.brandId === line.brandId && nameWords(l.name) === words,
  );
}

export const repeatError = (line: Pick<BudgetLine, 'id' | 'name'>): string => `This line repeats ${line.name} (${line.id}).`;

/**
 * A draft may save with no category. It is the approval that needs one. Given the
 * lines that exist, a line that repeats an approved one is refused, so the same work
 * is not budgeted twice.
 */
export function validateLineDraft(
  draft: LineDraft,
  existing?: { lines: readonly BudgetLine[]; id?: string },
): DraftErrors {
  const errors: DraftErrors = {};
  const amount = Number(draft.amount);
  if (!draft.name.trim()) errors.name = 'Name this line.';
  else if (existing) {
    const repeated = repeatedLine({ id: existing.id, name: draft.name, brandId: draft.brandId }, existing.lines);
    if (repeated) errors.name = repeatError(repeated);
  }
  if (!draft.brandId) errors.brandId = 'Choose a brand.';
  if (!draft.businessUnitId) errors.businessUnitId = 'Choose a business unit.';
  if (!draft.regionId) errors.regionId = 'Choose a region.';
  if (!draft.channelId && draft.category !== 'Reserve') errors.channelId = 'Choose a channel.';
  if (!draft.amount.trim() || !(amount > 0)) errors.amount = 'Enter an amount above zero.';
  return errors;
}

/** FIN-011: a new line's basis follows its category: Performance money is promotion money. */
export function draftBasis(model: BusinessModel, category: BudgetCategory | ''): BudgetBasis {
  const own = financeModel(model);
  if (own === 'B2B') return 'Pipeline';
  if (category === 'Performance') return 'Promotion';
  return own === 'B2C' ? 'Revenue share' : 'Pipeline';
}

export function lineFromDraft(
  draft: LineDraft,
  id: string,
  model: BusinessModel,
  currency: string,
  base?: BudgetLine,
): BudgetLine {
  return {
    id,
    name: draft.name.trim(),
    source: base?.source ?? 'Manual',
    ...(base?.planLineId ? { planLineId: base.planLineId } : {}),
    ...(base?.campaignId ? { campaignId: base.campaignId } : {}),
    brandId: draft.brandId,
    productId: draft.productId,
    businessUnitId: draft.businessUnitId,
    regionIds: draft.regionId && draft.regionId !== ALL_REGIONS ? [draft.regionId] : [],
    channelId: draft.channelId,
    category: draft.category,
    basis: base?.basis ?? draftBasis(model, draft.category),
    amount: heldAmount(Number(draft.amount), currency),
    status: base?.status ?? 'Draft',
    ownerStakeholderId: draft.ownerStakeholderId,
    approverStakeholderId: base?.approverStakeholderId ?? '',
    approvedOn: base?.approvedOn ?? '',
  };
}

/**
 * Report R01 on Budget structure. An approved line keeps the amount it was approved at: its
 * money changes through a move, which is routed for approval, never by editing the line. The
 * line's brand stays too. Null when the edit may save; a new figure is checked for bounds.
 */
export function lineEditProblem(base: BudgetLine | undefined, record: Pick<BudgetLine, 'amount' | 'brandId'>): string | null {
  if (base?.status === 'Approved') {
    if (Math.round(record.amount * 100) !== Math.round(base.amount * 100) || record.brandId !== base.brandId) {
      return 'This line is approved, so its amount and brand change only through a move on Reallocation, which goes for approval.';
    }
    return null;
  }
  return amountProblem(record.amount, { allowZero: true });
}

export interface ProductRollupRow {
  id: string;
  brandId: string;
  productId: string;
  budget: number;
  lines: number;
}

/** Scenario coverage: budgets per brand and per product. Empty product is brand-wide. */
export function productRollup(lines: readonly BudgetLine[], moves: readonly BudgetMove[]): ProductRollupRow[] {
  const rows = new Map<string, ProductRollupRow>();
  for (const line of lines) {
    const id = `${line.brandId}|${line.productId}`;
    const row = rows.get(id) ?? { id, brandId: line.brandId, productId: line.productId, budget: 0, lines: 0 };
    row.budget += lineBudget(line, moves).current;
    row.lines += 1;
    rows.set(id, row);
  }
  return [...rows.values()].sort((a, b) => a.id.localeCompare(b.id, DEFAULT_LOCALE));
}

/* ------------------------------------------------------------------ */
/* FR-X8.02 Total budget set-up, and SC-14 allocation to brands        */
/* ------------------------------------------------------------------ */

const SHARE_METRIC = 'marketing_share_of_revenue';
/** The most a total may be as a share of revenue, so a slip of the keyboard is caught. */
export const MAX_TOTAL_PCT = 25;

/** Revenue from the planning model: the top of the M1.1 cascade, with its live targets. */
export function planningRevenue(
  nodes: readonly CascadeNode[],
  overrides: ReadonlyMap<string, number> = new Map(),
): number {
  return resolveCascade([...nodes], overrides).find((n) => n.parentId === null)?.target ?? 0;
}

/** What the cascade asks of one brand, across every unit it sits in. */
export function brandRevenue(
  brandId: string,
  nodes: readonly CascadeNode[],
  overrides: ReadonlyMap<string, number> = new Map(),
): number {
  return sum(
    resolveCascade([...nodes], overrides)
      .filter((n) => n.level === 'brand' && n.refId === brandId)
      .map((n) => n.target),
  );
}

export const totalFromPct = (revenue: number, pct: number): number => roundTo((revenue * pct) / 100, 1000);

/**
 * Report R23. The revenue the standing total was approved against: the latest approved change
 * that names one, otherwise the cascade as seeded. A revenue target imported or edited later
 * moves the planning model, never the approved total, until the CFO approves a change on it.
 */
export function approvedRevenue(changes: readonly TotalChange[], seededRevenue: number): number {
  const approved = changes
    .filter((c) => c.status === 'Approved' && typeof c.revenue === 'number')
    .sort((a, b) => a.id.localeCompare(b.id, DEFAULT_LOCALE));
  return approved[approved.length - 1]?.revenue ?? seededRevenue;
}

export interface StandingTotal {
  /** The revenue the total is approved on. */
  revenue: number;
  /** The planning model's revenue now, with imports and edits. */
  liveRevenue: number;
  pct: number;
  total: number;
}

/** Report R23. The one reading of the approved marketing total: /finance, /budget and planning all ask this. */
export function standingTotal(
  nodes: readonly CascadeNode[],
  overrides: ReadonlyMap<string, number>,
  changes: readonly TotalChange[],
): StandingTotal {
  const revenue = approvedRevenue(changes, planningRevenue(nodes));
  const pct = standingPct(changes);
  return { revenue, liveRevenue: planningRevenue(nodes, overrides), pct, total: totalFromPct(revenue, pct) };
}

/**
 * Report R23. A revenue import that moves the planning model raises a change for the CFO on
 * the same percentage and the new revenue. Null when nothing moves or a change already waits.
 */
export function revenueTotalChange(input: {
  id: string;
  fiscalYear: string;
  changes: readonly TotalChange[];
  standing: StandingTotal;
  /** The planning revenue after the import. */
  revenue: number;
  proposerId: string;
  money: (held: number) => string;
  today?: string;
}): TotalChange | null {
  const { id, fiscalYear, changes, standing, revenue, proposerId, money, today = TODAY } = input;
  if (Math.round(revenue) === Math.round(standing.revenue)) return null;
  if (changes.some((c) => c.status === 'In approval')) return null;
  return {
    id,
    fiscalYear,
    fromPct: standing.pct,
    toPct: standing.pct,
    reason: `Revenue targets imported: planning revenue ${money(standing.revenue)} to ${money(revenue)}, so the total would move from ${money(standing.total)} to ${money(totalFromPct(revenue, standing.pct))}.`,
    status: 'In approval',
    proposedByStakeholderId: proposerId,
    proposedOn: today,
    revenue,
  };
}

/** The standing percentage: the latest approved change. */
export function standingPct(changes: readonly TotalChange[]): number {
  const approved = changes.filter((c) => c.status === 'Approved');
  const ordered = [...approved].sort((a, b) => a.id.localeCompare(b.id, DEFAULT_LOCALE));
  return ordered[ordered.length - 1]?.toPct ?? MARKETING_SHARE_OF_REVENUE * 100;
}

export const NO_BENCHMARK = 'No external benchmark held';

export interface TotalBenchmark {
  pct: number;
  topQuartilePct: number | null;
  /** What the planning model's own share implies for this revenue. */
  amount: number;
  sourceLabel: string;
  external: boolean;
}

/**
 * The pack's own benchmark when it carries one. None of the seeded packs does, as
 * `db.benchmarks` holds channel measures, so the planning model's share stands in and
 * says so.
 */
export function totalBenchmark(benchmarks: readonly Benchmark[], revenue: number): TotalBenchmark {
  const found = benchmarks.find((b) => b.metricKey === SHARE_METRIC);
  if (found) {
    return {
      pct: found.industryMedian,
      topQuartilePct: found.topQuartile,
      amount: totalFromPct(revenue, found.industryMedian),
      sourceLabel: found.sourceLabel,
      external: true,
    };
  }
  return {
    pct: MARKETING_SHARE_OF_REVENUE * 100,
    topQuartilePct: null,
    amount: budgetNeed(revenue),
    /* FIN-015: the planning model's own share is not a benchmark, so none is claimed. */
    sourceLabel: NO_BENCHMARK,
    external: false,
  };
}

export interface CategoryImpact {
  category: BudgetCategory;
  sharePct: number;
  /** What approved lines already hold. */
  held: number;
  before: number;
  after: number;
  change: number;
  /** What the category keeps above its approved lines at the new total. */
  headroom: number;
}

/** FR-X8.02's acceptance check: each category's share of the old total and the new one. */
export function totalImpact(
  beforeTotal: number,
  afterTotal: number,
  lines: readonly BudgetLine[],
  moves: readonly BudgetMove[],
): CategoryImpact[] {
  const held = categoryTotals(lines, moves);
  const weights = BUDGET_CATEGORIES.map((c) => held[c]);
  const shares = percentShares(weights);
  const before = splitExact(beforeTotal, weights);
  const after = splitExact(afterTotal, weights);
  return BUDGET_CATEGORIES.map((category, index) => ({
    category,
    sharePct: shares[index],
    held: held[category],
    before: before[index],
    after: after[index],
    change: after[index] - before[index],
    headroom: after[index] - held[category],
  }));
}

export interface TotalDraft {
  pct: string;
  reason: string;
}

export function validateTotalDraft(
  draft: TotalDraft,
  context: { revenue: number; currentPct: number; allocated: number; open: boolean },
): DraftErrors {
  const errors: DraftErrors = {};
  const pct = Number(draft.pct);
  if (!draft.pct.trim() || !(pct > 0 && pct <= MAX_TOTAL_PCT)) errors.pct = `Enter a percentage above 0 and up to ${MAX_TOTAL_PCT}.`;
  else if (pct === context.currentPct) errors.pct = 'This is the percentage already set.';
  else if (totalFromPct(context.revenue, pct) < context.allocated) {
    errors.pct = 'This total is below what is already allocated to brands. Lower the allocations first.';
  }
  if (!draft.reason.trim()) errors.reason = 'Say why the total should change.';
  if (context.open) errors.open = 'A change to the total is already waiting for the CFO.';
  return errors;
}

export function totalChangeFromDraft(
  draft: TotalDraft,
  context: { id: string; fiscalYear: string; currentPct: number; proposerId: string; today?: string; revenue?: number },
): TotalChange {
  const { id, fiscalYear, currentPct, proposerId, today = TODAY, revenue } = context;
  return {
    ...(revenue !== undefined ? { revenue } : {}),
    id,
    fiscalYear,
    fromPct: currentPct,
    toPct: Number(draft.pct),
    reason: draft.reason.trim(),
    status: 'In approval',
    proposedByStakeholderId: proposerId,
    proposedOn: today,
  };
}

/** `event` (XC-001) comes with a decision; a resubmission routes afresh and names none. */
export type ChangeDecision = { ok: true; patch: Partial<TotalChange>; event?: DecisionEvent } | { ok: false; error: string };

/** The CMO proposes and the CFO decides: approve, send back with a note, or reject. Nothing moves until approved. */
export function decideTotalChange(
  change: TotalChange,
  verdict: 'Approved' | 'Rejected' | 'Changes requested',
  context: { role: AppRole; actorId: string; note: string; today?: string },
): ChangeDecision {
  const { role, actorId, note, today = TODAY } = context;
  if (!canDecideTotal(role)) return { ok: false, error: 'Only the CFO can decide a change to the total.' };
  if (isOwnDecision(actorId, change.proposedByStakeholderId)) return { ok: false, error: OWN_DECISION_REFUSAL };
  if (change.status !== 'In approval') return { ok: false, error: 'This change has already been decided.' };
  if (verdict === 'Rejected' && !note.trim()) return { ok: false, error: 'Give the reason for rejecting this.' };
  if (verdict === 'Changes requested' && !note.trim()) return { ok: false, error: 'Say what needs to change.' };
  return {
    ok: true,
    patch: {
      status: verdict,
      decidedByStakeholderId: actorId,
      decidedOn: today,
      ...(note.trim() ? { note: note.trim() } : {}),
    },
    /* XC-001: the proposer is told (TOTAL_NOTICE_PREFIX's row). */
    event: { notice: TOTAL_NOTICE_PREFIX, kind: 'decided', subjectId: change.id, actorId, outcome: verdict },
  };
}

/**
 * XC-015. The proposer resubmits a change the CFO sent back: the same record with the new
 * percentage and reason, waiting on the CFO again. Only its proposer may.
 */
export function resubmitTotalChange(
  change: TotalChange,
  draft: TotalDraft,
  context: { actorId: string; currentPct: number; today?: string },
): ChangeDecision {
  if (change.status !== 'Changes requested') return { ok: false, error: 'Only a change sent back for changes can be resubmitted.' };
  if (change.proposedByStakeholderId !== context.actorId) return { ok: false, error: 'Only the person who proposed this change resubmits it.' };
  return {
    ok: true,
    patch: {
      fromPct: context.currentPct,
      toPct: Number(draft.pct),
      reason: draft.reason.trim(),
      status: 'In approval',
      proposedOn: context.today ?? TODAY,
      decidedByStakeholderId: undefined,
      decidedOn: undefined,
      note: undefined,
    },
  };
}

/** Illustrative: the pipeline a B2B brand builds for each unit of revenue it must close. */
export const PIPELINE_COVERAGE = 3;

/**
 * Scenario coverage. A B2B budget reads against pipeline, a B2C budget against revenue
 * and promotions, and a mixed brand against both.
 */
export function basisSummary(
  model: BusinessModel,
  allocated: number,
  revenue: number,
  lines: readonly BudgetLine[],
  moves: readonly BudgetMove[],
): string {
  const share = (part: number, whole: number): string => `${(whole > 0 ? (part / whole) * 100 : 0).toFixed(1)}%`;
  const pipeline = `${share(allocated, revenue * PIPELINE_COVERAGE)} of the pipeline target`;
  const budgets = lines.map((l) => ({ basis: l.basis, budget: lineBudget(l, moves).current }));
  const promotion = sum(budgets.filter((l) => l.basis === 'Promotion').map((l) => l.budget));
  const held = `${share(allocated, revenue)} of revenue, ${share(promotion, sum(budgets.map((l) => l.budget)))} of it on promotions`;
  const own = financeModel(model);
  if (own === 'B2B') return `Pipeline-based: ${pipeline}`;
  if (own === 'B2C') return `Revenue share: ${held}`;
  return `Pipeline and revenue share: ${pipeline}, ${held}`;
}

/** What the enterprise has not given any brand. Moves between brands net to nothing. */
export function unassignedPool(total: number, allocations: readonly BrandAllocation[]): number {
  return total - sum(allocations.map((a) => a.amount));
}

/** SC-14. Enterprise-set amounts, in each brand's currency as typed. */
export function validateAllocationDraft(
  draft: Record<string, string>,
  context: {
    total: number;
    positions: readonly BrandPosition[];
    allocations: readonly BrandAllocation[];
    currencyOf: (brandId: string) => string;
  },
): DraftErrors {
  const { total, positions, allocations, currencyOf } = context;
  const errors: DraftErrors = {};
  let next = 0;
  for (const position of positions) {
    const { brandId, approved, allocated } = position;
    const currency = currencyOf(brandId);
    const typed = Number(draft[brandId]);
    if (!(draft[brandId] ?? '').trim() || !(typed >= 0)) {
      errors[brandId] = 'Enter 0 or more.';
      continue;
    }
    const held = heldAmount(typed, currency);
    next += held - allocated + (allocations.find((a) => a.brandId === brandId)?.amount ?? 0);
    if (held < approved) errors[brandId] = `Approved lines already hold ${fmtAmount(approved, currency)}.`;
  }
  if (!hasErrors(errors) && next > total) {
    errors.total = `That allocates ${fmtAmount(next, ENTERPRISE_CURRENCY)} of a ${fmtAmount(total, ENTERPRISE_CURRENCY)} total.`;
  }
  return errors;
}

/* ------------------------------------------------------------------ */
/* Where spend comes from                                              */
/* ------------------------------------------------------------------ */

export interface SpendSources {
  planLines: readonly PlanLine[];
  commitments: readonly Commitment[];
  extract: readonly SapExtractRow[];
  mediaLines: readonly Pick<MediaLine, 'id' | 'campaignId'>[];
  dailyFacts: readonly AdDailyFact[];
  invoices: readonly MediaInvoice[];
  reserveSpends: readonly ReserveSpend[];
  tolerancePct: number;
  currencyOf: (brandId: string) => string;
}

const inPeriod = (date: string, period: string): boolean => period === YEAR_TO_DATE || date.startsWith(period);

const postedOnLine = (lineId: string, period: string, spends: readonly ReserveSpend[]): number =>
  sum(spends.filter((s) => s.lineId === lineId && s.status !== 'Blocked' && inPeriod(s.postedOn, period)).map((s) => s.amount));

const planOf = (line: Pick<BudgetLine, 'planLineId'>, sources: Pick<SpendSources, 'planLines'>): PlanLine | undefined =>
  sources.planLines.find((p) => p.id === line.planLineId);

/** What spend on a line is read from. A page outside /finance can build this much (FIN-010). */
export type SpentSources = Pick<SpendSources, 'planLines' | 'commitments' | 'reserveSpends'>;

/** One reading of actual spend, for the forecast and the reconciliation alike. */
export function actualOf(line: BudgetLine, period: string, sources: SpentSources): number {
  const plan = planOf(line, sources);
  return plan ? actualForPeriod(plan, period) : postedOnLine(line.id, period, sources.reserveSpends);
}

export function sapOf(line: BudgetLine, period: string, sources: SpendSources): number {
  const plan = planOf(line, sources);
  return plan ? sapForPeriod([...sources.extract], plan.id, period) : postedOnLine(line.id, period, sources.reserveSpends);
}

export function committedOf(line: Pick<BudgetLine, 'planLineId'>, sources: Pick<SpendSources, 'commitments'>): number {
  return sum(sources.commitments.filter((c) => c.planLineId === line.planLineId).map((c) => c.amount));
}

/** What a line cannot give up: money already spent or promised to a supplier. */
export function spentOf(line: BudgetLine, sources: SpentSources): number {
  return Math.max(actualOf(line, YEAR_TO_DATE, sources), committedOf(line, sources));
}

/* ------------------------------------------------------------------ */
/* FR-X8.03 Forecast                                                   */
/* ------------------------------------------------------------------ */

/** The fiscal year's twelve months. */
export function fiscalMonths(today: string = TODAY): string[] {
  const year = today.slice(0, 4);
  return Array.from({ length: 12 }, (_, index) => `${year}-${pad(index + 1, 2)}`);
}

export function openMonths(today: string = TODAY): string[] {
  const closed = closedPeriods(today);
  return fiscalMonths(today).filter((m) => !closed.includes(m));
}

export interface ForecastCell {
  period: string;
  forecast: number;
  /** Null until the month closes. */
  actual: number | null;
  variance: number | null;
  closed: boolean;
}

export interface ForecastLine {
  id: string;
  line: BudgetLine;
  cells: ForecastCell[];
  /** Closed months at actual, open months at forecast. */
  outlook: number;
  budget: number;
  variance: number;
  variancePct: number | null;
}

/**
 * A closed month reads its actual. Its variance is actual less what was forecast. A
 * draft holds no forecast, whatever is stored for it.
 */
export function forecastLine(
  line: BudgetLine,
  row: Pick<ForecastRow, 'months'> | undefined,
  moves: readonly BudgetMove[],
  sources: SpendSources,
  today: string = TODAY,
): ForecastLine {
  const closed = closedPeriods(today);
  const held = holdsSpend(line) ? row : undefined;
  const cells = fiscalMonths(today).map((period): ForecastCell => {
    const forecast = held?.months[period] ?? 0;
    if (!closed.includes(period)) return { period, forecast, actual: null, variance: null, closed: false };
    const actual = actualOf(line, period, sources);
    return { period, forecast, actual, variance: actual - forecast, closed: true };
  });
  const outlook = sum(cells.map((c) => c.actual ?? c.forecast));
  const budget = lineBudget(line, moves).current;
  const { amount, pct } = varianceOf(budget, outlook);
  return { id: line.id, line, cells, outlook, budget, variance: amount, variancePct: pct };
}

export interface ForecastTotal {
  cells: ForecastCell[];
  outlook: number;
  budget: number;
  variance: number;
  variancePct: number | null;
}

/**
 * FR-X8.03's acceptance check. The one place a forecast is added up: the total row,
 * the chart and the KPI tile all read this, so none can drift from the lines.
 */
export function forecastTotal(lines: readonly ForecastLine[], today: string = TODAY): ForecastTotal {
  const closed = closedPeriods(today);
  const cells = fiscalMonths(today).map((period, index): ForecastCell => {
    const isClosed = closed.includes(period);
    const at = lines.map((l) => l.cells[index]);
    const forecast = sum(at.map((c) => c.forecast));
    const actual = isClosed ? sum(at.map((c) => c.actual ?? 0)) : null;
    return { period, forecast, actual, variance: actual === null ? null : actual - forecast, closed: isClosed };
  });
  const outlook = sum(lines.map((l) => l.outlook));
  const budget = sum(lines.map((l) => l.budget));
  const { amount, pct } = varianceOf(budget, outlook);
  return { cells, outlook, budget, variance: amount, variancePct: pct };
}

/**
 * True when the total, read across the months and down the lines, is the same figure.
 * Held amounts carry cents, so the two readings may differ by float rounding alone.
 */
export function forecastBalances(total: ForecastTotal, lines: readonly ForecastLine[]): boolean {
  const same = (a: number, b: number): boolean => Math.abs(a - b) < 0.005;
  return same(total.outlook, sum(lines.map((l) => l.outlook))) && same(total.outlook, sum(total.cells.map((c) => c.actual ?? c.forecast)));
}

/** A new line starts with its budget spread over the months still open. */
export function defaultForecastRow(line: Pick<BudgetLine, 'id' | 'amount'>, today: string = TODAY): ForecastRow {
  const open = openMonths(today);
  const parts = splitExact(line.amount, open.map(() => 1), 100);
  return { id: `FCT-${line.id}`, lineId: line.id, months: Object.fromEntries(open.map((m, i) => [m, parts[i]])) };
}

/** Given its line, a forecast on a draft is refused. */
export function validateForecastDraft(draft: Record<string, string>, line?: Pick<BudgetLine, 'status'>): DraftErrors {
  const errors: DraftErrors = {};
  if (line && !holdsSpend(line)) errors.line = UNAPPROVED_FORECAST_ERROR;
  for (const [period, text] of Object.entries(draft)) {
    if (!text.trim() || !(Number(text) >= 0)) errors[period] = 'Enter 0 or more.';
  }
  return errors;
}

/** Only an open month can be changed: a closed one keeps what was forecast for it. */
export function forecastPatch(
  row: Pick<ForecastRow, 'months'>,
  draft: Record<string, string>,
  currency: string,
  today: string = TODAY,
): Pick<ForecastRow, 'months'> {
  const months = { ...row.months };
  for (const period of openMonths(today)) {
    if (draft[period] !== undefined) months[period] = heldAmount(Number(draft[period]), currency);
  }
  return { months };
}

/* ------------------------------------------------------------------ */
/* FR-X8.04 Reallocation rules, and SC-14 between brands               */
/* ------------------------------------------------------------------ */

export const RULE_CATEGORIES: readonly RuleCategory[] = ['Any', ...BUDGET_CATEGORIES];
export const RULE_SCOPES: readonly RuleScope[] = ['Any', 'Within a brand', 'Between brands'];

const matches = (rule: RuleCategory, category: BudgetCategory | ''): boolean => rule === 'Any' || rule === category;

/** The most specific active rule wins, so a ban on one category beats a general rule. */
export function ruleForMove(
  source: Pick<BudgetLine, 'brandId' | 'category'>,
  target: Pick<BudgetLine, 'brandId' | 'category'>,
  rules: readonly ReallocationRule[],
): ReallocationRule | undefined {
  const scope: RuleScope = source.brandId === target.brandId ? 'Within a brand' : 'Between brands';
  const specificity = (r: ReallocationRule): number =>
    Number(r.from !== 'Any') + Number(r.to !== 'Any') + Number(r.scope !== 'Any');
  return rules
    .filter((r) => r.active && (r.scope === 'Any' || r.scope === scope) && matches(r.from, source.category) && matches(r.to, target.category))
    .sort((a, b) => specificity(b) - specificity(a) || a.id.localeCompare(b.id, DEFAULT_LOCALE))[0];
}

/**
 * Gap noted 7 Dec (U-62). A pool allocation on /programs reads the approval limit of the rule
 * that would carry it as Budget governance holds it now (edited, added or turned off), not the
 * seeded figure. Pool money has no line category, so only a rule open to any category applies;
 * with none, or one that forbids the move, the seeded limit stands.
 */
export function poolAllocationLimit(
  rules: readonly ReallocationRule[],
  pair: { sourceBrandId: string; targetBrandId: string },
  seeded: number,
): number {
  const target = pair.targetBrandId || pair.sourceBrandId;
  const rule = ruleForMove({ brandId: pair.sourceBrandId, category: '' }, { brandId: target, category: '' }, rules);
  return rule?.allowed ? rule.limit : seeded;
}

export function ruleIsOpen(rule: Pick<ReallocationRule, 'openFrom' | 'openTo'>, today: string = TODAY): boolean {
  const month = today.slice(0, 7);
  return rule.openFrom <= month && month <= rule.openTo;
}

/** What a source line can give: its budget, less money spent and moves already waiting. */
export function lineAvailable(
  line: BudgetLine,
  moves: readonly BudgetMove[],
  sources: SpentSources,
  excludeMoveId?: string,
): number {
  const waiting = moves.filter((m) => m.status === 'In approval' && m.sourceLineId === line.id && m.id !== excludeMoveId);
  return lineBudget(line, moves).current - spentOf(line, sources) - sum(waiting.map((m) => m.amount));
}

/* ------------------------------------------------------------------ */
/* FIN-010 Cancelled campaigns release their approved budget           */
/* ------------------------------------------------------------------ */

export const RELEASE_PENDING_LABEL = 'Campaign cancelled — release pending';
export const RELEASED_LABEL = 'Campaign cancelled — released to the pool';
/** Who releases it: the CFO, or the finance analyst who is told of the cancellation. */
export const RELEASE_ROLES: readonly AppRole[] = [CFO_APPROVER_ROLE, 'Finance Analyst'];
export const canReleaseCancelled = (role: AppRole): boolean => RELEASE_ROLES.includes(role);

export interface CancelledRelease {
  status: 'Pending' | 'Released';
  /** As held. */
  amount: number;
}

/**
 * FIN-010. An approved line whose campaign is cancelled proposes to release what it has
 * not spent or promised. Until someone decides it the line reads "release pending";
 * after, it reads as released. Null for any other line, or when nothing is left.
 */
export function cancelledRelease(
  line: BudgetLine,
  campaigns: readonly Pick<Campaign, 'id' | 'status'>[],
  moves: readonly BudgetMove[],
  sources: SpentSources,
): CancelledRelease | null {
  if (line.release) return { status: 'Released', amount: line.release.amount };
  if (!line.campaignId || line.status !== 'Approved') return null;
  if (campaigns.find((c) => c.id === line.campaignId)?.status !== 'Cancelled') return null;
  const amount = cents(lineAvailable(line, moves, sources));
  return amount > 0 ? { status: 'Pending', amount } : null;
}

export type ReleaseDecision =
  | { ok: true; patch: Pick<BudgetLine, 'release'>; entry: PoolRelease }
  | { ok: false; error: string };

/** FIN-010. The release, decided: the line gives the money up and the pool records it. */
export function releaseCancelledLine(
  line: BudgetLine,
  context: {
    role: AppRole;
    actorId: string;
    campaigns: readonly Pick<Campaign, 'id' | 'status'>[];
    moves: readonly BudgetMove[];
    sources: SpentSources;
    pool: readonly PoolEntry[];
    today?: string;
  },
): ReleaseDecision {
  const { role, actorId, campaigns, moves, sources, pool, today = TODAY } = context;
  if (!canReleaseCancelled(role)) {
    return { ok: false, error: `Releasing a cancelled campaign’s budget sits with the ${RELEASE_ROLES.join(' or the ')} role.` };
  }
  const state = cancelledRelease(line, campaigns, moves, sources);
  if (!state) return { ok: false, error: 'This line has no cancelled budget to release.' };
  if (state.status === 'Released') return { ok: false, error: 'This budget has already been released to the pool.' };
  const entry: PoolRelease = {
    id: nextPoolId([...pool], 'REL'),
    kind: 'Release',
    sourceBrandId: line.brandId,
    programId: '',
    decisionId: '',
    campaignId: line.campaignId,
    lineId: line.id,
    amount: state.amount,
    recordedOn: today,
    recordedByStakeholderId: actorId,
  };
  return {
    ok: true,
    patch: { release: { amount: state.amount, decidedByStakeholderId: actorId, decidedOn: today, poolEntryId: entry.id } },
    entry,
  };
}

/** Deterministic, so a repeat cancellation never writes the same notice twice. */
export const releaseNoticeId = (lineId: string, recipientId: string): string => `NTF-REL-${lineId}-${recipientId}`;

/**
 * FIN-010. The finance analysts who hold the brand are told at the moment of cancelling:
 * "<campaign> was cancelled; €44,444 is pending release to the pool." The actor is not.
 */
export function cancelledReleaseNotices(input: {
  campaign: Pick<Campaign, 'id' | 'name' | 'brandId'>;
  lineId: string;
  amount: number;
  currency: string;
  people: readonly Pick<Stakeholder, 'id' | 'role' | 'brandIds'>[];
  actorId: string;
  at: string;
}): Notification[] {
  const { campaign, lineId, amount, currency, people, actorId, at } = input;
  const message = `${campaign.name} was cancelled; ${fmtAmount(amount, currency)} is pending release to the pool.`;
  return people
    .filter((p) => p.role === 'Finance Analyst' && p.brandIds.includes(campaign.brandId) && p.id !== actorId)
    .map((p) => ({
      id: releaseNoticeId(lineId, p.id),
      recipientStakeholderId: p.id,
      notifKind: 'approval-due',
      subjectEntity: 'Budget',
      subjectId: lineId,
      message,
      read: false,
      at,
      createdAt: at,
      updatedAt: at,
    }));
}

export interface MoveDraft {
  sourceLineId: string;
  targetLineId: string;
  amount: string;
  reason: string;
}

export const EMPTY_MOVE_DRAFT: MoveDraft = { sourceLineId: '', targetLineId: '', amount: '', reason: '' };

export interface MoveContext {
  lines: readonly BudgetLine[];
  moves: readonly BudgetMove[];
  rules: readonly ReallocationRule[];
  sources: SpendSources;
  today?: string;
  /** The move being resubmitted, which does not count against itself. */
  excludeMoveId?: string;
}

/**
 * Report R22. Moves are capped and gated on what moves together, not one at a time: every
 * applied move between the same source and target brands in the same period (the
 * month it was proposed in) counts toward the CFO limit, and every move off the same line in
 * the period counts toward the rule's share cap. Splitting a move changes neither.
 */
/* A move that applied counts; one still waiting is gated on its own and holds its money already (`lineAvailable`). */
const liveMove = (m: Pick<BudgetMove, 'status'>): boolean => m.status === 'Applied';

export function relatedMoveTotal(
  moves: readonly BudgetMove[],
  pair: Pick<BudgetMove, 'sourceBrandId' | 'targetBrandId'>,
  on: string,
  excludeMoveId?: string,
): number {
  const period = on.slice(0, 7);
  return sum(
    moves
      .filter((m) => m.id !== excludeMoveId && liveMove(m) && m.sourceBrandId === pair.sourceBrandId && m.targetBrandId === pair.targetBrandId && m.proposedOn.slice(0, 7) === period)
      .map((m) => m.amount),
  );
}

/** Report R22. What already left one line in the period, toward the rule's share cap. */
export function movedOffLine(moves: readonly BudgetMove[], lineId: string, on: string, excludeMoveId?: string): number {
  const period = on.slice(0, 7);
  return sum(moves.filter((m) => m.id !== excludeMoveId && liveMove(m) && m.sourceLineId === lineId && m.proposedOn.slice(0, 7) === period).map((m) => m.amount));
}

export interface MoveVerdict {
  errors: DraftErrors;
  rule?: ReallocationRule;
  /** Empty means the move applies at once. */
  gates: PoolGate[];
  /** The amount as held. */
  amount: number;
  /** Report R22. Related moves of the period the CFO limit reads with this one, held. */
  related?: number;
}

/** Only approved lines can give or take. A draft has nothing to move yet. */
export function movableLines(lines: readonly BudgetLine[]): BudgetLine[] {
  return lines.filter((l) => l.status === 'Approved');
}

/** FR-X8.04's rule check. The gates come from M9.2, so a limit reads the same in both. */
export function moveVerdict(draft: MoveDraft, context: MoveContext): MoveVerdict {
  const { lines, moves, rules, sources, today = TODAY, excludeMoveId } = context;
  const errors: DraftErrors = {};
  const source = lines.find((l) => l.id === draft.sourceLineId);
  const target = lines.find((l) => l.id === draft.targetLineId);
  if (!source) errors.sourceLineId = 'Choose the line the money leaves.';
  if (!target) errors.targetLineId = 'Choose the line the money joins.';
  if (source && target && source.id === target.id) errors.targetLineId = 'Choose a different line.';
  if (!draft.reason.trim()) errors.reason = 'Say why this money should move.';

  const currency = source ? sources.currencyOf(source.brandId) : ENTERPRISE_CURRENCY;
  const typed = Number(draft.amount);
  const amount = heldAmount(typed, currency);
  if (!draft.amount.trim() || !(typed > 0)) errors.amount = 'Enter an amount above zero.';
  if (!source || !target || errors.targetLineId) return { errors, gates: [], amount };

  if (source.status !== 'Approved' || target.status !== 'Approved') {
    errors.rule = 'Only approved lines can give or take budget.';
    return { errors, gates: [], amount };
  }
  const rule = ruleForMove(source, target, rules);
  if (!rule) errors.rule = 'No rule allows a move between these lines.';
  else if (!rule.allowed) errors.rule = `${rule.name}: ${rule.note}`;
  else if (!ruleIsOpen(rule, today)) errors.rule = `${rule.name} is open from ${rule.openFrom} to ${rule.openTo} only.`;
  if (!rule || errors.rule) return { errors, rule, gates: [], amount };

  const movedAlready = movedOffLine(moves, source.id, today, excludeMoveId);
  if (!errors.amount) {
    const available = lineAvailable(source, moves, sources, excludeMoveId);
    const capped = lineBudget(source, moves).current * (rule.maxSharePct / 100);
    if (amount > available) errors.amount = `This line can give ${fmtAmount(Math.max(available, 0), currency)}.`;
    else if (amount + movedAlready > capped) {
      errors.amount = movedAlready > 0
        ? `${rule.name} moves at most ${rule.maxSharePct.toFixed(1)}% of a line in a month, ${fmtAmount(capped, currency)} here, and ${fmtAmount(movedAlready, currency)} has moved off it already.`
        : `${rule.name} moves at most ${rule.maxSharePct.toFixed(1)}% of a line at once, ${fmtAmount(capped, currency)} here.`;
    }
  }
  /* Report R22: the CFO limit reads this move with the related moves of the period. */
  const related = relatedMoveTotal(moves, { sourceBrandId: source.brandId, targetBrandId: target.brandId }, today, excludeMoveId);
  const gates = approvalsRequired(
    { amount: amount + related, sourceBrandId: source.brandId, targetBrandId: target.brandId },
    rule.limit,
  );
  return { errors, rule, gates, amount, related };
}

/** With no gate the move applies at once. Otherwise nothing changes until the last approval. */
export function moveFromDraft(
  draft: MoveDraft,
  verdict: MoveVerdict,
  context: { id: string; lines: readonly BudgetLine[]; proposerId: string; today?: string },
): BudgetMove {
  const { id, lines, proposerId, today = TODAY } = context;
  const brandOf = (lineId: string): string => lines.find((l) => l.id === lineId)?.brandId ?? '';
  const pending = verdict.gates.length > 0;
  return {
    id,
    sourceLineId: draft.sourceLineId,
    targetLineId: draft.targetLineId,
    sourceBrandId: brandOf(draft.sourceLineId),
    targetBrandId: brandOf(draft.targetLineId),
    amount: verdict.amount,
    reason: draft.reason.trim(),
    ruleId: verdict.rule?.id ?? '',
    status: pending ? 'In approval' : 'Applied',
    approvals: verdict.gates.map((gate) => ({ gate, status: 'Pending' as GateStatus })),
    proposedOn: today,
    proposedByStakeholderId: proposerId,
    ...(pending ? {} : { appliedOn: today }),
  };
}

export type MoveDecision = { ok: true; patch: Partial<BudgetMove>; event?: DecisionEvent } | { ok: false; error: string };

/**
 * Report R20. Why a pending move can no longer be approved under its rule as it stands now,
 * or null. Turning a rule off does not reject a move already waiting: it is re-read here,
 * and the approver rejects it or sends it back to be proposed under a rule that allows it.
 */
export function pendingMoveRuleBlock(
  move: Pick<BudgetMove, 'ruleId' | 'amount' | 'sourceBrandId' | 'targetBrandId' | 'approvals'>,
  rules: readonly ReallocationRule[],
): string | null {
  const rule = rules.find((r) => r.id === move.ruleId);
  if (!rule) return null;
  if (!rule.active || !rule.allowed) {
    const why = rule.offReason ? ` (${rule.offReason})` : '';
    return `${rule.name} was turned off${why}, so this move can no longer be applied. Reject it or send it back.`;
  }
  const missing = approvalsRequired(move, rule.limit).filter((gate) => !move.approvals.some((a) => a.gate === gate));
  return missing.length > 0 ? `${rule.name} now needs ${missing.join(' and ')} approval for this move. Send it back so it is proposed again.` : null;
}

/** Report R20. Why this rule change cannot be saved, or null: turning a rule off says why. */
export function ruleToggleProblem(rule: Pick<ReallocationRule, 'active'>, reason: string): string | null {
  return rule.active ? reasonProblem(reason, true) : null;
}

/** Report R20. Turning a rule on or off, with who did it and why, so the trail says both. */
export function ruleTogglePatch(
  rule: Pick<ReallocationRule, 'active'>,
  actorId: string,
  reason: string,
  today: string = TODAY,
): Partial<ReallocationRule> {
  return rule.active
    ? { active: false, offReason: reason.trim(), changedByStakeholderId: actorId, changedOn: today }
    : { active: true, offReason: '', changedByStakeholderId: actorId, changedOn: today };
}

/** One gate, one decision. The money moves only when the last pending gate is approved. */
export function decideMoveGate(
  move: BudgetMove,
  gate: PoolGate,
  verdict: 'Approved' | 'Rejected' | 'Changes requested',
  context: {
    role: AppRole;
    actorId: string;
    note: string;
    lines: readonly BudgetLine[];
    moves: readonly BudgetMove[];
    sources: SpendSources;
    /** Report R20. The rules as they stand now; a move whose rule was turned off is not applied. */
    rules?: readonly ReallocationRule[];
    today?: string;
  },
): MoveDecision {
  const { role, actorId, note, lines, moves, sources, rules, today = TODAY } = context;
  /* XC-001: a decided move tells the proposer, both line owners and finance (MOVE_DECIDED_PREFIX's
     row); a gate signed with another still pending asks the next decider (MOVE_ASK_PREFIX's). */
  const told = (outcome: string, waiting = false): DecisionEvent =>
    ({ notice: waiting ? MOVE_ASK_PREFIX : MOVE_DECIDED_PREFIX, kind: waiting ? 'waiting' : 'decided', subjectId: move.id, actorId, outcome });
  if (!canDecideMoveGate(role, gate)) {
    const who = gate === 'CFO' ? CFO_ROLE : ENTERPRISE_MOVE_ROLES.join(' or ');
    return { ok: false, error: `${gate === 'CFO' ? 'CFO' : 'Enterprise'} approval sits with the ${who} role.` };
  }
  if (isOwnDecision(actorId, move.proposedByStakeholderId)) return { ok: false, error: OWN_DECISION_REFUSAL };
  if (move.status !== 'In approval' || !move.approvals.some((a) => a.gate === gate && a.status === 'Pending')) {
    return { ok: false, error: 'This approval has already been decided.' };
  }
  /* Report R20: whoever decided one gate of this move leaves the other to someone else. */
  const twice = otherGateDecidedBy(move.approvals, gate, actorId);
  if (twice) return { ok: false, error: twice };
  /* Report R20: a pending move is read against its rule as it stands now, not as it stood when proposed. */
  const stale = verdict === 'Approved' && rules ? pendingMoveRuleBlock(move, rules) : null;
  if (stale) return { ok: false, error: stale };
  if (verdict === 'Rejected' && !note.trim()) return { ok: false, error: 'Give the reason for rejecting this.' };
  if (verdict === 'Changes requested') {
    if (!note.trim()) return { ok: false, error: 'Say what needs to change.' };
    /* XC-015: nothing moves, the gate stays open, and the proposer edits and resubmits. */
    return { ok: true, patch: { status: 'Changes requested', decisionNote: note.trim(), decidedByStakeholderId: actorId }, event: told(verdict) };
  }
  const approvals = move.approvals.map((a) =>
    a.gate === gate
      ? { ...a, status: verdict, decidedByStakeholderId: actorId, decidedOn: today, ...(note.trim() ? { note: note.trim() } : {}) }
      : a,
  );
  if (verdict === 'Rejected') return { ok: true, patch: { approvals, status: 'Rejected', decisionNote: note.trim(), decidedByStakeholderId: actorId }, event: told(verdict) };
  const done = approvals.every((a) => a.status === 'Approved');
  if (!done) return { ok: true, patch: { approvals }, event: told('Signed', true) };
  const source = lines.find((l) => l.id === move.sourceLineId);
  if (!source || lineAvailable(source, moves, sources, move.id) < move.amount) {
    return { ok: false, error: 'The source line no longer has this much to give.' };
  }
  return { ok: true, patch: { approvals, status: 'Applied', appliedOn: today, decidedByStakeholderId: actorId }, event: told('Approved') };
}

/**
 * XC-015. The proposer resubmits a move the CFO sent back: the same record, with the values
 * as edited, routed afresh. Only its proposer may, and only while changes are requested.
 */
export function resubmitMove(
  move: BudgetMove,
  draft: MoveDraft,
  verdict: MoveVerdict,
  context: { actorId: string; lines: readonly BudgetLine[]; today?: string },
): MoveDecision {
  if (move.status !== 'Changes requested') return { ok: false, error: 'Only a move sent back for changes can be resubmitted.' };
  if (move.proposedByStakeholderId !== context.actorId) return { ok: false, error: 'Only the person who proposed this move resubmits it.' };
  if (hasErrors(verdict.errors)) return { ok: false, error: Object.values(verdict.errors).find(Boolean) as string };
  const fresh = moveFromDraft(draft, verdict, { id: move.id, lines: context.lines, proposerId: move.proposedByStakeholderId, today: context.today });
  return { ok: true, patch: { ...fresh, decisionNote: undefined, decidedByStakeholderId: undefined } };
}

/* ------------------------------------------------------------------ */
/* WF-005 notices                                                      */
/* ------------------------------------------------------------------ */

/** A move waiting on the CFO opens Reallocation for the CFO; a decided one for everyone it touches. */
export const MOVE_ASK_PREFIX = 'NTF-MOV-ASK-';
export const MOVE_DECIDED_PREFIX = 'NTF-MOV-DEC-';
/** A change to the total opens Total and allocation. */
export const TOTAL_NOTICE_PREFIX = 'NTF-TCH-';

type NoticePerson = Pick<Stakeholder, 'id' | 'role' | 'name' | 'brandIds'>;

const narrowest = <T extends NoticePerson>(people: readonly T[], role: AppRole, brandId?: string): T | undefined =>
  people
    .filter((p) => p.role === role && (!brandId || p.brandIds.includes(brandId)))
    .reduce<T | undefined>((best, p) => (!best || p.brandIds.length < best.brandIds.length ? p : best), undefined);

function freshId(base: string, existing: ReadonlySet<string>): string {
  if (!existing.has(base)) return base;
  let n = 2;
  while (existing.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

function financeNotice(id: string, to: string, subjectId: string, message: string, at: string, kind: Notification['notifKind']): Notification {
  return { id, recipientStakeholderId: to, notifKind: kind, subjectEntity: 'Budget', subjectId, message, read: false, at, createdAt: at, updatedAt: at };
}

export interface MoveNoticeContext {
  people: readonly NoticePerson[];
  lines: readonly BudgetLine[];
  /** Held money, as the source brand reads it. */
  money: (held: number, brandId: string) => string;
  limit: number;
  existingIds: ReadonlySet<string>;
  at?: string;
}

/** Why a move waits on the CFO, as the row and the notice say it: "between brands" or "above €51,354". */
export function moveCfoReason(move: Pick<BudgetMove, 'amount' | 'sourceBrandId' | 'targetBrandId'>, limit: number, money: (held: number) => string): string {
  return move.sourceBrandId !== move.targetBrandId ? 'between brands' : `above ${money(limit)}`;
}

/**
 * WF-005 step 1. A move that waits on the CFO reaches the CFO: "Chief Marketing Officer,
 * Meridian asks you to approve move MOV-004: €50,000 from Sparkle Dish Multi-buy Season —
 * India to Glow Pure Lightweight Serum Launch — India (CFO approval: between brands)."
 */
export function moveProposedNotices(move: BudgetMove, ctx: MoveNoticeContext): Notification[] {
  if (move.status !== 'In approval' || !move.approvals.some((a) => a.gate === 'CFO' && a.status === 'Pending')) return [];
  const at = ctx.at ?? DEMO_NOW_ISO;
  const cfo = narrowest(ctx.people, CFO_APPROVER_ROLE);
  if (!cfo || cfo.id === move.proposedByStakeholderId) return [];
  const proposer = ctx.people.find((p) => p.id === move.proposedByStakeholderId)?.name ?? 'A budget owner';
  const name = (id: string) => ctx.lines.find((l) => l.id === id)?.name ?? id;
  const amount = ctx.money(move.amount, move.sourceBrandId);
  const why = moveCfoReason(move, ctx.limit, (held) => ctx.money(held, move.sourceBrandId));
  return [financeNotice(
    freshId(`${MOVE_ASK_PREFIX}${move.id}-${cfo.id}`, ctx.existingIds), cfo.id, move.id,
    `${proposer} asks you to approve move ${move.id}: ${amount} from ${name(move.sourceLineId)} to ${name(move.targetLineId)} (CFO approval: ${why}).`,
    at, 'approval-due',
  )];
}

/**
 * WF-005 step 2. The CFO's decision reaches the proposer, both lines' owners, each brand's
 * Brand Manager and the Finance Analyst: "MOV-004 was approved by Chief Executive, Meridian
 * Consumer Group and applied: €50,000 moved." / "MOV-004 needs changes: <note>. Nothing
 * moved." / "MOV-006 was rejected by Chief Executive, Meridian Consumer Group: <reason>.
 * Nothing moved." An approval that leaves a gate open tells no one yet.
 */
export function moveDecidedNotices(move: BudgetMove, actorId: string, ctx: MoveNoticeContext): Notification[] {
  if (!['Applied', 'Rejected', 'Changes requested'].includes(move.status)) return [];
  const at = ctx.at ?? DEMO_NOW_ISO;
  const actor = ctx.people.find((p) => p.id === actorId)?.name ?? 'The CFO';
  const amount = ctx.money(move.amount, move.sourceBrandId);
  const note = (move.decisionNote ?? '').replace(/[.\s]+$/, '');
  const message =
    move.status === 'Applied'
      ? `${move.id} was approved by ${actor} and applied: ${amount} moved.`
      : move.status === 'Changes requested'
        ? `${move.id} needs changes: ${note}. Nothing moved.`
        : `${move.id} was rejected by ${actor}: ${note}. Nothing moved.`;
  const lineOwner = (id: string) => ctx.lines.find((l) => l.id === id)?.ownerStakeholderId;
  const recipients = [
    move.proposedByStakeholderId,
    lineOwner(move.sourceLineId),
    lineOwner(move.targetLineId),
    narrowest(ctx.people, 'Brand Manager', move.sourceBrandId)?.id,
    narrowest(ctx.people, 'Brand Manager', move.targetBrandId)?.id,
    narrowest(ctx.people, 'Finance Analyst')?.id,
  ];
  return [...new Set(recipients)]
    .filter((id): id is string => Boolean(id) && id !== actorId)
    .map((id) => financeNotice(freshId(`${MOVE_DECIDED_PREFIX}${move.id}-${id}`, ctx.existingIds), id, move.id, message, at, 'assignment'));
}

/**
 * WF-005 step 5. A proposed change to the total reaches the CFO ("Chief Marketing Officer,
 * Meridian asks you to raise the marketing budget from 8.0% to 8.5% of revenue (€3,876,751
 * to €4,119,514)."), and the decision reaches the proposer, with the CFO's note on a
 * rejection.
 */
export function totalChangeNotices(
  change: TotalChange,
  event: 'proposed' | 'decided',
  ctx: { people: readonly NoticePerson[]; revenue: number; money: (held: number) => string; existingIds: ReadonlySet<string>; actorId: string; at?: string },
): Notification[] {
  const at = ctx.at ?? DEMO_NOW_ISO;
  const pct = (value: number) => `${value.toFixed(1)}%`;
  if (event === 'proposed') {
    const cfo = narrowest(ctx.people, CFO_APPROVER_ROLE);
    if (!cfo || cfo.id === ctx.actorId) return [];
    const proposer = ctx.people.find((p) => p.id === change.proposedByStakeholderId)?.name ?? 'The CMO';
    /* Report R23: a change names the revenue it would stand on, which may differ from today's. */
    const from = totalFromPct(ctx.revenue, change.fromPct);
    const to = totalFromPct(change.revenue ?? ctx.revenue, change.toPct);
    const verb = to >= from ? 'raise' : 'lower';
    return [financeNotice(
      freshId(`${TOTAL_NOTICE_PREFIX}${change.id}-${cfo.id}`, ctx.existingIds), cfo.id, change.id,
      change.fromPct === change.toPct
        ? `${proposer} asks you to ${verb} the marketing budget from ${ctx.money(from)} to ${ctx.money(to)}: revenue targets moved, at ${pct(change.toPct)} of revenue.`
        : `${proposer} asks you to ${verb} the marketing budget from ${pct(change.fromPct)} to ${pct(change.toPct)} of revenue (${ctx.money(from)} to ${ctx.money(to)}).`,
      at, 'approval-due',
    )];
  }
  const to = change.proposedByStakeholderId;
  if (!to || to === ctx.actorId || change.status === 'In approval') return [];
  const decider = ctx.people.find((p) => p.id === change.decidedByStakeholderId)?.name ?? 'the CFO';
  const message = change.status === 'Approved'
    ? `Your budget change ${change.id} was approved: the total is now ${ctx.money(totalFromPct(change.revenue ?? ctx.revenue, change.toPct))}.`
    : change.status === 'Changes requested'
      ? `Your budget change ${change.id} needs changes: ${(change.note ?? '').replace(/[.\s]+$/, '')}. The total stands.`
      : `Your budget change ${change.id} was rejected by ${decider}${change.note ? `: ${change.note}` : '.'}`;
  return [financeNotice(freshId(`${TOTAL_NOTICE_PREFIX}${change.id}-${to}`, ctx.existingIds), to, change.id, message, at, 'assignment')];
}

export function moveInScope(move: BudgetMove, lines: readonly BudgetLine[], scope: ProgramScope): boolean {
  return lines.some((l) => (l.id === move.sourceLineId || l.id === move.targetLineId) && budgetLineInScope(l, scope));
}

export interface RuleDraft {
  name: string;
  from: RuleCategory;
  to: RuleCategory;
  scope: RuleScope;
  allowed: boolean;
  openFrom: string;
  openTo: string;
  maxSharePct: string;
  limit: string;
  note: string;
}

export function emptyRuleDraft(today: string = TODAY): RuleDraft {
  const months = fiscalMonths(today);
  return {
    name: '',
    from: 'Any',
    to: 'Any',
    scope: 'Within a brand',
    allowed: true,
    openFrom: months[0],
    openTo: months[months.length - 1],
    maxSharePct: '50',
    limit: '',
    note: '',
  };
}

export function draftFromRule(rule: ReallocationRule): RuleDraft {
  return { ...rule, maxSharePct: String(rule.maxSharePct), limit: String(Math.round(amountIn(rule.limit, ENTERPRISE_CURRENCY))) };
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export function validateRuleDraft(draft: RuleDraft): DraftErrors {
  const errors: DraftErrors = {};
  const share = Number(draft.maxSharePct);
  const limit = Number(draft.limit);
  if (!draft.name.trim()) errors.name = 'Name this rule.';
  if (!MONTH.test(draft.openFrom)) errors.openFrom = 'Enter a month as YYYY-MM.';
  if (!MONTH.test(draft.openTo)) errors.openTo = 'Enter a month as YYYY-MM.';
  else if (!errors.openFrom && draft.openFrom > draft.openTo) errors.openTo = 'The rule must close after it opens.';
  if (!draft.note.trim()) errors.note = 'Say what this rule is for.';
  if (draft.allowed) {
    if (!draft.maxSharePct.trim() || !(share > 0 && share <= 100)) errors.maxSharePct = 'Enter a share above 0 and up to 100.';
    if (!draft.limit.trim() || !(limit > 0)) errors.limit = 'Enter an approval limit above zero.';
  }
  return errors;
}

export function ruleFromDraft(draft: RuleDraft, id: string, active = true): ReallocationRule {
  return {
    id,
    name: draft.name.trim(),
    from: draft.from,
    to: draft.to,
    scope: draft.scope,
    allowed: draft.allowed,
    openFrom: draft.openFrom,
    openTo: draft.openTo,
    maxSharePct: Number(draft.maxSharePct) || 0,
    limit: heldAmount(Number(draft.limit) || 0, ENTERPRISE_CURRENCY),
    active,
    note: draft.note.trim(),
  };
}

/** What each changed brand's stored amount becomes, keeping applied moves out of it. */
export function allocationPatches(
  draft: Record<string, string>,
  context: {
    positions: readonly BrandPosition[];
    allocations: readonly BrandAllocation[];
    currencyOf: (brandId: string) => string;
  },
): { brandId: string; amount: number }[] {
  const { positions, allocations, currencyOf } = context;
  return positions.flatMap(({ brandId, allocated }) => {
    const base = allocations.find((a) => a.brandId === brandId)?.amount ?? 0;
    const amount = cents(heldAmount(Number(draft[brandId]), currencyOf(brandId)) - allocated + base);
    return Math.abs(amount - base) < 0.5 ? [] : [{ brandId, amount }];
  });
}

/* ------------------------------------------------------------------ */
/* FR-X8.05 Spend tracking                                             */
/* ------------------------------------------------------------------ */

export interface SpendRow {
  id: string;
  line: BudgetLine;
  /** Committed in SAP. */
  purchaseOrders: number;
  /** Committed on the media platforms. */
  mediaBookings: number;
  committed: number;
  /** Delivered spend the media platforms report for the period. */
  media: number;
  reconciliation: Reconciliation;
  flagged: boolean;
  /** Committed on a line that is not approved, which should be nothing. */
  unapproved: number;
}

const mediaLinesOf = (line: Pick<BudgetLine, 'campaignId'>, sources: Pick<SpendSources, 'mediaLines'>) =>
  line.campaignId ? sources.mediaLines.filter((m) => m.campaignId === line.campaignId) : [];

/** M7.3 reports in the brand's currency, so this converts on the way in. */
export function mediaDelivered(line: BudgetLine, period: string, sources: SpendSources): number {
  const ids = new Set(mediaLinesOf(line, sources).map((m) => m.id));
  const days = sources.dailyFacts.filter((f) => ids.has(f.lineId) && inPeriod(f.date, period));
  return cents(toEnterpriseCurrency(sum(days.map((f) => f.spend)), sources.currencyOf(line.brandId)));
}

/** One line for one month, or for the year to date, through M1.2's own reconciliation. */
export function spendRow(line: BudgetLine, period: string, sources: SpendSources): SpendRow {
  const plan = planOf(line, sources);
  const media = mediaDelivered(line, period, sources);
  if (plan) {
    const row = budgetRow(plan, [...sources.commitments], [...sources.extract], period, sources.tolerancePct);
    return {
      id: line.id,
      line,
      purchaseOrders: row.purchaseOrders,
      mediaBookings: row.mediaBookings,
      committed: row.committed,
      media,
      reconciliation: row.reconciliation,
      flagged: !row.reconciliation.withinTolerance,
      unapproved: holdsSpend(line) ? 0 : row.committed,
    };
  }
  const reconciliation = reconcile(actualOf(line, period, sources), sapOf(line, period, sources), sources.tolerancePct);
  return {
    id: line.id,
    line,
    purchaseOrders: 0,
    mediaBookings: 0,
    committed: 0,
    media,
    reconciliation,
    flagged: !reconciliation.withinTolerance,
    unapproved: 0,
  };
}

export interface InvoiceRow {
  id: string;
  invoice: MediaInvoice;
  line: BudgetLine;
  amount: number;
  delivered: number;
  differencePct: number;
  /** Above tolerance and not yet reviewed. */
  flagged: boolean;
}

/** M7.3's bills, each against the budget line its campaign sits on. */
export function invoiceRows(lines: readonly BudgetLine[], sources: SpendSources): InvoiceRow[] {
  return sources.invoices.flatMap((invoice) => {
    const campaignId = sources.mediaLines.find((m) => m.id === invoice.lineId)?.campaignId;
    const line = campaignId ? lines.find((l) => l.campaignId === campaignId) : undefined;
    if (!line) return [];
    const check = invoiceCheck(invoice, sources.dailyFacts);
    const currency = sources.currencyOf(line.brandId);
    return [
      {
        id: invoice.id,
        invoice,
        line,
        amount: heldAmount(invoice.amount, currency),
        delivered: heldAmount(check.delivered, currency),
        differencePct: check.differencePct,
        flagged: check.aboveTolerance && invoice.status !== 'Reviewed',
      },
    ];
  });
}

export interface LineFlags {
  /** Closed months where actuals and SAP differ above tolerance. */
  unreconciledMonths: string[];
  invoiceIds: string[];
  flagged: boolean;
}

/** FR-X8.05's acceptance check, read on the budget line itself. */
export function lineFlags(line: BudgetLine, sources: SpendSources, today: string = TODAY): LineFlags {
  const unreconciledMonths = closedPeriods(today).filter((period) => spendRow(line, period, sources).flagged);
  const invoiceIds = invoiceRows([line], sources).filter((r) => r.flagged).map((r) => r.id);
  return { unreconciledMonths, invoiceIds, flagged: unreconciledMonths.length > 0 || invoiceIds.length > 0 };
}

export type ReconciliationState = 'Reconciled' | 'Unreconciled' | 'Not run';

export interface ReconciliationMonth {
  id: string;
  period: string;
  state: ReconciliationState;
  flaggedLineIds: string[];
  run?: ReconciliationRun;
}

/** Monthly close. A live difference outranks a clean run, so a flag cannot be signed away. */
export function reconciliationMonths(
  lines: readonly BudgetLine[],
  runs: readonly ReconciliationRun[],
  sources: SpendSources,
  today: string = TODAY,
): ReconciliationMonth[] {
  return closedPeriods(today).map((period) => {
    const flaggedLineIds = lines.filter((l) => spendRow(l, period, sources).flagged).map((l) => l.id);
    const run = runs.find((r) => r.period === period);
    const state: ReconciliationState = flaggedLineIds.length > 0 ? 'Unreconciled' : run ? 'Reconciled' : 'Not run';
    return { id: period, period, state, flaggedLineIds, ...(run ? { run } : {}) };
  });
}

export function reconciliationRun(
  period: string,
  lines: readonly BudgetLine[],
  sources: SpendSources,
  context: { id: string; actorId: string; today?: string },
): ReconciliationRun {
  const { id, actorId, today = TODAY } = context;
  return {
    id,
    period,
    runOn: today,
    runByStakeholderId: actorId,
    tolerancePct: sources.tolerancePct,
    linesChecked: lines.length,
    flaggedLineIds: lines.filter((l) => spendRow(l, period, sources).flagged).map((l) => l.id),
  };
}

/* ------------------------------------------------------------------ */
/* FR-X8.06 Reserve tracking                                           */
/* ------------------------------------------------------------------ */

export interface ReserveInput {
  lines: readonly BudgetLine[];
  moves: readonly BudgetMove[];
  tests: readonly LoopTest[];
  spends: readonly ReserveSpend[];
  pool: PoolEntry[];
  directionOf: (kpiId: string) => KpiDefinition['direction'];
}

export interface ReservePosition {
  brandId: string;
  /** Approved reserve lines plus money the pool has applied to the reserve. */
  budget: number;
  fromLines: number;
  fromPool: number;
  used: number;
  committed: number;
  remaining: number;
  hitRatePct: number | null;
}

const OPEN_TEST: readonly LoopTest['status'][] = ['Planned', 'Running'];

const postedToTest = (testId: string, spends: readonly ReserveSpend[]): number =>
  sum(spends.filter((s) => s.testId === testId && s.status === 'Posted').map((s) => s.amount));

/** What a test may still draw: its reserve amount less what has posted to it. */
export function testAllowance(test: Pick<LoopTest, 'id' | 'reserveAmount'>, spends: readonly ReserveSpend[]): number {
  return Math.max(0, test.reserveAmount - postedToTest(test.id, spends));
}

/** Used is what has posted. Committed is what open tests may still draw. A blocked posting is neither. */
export function reservePosition(brandId: string, input: ReserveInput): ReservePosition {
  const { lines, moves, tests, spends, pool, directionOf } = input;
  const own = tests.filter((t) => t.brandId === brandId);
  const fromLines = sum(
    lines
      .filter((l) => l.brandId === brandId && l.category === 'Reserve' && l.status === 'Approved')
      .map((l) => lineBudget(l, moves).current),
  );
  const fromPool = testReserveAllocated(pool, brandId);
  const used = sum(spends.filter((s) => s.brandId === brandId && s.status === 'Posted').map((s) => s.amount));
  const committed = sum(own.filter((t) => OPEN_TEST.includes(t.status)).map((t) => testAllowance(t, spends)));
  const budget = fromLines + fromPool;
  return { brandId, budget, fromLines, fromPool, used, committed, remaining: budget - used - committed, hitRatePct: hitRate(own, directionOf) };
}

export function reserveTotals(
  positions: readonly ReservePosition[],
  tests: readonly LoopTest[],
  directionOf: ReserveInput['directionOf'],
): Omit<ReservePosition, 'brandId'> {
  const add = (pick: (p: ReservePosition) => number): number => sum(positions.map(pick));
  return {
    budget: add((p) => p.budget),
    fromLines: add((p) => p.fromLines),
    fromPool: add((p) => p.fromPool),
    used: add((p) => p.used),
    committed: add((p) => p.committed),
    remaining: add((p) => p.remaining),
    hitRatePct: hitRate(tests, directionOf),
  };
}

/** A test can take spend while it has allowance left. */
export function reserveTestOptions(
  brandId: string,
  tests: readonly LoopTest[],
  spends: readonly ReserveSpend[],
): LoopTest[] {
  return tests.filter((t) => t.brandId === brandId && testAllowance(t, spends) > 0);
}

export interface ReserveSpendDraft {
  brandId: string;
  testId: string;
  amount: string;
  description: string;
  reference: string;
}

export const EMPTY_RESERVE_DRAFT: ReserveSpendDraft = { brandId: '', testId: '', amount: '', description: '', reference: '' };

export const NO_TEST_ERROR = 'Spend from the reserve needs a linked test, so this is blocked.';

/** FR-X8.06's acceptance check. With no linked test, nothing posts. */
export function validateReserveSpend(
  draft: ReserveSpendDraft,
  context: { tests: readonly LoopTest[]; spends: readonly ReserveSpend[]; lines: readonly BudgetLine[]; currency: string },
): DraftErrors {
  const { tests, spends, lines, currency } = context;
  const errors: DraftErrors = {};
  if (!draft.brandId) errors.brandId = 'Choose a brand.';
  else if (!lines.some((l) => l.brandId === draft.brandId && l.category === 'Reserve' && l.status === 'Approved')) {
    errors.brandId = 'This brand has no approved reserve line.';
  }
  const test = tests.find((t) => t.id === draft.testId);
  if (!draft.testId) errors.testId = NO_TEST_ERROR;
  else if (!test || test.brandId !== draft.brandId) errors.testId = 'Link a test on this brand.';
  const typed = Number(draft.amount);
  if (!draft.amount.trim() || !(typed > 0)) errors.amount = 'Enter an amount above zero.';
  else if (test && heldAmount(typed, currency) > testAllowance(test, spends)) {
    errors.amount = `This test can draw ${fmtAmount(testAllowance(test, spends), currency)}.`;
  }
  if (!draft.description.trim()) errors.description = 'Say what this spend is for.';
  return errors;
}

export function reserveSpendFromDraft(
  draft: ReserveSpendDraft,
  context: { id: string; lines: readonly BudgetLine[]; currency: string; today?: string },
): ReserveSpend {
  const { id, lines, currency, today = TODAY } = context;
  const line = lines.find((l) => l.brandId === draft.brandId && l.category === 'Reserve' && l.status === 'Approved');
  return {
    id,
    brandId: draft.brandId,
    lineId: line?.id ?? '',
    testId: draft.testId,
    amount: heldAmount(Number(draft.amount), currency),
    description: draft.description.trim(),
    reference: draft.reference.trim(),
    postedOn: today,
    status: 'Posted',
  };
}

export type SpendDecision = { ok: true; patch: Partial<ReserveSpend> } | { ok: false; error: string };

/** A held-back posting posts once it has a test on its brand with room for it. */
export function linkReserveTest(
  spend: ReserveSpend,
  testId: string,
  context: { tests: readonly LoopTest[]; spends: readonly ReserveSpend[]; currency: string; today?: string },
): SpendDecision {
  const { tests, spends, currency, today = TODAY } = context;
  if (spend.status !== 'Blocked') return { ok: false, error: 'Only a blocked posting needs a test.' };
  if (!testId) return { ok: false, error: NO_TEST_ERROR };
  const test = tests.find((t) => t.id === testId);
  if (!test || test.brandId !== spend.brandId) return { ok: false, error: 'Link a test on this brand.' };
  if (spend.amount > testAllowance(test, spends)) {
    return { ok: false, error: `This test can draw ${fmtAmount(testAllowance(test, spends), currency)}.` };
  }
  return { ok: true, patch: { testId, status: 'Posted', postedOn: today } };
}

/**
 * FIN-021. Finance recodes a blocked posting to an approved budget line of the same brand
 * that is not a reserve line: it leaves the reserve and counts as spend on that line.
 */
export function recodeReservePosting(
  spend: ReserveSpend,
  lineId: string,
  context: { role: AppRole; actorId: string; lines: readonly BudgetLine[]; note: string; today?: string },
): SpendDecision {
  const { role, actorId, lines, note, today = TODAY } = context;
  if (!canSettleReservePosting(role)) return { ok: false, error: 'Only the Marketing Finance Analyst recodes a blocked posting.' };
  if (spend.status !== 'Blocked') return { ok: false, error: 'Only a blocked posting is recoded.' };
  const line = lines.find((l) => l.id === lineId);
  if (!line || !recodeTargets(spend, lines).includes(line)) return { ok: false, error: 'Choose an approved line on this brand.' };
  if (!note.trim()) return { ok: false, error: 'Say why it is recoded.' };
  return { ok: true, patch: { lineId, status: 'Recoded', postedOn: today, settledByStakeholderId: actorId, settledOn: today, settleNote: note.trim() } };
}

/** The lines a blocked posting can be recoded to: its brand's approved lines outside the reserve. */
export const recodeTargets = (spend: Pick<ReserveSpend, 'brandId'>, lines: readonly BudgetLine[]): BudgetLine[] =>
  lines.filter((l) => l.brandId === spend.brandId && l.status === 'Approved' && l.category !== 'Reserve' && l.category !== '');

/** FIN-021. Bell items for blocked reserve postings route to the reserve tab. */
export const RESERVE_POSTING_PREFIX = 'NTF-RSP-';

/**
 * FIN-021. A blocked posting tells its brand's Brand Manager once: "RSP-006 €1,774 was
 * blocked: no linked test; finance needs the test or a line." Settling it tells them again.
 */
export function reservePostingNotices(
  spends: readonly ReserveSpend[],
  ctx: { people: readonly NoticePerson[]; money: (held: number, brandId: string) => string; lines: readonly BudgetLine[]; existingIds: ReadonlySet<string>; at?: string },
): Notification[] {
  const at = ctx.at ?? DEMO_NOW_ISO;
  const out: Notification[] = [];
  for (const spend of spends) {
    const manager = narrowest(ctx.people, 'Brand Manager', spend.brandId);
    if (!manager) continue;
    const amount = ctx.money(spend.amount, spend.brandId);
    const blocked = `${RESERVE_POSTING_PREFIX}BLK-${spend.id}-${manager.id}`;
    if (spend.status === 'Blocked' && !ctx.existingIds.has(blocked)) {
      out.push(financeNotice(blocked, manager.id, spend.id, `${spend.id} ${amount} was blocked: no linked test; finance needs the test or a line.`, at, 'approval-due'));
    }
    const settled = `${RESERVE_POSTING_PREFIX}SET-${spend.id}-${manager.id}`;
    if (spend.settledByStakeholderId && !ctx.existingIds.has(settled)) {
      const by = ctx.people.find((p) => p.id === spend.settledByStakeholderId)?.name ?? 'Finance';
      const where = spend.status === 'Recoded'
        ? `recoded to ${ctx.lines.find((l) => l.id === spend.lineId)?.name ?? spend.lineId}`
        : 'linked to its test and posted';
      out.push(financeNotice(settled, manager.id, spend.id, `${spend.id} ${amount} was ${where} by ${by}${spend.settleNote ? `: ${spend.settleNote}` : ''}.`, at, 'assignment'));
    }
  }
  return out;
}

/** M5.1's split, by channel: the test reserve the channel plan sets aside for a brand. */
export function channelReserve(
  brandId: string,
  input: {
    lines: readonly ChannelLine[];
    channels: readonly ChannelRegisterEntry[];
    splits: readonly ChannelSplit[];
    limits: readonly ReserveLimit[];
    signoffs: readonly ChannelSignoff[];
  },
): ChannelBudgetRow[] {
  const { lines, channels, splits, limits, signoffs } = input;
  return channelBudgetRows({
    lines: lines.filter((l) => l.brandId === brandId),
    brandId,
    channels,
    splits,
    limit: limits.find((l) => l.brandId === brandId)?.amount ?? 0,
    signoffs,
  }).filter((row) => row.parts.test > 0);
}

/* ------------------------------------------------------------------ */
/* Tiles                                                               */
/* ------------------------------------------------------------------ */

export interface FinanceTileInput {
  fiscalYear: string;
  /** Null when the viewer holds a single brand's view and the figure spans others. */
  total: number | null;
  pct: number;
  benchmark: Pick<TotalBenchmark, 'pct' | 'amount'> & { external?: boolean };
  approved: number;
  /** FIN-014: what of `approved` is the test reserve, and how many lines wait in draft. */
  approvedReserve?: number;
  drafts?: number;
  /** What the brands in scope have been given. */
  allocated: number;
  flaggedLines: number;
  forecast: Pick<ForecastTotal, 'outlook' | 'budget' | 'variance' | 'variancePct'>;
  reserve: Pick<ReservePosition, 'budget' | 'remaining' | 'hitRatePct'>;
  currency: string;
  lastSyncAt: string | null;
}

/** Each tile carries its definition, period, last refresh and source label. */
export function financeTiles(input: FinanceTileInput): GovernedTileView[] {
  const { fiscalYear, total, pct, benchmark, approved, approvedReserve = 0, drafts = 0, allocated, flaggedLines, forecast, reserve, currency, lastSyncAt } = input;
  const flaggedText = flaggedLines === 0 ? 'no lines flagged' : `${flaggedLines} flagged above tolerance`;
  const base = {
    trend: null,
    confidence: 'Modelled' as const,
    periodLabel: fiscalYear,
    lastRefreshAt: lastSyncAt ?? DEMO_NOW_ISO,
    stale: false,
  };
  const money = (value: number) => ({ valueText: fmtAmount(value, currency), valueHint: amountHint(value, currency) });
  return [
    {
      ...base,
      name: 'Total budget',
      definition: 'The enterprise marketing budget for the year, set as a percentage of revenue from the planning model.',
      formula: 'revenue x percentage of revenue',
      /* FIN-015: without an external benchmark the tile states none and sets no target. */
      unitLabel: benchmark.external === false ? `${pct.toFixed(1)}% of revenue; ${NO_BENCHMARK.toLowerCase()}` : `${pct.toFixed(1)}% of revenue, benchmark ${benchmark.pct.toFixed(1)}%`,
      status: 'On track',
      sourceLabel: 'Planning model, seeded',
      ...(total === null
        ? { valueText: MASKED_FIELD, masked: true }
        : { ...money(total), ...(benchmark.external === false ? {} : { targetText: fmtAmount(benchmark.amount, currency) }) }),
    },
    {
      ...base,
      name: 'Approved lines',
      definition: 'Budget held by approved lines in this scope, after applied moves. A pending move does not change it.',
      formula: 'sum of line budgets, approved lines only',
      /* FIN-014: what the figure covers, and what its target is. */
      unitLabel: `includes ${fmtAmount(approvedReserve, currency)} test reserve; ${drafts} ${drafts === 1 ? 'request' : 'requests'} in draft; ${flaggedText}`,
      status: flaggedLines === 0 ? 'On track' : 'Off track',
      sourceLabel: 'Simulated SAP extract',
      targetText: fmtAmount(allocated, currency),
      targetLabel: `of ${fmtAmount(allocated, currency)} allocated to brands`,
      ...money(approved),
    },
    {
      ...base,
      name: 'Forecast outlook',
      definition: 'Closed months at actual and open months at forecast, summed across every line in this scope.',
      formula: 'sum of each line’s closed actuals and open forecast',
      unitLabel: `${forecast.variance > 0 ? '+' : ''}${(forecast.variancePct ?? 0).toFixed(1)}% against budget`,
      status: forecast.variance > 0 ? 'At risk' : 'On track',
      sourceLabel: 'Seeded forecast, simulated actuals',
      targetText: fmtAmount(forecast.budget, currency),
      ...money(forecast.outlook),
    },
    {
      ...base,
      name: 'Test reserve remaining',
      definition: 'The test reserve less what has posted and what open tests may still draw.',
      formula: 'reserve - used - committed',
      unitLabel: `Hit rate ${reserve.hitRatePct === null ? 'no data' : `${reserve.hitRatePct.toFixed(1)}%`}`,
      status: reserve.remaining < 0 ? 'Off track' : 'On track',
      sourceLabel: 'Tests from Experiments',
      targetText: fmtAmount(reserve.budget, currency),
      ...money(reserve.remaining),
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

const FISCAL_YEAR = `FY${TODAY.slice(0, 4)}`;
/** The annual budget round: proposed on 5 January, set on the 12th. */
const SET_ON = demoYearDate(1, 12);

/** A brand's reserve keeps this much above the tests already approved against it. */
const RESERVE_COVER = 1.1;

function holderOf(db: SeedDB, role: AppRole): string {
  return db.stakeholders.find((s) => s.role === role)?.id ?? db.stakeholders[0].id;
}

/** The brand's budget owner, else any budget owner, and never the CMO who must decide. */
const moveProposerOf = (db: SeedDB) => (brandId: string): string => {
  const owners = db.stakeholders.filter((s) => s.role === BUDGET_OWNER_ROLE);
  const someoneElse = db.stakeholders.find((s) => s.role !== PROPOSER_ROLE && s.role !== CFO_APPROVER_ROLE);
  return (owners.find((s) => s.brandIds.includes(brandId)) ?? owners[0] ?? someoneElse ?? db.stakeholders[0]).id;
};

/** The register channel a campaign spends most through. */
function leadChannel(
  campaignId: string,
  db: SeedDB,
  register: readonly ChannelRegisterEntry[],
): ChannelRegisterEntry | undefined {
  const spend = new Map<string, number>();
  for (const activity of db.campaignActivities.filter((a) => a.campaignId === campaignId)) {
    spend.set(activity.channelId, (spend.get(activity.channelId) ?? 0) + Math.max(activity.spendAllocated, 1));
  }
  const ordered = [...spend.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], DEFAULT_LOCALE));
  return ordered.map(([id]) => register.find((c) => c.channelId === id)).find(Boolean);
}

/** The unit a brand answers to most, from the cascade. */
function leadUnit(brandId: string, db: SeedDB, edb: EnterpriseDB): string {
  const nodes = edb.cascadeNodes.filter((n) => n.level === 'brand' && n.refId === brandId);
  const top = [...nodes].sort((a, b) => b.target - a.target)[0];
  const parent = edb.cascadeNodes.find((n) => n.id === top?.parentId);
  return parent?.refId ?? db.businessUnits[0].id;
}

interface PlanLineContext {
  pack: DemoPackId;
  db: SeedDB;
  edb: EnterpriseDB;
  channels: ReturnType<typeof getChannelCreativeSeed>['channels'];
  splits: ReturnType<typeof getChannelsSeed>['splits'];
  cmoId: string;
  cfoId: string;
}

/** One rule for the finance line an M1.2 plan line stands on, seeded or raised at runtime. */
function planBudgetLine(plan: PlanLine, request: Pick<IntakeRequest, 'channelKind' | 'ownerStakeholderId'> | undefined, id: string, ctx: PlanLineContext): BudgetLine {
  const { db, edb, channels, splits, cmoId, cfoId } = ctx;
  const campaign = db.campaigns.find((c) => c.id === plan.campaignId);
  const model = businessModelOf(plan.brandId, edb);
  const offered = selectableChannels(channels, model);
  const channel =
    (campaign && leadChannel(campaign.id, db, channels)) ??
    offered.find((c) => c.kind === request?.channelKind) ??
    offered[0];
  const split = splits.find((s) => s.brandId === plan.brandId && s.channelId === channel?.id);
  return {
    id,
    name: plan.name,
    source: 'Plan',
    planLineId: plan.id,
    ...(plan.campaignId ? { campaignId: plan.campaignId } : {}),
    brandId: plan.brandId,
    productId: edb.campaignProducts.find((link) => link.id === plan.campaignId)?.productId ?? '',
    businessUnitId: plan.businessUnitId ?? leadUnit(plan.brandId, db, edb),
    regionIds: plan.regionIds,
    channelId: channel?.id ?? '',
    category: seededCategory(campaign?.campaignType, split ?? defaultSplit(channel?.peso ?? '')),
    basis: budgetBasis(financeModel(model, ctx.pack), campaign?.campaignType),
    amount: plan.planned,
    status: plan.budgetApproved ? 'Approved' : 'Draft',
    ownerStakeholderId: campaign?.ownerStakeholderId ?? request?.ownerStakeholderId ?? cmoId,
    approverStakeholderId: plan.budgetApproved ? cfoId : '',
    approvedOn: plan.budgetApproved ? SET_ON : '',
  };
}

function planLineContext(pack: DemoPackId): PlanLineContext {
  const db = getPackDB(pack);
  return {
    pack,
    db,
    edb: getEnterpriseDB(pack),
    channels: getChannelCreativeSeed(pack).channels,
    splits: getChannelsSeed(pack).splits,
    cmoId: holderOf(db, PROPOSER_ROLE),
    cfoId: holderOf(db, CFO_APPROVER_ROLE),
  };
}

/**
 * FIN-007 and WF-001. The CMO's approval puts a request in the annual plan, and its plan
 * line becomes a Draft finance line "Awaiting finance" on Budget structure at once: same
 * brand, unit, channel and amount, owned by the request's owner. Null when the plan line
 * already has one, so approving twice never budgets it twice.
 */
export function financeLineForPlanLine(
  plan: PlanLine,
  request: Pick<IntakeRequest, 'channelKind' | 'ownerStakeholderId'> | undefined,
  existing: readonly BudgetLine[],
  pack: DemoPackId = activeDemoPackId(),
): BudgetLine | null {
  if (existing.some((l) => l.planLineId === plan.id)) return null;
  return planBudgetLine(plan, request, nextFinanceId('BGL', existing), planLineContext(pack));
}

/**
 * PLAN-001 and WF-001: the finance line's own reason a plan line cannot be funded yet, read
 * the same on /planning and /finance. A line with no category counts in no category total.
 */
export function planLineFinanceBlock(line: Pick<BudgetLine, 'category'> | undefined): string | null {
  return line && line.category === '' ? 'Choose a category first: a budget line without one cannot be approved.' : null;
}

function buildLines(pack: DemoPackId, db: SeedDB, edb: EnterpriseDB): BudgetLine[] {
  const { planLines } = getPlanningSeed(pack);
  const { lines: channelLines, limits, signoffs } = getChannelsSeed(pack);
  const ctx = planLineContext(pack);
  const { channels, splits, cmoId, cfoId } = ctx;
  const { tests } = getLoopSeed(pack);

  const planned = planLines.map((plan, index): BudgetLine =>
    planBudgetLine(plan, edb.intakeRequests.find((r) => r.id === plan.requestId), `BGL-${pad(index + 1)}`, ctx),
  );

  /* A draft that repeats an approved line is the same work budgeted twice, so it is
     not seeded. The rest are numbered in order. */
  const fromPlan = planned
    .filter((line) => line.status === 'Approved' || !repeatedLine(line, planned))
    .map((line, index) => ({ ...line, id: `BGL-${pad(index + 1)}` }));

  /* FR-X8.01: the first draft has no category, so the block shows on every pack. */
  const draft = fromPlan.find((l) => l.status === 'Draft');
  if (draft) draft.category = '';

  const reserves = db.brands.map((brand, index): BudgetLine => {
    const currency = edb.brandProfiles.find((b) => b.brandId === brand.id)?.reportingCurrency ?? ENTERPRISE_CURRENCY;
    const rows = channelReserve(brand.id, { lines: channelLines, channels, splits, limits, signoffs });
    const fromSplit = toEnterpriseCurrency(sum(rows.map((r) => r.parts.test)), currency);
    /* The split sets the reserve, topped up where tests are already approved beyond it. */
    const drawn = sum(tests.filter((t) => t.brandId === brand.id).map((t) => t.reserveAmount)) * RESERVE_COVER;
    return {
      id: `BGL-${pad(fromPlan.length + index + 1)}`,
      name: `Test reserve, ${brand.name}`,
      source: 'Reserve',
      brandId: brand.id,
      productId: '',
      businessUnitId: leadUnit(brand.id, db, edb),
      regionIds: [],
      channelId: '',
      category: 'Reserve',
      basis: budgetBasis(financeModel(businessModelOf(brand.id, edb), pack), undefined),
      amount: roundTo(Math.max(fromSplit, drawn), 100),
      status: 'Approved',
      ownerStakeholderId: cmoId,
      approverStakeholderId: cfoId,
      approvedOn: SET_ON,
    };
  });
  return [...fromPlan, ...reserves];
}

/** Each brand gets what its lines hold. The rest stays with the enterprise. */
function buildAllocations(db: SeedDB, lines: readonly BudgetLine[], cfoId: string): BrandAllocation[] {
  return db.brands.map((brand) => ({
    id: `ALL-${brand.id}`,
    brandId: brand.id,
    amount: Math.ceil(sum(lines.filter((l) => l.brandId === brand.id).map((l) => l.amount)) / 1000) * 1000,
    setByStakeholderId: cfoId,
    setOn: SET_ON,
  }));
}

/**
 * The planning model's share, raised only as far as the reserve needs it to go. The
 * reserve sits on top of the business unit budgets, so a pack can land above benchmark.
 */
function seededPct(revenue: number, allocations: readonly BrandAllocation[]): number {
  const needed = (sum(allocations.map((a) => a.amount)) / revenue) * 100;
  return Math.max(MARKETING_SHARE_OF_REVENUE * 100, Math.ceil(needed * 10 - 1e-6) / 10);
}

function buildForecast(lines: readonly BudgetLine[], sources: SpendSources, tests: readonly LoopTest[], planLines: readonly PlanLine[]): ForecastRow[] {
  const closed = closedPeriods();
  const open = openMonths();
  /* A draft holds no forecast until it is approved. */
  return lines.filter(holdsSpend).map((line) => {
    const plan = planLines.find((p) => p.id === line.planLineId);
    const spent = actualOf(line, YEAR_TO_DATE, sources);
    const rest = plan
      ? Math.max(plan.forecast - spent, 0)
      : sum(tests.filter((t) => t.brandId === line.brandId && OPEN_TEST.includes(t.status)).map((t) => testAllowance(t, sources.reserveSpends)));
    const parts = splitExact(rest, open.map((m) => 1 + stableFraction(`${line.id}-${m}`)), 100);
    const months: Record<string, number> = {};
    /* A closed month keeps a forecast near what landed, so variance has something to read. */
    for (const period of closed) {
      const actual = actualOf(line, period, sources);
      if (actual > 0) months[period] = roundTo(actual * (0.95 + 0.1 * stableFraction(`${line.id}-${period}-f`)), 100);
    }
    open.forEach((period, index) => {
      months[period] = parts[index];
    });
    return { id: `FCT-${line.id}`, lineId: line.id, months };
  });
}

function buildRules(limit: number): ReallocationRule[] {
  const months = fiscalMonths();
  const openTo = months[months.length - 2];
  return [
    {
      id: 'RUL-001',
      name: 'Reserve stays with tests',
      from: 'Reserve',
      to: 'Any',
      scope: 'Any',
      allowed: false,
      openFrom: months[0],
      openTo: months[months.length - 1],
      maxSharePct: 0,
      limit: 0,
      active: true,
      note: 'Money in the test reserve funds linked tests and cannot move to another line.',
    },
    {
      id: 'RUL-002',
      name: 'Within a brand',
      from: 'Any',
      to: 'Any',
      scope: 'Within a brand',
      allowed: true,
      openFrom: months[0],
      openTo,
      maxSharePct: 50,
      limit,
      active: true,
      note: 'Budget owners move money between their own lines until the year-end freeze. Above the limit it goes to the CFO.',
    },
    {
      id: 'RUL-003',
      name: 'Between brands',
      from: 'Any',
      to: 'Any',
      scope: 'Between brands',
      allowed: true,
      openFrom: months[0],
      openTo,
      maxSharePct: 30,
      limit,
      active: true,
      note: 'Any move between two brands needs the CFO, whatever its size.',
    },
  ];
}

function seedMove(
  id: string,
  source: BudgetLine,
  target: BudgetLine,
  amount: number,
  rule: ReallocationRule,
  context: { reason: string; proposerId: string; proposedOn: string; approverId?: string },
): BudgetMove {
  const gates = approvalsRequired({ amount, sourceBrandId: source.brandId, targetBrandId: target.brandId }, rule.limit);
  const pending = gates.length > 0;
  return {
    id,
    sourceLineId: source.id,
    targetLineId: target.id,
    sourceBrandId: source.brandId,
    targetBrandId: target.brandId,
    amount,
    reason: context.reason,
    ruleId: rule.id,
    status: pending ? 'In approval' : 'Applied',
    approvals: gates.map((gate) => ({ gate, status: 'Pending' as GateStatus })),
    proposedOn: context.proposedOn,
    proposedByStakeholderId: context.proposerId,
    ...(pending ? {} : { appliedOn: context.proposedOn }),
  };
}

/**
 * One applied move, one above the limit and one between brands, both waiting on the CFO.
 * A budget owner proposes them, because the CMO could not approve a move of their own.
 */
function buildMoves(
  lines: readonly BudgetLine[],
  rules: readonly ReallocationRule[],
  sources: SpendSources,
  limit: number,
  proposerOf: (brandId: string) => string,
): BudgetMove[] {
  const within = rules.find((r) => r.id === 'RUL-002') as ReallocationRule;
  const between = rules.find((r) => r.id === 'RUL-003') as ReallocationRule;
  const open = lines.filter((l) => l.status === 'Approved' && l.category !== 'Reserve');
  const moves: BudgetMove[] = [];
  const room = (line: BudgetLine): number => lineAvailable(line, moves, sources);
  const byRoom = (): BudgetLine[] => [...open].sort((a, b) => room(b) - room(a) || a.id.localeCompare(b.id, DEFAULT_LOCALE));
  const partner = (line: BudgetLine, sameBrand: boolean): BudgetLine | undefined =>
    open.find((l) => l.id !== line.id && (l.brandId === line.brandId) === sameBrand);

  const large = byRoom().find((l) => partner(l, true));
  const largeTarget = large && partner(large, true);
  if (large && largeTarget) {
    moves.push(
      seedMove('MOV-002', large, largeTarget, roundTo(limit * 1.25, 1000), within, {
        reason: `${largeTarget.name} is pacing ahead of plan, and ${large.name} has room to give.`,
        proposerId: proposerOf(large.brandId),
        proposedOn: demoDate(-3),
      }),
    );
  }
  const crossing = byRoom().find((l) => l.brandId !== large?.brandId);
  const crossingTarget = crossing && open.find((l) => l.brandId !== crossing.brandId && l.brandId !== large?.brandId);
  if (crossing && crossingTarget) {
    moves.push(
      seedMove('MOV-003', crossing, crossingTarget, roundTo(limit * 0.6, 1000), between, {
        reason: `${crossingTarget.name} has the stronger case this half, so ${crossing.name} offers part of its budget.`,
        proposerId: proposerOf(crossing.brandId),
        proposedOn: demoDate(-2),
      }),
    );
  }
  const small = byRoom().find((l) => l.id !== large?.id && partner(l, true));
  const smallTarget = small && partner(small, true);
  if (small && smallTarget) {
    moves.unshift(
      seedMove('MOV-001', small, smallTarget, roundTo(limit * 0.25, 1000), within, {
        reason: `A small top-up for ${smallTarget.name} from savings on ${small.name}.`,
        proposerId: proposerOf(small.brandId),
        proposedOn: demoDate(-30),
      }),
    );
  }
  return moves;
}

/** Each finished test has drawn its reserve, a running test half of it, a planned test none. */
function buildReserveSpends(
  lines: readonly BudgetLine[],
  tests: readonly LoopTest[],
): ReserveSpend[] {
  const lineOf = (brandId: string): string => lines.find((l) => l.brandId === brandId && l.category === 'Reserve')?.id ?? '';
  const spends: ReserveSpend[] = [];
  tests.forEach((test) => {
    if (test.reserveAmount <= 0 || test.status === 'Planned') return;
    const running = test.status === 'Running';
    spends.push({
      id: `RSP-${pad(spends.length + 1)}`,
      brandId: test.brandId,
      lineId: lineOf(test.brandId),
      testId: test.id,
      amount: running ? roundTo(test.reserveAmount / 2, 100) : test.reserveAmount,
      description: `Delivery of ${test.name}`,
      reference: `51${pad(700_000 + spends.length, 8)}`,
      postedOn: running || test.endDate > TODAY ? demoDate(-16) : test.endDate,
      status: 'Posted',
    });
  });
  /* FR-X8.06: a posting that arrived with no test. It waits, and it counts in nothing. */
  const open = tests.find((t) => OPEN_TEST.includes(t.status) && testAllowance(t, spends) > 0) ?? tests[0];
  if (open) {
    spends.push({
      id: `RSP-${pad(spends.length + 1)}`,
      brandId: open.brandId,
      lineId: lineOf(open.brandId),
      testId: '',
      amount: Math.max(100, roundTo(testAllowance(open, spends) / 4, 100)),
      description: 'Supplier invoice coded to the reserve with no test reference',
      reference: `51${pad(709_000 + spends.length, 8)}`,
      postedOn: demoDate(-6),
      status: 'Blocked',
    });
  }
  return spends;
}

function buildRuns(lines: readonly BudgetLine[], sources: SpendSources, cfoId: string): ReconciliationRun[] {
  /* The latest closed month has not been run, so the page opens on work to do. */
  return closedPeriods().slice(0, -1).map((period, index) =>
    reconciliationRun(period, lines, sources, {
      id: `RCN-${pad(index + 1)}`,
      actorId: cfoId,
      today: `${period}-28`,
    }),
  );
}

function build(pack: DemoPackId): FinanceSeed {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const planning = getPlanningSeed(pack);
  const adtech = getAdtechSeed(pack);
  const { tests } = getLoopSeed(pack);
  const { approvalLimit } = getProgramsSeed(pack);
  const cmoId = holderOf(db, PROPOSER_ROLE);
  const cfoId = holderOf(db, CFO_APPROVER_ROLE);

  const lines = buildLines(pack, db, edb);
  const reserveSpends = buildReserveSpends(lines, tests);
  const sources: SpendSources = {
    planLines: planning.planLines,
    commitments: planning.commitments,
    extract: planning.sapExtract,
    mediaLines: adtech.lines,
    dailyFacts: adtech.dailyFacts,
    invoices: adtech.invoices,
    reserveSpends,
    tolerancePct: planning.settings[0].tolerancePct,
    currencyOf: (brandId) =>
      edb.brandProfiles.find((b) => b.brandId === brandId)?.reportingCurrency ?? ENTERPRISE_CURRENCY,
  };
  const allocations = buildAllocations(db, lines, cfoId);
  const revenue = planningRevenue(edb.cascadeNodes);
  const rules = buildRules(approvalLimit);
  return {
    lines,
    allocations,
    totalChanges: [
      {
        id: 'TCH-001',
        fiscalYear: FISCAL_YEAR,
        fromPct: MARKETING_SHARE_OF_REVENUE * 100,
        toPct: seededPct(revenue, allocations),
        reason: 'Annual budget round, at the planning model’s share with the test reserve on top.',
        status: 'Approved',
        proposedByStakeholderId: cmoId,
        proposedOn: demoYearDate(1, 5),
        decidedByStakeholderId: cfoId,
        decidedOn: SET_ON,
      },
    ],
    forecast: buildForecast(lines, sources, tests, planning.planLines),
    rules,
    moves: buildMoves(lines, rules, sources, approvalLimit, moveProposerOf(db)),
    reconciliations: buildRuns(lines, sources, cfoId),
    reserveSpends,
  };
}

const cache = new Map<DemoPackId, FinanceSeed>();

/** X8's seed for a pack, defaulting to the active one. */
export function getFinanceSeed(pack: DemoPackId = activeDemoPackId()): FinanceSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const built = build(pack);
  cache.set(pack, built);
  return built;
}

/** Every link in this module's seed. Empty means healthy. */
export function assertFinanceLinks(seed: FinanceSeed, db: SeedDB, edb: EnterpriseDB, planLines: readonly PlanLine[], tests: readonly LoopTest[]): string[] {
  const problems: string[] = [];
  const has = (rows: readonly { id: string }[], id: string) => rows.some((row) => row.id === id);
  for (const line of seed.lines) {
    if (!has(db.brands, line.brandId)) problems.push(`${line.id} -> brand`);
    if (!has(db.businessUnits, line.businessUnitId)) problems.push(`${line.id} -> unit`);
    if (!has(db.stakeholders, line.ownerStakeholderId)) problems.push(`${line.id} -> owner`);
    if (line.planLineId && !has(planLines, line.planLineId)) problems.push(`${line.id} -> plan line`);
    if (line.productId && !has(edb.products, line.productId)) problems.push(`${line.id} -> product`);
    for (const regionId of line.regionIds) if (!has(db.regions, regionId)) problems.push(`${line.id} -> region`);
  }
  for (const move of seed.moves) {
    if (!has(seed.lines, move.sourceLineId) || !has(seed.lines, move.targetLineId)) problems.push(`${move.id} -> line`);
    if (!has(seed.rules, move.ruleId)) problems.push(`${move.id} -> rule`);
  }
  for (const row of seed.forecast) if (!has(seed.lines, row.lineId)) problems.push(`${row.id} -> line`);
  for (const spend of seed.reserveSpends) {
    if (!has(seed.lines, spend.lineId)) problems.push(`${spend.id} -> line`);
    if (spend.testId && !has(tests, spend.testId)) problems.push(`${spend.id} -> test`);
  }
  return problems;
}
