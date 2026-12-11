/**
 * M6.2 Content Management and Headless DXP (FR-6.2.01 to FR-6.2.05).
 *
 * Entries live in the shared `dxp.entries` collection (`channelCreative.ts`), and
 * this module is the only writer. Their `fields` stay plain strings, because
 * M6.4 and M9.1 read them. Everything else the page needs is here: content types
 * (shared across brands), brand domains, a page record per entry for its SEO
 * metadata, the state log, a live version per entry and the delivery log.
 *
 * Writes are returned as data (`saveWrites`, `publishWrites`, `withdrawWrites`)
 * rather than made here, so a test can prove a rule without mounting anything.
 *
 * No API exists. A delivery is a local record with a simulated response, and the
 * demo clock never moves, so scheduled publishing runs from a labelled control.
 *
 * Seeded states exist so each acceptance check has something to show:
 *   - an approved email missing its required subject, which cannot publish
 *     (FR-6.2.02). `subject` joined the model after the seeded emails were written,
 *     so a published email keeps its live version and only needs it to publish again
 *   - an approved entry that is ready, whose page title is over the limit, so the
 *     warning shows and the publish goes through (FR-6.2.05)
 *   - a failed delivery in the log, with the version it left live (FR-6.2.04)
 *   - a page whose headings skip a level (FR-6.2.05)
 *   - an optional field no entry uses, which can be deleted (FR-6.2.01)
 */

import { getPackDB } from '@/data/seed';
import {
  SEARCH_SOURCE_LABEL as CPG_SEARCH_SOURCE, SEARCH_WINDOW_DAYS as CPG_SEARCH_WINDOW, searchPages as CPG_SEARCH_PAGES,
  searchQueries as CPG_SEARCH_QUERIES, type SearchPageRow, type SearchQueryRow,
} from '@/data/seed/packs/cpg/searchConsole';
import { DEMO_NOW_ISO, DEMO_NOW_MS, TODAY } from '@/data/selectors/campaignSelectors';
import type { Campaign, Content, Notification, SeedDB, Stakeholder } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { reasonProblem } from '@/lib/decisionConfirm';
import { fmtDate, fmtDateShort } from '@/lib/format';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { withOrgRights } from '@/lib/orgRoles';
import { narrowestHolder } from './orgApproval';
import type { AppRole } from '@/lib/rbac';
import { getBrandMarketSeed, type Claim, type GuardrailRule, type PersonaProfile } from './brandMarket';
import { getChannelCreativeSeed, type ContentEntry, type EntryState, type ManagedAsset } from './channelCreative';
import { scanProhibitedWording } from './guardrails';
import { libraryClaimProblems } from './socialClaims';
import { businessModelOf, getEnterpriseDB } from './index';
import type { GovernedTileView } from './scorecard';
import { stableFraction } from './strategy';
import type { BusinessModel, EnterpriseDB } from './types';

export const DXP_COLLECTIONS = {
  contentTypes: 'dxp.contentTypes',
  pages: 'dxp.pages',
  stateLog: 'dxp.stateLog',
  liveVersions: 'dxp.liveVersions',
  deliveries: 'dxp.deliveries',
  schedules: 'dxp.schedules',
} as const;

const DAY_MS = 86_400_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export type DxpErrors = Record<string, string | undefined>;

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

/** The spec's roles do not exist, so these stand in for them. */
export const CONTENT_EDITOR_ROLE: AppRole = 'Content Manager';
export const SEO_SPECIALIST_ROLE: AppRole = 'Content Manager';
/**
 * XC-020: content models belong to the content owners, so the content editor holds the
 * spec's web developer job here. The Platform Admin configures the platform and reads.
 */
export const WEB_DEVELOPER_ROLE: AppRole = CONTENT_EDITOR_ROLE;
export const CONTENT_STRATEGIST_ROLE: AppRole = 'Campaign Manager';
/** Accountable for the work, so the CMO can edit and approve. Models stay with the content editor. */
const OVERSIGHT_ROLE: AppRole = 'CMO';

/** M6.2 by job: the SEO Specialist's edit stops at metadata, the others' at entries. */
const SEO_ONLY_ROLE: AppRole = 'SEO Specialist';
const CONTENT_CREATOR_ROLE: AppRole = 'Content Creator';
const ENTRY_EDIT_ROLES: readonly AppRole[] =
  withOrgRights<AppRole>([CONTENT_EDITOR_ROLE, OVERSIGHT_ROLE], 'dxp', 'E').filter((role) => role !== SEO_ONLY_ROLE);
const ENTRY_CREATE_ROLES: readonly AppRole[] = withOrgRights<AppRole>([CONTENT_EDITOR_ROLE, OVERSIGHT_ROLE], 'dxp', 'C');
const METADATA_EDIT_ROLES: readonly AppRole[] = [SEO_SPECIALIST_ROLE, OVERSIGHT_ROLE, SEO_ONLY_ROLE];
/** Whoever may send a draft for review, on top of the editor and the CMO. */
const ENTRY_SUBMIT_ROLES: readonly AppRole[] = withOrgRights<AppRole>([], 'dxp', 'S');
/** The SEO Manager and the VP of Digital Marketing, on top of the content strategist. */
const ENTRY_APPROVER_ROLES: readonly AppRole[] = withOrgRights<AppRole>([], 'dxp', 'A');

export function canEditEntries(role: AppRole): boolean {
  return ENTRY_EDIT_ROLES.includes(role);
}

export function canCreateEntries(role: AppRole): boolean {
  return ENTRY_CREATE_ROLES.includes(role);
}

export function canEditMetadata(role: AppRole): boolean {
  return METADATA_EDIT_ROLES.includes(role);
}

/** M6.2: a Content Creator works in draft. Once it is in review the record is someone else's. */
export function canEditEntry(role: AppRole, state: EntryState): boolean {
  return canEditEntries(role) && (role !== CONTENT_CREATOR_ROLE || state === 'Draft');
}

export function canSubmitEntries(role: AppRole): boolean {
  return ENTRY_SUBMIT_ROLES.includes(role);
}

export function canApproveEntries(role: AppRole): boolean {
  return role === OVERSIGHT_ROLE || role === CONTENT_STRATEGIST_ROLE || ENTRY_APPROVER_ROLES.includes(role);
}

export function canEditModels(role: AppRole): boolean {
  return role === WEB_DEVELOPER_ROLE;
}

/** DXP-004. Who the note is for: the signed-in person's brands and the people of the org. */
export interface RoleNoteContext {
  /** The person's brands, in the company's brand order. */
  brandNames: readonly string[];
  /** Who holds a role, by job title ("Content Lead"), or undefined when no one does. */
  titleOf: (role: AppRole) => string | undefined;
}

const andList = (names: readonly string[]): string =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** DXP-004. Each structure role reads what it does here; "Read only" is for roles with no right on the module. */
function jobNote(role: AppRole, ctx: RoleNoteContext): string | null {
  const brands = andList(ctx.brandNames) || 'your brands';
  if (role === 'SEO Manager') return `You review and approve entries for ${brands}.`;
  if (role === SEO_ONLY_ROLE) {
    return 'You edit SEO metadata (page title, description, address, headings) and send entries for review to the SEO Manager.';
  }
  if (role === CONTENT_CREATOR_ROLE) return `You create and edit entries for ${brands} and send them for review. The SEO Manager approves.`;
  if (role === 'Digital Marketing Specialist') {
    const publisher = ctx.titleOf(CONTENT_EDITOR_ROLE) ?? CONTENT_EDITOR_ROLE;
    return `You edit and send ${brands} entries for review. The ${publisher} publishes.`;
  }
  if (role === 'VP of Digital Marketing') {
    return 'You see web content for all brands. Editing is done by the Content Creator and SEO Specialist.';
  }
  return null;
}

export function roleNote(role: AppRole, ctx?: RoleNoteContext): string {
  const job = ctx ? jobNote(role, ctx) : null;
  if (job) return job;
  const held = `Content editor, SEO specialist and web developer are held by ${CONTENT_EDITOR_ROLE}, content strategist by ${CONTENT_STRATEGIST_ROLE}.`;
  if (role === OVERSIGHT_ROLE) return `You can edit and approve entries. ${held}`;
  if (role === CONTENT_EDITOR_ROLE) return `You edit content models, entries and SEO metadata, and publish what is approved. ${held}`;
  if (role === CONTENT_STRATEGIST_ROLE) return `You approve and schedule entries, and their content is read only. ${held}`;
  return `Read only. ${held}`;
}

/* ------------------------------------------------------------------ */
/* FR-6.2.01 Content model                                             */
/* ------------------------------------------------------------------ */

/** DXP-006. A reference field with this target points at an asset in the library, not an entry. */
export const ASSET_REFERENCE = 'asset';

/** DXP-006. Assets a page may use as its hero: approved, in date, the brand's own or shared. */
export function heroAssetChoices<T extends Pick<ManagedAsset, 'id' | 'name' | 'brandId' | 'shared' | 'status' | 'expiryDate'>>(
  brandId: string,
  assets: readonly T[],
  today: string = TODAY,
): T[] {
  return assets.filter(
    (a) => a.status === 'Approved' && (a.brandId === brandId || a.shared) && (a.expiryDate === '' || a.expiryDate >= today),
  );
}

/**
 * DXP-006. Personas an entry of this brand may target. A persona that names the brands it
 * serves is offered only to them; one that names none stays open to every brand.
 */
export function brandPersonaIds(
  brandId: string,
  candidateIds: readonly string[],
  personas: readonly { id: string; servesBrandIds?: readonly string[] }[],
): string[] {
  return candidateIds.filter((id) => {
    const serves = personas.find((p) => p.id === id)?.servesBrandIds;
    return !serves || serves.includes(brandId);
  });
}

export const FIELD_KINDS = ['Short text', 'Long text', 'URL', 'Date', 'Reference'] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];

export interface ContentField {
  /** The key in `ContentEntry.fields`. It never changes once entries can use it. */
  key: string;
  label: string;
  kind: FieldKind;
  /** Validation rule: an empty value blocks publishing. */
  required: boolean;
  /** Validation rule: 0 means no limit. */
  maxLength: number;
  /** Reference fields: the content type the value must point at. */
  referenceTypeId: string;
  /** Takes a block per persona, stored beside the field under `personaKey`. */
  personalised: boolean;
  /** Kept for the entries that use it, gone from new ones, and never required. */
  deprecated: boolean;
  /** The entry title, which every list reads. It cannot be removed. */
  system: boolean;
}

/** Shared across brands: the type is common, the entries are brand specific. */
export interface ContentTypeDef {
  id: string;
  name: string;
  description: string;
  /** What the type reads as for a B2B or a B2C brand. */
  readsAs: Record<'B2B' | 'B2C', string>;
  fields: ContentField[];
  version: number;
  /** ISO date */
  updatedOn: string;
}

