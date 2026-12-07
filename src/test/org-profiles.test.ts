/**
 * The Marketing Department Organizational Structure, in the demo: a person for every
 * role, the scope and rights the document gives them, on all four packs, and the
 * document's verification checks. The fifth check, a cross-brand move needing the CMO,
 * belongs to the budget rules and is proved with them.
 */

import { beforeAll, describe, expect, it } from 'vitest';

import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import {
  ACCOUNT_OWNER_ROLES, FULL_SCOPE, accountsBrandId, accountsForViewer, clampScope, focusBrandId, focusRegionId,
  heldScope, isRestricted, refusedDimensions, retailBrandIds, scopeFromUrl, secondBrandId, seedGrants, seededHeldScope,
} from '@/data/enterprise/access';
import { FIELD_RULES, canSeeField } from '@/data/enterprise/accessMasking';
import {
  ASSIGNMENT_NOTES, assignmentsFor, isProposedLimit, managerChain, moduleRightsOf, reportingTree, signInTarget, structureProfiles,
} from '@/data/enterprise/accessProfiles';
import {
  canDecideLine, getAccessSeed, managesTeam, reviewLinesFor, reviewOwnerOf, runsAccess,
} from '@/data/enterprise/accessReview';
import {
  OUTSIDE_STRUCTURE, PERSON_GROUPS, everyone, functionOf, identityOf, orgPersonIdOf, overlayIdOf, overlayStakeholders, titleOf,
} from '@/data/enterprise/accessUsers';
import {
  OUT_OF_SCOPE_WRITE, hiddenCampaignIdsOf, individualInScope, limitRows, rowVisible, scopeDB, writeRefusal, type AccessView,
} from '@/data/enterprise/accessView';
import { canSeeContactEmail, getAccountsSeed } from '@/data/enterprise/accounts';
import { BUDGET_LINE_ROLES } from '@/data/enterprise/aiContext';
import { canSeePii, getCustomerDataSeed } from '@/data/enterprise/customerData';
import { peopleInScope } from '@/data/enterprise/customers';
import { getPackDB } from '@/data/seed';
import type { AppRole } from '@/data/types';
import { type DemoPackId } from '@/lib/demoPack';
import {
  BUDGET_VIEW_ROLES, NEW_ORG_ROLES, ORG_EXPORT_ROLES, ORG_FUNCTIONS, ORG_STRUCTURE, RIGHT_LABELS, isNewOrgRole, orgRoleOf, reportsOf,
  type RightCode,
} from '@/lib/orgRoles';
import { APP_ROLES, MATRIX_ACTIONS, NAV_KEYS, NAV_KEY_BY_ROUTE, canDo, canReachPath, canSeeNav, homeRouteOf, type NavKey } from '@/lib/rbac';
import { installDomStubs, loadApp, mountRoute } from './sweep/harness';

const PACKS: readonly DemoPackId[] = ['default', 'renewable', 'cloud', 'lifesciences'];

const viewOf = (role: AppRole, userId: string, pack: DemoPackId): AccessView => {
  const held = heldScope(userId, seedGrants(pack), pack);
  return { ...held, role, userId, restricted: isRestricted(held) };
};

/** The two Brand Managers each holding one brand, which the first check needs. */
const singleBrandManagers = (pack: DemoPackId) =>
  everyone(pack).filter((p) => p.role === 'Brand Manager' && seededHeldScope(p.id, pack).brandIds?.length === 1);

