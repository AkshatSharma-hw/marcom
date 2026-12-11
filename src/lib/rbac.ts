// ════════════════════════════════════════════════════════════════
// Role-Based Access Control (RBAC) for the MarComm demo.
// Seeded-identity login-picker model: the user "signs in" as one of
// the demo identities below, and the role only changes via that
// login picker (no topbar role toggle).
// Adapted from ui/controls/src/lib/rbac.ts.
// ════════════════════════════════════════════════════════════════

import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useMemo,
  type ReactNode,
} from "react";
// Identities follow the ACTIVE demo pack. Importing the default pack's
// stakeholders directly showed Aureon people's names over another pack's
// data — the signed-in name and every record owner disagreed on screen.
// `identityOf` also resolves the on-ground people the access overlay adds.
import { everyone, identityOf, personTitleOf, titleOf } from "@/data/enterprise/accessUsers";
import { clearSession, identityChecksEnforced, readSession, writeSession } from "@/lib/signInSession";
import {
  EXPORT_DENIED_ROLES,
  MODULE_RIGHTS,
  type MatrixAction,
  type MatrixOverride,
} from "@/lib/roleMatrix";

import { NEW_ORG_ROLES, isNewOrgRole, orgCodesOn, orgRoleHas, orgRoleOf, type RightCode } from "@/lib/orgRoles";
import { activeDemoPackId, type DemoPackId } from "@/lib/demoPack";
import { PLATFORM_CONFIG_ON_PAGES, configOnlyWrites, isConfigOnly } from "@/lib/configOnly";
import { viewOnlyLine } from "@/lib/viewAs";
import { HOME_OF } from "@/lib/homes";

export { EXPORT_DENIED_REASONS, EXPORT_DENIED_ROLES, MATRIX_ACTIONS, type MatrixAction, type MatrixOverride } from "@/lib/roleMatrix";

// ── Roles ──
export const APP_ROLES = [
  "CMO",
  "Campaign Manager",
  "Corporate Comms Manager",
  "Content Manager",
  "Brand Manager",
  "PR Manager",
  "Internal Comms Manager",
  "Legal/Compliance Reviewer",
  "Executive",
  "Agency User",
  "Platform Admin",
  // FR-X4.02. On-ground roles. Their people come from the access overlay.
  "Sales Executive",
  "Account Executive",
  "Regional Marketing Lead",
  "Trade Marketer",
  "Field and Store Team",
  "Finance Analyst",
  "Customer Success Manager",
  // The Marketing Department Organizational Structure. See orgRoles.ts.
  ...NEW_ORG_ROLES,
] as const;

export type AppRole = (typeof APP_ROLES)[number];

/** FR-X4.02. The roles the seed packs hold no person for. */
export const ON_GROUND_ROLES: readonly AppRole[] = [
  "Sales Executive",
  "Account Executive",
  "Regional Marketing Lead",
  "Trade Marketer",
  "Field and Store Team",
  "Finance Analyst",
  "Customer Success Manager",
];

// ── Demo identities (one seeded user per role) ──
export interface DemoUser {
  name: string;
  initials: string;
  title: string;
}

function demoUserOf(role: AppRole, userId?: string | null): DemoUser {
  const s = identityOf(role, userId);
  const name = s?.name ?? role;
  const initials =
    s?.avatar ??
    name
      .split(" ")
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();
  /* LOGIN-001: a person's own title where it differs from the base role ("Head of Brand"). */
  const own = s && s.role === role ? personTitleOf(s) : role;
  return { name, initials, title: own === titleOf(role) ? role : own };
}

// Demo identities derive from the seed stakeholder graph — the identity chip,
// the approvals inbox, and every other role→stakeholder join must agree.
export const DEMO_USERS: Record<AppRole, DemoUser> = Object.fromEntries(
  APP_ROLES.map((role) => [role, demoUserOf(role)]),
) as Record<AppRole, DemoUser>;

// ── Navigation visibility ──
/**
 * Nav keys in sidebar order, grouped by business function.
 *
 * Order is load-bearing beyond the sidebar: `visibleNavKeys` returns keys in
 * this order and AdminPage renders its role×nav visibility matrix from it, so a
 * divergence here makes the admin matrix disagree with the menu it documents.
 * Keep this list and `navGroups` in src/components/layout/AppSidebar.tsx in step.
 *
 * `lifecycle` and `agents` carry no restriction entry below — they explain the
 * operating model rather than expose scoped records, so every role sees them.
 */
