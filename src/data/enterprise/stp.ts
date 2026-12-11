/**
 * M3.2 Segmentation, Targeting, and Positioning.
 *
 * `TargetSegment` and `Positioning` live in the shared brand and market seed
 * because M4.1 reads them. This module owns every write to them, and adds the
 * records nothing else reads: segment details, the saved scoring model, target
 * approvals, the positioning map and the concept tests.
 *
 * Three rules hold the module together:
 *   - One function ranks segments, so a preview and a saved rank cannot disagree.
 *   - A segment's size is worked out from the live M2.2 profiles where the rule
 *     can be read, and says so when it falls back to the seeded population.
 *   - Proof means a link. Typed proof wording never approves a statement.
 *
 * M6.1 does not exist yet, so a concept test is a local record labelled simulated
 * and a person presses the control that returns its result.
 *
 * Seeded states exist so each acceptance check has something to show:
 *   - a positioning with no proof, from the shared seed (FR-3.2.04)
 *   - an approved set of three targets, so a change shows as unapproved (FR-3.2.03)
 *   - a concept test awaiting its result (FR-3.2.05)
 */

import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, DEMO_NOW_MS, TODAY } from '@/data/selectors/campaignSelectors';
import { segmentSize } from '@/data/selectors/graphSelectors';
import type { SeedDB } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { withOrgRights } from '@/lib/orgRoles';
import { SEGMENT_TYPES as CPG_SEGMENT_TYPES } from '@/data/seed/packs/cpg/brandArchitecture';
import type { AppRole } from '@/lib/rbac';
import type { Account } from './accounts';
import {
  SEGMENT_CRITERIA,
  getBrandMarketSeed,
  type ApprovalState,
  type BrandMarketSeed,
  type Positioning,
  type ProofLink,
  type SegmentCriterion,
  type TargetSegment,
} from './brandMarket';
import type { BrandRelationship, Individual } from './customerData';
import { businessModelOf, getEnterpriseDB } from './index';
import type { Insight } from './research';
import type { GovernedTileView } from './scorecard';
import { stableFraction } from './strategy';
import type { BusinessModel, EnterpriseDB, ModelApplicability } from './types';

/** Fixed so a module can read another module's live records. */
export const STP_COLLECTIONS = {
  segmentDetails: 'stp.segmentDetails',
  scoring: 'stp.scoring',
  targetApprovals: 'stp.targetApprovals',
  maps: 'stp.maps',
  conceptTests: 'stp.conceptTests',
} as const;

export type StpErrors = Record<string, string | undefined>;

export const hasErrors = (errors: StpErrors): boolean => Object.values(errors).some(Boolean);

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

/** The spec's strategy lead has no role of its own. */
export const STRATEGY_LEAD_ROLES: readonly AppRole[] = ['CMO', 'Campaign Manager'];
/** The spec's brand strategist. */
export const BRAND_STRATEGIST_ROLE: AppRole = 'Brand Manager';
/** The spec's insights analyst. The Brand Manager owns the M2.1 insights. */
export const INSIGHTS_ANALYST_ROLE: AppRole = 'Brand Manager';
export const TARGET_APPROVER_ROLE: AppRole = 'CMO';

export const ROLE_NOTE =
  'Strategy lead is the CMO or Campaign Manager. Brand strategist and insights analyst are the Brand Manager. The CMO approves targets.';

/**
 * STP-002. Where the organisation has a Market Research Analyst, the analyst who runs the
 * segmentation is named as the insights analyst (Meridian).
 */
export function stpRoleNote(pack: DemoPackId = activeDemoPackId()): string {
  return pack === 'cpg'
    ? 'Strategy lead is the CMO. Brand strategist is the Brand Manager. Insights analyst is the Market Research Analyst. The CMO approves targets.'
    : ROLE_NOTE;
}

const WHOLE_PORTFOLIO_ROLE: AppRole = 'CMO';

/** A Campaign Manager or Brand Manager works on the brands they are assigned. */
function holdsBrand(role: AppRole, brandId: string, actorBrandIds: readonly string[]): boolean {
  return role === WHOLE_PORTFOLIO_ROLE || actorBrandIds.includes(brandId);
}

/** The document gives the Market Research Analyst the scoring run, and not the targets. */
const SCORING_ROLES: readonly AppRole[] = withOrgRights<AppRole>([...STRATEGY_LEAD_ROLES, INSIGHTS_ANALYST_ROLE], 'stp', 'E');
const TARGET_APPROVER_ROLES: readonly AppRole[] = withOrgRights<AppRole>([TARGET_APPROVER_ROLE], 'stp', 'A');

export function canRunScoring(role: AppRole): boolean {
  return SCORING_ROLES.includes(role);
}

/** A shared segment has no brand, so it belongs to the strategy lead. */
export function canEditSegment(
  role: AppRole,
  segment: Pick<TargetSegment, 'brandIds'>,
  actorBrandIds: readonly string[],
): boolean {
  if (!STRATEGY_LEAD_ROLES.includes(role)) return false;
  return segment.brandIds.length === 0 || segment.brandIds.some((id) => holdsBrand(role, id, actorBrandIds));
}

export function canAddSegment(role: AppRole): boolean {
  return STRATEGY_LEAD_ROLES.includes(role);
}

export function canEditPositioning(role: AppRole, brandId: string, actorBrandIds: readonly string[]): boolean {
  if (!STRATEGY_LEAD_ROLES.includes(role) && role !== BRAND_STRATEGIST_ROLE) return false;
  return holdsBrand(role, brandId, actorBrandIds);
}

/** The spec names no approver for a statement, so the strategy lead holds it. */
export function canApprovePositioning(role: AppRole, brandId: string, actorBrandIds: readonly string[]): boolean {
  return STRATEGY_LEAD_ROLES.includes(role) && holdsBrand(role, brandId, actorBrandIds);
}

export function canApproveTargets(role: AppRole): boolean {
  return TARGET_APPROVER_ROLES.includes(role);
}

/** Every brand reads one map, so its axes belong to the strategy lead. */
export function canEditMapAxes(role: AppRole): boolean {
  return STRATEGY_LEAD_ROLES.includes(role);
}

/* ------------------------------------------------------------------ */
/* Scope                                                               */
/* ------------------------------------------------------------------ */

/** A shared segment has no brand, so it stays in every brand's scope (SC-05). */
export function segmentInScope(segment: Pick<TargetSegment, 'brandIds'>, brandIds: readonly string[]): boolean {
  return segment.brandIds.length === 0 || segment.brandIds.some((id) => brandIds.includes(id));
}

export function positioningInScope(positioning: Pick<Positioning, 'brandId'>, brandIds: readonly string[]): boolean {
  return brandIds.includes(positioning.brandId);
}

/* ------------------------------------------------------------------ */
/* FR-3.2.01 Segment scoring model                                     */
/* ------------------------------------------------------------------ */