describe.each(PACKS)('the people of the structure, %s pack', (pack) => {
  const db = getPackDB(pack);
  const profiles = structureProfiles(pack);
  const domain = db.stakeholders[0].email.split('@')[1];

  it('has all 38 roles, with one person each and a default for the Brand Manager', () => {
    expect(ORG_STRUCTURE).toHaveLength(38);
    for (const row of ORG_STRUCTURE) {
      const holders = everyone(pack).filter((p) => p.role === row.role);
      expect(holders.length, row.role).toBeGreaterThanOrEqual(1);
      if (row.role !== 'Brand Manager') expect(holders, row.role).toHaveLength(1);
      expect(identityOf(row.role as AppRole, null, pack)?.id, row.role).toBe(holders[0].id);
    }
  });

  it('runs every reporting line up to the CMO, through the role the document names', () => {
    const cmo = identityOf('CMO', null, pack);
    for (const profile of profiles) {
      const chain = managerChain(profile.id, profiles);
      if (profile.role === 'CMO') {
        expect(chain).toEqual([]);
        continue;
      }
      expect(chain.at(-1)?.id, profile.role).toBe(cmo?.id);
      expect(chain[0].role, profile.role).toBe(orgRoleOf(profile.role)?.reportsTo);
    }
  });

  it('draws the org chart from the same people, each once', () => {
    const seen: string[] = [];
    const walk = (nodes: ReturnType<typeof reportingTree>) => nodes.forEach((n) => { seen.push(n.profile.id); walk(n.reports); });
    const tree = reportingTree(profiles);
    expect(tree.map((n) => n.profile.role)).toEqual(['CMO']);
    walk(tree);
    expect(seen.sort()).toEqual(profiles.map((p) => p.id).sort());
  });

  it('gives each person a title, a function and an email at the pack domain', () => {
    for (const profile of profiles) {
      expect(profile.title.length).toBeGreaterThan(0);
      expect(ORG_FUNCTIONS).toContain(profile.fn);
      expect(profile.scopeText.length).toBeGreaterThan(0);
      expect(profile.person.email.endsWith(`@${domain}`), profile.person.name).toBe(true);
    }
  });

  it('uses fictional names unique in the pack, clear of everyone seeded', () => {
    const names = everyone(pack).map((p) => p.name);
    const emails = everyone(pack).map((p) => p.email);
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(emails).size).toBe(emails.length);
    const ids = everyone(pack).map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps two Brand Managers on different single brands', () => {
    const managers = singleBrandManagers(pack);
    expect(managers.length).toBe(2);
    const brands = managers.map((m) => seededHeldScope(m.id, pack).brandIds?.[0]);
    expect(new Set(brands).size).toBe(2);
    expect(brands).toContain(focusBrandId(pack));
  });

  it('seats the Brand Manager team under the Brand Manager holding its brand', () => {
    const lead = profiles.find((p) => p.role === 'Assistant Brand Manager')?.managerId as string;
    expect(seededHeldScope(lead, pack).brandIds).toEqual([focusBrandId(pack)]);
  });

  it('names every assignment the document names, from the pack\'s own records and names', () => {
    for (const profile of profiles.filter((p) => p.assignmentKind)) {
      expect(profile.assignments.length, profile.role).toBeGreaterThan(0);
      expect(ASSIGNMENT_NOTES[profile.assignmentKind as keyof typeof ASSIGNMENT_NOTES].length).toBeGreaterThan(20);
      const labels = profile.assignments.map((a) => a.label);
      expect(new Set(labels).size, profile.role).toBe(labels.length);
    }
    const store = profiles.find((p) => p.role === 'Store Manager')?.assignments[0];
    expect(store?.label).toContain(db.brands.find((b) => b.id === focusBrandId(pack))?.name);
    expect(store?.label).toContain(db.regions.find((r) => r.id === focusRegionId(pack))?.code);
  });

  it('says on the profile which assignments no record enforces', () => {
    for (const kind of ['Store', 'Stores', 'Trade accounts'] as const) expect(ASSIGNMENT_NOTES[kind]).toMatch(/not records/);
    for (const kind of ['Study', 'Studies', 'Social accounts', 'Products'] as const) expect(ASSIGNMENT_NOTES[kind]).toMatch(/limit in force/);
    expect(ASSIGNMENT_NOTES['Distributor accounts']).toMatch(/enforced/);
  });

  it('withholds an assignment on a brand or region the reader does not hold', () => {
    const social = profiles.find((p) => p.role === 'Social Media Manager');
    const reader = seededHeldScope(overlayIdOf('oneBrand'), pack);
    const { shown, withheld } = assignmentsFor(social as (typeof profiles)[number], reader);
    expect(shown.every((a) => a.brandId === focusBrandId(pack))).toBe(true);
    expect(shown.length + withheld).toBe(social?.assignments.length);
  });
});