export const NAV_KEYS = [
  "lifecycle",
  // Strategy & Planning
  "strategy",
  "planning",
  // Voice of Customer
  "audiences",
  "customers",
  "research",
  "accounts",
  "market",
  "listening",
  "stp",
  "personas",
  // Campaigns
  "ideas",
  "campaigns",
  "execution",
  "budget",
  "finance",
  "calendar",
  "events",
  // Content & Creative
  "creative",
  "content",
  "dxp",
  "assets",
  "dam",
  "localization",
  "approvals",
  // Customer Engagement
  "communications",
  "channels",
  "journeys",
  "orchestration",
  "connectors",
  "adtech",
  "social",
  "personalization",
  "commerce",
  "automation",
  "internal",
  "pr",
  "agencies",
  // Brand & Compliance
  "rulebook",
  "architecture",
  "guardrails",
  "approvalgov",
  "governance",
  "privacy",
  // Performance & Insights
  "performance",
  "attribution",
  "scorecard",
  "experiments",
  "programs",
  "learning",
  "reports",
  "graph",
  // Platform
  "agents",
  "admin",
  "dashboard",
  "integrations",
  "aicontext",
  "access",
  "people",
  "companydata",
] as const;

export type NavKey = (typeof NAV_KEYS)[number];

/** Nav keys restricted to specific roles; anything not listed is visible to all. */
const BASE_NAV_RESTRICTIONS: Partial<Record<NavKey, readonly AppRole[]>> = {
  aicontext: ["CMO", "Legal/Compliance Reviewer", "Platform Admin"],
  approvalgov: ["CMO", "Campaign Manager", "Corporate Comms Manager", "Brand Manager", "Legal/Compliance Reviewer", "Executive", "Platform Admin"],
  /* X4: the platform admin owns it; HR (Executive here) and security approve role
     changes; business leads open it to request access for their people. */
  access: [
    "CMO",
    "Legal/Compliance Reviewer",
    "Platform Admin",
    "Executive",
    "Campaign Manager",
    "Corporate Comms Manager",
    "Brand Manager",
  ],
  people: ["CMO", "Campaign Manager", "Corporate Comms Manager", "Brand Manager", "Executive", "Platform Admin"],
  finance: ["CMO", "Campaign Manager", "Executive", "Platform Admin"],
  adtech: ["CMO", "Campaign Manager", "Executive", "Agency User", "Platform Admin"],
  social: ["CMO", "Campaign Manager", "Corporate Comms Manager", "Content Manager", "Brand Manager", "PR Manager", "Legal/Compliance Reviewer", "Agency User", "Platform Admin"],
  commerce: ["CMO", "Campaign Manager", "Executive", "Platform Admin"],
  attribution: ["CMO", "Campaign Manager", "Brand Manager", "Executive", "Platform Admin"],
  personalization: ["CMO", "Campaign Manager", "Content Manager", "Brand Manager", "Platform Admin"],
  channels: ["CMO", "Campaign Manager", "PR Manager", "Internal Comms Manager", "Executive", "Platform Admin"],
  orchestration: ["CMO", "Campaign Manager", "PR Manager", "Internal Comms Manager", "Legal/Compliance Reviewer", "Platform Admin"],
  connectors: ["CMO", "Campaign Manager", "PR Manager", "Executive", "Agency User", "Platform Admin"],
  creative: ["CMO", "Campaign Manager", "Content Manager", "Brand Manager", "Legal/Compliance Reviewer", "Agency User", "Platform Admin"],
  dxp: ["CMO", "Campaign Manager", "Content Manager", "Brand Manager", "Platform Admin"],
  // Corporate comms and PR own live campaigns, so must reach a retirement request.
  dam: ["CMO", "Campaign Manager", "Corporate Comms Manager", "Content Manager", "Brand Manager", "PR Manager", "Legal/Compliance Reviewer", "Agency User", "Platform Admin"],
  localization: ["CMO", "Campaign Manager", "Content Manager", "Brand Manager", "Legal/Compliance Reviewer", "Agency User", "Platform Admin"],
  // M3.2: the strategy lead and brand strategist edit; the CMO approves targets.
  stp: ["CMO", "Campaign Manager", "Content Manager", "Brand Manager", "Executive", "Platform Admin"],
  // M3.3: analysts and persona owners; the CRM admin publishes lead scoring.
  personas: ["CMO", "Campaign Manager", "Content Manager", "Brand Manager", "Internal Comms Manager", "Platform Admin"],
  // M4.1: the VP Brand edits, the CMO and CEO approve, legal reviews naming.
  architecture: [
    "CMO",
    "Corporate Comms Manager",
    "Brand Manager",
    "Legal/Compliance Reviewer",
    "Executive",
    "Platform Admin",
  ],
  // M4.2: brand governance edits, legal approves claims, creative leads view.
  guardrails: [
    "CMO",
    "Campaign Manager",
    "Corporate Comms Manager",
    "Content Manager",
    "Brand Manager",
    "Legal/Compliance Reviewer",
    "Platform Admin",
  ],
  // M2.2: profile data stays with data, operations and governance roles.
  customers: [
    "CMO",
    "Campaign Manager",
    "Brand Manager",
    "Internal Comms Manager",
    "Legal/Compliance Reviewer",
    "Platform Admin",
  ],
  // M7.2: lifecycle marketers and the people setting routing and SLAs.
  automation: ["CMO", "Campaign Manager", "Internal Comms Manager", "Executive", "Platform Admin"],
  // X1: legal stands in for the DPO; operations configure.
  privacy: ["CMO", "Campaign Manager", "Legal/Compliance Reviewer", "Platform Admin"],
  // X7: engineering, system owners and security review.
  integrations: ["CMO", "Campaign Manager", "Legal/Compliance Reviewer", "Platform Admin"],
  // M8.2: channel owners run tests; agencies and reviewers do not design them.
  experiments: [
    "CMO",
    "Campaign Manager",
    "Content Manager",
    "Brand Manager",
    "Executive",
    "Platform Admin",
  ],
  // M9.2: the CMO chairs, the CFO (Executive here) approves, owners present.
  programs: ["CMO", "Campaign Manager", "Brand Manager", "Executive", "Platform Admin"],
  // M1.1: the CMO edits; business leads and brand owners view and commit.
  strategy: [
    "CMO",
    "Campaign Manager",
    "Corporate Comms Manager",
    "Brand Manager",
    "Executive",
    "Platform Admin",
  ],
  // M1.2: anyone who raises work can reach intake; agencies work to briefs.
  planning: [
    "CMO",
    "Campaign Manager",
    "Corporate Comms Manager",
    "Content Manager",
    "Brand Manager",
    "PR Manager",
    "Internal Comms Manager",
    "Executive",
    "Platform Admin",
  ],
  // M2.1: insight is for the whole marketing team, not for external partners.
  research: [
    "CMO",
    "Campaign Manager",
    "Corporate Comms Manager",
    "Content Manager",
    "Brand Manager",
    "PR Manager",
    "Internal Comms Manager",
    "Legal/Compliance Reviewer",
    "Executive",
    "Platform Admin",
  ],
  // M2.3: account and pipeline data stays with the people running plays.
  accounts: ["CMO", "Campaign Manager", "Brand Manager", "Executive", "Platform Admin"],
  // M3.4: analysts and the corporate comms team that receives crisis alerts.
  listening: [
    "CMO",
    "Campaign Manager",
    "Corporate Comms Manager",
    "Brand Manager",
    "PR Manager",
    "Platform Admin",
  ],
  internal: ["Internal Comms Manager", "Corporate Comms Manager", "CMO", "Executive", "Platform Admin"],
  journeys: ["Campaign Manager", "Internal Comms Manager", "PR Manager", "Platform Admin"],
  // Legal/Compliance owns the suppression list, so must be able to open the page.
  audiences: [
    "CMO",
    "Campaign Manager",
    "Internal Comms Manager",
    "Legal/Compliance Reviewer",
    "Platform Admin",
  ],
  budget: ["CMO", "Campaign Manager", "Executive", "Platform Admin"],
  // Agency users get no market or competitor intelligence — the same exclusion
  // the Ideation hub already applied to the market panel when it lived there.
  market: [
    "CMO",
    "Campaign Manager",
    "Corporate Comms Manager",
    "Content Manager",
    "Brand Manager",
    "PR Manager",
    "Internal Comms Manager",
    "Legal/Compliance Reviewer",
    "Executive",
    "Platform Admin",
  ],
  pr: ["PR Manager", "Corporate Comms Manager", "CMO", "Platform Admin"],
  agencies: ["CMO", "Campaign Manager", "Executive", "Platform Admin"],
  rulebook: [
    "Brand Manager",
    "Legal/Compliance Reviewer",
    "Corporate Comms Manager",
    "CMO",
    "Content Manager",
    "Platform Admin",
  ],
  /* GOV-001: the PR Manager declares for their market, so opens the crisis center.
     GOV-004: the Campaign Manager and the Brand Manager read it, to raise a waiver on their
     own campaigns from Exceptions; they do not declare (crisis.ts canOfferDeclare). */
  governance: ["Legal/Compliance Reviewer", "Corporate Comms Manager", "CMO", "PR Manager", "Campaign Manager", "Brand Manager", "Platform Admin"],
  admin: ["Platform Admin"],
  /* The company's own department data, for the leadership. The VPs reach it through
     their rows in orgRoles.ts. */
  companydata: ["CMO", "Executive", "Platform Admin"],
  reports: ["CMO", "Executive", "Corporate Comms Manager", "Platform Admin"],
  // Agency users have no performance/KPI visibility and no graph-wide access
  // (blueprint: hard-scoped to assigned Campaign/Brief/Asset records only).
  performance: [
    "CMO",
    "Campaign Manager",
    "Corporate Comms Manager",
    "Content Manager",
    "Brand Manager",
    "PR Manager",
    "Internal Comms Manager",
    "Legal/Compliance Reviewer",
    "Executive",
    "Platform Admin",
  ],
  graph: [
    "CMO",
    "Campaign Manager",
    "Corporate Comms Manager",
    "Content Manager",
    "Brand Manager",
    "PR Manager",
    "Internal Comms Manager",
    "Legal/Compliance Reviewer",
    "Executive",
    "Platform Admin",
  ],
};