export type CriterionWeights = Record<SegmentCriterion, number>;

export const SCORING_MODEL_ID = 'SCM-001';
export const MAX_WEIGHT = 100;
export const MAX_SCORE = 10;

export const CRITERION_LABELS: Record<SegmentCriterion, string> = {
  size: 'Size',
  growth: 'Growth',
  margin: 'Margin',
  competition: 'Competition',
  fit: 'Fit',
};

/** A higher score is always better, which reads backwards for competition. */
export const CRITERION_HINTS: Record<SegmentCriterion, string> = {
  size: '10 is the largest reachable segment.',
  growth: '10 is the fastest growing.',
  margin: '10 is the most profitable.',
  competition: '10 is the least contested.',
  fit: '10 is the closest fit with the brand.',
};

export interface ScoringModel {
  id: string;
  weights: CriterionWeights;
  /** ISO date */
  savedOn: string;
  savedByStakeholderId: string;
}

export type RankableSegment = Pick<TargetSegment, 'id' | 'name' | 'scores'>;

export interface RankedSegment<T extends RankableSegment = TargetSegment> {
  id: string;
  segment: T;
  /** 0 to 10, weighted. */
  score: number;
  /** 1 is best. Every rank is unique; a tie breaks on the name. */
  rank: number;
}

export const totalWeight = (weights: CriterionWeights): number =>
  SEGMENT_CRITERIA.reduce((sum, criterion) => sum + weights[criterion], 0);

/** A criterion's share of the model, as a percentage. */
export function weightShare(weights: CriterionWeights, criterion: SegmentCriterion): number {
  const total = totalWeight(weights);
  return total === 0 ? 0 : (weights[criterion] / total) * 100;
}

/** Whole numbers only: a preview rounded differently from a save would break FR-3.2.01. */
export function clampWeight(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_WEIGHT, Math.max(0, Math.round(value)));
}

export function validateWeights(weights: CriterionWeights): StpErrors {
  return totalWeight(weights) > 0 ? {} : { weights: 'Give at least one criterion a weight above zero.' };
}

const weightedPoints = (scores: Record<SegmentCriterion, number>, weights: CriterionWeights): number =>
  SEGMENT_CRITERIA.reduce((sum, criterion) => sum + scores[criterion] * weights[criterion], 0);

export function segmentScore(scores: Record<SegmentCriterion, number>, weights: CriterionWeights): number {
  const total = totalWeight(weights);
  return total === 0 ? 0 : weightedPoints(scores, weights) / total;
}

/**
 * The only ranking in the module. The preview, the saved ranks and the worksheet
 * all call this with the same list, so they cannot drift apart.
 */
export function rankSegments<T extends RankableSegment>(
  segments: readonly T[],
  weights: CriterionWeights,
): RankedSegment<T>[] {
  return [...segments]
    /* Whole-number points, so a tie is a real tie and not float noise. */
    .sort(
      (a, b) =>
        weightedPoints(b.scores, weights) - weightedPoints(a.scores, weights) ||
        a.name.localeCompare(b.name, DEFAULT_LOCALE) ||
        a.id.localeCompare(b.id, DEFAULT_LOCALE),
    )
    .map((segment, index) => ({
      id: segment.id,
      segment,
      score: segmentScore(segment.scores, weights),
      rank: index + 1,
    }));
}

export function ranksById(ranked: readonly RankedSegment<RankableSegment>[]): Record<string, number> {
  return Object.fromEntries(ranked.map((row) => [row.id, row.rank]));
}

export const fmtScore = (score: number): string => score.toFixed(2);

export const sameWeights = (a: CriterionWeights, b: CriterionWeights): boolean =>
  SEGMENT_CRITERIA.every((criterion) => a[criterion] === b[criterion]);

/* ------------------------------------------------------------------ */
/* FR-3.2.02 Segment definition                                        */
/* ------------------------------------------------------------------ */

export type SegmentBasis = 'Firmographic' | 'Demographic' | 'Lifestyle' | 'Behavioural' | 'Need-state';

export const B2B_BASES: readonly SegmentBasis[] = ['Firmographic'];
/** STP-001: consumer types, with Behavioural, and "Need-state" for the old "Need-based". */
export const B2C_BASES: readonly SegmentBasis[] = ['Demographic', 'Lifestyle', 'Behavioural', 'Need-state'];

/** B2B segments are firmographic; B2C are demographic, lifestyle, behavioural or need-state. */
export function basesFor(applies: ModelApplicability): readonly SegmentBasis[] {
  if (applies === 'B2B') return B2B_BASES;
  if (applies === 'B2C') return B2C_BASES;
  return [...B2B_BASES, ...B2C_BASES];
}

/** What `TargetSegment` does not carry. `id` is the segment id. */
export interface SegmentDetail {
  id: string;
  description: string;
  basis: SegmentBasis;
  /** Set when someone read the zero-profile warning and saved anyway. */
  sizeWarningAcknowledged: boolean;
}

/** A shared segment applies to both; a brand's segment follows that brand's model. */
export function appliesOf(brandIds: readonly string[], edb: EnterpriseDB): ModelApplicability {
  if (brandIds.length === 0) return 'both';
  const models = new Set<BusinessModel>(brandIds.map((id) => businessModelOf(id, edb)));
  if (models.size === 1 && models.has('B2B')) return 'B2B';
  if (models.size === 1 && models.has('B2C')) return 'B2C';
  return 'both';
}

/* The rule language: `field op value` clauses joined by AND and OR, with no
   parentheses. AND binds tighter, so a rule reads as a list of OR'd groups. */

export type RuleFieldKind = 'text' | 'number' | 'date' | 'boolean';

export const RULE_FIELDS: readonly { key: string; kind: RuleFieldKind; hint: string }[] = [
  { key: 'region', kind: 'text', hint: 'Region name or code' },
  { key: 'language', kind: 'text', hint: 'Language tag, such as en-US' },
  { key: 'lifecycle_stage', kind: 'text', hint: 'Subscriber to Advocate' },
  { key: 'first_seen', kind: 'date', hint: 'ISO date' },
  { key: 'in_household', kind: 'boolean', hint: 'true or false' },
  { key: 'brand', kind: 'text', hint: 'Brand name' },
  { key: 'relationship', kind: 'text', hint: 'account-contact, customer or subscriber' },
  { key: 'persona', kind: 'text', hint: 'Persona name' },
  { key: 'industry', kind: 'text', hint: 'Account industry' },
  { key: 'employees', kind: 'number', hint: 'Account headcount' },
  { key: 'account_tier', kind: 'text', hint: 'Tier 1 to Tier 3' },
  /* PZN-001: a retail company's shopper fields. */
  { key: 'loyalty_tier', kind: 'text', hint: 'Gold, Silver or Bronze' },
  { key: 'last_purchase_days', kind: 'number', hint: 'Days since the last purchase' },
];