function field(key: string, label: string, kind: FieldKind, rules: Partial<ContentField> = {}): ContentField {
  return {
    key, label, kind,
    required: false, maxLength: 0, referenceTypeId: '', personalised: false, deprecated: false, system: false,
    ...rules,
  };
}

/** Every type starts from these three, which every seeded entry carries. */
export function baseFields(): ContentField[] {
  return [
    field('title', 'Title', 'Short text', { required: true, system: true }),
    field('summary', 'Summary', 'Long text', { required: true, maxLength: 300 }),
    field('body', 'Body', 'Long text', { required: true, personalised: true }),
  ];
}

function buildContentTypes(): ContentTypeDef[] {
  const type = (
    id: string,
    name: string,
    description: string,
    readsAs: ContentTypeDef['readsAs'],
    extra: ContentField[],
  ): ContentTypeDef => ({
    id, name, description, readsAs,
    fields: [...baseFields(), ...extra],
    version: 1 + Math.floor(stableFraction(id) * 3),
    updatedOn: isoFromToday(-(20 + Math.floor(stableFraction(`${id}:updated`) * 60))),
  });
  return [
    type('CTY-page', 'Page', 'A web page delivered to web and app.', { B2B: 'Documentation page', B2C: 'Product page' }, [
      field('ctaUrl', 'Call to action link', 'URL'),
      field('relatedPage', 'Related page', 'Reference', { referenceTypeId: 'CTY-page' }),
      /* DXP-006: the hero image is picked from the brand's approved, in-date assets. */
      field('heroImage', 'Hero image', 'Reference', { referenceTypeId: ASSET_REFERENCE }),
      field('heroAlt', 'Hero image text', 'Short text', { maxLength: 125 }),
    ]),
    type('CTY-post', 'Post', 'A short item for feeds and resource lists.', { B2B: 'Case study', B2C: 'Promotion' }, [
      field('ctaUrl', 'Call to action link', 'URL'),
      field('relatedPage', 'Related page', 'Reference', { referenceTypeId: 'CTY-page' }),
    ]),
    type('CTY-email', 'Email', 'An email, with a hosted web version.', { B2B: 'Resource email', B2C: 'Promotion email' }, [
      field('subject', 'Subject line', 'Short text', { required: true, maxLength: 78 }),
      field('preheader', 'Preheader', 'Short text', { maxLength: 120 }),
      field('landingPage', 'Landing page', 'Reference', { referenceTypeId: 'CTY-page' }),
    ]),
    type('CTY-PR', 'Press release', 'A release for the newsroom.', { B2B: 'Press release', B2C: 'Press release' }, [
      field('dateline', 'Dateline', 'Short text', { maxLength: 80 }),
      field('embargoUntil', 'Embargo until', 'Date'),
    ]),
    type('CTY-script', 'Script', 'A script, published as a transcript page.', { B2B: 'Webinar script', B2C: 'Video script' }, [
      field('speaker', 'Speaker', 'Short text', { maxLength: 80 }),
    ]),
  ];
}

/** SC scenario coverage: the same shared type reads differently for each model. */
export function readingOf(type: Pick<ContentTypeDef, 'name' | 'readsAs'>, model: BusinessModel): string {
  return model === 'mixed' ? type.name : type.readsAs[model];
}

/** DXP-005. The thumbnail an entry list draws for each type, so a post never shows a web page. */
export const ENTRY_THUMB: Record<string, 'web' | 'social' | 'email' | 'document' | 'video'> = {
  'CTY-page': 'web', 'CTY-post': 'social', 'CTY-email': 'email', 'CTY-PR': 'document', 'CTY-script': 'video',
};

/**
 * DXP-005. A company with no B2B brand (Meridian: four B2C brands and one mixed) reads each
 * shared type by its consumer name and has no B2B column. `companyModels` is every brand's model.
 */
export const consumerOnly = (companyModels: readonly BusinessModel[]): boolean =>
  companyModels.includes('B2C') && !companyModels.includes('B2B');

export function modelReading(model: BusinessModel | null, companyModels: readonly BusinessModel[] = []): string {
  if (model === null && consumerOnly(companyModels)) {
    return 'Content types are shared; each brand reads as product pages, recipes and promotions.';
  }
  if (model === 'B2B') return 'This brand is B2B, so its content reads as documentation and case studies.';
  if (model === 'B2C') return 'This brand is B2C, so its content reads as product pages and promotions.';
  if (model === 'mixed') return 'This brand sells to both, so its content keeps the shared type names.';
  return 'Content types are shared. B2B brands read as documentation and case studies, B2C brands as product pages and promotions.';
}

/** A persona block sits beside its field as a plain string, so `fields` stays flat. */
export function personaKey(fieldKey: string, personaId: string): string {
  return `${fieldKey}@${personaId}`;
}

export function resolveBlock(fields: Record<string, string>, fieldKey: string, personaId?: string): string {
  const block = personaId ? fields[personaKey(fieldKey, personaId)] : undefined;
  return block?.trim() ? block : fields[fieldKey] ?? '';
}

/** A field counts as used if an entry holds a value in it or in one of its persona blocks. */
export function fieldInUse(fields: Record<string, string>, fieldKey: string): boolean {
  return Object.entries(fields).some(
    ([key, value]) => (key === fieldKey || key.startsWith(`${fieldKey}@`)) && value.trim() !== '',
  );
}

/** Across every brand, because the type is shared. Scope never hides a use. */
export function fieldUsage<T extends Pick<ContentEntry, 'typeId' | 'fields'>>(
  entries: readonly T[],
  typeId: string,
  fieldKey: string,
): T[] {
  return entries.filter((entry) => entry.typeId === typeId && fieldInUse(entry.fields, fieldKey));
}

export interface FieldDeleteDecision {
  allowed: boolean;
  reason: string;
  usedBy: ContentEntry[];
  /** Deprecation is the way out for a field in use. */
  offerDeprecation: boolean;
}

/** FR-6.2.01. A field in use cannot be deleted, and deprecation is offered instead. */
export function fieldDeleteDecision(
  type: ContentTypeDef,
  fieldKey: string,
  entries: readonly ContentEntry[],
): FieldDeleteDecision {
  const target = type.fields.find((f) => f.key === fieldKey);
  const usedBy = fieldUsage(entries, type.id, fieldKey);
  if (!target) return { allowed: false, reason: 'This field is not on the type.', usedBy, offerDeprecation: false };
  if (target.system) {
    return { allowed: false, reason: 'The title is what every list reads, so it stays.', usedBy, offerDeprecation: false };
  }
  if (usedBy.length > 0) {
    return {
      allowed: false,
      reason: `${target.label} cannot be deleted while entries use it.`,
      usedBy,
      offerDeprecation: !target.deprecated,
    };
  }
  return { allowed: true, reason: '', usedBy, offerDeprecation: false };
}

function revised(type: ContentTypeDef, fields: ContentField[]): Pick<ContentTypeDef, 'fields' | 'version' | 'updatedOn'> {
  return { fields, version: type.version + 1, updatedOn: TODAY };
}

/** Null when the decision refuses, so a caller cannot delete a field in use. */
export function deleteFieldPatch(
  type: ContentTypeDef,
  fieldKey: string,
  entries: readonly ContentEntry[],
): Pick<ContentTypeDef, 'fields' | 'version' | 'updatedOn'> | null {
  if (!fieldDeleteDecision(type, fieldKey, entries).allowed) return null;
  return revised(type, type.fields.filter((f) => f.key !== fieldKey));
}

/** A deprecated field stops being required, so it can never block a publish. */
export function deprecateFieldPatch(type: ContentTypeDef, fieldKey: string, deprecated = true) {
  return revised(
    type,
    type.fields.map((f) =>
      f.key === fieldKey && !f.system ? { ...f, deprecated, required: deprecated ? false : f.required } : f,
    ),
  );
}

export function upsertFieldPatch(type: ContentTypeDef, next: ContentField) {
  const exists = type.fields.some((f) => f.key === next.key);
  return revised(type, exists ? type.fields.map((f) => (f.key === next.key ? next : f)) : [...type.fields, next]);
}

export interface FieldDraft {
  key: string;
  label: string;
  kind: FieldKind;
  required: boolean;
  maxLength: string;
  referenceTypeId: string;
  personalised: boolean;
}

export const emptyFieldDraft = (): FieldDraft => ({
  key: '', label: '', kind: 'Short text', required: false, maxLength: '', referenceTypeId: '', personalised: false,
});

export function draftFromField(source: ContentField): FieldDraft {
  return {
    key: source.key,
    label: source.label,
    kind: source.kind,
    required: source.required,
    maxLength: source.maxLength > 0 ? String(source.maxLength) : '',
    referenceTypeId: source.referenceTypeId,
    personalised: source.personalised,
  };
}

/** Only text can be long or take a persona block. */
const hasLength = (kind: FieldKind): boolean => kind === 'Short text' || kind === 'Long text';

export function fieldFromDraft(draft: FieldDraft, existing?: ContentField): ContentField {
  return {
    ...(existing ?? field(draft.key.trim(), '', draft.kind)),
    label: draft.label.trim(),
    kind: draft.kind,
    required: draft.required,
    maxLength: hasLength(draft.kind) ? Number(draft.maxLength) || 0 : 0,
    referenceTypeId: draft.kind === 'Reference' ? draft.referenceTypeId : '',
    personalised: draft.kind === 'Long text' && draft.personalised,
  };
}

/** `editing` is the field's own key, which stays fixed. */
export function validateFieldDraft(draft: FieldDraft, type: ContentTypeDef, editing?: string): DxpErrors {
  const errors: DxpErrors = {};
  const key = draft.key.trim();
  if (!draft.label.trim()) errors.label = 'A field needs a label.';
  if (editing === undefined) {
    if (!/^[a-z][a-zA-Z0-9]*$/.test(key)) errors.key = 'Use letters and numbers, starting with a lower case letter.';
    else if (type.fields.some((f) => f.key === key)) errors.key = `${key} is already on this type.`;
  }
  const limit = draft.maxLength.trim();
  if (hasLength(draft.kind) && limit !== '' && !/^[1-9]\d*$/.test(limit)) {
    errors.maxLength = 'Enter a whole number above zero, or leave it empty for no limit.';
  }
  if (draft.kind === 'Reference' && !draft.referenceTypeId) errors.referenceTypeId = 'Choose the type this field points at.';
  return errors;
}

export interface TypeDraft {
  name: string;
  description: string;
  readsAsB2B: string;
  readsAsB2C: string;
}

export const emptyTypeDraft = (): TypeDraft => ({ name: '', description: '', readsAsB2B: '', readsAsB2C: '' });

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

export function validateTypeDraft(draft: TypeDraft, types: readonly Pick<ContentTypeDef, 'id' | 'name'>[]): DxpErrors {
  const errors: DxpErrors = {};
  const name = draft.name.trim();
  if (!name) errors.name = 'A content type needs a name.';
  else if (types.some((t) => t.name.toLowerCase() === name.toLowerCase() || t.id === `CTY-${slugify(name)}`)) {
    errors.name = `${name} already exists.`;
  }
  return errors;
}