describe.each(PACKS)('scope follows each row\'s plan, %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const retail = db.brands.filter((b) => businessModelOf(b.id, edb) !== 'B2B').map((b) => b.id).sort();
  const held = (role: (typeof NEW_ORG_ROLES)[number]) => seededHeldScope(orgPersonIdOf(role), pack);

  it('turns every plan into grants', () => {
    for (const role of NEW_ORG_ROLES) {
      const scope = held(role);
      const plan = orgRoleOf(role)?.plan;
      const brand = role === 'Distributor Account Lead' ? accountsBrandId(pack) : focusBrandId(pack);
      if (plan === 'enterprise') expect(scope, role).toEqual(FULL_SCOPE);
      if (plan === 'allBrands') expect([...(scope.brandIds ?? [])].sort(), role).toEqual(db.brands.map((b) => b.id).sort());
      if (plan === 'retailBrands' || plan === 'retailRegion') expect([...(scope.brandIds ?? [])].sort(), role).toEqual(retail);
      if (plan === 'retailBrands') expect(scope.regionIds, role).toBeNull();
      if (plan === 'retailRegion') expect(scope.regionIds, role).toEqual([focusRegionId(pack)]);
      if (plan === 'twoBrands') expect(scope.brandIds, role).toEqual([brand, secondBrandId(pack)]);
      if (plan === 'oneBrand') expect(scope.brandIds, role).toEqual([brand]);
    }
    expect(retailBrandIds(pack).sort()).toEqual(retail);
    expect(retail.length).toBeGreaterThan(0);
  });

  it('limits what an enterprise holder of a narrow role can open by module, not by brand', () => {
    expect(held('AI Ops Lead')).toEqual(FULL_SCOPE);
    expect(canSeeNav('AI Ops Lead', 'budget')).toBe(false);
    expect(canSeeNav('AI Ops Lead', 'campaigns')).toBe(false);
  });

  it('applies the existing switcher, URL clamp, data limit and write refusal to every limited role', () => {
    for (const role of NEW_ORG_ROLES.filter((r) => orgRoleOf(r)?.plan !== 'enterprise')) {
      const userId = orgPersonIdOf(role);
      const view = viewOf(role, userId, pack);
      expect(view.restricted, role).toBe(true);
      const unheld = db.brands.find((b) => !(view.brandIds ?? []).includes(b.id));
      if (!unheld) continue;
      expect(refusedDimensions({ brandId: unheld.id }, view), role).toEqual(['brand']);
      expect(clampScope({ brandId: unheld.id }, view).brandId, role).toBeUndefined();
      const scoped = scopeDB(db, view, pack);
      expect(scoped.brands.some((b) => b.id === unheld.id), role).toBe(false);
      expect(scoped.campaigns.some((c) => c.brandId === unheld.id), role).toBe(false);
      const theirs = db.campaigns.find((c) => c.brandId === unheld.id);
      if (theirs) expect(writeRefusal(theirs, view), role).toBe(OUT_OF_SCOPE_WRITE);
    }
  });

  it('holds a retail region role to that region', () => {
    const view = viewOf('Store Manager', orgPersonIdOf('Store Manager'), pack);
    const other = db.regions.find((r) => r.id !== focusRegionId(pack)) as (typeof db.regions)[number];
    expect(refusedDimensions({ regionId: other.id }, view)).toEqual(['region']);
    const scoped = scopeDB(db, view, pack);
    expect(scoped.regions.map((r) => r.id)).toEqual([focusRegionId(pack)]);
    expect(scoped.campaigns.every((c) => c.regionIds.includes(focusRegionId(pack)))).toBe(true);
  });
});

