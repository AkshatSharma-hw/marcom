/**
 * XC-008. Where each role lands, and what the top of that page shows it: "Waiting on me"
 * (the items whose current step names the person, oldest first) and four or five driver
 * tiles, the levers that role pulls, each with its value, its target or threshold and a
 * link to the list behind it. The outcome KPIs a page already shows move below them.
 *
 * `homeRouteOf` (rbac.ts) reads `route` here. A route the role's module rules do not open
 * is not forced: the role keeps the landing its rights give it and the home header shows
 * there (the VPs and the Regional Retail Manager hold no Command center right, so they
 * land on Strategy & goals and Planning with their home on top). A role with no entry
 * keeps today's landing and no home header.
 *
 * Kept free of runtime imports: rbac.ts reads this at module load. The values are read by
 * src/data/selectors/homeDrivers.ts, one function per `DriverKey`.
 */

import type { AppRole } from '@/data/types';

export type DriverKey =
  /* Approvals and owned work (approvalCounts.ts, ownedWork.ts) */
  | 'waitingOnMe'
  | 'awaitingMyDecision'
  | 'approvalsOpen'
  | 'approvalsPastSla'
  | 'approvalsBlockingLaunch'
  | 'myTasks'
  /* Campaigns and KPIs (metricSelectors, kpiStatus.ts) */
  | 'campaignsAtRisk'
  | 'activitiesDue14'
  | 'kpisOffTrack'
  | 'kpisOnTrack'
  | 'brandHealth'
  /* Claims and guardrails */
  | 'claimsAwaitingReview'
  | 'claimRequestsInReview'
  | 'claimsExpiring90'
  | 'assetsClaimConflicts'
  | 'brandsWithoutCard'
  | 'assetsBlocked'
  | 'trackerMovesOutside'
  /* Content and localization */
  | 'itemsInRework'
  | 'awaitingLocalization'
  | 'localizationDueThisWeek'
  /* Internal communications */
  | 'internalInFlight'
  | 'employeeReach'
  | 'readRate'
  /* Accounts and trade */
  | 'overdueMilestones'
  | 'listingsAgreed'
  | 'openTradeTerms'
  | 'nextCustomerReview'
  | 'planReviewsOverdue'
  | 'openPlayTasks'
  | 'negativeRetailerTerms'
  | 'audienceSyncsFailed'
  | 'distributorCoverage'
  | 'distributorStock'
  | 'distributorOrders'
  | 'distributorSchemes'
  | 'distributorPayment'
  | 'numericDistribution'
  | 'sellThrough'
  | 'tradeSpendRate'
  | 'tradeSpendVsBudget'
  | 'retailerSales'
  | 'promoCompliance'
  | 'promotionsNext30'
  | 'listingStatus'
  | 'retailerFeedHealth'
  /* Stores */
  | 'assignedStores'
  | 'storeChecklistOpen'
  | 'storeActivation'
  | 'displayWorkOpen'
  | 'storeSalesVsTarget'
  | 'outOfStockRate'
  | 'samplingContacts'
  /* Customers */
  | 'openCases'
  | 'optOutsToProcess'
  | 'consentedCustomers'
  /* Events */
  | 'upcomingTradeEvents'
  | 'eventBudget'
  | 'runOfShowOpen'
  | 'ordersAtEvents'
  /* Assets */
  | 'assetsInIntake'
  | 'assetsAwaitingApproval'
  | 'assetsSentBack'
  | 'assetsExpiring60'
  | 'assetsMissingLicence'
  | 'assetsMissingCaptions'
  | 'posKitsExpiring30'
  /* Paid media */
  | 'linesOffPace'
  | 'linesAtFrequencyCap'
  | 'bidsNearGuardrail'
  | 'pausedLines'
  | 'mediaSpendVsPlan'
  | 'conversions'
  | 'costPerConversion'
  | 'shareOfSearch'
  | 'dxpEntries'
  /* Social */
  | 'postsAwaitingMyApproval'
  | 'postsDueToday'
  | 'inboxNearTarget'
  | 'inboxPastTarget'
  | 'disclosuresAwaitingLegal'
  | 'negativeShare7d'
  | 'myDrafts'
  | 'sentBackToMe'
  | 'alertsOverThreshold'
  /* PR */
  | 'escalationsAwaiting'
  | 'releasesPendingApproval'
  | 'mediaInteractionsMonth'
  /* AI context */
  | 'refusalRate'
  | 'claimsAnswersBlocked'
  | 'outputsAwaitingReview'
  | 'flagsUnread'
  /* Finance and the Chief Executive */
  | 'linesAwaitingFinance'
  | 'invoicesAboveTolerance'
  | 'movesWaiting'
  | 'spendVsPlan'
  | 'totalChangesWaiting'
  | 'accessRequestsWaiting';