export function typeFromDraft(draft: TypeDraft): ContentTypeDef {
  const name = draft.name.trim();
  return {
    id: `CTY-${slugify(name)}`,
    name,
    description: draft.description.trim(),
    readsAs: { B2B: draft.readsAsB2B.trim() || name, B2C: draft.readsAsB2C.trim() || name },
    fields: baseFields(),
    version: 1,
    updatedOn: TODAY,
  };
}

/* ------------------------------------------------------------------ */
/* FR-6.2.03 Workflow                                                  */
/* ------------------------------------------------------------------ */

/** The one place the legal moves are defined. */
export const ENTRY_MOVES: Readonly<Record<EntryState, readonly EntryState[]>> = {
  Draft: ['In review', 'Archived'],
  'In review': ['Draft', 'Approved'],
  Approved: ['Draft', 'Scheduled', 'Published', 'Archived'],
  Scheduled: ['Draft', 'Approved', 'Published'],
  Published: ['Draft', 'Archived'],
  Archived: ['Draft'],
};

export function canMove(from: EntryState, to: EntryState): boolean {
  return ENTRY_MOVES[from].includes(to);
}

const STATE_PHRASE: Record<EntryState, string> = {
  Draft: 'An entry in draft',
  'In review': 'An entry in review',
  Approved: 'An approved entry',
  Scheduled: 'A scheduled entry',
  Published: 'A published entry',
  Archived: 'An archived entry',
};

/** Why the workflow refuses a move, or null when it is legal. */
export function moveRefusal(from: EntryState, to: EntryState): string | null {
  if (canMove(from, to)) return null;
  if (from === 'Draft' && to === 'Scheduled') {
    return 'An entry in draft cannot be scheduled. Send it for review and get it approved first.';
  }
  if (from === to) return `${STATE_PHRASE[from]} is already there.`;
  return `${STATE_PHRASE[from]} cannot move to the ${to.toLowerCase()} state.`;
}

/** The strategist approves the plan and owns timing, the editor owns the rest. */
export function canMakeMove(role: AppRole, from: EntryState, to: EntryState): boolean {
  if (role === OVERSIGHT_ROLE) return true;
  /* The structure's roles send for review or approve. None of them publishes an entry.
     DXP-003: the editing roles may start a new revision of a live entry; it goes through review. */
  if (ENTRY_SUBMIT_ROLES.includes(role)) return (from === 'Draft' && to === 'In review') || (from === 'Published' && to === 'Draft');
  if (ENTRY_APPROVER_ROLES.includes(role)) return from === 'In review' && (to === 'Approved' || to === 'Draft');
  const strategist =
    to === 'Approved' || to === 'Scheduled' || (from === 'In review' && to === 'Draft') || (from === 'Scheduled' && to !== 'Draft');
  if (role === CONTENT_STRATEGIST_ROLE) return strategist;
  return role === CONTENT_EDITOR_ROLE && !(to === 'Approved' || to === 'Scheduled');
}

/** DXP-003. Schedule and Archive are shown only to a role that may make them. */
export const canScheduleEntries = (role: AppRole): boolean => canMakeMove(role, 'Approved', 'Scheduled');
export const canArchiveEntries = (role: AppRole): boolean =>
  (Object.keys(ENTRY_MOVES) as EntryState[]).some((from) => canMove(from, 'Archived') && canMakeMove(role, from, 'Archived'));

/** DXP-003. What a save on a published entry says: the live version stays until the next publish. */
export const PUBLISHED_SAVE_NOTE = 'Saved to the working copy. It goes live with the next published revision.';

/**
 * DXP-002. Send for review and Approve wait on the Publish check's required fields, so an
 * empty page never reaches approval. A guardrail hit or a length rule still blocks only the
 * publish, where it is named. Null when every required field is filled.
 */
export function reviewHold(check: Pick<PublishCheck, 'missing'>): string | null {
  if (check.missing.length === 0) return null;
  const labels = [...new Set(check.missing.map((n) => n.label))];
  return `Fill ${andList(labels)} before sending for review`;
}

/** DXP-002. The two moves the hold applies to. */
export const heldByCheck = (from: EntryState, to: EntryState): boolean =>
  (from === 'Draft' && to === 'In review') || (from === 'In review' && to === 'Approved');

export function moveLabel(from: EntryState, to: EntryState): string {
  if (to === 'In review') return 'Send for review';
  if (to === 'Approved') return from === 'Scheduled' ? 'Unschedule' : 'Approve';
  if (to === 'Scheduled') return 'Schedule';
  if (to === 'Published') return from === 'Scheduled' ? 'Publish now' : 'Publish';
  if (to === 'Archived') return 'Archive';
  if (from === 'Published') return 'Start a new revision';
  if (from === 'Archived') return 'Restore to draft';
  return 'Back to draft';
}

/**
 * DXP-001, XC-004. "Back to draft" ends a review or an approval, so it says what needs to
 * change; the note is written to the state log and sent to the author.
 */
export const needsChangeNote = (from: EntryState, to: EntryState): boolean =>
  canMove(from, to) && moveLabel(from, to) === 'Back to draft';

/** Why a move cannot be made with this note, or null. */
export function moveNoteProblem(from: EntryState, to: EntryState, note: string): string | null {
  return needsChangeNote(from, to) ? reasonProblem(note, true) : null;
}

/**
 * DXP-002 (WF-008 step 3). An entry goes to review, and is approved, only once its required
 * fields are filled and valid, so an empty entry never reaches a reviewer or the site.
 * Guardrail blocks stay with publishing, where the publish check stops them.
 */
export function reviewGateRefusal(
  from: EntryState,
  to: EntryState,
  check: Pick<PublishCheck, 'missing' | 'invalid'>,
): string | null {
  const sending = from === 'Draft' && to === 'In review';
  const approving = from === 'In review' && to === 'Approved';
  if (!sending && !approving) return null;
  const doing = sending ? 'sending for review' : 'approving';
  const labels = [...new Set(check.missing.map((f) => f.label))];
  if (labels.length > 0) {
    const list = labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
    return `Fill ${list} before ${doing}.`;
  }
  return check.invalid.length > 0 ? `Fix the publish check before ${doing}.` : null;
}

export interface StateChange {
  id: string;
  entryId: string;
  brandId: string;
  /** `New` when the entry was created. */
  from: EntryState | 'New';
  to: EntryState;
  actorId: string;
  /** ISO 8601 timestamp */
  at: string;
  note: string;
}

export function stateChange(
  entry: Pick<ContentEntry, 'id' | 'brandId' | 'state'>,
  to: EntryState,
  actorId: string,
  note: string,
  at: string = DEMO_NOW_ISO,
): Omit<StateChange, 'id'> {
  return { entryId: entry.id, brandId: entry.brandId, from: entry.state, to, actorId, at, note };
}

export function createdLog(entry: Pick<ContentEntry, 'id' | 'brandId' | 'state'>, actorId: string): Omit<StateChange, 'id'> {
  return { ...stateChange(entry, entry.state, actorId, 'Entry created'), from: 'New' };
}

/** Newest first. Rows stamped the same instant keep the order they were written in. */
export function logForEntry(log: readonly StateChange[], entryId?: string): StateChange[] {
  return log
    .filter((row) => entryId === undefined || row.entryId === entryId)
    .map((row, index) => ({ row, index }))
    .sort((a, b) => Date.parse(b.row.at) - Date.parse(a.row.at) || a.index - b.index)
    .map(({ row }) => row);
}

/** DXP-001. The author: whoever last sent the entry for review, else whoever created it. */
export function entryAuthorId(log: readonly StateChange[], entryId: string): string | undefined {
  const rows = logForEntry(log, entryId);
  return (rows.find((r) => r.to === 'In review' && r.from !== 'New') ?? rows.find((r) => r.from === 'New'))?.actorId;
}

/** NTF-DXR-…: an entry sent back to draft, for its author. Opens the entry. */
export const DXP_RETURN_PREFIX = 'NTF-DXR-';

/** DXP-001, XC-001. The author hears it came back, with what needs to change. */
export function backToDraftNotice(input: {
  entry: Pick<ContentEntry, 'id' | 'title'>;
  log: readonly StateChange[];
  actorId: string;
  actorName: string;
  note: string;
  inStudio: boolean;
  existingIds: readonly string[];
  at?: string;
}): Notification | null {
  const { entry, log, actorId, actorName, note, inStudio, existingIds, at = DEMO_NOW_ISO } = input;
  const to = entryAuthorId(log, entry.id);
  if (!to || to === actorId) return null;
  const base = `${DXP_RETURN_PREFIX}${entry.id}-${to}`;
  let n = 1;
  while (existingIds.includes(`${base}-${n}`)) n += 1;
  return {
    id: `${base}-${n}`,
    recipientStakeholderId: to,
    notifKind: 'assignment',
    subjectEntity: inStudio ? 'Content' : 'Channel',
    subjectId: entry.id,
    message: `${actorName} sent ${entry.title} back to draft: ${note.trim()}`,
    read: false,
    at,
    createdAt: at,
    updatedAt: at,
  };
}

/** NTF-DXQ-…: an entry sent for review, for the reviewer it is routed to. Opens Approvals. */
export const DXP_REVIEW_PREFIX = 'NTF-DXQ-';

/**
 * DXP-001. Who reviews an entry of this brand: the approver of the module who holds the
 * brand with the fewest brands (the SEO Manager for Sparkle Dish and Silk Hair), never the
 * person who sent it. The CMO is the last resort.
 */
export function entryReviewerFor<T extends Pick<Stakeholder, 'id' | 'role' | 'brandIds'>>(
  brandId: string,
  submitterId: string | undefined,
  people: readonly T[],
): T | undefined {
  const holders = people.filter(
    (p) => p.id !== submitterId && p.brandIds.includes(brandId) && canApproveEntries(p.role as AppRole),
  );
  return narrowestHolder(holders.filter((p) => p.role !== OVERSIGHT_ROLE)) ?? narrowestHolder(holders);
}

/** DXP-001. When it was sent for review, and by whom: the newest move into review. */
export function reviewSubmission(log: readonly StateChange[], entryId: string): StateChange | undefined {
  return logForEntry(log, entryId).find((row) => row.to === 'In review');
}

export interface EntryReviewItem {
  entry: ContentEntry;
  submittedBy: string;
  submittedAt: string;
  reviewerId: string;
}