describe.each(PACKS)('a Distributor Account Lead owns a book, %s pack', (pack) => {
  const lead = orgPersonIdOf('Distributor Account Lead');
  const accounts = getAccountsSeed(pack).accounts;

  it('sees only the accounts it owns, and owns some', () => {
    expect(ACCOUNT_OWNER_ROLES).toContain('Distributor Account Lead');
    const mine = accountsForViewer(accounts, 'Distributor Account Lead', lead, pack);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.length).toBeLessThan(accounts.length);
    expect(mine.every((a) => a.ownerStakeholderId === lead)).toBe(true);
    expect(mine.every((a) => a.brandIds.includes(accountsBrandId(pack)))).toBe(true);
  });

  it('names those same accounts on the profile', () => {
    const profile = structureProfiles(pack).find((p) => p.role === 'Distributor Account Lead');
    const mine = accountsForViewer(accounts, 'Distributor Account Lead', lead, pack);
    expect(profile?.assignments.map((a) => a.label)).toEqual(mine.map((a) => a.name));
  });

  it('leaves the other owners a book of their own', () => {
    for (const key of ['sales', 'account', 'success'] as const) {
      const role = overlayStakeholders(pack).find((s) => s.id === overlayIdOf(key))?.role as AppRole;
      expect(accountsForViewer(accounts, role, overlayIdOf(key), pack).length, key).toBeGreaterThan(0);
    }
  });
});

describe('a role reaches only its table\'s modules', () => {
  const allowed = (role: string, key: NavKey): boolean =>
    key in (orgRoleOf(role)?.rights ?? {}) || key === 'lifecycle' || (key === 'access' && reportsOf(role).length > 0);

  it('sweeps every nav key for every role the structure adds', () => {
    for (const role of NEW_ORG_ROLES) {
      for (const key of NAV_KEYS) expect(canSeeNav(role, key), `${role} ${key}`).toBe(allowed(role, key));
    }
  });

  it('follows the same rule by route, detail pages included', () => {
    for (const role of NEW_ORG_ROLES) {
      for (const [route, key] of Object.entries(NAV_KEY_BY_ROUTE)) {
        expect(canReachPath(role, route), `${role} ${route}`).toBe(allowed(role, key));
        expect(canReachPath(role, `${route}/ANY-001?tab=x`), `${role} ${route} detail`).toBe(allowed(role, key));
      }
    }
  });

  it('keeps what the CMO and Brand Manager held, with the table on top', () => {
    for (const role of ['CMO', 'Brand Manager'] as const) {
      for (const key of Object.keys(orgRoleOf(role)?.rights ?? {}) as NavKey[]) expect(canSeeNav(role, key), `${role} ${key}`).toBe(true);
    }
  });

  it('gives a manager the access page for their team, and nobody else in the structure', () => {
    for (const role of NEW_ORG_ROLES) expect(canSeeNav(role, 'access'), role).toBe(managesTeam(role));
  });

  it('lands every one of the 54 roles on a page it can open', () => {
    for (const role of APP_ROLES) expect(canReachPath(role, homeRouteOf(role)), role).toBe(true);
  });

  it('completes the code set in the document\'s order', () => {
    expect(MATRIX_ACTIONS).toEqual(['view', 'create', 'edit', 'submit', 'approve', 'export', 'publish', 'configure']);
  });
});

describe('export', () => {
  it('is the CMO, the VPs and the one analyst the matrix names', () => {
    expect([...ORG_EXPORT_ROLES].sort()).toEqual(
      ['CMO', 'VP of Retail', 'VP of Brand', 'VP of Digital Marketing', 'Performance Marketing Analyst'].sort(),
    );
  });

  it('is denied everywhere to every other role in the structure', () => {
    for (const row of ORG_STRUCTURE.filter((r) => !ORG_EXPORT_ROLES.includes(r.role))) {
      for (const key of NAV_KEYS) expect(canDo(row.role as AppRole, key, 'export'), `${row.role} ${key}`).toBe(false);
    }
  });

  it('leaves the analyst its own two modules only', () => {
    const open = NAV_KEYS.filter((key) => canDo('Performance Marketing Analyst', key, 'export'));
    expect(open.sort()).toEqual(['attribution', 'performance']);
  });
});