export type RuleOperator = '=' | '!=' | '>' | '>=' | '<' | '<=' | 'IN' | 'NOT IN' | 'BETWEEN';

export interface RuleClause {
  field: string;
  op: RuleOperator;
  values: string[];
}

export type ParsedRule =
  | { readable: true; groups: RuleClause[][] }
  | { readable: false; reason: string };

interface Token {
  type: 'op' | 'open' | 'close' | 'comma' | 'quoted' | 'word';
  value: string;
}

const TOKEN = /\s*(?:(!=|>=|<=|=|>|<)|(\()|(\))|(,)|'([^']*)'|"([^"]*)"|([^\s'"(),=!<>]+))/y;

function tokenize(text: string): Token[] | null {
  const pattern = new RegExp(TOKEN);
  const tokens: Token[] = [];
  while (pattern.lastIndex < text.length) {
    const match = pattern.exec(text);
    if (!match) return null;
    const [, op, open, close, comma, single, double, word] = match;
    if (op !== undefined) tokens.push({ type: 'op', value: op });
    else if (open !== undefined) tokens.push({ type: 'open', value: open });
    else if (close !== undefined) tokens.push({ type: 'close', value: close });
    else if (comma !== undefined) tokens.push({ type: 'comma', value: comma });
    else if (word !== undefined) tokens.push({ type: 'word', value: word });
    else tokens.push({ type: 'quoted', value: single ?? double });
  }
  return tokens;
}

const unreadable = (reason: string): ParsedRule => ({ readable: false, reason });

class RuleSyntaxError extends Error {}

function checkValue(field: { key: string; kind: RuleFieldKind }, value: string): void {
  if (field.kind === 'number' && !Number.isFinite(Number(value))) {
    throw new RuleSyntaxError(`${field.key} needs a number`);
  }
  if (field.kind === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new RuleSyntaxError(`${field.key} needs an ISO date`);
  }
  if (field.kind === 'boolean' && !/^(true|false)$/i.test(value)) {
    throw new RuleSyntaxError(`${field.key} needs true or false`);
  }
}

export function parseRule(rule: string): ParsedRule {
  const text = rule.trim();
  if (!text) return unreadable('the rule is empty');
  const tokens = tokenize(text);
  if (!tokens) return unreadable('it has a character the parser cannot read');

  let at = 0;
  const isWord = (word: string): boolean =>
    tokens[at]?.type === 'word' && tokens[at].value.toUpperCase() === word;
  const takeValue = (): string => {
    const token = tokens[at];
    if (token?.type !== 'word' && token?.type !== 'quoted') throw new RuleSyntaxError('a value is missing');
    at += 1;
    return token.value;
  };
  const takeList = (): string[] => {
    if (tokens[at]?.type !== 'open') throw new RuleSyntaxError('IN needs a list in brackets');
    at += 1;
    const values = [takeValue()];
    while (tokens[at]?.type === 'comma') {
      at += 1;
      values.push(takeValue());
    }
    if (tokens[at]?.type !== 'close') throw new RuleSyntaxError('a list is not closed');
    at += 1;
    return values;
  };
  const takeClause = (): RuleClause => {
    const name = tokens[at];
    if (name?.type !== 'word') throw new RuleSyntaxError('a clause has no field');
    const field = RULE_FIELDS.find((f) => f.key === name.value.toLowerCase());
    if (!field) throw new RuleSyntaxError(`"${name.value}" is not a profile field`);
    at += 1;

    const ordered = field.kind === 'number' || field.kind === 'date';
    let clause: RuleClause;
    if (isWord('NOT')) {
      at += 1;
      if (!isWord('IN')) throw new RuleSyntaxError('NOT must be followed by IN');
      at += 1;
      clause = { field: field.key, op: 'NOT IN', values: takeList() };
    } else if (isWord('IN')) {
      at += 1;
      clause = { field: field.key, op: 'IN', values: takeList() };
    } else if (isWord('BETWEEN')) {
      if (!ordered) throw new RuleSyntaxError(`${field.key} cannot use BETWEEN`);
      at += 1;
      const low = takeValue();
      if (!isWord('AND')) throw new RuleSyntaxError('BETWEEN needs AND');
      at += 1;
      clause = { field: field.key, op: 'BETWEEN', values: [low, takeValue()] };
    } else if (tokens[at]?.type === 'op') {
      const op = tokens[at].value as RuleOperator;
      if (!ordered && op !== '=' && op !== '!=') throw new RuleSyntaxError(`${field.key} only takes = and !=`);
      at += 1;
      clause = { field: field.key, op, values: [takeValue()] };
    } else {
      throw new RuleSyntaxError(`${field.key} has no operator`);
    }
    clause.values.forEach((value) => checkValue(field, value));
    return clause;
  };

  try {
    const groups: RuleClause[][] = [[]];
    for (;;) {
      groups[groups.length - 1].push(takeClause());
      if (at === tokens.length) return { readable: true, groups };
      if (isWord('AND')) {
        at += 1;
      } else if (isWord('OR')) {
        at += 1;
        groups.push([]);
      } else {
        return unreadable(`"${tokens[at].value}" does not follow a clause`);
      }
    }
  } catch (error) {
    if (error instanceof RuleSyntaxError) return unreadable(error.message);
    throw error;
  }
}

/** What the rule language can see of one person. Every value is lower case. */
export type ProfileFacts = Record<string, string[]>;

export interface SizingContext {
  individuals: readonly Individual[];
  relationships: readonly BrandRelationship[];
  accounts: readonly Pick<Account, 'id' | 'industry' | 'employees' | 'tier'>[];
  db: SeedDB;
}

const lower = (values: (string | undefined)[]): string[] =>
  values.filter((value): value is string => Boolean(value)).map((value) => value.toLowerCase());

export function profileFacts(
  person: Individual,
  held: readonly BrandRelationship[],
  ctx: Pick<SizingContext, 'accounts' | 'db'>,
): ProfileFacts {
  const region = ctx.db.regions.find((r) => r.id === person.regionId);
  const accounts = held.flatMap((r) => ctx.accounts.filter((a) => a.id === r.accountId));
  return {
    region: lower([person.regionId, person.regionId.replace(/^REG-/, ''), region?.name]),
    language: lower([person.language]),
    lifecycle_stage: lower([person.lifecycleStage]),
    first_seen: [person.firstSeen],
    in_household: [String(Boolean(person.householdId))],
    brand: lower(held.flatMap((r) => [r.brandId, ctx.db.brands.find((b) => b.id === r.brandId)?.name])),
    relationship: lower(held.map((r) => r.kind)),
    persona: lower(
      held.flatMap((r) => [r.personaId, ctx.db.customerPersonas.find((p) => p.id === r.personaId)?.name]),
    ),
    industry: lower(accounts.map((a) => a.industry)),
    employees: accounts.map((a) => String(a.employees)),
    account_tier: lower(accounts.map((a) => a.tier)),
    loyalty_tier: lower([person.loyaltyTier]),
    last_purchase_days: person.lastPurchaseDays === undefined ? [] : [String(person.lastPurchaseDays)],
  };
}