/** DXP-001. Entries in review routed to this person, for their Approvals queue. */
export function entryReviewQueue<T extends Pick<Stakeholder, 'id' | 'role' | 'brandIds'>>(
  entries: readonly ContentEntry[],
  log: readonly StateChange[],
  people: readonly T[],
  actorId: string,
): EntryReviewItem[] {
  return entries.flatMap((entry): EntryReviewItem[] => {
    if (entry.state !== 'In review') return [];
    const sent = reviewSubmission(log, entry.id);
    const reviewer = entryReviewerFor(entry.brandId, sent?.actorId, people);
    if (!reviewer || reviewer.id !== actorId) return [];
    return [{ entry, submittedBy: sent?.actorId ?? '', submittedAt: sent?.at ?? DEMO_NOW_ISO, reviewerId: reviewer.id }];
  });
}

/** DXP-001, XC-001. The reviewer hears an entry is waiting on them. */
export function sentForReviewNotice(input: {
  entry: Pick<ContentEntry, 'id' | 'title' | 'brandId'>;
  submitterId: string;
  submitterName: string;
  people: readonly Pick<Stakeholder, 'id' | 'role' | 'brandIds'>[];
  inStudio: boolean;
  existingIds: readonly string[];
  at?: string;
}): Notification | null {
  const { entry, submitterId, submitterName, people, inStudio, existingIds, at = DEMO_NOW_ISO } = input;
  const reviewer = entryReviewerFor(entry.brandId, submitterId, people);
  if (!reviewer) return null;
  const base = `${DXP_REVIEW_PREFIX}${entry.id}-${reviewer.id}`;
  let n = 1;
  while (existingIds.includes(`${base}-${n}`)) n += 1;
  return {
    id: `${base}-${n}`,
    recipientStakeholderId: reviewer.id,
    notifKind: 'assignment',
    subjectEntity: inStudio ? 'Content' : 'Channel',
    subjectId: entry.id,
    message: `${submitterName} sent ${entry.title} for review. It is waiting on your approval.`,
    read: false,
    at,
    createdAt: at,
    updatedAt: at,
  };
}

export interface ScheduleRecord {
  /** The entry id. */
  id: string;
  brandId: string;
  /** ISO date */
  publishOn: string;
  actorId: string;
}

export function validateSchedule(date: string, today: string = TODAY): string | null {
  if (!ISO_DATE.test(date)) return 'Choose a date to publish on.';
  return date < today ? 'The publish date cannot be in the past.' : null;
}

/* ------------------------------------------------------------------ */
/* Pages and FR-6.2.05 SEO and performance                             */
/* ------------------------------------------------------------------ */

/** Brand specific. A delivery goes to the brand's own hosts. */
export interface BrandDomain {
  id: string;
  brandId: string;
  channel: DeliveryChannel;
  host: string;
}

/** One per entry, holding what the SEO specialist edits. `id` is the entry id. */
export interface PageRecord {
  id: string;
  brandId: string;
  slug: string;
  /** Empty uses the entry title. */
  seoTitle: string;
  /** Empty uses the entry summary. */
  seoDescription: string;
  /** The page template's headings, one per line, written `#`, `##` or `###`. */
  outline: string;
}

export const TITLE_LIMIT = 60;
export const DESCRIPTION_LIMIT = 160;

export function pageFor(entry: Pick<ContentEntry, 'id' | 'brandId' | 'title'>, pages: readonly PageRecord[]): PageRecord {
  return pages.find((p) => p.id === entry.id) ?? pageFromEntry(entry);
}

export function pageFromEntry(entry: Pick<ContentEntry, 'id' | 'brandId' | 'title'>): PageRecord {
  return {
    id: entry.id,
    brandId: entry.brandId,
    slug: slugify(entry.title),
    seoTitle: '',
    seoDescription: '',
    outline: `# ${entry.title}`,
  };
}

export const pageTitle = (fields: Record<string, string>, page: Pick<PageRecord, 'seoTitle'>): string =>
  page.seoTitle.trim() || (fields.title ?? '');

export const pageDescription = (fields: Record<string, string>, page: Pick<PageRecord, 'seoDescription'>): string =>
  page.seoDescription.trim() || (fields.summary ?? '');

export interface Heading {
  level: number;
  text: string;
}

export function parseHeadings(text: string): Heading[] {
  return text.split('\n').flatMap((line) => {
    const match = /^\s*(#{1,6})\s+(.+?)\s*$/.exec(line);
    return match ? [{ level: match[1].length, text: match[2] }] : [];
  });
}

export function headingProblems(headings: readonly Heading[]): string[] {
  const problems: string[] = [];
  const top = headings.filter((h) => h.level === 1).length;
  if (top === 0) problems.push('No H1 heading.');
  if (top > 1) problems.push(`${top} H1 headings, a page needs one.`);
  headings.forEach((heading, index) => {
    const before = headings[index - 1];
    if (before && heading.level > before.level + 1) {
      problems.push(`"${heading.text}" jumps from H${before.level} to H${heading.level}.`);
    }
  });
  return problems;
}

export interface SeoCheck {
  title: string;
  titleLength: number;
  titleOver: boolean;
  description: string;
  descriptionLength: number;
  descriptionOver: boolean;
  headings: Heading[];
  headingProblems: string[];
  /** Advice only: none of these stops a publish. */
  warnings: string[];
}

/** FR-6.2.05. The template's headings, then any written in the body. */
export function seoCheck(fields: Record<string, string>, page: PageRecord): SeoCheck {
  const title = pageTitle(fields, page);
  const description = pageDescription(fields, page);
  const headings = parseHeadings(`${page.outline}\n${fields.body ?? ''}`);
  const problems = headingProblems(headings);
  const titleOver = title.length > TITLE_LIMIT;
  const descriptionOver = description.length > DESCRIPTION_LIMIT;
  return {
    title,
    titleLength: title.length,
    titleOver,
    description,
    descriptionLength: description.length,
    descriptionOver,
    headings,
    headingProblems: problems,
    warnings: [
      ...(titleOver ? [`Page title is ${title.length} characters, above the ${TITLE_LIMIT} limit.`] : []),
      ...(descriptionOver ? [`Description is ${description.length} characters, above the ${DESCRIPTION_LIMIT} limit.`] : []),
      ...problems,
    ],
  };
}

export const CWV_WINDOW_DAYS = 28;

/** The published Core Web Vitals bands: at or under `good`, then under `poor`. */
export const CWV_BANDS = {
  lcpMs: { good: 2500, poor: 4000 },
  inpMs: { good: 200, poor: 500 },
  cls: { good: 0.1, poor: 0.25 },
} as const;

export type CwvRating = 'Good' | 'Needs improvement' | 'Poor';
const CWV_ORDER: readonly CwvRating[] = ['Good', 'Needs improvement', 'Poor'];

export function cwvRating(metric: keyof typeof CWV_BANDS, value: number): CwvRating {
  const band = CWV_BANDS[metric];
  if (value <= band.good) return 'Good';
  return value < band.poor ? 'Needs improvement' : 'Poor';
}

export interface CwvDay {
  /** ISO date */
  day: string;
  lcpMs: number;
  inpMs: number;
  cls: number;
}

export interface CoreWebVitals {
  lcpMs: number;
  inpMs: number;
  cls: number;
  ratings: Record<keyof typeof CWV_BANDS, CwvRating>;
  overall: CwvRating;
  series: CwvDay[];
  source: string;
}

function percentile75(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * 0.75)];
}

/** Seeded from the entry id, so a page always shows the same 28 days. */
export function coreWebVitals(entryId: string, live: boolean): CoreWebVitals {
  /* A page tends to be quick or slow across the board, so one quality drives all three. */
  const quality = stableFraction(`${entryId}:quality`) ** 1.5;
  const level = (metric: string): number => quality * 0.8 + stableFraction(`${entryId}:${metric}`) * 0.2;
  const base = {
    lcpMs: 1200 + level('lcp') * 3070,
    inpMs: 60 + level('inp') * 490,
    cls: 0.01 + level('cls') * 0.27,
  };
  const wobble = (metric: string, index: number): number =>
    0.9 + stableFraction(`${entryId}:${metric}:${index}`) * 0.2;
  const series = Array.from({ length: CWV_WINDOW_DAYS }, (_, index): CwvDay => ({
    day: isoFromToday(index - (CWV_WINDOW_DAYS - 1)),
    lcpMs: Math.round(base.lcpMs * wobble('lcp', index)),
    inpMs: Math.round(base.inpMs * wobble('inp', index)),
    cls: Math.round(base.cls * wobble('cls', index) * 1000) / 1000,
  }));
  const lcpMs = percentile75(series.map((d) => d.lcpMs));
  const inpMs = percentile75(series.map((d) => d.inpMs));
  const cls = percentile75(series.map((d) => d.cls));
  const ratings = { lcpMs: cwvRating('lcpMs', lcpMs), inpMs: cwvRating('inpMs', inpMs), cls: cwvRating('cls', cls) };
  return {
    lcpMs, inpMs, cls, ratings, series,
    overall: CWV_ORDER[Math.max(...Object.values(ratings).map((r) => CWV_ORDER.indexOf(r)))],
    source: live ? 'Seeded field data, live page' : 'Seeded lab data, preview build',
  };
}

/* ------------------------------------------------------------------ */
/* FR-6.2.02 Publish check                                             */
/* ------------------------------------------------------------------ */

export interface FieldNote {
  /** The form field to highlight. */
  key: string;
  label: string;
  message: string;
}

export interface GuardrailBlock extends FieldNote {
  ruleId: string;
  wording: string;
}

export interface PublishCheck {
  missing: FieldNote[];
  invalid: FieldNote[];
  guardrail: GuardrailBlock[];
  /** Advice that does not stop a publish. */
  warnings: string[];
  blocked: boolean;
  /** One message per field, for the highlight and the note beside it. */
  fieldErrors: Record<string, string>;
  /** The list at the top of the form. */
  summary: string[];
}

const liveFields = (type: Pick<ContentTypeDef, 'fields'>): ContentField[] => type.fields.filter((f) => !f.deprecated);

export function missingRequired(fields: Record<string, string>, type: Pick<ContentTypeDef, 'fields'>): FieldNote[] {
  return liveFields(type)
    .filter((f) => f.required && (fields[f.key] ?? '').trim() === '')
    .map((f) => ({ key: f.key, label: f.label, message: `${f.label} is required.` }));
}

function referenceProblem(
  target: ContentField,
  value: string,
  entries: readonly Pick<ContentEntry, 'id' | 'typeId' | 'state'>[],
): string | null {
  /* DXP-006: an asset reference is checked by the picker, which offers only usable assets. */
  if (target.referenceTypeId === ASSET_REFERENCE) return null;
  const found = entries.find((entry) => entry.id === value);
  if (!found) return `${target.label} points at an entry that does not exist.`;
  if (target.referenceTypeId && found.typeId !== target.referenceTypeId) {
    return `${target.label} points at the wrong type of entry.`;
  }
  return found.state === 'Archived' ? `${target.label} points at an archived entry.` : null;
}

