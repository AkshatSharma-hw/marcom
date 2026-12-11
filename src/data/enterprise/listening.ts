/**
 * M3.4 Social Listening: seed builders and every rule behind the page.
 *
 * No listening connector exists, so posts are generated. Each pack authors a
 * few short phrases per brand; shared frames per source turn those into post
 * text. Everything is keyed through `stableFraction`, so a pack always produces
 * the same posts. There is no randomness and no clock here: the demo clock is
 * `TODAY` and `DEMO_NOW_MS`.
 *
 * Membership is real, not tagged. A query owns whichever posts its include,
 * exclude and language filters match, so editing a query changes the dashboard,
 * the alerts and the weekly summary, and the volume preview is the same match
 * run over the 30-day sample.
 */

import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, DEMO_NOW_MS, TODAY } from '@/data/selectors/campaignSelectors';
import type { CrisisIncident, Notification, SeedDB, Stakeholder } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { fmtDate } from '@/lib/format';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { withOrgRights } from '@/lib/orgRoles';
import type { AppRole } from '@/lib/rbac';
import { getEnterpriseDB, type BusinessModel, type EnterpriseDB } from './index';
import { narrowestHolder } from './orgApproval';
import { watcherFor } from './crisis';
import { notifyEach } from '@/lib/notify';
import { stableFraction } from './strategy';
import { scopeLabelOf } from './scopeLabel';

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

export const LISTENING_WINDOW_DAYS = 30;
/** Days behind the current day that an alert compares against. */
export const ALERT_BASELINE_DAYS = 7;
/** Below this many posts in a day a rule stays quiet: too few to mean anything. */
export const MIN_ALERT_SAMPLE = 5;
/** FR-3.4.03: a test alert must arrive within five minutes. */
export const DELIVERY_TARGET_MINUTES = 5;
export const DEFAULT_RESPONSE_TARGET_MINUTES = 120;
/** How far one "simulate time passing" press moves an escalation's timer. */
export const SIMULATED_STEP_MINUTES = 30;
export const ROUTED_TEAM = 'Corporate communications';
export const SUMMARY_TOPIC_LIMIT = 5;
export const SUMMARY_EXAMPLES_PER_TOPIC = 2;
/** The value a persona cut uses where the source does not expose one. */
export const PERSONA_NOT_AVAILABLE = 'persona-not-available';
export const PERSONA_NOT_AVAILABLE_LABEL = 'Not available from source';

export const LISTENING_LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'de', label: 'German' },
  { code: 'fr', label: 'French' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ar', label: 'Arabic' },
] as const;
export type ListeningLanguage = (typeof LISTENING_LANGUAGES)[number]['code'];

export type ListeningChannelId =
  | 'social'
  | 'reviews'
  | 'forums'
  | 'video'
  | 'trade-press'
  | 'analyst-notes'
  | 'professional';

export interface ListeningChannel {
  id: ListeningChannelId;
  label: string;
  applies: 'B2B' | 'B2C' | 'both';
  /** SC: sentiment is cut by persona only where the source allows it. */
  exposesPersona: boolean;
}

export const LISTENING_CHANNELS: readonly ListeningChannel[] = [
  { id: 'social', label: 'Social', applies: 'both', exposesPersona: false },
  { id: 'forums', label: 'Forums', applies: 'both', exposesPersona: true },
  { id: 'reviews', label: 'Reviews', applies: 'B2C', exposesPersona: true },
  { id: 'video', label: 'Video', applies: 'B2C', exposesPersona: false },
  { id: 'trade-press', label: 'Trade press', applies: 'B2B', exposesPersona: false },
  { id: 'analyst-notes', label: 'Analyst notes', applies: 'B2B', exposesPersona: false },
  { id: 'professional', label: 'Professional networks', applies: 'B2B', exposesPersona: true },
];

export function channelLabel(id: string): string {
  return LISTENING_CHANNELS.find((c) => c.id === id)?.label ?? id;
}

/* ------------------------------------------------------------------ */
/* Records                                                             */
/* ------------------------------------------------------------------ */

export type QueryKind = 'brand' | 'competitor' | 'category';
export type Sentiment = 'positive' | 'neutral' | 'negative';
export const SENTIMENTS: readonly Sentiment[] = ['positive', 'neutral', 'negative'];

/** What a list needs to answer to the scope switcher. */
export interface ListeningScoped {
  brandIds: string[];
  businessUnitIds: string[];
  regionId?: string;
}

export interface ListeningQuery extends ListeningScoped {
  id: string;
  name: string;
  kind: QueryKind;
  /** Set on a brand query that follows one product (SC-03). */
  productId?: string;
  includeTerms: string[];
  excludeTerms: string[];
  languages: string[];
  ownerStakeholderId: string;
}

export interface ListeningTopic {
  id: string;
  name: string;
  audience: 'B2B' | 'B2C' | 'both';
  crisis: boolean;
}

export interface ListeningPost extends ListeningScoped {
  id: string;
  /** ISO date; the dashboard's day bucket. */
  date: string;
  /** ISO timestamp */
  at: string;
  topicId: string;
  channel: ListeningChannelId;
  sentiment: Sentiment;
  language: ListeningLanguage;
  regionId: string;
  text: string;
  /** Present only where the source exposes one. */
  personaId?: string;
  crisis: boolean;
}

export type AlertMetric = 'volume-spike' | 'negative-share';
export type DestinationKind = 'Slack' | 'Teams';

export interface AlertRule {
  id: string;
  name: string;
  queryId: string;
  metric: AlertMetric;
  /** Percent rise for a spike, percent share for negative sentiment. */
  thresholdPct: number;
  destinationKind: DestinationKind;
  destinationChannel: string;
  enabled: boolean;
}

export type DeliveryKind = 'test' | 'alert' | 'escalation';

/** A local record of what would have been posted. Nothing leaves the browser. */
export interface AlertDelivery extends ListeningScoped {
  id: string;
  kind: DeliveryKind;
  ruleId?: string;
  escalationId?: string;
  queryName: string;
  change: string;
  dashboardLink: string;
  message: string;
  destinationKind: DestinationKind;
  destinationChannel: string;
  /** ISO timestamp on the demo clock */
  sentAt: string;
  /** ISO timestamp on the demo clock */
  deliveredAt: string;
  simulated: true;
}

export interface Escalation extends ListeningScoped {
  id: string;
  title: string;
  postIds: string[];
  brandId: string;
  routedTo: string;
  alert: string;
  ownerStakeholderId: string;
  /** ISO timestamp on the demo clock */
  openedAt: string;
  targetMinutes: number;
  respondedAt?: string;
  crisisIncidentId?: string;
  /** Minutes the presenter has moved this timer forward. */
  clockOffsetMinutes: number;
  /** WF-009: who escalated it, told when corporate communications answers. */
  raisedByStakeholderId?: string;
  /** WF-009: the public handle an inbox escalation is about. */
  sourceHandle?: string;
  /** LIST-005: what was said, through which channel and by whom. */
  response?: EscalationResponse;
}

/** LIST-005. The ways a response goes out. */
export const RESPONSE_CHANNELS = ['Reply on post', 'Press statement', 'Direct message'] as const;
export type ResponseChannel = (typeof RESPONSE_CHANNELS)[number];

export interface EscalationResponse {
  text: string;
  channel: ResponseChannel;
  /** Optional link to the statement. */
  link: string;
  byStakeholderId: string;
  byName: string;
}

/** LIST-005: "Answered by PR Lead, Brazil, Oct 31, 2026: <first 80 characters>". */
export function answeredLine(escalation: Pick<Escalation, 'respondedAt' | 'response'>): string | null {
  const { response, respondedAt } = escalation;
  if (!response || !respondedAt) return null;
  const letters = [...response.text.trim()];
  const said = letters.length > 80 ? `${letters.slice(0, 80).join('')}…` : letters.join('');
  return `Answered by ${response.byName}, ${fmtDate(respondedAt)}: ${said}`;
}

export interface SummaryExample {
  postId: string;
  text: string;
  sentiment: Sentiment;
  channel: ListeningChannelId;
  date: string;
}

export interface SummaryTopic {
  topicId: string;
  topicName: string;
  posts: number;
  previousPosts: number;
  /** Null when the topic had no posts last week. */
  changePct: number | null;
  negativeShare: number;
  note: string;
  examples: SummaryExample[];
}

export interface SummaryDraft {
  id: string;
  scopeKey: string;
  scopeLabel: string;
  brandIds: string[];
  businessUnitIds: string[];
  regionId?: string;
  weekStart: string;
  weekEnd: string;
  title: string;
  narrative: string;
  totalPosts: number;
  previousTotalPosts: number;
  topics: SummaryTopic[];
}

/** The record M3.1 reads from `listening.publishedSummaries` as its source log. */
export interface PublishedSummary extends Omit<SummaryDraft, 'id'> {
  id: string;
  /** ISO date the summary is filed under. */
  publishedDate: string;
  /** ISO timestamp on the demo clock */
  publishedAt: string;
  publishedByStakeholderId: string;
  /** Counts up when the same week and scope is published again. */
  revision: number;
  sourceModule: 'M3.4';
  sourceLabel: string;
  simulated: true;
}

export interface ListeningSeed {
  queries: ListeningQuery[];
  topics: ListeningTopic[];
  posts: ListeningPost[];
  alertRules: AlertRule[];
  alertDeliveries: AlertDelivery[];
  escalations: Escalation[];
  publishedSummaries: PublishedSummary[];
  /** Brand id to the business units it runs campaigns in. */
  brandUnits: Record<string, string[]>;
}

/* ------------------------------------------------------------------ */
/* Authored voice                                                      */
/* ------------------------------------------------------------------ */

interface VoiceTopic {
  topic: string;
  audience: 'B2B' | 'B2C';
  /** Clause fragments, lower case, dropped into a source's frames. */
  good: string;
  bad: string;
  ask: string;
}

interface BrandVoice {
  topics: VoiceTopic[];
  personaIds: string[];
}

interface CategoryVoice {
  name: string;
  applies: 'B2B' | 'B2C';
  topic: string;
  include: string[];
}

interface CrisisVoice {
  topic: string;
  /** Each must carry `{subject}`, so the brand query really finds it. */
  lines: string[];
  titles: [string, string];
  /** LIST-003: the crisis watch rule, when the pack names the claim under watch. */
  watchRule?: { name: string; thresholdPct: number };
}

interface PackVoice {
  brands: Record<string, BrandVoice>;
  categories: CategoryVoice[];
  crisis: CrisisVoice;
}

