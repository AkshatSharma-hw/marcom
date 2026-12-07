/**
 * CUST-001. What consumer care records on a consumer profile: an opt-out per channel,
 * a note, a case (a complaint or a query) and a corrected email or phone, plus the
 * summary a support chat event opens.
 *
 * The right is the customers edit right the organizational structure gives, which only
 * the Customer Relationship Specialist holds. Marketing operations keep their own edit
 * right (persona on a relationship) and gain nothing here.
 *
 * Every plan is checked against the profile's relationships in the viewer's own scope,
 * so a brand the viewer does not hold is refused here as well as by the store. Notes
 * and cases carry the person's region and in-scope brands, so a reader outside both
 * never receives them.
 */

import { DEFAULT_LOCALE } from '@/lib/i18n';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { rolesWith } from '@/lib/orgRoles';
import type { AppRole } from '@/lib/rbac';
import type { Claim } from './brandMarket';
import {
  canSeePii,
  type BrandRelationship,
  type ConsentChannel,
  type ConsentNotice,
  type ConsentRecord,
  type Individual,
  getCustomerDataSeed,
} from './customerData';
import { relationshipEvents, type ProfileEvent } from './customers';
import { getEnterpriseDB } from './index';
import { stableFraction } from './strategy';

/* ------------------------------------------------------------------ */
/* Who                                                                 */
/* ------------------------------------------------------------------ */

/** The roles the organizational structure gives the customers edit right. */
export const CONSUMER_CARE_ROLES: readonly AppRole[] = rolesWith('customers', 'E') as AppRole[];

export const canActForConsumerCare = (role: AppRole): boolean => CONSUMER_CARE_ROLES.includes(role);

export const CARE_ROLE_REFUSAL = 'Only consumer care records opt-outs, notes and cases on a profile.';
const ERASED_REFUSAL = 'This profile was erased, so nothing can be recorded on it.';
const BRAND_REFUSAL = 'This brand is not one of this person\'s relationships in your scope.';
const OUT_OF_SCOPE_REFUSAL = 'This profile has no relationship in your scope.';

/* ------------------------------------------------------------------ */
/* Records                                                             */
/* ------------------------------------------------------------------ */

export const CASE_TYPES = ['Complaint', 'Query'] as const;
export type CareCaseType = (typeof CASE_TYPES)[number];
export type CareCaseStatus = 'Open' | 'Closed';

/** A consumer care case, filed on one profile for one brand. */
export interface CareCase {
  id: string;
  individualId: string;
  type: CareCaseType;
  brandId: string;
  /** Empty when the case names no product. */
  productId: string;
  /** An approved claim the case is about, or empty. */
  claimId: string;
  description: string;
  status: CareCaseStatus;
  /** The person's market, so a reader outside it never receives the case. */
  regionId: string;
  openedBy: string;
  /** ISO timestamp on the demo clock */
  openedAt: string;
}

/** A free-text note on a profile. */
export interface CareNote {
  id: string;
  individualId: string;
  text: string;
  /** The brands of the profile the author held, so a reader holding none never receives it. */
  brandIds: string[];
  regionId: string;
  authorId: string;
  /** ISO timestamp on the demo clock */
  at: string;
}

/** The store starts empty, and these references have to stay stable. */
export const CASE_SEED: CareCase[] = [];
export const NOTE_SEED: CareNote[] = [];

export const NOTE_MAX_LENGTH = 2000;

/** The profile as the viewer reaches it: the person and their brands in scope. */
export interface CareTarget {
  person: Pick<Individual, 'id' | 'regionId' | 'anonymised'>;
  /** Brands of the person's relationships inside the viewer's scope. */
  brandIds: readonly string[];
}

/* Both branches name both fields, so a caller reads either without narrowing first. */
export type CarePlan<T> = { ok: true; value: T; refusal?: undefined } | { ok: false; refusal: string; value?: undefined };

export const refuse = <T>(refusal: string): CarePlan<T> => ({ ok: false, refusal });

