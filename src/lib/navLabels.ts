/**
 * The one place a nav destination's label is written.
 *
 * Three surfaces need this string and they must agree:
 *   - the sidebar itself (src/components/layout/AppSidebar.tsx)
 *   - the role×nav visibility matrix on AdminPage, which documents that sidebar
 *   - PageHeader, which hides a page title that merely repeats it
 *
 * They used to hold separate copies and drifted: the admin matrix said
 * "Governance" where the menu said "Governance & crisis", so an admin could not
 * tell whether the row and the menu item were the same entry.
 */

import { activeDemoPackId, type DemoPackId } from "@/lib/demoPack";
import { NAV_KEY_BY_ROUTE, type NavKey } from "@/lib/rbac";

const BASE_NAV_LABELS: Record<NavKey, string> = {
  lifecycle: "Brand to Demand",
  strategy: "Strategy & goals",
  planning: "Planning & resources",
  audiences: "Audiences & personas",
  customers: "Customer data",
  research: "Customer research",
  accounts: "Accounts & ABM",
  market: "Market intelligence",
  listening: "Social listening",
  stp: "Segmentation & positioning",
  personas: "Persona behaviour",
  ideas: "Ideation hub",
  campaigns: "Campaigns",
  execution: "Campaign execution",
  budget: "Budget",
  finance: "Budget governance",
  calendar: "Calendar",
  events: "Events",
  creative: "Briefs & testing",
  content: "Content studio",
  dxp: "Headless content",
  assets: "Asset library",
  /* SHELL-003: the one sidebar item over the one asset register. */
  dam: "Assets",
  localization: "Localization",
  approvals: "Approvals",
  communications: "Communications",
  channels: "Channel strategy",
  journeys: "Journeys & channels",
  orchestration: "Journey orchestration",
  connectors: "Channel connectors",
  adtech: "AdTech & paid media",
  social: "Social publishing",
  personalization: "Personalization",
  commerce: "Commerce connectors",
  automation: "Lifecycle automation",
  internal: "Internal comms",
  pr: "PR & media",
  agencies: "Agencies",
  rulebook: "Brand rulebook",
  architecture: "Brand architecture",
  guardrails: "Guardrails & brand health",
  approvalgov: "Approval governance",
  privacy: "Privacy & consent",
  governance: "Governance & crisis",
  performance: "Performance",
  attribution: "Attribution & MMM",
  scorecard: "Scorecard",
  experiments: "Experiments",
  programs: "Program review",
  learning: "Learning base",
  reports: "Board pack",
  graph: "Graph explorer",
  agents: "Agent catalogue",
  admin: "Administration",
  integrations: "Integrations",
  aicontext: "AI context",
  access: "Roles & access",
  people: "People & capability",
  companydata: "Company data",
  dashboard: "Command center",
};

/** ACC-001, XC-B2B. Where a company names a page for its own business. */
const PACK_NAV_LABELS: Readonly<Partial<Record<DemoPackId, Partial<Record<NavKey, string>>>>> = {
  cpg: { accounts: "Trade accounts" },
};

export function navLabelsFor(pack: DemoPackId): Record<NavKey, string> {
  return { ...BASE_NAV_LABELS, ...PACK_NAV_LABELS[pack] };
}

/** The running company's labels. The company is chosen before the app loads. */
export const NAV_LABELS: Record<NavKey, string> = navLabelsFor(activeDemoPackId());

/**
 * Whether a page title merely repeats the menu entry the user just clicked.
 *
 * Only an exact match counts, and that is deliberate. A detail page passes a
 * record name through the same header — a campaign name, an asset filename —
 * and a looser rule (prefix, contains) would hide a record called
 * "Campaigns Q4" on `/campaigns/…`. A list page that wants its heading
 * de-duplicated simply titles itself with the menu label.
 */
export function duplicatesNavLabel(pathname: string, title: string): boolean {
  const segment = `/${pathname.split("/").filter(Boolean)[0] ?? ""}`;
  const navKey = NAV_KEY_BY_ROUTE[segment];
  if (!navKey) return false;
  return NAV_LABELS[navKey].trim().toLowerCase() === title.trim().toLowerCase();
}