describe('field masking', () => {
  const STORE_FIELD_SPECIALIST: readonly AppRole[] = [
    'Store Manager', 'Visual Merchandiser', 'Customer Relationship Specialist', 'Local Promotions Coordinator', 'Event Executive',
    'Distributor Account Lead', 'POS Material Designer', 'Assistant Brand Manager', 'Copywriter', 'Graphic Designer', 'Media Buyer',
    'Performance Marketing Analyst', 'SEO Specialist', 'Social Media Specialist',
  ];

  it('opens budget actuals to the document\'s list and the roles that saw them already', () => {
    for (const role of BUDGET_VIEW_ROLES) expect(canSeeField(role as AppRole, 'budget.line'), role).toBe(true);
    for (const role of ['Campaign Manager', 'Executive', 'Platform Admin'] as const) expect(canSeeField(role, 'budget.line'), role).toBe(true);
    for (const role of STORE_FIELD_SPECIALIST) expect(canSeeField(role, 'budget.line'), role).toBe(false);
    expect(new Set(BUDGET_LINE_ROLES).size).toBe(BUDGET_LINE_ROLES.length);
  });

  it('masks customer email and phone for every structure role but the one that manages records', () => {
    for (const row of ORG_STRUCTURE) {
      const open = row.role === 'Customer Relationship Specialist';
      expect(canSeePii(row.role as AppRole), row.role).toBe(open);
      expect(canSeeField(row.role as AppRole, 'customer.email'), row.role).toBe(open);
      expect(canSeeField(row.role as AppRole, 'customer.phone'), row.role).toBe(open);
    }
  });

  it('reads an account contact by the same rule inside the structure, and leaves sales as they were', () => {
    for (const row of ORG_STRUCTURE) expect(canSeeContactEmail(row.role as AppRole), row.role).toBe(canSeePii(row.role as AppRole));
    expect(canSeeContactEmail('CMO')).toBe(false);
    for (const role of ['Sales Executive', 'Account Executive', 'Customer Success Manager', 'Campaign Manager'] as const) {
      expect(canSeeContactEmail(role), role).toBe(true);
    }
    expect(canSeeContactEmail('Executive')).toBe(false);
  });

  it('words the rule as it now stands', () => {
    expect(FIELD_RULES['customer.email'].openTo).toContain('Customer Relationship Specialist for the customers of their own scope');
    expect(FIELD_RULES['contact.email'].openTo).toContain('the CMO and Brand Manager see the mask');
    expect(FIELD_RULES['budget.line'].openTo).toContain('Store, field and specialist roles see the mask');
  });

  it.each(PACKS)('holds the Customer Relationship Specialist to the customers of its own scope, %s pack', (pack) => {
    const view = viewOf('Customer Relationship Specialist', orgPersonIdOf('Customer Relationship Specialist'), pack);
    const { individuals, relationships } = getCustomerDataSeed(pack);
    const reached = individuals.filter((person) => individualInScope(person, relationships, view));
    const outside = individuals.filter((person) => !individualInScope(person, relationships, view));
    expect(outside.length).toBeGreaterThan(0);
    for (const person of reached) {
      expect(person.regionId).toBe(focusRegionId(pack));
      const brands = relationships.filter((r) => r.individualId === person.id).map((r) => r.brandId);
      if (brands.length > 0) expect(brands.some((id) => view.brandIds?.includes(id))).toBe(true);
    }
    /* The list the page shows is inside that, whatever the switcher is set to. */
    const listed = peopleInScope(reached, relationships.filter((r) => view.brandIds?.includes(r.brandId)), {}, getPackDB(pack));
    expect(listed.individuals.every((p) => reached.includes(p))).toBe(true);
  });
});