const PACK_VOICES: Record<DemoPackId, PackVoice> = {
  default: {
    brands: {
      'BRD-001': {
        personaIds: ['PER-007', 'PER-010'],
        topics: [
          { topic: 'Corporate reputation', audience: 'B2B', good: 'the results read as steady and credible', bad: 'the leadership messaging felt vague this quarter', ask: 'where the group goes next on enterprise' },
          { topic: 'Sustainability claims', audience: 'B2C', good: 'the repair programme looks like a real commitment', bad: 'the recycling claims still lack hard numbers', ask: 'how the take-back scheme actually works' },
        ],
      },
      'BRD-002': {
        personaIds: ['PER-003', 'PER-006'],
        topics: [
          { topic: 'Product reviews', audience: 'B2C', good: 'dinner prep really is quicker on weeknights', bad: 'the app dropped the connection twice during setup', ask: 'how it copes with older kitchen appliances' },
          { topic: 'Price and value', audience: 'B2C', good: 'the starter set feels fair for what you get', bad: 'the annual plan went up with little warning', ask: 'whether the annual plan is worth it' },
        ],
      },
      'BRD-003': {
        personaIds: ['PER-001', 'PER-004', 'PER-005'],
        topics: [
          { topic: 'Performance and battery', audience: 'B2C', good: 'the battery easily gets me through two days', bad: 'everything slowed down after the latest update', ask: 'how the battery holds up after a year' },
          { topic: 'Price and value', audience: 'B2C', good: 'you get flagship speed without the flagship price', bad: 'the trade-in offer came in below what was advertised', ask: 'whether the next model is worth waiting for' },
        ],
      },
      'BRD-004': {
        personaIds: ['PER-002', 'PER-007', 'PER-008'],
        topics: [
          { topic: 'Analyst coverage', audience: 'B2B', good: 'the roadmap is rated as credible', bad: 'there are still doubts about how far the platform scales', ask: 'how it places in the next market guide' },
          { topic: 'Security and compliance', audience: 'B2B', good: 'the data residency story stood up in our audit', bad: 'the compliance paperwork took longer than promised', ask: 'what the certification roadmap looks like' },
        ],
      },
    },
    categories: [
      { name: 'Home and mobile tech category', applies: 'B2C', topic: 'Consumer trends', include: ['smart home', 'phone upgrades', 'wireless earbuds'] },
      { name: 'Enterprise connectivity category', applies: 'B2B', topic: 'Industry trends', include: ['sovereign cloud', 'private 5G', 'data residency'] },
    ],
    crisis: {
      topic: 'Battery overheating',
      lines: [
        'My {subject} phone got very hot on the charger last night. Anyone else?',
        'Seeing more reports of {subject} overheating. This needs an official answer.',
        'Should I stop charging my {subject} overnight? Worried after the overheating posts.',
      ],
      titles: ['Overheating reports spreading on social', 'Consumer affairs desk asking about overheating'],
    },
  },
  renewable: {
    brands: {
      'BRD-001': {
        personaIds: ['PER-005'],
        topics: [
          { topic: 'ESG and investors', audience: 'B2B', good: 'the ESG disclosures are clearer than most in the sector', bad: 'the emissions reporting still leaves gaps', ask: 'how the next green bond will be structured' },
          { topic: 'Community impact', audience: 'B2C', good: 'the local jobs commitment has been kept so far', bad: 'residents near the site feel they were not consulted', ask: 'what the community benefit fund actually pays for' },
        ],
      },
      'BRD-002': {
        personaIds: ['PER-003', 'PER-004'],
        topics: [
          { topic: 'Tenders and procurement', audience: 'B2B', good: 'the bid documents were complete and well evidenced', bad: 'the tender response missed the local content detail', ask: 'how the next round of tenders will be scored' },
          { topic: 'Project delivery', audience: 'B2B', good: 'commissioning finished ahead of the milestone', bad: 'the grid connection date has slipped again', ask: 'what the construction schedule looks like' },
        ],
      },
      'BRD-003': {
        personaIds: ['PER-001', 'PER-002'],
        topics: [
          { topic: 'Bill savings', audience: 'B2C', good: 'our bill dropped by about a third this summer', bad: 'the savings are well below the quote we were given', ask: 'how long payback really takes' },
          { topic: 'Installation experience', audience: 'B2C', good: 'the installers were tidy and finished in a day', bad: 'the install date moved three times', ask: 'how much disruption the fitting causes' },
        ],
      },
      'BRD-004': {
        personaIds: ['PER-003'],
        topics: [
          { topic: 'Safety and certification', audience: 'B2B', good: 'the safety file was the most complete we reviewed', bad: 'the thermal test data arrived late', ask: 'which grid codes are certified so far' },
          { topic: 'Performance data', audience: 'B2B', good: 'round-trip efficiency matched the datasheet', bad: 'degradation is running ahead of the warranty curve', ask: 'how the units perform in high ambient heat' },
        ],
      },
    },
    categories: [
      { name: 'Home energy category', applies: 'B2C', topic: 'Consumer trends', include: ['home batteries', 'rooftop solar', 'energy bills'] },
      { name: 'Grid and utility-scale category', applies: 'B2B', topic: 'Industry trends', include: ['grid storage', 'utility-scale solar', 'grid connection'] },
    ],
    crisis: {
      topic: 'Battery thermal event',
      lines: [
        "A {subject} battery in a neighbour's garage overheated and the fire service came out. Is mine safe?",
        'Reports of a {subject} home battery thermal event. Owners want an official statement.',
        'Local news is picking up the {subject} battery incident. Why no statement yet?',
      ],
      titles: ['Thermal event posts spreading among owners', 'Local news asking about the thermal event'],
    },
  },
  cloud: {
    brands: {
      'BRD-001': {
        personaIds: ['PER-002', 'PER-003'],
        topics: [
          { topic: 'Analyst coverage', audience: 'B2B', good: 'the briefing made a careful, credible case', bad: 'there is a call for more proof behind the roadmap', ask: 'where it lands in the next market guide' },
          { topic: 'Reliability', audience: 'B2B', good: 'uptime has been steady all quarter', bad: 'the status page lagged behind what we saw', ask: 'what the published uptime record looks like' },
        ],
      },
      'BRD-002': {
        personaIds: ['PER-001', 'PER-005'],
        topics: [
          { topic: 'Developer experience', audience: 'B2C', good: 'the docs are precise and the benchmarks reproduce', bad: 'the CLI broke in the last release', ask: 'how it compares on real workloads' },
          { topic: 'Pricing and billing', audience: 'B2B', good: 'committed-use pricing is easy to model', bad: 'the invoice was hard to reconcile with usage', ask: 'whether spot capacity is dependable' },
        ],
      },
      'BRD-003': {
        personaIds: ['PER-001', 'PER-003'],
        topics: [
          { topic: 'Model quality', audience: 'B2B', good: 'the evaluation results matched our own tests', bad: 'latency climbs under long context', ask: 'how the models were evaluated' },
          { topic: 'Responsible AI', audience: 'B2B', good: 'the model cards are honest about limits', bad: 'the data use terms need to be clearer', ask: 'what the data retention policy is' },
        ],
      },
      'BRD-004': {
        personaIds: ['PER-002', 'PER-004'],
        topics: [
          { topic: 'Data sovereignty', audience: 'B2B', good: 'data stays in country and the audit trail proves it', bad: 'the operator model is still unclear to regulators', ask: 'who holds the encryption keys' },
          { topic: 'Public sector procurement', audience: 'B2B', good: 'the framework listing made procurement simple', bad: 'the accreditation timeline has slipped', ask: 'which accreditations are in place' },
        ],
      },
    },
    categories: [
      { name: 'Developer cloud category', applies: 'B2C', topic: 'Developer trends', include: ['GPU instances', 'serverless', 'cloud pricing'] },
      { name: 'Enterprise cloud and AI category', applies: 'B2B', topic: 'Industry trends', include: ['sovereign cloud', 'enterprise AI', 'multi-cloud'] },
    ],
    crisis: {
      topic: 'Service degradation',
      lines: [
        '{subject} workloads in EMEA are degraded again and the status page is still green.',
        'Multi-zone problems on {subject} this morning. Customers are asking for an incident report.',
        'Our on-call is paging on {subject} in EMEA. Where is the update?',
      ],
      titles: ['EMEA degradation complaints from customers', 'Trade press asking about the EMEA degradation'],
    },
  },
  lifesciences: {
    brands: {
      'BRD-001': {
        personaIds: ['PER-002'],
        topics: [
          { topic: 'Investor confidence', audience: 'B2B', good: 'the pipeline update was measured and well evidenced', bad: 'guidance on the late-stage readout was thin', ask: 'when the next pipeline update lands' },
          { topic: 'Access and affordability', audience: 'B2C', good: 'the patient access programme has widened this year', bad: 'access is still uneven across markets', ask: 'how pricing differs between markets' },
        ],
      },
      'BRD-002': {
        personaIds: ['PER-001', 'PER-002'],
        topics: [
          { topic: 'Clinical evidence', audience: 'B2B', good: 'the published data was presented carefully at the congress', bad: 'the subgroup analysis raised more questions than it answered', ask: 'what the long-term follow-up shows' },
          { topic: 'Medical education', audience: 'B2B', good: 'the prescribing webinar was rigorous and balanced', bad: 'the reference materials are slow to update', ask: 'where the updated guidance is published' },
        ],
      },
      'BRD-003': {
        personaIds: ['PER-003'],
        topics: [
          { topic: 'Supply and cold chain', audience: 'B2B', good: 'deliveries to the national programme arrived on schedule', bad: 'the cold-chain documentation took too long to arrive', ask: 'how the supply plan covers the winter season' },
          { topic: 'Programme delivery', audience: 'B2B', good: 'the ministry briefing was clear and practical', bad: 'clinics report gaps in the rollout guidance', ask: 'what the rollout timetable is' },
        ],
      },
      'BRD-004': {
        personaIds: ['PER-004', 'PER-005'],
        topics: [
          { topic: 'Product reviews', audience: 'B2C', good: 'the winter range is easy to take and tastes fine', bad: 'the packaging is hard to open', ask: 'how it compares with the store brand' },
          { topic: 'Pharmacy availability', audience: 'B2C', good: 'my pharmacist had it in stock straight away', bad: 'it keeps selling out at my local pharmacy', ask: 'when it will be back on the shelf' },
        ],
      },
    },
    categories: [
      { name: 'Self-care category', applies: 'B2C', topic: 'Consumer trends', include: ['winter wellness', 'immune support', 'pharmacy own brands'] },
      { name: 'Oncology and public health category', applies: 'B2B', topic: 'Industry trends', include: ['immunotherapy', 'vaccine supply', 'real-world evidence'] },
    ],
    crisis: {
      topic: 'Adverse event signal',
      lines: [
        'Clinicians are discussing a possible safety signal linked to {subject}. Looking for official guidance.',
        'A cluster of adverse event reports is being discussed around {subject}. Has anything been published?',
        'A patient group is asking {subject} to comment on the reported safety signal.',
      ],
      titles: ['Safety signal discussion among clinicians', 'Patient group requesting comment'],
    },
  },
  /*
   * Meridian: each brand's default personas from the Marketing Tool Demo tab, and topics
   * drawn from the Customer Engagement tab's complaint cases and categories (the leaking
   * closure, the cracked 1.5 L lid, the stiff 355 ml cap, the cream texture) and from the
   * Legal tab's retailer deductions dispute. The crisis voice is CRI-002, the Hearth Tea
   * label claim complaints in the US.
   */
  cpg: {
    brands: {
      'BRD-001': {
        personaIds: ['PER-001', 'PER-002', 'PER-004', 'PER-005'],
        topics: [
          { topic: 'Promotions and value', audience: 'B2C', good: 'the festive multi-buy made stocking up easy', bad: 'the pump closure leaked again', ask: 'whether the refill pouch fits the old bottle' },
          { topic: 'Retailer terms', audience: 'B2B', good: 'the promotion calendar arrived early', bad: 'the deductions dispute is still open', ask: 'what the new promotion terms look like' },
        ],
      },
      'BRD-002': {
        personaIds: ['PER-003', 'PER-006'],
        topics: [
          { topic: 'Serum launch', audience: 'B2C', good: 'the daily cream feels light and lasts', bad: 'the serum launch keeps slipping', ask: 'whether the serum is dermatologist tested' },
          { topic: 'Texture and scent', audience: 'B2C', good: 'the cream absorbs fast', bad: 'the cream texture changed on arrival', ask: 'whether the formula has changed' },
        ],
      },
      'BRD-003': {
        personaIds: ['PER-001', 'PER-002', 'PER-004'],
        topics: [
          { topic: 'Label claims', audience: 'B2C', good: 'zero added sugar is exactly what I wanted', bad: 'the label wording does not match what is in the box', ask: 'how the sugar content is tested' },
          { topic: 'Club value', audience: 'B2C', good: 'the 12-pack club box is great value', bad: 'the club box arrived crushed', ask: 'when the club pack discount comes back' },
        ],
      },
      'BRD-004': {
        personaIds: ['PER-007', 'PER-004'],
        topics: [
          { topic: 'Big pack value', audience: 'B2C', good: 'the 1.5 L pack lasts the month', bad: 'the lid on the 1.5 L bottle cracked', ask: 'what the price per wash is' },
          { topic: 'Colour care', audience: 'B2C', good: 'colours stay bright wash after wash', bad: 'the colour care multi-pack sold out', ask: 'whether the eco concentrate is coming' },
        ],
      },
      'BRD-005': {
        personaIds: ['PER-008'],
        topics: [
          { topic: 'Salon results', audience: 'B2C', good: 'my hair feels salon-fresh for days', bad: 'the cap on the 355 ml bottle is stiff', ask: 'whether it is gentle on the scalp' },
          { topic: 'Gift with purchase', audience: 'B2C', good: 'the gift with purchase was a nice surprise', bad: 'the store had run out of the gift sets by Saturday', ask: 'how long the offer runs' },
        ],
      },
    },
    categories: [
      { name: 'Home care category', applies: 'B2C', topic: 'Category trends', include: ['dishwash', 'laundry', 'refill pouches'] },
      { name: 'Beauty and tea category', applies: 'B2C', topic: 'Consumer trends', include: ['serums', 'salon hair care', 'low-sugar drinks'] },
      { name: 'Retail trade', applies: 'B2B', topic: 'Trade trends', include: ['private label', 'retail media', 'promotion terms'] },
    ],
    crisis: {
      topic: 'Label claim accuracy',
      lines: [
        'The {subject} box says zero added sugar, but that is not what I found inside. Who checks these labels?',
        'Another complaint this month about the {subject} label: the wording does not match the product.',
        'Is anyone at {subject} answering about the label? Club members are asking.',
      ],
      titles: ['Label claim complaints about Hearth Tea from club shoppers', 'Consumer press asking about the Hearth Tea label'],
      /* LIST-003: the crisis watcher's rule for CRI-002. */
      watchRule: { name: "Hearth Tea 'zero added sugar' mentions: negative share", thresholdPct: 40 },
    },
  },
  /* Harbourline: guest and buyer talk per brand, in the data set's language; the crisis is the rate parity breach (CRI-002). */
  hospitality: {
    brands: {
      'BRD-LUM': {
        personaIds: ['PER-001', 'PER-002'],
        topics: [
          { topic: 'Rates and direct booking', audience: 'B2C', good: 'booking direct got us the best rate and a later check-out', bad: 'the rate on the booking site was lower than on the hotel website', ask: 'whether the best-rate promise covers partner sites' },
          { topic: 'Room condition and noise', audience: 'B2C', good: 'the room was spotless and quiet for a city-centre hotel', bad: 'the room was not ready when we arrived', ask: 'which rooms face away from the street' },
        ],
      },
      'BRD-TDW': {
        personaIds: ['PER-002', 'PER-001'],
        topics: [
          { topic: 'Spa and packages', audience: 'B2C', good: 'the thermal spa circuit made the three nights worth it', bad: 'it was unclear what the spa package included until we arrived', ask: 'what the spa opening hours and age limits are' },
          { topic: 'Sea-view rooms', audience: 'B2C', good: 'the sea-view room was exactly as photographed', bad: 'the early booking rate was cheaper on a booking site', ask: 'when summer 2027 early booking closes' },
        ],
      },
      'BRD-ASR': {
        personaIds: ['PER-003', 'PER-002'],
        topics: [
          { topic: 'Corporate long stays', audience: 'B2B', good: 'monthly invoicing made a three-month assignment simple', bad: 'the invoice did not match the agreed account rate', ask: 'whether the account rate includes weekly cleaning' },
          { topic: 'Apartment living', audience: 'B2C', good: 'the apartment felt like a home, with a proper desk', bad: 'there was late-night noise from works next door', ask: 'what the kitchen equipment includes' },
        ],
      },
      'BRD-MRD': {
        personaIds: ['PER-004', 'PER-005'],
        topics: [
          { topic: 'Venue and meeting rooms', audience: 'B2B', good: 'fourteen meeting rooms under one roof made our breakouts easy', bad: 'the day rate changed between quote and invoice', ask: 'how many delegates the plenary hall seats' },
          { topic: 'Food and allergens', audience: 'B2B', good: 'the locally sourced menu went down well with our delegates', bad: 'allergen information was missing at the gala dinner', ask: 'how allergen information is shown at banquets' },
        ],
      },
    },
    categories: [
      { name: 'City and coastal stays category', applies: 'B2C', topic: 'Travel trends', include: ['city breaks', 'coastal resorts', 'spa packages'] },
      { name: 'Meetings and corporate travel category', applies: 'B2B', topic: 'Industry trends', include: ['conference venues', 'corporate travel', 'serviced apartments'] },
    ],
    crisis: {
      topic: 'Rate parity',
      lines: [
        'Booked {subject} direct for the best rate, then saw the same room cheaper on a booking site. What happened to the promise?',
        'Seeing {subject} rates lower on partner sites than on the hotel website. Is the best-rate guarantee still valid?',
        'The travel forum thread on {subject} rate mismatches keeps growing. The hotels should explain.',
      ],
      titles: ['Rate mismatch posts spreading among Lumen guests', 'Consumer press asking about Lumen rate parity'],
    },
  },
  /* Halvern: what customers and partners say about each brand, in the data set's terms. The crisis is CRI-002, the PECR email consent query. */
  itservices: {
    brands: {
      'BRD-001': {
        personaIds: ['PER-001', 'PER-002'],
        topics: [
          { topic: 'Service levels', audience: 'B2B', good: 'the monthly service review matched what we saw', bad: 'critical incident response slipped below target in October', ask: 'how the response time is measured' },
          { topic: 'Renewals and pricing', audience: 'B2B', good: 'the renewal terms were easy to compare across markets', bad: 'a rival undercut the per-endpoint price', ask: 'whether security can be added to the same contract' },
        ],
      },
      'BRD-002': {
        personaIds: ['PER-003', 'PER-001'],
        topics: [
          { topic: 'Migration assessments', audience: 'B2B', good: 'the fixed-fee assessment gave us a clear plan', bad: 'the platform load test results are still not out', ask: 'what the assessment covers' },
          { topic: 'Audit reports', audience: 'B2B', good: 'the SOC 2 Type II report answered our auditors', bad: 'the renewal report is not due until the end of the year', ask: 'when the next report period starts' },
        ],
      },
      'BRD-003': {
        personaIds: ['PER-002', 'PER-004'],
        topics: [
          { topic: 'Detection results', audience: 'B2B', good: 'the test report names the scenarios it covered', bad: 'resellers still quote the old 99% claim', ask: 'which attack scenarios were tested' },
          { topic: 'Compliance', audience: 'B2B', good: 'the ISO 27001 scope is stated clearly', bad: 'the compliance pack is still not available', ask: 'when the compliance pack will be ready' },
        ],
      },
      'BRD-004': {
        personaIds: ['PER-007', 'PER-005'],
        topics: [
          { topic: 'Home connection', audience: 'B2C', good: 'the connection has been steady all week', bad: 'the line keeps dropping in the evening', ask: 'whether others nearby see the same drops' },
          { topic: 'Marketing emails', audience: 'B2C', good: 'the preference centre made it easy to choose what I get', bad: 'an offer email arrived that I never signed up for', ask: 'how to stop the offer emails' },
          { topic: 'Small business line', audience: 'B2B', good: 'the shop connection set-up was quick', bad: 'there is still no proper small business plan', ask: 'when Small Business Connect will launch' },
        ],
      },
    },
    categories: [
      { name: 'Managed, cloud and security services category', applies: 'B2B', topic: 'Industry trends', include: ['managed services', 'cloud migration', 'security operations'] },
      { name: 'UK home broadband category', applies: 'B2C', topic: 'Home broadband', include: ['home broadband', 'broadband offers', 'connection drops'] },
    ],
    crisis: {
      topic: 'Email consent',
      lines: [
        'Got a {subject} offer email I never agreed to. Where did they get my address?',
        '{subject} says it only emails people who opted in. So why did I get one?',
        'Reading that the regulator is asking {subject} about marketing emails. Anyone else get one?',
      ],
      titles: ['Customers asking about unwanted Tidemark emails', 'Press asking about the regulator query on Tidemark emails'],
    },
  },
};

