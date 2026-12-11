/**
 * The outside tools that send data in. Names follow the spec where it names a tool
 * (SAP, Salesforce, Qualtrics, SurveyMonkey, Klue, Crayon, Workday) and the X7
 * registry where a connector is seeded; elsewhere the spec names only a kind of
 * system, and so does the label.
 */

import type { ExternalTool, ModuleId, ModuleInfo, ToolId } from './types';

export const EXTERNAL_TOOLS: Record<ToolId, ExternalTool> = {
  /* INTEG-004: CON-012 to CON-030 are seeded on Meridian only; elsewhere these read "No connector yet". */
  'planning-tool': { id: 'planning-tool', name: 'Planning tool', kind: 'Financial planning', connectorId: 'CON-012' },
  sap: { id: 'sap', name: 'SAP', kind: 'Finance system', connectorId: 'CON-009' },
  'ad-platforms': { id: 'ad-platforms', name: 'Media platforms', kind: 'Ad platforms and the DSP', connectorId: 'CON-014' },
  'meta-ads': { id: 'meta-ads', name: 'Meta Ads', kind: 'Ad platform', connectorId: 'CON-007' },
  'google-ads': { id: 'google-ads', name: 'Google Ads', kind: 'Ad platform', connectorId: 'CON-008' },
  'server-side-tracking': { id: 'server-side-tracking', name: 'Server-side tracking', kind: 'Conversion tracking', connectorId: 'CON-018' },
  qualtrics: { id: 'qualtrics', name: 'Qualtrics', kind: 'Survey platform', connectorId: 'CON-010' },
  surveymonkey: { id: 'surveymonkey', name: 'SurveyMonkey', kind: 'Survey platform', connectorId: 'CON-020' },
  salesforce: { id: 'salesforce', name: 'Salesforce', kind: 'CRM', connectorId: 'CON-001' },
  'tag-manager': { id: 'tag-manager', name: 'Tag manager', kind: 'Web and app event collection', connectorId: 'CON-002' },
  storefront: { id: 'storefront', name: 'Storefront', kind: 'Commerce platform', connectorId: 'CON-003' },
  loyalty: { id: 'loyalty', name: 'Loyalty platform', kind: 'Loyalty and subscriptions', connectorId: 'CON-004' },
  'consent-platform': { id: 'consent-platform', name: 'Consent platform', kind: 'Consent management', connectorId: 'CON-005' },
  'journey-platform': { id: 'journey-platform', name: 'Adobe Journey Optimizer', kind: 'Marketing automation', connectorId: 'CON-006' },
  snowflake: { id: 'snowflake', name: 'Snowflake', kind: 'Data warehouse', connectorId: 'CON-011' },
  klue: { id: 'klue', name: 'Klue', kind: 'Competitive intelligence', connectorId: 'CON-021' },
  crayon: { id: 'crayon', name: 'Crayon', kind: 'Competitive intelligence', connectorId: 'CON-022' },
  'market-data': { id: 'market-data', name: 'Market data providers', kind: 'Syndicated and analyst research', connectorId: 'CON-013' },
  listening: { id: 'listening', name: 'Social listening platform', kind: 'Social listening', connectorId: 'CON-024' },
  'social-networks': { id: 'social-networks', name: 'Social networks', kind: 'Social platforms', connectorId: 'CON-025' },
  'brand-tracker': { id: 'brand-tracker', name: 'Brand tracking provider', kind: 'Research agency', connectorId: 'CON-023' },
  'web-analytics': { id: 'web-analytics', name: 'Web analytics', kind: 'Site performance', connectorId: 'CON-019' },
  'delivery-endpoints': { id: 'delivery-endpoints', name: 'Web and app channels', kind: 'Content delivery endpoints', connectorId: 'CON-027' },
  contentful: { id: 'contentful', name: 'Contentful', kind: 'Headless content platform', connectorId: 'CON-026' },
  'machine-translation': { id: 'machine-translation', name: 'Machine translation', kind: 'Translation engine', connectorId: 'CON-028' },
  'channel-partners': { id: 'channel-partners', name: 'Channel partners and agencies', kind: 'CSV uploads and API feeds', connectorId: 'CON-017' },
  'retailer-portals': { id: 'retailer-portals', name: 'Retailer portals', kind: 'Retail media and retail sales', connectorId: 'CON-015' },
  'product-catalogue': { id: 'product-catalogue', name: 'Product catalogue', kind: 'Product information system', connectorId: 'CON-029' },
  workday: { id: 'workday', name: 'Workday', kind: 'HR system', connectorId: 'CON-030' },
  'retail-crm': { id: 'retail-crm', name: 'CRM (retail accounts)', kind: 'Retailer and distributor account management', connectorId: 'CON-016' },
};

/**
 * MKT-004. A company that sells through retailers reads competitor moves and share from
 * retail measurement, not from the B2B intelligence tools, so the two feeds carry those
 * names there (the same words the competitor feed prints, market.ts `feedProviderLabel`).
 */