/** The checks every consumer care write shares. */
export function careRefusal(role: AppRole, target: CareTarget, brandId?: string): string | null {
  if (!canActForConsumerCare(role)) return CARE_ROLE_REFUSAL;
  if (target.person.anonymised) return ERASED_REFUSAL;
  if (target.brandIds.length === 0) return OUT_OF_SCOPE_REFUSAL;
  if (brandId !== undefined && !target.brandIds.includes(brandId)) return BRAND_REFUSAL;
  return null;
}

/** In-scope brands of one profile, from the relationships the viewer can read. */
export function careTargetOf(
  person: Pick<Individual, 'id' | 'regionId' | 'anonymised'>,
  relationships: readonly Pick<BrandRelationship, 'individualId' | 'brandId'>[],
): CareTarget {
  return {
    person,
    brandIds: [...new Set(relationships.filter((r) => r.individualId === person.id).map((r) => r.brandId))],
  };
}

const today = (at: string): string => at.slice(0, 10);

/* ------------------------------------------------------------------ */
/* Opt-out                                                             */
/* ------------------------------------------------------------------ */

export const OPT_OUT_SOURCE = 'Consumer care';

/** True when the person already withdrew this channel for this brand in their market. */
export function hasOptedOut(
  person: Pick<Individual, 'id' | 'regionId'>,
  brandId: string,
  channel: ConsentChannel,
  consent: readonly ConsentRecord[],
): boolean {
  return consent.some(
    (r) =>
      r.individualId === person.id && r.brandId === brandId && r.channel === channel &&
      r.market === person.regionId && r.status === 'Withdrawn',
  );
}

/**
 * A withdrawal for one brand and channel. The shared consent rule lets a withdrawal win
 * over any grant, so the consent column reads "Not allowed" once this is stored.
 */