export interface DriverTileSpec {
  key: DriverKey;
  label: string;
  /** The list behind the number. */
  href: string;
  /**
   * The threshold the number is read against: above it the tile turns amber. Counts of
   * work waiting take 0 (anything waiting is worth a look); a rate names its own.
   */
  threshold?: number;
}

export interface HomeSpec {
  /** Where the role lands, when its module rules open it. */
  route: string;
  drivers: readonly DriverTileSpec[];
  /** For a role outside the structure: whose home it takes ("Key Account Executive"). */
  basedOn?: string;
}

const d = (key: DriverKey, label: string, href: string, threshold?: number): DriverTileSpec => ({ key, label, href, threshold });

/* Shared rows, so two roles taking one home read the same tiles. */
const KEY_ACCOUNT: readonly DriverTileSpec[] = [
  d('overdueMilestones', 'Overdue account-plan milestones', '/accounts', 0),
  d('listingsAgreed', 'Listings agreed vs planned', '/accounts'),
  d('promoCompliance', 'Promotions agreed vs planned', '/accounts'),
  d('openTradeTerms', 'Open trade terms', '/accounts', 0),
  d('nextCustomerReview', 'Next customer review', '/accounts'),
];

const REGIONAL_RETAIL: readonly DriverTileSpec[] = [
  d('sellThrough', 'Sell-through', '/accounts'),
  d('numericDistribution', 'Numeric distribution', '/accounts'),
  d('promoCompliance', 'Promo compliance', '/accounts'),
  d('storeActivation', 'Store activation', '/execution?tab=stores'),
];

const TRADE: readonly DriverTileSpec[] = [
  d('tradeSpendVsBudget', 'Trade spend vs trade budget', '/accounts'),
  d('promotionsNext30', 'Retailer promotions, next 30 days', '/calendar'),
  d('listingStatus', 'Listing status by account', '/accounts'),
  d('retailerFeedHealth', 'Retailer feeds failing', '/connectors', 0),
];

const STORE: readonly DriverTileSpec[] = [
  d('storeChecklistOpen', 'Store checklists open', '/execution?tab=stores', 0),
  d('assignedStores', 'Assigned stores', '/execution?tab=stores'),
  d('promoCompliance', 'Promotion compliance', '/accounts'),
  d('displayWorkOpen', 'Display work open', '/execution?tab=stores', 0),
  d('storeSalesVsTarget', 'Store sales vs target', '/performance'),
];

const EVENTS: readonly DriverTileSpec[] = [
  d('upcomingTradeEvents', 'Upcoming trade events', '/events'),
  d('eventBudget', 'Event budget committed vs planned', '/events'),
  d('runOfShowOpen', 'Run-of-show items open', '/events', 0),
  d('ordersAtEvents', 'Retailer orders taken at events', '/events'),
];

const ASSET_MAKER: readonly DriverTileSpec[] = [
  d('assetsExpiring60', 'Expiring in 60 days', '/dam', 0),
  d('assetsSentBack', 'Sent back with reason', '/dam', 0),
  d('assetsMissingLicence', 'Missing licences', '/dam', 0),
  d('assetsMissingCaptions', 'Missing captions', '/dam'),
];