const FALLBACK_VOICE: BrandVoice = {
  personaIds: [],
  topics: [
    { topic: 'General conversation', audience: 'B2C', good: 'the experience has been good', bad: 'the experience has been poor', ask: 'what others think' },
  ],
};

type Frames = Record<Sentiment, string[]>;

/** Shared across packs: how each source tends to phrase a brand's fragments. */
const CHANNEL_FRAMES: Record<ListeningChannelId, Frames> = {
  social: {
    positive: ['{subject}: {good}.', 'Credit where it is due, with {subject} {good}.'],
    neutral: ['Anyone know {ask} with {subject}?', 'Seeing a lot about {subject} lately. Still unsure {ask}.'],
    negative: ['Not happy with {subject}: {bad}.', 'Second time this month with {subject}: {bad}.'],
  },
  reviews: {
    positive: ['Five stars for {subject}. In short, {good}.', 'Would choose {subject} again: {good}.'],
    neutral: ['Three stars for {subject}. Fine so far, but I want to know {ask}.'],
    negative: ['Two stars for {subject}: {bad}.', 'Disappointed with {subject}. In short, {bad}.'],
  },
  forums: {
    positive: ['Update on {subject} for anyone researching: {good}.', 'Six months with {subject} and {good}.'],
    neutral: ['Comparing options, including {subject}. Does anyone know {ask}?'],
    negative: ['Warning for anyone looking at {subject}: {bad}.', 'Has anyone else had this with {subject}? For us {bad}.'],
  },
  video: {
    positive: ['New video on {subject}: {good}.', 'Long-term test of {subject}: {good}.'],
    neutral: ['Hands-on look at {subject} this week. Main question is {ask}.'],
    negative: ['Honest take on {subject}: {bad}.', 'Why I would wait on {subject}: {bad}.'],
  },
  'trade-press': {
    positive: ['Trade coverage of {subject} is favourable: {good}.', 'Sector press on {subject}: {good}.'],
    neutral: ['A trade piece on {subject} asks {ask}.'],
    negative: ['Sector press is critical of {subject}: {bad}.', 'Trade coverage flags a concern at {subject}: {bad}.'],
  },
  'analyst-notes': {
    positive: ['Analyst note on {subject}: {good}.', 'Research brief on {subject} is positive: {good}.'],
    neutral: ['Analyst note on {subject} leaves open {ask}.'],
    negative: ['Analyst note on {subject} is cautious: {bad}.', 'Research brief raises a risk for {subject}: {bad}.'],
  },
  professional: {
    positive: ['Worked with {subject} this quarter: {good}.', 'Recommendation from our team on {subject}: {good}.'],
    neutral: ['We are evaluating {subject}. Keen to hear {ask}.'],
    negative: ['Feedback for {subject}: {bad}.', 'Our experience with {subject} this quarter: {bad}.'],
  },
};

/** Real text in the post's language, not English with a foreign tag on it. */
const LANGUAGE_LINES: Record<Exclude<ListeningLanguage, 'en'>, Record<Sentiment, string>> = {
  de: {
    positive: 'Bin wirklich zufrieden mit {subject}, klare Empfehlung.',
    neutral: 'Hat jemand Erfahrung mit {subject}? Ich vergleiche gerade Angebote.',
    negative: 'Mit {subject} läuft es bei uns gerade gar nicht rund.',
  },
  fr: {
    positive: 'Très satisfait de {subject}, je recommande.',
    neutral: "Quelqu'un a un retour sur {subject} ? Je compare les offres.",
    negative: 'Déçu par {subject} ces derniers temps, le suivi laisse à désirer.',
  },
  ja: {
    positive: '{subject}にはとても満足しています。おすすめです。',
    neutral: '{subject}を使ったことがある人はいますか。比較しています。',
    negative: '最近の{subject}には少しがっかりしています。',
  },
  ar: {
    positive: 'تجربتي مع {subject} ممتازة وأنصح بها.',
    neutral: 'هل لدى أحد تجربة مع {subject}؟ أقارن بين الخيارات.',
    negative: 'لست راضيًا عن {subject} مؤخرًا، والدعم بطيء.',
  },
};

const CATEGORY_LINES: Record<'B2B' | 'B2C', Frames> = {
  B2C: {
    positive: ['Really impressed with {term} this year.', 'Good deals on {term} this month, finally.'],
    neutral: ['Thinking about {term} this year. What should I look at?'],
    negative: ['Feels like the cost of {term} goes up every year.', 'Tired of the hype around {term}.'],
  },
  B2B: {
    positive: ['New survey shows {term} moving from trials into everyday use.', 'Good session on {term} at the industry forum this week.'],
    neutral: ['Analysts are split on how fast {term} will mature.'],
    negative: ['Procurement cycles for {term} are still too long.', 'Buyers say talks on {term} still run too long each season.'],
  },
};

/** Off-topic mentions. Every seeded query excludes these, so the filter does real work. */
const NOISE_LINES = [
  '{subject} careers page lists new roles this week.',
  'Saw a {subject} job opening near me, worth a look.',
];
const SHARED_EXCLUDES = ['careers', 'job opening'];

const LANGUAGE_MIX: Record<string, readonly (readonly [ListeningLanguage, number])[]> = {
  AMER: [['en', 1]],
  EMEA: [['en', 0.6], ['de', 0.2], ['fr', 0.2]],
  APAC: [['en', 0.75], ['ja', 0.25]],
  MENA: [['en', 0.6], ['ar', 0.4]],
};

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The `days` dates ending on `end`, oldest first. */
export function windowDates(days: number = LISTENING_WINDOW_DAYS, end: string = TODAY): string[] {
  return Array.from({ length: days }, (_, index) => addDays(end, index - days + 1));
}

const isoAt = (ms: number): string => new Date(ms).toISOString();

function pick<T>(items: readonly T[], key: string): T {
  return items[Math.floor(stableFraction(key) * items.length)];
}

function weighted<T>(entries: readonly (readonly [T, number])[], fraction: number): T {
  let left = fraction;
  for (const [value, weight] of entries) {
    left -= weight;
    if (left < 0) return value;
  }
  return entries[entries.length - 1][0];
}

function fill(template: string, slots: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => slots[key] ?? '');
}

const pad = (value: number, width: number): string => String(value).padStart(width, '0');

/** One decimal place, per the global formatting convention. */
export function fmtShare(fraction: number): string {
  return `${(fraction * 100).toFixed(1)}%`;
}

export function fmtChange(changePct: number | null): string {
  if (changePct === null) return 'New';
  return `${changePct > 0 ? '+' : ''}${changePct.toFixed(1)}%`;
}

/** '45m', '4h 00m'. */
export function fmtMinutes(minutes: number): string {
  const whole = Math.round(minutes);
  if (whole < 60) return `${whole}m`;
  return `${Math.floor(whole / 60)}h ${pad(whole % 60, 2)}m`;
}

/* ------------------------------------------------------------------ */
/* Scope and access                                                    */
/* ------------------------------------------------------------------ */

export interface ListeningScope {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
}

export function matchesScope(record: ListeningScoped, scope: ListeningScope): boolean {
  if (scope.brandId && !record.brandIds.includes(scope.brandId)) return false;
  if (scope.businessUnitId && !record.businessUnitIds.includes(scope.businessUnitId)) return false;
  if (scope.regionId && record.regionId && record.regionId !== scope.regionId) return false;
  return true;
}

export function scopeKey(scope: ListeningScope): string {
  return [scope.brandId, scope.businessUnitId, scope.regionId].map((v) => v ?? 'all').join('|');
}

/** XC-003: the shared scope line. */
export function scopeLabel(scope: ListeningScope, db: SeedDB): string {
  return scopeLabelOf(scope, db);
}

/**
 * The role list has no social listening analyst, so the roles nearest that job
 * edit. Campaign managers stand in for product marketing and read topics.
 */
const ANALYST_ROLES: readonly AppRole[] = withOrgRights<AppRole>(['CMO', 'Brand Manager', 'PR Manager'], 'listening', 'C', 'E');
/** LIST-006, XC-020: escalations are answered by communications and the CMO; the Platform Admin reads. */
const RESPONDER_ROLES: readonly AppRole[] = ['Corporate Comms Manager', 'CMO'];