describe('a customer outside the specialist\'s scope', () => {
  it('cannot be reached by a deep link or a search, because the row itself is out of scope', () => {
    const view = viewOf('Customer Relationship Specialist', orgPersonIdOf('Customer Relationship Specialist'), 'default');
    const { individuals, relationships } = getCustomerDataSeed('default');
    const outside = individuals.find((person) => !individualInScope(person, relationships, view)) as (typeof individuals)[number];
    const inside = individuals.find((person) => individualInScope(person, relationships, view)) as (typeof individuals)[number];
    expect(rowVisible(outside, view)).toBe(false);
    expect(rowVisible(inside, view)).toBe(true);
  });
});

describe('profiles read out what the document says', () => {
  it('spells out every code, and marks what is proposed', () => {
    const rights = moduleRightsOf('Trade Marketing Specialist');
    expect(rights.find((r) => r.navKey === 'planning')).toMatchObject({ spelled: 'View, Approve', proposed: true });
    /* CHAN-002, CHAN-006: the trade role reads channel plans only (was View, Edit). */
    expect(rights.find((r) => r.navKey === 'channels')).toMatchObject({ spelled: 'View', proposed: false });
    expect(rights.find((r) => r.navKey === 'connectors')).toMatchObject({ spelled: 'View, Edit', proposed: false });
    for (const row of ORG_STRUCTURE) {
      for (const right of moduleRightsOf(row.role)) {
        expect(right.spelled.split(', ')).toEqual(right.codes.map((code) => RIGHT_LABELS[code as RightCode]));
      }
    }
  });

  it('lists a right for nothing the table does not give', () => {
    for (const row of ORG_STRUCTURE.filter((r) => isNewOrgRole(r.role))) {
      const listed = moduleRightsOf(row.role).map((r) => r.navKey).filter((key) => key !== 'access');
      expect(listed.sort(), row.role).toEqual((Object.keys(row.rights) as NavKey[]).sort());
    }
  });

  it('marks the limits the document marks proposed, and no others', () => {
    expect(isProposedLimit('Cannot approve study setup.')).toBe(true);
    expect(isProposedLimit('No budget approval.')).toBe(false);
    const known = new Set(ORG_STRUCTURE.flatMap((r) => r.limits));
    for (const limit of ["Sees contact details only for the store's customers.", "Configuration changes need a VP's approval."]) {
      expect(known.has(limit)).toBe(true);
    }
  });

  it('groups the picker by the five functions and those outside', () => {
    expect(PERSON_GROUPS).toEqual([...ORG_FUNCTIONS, OUTSIDE_STRUCTURE]);
    expect(functionOf('Campaign Manager')).toBe(OUTSIDE_STRUCTURE);
    expect(functionOf('Platform Admin')).toBe(OUTSIDE_STRUCTURE);
    expect(functionOf('Copywriter')).toBe('Brand strategy');
    expect(titleOf('CMO')).toBe('Chief Marketing Officer');
  });

  it('signs in as the named person, on a page that role opens', () => {
    expect(signInTarget({ id: overlayIdOf('oneBrand'), role: 'Brand Manager' })).toEqual({ role: 'Brand Manager', userId: overlayIdOf('oneBrand'), to: '/dashboard' });
    expect(signInTarget({ id: orgPersonIdOf('AI Ops Lead'), role: 'AI Ops Lead' }).to).toBe('/ai-context');
  });
});

