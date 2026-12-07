/**
 * M2.2 Customer Data Infrastructure and CDP: the rules behind the Customer data
 * page. People, consent and connectors live in `customerData.ts`; this module
 * adds identity rules and merges, the unified profile, audiences, activation
 * syncs and data quality, each as a pure function a test can prove.
 *
 * Three decisions worth knowing before changing anything here:
 *
 *   - A merge removes one profile from `customers.individuals`, so no sibling
 *     module counts that person twice, and keeps a snapshot on its own record.
 *     That snapshot is the only thing a reversal reads.
 *   - Consent stays filed under the id it was captured on, because X1 owns those
 *     rows. `graphConsent` re-points the rows of a merged profile at its survivor
 *     for reading, so a withdrawal on either half still stops a send.
 *   - Nothing here calls out. A sync is a local record of what a live run would
 *     have sent, and the page labels it as simulated.
 *
 * A merge record holds personal data only inside `before`. The audit trail is
 * append-only and shows an object as `{…}`, so a raw value in a top-level field
 * would reach readers without the PII role and outlive an erasure.
 */

import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, DEMO_NOW_MS } from '@/data/selectors/campaignSelectors';
import type { Notification, SeedDB, Segment } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { withOrgRights } from '@/lib/orgRoles';
import type { AppRole } from '@/lib/rbac';
import { getAccountsSeed, type Account, type AccountContact } from './accounts';
import {
  CONSENT_CHANNELS,
  LIFECYCLE_STAGES,
  consentDecision,
  filterByConsent,
  getCustomerDataSeed,
  maskEmail,
  maskPhone,
  type BrandRelationship,
  type ConsentChannel,
  type ConsentNotice,
  type ConsentRecord,
  type Connector,
  type EnforcementLogEntry,
  type Individual,
  type RelationshipKind,
} from './customerData';
import { businessModelOf, getEnterpriseDB, showsAccounts, showsHouseholds } from './index';
import { ERASURE_PATCH } from './privacy';
import { trendFor, type GovernedTileView } from './scorecard';
import { stableFraction } from './strategy';
import type { BusinessModel, EnterpriseDB } from './types';
import { brandLabel } from '@/data/enterprise/accessUsers';

export const CUSTOMER_COLLECTIONS = {
  rules: 'customers.identityRules',
  merges: 'customers.merges',
  audiences: 'customers.audiences',
  syncRuns: 'customers.syncRuns',
  settings: 'customers.settings',
  qualityRuns: 'customers.qualityRuns',
  qualityIncidents: 'customers.qualityIncidents',
  /* CUST-001: what consumer care records on a profile (customerCare.ts). */
  cases: 'customers.cases',
  notes: 'customers.notes',
} as const;

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

/** The spec's data architect and data engineer: rules, merges, the minimum size. */
export const IDENTITY_ADMIN_ROLE: AppRole = 'Platform Admin';
/** The spec's data owner, who receives data quality alerts. */
export const DATA_OWNER_ROLE: AppRole = 'Platform Admin';
/**
 * The spec's marketing operations role: audiences, activation and persona assignment.
 * XC-020: the Platform Admin keeps the sources and identity rules (`canManageIdentity`)
 * and reads the audiences, which are their owners' business.
 */
export const MARKETING_OPS_ROLES: readonly AppRole[] = ['Campaign Manager'];

/** M2.2: the MarTech specialist configures match rules and the minimum size. */
const IDENTITY_ROLES: readonly AppRole[] = withOrgRights<AppRole>([IDENTITY_ADMIN_ROLE], 'customers', 'M');
/** The Customer Relationship Specialist's service record is the persona on a relationship (proposed). */
const CUSTOMER_RECORD_ROLES: readonly AppRole[] = withOrgRights<AppRole>(MARKETING_OPS_ROLES, 'customers', 'E');

export const canManageIdentity = (role: AppRole): boolean => IDENTITY_ROLES.includes(role);
export const canManageAudiences = (role: AppRole): boolean => MARKETING_OPS_ROLES.includes(role);
export const canEditCustomerRecord = (role: AppRole): boolean => CUSTOMER_RECORD_ROLES.includes(role);

/* ------------------------------------------------------------------ */
/* Scope                                                               */
/* ------------------------------------------------------------------ */

export interface CustomerScope {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
}

/** Brands carry no unit of their own, so a brand is in a unit it runs campaigns in. */
export function brandIdsInScope(scope: CustomerScope, db: Pick<SeedDB, 'brands' | 'campaigns'>): string[] {
  return db.brands
    .map((b) => b.id)
    .filter(
      (id) =>
        (!scope.brandId || id === scope.brandId) &&
        (!scope.businessUnitId ||
          db.campaigns.some((c) => c.brandId === id && c.businessUnitId === scope.businessUnitId)),
    );
}

export interface PeopleInScope {
  individuals: Individual[];
  relationships: BrandRelationship[];
}

/** A person is in scope through a relationship, so one graph reads per brand. */
export function peopleInScope(
  individuals: readonly Individual[],
  relationships: readonly BrandRelationship[],
  scope: CustomerScope,
  db: Pick<SeedDB, 'brands' | 'campaigns'>,
): PeopleInScope {
  const brands = new Set(brandIdsInScope(scope, db));
  const rows = relationships.filter((r) => brands.has(r.brandId));
  const linked = new Set(rows.map((r) => r.individualId));
  const people = individuals.filter(
    (p) => linked.has(p.id) && (!scope.regionId || p.regionId === scope.regionId),
  );
  const ids = new Set(people.map((p) => p.id));
  return { individuals: people, relationships: rows.filter((r) => ids.has(r.individualId)) };
}

export function connectorInScope(connector: Pick<Connector, 'brandIds'>, brandIds: readonly string[]): boolean {
  return connector.brandIds.length === 0 || connector.brandIds.some((id) => brandIds.includes(id));
}

/* ------------------------------------------------------------------ */
/* FR-2.2.01 Sources                                                   */
/* ------------------------------------------------------------------ */

export function cdpSources(connectors: readonly Connector[]): Connector[] {
  return connectors.filter((c) => c.feedsCdp);
}

/** Destinations are the connectors the CDP itself feeds. */
export function cdpDestinations(connectors: readonly Connector[]): Connector[] {
  return connectors.filter((c) => c.source === 'CDP');
}

export function failedSources(sources: readonly Connector[]): Connector[] {
  return sources.filter((c) => c.enabled && c.status === 'Failed');
}

/** The acceptance check: one failed source turns the module header amber. */
export function headerTone(sources: readonly Connector[]): 'amber' | 'default' {
  return failedSources(sources).length > 0 ? 'amber' : 'default';
}

/** X7 owns field mappings, so a source opens there. */
export function mappingPath(connectorId: string): string {
  return `/integrations?connector=${connectorId}`;
}

/* ------------------------------------------------------------------ */
/* FR-2.2.02 Identity rules                                            */
/* ------------------------------------------------------------------ */

export type MatchKey = 'email' | 'phone' | 'deviceId' | 'accountId';

export const MATCH_KEY_LABEL: Record<MatchKey, string> = {
  email: 'Email',
  phone: 'Phone',
  deviceId: 'Device ID',
  accountId: 'Account ID',
};

export interface IdentityRule {
  id: string;
  key: MatchKey;
  enabled: boolean;
  /** 1 runs first. */
  priority: number;
}

export const REVERSAL_WINDOW_DAYS = 30;

/**
 * A phone or a device can be shared, and an account id names a company rather
 * than a person, so these match only when the name agrees as well.
 */
const NEEDS_NAME: readonly MatchKey[] = ['phone', 'deviceId', 'accountId'];

export const MATCH_KEY_HINT: Record<MatchKey, string> = {
  email: 'Same address, on its own.',
  phone: 'Same number and same name. A shared number is held for review.',
  deviceId: 'Same device and same name. A shared device is held for review.',
  accountId: 'Same account and same name.',
};

export function activeRules(rules: readonly IdentityRule[]): IdentityRule[] {
  return rules.filter((r) => r.enabled).sort((a, b) => a.priority - b.priority);
}

export function rulesInOrder(rules: readonly IdentityRule[]): IdentityRule[] {
  return [...rules].sort((a, b) => a.priority - b.priority);
}

/** Moves a rule one place and renumbers, so priorities stay 1 to n. */
export function moveRule(rules: readonly IdentityRule[], ruleId: string, step: -1 | 1): IdentityRule[] {
  const ordered = rulesInOrder(rules);
  const from = ordered.findIndex((r) => r.id === ruleId);
  const to = from + step;
  if (from < 0 || to < 0 || to >= ordered.length) return ordered;
  [ordered[from], ordered[to]] = [ordered[to], ordered[from]];
  return ordered.map((rule, index) => ({ ...rule, priority: index + 1 }));
}

/** What a preview was run for, so a change to the rules needs a fresh one. */
export function ruleSignature(rules: readonly IdentityRule[]): string {
  return activeRules(rules).map((r) => r.key).join('>');
}

export function ruleActivationBlockers(rules: readonly IdentityRule[], previewedSignature: string | null): string[] {
  if (activeRules(rules).length === 0) return ['Turn on at least one match rule.'];
  if (previewedSignature !== ruleSignature(rules)) return ['Run the match preview for this rule order first.'];
  return [];
}

const normal = (text: string): string => text.trim().toLowerCase();
const pairKey = (a: string, b: string): string => [a, b].sort().join('|');
const sequence = (id: string): number => Number(id.replace(/\D/g, '')) || 0;
const nextSeq = (rows: readonly { id: string }[]): number => Math.max(0, ...rows.map((r) => sequence(r.id))) + 1;
const padded = (prefix: string, n: number): string => `${prefix}-${String(n).padStart(3, '0')}`;

function keyValues(person: Individual, key: MatchKey, relationships: readonly BrandRelationship[]): string[] {
  if (key === 'email') return person.email ? [normal(person.email)] : [];
  if (key === 'phone') return person.phone ? [person.phone.replace(/\D/g, '')] : [];
  if (key === 'deviceId') return person.deviceId ? [person.deviceId] : [];
  return relationships.flatMap((r) => (r.individualId === person.id && r.accountId ? [r.accountId] : []));
}

function shownValue(person: Individual, key: MatchKey, matched: string): string {
  if (key === 'email') return person.email;
  if (key === 'phone') return person.phone;
  return matched;
}