/** The type's validation rules. A value that is empty here is `missingRequired`'s to report. */
export function fieldProblems(
  fields: Record<string, string>,
  type: Pick<ContentTypeDef, 'fields'>,
  entries: readonly Pick<ContentEntry, 'id' | 'typeId' | 'state'>[],
): FieldNote[] {
  return liveFields(type).flatMap((target): FieldNote[] => {
    const value = (fields[target.key] ?? '').trim();
    if (value === '') return [];
    const note = (message: string): FieldNote[] => [{ key: target.key, label: target.label, message }];
    if (target.maxLength > 0 && value.length > target.maxLength) {
      return note(`${target.label} is ${value.length} characters, the limit is ${target.maxLength}.`);
    }
    if (target.kind === 'URL' && !/^https?:\/\/\S+$/i.test(value)) return note(`${target.label} must start with http:// or https://.`);
    if (target.kind === 'Date' && !ISO_DATE.test(value)) return note(`${target.label} must be a date.`);
    if (target.kind === 'Reference') {
      const problem = referenceProblem(target, value, entries);
      if (problem) return note(problem);
    }
    return [];
  });
}

/** Keys for the SEO metadata inputs, so a hit there highlights the right input. */
export const SEO_KEYS = { title: 'seo.title', description: 'seo.description', slug: 'seo.slug', outline: 'seo.outline' } as const;

interface PublishedText {
  key: string;
  label: string;
  text: string;
}

/** Everything that goes out on the page, because a banned phrase can hide in any of it. */
function publishedText(
  fields: Record<string, string>,
  type: Pick<ContentTypeDef, 'fields'>,
  page: PageRecord,
): PublishedText[] {
  const labelOf = (key: string): string => type.fields.find((f) => f.key === key)?.label ?? key;
  return [
    ...Object.entries(fields).map(([stored, text]) => {
      const key = stored.split('@')[0];
      return { key, label: labelOf(key), text };
    }),
    { key: SEO_KEYS.title, label: 'Page title', text: page.seoTitle },
    { key: SEO_KEYS.description, label: 'Description', text: page.seoDescription },
    { key: SEO_KEYS.slug, label: 'Page address', text: page.slug },
    { key: SEO_KEYS.outline, label: 'Page headings', text: page.outline },
  ];
}

/**
 * The guardrail check. Corporate rules bind every brand and a brand's rules bind
 * its own entries. Wording alone decides: an entry carries no claims, so the
 * "unless a claim proves it" exception an asset can use has nothing to read here.
 */
export function guardrailBlocks(
  brandId: string,
  fields: Record<string, string>,
  type: Pick<ContentTypeDef, 'fields'>,
  page: PageRecord,
  rules: readonly GuardrailRule[],
): GuardrailBlock[] {
  const binding = prohibitedRulesFor(brandId, rules);
  const seen = new Set<string>();
  return publishedText(fields, type, page).flatMap((source): GuardrailBlock[] =>
    scanProhibitedWording(source.text, binding).flatMap((hit) => {
      const id = `${hit.ruleId}|${source.key}`;
      if (seen.has(id)) return [];
      seen.add(id);
      return [{
        key: source.key,
        label: source.label,
        ruleId: hit.ruleId,
        wording: hit.phrase,
        message: `Rule ${hit.ruleId} prohibits "${hit.phrase}", found in ${source.label}.`,
      }];
    }),
  );
}

export function prohibitedRulesFor(brandId: string, rules: readonly GuardrailRule[]): GuardrailRule[] {
  return rules.filter((r) => r.type === 'Prohibited claim' && (r.brandId === '' || r.brandId === brandId));
}

/**
 * R51. Copy that repeats a library claim it may not make: one still pending ("Dermatologist
 * tested" while CL-2026-012 waits on its study), under review, withdrawn, expired or another
 * brand's. Wording alone decides, so a page cannot carry a claim before Legal has approved it.
 */
export function claimBlocks(
  brandId: string,
  fields: Record<string, string>,
  type: Pick<ContentTypeDef, 'fields'>,
  page: PageRecord,
  claims: readonly Claim[],
  today: string = TODAY,
): GuardrailBlock[] {
  const seen = new Set<string>();
  return publishedText(fields, type, page).flatMap((source): GuardrailBlock[] =>
    libraryClaimProblems(source.text, brandId, '', claims, today).flatMap((hit) => {
      const id = `${hit.claimId}|${source.key}`;
      if (seen.has(id)) return [];
      seen.add(id);
      return [{ key: source.key, label: source.label, ruleId: hit.claimId, wording: hit.wording, message: `${hit.problem} Found in ${source.label}.` }];
    }),
  );
}

/** FR-6.2.02 and the guardrail check. SEO warnings are carried along but never block. */
export function publishCheck(input: {
  brandId: string;
  fields: Record<string, string>;
  type: Pick<ContentTypeDef, 'fields'>;
  page: PageRecord;
  rules: readonly GuardrailRule[];
  entries: readonly Pick<ContentEntry, 'id' | 'typeId' | 'state'>[];
  /** R51. The claim library: copy repeating a claim not approved for use cannot publish. */
  claims?: readonly Claim[];
}): PublishCheck {
  const { brandId, fields, type, page, rules, entries } = input;
  const missing = missingRequired(fields, type);
  const invalid = fieldProblems(fields, type, entries);
  const guardrail = [
    ...guardrailBlocks(brandId, fields, type, page, rules),
    ...claimBlocks(brandId, fields, type, page, input.claims ?? []),
  ];
  const notes = [...missing, ...invalid, ...guardrail];
  const fieldErrors: Record<string, string> = {};
  for (const note of notes) fieldErrors[note.key] ??= note.message;
  return {
    missing,
    invalid,
    guardrail,
    warnings: seoCheck(fields, page).warnings,
    blocked: notes.length > 0,
    fieldErrors,
    summary: notes.map((note) => note.message),
  };
}

/* ------------------------------------------------------------------ */
/* FR-6.2.02 Entries                                                   */
/* ------------------------------------------------------------------ */

export const DEFAULT_ENTRY_LOCALE = 'en-GB';

export interface EntryDraft {
  title: string;
  typeId: string;
  brandId: string;
  locale: string;
  personaIds: string[];
}

export function emptyEntryDraft(brandId = ''): EntryDraft {
  return { title: '', typeId: '', brandId, locale: DEFAULT_ENTRY_LOCALE, personaIds: [] };
}

export function validateEntryDraft(draft: EntryDraft): DxpErrors {
  const errors: DxpErrors = {};
  if (!draft.title.trim()) errors.title = 'An entry needs a title.';
  if (!draft.typeId) errors.typeId = 'Choose a content type.';
  if (!draft.brandId) errors.brandId = 'Entries are brand specific, so choose a brand.';
  return errors;
}

/** Not `CNT-`: a created entry has no Content record, and that id belongs to the next seed one. */
export function nextEntryId(entries: readonly Pick<ContentEntry, 'id'>[]): string {
  const taken = entries.flatMap((entry) => {
    const match = /^ENT-(\d+)$/.exec(entry.id);
    return match ? [Number(match[1])] : [];
  });
  return `ENT-${String(Math.max(0, ...taken) + 1).padStart(3, '0')}`;
}

export function entryFromDraft(draft: EntryDraft, id: string): ContentEntry {
  const title = draft.title.trim();
  return {
    id,
    typeId: draft.typeId,
    title,
    brandId: draft.brandId,
    locale: draft.locale,
    state: 'Draft',
    fields: { title },
    personaIds: draft.personaIds,
    publishedOn: '',
  };
}

export function personasFor<T extends Pick<PersonaProfile, 'businessModel'>>(
  model: BusinessModel,
  personas: readonly T[],
): T[] {
  return model === 'mixed' ? [...personas] : personas.filter((p) => p.businessModel === model);
}

/** What the entry form holds, across the entry and its page record. */
export interface EntryForm {
  fields: Record<string, string>;
  personaIds: string[];
  slug: string;
  seoTitle: string;
  seoDescription: string;
  outline: string;
}

export function formFrom(entry: ContentEntry, page: PageRecord): EntryForm {
  return {
    fields: { ...entry.fields },
    personaIds: [...entry.personaIds],
    slug: page.slug,
    seoTitle: page.seoTitle,
    seoDescription: page.seoDescription,
    outline: page.outline,
  };
}

/** Saving is allowed with required fields empty: those block publishing, not drafting. */
export function validateForm(form: EntryForm): DxpErrors {
  const errors: DxpErrors = {};
  if (!(form.fields.title ?? '').trim()) errors.title = 'An entry needs a title.';
  if (!/^[\p{L}\p{N}]+(-[\p{L}\p{N}]+)*$/u.test(form.slug)) {
    errors[SEO_KEYS.slug] = 'Use letters and numbers, separated by hyphens.';
  }
  return errors;
}

/** Drops empty values, so `fields` holds only what an entry says. */
function cleanFields(fields: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value.trim() !== ''));
}

function sameFields(a: Record<string, string>, b: Record<string, string>): boolean {
  const [left, right] = [cleanFields(a), cleanFields(b)];
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((key) => left[key] === right[key]);
}

const samePersonas = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id) => b.includes(id));

const contentChanged = (entry: ContentEntry, form: EntryForm): boolean =>
  !sameFields(entry.fields, form.fields) || !samePersonas(entry.personaIds, form.personaIds);

const metadataChanged = (page: PageRecord, form: EntryForm): boolean =>
  page.slug !== form.slug ||
  page.seoTitle !== form.seoTitle ||
  page.seoDescription !== form.seoDescription ||
  page.outline !== form.outline;

export function formIsDirty(entry: ContentEntry, page: PageRecord, form: EntryForm): boolean {
  return contentChanged(entry, form) || metadataChanged(page, form);
}

/** An archived entry is closed: restore it first. */
export const isEditable = (state: EntryState): boolean => state !== 'Archived';

/** Whether saving this form would undo a review, for the note beside the save button. */
export function saveNeedsReview(entry: ContentEntry, form: EntryForm): boolean {
  return entry.state !== 'Draft' && contentChanged(entry, form);
}

export interface SaveWrites {
  entryPatch: Partial<ContentEntry> | null;
  pagePatch: Partial<PageRecord> | null;
  log: Omit<StateChange, 'id'> | null;
  clearSchedule: boolean;
}

/**
 * A content edit after review goes back to draft, so nothing unreviewed can
 * publish. A published entry stays live on its last version while that happens.
 * SEO metadata is the specialist's own, so it leaves the state alone.
 */
export function saveWrites(entry: ContentEntry, page: PageRecord, form: EntryForm, actorId: string): SaveWrites {
  const changed = contentChanged(entry, form);
  const reset = changed && entry.state !== 'Draft';
  const fields = cleanFields(form.fields);
  return {
    entryPatch: changed
      ? { fields, title: fields.title ?? entry.title, personaIds: form.personaIds, ...(reset ? { state: 'Draft' as const } : {}) }
      : null,
    pagePatch: metadataChanged(page, form)
      ? { slug: form.slug, seoTitle: form.seoTitle, seoDescription: form.seoDescription, outline: form.outline }
      : null,
    log: reset ? stateChange(entry, 'Draft', actorId, `Edited while ${entry.state.toLowerCase()}, so it needs review again`) : null,
    clearSchedule: reset && entry.state === 'Scheduled',
  };
}

