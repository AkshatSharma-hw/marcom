/**
 * XC-007, BUDG-001, BUDG-002, SCORE-002. One budget book for every page that shows a
 * budget figure: the finance lines as they stand after applied moves (src/data/enterprise/
 * finance.ts), read the same way on /finance, /budget, the Command center utilization tile
 * and the Scorecard. Nothing here holds a number of its own.
 *
 * The figures and their one definition each:
 *   - Total budget: the company total /finance sets (a share of planning revenue). A view
 *     limited to a business unit, brand or region has no share of that total, so it reads
 *     the lines in its scope and says so.
 *   - Planned, for a business unit: what its finance lines stand at after applied moves,
 *     plus the CMO's reforecast over them (BUDG-002).
 *   - Allocation, for a campaign: what its finance line stands at after applied moves.
 *   - Committed: purchase orders plus media bookings on the line (the SAP extract's
 *     commitments), the same figure /finance shows as "Committed, SAP" and "Committed, media".
 *   - Allocated, for a brand: what the enterprise has given it, carried by moves between
 *     brands (`allocationOf`).
 *
 * Money is held in USD and shown in the company's reporting currency by the caller.
 */

import type { AppRole, Budget, BudgetReforecast, Notification, Stakeholder } from '@/data/types';
import {
  allocationOf,
  budgetLineInScope,
  committedOf,
  lineBudget,
  type BrandAllocation,
  type BudgetLine,
  type BudgetMove,
} from './finance';
import type { Commitment } from './planning';
import type { ProgramScope } from './programs';

/* ------------------------------------------------------------------ */
/* The book                                                            */
/* ------------------------------------------------------------------ */

export type BookLineKind = 'Campaign' | 'Request' | 'Reserve';

export interface BookLine {
  line: BudgetLine;
  kind: BookLineKind;
  /** What the line stands at after applied moves and releases. */
  current: number;
  /** Purchase orders plus media bookings on the line. */
  committed: number;
}

export interface BudgetBook {
  /** The lines the reader may see, as they stand. */
  lines: BookLine[];
  /** The company total /finance shows. */
  total: number;
  /** The CMO's reforecasts, by business unit. */
  reforecasts: ReadonlyMap<string, BudgetReforecast>;
}

/**
 * Where a figure is read from. `limited` is true when the reader's own access is narrower
 * than the company (a region- or brand-scoped role), so the company total is not theirs.
 */
export interface BookScope extends ProgramScope {
  limited?: boolean;
  /** The reader holds only some regions, so brand-wide reserve money is not in their plan. */
  regionLimited?: boolean;
  /** PLAN-008. A store-scoped reader keeps only the lines that pay for their stores. */
  storeLine?: (line: Pick<BudgetLine, 'campaignId' | 'planLineId'>) => boolean;
}

const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

export const lineKind = (line: Pick<BudgetLine, 'source' | 'campaignId'>): BookLineKind =>
  line.source === 'Reserve' ? 'Reserve' : line.campaignId ? 'Campaign' : 'Request';

export function budgetBook(input: {
  /** Live lines (`liveLines`), already limited to what the reader may see. */
  lines: readonly BudgetLine[];
  moves: readonly BudgetMove[];
  commitments: readonly Commitment[];
  total: number;
  budgets: readonly Pick<Budget, 'businessUnitId' | 'reforecast'>[];
}): BudgetBook {
  const sources = { commitments: input.commitments as Commitment[] };
  return {
    lines: input.lines.map((line) => ({
      line,
      kind: lineKind(line),
      current: lineBudget(line, input.moves).current,
      committed: line.planLineId ? committedOf(line, sources) : 0,
    })),
    total: input.total,
    reforecasts: new Map(
      input.budgets.flatMap((b) => (b.reforecast ? [[b.businessUnitId, b.reforecast] as const] : [])),
    ),
  };
}

/** Whether the scope reaches every line of a business unit, so its reforecast applies. */
const wholeUnit = (scope: BookScope): boolean => !scope.brandId && !scope.regionId && !scope.limited;

/** Whether the scope is the whole company, so the company total is its total. */
export const wholeCompany = (scope: BookScope): boolean => wholeUnit(scope) && !scope.businessUnitId;

/**
 * The lines in scope. A view held to a region counts the lines that run there and the
 * unassigned request lines; the test reserve is brand-wide and stays with the brand view.
 */
export function bookLinesIn(book: BudgetBook, scope: BookScope): BookLine[] {
  const regionView = Boolean(scope.regionId) || Boolean(scope.regionLimited);
  return book.lines.filter(
    (l) => budgetLineInScope(l.line, scope) && !(regionView && l.kind === 'Reserve') && (!scope.storeLine || scope.storeLine(l.line)),
  );
}

export interface LinesSummary {
  count: Record<BookLineKind, number>;
  amount: Record<BookLineKind, number>;
}