/** Fuller profile first, then the older one, then the lower id, so the choice is stable. */
function survivorOf(a: Individual, b: Individual, relationships: readonly BrandRelationship[]): [Individual, Individual] {
  const weight = (p: Individual) => relationships.filter((r) => r.individualId === p.id).length * 2 + (p.householdId ? 1 : 0);
  const order =
    weight(b) - weight(a) || Date.parse(a.firstSeen) - Date.parse(b.firstSeen) || sequence(a.id) - sequence(b.id);
  return order <= 0 ? [a, b] : [b, a];
}

export interface ProposedMerge {
  id: string;
  survivorId: string;
  mergedId: string;
  ruleKey: MatchKey;
  /** Raw key. Pass it through `displayKey` before showing it. */
  matchedValue: string;
}

export interface HeldPair {
  id: string;
  firstId: string;
  secondId: string;
  ruleKey: MatchKey;
  matchedValue: string;
  reason: string;
}

export interface MatchPreview {
  merges: ProposedMerge[];
  held: HeldPair[];
}

/**
 * Rules run in priority order. A profile claimed by a higher rule is gone before
 * a lower one runs, so the order decides which rule a match is credited to and
 * what a later rule can still reach. A pair an admin has already pulled apart is
 * not proposed again.
 */
export function matchPreview(
  rules: readonly IdentityRule[],
  individuals: readonly Individual[],
  relationships: readonly BrandRelationship[],
  merges: readonly Pick<MergeRecord, 'survivorId' | 'mergedId' | 'status'>[] = [],
): MatchPreview {
  const separated = new Set(
    merges.filter((m) => m.status === 'Reversed').map((m) => pairKey(m.survivorId, m.mergedId)),
  );
  const people = individuals.filter((p) => !p.anonymised);
  const claimed = new Set<string>();
  const seen = new Set<string>();
  const preview: MatchPreview = { merges: [], held: [] };

  for (const rule of activeRules(rules)) {
    const groups = new Map<string, Individual[]>();
    for (const person of people) {
      for (const value of new Set(keyValues(person, rule.key, relationships))) {
        groups.set(value, [...(groups.get(value) ?? []), person]);
      }
    }
    for (const [value, group] of groups) {
      for (let i = 0; i < group.length; i += 1) {
        for (let j = i + 1; j < group.length; j += 1) {
          const [a, b] = [group[i], group[j]];
          const id = pairKey(a.id, b.id);
          if (seen.has(id) || claimed.has(a.id) || claimed.has(b.id)) continue;
          const held = (reason: string) => {
            seen.add(id);
            preview.held.push({
              id,
              firstId: a.id,
              secondId: b.id,
              ruleKey: rule.key,
              matchedValue: shownValue(a, rule.key, value),
              reason,
            });
          };
          if (separated.has(id)) {
            held('An admin reversed this merge, so it is not proposed again.');
          } else if (NEEDS_NAME.includes(rule.key) && normal(a.name) !== normal(b.name)) {
            /* Everyone at a company shares its account id, which is not news. */
            if (rule.key !== 'accountId') held(`Same ${MATCH_KEY_LABEL[rule.key].toLowerCase()}, different names.`);
          } else {
            const [survivor, merged] = survivorOf(a, b, relationships);
            seen.add(id);
            claimed.add(merged.id);
            preview.merges.push({
              id,
              survivorId: survivor.id,
              mergedId: merged.id,
              ruleKey: rule.key,
              matchedValue: shownValue(a, rule.key, value),
            });
          }
        }
      }
    }
  }
  return preview;
}

/* ------------------------------------------------------------------ */
/* FR-2.2.02 Merges and reversal                                       */
/* ------------------------------------------------------------------ */

export type MergeStatus = 'Active' | 'Reversed';

export interface MergeRecord {
  id: string;
  survivorId: string;
  mergedId: string;
  ruleKey: MatchKey;
  /** ISO timestamp */
  mergedAt: string;
  mergedByStakeholderId: string;
  status: MergeStatus;
  reversedAt?: string;
  reversedByStakeholderId?: string;
  /** Everything a reversal needs, as it stood before the merge. */
  before: {
    survivor: Individual;
    merged: Individual;
    relationships: BrandRelationship[];
  };
}

export interface GraphState {
  individuals: Individual[];
  relationships: BrandRelationship[];
}

export interface MergePlan {
  record: MergeRecord;
  survivorPatch: Partial<Individual>;
  moved: { id: string; patch: Partial<BrandRelationship> }[];
  /** Same brand, kind, account and product as a row the survivor already holds. */
  collapsed: string[];
}

export interface MergeStamp {
  id: string;
  at: string;
  byStakeholderId: string;
}

const sameRelationship = (a: BrandRelationship, b: BrandRelationship): boolean =>
  a.brandId === b.brandId && a.kind === b.kind && a.accountId === b.accountId && a.productId === b.productId;

const furtherStage = (a: Individual, b: Individual): Individual['lifecycleStage'] =>
  LIFECYCLE_STAGES.indexOf(a.lifecycleStage) >= LIFECYCLE_STAGES.indexOf(b.lifecycleStage)
    ? a.lifecycleStage
    : b.lifecycleStage;

export function planMerge(proposal: ProposedMerge, state: GraphState, stamp: MergeStamp): MergePlan | null {
  const survivor = state.individuals.find((p) => p.id === proposal.survivorId);
  const merged = state.individuals.find((p) => p.id === proposal.mergedId);
  if (!survivor || !merged) return null;
  const theirs = state.relationships.filter((r) => r.individualId === merged.id);
  const ours = state.relationships.filter((r) => r.individualId === survivor.id);
  const collapsed = theirs.filter((r) => ours.some((o) => sameRelationship(o, r)));
  return {
    record: {
      id: stamp.id,
      survivorId: survivor.id,
      mergedId: merged.id,
      ruleKey: proposal.ruleKey,
      mergedAt: stamp.at,
      mergedByStakeholderId: stamp.byStakeholderId,
      status: 'Active',
      before: { survivor, merged, relationships: theirs },
    },
    survivorPatch: {
      householdId: survivor.householdId ?? merged.householdId,
      lifecycleStage: furtherStage(survivor, merged),
      firstSeen: survivor.firstSeen <= merged.firstSeen ? survivor.firstSeen : merged.firstSeen,
    },
    moved: theirs
      .filter((r) => !collapsed.includes(r))
      .map((r) => ({ id: r.id, patch: { individualId: survivor.id } })),
    collapsed: collapsed.map((r) => r.id),
  };
}

export function applyMergePlan(state: GraphState, plan: MergePlan): GraphState {
  const { survivorId, mergedId } = plan.record;
  return {
    individuals: state.individuals
      .filter((p) => p.id !== mergedId)
      .map((p) => (p.id === survivorId ? { ...p, ...plan.survivorPatch } : p)),
    relationships: state.relationships
      .filter((r) => !plan.collapsed.includes(r.id))
      .map((r) => ({ ...r, ...plan.moved.find((m) => m.id === r.id)?.patch })),
  };
}

/** Each plan sees the last one's result, so a survivor can absorb two profiles. */
export function planActivation(
  proposals: readonly ProposedMerge[],
  state: GraphState,
  existing: readonly MergeRecord[],
  byStakeholderId: string,
  at: string = DEMO_NOW_ISO,
): MergePlan[] {
  const plans: MergePlan[] = [];
  let current = state;
  let n = nextSeq(existing);
  for (const proposal of proposals) {
    const plan = planMerge(proposal, current, { id: padded('MRG', n), at, byStakeholderId });
    if (!plan) continue;
    plans.push(plan);
    current = applyMergePlan(current, plan);
    n += 1;
  }
  return plans;
}

export function reversalDeadline(merge: Pick<MergeRecord, 'mergedAt'>): string {
  return new Date(Date.parse(merge.mergedAt) + REVERSAL_WINDOW_DAYS * 86_400_000).toISOString();
}

export const SURVIVOR_GONE = 'The surviving profile is no longer in the graph.';

/**
 * CUST-002. Who reverses a merge when the reader cannot: the person holding the identity
 * rules (the MarTech / Marketing Automation Specialist), else the identity admin.
 */
export function reversalOwner<T extends { id: string; role: string }>(people: readonly T[]): T | undefined {
  return people.find((p) => p.role !== IDENTITY_ADMIN_ROLE && canManageIdentity(p.role as AppRole))
    ?? people.find((p) => p.role === IDENTITY_ADMIN_ROLE);
}

/**
 * CUST-002. Reverse is for every role with Customer data edit right; a merge whose kept
 * profile is outside the reader's view names who can reverse it instead of reading as gone.
 */
export const canReverseMerge = (role: AppRole): boolean => canManageIdentity(role) || canEditCustomerRecord(role);

/** Empty means the merge can be reversed. */
export function unmergeBlockers(
  merge: MergeRecord,
  merges: readonly MergeRecord[],
  individuals: readonly Individual[],
  nowMs: number = DEMO_NOW_MS,
): string[] {
  if (merge.status === 'Reversed') return ['Already reversed.'];
  if (nowMs > Date.parse(reversalDeadline(merge))) {
    return [`The ${REVERSAL_WINDOW_DAYS}-day reversal window has closed.`];
  }
  /* A snapshot is only true of the moment before this merge, so a later merge
     on either profile has to come off first. */
  const parties = [merge.survivorId, merge.mergedId];
  const later = merges.find(
    (m) =>
      m.status === 'Active' &&
      sequence(m.id) > sequence(merge.id) &&
      (parties.includes(m.survivorId) || parties.includes(m.mergedId)),
  );
  if (later) return [`Reverse ${later.id} first. It merged one of these profiles afterwards.`];
  const survivor = individuals.find((p) => p.id === merge.survivorId);
  if (!survivor) return [SURVIVOR_GONE];
  /* Restoring the snapshot would bring back what an erasure removed. */
  if (survivor.anonymised) return ['This profile has been erased, so it cannot be restored.'];
  return [];
}

export interface UnmergePlan {
  restore: Individual;
  survivorPatch: Partial<Individual>;
  moved: { id: string; patch: Partial<BrandRelationship> }[];
  recreated: BrandRelationship[];
  recordPatch: Partial<MergeRecord>;
}