/**
 * FR-X4.02. What each on-ground role opens beyond the modules open to everyone,
 * read role by role. Sales and customer success work their accounts; a regional
 * lead plans and runs a market; a trade marketer works retail and commerce; the
 * field sees what is running and how it did; a finance analyst reads spend.
 */
const ON_GROUND_NAV: Readonly<Partial<Record<AppRole, readonly NavKey[]>>> = {
  "Sales Executive": ["accounts", "automation", "market", "performance"],
  "Account Executive": ["accounts", "automation", "market", "performance"],
  "Regional Marketing Lead": [
    "strategy",
    "planning",
    "research",
    "audiences",
    "market",
    "listening",
    "channels",
    "social",
    "localization",
    "performance",
    "graph",
    "access",
  ],
  "Trade Marketer": ["planning", "research", "market", "channels", "commerce", "performance"],
  "Field and Store Team": ["commerce", "performance"],
  /* PLAN-001: finance decides plan budget lines, so it opens Planning & resources. */
  "Finance Analyst": ["finance", "budget", "planning", "attribution", "programs", "market", "performance"],
  "Customer Success Manager": ["accounts", "customers", "automation", "listening", "research", "market", "performance"],
};

/** Nav keys restricted to specific roles; anything not listed is visible to all. */
const NAV_RESTRICTIONS: Partial<Record<NavKey, readonly AppRole[]>> = (() => {
  const merged: Partial<Record<NavKey, readonly AppRole[]>> = { ...BASE_NAV_RESTRICTIONS };
  for (const role of ON_GROUND_ROLES) {
    for (const key of ON_GROUND_NAV[role] ?? []) {
      merged[key] = [...(merged[key] ?? []), role];
    }
  }
  return merged;
})();