function clauseMatches(clause: RuleClause, facts: ProfileFacts): boolean {
  const held = facts[clause.field] ?? [];
  const wanted = clause.values.map((value) => value.toLowerCase());
  const kind = RULE_FIELDS.find((f) => f.key === clause.field)?.kind;
  const compare = (a: string, b: string): number => (kind === 'number' ? Number(a) - Number(b) : a < b ? -1 : a > b ? 1 : 0);
  switch (clause.op) {
    case '=':
    case 'IN':
      return held.some((value) => wanted.includes(value));
    /* A person with no value is unknown, not different. */
    case '!=':
    case 'NOT IN':
      return held.length > 0 && !held.some((value) => wanted.includes(value));
    case '>':
      return held.some((value) => compare(value, wanted[0]) > 0);
    case '>=':
      return held.some((value) => compare(value, wanted[0]) >= 0);
    case '<':
      return held.some((value) => compare(value, wanted[0]) < 0);
    case '<=':
      return held.some((value) => compare(value, wanted[0]) <= 0);
    case 'BETWEEN':
      return held.some((value) => compare(value, wanted[0]) >= 0 && compare(value, wanted[1]) <= 0);
  }
}

export function ruleMatches(groups: RuleClause[][], facts: ProfileFacts): boolean {
  return groups.some((clauses) => clauses.every((clause) => clauseMatches(clause, facts)));
}

export type SizeSource = 'Computed' | 'Seed estimate' | 'Unknown';

export interface SegmentSize {
  /** Null when the rule cannot be read and no seeded population exists. */
  count: number | null;
  source: SizeSource;
  note: string;
}

/**
 * FR-3.2.02. Counts people, not relationships, so someone who holds two brand
 * relationships counts once. Erased profiles never count, and a brand's segment
 * counts only people that brand has a relationship with (SC-04).
 */
export function computeSegmentSize(
  input: Pick<TargetSegment, 'rule' | 'segmentId' | 'brandIds'>,
  ctx: SizingContext,
): SegmentSize {
  const parsed = parseRule(input.rule);
  if (parsed.readable === false) {
    const seeded = ctx.db.segments.find((s) => s.id === input.segmentId);
    if (!seeded) {
      return {
        count: null,
        source: 'Unknown',
        note: `This rule is not machine-readable, because ${parsed.reason}, and there is no seeded population to fall back on.`,
      };
    }
    const edited = seeded.criteria !== input.rule;
    return {
      count: segmentSize(ctx.db, input.segmentId),
      source: 'Seed estimate',
      note: edited
        ? `This rule is not machine-readable, because ${parsed.reason}. The figure is the seeded population of the original rule, so it does not reflect this edit.`
        : `This rule is not machine-readable, because ${parsed.reason}. The figure is the seeded population.`,
    };
  }

  const byPerson = new Map<string, BrandRelationship[]>();
  for (const relationship of ctx.relationships) {
    byPerson.set(relationship.individualId, [...(byPerson.get(relationship.individualId) ?? []), relationship]);
  }
  const pool = ctx.individuals.filter(
    (person) =>
      !person.anonymised &&
      (input.brandIds.length === 0 ||
        (byPerson.get(person.id) ?? []).some((r) => input.brandIds.includes(r.brandId))),
  );
  const count = pool.filter((person) =>
    ruleMatches(parsed.groups, profileFacts(person, byPerson.get(person.id) ?? [], ctx)),
  ).length;
  const of = input.brandIds.length > 0 ? 'profiles related to this segment\'s brands' : 'live profiles';
  return { count, source: 'Computed', note: `${count} of ${pool.length} ${of} match this rule.` };
}

/** The rule's size gives a reason to stop and read before saving. */
export function sizeWarning(size: SegmentSize): string | null {
  if (size.count === 0) return 'This rule returns zero profiles.';
  if (size.count === null) return 'The size of this rule cannot be worked out.';
  return null;
}

/** A rule the parser can read, in the pack's own values, for the rule box. */
export function exampleRule(
  basis: SegmentBasis,
  ctx: Pick<SizingContext, 'accounts' | 'db'>,
): string {
  if (basis === 'Firmographic') {
    return `industry = '${ctx.accounts[0]?.industry ?? 'Retail'}' AND employees >= 1000`;
  }
  if (basis === 'Demographic') {
    return `region = '${ctx.db.regions[0]?.name ?? 'Europe'}' AND in_household = true`;
  }
  if (basis === 'Lifestyle') return "lifecycle_stage IN ('Customer', 'Advocate') AND in_household = true";
  if (basis === 'Behavioural') return "lifecycle_stage = 'Advocate'";
  return "relationship = 'subscriber' OR lifecycle_stage = 'Subscriber'";
}

export interface SegmentDraft {
  name: string;
  description: string;
  rule: string;
  basis: SegmentBasis | '';
  shared: boolean;
  brandIds: string[];
  personaIds: string[];
  /** Text, so a half-typed score stays on screen. */
  scores: Record<SegmentCriterion, string>;
}

export function emptySegmentDraft(): SegmentDraft {
  return {
    name: '',
    description: '',
    rule: '',
    basis: '',
    shared: true,
    brandIds: [],
    personaIds: [],
    scores: { size: '5', growth: '5', margin: '5', competition: '5', fit: '5' },
  };
}

export function draftFromSegment(segment: TargetSegment, detail: SegmentDetail | undefined): SegmentDraft {
  const scores = Object.fromEntries(
    SEGMENT_CRITERIA.map((criterion) => [criterion, String(segment.scores[criterion])]),
  ) as Record<SegmentCriterion, string>;
  return {
    name: segment.name,
    description: detail?.description ?? '',
    rule: segment.rule,
    basis: detail?.basis ?? '',
    shared: segment.brandIds.length === 0,
    brandIds: segment.brandIds,
    personaIds: segment.personaIds,
    scores,
  };
}

export function validateSegmentDraft(
  draft: SegmentDraft,
  others: readonly Pick<TargetSegment, 'name'>[],
  applies: ModelApplicability,
  isTarget: boolean,
): StpErrors {
  const errors: StpErrors = {};
  const name = draft.name.trim().toLowerCase();
  if (!name) errors.name = 'Name the segment.';
  else if (others.some((s) => s.name.trim().toLowerCase() === name)) errors.name = 'Another segment already has this name.';
  if (!draft.description.trim()) errors.description = 'Describe who this segment is.';
  if (!draft.rule.trim()) errors.rule = 'Write the rule that defines this segment.';
  if (!draft.shared && draft.brandIds.length === 0) errors.brandIds = 'Choose a brand, or make the segment shared.';
  if (!draft.basis) errors.basis = 'Choose a segment type.';
  else if (!basesFor(applies).includes(draft.basis)) {
    errors.basis = `A ${applies} segment cannot be ${draft.basis.toLowerCase()}.`;
  }
  if (isTarget && draft.personaIds.length === 0) errors.personaIds = 'A target links to at least one persona.';
  for (const criterion of SEGMENT_CRITERIA) {
    const value = Number(draft.scores[criterion]);
    if (draft.scores[criterion].trim() === '' || !Number.isInteger(value) || value < 0 || value > MAX_SCORE) {
      errors[`scores.${criterion}`] = `${CRITERION_LABELS[criterion]} is a whole number from 0 to ${MAX_SCORE}.`;
    }
  }
  return errors;
}