export function planUnmerge(
  merge: MergeRecord,
  state: GraphState,
  byStakeholderId: string,
  at: string = DEMO_NOW_ISO,
): UnmergePlan {
  const { survivor, merged, relationships } = merge.before;
  const live = state.individuals.find((p) => p.id === survivor.id);
  /* Fields the merge filled in have to be cleared, not just left alone. */
  const cleared = Object.fromEntries(Object.keys(live ?? {}).map((key) => [key, undefined]));
  return {
    restore: merged,
    survivorPatch: { ...cleared, ...survivor },
    moved: relationships
      .filter((r) => state.relationships.some((row) => row.id === r.id))
      .map((r) => ({ id: r.id, patch: r })),
    recreated: relationships.filter((r) => !state.relationships.some((row) => row.id === r.id)),
    recordPatch: { status: 'Reversed', reversedAt: at, reversedByStakeholderId: byStakeholderId },
  };
}

export function applyUnmergePlan(state: GraphState, merge: MergeRecord, plan: UnmergePlan): GraphState {
  return {
    individuals: [
      plan.restore,
      ...state.individuals.map((p) => (p.id === merge.survivorId ? { ...p, ...plan.survivorPatch } : p)),
    ],
    relationships: [
      ...plan.recreated,
      ...state.relationships.map((r) => ({ ...r, ...plan.moved.find((m) => m.id === r.id)?.patch })),
    ],
  };
}

/** The key a merge matched on, read from its snapshot. Empty once erased. */
export function mergeKeyValue(merge: Pick<MergeRecord, 'ruleKey' | 'before'>): string {
  const { survivor, relationships } = merge.before;
  if (merge.ruleKey === 'accountId') return relationships.find((r) => r.accountId)?.accountId ?? '';
  return survivor[merge.ruleKey];
}

const erasedCopy = (person: Individual): Individual => ({ ...person, ...ERASURE_PATCH });

/**
 * FR-X1.04. A snapshot is personal data, so it cannot outlive an erasure, and
 * `unmergeBlockers` has already stopped it being needed. An active merge is one
 * person, so both halves go. A reversed merge is two, so only the erased half does.
 */
export function erasedMergePatches(
  merges: readonly MergeRecord[],
  individuals: readonly Individual[],
): { id: string; patch: Pick<MergeRecord, 'before'> }[] {
  const erased = new Set(individuals.filter((p) => p.anonymised).map((p) => p.id));
  return merges.flatMap((merge) => {
    const { survivor, merged } = merge.before;
    const onePerson = merge.status === 'Active' && erased.has(merge.survivorId);
    const wipeSurvivor = erased.has(survivor.id) && !survivor.anonymised;
    const wipeMerged = (onePerson || erased.has(merged.id)) && !merged.anonymised;
    if (!wipeSurvivor && !wipeMerged) return [];
    return [
      {
        id: merge.id,
        patch: {
          before: {
            ...merge.before,
            survivor: wipeSurvivor ? erasedCopy(survivor) : survivor,
            merged: wipeMerged ? erasedCopy(merged) : merged,
          },
        },
      },
    ];
  });
}

export type MergeState = 'Reversible' | 'Window closed' | 'Reversed';

export function mergeState(merge: MergeRecord, nowMs: number = DEMO_NOW_MS): MergeState {
  if (merge.status === 'Reversed') return 'Reversed';
  return nowMs > Date.parse(reversalDeadline(merge)) ? 'Window closed' : 'Reversible';
}

function mergeAliases(merges: readonly MergeRecord[]): Map<string, string> {
  const direct = new Map(merges.filter((m) => m.status === 'Active').map((m) => [m.mergedId, m.survivorId]));
  const resolved = new Map<string, string>();
  for (const id of direct.keys()) {
    let target = direct.get(id) as string;
    while (direct.has(target)) target = direct.get(target) as string;
    resolved.set(id, target);
  }
  return resolved;
}

/**
 * The consent rows as the identity graph reads them. `consentDecision` then
 * applies unchanged, and a withdrawal on a merged profile still wins.
 */
export function graphConsent(records: readonly ConsentRecord[], merges: readonly MergeRecord[]): ConsentRecord[] {
  const aliases = mergeAliases(merges);
  return records.map((r) => {
    const survivor = aliases.get(r.individualId);
    return survivor ? { ...r, individualId: survivor } : r;
  });
}

/** Where a merged profile went, for a link that still points at it. */
export function survivorOfMerged(id: string, merges: readonly MergeRecord[]): string | undefined {
  return mergeAliases(merges).get(id);
}

/* ------------------------------------------------------------------ */
/* FR-2.2.03 Masking and search                                        */
/* ------------------------------------------------------------------ */

export function displayEmail(email: string, showPii: boolean): string {
  return showPii ? email : maskEmail(email);
}

export function displayPhone(phone: string, showPii: boolean): string {
  return showPii ? phone : maskPhone(phone);
}

/** A match key is only as sensitive as the field it came from. */
export function displayKey(key: MatchKey, value: string, showPii: boolean): string {
  if (key === 'email') return displayEmail(value, showPii);
  if (key === 'phone') return displayPhone(value, showPii);
  return value;
}

export interface ProfileRow {
  id: string;
  person: Individual;
  relationships: BrandRelationship[];
  accounts: Account[];
}

export function profileRows(
  individuals: readonly Individual[],
  relationships: readonly BrandRelationship[],
  accounts: readonly Account[],
): ProfileRow[] {
  return individuals.map((person) => {
    const rows = relationships.filter((r) => r.individualId === person.id);
    return {
      id: person.id,
      person,
      relationships: rows,
      accounts: accounts.filter((a) => rows.some((r) => r.accountId === a.id)),
    };
  });
}

/**
 * Everything a search may read. FR-X4.04: without the PII role email and phone
 * are not in it at all, in raw or masked form, so a search for one finds nothing.
 */
export function profileSearchText(row: ProfileRow, showPii: boolean): string {
  const { person } = row;
  return [
    person.id,
    person.customerId,
    person.name,
    ...row.accounts.flatMap((a) => [a.id, a.name]),
    ...(showPii ? [person.email, person.phone] : []),
  ].join(' ');
}

export function searchProfiles(query: string, rows: readonly ProfileRow[], showPii: boolean): ProfileRow[] {
  const needle = normal(query);
  if (!needle) return [...rows];
  return rows.filter((row) => normal(profileSearchText(row, showPii)).includes(needle));
}

/* ------------------------------------------------------------------ */
/* FR-2.2.03 Unified profile                                           */
/* ------------------------------------------------------------------ */

export const RELATIONSHIP_LABEL: Record<RelationshipKind, string> = {
  'account-contact': 'Account contact',
  customer: 'Customer',
  subscriber: 'Subscriber',
};

export const MODEL_LABEL: Record<BusinessModel, string> = { B2B: 'B2B', B2C: 'B2C', mixed: 'Mixed' };

/** SC-01. Household for B2C and mixed brands, buying committee for B2B and mixed. */
export function profileSections(
  relationships: readonly BrandRelationship[],
  edb: EnterpriseDB = getEnterpriseDB(),
): { household: boolean; committee: boolean } {
  const model = (r: BrandRelationship) => businessModelOf(r.brandId, edb);
  return {
    household: relationships.some((r) => showsHouseholds(model(r))),
    committee: relationships.some((r) => r.kind === 'account-contact' && showsAccounts(model(r))),
  };
}

export interface ConsentCell {
  brandId: string;
  channel: ConsentChannel;
  allowed: boolean;
  reason: string;
}

/** One cell per brand and channel, each from the shared rule. */
export function consentGrid(
  person: Pick<Individual, 'id' | 'regionId'>,
  brandIds: readonly string[],
  consent: readonly ConsentRecord[],
  notices: readonly ConsentNotice[],
  relationships: readonly BrandRelationship[],
): ConsentCell[] {
  return brandIds.flatMap((brandId) =>
    CONSENT_CHANNELS.map((channel) => {
      const decision = consentDecision(
        { individualId: person.id, brandId, channel, market: person.regionId },
        consent,
        notices,
        relationships,
      );
      return { brandId, channel, allowed: decision.allowed, reason: decision.reason };
    }),
  );
}

const personaPools = new Map<DemoPackId, string[]>();

/** Consumers draw from customer personas that no buying role has claimed. */
function consumerPersonas(pack: DemoPackId): string[] {
  const cached = personaPools.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const taken = new Set(Object.values(getAccountsSeed(pack).personaByRole));
  const customers = db.customerPersonas.filter(
    (p) => db.audiences.find((a) => a.id === p.audienceId)?.audienceKind === 'customer',
  );
  const free = customers.filter((p) => !taken.has(p.id));
  const pool = (free.length > 0 ? free : customers.length > 0 ? customers : db.customerPersonas).map((p) => p.id);
  personaPools.set(pack, pool);
  return pool;
}

export interface PersonaAssignment {
  personaId: string;
  /** Suggested until someone confirms it on the relationship. */
  source: 'Assigned' | 'Suggested';
}

/**
 * AUTO-003. Whether a persona serves a brand. A persona with no brand rows in the data set
 * (every pack but Meridian) serves every brand, so those packs are unchanged.
 */
export function personaServesBrand(personaId: string, brandId: string, pack: DemoPackId = activeDemoPackId()): boolean {
  const serves = getPackDB(pack).customerPersonas.find((p) => p.id === personaId)?.servesBrandIds;
  return !serves || serves.includes(brandId);
}

/** Persona is held per brand: the relationship carries it, not the person. */
export function personaOf(
  relationship: BrandRelationship,
  pack: DemoPackId = activeDemoPackId(),
): PersonaAssignment {
  if (relationship.personaId) return { personaId: relationship.personaId, source: 'Assigned' };
  /* AUTO-003: a suggestion comes from the personas that serve the relationship's brand,
     where the data set says which (Meridian only), so no brand gets another's shopper. */
  const all = consumerPersonas(pack);
  const own = all.filter((id) => personaServesBrand(id, relationship.brandId, pack));
  const pool = own.length > 0 ? own : all;
  const index = Math.floor(stableFraction(`persona-${relationship.id}`) * pool.length);
  return { personaId: pool[index], source: 'Suggested' };
}

/** Persona to audience to segment, the links the seed already holds. */
export function segmentMemberships(
  relationships: readonly BrandRelationship[],
  db: Pick<SeedDB, 'customerPersonas' | 'audiences' | 'segments'>,
  pack: DemoPackId = activeDemoPackId(),
): Segment[] {
  const ids = new Set(
    relationships.flatMap((r) => {
      const persona = db.customerPersonas.find((p) => p.id === personaOf(r, pack).personaId);
      return db.audiences.find((a) => a.id === persona?.audienceId)?.segmentIds ?? [];
    }),
  );
  return db.segments.filter((s) => ids.has(s.id));
}

