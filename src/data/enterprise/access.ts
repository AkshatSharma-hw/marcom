/**
 * X4 Roles, views and privileges: who holds what.
 *
 * The grants collection is the source of truth for scope (FR-X4.03, SC-16). It is
 * seeded per pack from stakeholder data, plus the overlay people in accessUsers.ts,
 * so every pack has a single-brand and a single-region user to prove the rules on.
 *
 * A stakeholder's `brandIds` becomes brand grants, or one enterprise grant when it
 * covers every brand. `businessUnitId` and `regionId` on a stakeholder are a home
 * address, not a limit: the packs give everyone one of each, and reading them as
 * limits would cut every existing persona down to a single region.
 *
 * Reading: brand-type grants (brand, product, business unit) and region grants are
 * two independent limits, and someone holding both sees where they intersect.
 */

import { getPackDB } from '@/data/seed';
import type { AppRole, SeedDB, Stakeholder } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { identityChecksEnforced } from '@/lib/signInSession';
import { NEW_ORG_ROLES, orgRoleOf, type NewOrgRole, type OrgScopePlan } from '@/lib/orgRoles';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { getAccountsSeed } from '@/data/enterprise/accounts';
import { everyone, orgPersonIdOf, overlayIdOf, overlayStakeholders } from '@/data/enterprise/accessUsers';
import { claimLibrary as cpgClaimLibrary, claimRequests as cpgClaimRequests } from '@/data/seed/packs/cpg/claims';

/**
 * Prefix every X4 collection, per the module rule. Grants and review lines were renamed
 * when the organizational structure arrived: rows a browser saved before it hold nobody
 * from the structure, and a person with no grant reads as access removed.
 */
export const ACCESS_COLLECTIONS = {
  grants: 'access.org.grants',
  matrixOverrides: 'access.matrixOverrides',
  reviewLines: 'access.org.reviewLines',
  requests: 'access.requests',
  roleChanges: 'access.roleChanges',
  /** XC-017: pages opened to one person by an approved page-access request. */
  pageGrants: 'access.pageGrants',
} as const;

/** SC-16. Roles are the same everywhere but granted per scope. */
export const GRANT_LEVELS = ['Enterprise', 'Business unit', 'Brand', 'Product', 'Region'] as const;
export type GrantLevel = (typeof GRANT_LEVELS)[number];

export type GrantSource = 'Stakeholder record' | 'Demo overlay' | 'Access request' | 'Workday sync' | 'Re-grant';

export interface AccessGrant {
  id: string;
  userId: string;
  level: GrantLevel;
  /** Empty for an enterprise grant. */
  scopeId: string;
  status: 'Active' | 'Removed';
  source: GrantSource;
  removedReason?: string;
  /** WF-011 step 4 (ACCESS-008). The request a grant came from, and the day it landed. */
  requestId?: string;
  /** ISO date. */
  grantedOn?: string;
}

/**
 * XC-017. One page opened to one person on top of their role, from an approved page-access
 * request. Kept apart from the scope grants: it opens a page, it does not widen or narrow
 * the brands and regions the person reads on it.
 */
export interface PageGrant {
  id: string;
  userId: string;
  /** The nav key of the page, as `RequireRole` gates it. */
  pageKey: string;
  status: 'Active' | 'Removed';
  requestId: string;
  /** ISO date. */
  grantedOn: string;
}

/** Whether `userId` holds an active grant on the page `pageKey`. */
export const holdsPage = (userId: string, pageKey: string, grants: readonly PageGrant[]): boolean =>
  grants.some((g) => g.userId === userId && g.pageKey === pageKey && g.status === 'Active');

/** What a person holds. Null on a dimension means all of it. */
export interface HeldScope {
  brandIds: readonly string[] | null;
  businessUnitIds: readonly string[] | null;
  regionIds: readonly string[] | null;
  /** Null unless the person holds at product level only. */
  productIds: readonly string[] | null;
  /** No active grant remains: the access-removed state. */
  removed: boolean;
}

