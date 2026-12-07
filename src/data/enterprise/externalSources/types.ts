/**
 * Where data comes into the app from outside tools, module by module, following the
 * spec's Revised Module Structure (M1.1 to M9.3, X1 to X8).
 *
 * A feed is one tool sending one set of data into one module. Each feed names the
 * data in plain words and the tabs where it shows, so a page can label exactly what
 * arrived from where. Nothing here calls out: in this demo every feed is seeded.
 *
 * Only data that arrives from an outside tool is a feed. Data one module reads from
 * another (segment sizes from M2.2, budget lines from X8) is not, because it was
 * already labelled where it came in.
 */

export const MODULE_IDS = [
  'M1.1', 'M1.2', 'M2.1', 'M2.2', 'M2.3', 'M3.1', 'M3.2', 'M3.3', 'M3.4', 'M4.1', 'M4.2',
  'M5.1', 'M5.2', 'M5.3', 'M6.1', 'M6.2', 'M6.3', 'M6.4', 'M7.1', 'M7.2', 'M7.3', 'M7.4',
  'M7.5', 'M8.1', 'M8.2', 'M8.3', 'M9.1', 'M9.2', 'M9.3',
  'X1', 'X2', 'X3', 'X4', 'X5', 'X6', 'X7', 'X8',
] as const;
export type ModuleId = (typeof MODULE_IDS)[number];

export const TOOL_IDS = [
  'planning-tool', 'sap', 'ad-platforms', 'meta-ads', 'google-ads', 'server-side-tracking',
  'qualtrics', 'surveymonkey', 'salesforce', 'tag-manager', 'storefront', 'loyalty',
  'consent-platform', 'journey-platform', 'snowflake', 'klue', 'crayon', 'market-data',
  'listening', 'social-networks', 'brand-tracker', 'web-analytics',
  'delivery-endpoints', 'contentful', 'machine-translation', 'channel-partners', 'retailer-portals', 'product-catalogue', 'workday', 'retail-crm',
] as const;
export type ToolId = (typeof TOOL_IDS)[number];

export interface ExternalTool {
  id: ToolId;
  /** As a label shows it: "SAP", "Salesforce". */
  name: string;
  /** What kind of system it is, in plain words. */
  kind: string;
  /** The X7 registry connector that carries it, when one is seeded. Its status shows on the label. */
  connectorId?: string;
}

export interface InboundFeed {
  /** Unique, readable: `x8-sap-spend`. */
  id: string;
  module: ModuleId;
  tool: ToolId;
  /** What comes in, one item per field or record type, in plain words. */
  data: readonly string[];
  /** The page's tab or panel names where this data shows. */
  shownIn: readonly string[];
  /** The requirement that brings it in, when the spec names one. */
  spec?: string;
  /** ACC-001. Only these companies receive it (their accounts are trade accounts). */
  packs?: readonly string[];
  /** Every company but these receives it. */
  exceptPacks?: readonly string[];
  /**
   * INTEG-003. What the app asks the tool for, when the integration records it. None of the
   * feeds records these yet, so the Incoming data tab reads "Not recorded" rather than guess.
   */
  request?: FeedRequest;
  /** INTEG-003. The fields the feed carries, by their names in the tool. */
  fields?: readonly string[];
}

/** INTEG-003. The request behind a feed: its query, the period it covers and its filters. */
export interface FeedRequest {
  query?: string;
  period?: string;
  filters?: string;
}

export interface ModuleInfo {
  id: ModuleId;
  name: string;
  route: string;
  /** Nav key, for checking the viewer can open the page. */
  navKey: string;
}
