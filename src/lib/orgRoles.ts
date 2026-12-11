/**
 * The Marketing Department Organizational Structure, and its Access Rules tab.
 *
 * One row per role in that document's Role Access Matrix. This table is the source of
 * truth for those roles: the menu, the role matrix, export, masking and each module's
 * own rules all read it, so a right is stated once.
 *
 * Access is default deny. A role reaches a module only through a row here, and any code
 * on a module implies viewing it. Every code applies only inside the role's scope.
 *
 * Module numbers in the document map to nav keys. Older pages that sit beside a module
 * follow it: `campaigns` with M7.1, `assets` with M6.3, `budget` with M1.2, and so on.
 *
 * The CMO and Brand Manager are roles the demo already had. Their rows state what the
 * document grants, and they keep the module rights they already held, because the
 * document names no other role to edit goals ("planning lead roles" is undefined).
 *
 * Kept free of runtime imports so rbac.ts and the data modules can read it at load.
 */

import type { NavKey } from "@/lib/rbac";

/** V view, C create, E edit, S submit for review, A approve, X export, P publish, M configure. */
export const RIGHT_CODES = ["V", "C", "E", "S", "A", "X", "P", "M"] as const;
export type RightCode = (typeof RIGHT_CODES)[number];

export const RIGHT_LABELS: Readonly<Record<RightCode, string>> = {
  V: "View",
  C: "Create",
  E: "Edit",
  S: "Submit",
  A: "Approve",
  X: "Export",
  P: "Publish",
  M: "Configure",
};

export const ORG_FUNCTIONS = [
  "Executive leadership",
  "Retail strategy",
  "Brand strategy",
  "Digital marketing",
  "Specialized functions",
] as const;
export type OrgFunction = (typeof ORG_FUNCTIONS)[number];

/**
 * Where a role's scope falls in the sample data.
 *
 * - `enterprise`: every brand and region. The document reserves this for the CMO, and
 *   also gives it to four function leads, whose modules stay narrow.
 * - `allBrands`: every brand, as a list of assignments rather than enterprise scope.
 * - `retailBrands`: the brands that sell to consumers, in every region.
 * - `retailRegion`: those brands, in one region.
 * - `twoBrands`, `oneBrand`: assigned brands.
 */
export type OrgScopePlan = "enterprise" | "allBrands" | "retailBrands" | "retailRegion" | "twoBrands" | "oneBrand";

/**
 * A narrower assignment the document names and the demo's records may not carry. It is
 * held on the profile. Where no record carries it, the scope plan above is the limit.
 */
export type OrgAssignment = "Store" | "Stores" | "Trade accounts" | "Distributor accounts" | "Study" | "Studies" | "Social accounts" | "Products";

export interface OrgRoleDefinition {
  role: string;
  reportsTo: string | null;
  fn: OrgFunction;
  /** The document's scope wording. */
  scopeText: string;
  plan: OrgScopePlan;
  assignment?: OrgAssignment;
  rights: Readonly<Partial<Record<NavKey, string>>>;
  /** Modules whose rights the document marks (proposed). */
  proposed?: readonly NavKey[];
  /** GRD-011. Where a code means one narrow thing, the right as people read it: "V + claim sign". */
  rightWording?: Readonly<Partial<Record<NavKey, string>>>;
  /** What the document says this role may not do. */
  limits: readonly string[];
  /** Sees budget actuals and committed spend: CMO, VPs, and managers for their own lines. */
  seesBudget?: boolean;
}

/** Every right a VP holds carries export, because the document gives export to VPs. */
function withExport(rights: Partial<Record<NavKey, string>>): Partial<Record<NavKey, string>> {
  return Object.fromEntries(
    Object.entries(rights).map(([key, codes]) => [key, codes.includes("X") ? codes : `${codes}X`]),
  ) as Partial<Record<NavKey, string>>;
}

/** Read-only for the VPs, from the document's Module Access by Function table. */
const VP_READS = { strategy: "V", planning: "V", stp: "V", architecture: "V", programs: "V" } as const;