export const HOME_OF: Readonly<Partial<Record<AppRole, HomeSpec>>> = {
  /* Head of Brand and the one-brand Brand Managers: the scope does the rest. */
  'Brand Manager': {
    route: '/dashboard',
    drivers: [
      d('campaignsAtRisk', 'Campaigns at risk', '/campaigns', 0),
      d('activitiesDue14', 'Activities due in 14 days', '/calendar'),
      d('approvalsOpen', 'Approvals open on my brands', '/approvals'),
      d('kpisOffTrack', 'KPIs at risk or off track', '/performance', 0),
      d('brandHealth', 'Brand health index', '/guardrails'),
    ],
  },
  'Campaign Manager': {
    route: '/dashboard',
    drivers: [
      d('campaignsAtRisk', 'Campaigns at risk', '/campaigns', 0),
      d('activitiesDue14', 'Activities due in 14 days', '/calendar'),
      d('approvalsBlockingLaunch', 'Approvals blocking launch', '/approvals', 0),
      d('myTasks', 'My open tasks', '/execution?tab=board'),
    ],
  },
  'Legal/Compliance Reviewer': {
    route: '/dashboard',
    drivers: [
      d('claimsAwaitingReview', 'Claims awaiting review', '/guardrails', 0),
      d('claimRequestsInReview', 'Claim requests in review', '/guardrails', 0),
      d('claimsExpiring90', 'Claims expiring in 90 days', '/guardrails', 0),
      d('assetsClaimConflicts', 'Assets with claim conflicts', '/dam', 0),
      d('approvalsPastSla', 'Approvals past SLA', '/approvals', 0),
    ],
  },
  'Content Manager': {
    route: '/dashboard',
    drivers: [
      d('itemsInRework', 'Items in rework', '/content', 0),
      d('approvalsPastSla', 'Past SLA', '/approvals', 0),
      d('awaitingLocalization', 'Awaiting localization', '/localization'),
      d('awaitingMyDecision', 'Awaiting my decision', '/approvals', 0),
    ],
  },
  'Internal Comms Manager': {
    route: '/dashboard',
    drivers: [
      d('internalInFlight', 'Employee messages in flight', '/communications'),
      d('employeeReach', 'Employee reach', '/communications'),
      d('readRate', 'Read rate', '/communications'),
      d('awaitingMyDecision', 'Awaiting my decision', '/approvals', 0),
    ],
  },
  'Account Executive': { route: '/dashboard', drivers: KEY_ACCOUNT },
  'Sales Executive': { route: '/dashboard', drivers: KEY_ACCOUNT, basedOn: 'Key Account Executive' },
  'Customer Success Manager': {
    route: '/dashboard',
    drivers: [
      d('planReviewsOverdue', 'Account plan reviews overdue', '/accounts', 0),
      d('openPlayTasks', 'Open play tasks on my accounts', '/accounts', 0),
      d('negativeRetailerTerms', 'Negative retailer-terms posts this week', '/listening'),
      d('audienceSyncsFailed', 'Audience syncs failed', '/customers', 0),
    ],
  },
  /* XC-008, decided: the Regional Retail Manager and the VPs hold no Command center right, so
     they keep their own landing page and their home sits on top of it there. */
  'Regional Retail Manager': { route: '/planning', drivers: REGIONAL_RETAIL },
  'Regional Marketing Lead': {
    route: '/dashboard',
    drivers: [...REGIONAL_RETAIL, d('localizationDueThisWeek', 'Localization tasks due this week', '/localization', 0)],
    basedOn: 'Regional Retail Manager',
  },
  'Trade Marketing Specialist': { route: '/channels', drivers: TRADE },
  'Trade Marketer': { route: '/dashboard', drivers: TRADE, basedOn: 'Trade Marketing Specialist' },
  'Store Manager': { route: '/performance', drivers: STORE },
  'Field and Store Team': { route: '/dashboard', drivers: STORE, basedOn: 'Store Manager' },
  'Finance Analyst': {
    route: '/finance',
    drivers: [
      d('linesAwaitingFinance', 'Lines awaiting finance', '/finance', 0),
      d('invoicesAboveTolerance', 'Invoices above tolerance', '/finance?tab=spend', 0),
      d('movesWaiting', 'Moves waiting', '/finance?tab=reallocation', 0),
      d('spendVsPlan', 'Spend vs plan', '/budget'),
    ],
  },
  Executive: {
    route: '/dashboard',
    drivers: [
      d('kpisOnTrack', 'KPIs on track', '/reports'),
      d('movesWaiting', 'Budget moves waiting', '/finance?tab=reallocation', 0),
      d('totalChangesWaiting', 'Total changes waiting', '/finance?tab=total', 0),
      d('accessRequestsWaiting', 'Access requests waiting', '/access?tab=requests', 0),
      d('approvalsPastSla', 'Approvals past SLA', '/approvals', 0),
    ],
  },
  'VP of Brand': {
    route: '/strategy',
    drivers: [
      d('waitingOnMe', 'Waiting for my signature', '/approvals', 0),
      d('assetsBlocked', 'Assets blocked', '/dam', 0),
      d('brandsWithoutCard', 'Brands without a complete card', '/architecture', 0),
      d('trackerMovesOutside', 'Tracker moves outside the interval', '/guardrails'),
      d('brandHealth', 'Brand health index', '/guardrails'),
    ],
  },
  'VP of Digital Marketing': {
    route: '/strategy',
    drivers: [
      d('mediaSpendVsPlan', 'Media spend vs plan', '/adtech'),
      d('costPerConversion', 'Conversions and cost per conversion', '/adtech'),
      d('shareOfSearch', 'Share of search', '/performance'),
      d('dxpEntries', 'Content entries live / waiting on review', '/dxp'),
      d('postsAwaitingMyApproval', 'Social posts awaiting approval', '/social', 0),
    ],
  },
  'VP of Retail': {
    route: '/strategy',
    drivers: [
      d('numericDistribution', 'Numeric distribution', '/accounts'),
      d('sellThrough', 'Retail sell-through', '/accounts'),
      d('tradeSpendRate', 'Trade-spend rate', '/performance'),
      d('retailerSales', 'Retailer sales', '/connectors'),
      d('promoCompliance', 'Promo compliance', '/accounts'),
    ],
  },
  'Customer Relationship Specialist': {
    route: '/customers',
    drivers: [
      d('openCases', 'Open cases and complaints', '/customers', 0),
      d('optOutsToProcess', 'Opt-outs to process', '/privacy', 0),
      d('consentedCustomers', 'Customers with contact consent', '/customers'),
    ],
  },
  'Distributor Account Lead': {
    route: '/accounts',
    drivers: [
      d('distributorCoverage', 'Coverage', '/accounts'),
      d('distributorStock', 'Stock', '/accounts'),
      d('distributorOrders', 'Orders, latest month', '/accounts'),
      d('distributorSchemes', 'Schemes open', '/accounts'),
      d('distributorPayment', 'Payment status', '/accounts'),
    ],
  },
  'Store Marketing Manager': {
    route: '/execution',
    drivers: [
      d('assignedStores', 'My stores', '/execution?tab=stores'),
      d('storeChecklistOpen', 'Store checklists open', '/execution?tab=stores', 0),
      d('activitiesDue14', 'Activities due in 14 days', '/calendar'),
      d('myTasks', 'My open tasks', '/execution?tab=board'),
    ],
  },
  'Visual Merchandiser': {
    route: '/execution',
    drivers: [
      d('displayWorkOpen', 'Display work open', '/execution?tab=stores', 0),
      d('assignedStores', 'Stores in my area', '/execution?tab=stores'),
      d('myTasks', 'My open tasks', '/execution?tab=board'),
    ],
  },
  'Assistant Brand Manager': {
    route: '/execution',
    drivers: [
      d('myTasks', 'My open tasks', '/execution?tab=board'),
      d('activitiesDue14', 'Activities due in 14 days', '/calendar'),
      d('campaignsAtRisk', 'Campaigns at risk', '/campaigns', 0),
    ],
  },
  'Event Executive': { route: '/events', drivers: EVENTS },
  /* Meridian's "Trade Events Manager". */
  'Corporate Event Manager': { route: '/events', drivers: EVENTS },
  'Graphic Designer': { route: '/dam', drivers: [d('assetsInIntake', 'My assets in intake', '/dam'), ...ASSET_MAKER] },
  'Multimedia Specialist': { route: '/dam', drivers: ASSET_MAKER },
  'POS Material Designer': {
    route: '/dam',
    drivers: [
      d('assetsInIntake', 'Pieces in intake', '/dam'),
      d('assetsAwaitingApproval', 'Awaiting Creative Lead / VP of Brand', '/dam', 0),
      d('posKitsExpiring30', 'Approved POS kits expiring in 30 days', '/dam', 0),
      d('assetsExpiring60', 'Expiring in 60 days', '/dam', 0),
      d('assetsSentBack', 'Sent back with reason', '/dam', 0),
    ],
  },
  'Media Buyer': {
    route: '/adtech',
    drivers: [
      d('linesOffPace', 'Lines off pace', '/adtech', 0),
      d('linesAtFrequencyCap', 'Lines at frequency cap', '/adtech', 0),
      d('bidsNearGuardrail', 'Bids within 10% of guardrail', '/adtech', 0),
      d('pausedLines', 'Paused lines', '/adtech', 0),
    ],
  },
  'Social Media Manager': {
    route: '/social',
    drivers: [
      d('postsAwaitingMyApproval', 'Posts awaiting my approval', '/social', 0),
      d('postsDueToday', 'Posts due today', '/social'),
      d('inboxNearTarget', 'Inbox items near response target', '/social?tab=inbox', 0),
      d('disclosuresAwaitingLegal', 'Disclosures awaiting legal', '/social', 0),
      d('negativeShare7d', 'Negative share (7 days)', '/social?tab=inbox', 20),
    ],
  },
  'Social Media Specialist': {
    route: '/social',
    drivers: [
      d('myDrafts', 'My drafts', '/social'),
      d('sentBackToMe', 'Sent back to me', '/social', 0),
      d('inboxPastTarget', 'Inbox items past response target', '/social?tab=inbox', 0),
      d('alertsOverThreshold', 'Alerts over threshold', '/listening', 0),
    ],
  },
  'Content Strategist / Copywriter': {
    route: '/social',
    drivers: [d('sentBackToMe', 'Sent back to me', '/social', 0), d('myDrafts', 'My drafts', '/social')],
  },
  'PR Lead / Corporate Communications Manager': {
    route: '/pr',
    drivers: [
      d('escalationsAwaiting', 'Escalations awaiting response', '/listening?tab=escalations', 0),
      d('releasesPendingApproval', 'Releases pending approval', '/content', 0),
      d('mediaInteractionsMonth', 'Media interactions this month', '/pr'),
    ],
  },
  'AI Ops Lead': {
    route: '/ai-context',
    drivers: [
      d('refusalRate', 'Refusal rate (7 days)', '/ai-context'),
      d('claimsAnswersBlocked', 'Claims answers blocked', '/ai-context', 0),
      d('outputsAwaitingReview', 'Outputs awaiting review', '/ai-context', 0),
      d('flagsUnread', 'Flags unread', '/ai-context', 0),
    ],
  },
};

export const homeSpecOf = (role: AppRole): HomeSpec | undefined => HOME_OF[role];
