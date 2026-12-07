/**
 * Incoming data for M6.1, M6.2, M6.4, M7.2 and M7.3, checked against each page.
 *
 * M6.3 Asset operations and M7.1 Campaign execution have no feeds: everything they show
 * is typed into the app or read from other modules (claims from M4.2, campaigns from
 * M7.1, the SAP extract from M1.2).
 */

import type { InboundFeed } from './types';

export const CONTENT_FEEDS = [
  /* M6.1. No research panel is listed as a tool, so test results come from Qualtrics. */
  {
    id: 'm6.1-test-status',
    module: 'M6.1',
    tool: 'qualtrics',
    data: ['Fieldwork status for each launched test: running, or results in'],
    shownIn: ['Tests'],
    spec: 'FR-6.1.03',
  },
  {
    id: 'm6.1-test-results',
    module: 'M6.1',
    tool: 'qualtrics',
    data: ['Comprehension, distinctiveness and purchase intent for each concept', 'Respondents per concept'],
    shownIn: ['Results'],
    spec: 'FR-6.1.04',
  },
  {
    id: 'm6.1-positioning-results',
    module: 'M6.1',
    tool: 'qualtrics',
    data: ['Top-two-box share and respondents for each positioning statement tested'],
    shownIn: ['Positioning tests'],
    spec: 'FR-3.2.05',
  },
  {
    id: 'm6.2-delivery-status',
    module: 'M6.2',
    tool: 'delivery-endpoints',
    data: ['Response status for each delivery call to web and app'],
    shownIn: ['Delivery'],
    spec: 'FR-6.2.04',
  },
  {
    id: 'm6.2-web-vitals',
    module: 'M6.2',
    tool: 'web-analytics',
    data: ['Core Web Vitals (LCP, INP, CLS) for each page, day by day over the last 28 days'],
    shownIn: ['SEO and performance'],
    spec: 'FR-6.2.05',
  },
  /* M6.4. Contentful is not listed as a tool; its closest is the content delivery endpoints. */
  {
    id: 'm6.4-contentful-delivery',
    module: 'M6.4',
    tool: 'contentful',
    data: ['Delivery result for each locale version, with status code and entry reference', 'Last successful sync'],
    shownIn: ['Delivery', 'Editor'],
    spec: 'FR-6.4.05',
  },
  {
    id: 'm6.4-contentful-live',
    module: 'M6.4',
    tool: 'contentful',
    data: ['Which locale version is live in each market'],
    shownIn: ['Market status', 'Delivery', 'Editor'],
    spec: 'FR-6.4.04',
  },
  {
    id: 'm6.4-machine-draft',
    module: 'M6.4',
    tool: 'machine-translation',
    data: ['Machine draft text for the empty target fields'],
    shownIn: ['Editor'],
    spec: 'FR-6.4.02',
  },
  /* M7.2. Each trigger's event source is one of these four feeds. */
  {
    id: 'm7.2-tag-events',
    module: 'M7.2',
    tool: 'tag-manager',
    data: ['Sign-up, trial start, inactivity and demo request events'],
    shownIn: ['Triggers'],
    spec: 'FR-7.2.01',
  },
  {
    id: 'm7.2-storefront-events',
    module: 'M7.2',
    tool: 'storefront',
    data: ['Purchase and lapsed purchase events'],
    shownIn: ['Triggers'],
    spec: 'FR-7.2.01',
  },
  {
    id: 'm7.2-loyalty-events',
    module: 'M7.2',
    tool: 'loyalty',
    data: ['Subscription renewal due and cancellation events'],
    shownIn: ['Triggers'],
    spec: 'FR-7.2.01',
  },
  {
    id: 'm7.2-salesforce-mql-events',
    module: 'M7.2',
    tool: 'salesforce',
    data: ['MQL reached and score threshold events'],
    shownIn: ['Triggers'],
    spec: 'FR-7.2.01',
  },
  {
    id: 'm7.2-salesforce-responses',
    module: 'M7.2',
    tool: 'salesforce',
    data: ['Sales owner responses logged against each MQL, with the time'],
    shownIn: ['SLA'],
    spec: 'FR-7.2.03',
  },
  {
    id: 'm7.3-delivery',
    module: 'M7.3',
    tool: 'ad-platforms',
    data: ['Spend by line, each day', 'Impressions and clicks by line'],
    shownIn: ['Daily monitor'],
    spec: 'FR-7.3.04',
  },
  {
    id: 'm7.3-line-conversions',
    module: 'M7.3',
    tool: 'server-side-tracking',
    data: ['Conversions by line'],
    shownIn: ['Daily monitor'],
    spec: 'FR-7.3.04',
  },
  {
    id: 'm7.3-spend-to-date',
    module: 'M7.3',
    tool: 'ad-platforms',
    data: ['Delivered spend to date by line, which sets what is left on each channel'],
    shownIn: ['Budget set-up'],
    spec: 'FR-7.3.01',
  },
  {
    id: 'm7.3-meta-match-rate',
    module: 'M7.3',
    tool: 'meta-ads',
    data: ['Match rate after each audience upload', 'Upload result, or the reason it failed'],
    shownIn: ['Audience sync'],
    spec: 'FR-7.3.02',
  },
  {
    id: 'm7.3-google-match-rate',
    module: 'M7.3',
    tool: 'google-ads',
    data: ['Match rate after each audience upload', 'Upload result, or the reason it failed'],
    shownIn: ['Audience sync'],
    spec: 'FR-7.3.02',
  },
  {
    id: 'm7.3-conversions',
    module: 'M7.3',
    tool: 'server-side-tracking',
    data: ['Each conversion, with its value and click ID'],
    shownIn: ['Conversion return'],
    spec: 'FR-7.3.05',
  },
  {
    id: 'm7.3-product-feeds',
    module: 'M7.3',
    tool: 'product-catalogue',
    data: ['Offers in each product feed', 'Last feed sync'],
    shownIn: ['Product feeds'],
  },
  {
    id: 'm7.3-invoices',
    module: 'M7.3',
    tool: 'ad-platforms',
    data: ['Supplier invoices by line, with the billed amount and delivery period', 'Delivered spend to the invoice date'],
    shownIn: ['Invoices'],
  },
] as const satisfies readonly InboundFeed[];
