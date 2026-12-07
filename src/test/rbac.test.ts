/**
 * RBAC test suite — role→nav visibility and demo-identity integrity.
 *
 * NAV_RESTRICTIONS is module-private in src/lib/rbac.ts, so the expected
 * restriction table is mirrored here; if the source table changes, these
 * tests flag the drift.
 */

import { PLATFORM_CONFIG_MODULES, PLATFORM_CONFIG_ON_PAGES, isConfigOnly } from '@/lib/configOnly';
import { describe, it, expect } from 'vitest';
import {
  APP_ROLES,
  NAV_KEYS,
  NAV_KEY_BY_ROUTE,
  ON_GROUND_ROLES,
  canDo,
  canReachPath,
  canSeeNav,
  homeRouteOf,
  routeOfNav,
  visibleNavKeys,
  DEMO_USERS,
  type AppRole,
  type NavKey,
} from '@/lib/rbac';
import { everyone } from '@/data/enterprise/accessUsers';
import { NEW_ORG_ROLES, isNewOrgRole, orgCodesOn, orgRoleOf } from '@/lib/orgRoles';

// Whichever pack is active: DEMO_USERS must agree with that pack's roster, with the
// on-ground people the access overlay adds, because no pack seats them.
const seedStakeholders = everyone();

/**
 * The roles the organizational structure adds are default deny, so their nav follows
 * orgRoles.ts rather than the restriction table this file mirrors. They are proved
 * below and in org-profiles.test.ts. Every other expectation here is for the rest.
 */
const LEGACY_ROLES = APP_ROLES.filter((role) => !isNewOrgRole(role));