export function linesSummary(lines: readonly BookLine[]): LinesSummary {
  const count: Record<BookLineKind, number> = { Campaign: 0, Request: 0, Reserve: 0 };
  const amount: Record<BookLineKind, number> = { Campaign: 0, Request: 0, Reserve: 0 };
  for (const l of lines) {
    count[l.kind] += 1;
    amount[l.kind] += l.current;
  }
  return { count, amount };
}

export interface UnitPlan {
  businessUnitId: string;
  lines: BookLine[];
  /** What the lines in scope stand at. */
  linesTotal: number;
  /** The CMO's reforecast over the lines, when the scope covers the whole unit. */
  adjustment: number;
  /** linesTotal + adjustment: the BU card's "Planned". */
  planned: number;
  committed: number;
  reforecast: BudgetReforecast | null;
}

/** BUDG-001 and BUDG-002. A business unit's planned and committed money in scope. */
export function unitPlan(book: BudgetBook, businessUnitId: string, scope: BookScope): UnitPlan {
  const lines = bookLinesIn(book, { ...scope, businessUnitId });
  const linesTotal = sum(lines.map((l) => l.current));
  const reforecast = book.reforecasts.get(businessUnitId) ?? null;
  const adjustment = reforecast && wholeUnit(scope) ? reforecast.adjustment : 0;
  return {
    businessUnitId,
    lines,
    linesTotal,
    adjustment,
    planned: linesTotal + adjustment,
    committed: sum(lines.map((l) => l.committed)),
    reforecast,
  };
}

export interface ScopeTotal {
  /** "Total planned" on /budget. */
  planned: number;
  committed: number;
  /** committed / planned, 0–1. */
  utilization: number;
  /** True when this is the company total /finance shows. */
  isCompanyTotal: boolean;
  /** Money in the company total not yet in any finance line. Zero for a scoped view. */
  notInLines: number;
  summary: LinesSummary;
}

/**
 * XC-007. One total per scope. The whole company reads the /finance total (plus any
 * reforecast over it); a scope reads the sum of its units' plans.
 */
export function scopeTotal(book: BudgetBook, scope: BookScope, unitIds: readonly string[]): ScopeTotal {
  const units = unitIds.map((id) => unitPlan(book, id, scope));
  const lines = bookLinesIn(book, scope);
  const linesTotal = sum(lines.map((l) => l.current));
  const adjustments = sum(units.map((u) => u.adjustment));
  const company = wholeCompany(scope);
  const planned = company ? book.total + adjustments : sum(units.map((u) => u.planned));
  const committed = sum(lines.map((l) => l.committed));
  return {
    planned,
    committed,
    utilization: planned > 0 ? committed / planned : 0,
    isCompanyTotal: company,
    notInLines: company ? Math.max(0, book.total - linesTotal) : 0,
    summary: linesSummary(lines),
  };
}

/** A campaign's allocation: its finance line after moves. Null when it has none. */
export function campaignAllocation(book: BudgetBook, campaignId: string): number | null {
  const own = book.lines.filter((l) => l.line.campaignId === campaignId);
  return own.length === 0 ? null : sum(own.map((l) => l.current));
}

/** Committed on a campaign: purchase orders plus media bookings on its line. */
export function campaignCommitted(book: BudgetBook, campaignId: string): number {
  return sum(book.lines.filter((l) => l.line.campaignId === campaignId).map((l) => l.committed));
}

export interface CampaignBurn {
  /** Purchase orders plus media bookings on the campaign's finance line. */
  committed: number;
  /** The line after applied moves and releases. */
  allocation: number;
  /** committed / allocation, 0–1 (0 when nothing is allocated). */
  burn: number;
}

/**
 * XC-007. A campaign's committed money and burn, from the book: the one definition the
 * campaign page, /budget, /finance and the Command center at-risk card read. Null when the
 * campaign has no finance line.
 */
export function campaignBurn(book: BudgetBook, campaignId: string): CampaignBurn | null {
  const allocation = campaignAllocation(book, campaignId);
  if (allocation === null) return null;
  const committed = campaignCommitted(book, campaignId);
  return { committed, allocation, burn: allocation > 0 ? committed / allocation : 0 };
}

const wholePct = (fraction: number): string => `${Math.round(fraction * 100)}%`;

/**
 * "Budget burn 92% (€154,062 committed of €168,067) vs schedule 33%". Without `fmt` (a
 * reader who may not see budget money, XC-019) the amounts are left out.
 */
export function burnLine(burn: CampaignBurn, scheduleProgress: number, fmt: ((held: number) => string) | null): string {
  const money = fmt ? ` (${fmt(burn.committed)} committed of ${fmt(burn.allocation)})` : '';
  return `Budget burn ${wholePct(burn.burn)}${money} vs schedule ${wholePct(scheduleProgress)}`;
}

/**
 * The health rule's reasons with its budget-burn reason restated from the book, so a card
 * listing why a campaign is at risk quotes the same committed money as the campaign page.
 * The rating itself is the health rule's.
 */
