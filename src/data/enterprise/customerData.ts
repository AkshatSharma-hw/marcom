/**
 * The customer data layer's shared records: individuals, households, brand
 * relationships (SC-02), consent (SC-12, X1) and connectors (X7), plus the one
 * consent rule every module enforces.
 *
 * M2.2, X1, X7 and M7.2 all read these, so they are seeded once here. Consent
 * in particular must have a single definition: a send, an audience sync and an
 * ad upload that each worked it out for themselves would eventually disagree,
 * and that disagreement is the compliance failure.
 *
 * All identities are fictional: email addresses use example.com and phone
 * numbers use the reserved 555-01xx range.
 *
 * Seeded states exist so each acceptance check has something to show:
 *   - two account contacts who also buy a consumer product (SC-02)
 *   - profiles sharing an email or phone that are not yet merged (FR-2.2.02)
 *   - consent records with no source, which never count (FR-X1.01)
 *   - a notice covering two brands, and consent that does not cross (SC-12)
 *   - a failed feed, a delayed feed and an unowned connector (FR-2.2.01, X7)
 */

import { getPackDB } from '@/data/seed';
import { DEMO_NOW_MS } from '@/data/selectors/campaignSelectors';
import { demoDate } from '@/lib/demoClock';
import { MASKED_FIELD } from '@/lib/restricted';
import type { Notification, SeedDB } from '@/data/types';
import { activeDemoPackId, type DemoPackId, namesNoIndividuals } from '@/lib/demoPack';
import type { AppRole } from '@/lib/rbac';
import { getAccountsSeed } from './accounts';
import { businessModelOf, getEnterpriseDB, showsHouseholds } from './index';
import { PACK_PROFILES } from './packProfiles';
import { stableFraction } from './strategy';
import type { BusinessModel } from './types';

/** Fixed so a module can read another module's live records. */
export const DATA_COLLECTIONS = {
  individuals: 'customers.individuals',
  households: 'customers.households',
  relationships: 'customers.relationships',
  consent: 'privacy.consent',
  notices: 'privacy.notices',
  connectors: 'integrations.connectors',
  enforcementLog: 'privacy.enforcementLog',
} as const;

export const LIFECYCLE_STAGES = ['Subscriber', 'Lead', 'MQL', 'SQL', 'Customer', 'Advocate'] as const;
export type LifecycleStageName = (typeof LIFECYCLE_STAGES)[number];

export interface Individual {
  id: string;
  name: string;
  email: string;
  phone: string;
  deviceId: string;
  customerId: string;
  regionId: string;
  language: string;
  householdId?: string;
  lifecycleStage: LifecycleStageName;
  /** ISO date */
  firstSeen: string;
  /** Set when a data subject erasure has run (FR-X1.04). */
  anonymised?: boolean;
  /** PZN-001: a retail company's consumer loyalty tier (absent for a non-member). */
  loyaltyTier?: string;
  /** PZN-001: days since the consumer's last purchase, as of the demo date. */
  lastPurchaseDays?: number;
}

export interface Household {
  id: string;
  name: string;
  regionId: string;
}

export type RelationshipKind = 'account-contact' | 'customer' | 'subscriber';

/** SC-02: one person can hold several of these. */
export interface BrandRelationship {
  id: string;
  individualId: string;
  brandId: string;
  kind: RelationshipKind;
  accountId?: string;
  contactId?: string;
  productId?: string;
  /** Persona assignment is per brand on a shared identity. */
  personaId?: string;
  /** ISO date */
  since: string;
}

export interface ConsentNotice {
  id: string;
  name: string;
  version: number;
  /** SC-12: consent crosses to another brand only if the notice names it. */
  brandIds: string[];
  purpose: string;
  /** ISO date */
  effectiveFrom: string;
  /**
   * Testing report R45. A notice written for named markets only (Brazil's LGPD
   * notice) is valid there and nowhere else, and a record in such a market must
   * be taken under one of them. Unset means the notice is not market-specific.
   */
  markets?: string[];
  /** The language the notice is written in, such as pt-BR. */
  language?: string;
}

export type ConsentStatus = 'Granted' | 'Withdrawn' | 'Not given';
export type ConsentChannel = 'email' | 'SMS' | 'ads';

export const CONSENT_CHANNELS: ConsentChannel[] = ['email', 'SMS', 'ads'];

export interface ConsentRecord {
  id: string;
  individualId: string;
  brandId: string;
  channel: ConsentChannel;
  /** Region id; consent is per market. */
  market: string;
  status: ConsentStatus;
  purpose: string;
  /** ISO date */
  date: string;
  /** How it was captured. Empty means it is not valid (FR-X1.01). */
  source: string;
  noticeId: string;
  noticeVersion: number;
}