/**
 * SC-16: an edit right is held per brand, so one brand's manager cannot touch another's.
 * LIST-004: a record on several brands needs every one of them held, not just one, so a
 * two-brand specialist cannot change what other brand teams rely on.
 */
export function canEditListening(
  role: AppRole,
  stakeholderBrandIds: readonly string[],
  recordBrandIds: readonly string[] = [],
): boolean {
  if (!ANALYST_ROLES.includes(role)) return false;
  if (recordBrandIds.length === 0) return true;
  return recordBrandIds.every((id) => stakeholderBrandIds.includes(id));
}

/* ------------------------------------------------------------------ */
/* LIST-004 Who changes a query, and who hears of a delete             */
/* ------------------------------------------------------------------ */

/** LIST-004. A shared category query serves every brand on it, so only these change it. */
export const SHARED_QUERY_STEWARD_ROLES: readonly AppRole[] = ['CMO', 'Social Media Manager'];
export const SHARED_QUERY_NOTE = 'Shared query, managed by the Social Media Manager';

export const isSharedQuery = (query: Pick<ListeningQuery, 'kind'>): boolean => query.kind === 'category';

/**
 * LIST-004. Edit and Delete on a query, and on its alert rules: a shared category query
 * is the CMO's and the Social Media Manager's; any other needs every brand on it held.
 */
export function canManageQuery(
  role: AppRole,
  stakeholderBrandIds: readonly string[],
  query: Pick<ListeningQuery, 'kind' | 'brandIds'>,
): boolean {
  if (isSharedQuery(query)) return SHARED_QUERY_STEWARD_ROLES.includes(role);
  return canEditListening(role, stakeholderBrandIds, query.brandIds);
}

/** Why this person cannot change the query, in the page's words, or null when they can. */
export function queryChangeRefusal(
  role: AppRole,
  stakeholderBrandIds: readonly string[],
  query: Pick<ListeningQuery, 'kind' | 'brandIds'>,
): string | null {
  if (canManageQuery(role, stakeholderBrandIds, query)) return null;
  if (isSharedQuery(query)) return `${SHARED_QUERY_NOTE}.`;
  return 'You change a query only when you hold every brand on it.';
}

/** "1 alert rule depends on this query and is deleted with it" / "3 alert rules depend …" */
export function linkedRulesLine(count: number): string {
  return count === 1
    ? '1 alert rule depends on this query and is deleted with it'
    : `${count} alert rules depend on this query and are deleted with it`;
}

interface QueryPerson {
  id: string;
  name: string;
  role: string;
  brandIds: readonly string[];
}

export interface QueryDeletion {
  ok: true;
  /** The query and its rules, removed together. */
  ruleIds: string[];
  /** "<person> deleted query <name> on Oct 31, 2026", for the query log. */
  logLine: string;
  notices: Notification[];
}

export const queryDeleteNoticeId = (queryId: string, recipientId: string): string => `NTF-LQD-${queryId}-${recipientId}`;

/**
 * LIST-004. A delete, checked and written down: refused unless the person may manage the
 * query; otherwise its alert rules go with it, the query log gets a line, and the Social
 * Media Manager and the Brand Manager of each brand on the query hear of it (never the
 * person who deleted it). The Brand Manager of a brand is the one holding the fewest
 * brands, so a brand's own manager is told before the head who holds them all.
 */
export function deleteQuery(input: {
  role: AppRole;
  actor: Pick<QueryPerson, 'id' | 'name' | 'brandIds'>;
  query: Pick<ListeningQuery, 'id' | 'name' | 'kind' | 'brandIds'>;
  rules: readonly Pick<AlertRule, 'id' | 'name' | 'queryId'>[];
  people: readonly QueryPerson[];
  at?: string;
}): QueryDeletion | { ok: false; reason: string } {
  const { role, actor, query, people, at = DEMO_NOW_ISO } = input;
  const refusal = queryChangeRefusal(role, actor.brandIds, query);
  if (refusal) return { ok: false, reason: refusal };
  const linked = input.rules.filter((r) => r.queryId === query.id);
  const day = fmtDate(at);
  const ruleText = linked.length === 0
    ? ''
    : ` and its ${linked.length === 1 ? 'alert rule' : 'alert rules'} ${linked.map((r) => `'${r.name}'`).join(', ')}`;
  const message = `${actor.name} deleted the listening query '${query.name}'${ruleText} on ${day}.`;

  const holderOf = (brandId: string) => narrowestHolder(people.filter((p) => p.role === 'Brand Manager' && p.brandIds.includes(brandId)));
  const recipients = [
    people.find((p) => p.role === 'Social Media Manager')?.id,
    ...query.brandIds.map((b) => holderOf(b)?.id),
  ].filter((id): id is string => Boolean(id) && id !== actor.id);

  return {
    ok: true,
    ruleIds: linked.map((r) => r.id),
    logLine: `${actor.name} deleted query ${query.name} on ${day}`,
    notices: [...new Set(recipients)].map((recipientId) => ({
      id: queryDeleteNoticeId(query.id, recipientId),
      recipientStakeholderId: recipientId,
      notifKind: 'assignment',
      subjectEntity: 'Brand',
      subjectId: query.brandIds[0] ?? '',
      message,
      read: false,
      at,
      createdAt: at,
      updatedAt: at,
    })),
  };
}

export function canRespondToEscalation(role: AppRole): boolean {
  return RESPONDER_ROLES.includes(role);
}

/**
 * FR-3.4.05. The PR Lead reads listening and edits nothing there, but an escalation names
 * who it went to, and that person answers it. A right on the record, not on the module.
 */
export const canAnswerEscalation = (
  role: AppRole,
  escalation: Pick<Escalation, 'ownerStakeholderId'>,
  actorId: string,
): boolean => canRespondToEscalation(role) || role === CRISIS_LEAD_ROLE || (actorId !== '' && escalation.ownerStakeholderId === actorId);

/** Every notice of an escalation raised from the social inbox, or answered, starts with this. */
export const ESCALATION_NOTICE_PREFIX = 'NTF-SES-';
export const ESCALATION_ANSWERED_PREFIX = `${ESCALATION_NOTICE_PREFIX}ANS-`;

/** The escalation an answered notice is about, read back from its id. */
export const answeredEscalationIdOf = (noticeId: string): string | undefined =>
  noticeId.startsWith(ESCALATION_ANSWERED_PREFIX) ? noticeId.slice(ESCALATION_ANSWERED_PREFIX.length) : undefined;

/** WF-009 step 6: "Corporate communications answered your escalation on <handle>." */
export function escalationAnsweredNotice(
  escalation: Pick<Escalation, 'id' | 'brandId' | 'title' | 'crisisIncidentId' | 'raisedByStakeholderId' | 'sourceHandle'>,
  at: string,
): Notification | null {
  if (!escalation.raisedByStakeholderId) return null;
  return {
    id: `${ESCALATION_ANSWERED_PREFIX}${escalation.id}`,
    recipientStakeholderId: escalation.raisedByStakeholderId,
    notifKind: 'assignment',
    subjectEntity: escalation.crisisIncidentId ? 'CrisisIncident' : 'Brand',
    subjectId: escalation.crisisIncidentId ?? escalation.brandId,
    message: `Corporate communications answered your escalation on ${escalation.sourceHandle ?? escalation.title}.`,
    read: false,
    at,
    createdAt: at,
    updatedAt: at,
  };
}

export type AnswerOutcome =
  | { ok: true; patch: Pick<Escalation, 'respondedAt' | 'response'>; notices: Notification[] }
  | { ok: false; error: string };

/** LIST-005. Every notice that tells an escalation's owner of a recorded response starts with this. */
export const RESPONSE_NOTICE_PREFIX = 'NTF-LER-';

export interface ResponseInput {
  text: string;
  channel: ResponseChannel;
  link?: string;
}

/**
 * FR-3.4.05 and WF-009 step 6. Records the response, held to who may answer, and tells
 * whoever escalated it. An answered escalation stays answered.
 */
export function answerEscalation(
  escalation: Escalation,
  actor: { id: string; role: AppRole; name?: string },
  response: ResponseInput,
  nowMs: number = DEMO_NOW_MS,
): AnswerOutcome {
  if (escalation.respondedAt) return { ok: false, error: 'This escalation has already been answered.' };
  if (!canAnswerEscalation(actor.role, escalation, actor.id)) {
    return { ok: false, error: 'Corporate communications, the PR Lead or the person it is routed to answers this.' };
  }
  /* LIST-005: an escalation is answered with what was said, not a time stamp alone. */
  if (!response.text.trim()) return { ok: false, error: 'Write the response before recording it.' };
  if (!RESPONSE_CHANNELS.includes(response.channel)) return { ok: false, error: 'Choose the channel the response went out on.' };
  const respondedAt = escalationClock(escalation, nowMs);
  const byName = actor.name ?? actor.role;
  const recorded: EscalationResponse = {
    text: response.text.trim(), channel: response.channel, link: (response.link ?? '').trim(), byStakeholderId: actor.id, byName,
  };
  const notices: Notification[] = [];
  const answered = escalationAnsweredNotice(escalation, respondedAt);
  if (answered && answered.recipientStakeholderId !== actor.id) notices.push(answered);
  /* LIST-005: the owner keeps chasing an item unless told someone else answered it. */
  const owner = escalation.ownerStakeholderId;
  if (owner && owner !== actor.id && owner !== answered?.recipientStakeholderId) {
    notices.push({
      id: `${RESPONSE_NOTICE_PREFIX}${escalation.id}`,
      recipientStakeholderId: owner,
      notifKind: 'assignment',
      subjectEntity: escalation.crisisIncidentId ? 'CrisisIncident' : 'Brand',
      subjectId: escalation.crisisIncidentId ?? escalation.brandId,
      message: `${byName} recorded a response on '${escalation.title}'.`,
      read: false,
      at: respondedAt,
      createdAt: respondedAt,
      updatedAt: respondedAt,
    });
  }
  return { ok: true, patch: { respondedAt, response: recorded }, notices };
}

/* ------------------------------------------------------------------ */
/* FR-3.4.01 Query sets                                                */
/* ------------------------------------------------------------------ */

export interface QueryDraft {
  name: string;
  kind: QueryKind;
  brandIds: string[];
  productId?: string;
  includeText: string;
  excludeText: string;
  languages: string[];
}

export type QueryDraftErrors = Partial<
  Record<'name' | 'brandIds' | 'includeText' | 'languages', string>
>;

export const QUERY_KINDS: readonly { value: QueryKind; label: string }[] = [
  { value: 'brand', label: 'Brand or product' },
  { value: 'competitor', label: 'Competitor' },
  { value: 'category', label: 'Shared category' },
];

export function queryKindLabel(query: Pick<ListeningQuery, 'kind' | 'productId'>): string {
  if (query.productId) return 'Product';
  if (query.kind === 'category') return 'Shared category';
  return query.kind === 'competitor' ? 'Competitor' : 'Brand';
}

export function emptyQueryDraft(brandId?: string): QueryDraft {
  return {
    name: '',
    kind: 'brand',
    brandIds: brandId ? [brandId] : [],
    includeText: '',
    excludeText: SHARED_EXCLUDES.join(', '),
    languages: ['en'],
  };
}

export function draftFromQuery(query: ListeningQuery): QueryDraft {
  return {
    name: query.name,
    kind: query.kind,
    brandIds: query.brandIds,
    productId: query.productId,
    includeText: query.includeTerms.join(', '),
    excludeText: query.excludeTerms.join(', '),
    languages: query.languages,
  };
}

/** Comma or line separated terms, trimmed, without case-insensitive repeats. */
export function parseTerms(text: string): string[] {
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const raw of text.split(/[,\n]/)) {
    const term = raw.trim();
    const key = term.toLowerCase();
    if (term && !seen.has(key)) {
      seen.add(key);
      terms.push(term);
    }
  }
  return terms;
}

/** Any error at all means the query is not saved. */
export function validateQueryDraft(
  draft: QueryDraft,
  others: readonly Pick<ListeningQuery, 'id' | 'name'>[] = [],
  editingId?: string,
): QueryDraftErrors {
  const errors: QueryDraftErrors = {};
  const name = draft.name.trim();
  if (!name) {
    errors.name = 'Give the query a name.';
  } else if (
    others.some((q) => q.id !== editingId && q.name.toLowerCase() === name.toLowerCase())
  ) {
    errors.name = 'Another query already has this name.';
  }
  if (draft.brandIds.length === 0) errors.brandIds = 'Choose at least one brand.';
  if (parseTerms(draft.includeText).length === 0) {
    errors.includeText = 'Add at least one include term. A query with none cannot be saved.';
  }
  if (draft.languages.length === 0) errors.languages = 'Choose at least one language.';
  return errors;
}

export type QuerySaveResult =
  | { ok: true; record: Omit<ListeningQuery, 'id' | 'ownerStakeholderId'> }
  | { ok: false; errors: QueryDraftErrors };

/** The only way the page gets a record to write, so an invalid draft has none. */
export function queryFromDraft(
  draft: QueryDraft,
  brandUnits: Record<string, string[]>,
  others: readonly Pick<ListeningQuery, 'id' | 'name'>[] = [],
  editingId?: string,
): QuerySaveResult {
  const errors = validateQueryDraft(draft, others, editingId);
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    record: {
      name: draft.name.trim(),
      kind: draft.kind,
      productId: draft.productId,
      brandIds: draft.brandIds,
      businessUnitIds: unitsOf(draft.brandIds, brandUnits),
      includeTerms: parseTerms(draft.includeText),
      excludeTerms: parseTerms(draft.excludeText),
      languages: draft.languages,
    },
  };
}