export const ORG_STRUCTURE: readonly OrgRoleDefinition[] = [
  /* ---- Executive leadership ---- */
  {
    role: "CMO",
    reportsTo: null,
    fn: "Executive leadership",
    scopeText: "Enterprise. View on all brands.",
    plan: "enterprise",
    seesBudget: true,
    /* FIN-002: on budget governance the CMO proposes; moves between brands need the CFO. */
    rights: { strategy: "VAX", planning: "VAX", stp: "VAX", architecture: "VAX", finance: "VX", programs: "VAX", aicontext: "VAX" },
    limits: ["Cannot approve own requests."],
  },
  {
    role: "VP of Retail",
    reportsTo: "CMO",
    fn: "Executive leadership",
    scopeText: "Retail brands and regions.",
    plan: "retailBrands",
    seesBudget: true,
    rights: withExport({
      ...VP_READS, planning: "VA", budget: "V", finance: "V", channels: "VA", connectors: "V", execution: "V", campaigns: "V", dam: "V", assets: "V",
      calendar: "V", events: "V", performance: "V", scorecard: "V", approvals: "VA", approvalgov: "V", aicontext: "VA",
      /* Report R58: reads the retailer accounts of its brands. R61: reads the retailer and marketplace feeds. */
      companydata: "V", accounts: "V", commerce: "V",
    }),
    limits: ["No moves between brands."],
  },
  {
    role: "VP of Brand",
    reportsTo: "CMO",
    fn: "Executive leadership",
    scopeText: "Assigned brands.",
    plan: "allBrands",
    seesBudget: true,
    rights: withExport({
      ...VP_READS, architecture: "VEA", guardrails: "VA", creative: "VA", dam: "V", assets: "V", market: "V", research: "V", personas: "V", rulebook: "V", campaigns: "V",
      execution: "V", budget: "V", performance: "V", scorecard: "V", approvals: "VA", approvalgov: "V", aicontext: "VA",
      /* LRN-004: drafts playbooks for its brands and approves the brand teams' drafts. */
      learning: "VCA",
      /* Report R05, R64: pricing goes to the VP of Brand, who raises and decides price, pack and SKU
         changes (src/data/enterprise/priceChange.ts) on the price list and the marketplace catalogue. */
      companydata: "VCA", commerce: "VA",
    }),
    proposed: ["guardrails"],
    limits: ["Architecture changes also need the CMO.", "No moves between brands."],
  },
  {
    role: "VP of Digital Marketing",
    reportsTo: "CMO",
    fn: "Executive leadership",
    scopeText: "Assigned brands.",
    plan: "allBrands",
    seesBudget: true,
    rights: withExport({
      ...VP_READS, channels: "VA", dxp: "VA", social: "VA", adtech: "VA", attribution: "V", listening: "V", campaigns: "V", execution: "V", budget: "V",
      performance: "V", scorecard: "V", approvals: "VA", approvalgov: "V", aicontext: "VA",
      /* Report R61: e-commerce is digital, so its VP reads the storefront and marketplace feeds. */
      companydata: "V", commerce: "V",
    }),
    limits: ["No moves between brands."],
  },

  /* ---- 1. Retail strategy ---- */
  {
    role: "Regional Retail Manager",
    reportsTo: "VP of Retail",
    fn: "Retail strategy",
    scopeText: "Assigned region.",
    plan: "retailRegion",
    seesBudget: true,
    rights: { planning: "VEA", budget: "V", performance: "V", execution: "V", campaigns: "V", calendar: "V", approvals: "VA" },
    limits: ["No brand budget approval."],
  },
  {
    role: "Store Marketing Manager",
    reportsTo: "VP of Retail",
    fn: "Retail strategy",
    scopeText: "Assigned stores.",
    plan: "retailRegion",
    assignment: "Stores",
    seesBudget: true,
    rights: { execution: "VA", campaigns: "V", planning: "V", budget: "V", calendar: "V", approvals: "VA" },
    limits: ["Approves local promotion plans within the approved store budget only."],
  },
  {
    role: "Store Manager",
    reportsTo: "Regional Retail Manager",
    fn: "Retail strategy",
    scopeText: "Assigned store.",
    plan: "retailRegion",
    assignment: "Store",
    rights: { performance: "V", calendar: "V", execution: "VS", campaigns: "V", approvals: "V" },
    limits: ["No budget approval."],
  },
  {
    role: "Visual Merchandiser",
    reportsTo: "Regional Retail Manager",
    fn: "Retail strategy",
    scopeText: "Assigned stores.",
    plan: "retailRegion",
    assignment: "Stores",
    rights: { execution: "VCE", dam: "VCES", assets: "V", calendar: "V" },
    limits: ["No budget rights."],
  },
  {
    role: "Customer Relationship Specialist",
    reportsTo: "Regional Retail Manager",
    fn: "Retail strategy",
    scopeText: "Assigned store.",
    plan: "retailRegion",
    assignment: "Store",
    /* AUD-001: consumer care records a consumer's opt-out on the suppression register. */
    rights: { customers: "VE", audiences: "VE" },
    proposed: ["customers"],
    limits: ["Sees contact details only for the store's customers."],
  },
  {
    role: "Local Promotions Coordinator",
    reportsTo: "Store Marketing Manager",
    fn: "Retail strategy",
    scopeText: "Assigned stores.",
    plan: "retailRegion",
    assignment: "Stores",
    rights: { planning: "VCS", calendar: "V", approvals: "V" },
    limits: ["Spends only within the approved local budget line."],
  },
  {
    role: "Event Executive",
    reportsTo: "Store Marketing Manager",
    fn: "Retail strategy",
    scopeText: "Assigned stores.",
    plan: "retailRegion",
    assignment: "Stores",
    /* EVT-001: creates and edits the events in its stores, and runs their run of show. */
    rights: { execution: "VCE", campaigns: "V", planning: "VS", events: "VCE", calendar: "V", approvals: "V" },
    limits: ["Submits event budget requests; does not approve them."],
  },
  {
    role: "Trade Marketing Specialist",
    reportsTo: "VP of Retail",
    fn: "Retail strategy",
    scopeText: "Assigned trade accounts.",
    plan: "retailRegion",
    assignment: "Trade accounts",
    seesBudget: true,
    /* CHAN-002, CHAN-006: channels V. A channel plan belongs to the brand's Brand Manager, the
       Campaign Manager and the CMO, so a trade role reads another brand's mix and split only. */
    rights: { channels: "V", connectors: "VE", planning: "VA", budget: "V", accounts: "V", approvals: "VA" },
    proposed: ["planning"],
    limits: ["Approves trade spend lines within the trade budget only."],
  },
  {
    role: "Distributor Account Lead",
    reportsTo: "Trade Marketing Specialist",
    fn: "Retail strategy",
    scopeText: "Assigned distributor accounts.",
    plan: "oneBrand",
    assignment: "Distributor accounts",
    rights: { accounts: "VCE", connectors: "VCE" },
    limits: ["Cannot see other distributors' accounts."],
  },
  {
    role: "POS Material Designer",
    reportsTo: "Trade Marketing Specialist",
    fn: "Retail strategy",
    scopeText: "Assigned trade accounts.",
    plan: "retailRegion",
    assignment: "Trade accounts",
    rights: { dam: "VCES", assets: "V", approvals: "V" },
    limits: ["Submits for review by a Creative Lead."],
  },

  /* ---- 2. Brand strategy ---- */
  {
    role: "Brand Manager",
    reportsTo: "VP of Brand",
    fn: "Brand strategy",
    scopeText: "Assigned brand and products.",
    plan: "oneBrand",
    seesBudget: true,
    /* CAMP-009: campaigns C is granted here, not through execution, so the Brand Manager
       still opens campaigns on its brand once the follow below stops carrying create. */
    /* Report R64: its pricing goes to the VP of Brand, who raises the price list change. Company data
       stays closed to it: the data set is every brand's, and SC-04 keeps a one-brand reader to its own. */
    rights: { creative: "VCE", channels: "VCE", execution: "VCE", campaigns: "VC", planning: "VSA", budget: "V", approvals: "VA" },
    proposed: ["creative"],
    limits: ["Claims and pricing go to the VP of Brand."],
  },
  {
    role: "Assistant Brand Manager",
    reportsTo: "Brand Manager",
    fn: "Brand strategy",
    scopeText: "Assigned brand.",
    plan: "oneBrand",
    /* CHAN-002, CHAN-006, CHAN-012: channels V. The assistant reads its brand's plan, with the
       money masked, and neither edits it nor reclassifies the shared register. */
    rights: { execution: "VCE", channels: "V", campaigns: "V", planning: "VS", calendar: "V", approvals: "V" },
    limits: ["No approval rights."],
  },
  {
    role: "Product Marketing Associate",
    reportsTo: "Brand Manager",
    fn: "Brand strategy",
    scopeText: "Assigned brand and products.",
    plan: "oneBrand",
    assignment: "Products",
    /*
     * MKT-002 (assumption): the associate's market edit right applies on every tab, so it
     * adds PESTEL and SWOT entries and proposes figures; adding an entry is a create.
     */
    rights: { creative: "VCES", dam: "VCES", assets: "V", market: "VCE", approvals: "V" },
    limits: ["Submits for review."],
  },
  {
    role: "Digital Marketing Specialist",
    reportsTo: "Brand Manager",
    fn: "Brand strategy",
    scopeText: "Assigned brand.",
    plan: "oneBrand",
    rights: { dxp: "VES", guardrails: "V", approvals: "V" },
    limits: ["No approval rights."],
  },
  {
    role: "Creative Lead",
    reportsTo: "VP of Brand",
    fn: "Brand strategy",
    scopeText: "Assigned brands.",
    plan: "twoBrands",
    /* EXEC-004: execution V. The lead opens the task board to follow and hand on its reports'
       tasks (Copywriter, Graphic Designer, Multimedia Specialist); it edits no campaign plan. */
    rights: { creative: "VA", dam: "VA", assets: "V", guardrails: "VA", approvals: "VA", execution: "V" },
    /* GRD-011 (Assumption, as the fix list proposes): guardrails approve is the claim signature
       only; the Creative Lead edits no rule. CRE-003: on creative it adds and edits concepts on
       its brands' briefs, never the brief itself (canWorkOnConcepts in creative.ts). */
    rightWording: { guardrails: "V + claim sign", creative: "VA + concepts" },
    limits: ["Claims need the VP of Brand's approval."],
  },
  {
    role: "Copywriter",
    reportsTo: "Creative Lead",
    fn: "Brand strategy",
    scopeText: "Assigned brand.",
    plan: "oneBrand",
    /* Report R61: a copy role writes its copy in Content studio; review stays the content route's. */
    rights: { creative: "VCES", content: "VE", approvals: "V" },
    limits: ["Cannot approve."],
  },
  {
    role: "Graphic Designer",
    reportsTo: "Creative Lead",
    fn: "Brand strategy",
    scopeText: "Assigned brand.",
    plan: "oneBrand",
    rights: { creative: "V", dam: "VCES", assets: "V", approvals: "V" },
    limits: ["Submits for review."],
  },
  {
    role: "Multimedia Specialist",
    reportsTo: "Creative Lead",
    fn: "Brand strategy",
    scopeText: "Assigned brand.",
    plan: "oneBrand",
    rights: { dam: "VCES", assets: "V", approvals: "V" },
    limits: ["Submits for review."],
  },
  {
    role: "Market Research Analyst",
    reportsTo: "VP of Brand",
    fn: "Brand strategy",
    scopeText: "Assigned brand or study.",
    plan: "oneBrand",
    /*
     * RES-001: the Survey Coordinator "cannot approve study setup", so the analyst it
     * reports to does. Research A is that approval, and approvals V opens the inbox it
     * lands in. It holds no approvals A, so it is still no one's lead for anything else.
     */
    rights: { research: "VCEA", market: "VCE", stp: "VE", approvals: "V" },
    limits: ["Cannot approve targets."],
  },
  {
    role: "Junior Analyst",
    reportsTo: "Market Research Analyst",
    fn: "Brand strategy",
    scopeText: "Assigned study.",
    plan: "oneBrand",
    assignment: "Study",
    rights: { market: "VCE", research: "V" },
    limits: ["Reads survey results only."],
  },
  {
    role: "Survey Coordinator",
    reportsTo: "Market Research Analyst",
    fn: "Brand strategy",
    scopeText: "Assigned studies.",
    plan: "oneBrand",
    assignment: "Studies",
    rights: { research: "VCE" },
    limits: ["Cannot approve study setup."],
  },

  /* ---- 3. Digital marketing ---- */
  {
    role: "SEO Manager",
    reportsTo: "VP of Digital Marketing",
    fn: "Digital marketing",
    scopeText: "Assigned brands.",
    plan: "twoBrands",
    rights: { dxp: "VA", attribution: "V", approvals: "VA" },
    limits: ["Reads attribution and digital analytics for own brands."],
  },
  {
    role: "SEO Specialist",
    reportsTo: "SEO Manager",
    fn: "Digital marketing",
    scopeText: "Assigned brands.",
    plan: "twoBrands",
    rights: { dxp: "VES", approvals: "V" },
    limits: ["Submits for review."],
  },
  {
    role: "Content Creator",
    reportsTo: "SEO Manager",
    fn: "Digital marketing",
    scopeText: "Assigned brands.",
    plan: "twoBrands",
    rights: { dxp: "VCES", approvals: "V" },
    limits: ["Cannot publish."],
  },
  {
    role: "Social Media Manager",
    reportsTo: "VP of Digital Marketing",
    fn: "Digital marketing",
    scopeText: "Assigned brand accounts.",
    plan: "twoBrands",
    assignment: "Social accounts",
    /* SOC-001: the manager also writes posts on its accounts, and sends them to its own lead. */
    /* LIST-004: the manager stewards the listening queries its specialists write, shared category ones included. */
    rights: { social: "VCESAP", listening: "VCE", approvals: "VA" },
    limits: ["Publishes approved content only.", "Escalates crisis posts to the PR Lead."],
  },
  {
    role: "Social Media Specialist",
    reportsTo: "Social Media Manager",
    fn: "Digital marketing",
    scopeText: "Assigned accounts.",
    plan: "twoBrands",
    assignment: "Social accounts",
    /* SOC-013 (decided): reads the claim library and brand rules (guardrails) and the asset library (dam). */
    rights: { social: "VCES", listening: "VCE", approvals: "V", guardrails: "V", dam: "V" },
    limits: ["Submits for approval."],
  },
  {
    role: "Content Strategist / Copywriter",
    reportsTo: "Social Media Manager",
    fn: "Digital marketing",
    scopeText: "Assigned accounts.",
    plan: "twoBrands",
    assignment: "Social accounts",
    /* SOC-013 (decided): reads the claim library and brand rules (guardrails) and the asset library (dam). */
    /* Report R61: a copy role writes its copy in Content studio; review stays the content route's. */
    rights: { social: "VCES", content: "VE", approvals: "V", guardrails: "V", dam: "V" },
    limits: ["Cannot publish."],
  },
  {
    role: "Paid Media Manager",
    reportsTo: "VP of Digital Marketing",
    fn: "Digital marketing",
    scopeText: "Assigned brand budgets.",
    plan: "twoBrands",
    seesBudget: true,
    /* CHAN-010: reads the channel plan its media lines come from and edits its paid lines only (channels.ts canEditLine). */
    rights: { adtech: "VA", planning: "V", budget: "V", campaigns: "V", approvals: "VA", channels: "VE" },
    limits: ["Cannot move budget between brands."],
  },
  {
    role: "Media Buyer",
    reportsTo: "Paid Media Manager",
    fn: "Digital marketing",
    scopeText: "Assigned brand campaigns.",
    plan: "oneBrand",
    rights: { adtech: "VE", campaigns: "V" },
    limits: ["Cannot change budget lines."],
  },
  {
    role: "Performance Marketing Analyst",
    reportsTo: "Paid Media Manager",
    fn: "Digital marketing",
    scopeText: "Assigned brands.",
    plan: "twoBrands",
    /* LRN-005: it reads past lessons and files the review of what a campaign of its brands showed. */
    rights: { attribution: "VX", performance: "VX", adtech: "V", campaigns: "V", learning: "VC" },
    limits: ["Cannot edit budgets."],
  },

  /* ---- 4. Specialized strategic and operational functions ---- */
  {
    role: "PR Lead / Corporate Communications Manager",
    reportsTo: "CMO",
    fn: "Specialized functions",
    scopeText: "Enterprise communications.",
    plan: "enterprise",
    rights: { pr: "VE", communications: "VCE", connectors: "VE", listening: "V", governance: "VC", calendar: "V" },
    limits: ["No campaign budget edit rights.", "Receives crisis alerts."],
  },
  {
    role: "MarTech / Marketing Automation Specialist",
    reportsTo: "CMO",
    fn: "Specialized functions",
    scopeText: "Enterprise configuration.",
    plan: "enterprise",
    /* AUD-001: and keeps the consumer suppression register. */
    rights: { customers: "VM", automation: "VM", integrations: "VM", audiences: "VE" },
    proposed: ["integrations"],
    limits: ["Configuration changes need a VP's approval."],
  },
  {
    role: "Corporate Event Manager",
    reportsTo: "CMO",
    fn: "Specialized functions",
    scopeText: "Enterprise events.",
    plan: "enterprise",
    seesBudget: true,
    /* EVT-001: Meridian's Trade Events Manager creates and edits events and their run of show. */
    rights: { connectors: "VCE", planning: "VA", budget: "V", events: "VCE", calendar: "V", approvals: "VA" },
    limits: ["Approves enterprise event budget lines only."],
  },
  {
    role: "AI Ops Lead",
    reportsTo: "CMO",
    fn: "Specialized functions",
    scopeText: "Enterprise configuration.",
    plan: "enterprise",
    rights: { aicontext: "VM" },
    proposed: ["aicontext"],
    limits: ["Outputs that touch claims or budgets need review by a VP before use."],
  },
];

