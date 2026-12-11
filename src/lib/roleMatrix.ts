/**
 * FR-X4.01. The role matrix: for each module, who may create, edit and approve.
 *
 * View is not here on purpose. It is `canSeeNav`, so the matrix cannot disagree with the
 * menu. Export is not here either: it is one rule across modules, below.
 *
 * Each list mirrors what the module's own rule grants a person who holds the brand and
 * owns nothing, so a right that rests on owning one record (a channel lead on their own
 * channel) is per-record and is not a role right. access.test.ts recomputes every cell
 * from those rules: the matrix may not claim a right the page refuses, or refuse one it
 * grants. A list is empty when the module has nothing to write.
 *
 * Kept free of runtime imports so rbac.ts can read it at load.
 */

import type { AppRole } from "@/data/types";
import { withOrgRights } from "@/lib/orgRoles";

/** The document's eight codes, in its order: V C E S A X P M. */
export const MATRIX_ACTIONS = ["view", "create", "edit", "submit", "approve", "export", "publish", "configure"] as const;
export type MatrixAction = (typeof MATRIX_ACTIONS)[number];

/** A Platform Admin's change to one export cell. */
export interface MatrixOverride {
  id: string;
  role: AppRole;
  navKey: string;
  allowed: boolean;
}

/**
 * Roles with no export anywhere, and why. Everyone else may export what they can view,
 * masked and limited to their scope.
 */
export const EXPORT_DENIED_REASONS: Readonly<Partial<Record<AppRole, string>>> = {
  "Agency User": "An external party. It works in the app on assigned records and takes nothing out.",
  "Sales Executive": "An account list is what a departing seller takes. The CRM is the system of record.",
  "Account Executive": "An account list is what a departing seller takes. The CRM is the system of record.",
  "Field and Store Team": "Works on shared store devices, so nothing is downloaded to them.",
  "Brand Manager": "The organizational structure has only the CMO, the VPs and one analyst export.",
};

export const EXPORT_DENIED_ROLES = Object.keys(EXPORT_DENIED_REASONS) as readonly AppRole[];

type ActionRights = Readonly<Record<"create" | "edit" | "approve", readonly AppRole[]>>;

/**
 * What each module's own rule grants a role outside the structure, and what the CMO and Brand Manager held.
 * XC-020: the Platform Admin is on configuration rows only (src/lib/configOnly.ts); `canDo` refuses it the rest.
 */