/** Mirror of the private NAV_RESTRICTIONS table in src/lib/rbac.ts. */
const EXPECTED_RESTRICTIONS: Partial<Record<NavKey, readonly AppRole[]>> = {
  strategy: ['CMO', 'Campaign Manager', 'Corporate Comms Manager', 'Brand Manager', 'Executive', 'Platform Admin'],
  experiments: ['CMO', 'Campaign Manager', 'Content Manager', 'Brand Manager', 'Executive', 'Platform Admin'],
  aicontext: ['CMO', 'Legal/Compliance Reviewer', 'Platform Admin'],
  approvalgov: ['CMO', 'Campaign Manager', 'Corporate Comms Manager', 'Brand Manager', 'Legal/Compliance Reviewer', 'Executive', 'Platform Admin'],
  access: ['CMO', 'Legal/Compliance Reviewer', 'Platform Admin', 'Executive', 'Campaign Manager', 'Corporate Comms Manager', 'Brand Manager', 'Regional Marketing Lead'],
  people: ['CMO', 'Campaign Manager', 'Corporate Comms Manager', 'Brand Manager', 'Executive', 'Platform Admin'],
  finance: ['CMO', 'Campaign Manager', 'Executive', 'Platform Admin'],
  adtech: ['CMO', 'Campaign Manager', 'Executive', 'Agency User', 'Platform Admin'],
  social: ['CMO', 'Campaign Manager', 'Corporate Comms Manager', 'Content Manager', 'Brand Manager', 'PR Manager', 'Legal/Compliance Reviewer', 'Agency User', 'Platform Admin'],
  commerce: ['CMO', 'Campaign Manager', 'Executive', 'Platform Admin'],
  attribution: ['CMO', 'Campaign Manager', 'Brand Manager', 'Executive', 'Platform Admin'],
  personalization: ['CMO', 'Campaign Manager', 'Content Manager', 'Brand Manager', 'Platform Admin'],
  channels: ['CMO', 'Campaign Manager', 'PR Manager', 'Internal Comms Manager', 'Executive', 'Platform Admin', 'Brand Manager'],
  orchestration: ['CMO', 'Campaign Manager', 'PR Manager', 'Internal Comms Manager', 'Legal/Compliance Reviewer', 'Platform Admin'],
  connectors: ['CMO', 'Campaign Manager', 'PR Manager', 'Executive', 'Agency User', 'Platform Admin'],
  creative: ['CMO', 'Campaign Manager', 'Content Manager', 'Brand Manager', 'Legal/Compliance Reviewer', 'Agency User', 'Platform Admin'],
  dxp: ['CMO', 'Campaign Manager', 'Content Manager', 'Brand Manager', 'Platform Admin'],
  dam: ['CMO', 'Campaign Manager', 'Corporate Comms Manager', 'Content Manager', 'Brand Manager', 'PR Manager', 'Legal/Compliance Reviewer', 'Agency User', 'Platform Admin'],
  localization: ['CMO', 'Campaign Manager', 'Content Manager', 'Brand Manager', 'Legal/Compliance Reviewer', 'Agency User', 'Platform Admin'],
  stp: ['CMO', 'Campaign Manager', 'Content Manager', 'Brand Manager', 'Executive', 'Platform Admin'],
  personas: ['CMO', 'Campaign Manager', 'Content Manager', 'Brand Manager', 'Internal Comms Manager', 'Platform Admin'],
  architecture: ['CMO', 'Corporate Comms Manager', 'Brand Manager', 'Legal/Compliance Reviewer', 'Executive', 'Platform Admin'],
  guardrails: ['CMO', 'Campaign Manager', 'Corporate Comms Manager', 'Content Manager', 'Brand Manager', 'Legal/Compliance Reviewer', 'Platform Admin'],
  customers: ['CMO', 'Campaign Manager', 'Brand Manager', 'Internal Comms Manager', 'Legal/Compliance Reviewer', 'Platform Admin'],
  automation: ['CMO', 'Campaign Manager', 'Internal Comms Manager', 'Executive', 'Platform Admin'],
  privacy: ['CMO', 'Campaign Manager', 'Legal/Compliance Reviewer', 'Platform Admin'],
  integrations: ['CMO', 'Campaign Manager', 'Legal/Compliance Reviewer', 'Platform Admin'],
  programs: ['CMO', 'Campaign Manager', 'Brand Manager', 'Executive', 'Platform Admin'],
  planning: ['CMO', 'Campaign Manager', 'Corporate Comms Manager', 'Content Manager', 'Brand Manager', 'PR Manager', 'Internal Comms Manager', 'Executive', 'Platform Admin'],
  research: ['CMO', 'Campaign Manager', 'Corporate Comms Manager', 'Content Manager', 'Brand Manager', 'PR Manager', 'Internal Comms Manager', 'Legal/Compliance Reviewer', 'Executive', 'Platform Admin'],
  accounts: ['CMO', 'Campaign Manager', 'Brand Manager', 'Executive', 'Platform Admin'],
  listening: ['CMO', 'Campaign Manager', 'Corporate Comms Manager', 'Brand Manager', 'PR Manager', 'Platform Admin'],
  internal: ['Internal Comms Manager', 'Corporate Comms Manager', 'CMO', 'Executive', 'Platform Admin'],
  journeys: ['Campaign Manager', 'Internal Comms Manager', 'PR Manager', 'Platform Admin'],
  audiences: ['CMO', 'Campaign Manager', 'Internal Comms Manager', 'Legal/Compliance Reviewer', 'Platform Admin'],
  budget: ['CMO', 'Campaign Manager', 'Executive', 'Platform Admin', 'Brand Manager'],
  pr: ['PR Manager', 'Corporate Comms Manager', 'CMO', 'Platform Admin'],
  agencies: ['CMO', 'Campaign Manager', 'Executive', 'Platform Admin'],
  rulebook: [
    'Brand Manager',
    'Legal/Compliance Reviewer',
    'Corporate Comms Manager',
    'CMO',
    'Content Manager',
    'Platform Admin',
  ],
  /* GOV-001: the PR Manager declares for their market, so opens the crisis center. */
  /* GOV-004 (decision): the Campaign Manager and the Brand Manager read it for waivers. */
  governance: ['Legal/Compliance Reviewer', 'Corporate Comms Manager', 'CMO', 'PR Manager', 'Campaign Manager', 'Brand Manager', 'Platform Admin'],
  reports: ['CMO', 'Executive', 'Corporate Comms Manager', 'Platform Admin'],
  admin: ['Platform Admin'],
  companydata: ['CMO', 'Executive', 'Platform Admin'],
  // Agency users are hard-scoped to assigned records — no KPI, market
  // intelligence, or graph-wide access.
  performance: LEGACY_ROLES.filter((r) => r !== 'Agency User'),
  market: LEGACY_ROLES.filter((r) => r !== 'Agency User' && r !== 'Field and Store Team'),
  graph: LEGACY_ROLES.filter((r) => r !== 'Agency User' && (!ON_GROUND_ROLES.includes(r) || r === 'Regional Marketing Lead')),
};

/** FR-X4.02. What each on-ground role opens beyond the modules open to everyone. */
const ON_GROUND: Partial<Record<AppRole, readonly NavKey[]>> = {
  'Sales Executive': ['accounts', 'automation'],
  'Account Executive': ['accounts', 'automation'],
  'Regional Marketing Lead': ['strategy', 'planning', 'research', 'audiences', 'listening', 'channels', 'social', 'localization'],
  'Trade Marketer': ['planning', 'research', 'channels', 'commerce'],
  'Field and Store Team': ['commerce'],
  /* PLAN-001: finance decides plan budget lines, so it opens Planning & resources. */
  'Finance Analyst': ['finance', 'budget', 'planning', 'attribution', 'programs'],
  'Customer Success Manager': ['accounts', 'customers', 'automation', 'listening', 'research'],
};