export const FULL_SCOPE: HeldScope = {
  brandIds: null,
  businessUnitIds: null,
  regionIds: null,
  productIds: null,
  removed: false,
};

export const NO_SCOPE: HeldScope = {
  brandIds: [],
  businessUnitIds: [],
  regionIds: [],
  productIds: [],
  removed: true,
};

interface ScopeIndex {
  brandsOfBu: ReadonlyMap<string, readonly string[]>;
  busOfBrand: ReadonlyMap<string, readonly string[]>;
  brandOfProduct: ReadonlyMap<string, string>;
}

const indexCache = new Map<DemoPackId, ScopeIndex>();

/** No brand-to-BU join exists on the seed, so the campaigns and ideas supply it. */
function scopeIndex(pack: DemoPackId): ScopeIndex {
  const cached = indexCache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const pairs = [...db.campaigns, ...db.ideas].map((r) => [r.businessUnitId, r.brandId] as const);
  const group = (keyAt: 0 | 1): Map<string, string[]> => {
    const map = new Map<string, string[]>();
    for (const pair of pairs) {
      const [key, value] = [pair[keyAt], pair[keyAt === 0 ? 1 : 0]];
      const list = map.get(key) ?? [];
      if (!list.includes(value)) list.push(value);
      map.set(key, list);
    }
    return map;
  };
  const index: ScopeIndex = {
    brandsOfBu: group(0),
    busOfBrand: group(1),
    brandOfProduct: new Map(getEnterpriseDB(pack).products.map((p) => [p.id, p.brandId])),
  };
  indexCache.set(pack, index);
  return index;
}

const unique = (values: readonly string[]): string[] => [...new Set(values)];

/**
 * EXEC-001, AGOV-002. Everyone an approval can be routed to: the seeded people and the
 * organisation's overlay roles, each with the brands their grants hold. Without the
 * overlay a brand's own Brand Manager never appears and every brand item reaches the
 * head who holds them all.
 */
export function routablePeople(pack: DemoPackId = activeDemoPackId()): Stakeholder[] {
  const db = getPackDB(pack);
  const grants = seedGrants(pack);
  const all = db.brands.map((b) => b.id);
  return [
    ...db.stakeholders,
    ...overlayStakeholders(pack).map((s) => ({ ...s, brandIds: [...(heldScope(s.id, grants, pack).brandIds ?? all)] })),
  ];
}

/** FR-X4.03. Grants to what a person may select and see. */
/**
 * Testing report R16. Whether a stored grant is one the app could have written for this
 * person: a seeded grant exactly as seeded, a grant from an access request that names
 * its request, or an HR sync. A row typed into browser storage (an enterprise grant
 * labelled as the person's record, say) is not, and where sign-in is enforced (the
 * production build) it widens nothing. The test runner writes such rows to name a
 * test's scope, so it is not enforced there.
 */
export function grantOnRecord(grant: AccessGrant, pack: DemoPackId = activeDemoPackId()): boolean {
  switch (grant.source) {
    case 'Stakeholder record':
    case 'Demo overlay':
      return seedGrants(pack).some(
        (g) => g.userId === grant.userId && g.level === grant.level && g.scopeId === grant.scopeId && g.source === grant.source,
      );
    case 'Access request':
    case 'Re-grant':
      return typeof grant.requestId === 'string' && grant.requestId !== '';
    case 'Workday sync':
      return true;
    default:
      return false;
  }
}