/**
 * ACC-001. Pages a company keeps from roles that would otherwise open them. Meridian's
 * accounts are trade accounts, worked by the trade and key-account roles; its Brand
 * Managers and Chief Executive do not work them (Assumption, per the fix list).
 */
const PACK_NAV_HIDDEN: Readonly<Partial<Record<DemoPackId, Partial<Record<NavKey, readonly AppRole[]>>>>> = {
  cpg: { accounts: ["Brand Manager", "Executive"] },
};

/**
 * SHELL-002. Roles whose nav is an allow-list in a company: a key not on the list is
 * hidden, even one every other role sees. Meridian's Marketing Finance Analyst reads the
 * money pages and the campaigns and approvals they touch (Planning & resources stays, as
 * PLAN-001 has finance decide plan budget lines); its Content Lead works content, assets
 * and their channels (**Assumption**, per the fix list's lists for these two roles; other
 * roles keep their lists until reviewed).
 */
const PACK_NAV_ONLY: Readonly<Partial<Record<DemoPackId, Partial<Record<AppRole, readonly NavKey[]>>>>> = {
  cpg: {
    "Finance Analyst": ["dashboard", "budget", "finance", "programs", "attribution", "scorecard", "performance", "campaigns", "approvals", "planning"],
    "Content Manager": [
      "dashboard", "content", "dxp", "assets", "dam", "localization", "approvals", "social", "personalization", "creative", "rulebook",
      "calendar", "communications",
    ],
  },
};

/** Whether a nav entry is visible for a role. Unrestricted keys are visible to everyone. */
export function canSeeNav(role: AppRole, navKey: NavKey, pack: DemoPackId = activeDemoPackId()): boolean {
  if (PACK_NAV_HIDDEN[pack]?.[navKey]?.includes(role)) return false;
  const only = PACK_NAV_ONLY[pack]?.[role];
  if (only) return only.includes(navKey);
  /* The organizational structure is default deny: only its table opens a module. */
  if (isNewOrgRole(role)) return orgCodesOn(role, navKey).length > 0;
  const allowed = NAV_RESTRICTIONS[navKey];
  /* The CMO and Brand Manager keep what they held, and gain what the table adds. */
  return (allowed ? allowed.includes(role) : true) || orgCodesOn(role, navKey).length > 0;
}

const ACTION_CODES: Readonly<Record<MatrixAction, RightCode>> = {
  view: "V",
  create: "C",
  edit: "E",
  submit: "S",
  approve: "A",
  export: "X",
  publish: "P",
  configure: "M",
};

/**
 * Who exports before any Platform Admin override. A structure role exports only where
 * its table says X. Everyone else exports what they can view, unless denied by name.
 */
export function exportsByDefault(role: AppRole, navKey: NavKey): boolean {
  return isNewOrgRole(role) ? orgRoleHas(role, navKey, "X") : !EXPORT_DENIED_ROLES.includes(role);
}