export type ConnectorStatus = 'Healthy' | 'Delayed' | 'Failed';
export type ConnectorCategory =
  | 'CRM'
  | 'Marketing automation'
  | 'Ad platform'
  | 'Warehouse'
  | 'Commerce'
  | 'Finance'
  | 'Research'
  | 'Identity';

export interface Connector {
  id: string;
  name: string;
  system: string;
  category: ConnectorCategory;
  source: string;
  target: string;
  /** Empty until assigned; an unowned connector cannot be enabled. */
  ownerStakeholderId: string;
  schedule: string;
  enabled: boolean;
  status: ConnectorStatus;
  /** ISO timestamps */
  lastRunAt: string;
  lastSuccessAt: string;
  lastError?: string;
  rowCount: number;
  /** True when this feeds the CDP, so it shows as an M2.2 source. */
  feedsCdp: boolean;
  /** Empty means every brand. */
  brandIds: string[];
}

/** FR-X1.03. One row each time consent removes people from a list. */
export interface EnforcementLogEntry {
  id: string;
  /** Which gate ran. */
  gate: 'Audience sync' | 'Journey send' | 'Ad upload' | 'Lifecycle message';
  /** ISO timestamp on the demo clock */
  at: string;
  brandId: string;
  channel: ConsentChannel;
  /** What the list was, in words: an audience name, say. */
  subject: string;
  checked: number;
  removed: number;
}

export interface CustomerDataSeed {
  individuals: Individual[];
  households: Household[];
  relationships: BrandRelationship[];
  notices: ConsentNotice[];
  consent: ConsentRecord[];
  connectors: Connector[];
}

/* ------------------------------------------------------------------ */
/* Consent: the one rule                                               */
/* ------------------------------------------------------------------ */

/**
 * How a market treats a B2B contact with no explicit opt-in. SC-12: for B2B
 * contacts, consent follows the account's market rules.
 */
export const MARKET_RULES: Record<string, 'opt-in' | 'opt-out'> = {
  'REG-AMER': 'opt-out',
  'REG-EMEA': 'opt-in',
  'REG-APAC': 'opt-in',
  'REG-MENA': 'opt-in',
  /* The companies' own markets, from each data set's consent regime: GDPR and UK GDPR with
     PECR, Swiss FADP, India's DPDP Act and Brazil's LGPD are opt-in; the United States,
     under state privacy laws, is opt-out. Each data set asks for legal review of these. */
  'REG-DE': 'opt-in',
  'REG-ES': 'opt-in',
  'REG-FR': 'opt-in',
  'REG-NL': 'opt-in',
  'REG-UK': 'opt-in',
  'REG-GB': 'opt-in',
  'REG-CH': 'opt-in',
  'REG-IN': 'opt-in',
  'REG-BR': 'opt-in',
  'REG-US': 'opt-out',
};

export interface ConsentDecision {
  allowed: boolean;
  /** Plain language, for a skip log or a tooltip. */
  reason: string;
  recordId?: string;
}

/**
 * Testing report R11. How a consent record may be captured: the consumer acting
 * through one of these, never a free-text line a marketer types.
 */
export const CONSENT_CAPTURE_SOURCES: readonly string[] = [
  'Web form',
  'Preference centre',
  'Event badge scan',
  'Point of sale',
  'Consent platform',
];

/**
 * Testing report R11 and R45. A withdrawal is the consumer's own act, so only the
 * consumer (in the preference centre) or the consent platform can grant again.
 */
export const CONSENT_REGRANT_SOURCES: readonly string[] = ['Preference centre', 'Consent platform'];

/** R45 (TU-C09). A grant made after a withdrawal, by the consumer or the consent platform. */
export function isRegrantOf(
  grant: Pick<ConsentRecord, 'status' | 'source' | 'date'>,
  withdrawal: Pick<ConsentRecord, 'date'>,
): boolean {
  return isValidConsent(grant) && CONSENT_REGRANT_SOURCES.includes(grant.source.trim()) && grant.date > withdrawal.date;
}

/** FR-X1.01. A record with no source is never counted. */
export function isValidConsent(record: Pick<ConsentRecord, 'status' | 'source'>): boolean {
  return record.status === 'Granted' && record.source.trim() !== '';
}

export interface ConsentQuery {
  individualId: string;
  brandId: string;
  channel: ConsentChannel;
  market: string;
}

/**
 * Whether this person may be contacted for this brand, on this channel, in this
 * market. Order matters: a withdrawal always wins, then a valid record for the
 * brand, then a valid record for another brand whose notice names this one,
 * then the market rule for a B2B contact.
 */