export const APP_HEADING_LIMIT = 40;
export const APP_TEXT_LIMIT = 140;

function cut(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text;
}

export interface ChannelPreview {
  channel: DeliveryChannel;
  address: string;
  heading: string;
  lead: string;
  blocks: { key: string; label: string; text: string }[];
  /** The app shows less, so it says when it has shortened something. */
  shortened: boolean;
  personaNote: string;
}

/** FR-6.2.02. What the entry form would show on the target channel, as it is typed. */
export function channelPreview(input: {
  fields: Record<string, string>;
  type: Pick<ContentTypeDef, 'fields'>;
  slug: string;
  host: string;
  channel: DeliveryChannel;
  personaId?: string;
  personaName?: string;
}): ChannelPreview {
  const { fields, type, slug, host, channel, personaId, personaName } = input;
  const app = channel === 'app';
  const shown = (text: string, limit: number): string => (app ? cut(text, limit) : text);
  const rows = liveFields(type)
    .filter((f) => f.key !== 'title' && f.key !== 'summary' && f.kind !== 'Reference')
    .map((f) => ({ key: f.key, label: f.label, full: resolveBlock(fields, f.key, f.personalised ? personaId : undefined) }))
    .filter((row) => row.full.trim() !== '');
  const title = fields.title ?? '';
  const summary = fields.summary ?? '';
  const hasBlock = Boolean(personaId) && liveFields(type).some(
    (f) => f.personalised && (fields[personaKey(f.key, personaId as string)] ?? '').trim() !== '',
  );
  return {
    channel,
    address: app ? `${host}/screens/${slug}` : `https://${host}/${slug}`,
    heading: shown(title, APP_HEADING_LIMIT),
    lead: shown(summary, APP_TEXT_LIMIT),
    blocks: rows.map(({ key, label, full }) => ({ key, label, text: shown(full, APP_TEXT_LIMIT) })),
    shortened: app && (title.length > APP_HEADING_LIMIT || [summary, ...rows.map((r) => r.full)].some((t) => t.length > APP_TEXT_LIMIT)),
    personaNote: !personaId
      ? 'Default content'
      : hasBlock
        ? `Showing the block for ${personaName ?? personaId}`
        : `No block for ${personaName ?? personaId}, so this is the default content`,
  };
}

/* ------------------------------------------------------------------ */
/* FR-6.2.04 Publishing and delivery                                   */
/* ------------------------------------------------------------------ */

export const DELIVERY_CHANNELS = ['web', 'app'] as const;
export type DeliveryChannel = (typeof DELIVERY_CHANNELS)[number];

export const CHANNEL_LABELS: Record<DeliveryChannel, string> = { web: 'Web', app: 'App' };

/** What the API serves. `id` is the entry id, so an entry has one at most. */
export interface LiveVersion {
  id: string;
  brandId: string;
  version: number;
  title: string;
  fields: Record<string, string>;
  /** U-31: the page title this version went live with. Absent on seeded rows. */
  pageTitle?: string;
  /** ISO 8601 timestamp */
  publishedAt: string;
}

export interface DeliveryRecord {
  id: string;
  /** Both channels of one publish share an attempt. It orders rows the clock cannot. */
  attempt: number;
  kind: 'Publish' | 'Withdraw';
  entryId: string;
  brandId: string;
  title: string;
  version: number;
  channel: DeliveryChannel;
  endpoint: string;
  /** ISO 8601 timestamp */
  at: string;
  status: number;
  outcome: 'Delivered' | 'Failed';
  /** The version the channel serves after this call. 0 means nothing is live. */
  liveVersionAfter: number;
  actorId: string;
}

export const DELIVERED_STATUS = 200;
export const FAILED_STATUS = 503;

export function hostFor(brandId: string, channel: DeliveryChannel, domains: readonly BrandDomain[]): string {
  return domains.find((d) => d.brandId === brandId && d.channel === channel)?.host ?? `${channel}.example`;
}

export const endpointFor = (entryId: string, host: string): string => `https://${host}/delivery/v1/entries/${entryId}`;

export const nextAttempt = (deliveries: readonly Pick<DeliveryRecord, 'attempt'>[]): number =>
  Math.max(0, ...deliveries.map((d) => d.attempt)) + 1;

function deliveryRows(input: {
  attempt: number;
  kind: DeliveryRecord['kind'];
  entry: Pick<ContentEntry, 'id' | 'brandId' | 'title'>;
  version: number;
  ok: boolean;
  liveVersionAfter: number;
  domains: readonly BrandDomain[];
  actorId: string;
  at: string;
}): DeliveryRecord[] {
  const { attempt, kind, entry, version, ok, liveVersionAfter, domains, actorId, at } = input;
  return DELIVERY_CHANNELS.map((channel) => ({
    id: `DLV-${String(attempt).padStart(4, '0')}-${channel}`,
    attempt,
    kind,
    entryId: entry.id,
    brandId: entry.brandId,
    title: entry.title,
    version,
    channel,
    endpoint: endpointFor(entry.id, hostFor(entry.brandId, channel, domains)),
    at,
    status: ok ? DELIVERED_STATUS : FAILED_STATUS,
    outcome: ok ? 'Delivered' : 'Failed',
    liveVersionAfter,
    actorId,
  }));
}

export const deliveryAlertId = (entryId: string, version: number): string => `NTF-DXP-${entryId}-V${version}`;

/**
 * FR-6.2.04. One alert per failed version: web and app failing together raise
 * one, and a retry that fails again adds nothing to what the editor already has.
 * A created entry has no Content page to open, so its alert opens nothing.
 */
export function deliveryAlertsDue(
  rows: readonly DeliveryRecord[],
  notifications: readonly Pick<Notification, 'id'>[],
  editorId: string,
  contents: readonly Pick<Content, 'id'>[],
): Notification[] {
  const sent = new Set(notifications.map((n) => n.id));
  return rows
    .filter((row) => row.outcome === 'Failed')
    .flatMap((row): Notification[] => {
      const id = deliveryAlertId(row.entryId, row.version);
      if (sent.has(id)) return [];
      sent.add(id);
      const kept = row.liveVersionAfter > 0 ? `v${row.liveVersionAfter} is still live.` : 'Nothing was live, so nothing changed.';
      return [{
        id,
        recipientStakeholderId: editorId,
        notifKind: 'sla-breach',
        subjectEntity: contents.some((c) => c.id === row.entryId) ? 'Content' : 'Channel',
        subjectId: row.entryId,
        message: `${row.title} v${row.version} failed to deliver (${row.status}). ${kept}`,
        read: false,
        at: row.at,
        createdAt: row.at,
        updatedAt: row.at,
      }];
    });
}

/** The content editor is the one told. Prefers the person on the brand. */
export function editorFor(brandId: string, stakeholders: readonly Stakeholder[]): string {
  const editors = stakeholders.filter((s) => s.role === CONTENT_EDITOR_ROLE);
  return (editors.find((s) => s.brandIds.includes(brandId)) ?? editors[0] ?? stakeholders[0]).id;
}

export interface PublishWrites {
  deliveries: DeliveryRecord[];
  /** Null leaves the live version exactly as it is. */
  live: LiveVersion | null;
  entryPatch: Partial<ContentEntry> | null;
  log: Omit<StateChange, 'id'> | null;
  alerts: Notification[];
  clearSchedule: boolean;
}

/**
 * FR-6.2.04. A publish goes to web and app together. If it fails, the live version
 * is not touched and the entry stays where it is, so a retry is one click.
 */
export function publishWrites(input: {
  entry: ContentEntry;
  live: LiveVersion | undefined;
  deliveries: readonly DeliveryRecord[];
  notifications: readonly Pick<Notification, 'id'>[];
  contents: readonly Pick<Content, 'id'>[];
  domains: readonly BrandDomain[];
  failNext: boolean;
  actorId: string;
  editorId: string;
  at?: string;
  /** U-31: the page record, so the page title goes live with the revision. */
  page?: Pick<PageRecord, 'seoTitle'>;
}): PublishWrites {
  const { entry, live, deliveries, notifications, contents, domains, failNext, actorId, editorId, at = DEMO_NOW_ISO, page } = input;
  const version = (live?.version ?? 0) + 1;
  const ok = !failNext;
  const rows = deliveryRows({
    attempt: nextAttempt(deliveries),
    kind: 'Publish',
    entry,
    version,
    ok,
    liveVersionAfter: ok ? version : live?.version ?? 0,
    domains,
    actorId,
    at,
  });
  if (!ok) {
    return {
      deliveries: rows,
      live: null,
      entryPatch: null,
      log: null,
      alerts: deliveryAlertsDue(rows, notifications, editorId, contents),
      clearSchedule: false,
    };
  }
  return {
    deliveries: rows,
    live: {
      id: entry.id, brandId: entry.brandId, version, title: entry.title, fields: { ...entry.fields },
      ...(page ? { pageTitle: pageTitle(entry.fields, page) } : {}),
      publishedAt: at,
    },
    entryPatch: { state: 'Published', publishedOn: at.slice(0, 10) },
    log: stateChange(entry, 'Published', actorId, `Version ${version} delivered to web and app (simulated)`, at),
    alerts: [],
    clearSchedule: entry.state === 'Scheduled',
  };
}

/** Archiving a published entry takes it off web and app. */
export function withdrawWrites(input: {
  entry: ContentEntry;
  live: LiveVersion;
  deliveries: readonly DeliveryRecord[];
  domains: readonly BrandDomain[];
  actorId: string;
  at?: string;
}): DeliveryRecord[] {
  const { entry, live, deliveries, domains, actorId, at = DEMO_NOW_ISO } = input;
  return deliveryRows({
    attempt: nextAttempt(deliveries),
    kind: 'Withdraw',
    entry,
    version: live.version,
    ok: true,
    liveVersionAfter: 0,
    domains,
    actorId,
    at,
  });
}

export function deliveriesNewestFirst<T extends Pick<DeliveryRecord, 'attempt' | 'channel'>>(rows: readonly T[]): T[] {
  const order = (row: T): number => DELIVERY_CHANNELS.indexOf(row.channel);
  return [...rows].sort((a, b) => b.attempt - a.attempt || order(a) - order(b));
}

export function lastSuccessAt(deliveries: readonly DeliveryRecord[], entryId: string): string | null {
  const done = deliveriesNewestFirst(deliveries).find((d) => d.entryId === entryId && d.outcome === 'Delivered');
  return done?.at ?? null;
}

export interface OpenFailure {
  entry: ContentEntry;
  version: number;
  status: number;
  liveVersion: number;
  lastSuccessAt: string | null;
}