for (const [role, keys] of Object.entries(ON_GROUND) as [AppRole, readonly NavKey[]][]) {
  for (const key of keys) EXPECTED_RESTRICTIONS[key] = [...(EXPECTED_RESTRICTIONS[key] ?? []), role];
}

describe('nav visibility', () => {
  it('every role outside the structure sees the dashboard, and no added role does', () => {
    for (const role of LEGACY_ROLES) {
      expect(canSeeNav(role, 'dashboard'), `${role} should see dashboard`).toBe(true);
      expect(visibleNavKeys(role)).toContain('dashboard');
    }
    for (const role of NEW_ORG_ROLES) expect(canSeeNav(role, 'dashboard'), role).toBe(false);
  });

  it('a sign-in lands on a page the role can open, for every one of the 54 roles', () => {
    expect(APP_ROLES).toHaveLength(54);
    for (const role of APP_ROLES) {
      const home = homeRouteOf(role);
      expect(canReachPath(role, home), `${role} lands on ${home}`).toBe(true);
      expect(Object.keys(NAV_KEY_BY_ROUTE)).toContain(home);
      if (isNewOrgRole(role)) expect(home, `${role} home is a module of its own`).not.toBe('/lifecycle');
    }
  });

  it('every nav key has a route', () => {
    for (const key of NAV_KEYS) expect(NAV_KEY_BY_ROUTE[routeOfNav(key)], key).toBe(key);
  });

  it("'admin' is visible only to Platform Admin", () => {
    for (const role of APP_ROLES) {
      expect(canSeeNav(role, 'admin'), `admin visibility for ${role}`).toBe(
        role === 'Platform Admin',
      );
    }
  });

  it('each restricted nav key is visible to exactly its listed roles', () => {
    for (const [navKey, allowed] of Object.entries(EXPECTED_RESTRICTIONS) as [
      NavKey,
      readonly AppRole[],
    ][]) {
      for (const role of allowed) {
        expect(canSeeNav(role, navKey), `${role} should see ${navKey}`).toBe(true);
      }
      const unlisted = LEGACY_ROLES.filter((r) => !allowed.includes(r));
      expect(unlisted.length, `${navKey} restriction should exclude someone`).toBeGreaterThan(0);
      for (const role of unlisted) {
        expect(canSeeNav(role, navKey), `${role} should NOT see ${navKey}`).toBe(false);
      }
    }
  });

  it('unrestricted nav keys are visible to every role outside the structure', () => {
    const restricted = new Set(Object.keys(EXPECTED_RESTRICTIONS));
    for (const key of NAV_KEYS.filter((k) => !restricted.has(k))) {
      for (const role of LEGACY_ROLES) {
        expect(canSeeNav(role, key), `${role} should see unrestricted ${key}`).toBe(true);
      }
    }
  });

  it('visibleNavKeys preserves NAV_KEYS order for every role', () => {
    for (const role of APP_ROLES) {
      const visible = visibleNavKeys(role);
      const indices = visible.map((k) => NAV_KEYS.indexOf(k));
      expect(indices, `${role} nav order`).toEqual([...indices].sort((a, b) => a - b));
      // No duplicates and no unknown keys.
      expect(new Set(visible).size).toBe(visible.length);
      expect(indices.every((i) => i >= 0)).toBe(true);
    }
  });
});