export function consentDecision(
  query: ConsentQuery,
  records: readonly ConsentRecord[],
  notices: readonly ConsentNotice[],
  relationships: readonly BrandRelationship[] = [],
): ConsentDecision {
  const theirs = records.filter(
    (r) => r.individualId === query.individualId && r.channel === query.channel && r.market === query.market,
  );

  const own = theirs.filter((r) => r.brandId === query.brandId);
  /* The latest withdrawal is the one a re-grant has to come after. */
  const withdrawn = own
    .filter((r) => r.status === 'Withdrawn')
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0];
  if (withdrawn) {
    /* R45 (TU-C09): the consumer's own later re-grant overrides an old withdrawal.
       Anything else (a grant on the same day, or from a source marketing types) does not. */
    const regrant = own.find((r) => isRegrantOf(r, withdrawn));
    if (regrant) return { allowed: true, reason: 'Granted again by the consumer after a withdrawal.', recordId: regrant.id };
    return { allowed: false, reason: `Withdrawn for ${query.channel}.`, recordId: withdrawn.id };
  }

  const valid = own.find(isValidConsent);
  if (valid) return { allowed: true, reason: 'Valid consent on record.', recordId: valid.id };

  const covering = theirs.find(
    (r) =>
      r.brandId !== query.brandId &&
      isValidConsent(r) &&
      notices.find((n) => n.id === r.noticeId)?.brandIds.includes(query.brandId),
  );
  if (covering) {
    return { allowed: true, reason: 'Covered by a notice that names this brand.', recordId: covering.id };
  }

  const isContact = relationships.some(
    (r) =>
      r.individualId === query.individualId &&
      r.brandId === query.brandId &&
      r.kind === 'account-contact',
  );
  if (isContact && MARKET_RULES[query.market] === 'opt-out') {
    return { allowed: true, reason: 'B2B contact in an opt-out market.' };
  }

  const unsourced = own.find((r) => r.status === 'Granted');
  return {
    allowed: false,
    reason: unsourced ? 'Consent has no source, so it is not valid.' : `No consent for ${query.channel}.`,
    recordId: unsourced?.id,
  };
}

export interface ConsentFilterResult {
  allowed: string[];
  removed: { individualId: string; reason: string }[];
}

/**
 * FR-X1.03. Splits a list of people for a sync, a send or an ad upload. Callers
 * log `removed.length`, which is the count the acceptance check asks for.
 */