export interface CommitteeRow {
  id: string;
  account: Account;
  contact: AccountContact;
}

export function committeeRows(
  relationships: readonly BrandRelationship[],
  accounts: readonly Account[],
  contacts: readonly AccountContact[],
): CommitteeRow[] {
  return relationships.flatMap((r) => {
    const account = accounts.find((a) => a.id === r.accountId);
    const contact = contacts.find((c) => c.id === r.contactId);
    return r.kind === 'account-contact' && account && contact ? [{ id: r.id, account, contact }] : [];
  });
}

export const EVENT_WINDOW_DAYS = 90;
/** Events no key resolves, as a share of those that do. Seeded. */
const ANONYMOUS_EVENT_SHARE = 0.03;

const CONTACT_EVENTS = ['Webinar attended', 'Whitepaper downloaded', 'Demo requested', 'Email clicked', 'Pricing page viewed'];
const CONSUMER_EVENTS = ['App session', 'Email opened', 'Store visit', 'Loyalty points earned', 'Support chat'];

export interface ProfileEvent {
  id: string;
  relationshipId: string;
  brandId: string;
  label: string;
  /** ISO timestamp */
  at: string;
  /** The key that resolved this event to the profile. */
  matchKey: MatchKey;
}

const eventCache = new Map<string, ProfileEvent[]>();

/** Keyed on the relationship, so a person's events follow it through a merge. */
export function relationshipEvents(
  relationship: BrandRelationship,
  pack: DemoPackId = activeDemoPackId(),
): ProfileEvent[] {
  const cacheKey = `${pack}:${relationship.id}`;
  const cached = eventCache.get(cacheKey);
  if (cached) return cached;
  const product = getEnterpriseDB(pack).products.find((p) => p.id === relationship.productId);
  const labels =
    relationship.kind === 'account-contact'
      ? CONTACT_EVENTS
      : [...CONSUMER_EVENTS, ...(product ? [`Bought ${product.name}`] : ['Purchase'])];
  const count = 3 + Math.floor(stableFraction(`event-count-${relationship.id}`) * 6);
  const events = Array.from({ length: count }, (_, index): ProfileEvent => {
    const key = `event-${relationship.id}-${index}`;
    const roll = stableFraction(`${key}-key`);
    const matchKey: MatchKey =
      roll < 0.45 ? 'email' : roll < 0.85 ? 'deviceId' : roll < 0.95 || !relationship.accountId ? 'phone' : 'accountId';
    return {
      id: `EVT-${relationship.id}-${index + 1}`,
      relationshipId: relationship.id,
      brandId: relationship.brandId,
      label: labels[Math.floor(stableFraction(`${key}-label`) * labels.length)],
      at: new Date(DEMO_NOW_MS - stableFraction(`${key}-at`) * EVENT_WINDOW_DAYS * 86_400_000).toISOString(),
      matchKey,
    };
  });
  eventCache.set(cacheKey, events);
  return events;
}