export function heldScope(
  userId: string,
  grants: readonly AccessGrant[],
  pack: DemoPackId = activeDemoPackId(),
): HeldScope {
  const enforced = identityChecksEnforced();
  const active = grants.filter((g) => g.userId === userId && g.status === 'Active' && (!enforced || grantOnRecord(g, pack)));
  if (active.length === 0) return NO_SCOPE;
  if (active.some((g) => g.level === 'Enterprise')) return FULL_SCOPE;

  const index = scopeIndex(pack);
  const ids = (level: GrantLevel): string[] => active.filter((g) => g.level === level).map((g) => g.scopeId);
  const [brands, products, units, regions] = [ids('Brand'), ids('Product'), ids('Business unit'), ids('Region')];

  const productBrands = products.flatMap((id) => index.brandOfProduct.get(id) ?? []);
  const unitBrands = units.flatMap((id) => index.brandsOfBu.get(id) ?? []);
  const brandLimited = brands.length + products.length + units.length > 0;
  const brandIds = brandLimited ? unique([...brands, ...productBrands, ...unitBrands]) : null;

  return {
    brandIds,
    businessUnitIds:
      units.length > 0 || brandLimited
        ? unique([...units, ...(brandIds ?? []).flatMap((id) => index.busOfBrand.get(id) ?? [])])
        : null,
    regionIds: regions.length > 0 ? unique(regions) : null,
    /* A brand or BU grant covers every product on it, so a product grant only
       narrows the person who holds nothing wider. */
    productIds: products.length > 0 && brands.length + units.length === 0 ? unique(products) : null,
    removed: false,
  };
}

export const isRestricted = (held: HeldScope): boolean =>
  held.removed || held.brandIds !== null || held.businessUnitIds !== null || held.regionIds !== null;

/* ------------------------------------------------------------------ */
/* Scope clamp (FR-X4.03)                                              */
/* ------------------------------------------------------------------ */

export interface ScopeSelection {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
}

const permits = (allowed: readonly string[] | null, id: string | undefined): boolean =>
  id === undefined || allowed === null || allowed.includes(id);

/** A selection with anything the person does not hold dropped back to "all of mine". */
export function clampScope<T extends ScopeSelection>(selection: T, held: HeldScope): T {
  return {
    ...selection,
    brandId: permits(held.brandIds, selection.brandId) ? selection.brandId : undefined,
    businessUnitId: permits(held.businessUnitIds, selection.businessUnitId) ? selection.businessUnitId : undefined,
    regionId: permits(held.regionIds, selection.regionId) ? selection.regionId : undefined,
  };
}

/** Which dimensions of a requested selection the person does not hold. */
export function refusedDimensions(selection: ScopeSelection, held: HeldScope): ('brand' | 'business unit' | 'region')[] {
  const refused: ('brand' | 'business unit' | 'region')[] = [];
  if (!permits(held.brandIds, selection.brandId)) refused.push('brand');
  if (!permits(held.businessUnitIds, selection.businessUnitId)) refused.push('business unit');
  if (!permits(held.regionIds, selection.regionId)) refused.push('region');
  return refused;
}

/** Names no scope: the text must not reveal a brand the person cannot see. */
export function scopeRefusalMessage(refused: readonly string[]): string {
  const list = refused.length > 1 ? `${refused.slice(0, -1).join(', ')} and ${refused[refused.length - 1]}` : refused[0];
  return `That ${list} is not assigned to you, so the scope did not change. Ask a business lead to request access.`;
}