/** The two roles the demo already had. Everything else here is new to it. */
const EXISTING_ROLES = ["CMO", "Brand Manager"];

/** The 36 roles the structure adds to `APP_ROLES`. */
export const NEW_ORG_ROLES = [
  "VP of Retail",
  "VP of Brand",
  "VP of Digital Marketing",
  "Regional Retail Manager",
  "Store Marketing Manager",
  "Store Manager",
  "Visual Merchandiser",
  "Customer Relationship Specialist",
  "Local Promotions Coordinator",
  "Event Executive",
  "Trade Marketing Specialist",
  "Distributor Account Lead",
  "POS Material Designer",
  "Assistant Brand Manager",
  "Product Marketing Associate",
  "Digital Marketing Specialist",
  "Creative Lead",
  "Copywriter",
  "Graphic Designer",
  "Multimedia Specialist",
  "Market Research Analyst",
  "Junior Analyst",
  "Survey Coordinator",
  "SEO Manager",
  "SEO Specialist",
  "Content Creator",
  "Social Media Manager",
  "Social Media Specialist",
  "Content Strategist / Copywriter",
  "Paid Media Manager",
  "Media Buyer",
  "Performance Marketing Analyst",
  "PR Lead / Corporate Communications Manager",
  "MarTech / Marketing Automation Specialist",
  "Corporate Event Manager",
  "AI Ops Lead",
] as const;

