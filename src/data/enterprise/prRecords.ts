/**
 * PR-001, PR-002. The PR team's own media records: who keeps them, what a new contact,
 * interaction, coverage item or press release needs, and the market a PR lead works from.
 */

import type { AppRole, CoverageSentiment, MediaContact, MediaRelationship, SeedDB, Stakeholder } from '@/data/types';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { ENTERPRISE_PR_ROLE, prMarketOf } from './crisis';
import type { DraftErrors } from './programs';

/**
 * PR-001. The roles that keep the media records: the PR Lead, the market PR Managers and
 * the Corporate Communications Lead. The relationship select keeps its own edit right.
 */
export const PR_RECORD_ROLES: readonly AppRole[] = [ENTERPRISE_PR_ROLE, 'PR Manager', 'Corporate Comms Manager'];

export const canKeepPrRecords = (role: string): boolean => PR_RECORD_ROLES.includes(role as AppRole);

export const PR_COLLECTIONS = { interactions: 'pr.mediaInteractions' } as const;

/** One logged touchpoint with a journalist. */
export interface MediaInteraction {
  id: string;
  mediaContactId: string;
  /** YYYY-MM-DD */
  date: string;
  note: string;
  loggedByStakeholderId: string;
  /** The name at the time, so an overlay person reads the same on every page. */
  loggedByName: string;
  createdAt: string;
  updatedAt: string;
}

/** A contact's interactions, newest first. */
export function interactionsFor(contactId: string, rows: readonly MediaInteraction[]): MediaInteraction[] {
  return rows
    .filter((r) => r.mediaContactId === contactId)
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date, DEFAULT_LOCALE) || b.createdAt.localeCompare(a.createdAt, DEFAULT_LOCALE));
}

const isDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

export interface ContactDraft {
  name: string;
  outlet: string;
  beat: string;
  regionId: string;
  email: string;
  relationship: MediaRelationship;
}

export const emptyContactDraft = (regionId = ''): ContactDraft => ({
  name: '', outlet: '', beat: '', regionId, email: '', relationship: 'New',
});

export function validateContactDraft(draft: ContactDraft): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.name.trim()) errors.name = 'Enter the journalist\'s name.';
  if (!draft.outlet.trim()) errors.outlet = 'Enter the outlet.';
  if (!draft.regionId) errors.regionId = 'Choose the region.';
  if (draft.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim())) errors.email = 'Enter a valid email address.';
  return errors;
}

export interface InteractionDraft {
  mediaContactId: string;
  date: string;
  note: string;
}

export function validateInteractionDraft(draft: InteractionDraft, today: string): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.mediaContactId) errors.mediaContactId = 'Choose the contact.';
  if (!isDate(draft.date)) errors.date = 'Enter the date as YYYY-MM-DD.';
  else if (draft.date > today) errors.date = 'An interaction cannot be in the future.';
  if (!draft.note.trim()) errors.note = 'Say what was discussed.';
  return errors;
}

export interface CoverageDraft {
  headline: string;
  outlet: string;
  mediaContactId: string;
  campaignId: string;
  publishedOn: string;
  sentiment: CoverageSentiment | '';
  reach: string;
}

export const emptyCoverageDraft = (today: string): CoverageDraft => ({
  headline: '', outlet: '', mediaContactId: '', campaignId: '', publishedOn: today, sentiment: '', reach: '',
});

export function validateCoverageDraft(draft: CoverageDraft, today: string): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.headline.trim()) errors.headline = 'Enter the headline.';
  if (!draft.outlet.trim()) errors.outlet = 'Enter the outlet.';
  if (!isDate(draft.publishedOn)) errors.publishedOn = 'Enter the date as YYYY-MM-DD.';
  else if (draft.publishedOn > today) errors.publishedOn = 'Coverage cannot be published in the future.';
  if (!draft.sentiment) errors.sentiment = 'Choose the sentiment.';
  const reach = Number(draft.reach);
  if (draft.reach.trim() === '' || !Number.isInteger(reach) || reach < 0) errors.reach = 'Enter the reach as a whole number.';
  return errors;
}

export interface ReleaseDraft {
  title: string;
  brandId: string;
  campaignId: string;
}

export function validateReleaseDraft(draft: ReleaseDraft): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.title.trim()) errors.title = 'Enter the release title.';
  if (!draft.brandId) errors.brandId = 'Choose the brand.';
  return errors;
}

/**
 * PR-002 (**Assumption**, from the fix list): the PR lead works from its own market by
 * default. The market is read from the person's title ("PR Lead, Brazil"). Other roles
 * keep the top-bar scope only.
 */
export function defaultPrRegion(
  role: string,
  person: Pick<Stakeholder, 'id' | 'name' | 'regionId'> | undefined,
  regions: SeedDB['regions'],
): string | undefined {
  if (role !== ENTERPRISE_PR_ROLE || !person) return undefined;
  return prMarketOf(person, regions);
}

/** The new contact as stored. */
export function contactFromDraft(draft: ContactDraft, at: string): Omit<MediaContact, 'id'> {
  return {
    name: draft.name.trim(),
    outlet: draft.outlet.trim(),
    beat: draft.beat.trim(),
    regionId: draft.regionId,
    relationship: draft.relationship,
    email: draft.email.trim(),
    lastInteractionAt: at,
    createdAt: at,
    updatedAt: at,
  };
}