/** FR-X4.03. What a URL asks for. It is a request, and `ScopeProvider` decides it. */
export function scopeFromUrl(search: string): ScopeSelection {
  const params = new URLSearchParams(search);
  const read = (name: string) => params.get(name) || undefined;
  const requested: ScopeSelection = {};
  if (read('brand')) requested.brandId = read('brand');
  if (read('bu')) requested.businessUnitId = read('bu');
  if (read('region')) requested.regionId = read('region');
  return requested;
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

/** The brand a pack's name is built on, which the sibling brands sit under. */
function isMasterBrand(db: SeedDB, brandName: string): boolean {
  return db.org.name.includes(brandName);
}

const countsBy = (keys: readonly string[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
};

const busiest = (counts: ReadonlyMap<string, number>, among: readonly string[]): string =>
  [...among].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || a.localeCompare(b, DEFAULT_LOCALE))[0];

/** The single brand the overlay's one-brand people hold: the busiest sibling brand. */
export function focusBrandId(pack: DemoPackId = activeDemoPackId()): string {
  const db = getPackDB(pack);
  const siblings = db.brands.filter((b) => !isMasterBrand(db, b.name));
  return busiest(countsBy(db.campaigns.map((c) => c.brandId)), (siblings.length > 0 ? siblings : db.brands).map((b) => b.id));
}

/** The brand with the most accounts, which is where the sales overlay works. */
export function accountsBrandId(pack: DemoPackId = activeDemoPackId()): string {
  const accounts = getAccountsSeed(pack).accounts;
  return busiest(countsBy(accounts.flatMap((a) => a.brandIds)), getPackDB(pack).brands.map((b) => b.id));
}

/** The region with the most campaigns. */
export function focusRegionId(pack: DemoPackId = activeDemoPackId()): string {
  const db = getPackDB(pack);
  return busiest(countsBy(db.campaigns.flatMap((c) => c.regionIds)), db.regions.map((r) => r.id));
}

/** The second brand a two-brand person holds, and the `otherBrand` Brand Manager's one. */
export function secondBrandId(pack: DemoPackId = activeDemoPackId()): string {
  const db = getPackDB(pack);
  const others = db.brands.filter((b) => b.id !== focusBrandId(pack));
  return (others.find((b) => !isMasterBrand(db, b.name)) ?? others[0]).id;
}

/** The brands that sell to consumers, which is what the document means by retail. */
export function retailBrandIds(pack: DemoPackId = activeDemoPackId()): string[] {
  const edb = getEnterpriseDB(pack);
  return getPackDB(pack).brands.filter((b) => businessModelOf(b.id, edb) !== 'B2B').map((b) => b.id);
}

type ScopeGrant = Pick<AccessGrant, 'level' | 'scopeId'>;

const brandGrants = (brandIds: readonly string[]): ScopeGrant[] => brandIds.map((scopeId) => ({ level: 'Brand', scopeId }));

/** A row's scope plan as grants, so the switcher, URL clamp and data limit all apply. */
export function planGrants(plan: OrgScopePlan, pack: DemoPackId = activeDemoPackId(), brand: string = focusBrandId(pack)): ScopeGrant[] {
  switch (plan) {
    case 'enterprise':
      return [{ level: 'Enterprise', scopeId: '' }];
    case 'allBrands':
      return brandGrants(getPackDB(pack).brands.map((b) => b.id));
    case 'retailBrands':
      return brandGrants(retailBrandIds(pack));
    case 'retailRegion':
      return [...brandGrants(retailBrandIds(pack)), { level: 'Region', scopeId: focusRegionId(pack) }];
    case 'twoBrands':
      return brandGrants([brand, secondBrandId(pack)]);
    case 'oneBrand':
      return brandGrants([brand]);
  }
}

/** A Distributor Account Lead works the book, so its one brand is the accounts brand. */
const planBrandOf = (role: NewOrgRole, pack: DemoPackId): string =>
  role === 'Distributor Account Lead' ? accountsBrandId(pack) : focusBrandId(pack);

/**
 * Testing report R19. The brands a scenario needs a person to hold beyond the plan's
 * focus brand, named so a reader can check them against the scenario book. Meridian's
 * scenarios run Glow Pure end to end (creative, research, media and social work on it,
 * Scenarios 1, 7 and 13) and take Brightwash claims and UK artwork through brand and
 * legal (Scenarios 5, 12 and 14), so the people those steps name hold those brands.
 * `otherBrand` is the overlay's "Brand Manager, Home Care", who holds Brightwash
 * (laundry, Home Care) beside Sparkle Dish.
 */
const SCENARIO_BRANDS: Partial<Record<DemoPackId, Partial<Record<NewOrgRole | 'otherBrand', readonly string[]>>>> = {
  cpg: {
    /* A claim signer (orgApproval CLAIM_SIGNERS) and the creative owner on Glow Pure. */
    'Creative Lead': ['Glow Pure', 'Brightwash'],
    'Market Research Analyst': ['Glow Pure'],
    'Paid Media Manager': ['Glow Pure'],
    'Media Buyer': ['Glow Pure'],
    'Social Media Manager': ['Glow Pure'],
    otherBrand: ['Brightwash'],
  },
};

/** R19. The extra brand ids a pack's scenarios seat on this person, by brand name. */
export function scenarioBrandIds(key: NewOrgRole | 'otherBrand', pack: DemoPackId = activeDemoPackId()): string[] {
  const names = SCENARIO_BRANDS[pack]?.[key] ?? [];
  const brands = getPackDB(pack).brands;
  return names.flatMap((name) => brands.filter((b) => b.name === name).map((b) => b.id));
}

function orgGrants(pack: DemoPackId): Omit<AccessGrant, 'id' | 'status' | 'source'>[] {
  return NEW_ORG_ROLES.flatMap((role) => {
    const plan = orgRoleOf(role)?.plan ?? 'oneBrand';
    const planned = planGrants(plan, pack, planBrandOf(role, pack));
    /* A plan already covering every brand (enterprise, allBrands) needs nothing added. */
    const wide = planned.some((g) => g.level === 'Enterprise');
    const held = new Set(planned.filter((g) => g.level === 'Brand').map((g) => g.scopeId));
    const extra = wide ? [] : brandGrants(scenarioBrandIds(role, pack).filter((id) => !held.has(id)));
    return [...planned, ...extra].map((grant) => ({ ...grant, userId: orgPersonIdOf(role) }));
  });
}

function overlayGrants(pack: DemoPackId): Omit<AccessGrant, 'id' | 'status' | 'source'>[] {
  const brand = focusBrandId(pack);
  const salesBrand = accountsBrandId(pack);
  const region = focusRegionId(pack);
  const product = getEnterpriseDB(pack).products.find((p) => p.brandId === brand)?.id ?? '';
  const at = (key: Parameters<typeof overlayIdOf>[0], level: GrantLevel, scopeId: string) => ({
    userId: overlayIdOf(key), level, scopeId,
  });
  const rows = [
    at('sales', 'Brand', salesBrand),
    at('account', 'Brand', salesBrand),
    at('regional', 'Region', region),
    at('trade', 'Brand', brand),
    /* LOGIN-002: Meridian's trade marketer is India's, so it holds its brand in India only. */
    ...(pack === 'cpg' ? [at('trade', 'Region', region)] : []),
    at('field', 'Product', product),
    at('field', 'Region', region),
    at('finance', 'Enterprise', ''),
    at('success', 'Brand', salesBrand),
    at('oneBrand', 'Brand', brand),
    ...(overlayStakeholders(pack).some((s) => s.id === overlayIdOf('otherBrand'))
      ? [secondBrandId(pack), ...scenarioBrandIds('otherBrand', pack).filter((id) => id !== secondBrandId(pack))].map((id) =>
          at('otherBrand', 'Brand', id),
        )
      : []),
    ...orgGrants(pack),
  ];
  const held = new Set(rows.map((g) => `${g.userId}|${g.level}|${g.scopeId}`));
  const extra = [...watchGrants(pack), ...claimSignerGrants(pack, rows)];
  return [...rows, ...extra.filter((g) => {
    const key = `${g.userId}|${g.level}|${g.scopeId}`;
    if (held.has(key)) return false;
    held.add(key);
    return true;
  })];
}

/** The claims and claim requests a pack's data set holds itself, read here as data only. */
const SEEDED_CLAIM_BRANDS: Partial<Record<DemoPackId, readonly { brandId: string }[]>> = {
  cpg: [...cpgClaimLibrary, ...cpgClaimRequests.filter((r) => r.status === 'In review')],
};

/**
 * N3 (WF-003). A claim request, an applicability change or a renewal is signed first by a
 * Creative Lead who holds its brand. Where the structure's Creative Lead holds none of a brand
 * with claims (Meridian's Glow Pure, Hearth Tea and Brightwash), that Creative Lead holds the
 * brand, so the request is in front of them and they can sign it, rather than the route
 * waiting on nobody. **Assumption**: the
 * scope is widened rather than the Creative Lead's step skipped, which would leave a claim
 * with one brand signature.
 */
function claimSignerGrants(
  pack: DemoPackId,
  rows: readonly Omit<AccessGrant, 'id' | 'status' | 'source'>[],
): Omit<AccessGrant, 'id' | 'status' | 'source'>[] {
  const claimed = SEEDED_CLAIM_BRANDS[pack] ?? [];
  const lead = orgPersonIdOf('Creative Lead');
  if (!lead || rows.some((g) => g.userId === lead && g.level === 'Enterprise')) return [];
  const holds = new Set(rows.filter((g) => g.userId === lead && g.level === 'Brand').map((g) => g.scopeId));
  const wanted = [...new Set(claimed.filter((r) => r.brandId).map((r) => r.brandId))];
  return wanted.filter((brandId) => !holds.has(brandId)).map((scopeId) => ({ userId: lead, level: 'Brand' as const, scopeId }));
}

/**
 * LIST-003 (WF-006). Whoever watches an open incident's mentions holds its brands, so the
 * Social Media Specialist watching CRI-002 sees Hearth Tea in listening (**Assumption**:
 * the scope is widened rather than a separate crisis role added).
 */
function watchGrants(pack: DemoPackId): Omit<AccessGrant, 'id' | 'status' | 'source'>[] {
  return getPackDB(pack)
    .crisisIncidents.filter((i) => i.status === 'Active' || i.status === 'Monitoring')
    .flatMap((i) =>
      (i.watcherStakeholderIds ?? []).flatMap((userId) =>
        i.affectedBrandIds.map((scopeId) => ({ userId, level: 'Brand' as const, scopeId })),
      ),
    );
}

/**
 * An agency works to its assignments, whatever brand they sit on, so its person holds
 * those brands as well as the one on their record. The agency allow-list still decides
 * which of that brand's records they reach.
 */
function assignedBrandIds(db: SeedDB, s: Stakeholder): string[] {
  if (!s.agencyId) return [];
  const campaigns = new Set(db.campaignActivities.filter((a) => a.agencyId === s.agencyId).map((a) => a.campaignId));
  return db.campaigns.filter((c) => campaigns.has(c.id)).map((c) => c.brandId);
}

function stakeholderGrants(db: SeedDB, s: Stakeholder): Omit<AccessGrant, 'id' | 'status' | 'source'>[] {
  const brandIds = unique([...s.brandIds, ...assignedBrandIds(db, s)]);
  if (!s.agencyId && brandIds.length >= db.brands.length) return [{ userId: s.id, level: 'Enterprise', scopeId: '' }];
  return brandIds.map((brandId) => ({ userId: s.id, level: 'Brand', scopeId: brandId }));
}

const grantsCache = new Map<DemoPackId, AccessGrant[]>();

export function seedGrants(pack: DemoPackId = activeDemoPackId()): AccessGrant[] {
  const cached = grantsCache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const fromRecord = db.stakeholders.flatMap((s) => stakeholderGrants(db, s));
  const rows = [
    ...fromRecord.map((g) => ({ ...g, source: 'Stakeholder record' as const })),
    ...overlayGrants(pack).map((g) => ({ ...g, source: 'Demo overlay' as const })),
  ].map((g, index): AccessGrant => ({ ...g, id: `GRT-${String(index + 1).padStart(3, '0')}`, status: 'Active' }));
  grantsCache.set(pack, rows);
  return rows;
}

/** The scope a person starts with, before any runtime change to the grants. */
export function seededHeldScope(userId: string, pack: DemoPackId = activeDemoPackId()): HeldScope {
  return heldScope(userId, seedGrants(pack), pack);
}

/* ------------------------------------------------------------------ */
/* Account ownership (FR-X4.02)                                        */
/* ------------------------------------------------------------------ */

/** Sales and customer success see the accounts they own, not the brand's whole book. */
export const ACCOUNT_OWNER_ROLES: readonly AppRole[] = [
  'Sales Executive',
  'Account Executive',
  'Customer Success Manager',
  'Distributor Account Lead',
];

const ownersCache = new Map<DemoPackId, ReadonlyMap<string, string>>();

/** Overlay book: the sales brand's accounts dealt out to its four account owners. */
export function overlayAccountOwners(pack: DemoPackId = activeDemoPackId()): ReadonlyMap<string, string> {
  const cached = ownersCache.get(pack);
  if (cached) return cached;
  const brand = accountsBrandId(pack);
  const distributorLead = orgPersonIdOf('Distributor Account Lead');
  const owners = [overlayIdOf('sales'), overlayIdOf('account'), overlayIdOf('success'), distributorLead];
  const seed = getAccountsSeed(pack);
  const book = seed.accounts.filter((a) => a.brandIds.includes(brand));
  /* ACC-002: where the pack knows which accounts are distributors, the Distributor Account
     Lead holds those and the other three deal out the retailers. Elsewhere, all four rotate. */
  const distributors = new Set(seed.trade.filter((t) => t.distributor).map((t) => t.accountId));
  const retail = distributors.size > 0 ? owners.filter((id) => id !== distributorLead) : owners;
  const retailBook = book.filter((a) => !distributors.has(a.id));
  const map = new Map([
    ...retailBook.map((account, index) => [account.id, retail[index % retail.length]] as const),
    ...book.filter((a) => distributors.has(a.id)).map((account) => [account.id, distributorLead] as const),
  ]);
  ownersCache.set(pack, map);
  return map;
}

/** Owner of an account once the overlay book is laid over it. */
export function accountOwnerOf(
  account: { id: string; ownerStakeholderId: string },
  pack: DemoPackId = activeDemoPackId(),
): string {
  return overlayAccountOwners(pack).get(account.id) ?? account.ownerStakeholderId;
}

/** FR-X4.02 acceptance. An owner-scoped role sees its own book and nothing else. */
export function accountsForViewer<T extends { id: string; ownerStakeholderId: string }>(
  accounts: readonly T[],
  role: AppRole,
  userId: string,
  pack: DemoPackId = activeDemoPackId(),
): T[] {
  const owned = accounts.map((a) => ({ ...a, ownerStakeholderId: accountOwnerOf(a, pack) }));
  return ACCOUNT_OWNER_ROLES.includes(role) ? owned.filter((a) => a.ownerStakeholderId === userId) : owned;
}

/**
 * ACC-003. The account owner is the plan owner: a plan still held by its account's seeded
 * owner follows the account's owner once the overlay book is laid over it. A plan owner
 * someone set on the page stays as set.
 */
export function plansWithAccountOwner<P extends { accountId: string; ownerStakeholderId: string }>(
  plans: readonly P[],
  seededAccounts: readonly { id: string; ownerStakeholderId: string }[],
  pack: DemoPackId = activeDemoPackId(),
): P[] {
  return plans.map((plan) => {
    const account = seededAccounts.find((a) => a.id === plan.accountId);
    if (!account || plan.ownerStakeholderId !== account.ownerStakeholderId) return plan;
    return { ...plan, ownerStakeholderId: accountOwnerOf(account, pack) };
  });
}

/** The people access is reviewed for: the pack's roster plus the overlay. */
export const accessPeople = (pack: DemoPackId = activeDemoPackId()): Stakeholder[] => everyone(pack);

export { overlayStakeholders };