export type NewOrgRole = (typeof NEW_ORG_ROLES)[number];

const byRole = new Map(ORG_STRUCTURE.map((row) => [row.role, row]));

export const orgRoleOf = (role: string): OrgRoleDefinition | undefined => byRole.get(role);

/** A role the structure adds. The CMO and Brand Manager keep the rights they had. */
export const isNewOrgRole = (role: string): boolean => (NEW_ORG_ROLES as readonly string[]).includes(role);

export const isOrgRole = (role: string): boolean => byRole.has(role);

/** Whoever reports to this role. */
export const reportsOf = (role: string): readonly OrgRoleDefinition[] =>
  ORG_STRUCTURE.filter((row) => row.reportsTo === role);

/**
 * An older page follows the module beside it, for the rights it can act on. It reaches
 * only a role whose row already opens that page, so following opens nothing new.
 */
const MODULE_FOLLOWS: Readonly<Record<string, { modules: readonly NavKey[]; codes: string }>> = {
  /* Campaigns no longer follow execution (CAMP-009 dropped create, CAMP-010 edit). Adding
     tasks on the execution board stays an execution right; changing the campaign record
     is granted per row and per campaign (src/lib/campaignChange.ts). */
  assets: { modules: ["dam"], codes: "CE" },
  /* BUDG-002: the budget page no longer follows planning's edit. A planning editor with
     budget on view (the Regional Retail Manager) reforecast every BU through it; only the
     CMO reforecasts (src/data/enterprise/budgetBook.ts). */
  content: { modules: ["creative", "dxp"], codes: "E" },
};

