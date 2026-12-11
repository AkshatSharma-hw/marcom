/**
 * Every place data comes into the app from an outside tool. Pages label each one
 * with `ExternalDataLabel` (on the panel where it shows) and `ExternalSourcesStrip`
 * (under the page header), and Integrations lists them all on its Incoming data tab.
 */

import { BRAND_FEEDS } from './feedsBrand';
import { CONTENT_FEEDS } from './feedsContent';
import { MEASURE_FEEDS } from './feedsMeasure';
import { PLATFORM_FEEDS } from './feedsPlatform';
import { STRATEGY_FEEDS } from './feedsStrategy';
import { EXTERNAL_TOOLS, MODULES, toolFor } from './tools';
import { MODULE_IDS, type ExternalTool, type InboundFeed, type ModuleId, type ToolId } from './types';
import { activeDemoPackId } from '@/lib/demoPack';

export { EXTERNAL_TOOLS, MODULES, toolFor } from './tools';
export { MODULE_IDS, TOOL_IDS } from './types';
export type { ExternalTool, InboundFeed, ModuleId, ModuleInfo, ToolId } from './types';

export const INBOUND_FEEDS = [
  ...STRATEGY_FEEDS,
  ...BRAND_FEEDS,
  ...CONTENT_FEEDS,
  ...MEASURE_FEEDS,
  ...PLATFORM_FEEDS,
] as const;

export type FeedId = (typeof INBOUND_FEEDS)[number]['id'];

const BY_ID = new Map<string, InboundFeed>(INBOUND_FEEDS.map((f) => [f.id, f]));

export function feedById(id: FeedId): InboundFeed {
  return BY_ID.get(id) as InboundFeed;
}

/** ACC-001. Whether a company receives this feed: some only reach the companies they name. */
export function feedReaches(feed: InboundFeed, pack: string = activeDemoPackId()): boolean {
  return (!feed.packs || feed.packs.includes(pack)) && !(feed.exceptPacks ?? []).includes(pack);
}

/** The feeds the running company receives. */
export function packFeeds(pack: string = activeDemoPackId()): InboundFeed[] {
  return (INBOUND_FEEDS as readonly InboundFeed[]).filter((f) => feedReaches(f, pack));
}

export function feedsOfModule(module: ModuleId, pack: string = activeDemoPackId()): InboundFeed[] {
  return packFeeds(pack).filter((f) => f.module === module);
}

export function toolOf(feed: InboundFeed, pack: string = activeDemoPackId()): ExternalTool {
  return toolFor(feed.tool, pack);
}

/** Feeds of one module grouped by tool, in first-seen order: one strip row per tool. */
export function feedsByTool(module: ModuleId, pack: string = activeDemoPackId()): { tool: ExternalTool; feeds: InboundFeed[] }[] {
  const groups = new Map<ToolId, InboundFeed[]>();
  for (const feed of feedsOfModule(module, pack)) {
    const list = groups.get(feed.tool) ?? [];
    list.push(feed);
    groups.set(feed.tool, list);
  }
  return [...groups.entries()].map(([tool, feeds]) => ({ tool: toolFor(tool, pack), feeds }));
}

/** Distinct items, in order, across feeds. */
export function dataOf(feeds: readonly InboundFeed[]): string[] {
  return [...new Set(feeds.flatMap((f) => f.data))];
}

export function shownInOf(feeds: readonly InboundFeed[]): string[] {
  return [...new Set(feeds.flatMap((f) => f.shownIn))];
}

/** One row per feed for the Incoming data overview, in module order. */
export interface IncomingRow {
  id: string;
  module: ModuleId;
  moduleName: string;
  route: string;
  navKey: string;
  tool: ExternalTool;
  data: readonly string[];
  shownIn: readonly string[];
  spec?: string;
  /** INTEG-003: the request and field list, when the feed records them. */
  request?: InboundFeed['request'];
  fields?: InboundFeed['fields'];
}

/** INTEG-003: what a feed's record leaves out reads so, never a guess. */
export const NOT_RECORDED = 'Not recorded';

/** "Query: … · Period: … · Filters: …", or "Not recorded" when the feed records none of them. */
export function feedRequestText(row: Pick<IncomingRow, 'request'>): string {
  const r = row.request;
  if (!r || (!r.query && !r.period && !r.filters)) return NOT_RECORDED;
  return [
    `Query: ${r.query ?? NOT_RECORDED}`,
    `Period: ${r.period ?? NOT_RECORDED}`,
    `Filters: ${r.filters ?? NOT_RECORDED}`,
  ].join(' · ');
}

/** The feed's field names, or "Not recorded". */
export function feedFieldsText(row: Pick<IncomingRow, 'fields'>): string {
  return row.fields && row.fields.length > 0 ? row.fields.join(', ') : NOT_RECORDED;
}

export function incomingRows(pack: string = activeDemoPackId()): IncomingRow[] {
  const order = new Map<string, number>(MODULE_IDS.map((m, i) => [m, i]));
  return packFeeds(pack)
    .sort((a, b) => (order.get(a.module) ?? 0) - (order.get(b.module) ?? 0))
    .map((f) => ({
      id: f.id,
      module: f.module,
      moduleName: MODULES[f.module].name,
      route: MODULES[f.module].route,
      navKey: MODULES[f.module].navKey,
      tool: toolFor(f.tool, pack),
      data: f.data,
      shownIn: f.shownIn,
      spec: 'spec' in f ? f.spec : undefined,
      request: f.request,
      fields: f.fields,
    }));
}

/** Modules no outside tool feeds. Their data is entered in the app or read from other modules. */
export function modulesWithoutFeeds(pack: string = activeDemoPackId()): ModuleId[] {
  const fed = new Set<string>(packFeeds(pack).map((f) => f.module));
  return MODULE_IDS.filter((m) => !fed.has(m));
}

/** Empty means the registry holds together. */
export function feedProblems(): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const feed of INBOUND_FEEDS as readonly InboundFeed[]) {
    if (seen.has(feed.id)) problems.push(`${feed.id}: duplicate id`);
    seen.add(feed.id);
    if (!feed.id.startsWith(`${feed.module.toLowerCase()}-`)) problems.push(`${feed.id}: id does not start with its module`);
    if (!EXTERNAL_TOOLS[feed.tool]) problems.push(`${feed.id}: unknown tool`);
    if (feed.data.length === 0) problems.push(`${feed.id}: no data named`);
    if (feed.shownIn.length === 0) problems.push(`${feed.id}: not shown anywhere`);
  }
  return problems;
}