export function planOptOut(
  role: AppRole,
  target: CareTarget,
  brandId: string,
  channel: ConsentChannel,
  consent: readonly ConsentRecord[],
  notices: readonly ConsentNotice[],
  at: string = DEMO_NOW_ISO,
): CarePlan<Omit<ConsentRecord, 'id'>> {
  const refusal = careRefusal(role, target, brandId);
  if (refusal) return refuse(refusal);
  if (hasOptedOut(target.person, brandId, channel, consent)) {
    return refuse(`Already opted out of ${channel} for this brand.`);
  }
  const notice =
    notices.find((n) => n.brandIds.length === 1 && n.brandIds[0] === brandId) ??
    notices.find((n) => n.brandIds.includes(brandId));
  if (!notice) return refuse('This brand has no consent notice, so the opt-out has nothing to be filed against.');
  return {
    ok: true,
    value: {
      individualId: target.person.id,
      brandId,
      channel,
      market: target.person.regionId,
      status: 'Withdrawn',
      purpose: notice.purpose,
      date: today(at),
      source: OPT_OUT_SOURCE,
      noticeId: notice.id,
      noticeVersion: notice.version,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Notes                                                               */
/* ------------------------------------------------------------------ */

export function planCareNote(
  role: AppRole,
  target: CareTarget,
  text: string,
  authorId: string,
  at: string = DEMO_NOW_ISO,
): CarePlan<Omit<CareNote, 'id'>> {
  const refusal = careRefusal(role, target);
  if (refusal) return refuse(refusal);
  const trimmed = text.trim();
  if (trimmed === '') return refuse('Write the note first.');
  if (trimmed.length > NOTE_MAX_LENGTH) return refuse(`A note is at most ${NOTE_MAX_LENGTH} characters.`);
  return {
    ok: true,
    value: {
      individualId: target.person.id,
      text: trimmed,
      brandIds: [...target.brandIds],
      regionId: target.person.regionId,
      authorId,
      at,
    },
  };
}

/** Newest first. */
export const notesOf = (personId: string, notes: readonly CareNote[]): CareNote[] =>
  notes.filter((n) => n.individualId === personId).sort((a, b) => b.at.localeCompare(a.at, DEFAULT_LOCALE));

/* ------------------------------------------------------------------ */
/* Cases                                                               */
/* ------------------------------------------------------------------ */

export interface CareCaseDraft {
  type: CareCaseType;
  brandId: string;
  productId: string;
  claimId: string;
  description: string;
}

export type CareCaseErrors = Partial<Record<keyof CareCaseDraft, string>>;

/** Approved, current claims a case on this brand can name: the brand's own. */
export function caseClaimsFor(claims: readonly Claim[], brandId: string, day: string = today(DEMO_NOW_ISO)): Claim[] {
  return claims.filter((c) => c.brandId === brandId && c.status === 'Approved' && c.expiresOn >= day);
}

export function validateCareCase(
  draft: CareCaseDraft,
  products: readonly { id: string; brandId: string }[],
  claims: readonly Claim[],
): CareCaseErrors {
  const errors: CareCaseErrors = {};
  if (!CASE_TYPES.includes(draft.type)) errors.type = 'Choose complaint or query.';
  if (!draft.brandId) errors.brandId = 'Choose the brand.';
  if (draft.productId && !products.some((p) => p.id === draft.productId && p.brandId === draft.brandId)) {
    errors.productId = 'Choose a product of this brand.';
  }
  if (draft.claimId && !caseClaimsFor(claims, draft.brandId).some((c) => c.id === draft.claimId)) {
    errors.claimId = 'Choose an approved claim of this brand.';
  }
  if (draft.description.trim() === '') errors.description = 'Say what the consumer raised.';
  else if (draft.description.trim().length > NOTE_MAX_LENGTH) errors.description = `At most ${NOTE_MAX_LENGTH} characters.`;
  return errors;
}

export function planCareCase(
  role: AppRole,
  target: CareTarget,
  draft: CareCaseDraft,
  products: readonly { id: string; brandId: string }[],
  claims: readonly Claim[],
  authorId: string,
  at: string = DEMO_NOW_ISO,
): CarePlan<Omit<CareCase, 'id'>> {
  const refusal = careRefusal(role, target, draft.brandId);
  if (refusal) return refuse(refusal);
  const errors = Object.values(validateCareCase(draft, products, claims));
  if (errors.length > 0) return refuse(errors[0] as string);
  return {
    ok: true,
    value: {
      individualId: target.person.id,
      type: draft.type,
      brandId: draft.brandId,
      productId: draft.productId,
      claimId: draft.claimId,
      description: draft.description.trim(),
      status: 'Open',
      regionId: target.person.regionId,
      openedBy: authorId,
      openedAt: at,
    },
  };
}

/** Newest first. */
export const casesOf = (personId: string, cases: readonly CareCase[]): CareCase[] =>
  cases.filter((c) => c.individualId === personId).sort((a, b) => b.openedAt.localeCompare(a.openedAt, DEFAULT_LOCALE));

/* ------------------------------------------------------------------ */
/* Contact details                                                     */
/* ------------------------------------------------------------------ */

export interface ContactDraft {
  email: string;
  phone: string;
}

export type ContactErrors = Partial<Record<keyof ContactDraft, string>>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[0-9][0-9 ()-]{5,19}$/;

export function validateContact(draft: ContactDraft): ContactErrors {
  const errors: ContactErrors = {};
  if (!EMAIL.test(draft.email.trim())) errors.email = 'Enter an email address like name@example.com.';
  if (!PHONE.test(draft.phone.trim())) errors.phone = 'Enter a phone number of digits, spaces and an optional leading +.';
  return errors;
}

/**
 * A corrected email or phone. Correcting a value means reading it, so the role must
 * also see contact details, which `canSeePii` holds to the customers of its own scope.
 */
export function planContactCorrection(
  role: AppRole,
  target: CareTarget,
  current: Pick<Individual, 'email' | 'phone'>,
  draft: ContactDraft,
): CarePlan<Pick<Individual, 'email' | 'phone'>> {
  const refusal = careRefusal(role, target) ?? (canSeePii(role) ? null : CARE_ROLE_REFUSAL);
  if (refusal) return refuse(refusal);
  const errors = Object.values(validateContact(draft));
  if (errors.length > 0) return refuse(errors[0] as string);
  const next = { email: draft.email.trim(), phone: draft.phone.trim() };
  if (next.email === current.email && next.phone === current.phone) return refuse('Nothing changed.');
  return { ok: true, value: next };
}

/* ------------------------------------------------------------------ */
/* Support chat                                                        */
/* ------------------------------------------------------------------ */

export const SUPPORT_CHAT_LABEL = 'Support chat';

export interface ChatSummary {
  topic: string;
  summary: string;
  outcome: string;
}

const CHAT_TOPICS: readonly ((product: string) => ChatSummary)[] = [
  (product) => ({
    topic: 'Product query',
    summary: `Asked how to use ${product} and which surfaces it suits. The agent shared the guidance printed on the pack.`,
    outcome: 'Resolved in chat',
  }),
  (product) => ({
    topic: 'Availability',
    summary: `Asked where to buy ${product} nearby. The agent pointed to the store locator.`,
    outcome: 'Resolved in chat',
  }),
  (product) => ({
    topic: 'Damaged pack',
    summary: `Reported a leaking pack of ${product}. The agent apologised and offered a replacement voucher.`,
    outcome: 'Replacement offered',
  }),
  (product) => ({
    topic: 'Promotion',
    summary: `Said a promotion on ${product} was not applied at checkout. The agent checked the terms and explained the qualifying pack sizes.`,
    outcome: 'Resolved in chat',
  }),
];

/**
 * What a support chat event opens. Seeded, keyed on the event, and free of contact
 * details. Every other event has no summary.
 */
export function supportChatSummary(
  event: Pick<ProfileEvent, 'id' | 'label'>,
  relationship: Pick<BrandRelationship, 'productId'> | undefined,
  pack: DemoPackId = activeDemoPackId(),
): ChatSummary | null {
  if (event.label !== SUPPORT_CHAT_LABEL) return null;
  const product = getEnterpriseDB(pack).products.find((p) => p.id === relationship?.productId)?.name ?? 'the product';
  return CHAT_TOPICS[Math.floor(stableFraction(`chat-${event.id}`) * CHAT_TOPICS.length)](product);
}

/* ------------------------------------------------------------------ */
/* SHELL-005: complaints raised in support chats                       */
/* ------------------------------------------------------------------ */

/** The chat topics that are a complaint; a product or availability question is not. */
export const COMPLAINT_CHAT_TOPICS: readonly string[] = ['Damaged pack', 'Promotion'];

/** One complaint a consumer raised in a support chat. No name, email or phone. */
export interface ChatComplaint {
  brandId: string;
  relationshipId: string;
  /** ISO timestamp of the chat. */
  at: string;
  topic: string;
}

const complaintCache = new Map<DemoPackId, ChatComplaint[]>();

/** Every support chat in the consumer data whose topic is a complaint, oldest first. */
export function supportChatComplaints(pack: DemoPackId = activeDemoPackId()): ChatComplaint[] {
  const cached = complaintCache.get(pack);
  if (cached) return cached;
  const built = getCustomerDataSeed(pack)
    .relationships.filter((r) => r.kind !== 'account-contact')
    .flatMap((r) =>
      relationshipEvents(r, pack).flatMap((event) => {
        const chat = supportChatSummary(event, r, pack);
        return chat && COMPLAINT_CHAT_TOPICS.includes(chat.topic)
          ? [{ brandId: r.brandId, relationshipId: r.id, at: event.at, topic: chat.topic }]
          : [];
      }),
    )
    .sort((a, b) => a.at.localeCompare(b.at, DEFAULT_LOCALE));
  complaintCache.set(pack, built);
  return built;
}