function unitsOf(brandIds: readonly string[], brandUnits: Record<string, string[]>): string[] {
  return [...new Set(brandIds.flatMap((id) => brandUnits[id] ?? []))];
}

/**
 * Whole-word, case-insensitive. Only Latin letters and digits count as joined
 * to the term, which keeps a brand from matching inside a longer name and still
 * finds a Latin name sitting next to Japanese or Arabic script.
 */
export function matchesTerm(text: string, term: string): boolean {
  const haystack = text.toLowerCase();
  const needle = term.trim().toLowerCase();
  if (!needle) return false;
  const joined = /[\p{Script=Latin}\p{N}]/u;
  let from = haystack.indexOf(needle);
  while (from !== -1) {
    const before = haystack[from - 1] ?? '';
    const after = haystack[from + needle.length] ?? '';
    if (!joined.test(before) && !joined.test(after)) return true;
    from = haystack.indexOf(needle, from + 1);
  }
  return false;
}

type QueryFilters = Pick<ListeningQuery, 'includeTerms' | 'excludeTerms' | 'languages'>;

export function matchesQuery(post: ListeningPost, query: QueryFilters): boolean {
  if (!query.languages.includes(post.language)) return false;
  if (!query.includeTerms.some((term) => matchesTerm(post.text, term))) return false;
  return !query.excludeTerms.some((term) => matchesTerm(post.text, term));
}

export function postsForQuery(posts: readonly ListeningPost[], query: QueryFilters): ListeningPost[] {
  return posts.filter((post) => matchesQuery(post, query));
}

/** What the dashboard listens to: a post no live query matches is not shown. */
export function postsMatchingAny(
  posts: readonly ListeningPost[],
  queries: readonly QueryFilters[],
): ListeningPost[] {
  return posts.filter((post) => queries.some((query) => matchesQuery(post, query)));
}

export interface VolumeEstimate {
  total: number;
  perDay: number;
  negativeShare: number;
}

/** FR-3.4.01. The draft's own filters, run over the 30-day sample before saving. */
export function estimateQueryVolume(
  draft: Pick<QueryDraft, 'includeText' | 'excludeText' | 'languages'>,
  posts: readonly ListeningPost[],
): VolumeEstimate {
  const matched = postsForQuery(posts, {
    includeTerms: parseTerms(draft.includeText),
    excludeTerms: parseTerms(draft.excludeText),
    languages: draft.languages,
  });
  const negative = matched.filter((p) => p.sentiment === 'negative').length;
  return {
    total: matched.length,
    perDay: matched.length / LISTENING_WINDOW_DAYS,
    negativeShare: matched.length > 0 ? negative / matched.length : 0,
  };
}

/** Downstream links: deleting a query these depend on needs the name typed. */
export function rulesUsingQuery(queryId: string, rules: readonly AlertRule[]): AlertRule[] {
  return rules.filter((rule) => rule.queryId === queryId);
}

/* ------------------------------------------------------------------ */
/* FR-3.4.02 Sentiment dashboard                                       */
/* ------------------------------------------------------------------ */

export type Dimension = 'all' | 'topic' | 'channel' | 'persona' | 'sentiment';

export interface ChartSeries {
  id: string;
  label: string;
  dimension: Dimension;
  values: string[];
  /** True for "everything except `values`", which is how Other is defined. */
  exclude?: boolean;
}

export function dimensionValue(post: ListeningPost, dimension: Dimension): string {
  switch (dimension) {
    case 'topic':
      return post.topicId;
    case 'channel':
      return post.channel;
    case 'persona':
      return post.personaId ?? PERSONA_NOT_AVAILABLE;
    case 'sentiment':
      return post.sentiment;
    default:
      return 'all';
  }
}

function inSeries(post: ListeningPost, series: ChartSeries): boolean {
  if (series.dimension === 'all') return true;
  const listed = series.values.includes(dimensionValue(post, series.dimension));
  return series.exclude ? !listed : listed;
}

/**
 * The single source for a point on the dashboard. The chart's count is this
 * list's length and the drill-down renders this list, so they cannot disagree.
 */
export function postsAtPoint(
  posts: readonly ListeningPost[],
  date: string,
  series: ChartSeries,
): ListeningPost[] {
  return posts
    .filter((post) => post.date === date && inSeries(post, series))
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

export const TOTAL_SERIES: ChartSeries = {
  id: 'total',
  label: 'All posts',
  dimension: 'all',
  values: [],
};

export const SENTIMENT_SERIES: readonly ChartSeries[] = SENTIMENTS.map((sentiment) => ({
  id: sentiment,
  label: sentiment[0].toUpperCase() + sentiment.slice(1),
  dimension: 'sentiment',
  values: [sentiment],
}));

/**
 * The lines for a breakdown: the largest few, then Other, so the series always
 * partition the posts. Ranked on `universe` rather than on the filtered posts,
 * so narrowing a filter does not repaint the lines that remain.
 */
export function buildSeries(
  universe: readonly ListeningPost[],
  dimension: Dimension,
  labels: Record<string, string>,
  limit = 4,
): ChartSeries[] {
  if (dimension === 'all') return [TOTAL_SERIES];
  if (dimension === 'sentiment') return [...SENTIMENT_SERIES];
  const counts = new Map<string, number>();
  for (const post of universe) {
    const value = dimensionValue(post, dimension);
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  const ranked = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], DEFAULT_LOCALE))
    .map(([value]) => value);
  const top = ranked.slice(0, limit);
  const series: ChartSeries[] = top.map((value) => ({
    id: value,
    label: labels[value] ?? value,
    dimension,
    values: [value],
  }));
  if (ranked.length > top.length) {
    series.push({ id: 'other', label: 'Other', dimension, values: top, exclude: true });
  }
  return series;
}

export type DailyRow = { date: string } & Record<string, string | number>;

/** One row a day, each count taken from `postsAtPoint`. */
export function dailyRows(
  posts: readonly ListeningPost[],
  dates: readonly string[],
  series: readonly ChartSeries[],
): DailyRow[] {
  const byDate = new Map<string, ListeningPost[]>();
  for (const post of posts) {
    const bucket = byDate.get(post.date);
    if (bucket) bucket.push(post);
    else byDate.set(post.date, [post]);
  }
  return dates.map((date) => {
    const row: DailyRow = { date };
    for (const line of series) {
      row[line.id] = postsAtPoint(byDate.get(date) ?? [], date, line).length;
    }
    return row;
  });
}

export const DIMENSIONS: readonly { value: Dimension; label: string }[] = [
  { value: 'all', label: 'No breakdown' },
  { value: 'topic', label: 'Topic' },
  { value: 'channel', label: 'Channel' },
  { value: 'persona', label: 'Persona' },
];

export const PERIOD_DAYS: readonly number[] = [7, 14, LISTENING_WINDOW_DAYS];

export interface DashboardFilters {
  query?: QueryFilters;
  dates: readonly string[];
  topicId: string;
  channel: string;
}

/** What every chart, tile and table on the dashboard reads. 'all' means no filter. */
export function filterPosts(
  posts: readonly ListeningPost[],
  filters: DashboardFilters,
): ListeningPost[] {
  const days = new Set(filters.dates);
  return (filters.query ? postsForQuery(posts, filters.query) : posts).filter(
    (post) =>
      days.has(post.date) &&
      (filters.topicId === 'all' || post.topicId === filters.topicId) &&
      (filters.channel === 'all' || post.channel === filters.channel),
  );
}

/** Every id a series can carry, against the name it shows. */
export function seriesLabels(
  topics: readonly Pick<ListeningTopic, 'id' | 'name'>[],
  personas: readonly { id: string; name: string }[],
): Record<string, string> {
  return Object.fromEntries([
    ...topics.map((topic) => [topic.id, topic.name]),
    ...LISTENING_CHANNELS.map((channel) => [channel.id, channel.label]),
    ...personas.map((persona) => [persona.id, persona.name]),
    [PERSONA_NOT_AVAILABLE, PERSONA_NOT_AVAILABLE_LABEL],
  ]);
}

export interface ListeningKpis {
  total: number;
  negativeShare: number;
  /** Positive share minus negative share, from -1 to 1. */
  netSentiment: number;
  crisisFlagged: number;
}

export function listeningKpis(
  posts: readonly ListeningPost[],
  flaggedIds: ReadonlySet<string> = new Set(),
): ListeningKpis {
  const total = posts.length;
  const positive = posts.filter((p) => p.sentiment === 'positive').length;
  const negative = posts.filter((p) => p.sentiment === 'negative').length;
  return {
    total,
    negativeShare: total > 0 ? negative / total : 0,
    netSentiment: total > 0 ? (positive - negative) / total : 0,
    crisisFlagged: posts.filter((p) => p.crisis || flaggedIds.has(p.id)).length,
  };
}

/* ------------------------------------------------------------------ */
/* FR-3.4.03 Alert rules                                               */
/* ------------------------------------------------------------------ */

export interface RuleDraft {
  name: string;
  queryId: string;
  metric: AlertMetric;
  thresholdText: string;
  destinationKind: DestinationKind;
  destinationChannel: string;
  enabled: boolean;
}

export type RuleDraftErrors = Partial<
  Record<'name' | 'queryId' | 'thresholdText' | 'destinationChannel', string>
>;

export function emptyRuleDraft(queryId = ''): RuleDraft {
  return {
    name: '',
    queryId,
    metric: 'volume-spike',
    thresholdText: '50',
    destinationKind: 'Slack',
    destinationChannel: '#social-listening-alerts',
    enabled: true,
  };
}

export function draftFromRule(rule: AlertRule): RuleDraft {
  const { id: _id, thresholdPct, ...rest } = rule;
  return { ...rest, thresholdText: String(thresholdPct) };
}

export function validateRuleDraft(draft: RuleDraft): RuleDraftErrors {
  const errors: RuleDraftErrors = {};
  if (!draft.name.trim()) errors.name = 'Give the rule a name.';
  if (!draft.queryId) errors.queryId = 'Choose the query this rule watches.';
  const threshold = Number(draft.thresholdText);
  if (!draft.thresholdText.trim() || !Number.isFinite(threshold) || threshold <= 0) {
    errors.thresholdText = 'Enter a threshold above zero.';
  } else if (draft.metric === 'negative-share' && threshold > 100) {
    errors.thresholdText = 'A share cannot be above 100%.';
  }
  const channel = draft.destinationChannel.trim();
  if (!channel) {
    errors.destinationChannel = 'Name the channel the alert goes to.';
  } else if (draft.destinationKind === 'Slack' && !channel.startsWith('#')) {
    errors.destinationChannel = 'A Slack channel starts with #.';
  }
  return errors;
}

export type RuleSaveResult =
  | { ok: true; record: Omit<AlertRule, 'id'> }
  | { ok: false; errors: RuleDraftErrors };

export function ruleFromDraft(draft: RuleDraft): RuleSaveResult {
  const errors = validateRuleDraft(draft);
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  const { thresholdText, ...rest } = draft;
  return {
    ok: true,
    record: {
      ...rest,
      name: draft.name.trim(),
      destinationChannel: draft.destinationChannel.trim(),
      thresholdPct: Number(thresholdText),
    },
  };
}

export interface AlertEvaluation {
  crossed: boolean;
  todayPosts: number;
  baselinePerDay: number;
  /** Human line carried in the alert: what moved, from what, to what. */
  change: string;
}

export function evaluateAlertRule(
  rule: Pick<AlertRule, 'metric' | 'thresholdPct'>,
  query: QueryFilters | undefined,
  posts: readonly ListeningPost[],
  today: string = TODAY,
): AlertEvaluation {
  const matched = query ? postsForQuery(posts, query) : [];
  const baselineDates = new Set(windowDates(ALERT_BASELINE_DAYS, addDays(today, -1)));
  const current = matched.filter((p) => p.date === today);
  const baseline = matched.filter((p) => baselineDates.has(p.date));
  const baselinePerDay = baseline.length / ALERT_BASELINE_DAYS;
  const enough = current.length >= MIN_ALERT_SAMPLE;

  if (rule.metric === 'volume-spike') {
    const changePct =
      baselinePerDay > 0 ? ((current.length - baselinePerDay) / baselinePerDay) * 100 : null;
    return {
      crossed: enough && changePct !== null && changePct >= rule.thresholdPct,
      todayPosts: current.length,
      baselinePerDay,
      change: `Volume ${fmtChange(changePct)}: ${current.length} posts today against ${baselinePerDay.toFixed(1)} a day over the last ${ALERT_BASELINE_DAYS} days`,
    };
  }
  const shareOf = (list: readonly ListeningPost[]): number =>
    list.length > 0 ? list.filter((p) => p.sentiment === 'negative').length / list.length : 0;
  const share = shareOf(current);
  return {
    crossed: enough && share * 100 >= rule.thresholdPct,
    todayPosts: current.length,
    baselinePerDay,
    change: `Negative share ${fmtShare(share)} today against ${fmtShare(shareOf(baseline))} over the last ${ALERT_BASELINE_DAYS} days`,
  };
}

export function dashboardLink(queryId: string): string {
  return `/listening?tab=dashboard&query=${queryId}`;
}