describe.each(PACKS)('access review follows the reporting line, %s pack', (pack) => {
  const people = everyone(pack);
  const seed = getAccessSeed(pack);
  const lineOf = (id: string) => seed.reviewLines.find((l) => l.userId === id);

  it('gives each line to the person\'s manager', () => {
    for (const profile of structureProfiles(pack).filter((p) => p.managerId)) {
      expect(lineOf(profile.id)?.ownerId, profile.role).toBe(profile.managerId);
    }
  });

  it('gives the CMO\'s line to the Chief Executive (ACCESS-002), and the rest outside the structure to the CMO', () => {
    const cmo = identityOf('CMO', null, pack)?.id;
    const admin = identityOf('Platform Admin', null, pack)?.id;
    expect(lineOf(cmo as string)?.ownerId).toBe(identityOf('Executive', null, pack)?.id);
    expect(lineOf(admin as string)?.ownerId).toBe(cmo);
    expect(reviewOwnerOf({ id: 'X', role: 'Sales Executive' }, people)).toBe(cmo);
  });

  it('shows a manager their team, and lets them decide those lines only', () => {
    const manager = orgPersonIdOf('Regional Retail Manager');
    const mine = reviewLinesFor(seed.reviewLines, 'Regional Retail Manager', manager);
    expect(mine.map((l) => l.role).sort()).toEqual(['Customer Relationship Specialist', 'Store Manager', 'Visual Merchandiser']);
    const pending = mine.find((l) => l.decision === 'Pending');
    expect(pending?.role).toBe('Store Manager');
    expect(canDecideLine(pending as (typeof mine)[number], manager, 'Regional Retail Manager')).toBe(true);
    expect(canDecideLine(pending as (typeof mine)[number], orgPersonIdOf('Store Marketing Manager'), 'Store Marketing Manager')).toBe(false);
  });

  it('shows those who run access every line', () => {
    expect(runsAccess('Platform Admin')).toBe(true);
    expect(reviewLinesFor(seed.reviewLines, 'Platform Admin', 'anyone')).toHaveLength(seed.reviewLines.length);
  });
});

/* ------------------------------------------------------------------ */
/* The document's verification checks                                  */
/* ------------------------------------------------------------------ */

describe.each(PACKS)('verification checks, %s pack', (pack) => {
  const db = getPackDB(pack);

  it('1. a brand manager on one brand has no rights on another (SC-16)', () => {
    const [first, second] = singleBrandManagers(pack);
    const [mine, theirs] = [first, second].map((m) => seededHeldScope(m.id, pack).brandIds?.[0] as string);
    const view = viewOf('Brand Manager', first.id, pack);
    expect(refusedDimensions({ brandId: theirs }, view)).toEqual(['brand']);
    const hidden = hiddenCampaignIdsOf(db.campaigns, view);

    const campaign = db.campaigns.find((c) => c.brandId === theirs);
    if (campaign) {
      expect(rowVisible(campaign, view, hidden)).toBe(false);
      expect(writeRefusal(campaign, view, hidden)).toBe(OUT_OF_SCOPE_WRITE);
    }
    const own = db.campaigns.find((c) => c.brandId === mine);
    if (own) expect(writeRefusal(own, view, hidden)).toBeNull();
    /* A new row for the other brand is refused as well as an existing one. */
    expect(writeRefusal({ brandId: theirs }, view, hidden)).toBe(OUT_OF_SCOPE_WRITE);
    expect(limitRows([{ brandId: theirs }, { brandId: mine }], view, hidden)).toEqual([{ brandId: mine }]);
  });

  it('2. a one-brand user cannot see another brand\'s budget, audiences or assets (SC-04)', () => {
    const view = viewOf('Assistant Brand Manager', orgPersonIdOf('Assistant Brand Manager'), pack);
    const brand = focusBrandId(pack);
    const scoped = scopeDB(db, view, pack);
    const ownCampaigns = new Set(db.campaigns.filter((c) => c.brandId === brand).map((c) => c.id));

    /* Budget: every allocation left is on this brand, and the plan is their sum. */
    expect(scoped.campaigns.every((c) => ownCampaigns.has(c.id))).toBe(true);
    for (const budget of scoped.budgets) {
      expect(budget.allocations.every((a) => ownCampaigns.has(a.campaignId))).toBe(true);
      expect(budget.amountPlanned).toBe(budget.allocations.reduce((sum, a) => sum + a.amount, 0));
    }

    /* Audiences: none reached only by another brand's campaigns. */
    const activityCampaign = new Map(db.campaignActivities.map((a) => [a.id, a.campaignId]));
    const reachOf = (audienceId: string) =>
      db.communications
        .filter((c) => c.audienceId === audienceId && c.campaignActivityId)
        .map((c) => activityCampaign.get(c.campaignActivityId as string) as string);
    for (const audience of scoped.audiences) {
      const reach = reachOf(audience.id);
      if (reach.length > 0) expect(reach.some((id) => ownCampaigns.has(id)), audience.name).toBe(true);
    }
    const another = db.audiences.find((a) => {
      const reach = reachOf(a.id);
      return reach.length > 0 && !reach.some((id) => ownCampaigns.has(id));
    });
    if (another) expect(scoped.audiences.some((a) => a.id === another.id)).toBe(false);

    /* Assets: another brand's are gone, whichever are shared by the enterprise. */
    expect(scoped.assets.length).toBeLessThan(db.assets.length);
    expect(scoped.assets.some((a) => a.brandId === brand)).toBe(true);
  });

  it('4. a scope cannot be selected by changing the URL (FR-X4.03)', () => {
    const view = viewOf('Assistant Brand Manager', orgPersonIdOf('Assistant Brand Manager'), pack);
    const other = secondBrandId(pack);
    const requested = scopeFromUrl(`?brand=${other}`);
    expect(requested).toEqual({ brandId: other });
    expect(refusedDimensions(requested, view)).toEqual(['brand']);
    expect(clampScope(requested, view).brandId).toBeUndefined();
    const regional = viewOf('Store Manager', orgPersonIdOf('Store Manager'), pack);
    const elsewhere = db.regions.find((r) => r.id !== focusRegionId(pack))?.id as string;
    expect(clampScope(scopeFromUrl(`?region=${elsewhere}`), regional).regionId).toBeUndefined();
  });
});