/**
 * FR-X4.01. The one question every surface asks of the role matrix.
 *
 * View is `canSeeNav`, so the matrix can never disagree with the menu. Create, edit
 * and approve mirror the rules the module itself enforces (see roleMatrix.ts). Export
 * is the only cell a Platform Admin can change at runtime, because it is the only one
 * enforced in a single place: the shared export button.
 *
 * A role the structure adds answers every code from its table. The CMO and Brand Manager
 * answer create, edit and approve as every other existing role does, from the modules,
 * and submit, publish and configure from the table. Any other role has no such cell.
 */
export function canDo(
  role: AppRole,
  navKey: NavKey,
  action: MatrixAction,
  overrides: readonly MatrixOverride[] = [],
): boolean {
  if (!canSeeNav(role, navKey)) return false;
  if (action === "view") return true;
  if (action === "export") {
    const override = overrides.find((o) => o.role === role && o.navKey === navKey);
    return override ? override.allowed : exportsByDefault(role, navKey);
  }
  if (isNewOrgRole(role)) return orgRoleHas(role, navKey, ACTION_CODES[action]);
  /* XC-020: the Platform Admin configures the platform and reads everything else, so no
     module list can hand it a business right. Its M is the configuration it keeps. */
  if (isConfigOnly(role)) {
    if (action === "configure") return configOnlyWrites(navKey) || PLATFORM_CONFIG_ON_PAGES.includes(navKey);
    if (!configOnlyWrites(navKey)) return false;
  }
  if (action === "create" || action === "edit" || action === "approve") {
    return (MODULE_RIGHTS[navKey]?.[action] ?? []).includes(role);
  }
  return orgRoleHas(role, navKey, ACTION_CODES[action]);
}

/** ACCESS-009. The role matrix's tiles: how many of the modules a role opens it may act on. */
export interface RoleMatrixCounts {
  opened: number;
  denied: number;
  createOrEdit: number;
  approve: number;
  export: number;
  /** A head of function (a VP) with nothing to create or edit: it approves, its team does the work. */
  approvesOnly: boolean;
}

/**
 * ACCESS-009. The tiles count modules through `canDo`, the same answer the pages' buttons
 * get (the export button asks it directly; access.test.ts holds every create, edit and
 * approve cell equal to the module's own rule), so a count is the buttons the role gets.
 */
export function roleMatrixCounts(role: AppRole, overrides: readonly MatrixOverride[] = []): RoleMatrixCounts {
  const opened = NAV_KEYS.filter((key) => canSeeNav(role, key));
  const holding = (...actions: MatrixAction[]) =>
    opened.filter((key) => actions.some((action) => canDo(role, key, action, overrides))).length;
  const createOrEdit = holding("create", "edit");
  const approve = holding("approve");
  const row = orgRoleOf(role);
  return {
    opened: opened.length,
    denied: NAV_KEYS.length - opened.length,
    createOrEdit,
    approve,
    export: holding("export"),
    approvesOnly: row?.fn === "Executive leadership" && row.reportsTo !== null && createOrEdit === 0 && approve > 0,
  };
}

/** All nav keys visible to a role, in canonical order. */
export function visibleNavKeys(role: AppRole): NavKey[] {
  return NAV_KEYS.filter((key) => canSeeNav(role, key));
}

/**
 * Router path → nav key, for gating links that are *computed* rather than
 * rendered from the sidebar.
 *
 * The sidebar and `RequireRole` both read `canSeeNav`, so no role is ever shown
 * a nav item it cannot open. Cross-links inside a page had no such gate: a
 * relationship chip, a graph row or a notification builds a path directly, and
 * a path is not a nav key. Every entry below must name a real route in
 * `App.tsx`; a path with no entry is a route every role can reach.
 */
export const NAV_KEY_BY_ROUTE: Readonly<Record<string, NavKey>> = {
  "/dashboard": "dashboard",
  "/lifecycle": "lifecycle",
  "/strategy": "strategy",
  "/planning": "planning",
  "/research": "research",
  "/accounts": "accounts",
  "/listening": "listening",
  "/agents": "agents",
  "/ideas": "ideas",
  "/campaigns": "campaigns",
  "/execution": "execution",
  "/adtech": "adtech",
  "/social": "social",
  "/commerce": "commerce",
  "/attribution": "attribution",
  "/personalization": "personalization",
  "/communications": "communications",
  "/internal": "internal",
  "/calendar": "calendar",
  "/events": "events",
  "/content": "content",
  "/assets": "assets",
  "/approvals": "approvals",
  "/performance": "performance",
  "/scorecard": "scorecard",
  "/experiments": "experiments",
  "/programs": "programs",
  "/learning": "learning",
  "/reports": "reports",
  "/budget": "budget",
  "/finance": "finance",
  "/approval-governance": "approvalgov",
  "/ai-context": "aicontext",
  "/access": "access",
  "/people": "people",
  "/journeys": "journeys",
  "/channels": "channels",
  "/orchestration": "orchestration",
  "/connectors": "connectors",
  "/creative": "creative",
  "/dxp": "dxp",
  "/dam": "dam",
  "/localization": "localization",
  "/audiences": "audiences",
  "/customers": "customers",
  "/automation": "automation",
  "/privacy": "privacy",
  "/integrations": "integrations",
  "/market": "market",
  "/stp": "stp",
  "/personas": "personas",
  "/architecture": "architecture",
  "/guardrails": "guardrails",
  "/pr": "pr",
  "/agencies": "agencies",
  "/rulebook": "rulebook",
  "/governance": "governance",
  "/admin": "admin",
  "/graph": "graph",
  "/company-data": "companydata",
};