export const PACK_TOOL_NAMES: Readonly<Partial<Record<string, Partial<Record<ToolId, Pick<ExternalTool, 'name' | 'kind'>>>>>> = {
  cpg: {
    klue: { name: 'Retail measurement panel (fictional)', kind: 'Consumer competitive intelligence' },
    crayon: { name: 'Retail audit panel (fictional)', kind: 'Consumer competitive intelligence' },
  },
};

/** The tool as the running company names it. */
export function toolFor(id: ToolId, pack: string): ExternalTool {
  const own = PACK_TOOL_NAMES[pack]?.[id];
  return own ? { ...EXTERNAL_TOOLS[id], ...own } : EXTERNAL_TOOLS[id];
}

export const MODULES: Record<ModuleId, ModuleInfo> = {
  'M1.1': { id: 'M1.1', name: 'Strategy and Goal Cascade', route: '/strategy', navKey: 'strategy' },
  'M1.2': { id: 'M1.2', name: 'Resource Planning', route: '/planning', navKey: 'planning' },
  'M2.1': { id: 'M2.1', name: 'Customer Research', route: '/research', navKey: 'research' },
  'M2.2': { id: 'M2.2', name: 'Customer Data and CDP', route: '/customers', navKey: 'customers' },
  'M2.3': { id: 'M2.3', name: 'Targeting and ABM', route: '/accounts', navKey: 'accounts' },
  'M3.1': { id: 'M3.1', name: 'Market Intelligence', route: '/market', navKey: 'market' },
  'M3.2': { id: 'M3.2', name: 'Segmentation and Positioning', route: '/stp', navKey: 'stp' },
  'M3.3': { id: 'M3.3', name: 'Behaviour and Personas', route: '/personas', navKey: 'personas' },
  'M3.4': { id: 'M3.4', name: 'Social Listening', route: '/listening', navKey: 'listening' },
  'M4.1': { id: 'M4.1', name: 'Brand Architecture', route: '/architecture', navKey: 'architecture' },
  'M4.2': { id: 'M4.2', name: 'Guardrails and Brand Health', route: '/guardrails', navKey: 'guardrails' },
  'M5.1': { id: 'M5.1', name: 'Channel Strategy', route: '/channels', navKey: 'channels' },
  'M5.2': { id: 'M5.2', name: 'Journey Orchestration', route: '/orchestration', navKey: 'orchestration' },
  'M5.3': { id: 'M5.3', name: 'Channel Connectors', route: '/connectors', navKey: 'connectors' },
  'M6.1': { id: 'M6.1', name: 'Briefs and Testing', route: '/creative', navKey: 'creative' },
  'M6.2': { id: 'M6.2', name: 'Headless Content', route: '/dxp', navKey: 'dxp' },
  'M6.3': { id: 'M6.3', name: 'Asset Operations', route: '/dam', navKey: 'dam' },
  'M6.4': { id: 'M6.4', name: 'Localization', route: '/localization', navKey: 'localization' },
  'M7.1': { id: 'M7.1', name: 'Campaign Execution', route: '/execution', navKey: 'execution' },
  'M7.2': { id: 'M7.2', name: 'Lifecycle Automation', route: '/automation', navKey: 'automation' },
  'M7.3': { id: 'M7.3', name: 'AdTech', route: '/adtech', navKey: 'adtech' },
  'M7.4': { id: 'M7.4', name: 'Social Publishing', route: '/social', navKey: 'social' },
  'M7.5': { id: 'M7.5', name: 'Commerce Connectors', route: '/commerce', navKey: 'commerce' },
  'M8.1': { id: 'M8.1', name: 'Attribution and MMM', route: '/attribution', navKey: 'attribution' },
  'M8.2': { id: 'M8.2', name: 'Incrementality', route: '/experiments', navKey: 'experiments' },
  'M8.3': { id: 'M8.3', name: 'Scorecard', route: '/scorecard', navKey: 'scorecard' },
  'M9.1': { id: 'M9.1', name: 'Personalization', route: '/personalization', navKey: 'personalization' },
  'M9.2': { id: 'M9.2', name: 'Program Review', route: '/programs', navKey: 'programs' },
  'M9.3': { id: 'M9.3', name: 'Learning Base', route: '/learning', navKey: 'learning' },
  X1: { id: 'X1', name: 'Privacy and Consent', route: '/privacy', navKey: 'privacy' },
  X2: { id: 'X2', name: 'AI Context Layer', route: '/ai-context', navKey: 'aicontext' },
  X3: { id: 'X3', name: 'Approvals and Governance', route: '/approval-governance', navKey: 'approvalgov' },
  X4: { id: 'X4', name: 'Roles, Views and Privileges', route: '/access', navKey: 'access' },
  X5: { id: 'X5', name: 'Partners and Agencies', route: '/agencies', navKey: 'agencies' },
  X6: { id: 'X6', name: 'People and Capability', route: '/people', navKey: 'people' },
  X7: { id: 'X7', name: 'Integrations', route: '/integrations', navKey: 'integrations' },
  X8: { id: 'X8', name: 'Budget Governance', route: '/finance', navKey: 'finance' },
};