/** The fields a save writes to the shared segment record. */
export function segmentFieldsFromDraft(
  draft: SegmentDraft,
  applies: ModelApplicability,
): Pick<TargetSegment, 'name' | 'rule' | 'brandIds' | 'applies' | 'personaIds' | 'scores'> {
  const scores = Object.fromEntries(
    SEGMENT_CRITERIA.map((criterion) => [criterion, Number(draft.scores[criterion])]),
  ) as Record<SegmentCriterion, number>;
  return {
    name: draft.name.trim(),
    rule: draft.rule.trim(),
    brandIds: draft.shared ? [] : draft.brandIds,
    applies,
    personaIds: draft.personaIds,
    scores,
  };
}

/* ------------------------------------------------------------------ */
/* FR-3.2.03 STP worksheet                                             */
/* ------------------------------------------------------------------ */

export const MIN_TARGETS = 3;
export const MAX_TARGETS = 5;

export interface TargetApproval {
  id: string;
  segmentIds: string[];
  /** ISO date */
  approvedOn: string;
  approvedByStakeholderId: string;
}

export type TargetApprovalState = 'Not approved' | 'Approved' | 'Changed since approval';

const targetsOf = <T extends Pick<TargetSegment, 'isTarget'>>(segments: readonly T[]): T[] =>
  segments.filter((s) => s.isTarget);

/**
 * The reason a target cannot be added, or null. The limit covers the whole
 * portfolio, so it is counted on every segment and not on the scoped list:
 * counting the scoped list would let each brand pick five of its own.
 */
export function targetToggleBlock(
  segments: readonly TargetSegment[],
  segmentId: string,
  scopedIds: readonly string[],
): string | null {
  const segment = segments.find((s) => s.id === segmentId);
  if (!segment || segment.isTarget) return null;
  const targets = targetsOf(segments);
  if (targets.length >= MAX_TARGETS) {
    const hidden = targets.filter((t) => !scopedIds.includes(t.id)).length;
    const outside = hidden > 0 ? ` ${hidden} of them are outside this scope.` : '';
    return `No more than ${MAX_TARGETS} targets can be selected.${outside} Clear one before adding ${segment.name}.`;
  }
  if (segment.personaIds.length === 0) {
    return `${segment.name} has no linked persona. A target links to at least one persona.`;
  }
  return null;
}

export function targetCountNote(segments: readonly Pick<TargetSegment, 'isTarget'>[]): string {
  const count = targetsOf(segments).length;
  if (count < MIN_TARGETS) return `${count} selected. Select at least ${MIN_TARGETS - count} more to reach the minimum of ${MIN_TARGETS}.`;
  return `${count} selected, within the range of ${MIN_TARGETS} to ${MAX_TARGETS}.`;
}

export function latestTargetApproval(approvals: readonly TargetApproval[]): TargetApproval | undefined {
  return [...approvals].sort((a, b) => b.id.localeCompare(a.id, DEFAULT_LOCALE))[0];
}

export function targetApprovalState(
  segments: readonly Pick<TargetSegment, 'id' | 'isTarget'>[],
  approvals: readonly TargetApproval[],
): TargetApprovalState {
  const latest = latestTargetApproval(approvals);
  if (!latest) return 'Not approved';
  const current = targetsOf(segments).map((s) => s.id);
  const same = current.length === latest.segmentIds.length && current.every((id) => latest.segmentIds.includes(id));
  return same ? 'Approved' : 'Changed since approval';
}

export function targetApprovalBlockers(segments: readonly TargetSegment[]): string[] {
  const targets = targetsOf(segments);
  const blockers: string[] = [];
  if (targets.length < MIN_TARGETS || targets.length > MAX_TARGETS) {
    blockers.push(`Select ${MIN_TARGETS} to ${MAX_TARGETS} targets. ${targets.length} are selected.`);
  }
  for (const target of targets) {
    if (target.personaIds.length === 0) blockers.push(`${target.name} has no linked persona.`);
  }
  return blockers;
}

export interface MapAxis {
  name: string;
  low: string;
  high: string;
}

/** 0 to 100 on each axis. `y` grows upward, as a reader expects of a chart. */
export interface MapPoint {
  x: number;
  y: number;
}

export interface PositioningMap {
  id: string;
  xAxis: MapAxis;
  yAxis: MapAxis;
  /** Keyed by positioning id. */
  points: Record<string, MapPoint>;
}

export const MAP_ID = 'MAP-001';

export const AXIS_SUGGESTIONS: readonly string[] = [
  'Price position', 'Proposition', 'Service depth', 'Innovation', 'Trust', 'Sustainability', 'Ease of use', 'Breadth of range',
];

const clampPoint = (value: number): number => Math.min(100, Math.max(0, Math.round(value)));

/** Where a positioning sits before anyone places it. */
export function defaultPoint(positioningId: string): MapPoint {
  return {
    x: clampPoint(20 + stableFraction(`${positioningId}-x`) * 60),
    y: clampPoint(20 + stableFraction(`${positioningId}-y`) * 60),
  };
}

export const pointFor = (map: Pick<PositioningMap, 'points'>, positioningId: string): MapPoint =>
  map.points[positioningId] ?? defaultPoint(positioningId);

/** A pointer position on the canvas, as map coordinates. */
export function pointFromPixels(
  clientX: number,
  clientY: number,
  rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
): MapPoint {
  return {
    x: clampPoint(((clientX - rect.left) / rect.width) * 100),
    y: clampPoint(100 - ((clientY - rect.top) / rect.height) * 100),
  };
}

const NUDGE: Record<string, MapPoint> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: 1 },
  ArrowDown: { x: 0, y: -1 },
};

/** The keyboard alternative to dragging. Null for a key that does not move a point. */
export function nudgePoint(point: MapPoint, key: string, large: boolean): MapPoint | null {
  const step = NUDGE[key];
  if (!step) return null;
  const size = large ? 5 : 1;
  return { x: clampPoint(point.x + step.x * size), y: clampPoint(point.y + step.y * size) };
}

