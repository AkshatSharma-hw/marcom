/**
 * M6.4 Localization and Translation (FR-6.4.01 to FR-6.4.05).
 *
 * Source text is read from the M6.2 entries and never written here. A request
 * makes one task per market, a task holds the target text and walks through the
 * editor and local review, and an approved task is delivered to Contentful and
 * the DAM as a locale version.
 *
 * "Published" is not a task status. It exists only as a live-version record, so
 * the market matrix cannot show a market as published because a task says so.
 *
 * No translation engine, Contentful or DAM connection exists. A machine draft is
 * a labelled placeholder that keeps the source text and its glossary terms, and a
 * delivery is a local record. Seeded target copy is sample copy, not a translation.
 *
 * Writes are returned as data rather than made here, so a test can prove a rule
 * without mounting anything.
 *
 * Seeded states exist so each acceptance check has something to show:
 *   - a market with no local reviewer, which cannot be assigned (FR-6.4.01)
 *   - a machine draft in review, which cannot be published (FR-6.4.02)
 *   - a task returned with a comment (FR-6.4.03)
 *   - every matrix status, and an approved market that is not live (FR-6.4.04)
 *   - a locale version missing a field, which falls back and is flagged (FR-6.4.05)
 *   - approved target text with a prohibited phrase, stopped at publish
 *   - a failed delivery with its last successful sync and a retry
 *   - a task for another agency, which the Agency User must not see
 */

import { MASKED_FIELD } from '@/lib/restricted';
import { getPackDB } from '@/data/seed';
import { OVERLAY_SLOTS } from '@/data/seed/overlaySlots';
import { DEMO_NOW_ISO, TODAY } from '@/data/selectors/campaignSelectors';
import type { Agency, Campaign, Content, CustomerPersona, GlossaryTerm, Notification, SeedDB, Stakeholder } from '@/data/types';
import { COMPANY_PACKS, activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { fmtDate } from '@/lib/format';
import { localeName } from '@/lib/i18n';
import type { AppRole } from '@/lib/rbac';
import { getBrandMarketSeed, type GuardrailRule, type PersonaProfile, type PersonaRoleType } from './brandMarket';
import { getChannelCreativeSeed, type ContentEntry, type EntryState } from './channelCreative';
import { languageOfRegion } from './customerData';
import { DEFAULT_ENTRY_LOCALE, entryInScope, getDxpSeed, prohibitedRulesFor, type ContentTypeDef } from './dxp';
import { routablePeople } from './access';
import { scanProhibitedWording } from './guardrails';
import { businessModelOf, getEnterpriseDB } from './index';
import type { DraftErrors } from './programs';
import type { GovernedTileView } from './scorecard';
import type { BusinessModel, EnterpriseDB } from './types';

export const LOCALIZATION_COLLECTIONS = {
  requests: 'localization.requests',
  tasks: 'localization.tasks',
  reviews: 'localization.reviews',
  reviewers: 'localization.reviewers',
  terms: 'localization.terms',
  toneRules: 'localization.toneRules',
  deliveries: 'localization.deliveries',
  localeVersions: 'localization.localeVersions',
  liveVersions: 'localization.liveVersions',
} as const;

const DAY_MS = 86_400_000;

function isoFromToday(days: number): string {
  return new Date(Date.parse(TODAY) + days * DAY_MS).toISOString().slice(0, 10);
}

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

/** The spec's roles do not exist, so each maps to its nearest `AppRole`. */
export const LOCALIZATION_MANAGER_ROLE: AppRole = 'Content Manager';
export const TRANSLATION_VENDOR_ROLE: AppRole = 'Agency User';
export const LOCAL_MARKETING_ROLE: AppRole = 'Brand Manager';
export const LOCAL_LEGAL_ROLE: AppRole = 'Legal/Compliance Reviewer';
/** Accountable for the work, so the CMO can do what the manager does. Never a local reviewer. */
const OVERSIGHT_ROLE: AppRole = 'CMO';

export interface LocActor {
  id: string;
  role: AppRole;
  brandIds: readonly string[];
  /** Set for an agency user. */
  agencyId: string | null;
}

export const managesLocalization = (role: AppRole): boolean =>
  role === LOCALIZATION_MANAGER_ROLE || role === OVERSIGHT_ROLE;

/** SC-16. The manager's rights stop at the brands they are granted. */
export const canManage = (actor: LocActor, brandId: string): boolean =>
  managesLocalization(actor.role) && actor.brandIds.includes(brandId);

const isVendorOf = (actor: LocActor, task: Pick<TranslationTask, 'vendorAgencyId'>): boolean =>
  actor.role === TRANSLATION_VENDOR_ROLE && !!actor.agencyId && task.vendorAgencyId === actor.agencyId;

/** A vendor translates its assigned work and nothing else. */
export const canTranslate = (actor: LocActor, task: Pick<TranslationTask, 'brandId' | 'vendorAgencyId'>): boolean =>
  canManage(actor, task.brandId) || isVendorOf(actor, task);

/** SC-04, and for a vendor its assigned work only. */
export const seesTask = (actor: LocActor, task: Pick<TranslationTask, 'brandId' | 'vendorAgencyId'>): boolean =>
  actor.role === TRANSLATION_VENDOR_ROLE ? isVendorOf(actor, task) : actor.brandIds.includes(task.brandId);

/** LOC-002. The regional marketing lead reviews the markets of their own region. */
export const REGIONAL_LEAD_ROLE: AppRole = 'Regional Marketing Lead';

/** LOC-002. The regional lead seated in this market's region, if the company has one. */
export function regionalLeadFor<T extends Pick<Stakeholder, 'id' | 'role' | 'regionId'>>(
  market: Pick<LocMarket, 'regionId'>,
  people: readonly T[],
): T | undefined {
  return people.find((p) => p.role === REGIONAL_LEAD_ROLE && p.regionId === market.regionId);
}

/** LOC-002, LOC-003. What the note needs to name the company's own people. */
export interface LocNoteContext {
  /** "Content Lead, Enterprise Marketing": who holds the localization manager's job. */
  managerName?: string;
  /** "Claims Counsel": local legal, by job title. */
  legalTitle?: string;
  /** Whether a regional marketing lead reviews any market. */
  regionalReview: boolean;
  /** The locales the signed-in person reviews as regional lead, e.g. ["en-IN", "hi-IN"]. */
  ownLocales: readonly string[];
  /** The region they review for, e.g. "India". */
  regionName?: string;
}

/** LOC-003. The company's roles in plain words, in place of the base-role names. */
function companyHeld(ctx: LocNoteContext): string | null {
  if (!ctx.managerName || !ctx.legalTitle) return null;
  const local = ctx.regionalReview ? 'the regional marketing lead' : `the ${LOCAL_MARKETING_ROLE}`;
  return `${ctx.managerName} manages localization; local review by ${local}; local legal by ${ctx.legalTitle}.`;
}

export function localizationRoleNote(role: AppRole, ctx?: LocNoteContext): string {
  /* LOC-002: the regional lead reads what it reviews. */
  if (ctx && role === REGIONAL_LEAD_ROLE && ctx.ownLocales.length > 0) {
    return `You review ${ctx.regionName ?? 'your region'} adaptations (${ctx.ownLocales.join(', ')}) before they go live.`;
  }
  const plain = ctx ? companyHeld(ctx) : null;
  if (plain) {
    if (role === OVERSIGHT_ROLE) return `You can do what the localization manager does on your brands, but not local review. ${plain}`;
    if (role === LOCALIZATION_MANAGER_ROLE) return `You request translations, edit target text, deliver and publish on your brands. ${plain}`;
    if (role === TRANSLATION_VENDOR_ROLE) return `You see and translate the work assigned to your agency, nothing else. ${plain}`;
    if (role === LOCAL_MARKETING_ROLE) return `You check culture on the tasks where you are the local reviewer. ${plain}`;
    if (role === LOCAL_LEGAL_ROLE) return `You check claims and legal wording on the tasks where you are local legal. ${plain}`;
    return `Read only. ${plain}`;
  }
  const held = `Localization manager is held by ${LOCALIZATION_MANAGER_ROLE}, translation vendors by ${TRANSLATION_VENDOR_ROLE} for their assigned work only, local marketing leads by ${LOCAL_MARKETING_ROLE}, local legal by ${LOCAL_LEGAL_ROLE}.`;
  if (role === OVERSIGHT_ROLE) return `You can do what the localization manager does on your brands, but not local review. ${held}`;
  if (role === LOCALIZATION_MANAGER_ROLE) return `You request translations, edit target text, deliver and publish on your brands. ${held}`;
  if (role === TRANSLATION_VENDOR_ROLE) return `You see and translate the work assigned to your agency, nothing else. ${held}`;
  if (role === LOCAL_MARKETING_ROLE) return `You check culture on the tasks where you are the local reviewer. ${held}`;
  if (role === LOCAL_LEGAL_ROLE) return `You check claims and legal wording on the tasks where you are local legal. ${held}`;
  return `Read only. ${held}`;
}

/* ------------------------------------------------------------------ */
/* Markets and the reviewer map                                        */
/* ------------------------------------------------------------------ */

/** A language in a country. One region can hold several, so scope filters by `regionId`. */
export interface LocMarket {
  id: string;
  name: string;
  locale: string;
  regionId: string;
}

/** The region codes a market sits in, by preference. A pack with no MENA files Saudi Arabia under EMEA. */
const MARKET_REGION_CODES: Readonly<Record<string, readonly string[]>> = {
  'de-DE': ['EMEA', 'DE'],
  'fr-FR': ['EMEA', 'FR'],
  'ar-SA': ['MENA', 'EMEA'],
  'ja-JP': ['APAC'],
  'hi-IN': ['APAC', 'IN'],
  'en-US': ['AMER', 'US'],
};

/** FR-6.4.01. The reviewer map leaves this market empty on every pack. */
export const NO_REVIEWER_LOCALE = 'hi-IN';

export const marketIdOf = (locale: string): string => `MKT-${locale}`;

function marketName(locale: string): string {
  return /\(([^)]+)\)/.exec(localeName(locale))?.[1] ?? locale;
}

/**
 * The user's companies translate into their own markets: each region is a country, in the
 * language its data set gives it. The source language is not a market, and two countries
 * sharing a language are one market.
 */