/** FR-3.4.03. Query name, the change and a dashboard link, every time. */
export function alertMessage(
  queryName: string,
  queryId: string,
  change: string,
  test = false,
): string {
  return `${test ? 'Test alert. ' : ''}${queryName}. ${change}. Dashboard: ${dashboardLink(queryId)}`;
}

/** Seconds a simulated post takes to land. Always inside the five-minute target. */
function deliveryLatencySeconds(id: string): number {
  return 12 + Math.round(stableFraction(`delivery|${id}`) * 170);
}

/** The demo clock is the end of the day, so a delivery lands on it, never after it. */
function deliveryTimes(id: string, deliveredMs: number): { sentAt: string; deliveredAt: string } {
  return {
    sentAt: isoAt(deliveredMs - deliveryLatencySeconds(id) * 1000),
    deliveredAt: isoAt(deliveredMs),
  };
}

export function buildRuleDelivery(
  id: string,
  kind: 'test' | 'alert',
  rule: AlertRule,
  query: ListeningQuery,
  evaluation: AlertEvaluation,
  deliveredMs: number = DEMO_NOW_MS,
): AlertDelivery {
  return {
    id,
    kind,
    ruleId: rule.id,
    brandIds: query.brandIds,
    businessUnitIds: query.businessUnitIds,
    queryName: query.name,
    change: evaluation.change,
    dashboardLink: dashboardLink(query.id),
    message: alertMessage(query.name, query.id, evaluation.change, kind === 'test'),
    destinationKind: rule.destinationKind,
    destinationChannel: rule.destinationChannel,
    ...deliveryTimes(id, deliveredMs),
    simulated: true,
  };
}

export function deliveryMinutes(delivery: Pick<AlertDelivery, 'sentAt' | 'deliveredAt'>): number {
  return (Date.parse(delivery.deliveredAt) - Date.parse(delivery.sentAt)) / 60_000;
}

/** FR-3.4.03 acceptance check. */
export function deliveredWithinTarget(
  delivery: Pick<AlertDelivery, 'sentAt' | 'deliveredAt'>,
): boolean {
  return deliveryMinutes(delivery) <= DELIVERY_TARGET_MINUTES;
}

/* ------------------------------------------------------------------ */
/* FR-3.4.04 Weekly summary                                            */
/* ------------------------------------------------------------------ */

export function weekWindows(weekEnd: string = TODAY): {
  current: string[];
  previous: string[];
} {
  return { current: windowDates(7, weekEnd), previous: windowDates(7, addDays(weekEnd, -7)) };
}

function changeBetween(current: number, previous: number): number | null {
  return previous > 0 ? ((current - previous) / previous) * 100 : null;
}

function exampleFrom(post: ListeningPost): SummaryExample {
  return {
    postId: post.id,
    text: post.text,
    sentiment: post.sentiment,
    channel: post.channel,
    date: post.date,
  };
}

/** The newest negative and newest positive post, so an example does not flatter. */
function examplesFor(posts: readonly ListeningPost[]): SummaryExample[] {
  const newest = [...posts].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  const chosen = [
    newest.find((p) => p.sentiment === 'negative'),
    newest.find((p) => p.sentiment === 'positive'),
    ...newest,
  ].filter((p): p is ListeningPost => Boolean(p));
  return [...new Set(chosen)].slice(0, SUMMARY_EXAMPLES_PER_TOPIC).map(exampleFrom);
}

export interface SummaryContext {
  scope: ListeningScope;
  label: string;
  brandIds: string[];
  businessUnitIds: string[];
}

/** The brands and units a summary for this scope speaks for. */
export function summaryContext(
  scope: ListeningScope,
  db: SeedDB,
  brandUnits: Record<string, string[]>,
): SummaryContext {
  const brandIds = scope.brandId ? [scope.brandId] : db.brands.map((brand) => brand.id);
  return {
    scope,
    label: scopeLabel(scope, db),
    brandIds,
    businessUnitIds: scope.businessUnitId
      ? [scope.businessUnitId]
      : unitsOf(brandIds, brandUnits),
  };
}

export function buildWeeklySummary(
  posts: readonly ListeningPost[],
  topics: readonly ListeningTopic[],
  context: SummaryContext,
  weekEnd: string = TODAY,
): SummaryDraft {
  const { current, previous } = weekWindows(weekEnd);
  const inCurrent = new Set(current);
  const inPrevious = new Set(previous);
  const thisWeek = posts.filter((p) => inCurrent.has(p.date));
  const lastWeek = posts.filter((p) => inPrevious.has(p.date));

  const summaryTopics: SummaryTopic[] = topics
    .map((topic) => {
      const mine = thisWeek.filter((p) => p.topicId === topic.id);
      const before = lastWeek.filter((p) => p.topicId === topic.id).length;
      const negative = mine.filter((p) => p.sentiment === 'negative').length;
      return {
        topicId: topic.id,
        topicName: topic.name,
        posts: mine.length,
        previousPosts: before,
        changePct: changeBetween(mine.length, before),
        negativeShare: mine.length > 0 ? negative / mine.length : 0,
        note: '',
        examples: examplesFor(mine),
      };
    })
    .filter((topic) => topic.posts > 0)
    .sort((a, b) => b.posts - a.posts || a.topicName.localeCompare(b.topicName, DEFAULT_LOCALE))
    .slice(0, SUMMARY_TOPIC_LIMIT);

  const change = changeBetween(thisWeek.length, lastWeek.length);
  const lead = summaryTopics[0];
  const narrative = lead
    ? `Conversation ran at ${thisWeek.length} posts, ${fmtChange(change)} on the previous week. ${lead.topicName} led with ${lead.posts} posts and a negative share of ${fmtShare(lead.negativeShare)}.`
    : '';

  return {
    id: `LSD-${current[current.length - 1]}-${scopeKey(context.scope)}`,
    scopeKey: scopeKey(context.scope),
    scopeLabel: context.label,
    brandIds: context.brandIds,
    businessUnitIds: context.businessUnitIds,
    regionId: context.scope.regionId,
    weekStart: current[0],
    weekEnd: current[current.length - 1],
    title: `Listening summary, week ending ${fmtDate(current[current.length - 1])}`,
    narrative,
    totalPosts: thisWeek.length,
    previousTotalPosts: lastWeek.length,
    topics: summaryTopics,
  };
}

export type SummaryDraftErrors = Partial<Record<'title' | 'narrative' | 'topics', string>>;

export function validateSummaryDraft(draft: SummaryDraft): SummaryDraftErrors {
  const errors: SummaryDraftErrors = {};
  if (!draft.title.trim()) errors.title = 'Give the summary a title.';
  if (!draft.narrative.trim()) errors.narrative = 'Write the summary before publishing it.';
  if (draft.topics.length === 0) errors.topics = 'There are no topics in this scope to publish.';
  return errors;
}

/* ------------------------------------------------------------------ */
/* LIST-006 Who publishes the weekly summary, and who hears of it      */
/* ------------------------------------------------------------------ */

/** LIST-006. The Social Media Manager and the CMO publish; other analysts send it to the manager. */
export const SUMMARY_PUBLISHER_ROLES: readonly AppRole[] = ['CMO', 'Social Media Manager'];
export const canPublishSummary = (role: AppRole): boolean => SUMMARY_PUBLISHER_ROLES.includes(role);
export const SUMMARY_NOTICE_PREFIX = 'NTF-LSM-';
export const SUMMARY_MARKET_OWNER_ROLE = 'Market Research Analyst';

interface SummaryPerson {
  id: string;
  role: string;
  brandIds: readonly string[];
}

const summaryNotice = (id: string, recipientId: string, brandId: string, message: string, at: string): Notification => ({
  id, recipientStakeholderId: recipientId, notifKind: 'assignment', subjectEntity: 'Brand', subjectId: brandId,
  message, read: false, at, createdAt: at, updatedAt: at,
});

/** LIST-006: "Listening summary for the week ending Oct 31, 2026 from <person> is waiting for you to publish." */
export function summarySentNotices(
  draft: Pick<SummaryDraft, 'weekEnd' | 'scopeKey' | 'brandIds'>,
  sender: { id: string; name: string },
  people: readonly SummaryPerson[],
  at: string = DEMO_NOW_ISO,
): Notification[] {
  const message = `Listening summary for the week ending ${fmtDate(draft.weekEnd)} from ${sender.name} is waiting for you to publish.`;
  return people
    .filter((p) => p.role === 'Social Media Manager' && p.id !== sender.id)
    .map((p) => summaryNotice(`${SUMMARY_NOTICE_PREFIX}SND-${draft.scopeKey}-${draft.weekEnd}-${p.id}`, p.id, draft.brandIds[0] ?? '', message, at));
}

/**
 * LIST-006: on publish the Market Research Analyst holding any brand covered is told:
 * "Listening summary for the week ending Oct 31, 2026 is on Market intelligence (Sparkle Dish, Silk Hair)."
 * A summary over the whole scope covers the brands its publisher holds.
 */
export function summaryPublishedNotices(
  summary: Pick<PublishedSummary, 'id' | 'weekEnd' | 'brandIds'>,
  publisher: { id: string; brandIds: readonly string[] },
  people: readonly SummaryPerson[],
  brandName: (id: string) => string,
  at: string = DEMO_NOW_ISO,
): Notification[] {
  const covered = [...(summary.brandIds.length > 0 ? summary.brandIds : publisher.brandIds)].sort();
  const names = covered.map(brandName).join(', ');
  const message = `Listening summary for the week ending ${fmtDate(summary.weekEnd)} is on Market intelligence${names ? ` (${names})` : ''}.`;
  return people
    .filter((p) => p.role === SUMMARY_MARKET_OWNER_ROLE && p.id !== publisher.id && (covered.length === 0 || covered.some((b) => p.brandIds.includes(b))))
    /* Filed under a brand the reader holds, so the bell shows it. */
    .map((p) => summaryNotice(`${SUMMARY_NOTICE_PREFIX}PUB-${summary.id}-${p.id}`, p.id, covered.find((b) => p.brandIds.includes(b)) ?? covered[0] ?? '', message, at));
}

/** FR-3.4.04. The dated record M3.1 lists in its source log. */
export function publishSummary(
  draft: SummaryDraft,
  id: string,
  publishedByStakeholderId: string,
  existing: readonly PublishedSummary[],
  publishedAt: string = DEMO_NOW_ISO,
): PublishedSummary {
  const { id: _draftId, ...content } = draft;
  const earlier = existing.filter(
    (s) => s.scopeKey === draft.scopeKey && s.weekEnd === draft.weekEnd,
  );
  return {
    ...content,
    id,
    publishedAt,
    publishedDate: publishedAt.slice(0, 10),
    publishedByStakeholderId,
    revision: earlier.length + 1,
    sourceModule: 'M3.4',
    sourceLabel: 'Social listening weekly summary (simulated sources)',
    simulated: true,
  };
}

/* ------------------------------------------------------------------ */
/* FR-3.4.05 Escalation                                                */
/* ------------------------------------------------------------------ */

export type TimerState = 'inside' | 'breached' | 'met' | 'met-late';

export interface ResponseTimer {
  state: TimerState;
  elapsedMinutes: number;
  /** Negative once the target has passed. */
  remainingMinutes: number;
  /** ISO timestamp the response is due by. */
  deadlineAt: string;
  label: string;
  /** Whether the timer shows red. */
  red: boolean;
}

/** Elapsed time is read off the demo clock, plus any time the presenter added. */
export function responseTimer(
  escalation: Pick<
    Escalation,
    'openedAt' | 'targetMinutes' | 'respondedAt' | 'clockOffsetMinutes'
  >,
  nowMs: number = DEMO_NOW_MS,
): ResponseTimer {
  const opened = Date.parse(escalation.openedAt);
  const deadline = opened + escalation.targetMinutes * 60_000;
  const responded = escalation.respondedAt ? Date.parse(escalation.respondedAt) : null;
  const clock = responded ?? nowMs + escalation.clockOffsetMinutes * 60_000;
  const elapsedMinutes = (clock - opened) / 60_000;
  const remainingMinutes = escalation.targetMinutes - elapsedMinutes;
  const missed = remainingMinutes < 0;
  const over = fmtMinutes(-remainingMinutes);

  let state: TimerState;
  let label: string;
  if (responded !== null) {
    state = missed ? 'met-late' : 'met';
    label = missed
      ? `Responded ${over} after the target`
      : `Responded in ${fmtMinutes(elapsedMinutes)}`;
  } else {
    state = missed ? 'breached' : 'inside';
    label = missed ? `${over} over target` : `${fmtMinutes(remainingMinutes)} left`;
  }
  return {
    state,
    elapsedMinutes,
    remainingMinutes,
    deadlineAt: isoAt(deadline),
    label,
    red: missed,
  };
}

/** The moment a response is recorded: the demo clock plus any time added to this timer. */
export function escalationClock(
  escalation: Pick<Escalation, 'clockOffsetMinutes'>,
  nowMs: number = DEMO_NOW_MS,
): string {
  return isoAt(nowMs + escalation.clockOffsetMinutes * 60_000);
}

export function flaggedPostIds(escalations: readonly Pick<Escalation, 'postIds'>[]): Set<string> {
  return new Set(escalations.flatMap((e) => e.postIds));
}