describe('canDo for the structure', () => {
  const CODE_OF = { view: 'V', create: 'C', edit: 'E', submit: 'S', approve: 'A', export: 'X', publish: 'P', configure: 'M' } as const;

  it('answers every code from the table for an added role', () => {
    for (const role of NEW_ORG_ROLES) {
      for (const key of NAV_KEYS) {
        for (const [action, code] of Object.entries(CODE_OF) as [keyof typeof CODE_OF, string][]) {
          const codes = orgCodesOn(role, key);
          expect(canDo(role, key, action), `${role} ${key} ${action}`).toBe(action === 'view' ? codes.length > 0 : codes.includes(code));
        }
      }
    }
  });

  it('gives a role outside the structure no submit, publish or configure cell', () => {
    for (const role of LEGACY_ROLES.filter((r) => !orgRoleOf(r) && !isConfigOnly(r))) {
      for (const key of NAV_KEYS) {
        for (const action of ['submit', 'publish', 'configure'] as const) expect(canDo(role, key, action), `${role} ${key} ${action}`).toBe(false);
      }
    }
  });

  /* XC-020: the Platform Admin's M is the configuration it keeps, and it has no S or P anywhere. */
  it('gives the Platform Admin configure on the platform modules only, and no submit or publish', () => {
    const configures = NAV_KEYS.filter((key) => canDo('Platform Admin', key, 'configure'));
    expect([...configures].sort()).toEqual([...PLATFORM_CONFIG_MODULES, ...PLATFORM_CONFIG_ON_PAGES].sort());
    for (const key of NAV_KEYS) {
      for (const action of ['submit', 'publish'] as const) expect(canDo('Platform Admin', key, action), `${key} ${action}`).toBe(false);
    }
  });

  it('keeps what the CMO and Brand Manager held, and adds what the table gives them', () => {
    expect(canSeeNav('Brand Manager', 'rulebook')).toBe(true);
    expect(canSeeNav('Brand Manager', 'budget')).toBe(true);
    expect(canDo('Brand Manager', 'planning', 'submit')).toBe(true);
    expect(canDo('CMO', 'stp', 'approve')).toBe(true);
  });

  it('exports for a new role only where its table says X, and Brand Manager not at all', () => {
    expect(canDo('VP of Retail', 'budget', 'export')).toBe(true);
    expect(canDo('VP of Retail', 'access', 'export')).toBe(false);
    expect(canDo('Performance Marketing Analyst', 'attribution', 'export')).toBe(true);
    expect(canDo('Performance Marketing Analyst', 'adtech', 'export')).toBe(false);
    expect(canDo('Store Manager', 'performance', 'export')).toBe(false);
    for (const key of NAV_KEYS) expect(canDo('Brand Manager', key, 'export'), key).toBe(false);
    expect(canDo('Campaign Manager', 'campaigns', 'export')).toBe(true);
  });

  it('lets a Platform Admin override stand for an added role too', () => {
    const override = { id: 'MXO-1', role: 'Store Manager' as const, navKey: 'performance', allowed: true };
    expect(canDo('Store Manager', 'performance', 'export', [override])).toBe(true);
  });
});

describe('demo identities', () => {
  it('has the 11 office roles, the 7 on-ground roles of FR-X4.02 and the 36 the structure adds', () => {
    expect(APP_ROLES).toHaveLength(54);
    expect(ON_GROUND_ROLES).toHaveLength(7);
    expect(NEW_ORG_ROLES).toHaveLength(36);
  });

  it('DEMO_USERS has a non-empty name and initials for every role', () => {
    for (const role of APP_ROLES) {
      const user = DEMO_USERS[role];
      expect(user, `DEMO_USERS[${role}]`).toBeDefined();
      expect(user.name.trim().length, `${role} name`).toBeGreaterThan(0);
      expect(user.initials.trim().length, `${role} initials`).toBeGreaterThan(0);
      expect(user.title).toBe(role);
    }
  });

  /**
   * Every role must be represented, but a pack may seat more than one person
   * in a role — the life-sciences pack seats three Legal/Compliance Reviewers
   * because its MLR chain needs Medical, Legal and Regulatory to be genuinely
   * independent, and `AppRole` has no member for the first and third.
   *
   * KNOWN LIMITATION this pins rather than hides: `DEMO_USERS` resolves a role
   * to ONE identity, so when a pack seats several people in a role, approvals
   * routed to the others do not appear in the signed-in person's queue. Real
   * approval routing needs pools and delegation rather than role→first-match.
   */
  it('every AppRole maps to at least one seed stakeholder', () => {
    for (const role of APP_ROLES) {
      const matches = seedStakeholders.filter((s) => s.role === role);
      expect(
        matches.length,
        `no stakeholder holds the role ${role} in the active pack`,
      ).toBeGreaterThanOrEqual(1);
    }
  });

  it('resolves a role to one identity deterministically', () => {
    // Same input, same identity — otherwise the signed-in name could differ
    // between renders on a pack that seats several people in one role.
    for (const role of APP_ROLES) {
      const first = seedStakeholders.find((s) => s.role === role);
      const again = seedStakeholders.find((s) => s.role === role);
      expect(first?.id).toBe(again?.id);
      expect(DEMO_USERS[role].name).toBe(first?.name);
    }
  });

  it('demo identities agree with the seed stakeholder join', () => {
    for (const role of APP_ROLES) {
      const stakeholder = seedStakeholders.find((s) => s.role === role)!;
      expect(DEMO_USERS[role].name).toBe(stakeholder.name);
    }
  });
});