function companyMarkets(db: SeedDB): LocMarket[] {
  const markets: LocMarket[] = [];
  for (const region of db.regions) {
    const locale = languageOfRegion(region.id);
    if (!locale || locale === DEFAULT_ENTRY_LOCALE || markets.some((m) => m.locale === locale)) continue;
    markets.push({ id: marketIdOf(locale), name: region.name, locale, regionId: region.id });
  }
  return markets;
}

/**
 * LOC-002. A second language a company adapts into in one of its countries: Meridian's
 * India reads English and Hindi, so hi-IN sits beside en-IN and the regional lead reviews both.
 */
const SECOND_LANGUAGE_MARKETS: Partial<Record<DemoPackId, readonly { locale: string; regionId: string; name: string }[]>> = {
  cpg: [{ locale: 'hi-IN', regionId: 'REG-IN', name: 'India, Hindi' }],
};

/** Each second language sits right after its country's first, so the last market stays the unmapped one. */
function withSecondLanguages(markets: LocMarket[], pack: DemoPackId): LocMarket[] {
  const extra = SECOND_LANGUAGE_MARKETS[pack] ?? [];
  return markets.flatMap((market) => [
    market,
    ...extra
      .filter((x) => x.regionId === market.regionId && !markets.some((m) => m.locale === x.locale))
      .map((x) => ({ id: marketIdOf(x.locale), name: x.name, locale: x.locale, regionId: x.regionId })),
  ]);
}

/** LOC-002. The second languages, which the generated seed plan leaves to their own seeded task. */
const secondLanguagesOf = (pack: DemoPackId): string[] => (SECOND_LANGUAGE_MARKETS[pack] ?? []).map((x) => x.locale);

function buildMarkets(db: SeedDB, pack: DemoPackId): LocMarket[] {
  if (COMPANY_PACKS.includes(pack)) return withSecondLanguages(companyMarkets(db), pack);
  return Object.entries(MARKET_REGION_CODES).map(([locale, codes]) => {
    const region = codes.map((code) => db.regions.find((r) => r.code === code)).find(Boolean) ?? db.regions[0];
    return { id: marketIdOf(locale), name: marketName(locale), locale, regionId: region.id };
  });
}

/** FR-6.4.01 on a company: its last market is the one with nobody mapped to review it. */
export function noReviewerLocaleOf(pack: DemoPackId, markets: readonly Pick<LocMarket, 'locale'>[]): string {
  return COMPANY_PACKS.includes(pack) ? (markets[markets.length - 1]?.locale ?? NO_REVIEWER_LOCALE) : NO_REVIEWER_LOCALE;
}

export const marketsInScope = <T extends Pick<LocMarket, 'regionId'>>(markets: readonly T[], regionId?: string): T[] =>
  markets.filter((m) => !regionId || m.regionId === regionId);

/** `id` is the market id. Empty ids mean nobody is mapped. */
export interface MarketReviewers {
  id: string;
  /** The local marketing lead, who checks culture. */
  reviewerId: string;
  /** Local legal, who checks claims and legal wording. */
  legalId: string;
}

type Person = Pick<Stakeholder, 'id' | 'brandIds'> & Partial<Pick<Stakeholder, 'role'>>;

export interface AssignedReviewers {
  reviewerId: string;
  legalId: string;
}

/**
 * Who reviews this brand in this market. SC-16 stops at the brand: a mapped marketing
 * lead with no rights on it is passed over. R53: the culture lane and the legal lane are
 * two people, so local legal never takes the culture check too; a market whose only
 * reviewer is legal has no culture reviewer, and cannot be assigned until it has one.
 */
export function assignedReviewers(
  marketId: string,
  brandId: string,
  rows: readonly MarketReviewers[],
  people: readonly Person[],
): AssignedReviewers {
  const row = rows.find((r) => r.id === marketId);
  const covers = (id: string | undefined): boolean => !!id && people.some((p) => p.id === id && p.brandIds.includes(brandId));
  const legalId = covers(row?.legalId) ? (row as MarketReviewers).legalId : '';
  const mapped = covers(row?.reviewerId) ? (row as MarketReviewers).reviewerId : '';
  if (mapped && mapped !== legalId) return { reviewerId: mapped, legalId };
  /* A local marketing lead of the same role who does hold the brand takes the culture lane. */
  const lead = people.find((p) => p.role === LOCAL_MARKETING_ROLE && p.id !== legalId && p.brandIds.includes(brandId));
  return { reviewerId: row?.reviewerId && lead ? lead.id : '', legalId };
}

/** R53. One person never holds both lanes of a local review. */
export const SAME_REVIEWER_REFUSAL = 'The culture reviewer and local legal must be two different people.';

/** FR-6.4.01. Why this market cannot be assigned for this entry, or null when it can. */
export function marketBlock(input: {
  market: LocMarket;
  entry: Pick<ContentEntry, 'id' | 'brandId' | 'locale'>;
  reviewers: readonly MarketReviewers[];
  people: readonly Person[];
  tasks: readonly Pick<TranslationTask, 'entryId' | 'marketId'>[];
}): string | null {
  const { market, entry, reviewers, people, tasks } = input;
  if (market.locale === entry.locale) return `${market.name} reads the source language.`;
  if (tasks.some((t) => t.entryId === entry.id && t.marketId === market.id)) return `${market.name} already has a task for this entry.`;
  const assigned = assignedReviewers(market.id, entry.brandId, reviewers, people);
  if (assigned.reviewerId === '' || assigned.legalId === '') {
    return `${market.name} has no local reviewer for this brand, so it cannot be assigned.`;
  }
  return null;
}

export function validateReviewerRow(row: Pick<MarketReviewers, 'reviewerId' | 'legalId'>): DraftErrors {
  return {
    reviewerId: !row.reviewerId ? 'Choose a local reviewer.' : row.reviewerId === row.legalId ? SAME_REVIEWER_REFUSAL : undefined,
    legalId: row.legalId ? undefined : 'Choose local legal.',
  };
}

export const hasErrors = (errors: DraftErrors): boolean => Object.values(errors).some(Boolean);

/* ------------------------------------------------------------------ */
/* Glossaries and tone rules                                           */
/* ------------------------------------------------------------------ */

/** A name stays as it is. Wording carries a condition on how it may be used. */
export type TermKind = 'Name' | 'Wording';

export const CORPORATE_GLOSSARY_ID = 'GLO-CORPORATE';
export const glossaryIdOf = (brandId: string): string => `GLO-${brandId}`;

/** One per brand, plus the corporate glossary every brand shares (SC-04, SC-05). */
export interface Glossary {
  id: string;
  /** Empty for the corporate glossary. */
  brandId: string;
  name: string;
}

export interface BrandTerm {
  id: string;
  glossaryId: string;
  term: string;
  approved: string;
  avoid: string[];
  /** BCP-47 tag of the language the term governs. */
  locale: string;
  kind: TermKind;
  /** The `glossaryTerms` record this mirrors. Empty for a term added here. */
  lexiconId: string;
  /** Short forms that count as the term, such as a product name without its brand. */
  aliases: string[];
}

const TERM_LABELS: Readonly<Record<BusinessModel, Record<TermKind, string>>> = {
  B2B: { Name: 'Technical term', Wording: 'Legal wording' },
  B2C: { Name: 'Product name', Wording: 'Regulatory label' },
  mixed: { Name: 'Controlled term', Wording: 'Controlled wording' },
};

/** Scenario coverage: the same record reads differently for each model. */
export const termLabel = (kind: TermKind, model: BusinessModel): string => TERM_LABELS[model][kind];

export function glossaryReading(model: BusinessModel | null, companyModels: readonly BusinessModel[] = []): string {
  if (model === 'B2B') return 'This brand is B2B, so its glossary reads as technical terms and legal wording.';
  if (model === 'B2C') return 'This brand is B2C, so its glossary reads as product names and regulatory labels.';
  if (model === 'mixed') return 'This brand sells to both, so its glossary keeps neutral labels.';
  return companyModels.length > 0 && !companyModels.includes('B2B')
    ? /* LOC-003: a company with no B2B brand reads no B2B wording. */ "Each brand's glossary and tone rules apply per market."
    : 'Each brand has its own glossary. B2B reads as technical terms and legal wording, B2C as product names and regulatory labels.';
}

/** SC-04. A brand may use its own glossary and the corporate one, never another brand's. */
export const glossariesFor = <T extends Pick<Glossary, 'brandId'>>(brandId: string, glossaries: readonly T[]): T[] =>
  glossaries.filter((g) => g.brandId === '' || g.brandId === brandId);

/** A brand's glossary inherits the corporate terms. The corporate glossary is only those. */
export const termsIn = <T extends Pick<BrandTerm, 'glossaryId'>>(glossaryId: string, terms: readonly T[]): T[] =>
  terms.filter((t) => t.glossaryId === glossaryId || t.glossaryId === CORPORATE_GLOSSARY_ID);

/** SC-05. A brand owns its glossary. The corporate one stays with the enterprise owner. */
export function canEditGlossary(actor: LocActor, glossary: Pick<Glossary, 'brandId'>): boolean {
  return glossary.brandId === '' ? actor.role === OVERSIGHT_ROLE : canManage(actor, glossary.brandId);
}

/** A term with an approved form that differs from itself has a condition on its use. */
export function kindOfTerm(term: Pick<GlossaryTerm, 'term' | 'approved'>): TermKind {
  return term.approved.trim().toLowerCase() === term.term.trim().toLowerCase() ? 'Name' : 'Wording';
}

function termFromLexicon(term: GlossaryTerm, glossaryId: string): BrandTerm {
  const { id, term: text, approved, avoid, locale } = term;
  return { id, glossaryId, term: text, approved, avoid, locale, kind: kindOfTerm(term), lexiconId: id, aliases: [] };
}