function followedCodes(row: OrgRoleDefinition, navKey: string, codes: string): string {
  const follows = MODULE_FOLLOWS[navKey];
  if (!follows || codes === "") return "";
  return [...follows.codes]
    .filter((code) => !codes.includes(code) && follows.modules.some((key) => row.rights[key]?.includes(code)))
    .join("");
}

/**
 * Every code a role holds on a module. Any code implies view. A manager also opens
 * Roles & access, because the document has each manager confirm their team's access.
 */
export function orgCodesOn(role: string, navKey: string): string {
  const row = byRole.get(role);
  if (!row) return "";
  const codes = row.rights[navKey as NavKey] ?? "";
  if (navKey === "lifecycle") return "V";
  if (navKey === "access" && reportsOf(role).length > 0) return "V";
  return codes + followedCodes(row, navKey, codes);
}

export const orgRoleHas = (role: string, navKey: string, code: RightCode): boolean => {
  const codes = orgCodesOn(role, navKey);
  return code === "V" ? codes.length > 0 : codes.includes(code);
};

/** Every structure role holding a right on a module. */
export const rolesWith = (navKey: string, code: RightCode): string[] =>
  ORG_STRUCTURE.filter((row) => orgRoleHas(row.role, navKey, code)).map((row) => row.role);

