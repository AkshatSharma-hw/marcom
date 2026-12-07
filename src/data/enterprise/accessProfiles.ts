/**
 * The sample people of the organizational structure, as a profile each: who they are,
 * who they report to, what they are assigned, and what their role lets them do.
 *
 * Grants hold the brand and region. The document also names narrower assignments, and
 * only some of those are records here. Each assignment says so, so a screen never
 * implies a limit nothing enforces.
 */

import { getPackDB } from '@/data/seed';
import type { AppRole, Stakeholder } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { NAV_LABELS } from '@/lib/navLabels';
import {
  ORG_STRUCTURE, RIGHT_LABELS, orgCodesOn, orgRoleOf,
  type OrgAssignment, type OrgFunction, type OrgRoleDefinition, type OrgScopePlan, type RightCode,
} from '@/lib/orgRoles';
import { NAV_KEYS, homeRouteOf, type NavKey } from '@/lib/rbac';
import { getEnterpriseDB } from '@/data/enterprise';
import {
  accountOwnerOf, focusBrandId, focusRegionId, retailBrandIds, secondBrandId, type HeldScope,
} from '@/data/enterprise/access';
import { everyone, isOverlayId, managerIdOf, titleOf } from '@/data/enterprise/accessUsers';
import { getAccountsSeed } from '@/data/enterprise/accounts';
import { getResearchSeed } from '@/data/enterprise/research';
import { getSocialSeed, type SocialAccount } from '@/data/enterprise/social';

export interface ProfileAssignment {
  label: string;
  /** Where it sits, so a reader outside that brand or region is not told its name. */
  brandId?: string;
  regionId?: string;
}

export interface PersonProfile {
  id: string;
  person: Stakeholder;
  role: AppRole;
  title: string;
  fn: OrgFunction;
  managerId: string | null;
  /** The document's scope wording. */
  scopeText: string;
  plan: OrgScopePlan;
  assignmentKind?: OrgAssignment;
  assignments: readonly ProfileAssignment[];
}

/** What each kind of assignment really is in the demo, read out on the profile. */
export const ASSIGNMENT_NOTES: Readonly<Record<OrgAssignment, string>> = {
  Store: 'Stores are not records in this demo, so this name sits on the profile only. The limit in force is the brand and region held.',
  Stores: 'Stores are not records in this demo, so these names sit on the profile only. The limit in force is the brand and region held.',
  'Trade accounts': 'Trade accounts are not records in this demo, so these names sit on the profile only. The limit in force is the brand and region held.',
  'Distributor accounts': 'These are account records, and enforced: this person opens only the accounts they own.',
  Study: 'This is a study record, but research limits by brand, not by study, so the limit in force is the brand held.',
  Studies: 'These are study records, but research limits by brand, not by study, so the limit in force is the brand held.',
  'Social accounts': 'These are social account records. The Social Media Manager is named on these accounts and writes on them only. For other roles the social module limits by brand, so the limit in force is the brands held.',
  Products: 'These are product records, held here as a brand grant, so the limit in force is the brand held.',
};

/* ------------------------------------------------------------------ */
/* Assignments                                                         */
/* ------------------------------------------------------------------ */

const PICKS: Readonly<Partial<Record<string, readonly number[]>>> = {
  'Store Marketing Manager': [0, 1, 2],
  'Store Manager': [0],
  'Visual Merchandiser': [0, 1],
  'Customer Relationship Specialist': [0],
  'Local Promotions Coordinator': [0, 1],
  'Event Executive': [1, 2],
  'Trade Marketing Specialist': [0, 1],
  'POS Material Designer': [0],
  'Junior Analyst': [0],
  'Survey Coordinator': [0, 1],
  'Social Media Manager': [0, 1, 2, 3],
  'Social Media Specialist': [0, 1],
  'Content Strategist / Copywriter': [2, 3],
};

const picked = <T,>(role: string, rows: readonly T[]): T[] =>
  (PICKS[role] ?? []).flatMap((index) => (rows.length > 0 ? [rows[index % rows.length]] : []));

/** Named from the pack's own brands and focus region, in the region the grant holds. */
function storesOf(pack: DemoPackId): ProfileAssignment[] {
  const db = getPackDB(pack);
  const regionId = focusRegionId(pack);
  const code = db.regions.find((r) => r.id === regionId)?.code ?? regionId;
  const focus = focusBrandId(pack);
  const brandName = (id: string) => db.brands.find((b) => b.id === id)?.name ?? id;
  const other = retailBrandIds(pack).find((id) => id !== focus) ?? focus;
  return [
    { label: `${brandName(focus)} ${code} flagship store`, brandId: focus, regionId },
    { label: `${brandName(focus)} ${code} city centre store`, brandId: focus, regionId },
    { label: `${brandName(other)} ${code} retail park store`, brandId: other, regionId },
  ];
}