/**
 * Whether a role can actually open a computed href.
 *
 * Matches on the first path segment, so detail routes (`/campaigns/CMP-001`)
 * and query strings (`/assets?id=AST-006`) gate on the section they belong to.
 */
export function canReachPath(role: AppRole, to: string): boolean {
  const path = to.split(/[?#]/)[0];
  const segment = `/${path.split("/").filter(Boolean)[0] ?? ""}`;
  const navKey = NAV_KEY_BY_ROUTE[segment];
  return navKey ? canSeeNav(role, navKey) : true;
}

/** The nav key a router path belongs to, or undefined for a path no key gates. */
export function navKeyOfPath(to: string): NavKey | undefined {
  const path = to.split(/[?#]/)[0];
  return NAV_KEY_BY_ROUTE[`/${path.split("/").filter(Boolean)[0] ?? ""}`];
}

/** The route a nav key opens. Every key has one, and rbac.test.ts holds that to be true. */
export function routeOfNav(navKey: NavKey): string {
  return Object.entries(NAV_KEY_BY_ROUTE).find(([, key]) => key === navKey)?.[0] ?? "/lifecycle";
}

/**
 * Where a sign-in lands. XC-008: a role with a home (src/lib/homes.ts) lands on that home's
 * route when its rights open it. Otherwise the command center, which gathers every module's
 * figures, so a role the structure adds does not open it: that role starts on the first
 * module its table names.
 */
export function homeRouteOf(role: AppRole): string {
  const own = HOME_OF[role]?.route;
  if (own && canReachPath(role, own)) return own;
  if (canSeeNav(role, "dashboard")) return "/dashboard";
  const named = Object.keys(orgRoleOf(role)?.rights ?? {}) as NavKey[];
  const home = [...named, ...visibleNavKeys(role)].find((key) => canSeeNav(role, key));
  return home ? routeOfNav(home) : "/lifecycle";
}

// ── Role Context (simulated — no auth backend) ──

const STORAGE_KEY = "marcomm-role";
/** Set only when one role has several demo people, such as the one-brand Brand Manager. */
const USER_STORAGE_KEY = "marcomm-user";
/** LOGIN-003 / ACCESS-001. The Platform Admin's read-only "View as" session, if one is open. */
export const VIEW_AS_STORAGE_KEY = "marcomm-view-as";
/**
 * LOGIN-003. What the context reports before anyone has signed in. It is never acted on:
 * `RequireIdentity` sends a visitor with no chosen identity to /login before any page
 * renders. It is the narrowest role, not the CMO, so a mistake fails closed.
 */
const SIGNED_OUT_ROLE: AppRole = "Agency User";

/** ACCESS-001. Who is viewing as whom, and why. Saved so a reload keeps the bar and the lock. */
export interface ViewAsSession {
  /** The Platform Admin who opened the view, restored on Exit. */
  adminRole: AppRole;
  adminUserId?: string;
  adminName: string;
  /** The person being viewed. */
  name: string;
  reason: string;
  /** R16. The role and person being viewed, so a reload reads them from here, not from a role key anyone can edit. */
  targetRole?: AppRole;
  targetUserId?: string;
}

interface RoleContextValue {
  role: AppRole;
  /** Only the login picker should call this — there is no topbar role toggle. */
  setRole: (role: AppRole, userId?: string) => void;
  currentUser: DemoUser;
  /** The signed-in person. Every grant, review and request is keyed on this. */
  userId: string;
  /**
   * FR-X4.06. Counts sign-ins this session. A role switched in is a login, and a page
   * load starts at 1, so a reload is a login too. Pending access changes apply on it.
   */
  loginSeq: number;
  /** LOGIN-003. False until a person is chosen on /login. No page renders while false. */
  signedIn: boolean;
  /** ACCESS-001. Set while the Platform Admin views as someone else. Every write is refused. */
  viewingAs: ViewAsSession | null;
  /** ACCESS-001. Opens a read-only view as another person. Only the Platform Admin may. */
  startViewAs: (target: { role: AppRole; userId?: string }, reason: string) => boolean;
  /** ACCESS-001. Closes the view and returns to the Platform Admin. */
  exitViewAs: () => void;
  /** R17. Ends the sign-in on this device. The caller sends the person to /login. */
  signOut: () => void;
}

const RoleContext = createContext<RoleContextValue | undefined>(undefined);

function isAppRole(value: unknown): value is AppRole {
  return typeof value === "string" && (APP_ROLES as readonly string[]).includes(value);
}

/**
 * LOGIN-003. Whether a person has been chosen in this browser. Unreadable storage counts
 * as no identity, so the visitor is sent to the picker rather than let in as anyone.
 */
export function hasSavedIdentity(storage: Pick<Storage, "getItem"> | undefined = safeStorage()): boolean {
  try {
    if (!isAppRole(storage?.getItem(STORAGE_KEY))) return false;
    /* R16: where sign-in is enforced, a role key alone is not a sign-in. */
    return !identityChecksEnforced() || resolveStoredIdentity(storage).role !== null;
  } catch {
    return false;
  }
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function parseViewAs(value: string | null): ViewAsSession | null {
  if (!value) return null;
  try {
    const v = JSON.parse(value) as Partial<ViewAsSession>;
    if (v.adminRole !== "Platform Admin" || typeof v.reason !== "string" || typeof v.name !== "string") return null;
    return {
      adminRole: v.adminRole,
      adminUserId: typeof v.adminUserId === "string" ? v.adminUserId : undefined,
      adminName: typeof v.adminName === "string" ? v.adminName : "Platform Admin",
      name: v.name,
      reason: v.reason,
      targetRole: isAppRole(v.targetRole) ? v.targetRole : undefined,
      targetUserId: typeof v.targetUserId === "string" ? v.targetUserId : undefined,
    };
  } catch {
    return null;
  }
}

/** Who this browser is signed in as, read from storage. */
export interface StoredIdentity {
  role: AppRole | null;
  userId: string | null;
  viewAs: ViewAsSession | null;
  /** True when storage disagreed with the sign-in and has to be rewritten (or cleared). */
  repaired: boolean;
}

const SIGNED_OUT_IDENTITY: StoredIdentity = { role: null, userId: null, viewAs: null, repaired: false };

/**
 * Testing report R16. The identity a reload starts from.
 *
 * Where sign-in is enforced (the production build, see `identityChecksEnforced`), the
 * sealed sign-in record the picker wrote names the person, and the role is that
 * person's own: a `marcomm-role` or `marcomm-user` edited afterwards is repaired, not
 * obeyed. A "View as" is honoured only when the signed-in person is the Platform Admin
 * who opened it. A broken seal, a record naming nobody, or a role key with no sign-in
 * behind it all sign the browser out.
 *
 * Elsewhere (development and the test runner) the stored role is read as it is, which
 * is how the suites name their identity.
 */
export function resolveStoredIdentity(
  storage: Pick<Storage, "getItem"> | undefined = safeStorage(),
  pack: DemoPackId = activeDemoPackId(),
  enforced: boolean = identityChecksEnforced(),
): StoredIdentity {
  const read = (key: string): string | null => {
    try {
      return storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  };
  const rawRole = read(STORAGE_KEY);
  const storedRole = isAppRole(rawRole) ? rawRole : null;
  const storedUser = read(USER_STORAGE_KEY);
  const viewAs = parseViewAs(read(VIEW_AS_STORAGE_KEY));
  if (!enforced) return { role: storedRole, userId: storedUser, viewAs, repaired: false };

  const session = readSession(storage, pack);
  const anythingStored = rawRole !== null || storedUser !== null || viewAs !== null;
  if (session.state !== "valid") {
    return { ...SIGNED_OUT_IDENTITY, repaired: anythingStored || session.state === "invalid" };
  }
  const person = everyone(pack).find((p) => p.id === session.userId);
  if (!person || person.role !== session.role || !isAppRole(person.role)) return { ...SIGNED_OUT_IDENTITY, repaired: true };

  if (viewAs) {
    const target = viewAs.targetRole;
    const ownView =
      person.role === "Platform Admin" && (viewAs.adminUserId === undefined || viewAs.adminUserId === person.id);
    if (ownView && target) {
      const userId = viewAs.targetUserId ?? null;
      return {
        role: target,
        userId,
        viewAs: { ...viewAs, adminRole: "Platform Admin", adminUserId: person.id, adminName: person.name },
        repaired: storedRole !== target || storedUser !== userId,
      };
    }
    /* A view the signed-in person could not have opened is dropped. */
    return { role: person.role, userId: person.id, viewAs: null, repaired: true };
  }
  return {
    role: person.role,
    userId: person.id,
    viewAs: null,
    repaired: storedRole !== person.role || storedUser !== person.id,
  };
}

/** Rewrites storage to match a repaired identity, or clears it for a signed-out one. */
function writeBack(identity: StoredIdentity) {
  if (!identity.repaired) return;
  try {
    if (identity.role === null) {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(USER_STORAGE_KEY);
      localStorage.removeItem(VIEW_AS_STORAGE_KEY);
      clearSession(localStorage);
      return;
    }
    saveIdentity(identity.role, identity.userId);
    if (!identity.viewAs) localStorage.removeItem(VIEW_AS_STORAGE_KEY);
  } catch {
    /* storage unavailable */
  }
}

function loadInitialIdentity(): StoredIdentity {
  const identity = resolveStoredIdentity();
  writeBack(identity);
  return identity;
}

/** R16. The sealed record of who signed in, read back on every reload. */
function saveSignIn(role: AppRole, userId: string | null | undefined) {
  const person = identityOf(role, userId);
  if (person) writeSession(safeStorage(), { userId: person.id, role });
}

function saveIdentity(role: AppRole, userId: string | null | undefined) {
  try {
    localStorage.setItem(STORAGE_KEY, role);
    if (userId) localStorage.setItem(USER_STORAGE_KEY, userId);
    else localStorage.removeItem(USER_STORAGE_KEY);
  } catch {
    /* storage unavailable — keep in memory */
  }
}

export function RoleProvider({ children }: { children: ReactNode }) {
  const [initial] = useState(loadInitialIdentity);
  const [savedRole, setSavedRole] = useState<AppRole | null>(initial.role);
  const [storedUser, setStoredUser] = useState<string | null>(initial.userId);
  const [viewingAs, setViewingAs] = useState<ViewAsSession | null>(initial.viewAs);
  const [loginSeq, setLoginSeq] = useState(1);
  const role = savedRole ?? SIGNED_OUT_ROLE;

  const setRole = useCallback((next: AppRole, userId?: string) => {
    setSavedRole(next);
    setStoredUser(userId ?? null);
    setLoginSeq((seq) => seq + 1);
    /* A sign-in through the picker ends any "View as" session. */
    setViewingAs(null);
    try {
      localStorage.removeItem(VIEW_AS_STORAGE_KEY);
    } catch {
      /* storage unavailable */
    }
    saveIdentity(next, userId);
    saveSignIn(next, userId);
  }, []);

  /* R17. Sign out: the identity, any "View as" and the sealed sign-in all go, so the
     next page is the sign-in page. */
  const signOut = useCallback(() => {
    setSavedRole(null);
    setStoredUser(null);
    setViewingAs(null);
    setLoginSeq((seq) => seq + 1);
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(USER_STORAGE_KEY);
      localStorage.removeItem(VIEW_AS_STORAGE_KEY);
    } catch {
      /* storage unavailable */
    }
    clearSession(safeStorage());
  }, []);

  const startViewAs = useCallback(
    (target: { role: AppRole; userId?: string }, reason: string): boolean => {
      /* The gate lives here, not only on the button: no other role, and no nested view. */
      if (savedRole !== "Platform Admin" || viewingAs || !reason.trim()) return false;
      const session: ViewAsSession = {
        adminRole: savedRole,
        adminUserId: storedUser ?? undefined,
        adminName: demoUserOf(savedRole, storedUser).name,
        name: demoUserOf(target.role, target.userId ?? null).name,
        reason: reason.trim(),
        targetRole: target.role,
        targetUserId: target.userId,
      };
      setSavedRole(target.role);
      setStoredUser(target.userId ?? null);
      setViewingAs(session);
      setLoginSeq((seq) => seq + 1);
      saveIdentity(target.role, target.userId);
      try {
        localStorage.setItem(VIEW_AS_STORAGE_KEY, JSON.stringify(session));
      } catch {
        /* storage unavailable — the view lasts until reload */
      }
      return true;
    },
    [savedRole, storedUser, viewingAs]
  );

  const exitViewAs = useCallback(() => {
    if (!viewingAs) return;
    setRole(viewingAs.adminRole, viewingAs.adminUserId);
  }, [viewingAs, setRole]);

  const value = useMemo<RoleContextValue>(
    () => ({
      role,
      setRole,
      currentUser: demoUserOf(role, storedUser),
      userId: identityOf(role, storedUser)?.id ?? role,
      loginSeq,
      signedIn: savedRole !== null,
      viewingAs,
      startViewAs,
      exitViewAs,
      signOut,
    }),
    [role, setRole, storedUser, loginSeq, savedRole, viewingAs, startViewAs, exitViewAs, signOut]
  );

  return React.createElement(RoleContext.Provider, { value }, children);
}

/** The signed-in role when a RoleProvider is mounted, else undefined. For labels only. */
export function useOptionalRole(): RoleContextValue | undefined {
  return useContext(RoleContext);
}

/**
 * ACCESS-001. The line a decision control shows in place of its buttons while the Platform
 * Admin views as someone, or null. Optional context, so a control mounted without a role
 * provider still renders. The store refuses the write either way.
 */
export function useViewOnlyLine(): string | null {
  const viewingAs = useContext(RoleContext)?.viewingAs;
  return viewingAs ? viewOnlyLine(viewingAs.name) : null;
}

export function useRole(): RoleContextValue {
  const ctx = useContext(RoleContext);
  if (!ctx) throw new Error("useRole must be used within RoleProvider");
  return ctx;
}