/** Crisis-flagged posts that have not reached corporate communications. */
export function unroutedCrisisPosts(
  posts: readonly ListeningPost[],
  escalations: readonly Pick<Escalation, 'postIds'>[],
): ListeningPost[] {
  const routed = flaggedPostIds(escalations);
  return posts.filter((post) => post.crisis && !routed.has(post.id));
}

/** FR-3.4.05: crisis alerts reach the PR Lead. */
export const CRISIS_LEAD_ROLE: AppRole = 'PR Lead / Corporate Communications Manager';

/** The PR Lead, else the corporate communications lead for a brand, else any of them. */
export function escalationOwnerFor(db: Pick<SeedDB, 'stakeholders'>, brandId: string): string {
  const team = db.stakeholders.filter((s) => s.role === 'Corporate Comms Manager');
  const owner =
    db.stakeholders.find((s) => s.role === CRISIS_LEAD_ROLE) ??
    team.find((s) => s.brandIds.includes(brandId)) ??
    team[0] ??
    db.stakeholders.find((s) => s.role === 'CMO') ??
    db.stakeholders[0];
  return owner.id;
}

export function activeIncidentFor(
  incidents: readonly CrisisIncident[],
  brandId: string,
): CrisisIncident | undefined {
  return incidents.find(
    (incident) => incident.status === 'Active' && incident.affectedBrandIds.includes(brandId),
  );
}

export interface EscalationInput {
  id: string;
  title: string;
  posts: readonly Pick<ListeningPost, 'id' | 'regionId'>[];
  brandId: string;
  brandName: string;
  businessUnitIds: string[];
  ownerStakeholderId: string;
  openedAt?: string;
  crisisIncidentId?: string;
}

/** LIST-003. A pack that names its crisis watch rule gets it in place of the generic one. */
function watchRuleOf(rule: AlertRule, watch?: { name: string; thresholdPct: number }): AlertRule {
  return watch ? { ...rule, name: watch.name, thresholdPct: watch.thresholdPct } : rule;
}

/** Every crisis post goes the same way: to corporate communications, with a timer. */
export function buildEscalation(input: EscalationInput): Escalation {
  const count = input.posts.length;
  return {
    id: input.id,
    title: input.title,
    postIds: input.posts.map((p) => p.id),
    brandId: input.brandId,
    brandIds: [input.brandId],
    businessUnitIds: input.businessUnitIds,
    regionId: input.posts[0]?.regionId,
    routedTo: ROUTED_TEAM,
    alert: `${input.title}. ${count} crisis-flagged ${count === 1 ? 'post' : 'posts'} on ${input.brandName}, routed to ${ROUTED_TEAM.toLowerCase()}.`,
    ownerStakeholderId: input.ownerStakeholderId,
    openedAt: input.openedAt ?? DEMO_NOW_ISO,
    targetMinutes: DEFAULT_RESPONSE_TARGET_MINUTES,
    crisisIncidentId: input.crisisIncidentId,
    clockOffsetMinutes: 0,
  };
}

export const ESCALATION_DESTINATION = {
  kind: 'Teams' as DestinationKind,
  channel: 'Corporate communications / Crisis alerts',
};

export function buildEscalationDelivery(
  id: string,
  escalation: Escalation,
  deliveredMs: number = Date.parse(escalation.openedAt),
): AlertDelivery {
  const link = '/listening?tab=escalations';
  return {
    id,
    kind: 'escalation',
    escalationId: escalation.id,
    brandIds: escalation.brandIds,
    businessUnitIds: escalation.businessUnitIds,
    regionId: escalation.regionId,
    queryName: escalation.title,
    change: `Response due within ${fmtMinutes(escalation.targetMinutes)}`,
    dashboardLink: link,
    message: `${escalation.alert} Dashboard: ${link}`,
    destinationKind: ESCALATION_DESTINATION.kind,
    destinationChannel: ESCALATION_DESTINATION.channel,
    ...deliveryTimes(id, deliveredMs),
    simulated: true,
  };
}

/** FR-3.4.05: the person it went to hears of it at once, on top of the delivery log. */
export function crisisAlert(escalation: Pick<Escalation, 'id' | 'brandId' | 'ownerStakeholderId' | 'title' | 'openedAt' | 'crisisIncidentId'>): Notification {
  return {
    id: `NTF-CRS-${escalation.id}`,
    recipientStakeholderId: escalation.ownerStakeholderId,
    notifKind: 'assignment',
    subjectEntity: escalation.crisisIncidentId ? 'CrisisIncident' : 'Brand',
    subjectId: escalation.crisisIncidentId ?? escalation.brandId,
    message: `Crisis alert: ${escalation.title}.`,
    read: false,
    at: escalation.openedAt,
    createdAt: escalation.openedAt,
    updatedAt: escalation.openedAt,
  };
}

/** Deterministic, so an existing notice is found by id and never written twice. */
export function breachNoticeId(escalationId: string): string {
  return `NTF-LST-${escalationId}`;
}

export function breachNotice(escalation: Escalation, nowMs: number = DEMO_NOW_MS): Notification {
  const timer = responseTimer(escalation, nowMs);
  return {
    id: breachNoticeId(escalation.id),
    recipientStakeholderId: escalation.ownerStakeholderId,
    notifKind: 'sla-breach',
    subjectEntity: escalation.crisisIncidentId ? 'CrisisIncident' : 'Brand',
    subjectId: escalation.crisisIncidentId ?? escalation.brandId,
    message: `Response target missed on "${escalation.title}": ${fmtMinutes(escalation.targetMinutes)} target, ${timer.label}.`,
    read: false,
    at: timer.deadlineAt,
    createdAt: timer.deadlineAt,
    updatedAt: timer.deadlineAt,
  };
}

/**
 * FR-3.4.05. The notices still owed. Pure and idempotent: once a notice is in
 * `notifications` this returns nothing for that escalation, however often it
 * runs, and it reads every escalation, so the active scope cannot hide a breach.
 */
export function breachNoticesDue(
  escalations: readonly Escalation[],
  notifications: readonly Pick<Notification, 'id'>[],
  nowMs: number = DEMO_NOW_MS,
  watchersOf?: (escalation: Escalation) => readonly string[],
): Notification[] {
  const sent = new Set(notifications.map((n) => n.id));
  const breached = escalations.filter((e) => responseTimer(e, nowMs).state === 'breached');
  /* LIST-003: the crisis watcher hears of a missed target too, on its own copy. */
  const watched = watchersOf
    ? breached.flatMap((e) => {
        const notice = breachNotice(e, nowMs);
        return notifyEach(watchersOf(e), e.ownerStakeholderId, (to) => watchBreachNoticeId(e.id, to), {
          kind: notice.notifKind,
          subjectEntity: notice.subjectEntity,
          subjectId: notice.subjectId,
          message: `${notice.message} You are watching it for ${e.crisisIncidentId}.`,
          at: notice.at,
        }).filter((n) => !sent.has(n.id));
      })
    : [];
  return [...breached.filter((e) => !sent.has(breachNoticeId(e.id))).map((e) => breachNotice(e, nowMs)), ...watched];
}

/* ------------------------------------------------------------------ */
/* LIST-003 The crisis watcher                                         */
/* ------------------------------------------------------------------ */

/**
 * LIST-003 (decided). Corporate communications keeps owning an escalation (LIST-005,
 * WF-009); an escalation raised under an active crisis incident also names its crisis
 * watcher, the brand's Social Media Specialist, who hears of it and of a missed target.
 */
export function escalationWatcherIds(
  escalation: Pick<Escalation, 'brandId' | 'crisisIncidentId' | 'ownerStakeholderId'>,
  people: readonly Pick<Stakeholder, 'id' | 'name' | 'role' | 'brandIds' | 'regionId'>[],
): string[] {
  if (!escalation.crisisIncidentId) return [];
  const watcher = watcherFor(people, escalation.brandId);
  return watcher && watcher.id !== escalation.ownerStakeholderId ? [watcher.id] : [];
}

/** Every notice a crisis watcher gets about an escalation starts with this (the bell opens Escalations). */
export const WATCH_NOTICE_PREFIX = 'NTF-WCH-';
export const watchEscalationNoticeId = (escalationId: string, watcherId: string): string =>
  `${WATCH_NOTICE_PREFIX}ESC-${escalationId}-${watcherId}`;
export const watchBreachNoticeId = (escalationId: string, watcherId: string): string =>
  `${breachNoticeId(escalationId)}-W-${watcherId}`;