/** `glossaryTerms` stays the source of truth: its wording wins and a new term is corporate until placed. */
export function liveTerms(rows: readonly BrandTerm[], lexicon: readonly GlossaryTerm[]): BrandTerm[] {
  const placed = new Set(rows.map((row) => row.lexiconId));
  const kept = rows.flatMap((row): BrandTerm[] => {
    if (!row.lexiconId) return [row];
    const entry = lexicon.find((t) => t.id === row.lexiconId);
    return entry ? [{ ...row, term: entry.term, approved: entry.approved, avoid: entry.avoid, locale: entry.locale }] : [];
  });
  return [...kept, ...lexicon.filter((t) => !placed.has(t.id)).map((t) => termFromLexicon(t, CORPORATE_GLOSSARY_ID))];
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LATIN_EDGE = /[\p{Script=Latin}\p{N}]/u;
const normalForm = (form: string): string => form.trim().toLowerCase().replace(/[\s-]+/g, ' ');

/**
 * Word edges for Latin text only, and only against Latin neighbours: Arabic and
 * Japanese run on without a space, so `ボルト5G` still matches inside a sentence.
 */
function formPattern(form: string): string {
  const trimmed = form.trim();
  const words = trimmed.split(/[\s-]+/).map(escapeRegExp).join('[\\s-]+');
  const before = LATIN_EDGE.test(trimmed[0]) ? '(?<![\\p{Script=Latin}\\p{N}])' : '';
  const after = LATIN_EDGE.test(trimmed[trimmed.length - 1]) ? '(?![\\p{Script=Latin}\\p{N}])' : '';
  return `${before}${words}${after}`;
}

/** The usable words of an approved form, without the note on how to use it. */
export function approvedForm(approved: string): string {
  return approved.split(/\s[(—–]|,\s|（/)[0].trim();
}

const avoidForm = (avoid: string): string => avoid.split(/\s\(|（/)[0].trim();

function matchForms(term: Pick<BrandTerm, 'term' | 'approved' | 'aliases'>): string[] {
  const forms = [term.term, approvedForm(term.approved), ...term.aliases];
  return [...new Set(forms.map((form) => form.trim()))].filter((form) => form.length > 1);
}

export interface TermSegment {
  text: string;
  term: BrandTerm | null;
}

/** FR-6.4.02. Text split around glossary terms, longest first, so a page can mark them. */
export function glossarySegments(text: string, terms: readonly BrandTerm[]): TermSegment[] {
  const byForm = new Map<string, BrandTerm>();
  for (const term of terms) {
    for (const form of matchForms(term)) if (!byForm.has(normalForm(form))) byForm.set(normalForm(form), term);
  }
  if (byForm.size === 0 || text === '') return [{ text, term: null }];
  const forms = [...byForm.keys()].sort((a, b) => b.length - a.length);
  const pattern = new RegExp(forms.map(formPattern).join('|'), 'giu');
  const segments: TermSegment[] = [];
  let at = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > at) segments.push({ text: text.slice(at, match.index), term: null });
    segments.push({ text: match[0], term: byForm.get(normalForm(match[0])) ?? null });
    at = match.index + match[0].length;
  }
  if (at < text.length) segments.push({ text: text.slice(at), term: null });
  return segments;
}

/** The glossary terms a text uses, once each. */
export function termsUsed(text: string, terms: readonly BrandTerm[]): BrandTerm[] {
  const found = glossarySegments(text, terms).flatMap((s) => (s.term ? [s.term] : []));
  return [...new Map(found.map((term) => [term.id, term])).values()];
}

const sameLanguage = (a: string, b: string): boolean => a.split('-')[0] === b.split('-')[0];

/** What the source pane marks: terms in the source language. */
export const sourceTerms = (terms: readonly BrandTerm[], sourceLocale: string): BrandTerm[] =>
  terms.filter((t) => sameLanguage(t.locale, sourceLocale));

/** What the target pane marks: terms in the target language, and source names, which stay as they are. */
export function targetTerms(terms: readonly BrandTerm[], locale: string, sourceLocale: string): BrandTerm[] {
  return terms.filter((t) => t.locale === locale || (t.kind === 'Name' && sameLanguage(t.locale, sourceLocale)));
}

export interface AvoidHit {
  termId: string;
  found: string;
  approved: string;
}

/** Renderings the glossary says must never ship, in the target language only. */
export function avoidHits(text: string, terms: readonly BrandTerm[], locale: string): AvoidHit[] {
  return terms
    .filter((t) => t.locale === locale)
    .flatMap((term) =>
      term.avoid.map(avoidForm).filter(Boolean).flatMap((form): AvoidHit[] => {
        const match = new RegExp(formPattern(form), 'iu').exec(text);
        return match ? [{ termId: term.id, found: match[0], approved: approvedForm(term.approved) }] : [];
      }),
    );
}

export interface TermDraft {
  glossaryId: string;
  term: string;
  approved: string;
  /** Comma separated. */
  avoid: string;
  locale: string;
  kind: TermKind;
}

export const emptyTermDraft = (glossaryId: string): TermDraft => ({
  glossaryId, term: '', approved: '', avoid: '', locale: '', kind: 'Name',
});

export function validateTermDraft(draft: TermDraft, terms: readonly BrandTerm[]): DraftErrors {
  const clash = terms.some(
    (t) => t.glossaryId === draft.glossaryId && t.locale === draft.locale && normalForm(t.term) === normalForm(draft.term),
  );
  return {
    term: draft.term.trim() ? (clash ? 'This glossary already has that term for this language.' : undefined) : 'Enter the term.',
    approved: draft.approved.trim() ? undefined : 'Enter the approved rendering.',
    locale: draft.locale ? undefined : 'Choose the language this term governs.',
  };
}

export function termFromDraft(draft: TermDraft): Omit<BrandTerm, 'id'> {
  return {
    glossaryId: draft.glossaryId,
    term: draft.term.trim(),
    approved: draft.approved.trim(),
    avoid: draft.avoid.split(',').map((a) => a.trim()).filter(Boolean),
    locale: draft.locale,
    kind: draft.kind,
    lexiconId: '',
    aliases: [],
  };
}

/** Scenario coverage: tone is set per persona, so one entry can carry its persona's voice to every market. */
export interface ToneRule {
  id: string;
  personaId: string;
  rule: string;
}

export const toneRuleId = (personaId: string): string => `TON-${personaId}`;

const TONE_BY_ROLE: Readonly<Record<PersonaRoleType, string>> = {
  Buyer: 'Plain and commercial. Lead with the outcome, name the terms and avoid slang.',
  Champion: 'Confident and quotable. Keep the phrases someone can repeat to colleagues.',
  'Technical evaluator': 'Precise and specification first. Keep units and standards exact, and no superlatives.',
  'End user': 'Direct and task led. Use short steps and the words on the product itself.',
  Shopper: 'Warm and direct. Keep it short, use the local everyday word and state the offer once.',
  'Household member': 'Friendly and reassuring. Address the household and avoid technical words.',
  Subscriber: 'Familiar and respectful of their time. Assume they know the product and say what changed.',
};

/**
 * A persona's name for a label, such as a tone rule. The reader's scope can hide the
 * persona record while an entry they can open still names it, so the name falls back to
 * the whole list. The id shows only when no list holds the persona.
 */
export function personaLabel(
  id: string,
  visible: readonly Pick<CustomerPersona, 'id' | 'name'>[],
  all: readonly Pick<CustomerPersona, 'id' | 'name'>[],
): string {
  return visible.find((p) => p.id === id)?.name ?? all.find((p) => p.id === id)?.name ?? id;
}

export function toneRulesFor<T extends Pick<ToneRule, 'personaId'>>(entry: Pick<ContentEntry, 'personaIds'>, rules: readonly T[]): T[] {
  return rules.filter((rule) => entry.personaIds.includes(rule.personaId));
}

/* ------------------------------------------------------------------ */
/* FR-6.4.01 Translation request                                       */
/* ------------------------------------------------------------------ */

/** "Published" is left out on purpose: only a live-version record can say that. */
export const TASK_STATUSES = ['Not started', 'In translation', 'In review', 'Approved'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const REVIEW_CHECKS = [
  { key: 'culture', label: 'Culture', hint: 'Idiom, imagery and references suit this market.', lane: 'reviewerId' },
  { key: 'claims', label: 'Claims', hint: 'Every claim holds in this market.', lane: 'legalId' },
  { key: 'legal', label: 'Legal wording', hint: 'Required local wording is present and correct.', lane: 'legalId' },
] as const;
export type ReviewCheckKey = (typeof REVIEW_CHECKS)[number]['key'];

export interface TranslationRequest {
  id: string;
  entryId: string;
  brandId: string;
  marketIds: string[];
  glossaryId: string;
  /** ISO date */
  dueDate: string;
  /** Empty for an in-house translator. */
  vendorAgencyId: string;
  requestedBy: string;
  /** ISO 8601 timestamp */
  requestedAt: string;
}

/** One market of a request. There is at most one task per entry and market. */
export interface TranslationTask {
  id: string;
  requestId: string;
  entryId: string;
  brandId: string;
  marketId: string;
  regionId: string;
  locale: string;
  glossaryId: string;
  /** ISO date */
  dueDate: string;
  vendorAgencyId: string;
  reviewerId: string;
  legalId: string;
  status: TaskStatus;
  /** Keyed like `ContentEntry.fields`. */
  target: Record<string, string>;
  /** A machine filled at least one field. A human editing it does not change that. */
  machineDrafted: boolean;
  /** The check and the person who passed it, this round. */
  signOffs: Partial<Record<ReviewCheckKey, string>>;
  /** The human who completed local review. Empty until then. */
  approvedBy: string;
  /** ISO 8601 timestamp */
  approvedAt: string;
  /** Goes up with each return or reopen, so a delivery of older text can be told apart. */
  round: number;
  returnComment: string;
}

export interface RequestDraft {
  entryId: string;
  marketIds: string[];
  glossaryId: string;
  dueDate: string;
  vendorAgencyId: string;
}

export const emptyRequestDraft = (entryId = ''): RequestDraft => ({
  entryId, marketIds: [], glossaryId: '', dueDate: '', vendorAgencyId: '',
});

export const isTranslatable = (entry: Pick<ContentEntry, 'state'>): boolean => entry.state !== 'Archived';

export interface RequestContext {
  entries: readonly ContentEntry[];
  markets: readonly LocMarket[];
  reviewers: readonly MarketReviewers[];
  people: readonly Person[];
  tasks: readonly Pick<TranslationTask, 'entryId' | 'marketId'>[];
  glossaries: readonly Glossary[];
}

export function validateRequest(draft: RequestDraft, ctx: RequestContext, today: string = TODAY): DraftErrors {
  const errors: DraftErrors = {};
  const entry = ctx.entries.find((e) => e.id === draft.entryId);
  if (!entry) errors.entryId = 'Choose a source item.';
  else if (!isTranslatable(entry)) errors.entryId = 'This entry is archived, so it cannot be a source.';

  if (draft.marketIds.length === 0) errors.marketIds = 'Choose at least one target market.';
  else if (entry) {
    const blocks = draft.marketIds.flatMap((id) => {
      const market = ctx.markets.find((m) => m.id === id);
      const block = market ? marketBlock({ market, entry, ...ctx }) : `Market ${id} does not exist.`;
      return block ? [block] : [];
    });
    if (blocks.length > 0) errors.marketIds = blocks.join(' ');
  }

  if (!draft.glossaryId) errors.glossaryId = 'Choose a glossary.';
  else if (entry && !glossariesFor(entry.brandId, ctx.glossaries).some((g) => g.id === draft.glossaryId)) {
    errors.glossaryId = "That glossary belongs to another brand.";
  }

  if (!draft.dueDate) errors.dueDate = 'Choose a due date.';
  else if (draft.dueDate < today) errors.dueDate = 'The due date cannot be in the past.';
  return errors;
}

export function nextRequestId(requests: readonly Pick<TranslationRequest, 'id'>[]): string {
  const taken = requests.flatMap((r) => {
    const match = /^LRQ-(\d+)$/.exec(r.id);
    return match ? [Number(match[1])] : [];
  });
  return `LRQ-${String(Math.max(0, ...taken) + 1).padStart(3, '0')}`;
}

export const taskIdOf = (requestId: string, locale: string): string => `${requestId}-${locale}`;

export interface RequestWrites {
  request: TranslationRequest;
  tasks: TranslationTask[];
}

/** FR-6.4.01. One task per market, each named for its reviewers. Validate first. */
export function requestWrites(
  draft: RequestDraft,
  entry: Pick<ContentEntry, 'id' | 'brandId'>,
  ctx: Pick<RequestContext, 'markets' | 'reviewers' | 'people'>,
  id: string,
  actorId: string,
  at: string = DEMO_NOW_ISO,
): RequestWrites {
  const { marketIds, glossaryId, dueDate, vendorAgencyId } = draft;
  const request: TranslationRequest = {
    id, entryId: entry.id, brandId: entry.brandId, marketIds, glossaryId, dueDate, vendorAgencyId, requestedBy: actorId, requestedAt: at,
  };
  const tasks = ctx.markets
    .filter((m) => marketIds.includes(m.id))
    .map((market): TranslationTask => ({
      id: taskIdOf(id, market.locale),
      requestId: id,
      entryId: entry.id,
      brandId: entry.brandId,
      marketId: market.id,
      regionId: market.regionId,
      locale: market.locale,
      glossaryId,
      dueDate,
      vendorAgencyId,
      ...assignedReviewers(market.id, entry.brandId, ctx.reviewers, ctx.people),
      status: 'Not started',
      target: {},
      machineDrafted: false,
      signOffs: {},
      approvedBy: '',
      approvedAt: '',
      round: 1,
      returnComment: '',
    }));
  return { request, tasks };
}

export const isOverdue = (task: Pick<TranslationTask, 'status' | 'dueDate'>, today: string = TODAY): boolean =>
  task.status !== 'Approved' && task.dueDate < today;

/* ------------------------------------------------------------------ */
/* FR-6.4.02 Translation editor                                        */
/* ------------------------------------------------------------------ */

const TEXT_KINDS: readonly string[] = ['Short text', 'Long text'];

/** The fields a translator works on: text the source actually has. Links and dates stay as they are. */
export function translatableKeys(entry: Pick<ContentEntry, 'fields'>, type?: Pick<ContentTypeDef, 'fields'>): string[] {
  return Object.keys(entry.fields).filter((key) => {
    if (entry.fields[key].trim() === '') return false;
    const known = type?.fields.find((f) => f.key === key.split('@')[0]);
    return !known || TEXT_KINDS.includes(known.kind);
  });
}

/** A persona block is stored as `field@persona`. */
export function fieldLabelOf(key: string, type: Pick<ContentTypeDef, 'fields'> | undefined, personaName: (id: string) => string): string {
  const [base, personaId] = key.split('@');
  const label = type?.fields.find((f) => f.key === base)?.label ?? base;
  return personaId ? `${label} (${personaName(personaId)})` : label;
}

export const MACHINE_DRAFT_LABEL = 'Simulated machine draft';

/**
 * FR-6.4.02. Nothing is translated: the source stays word for word, so its glossary
 * terms survive, behind a label that says so. Same input, same draft.
 */
export function machineDraftText(source: string, locale: string): string {
  return `[${MACHINE_DRAFT_LABEL}, ${locale}, not a translation] ${source}`;
}

export type DraftState = 'Human translation' | 'Machine draft' | 'Machine draft, human approved';

/** FR-6.4.02. A machine draft stays marked as one until a human reviewer approves it. */
export function draftState(task: Pick<TranslationTask, 'machineDrafted' | 'approvedBy'>): DraftState {
  if (!task.machineDrafted) return 'Human translation';
  return task.approvedBy ? 'Machine draft, human approved' : 'Machine draft';
}

/** Approved, and by a person the seed knows. A tool writing into `approvedBy` does not count. */
export function humanApproved(
  task: Pick<TranslationTask, 'status' | 'approvedBy'>,
  people: readonly Pick<Stakeholder, 'id'>[],
): boolean {
  return task.status === 'Approved' && people.some((p) => p.id === task.approvedBy);
}

export const isEditableTask = (task: Pick<TranslationTask, 'status'>): boolean =>
  task.status === 'Not started' || task.status === 'In translation';

/** Null when nothing changed. Starting to type starts the task. */
export function saveTargetPatch(task: TranslationTask, target: Record<string, string>): Partial<TranslationTask> | null {
  const keys = new Set([...Object.keys(task.target), ...Object.keys(target)]);
  const changed = [...keys].some((key) => (task.target[key] ?? '') !== (target[key] ?? ''));
  if (!changed) return null;
  return { target, status: 'In translation' };
}

/** Fills empty fields only, so a machine never overwrites what a person wrote. */
export function machineDraftPatch(
  task: TranslationTask,
  entry: Pick<ContentEntry, 'fields'>,
  keys: readonly string[],
): Partial<TranslationTask> | null {
  const empty = keys.filter((key) => (task.target[key] ?? '').trim() === '');
  if (empty.length === 0) return null;
  const filled = Object.fromEntries(empty.map((key) => [key, machineDraftText(entry.fields[key], task.locale)]));
  return { target: { ...task.target, ...filled }, machineDrafted: true, status: 'In translation' };
}

export function submitRefusal(task: TranslationTask, keys: readonly string[]): string | null {
  if (!isEditableTask(task)) return 'This task is not with the translator.';
  if (keys.every((key) => (task.target[key] ?? '').trim() === '')) return 'Enter target text or a machine draft before sending this for review.';
  return null;
}

/** NTF-LOCR-…: a task waiting on a local reviewer. Opens Local review. */
export const LOCAL_REVIEW_PREFIX = 'NTF-LOCR-';

/** LOC-002, XC-001. "<Item>, en-IN, is waiting on your local review, due <date>", for the task's local reviewer. */
export function localReviewNotice(input: {
  task: Pick<TranslationTask, 'id' | 'entryId' | 'reviewerId' | 'dueDate'>;
  itemTitle: string;
  locale: string;
  existingIds: readonly string[];
  at?: string;
}): Notification | null {
  const { task, itemTitle, locale, existingIds, at = DEMO_NOW_ISO } = input;
  if (!task.reviewerId) return null;
  const base = `${LOCAL_REVIEW_PREFIX}${task.id}-${task.reviewerId}`;
  let n = 1;
  while (existingIds.includes(`${base}-${n}`)) n += 1;
  return {
    id: `${base}-${n}`,
    recipientStakeholderId: task.reviewerId,
    notifKind: 'assignment',
    subjectEntity: 'Content',
    subjectId: task.entryId,
    message: `${itemTitle}, ${locale}, is waiting on your local review, due ${fmtDate(task.dueDate)}.`,
    read: false,
    at,
    createdAt: at,
    updatedAt: at,
  };
}

export const submitPatch = (): Partial<TranslationTask> => ({ status: 'In review', signOffs: {}, returnComment: '' });

/** Clears the approval, so whatever is edited next goes through review again. */
export function reopenPatch(task: Pick<TranslationTask, 'round'>): Partial<TranslationTask> {
  return { status: 'In translation', signOffs: {}, approvedBy: '', approvedAt: '', round: task.round + 1 };
}

/* ------------------------------------------------------------------ */
/* FR-6.4.03 Local review                                              */
/* ------------------------------------------------------------------ */

export type ReviewDecision = 'Passed' | 'Approved' | 'Returned';

export interface ReviewRecord {
  id: string;
  taskId: string;
  brandId: string;
  round: number;
  actorId: string;
  decision: ReviewDecision;
  checks: ReviewCheckKey[];
  comment: string;
  /** ISO 8601 timestamp */
  at: string;
}

type ReviewerFields = Pick<TranslationTask, 'reviewerId' | 'legalId'>;

/** The checks this person owns on this task. Legal takes all three when no marketing lead covers the brand. */
export function checksOwnedBy(task: ReviewerFields, actorId: string): ReviewCheckKey[] {
  return REVIEW_CHECKS.filter((check) => task[check.lane] === actorId).map((check) => check.key);
}

export const isLocalReviewer = (task: ReviewerFields, actorId: string): boolean =>
  checksOwnedBy(task, actorId).length > 0;

/** The checks nobody has passed yet this round. */
export function checksOutstanding(task: Pick<TranslationTask, 'signOffs'>): ReviewCheckKey[] {
  return REVIEW_CHECKS.filter((check) => !task.signOffs[check.key]).map((check) => check.key);
}

export function reviewRefusal(task: TranslationTask, actorId: string): string | null {
  if (task.status !== 'In review') return 'This task is not in review.';
  if (!isLocalReviewer(task, actorId)) return 'Only the local reviewer or local legal named on this task can decide it.';
  /* R53: a task naming one person in both lanes (stored before the rule) is decided by nobody
     until a second reviewer is named, so one person never passes culture, claims and legal. */
  if (task.reviewerId && task.reviewerId === task.legalId) return SAME_REVIEWER_REFUSAL;
  return null;
}

export const RETURN_NEEDS_COMMENT = 'A return needs a comment, so the translator knows what to change.';

/** FR-6.4.03. Null when the return can go. */
export const validateReturn = (comment: string): string | null => (comment.trim() ? null : RETURN_NEEDS_COMMENT);

export interface ReviewWrites {
  error?: string;
  patch?: Partial<TranslationTask>;
  review?: Omit<ReviewRecord, 'id'>;
}

/** Passing every check you own signs your lane. The last lane to sign approves the task. */
export function passWrites(input: {
  task: TranslationTask;
  actorId: string;
  ticked: readonly ReviewCheckKey[];
  comment?: string;
  at?: string;
}): ReviewWrites {
  const { task, actorId, ticked, comment = '', at = DEMO_NOW_ISO } = input;
  const refusal = reviewRefusal(task, actorId);
  if (refusal) return { error: refusal };
  const mine = checksOwnedBy(task, actorId).filter((key) => !task.signOffs[key]);
  if (mine.length === 0) return { error: 'You have already passed your checks on this task.' };
  const unticked = REVIEW_CHECKS.filter((check) => mine.includes(check.key) && !ticked.includes(check.key));
  if (unticked.length > 0) return { error: `Confirm ${unticked.map((c) => c.label.toLowerCase()).join(' and ')} before approving, or return it with a comment.` };

  const signOffs = { ...task.signOffs, ...Object.fromEntries(mine.map((key) => [key, actorId])) };
  const done = REVIEW_CHECKS.every((check) => signOffs[check.key]);
  return {
    patch: done ? { signOffs, status: 'Approved', approvedBy: actorId, approvedAt: at } : { signOffs },
    review: {
      taskId: task.id, brandId: task.brandId, round: task.round, actorId,
      decision: done ? 'Approved' : 'Passed', checks: mine, comment: comment.trim(), at,
    },
  };
}

/** FR-6.4.03. A return without a comment writes nothing. */
export function returnWrites(input: { task: TranslationTask; actorId: string; comment: string; at?: string }): ReviewWrites {
  const { task, actorId, comment, at = DEMO_NOW_ISO } = input;
  const refusal = reviewRefusal(task, actorId) ?? validateReturn(comment);
  if (refusal) return { error: refusal };
  return {
    patch: { status: 'In translation', signOffs: {}, round: task.round + 1, returnComment: comment.trim() },
    review: {
      taskId: task.id, brandId: task.brandId, round: task.round, actorId, decision: 'Returned',
      checks: checksOwnedBy(task, actorId), comment: comment.trim(), at,
    },
  };
}

export function reviewsOf<T extends Pick<ReviewRecord, 'taskId' | 'at'>>(reviews: readonly T[], taskId: string): T[] {
  return reviews.filter((r) => r.taskId === taskId).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/* ------------------------------------------------------------------ */
/* FR-6.4.04 Market status                                             */
/* ------------------------------------------------------------------ */

export const MARKET_STATUSES = [...TASK_STATUSES, 'Published'] as const;
export type MarketStatus = (typeof MARKET_STATUSES)[number];

export const localeVersionId = (entryId: string, marketId: string): string => `${entryId}@${marketId}`;

/** What Contentful serves for one market. `id` is the locale version id, so a market has one at most. */
export interface LocaleLiveVersion {
  id: string;
  entryId: string;
  brandId: string;
  marketId: string;
  regionId: string;
  locale: string;
  version: number;
  fields: Record<string, string>;
  fallbackFields: string[];
  /** ISO 8601 timestamp */
  publishedAt: string;
  actorId: string;
}

/** FR-6.4.04. The live record alone says published. An archived source takes every locale off. */
export function isLocaleLive(
  entry: Pick<ContentEntry, 'id' | 'state'>,
  marketId: string,
  live: readonly Pick<LocaleLiveVersion, 'id'>[],
): boolean {
  return entry.state !== 'Archived' && live.some((l) => l.id === localeVersionId(entry.id, marketId));
}

export function marketStatus(
  entry: Pick<ContentEntry, 'id' | 'state'>,
  marketId: string,
  tasks: readonly Pick<TranslationTask, 'entryId' | 'marketId' | 'status'>[],
  live: readonly Pick<LocaleLiveVersion, 'id'>[],
): MarketStatus {
  if (isLocaleLive(entry, marketId, live)) return 'Published';
  return tasks.find((t) => t.entryId === entry.id && t.marketId === marketId)?.status ?? 'Not started';
}

export interface MatrixCell {
  marketId: string;
  status: MarketStatus;
  taskId: string | null;
  /** Not this actor's work. The status is withheld. */
  masked: boolean;
  /** What is happening behind a live version. */
  note: string;
  /** A field fell back to the source language. */
  flagged: boolean;
}

export interface MatrixRow {
  id: string;
  entry: ContentEntry;
  cells: Record<string, MatrixCell>;
}

/** XC-019: the one word for a masked field. */
export const MASKED_LABEL = MASKED_FIELD;

export function matrixRows(input: {
  entries: readonly ContentEntry[];
  markets: readonly Pick<LocMarket, 'id'>[];
  tasks: readonly TranslationTask[];
  versions: readonly Pick<LocaleVersion, 'id' | 'fallbackFields'>[];
  live: readonly Pick<LocaleLiveVersion, 'id' | 'fallbackFields'>[];
  actor: LocActor;
}): MatrixRow[] {
  const { entries, markets, tasks, versions, live, actor } = input;
  return entries.map((entry): MatrixRow => {
    const cells = markets.map((market): MatrixCell => {
      const task = tasks.find((t) => t.entryId === entry.id && t.marketId === market.id);
      if (actor.role === TRANSLATION_VENDOR_ROLE && !(task && seesTask(actor, task))) {
        return { marketId: market.id, status: 'Not started', taskId: null, masked: true, note: '', flagged: false };
      }
      const status = marketStatus(entry, market.id, tasks, live);
      const id = localeVersionId(entry.id, market.id);
      const held = status === 'Published' ? live.find((l) => l.id === id) : versions.find((v) => v.id === id);
      return {
        marketId: market.id,
        status,
        taskId: task?.id ?? null,
        masked: false,
        note: status === 'Published' && task && task.status !== 'Approved' ? `Update ${task.status.toLowerCase()}` : '',
        flagged: (held?.fallbackFields.length ?? 0) > 0,
      };
    });
    return { id: entry.id, entry, cells: Object.fromEntries(cells.map((cell) => [cell.marketId, cell])) };
  });
}

/* ------------------------------------------------------------------ */
/* FR-6.4.05 Locale delivery                                           */
/* ------------------------------------------------------------------ */

export const DELIVERY_TARGETS = ['Contentful', 'DAM'] as const;
export type DeliveryTarget = (typeof DELIVERY_TARGETS)[number];

export const DELIVERED_STATUS = 200;
export const FAILED_STATUS = 503;

/** A locale version as delivered. `id` is the locale version id. It is not live until published. */
export interface LocaleVersion {
  id: string;
  taskId: string;
  entryId: string;
  brandId: string;
  marketId: string;
  regionId: string;
  locale: string;
  sourceLocale: string;
  version: number;
  /** The task round this text came from. */
  round: number;
  fields: Record<string, string>;
  /** Keys that carry source text because the target had none. */
  fallbackFields: string[];
  tags: string[];
  /** ISO 8601 timestamp */
  deliveredAt: string;
}

/** A simulated call. Both targets of one delivery share an attempt. */
export interface LocaleDelivery {
  id: string;
  attempt: number;
  taskId: string;
  entryId: string;
  brandId: string;
  marketId: string;
  regionId: string;
  locale: string;
  target: DeliveryTarget;
  version: number;
  reference: string;
  tags: string[];
  /** ISO 8601 timestamp */
  at: string;
  status: number;
  outcome: 'Delivered' | 'Failed';
  actorId: string;
}

/** FR-6.4.05. A field the target left empty carries the source text, and is listed. */
export function resolveLocaleFields(
  entry: Pick<ContentEntry, 'fields'>,
  target: Record<string, string>,
  keys: readonly string[],
): { fields: Record<string, string>; fallbackFields: string[] } {
  const fallbackFields = keys.filter((key) => (target[key] ?? '').trim() === '');
  const translated = keys.filter((key) => !fallbackFields.includes(key)).map((key) => [key, target[key]]);
  return { fields: { ...entry.fields, ...Object.fromEntries(translated) }, fallbackFields };
}

export function localeTags(entry: Pick<ContentEntry, 'id'>, market: Pick<LocMarket, 'id' | 'locale'>): string[] {
  return [`locale:${market.locale}`, `market:${market.id}`, `source:${entry.id}`];
}

const referenceFor = (target: DeliveryTarget, entry: Pick<ContentEntry, 'id' | 'brandId'>, locale: string): string =>
  target === 'Contentful' ? `contentful://entries/${entry.id}?locale=${locale}` : `dam://${entry.brandId}/${entry.id}/${locale}`;

export const nextAttempt = (deliveries: readonly Pick<LocaleDelivery, 'attempt'>[]): number =>
  Math.max(0, ...deliveries.map((d) => d.attempt)) + 1;

export function deliveryRefusal(
  task: TranslationTask,
  version: Pick<LocaleVersion, 'round'> | undefined,
  people: readonly Pick<Stakeholder, 'id'>[],
): string | null {
  if (!humanApproved(task, people)) return 'Only a translation a human reviewer has approved can be delivered.';
  if (version?.round === task.round) return 'This approved text has already been delivered.';
  return null;
}

export interface DeliverWrites {
  rows: LocaleDelivery[];
  /** Null when the delivery failed: nothing changes on the far side. */
  version: LocaleVersion | null;
}

/** FR-6.4.05. Contentful and the DAM get the locale version together, or neither does. */
export function deliverWrites(input: {
  task: TranslationTask;
  entry: ContentEntry;
  market: LocMarket;
  keys: readonly string[];
  deliveries: readonly LocaleDelivery[];
  current: LocaleVersion | undefined;
  failNext: boolean;
  actorId: string;
  at?: string;
}): DeliverWrites {
  const { task, entry, market, keys, deliveries, current, failNext, actorId, at = DEMO_NOW_ISO } = input;
  const attempt = nextAttempt(deliveries);
  const version = (current?.version ?? 0) + 1;
  const tags = localeTags(entry, market);
  const rows = DELIVERY_TARGETS.map((target): LocaleDelivery => ({
    id: `LDV-${String(attempt).padStart(4, '0')}-${target}`,
    attempt,
    taskId: task.id,
    entryId: entry.id,
    brandId: entry.brandId,
    marketId: market.id,
    regionId: market.regionId,
    locale: market.locale,
    target,
    version,
    reference: referenceFor(target, entry, market.locale),
    tags,
    at,
    status: failNext ? FAILED_STATUS : DELIVERED_STATUS,
    outcome: failNext ? 'Failed' : 'Delivered',
    actorId,
  }));
  if (failNext) return { rows, version: null };
  return {
    rows,
    version: {
      id: localeVersionId(entry.id, market.id),
      taskId: task.id,
      entryId: entry.id,
      brandId: entry.brandId,
      marketId: market.id,
      regionId: market.regionId,
      locale: market.locale,
      sourceLocale: entry.locale,
      version,
      round: task.round,
      ...resolveLocaleFields(entry, task.target, keys),
      tags,
      deliveredAt: at,
    },
  };
}

/** Newest attempt first, Contentful before the DAM. */
export function deliveriesNewestFirst<T extends Pick<LocaleDelivery, 'attempt' | 'target'>>(rows: readonly T[]): T[] {
  const order = (row: T): number => DELIVERY_TARGETS.indexOf(row.target);
  return [...rows].sort((a, b) => b.attempt - a.attempt || order(a) - order(b));
}

/** Global error convention: a failed integration shows the last successful sync. */
export function lastSyncAt(deliveries: readonly LocaleDelivery[], target: DeliveryTarget): string | null {
  return deliveriesNewestFirst(deliveries).find((d) => d.target === target && d.outcome === 'Delivered')?.at ?? null;
}

/** Approved tasks whose latest delivery failed, so they can be retried. */
export function openFailures<T extends Pick<TranslationTask, 'id' | 'status'>>(tasks: readonly T[], deliveries: readonly LocaleDelivery[]): T[] {
  const newest = deliveriesNewestFirst(deliveries);
  return tasks.filter((task) => task.status === 'Approved' && newest.find((d) => d.taskId === task.id)?.outcome === 'Failed');
}

export interface LocaleField {
  key: string;
  text: string;
  /** The language this text is actually in. */
  locale: string;
  fallback: boolean;
}

/** FR-6.4.05. A fallback field renders in the source language, not the market's. */
export function localeFields(
  version: Pick<LocaleVersion, 'fields' | 'fallbackFields' | 'locale' | 'sourceLocale'>,
  keys: readonly string[],
): LocaleField[] {
  return keys.map((key) => {
    const fallback = version.fallbackFields.includes(key);
    return { key, text: version.fields[key] ?? '', locale: fallback ? version.sourceLocale : version.locale, fallback };
  });
}

export interface WordingBlock {
  key: string;
  ruleId: string;
  wording: string;
  message: string;
}

/** The guardrail wording check, on every field that would go out. Corporate rules bind every brand. */
export function wordingBlocks(
  brandId: string,
  fields: Record<string, string>,
  rules: readonly GuardrailRule[],
  labelOf: (key: string) => string = (key) => key,
): WordingBlock[] {
  const binding = prohibitedRulesFor(brandId, rules);
  return Object.entries(fields).flatMap(([key, text]) => {
    const hits = new Map(scanProhibitedWording(text, binding).map((hit) => [hit.ruleId, hit]));
    return [...hits.values()].map((hit): WordingBlock => ({
      key,
      ruleId: hit.ruleId,
      wording: hit.phrase,
      message: `Rule ${hit.ruleId} prohibits "${hit.phrase}", found in ${labelOf(key)}.`,
    }));
  });
}

export const prohibitedCount = (brandId: string, rules: readonly GuardrailRule[]): number =>
  prohibitedRulesFor(brandId, rules).length;

export interface PublishGate {
  /** The machine-draft block on its own, so the page can name it. */
  machineDraft: boolean;
  wording: WordingBlock[];
  /** Everything that stops the publish. */
  reasons: string[];
  /** Flags that do not stop it. */
  warnings: string[];
  blocked: boolean;
}

export const MACHINE_DRAFT_BLOCK = 'This is a machine draft a human reviewer has not approved, so it cannot be published.';

/** FR-6.4.02 and the guardrail check. The one test every publish must pass. */
export function publishGate(input: {
  task: TranslationTask;
  entry: ContentEntry | undefined;
  keys: readonly string[];
  version: LocaleVersion | undefined;
  live: Pick<LocaleLiveVersion, 'version'> | undefined;
  rules: readonly GuardrailRule[];
  people: readonly Pick<Stakeholder, 'id'>[];
  labelOf?: (key: string) => string;
}): PublishGate {
  const { task, entry, keys, version, live, rules, people, labelOf = (key) => key } = input;
  const approved = humanApproved(task, people);
  const machineDraft = task.machineDrafted && !approved;
  const delivered = version?.round === task.round ? version : undefined;
  const outgoing = delivered ?? (entry ? resolveLocaleFields(entry, task.target, keys) : undefined);
  const wording = outgoing ? wordingBlocks(task.brandId, outgoing.fields, rules, labelOf) : [];

  const reasons: string[] = [];
  if (!entry) reasons.push('The source entry no longer exists.');
  else if (!isTranslatable(entry)) reasons.push('The source entry is archived.');
  if (machineDraft) reasons.push(MACHINE_DRAFT_BLOCK);
  else if (!approved) reasons.push('Local review has not approved this translation.');
  if (!delivered) reasons.push('Deliver the approved text to Contentful and the DAM first.');
  else if (live?.version === delivered.version) reasons.push('This version is already live.');
  reasons.push(...wording.map((block) => block.message));

  const warnings = (outgoing?.fallbackFields ?? []).map((key) => `${labelOf(key)} falls back to the source language.`);
  return { machineDraft, wording, reasons, warnings, blocked: reasons.length > 0 };
}

/** Run only after the gate passes. */
export function liveFrom(version: LocaleVersion, actorId: string, at: string = DEMO_NOW_ISO): LocaleLiveVersion {
  const { id, entryId, brandId, marketId, regionId, locale, version: number, fields, fallbackFields } = version;
  return { id, entryId, brandId, marketId, regionId, locale, version: number, fields, fallbackFields, publishedAt: at, actorId };
}

/* ------------------------------------------------------------------ */
/* Scope and KPI tiles                                                 */
/* ------------------------------------------------------------------ */

export interface LocScope {
  /** From `scopedBrandIds`. Null means every brand. */
  allowed: ReadonlySet<string> | null;
  regionId?: string;
}

export function inLocScope(row: Pick<TranslationTask, 'brandId' | 'regionId'>, scope: LocScope): boolean {
  if (scope.allowed && !scope.allowed.has(row.brandId)) return false;
  return !scope.regionId || row.regionId === scope.regionId;
}

/** Rows for the matrix. An entry reaches a region through its campaign or through work in that region. */
export function matrixEntries(input: {
  entries: readonly ContentEntry[];
  tasks: readonly Pick<TranslationTask, 'entryId'>[];
  actor: LocActor;
  scope: LocScope;
  db: { contents: readonly Pick<Content, 'id' | 'campaignId'>[]; campaigns: readonly Pick<Campaign, 'id' | 'regionIds'>[] };
}): ContentEntry[] {
  const { entries, tasks, actor, scope, db } = input;
  const withWork = new Set(tasks.map((t) => t.entryId));
  if (actor.role === TRANSLATION_VENDOR_ROLE) return entries.filter((e) => withWork.has(e.id));
  return entries.filter(
    (e) =>
      actor.brandIds.includes(e.brandId) &&
      (withWork.has(e.id) || (isTranslatable(e) && entryInScope(e, scope.allowed, scope.regionId, db))),
  );
}

export function localizationTiles(input: {
  tasks: readonly TranslationTask[];
  versions: readonly Pick<LocaleVersion, 'fallbackFields'>[];
  live: readonly unknown[];
}): GovernedTileView[] {
  const { tasks, versions, live } = input;
  const reviewing = tasks.filter((t) => t.status === 'In review').length;
  const drafts = tasks.filter((t) => draftState(t) === 'Machine draft').length;
  const flagged = versions.filter((v) => v.fallbackFields.length > 0).length;
  const base = { trend: null, confidence: 'Modelled', lastRefreshAt: DEMO_NOW_ISO, stale: false, periodLabel: 'Now' } as const;
  const waiting = (count: number) => (count > 0 ? 'At risk' : 'On track');
  return [
    {
      ...base,
      name: 'Locale versions live',
      definition: 'Market versions with a live-version record, whatever their tasks say.',
      unitLabel: 'locale versions',
      valueText: String(live.length),
      status: 'No target',
      sourceLabel: 'Simulated Contentful records',
    },
    {
      ...base,
      name: 'Waiting on local review',
      definition: 'Tasks in local review. Amber, because each one waits on a person.',
      unitLabel: 'tasks',
      valueText: String(reviewing),
      status: waiting(reviewing),
      sourceLabel: 'Seeded tasks and local changes',
    },
    {
      ...base,
      name: 'Machine drafts unapproved',
      definition: 'Tasks a machine drafted that no human reviewer has approved. None of them can be published.',
      unitLabel: 'tasks',
      valueText: String(drafts),
      status: waiting(drafts),
      sourceLabel: 'Simulated machine drafts',
    },
    {
      ...base,
      name: 'Versions on fallback',
      definition: 'Delivered locale versions with a field in the source language because the target had none.',
      unitLabel: 'locale versions',
      valueText: String(flagged),
      status: waiting(flagged),
      sourceLabel: 'Simulated deliveries',
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

export interface LocalizationSeed {
  markets: LocMarket[];
  reviewers: MarketReviewers[];
  glossaries: Glossary[];
  terms: BrandTerm[];
  toneRules: ToneRule[];
  requests: TranslationRequest[];
  tasks: TranslationTask[];
  reviews: ReviewRecord[];
  deliveries: LocaleDelivery[];
  localeVersions: LocaleVersion[];
  liveVersions: LocaleLiveVersion[];
}

const firstWithRole = (db: SeedDB, role: AppRole): Stakeholder | undefined => db.stakeholders.find((s) => s.role === role);

/** Everyone holds the seat their role signs in as, so each seeded task can be worked in the demo. */
function buildReviewers(
  db: SeedDB,
  markets: readonly LocMarket[],
  noReviewer: string,
  people: readonly Stakeholder[],
  /** Only the user's companies seat a regional lead in a real region; the demo packs' overlay sits in the first one. */
  company: boolean,
): MarketReviewers[] {
  const reviewerId = firstWithRole(db, LOCAL_MARKETING_ROLE)?.id ?? '';
  const legalId = firstWithRole(db, LOCAL_LEGAL_ROLE)?.id ?? '';
  /* LOC-002: a market in a region with its own regional marketing lead is reviewed by that lead. */
  return markets.map((market) =>
    market.locale === noReviewer
      ? { id: market.id, reviewerId: '', legalId: '' }
      : { id: market.id, reviewerId: (company ? regionalLeadFor(market, people)?.id : undefined) ?? reviewerId, legalId },
  );
}

function buildGlossaries(db: SeedDB): Glossary[] {
  return [
    { id: CORPORATE_GLOSSARY_ID, brandId: '', name: `${db.org.name} corporate glossary` },
    ...db.brands.map((brand) => ({ id: glossaryIdOf(brand.id), brandId: brand.id, name: `${brand.name} glossary` })),
  ];
}

const mentions = (text: string, form: string): boolean => new RegExp(formPattern(form), 'iu').test(text);

/**
 * Places a `glossaryTerms` record. A term that names its brand (a claim on that brand's
 * register) is that brand's, whatever its wording. Otherwise a term naming the company is
 * corporate, and one naming a brand, or used by one brand's entries only, is that brand's.
 * The rest stay corporate, which every brand inherits, so a brand's claim must never land
 * there: it would reach every other brand's glossary and copy.
 */
export function ownerOfTerm(term: GlossaryTerm, db: Pick<SeedDB, 'org' | 'brands'>, entries: readonly ContentEntry[]): string {
  if (term.brandId && db.brands.some((brand) => brand.id === term.brandId)) return term.brandId;
  const text = `${term.term} ${term.approved}`;
  if (mentions(text, db.org.name)) return '';
  const longestFirst = [...db.brands].sort((a, b) => b.name.length - a.name.length);
  const named = longestFirst.find((brand) => mentions(text, brand.name));
  if (named) return named.id;
  if (!sameLanguage(term.locale, DEFAULT_ENTRY_LOCALE)) return '';
  const users = new Set(entries.filter((e) => mentions(Object.values(e.fields).join(' '), term.term)).map((e) => e.brandId));
  return users.size === 1 ? [...users][0] : '';
}

/** A product is often written without its brand, so that short form counts as the term. */
function shortForms(name: string, brandName: string): string[] {
  const rest = name.replace(new RegExp(`^${escapeRegExp(brandName)}\\s+`, 'iu'), '').trim();
  return rest !== name ? [rest] : [];
}

function buildTerms(db: SeedDB, edb: EnterpriseDB, entries: readonly ContentEntry[]): BrandTerm[] {
  const fromLexicon = db.glossaryTerms.map((term) => {
    const owner = db.brands.find((brand) => brand.id === ownerOfTerm(term, db, entries));
    if (!owner) return termFromLexicon(term, CORPORATE_GLOSSARY_ID);
    return { ...termFromLexicon(term, glossaryIdOf(owner.id)), aliases: shortForms(term.term, owner.name) };
  });
  const known = new Set(db.glossaryTerms.map((t) => normalForm(t.term)));
  const products = db.brands.flatMap((brand) =>
    edb.products
      .filter((p) => p.brandId === brand.id && p.status !== 'Retired' && !known.has(normalForm(p.name)))
      .slice(0, 3)
      .map((product): BrandTerm => ({
        id: `LGT-${product.id}`,
        glossaryId: glossaryIdOf(brand.id),
        term: product.name,
        approved: product.name,
        avoid: [],
        locale: DEFAULT_ENTRY_LOCALE,
        kind: 'Name',
        lexiconId: '',
        aliases: shortForms(product.name, brand.name),
      })),
  );
  return [...fromLexicon, ...products];
}

function buildToneRules(personas: readonly PersonaProfile[]): ToneRule[] {
  return personas.map((persona) => ({ id: toneRuleId(persona.id), personaId: persona.id, rule: TONE_BY_ROLE[persona.roleType] }));
}

const SOURCE_ORDER: readonly EntryState[] = ['Published', 'Approved', 'Scheduled', 'In review', 'Draft'];

/**
 * Two entries the agency's brand can work on, and one from a different brand and, where
 * it can, model. Entries that use a glossary term come first, so the editor has marks to show.
 */
function seedSources(
  entries: readonly ContentEntry[],
  vendor: Stakeholder | undefined,
  edb: EnterpriseDB,
  terms: readonly BrandTerm[],
): ContentEntry[] {
  const usesNoTerm = (e: ContentEntry): number =>
    termsUsed(Object.values(e.fields).join(' '), sourceTerms(termsIn(glossaryIdOf(e.brandId), terms), e.locale)).length > 0 ? 0 : 1;
  const usable = [...entries]
    .filter((e) => isTranslatable(e))
    .sort((a, b) => usesNoTerm(a) - usesNoTerm(b) || SOURCE_ORDER.indexOf(a.state) - SOURCE_ORDER.indexOf(b.state));
  const own = usable.filter((e) => vendor?.brandIds.includes(e.brandId));
  const lead = own[0] ?? usable[0];
  const others = usable.filter((e) => e.brandId !== lead.brandId);
  const opposite = businessModelOf(lead.brandId, edb) === 'B2B' ? 'B2C' : 'B2B';
  const other = others.find((e) => businessModelOf(e.brandId, edb) === opposite) ?? others[0];
  return [lead, own[1] ?? usable[1], other];
}

type SeedState =
  | 'Not started' | 'Returned' | 'Machine draft in review' | 'Human in review' | 'Other agency'
  | 'Missing field' | 'Prohibited wording' | 'Failed delivery' | 'Live machine draft' | 'Live human';

interface SeedPlan {
  source: 0 | 1 | 2;
  locale: string;
  state: SeedState;
}

const SEED_PLAN: readonly SeedPlan[] = [
  { source: 0, locale: 'fr-FR', state: 'Live machine draft' },
  { source: 0, locale: 'de-DE', state: 'Missing field' },
  { source: 0, locale: 'ar-SA', state: 'Machine draft in review' },
  { source: 0, locale: 'ja-JP', state: 'Returned' },
  { source: 0, locale: 'en-US', state: 'Not started' },
  { source: 1, locale: 'fr-FR', state: 'Prohibited wording' },
  { source: 1, locale: 'de-DE', state: 'Failed delivery' },
  { source: 1, locale: 'ja-JP', state: 'Live human' },
  { source: 1, locale: 'ar-SA', state: 'Other agency' },
  { source: 2, locale: 'de-DE', state: 'Human in review' },
  { source: 2, locale: 'fr-FR', state: 'Live human' },
];

/** Sample copy so the panes have something in each script. It is not a translation. */
const SAMPLE_LEAD: Readonly<Record<string, string>> = {
  'de-DE': 'Deutsche Fassung',
  'fr-FR': 'Version française',
  'ar-SA': 'النسخة العربية',
  'ja-JP': '日本語版',
  'hi-IN': 'हिन्दी संस्करण',
  'en-US': 'US edition',
  'en-IN': 'India edition',
  'pt-BR': 'Versão brasileira',
  'es-ES': 'Versión española',
  'nl-NL': 'Nederlandse versie',
  'de-CH': 'Schweizer Fassung',
};

/**
 * The seed plan in a company's own languages. The plan's five target languages map in
 * order onto the company's reviewed markets, and a second row for the same entry and
 * language is dropped, so a company with fewer languages shows fewer states.
 */
function planFor(pack: DemoPackId, markets: readonly LocMarket[], noReviewer: string): readonly SeedPlan[] {
  if (!COMPANY_PACKS.includes(pack)) return SEED_PLAN;
  const second = secondLanguagesOf(pack);
  const targets = markets.map((m) => m.locale).filter((locale) => locale !== noReviewer && !second.includes(locale));
  if (targets.length === 0) return [];
  const order = ['fr-FR', 'de-DE', 'ar-SA', 'ja-JP', 'en-US'];
  const seen = new Set<string>();
  return SEED_PLAN.flatMap((plan) => {
    const locale = targets[order.indexOf(plan.locale) % targets.length];
    const key = `${plan.source}|${locale}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ ...plan, locale }];
  });
}

const RETURN_COMMENT = 'The legal line does not match the local wording. Use the approved rendering and send it back.';
const stamp = (daysAgo: number): string => `${isoFromToday(-daysAgo)}T10:00:00Z`;

/**
 * The copy the company already holds for this content in this language: its current
 * version, when that version is written in the target language. Never an earlier version,
 * which may be the one a reviewer rejected.
 */
export function localCopyOf(
  entryId: string,
  locale: string,
  db: Pick<SeedDB, 'contents' | 'contentVersions'>,
): string | undefined {
  const versionId = db.contents.find((c) => c.id === entryId)?.currentVersionId;
  const current = db.contentVersions.find((v) => v.id === versionId);
  return current && current.locale === locale && current.body.trim() ? current.body : undefined;
}

/**
 * The one glossary term sample copy may carry, so the target pane has a mark to show:
 * a plain name from the entry's own brand glossary, in the target language. Never an
 * inherited corporate term, never another brand's, and never wording with a condition
 * on its use (a claim that waits for its evidence), because seeded copy ships live.
 */
export function sampleTermFor(brandId: string, locale: string, terms: readonly BrandTerm[]): BrandTerm | undefined {
  return terms.find((t) => t.glossaryId === glossaryIdOf(brandId) && t.locale === locale && t.kind === 'Name');
}

function sampleTarget(
  entry: ContentEntry,
  keys: readonly string[],
  locale: string,
  terms: readonly BrandTerm[],
  localCopy: string | undefined,
): Record<string, string> {
  const term = sampleTermFor(entry.brandId, locale, terms);
  return Object.fromEntries(
    keys.map((key) => {
      if (key === 'body' && localCopy) return [key, localCopy];
      const copy = `${SAMPLE_LEAD[locale]}: ${entry.fields[key]}`;
      return [key, key === 'body' && term ? `${copy} ${approvedForm(term.approved)}` : copy];
    }),
  );
}

/** Takes a task through real review, so a seeded approval obeys the same rules as a live one. */
function approveThrough(task: TranslationTask, at: string): { task: TranslationTask; rows: Omit<ReviewRecord, 'id'>[] } {
  const rows: Omit<ReviewRecord, 'id'>[] = [];
  let current: TranslationTask = { ...task, status: 'In review' };
  for (const actorId of new Set([task.reviewerId, task.legalId])) {
    const writes = passWrites({ task: current, actorId, ticked: REVIEW_CHECKS.map((c) => c.key), at });
    current = { ...current, ...writes.patch };
    if (writes.review) rows.push(writes.review);
  }
  return { task: current, rows };
}

/** LOC-002. The entry a second-language market's seeded task adapts. */
const SECOND_LANGUAGE_SOURCE: Partial<Record<DemoPackId, string>> = { cpg: 'CNT-001' };

type SeedWork = Pick<LocalizationSeed, 'requests' | 'tasks' | 'reviews' | 'deliveries' | 'localeVersions' | 'liveVersions'>;

function buildWork(
  pack: DemoPackId,
  db: SeedDB,
  edb: EnterpriseDB,
  base: Pick<LocalizationSeed, 'markets' | 'reviewers' | 'terms'>,
): SeedWork {
  const { markets, reviewers, terms } = base;
  const { entries } = getChannelCreativeSeed(pack);
  const { contentTypes } = getDxpSeed(pack);
  const vendor = firstWithRole(db, TRANSLATION_VENDOR_ROLE);
  const ownAgency = vendor?.agencyId ?? '';
  const otherAgency = db.agencies.find((a) => a.id !== ownAgency)?.id ?? '';
  const managerId = firstWithRole(db, LOCALIZATION_MANAGER_ROLE)?.id ?? db.stakeholders[0].id;
  const banned = getBrandMarketSeed(pack).rules.find((r) => r.type === 'Prohibited claim' && r.brandId === '');
  const sources = seedSources(entries, vendor, edb, terms);

  const work: SeedWork = { requests: [], tasks: [], reviews: [], deliveries: [], localeVersions: [], liveVersions: [] };
  const groups = new Map<string, SeedPlan[]>();
  for (const plan of planFor(pack, markets, noReviewerLocaleOf(pack, markets))) {
    const key = `${plan.source}|${plan.state === 'Other agency' ? 'other' : 'own'}`;
    groups.set(key, [...(groups.get(key) ?? []), plan]);
  }

  let day = 40;
  [...groups.entries()].forEach(([key, plans], index) => {
    const entry = sources[plans[0].source];
    const type = contentTypes.find((t) => t.id === entry.typeId);
    const keys = translatableKeys(entry, type);
    const glossaryId = glossaryIdOf(entry.brandId);
    const brandTerms = termsIn(glossaryId, terms);
    const agency = key.endsWith('other') ? otherAgency : plans[0].source === 2 ? '' : ownAgency;
    const draft: RequestDraft = {
      entryId: entry.id,
      marketIds: plans.map((p) => marketIdOf(p.locale)),
      glossaryId,
      dueDate: isoFromToday(10 + index * 4),
      vendorAgencyId: agency,
    };
    const id = `LRQ-${String(index + 1).padStart(3, '0')}`;
    const made = requestWrites(draft, entry, { markets, reviewers, people: routablePeople(pack) }, id, managerId, stamp(day));
    work.requests.push(made.request);

    for (const plan of plans) {
      day -= 3;
      const at = stamp(day);
      const market = markets.find((m) => m.locale === plan.locale) as LocMarket;
      const blank = made.tasks.find((t) => t.marketId === market.id) as TranslationTask;
      const target = sampleTarget(entry, keys, plan.locale, brandTerms, localCopyOf(entry.id, plan.locale, db));
      let task: TranslationTask = { ...blank, target, status: 'In translation' };

      if (plan.state === 'Not started') task = blank;
      if (plan.state === 'Machine draft in review') {
        task = { ...task, ...machineDraftPatch(blank, entry, keys), ...submitPatch() };
      }
      if (plan.state === 'Human in review') {
        /* The marketing lead has signed and legal is still to come. One person holding every check signs nothing yet. */
        task = { ...task, ...submitPatch() };
        const firstLane = passWrites({ task, actorId: task.reviewerId, ticked: ['culture'], at });
        task = { ...task, ...firstLane.patch };
        if (firstLane.review) work.reviews.push({ ...firstLane.review, id: '' });
      }
      if (plan.state === 'Returned') {
        const writes = returnWrites({ task: { ...task, ...submitPatch() }, actorId: task.legalId, comment: RETURN_COMMENT, at });
        task = { ...task, ...writes.patch, dueDate: isoFromToday(-2) };
        if (writes.review) work.reviews.push({ ...writes.review, id: '' });
      }

      const approved = ['Missing field', 'Prohibited wording', 'Failed delivery', 'Live machine draft', 'Live human'].includes(plan.state);
      if (approved) {
        if (plan.state === 'Missing field') task = { ...task, target: { ...target, summary: '' } };
        if (plan.state === 'Prohibited wording' && banned) {
          task = { ...task, target: { ...target, body: `${target.body} ${banned.wording}` } };
        }
        if (plan.state === 'Live machine draft') task = { ...task, machineDrafted: true };
        const reviewed = approveThrough(task, at);
        task = reviewed.task;
        work.reviews.push(...reviewed.rows.map((row) => ({ ...row, id: '' })));

        const writes = deliverWrites({
          task, entry, market, keys,
          deliveries: work.deliveries,
          current: undefined,
          failNext: plan.state === 'Failed delivery',
          actorId: managerId,
          at,
        });
        work.deliveries.push(...writes.rows);
        if (writes.version) {
          work.localeVersions.push(writes.version);
          if (plan.state.startsWith('Live')) work.liveVersions.push(liveFrom(writes.version, managerId, at));
        }
      }
      work.tasks.push(task);
    }
  });
  /* LOC-002: each second-language market opens with an item waiting on its local review, so the
     regional lead has India work on first load (Meridian: the multi-buy posts in Hindi). */
  for (const locale of secondLanguagesOf(pack)) {
    const market = markets.find((m) => m.locale === locale);
    const entry = entries.find((e) => e.id === SECOND_LANGUAGE_SOURCE[pack]) ?? sources[0];
    if (!market || !entry) continue;
    const type = contentTypes.find((t) => t.id === entry.typeId);
    const keys = translatableKeys(entry, type);
    const glossaryId = glossaryIdOf(entry.brandId);
    const id = `LRQ-${String(work.requests.length + 1).padStart(3, '0')}`;
    const draft: RequestDraft = { entryId: entry.id, marketIds: [market.id], glossaryId, dueDate: isoFromToday(5), vendorAgencyId: '' };
    const made = requestWrites(draft, entry, { markets, reviewers, people: routablePeople(pack) }, id, managerId, stamp(6));
    const blank = made.tasks.find((t) => t.marketId === market.id);
    if (!blank) continue;
    work.requests.push(made.request);
    const target = sampleTarget(entry, keys, locale, termsIn(glossaryId, terms), localCopyOf(entry.id, locale, db));
    work.tasks.push({ ...blank, target, status: 'In translation', ...submitPatch() });
  }
  work.reviews = work.reviews.map((row, index) => ({ ...row, id: `LRV-${String(index + 1).padStart(3, '0')}` }));
  return work;
}

const cache = new Map<DemoPackId, LocalizationSeed>();

export function getLocalizationSeed(pack: DemoPackId = activeDemoPackId()): LocalizationSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const markets = buildMarkets(db, pack);
  const reviewers = buildReviewers(db, markets, noReviewerLocaleOf(pack, markets), routablePeople(pack), COMPANY_PACKS.includes(pack));
  const terms = buildTerms(db, edb, getChannelCreativeSeed(pack).entries);
  const built: LocalizationSeed = {
    markets,
    reviewers,
    glossaries: buildGlossaries(db),
    terms,
    toneRules: buildToneRules(getBrandMarketSeed(pack).personas),
    ...buildWork(pack, db, edb, { markets, reviewers, terms }),
  };
  cache.set(pack, built);
  return built;
}

/** Every link in the module. Empty means healthy. */
export function assertLocalizationLinks(
  seed: LocalizationSeed,
  entries: readonly Pick<ContentEntry, 'id'>[],
  db: { stakeholders: readonly Pick<Stakeholder, 'id'>[]; agencies: readonly Pick<Agency, 'id'>[]; brands: readonly { id: string }[]; regions: readonly { id: string }[]; customerPersonas: readonly Pick<CustomerPersona, 'id'>[] },
): string[] {
  const problems: string[] = [];
  const has = (rows: readonly { id: string }[], id: string): boolean => rows.some((row) => row.id === id);
  /* LOC-002: a reviewer may be one of the overlay people every pack seats (the regional lead). */
  const person = (id: string): boolean => has(db.stakeholders, id) || OVERLAY_SLOTS.some((slot) => slot.id === id);
  for (const market of seed.markets) if (!has(db.regions, market.regionId)) problems.push(`${market.id} -> region`);
  for (const row of seed.reviewers) {
    if (!has(seed.markets, row.id)) problems.push(`${row.id} -> market`);
    for (const id of [row.reviewerId, row.legalId]) if (id && !person(id)) problems.push(`${row.id} -> ${id}`);
  }
  for (const glossary of seed.glossaries) {
    if (glossary.brandId && !has(db.brands, glossary.brandId)) problems.push(`${glossary.id} -> brand`);
  }
  for (const term of seed.terms) if (!has(seed.glossaries, term.glossaryId)) problems.push(`${term.id} -> glossary`);
  for (const rule of seed.toneRules) if (!has(db.customerPersonas, rule.personaId)) problems.push(`${rule.id} -> persona`);
  for (const task of seed.tasks) {
    if (!has(entries, task.entryId)) problems.push(`${task.id} -> entry`);
    if (!has(seed.requests, task.requestId)) problems.push(`${task.id} -> request`);
    if (!has(seed.markets, task.marketId)) problems.push(`${task.id} -> market`);
    if (!has(seed.glossaries, task.glossaryId)) problems.push(`${task.id} -> glossary`);
    if (task.vendorAgencyId && !has(db.agencies, task.vendorAgencyId)) problems.push(`${task.id} -> agency`);
    /* R53: a task may have no culture reviewer named yet (legal never doubles into it), so an
       empty culture lane is a gap to fill, not a broken link. Legal is always named. */
    if (task.reviewerId && !person(task.reviewerId)) problems.push(`${task.id} -> reviewer ${task.reviewerId}`);
    if (!person(task.legalId)) problems.push(`${task.id} -> reviewer ${task.legalId}`);
  }
  for (const row of [...seed.reviews, ...seed.deliveries]) if (!has(seed.tasks, row.taskId)) problems.push(`${row.id} -> task`);
  for (const row of seed.liveVersions) if (!has(seed.localeVersions, row.id)) problems.push(`${row.id} -> locale version`);
  return problems;
}