/* ------------------------------------------------------------------ */
/* On mounted pages                                                    */
/* ------------------------------------------------------------------ */

const REFUSAL = 'is not assigned to you';
const RESTRICTED = 'This area is restricted';

describe.each(PACKS)('mounted pages, %s pack', (pack) => {
  let app: Awaited<ReturnType<typeof loadApp>>;

  const signIn = (role: AppRole, userId?: string) => {
    localStorage.clear();
    localStorage.setItem('marcomm-role', role);
    if (userId) localStorage.setItem('marcomm-user', userId);
  };

  beforeAll(async () => {
    installDomStubs();
    app = await loadApp(pack);
  }, 60_000);

  it.each([
    ['Store Manager', '/performance'],
    ['Assistant Brand Manager', '/campaigns'],
    ['Brand Manager', '/campaigns'],
    ['Graphic Designer', '/dam'],
  ] as const)('3. %s sees no export button on %s (FR-X4.01)', async (role, route) => {
    signIn(role);
    const { crashed, exportButtons } = await mountRoute(app.App, route, false);
    expect(crashed).toBe(false);
    expect(exportButtons).toEqual([]);
  }, 45_000);

  it('3. a role the matrix gives export keeps the button', async () => {
    signIn('VP of Digital Marketing');
    const { exportButtons } = await mountRoute(app.App, '/campaigns', false);
    expect(exportButtons.length).toBeGreaterThan(0);
  }, 45_000);

  it('4. refuses a brand in the URL, and shows none of its campaigns', async () => {
    signIn('Assistant Brand Manager');
    const other = secondBrandId(pack);
    const theirs = getPackDB(pack).campaigns.filter((c) => c.brandId === other).map((c) => c.id);
    const { texts } = await mountRoute(app.App, `/campaigns?brand=${other}`, false);
    expect(texts[0].text).toContain(REFUSAL);
    for (const id of theirs) expect(texts[0].text).not.toContain(id);
  }, 45_000);

  it('refuses a typed URL for a module the table does not give, on a route with no guard of its own', async () => {
    signIn('Copywriter');
    const { texts } = await mountRoute(app.App, '/campaigns', false);
    expect(texts[0].text).toContain(RESTRICTED);
  }, 45_000);

  it('sends a role with no command center home rather than to a refusal', async () => {
    signIn('AI Ops Lead');
    const { texts } = await mountRoute(app.App, '/dashboard', false);
    expect(texts[0].text).not.toContain(RESTRICTED);
    expect(window.location.pathname).toBe('/marcomm/ai-context');
  }, 45_000);
});