/** "New escalation under CRI-002: <title>. Owner: <name>, respond by <time>." to each watcher. */
export function escalationWatchNotices(
  escalation: Pick<Escalation, 'id' | 'brandId' | 'title' | 'crisisIncidentId' | 'ownerStakeholderId' | 'openedAt' | 'targetMinutes' | 'clockOffsetMinutes' | 'respondedAt'>,
  people: readonly Pick<Stakeholder, 'id' | 'name' | 'role' | 'brandIds' | 'regionId'>[],
  actorId = '',
): Notification[] {
  const ownerName = people.find((p) => p.id === escalation.ownerStakeholderId)?.name ?? escalation.ownerStakeholderId;
  const due = fmtDate(responseTimer(escalation).deadlineAt);
  return notifyEach(escalationWatcherIds(escalation, people), actorId, (to) => watchEscalationNoticeId(escalation.id, to), {
    kind: 'crisis',
    subjectEntity: 'CrisisIncident',
    subjectId: escalation.crisisIncidentId ?? escalation.brandId,
    message: `New escalation under ${escalation.crisisIncidentId}: ${escalation.title}. Owner: ${ownerName}, respond by ${due}.`,
    at: escalation.openedAt,
  });
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

const CRISIS_WINDOW = { breachedHoursAgo: 6, insideMinutesAgo: 45 };

function channelsFor(model: BusinessModel): ListeningChannel[] {
  return LISTENING_CHANNELS.filter(
    (c) => model === 'mixed' || c.applies === 'both' || c.applies === model,
  );
}

function brandUnitsOf(db: SeedDB): Record<string, string[]> {
  const units: Record<string, string[]> = {};
  for (const brand of db.brands) {
    const fromCampaigns = db.campaigns
      .filter((c) => c.brandId === brand.id)
      .map((c) => c.businessUnitId);
    units[brand.id] = fromCampaigns.length > 0 ? [...new Set(fromCampaigns)] : [db.businessUnits[0].id];
  }
  return units;
}

/** The person who looks after a query: that brand's manager, else any of them. */
function queryOwner(db: SeedDB, brandIds: readonly string[]): string {
  const managers = db.stakeholders.filter((s) => s.role === 'Brand Manager');
  const owner =
    managers.find((s) => brandIds.some((id) => s.brandIds.includes(id))) ??
    managers[0] ??
    db.stakeholders[0];
  return owner.id;
}

interface PostSource {
  query: ListeningQuery;
  subject: string;
  voice: BrandVoice;
  model: BusinessModel;
  dailyBase: number;
  category?: CategoryVoice;
}

function modelOf(brandId: string, edb: EnterpriseDB): BusinessModel {
  return edb.brandProfiles.find((b) => b.brandId === brandId)?.businessModel ?? 'mixed';
}

function buildQueries(
  db: SeedDB,
  edb: EnterpriseDB,
  voice: PackVoice,
  brandUnits: Record<string, string[]>,
): PostSource[] {
  const sources: PostSource[] = [];
  const allLanguages = LISTENING_LANGUAGES.map((l) => l.code as string);
  const add = (
    query: Omit<ListeningQuery, 'id' | 'ownerStakeholderId' | 'businessUnitIds' | 'excludeTerms'>,
    rest: Omit<PostSource, 'query'>,
  ): void => {
    sources.push({
      ...rest,
      query: {
        ...query,
        id: `LQ-${pad(sources.length + 1, 3)}`,
        excludeTerms: SHARED_EXCLUDES,
        businessUnitIds: unitsOf(query.brandIds, brandUnits),
        ownerStakeholderId: queryOwner(db, query.brandIds),
      },
    });
  };
  const voiceOf = (brandId: string): BrandVoice => voice.brands[brandId] ?? FALLBACK_VOICE;
  const liveProducts = edb.products.filter((p) => p.status === 'Active');

  for (const brand of db.brands) {
    add(
      {
        name: `${brand.name} brand mentions`,
        kind: 'brand',
        brandIds: [brand.id],
        includeTerms: [
          brand.name,
          ...liveProducts.filter((p) => p.brandId === brand.id).map((p) => p.name),
        ],
        languages: allLanguages,
      },
      { subject: brand.name, voice: voiceOf(brand.id), model: modelOf(brand.id, edb), dailyBase: 6 },
    );
  }
  for (const product of liveProducts) {
    add(
      {
        name: `${product.name} product mentions`,
        kind: 'brand',
        productId: product.id,
        brandIds: [product.brandId],
        includeTerms: [product.name],
        languages: allLanguages,
      },
      {
        subject: product.name,
        voice: voiceOf(product.brandId),
        model: modelOf(product.brandId, edb),
        dailyBase: 3,
      },
    );
  }
  for (const competitor of db.competitors) {
    const brandIds =
      competitor.focusBrandIds.length > 0 ? competitor.focusBrandIds : db.brands.map((b) => b.id);
    add(
      {
        name: `${competitor.name} competitor watch`,
        kind: 'competitor',
        brandIds,
        includeTerms: [competitor.name],
        languages: allLanguages,
      },
      {
        subject: competitor.name,
        voice: voiceOf(brandIds[0]),
        model: modelOf(brandIds[0], edb),
        dailyBase: 2,
      },
    );
  }
  for (const category of voice.categories) {
    const brandIds = db.brands
      .filter((b) => {
        const model = modelOf(b.id, edb);
        return model === 'mixed' || model === category.applies;
      })
      .map((b) => b.id);
    add(
      {
        name: category.name,
        kind: 'category',
        brandIds,
        includeTerms: category.include,
        languages: ['en'],
      },
      {
        subject: category.name,
        voice: FALLBACK_VOICE,
        model: category.applies,
        dailyBase: 4,
        category,
      },
    );
  }
  return sources;
}

function buildTopics(voice: PackVoice): ListeningTopic[] {
  const named = new Map<string, Omit<ListeningTopic, 'id'>>();
  const note = (name: string, audience: 'B2B' | 'B2C', crisis = false): void => {
    const known = named.get(name);
    named.set(name, {
      name,
      crisis,
      audience: known && known.audience !== audience ? 'both' : audience,
    });
  };
  for (const brand of Object.values(voice.brands)) {
    for (const topic of brand.topics) note(topic.topic, topic.audience);
  }
  for (const category of voice.categories) note(category.topic, category.applies);
  note(voice.crisis.topic, 'B2C', true);
  return [...named.values()].map((topic, index) => ({
    ...topic,
    id: `LTP-${pad(index + 1, 3)}`,
    audience: topic.crisis ? 'both' : topic.audience,
  }));
}

type RawPost = Omit<ListeningPost, 'id'>;

function postTime(date: string, key: string): string {
  const hour = 6 + Math.floor(stableFraction(`${key}|h`) * 17);
  const minute = Math.floor(stableFraction(`${key}|m`) * 60);
  const second = Math.floor(stableFraction(`${key}|s`) * 60);
  return `${date}T${pad(hour, 2)}:${pad(minute, 2)}:${pad(second, 2)}Z`;
}

function generateRegularPosts(
  pack: DemoPackId,
  db: SeedDB,
  sources: readonly PostSource[],
  topicId: (name: string) => string,
): RawPost[] {
  const posts: RawPost[] = [];
  const dates = windowDates();

  for (const source of sources) {
    const { query, voice, category } = source;
    const channels = channelsFor(source.model);
    const salt = `${pack}|${query.id}`;
    const positive = 0.34 + 0.16 * stableFraction(`${salt}|pos`);
    const negative = 0.14 + 0.1 * stableFraction(`${salt}|neg`);

    for (const date of dates) {
      const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
      const weekend = weekday === 0 || weekday === 6;
      const swing = 0.8 + 0.4 * stableFraction(`${salt}|${date}|volume`);
      const count = Math.max(1, Math.round(source.dailyBase * swing * (weekend ? 0.7 : 1)));

      for (let index = 0; index < count; index += 1) {
        const key = `${salt}|${date}|${index}`;
        const region = pick(db.regions, `${key}|region`);
        const channel = pick(channels, `${key}|channel`);
        const sentiment = weighted<Sentiment>(
          [['positive', positive], ['negative', negative], ['neutral', 1]],
          stableFraction(`${key}|sentiment`),
        );
        const scoped = {
          brandIds: query.brandIds,
          businessUnitIds: query.businessUnitIds,
          regionId: region.id,
        };

        if (category) {
          const frames = CATEGORY_LINES[category.applies][sentiment];
          posts.push({
            ...scoped,
            date,
            at: postTime(date, key),
            topicId: topicId(category.topic),
            channel: channel.id,
            sentiment,
            language: 'en',
            text: fill(pick(frames, `${key}|frame`), { term: pick(category.include, `${key}|term`) }),
            crisis: false,
          });
          continue;
        }

        const topic = pick(voice.topics, `${key}|topic`);
        const language = weighted(
          LANGUAGE_MIX[region.code] ?? LANGUAGE_MIX.AMER,
          stableFraction(`${key}|language`),
        );
        const frame =
          language === 'en'
            ? pick(CHANNEL_FRAMES[channel.id][sentiment], `${key}|frame`)
            : LANGUAGE_LINES[language][sentiment];
        const showsPersona =
          channel.exposesPersona &&
          voice.personaIds.length > 0 &&
          stableFraction(`${key}|persona`) < 0.65;

        posts.push({
          ...scoped,
          date,
          at: postTime(date, key),
          topicId: topicId(topic.topic),
          channel: channel.id,
          sentiment,
          language,
          text: fill(frame, { subject: source.subject, ...topic }),
          personaId: showsPersona ? pick(voice.personaIds, `${key}|who`) : undefined,
          crisis: false,
        });
      }

      if (stableFraction(`${salt}|${date}|noise`) < 0.3) {
        const key = `${salt}|${date}|noise`;
        posts.push({
          brandIds: query.brandIds,
          businessUnitIds: query.businessUnitIds,
          regionId: pick(db.regions, `${key}|region`).id,
          date,
          at: postTime(date, key),
          topicId: topicId(category?.topic ?? voice.topics[0].topic),
          channel: 'social',
          sentiment: 'neutral',
          language: 'en',
          text: fill(pick(NOISE_LINES, `${key}|frame`), {
            subject: category ? category.include[0] : source.subject,
          }),
          crisis: false,
        });
      }
    }
  }
  return posts;
}

interface CrisisCluster {
  title: string;
  openedMs: number;
  posts: RawPost[];
}

function generateCrisisClusters(
  pack: DemoPackId,
  db: SeedDB,
  brandId: string,
  regionIds: readonly string[],
  topicIdValue: string,
  voice: PackVoice,
  brandUnits: Record<string, string[]>,
  model: BusinessModel,
): CrisisCluster[] {
  const brandName = db.brands.find((b) => b.id === brandId)?.name ?? '';
  const channels = channelsFor(model).map((c) => c.id);
  const breachedOpened = DEMO_NOW_MS - CRISIS_WINDOW.breachedHoursAgo * 3_600_000;
  const insideOpened = DEMO_NOW_MS - CRISIS_WINDOW.insideMinutesAgo * 60_000;
  const firstRegion = regionIds[0] ?? db.regions[0].id;
  const secondRegion =
    regionIds[1] ?? db.regions.find((r) => r.id !== firstRegion)?.id ?? firstRegion;

  /* Posts arrive before the escalation that collects them, spread back from
     the moment it opened, so the spike shows on the last two days. */
  const cluster = (
    name: string,
    regionId: string,
    openedMs: number,
    count: number,
    spreadMinutes: number,
  ): RawPost[] =>
    Array.from({ length: count }, (_, index) => {
      const key = `${pack}|crisis|${name}|${index}`;
      const at = isoAt(openedMs - (spreadMinutes * (index + 1) * 60_000) / count);
      return {
        brandIds: [brandId],
        businessUnitIds: brandUnits[brandId] ?? [],
        regionId,
        date: at.slice(0, 10),
        at: `${at.slice(0, 19)}Z`,
        topicId: topicIdValue,
        channel: pick(channels, `${key}|channel`),
        sentiment: 'negative',
        language: 'en',
        text: fill(voice.crisis.lines[index % voice.crisis.lines.length], { subject: brandName }),
        crisis: true,
      };
    });

  return [
    {
      title: voice.crisis.titles[0],
      openedMs: breachedOpened,
      posts: cluster('breached', firstRegion, breachedOpened, 24, 22 * 60),
    },
    {
      title: voice.crisis.titles[1],
      openedMs: insideOpened,
      posts: cluster('inside', secondRegion, insideOpened, 8, 75),
    },
  ];
}

function build(pack: DemoPackId): ListeningSeed {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const voice = PACK_VOICES[pack];
  const brandUnits = brandUnitsOf(db);
  const sources = buildQueries(db, edb, voice, brandUnits);
  const queries = sources.map((source) => source.query);
  const topics = buildTopics(voice);
  const topicId = (name: string): string =>
    topics.find((topic) => topic.name === name)?.id ?? topics[0].id;

  const incident =
    db.crisisIncidents.find((c) => c.status === 'Active') ?? db.crisisIncidents[0];
  const crisisBrandId = incident?.affectedBrandIds[0] ?? db.brands[0].id;
  const clusters = generateCrisisClusters(
    pack,
    db,
    crisisBrandId,
    incident?.affectedRegionIds ?? [],
    topicId(voice.crisis.topic),
    voice,
    brandUnits,
    modelOf(crisisBrandId, edb),
  );

  /* Ids follow time, and the clusters keep their rows so each escalation can
     name exactly the posts it collected. */
  const crisisRows = new Map<RawPost, number>();
  clusters.forEach((cluster, index) => {
    for (const post of cluster.posts) crisisRows.set(post, index);
  });
  const raw = [
    ...generateRegularPosts(pack, db, sources, topicId),
    ...clusters.flatMap((c) => c.posts),
  ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));

  const clusterPosts: ListeningPost[][] = clusters.map(() => []);
  const posts: ListeningPost[] = raw.map((post, index) => {
    const record = { ...post, id: `LSP-${pad(index + 1, 5)}` };
    const cluster = crisisRows.get(post);
    if (cluster !== undefined) clusterPosts[cluster].push(record);
    return record;
  });

  const brandName = db.brands.find((b) => b.id === crisisBrandId)?.name ?? '';
  const escalations = clusters.map((cluster, index) =>
    buildEscalation({
      id: `LES-${pad(index + 1, 3)}`,
      title: cluster.title,
      posts: clusterPosts[index],
      brandId: crisisBrandId,
      brandName,
      businessUnitIds: brandUnits[crisisBrandId] ?? [],
      ownerStakeholderId: escalationOwnerFor(db, crisisBrandId),
      openedAt: isoAt(cluster.openedMs),
      crisisIncidentId: incident?.id,
    }),
  );

  const brandQueries = sources
    .filter((source) => source.query.kind === 'brand' && !source.query.productId)
    .map((source) => source.query);
  const ruleFor = (
    index: number,
    query: ListeningQuery,
    metric: AlertMetric,
    thresholdPct: number,
  ): AlertRule => ({
    id: `LAR-${pad(index + 1, 3)}`,
    name: `${query.name}: ${metric === 'volume-spike' ? 'volume spike' : 'negative share'}`,
    queryId: query.id,
    metric,
    thresholdPct,
    destinationKind: index % 2 === 0 ? 'Slack' : 'Teams',
    destinationChannel: index % 2 === 0 ? '#social-listening-alerts' : 'Brand team / Listening alerts',
    enabled: true,
  });
  const crisisQuery =
    brandQueries.find((q) => q.brandIds.includes(crisisBrandId)) ?? brandQueries[0];
  const calmQuery = brandQueries.find((q) => q.id !== crisisQuery.id) ?? crisisQuery;
  const alertRules: AlertRule[] = [
    ...brandQueries.map((query, index) => ruleFor(index, query, 'volume-spike', 50)),
    watchRuleOf(ruleFor(brandQueries.length, crisisQuery, 'negative-share', 35), PACK_VOICES[pack].crisis.watchRule),
    ruleFor(brandQueries.length + 1, calmQuery, 'negative-share', 45),
  ];

  const queryOf = (rule: AlertRule): ListeningQuery =>
    queries.find((q) => q.id === rule.queryId) ?? queries[0];
  const deliveries: AlertDelivery[] = [];
  const nextDeliveryId = (): string => `LAD-${pad(deliveries.length + 1, 3)}`;
  const firstRule = alertRules[0];
  deliveries.push(
    buildRuleDelivery(
      nextDeliveryId(),
      'test',
      firstRule,
      queryOf(firstRule),
      evaluateAlertRule(firstRule, queryOf(firstRule), posts, addDays(TODAY, -2)),
      Date.parse(`${addDays(TODAY, -2)}T10:04:00Z`),
    ),
  );
  for (const rule of alertRules) {
    const evaluation = evaluateAlertRule(rule, queryOf(rule), posts);
    if (evaluation.crossed) {
      deliveries.push(
        buildRuleDelivery(
          nextDeliveryId(),
          'alert',
          rule,
          queryOf(rule),
          evaluation,
          Date.parse(`${TODAY}T18:02:00Z`),
        ),
      );
    }
  }
  for (const escalation of escalations) {
    deliveries.push(buildEscalationDelivery(nextDeliveryId(), escalation));
  }

  const everyBrand = db.brands.map((b) => b.id);
  const summaryDraft = buildWeeklySummary(
    postsMatchingAny(posts, queries),
    topics,
    summaryContext({}, db, brandUnits),
    addDays(TODAY, -7),
  );
  const publishedSummaries = [
    publishSummary(
      summaryDraft,
      'LPS-001',
      queryOwner(db, everyBrand),
      [],
      `${addDays(TODAY, -6)}T09:00:00Z`,
    ),
  ];

  return {
    queries,
    topics,
    posts,
    alertRules,
    alertDeliveries: deliveries.reverse(),
    escalations,
    publishedSummaries,
    brandUnits,
  };
}

const cache = new Map<DemoPackId, ListeningSeed>();

/** The listening seed for a pack, defaulting to the active one. */
export function getListeningSeed(pack: DemoPackId = activeDemoPackId()): ListeningSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const built = build(pack);
  cache.set(pack, built);
  return built;
}

/** Every persona id a pack's voice names, for the integrity test. */
export function voicePersonaIds(pack: DemoPackId): string[] {
  return Object.values(PACK_VOICES[pack].brands).flatMap((brand) => brand.personaIds);
}