export function validateAxes(xAxis: MapAxis, yAxis: MapAxis): StpErrors {
  const errors: StpErrors = {};
  if (!xAxis.name.trim()) errors.xName = 'Name the horizontal axis.';
  if (!yAxis.name.trim()) errors.yName = 'Name the vertical axis.';
  if (xAxis.name.trim() && xAxis.name.trim().toLowerCase() === yAxis.name.trim().toLowerCase()) {
    errors.yName = 'The two axes must measure different things.';
  }
  return errors;
}

/* ------------------------------------------------------------------ */
/* FR-3.2.05 Concept test link                                         */
/* ------------------------------------------------------------------ */

/** Top-two-box share a statement needs to pass. */
export const CONCEPT_TEST_PASS_PCT = 60;

export type ConceptTestOutcome = 'Passed' | 'Failed';

/** No research panel is connected, so `simulated` is always true on this record. */
export interface ConceptTest {
  id: string;
  positioningId: string;
  brandId: string;
  /** The wording that went to test. */
  statement: string;
  /** Concept tests run against the target persona. */
  personaIds: string[];
  status: 'Awaiting result' | 'Result returned';
  simulated: true;
  /** ISO date */
  sentOn: string;
  sentByStakeholderId: string;
  returnedOn?: string;
  outcome?: ConceptTestOutcome;
  /** Top-two-box share, percent. */
  topBoxPct?: number;
  respondents?: number;
}

export type TestState = 'Not tested' | 'Awaiting result' | ConceptTestOutcome;

export const testsOf = (positioningId: string, tests: readonly ConceptTest[]): ConceptTest[] =>
  tests
    .filter((t) => t.positioningId === positioningId)
    .sort((a, b) => b.id.localeCompare(a.id, DEFAULT_LOCALE));

export function testStateOf(positioningId: string, tests: readonly ConceptTest[]): TestState {
  const [latest] = testsOf(positioningId, tests);
  if (!latest) return 'Not tested';
  return latest.outcome ?? 'Awaiting result';
}

/** Proof is not needed to send: the test is one way of earning it. */
export function sendToTestBlockers(
  fields: Pick<Positioning, 'target' | 'category' | 'benefit'>,
  positioningId: string,
  tests: readonly ConceptTest[],
): string[] {
  const blockers = missingWording(fields).map((name) => `${name} is empty.`);
  if (testStateOf(positioningId, tests) === 'Awaiting result') {
    blockers.push('A concept test is already awaiting its result.');
  }
  return blockers;
}

export function conceptTestFrom(
  positioning: Pick<Positioning, 'id' | 'brandId' | 'target' | 'category' | 'benefit' | 'proof'>,
  personaIds: string[],
  actorId: string,
): Omit<ConceptTest, 'id'> {
  return {
    positioningId: positioning.id,
    brandId: positioning.brandId,
    statement: positioningSentence(positioning),
    personaIds,
    status: 'Awaiting result',
    simulated: true,
    sentOn: TODAY,
    sentByStakeholderId: actorId,
  };
}

/** The labelled control's result, the same every time for the same test. */
export function simulatedResult(
  test: Pick<ConceptTest, 'id'>,
  outcome: ConceptTestOutcome,
): Pick<ConceptTest, 'status' | 'returnedOn' | 'outcome' | 'topBoxPct' | 'respondents'> {
  const roll = stableFraction(`${test.id}-result`);
  const pct = outcome === 'Passed' ? CONCEPT_TEST_PASS_PCT + roll * 25 : 30 + roll * (CONCEPT_TEST_PASS_PCT - 31);
  return {
    status: 'Result returned',
    returnedOn: TODAY,
    outcome,
    topBoxPct: Math.round(pct * 10) / 10,
    respondents: 200 + Math.floor(stableFraction(`${test.id}-n`) * 300),
  };
}

/**
 * What a returned result does to the statement. A pass puts a draft in front of
 * an approver and never approves anything itself; a fail sends the statement
 * back, and withdraws an approval it already held.
 */
export function statusAfterResult(status: ApprovalState, outcome: ConceptTestOutcome): ApprovalState {
  if (outcome === 'Failed') return 'Draft';
  return status === 'Draft' ? 'In review' : status;
}

/* ------------------------------------------------------------------ */
/* FR-3.2.04 Positioning statement builder                             */
/* ------------------------------------------------------------------ */

type Wording = Pick<Positioning, 'target' | 'category' | 'benefit'> & { proof?: string };

const tidy = (text: string): string => text.trim().replace(/[.\s]+$/, '');
const lowerFirst = (text: string): string =>
  /^[A-Z][a-z]/.test(text) ? `${text[0].toLowerCase()}${text.slice(1)}` : text;

/** The four fields as one sentence, with a marker for any still empty. */
export function positioningSentence(fields: Wording): string {
  const part = (value: string | undefined, name: string): string => tidy(value ?? '') || `[${name}]`;
  const benefit = lowerFirst(part(fields.benefit, 'benefit'));
  const proof = lowerFirst(part(fields.proof, 'proof'));
  return `For ${part(fields.target, 'target')}, ${part(fields.category, 'category')} is positioned to ${benefit}, with this proof: ${proof}.`;
}

function missingWording(fields: Pick<Positioning, 'target' | 'category' | 'benefit'>): string[] {
  const missing: string[] = [];
  if (!fields.target.trim()) missing.push('Target');
  if (!fields.category.trim()) missing.push('Category');
  if (!fields.benefit.trim()) missing.push('Benefit');
  return missing;
}

export interface ProofContext {
  insights: readonly Pick<Insight, 'id' | 'title'>[];
  tests: readonly ConceptTest[];
}

/** Why a link does not count as proof, or null if it does. */
export function proofLinkProblem(link: ProofLink, positioningId: string, ctx: ProofContext): string | null {
  if (link.kind === 'insight') {
    return ctx.insights.some((i) => i.id === link.id) ? null : `Insight ${link.id} no longer exists.`;
  }
  const test = ctx.tests.find((t) => t.id === link.id);
  if (!test) return `Concept test ${link.id} no longer exists.`;
  if (test.positioningId !== positioningId) return `Concept test ${link.id} tested a different statement.`;
  if (test.status !== 'Result returned') return `Concept test ${link.id} has not returned a result.`;
  if (test.outcome !== 'Passed') return `Concept test ${link.id} failed, so it proves nothing.`;
  return null;
}

export const MISSING_PROOF =
  'Missing link: no M2.1 research insight or returned M6.1 concept test is linked to this statement.';

/** FR-3.2.04. Empty means it can be approved. Typed proof is wording, not a link. */
export function approvalBlockers(
  draft: Wording & Pick<Positioning, 'proofLinks'>,
  positioningId: string,
  ctx: ProofContext,
): string[] {
  const problems = draft.proofLinks.map((link) => proofLinkProblem(link, positioningId, ctx));
  return [
    ...(problems.includes(null) ? [] : [MISSING_PROOF]),
    ...problems.filter((problem): problem is string => problem !== null),
    ...missingWording(draft).map((name) => `${name} is empty.`),
    ...(draft.proof?.trim() ? [] : ['Proof is empty.']),
  ];
}