/** An entry whose latest attempt failed and which can still go out. Global error convention: show the last success and a retry. */
export function openFailures(deliveries: readonly DeliveryRecord[], entries: readonly ContentEntry[]): OpenFailure[] {
  return entries.flatMap((entry): OpenFailure[] => {
    const latest = deliveriesNewestFirst(deliveries).find((d) => d.entryId === entry.id);
    if (!latest || latest.outcome !== 'Failed' || !canMove(entry.state, 'Published')) return [];
    return [{
      entry,
      version: latest.version,
      status: latest.status,
      liveVersion: latest.liveVersionAfter,
      lastSuccessAt: lastSuccessAt(deliveries, entry.id),
    }];
  });
}

export interface DeliveryResponse {
  url: string;
  status: number;
  body: string;
}

/**
 * What the simulated API answers for an entry, which is always the live version.
 * U-31: with the page title that version went live with (PUBLISHED_SAVE_NOTE).
 */
export function deliveryResponse(
  entryId: string,
  live: LiveVersion | undefined,
  channel: DeliveryChannel,
  host: string,
): DeliveryResponse {
  const url = endpointFor(entryId, host);
  if (!live) return { url, status: 404, body: JSON.stringify({ error: 'Nothing is live for this entry.' }, null, 2) };
  const { version, title, publishedAt, fields } = live;
  const seo = live.pageTitle ? { pageTitle: live.pageTitle } : {};
  return { url, status: DELIVERED_STATUS, body: JSON.stringify({ id: entryId, channel, version, title, ...seo, publishedAt, fields }, null, 2) };
}

export const scheduleNote = (date: string): string => `Scheduled for ${fmtDate(date)}`;

/* ------------------------------------------------------------------ */
/* Scope and KPI tiles                                                 */
/* ------------------------------------------------------------------ */

/**
 * `allowed` comes from `scopedBrandIds`. An entry reaches a region through its
 * campaign, so one created here, with no campaign, shows in every region.
 */
export function entryInScope(
  entry: Pick<ContentEntry, 'id' | 'brandId'>,
  allowed: ReadonlySet<string> | null,
  regionId: string | undefined,
  db: { contents: readonly Pick<Content, 'id' | 'campaignId'>[]; campaigns: readonly Pick<Campaign, 'id' | 'regionIds'>[] },
): boolean {
  if (allowed && !allowed.has(entry.brandId)) return false;
  if (!regionId) return true;
  const campaignId = db.contents.find((c) => c.id === entry.id)?.campaignId;
  const campaign = db.campaigns.find((c) => c.id === campaignId);
  return !campaign || campaign.regionIds.includes(regionId);
}

const pct1 = (fraction: number): string => `${(fraction * 100).toFixed(1)}%`;

export const DELIVERY_TARGET = 0.95;

export function deliverySuccess(deliveries: readonly DeliveryRecord[]): { calls: number; delivered: number; rate: number | null } {
  const since = DEMO_NOW_MS - CWV_WINDOW_DAYS * DAY_MS;
  const recent = deliveries.filter((d) => Date.parse(d.at) >= since);
  const delivered = recent.filter((d) => d.outcome === 'Delivered').length;
  return { calls: recent.length, delivered, rate: recent.length > 0 ? delivered / recent.length : null };
}

/** DXP-007. The delivery tile's line: the calls it counts and when the last one was, so "No calls" never contradicts the tab. */
export function deliveryWindowNote(deliveries: readonly DeliveryRecord[]): string {
  const { calls, delivered } = deliverySuccess(deliveries);
  const last = deliveries.reduce<string | null>((max, d) => (max === null || d.at > max ? d.at : max), null);
  const lastText = last ? `last call ${fmtDateShort(last)}` : 'no call yet';
  return calls > 0 ? `${delivered} of ${calls} calls, ${lastText}` : `Last ${CWV_WINDOW_DAYS} days: no calls; ${lastText}`;
}

/** DXP-005. Core Web Vitals are a page measure: emails and posts are not scored. */
export const isWebPage = (entry: Pick<ContentEntry, 'typeId'>): boolean => entry.typeId === 'CTY-page';

const TITLE_MIN = 30;

/** DXP-007. A company's search data: pages and tracked queries over one window, with its source line. */
export interface SearchData {
  pages: readonly SearchPageRow[];
  queries: readonly SearchQueryRow[];
  windowDays: number;
  sourceLabel: string;
}

const SEARCH_DATA: Partial<Record<DemoPackId, SearchData>> = {
  cpg: { pages: CPG_SEARCH_PAGES, queries: CPG_SEARCH_QUERIES, windowDays: CPG_SEARCH_WINDOW, sourceLabel: CPG_SEARCH_SOURCE },
};

/** DXP-007. The pack's search data, or null where the company has none (no tile is then made up). */
export const searchDataOf = (pack: DemoPackId = activeDemoPackId()): SearchData | null => SEARCH_DATA[pack] ?? null;

/** The SEO Manager's own work: approvals, and how the brands' pages do in search. */
const SEO_MANAGER_ROLE: AppRole = 'SEO Manager';

/** A keyword ranks in the top 10 at an average position of 10 or better. */
export const TOP_KEYWORD_POSITION = 10;

/**
 * DXP-007. The SEO Manager's search tiles over the brands in scope: organic sessions (Search
 * Console clicks to the brand sites, one per visit), share of search (the brands' own branded
 * searches over all branded searches in their categories, rivals included) and the tracked
 * category keywords ranking in the top 10.
 */
export function searchTiles(data: SearchData, brandIds: readonly string[]): GovernedTileView[] {
  const inScope = <T extends { brandId: string }>(rows: readonly T[]) => rows.filter((r) => brandIds.includes(r.brandId));
  const pages = inScope(data.pages);
  const queries = inScope(data.queries);
  const sessions = pages.reduce((sum, p) => sum + p.clicks, 0);
  const branded = queries.filter((q) => q.branded);
  const own = branded.filter((q) => !q.competitor).reduce((sum, q) => sum + q.searches, 0);
  const allBranded = branded.reduce((sum, q) => sum + q.searches, 0);
  const tracked = queries.filter((q) => !q.branded);
  const top = tracked.filter((q) => q.avgPosition > 0 && q.avgPosition <= TOP_KEYWORD_POSITION).length;
  const base = {
    trend: null, confidence: 'Modelled', lastRefreshAt: DEMO_NOW_ISO, stale: false,
    periodLabel: `Last ${data.windowDays} days`, sourceLabel: data.sourceLabel, status: 'No target',
  } as const;
  const none = pages.length === 0 && queries.length === 0;
  return [
    {
      ...base,
      name: `Organic sessions (${data.windowDays} days)`,
      definition: 'Visits from organic search to the brand sites: Search Console clicks, one visit each.',
      formula: 'sum of organic search clicks to the brand pages',
      unitLabel: `sessions, ${pages.length} pages`,
      valueText: none ? 'No data' : sessions.toLocaleString(DEFAULT_LOCALE),
      ...(none ? { status: 'No data yet' as const } : {}),
    },
    {
      ...base,
      name: 'Share of search %',
      definition: "The brands' own branded searches as a share of all branded searches in their categories, rivals included.",
      formula: 'own branded searches / all branded searches in the category',
      unitLabel: `branded searches, ${allBranded.toLocaleString(DEFAULT_LOCALE)} in the categories`,
      valueText: allBranded === 0 ? 'No data' : pct1(own / allBranded),
      ...(allBranded === 0 ? { status: 'No data yet' as const } : {}),
    },
    {
      ...base,
      name: 'Keywords in top 10',
      definition: `Tracked category keywords whose average position is ${TOP_KEYWORD_POSITION} or better.`,
      formula: 'tracked keywords at average position 1 to 10 / tracked keywords',
      unitLabel: 'tracked keywords',
      valueText: tracked.length === 0 ? 'No data' : `${top} of ${tracked.length}`,
      ...(tracked.length === 0 ? { status: 'No data yet' as const } : {}),
    },
  ];
}

/**
 * DXP-007. Each web role's own work first. The SEO Manager's search tiles (organic sessions,
 * share of search, keywords) come from the company's search data where it has some; none
 * are made up for a company without it.
 */
export function roleTiles(input: {
  role: AppRole;
  actorId: string;
  entries: readonly ContentEntry[];
  log: readonly StateChange[];
  live: readonly LiveVersion[];
  pageOf: (entry: ContentEntry) => PageRecord;
  checkOf: (entry: ContentEntry) => PublishCheck;
  /** The brands in scope, for the search tiles. */
  brandIds?: readonly string[];
  search?: SearchData | null;
}): GovernedTileView[] {
  const { role, actorId, entries, log, live, pageOf, checkOf } = input;
  if (role === SEO_MANAGER_ROLE) {
    return input.search && input.brandIds ? searchTiles(input.search, input.brandIds) : [];
  }
  const base = { trend: null, confidence: 'Modelled', lastRefreshAt: DEMO_NOW_ISO, stale: false, periodLabel: 'Now', sourceLabel: 'Seeded entries and local changes' } as const;
  const count = (name: string, definition: string, n: number, unitLabel = 'entries'): GovernedTileView => ({
    ...base, name, definition, unitLabel, valueText: String(n), status: n > 0 ? 'At risk' : 'On track',
  });
  const open = entries.filter((e) => e.state !== 'Archived');
  const mine = (e: ContentEntry) => entryAuthorId(log, e.id) === actorId;
  const blocked = open.filter((e) => checkOf(e).blocked);
  if (role === SEO_ONLY_ROLE) {
    const seo = open.map((e) => seoCheck(e.fields, pageOf(e)));
    const liveIds = new Set(live.map((l) => l.id));
    return [
      count('Pages with title outside 30–60 chars', `Page titles shorter than ${TITLE_MIN} or longer than ${TITLE_LIMIT} characters.`, seo.filter((c) => c.titleLength < TITLE_MIN || c.titleOver).length, 'pages'),
      count('Missing descriptions', 'Pages with no description and no summary to fall back on.', seo.filter((c) => c.descriptionLength === 0).length, 'pages'),
      count('Heading problems', 'Pages whose headings skip a level or have no single H1.', seo.filter((c) => c.headingProblems.length > 0).length, 'pages'),
      count('Pages needing Core Web Vitals work', 'Live pages not rated good on LCP, INP and CLS.', open.filter((e) => isWebPage(e) && liveIds.has(e.id) && coreWebVitals(e.id, true).overall !== 'Good').length, 'pages'),
    ];
  }
  if (role === CONTENT_CREATOR_ROLE) {
    const sentBack = open.filter((e) => e.state === 'Draft' && mine(e) && logForEntry(log, e.id)[0]?.from === 'In review');
    return [
      count('My drafts', 'Drafts you created or last sent for review.', open.filter((e) => e.state === 'Draft' && mine(e)).length),
      count('Sent back to me', 'Your entries returned to draft from review.', sentBack.length),
      count('Missing required fields', 'Entries whose Publish check lists a required field to fill.', open.filter((e) => checkOf(e).missing.length > 0).length),
      count('Waiting on review (mine)', 'Your entries in review.', open.filter((e) => e.state === 'In review' && mine(e)).length),
    ];
  }
  if (role === 'Digital Marketing Specialist') {
    return [
      count('Drafts to finish', 'Entries in draft on your brands.', open.filter((e) => e.state === 'Draft').length),
      count('Entries with publish-check issues', 'Entries whose Publish check lists something to fix.', blocked.length),
    ];
  }
  return [];
}