export function reasonsWithBookBurn(
  reasons: readonly string[],
  burn: CampaignBurn | null,
  scheduleProgress: number,
  fmt: ((held: number) => string) | null,
): string[] {
  if (!burn) return [...reasons];
  return reasons.map((r) => (r.startsWith('Budget burn') ? burnLine(burn, scheduleProgress, fmt) : r));
}

/** SCORE-002. Committed on a brand's lines in scope. */
export function brandCommitted(book: BudgetBook, brandId: string, scope: BookScope): number {
  return sum(bookLinesIn(book, { ...scope, brandId }).map((l) => l.committed));
}

/**
 * SCORE-002. What the enterprise has allocated to a brand, after moves between brands.
 * An allocation is per brand, so a view cut by business unit or region has none to show.
 */
export function brandAllocated(
  brandId: string,
  allocations: readonly BrandAllocation[],
  moves: readonly BudgetMove[],
  scope: BookScope,
): number | null {
  if (scope.businessUnitId || scope.regionId || scope.regionLimited) return null;
  return allocationOf(brandId, allocations, moves);
}

/* ------------------------------------------------------------------ */
/* BUDG-002 Reforecast                                                 */
/* ------------------------------------------------------------------ */

/**
 * Only the CMO reforecasts a business unit's plan. A role with the budget page on view,
 * the Platform Admin (which reads budgets only, XC-020) and the planning editors do not.
 */
export const REFORECAST_ROLES: readonly AppRole[] = ['CMO'];
export const canReforecast = (role: AppRole): boolean => REFORECAST_ROLES.includes(role);

export const REFORECAST_REFUSAL = 'Only the CMO reforecasts a business unit’s budget.';

export type ReforecastDecision =
  | { ok: true; patch: Pick<Budget, 'amountPlanned' | 'reforecast' | 'updatedAt'> }
  | { ok: false; error: string };

/** The rule behind the Reforecast button: who, and that the new figure is a real change. */
export function decideReforecast(input: {
  role: AppRole;
  plan: Pick<UnitPlan, 'planned' | 'linesTotal'>;
  /** The new planned amount, held. */
  amount: number;
  actorId: string;
  at: string;
}): ReforecastDecision {
  const { role, plan, amount, actorId, at } = input;
  if (!canReforecast(role)) return { ok: false, error: REFORECAST_REFUSAL };
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: 'Enter an amount above zero.' };
  if (Math.round(amount) === Math.round(plan.planned)) return { ok: false, error: 'That is the planned amount already.' };
  return {
    ok: true,
    patch: {
      amountPlanned: amount,
      updatedAt: at,
      reforecast: {
        amount,
        previous: plan.planned,
        adjustment: amount - plan.linesTotal,
        byStakeholderId: actorId,
        on: at,
      },
    },
  };
}

/** "Reforecast by Chief Marketing Officer, Meridian on Oct 31, 2026: Home Care €588,235 → €700,000" */
export function reforecastLog(input: {
  reforecast: BudgetReforecast;
  unitName: string;
  byName: string;
  fmt: (held: number) => string;
  date: (iso: string) => string;
}): string {
  const { reforecast, unitName, byName, fmt, date } = input;
  return `Reforecast by ${byName} on ${date(reforecast.on)}: ${unitName} ${fmt(reforecast.previous)} → ${fmt(reforecast.amount)}`;
}

export const reforecastNoticeId = (budgetId: string, on: string, recipientId: string): string =>
  `NTF-RFC-${budgetId}-${on.replace(/\D/g, '')}-${recipientId}`;

/**
 * BUDG-002. The finance analysts and the business unit's owner are told, never the person
 * who made the change. The owner is a Brand Manager whose brands all run in the unit (the
 * Brand Manager, Home Care for Home Care); a role holding brands across units is not one.
 */
export function reforecastNotices(input: {
  budget: Pick<Budget, 'id' | 'businessUnitId'>;
  /** The brands whose campaigns run in the business unit. */
  unitBrandIds: readonly string[];
  message: string;
  people: readonly Pick<Stakeholder, 'id' | 'role' | 'brandIds'>[];
  actorId: string;
  at: string;
}): Notification[] {
  const { budget, unitBrandIds, message, people, actorId, at } = input;
  const ownsUnit = (p: Pick<Stakeholder, 'role' | 'brandIds'>): boolean =>
    p.role === 'Brand Manager' && p.brandIds.length > 0 && p.brandIds.every((id) => unitBrandIds.includes(id));
  return people
    .filter((p) => p.id !== actorId && (p.role === 'Finance Analyst' || ownsUnit(p)))
    .map((p) => ({
      id: reforecastNoticeId(budget.id, at, p.id),
      recipientStakeholderId: p.id,
      notifKind: 'assignment',
      subjectEntity: 'Budget',
      subjectId: budget.id,
      message,
      read: false,
      at,
      createdAt: at,
      updatedAt: at,
    }));
}