export interface ProofOffer {
  link: ProofLink;
  label: string;
  /** The wording this link suggests for an empty proof field. */
  wording: string;
}

/** A brand, its parent and its children. Evidence does not cross to an unrelated brand. */
export function brandFamily(
  brandId: string,
  brands: readonly { id: string; parentBrandId?: string }[],
): string[] {
  const parent = brands.find((b) => b.id === brandId)?.parentBrandId;
  return brands
    .filter((b) => b.id === brandId || b.id === parent || b.parentBrandId === brandId)
    .map((b) => b.id);
}

/**
 * What can be linked: insights on the brand's family or on no brand at all, and
 * this statement's own tests that returned a pass. A test awaiting a result or
 * one that failed proves nothing, so neither is offered.
 */
export function offeredProof(
  positioning: Pick<Positioning, 'brandId' | 'proofLinks'> & { id: string },
  insights: readonly Pick<Insight, 'id' | 'title' | 'implication' | 'brandIds'>[],
  tests: readonly ConceptTest[],
  brands: readonly { id: string; parentBrandId?: string }[],
): ProofOffer[] {
  const family = brandFamily(positioning.brandId, brands);
  const linked = (kind: ProofLink['kind'], id: string): boolean =>
    positioning.proofLinks.some((link) => link.kind === kind && link.id === id);
  const fromInsights = insights
    .filter((i) => (i.brandIds.length === 0 || i.brandIds.some((id) => family.includes(id))) && !linked('insight', i.id))
    .map<ProofOffer>((i) => ({
      link: { kind: 'insight', id: i.id },
      label: `${i.id}: ${i.title}`,
      wording: i.title,
    }));
  const fromTests = testsOf(positioning.id, tests)
    .filter((t) => t.outcome === 'Passed' && !linked('concept-test', t.id))
    .map<ProofOffer>((t) => ({
      link: { kind: 'concept-test', id: t.id },
      label: `${t.id}: concept test passed at ${t.topBoxPct?.toFixed(1)}% (simulated)`,
      wording: `${t.topBoxPct?.toFixed(1)}% top-two-box in a simulated concept test`,
    }));
  return [...fromTests, ...fromInsights];
}

export type PositioningDraft = Pick<
  Positioning,
  'brandId' | 'targetSegmentId' | 'target' | 'category' | 'benefit' | 'proof' | 'proofLinks'
> & { productId: string };

export function emptyPositioningDraft(brandId = ''): PositioningDraft {
  return { brandId, productId: '', targetSegmentId: '', target: '', category: '', benefit: '', proof: '', proofLinks: [] };
}

export function draftFromPositioning(positioning: Positioning): PositioningDraft {
  const { brandId, productId, targetSegmentId, target, category, benefit, proof, proofLinks } = positioning;
  return { brandId, productId: productId ?? '', targetSegmentId, target, category, benefit, proof, proofLinks };
}

export function validatePositioningDraft(
  draft: PositioningDraft,
  others: readonly Positioning[],
  brandProductIds: readonly string[],
): StpErrors {
  const errors: StpErrors = {};
  if (!draft.brandId) errors.brandId = 'Choose a brand.';
  if (brandProductIds.length > 0 && !draft.productId) errors.productId = 'Positioning is set per product, so choose one.';
  if (!draft.targetSegmentId) errors.targetSegmentId = 'Choose the target segment.';
  if (!draft.target.trim()) errors.target = 'Say who the statement is for.';
  if (!draft.category.trim()) errors.category = 'Name the category.';
  if (!draft.benefit.trim()) errors.benefit = 'State the benefit.';
  const duplicate = others.some(
    (p) =>
      p.brandId === draft.brandId &&
      (p.productId ?? '') === draft.productId &&
      p.targetSegmentId === draft.targetSegmentId,
  );
  if (draft.targetSegmentId && duplicate) errors.targetSegmentId = 'This product already has a statement for this target.';
  return errors;
}

const sameLinks = (a: readonly ProofLink[], b: readonly ProofLink[]): boolean =>
  a.length === b.length && a.every((link) => b.some((other) => other.kind === link.kind && other.id === link.id));

export function draftChanged(before: Positioning, draft: PositioningDraft): boolean {
  const saved = draftFromPositioning(before);
  return (
    (['brandId', 'productId', 'targetSegmentId', 'target', 'category', 'benefit', 'proof'] as const).some(
      (key) => saved[key] !== draft[key],
    ) || !sameLinks(saved.proofLinks, draft.proofLinks)
  );
}

/** What approval covered has changed, so an approved statement goes back to draft. */
export function statusAfterEdit(before: Positioning, draft: PositioningDraft): ApprovalState {
  return before.status === 'Approved' && draftChanged(before, draft) ? 'Draft' : before.status;
}

export function positioningFromDraft(draft: PositioningDraft): Omit<Positioning, 'id' | 'status'> {
  return {
    brandId: draft.brandId,
    productId: draft.productId || undefined,
    targetSegmentId: draft.targetSegmentId,
    target: draft.target.trim(),
    category: draft.category.trim(),
    benefit: draft.benefit.trim(),
    proof: draft.proof.trim(),
    proofLinks: draft.proofLinks,
  };
}

/** Links that hold up, for a list that counts proof. */
export function validProofCount(positioning: Positioning, ctx: ProofContext): number {
  return positioning.proofLinks.filter((link) => proofLinkProblem(link, positioning.id, ctx) === null).length;
}

/* ------------------------------------------------------------------ */
/* KPI tiles                                                           */
/* ------------------------------------------------------------------ */