export function dxpTiles(input: {
  entries: readonly ContentEntry[];
  live: readonly LiveVersion[];
  deliveries: readonly DeliveryRecord[];
}): GovernedTileView[] {
  const { entries, live, deliveries } = input;
  const reviewing = entries.filter((e) => e.state === 'In review').length;
  const { calls, rate } = deliverySuccess(deliveries);
  /* DXP-005: only pages are scored on Core Web Vitals. */
  const pageIds = new Set(entries.filter(isWebPage).map((e) => e.id));
  const livePages = live.filter((l) => pageIds.has(l.id));
  const passing = livePages.filter((l) => coreWebVitals(l.id, true).overall === 'Good').length;
  const period = `Last ${CWV_WINDOW_DAYS} days`;
  const base = { trend: null, confidence: 'Modelled', lastRefreshAt: DEMO_NOW_ISO, stale: false } as const;
  return [
    {
      ...base,
      name: 'Entries live',
      definition: 'Entries the simulated delivery API is serving, whatever state the working copy is in.',
      unitLabel: 'entries',
      valueText: String(live.length),
      status: 'No target',
      periodLabel: 'Now',
      sourceLabel: 'Seeded and simulated deliveries',
    },
    {
      ...base,
      name: 'Waiting on review',
      definition: 'Entries in review. Amber, because each one waits on a person.',
      unitLabel: 'entries',
      valueText: String(reviewing),
      status: reviewing > 0 ? 'At risk' : 'On track',
      periodLabel: 'Now',
      sourceLabel: 'Seeded entries and local changes',
    },
    {
      ...base,
      name: 'Delivery success',
      definition: 'Share of delivery calls answered with a success status. Each publish calls web and app.',
      formula: 'delivered calls / all delivery calls',
      unitLabel: `delivery calls, ${calls} in the period`,
      valueText: rate === null ? 'No calls' : pct1(rate),
      targetText: pct1(DELIVERY_TARGET),
      status: rate === null ? 'No data yet' : rate >= DELIVERY_TARGET ? 'On track' : 'Off track',
      scopeNote: deliveryWindowNote(deliveries),
      periodLabel: period,
      sourceLabel: 'Simulated delivery API',
    },
    {
      ...base,
      name: 'Pages passing Core Web Vitals',
      definition: 'Share of live pages rated good on LCP, INP and CLS at the 75th percentile.',
      formula: 'live pages rated good / live pages',
      unitLabel: `pages, ${livePages.length} live`,
      valueText: livePages.length === 0 ? 'No pages' : pct1(passing / livePages.length),
      status: livePages.length === 0 ? 'No data yet' : 'No target',
      periodLabel: period,
      sourceLabel: 'Seeded field data',
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

export interface DxpSeed {
  contentTypes: ContentTypeDef[];
  domains: BrandDomain[];
  pages: PageRecord[];
  stateLog: StateChange[];
  liveVersions: LiveVersion[];
  deliveries: DeliveryRecord[];
  schedules: ScheduleRecord[];
}

function isoFromToday(days: number): string {
  return new Date(Date.parse(TODAY) + days * DAY_MS).toISOString().slice(0, 10);
}

function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
}

function buildDomains(db: SeedDB): BrandDomain[] {
  return db.brands.flatMap((brand) =>
    DELIVERY_CHANNELS.map((channel): BrandDomain => ({
      id: `DOM-${brand.id}-${channel}`,
      brandId: brand.id,
      channel,
      host: `${channel === 'web' ? 'www' : 'app'}.${slugify(brand.name)}.example`,
    })),
  );
}

const OUTLINES: Record<BusinessModel, readonly string[]> = {
  B2B: ['Overview', 'How it works', 'Documentation and resources'],
  B2C: ['What you get', 'Offer details', 'Where to buy'],
  mixed: ['Overview', 'Details', 'Next steps'],
};

function buildPages(entries: readonly ContentEntry[], db: SeedDB, edb: EnterpriseDB): PageRecord[] {
  const overLimit = entries.find((e) => e.state === 'Approved' && e.typeId !== 'CTY-email');
  const skipping = entries.find((e) => e.state === 'Published');
  return entries.map((entry) => {
    const [first, second, third] = OUTLINES[businessModelOf(entry.brandId, edb)];
    const brand = db.brands.find((b) => b.id === entry.brandId)?.name ?? '';
    return {
      ...pageFromEntry(entry),
      seoTitle: entry === overLimit ? `${entry.title}: everything ${brand} customers should know before they decide` : '',
      outline:
        entry === skipping
          ? `# ${entry.title}\n### ${first}\n## ${second}`
          : `# ${entry.title}\n## ${first}\n## ${second}\n## ${third}`,
    };
  });
}

/** The states each seeded entry has already passed through, ending in its own. */
const ROUTE: Record<EntryState, readonly EntryState[]> = {
  Draft: [],
  'In review': ['In review'],
  Approved: ['In review', 'Approved'],
  Scheduled: ['In review', 'Approved', 'Scheduled'],
  Published: ['In review', 'Approved', 'Published'],
  Archived: ['In review', 'Approved', 'Published', 'Archived'],
};

const ROUTE_NOTE: Partial<Record<EntryState, string>> = {
  'In review': 'Sent for review',
  Approved: 'Approved against the content plan',
  Published: 'Delivered to web and app',
  Archived: 'Retired from the site',
};

function buildStateLog(entries: readonly ContentEntry[], db: SeedDB): StateChange[] {
  const editor = db.stakeholders.find((s) => s.role === CONTENT_EDITOR_ROLE)?.id ?? db.stakeholders[0].id;
  const strategist = db.stakeholders.find((s) => s.role === CONTENT_STRATEGIST_ROLE)?.id ?? editor;
  const rows: Omit<StateChange, 'id'>[] = [];
  entries.forEach((entry, index) => {
    const route = ROUTE[entry.state];
    const end = entry.publishedOn || isoFromToday(-(2 + index));
    const stamp = (stepsBack: number): string => `${shiftDate(end, -2 * stepsBack)}T09:00:00Z`;
    let from: StateChange['from'] = 'New';
    rows.push({ entryId: entry.id, brandId: entry.brandId, from, to: 'Draft', actorId: editor, at: stamp(route.length), note: 'Entry created' });
    from = 'Draft';
    route.forEach((to, step) => {
      rows.push({
        entryId: entry.id,
        brandId: entry.brandId,
        from,
        to,
        actorId: to === 'Approved' ? strategist : editor,
        at: stamp(route.length - step - 1),
        note: ROUTE_NOTE[to] ?? '',
      });
      from = to;
    });
  });
  return rows.map((row, index) => ({ ...row, id: `DXL-${String(index + 1).padStart(3, '0')}` }));
}

/** Every published entry was delivered. The newest also failed once and was retried. */
function buildDelivery(entries: readonly ContentEntry[], domains: readonly BrandDomain[], actorId: string) {
  const published = entries.filter((e) => e.state === 'Published');
  const attempts = published.flatMap((entry, index) => {
    const at = `${entry.publishedOn}T09:30:00Z`;
    if (index > 0) return [{ entry, version: 1, ok: true, liveVersionAfter: 1, at }];
    return [
      { entry, version: 1, ok: true, liveVersionAfter: 1, at: `${shiftDate(entry.publishedOn, -14)}T09:30:00Z` },
      { entry, version: 2, ok: false, liveVersionAfter: 1, at },
      { entry, version: 2, ok: true, liveVersionAfter: 2, at: `${entry.publishedOn}T10:05:00Z` },
    ];
  });
  const ordered = [...attempts].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const deliveries = ordered.flatMap((a, index) =>
    deliveryRows({ ...a, attempt: index + 1, kind: 'Publish', domains, actorId }),
  );
  const liveVersions = published.map((entry, index): LiveVersion => ({
    id: entry.id,
    brandId: entry.brandId,
    version: index === 0 ? 2 : 1,
    title: entry.title,
    fields: { ...entry.fields },
    publishedAt: `${entry.publishedOn}T${index === 0 ? '10:05' : '09:30'}:00Z`,
  }));
  return { deliveries, liveVersions };
}

const cache = new Map<DemoPackId, DxpSeed>();

export function getDxpSeed(pack: DemoPackId = activeDemoPackId()): DxpSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const { entries } = getChannelCreativeSeed(pack);
  const domains = buildDomains(db);
  const editor = db.stakeholders.find((s) => s.role === CONTENT_EDITOR_ROLE)?.id ?? db.stakeholders[0].id;
  const built: DxpSeed = {
    contentTypes: buildContentTypes(),
    domains,
    pages: buildPages(entries, db, getEnterpriseDB(pack)),
    stateLog: buildStateLog(entries, db),
    ...buildDelivery(entries, domains, editor),
    schedules: [],
  };
  cache.set(pack, built);
  return built;
}

/** Every link in the module. Empty means healthy. */
export function assertDxpLinks(seed: DxpSeed, entries: readonly ContentEntry[], db: SeedDB): string[] {
  const problems: string[] = [];
  const entryIds = new Set(entries.map((e) => e.id));
  const typeIds = new Set(seed.contentTypes.map((t) => t.id));
  for (const entry of entries) {
    if (!typeIds.has(entry.typeId)) problems.push(`${entry.id} -> type ${entry.typeId}`);
    if (!seed.pages.some((p) => p.id === entry.id)) problems.push(`${entry.id} -> page`);
    if (entry.state === 'Published' && !seed.liveVersions.some((l) => l.id === entry.id)) problems.push(`${entry.id} -> live`);
  }
  for (const type of seed.contentTypes) {
    for (const target of type.fields) {
      if (target.kind === 'Reference' && target.referenceTypeId !== ASSET_REFERENCE && !typeIds.has(target.referenceTypeId)) {
        problems.push(`${type.id}.${target.key} -> type`);
      }
    }
  }
  for (const row of [...seed.pages, ...seed.liveVersions]) {
    if (!entryIds.has(row.id)) problems.push(`${row.id} -> entry`);
  }
  for (const row of [...seed.stateLog, ...seed.deliveries]) {
    if (!entryIds.has(row.entryId)) problems.push(`${row.id} -> entry`);
    if (!db.stakeholders.some((s) => s.id === row.actorId)) problems.push(`${row.id} -> actor`);
  }
  for (const domain of seed.domains) {
    if (!db.brands.some((b) => b.id === domain.brandId)) problems.push(`${domain.id} -> brand`);
  }
  return problems;
}
