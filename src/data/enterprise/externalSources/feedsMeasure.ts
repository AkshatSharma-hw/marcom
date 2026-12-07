/**
 * Incoming data for M7.4, M7.5, M8.1, M8.2, M8.3 and M9.1.
 *
 * M9.2 and M9.3 have none: a program's actual results, budget and pool entries are
 * typed into the register and the local ledger, test results come from M8.2, and
 * reviews, stop records and playbooks are written on the page.
 *
 * M8.1 reads its touchpoints, conversions, pipeline, sales and spend from other
 * modules (M2.3, M5.1, M5.3, M7.3, M7.5), so only what no module holds is a feed here.
 */

import type { InboundFeed } from './types';

export const MEASURE_FEEDS = [
  /* M7.4 Social publishing */
  {
    id: 'm7.4-social-inbox',
    module: 'M7.4',
    tool: 'social-networks',
    data: ['Comments and direct messages from every channel'],
    shownIn: ['Inbox'],
    spec: 'FR-7.4.03',
  },
  {
    id: 'm7.4-social-engagement',
    module: 'M7.4',
    tool: 'social-networks',
    data: ['Reach and engagements of published posts'],
    shownIn: ['Engagement report'],
    spec: 'FR-7.4.05',
  },
  {
    id: 'm7.4-account-followers',
    module: 'M7.4',
    tool: 'social-networks',
    data: ['Followers per account at the last sync'],
    shownIn: ['Accounts'],
  },
  {
    id: 'm7.4-community-members',
    module: 'M7.4',
    tool: 'social-networks',
    data: ['Community members and their 30-day activity'],
    shownIn: ['Accounts'],
  },

  /* M7.5 Commerce connectors: feed status */
  {
    id: 'm7.5-storefront-status',
    module: 'M7.5',
    tool: 'storefront',
    data: ['Storefront sync status and row counts'],
    shownIn: ['Connector status'],
    spec: 'FR-7.5.01',
  },
  {
    id: 'm7.5-retailer-status',
    module: 'M7.5',
    tool: 'retailer-portals',
    data: ['Retailer and marketplace sync status and row counts'],
    shownIn: ['Connector status'],
    spec: 'FR-7.5.01',
  },
  {
    id: 'm7.5-partner-status',
    module: 'M7.5',
    tool: 'channel-partners',
    data: ['Partner order sync status and row counts'],
    shownIn: ['Connector status'],
    spec: 'FR-7.5.01',
  },
  {
    id: 'm7.5-crm-status',
    module: 'M7.5',
    tool: 'salesforce',
    data: ['CRM order sync status and row counts'],
    shownIn: ['Connector status'],
    spec: 'FR-7.5.01',
  },
  /* M7.5: reported sales against the warehouse */
  {
    id: 'm7.5-retailer-sales',
    module: 'M7.5',
    tool: 'retailer-portals',
    data: ['Weekly sales as each retailer and marketplace reports them'],
    shownIn: ['Reconciliation'],
    spec: 'FR-7.5.03',
  },
  {
    id: 'm7.5-partner-sales',
    module: 'M7.5',
    tool: 'channel-partners',
    data: ['Weekly sales as channel partners report them'],
    shownIn: ['Reconciliation'],
    spec: 'FR-7.5.03',
  },
  {
    id: 'm7.5-crm-sales',
    module: 'M7.5',
    tool: 'salesforce',
    data: ['Weekly sales from CRM orders'],
    shownIn: ['Reconciliation'],
    spec: 'FR-7.5.03',
  },
  {
    id: 'm7.5-warehouse-sales',
    module: 'M7.5',
    tool: 'snowflake',
    data: ['Warehouse sales by week and source (the book of record)'],
    shownIn: ['Reconciliation'],
    spec: 'FR-7.5.03',
  },
  /* M7.5: catalogue and events */
  {
    id: 'm7.5-catalogue',
    module: 'M7.5',
    tool: 'product-catalogue',
    data: ['Offers with price and stock'],
    shownIn: ['Product feeds'],
    spec: 'FR-7.5.02',
  },
  {
    id: 'm7.5-checkout-events',
    module: 'M7.5',
    tool: 'storefront',
    data: ['Cart and checkout events with 7-day volumes'],
    shownIn: ['Checkout events'],
    spec: 'FR-7.5.04',
  },
  {
    id: 'm7.5-partner-events',
    module: 'M7.5',
    tool: 'channel-partners',
    data: ['Partner portal order events with 7-day volumes'],
    shownIn: ['Partner order events'],
    spec: 'FR-7.5.04',
  },
  /* M7.5: orders */
  {
    id: 'm7.5-storefront-purchases',
    module: 'M7.5',
    tool: 'storefront',
    data: ['Storefront purchases per person'],
    shownIn: ['Purchase history'],
  },
  {
    id: 'm7.5-retail-purchases',
    module: 'M7.5',
    tool: 'retailer-portals',
    data: ['Retailer and marketplace purchases per person'],
    shownIn: ['Purchase history'],
  },
  {
    id: 'm7.5-partner-orders',
    module: 'M7.5',
    tool: 'channel-partners',
    data: ['Partner orders per account'],
    shownIn: ['Partner orders'],
  },
  {
    id: 'm7.5-crm-orders',
    module: 'M7.5',
    tool: 'salesforce',
    data: ['CRM orders per account'],
    shownIn: ['Partner orders'],
  },

  /* M8.1 Attribution and MMM */
  {
    id: 'm8.1-sales-history',
    module: 'M8.1',
    tool: 'snowflake',
    data: ['Weekly sales and price history from before the weeks Commerce holds'],
    shownIn: ['MMM run'],
    spec: 'FR-8.1.03',
  },
  {
    id: 'm8.1-distribution',
    module: 'M8.1',
    tool: 'market-data',
    data: ['Weekly distribution (share of outlets or partners carrying the product)'],
    shownIn: ['MMM run', 'Forecast'],
    spec: 'FR-8.1.03',
  },
  /* ATTR-008: digital conversions come from web analytics and the tag manager. */
  {
    id: 'm8.1-web-analytics',
    module: 'M8.1',
    tool: 'web-analytics',
    data: ['Web analytics (sessions, conversions)'],
    shownIn: ['Models'],
  },
  {
    id: 'm8.1-tag-manager',
    module: 'M8.1',
    tool: 'tag-manager',
    data: ['Tagged web and app conversion events'],
    shownIn: ['Models'],
  },

  /* M8.2 Incrementality */
  {
    id: 'm8.2-live-exposure',
    module: 'M8.2',
    tool: 'tag-manager',
    data: ['Exposures per arm', 'Key measure events (both arms pooled)'],
    shownIn: ['Live monitor'],
    spec: 'FR-8.2.03',
  },
  {
    id: 'm8.2-arm-results',
    module: 'M8.2',
    tool: 'tag-manager',
    data: ['Exposures and conversions per arm'],
    shownIn: ['Results'],
    spec: 'FR-8.2.04',
  },

  /* M8.3 Scorecard */
  {
    id: 'm8.3-kpi-results',
    module: 'M8.3',
    tool: 'snowflake',
    data: ['KPI results on each scheduled refresh'],
    shownIn: ['Scorecard', 'Tiles', 'Brand comparison'],
    spec: 'FR-8.3.05',
  },
  {
    id: 'm8.3-refresh-runs',
    module: 'M8.3',
    tool: 'snowflake',
    data: ['Refresh runs with the records each one loaded'],
    shownIn: ['Refresh log'],
    spec: 'FR-8.3.05',
  },

  /* M9.1 Personalization */
  {
    id: 'm9.1-variant-events',
    module: 'M9.1',
    tool: 'tag-manager',
    data: ['Exposures and conversions per variant'],
    shownIn: ['Bandit tests', 'Lift report'],
    spec: 'FR-9.1.04',
  },
] as const satisfies readonly InboundFeed[];