export function stpTiles(input: {
  allSegments: readonly Pick<TargetSegment, 'isTarget'>[];
  sizes: readonly SegmentSize[];
  positionings: readonly Positioning[];
  tests: readonly ConceptTest[];
  proof: ProofContext;
}): GovernedTileView[] {
  const { allSegments, sizes, positionings, tests, proof } = input;
  const targets = targetsOf(allSegments).length;
  const inRange = targets >= MIN_TARGETS && targets <= MAX_TARGETS;
  const approved = positionings.filter((p) => p.status === 'Approved').length;
  const unproved = positionings.filter((p) => validProofCount(p, proof) === 0).length;
  const computed = sizes.filter((s) => s.source === 'Computed').length;
  const awaiting = tests.filter((t) => t.status === 'Awaiting result').length;
  const common = {
    trend: null,
    periodLabel: 'Current plan',
    lastRefreshAt: DEMO_NOW_ISO,
    stale: false,
  };
  return [
    {
      ...common,
      name: 'Targets selected',
      definition: `Segments chosen as targets across the whole portfolio. The worksheet needs ${MIN_TARGETS} to ${MAX_TARGETS}.`,
      unitLabel: 'segments',
      valueText: String(targets),
      targetText: `${MIN_TARGETS} to ${MAX_TARGETS}`,
      status: inRange ? 'On track' : 'At risk',
      confidence: 'Judgement',
      sourceLabel: 'Seeded, then this worksheet',
    },
    {
      ...common,
      name: 'Statements approved',
      definition: 'Positioning statements in this scope that hold approval. Each one needs linked proof.',
      unitLabel: unproved > 0 ? `of ${positionings.length} statements, ${unproved} with no linked proof` : `of ${positionings.length} statements`,
      valueText: String(approved),
      status: unproved > 0 ? 'At risk' : 'On track',
      confidence: 'Judgement',
      sourceLabel: 'Seeded, then the statement builder',
    },
    {
      ...common,
      name: 'Sized from live profiles',
      definition: 'Segments in this scope whose rule the parser can read, so their size comes from M2.2 profiles and not from the seeded population.',
      unitLabel: `of ${sizes.length} segments`,
      valueText: String(computed),
      status: computed === sizes.length ? 'On track' : 'No target',
      confidence: 'Modelled',
      sourceLabel: 'Live profiles, with seed estimates labelled',
    },
    {
      ...common,
      name: 'Concept tests awaiting',
      definition: 'Concept tests in this scope with no result yet. No panel is connected, so every test here is simulated.',
      unitLabel: 'tests',
      valueText: String(awaiting),
      status: 'No target',
      confidence: 'Modelled',
      sourceLabel: 'Simulated',
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

export const DEFAULT_WEIGHTS: CriterionWeights = { size: 25, growth: 20, margin: 20, competition: 15, fit: 20 };

export interface StpSeed {
  segmentDetails: SegmentDetail[];
  scoring: ScoringModel[];
  targetApprovals: TargetApproval[];
  maps: PositioningMap[];
  conceptTests: ConceptTest[];
}

function isoDaysAgo(days: number): string {
  return new Date(DEMO_NOW_MS - days * 86_400_000).toISOString().slice(0, 10);
}

function ownerFor(db: SeedDB, role: AppRole): string {
  return db.stakeholders.find((s) => s.role === role)?.id ?? db.stakeholders[0].id;
}

function buildDetails(db: SeedDB, market: BrandMarketSeed, pack: DemoPackId): SegmentDetail[] {
  return market.targetSegments.map((segment, index) => {
    const bases = basesFor(segment.applies);
    const authored = pack === 'cpg' ? Object.entries(CPG_SEGMENT_TYPES).find(([start]) => segment.name.startsWith(start))?.[1] : undefined;
    const basis = authored ?? bases[index % bases.length];
    const brands = segment.brandIds
      .map((id) => db.brands.find((b) => b.id === id)?.name)
      .filter((name): name is string => Boolean(name));
    const audience = db.audiences.find((a) => a.segmentIds.includes(segment.segmentId));
    const owner = brands.length > 0 ? `for ${brands.join(' and ')}` : 'shared across every brand';
    const home = audience ? ` Part of the ${audience.name} audience.` : '';
    return {
      id: segment.id,
      description: `${basis} segment ${owner}.${home}`,
      basis,
      sizeWarningAcknowledged: false,
    };
  });
}

/**
 * CRE-005 (Meridian). The wording CPT-001 sent to test, in consumer terms: who it is for,
 * the frame of reference, the benefit and the reason to believe, as the fix list writes it.
 */
const AUTHORED_TEST_STATEMENTS: Readonly<Partial<Record<DemoPackId, Readonly<Record<string, string>>>>> = {
  cpg: {
    'CPT-001':
      "For busy family cooks in the UK, Sparkle Dish Liquid is the washing-up liquid that clears a festive dinner's dishes in one sink, because one squeeze cuts grease in cold water (in-house soak test, 2026).",
  },
};

function buildConceptTests(db: SeedDB, market: BrandMarketSeed, pack: DemoPackId): ConceptTest[] {
  /* Has proof and is still a draft, so the control has something to return to. */
  const positioning = market.positionings.find((p) => p.status === 'Draft' && p.proofLinks.length > 0);
  if (!positioning) return [];
  const segment = market.targetSegments.find((s) => s.id === positioning.targetSegmentId);
  return [
    {
      ...conceptTestFrom(positioning, segment?.personaIds ?? [], ownerFor(db, BRAND_STRATEGIST_ROLE)),
      id: 'CPT-001',
      sentOn: isoDaysAgo(3),
      ...(AUTHORED_TEST_STATEMENTS[pack]?.['CPT-001'] ? { statement: AUTHORED_TEST_STATEMENTS[pack]?.['CPT-001'] as string } : {}),
    },
  ];
}

const cache = new Map<DemoPackId, StpSeed>();

export function getStpSeed(pack: DemoPackId = activeDemoPackId()): StpSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const market = getBrandMarketSeed(pack);
  const cmo = ownerFor(db, TARGET_APPROVER_ROLE);
  const built: StpSeed = {
    segmentDetails: buildDetails(db, market, pack),
    scoring: [{ id: SCORING_MODEL_ID, weights: DEFAULT_WEIGHTS, savedOn: isoDaysAgo(21), savedByStakeholderId: cmo }],
    targetApprovals: [
      {
        id: 'TAP-001',
        segmentIds: market.targetSegments.filter((s) => s.isTarget).map((s) => s.id),
        approvedOn: isoDaysAgo(14),
        approvedByStakeholderId: cmo,
      },
    ],
    maps: [
      {
        id: MAP_ID,
        xAxis: { name: 'Price position', low: 'Value', high: 'Premium' },
        yAxis: { name: 'Proposition', low: 'Functional', high: 'Emotional' },
        points: Object.fromEntries(market.positionings.map((p) => [p.id, defaultPoint(p.id)])),
      },
    ],
    conceptTests: buildConceptTests(db, market, pack),
  };
  cache.set(pack, built);
  return built;
}

/** Every link in this module's seed. Empty means healthy. */
export function assertStpLinks(seed: StpSeed, market: BrandMarketSeed): string[] {
  const problems: string[] = [];
  const segmentIds = market.targetSegments.map((s) => s.id);
  const positioningIds = market.positionings.map((p) => p.id);
  for (const detail of seed.segmentDetails) {
    if (!segmentIds.includes(detail.id)) problems.push(`${detail.id} -> segment`);
  }
  for (const approval of seed.targetApprovals) {
    for (const id of approval.segmentIds) if (!segmentIds.includes(id)) problems.push(`${approval.id} -> segment`);
  }
  for (const map of seed.maps) {
    for (const id of Object.keys(map.points)) if (!positioningIds.includes(id)) problems.push(`${map.id} -> positioning`);
  }
  for (const test of seed.conceptTests) {
    if (!positioningIds.includes(test.positioningId)) problems.push(`${test.id} -> positioning`);
  }
  return problems;
}