export function filterByConsent(
  people: readonly Pick<Individual, 'id' | 'regionId'>[],
  brandId: string,
  channel: ConsentChannel,
  records: readonly ConsentRecord[],
  notices: readonly ConsentNotice[],
  relationships: readonly BrandRelationship[] = [],
): ConsentFilterResult {
  const result: ConsentFilterResult = { allowed: [], removed: [] };
  for (const person of people) {
    const decision = consentDecision(
      { individualId: person.id, brandId, channel, market: person.regionId },
      records,
      notices,
      relationships,
    );
    if (decision.allowed) result.allowed.push(person.id);
    else result.removed.push({ individualId: person.id, reason: decision.reason });
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Connector alerts                                                    */
/* ------------------------------------------------------------------ */

/**
 * One id per outage: a repeat failure keeps the same last success, so it adds no
 * alert, and a failure after a recovery has a new one, so it raises a fresh one.
 */
export function connectorAlertId(connector: Pick<Connector, 'id' | 'lastSuccessAt'>): string {
  return `${connectorAlertPrefix(connector.id)}${connector.lastSuccessAt}`;
}

/** Matches every alert a connector has raised, across outages. */
export function connectorAlertPrefix(connectorId: string): string {
  return `NTF-CON-${connectorId}-`;
}

/**
 * FR-2.2.01 and FR-X7.03. One alert per failed connector, to its owner, however
 * many pages or refreshes see the failure. M2.2 and X7 both surface failures,
 * so the alert is raised once, by `ConnectorAlertWatcher` in the app shell.
 */
export function connectorAlertsDue(
  connectors: readonly Connector[],
  notifications: readonly Pick<Notification, 'id'>[],
): Notification[] {
  const sent = new Set(notifications.map((n) => n.id));
  return connectors
    .filter(
      (c) => c.status === 'Failed' && c.ownerStakeholderId !== '' && !sent.has(connectorAlertId(c)),
    )
    .map((c) => ({
      id: connectorAlertId(c),
      recipientStakeholderId: c.ownerStakeholderId,
      notifKind: 'sla-breach',
      subjectEntity: 'Channel',
      subjectId: c.id,
      message: `${c.name} failed: ${c.lastError ?? 'see the connector for details'}`,
      read: false,
      at: c.lastRunAt,
      createdAt: c.lastRunAt,
      updatedAt: c.lastRunAt,
    }));
}

/* ------------------------------------------------------------------ */
/* Masking                                                             */
/* ------------------------------------------------------------------ */

/**
 * FR-2.2.03. The spec's PII role does not exist, so these roles stand in. The
 * CMO is deliberately outside it, so masking shows on the default identity.
 *
 * The organizational structure names one role that manages customer records. It reaches
 * only the customers of its own scope, which `individualInScope` in accessView.ts holds
 * to, so any row it can read at all is one whose contact details it may see.
 */
export const PII_ROLES: readonly AppRole[] = [
  'Campaign Manager',
  'Legal/Compliance Reviewer',
  'Platform Admin',
  'Customer Relationship Specialist',
];

export function canSeePii(role: AppRole): boolean {
  return PII_ROLES.includes(role);
}

/**
 * FR-X4.04. The mask itself. It keeps nothing of the value: a first letter and a domain
 * are part of the value, and a search or a copy would find them. XC-019: the one word
 * every masked field reads, from `src/lib/restricted.ts`.
 */
export const MASK = MASKED_FIELD;

export function maskEmail(email: string): string {
  return email ? MASK : '';
}

export function maskPhone(phone: string): string {
  return phone ? MASK : '';
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

const FIRST_NAMES = [
  'Amara', 'Bruno', 'Chiara', 'Dev', 'Elif', 'Farid', 'Grace', 'Hugo', 'Ines', 'Jun',
  'Kira', 'Liam', 'Mina', 'Noah', 'Omar', 'Priya', 'Quinn', 'Rosa', 'Sami', 'Tara',
  'Uma', 'Viktor', 'Wen', 'Yara', 'Zane', 'Aiko', 'Ben', 'Cleo', 'Dario', 'Esme',
];

const LAST_NAMES = [
  'Adeyemi', 'Becker', 'Costa', 'Dubois', 'Eriksen', 'Fontaine', 'Gupta', 'Haddad', 'Ito', 'Jensen',
  'Kowalski', 'Lindqvist', 'Moreau', 'Nakamura', 'Okoye', 'Petrov', 'Quintero', 'Rossi', 'Santos', 'Tanaka',
];

const LANGUAGE_BY_REGION: Record<string, string> = {
  'REG-AMER': 'en-US',
  'REG-EMEA': 'en-GB',
  'REG-APAC': 'ja-JP',
  'REG-MENA': 'ar-SA',
  /* The companies' markets, in the language each data set gives them. */
  'REG-DE': 'de-DE',
  'REG-ES': 'es-ES',
  'REG-FR': 'fr-FR',
  'REG-NL': 'nl-NL',
  'REG-UK': 'en-GB',
  'REG-GB': 'en-GB',
  'REG-CH': 'de-CH',
  'REG-IN': 'en-IN',
  'REG-BR': 'pt-BR',
  'REG-US': 'en-US',
};

/** The language a market's customers are written to in, by region id. */
export const languageOfRegion = (regionId: string): string | undefined => LANGUAGE_BY_REGION[regionId];

const CONSUMER_COUNT = 48;
const SOURCES = ['Web form', 'Preference centre', 'Event badge scan', 'Point of sale'];

const idOf = (prefix: string, n: number): string => `${prefix}-${String(n).padStart(3, '0')}`;

function isoDaysAgo(days: number): string {
  return new Date(DEMO_NOW_MS - days * 86_400_000).toISOString().slice(0, 10);
}

function stageFor(kind: RelationshipKind, key: string): LifecycleStageName {
  const roll = stableFraction(`stage-${key}`);
  if (kind === 'account-contact') {
    return roll < 0.3 ? 'Lead' : roll < 0.6 ? 'MQL' : roll < 0.85 ? 'SQL' : 'Customer';
  }
  return roll < 0.25 ? 'Subscriber' : roll < 0.8 ? 'Customer' : 'Advocate';
}

/**
 * PZN-001: a retail company's shoppers carry a loyalty tier and the days since their last
 * purchase, the two profile fields its Loyalty page and Refill reminder rules read. A
 * subscriber has bought nothing yet; about a fifth of buyers are not loyalty members.
 */
function shopperFields(
  pack: DemoPackId,
  kind: RelationshipKind,
  i: number,
): Partial<Pick<Individual, 'loyaltyTier' | 'lastPurchaseDays'>> {
  const tiers = PACK_PROFILES[pack]?.tradeAccounts?.loyaltyTiers;
  if (!tiers || tiers.length === 0 || kind !== 'customer') return {};
  const roll = stableFraction(`loyalty-${i}`);
  const tierIndex = Math.floor(roll * (tiers.length + 1));
  return {
    ...(tierIndex < tiers.length ? { loyaltyTier: tiers[tierIndex] } : {}),
    lastPurchaseDays: 3 + Math.floor(stableFraction(`last-purchase-${i}`) * 70),
  };
}

function phoneFor(n: number): string {
  return `+1 555 01${String(n % 100).padStart(2, '0')}`;
}

function buildPeople(db: SeedDB, pack: DemoPackId) {
  const edb = getEnterpriseDB(pack);
  const accounts = getAccountsSeed(pack);
  const individuals: Individual[] = [];
  const households: Household[] = [];
  const relationships: BrandRelationship[] = [];
  const modelOf = (brandId: string): BusinessModel => businessModelOf(brandId, edb);

  const addPerson = (
    fields: Pick<Individual, 'name' | 'email' | 'regionId'> &
      Partial<Pick<Individual, 'householdId' | 'loyaltyTier' | 'lastPurchaseDays'>>,
    stage: LifecycleStageName,
  ): Individual => {
    const n = individuals.length + 1;
    const person: Individual = {
      id: idOf('IND', n),
      phone: phoneFor(n),
      deviceId: `DEV-${(n * 7919).toString(16).toUpperCase()}`,
      customerId: `C${String(100_000 + n * 37)}`,
      language: LANGUAGE_BY_REGION[fields.regionId] ?? 'en-US',
      lifecycleStage: stage,
      firstSeen: isoDaysAgo(60 + Math.floor(stableFraction(`seen-${n}`) * 700)),
      ...fields,
    };
    individuals.push(person);
    return person;
  };

  const addRelationship = (
    fields: Omit<BrandRelationship, 'id' | 'since'>,
  ): void => {
    relationships.push({
      id: idOf('REL', relationships.length + 1),
      since: isoDaysAgo(30 + Math.floor(stableFraction(`since-${relationships.length}`) * 600)),
      ...fields,
    });
  };

  /* Account contacts become people, so B2B and B2C share one identity graph. */
  accounts.contacts.forEach((contact) => {
    const account = accounts.accounts.find((a) => a.id === contact.accountId);
    if (!account) return;
    const regionIndex = Math.floor(stableFraction(`region-${contact.id}`) * db.regions.length);
    const person = addPerson(
      { name: contact.name, email: contact.email, regionId: db.regions[regionIndex].id },
      stageFor('account-contact', contact.id),
    );
    addRelationship({
      individualId: person.id,
      brandId: account.brandIds[0],
      kind: 'account-contact',
      accountId: account.id,
      contactId: contact.id,
      personaId: contact.personaId,
    });
  });

  /* Consumers. A pack with no B2C brand still has a mixed one. */
  const consumerBrands = db.brands.filter((b) => showsHouseholds(modelOf(b.id)));
  const brands = consumerBrands.length > 0 ? consumerBrands : db.brands;
  /* Personas that buying roles do not use, so a persona rule can match a consumer. */
  const buyingRolePersonas = new Set(Object.values(accounts.personaByRole));
  const consumerPersonas = db.customerPersonas.filter((p) => !buyingRolePersonas.has(p.id));
  for (let i = 0; i < CONSUMER_COUNT; i += 1) {
    const unnamed = namesNoIndividuals(pack);
    const first = unnamed ? 'Customer' : FIRST_NAMES[i % FIRST_NAMES.length];
    const last = unnamed ? String(i + 1).padStart(3, '0') : LAST_NAMES[Math.floor(i / 3) % LAST_NAMES.length];
    const regionId = db.regions[Math.floor(i / 3) % db.regions.length].id;
    const brand = brands[i % brands.length];
    let householdId: string | undefined;
    if (i % 3 !== 2) {
      const key = idOf('HSH', Math.floor(i / 3) + 1);
      if (!households.some((h) => h.id === key)) {
        households.push({ id: key, name: unnamed ? `Household ${key}` : `${last} household`, regionId });
      }
      householdId = key;
    }
    const kind: RelationshipKind = i % 4 === 0 ? 'subscriber' : 'customer';
    const person = addPerson(
      {
        name: `${first} ${last}`,
        email: `${first}.${last}${i}@example.com`.toLowerCase(),
        regionId,
        householdId,
        ...shopperFields(pack, kind, i),
      },
      stageFor(kind, `consumer-${i}`),
    );
    const products = edb.products.filter((p) => p.brandId === brand.id);
    addRelationship({
      individualId: person.id,
      brandId: brand.id,
      kind,
      productId: products.length > 0 ? products[i % products.length].id : undefined,
      personaId: consumerPersonas.length > 0 ? consumerPersonas[i % consumerPersonas.length].id : undefined,
    });
  }

  /* SC-02: two contacts who also buy a consumer product. */
  const contactRows = relationships.filter((r) => r.kind === 'account-contact');
  contactRows.slice(0, 2).forEach((row, index) => {
    const other = brands.find((b) => b.id !== row.brandId) ?? brands[0];
    const products = edb.products.filter((p) => p.brandId === other.id);
    addRelationship({
      individualId: row.individualId,
      brandId: other.id,
      kind: 'customer',
      productId: products[index % Math.max(products.length, 1)]?.id,
    });
  });

  /* FR-2.2.02: unmerged duplicates, one by email and one by phone. */
  const consumers = individuals.filter((p) => p.id > idOf('IND', accounts.contacts.length));
  const byEmail = consumers[3];
  const byPhone = consumers[7];
  if (byEmail) {
    const twin = addPerson(
      { name: byEmail.name, email: byEmail.email, regionId: byEmail.regionId },
      'Subscriber',
    );
    addRelationship({ individualId: twin.id, brandId: brands[0].id, kind: 'subscriber' });
  }
  if (byPhone) {
    const twin = addPerson(
      { name: byPhone.name, email: `${byPhone.name.replace(' ', '.')}.alt@example.com`.toLowerCase(), regionId: byPhone.regionId },
      'Subscriber',
    );
    individuals[individuals.length - 1] = { ...twin, phone: byPhone.phone };
    addRelationship({ individualId: twin.id, brandId: brands[0].id, kind: 'subscriber' });
  }

  return { individuals, households, relationships };
}

function buildConsent(
  db: SeedDB,
  individuals: Individual[],
  relationships: BrandRelationship[],
): { notices: ConsentNotice[]; consent: ConsentRecord[] } {
  const notices: ConsentNotice[] = db.brands.map((brand, index) => ({
    id: idOf('NTC', index + 1),
    name: `${brand.name} marketing notice`,
    version: 3,
    brandIds: [brand.id],
    purpose: 'Marketing communications',
    effectiveFrom: demoDate(-210),
  }));
  /* SC-12: the first two brands also share one group notice. */
  const shared: ConsentNotice = {
    id: idOf('NTC', notices.length + 1),
    name: `${db.brands[0].name} and ${db.brands[1].name} group notice`,
    version: 1,
    brandIds: [db.brands[0].id, db.brands[1].id],
    purpose: 'Marketing communications across the named brands',
    effectiveFrom: demoDate(-165),
  };
  notices.push(shared);
  /* R45: Brazil's consent is taken under the brand's own LGPD notice, in Portuguese,
     for each brand that reaches people there. One per brand, so consent under it
     never crosses to another brand. Only a pack with a Brazil market has them. */
  db.regions
    .filter((region) => region.code === 'BR')
    .forEach((region) => {
      db.brands
        .filter((b) =>
          relationships.some(
            (r) => r.brandId === b.id && individuals.some((p) => p.id === r.individualId && p.regionId === region.id),
          ),
        )
        .forEach((brand) => {
          notices.push({
            id: idOf('NTC', notices.length + 1),
            name: `${brand.name} aviso de privacidade LGPD (pt-BR)`,
            version: 1,
            brandIds: [brand.id],
            purpose: 'Comunicações de marketing, com consentimento nos termos da LGPD (Lei 13.709/2018)',
            effectiveFrom: demoDate(-120),
            markets: [region.id],
            language: 'pt-BR',
          });
        });
    });

  const consent: ConsentRecord[] = [];
  relationships.forEach((relationship) => {
    const person = individuals.find((p) => p.id === relationship.individualId);
    if (!person) return;
    const brandIndex = db.brands.findIndex((b) => b.id === relationship.brandId);
    for (const channel of CONSENT_CHANNELS) {
      const key = `${relationship.id}-${channel}`;
      const roll = stableFraction(key);
      const status: ConsentStatus = roll < 0.72 ? 'Granted' : roll < 0.84 ? 'Withdrawn' : 'Not given';
      const notice = brandIndex < 2 && stableFraction(`${key}-n`) < 0.3 ? shared : notices[brandIndex];
      const n = consent.length + 1;
      consent.push({
        id: idOf('CNS', n),
        individualId: person.id,
        brandId: relationship.brandId,
        channel,
        market: person.regionId,
        status,
        purpose: notice.purpose,
        date: isoDaysAgo(5 + Math.floor(stableFraction(`${key}-d`) * 400)),
        /* Every 40th grant arrives with no source, so FR-X1.01 has cases. */
        source: status === 'Granted' && n % 40 === 0 ? '' : SOURCES[n % SOURCES.length],
        noticeId: notice.id,
        noticeVersion: notice.version,
      });
    }
  });
  return { notices, consent };
}

function buildConnectors(db: SeedDB, pack: DemoPackId): Connector[] {
  const edb = getEnterpriseDB(pack);
  const consumerBrandIds = db.brands
    .filter((b) => showsHouseholds(businessModelOf(b.id, edb)))
    .map((b) => b.id);
  const owner = (role: string): string => db.stakeholders.find((s) => s.role === role)?.id ?? '';
  const admin = owner('Platform Admin');
  const manager = owner('Campaign Manager');
  const at = (hoursAgo: number): string => new Date(DEMO_NOW_MS - hoursAgo * 3_600_000).toISOString();
  const base = (
    n: number,
    name: string,
    system: string,
    category: ConnectorCategory,
    source: string,
    target: string,
    schedule: string,
    rowCount: number,
    feedsCdp: boolean,
    ownerStakeholderId: string,
  ): Connector => ({
    id: idOf('CON', n),
    name,
    system,
    category,
    source,
    target,
    ownerStakeholderId,
    schedule,
    enabled: true,
    status: 'Healthy',
    lastRunAt: at(1 + n),
    lastSuccessAt: at(1 + n),
    rowCount,
    feedsCdp,
    brandIds: [],
  });
  return [
    base(1, 'CRM accounts and contacts', 'Salesforce', 'CRM', 'Salesforce', 'CDP', 'Hourly', 148_200, true, admin),
    base(2, 'Web and app events', 'Tag manager', 'Identity', 'Web and app', 'CDP', 'Every 15 minutes', 2_410_000, true, admin),
    {
      /* INTEG-002: on Meridian the platform team owns the storefront feed, so the person who
         monitors connectors can fix it; the Campaign Manager only uses the orders. */
      ...base(3, 'Commerce orders', 'Storefront', 'Commerce', 'Storefront', 'CDP', 'Hourly', 512_900, true, pack === 'cpg' ? admin : manager),
      status: 'Failed',
      lastRunAt: at(3),
      lastSuccessAt: at(31),
      lastError: 'Authentication expired on the storefront API.',
    },
    {
      ...base(4, 'Loyalty and subscriptions', 'Loyalty platform', 'Commerce', 'Loyalty platform', 'CDP', 'Daily', 86_400, true, manager),
      status: 'Delayed',
      lastRunAt: at(9),
      lastSuccessAt: at(26),
      /* Loyalty is a consumer programme, so this one feed is per brand. */
      brandIds: consumerBrandIds,
    },
    base(5, 'Consent platform', 'Consent platform', 'Identity', 'Consent platform', 'CDP', 'Every 15 minutes', 96_300, true, admin),
    base(6, 'Marketing automation', 'Adobe Journey Optimizer', 'Marketing automation', 'CDP', 'Journey platform', 'Hourly', 74_100, false, manager),
    base(7, 'Paid social audiences', 'Meta Ads', 'Ad platform', 'CDP', 'Meta Ads', 'Daily', 41_800, false, manager),
    base(8, 'Search audiences', 'Google Ads', 'Ad platform', 'CDP', 'Google Ads', 'Daily', 38_200, false, manager),
    base(9, 'Finance actuals', 'SAP', 'Finance', 'SAP', 'Warehouse', 'Daily', 12_600, false, admin),
    {
      ...base(10, 'Survey results', 'Qualtrics', 'Research', 'Qualtrics', 'Warehouse', 'Daily', 8_400, false, ''),
      enabled: false,
    },
    base(11, 'Data warehouse export', 'Snowflake', 'Warehouse', 'CDP', 'Snowflake', 'Daily', 3_120_000, false, admin),
    /* INTEG-004: on Meridian the strategy and finance pages read the planning tool and the
       market data providers, so each has a connector with an owner, schedule and status. */
    ...(pack === 'cpg'
      ? [
          base(12, 'Revenue and budget plan', 'Planning tool', 'Finance', 'Planning tool', 'Warehouse', 'Daily', 4_800, false, admin),
          base(13, 'Market size and share', 'Market data providers', 'Research', 'Market data providers', 'Warehouse', 'Daily', 26_500, false, admin),
          /* INTEG-004: every other tool that sends data in has its record too, media platforms
             and retailer portals first, so no feed reads "No connector yet". None feeds the CDP. */
          base(14, 'Media delivery and spend', 'Media platforms', 'Ad platform', 'Media platforms', 'Warehouse', 'Daily', 64_300, false, manager),
          base(15, 'Retail sales and retail media', 'Retailer portals', 'Commerce', 'Retailer portals', 'Warehouse', 'Daily', 18_900, false, manager),
          base(16, 'Retailer and distributor accounts', 'CRM (retail accounts)', 'CRM', 'CRM (retail accounts)', 'Warehouse', 'Hourly', 2_150, false, admin),
          base(17, 'Partner and agency uploads', 'Channel partners and agencies', 'Commerce', 'Channel partners and agencies', 'Warehouse', 'Daily', 3_400, false, manager),
          base(18, 'Conversion events', 'Server-side tracking', 'Identity', 'Server-side tracking', 'Warehouse', 'Hourly', 412_000, false, admin),
          base(19, 'Site performance', 'Web analytics', 'Identity', 'Web analytics', 'Warehouse', 'Daily', 96_800, false, admin),
          base(20, 'Pulse surveys', 'SurveyMonkey', 'Research', 'SurveyMonkey', 'Warehouse', 'Daily', 1_900, false, admin),
          base(21, 'Competitor moves', 'Retail measurement panel (fictional)', 'Research', 'Retail measurement panel (fictional)', 'Warehouse', 'Weekly', 640, false, admin),
          base(22, 'Competitor share estimates', 'Retail audit panel (fictional)', 'Research', 'Retail audit panel (fictional)', 'Warehouse', 'Weekly', 520, false, admin),
          base(23, 'Brand health tracking', 'Brand tracking provider', 'Research', 'Brand tracking provider', 'Warehouse', 'Weekly', 2_800, false, admin),
          base(24, 'Social mentions', 'Social listening platform', 'Research', 'Social listening platform', 'Warehouse', 'Hourly', 38_600, false, admin),
          base(25, 'Social posts and engagement', 'Social networks', 'Ad platform', 'Social networks', 'Warehouse', 'Hourly', 12_700, false, admin),
          base(26, 'Headless content', 'Contentful', 'Marketing automation', 'Contentful', 'Warehouse', 'Hourly', 5_300, false, admin),
          base(27, 'Content delivery', 'Web and app channels', 'Marketing automation', 'Contentful', 'Web and app channels', 'Hourly', 9_100, false, admin),
          base(28, 'Machine translation', 'Machine translation', 'Marketing automation', 'Machine translation', 'Warehouse', 'Hourly', 4_200, false, admin),
          base(29, 'Product catalogue', 'Product catalogue', 'Commerce', 'Product catalogue', 'Warehouse', 'Daily', 1_250, false, admin),
          base(30, 'People and roles', 'Workday', 'Warehouse', 'Workday', 'Warehouse', 'Daily', 980, false, admin),
        ]
      : []),
  ];
}

const cache = new Map<DemoPackId, CustomerDataSeed>();
const connectorCache = new Map<DemoPackId, Connector[]>();

/** The seeded connectors alone, without building people: external-data labels read these on every page. */
export function getConnectorSeed(pack: DemoPackId = activeDemoPackId()): Connector[] {
  const cached = connectorCache.get(pack);
  if (cached) return cached;
  const built = buildConnectors(getPackDB(pack), pack);
  connectorCache.set(pack, built);
  return built;
}

export function getCustomerDataSeed(pack: DemoPackId = activeDemoPackId()): CustomerDataSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const { individuals, households, relationships } = buildPeople(db, pack);
  const { notices, consent } = buildConsent(db, individuals, relationships);
  const built: CustomerDataSeed = {
    individuals,
    households,
    relationships,
    notices,
    consent,
    connectors: getConnectorSeed(pack),
  };
  cache.set(pack, built);
  return built;
}

/** Every link in the customer data layer. Empty means healthy. */
export function assertCustomerDataLinks(seed: CustomerDataSeed, db: SeedDB): string[] {
  const problems: string[] = [];
  const people = new Set(seed.individuals.map((p) => p.id));
  const households = new Set(seed.households.map((h) => h.id));
  const brands = new Set(db.brands.map((b) => b.id));
  const regions = new Set(db.regions.map((r) => r.id));
  const notices = new Set(seed.notices.map((n) => n.id));
  for (const person of seed.individuals) {
    if (!regions.has(person.regionId)) problems.push(`${person.id} -> region`);
    if (person.householdId && !households.has(person.householdId)) problems.push(`${person.id} -> household`);
  }
  for (const row of seed.relationships) {
    if (!people.has(row.individualId)) problems.push(`${row.id} -> person`);
    if (!brands.has(row.brandId)) problems.push(`${row.id} -> brand`);
  }
  for (const record of seed.consent) {
    if (!people.has(record.individualId)) problems.push(`${record.id} -> person`);
    if (!notices.has(record.noticeId)) problems.push(`${record.id} -> notice`);
  }
  return problems;
}