const BASE_RIGHTS: Readonly<Record<string, ActionRights>> = {
  lifecycle: { create: [], edit: [], approve: [] },
  strategy: { create: [], edit: ["CMO"], approve: [] },
  planning: { create: ["CMO", "Campaign Manager", "Corporate Comms Manager", "Content Manager", "Brand Manager", "PR Manager", "Internal Comms Manager", "Regional Marketing Lead", "Trade Marketer"], edit: ["Campaign Manager"], approve: ["CMO", "Executive", "Finance Analyst"] },
  audiences: { create: [], edit: ["Internal Comms Manager", "Legal/Compliance Reviewer"], approve: [] },
  customers: { create: [], edit: ["Campaign Manager", "Platform Admin"], approve: [] },
  research: { create: ["CMO", "Campaign Manager", "Brand Manager"], edit: ["CMO", "Campaign Manager", "Brand Manager"], approve: ["CMO", "Campaign Manager", "Brand Manager"] },
  accounts: { create: ["CMO", "Campaign Manager", "Brand Manager"], edit: ["CMO", "Campaign Manager", "Brand Manager"], approve: [] },
  market: { create: ["Campaign Manager"], edit: ["Campaign Manager", "Brand Manager"], approve: ["CMO", "Executive"] },
  listening: { create: ["CMO", "Brand Manager", "PR Manager"], edit: ["CMO", "Corporate Comms Manager", "Brand Manager", "PR Manager"], approve: [] },
  stp: { create: ["CMO", "Campaign Manager"], edit: ["CMO", "Campaign Manager", "Brand Manager"], approve: ["CMO", "Campaign Manager"] },
  personas: { create: [], edit: ["Campaign Manager"], approve: ["CMO"] },
  ideas: { create: ["CMO", "Campaign Manager", "Corporate Comms Manager", "Content Manager", "Brand Manager", "PR Manager", "Internal Comms Manager"], edit: [], approve: ["CMO", "Campaign Manager", "Brand Manager"] },
  /* CAMP-010: the Brand Manager edits campaigns on its own brands. It used to reach edit
     through execution; the record now grants it here, and the brand test is per campaign. */
  campaigns: { create: ["CMO", "Campaign Manager"], edit: ["CMO", "Campaign Manager", "Brand Manager"], approve: [] },
  execution: { create: ["CMO", "Campaign Manager"], edit: ["CMO", "Campaign Manager"], approve: ["Brand Manager", "Legal/Compliance Reviewer"] },
  /* BUDG-002: only the CMO reforecasts; the Platform Admin reads budgets only (XC-020). */
  budget: { create: [], edit: ["CMO"], approve: [] },
  finance: { create: [], edit: ["CMO", "Campaign Manager", "Executive", "Finance Analyst"], approve: ["Campaign Manager", "Executive"] },
  calendar: { create: [], edit: [], approve: [] },
  /* EVT-001: the Campaign Manager, with the structure's two event roles from their rows. */
  events: { create: ["Campaign Manager"], edit: ["Campaign Manager"], approve: [] },
  /* CRE-010: the Content Manager (the Content Lead) reads creative decisions; the Creative Lead approves them. */
  creative: { create: ["Campaign Manager", "Brand Manager"], edit: ["Campaign Manager", "Brand Manager"], approve: ["Legal/Compliance Reviewer"] },
  content: { create: [], edit: ["CMO", "Campaign Manager", "Corporate Comms Manager", "Content Manager", "Brand Manager", "PR Manager", "Internal Comms Manager", "Legal/Compliance Reviewer", "Executive", "Agency User"], approve: [] },
  dxp: { create: ["CMO", "Content Manager"], edit: ["CMO", "Content Manager"], approve: ["CMO", "Campaign Manager"] },
  assets: { create: ["Content Manager", "Brand Manager", "Agency User"], edit: ["Content Manager", "Brand Manager", "Agency User"], approve: [] },
  dam: { create: ["Content Manager", "Agency User"], edit: ["Campaign Manager", "Content Manager", "Agency User"], approve: ["Brand Manager", "Legal/Compliance Reviewer"] },
  localization: { create: [], edit: ["CMO", "Content Manager", "Agency User"], approve: [] },
  approvals: { create: [], edit: [], approve: ["CMO", "Corporate Comms Manager", "Content Manager", "Brand Manager", "Legal/Compliance Reviewer", "Executive"] },
  communications: { create: ["CMO", "Campaign Manager", "Corporate Comms Manager", "Content Manager", "Brand Manager", "PR Manager", "Internal Comms Manager", "Legal/Compliance Reviewer", "Executive", "Agency User"], edit: ["Corporate Comms Manager"], approve: [] },
  channels: { create: ["CMO", "Campaign Manager"], edit: ["CMO", "Campaign Manager"], approve: ["CMO", "Executive"] },
  journeys: { create: ["Campaign Manager", "PR Manager", "Internal Comms Manager"], edit: ["Campaign Manager", "PR Manager", "Internal Comms Manager"], approve: [] },
  orchestration: { create: [], edit: ["Campaign Manager", "Internal Comms Manager"], approve: ["Legal/Compliance Reviewer"] },
  connectors: { create: ["CMO"], edit: ["CMO", "Agency User"], approve: ["Executive"] },
  adtech: { create: ["CMO", "Campaign Manager"], edit: ["CMO", "Campaign Manager", "Agency User"], approve: ["CMO", "Executive"] },
  social: { create: [], edit: ["Campaign Manager", "Content Manager", "Brand Manager", "PR Manager"], approve: ["Legal/Compliance Reviewer"] },
  personalization: { create: [], edit: ["CMO", "Campaign Manager", "Content Manager"], approve: [] },
  /* Report R05: the CMO decides a marketplace price change the VP of Brand raised (src/data/enterprise/priceChange.ts). */
  commerce: { create: [], edit: ["Campaign Manager"], approve: ["Campaign Manager", "CMO"] },
  automation: { create: [], edit: ["CMO", "Campaign Manager", "Platform Admin"], approve: [] },
  internal: { create: [], edit: [], approve: [] },
  pr: { create: [], edit: [], approve: [] },
  agencies: { create: ["CMO", "Campaign Manager"], edit: ["CMO", "Campaign Manager", "Executive"], approve: ["CMO"] },
  rulebook: { create: [], edit: ["Brand Manager"], approve: [] },
  architecture: { create: [], edit: ["CMO", "Brand Manager", "Legal/Compliance Reviewer"], approve: ["CMO"] },
  guardrails: { create: ["Campaign Manager", "Corporate Comms Manager", "Brand Manager"], edit: ["CMO", "Campaign Manager", "Brand Manager"], approve: ["Legal/Compliance Reviewer"] },
  /* AGOV-004: chains are the CMO's and the Head of Brand's; the Platform Admin reads them. */
  approvalgov: { create: ["CMO", "Campaign Manager"], edit: ["CMO", "Brand Manager"], approve: [] },
  /* GOV-001: declaring an incident. The Platform Admin configures, and does not declare. */
  governance: { create: ["CMO", "Corporate Comms Manager", "Legal/Compliance Reviewer", "PR Manager"], edit: [], approve: [] },
  privacy: { create: ["Campaign Manager", "Legal/Compliance Reviewer"], edit: ["Legal/Compliance Reviewer"], approve: ["Legal/Compliance Reviewer"] },
  performance: { create: [], edit: [], approve: [] },
  attribution: { create: [], edit: ["CMO", "Campaign Manager"], approve: ["CMO", "Executive"] },
  scorecard: { create: [], edit: ["CMO", "Campaign Manager", "Brand Manager"], approve: [] },
  experiments: { create: ["CMO", "Campaign Manager", "Content Manager", "Brand Manager"], edit: ["CMO", "Campaign Manager", "Content Manager", "Brand Manager"], approve: ["CMO", "Executive"] },
  programs: { create: [], edit: ["CMO", "Campaign Manager", "Brand Manager"], approve: ["CMO", "Executive"] },
  learning: { create: ["CMO", "Campaign Manager", "Brand Manager", "Executive"], edit: ["CMO"], approve: ["CMO"] },
  reports: { create: [], edit: [], approve: [] },
  graph: { create: [], edit: [], approve: [] },
  agents: { create: [], edit: [], approve: [] },
  admin: { create: [], edit: ["Platform Admin"], approve: [] },
  dashboard: { create: [], edit: [], approve: [] },
  integrations: { create: ["Platform Admin"], edit: ["Platform Admin"], approve: ["Legal/Compliance Reviewer"] },
  aicontext: { create: [], edit: ["Platform Admin"], approve: ["Legal/Compliance Reviewer"] },
  access: { create: ["CMO", "Campaign Manager", "Corporate Comms Manager", "Brand Manager", "Regional Marketing Lead"], edit: ["Platform Admin"], approve: ["Legal/Compliance Reviewer", "Executive"] },
  people: { create: [], edit: ["CMO", "Campaign Manager", "Corporate Comms Manager", "Brand Manager"], approve: [] },
  /* The data set is shown as supplied; report R64: a price, pack or SKU change on its price
     list is raised (the table's C: Brand Manager, VP of Brand) and decided (VP of Brand, CMO)
     as a change record, never an edit in place. */
  companydata: { create: [], edit: [], approve: ["CMO"] },
};

/** The structure's table, laid over the list above, so each right stays one fact. */
export const MODULE_RIGHTS: Readonly<Record<string, ActionRights>> = Object.fromEntries(
  Object.entries(BASE_RIGHTS).map(([navKey, rights]) => [
    navKey,
    {
      create: withOrgRights<AppRole>(rights.create, navKey, "C"),
      edit: withOrgRights<AppRole>(rights.edit, navKey, "E"),
      approve: withOrgRights<AppRole>(rights.approve, navKey, "A"),
    },
  ]),
);