function tradeAccountsOf(pack: DemoPackId): ProfileAssignment[] {
  const db = getPackDB(pack);
  const regionId = focusRegionId(pack);
  const code = db.regions.find((r) => r.id === regionId)?.code ?? regionId;
  const brandId = focusBrandId(pack);
  const name = db.brands.find((b) => b.id === brandId)?.name ?? brandId;
  return [
    { label: `${name} ${code} national retail partners`, brandId, regionId },
    { label: `${name} ${code} wholesale buying group`, brandId, regionId },
  ];
}

function distributorAccountsOf(person: Stakeholder, pack: DemoPackId): ProfileAssignment[] {
  return getAccountsSeed(pack).accounts
    .filter((a) => accountOwnerOf(a, pack) === person.id)
    .map((a) => ({ label: a.name, brandId: a.brandIds[0] }));
}

function studiesOf(role: string, pack: DemoPackId): ProfileAssignment[] {
  const brandId = focusBrandId(pack);
  const studies = getResearchSeed(pack).studies;
  const own = studies.filter((s) => s.brandId === brandId);
  const rows = own.length > 0 ? own : studies.filter((s) => !s.brandId);
  return picked(role, rows).map((s) => ({ label: s.name, brandId: s.brandId }));
}

/** Social roles whose assignment also takes in every account on the brand they hold first. */
const WHOLE_FOCUS_BRAND: ReadonlySet<string> = new Set(['Social Media Manager']);

/**
 * The social accounts a role is assigned in the directory, as records. The Social Media
 * Manager runs the accounts its team writes for and every account on its focus brand
 * (SOC-001). A role with no social assignment is assigned none.
 */
export function assignedSocialAccounts(role: string, pack: DemoPackId = activeDemoPackId()): SocialAccount[] {
  if (orgRoleOf(role)?.assignment !== 'Social accounts') return [];
  const focus = focusBrandId(pack);
  const held = [focus, secondBrandId(pack)];
  const rows = getSocialSeed(pack).accounts.filter((a) => held.includes(a.brandId));
  const whole = WHOLE_FOCUS_BRAND.has(role) ? rows.filter((a) => a.brandId === focus) : [];
  return [...new Set([...picked(role, rows), ...whole])];
}

function socialAccountsOf(role: string, pack: DemoPackId): ProfileAssignment[] {
  return assignedSocialAccounts(role, pack).map((a) => ({ label: a.handle, brandId: a.brandId }));
}

function productsOf(pack: DemoPackId): ProfileAssignment[] {
  const brandId = focusBrandId(pack);
  return getEnterpriseDB(pack).products.filter((p) => p.brandId === brandId).map((p) => ({ label: p.name, brandId }));
}

function assignmentsOf(row: OrgRoleDefinition, person: Stakeholder, pack: DemoPackId): ProfileAssignment[] {
  switch (row.assignment) {
    case 'Store':
    case 'Stores':
      return picked(row.role, storesOf(pack));
    case 'Trade accounts':
      return picked(row.role, tradeAccountsOf(pack));
    case 'Distributor accounts':
      return distributorAccountsOf(person, pack);
    case 'Study':
    case 'Studies':
      return studiesOf(row.role, pack);
    case 'Social accounts':
      return socialAccountsOf(row.role, pack);
    case 'Products':
      return productsOf(pack);
    default:
      return [];
  }
}

/* ------------------------------------------------------------------ */
/* Profiles                                                            */
/* ------------------------------------------------------------------ */

const profilesCache = new Map<DemoPackId, readonly PersonProfile[]>();

/** Everyone in the structure, in the document's order. A role can seat more than one. */
export function structureProfiles(pack: DemoPackId = activeDemoPackId()): readonly PersonProfile[] {
  const cached = profilesCache.get(pack);
  if (cached) return cached;
  const people = everyone(pack);
  const rows = ORG_STRUCTURE.flatMap((row) =>
    people.filter((person) => person.role === row.role).map((person): PersonProfile => ({
      id: person.id,
      person,
      role: person.role,
      title: titleOf(person.role),
      fn: row.fn,
      managerId: managerIdOf(person, people),
      scopeText: row.scopeText,
      plan: row.plan,
      assignmentKind: row.assignment,
      assignments: assignmentsOf(row, person, pack),
    })),
  );
  profilesCache.set(pack, rows);
  return rows;
}

/**
 * Assignments a reader may see named. One on a brand or region they do not hold is
 * counted, not shown, because its name would say what that brand is doing (SC-04).
 */