/** Newest first, inside the 90-day window. */
export function eventTimeline(
  relationships: readonly BrandRelationship[],
  pack: DemoPackId = activeDemoPackId(),
  nowMs: number = DEMO_NOW_MS,
): ProfileEvent[] {
  const earliest = nowMs - EVENT_WINDOW_DAYS * 86_400_000;
  return relationships
    .flatMap((r) => relationshipEvents(r, pack))
    .filter((e) => Date.parse(e.at) >= earliest && Date.parse(e.at) <= nowMs)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/* ------------------------------------------------------------------ */
/* FR-2.2.04 Audience builder                                          */
/* ------------------------------------------------------------------ */

export type RuleJoin = 'AND' | 'OR';
export type FieldType = 'choice' | 'text' | 'number' | 'flag';
export type Operator = 'is' | 'is not' | 'contains' | 'at least' | 'at most' | 'is set' | 'is not set';

export type AudienceFieldKey =
  | 'lifecycleStage'
  | 'regionId'
  | 'language'
  | 'relationshipKind'
  | 'productId'
  | 'personaId'
  | 'consentEmail'
  | 'consentSms'
  | 'consentAds'
  | 'events90'
  | 'daysKnown'
  | 'household'
  | 'accountName'
  | 'buyingRole'
  | 'loyaltyTier';

export interface AudienceField {
  key: AudienceFieldKey;
  label: string;
  type: FieldType;
  /** SC-01: which brands the field exists for. `loyalty`: a consumer brand on a pack with a loyalty programme. */
  appliesTo: 'all' | 'accounts' | 'households' | 'loyalty';
}

/** Email and phone are left out on purpose: a live count would answer questions about a masked value. */
export const AUDIENCE_FIELDS: readonly AudienceField[] = [
  { key: 'lifecycleStage', label: 'Lifecycle stage', type: 'choice', appliesTo: 'all' },
  { key: 'regionId', label: 'Region', type: 'choice', appliesTo: 'all' },
  { key: 'language', label: 'Language', type: 'choice', appliesTo: 'all' },
  { key: 'relationshipKind', label: 'Relationship', type: 'choice', appliesTo: 'all' },
  { key: 'productId', label: 'Product', type: 'choice', appliesTo: 'all' },
  { key: 'personaId', label: 'Persona', type: 'choice', appliesTo: 'all' },
  { key: 'consentEmail', label: 'Email consent', type: 'choice', appliesTo: 'all' },
  { key: 'consentSms', label: 'SMS consent', type: 'choice', appliesTo: 'all' },
  { key: 'consentAds', label: 'Ads consent', type: 'choice', appliesTo: 'all' },
  { key: 'events90', label: 'Events in 90 days', type: 'number', appliesTo: 'all' },
  { key: 'daysKnown', label: 'Days since first seen', type: 'number', appliesTo: 'all' },
  { key: 'household', label: 'In a household', type: 'flag', appliesTo: 'households' },
  { key: 'accountName', label: 'Account name', type: 'text', appliesTo: 'accounts' },
  { key: 'buyingRole', label: 'Buying role', type: 'choice', appliesTo: 'accounts' },
  { key: 'loyaltyTier', label: 'Loyalty tier', type: 'choice', appliesTo: 'loyalty' },
];

export const OPERATORS: Record<FieldType, readonly Operator[]> = {
  choice: ['is', 'is not'],
  text: ['contains', 'is', 'is not'],
  number: ['at least', 'at most'],
  flag: ['is set', 'is not set'],
};

const fieldOf = (key: AudienceFieldKey): AudienceField =>
  AUDIENCE_FIELDS.find((f) => f.key === key) ?? AUDIENCE_FIELDS[0];

export function fieldsForBrand(brandId: string, edb: EnterpriseDB = getEnterpriseDB()): AudienceField[] {
  const model = businessModelOf(brandId, edb);
  return AUDIENCE_FIELDS.filter(
    (f) =>
      f.appliesTo === 'all' ||
      (f.appliesTo === 'households' && showsHouseholds(model)) ||
      (f.appliesTo === 'loyalty' && showsHouseholds(model) && (edb.tradeAccounts?.loyaltyTiers.length ?? 0) > 0) ||
      (f.appliesTo === 'accounts' && showsAccounts(model)),
  );
}

/**
 * AUTO-002. A consumer's tier in the pack's loyalty programme, best first: an advocate
 * holds the top tier, a customer the next, a subscriber the entry tier. A retailer
 * buyer holds none, even one who also buys, and neither does anyone on a pack with no
 * programme. `rows` are all of the person's relationships.
 */
export function loyaltyTierOf(
  person: Pick<Individual, 'lifecycleStage'>,
  rows: readonly Pick<BrandRelationship, 'kind'>[],
  tiers: readonly string[],
): string | undefined {
  if (tiers.length === 0 || rows.length === 0 || rows.some((r) => r.kind === 'account-contact')) return undefined;
  if (person.lifecycleStage === 'Advocate') return tiers[0];
  if (person.lifecycleStage === 'Customer') return tiers[Math.min(1, tiers.length - 1)];
  return tiers[tiers.length - 1];
}

export interface AudienceCondition {
  id: string;
  field: AudienceFieldKey;
  operator: Operator;
  value: string;
}

export interface AudienceGroup {
  id: string;
  /** How the conditions inside this group combine. */
  join: RuleJoin;
  conditions: AudienceCondition[];
}

export interface AudienceRule {
  /** How the groups combine. */
  join: RuleJoin;
  groups: AudienceGroup[];
}

export const REFRESH_SCHEDULES = ['Hourly', 'Daily', 'Weekly'] as const;
export type RefreshSchedule = (typeof REFRESH_SCHEDULES)[number];

export type AudienceStatus = 'Draft' | 'Active';

export interface CdpAudience {
  id: string;
  name: string;
  brandId: string;
  ownerStakeholderId: string;
  refreshSchedule: RefreshSchedule;
  destinationIds: string[];
  rule: AudienceRule;
  status: AudienceStatus;
  /** ISO timestamp */
  activatedAt?: string;
}

export interface AudienceContext {
  pack: DemoPackId;
  individuals: readonly Individual[];
  relationships: readonly BrandRelationship[];
  /** The graph view of consent, from `graphConsent`. */
  consent: readonly ConsentRecord[];
  notices: readonly ConsentNotice[];
  accounts: readonly Account[];
  contacts: readonly AccountContact[];
}

export const CONSENT_ALLOWED = 'Allowed';
export const CONSENT_NOT_ALLOWED = 'Not allowed';

const CONSENT_FIELD: Partial<Record<AudienceFieldKey, ConsentChannel>> = {
  consentEmail: 'email',
  consentSms: 'SMS',
  consentAds: 'ads',
};

type Fact = string[] | number | boolean;

/** What a condition can ask about one person, for one brand. */
function factsFor(person: Individual, brandId: string, ctx: AudienceContext): Record<AudienceFieldKey, Fact> {
  const rows = ctx.relationships.filter((r) => r.individualId === person.id && r.brandId === brandId);
  const consent = (channel: ConsentChannel): string[] => [
    consentDecision(
      { individualId: person.id, brandId, channel, market: person.regionId },
      ctx.consent,
      ctx.notices,
      ctx.relationships,
    ).allowed
      ? CONSENT_ALLOWED
      : CONSENT_NOT_ALLOWED,
  ];
  return {
    lifecycleStage: [person.lifecycleStage],
    regionId: [person.regionId],
    language: [person.language],
    relationshipKind: rows.map((r) => r.kind),
    productId: rows.flatMap((r) => (r.productId ? [r.productId] : [])),
    personaId: rows.map((r) => personaOf(r, ctx.pack).personaId),
    consentEmail: consent('email'),
    consentSms: consent('SMS'),
    consentAds: consent('ads'),
    events90: eventTimeline(rows, ctx.pack).length,
    daysKnown: Math.floor((DEMO_NOW_MS - Date.parse(person.firstSeen)) / 86_400_000),
    household: Boolean(person.householdId),
    accountName: ctx.accounts.filter((a) => rows.some((r) => r.accountId === a.id)).map((a) => a.name),
    buyingRole: ctx.contacts.flatMap((c) =>
      c.buyingRole && rows.some((r) => r.contactId === c.id) ? [c.buyingRole] : [],
    ),
    loyaltyTier: [
      loyaltyTierOf(
        person,
        ctx.relationships.filter((r) => r.individualId === person.id),
        getEnterpriseDB(ctx.pack).tradeAccounts?.loyaltyTiers ?? [],
      ),
    ].flatMap((t) => (t ? [t] : [])),
  };
}

export interface FieldOption {
  value: string;
  label: string;
}

export interface FieldOptionSource {
  db: Pick<SeedDB, 'regions' | 'customerPersonas'>;
  edb: EnterpriseDB;
  individuals: readonly Individual[];
  contacts: readonly AccountContact[];
}

const asOptions = (values: readonly string[]): FieldOption[] => values.map((value) => ({ value, label: value }));

/** The values a choice field offers for this brand. */
export function fieldOptions(field: AudienceFieldKey, brandId: string, source: FieldOptionSource): FieldOption[] {
  switch (field) {
    case 'lifecycleStage':
      return asOptions(LIFECYCLE_STAGES);
    case 'regionId':
      return source.db.regions.map((r) => ({ value: r.id, label: r.name }));
    case 'language':
      return asOptions([...new Set(source.individuals.map((p) => p.language))]);
    case 'relationshipKind':
      return (Object.keys(RELATIONSHIP_LABEL) as RelationshipKind[]).map((value) => ({
        value,
        /* AUTO-002: where the accounts are retailers, the brand's customer is the consumer. */
        label: value === 'customer' && source.edb.tradeAccounts ? 'Consumer' : RELATIONSHIP_LABEL[value],
      }));
    case 'productId':
      return source.edb.products.filter((p) => p.brandId === brandId).map((p) => ({ value: p.id, label: p.name }));
    case 'personaId':
      return source.db.customerPersonas.map((p) => ({ value: p.id, label: p.name }));
    case 'consentEmail':
    case 'consentSms':
    case 'consentAds':
      return asOptions([CONSENT_ALLOWED, CONSENT_NOT_ALLOWED]);
    case 'buyingRole':
      return asOptions([...new Set(source.contacts.flatMap((c) => (c.buyingRole ? [c.buyingRole] : [])))]);
    case 'loyaltyTier':
      return asOptions(source.edb.tradeAccounts?.loyaltyTiers ?? []);
    default:
      return [];
  }
}

export function conditionComplete(condition: AudienceCondition): boolean {
  const { type } = fieldOf(condition.field);
  if (type === 'flag') return true;
  if (type === 'number') return condition.value.trim() !== '' && Number.isFinite(Number(condition.value));
  return condition.value.trim() !== '';
}

function conditionHolds(condition: AudienceCondition, facts: Record<AudienceFieldKey, Fact>): boolean {
  const fact = facts[condition.field];
  const texts = Array.isArray(fact) ? fact.map(normal) : [];
  const wanted = normal(condition.value);
  switch (condition.operator) {
    case 'is':
      return texts.includes(wanted);
    case 'is not':
      return !texts.includes(wanted);
    case 'contains':
      return texts.some((t) => t.includes(wanted));
    case 'at least':
      return Number(fact) >= Number(condition.value);
    case 'at most':
      return Number(fact) <= Number(condition.value);
    case 'is set':
      return fact === true;
    case 'is not set':
      return fact === false;
  }
}

function ruleHolds(rule: AudienceRule, facts: Record<AudienceFieldKey, Fact>): boolean {
  const groups = rule.groups
    .map((g) => ({ ...g, conditions: g.conditions.filter(conditionComplete) }))
    .filter((g) => g.conditions.length > 0);
  if (groups.length === 0) return false;
  const holds = (g: AudienceGroup): boolean =>
    g.join === 'AND'
      ? g.conditions.every((c) => conditionHolds(c, facts))
      : g.conditions.some((c) => conditionHolds(c, facts));
  return rule.join === 'AND' ? groups.every(holds) : groups.some(holds);
}

/** A person is a candidate through a relationship with the brand. An erased profile never is. */
export function audienceMembers(rule: AudienceRule, brandId: string, ctx: AudienceContext): Individual[] {
  const linked = new Set(ctx.relationships.filter((r) => r.brandId === brandId).map((r) => r.individualId));
  return ctx.individuals.filter(
    (p) => linked.has(p.id) && !p.anonymised && ruleHolds(rule, factsFor(p, brandId, ctx)),
  );
}

export interface ActivationCheck {
  allowed: boolean;
  message: string;
}

/** The acceptance check: below the minimum is blocked, and the message names the threshold. */
export function activationCheck(count: number, minimum: number): ActivationCheck {
  return count < minimum
    ? { allowed: false, message: `Blocked: ${count} matching, minimum size is ${minimum}.` }
    : { allowed: true, message: `${count} matching, minimum size is ${minimum}.` };
}

export interface AudienceDraft {
  id?: string;
  name: string;
  brandId: string;
  ownerStakeholderId: string;
  refreshSchedule: RefreshSchedule | '';
  destinationIds: string[];
  rule: AudienceRule;
}

export type AudienceErrors = Partial<Record<'name' | 'brandId' | 'ownerStakeholderId' | 'refreshSchedule' | 'destinationIds' | 'rule', string>>;

export function newCondition(id: string): AudienceCondition {
  return { id, field: 'lifecycleStage', operator: 'is', value: '' };
}

export function emptyAudienceDraft(brandId = '', ownerStakeholderId = ''): AudienceDraft {
  return {
    name: '',
    brandId,
    ownerStakeholderId,
    refreshSchedule: 'Daily',
    destinationIds: [],
    rule: { join: 'AND', groups: [{ id: 'G1', join: 'AND', conditions: [newCondition('C1')] }] },
  };
}

export function draftFromAudience(audience: CdpAudience): AudienceDraft {
  const { id, name, brandId, ownerStakeholderId, refreshSchedule, destinationIds, rule } = audience;
  return { id, name, brandId, ownerStakeholderId, refreshSchedule, destinationIds, rule };
}

export function validateAudienceDraft(
  draft: AudienceDraft,
  existing: readonly CdpAudience[],
  edb: EnterpriseDB = getEnterpriseDB(),
): AudienceErrors {
  const errors: AudienceErrors = {};
  const name = normal(draft.name);
  if (!name) errors.name = 'Enter a name.';
  else if (existing.some((a) => a.id !== draft.id && normal(a.name) === name)) {
    errors.name = 'An audience already has this name.';
  }
  if (!draft.brandId) errors.brandId = 'Choose a brand.';
  if (!draft.ownerStakeholderId) errors.ownerStakeholderId = 'Choose an owner.';
  if (!draft.refreshSchedule) errors.refreshSchedule = 'Choose a refresh schedule.';
  if (draft.destinationIds.length === 0) errors.destinationIds = 'Choose at least one destination.';
  const conditions = draft.rule.groups.flatMap((g) => g.conditions);
  if (draft.brandId) {
    const allowed = fieldsForBrand(draft.brandId, edb).map((f) => f.key);
    const stray = conditions.find((c) => !allowed.includes(c.field));
    if (stray) errors.rule = `${fieldOf(stray.field).label} does not apply to this brand.`;
  }
  if (!errors.rule && conditions.length === 0) errors.rule = 'Add at least one condition.';
  if (!errors.rule && !conditions.every(conditionComplete)) errors.rule = 'Finish or remove every condition.';
  return errors;
}

export function audienceFromDraft(draft: AudienceDraft, id: string, previous?: CdpAudience): CdpAudience {
  return {
    id,
    name: draft.name.trim(),
    brandId: draft.brandId,
    ownerStakeholderId: draft.ownerStakeholderId,
    refreshSchedule: draft.refreshSchedule || 'Daily',
    destinationIds: draft.destinationIds,
    rule: draft.rule,
    status: previous?.status ?? 'Draft',
    activatedAt: previous?.activatedAt,
  };
}

export function nextAudienceId(audiences: readonly CdpAudience[]): string {
  return padded('CAU', nextSeq(audiences));
}

/** Words for a rule, for the list and for a screen reader. */
export function describeRule(rule: AudienceRule, valueLabel: (c: AudienceCondition) => string = (c) => c.value): string {
  const phrase = (c: AudienceCondition) =>
    [fieldOf(c.field).label, c.operator, fieldOf(c.field).type === 'flag' ? '' : valueLabel(c)].filter(Boolean).join(' ');
  /* AUTO-002: a run of one field and operator reads once, as "Loyalty tier is Gold OR Silver". */
  const sameAsBefore = (g: AudienceGroup, i: number) =>
    g.join === 'OR' && i > 0 && g.conditions[i].operator === 'is' && fieldOf(g.conditions[i].field).type === 'choice' &&
    g.conditions[i - 1].field === g.conditions[i].field && g.conditions[i - 1].operator === 'is';
  const groups = rule.groups
    .filter((g) => g.conditions.length > 0)
    .map((g) => g.conditions.map((c, i) => (sameAsBefore(g, i) ? valueLabel(c) : phrase(c))).join(` ${g.join} `));
  return groups.length > 1 ? groups.map((g) => `(${g})`).join(` ${rule.join} `) : (groups[0] ?? '');
}

export interface CdpSettings {
  id: string;
  /** Set by the admin. An audience below this cannot be activated. */
  minAudienceSize: number;
  /** ISO timestamp the identity rules last went live; null until then. */
  rulesActivatedAt: string | null;
}

export const SETTINGS_ID = 'CDP-SETTINGS';
export const DEFAULT_MIN_AUDIENCE_SIZE = 10;

export function validateMinimum(text: string): string | null {
  const value = Number(text);
  return Number.isInteger(value) && value >= 1 ? null : 'Enter a whole number of 1 or more.';
}

/* ------------------------------------------------------------------ */
/* FR-2.2.05 Activation sync                                           */
/* ------------------------------------------------------------------ */

export type RejectionCode = 'CONSENT_WITHDRAWN' | 'CONSENT_NO_SOURCE' | 'CONSENT_MISSING' | 'DEST_INVALID_ROW';

export const REJECTION_TEXT: Record<RejectionCode, string> = {
  CONSENT_WITHDRAWN: 'Consent withdrawn for this channel',
  CONSENT_NO_SOURCE: 'Consent recorded with no source, so it is not valid',
  CONSENT_MISSING: 'No consent for this channel',
  DEST_INVALID_ROW: 'Destination refused the row format (simulated)',
};

export interface SyncRejection {
  individualId: string;
  code: RejectionCode;
  reason: string;
}

export type SyncStatus = 'Completed' | 'Failed';

export interface SyncRun {
  id: string;
  audienceId: string;
  destinationId: string;
  channel: ConsentChannel;
  status: SyncStatus;
  /** ISO timestamp on the demo clock */
  at: string;
  attempt: number;
  retryOf?: string;
  rowsChecked: number;
  rowsSent: number;
  rowsRejected: number;
  removedForConsent: number;
  sentIds: string[];
  rejections: SyncRejection[];
  failureCode?: string;
  failureReason?: string;
}

/**
 * Which consent gates a destination. A warehouse has no channel of its own, and
 * rows it holds can be reused for outreach, so it takes the email gate.
 */
export function destinationChannel(destination: Pick<Connector, 'category'>): ConsentChannel {
  return destination.category === 'Ad platform' ? 'ads' : 'email';
}

function consentCode(reason: string): RejectionCode {
  if (reason.startsWith('Withdrawn')) return 'CONSENT_WITHDRAWN';
  if (reason.startsWith('Consent has no source')) return 'CONSENT_NO_SOURCE';
  return 'CONSENT_MISSING';
}

function refusedByDestination(personId: string, destinationId: string): boolean {
  return stableFraction(`refused-${destinationId}-${personId}`) < 0.04;
}

export interface SyncFailure {
  code: string;
  reason: string;
}

function destinationFailure(destination: Connector): SyncFailure | null {
  if (!destination.enabled) return { code: 'DESTINATION_DISABLED', reason: `${destination.name} is turned off.` };
  if (destination.status === 'Failed') {
    return { code: 'DESTINATION_UNAVAILABLE', reason: destination.lastError ?? `${destination.name} is failing.` };
  }
  return null;
}

export interface SyncRequest {
  id: string;
  audience: CdpAudience;
  destination: Connector;
  ctx: AudienceContext;
  at?: string;
  attempt?: number;
  retryOf?: string;
  /** Seeded history only. A live run fails when its connector does. */
  failure?: SyncFailure;
}

/**
 * FR-X1.03 and FR-2.2.05. Consent is checked on every run, a retry included, so
 * a withdrawal since the last attempt takes effect. A row that fails consent
 * cannot reach `sentIds`: that list is built only from `allowed`.
 */
export function runSync(request: SyncRequest): SyncRun {
  const { id, audience, destination, ctx, at = DEMO_NOW_ISO, attempt = 1, retryOf } = request;
  const channel = destinationChannel(destination);
  const members = audienceMembers(audience.rule, audience.brandId, ctx);
  const gate = filterByConsent(members, audience.brandId, channel, ctx.consent, ctx.notices, ctx.relationships);
  const failure = request.failure ?? destinationFailure(destination);
  const consentRejections = gate.removed.map(({ individualId, reason }): SyncRejection => ({
    individualId,
    code: consentCode(reason),
    reason,
  }));
  const refused = failure ? [] : gate.allowed.filter((p) => refusedByDestination(p, destination.id));
  const rejections = [
    ...consentRejections,
    ...refused.map((individualId): SyncRejection => ({
      individualId,
      code: 'DEST_INVALID_ROW',
      reason: REJECTION_TEXT.DEST_INVALID_ROW,
    })),
  ];
  const sentIds = failure ? [] : gate.allowed.filter((p) => !refused.includes(p));
  return {
    id,
    audienceId: audience.id,
    destinationId: destination.id,
    channel,
    status: failure ? 'Failed' : 'Completed',
    at,
    attempt,
    retryOf,
    rowsChecked: members.length,
    rowsSent: sentIds.length,
    rowsRejected: rejections.length,
    removedForConsent: gate.removed.length,
    sentIds,
    rejections,
    failureCode: failure?.code,
    failureReason: failure?.reason,
  };
}

export function nextSyncId(runs: readonly SyncRun[]): string {
  return padded('SYN', nextSeq(runs));
}

/** Empty means this audience may go to this destination now. */
export function syncBlockers(audience: CdpAudience, destination: Connector, count: number, minimum: number): string[] {
  if (audience.status !== 'Active') return ['Activate the audience first.'];
  if (!audience.destinationIds.includes(destination.id)) return ['This audience does not go to this destination.'];
  const check = activationCheck(count, minimum);
  return check.allowed ? [] : [check.message];
}

export function latestRun(runs: readonly SyncRun[], audienceId: string, destinationId: string): SyncRun | null {
  return runs
    .filter((r) => r.audienceId === audienceId && r.destinationId === destinationId)
    .reduce<SyncRun | null>((latest, r) => (!latest || sequence(r.id) > sequence(latest.id) ? r : latest), null);
}

/** What a failed sync shows beside its retry button. */
export function lastSuccessfulRun(runs: readonly SyncRun[], audienceId: string, destinationId: string): SyncRun | null {
  return latestRun(runs.filter((r) => r.status === 'Completed'), audienceId, destinationId);
}

/** The next attempt after a failed run, or null when the last run did not fail. */
export function retryRequest(run: SyncRun | null): Pick<SyncRequest, 'attempt' | 'retryOf'> | null {
  return run?.status === 'Failed' ? { attempt: run.attempt + 1, retryOf: run.id } : null;
}

export interface SyncRow {
  id: string;
  audience: CdpAudience;
  destination: Connector;
  latest: SyncRun | null;
}

export function syncRows(
  audiences: readonly CdpAudience[],
  destinations: readonly Connector[],
  runs: readonly SyncRun[],
): SyncRow[] {
  return audiences.flatMap((audience) =>
    destinations
      .filter((d) => audience.destinationIds.includes(d.id))
      .map((destination) => ({
        id: `${audience.id}|${destination.id}`,
        audience,
        destination,
        latest: latestRun(runs, audience.id, destination.id),
      })),
  );
}

export interface DestinationSummary {
  id: string;
  destination: Connector;
  channel: ConsentChannel;
  state: SyncStatus | 'Not run';
  lastRunAt: string | null;
  rowsSent: number;
  rowsRejected: number;
}

/** The latest run of each audience, so a retry replaces its failure rather than adding to it. */
export function destinationSummaries(destinations: readonly Connector[], rows: readonly SyncRow[]): DestinationSummary[] {
  return destinations.map((destination) => {
    const latest = rows.filter((r) => r.destination.id === destination.id).flatMap((r) => (r.latest ? [r.latest] : []));
    const lastRunAt = latest.reduce<string | null>((max, r) => (!max || r.at > max ? r.at : max), null);
    return {
      id: destination.id,
      destination,
      channel: destinationChannel(destination),
      state: latest.length === 0 ? 'Not run' : latest.some((r) => r.status === 'Failed') ? 'Failed' : 'Completed',
      lastRunAt,
      rowsSent: latest.reduce((sum, r) => sum + r.rowsSent, 0),
      rowsRejected: latest.reduce((sum, r) => sum + r.rowsRejected, 0),
    };
  });
}

export function rejectionCounts(run: Pick<SyncRun, 'rejections'>): { code: RejectionCode; count: number }[] {
  const codes = [...new Set(run.rejections.map((r) => r.code))];
  return codes.map((code) => ({ code, count: run.rejections.filter((r) => r.code === code).length }));
}

/** Not ending in digits, so `nextId` on the shared log cannot arrive at it from another module's rows. */
export function enforcementEntryId(runId: string): string {
  return `ENF-${runId}-sync`;
}

export function enforcementEntry(run: SyncRun, audience: CdpAudience, destination: Connector): EnforcementLogEntry {
  return {
    id: enforcementEntryId(run.id),
    gate: 'Audience sync',
    at: run.at,
    brandId: audience.brandId,
    channel: run.channel,
    subject: `${audience.name} to ${destination.name}`,
    checked: run.rowsChecked,
    removed: run.removedForConsent,
  };
}

/** Every run has a log row, the seeded history included, and none has two. */
export function enforcementEntriesDue(
  runs: readonly SyncRun[],
  log: readonly Pick<EnforcementLogEntry, 'id'>[],
  audiences: readonly CdpAudience[],
  connectors: readonly Connector[],
): EnforcementLogEntry[] {
  const logged = new Set(log.map((e) => e.id));
  return runs.flatMap((run) => {
    const audience = audiences.find((a) => a.id === run.audienceId);
    const destination = connectors.find((c) => c.id === run.destinationId);
    return audience && destination && !logged.has(enforcementEntryId(run.id))
      ? [enforcementEntry(run, audience, destination)]
      : [];
  });
}

/* ------------------------------------------------------------------ */
/* FR-2.2.06 Data quality                                              */
/* ------------------------------------------------------------------ */

export type QualityKey = 'matchRate' | 'completeness' | 'duplicateRate' | 'latency';

export interface QualityMetric {
  key: QualityKey;
  name: string;
  definition: string;
  formula: string;
  unitLabel: string;
  periodLabel: string;
  sourceLabel: string;
  direction: 'up' | 'down';
  threshold: number;
}

export const QUALITY_METRICS: readonly QualityMetric[] = [
  {
    key: 'matchRate',
    name: 'Identity match rate',
    definition: 'Share of events in the last 90 days that an active match rule resolves to a profile.',
    formula: 'resolved events / (all events + anonymous events)',
    unitLabel: 'per event',
    periodLabel: 'Last 90 days',
    sourceLabel: 'Seeded events, live identity rules',
    direction: 'up',
    threshold: 90,
  },
  {
    key: 'completeness',
    name: 'Profile completeness',
    definition: 'Share of required attributes filled across profiles, an assigned persona included.',
    formula: 'filled attributes / required attributes',
    unitLabel: 'per individual',
    periodLabel: 'Current',
    sourceLabel: 'Live profiles',
    direction: 'up',
    threshold: 90,
  },
  {
    key: 'duplicateRate',
    name: 'Duplicate rate',
    definition: 'Duplicate pairs waiting to merge, on any match key, as a share of profiles.',
    formula: 'unmerged duplicate pairs / profiles',
    unitLabel: 'per individual',
    periodLabel: 'Current',
    sourceLabel: 'Live profiles',
    direction: 'down',
    threshold: 1,
  },
  {
    key: 'latency',
    name: 'Ingestion latency',
    definition: 'Hours since the slowest enabled source last synced successfully.',
    formula: 'max(now - last successful sync)',
    unitLabel: 'hours, slowest source',
    periodLabel: 'Current',
    sourceLabel: 'Live connectors',
    direction: 'down',
    threshold: 24,
  },
];

const metricOf = (key: QualityKey): QualityMetric => QUALITY_METRICS.find((m) => m.key === key) ?? QUALITY_METRICS[0];

export function isBreached(metric: Pick<QualityMetric, 'direction' | 'threshold'>, value: number): boolean {
  return metric.direction === 'up' ? value < metric.threshold : value > metric.threshold;
}

const ALL_KEYS_ON: IdentityRule[] = (['email', 'phone', 'deviceId', 'accountId'] as const).map((key, index) => ({
  id: `RULE-${key}`,
  key,
  enabled: true,
  priority: index + 1,
}));

const REQUIRED_ATTRIBUTES = ['name', 'email', 'phone', 'deviceId', 'customerId', 'regionId', 'language', 'lifecycleStage'] as const;

export interface QualityInput {
  individuals: readonly Individual[];
  relationships: readonly BrandRelationship[];
  rules: readonly IdentityRule[];
  merges: readonly MergeRecord[];
  sources: readonly Connector[];
  pack: DemoPackId;
  nowMs?: number;
}

function matchRate({ relationships, rules, pack }: QualityInput): number {
  const active = new Set(activeRules(rules).map((r) => r.key));
  const events = relationships.flatMap((r) => relationshipEvents(r, pack));
  if (events.length === 0) return 100;
  const resolved = events.filter((e) => active.has(e.matchKey)).length;
  return (resolved / (events.length * (1 + ANONYMOUS_EVENT_SHARE))) * 100;
}

function completeness({ individuals, relationships }: QualityInput): number {
  const people = individuals.filter((p) => !p.anonymised);
  if (people.length === 0) return 100;
  const required = REQUIRED_ATTRIBUTES.length + 1;
  const filled = people.reduce((sum, person) => {
    const attributes = REQUIRED_ATTRIBUTES.filter((key) => Boolean(person[key])).length;
    const persona = relationships.some((r) => r.individualId === person.id && r.personaId) ? 1 : 0;
    return sum + attributes + persona;
  }, 0);
  return (filled / (people.length * required)) * 100;
}

function duplicateRate({ individuals, relationships, merges }: QualityInput): number {
  const people = individuals.filter((p) => !p.anonymised);
  if (people.length === 0) return 0;
  return (matchPreview(ALL_KEYS_ON, people, relationships, merges).merges.length / people.length) * 100;
}

function latency({ sources, nowMs = DEMO_NOW_MS }: QualityInput): number {
  const hours = sources.filter((c) => c.enabled).map((c) => (nowMs - Date.parse(c.lastSuccessAt)) / 3_600_000);
  return Math.max(0, ...hours);
}

const MEASURES: Record<QualityKey, (input: QualityInput) => number> = {
  matchRate,
  completeness,
  duplicateRate,
  latency,
};

export interface QualityReading {
  key: QualityKey;
  value: number;
  breached: boolean;
}

export function qualityReadings(input: QualityInput): QualityReading[] {
  return QUALITY_METRICS.map((metric) => {
    const value = MEASURES[metric.key](input);
    return { key: metric.key, value, breached: isBreached(metric, value) };
  });
}

export function fmtQuality(key: QualityKey, value: number): string {
  return key === 'latency' ? `${value.toFixed(1)} h` : `${value.toFixed(1)}%`;
}

export function thresholdText(metric: QualityMetric): string {
  return `${metric.direction === 'up' ? 'at least' : 'at most'} ${fmtQuality(metric.key, metric.threshold)}`;
}

export interface QualityRun {
  id: string;
  /** ISO timestamp */
  at: string;
  readings: Record<QualityKey, number>;
}

export function qualityRunFrom(readings: readonly QualityReading[], runs: readonly QualityRun[], at: string = DEMO_NOW_ISO): QualityRun {
  return {
    id: padded('DQR', nextSeq(runs)),
    at,
    readings: Object.fromEntries(readings.map((r) => [r.key, r.value])) as Record<QualityKey, number>,
  };
}

const HISTORY_WEEKS = 7;

const HISTORY_BAND: Record<QualityKey, [number, number]> = {
  matchRate: [93, 96],
  completeness: [90.5, 93],
  duplicateRate: [0.4, 0.9],
  latency: [5, 16],
};

export interface TrendPoint {
  label: string;
  value: number;
}

/** Seven seeded weeks, every simulated refresh, then the live figure. */
export function qualityTrend(
  key: QualityKey,
  live: number,
  runs: readonly QualityRun[],
  pack: DemoPackId = activeDemoPackId(),
): TrendPoint[] {
  const [low, high] = HISTORY_BAND[key];
  const weeks = Array.from({ length: HISTORY_WEEKS }, (_, index) => ({
    label: `Week -${HISTORY_WEEKS - index}`,
    value: low + stableFraction(`quality-${pack}-${key}-${index}`) * (high - low),
  }));
  const refreshes = [...runs]
    .sort((a, b) => sequence(a.id) - sequence(b.id))
    .map((run) => ({ label: `Refresh ${sequence(run.id)}`, value: run.readings[key] }));
  return [...weeks, ...refreshes, { label: 'Now', value: live }];
}

export function qualityTile(
  metric: QualityMetric,
  reading: QualityReading,
  trend: readonly TrendPoint[],
  lastRefreshAt: string,
): GovernedTileView {
  const previous = trend.length > 1 ? trend[trend.length - 2].value : null;
  return {
    name: metric.name,
    definition: metric.definition,
    formula: metric.formula,
    unitLabel: metric.unitLabel,
    valueText: fmtQuality(metric.key, reading.value),
    targetText: thresholdText(metric),
    status: reading.breached ? 'Off track' : 'On track',
    trend: trendFor(metric, reading.value, previous),
    confidence: 'Modelled',
    periodLabel: metric.periodLabel,
    lastRefreshAt,
    sourceLabel: metric.sourceLabel,
    stale: false,
  };
}

export interface QualityIncident {
  id: string;
  metric: QualityKey;
  status: 'Open' | 'Closed';
  /** ISO timestamp */
  openedAt: string;
  closedAt?: string;
  value: number;
  threshold: number;
}

/**
 * One incident per crossing. A metric that stays in breach keeps its open
 * incident, so a refresh adds nothing; one that recovers closes it, so crossing
 * again is a new event and a new alert.
 */
export function reconcileIncidents(
  readings: readonly QualityReading[],
  incidents: readonly QualityIncident[],
  at: string = DEMO_NOW_ISO,
): { opened: QualityIncident[]; closed: { id: string; patch: Partial<QualityIncident> }[] } {
  const opened: QualityIncident[] = [];
  const closed: { id: string; patch: Partial<QualityIncident> }[] = [];
  for (const reading of readings) {
    const theirs = incidents.filter((i) => i.metric === reading.key);
    const open = theirs.find((i) => i.status === 'Open');
    if (reading.breached && !open) {
      opened.push({
        id: `DQI-${reading.key}-${theirs.length + 1}`,
        metric: reading.key,
        status: 'Open',
        openedAt: at,
        value: reading.value,
        threshold: metricOf(reading.key).threshold,
      });
    } else if (!reading.breached && open) {
      closed.push({ id: open.id, patch: { status: 'Closed', closedAt: at } });
    }
  }
  return { opened, closed };
}

export function qualityAlertId(incidentId: string): string {
  return `NTF-DQ-${incidentId}`;
}

/** FR-2.2.06. Same shape as `connectorAlertsDue`: idempotent against the stored rows. */
export function qualityAlertsDue(
  incidents: readonly QualityIncident[],
  recipients: string | readonly string[],
  notifications: readonly Pick<Notification, 'id'>[],
): Notification[] {
  const sent = new Set(notifications.map((n) => n.id));
  /* CUST-004: the data owner and the Marketing Automation Specialist both hear; the owner's
     alert keeps the id it always had, so stored alerts are not sent twice. */
  const to = [...new Set(typeof recipients === 'string' ? [recipients] : recipients)].filter(Boolean);
  return to.flatMap((recipient, index) => incidents
    .map((incident) => ({ incident, id: index === 0 ? qualityAlertId(incident.id) : `${qualityAlertId(incident.id)}-${recipient}` }))
    .filter(({ id }) => !sent.has(id))
    .map(({ incident, id }) => {
      const metric = metricOf(incident.metric);
      return {
        id,
        recipientStakeholderId: recipient,
        notifKind: 'sla-breach',
        subjectEntity: 'KPI',
        subjectId: incident.metric,
        message: `${metric.name} is ${fmtQuality(metric.key, incident.value)} (threshold ${thresholdText(metric)}) on Customer data.`,
        read: false,
        at: incident.openedAt,
        createdAt: incident.openedAt,
        updatedAt: incident.openedAt,
      } satisfies Notification;
    }));
}

export function dataOwnerId(stakeholders: readonly { id: string; role: string }[]): string {
  return stakeholders.find((s) => s.role === DATA_OWNER_ROLE)?.id ?? '';
}

/** CUST-004. Who hears of a data quality breach: the data owner, then the identity specialist. */
export function qualityAlertRecipients(people: readonly { id: string; role: string }[]): string[] {
  const specialist = people.find((p) => p.role !== DATA_OWNER_ROLE && canManageIdentity(p.role as AppRole))?.id ?? '';
  return [dataOwnerId(people), specialist].filter(Boolean);
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

export interface CustomersSeed {
  rules: IdentityRule[];
  merges: MergeRecord[];
  audiences: CdpAudience[];
  syncRuns: SyncRun[];
  settings: CdpSettings[];
  qualityRuns: QualityRun[];
  qualityIncidents: QualityIncident[];
}

const isoDaysAgo = (days: number): string => new Date(DEMO_NOW_MS - days * 86_400_000).toISOString();
const isoHoursAgo = (hours: number): string => new Date(DEMO_NOW_MS - hours * 3_600_000).toISOString();

/**
 * One merge of each state. The shared seed holds no merged-away profiles, so the
 * two live merges carry a twin that exists only in their snapshot; the reversed
 * one is a phone-only match on two real people, which is why it was reversed.
 */
function seedMerges(pack: DemoPackId, adminId: string): MergeRecord[] {
  const { individuals, relationships } = getCustomerDataSeed(pack);
  const preview = matchPreview(ALL_KEYS_ON, individuals, relationships);
  const busy = new Set(
    [...preview.merges.flatMap((m) => [m.survivorId, m.mergedId]), ...preview.held.flatMap((h) => [h.firstId, h.secondId])],
  );
  const singles = individuals.filter(
    (p) => !busy.has(p.id) && relationships.filter((r) => r.individualId === p.id && r.kind === 'customer').length === 1,
  );

  const byTwin = (person: Individual, n: number, daysAgo: number): MergeRecord => {
    const own = relationships.find((r) => r.individualId === person.id) as BrandRelationship;
    const twin: Individual = {
      ...person,
      id: `IND-9${String(n).padStart(2, '0')}`,
      email: `${person.email.split('@')[0]}.old@example.com`,
      customerId: `C9${String(n).padStart(5, '0')}`,
      lifecycleStage: 'Subscriber',
      firstSeen: isoDaysAgo(daysAgo + 30).slice(0, 10),
    };
    return {
      id: padded('MRG', n + 1),
      survivorId: person.id,
      mergedId: twin.id,
      ruleKey: 'deviceId',
      mergedAt: isoDaysAgo(daysAgo),
      mergedByStakeholderId: adminId,
      status: 'Active',
      before: {
        survivor: person,
        merged: twin,
        /* Same brand and kind as the survivor's row, so the merge collapsed it. */
        relationships: [{ ...own, id: `REL-9${String(n).padStart(2, '0')}`, individualId: twin.id }],
      },
    };
  };

  const held = preview.held[0];
  const first = individuals.find((p) => p.id === held?.firstId);
  const second = individuals.find((p) => p.id === held?.secondId);
  const reversed: MergeRecord[] =
    first && second
      ? [
          {
            id: padded('MRG', 1),
            survivorId: first.id,
            mergedId: second.id,
            ruleKey: 'phone',
            mergedAt: isoDaysAgo(20),
            mergedByStakeholderId: adminId,
            status: 'Reversed',
            reversedAt: isoDaysAgo(18),
            reversedByStakeholderId: adminId,
            before: {
              survivor: first,
              merged: second,
              relationships: relationships.filter((r) => r.individualId === second.id),
            },
          },
        ]
      : [];
  return [...reversed, byTwin(singles[0], 1, 45), byTwin(singles[1], 2, 12)];
}

function brandByReach(brands: readonly { id: string }[], relationships: readonly BrandRelationship[], skip?: string): string {
  const reach = (id: string) => relationships.filter((r) => r.brandId === id).length;
  const options = brands.filter((b) => b.id !== skip);
  return [...(options.length > 0 ? options : brands)].sort((a, b) => reach(b.id) - reach(a.id))[0].id;
}

function seedAudiences(pack: DemoPackId, db: SeedDB, edb: EnterpriseDB, ownerId: string, destinations: Connector[]): CdpAudience[] {
  const { relationships } = getCustomerDataSeed(pack);
  const model = (id: string) => businessModelOf(id, edb);
  const consumer = brandByReach(db.brands.filter((b) => showsHouseholds(model(b.id))), relationships);
  const business = brandByReach(db.brands.filter((b) => showsAccounts(model(b.id))), relationships, consumer);
  const nameOf = (id: string) => brandLabel(db.brands, id);
  const journey = destinations.find((d) => d.category === 'Marketing automation');
  const [firstAds, secondAds] = destinations.filter((d) => d.category === 'Ad platform');
  const ids = (...rows: (Connector | undefined)[]): string[] => rows.flatMap((d) => (d ? [d.id] : []));
  const stage = (id: string, value: string): AudienceCondition => ({ id, field: 'lifecycleStage', operator: 'is', value });
  const tiers = edb.tradeAccounts?.loyaltyTiers ?? [];
  const tier = (id: string, value: string): AudienceCondition => ({ id, field: 'loyaltyTier', operator: 'is', value });
  const seeded: CdpAudience[] = [
    {
      id: padded('CAU', 1),
      name: `${nameOf(consumer)} loyal customers`,
      brandId: consumer,
      ownerStakeholderId: ownerId,
      refreshSchedule: 'Daily',
      destinationIds: ids(journey, firstAds),
      rule: { join: 'AND', groups: [{ id: 'G1', join: 'OR', conditions: [stage('C1', 'Customer'), stage('C2', 'Advocate')] }] },
      status: 'Active',
      activatedAt: isoDaysAgo(9),
    },
    /* AUTO-002: where the accounts are retailers, the second audience is the loyalty programme's best
       tiers. One brand's members sit under the minimum size, so it waits as a draft. */
    tiers.length > 1
      ? {
          id: padded('CAU', 2),
          name: `${nameOf(business)} loyalty members`,
          brandId: business,
          ownerStakeholderId: ownerId,
          refreshSchedule: 'Weekly',
          destinationIds: ids(journey, secondAds),
          rule: {
            join: 'AND',
            groups: [
              { id: 'G1', join: 'AND', conditions: [{ id: 'C1', field: 'relationshipKind', operator: 'is', value: 'customer' }] },
              { id: 'G2', join: 'OR', conditions: [tier('C2', tiers[0]), tier('C3', tiers[1])] },
            ],
          },
          status: 'Draft',
        }
      : {
          id: padded('CAU', 2),
          name: `${nameOf(business)} engaged contacts`,
          brandId: business,
          ownerStakeholderId: ownerId,
          refreshSchedule: 'Weekly',
          destinationIds: ids(journey, secondAds),
          rule: {
            join: 'AND',
            groups: [
              { id: 'G1', join: 'AND', conditions: [{ id: 'C1', field: 'relationshipKind', operator: 'is', value: 'account-contact' }] },
              { id: 'G2', join: 'OR', conditions: [stage('C2', 'MQL'), stage('C3', 'SQL')] },
            ],
          },
          status: 'Active',
          activatedAt: isoDaysAgo(21),
        },
    {
      id: padded('CAU', 3),
      name: `${nameOf(consumer)} advocates`,
      brandId: consumer,
      ownerStakeholderId: ownerId,
      refreshSchedule: 'Weekly',
      destinationIds: ids(firstAds),
      rule: {
        join: 'AND',
        groups: [
          {
            id: 'G1',
            join: 'AND',
            conditions: [stage('C1', 'Advocate'), { id: 'C2', field: 'consentAds', operator: 'is', value: CONSENT_ALLOWED }],
          },
        ],
      },
      status: 'Draft',
    },
  ];
  /* Every brand gets an audience, or a role holding only the others has nothing to
     activate or upload. Appended, so the first ids keep their meaning. */
  for (const brand of db.brands.filter((b) => !seeded.some((a) => a.brandId === b.id))) {
    seeded.push({
      id: padded('CAU', seeded.length + 1),
      name: `${brand.name} engaged audience`,
      brandId: brand.id,
      ownerStakeholderId: ownerId,
      refreshSchedule: 'Weekly',
      destinationIds: ids(journey, firstAds),
      /* Everyone the brand holds, so even a small brand clears the minimum size. */
      rule: { join: 'AND', groups: [{ id: 'G1', join: 'OR', conditions: LIFECYCLE_STAGES.map((s, i) => stage(`C${i + 1}`, s)) }] },
      status: 'Active',
      activatedAt: isoDaysAgo(14),
    });
  }
  return seeded;
}

const seeds = new Map<DemoPackId, CustomersSeed>();

export function getCustomersSeed(pack: DemoPackId = activeDemoPackId()): CustomersSeed {
  const cached = seeds.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const base = getCustomerDataSeed(pack);
  const accounts = getAccountsSeed(pack);
  const adminId = dataOwnerId(db.stakeholders);
  const ownerId = db.stakeholders.find((s) => s.role === 'Campaign Manager')?.id ?? adminId;
  const destinations = cdpDestinations(base.connectors);
  const audiences = seedAudiences(pack, db, getEnterpriseDB(pack), ownerId, destinations);
  const merges = seedMerges(pack, adminId);
  const ctx: AudienceContext = {
    pack,
    individuals: base.individuals,
    relationships: base.relationships,
    consent: graphConsent(base.consent, merges),
    notices: base.notices,
    accounts: accounts.accounts,
    contacts: accounts.contacts,
  };
  const syncRuns: SyncRun[] = [];
  /* Sent history comes from the same gate as a live run, so the seed cannot
     show a row consent would have stopped. One ad sync is left failed to retry. */
  audiences
    .filter((a) => a.status === 'Active')
    .forEach((audience, audienceIndex) => {
      audience.destinationIds.forEach((destinationId, destinationIndex) => {
        const destination = destinations.find((d) => d.id === destinationId);
        if (!destination) return;
        const failed = audienceIndex === 0 && destination.category === 'Ad platform';
        syncRuns.push(
          runSync({
            id: padded('SYN', syncRuns.length + 1),
            audience,
            destination,
            ctx,
            at: isoHoursAgo(3 + syncRuns.length * 5),
            failure: failed ? { code: 'RATE_LIMITED', reason: `${destination.system} refused the upload: rate limit reached (simulated).` } : undefined,
          }),
        );
      });
    });
  const built: CustomersSeed = {
    rules: ALL_KEYS_ON,
    merges,
    audiences,
    syncRuns,
    settings: [{ id: SETTINGS_ID, minAudienceSize: DEFAULT_MIN_AUDIENCE_SIZE, rulesActivatedAt: null }],
    qualityRuns: [],
    qualityIncidents: [],
  };
  seeds.set(pack, built);
  return built;
}

/** For a table that needs names in a stable order. */
export function byName<T extends { name: string }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => a.name.localeCompare(b.name, DEFAULT_LOCALE));
}