/**
 * A module's own role list, plus the structure roles the document gives that right.
 * The result feeds the rule the module already enforces, so a right stays one fact.
 */
export function withOrgRights<R extends string>(roles: readonly R[], navKey: string, ...codes: readonly RightCode[]): R[] {
  return [...new Set([...roles, ...(codes.flatMap((code) => rolesWith(navKey, code)) as R[])])];
}

/** Budget actuals and committed spend, from the document's Field Masking section. */
export const BUDGET_VIEW_ROLES: readonly string[] = ORG_STRUCTURE.filter((row) => row.seesBudget).map((row) => row.role);

/**
 * Field masking for a structure role: it sees budget actuals and committed spend only if
 * its row says so. A role outside the structure keeps its module's own rule, which is why
 * a module asks this rather than `canSeeField`. For a structure role the two answers agree.
 */
export const budgetHiddenFrom = (role: string): boolean => isNewOrgRole(role) && !BUDGET_VIEW_ROLES.includes(role);

/** Only these structure roles export: the CMO, the VPs and, for its own brands, one analyst. */
export const ORG_EXPORT_ROLES: readonly string[] = ORG_STRUCTURE
  .filter((row) => Object.values(row.rights).some((codes) => codes?.includes("X")))
  .map((row) => row.role);

export const isExistingRole = (role: string): boolean => EXISTING_ROLES.includes(role);