export function assignmentsFor(
  profile: Pick<PersonProfile, 'assignments'>,
  reader: Pick<HeldScope, 'brandIds' | 'regionIds'>,
): { shown: ProfileAssignment[]; withheld: number } {
  const open = (held: readonly string[] | null, id: string | undefined) => held === null || !id || held.includes(id);
  const shown = profile.assignments.filter((a) => open(reader.brandIds, a.brandId) && open(reader.regionIds, a.regionId));
  return { shown, withheld: profile.assignments.length - shown.length };
}

/**
 * SOC-001. Who the directory assigns to each social account, by account id. The social
 * module reads this, so the Accounts tab and the composer agree with the profile.
 */
export function socialAccountAssignees(pack: DemoPackId = activeDemoPackId()): ReadonlyMap<string, readonly string[]> {
  const byAccount = new Map<string, string[]>();
  for (const profile of structureProfiles(pack)) {
    if (profile.assignmentKind !== 'Social accounts') continue;
    for (const account of assignedSocialAccounts(profile.role, pack)) {
      byAccount.set(account.id, [...(byAccount.get(account.id) ?? []), profile.id]);
    }
  }
  return byAccount;
}

/** The social accounts the directory assigns one person, by id. */
export function socialAccountIdsOf(personId: string, pack: DemoPackId = activeDemoPackId()): string[] {
  return [...socialAccountAssignees(pack)].filter(([, ids]) => ids.includes(personId)).map(([accountId]) => accountId);
}

export interface ChartNode {
  profile: PersonProfile;
  reports: ChartNode[];
}

/** The same people by reporting line. The structure's top has no manager. */
export function reportingTree(profiles: readonly PersonProfile[]): ChartNode[] {
  const nodeOf = (profile: PersonProfile): ChartNode => ({
    profile,
    reports: profiles.filter((p) => p.managerId === profile.id).map(nodeOf),
  });
  return profiles.filter((p) => p.managerId === null).map(nodeOf);
}

/** Up the reporting line from a person, nearest manager first. */
export function managerChain(id: string, profiles: readonly PersonProfile[]): PersonProfile[] {
  const chain: PersonProfile[] = [];
  let next = profiles.find((p) => p.id === id)?.managerId ?? null;
  while (next !== null && !chain.some((p) => p.id === next)) {
    const manager = profiles.find((p) => p.id === next);
    if (!manager) break;
    chain.push(manager);
    next = manager.managerId;
  }
  return chain;
}

/** What a sign-in needs, shared by the picker and the profile's "Sign in as". */
export function signInTarget(person: Pick<Stakeholder, 'id' | 'role'>): { role: AppRole; userId?: string; to: string } {
  /* A second person on a role needs naming. The first is the role's default. */
  return { role: person.role, userId: isOverlayId(person.id) ? person.id : undefined, to: homeRouteOf(person.role) };
}

/* ------------------------------------------------------------------ */
/* Rights, spelled out                                                 */
/* ------------------------------------------------------------------ */

export interface ModuleRight {
  navKey: NavKey;
  label: string;
  codes: readonly RightCode[];
  /** The codes in words: "View, Approve". */
  spelled: string;
  /** GRD-011. The right as the structure words it, where a code means one narrow thing. */
  wording?: string;
  proposed: boolean;
}

/** A role's rows of the document's matrix, in menu order. Nothing else is listed. */
export function moduleRightsOf(role: string): ModuleRight[] {
  const row = orgRoleOf(role);
  if (!row) return [];
  return NAV_KEYS.flatMap((navKey): ModuleRight[] => {
    /* Every structure role opens the operating model, which is not a module right. */
    if (navKey === 'lifecycle') return [];
    const codes = [...orgCodesOn(role, navKey)] as RightCode[];
    if (codes.length === 0) return [];
    return [{
      navKey,
      label: NAV_LABELS[navKey],
      codes,
      spelled: codes.map((code) => RIGHT_LABELS[code]).join(', '),
      ...(row.rightWording?.[navKey] ? { wording: row.rightWording[navKey] } : {}),
      proposed: row.proposed?.includes(navKey) ?? false,
    }];
  });
}

/** The limits the document itself marks (proposed), word for word as `limits` holds them. */
const PROPOSED_LIMITS: ReadonlySet<string> = new Set([
  'Claims and pricing go to the VP of Brand.',
  "Claims need the VP of Brand's approval.",
  "Sees contact details only for the store's customers.",
  'Cannot approve study setup.',
  "Configuration changes need a VP's approval.",
  'Outputs that touch claims or budgets need review by a VP before use.',
]);

export const isProposedLimit = (limit: string): boolean => PROPOSED_LIMITS.has(limit);
