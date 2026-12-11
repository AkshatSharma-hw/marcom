/**
 * M4.1 Brand Architecture.
 *
 * Brand cards are the shared records in `brandMarket.ts`. This file adds what only
 * this module reads: brand roles, architecture versions, the model change log and
 * naming requests, plus every rule the page applies. The page holds state and calls
 * these functions.
 *
 * One version is open at a time, and it is the only thing a person can change:
 * live cards, roles and its portfolio models. Approval copies the approved cards and
 * roles into the version record and locks it, so a locked version stays as it was
 * published while the next one is drafted.
 */

import { getPackDB } from '@/data/seed';
import { DEMO_NOW_MS } from '@/data/selectors/campaignSelectors';
import type { AppRole, Brand, Notification, SeedDB, Stakeholder } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { fmtDate } from '@/lib/format';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { withOrgRights } from '@/lib/orgRoles';
import { PORTFOLIOS as CPG_PORTFOLIOS } from '@/data/seed/packs/cpg/brandArchitecture';
import {
  NEWEST_BRAND_OF,
  authoredBrandPersonaIds,
  getBrandMarketSeed,
  type BrandCard,
  type BrandCardStatus,
  type BrandMarketSeed,
  type Positioning,
  type TargetSegment,
} from './brandMarket';
import { businessModelOf, getEnterpriseDB } from './index';
import type { BusinessModel, EnterpriseDB } from './types';

export const ARCHITECTURE_COLLECTIONS = {
  roles: 'brandarch.roles',
  versions: 'brandarch.versions',
  modelChanges: 'brandarch.modelchanges',
  naming: 'brandarch.naming',
} as const;

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

/** The spec's roles have no AppRole of their own, so they map to the nearest. */
export const VP_BRAND_ROLE: AppRole = 'Brand Manager';
export const CMO_ROLE: AppRole = 'CMO';
export const CEO_ROLE: AppRole = 'Executive';
export const LEGAL_ROLE: AppRole = 'Legal/Compliance Reviewer';
/** The structure names the VP of Brand. The Brand Manager keeps the edit it stood in for. */
export const STRUCTURE_VP_BRAND_ROLE: AppRole = 'VP of Brand';

const EDIT_ROLES: readonly AppRole[] = withOrgRights<AppRole>([VP_BRAND_ROLE, CMO_ROLE], 'architecture', 'E');
const CARD_APPROVER_ROLES: readonly AppRole[] = withOrgRights<AppRole>([CMO_ROLE], 'architecture', 'A');

/** The VP Brand edits. The CMO approves, so the CMO can also correct what they approve. */
export function canEditArchitecture(role: AppRole): boolean {
  return EDIT_ROLES.includes(role);
}

export function canApproveCard(role: AppRole): boolean {
  return CARD_APPROVER_ROLES.includes(role);
}

/** A version in approval can go back to anyone who edits it or signs it. */
export function canReturnToDraft(role: AppRole): boolean {
  return canEditArchitecture(role) || role === CEO_ROLE;
}

export function canSetNamingStatus(role: AppRole): boolean {
  return role === LEGAL_ROLE;
}

export function canApproveName(role: AppRole): boolean {
  return role === CMO_ROLE;
}

/** Architecture is set for the enterprise, so records carry a brand but no unit or region. */
export const inBrandScope = (brandId: string, scopeBrandId?: string): boolean =>
  !scopeBrandId || brandId === scopeBrandId;

export type FieldErrors = Record<string, string | undefined>;

export const hasErrors = (errors: FieldErrors): boolean => Object.values(errors).some(Boolean);

/* ------------------------------------------------------------------ */
/* Records                                                             */
/* ------------------------------------------------------------------ */

export const ARCHITECTURE_MODELS = ['Branded house', 'House of brands', 'Hybrid'] as const;
export type ArchitectureModel = (typeof ARCHITECTURE_MODELS)[number];

/** FR-4.1.03. Each is shown beside its choice in the selector. */
export const MODEL_DESCRIPTIONS: Record<ArchitectureModel, string> = {
  'Branded house': 'One master brand leads, and every other brand carries its name.',
  'House of brands': 'Each brand stands alone, and the group stays in the background.',
  Hybrid: 'Some brands carry the master name and others stand alone, so each card states which.',
};

export const BRAND_ROLES = ['Master brand', 'Sub-brand', 'Endorsed brand', 'Product brand'] as const;
export type BrandRoleKind = (typeof BRAND_ROLES)[number];

const ROLES_NEEDING_PARENT: readonly string[] = ['Sub-brand', 'Endorsed brand'];

/** One per brand. `id` is `BRL-<brand id>`. An empty role means none is assigned. */
export interface BrandRoleRecord {
  id: string;
  brandId: string;
  role: BrandRoleKind | '';
  personaIds: string[];
}

/** One brand model in the enterprise. Several coexist, each with its tag. */
export interface PortfolioModel {
  id: string;
  name: string;
  businessModel: BusinessModel;
  model: ArchitectureModel;
  brandIds: string[];
}

export type SignOffGate = 'CMO' | 'VP of Brand' | 'CEO';

export interface VersionSignOff {
  gate: SignOffGate;
  stakeholderId: string;
  /** ISO timestamp */
  signedOn: string;
}

export type VersionStatus = 'Draft' | 'In approval' | 'Approved';

export interface ArchitectureVersion {
  id: string;
  version: number;
  status: VersionStatus;
  locked: boolean;
  summary: string;
  portfolios: PortfolioModel[];
  signOffs: VersionSignOff[];
  /** The approved cards and roles at the moment of approval. */
  cards: BrandCard[];
  roles: BrandRoleRecord[];
  createdByStakeholderId: string;
  /** ISO timestamp */
  createdOn: string;
  approvedOn?: string;
  publishedOn?: string;
}

export type ModelChangeStatus = 'Awaiting approval' | 'Approved' | 'Superseded' | 'Reverted';

/** FR-4.1.03. The log of model changes. */
export interface ModelChange {
  id: string;
  versionId: string;
  portfolioId: string;
  portfolioName: string;
  fromModel: ArchitectureModel;
  toModel: ArchitectureModel;
  reason: string;
  approverStakeholderId: string;
  requestedByStakeholderId: string;
  /** ISO timestamp */
  requestedOn: string;
  affectedCardIds: string[];
  status: ModelChangeStatus;
  approvedOn?: string;
}

export const NAMING_STATUSES = ['Clear', 'Conflict', 'Review'] as const;
export type NamingStatus = (typeof NAMING_STATUSES)[number];

/** FR-4.1.04. */
export interface NamingRequest {
  id: string;
  proposedName: string;
  category: string;
  brandId: string;
  trademarkResult: string;
  status: NamingStatus;
  requestedByStakeholderId: string;
  /** ISO timestamp */
  requestedOn: string;
  reviewedByStakeholderId?: string;
  reviewedOn?: string;
  approvedByStakeholderId?: string;
  approvedOn?: string;
}

export interface ArchitectureSeed {
  roles: BrandRoleRecord[];
  versions: ArchitectureVersion[];
  modelChanges: ModelChange[];
  naming: NamingRequest[];
}

/* ------------------------------------------------------------------ */
/* FR-4.1.02 Brand card                                                */
/* ------------------------------------------------------------------ */

type SegmentRead = Pick<TargetSegment, 'id' | 'isTarget'>;

export interface CardContext {
  segments: readonly SegmentRead[];
  stakeholders: readonly Pick<Stakeholder, 'id'>[];
}

export interface CardBlocker {
  field: 'targetSegmentId' | 'ownerStakeholderId';
  message: string;
}

/** Why a card cannot be approved. The ids must resolve to live records, not only be set. */
export function cardApprovalBlockers(
  card: Pick<BrandCard, 'targetSegmentId' | 'ownerStakeholderId'>,
  context: CardContext,
): CardBlocker[] {
  const blockers: CardBlocker[] = [];
  const segment = context.segments.find((s) => s.id === card.targetSegmentId);
  if (!card.targetSegmentId) {
    blockers.push({ field: 'targetSegmentId', message: 'Choose a target segment before approving.' });
  } else if (!segment) {
    blockers.push({ field: 'targetSegmentId', message: 'The target segment no longer exists, so choose another.' });
  } else if (!segment.isTarget) {
    blockers.push({ field: 'targetSegmentId', message: 'This segment is no longer a target, so choose another.' });
  }
  if (!context.stakeholders.some((s) => s.id === card.ownerStakeholderId)) {
    blockers.push({ field: 'ownerStakeholderId', message: 'Assign an owner before approving.' });
  }
  return blockers;
}

/** Target segments a brand may use: its own and the shared ones, plus what it already holds. */
export function targetSegmentOptions<T extends Pick<TargetSegment, 'id' | 'brandIds' | 'isTarget'>>(
  brandId: string,
  segments: readonly T[],
  currentId = '',
): T[] {
  return segments.filter(
    (s) => s.id === currentId || (s.isTarget && (s.brandIds.length === 0 || s.brandIds.includes(brandId))),
  );
}

export function positioningOptions<T extends Pick<Positioning, 'id' | 'brandId'>>(
  brandId: string,
  positionings: readonly T[],
  currentId = '',
): T[] {
  return positionings.filter((p) => p.brandId === brandId || p.id === currentId);
}

/**
 * ARCH-004. A brand is owned in brand management: the Brand Managers who hold the brand,
 * the Head of Brand among them. Agency users work on briefs, so they never own one. The
 * owner on record stays listed so a card never shows an id it cannot name.
 */
export function ownerOptions<T extends Pick<Stakeholder, 'id' | 'name' | 'role' | 'agencyId' | 'brandIds'>>(
  stakeholders: readonly T[],
  brandId?: string,
  currentId = '',
): T[] {
  const managers = stakeholders.filter((s) => !s.agencyId && s.role === VP_BRAND_ROLE);
  const holding = brandId ? managers.filter((s) => (s.brandIds ?? []).includes(brandId)) : managers;
  const picked = holding.length > 0 ? holding : managers;
  const current = stakeholders.filter((s) => s.id === currentId && !picked.includes(s));
  return [...picked, ...current].sort((a, b) => a.name.localeCompare(b.name, DEFAULT_LOCALE));
}

export interface CardDraft {
  job: string;
  targetSegmentId: string;
  endorsementRule: string;
  positioningId: string;
  ownerStakeholderId: string;
  status: BrandCardStatus;
  role: BrandRoleKind | '';
  personaIds: string[];
}

export function draftFromCard(card: BrandCard, role?: BrandRoleRecord): CardDraft {
  return {
    job: card.job,
    targetSegmentId: card.targetSegmentId,
    endorsementRule: card.endorsementRule,
    positioningId: card.positioningId ?? '',
    ownerStakeholderId: card.ownerStakeholderId,
    status: card.status,
    role: role?.role ?? '',
    personaIds: role?.personaIds ?? [],
  };
}

export function validateCardDraft(
  draft: CardDraft,
  card: Pick<BrandCard, 'status'>,
  actorRole: AppRole,
  context: CardContext,
): FieldErrors {
  const errors: FieldErrors = {};
  if (!draft.job.trim()) errors.job = 'Say what job this brand does in the portfolio.';
  if (draft.status === 'Approved') {
    for (const blocker of cardApprovalBlockers(draft, context)) errors[blocker.field] = blocker.message;
    if (card.status !== 'Approved' && !canApproveCard(actorRole)) {
      errors.status = `Only the ${CARD_APPROVER_ROLES.join(' or ')} can approve a brand card.`;
    }
  }
  return errors;
}

export function cardPatch(draft: CardDraft): Partial<BrandCard> {
  return {
    job: draft.job.trim(),
    targetSegmentId: draft.targetSegmentId,
    endorsementRule: draft.endorsementRule.trim(),
    positioningId: draft.positioningId || undefined,
    ownerStakeholderId: draft.ownerStakeholderId,
    status: draft.status,
  };
}

/* ------------------------------------------------------------------ */
/* FR-4.1.01 Architecture map                                          */
/* ------------------------------------------------------------------ */

/** The seeded sentences, offered as presets so a card's rule stays readable by the map. */
export const ENDORSEMENT_PRESETS = {
  standalone: 'Stands alone.',
  endorsed: 'Endorsed by the parent brand on all formal communications.',
} as const;

export type EndorsementKind = 'standalone' | 'endorsed' | 'unset' | 'custom';

export function endorsementKind(rule: string): EndorsementKind {
  const text = rule.trim().toLowerCase();
  if (!text) return 'unset';
  if (text.includes('stands alone') || text.includes('standalone')) return 'standalone';
  return text.includes('endorse') ? 'endorsed' : 'custom';
}

type BrandRead = Pick<Brand, 'id' | 'name' | 'parentBrandId'>;

/** The brand a card's rule endorses it with: one the rule names, otherwise the parent. */
export function endorserOf(brand: BrandRead, rule: string, brands: readonly BrandRead[]): string | undefined {
  if (endorsementKind(rule) !== 'endorsed') return undefined;
  const text = rule.toLowerCase();
  const named = brands
    .filter((b) => b.id !== brand.id && text.includes(b.name.toLowerCase()))
    .sort((a, b) => b.name.length - a.name.length)[0];
  return named?.id ?? brand.parentBrandId;
}

/** ARCH-002. The corporate brand that endorses product brands; it has no card of its own. */
export const CORPORATE_ID = 'CORPORATE';

/** Whether a card's rule endorses the brand with the corporate name. */
export function endorsedByCorporate(rule: string, corporateName: string | undefined): boolean {
  return Boolean(corporateName) && endorsementKind(rule) === 'endorsed'
    && rule.toLowerCase().includes((corporateName as string).toLowerCase());
}

export type OrphanGap = 'No parent or role' | 'No role' | 'No parent';

/**
 * A brand is an orphan when the architecture gives it no place. That means no role,
 * or a role that hangs off another brand with nothing to hang off. A master or
 * product brand needs no parent, and a retired brand needs no place.
 */
export function orphanGap(
  brand: Pick<Brand, 'parentBrandId'>,
  role: string,
  options: { endorserId?: string; status?: BrandCardStatus } = {},
): OrphanGap | null {
  if (options.status === 'Retired') return null;
  const anchored = Boolean(brand.parentBrandId || options.endorserId);
  if (!role) return anchored ? 'No role' : 'No parent or role';
  return ROLES_NEEDING_PARENT.includes(role) && !anchored ? 'No parent' : null;
}

export type LinkKind = 'sub-brand' | 'endorsement';

export interface MapLink {
  id: string;
  from: string;
  to: string;
  kind: LinkKind;
}

/** A parent gives a sub-brand link. A card's endorsing rule gives an endorsement link. */
export function architectureLinks(
  brands: readonly BrandRead[],
  cards: readonly BrandCard[],
  corporateName?: string,
): MapLink[] {
  const shown = new Set(brands.map((b) => b.id));
  return brands.flatMap((brand) => {
    const links: MapLink[] = [];
    if (brand.parentBrandId && shown.has(brand.parentBrandId)) {
      links.push({ id: `sub-${brand.id}`, from: brand.parentBrandId, to: brand.id, kind: 'sub-brand' });
    }
    const rule = cards.find((c) => c.brandId === brand.id)?.endorsementRule ?? '';
    if (endorsedByCorporate(rule, corporateName)) {
      links.push({ id: `end-${brand.id}`, from: CORPORATE_ID, to: brand.id, kind: 'endorsement' });
      return links;
    }
    const endorser = endorserOf(brand, rule, brands);
    if (endorser && shown.has(endorser)) {
      links.push({ id: `end-${brand.id}`, from: endorser, to: brand.id, kind: 'endorsement' });
    }
    return links;
  });
}

export const linkSentence = (link: MapLink, name: (id: string) => string): string =>
  link.kind === 'endorsement'
    ? `${name(link.from)} endorses ${name(link.to)}`
    : `${name(link.to)} is a sub-brand of ${name(link.from)}`;

export const NODE_WIDTH = 196;
export const NODE_HEIGHT = 80;
const GAP_X = 28;
const GAP_Y = 76;
const MAP_PAD = 16;

export interface MapNode {
  brandId: string;
  name: string;
  cardId: string;
  roleLabel: string;
  businessModel: BusinessModel;
  status: BrandCardStatus | 'No card';
  orphan: OrphanGap | null;
  x: number;
  y: number;
}

/** ARCH-002. The corporate endorser, drawn above the brands it endorses. Not a brand. */
export interface CorporateNode {
  id: typeof CORPORATE_ID;
  name: string;
  endorses: number;
  x: number;
  y: number;
}

export interface ArchitectureMapView {
  nodes: MapNode[];
  corporate?: CorporateNode;
  links: MapLink[];
  width: number;
  height: number;
}

/** Leaves take the next column, and a parent sits centred over its children. */
function placeBrands(brands: readonly BrandRead[]): Map<string, { column: number; depth: number }> {
  const shown = new Set(brands.map((b) => b.id));
  const childrenOf = new Map<string, BrandRead[]>();
  for (const brand of brands) {
    if (brand.parentBrandId && shown.has(brand.parentBrandId) && brand.parentBrandId !== brand.id) {
      childrenOf.set(brand.parentBrandId, [...(childrenOf.get(brand.parentBrandId) ?? []), brand]);
    }
  }
  const placed = new Map<string, { column: number; depth: number }>();
  let nextColumn = 0;
  const place = (brand: BrandRead, depth: number): number => {
    placed.set(brand.id, { column: -1, depth });
    const columns = (childrenOf.get(brand.id) ?? [])
      .filter((child) => !placed.has(child.id))
      .map((child) => place(child, depth + 1));
    const column = columns.length > 0 ? (columns[0] + columns[columns.length - 1]) / 2 : nextColumn++;
    placed.set(brand.id, { column, depth });
    return column;
  };
  brands.filter((b) => !b.parentBrandId || !shown.has(b.parentBrandId)).forEach((b) => place(b, 0));
  /* A parent loop has no root, so its brands still get a place. */
  brands.filter((b) => !placed.has(b.id)).forEach((b) => place(b, 0));
  return placed;
}

export function architectureMap(input: {
  brands: readonly BrandRead[];
  cards: readonly BrandCard[];
  roles: readonly BrandRoleRecord[];
  edb: EnterpriseDB;
  /** The company's name, the corporate brand a card's rule can endorse with. */
  corporateName?: string;
}): ArchitectureMapView {
  const { brands, cards, roles, edb, corporateName } = input;
  const placed = placeBrands(brands);
  const links = architectureLinks(brands, cards, corporateName);
  const endorses = links.filter((l) => l.from === CORPORATE_ID).length;
  /* The corporate brand takes the top row, so every brand moves one row down. */
  const top = endorses > 0 ? 1 : 0;
  const nodes = brands.map((brand): MapNode => {
    const card = cards.find((c) => c.brandId === brand.id);
    const role = roles.find((r) => r.brandId === brand.id)?.role ?? '';
    const at = placed.get(brand.id) ?? { column: 0, depth: 0 };
    return {
      brandId: brand.id,
      name: brand.name,
      cardId: card?.id ?? '',
      roleLabel: role || 'No role',
      businessModel: businessModelOf(brand.id, edb),
      status: card?.status ?? 'No card',
      orphan: orphanGap(brand, role, {
        endorserId: endorserOf(brand, card?.endorsementRule ?? '', brands),
        status: card?.status,
      }),
      x: MAP_PAD + at.column * (NODE_WIDTH + GAP_X),
      y: MAP_PAD + (at.depth + top) * (NODE_HEIGHT + GAP_Y),
    };
  });
  const right = Math.max(0, ...nodes.map((n) => n.x + NODE_WIDTH));
  const bottom = Math.max(0, ...nodes.map((n) => n.y + NODE_HEIGHT));
  const corporate: CorporateNode | undefined = top
    ? { id: CORPORATE_ID, name: corporateName as string, endorses, x: Math.max(MAP_PAD, (right + MAP_PAD - NODE_WIDTH) / 2), y: MAP_PAD }
    : undefined;
  return {
    nodes,
    ...(corporate ? { corporate } : {}),
    links,
    width: right + MAP_PAD,
    /* Room below the last row for an arc between two brands on one row. */
    height: bottom + MAP_PAD + 40,
  };
}

/* ------------------------------------------------------------------ */
/* FR-4.1.03 Model selector                                            */
/* ------------------------------------------------------------------ */

export interface CardImpact {
  cardId: string;
  brandId: string;
  reasons: string[];
}

export interface PortfolioContext {
  cards: readonly BrandCard[];
  roles: readonly BrandRoleRecord[];
}

function modelMismatch(model: ArchitectureModel, rule: string, role: string): string | null {
  const kind = endorsementKind(rule);
  if (kind === 'unset') return 'It has no endorsement rule, and every model needs one.';
  if (role === 'Master brand') return null;
  if (model === 'Branded house' && kind !== 'endorsed') {
    return 'Its rule does not carry the master brand, which a branded house needs.';
  }
  if (model === 'House of brands' && kind !== 'standalone') {
    return 'Its rule leans on another brand, but a house of brands lets each one stand alone.';
  }
  return null;
}

const NO_ROLE_REASON = 'It has no brand role.';

/** FR-4.1.03. The live cards in a portfolio that do not yet fit a model. */
export function cardsNeedingUpdate(
  portfolio: Pick<PortfolioModel, 'brandIds'>,
  model: ArchitectureModel,
  context: PortfolioContext,
): CardImpact[] {
  return portfolio.brandIds.flatMap((brandId) => {
    const card = context.cards.find((c) => c.brandId === brandId);
    if (!card || card.status === 'Retired') return [];
    const role = context.roles.find((r) => r.brandId === brandId)?.role ?? '';
    const mismatch = modelMismatch(model, card.endorsementRule, role);
    const reasons = [...(role ? [] : [NO_ROLE_REASON]), ...(mismatch ? [mismatch] : [])];
    return reasons.length > 0 ? [{ cardId: card.id, brandId, reasons }] : [];
  });
}

export interface ModelChangeDraft {
  toModel: ArchitectureModel;
  reason: string;
  approverStakeholderId: string;
}

/** FR-4.1.03. A change is not saved without its reason and a named CEO approver. */
export function validateModelChange(
  draft: ModelChangeDraft,
  portfolio: Pick<PortfolioModel, 'model'>,
  stakeholders: readonly Pick<Stakeholder, 'id' | 'role'>[],
): FieldErrors {
  const errors: FieldErrors = {};
  if (draft.toModel === portfolio.model) errors.toModel = 'Choose a different model to log a change.';
  if (!draft.reason.trim()) errors.reason = 'Give the reason for this change.';
  if (!stakeholders.some((s) => s.id === draft.approverStakeholderId && s.role === CEO_ROLE)) {
    errors.approverStakeholderId = `Name the approver, who holds the ${CEO_ROLE} role.`;
  }
  return errors;
}

/** The log entry, and the entries it replaces. Going back to the published model needs no approval. */
export function applyModelChange(input: {
  draft: ModelChangeDraft;
  portfolio: PortfolioModel;
  working: ArchitectureVersion;
  published?: ArchitectureVersion;
  log: readonly ModelChange[];
  actorId: string;
  on: string;
  context: PortfolioContext;
}): { entry: Omit<ModelChange, 'id'>; portfolios: PortfolioModel[]; supersededIds: string[] } {
  const { draft, portfolio, working, published, log, actorId, on, context } = input;
  const publishedModel = published?.portfolios.find((p) => p.id === portfolio.id)?.model;
  return {
    entry: {
      versionId: working.id,
      portfolioId: portfolio.id,
      portfolioName: portfolio.name,
      fromModel: portfolio.model,
      toModel: draft.toModel,
      reason: draft.reason.trim(),
      approverStakeholderId: draft.approverStakeholderId,
      requestedByStakeholderId: actorId,
      requestedOn: on,
      affectedCardIds: cardsNeedingUpdate(portfolio, draft.toModel, context).map((c) => c.cardId),
      status: draft.toModel === publishedModel ? 'Reverted' : 'Awaiting approval',
    },
    portfolios: working.portfolios.map((p) => (p.id === portfolio.id ? { ...p, model: draft.toModel } : p)),
    supersededIds: log
      .filter((c) => c.versionId === working.id && c.portfolioId === portfolio.id && c.status === 'Awaiting approval')
      .map((c) => c.id),
  };
}

/* ------------------------------------------------------------------ */
/* FR-4.1.04 Naming check                                              */
/* ------------------------------------------------------------------ */

/**
 * Conflict is the spec's block. Review also waits, because legal has not finished,
 * and approving under an open review would pre-empt its answer.
 */
export function namingApprovalBlocker(request: Pick<NamingRequest, 'status' | 'approvedOn'>): string | undefined {
  if (request.approvedOn) return 'This name is already approved.';
  if (request.status === 'Conflict') return 'A name in conflict cannot be approved.';
  if (request.status === 'Review') return 'Legal is still reviewing this name.';
  return undefined;
}

/** Legal's status change. A name that stops being clear loses any approval it held. */
export function namingStatusPatch(status: NamingStatus, actorId: string, on: string): Partial<NamingRequest> {
  return {
    status,
    reviewedByStakeholderId: actorId,
    reviewedOn: on,
    ...(status === 'Clear' ? {} : { approvedByStakeholderId: undefined, approvedOn: undefined }),
  };
}

export interface NamingDraft {
  proposedName: string;
  category: string;
  brandId: string;
  trademarkResult: string;
}

export const emptyNamingDraft = (brandId = ''): NamingDraft => ({
  proposedName: '',
  category: '',
  brandId,
  trademarkResult: '',
});

export function validateNamingDraft(draft: NamingDraft): FieldErrors {
  return {
    proposedName: draft.proposedName.trim() ? undefined : 'Enter the proposed name.',
    category: draft.category.trim() ? undefined : 'Enter the category.',
    brandId: draft.brandId ? undefined : 'Choose the brand this name is for.',
    trademarkResult: draft.trademarkResult.trim() ? undefined : 'Record the result of the trademark search.',
  };
}

/** A new request waits on legal, so it always starts in review. */
export function namingFromDraft(draft: NamingDraft, actorId: string, on: string): Omit<NamingRequest, 'id'> {
  return {
    proposedName: draft.proposedName.trim(),
    category: draft.category.trim(),
    brandId: draft.brandId,
    trademarkResult: draft.trademarkResult.trim(),
    status: 'Review',
    requestedByStakeholderId: actorId,
    requestedOn: on,
  };
}

/* XC-001 (U-50). A new naming request reaches Legal's bell, and an approved name its requester's. */
export const NAMING_NOTICE_PREFIX = 'NTF-NMG-';

type NamingPerson = Pick<Stakeholder, 'id' | 'role' | 'brandIds'>;

const namingBell = (id: string, to: string, brandId: string, message: string, at: string): Notification => ({
  id, recipientStakeholderId: to, notifKind: 'assignment', subjectEntity: 'Brand', subjectId: brandId,
  message, read: false, at, createdAt: at, updatedAt: at,
});

/** "Naming request NMG-004 '<name>' (<brand>) from <requester> is waiting on your trademark check.", to Legal on the brand. */
export function namingRequestNotices(input: {
  requestId: string;
  request: Pick<NamingRequest, 'proposedName' | 'brandId' | 'requestedByStakeholderId' | 'requestedOn'>;
  brandName: string;
  requesterName: string;
  people: readonly NamingPerson[];
}): Notification[] {
  const { requestId, request, brandName, requesterName, people } = input;
  const legal = people
    .filter((p) => p.role === LEGAL_ROLE && (p.brandIds.length === 0 || p.brandIds.includes(request.brandId)))
    .map((p) => p.id)
    .filter((id) => id !== request.requestedByStakeholderId);
  return [...new Set(legal)].map((to) =>
    namingBell(
      `${NAMING_NOTICE_PREFIX}ASK-${requestId}-${to}`, to, request.brandId,
      `Naming request ${requestId} '${request.proposedName}' (${brandName}) from ${requesterName} is waiting on your trademark check.`,
      request.requestedOn,
    ));
}

/** The chain table's line to the requester: "Your name request '<name>' was approved by <CMO> on <date>." */
export function namingApprovedNotices(
  request: Pick<NamingRequest, 'id' | 'proposedName' | 'brandId' | 'requestedByStakeholderId'>,
  approver: { id: string; name: string },
  at: string,
): Notification[] {
  const to = request.requestedByStakeholderId;
  if (!to || to === approver.id) return [];
  return [namingBell(
    `${NAMING_NOTICE_PREFIX}OK-${request.id}-${to}`, to, request.brandId,
    `Your name request '${request.proposedName}' was approved by ${approver.name} on ${fmtDate(at)}.`,
    at,
  )];
}

/* ------------------------------------------------------------------ */
/* FR-4.1.05 Approval                                                  */
/* ------------------------------------------------------------------ */

const newestFirst = (versions: readonly ArchitectureVersion[]): ArchitectureVersion[] =>
  [...versions].sort((a, b) => b.version - a.version);

/** The version on the Rulebook: the newest approved one. */
export function publishedVersion(versions: readonly ArchitectureVersion[]): ArchitectureVersion | undefined {
  return newestFirst(versions).find((v) => v.status === 'Approved');
}

/**
 * RULE-001. What the Rulebook says about a published version: every brand on the map it
 * covers, naming those the version gives no role, and its summary only when the change the
 * summary names is in that version (a summary naming a brand the version leaves out is hidden).
 */
export function publishedCoverage(
  version: Pick<ArchitectureVersion, 'roles' | 'summary'>,
  brands: readonly Pick<Brand, 'id' | 'name'>[],
): { coverage: string; summary?: string } {
  const placed = new Set(version.roles.filter((r) => r.role).map((r) => r.brandId));
  const missing = brands.filter((b) => !placed.has(b.id));
  const count = `${brands.length} ${brands.length === 1 ? 'brand' : 'brands'}`;
  const coverage = missing.length > 0
    ? `covering ${count} (${missing.length} without a role: ${missing.map((b) => b.name).join(', ')})`
    : `covering ${count}`;
  const summary = version.summary.trim();
  const namesMissing = missing.some((b) => summary.includes(b.name));
  return { coverage, ...(summary && !namesMissing ? { summary } : {}) };
}

/** The one open version, if any. */
export function workingVersion(versions: readonly ArchitectureVersion[]): ArchitectureVersion | undefined {
  return newestFirst(versions).find((v) => !v.locked);
}

/** Why this version cannot change. Nothing writes to a version without asking this first. */
export function versionEditError(version: Pick<ArchitectureVersion, 'version' | 'status' | 'locked'>): string | undefined {
  if (version.locked) return `Version ${version.version} is locked. Create a new version to change it.`;
  if (version.status === 'In approval') return `Version ${version.version} is in approval. Return it to draft to change it.`;
  return undefined;
}

/** Why brand cards, roles and models cannot change right now. */
export function architectureLockReason(versions: readonly ArchitectureVersion[]): string | undefined {
  const version = workingVersion(versions) ?? newestFirst(versions)[0];
  return version ? versionEditError(version) : 'Create a version to start.';
}

export function createNextVersion(
  versions: readonly ArchitectureVersion[],
  actorId: string,
  on: string,
): { version?: Omit<ArchitectureVersion, 'id'>; error?: string } {
  const open = workingVersion(versions);
  if (open) return { error: `Version ${open.version} is already open, so work there.` };
  const base = publishedVersion(versions);
  const number = Math.max(0, ...versions.map((v) => v.version)) + 1;
  return {
    version: {
      version: number,
      status: 'Draft',
      locked: false,
      summary: '',
      portfolios: base?.portfolios ?? [],
      signOffs: [],
      cards: [],
      roles: [],
      createdByStakeholderId: actorId,
      createdOn: on,
    },
  };
}

/** The portfolios whose model differs from the published version. */
export function changedPortfolios(
  working: Pick<ArchitectureVersion, 'portfolios'>,
  published?: Pick<ArchitectureVersion, 'portfolios'>,
): PortfolioModel[] {
  return working.portfolios.filter(
    (p) => published?.portfolios.find((old) => old.id === p.id)?.model !== p.model,
  );
}

/**
 * FR-4.1.05 and the document: the CMO and the VP of Brand always sign. The CEO, a role
 * outside the document, signs as well when a model has changed, as the spec has it.
 */
export function requiredGates(
  working: Pick<ArchitectureVersion, 'portfolios'>,
  published?: Pick<ArchitectureVersion, 'portfolios'>,
): SignOffGate[] {
  return changedPortfolios(working, published).length > 0 ? ['CMO', 'VP of Brand', 'CEO'] : ['CMO', 'VP of Brand'];
}

export const GATE_ROLE: Record<SignOffGate, AppRole> = { CMO: CMO_ROLE, 'VP of Brand': STRUCTURE_VP_BRAND_ROLE, CEO: CEO_ROLE };

export function signOffBlocker(
  version: ArchitectureVersion,
  gate: SignOffGate,
  actorRole: AppRole,
  required: readonly SignOffGate[],
  actorId = '',
  openItems: readonly ApprovalItem[] = [],
): string | undefined {
  if (version.locked) return `Version ${version.version} is already locked.`;
  if (!required.includes(gate)) return `No model changed, so the ${gate} does not sign this version.`;
  if (actorRole !== GATE_ROLE[gate]) return `Only the ${gate} can sign here.`;
  if (version.signOffs.some((s) => s.gate === gate)) return `The ${gate} has already signed.`;
  /* Two approvers means two people, so nobody fills a second gate. */
  if (actorId !== '' && version.signOffs.some((s) => s.stakeholderId === actorId)) return 'You have already signed this version.';
  /* ARCH-001: a signature vouches for the architecture, so its open items are resolved first. */
  return approvalBlockReason(openItems);
}

/** Only approved cards are published, with the roles of those brands. */
export function snapshotForVersion(
  cards: readonly BrandCard[],
  roles: readonly BrandRoleRecord[],
): Pick<ArchitectureVersion, 'cards' | 'roles'> {
  const approved = cards.filter((c) => c.status === 'Approved');
  const brandIds = new Set(approved.map((c) => c.brandId));
  return { cards: approved, roles: roles.filter((r) => brandIds.has(r.brandId)) };
}

/** One step: the last signature locks the version and publishes it. */
export function signOffPatch(input: {
  version: ArchitectureVersion;
  gate: SignOffGate;
  actorId: string;
  on: string;
  required: readonly SignOffGate[];
  cards: readonly BrandCard[];
  roles: readonly BrandRoleRecord[];
}): Partial<ArchitectureVersion> {
  const { version, gate, actorId, on, required, cards, roles } = input;
  const signOffs = [...version.signOffs, { gate, stakeholderId: actorId, signedOn: on }];
  const complete = required.every((g) => signOffs.some((s) => s.gate === g));
  if (!complete) return { signOffs, status: 'In approval' };
  return {
    signOffs,
    status: 'Approved',
    locked: true,
    approvedOn: on,
    publishedOn: on,
    ...snapshotForVersion(cards, roles),
  };
}

/** Sign-offs vouch for what was read, so a version going back to draft loses them. */
export const returnToDraftPatch = (): Partial<ArchitectureVersion> => ({ status: 'Draft', signOffs: [] });

/** What approving the version settles in the log. The CEO who signed is the approver on record. */
export function settledChanges(
  log: readonly ModelChange[],
  version: Pick<ArchitectureVersion, 'id' | 'signOffs'>,
  on: string,
): { id: string; patch: Partial<ModelChange> }[] {
  const ceo = version.signOffs.find((s) => s.gate === 'CEO');
  return log
    .filter((c) => c.versionId === version.id && c.status === 'Awaiting approval')
    .map((c) => ({
      id: c.id,
      patch: {
        status: 'Approved',
        approvedOn: on,
        approverStakeholderId: ceo?.stakeholderId ?? c.approverStakeholderId,
      },
    }));
}

const cardFacts = (card: BrandCard): string =>
  JSON.stringify([
    card.job, card.targetSegmentId, card.endorsementRule, card.positioningId ?? '', card.ownerStakeholderId,
  ]);

/** What the approver is signing: the model moves and the card changes since the published version. */
export function versionChanges(input: {
  working: ArchitectureVersion;
  published?: ArchitectureVersion;
  cards: readonly BrandCard[];
  brandName: (id: string) => string;
}): string[] {
  const { working, published, cards, brandName } = input;
  const models = changedPortfolios(working, published).map((p) => {
    const old = published?.portfolios.find((o) => o.id === p.id)?.model;
    return `${p.name}: ${old ?? 'no model'} to ${p.model}`;
  });
  const before = new Map((published?.cards ?? []).map((c) => [c.id, c]));
  const live = cards.filter((c) => c.status === 'Approved');
  const added = live.filter((c) => !before.has(c.id)).map((c) => `${brandName(c.brandId)} card added`);
  const edited = live
    .filter((c) => before.has(c.id) && cardFacts(before.get(c.id) as BrandCard) !== cardFacts(c))
    .map((c) => `${brandName(c.brandId)} card changed`);
  const liveIds = new Set(live.map((c) => c.id));
  const dropped = [...before.values()].filter((c) => !liveIds.has(c.id)).map((c) => `${brandName(c.brandId)} card removed`);
  return [...models, ...added, ...edited, ...dropped];
}

export interface ApprovalInput {
  working: Pick<ArchitectureVersion, 'portfolios'>;
  cards: readonly BrandCard[];
  roles: readonly BrandRoleRecord[];
  brands: readonly BrandRead[];
  brandName: (id: string) => string;
}

/** One thing wrong with the architecture being signed, and what resolves it. */
export interface ApprovalItem {
  brandId: string;
  text: string;
  /** The steps that resolve it, each a short instruction. */
  fixes: string[];
}

const ORPHAN_FIX: Record<OrphanGap, string> = {
  'No parent or role': 'a brand role and a parent or endorser',
  'No role': 'a brand role',
  'No parent': 'a parent or endorser',
};

/**
 * ARCH-001. What has to be resolved before anyone signs: a brand the architecture
 * gives no place, or a live card that does not fit its portfolio's model. Signing
 * would publish either one to the Rulebook.
 */
export function approvalOpenItems(input: ApprovalInput): ApprovalItem[] {
  const { working, cards, roles, brands, brandName } = input;
  const orphans = brands.flatMap((brand): ApprovalItem[] => {
    const card = cards.find((c) => c.brandId === brand.id);
    const gap = orphanGap(brand, roles.find((r) => r.brandId === brand.id)?.role ?? '', {
      endorserId: endorserOf(brand, card?.endorsementRule ?? '', brands),
      status: card?.status,
    });
    if (!gap) return [];
    return [{ brandId: brand.id, text: `${brand.name} is an orphan: ${gap.toLowerCase()}.`, fixes: [`give ${brand.name} ${ORPHAN_FIX[gap]}`] }];
  });
  const unaligned = working.portfolios.flatMap((p) =>
    cardsNeedingUpdate(p, p.model, { cards, roles }).map((i): ApprovalItem => {
      const name = brandName(i.brandId);
      const noRole = i.reasons.includes(NO_ROLE_REASON);
      const misfit = i.reasons.some((r) => r !== NO_ROLE_REASON);
      const fixes = [
        ...(noRole ? [`give ${name} a brand role`] : []),
        ...(misfit ? [`make the endorsement rule of ${name} fit the ${p.model.toLowerCase()} model`] : []),
      ];
      return { brandId: i.brandId, text: `${name} does not fit ${p.name}: ${i.reasons.join(' ')}`, fixes };
    }),
  );
  return [...orphans, ...unaligned];
}

/**
 * ARCH-001. Why no gate can sign yet, or undefined once nothing is open. One step can
 * settle two items (a role clears the orphan and the misfit), so a step that another
 * already covers is not named twice.
 */
export function approvalBlockReason(items: readonly Pick<ApprovalItem, 'fixes'>[]): string | undefined {
  if (items.length === 0) return undefined;
  const unique = [...new Set(items.flatMap((i) => i.fixes))];
  const fixes = unique.filter((fix) => !unique.some((other) => other !== fix && other.startsWith(fix)));
  return `Resolve ${items.length} open ${items.length === 1 ? 'item' : 'items'} before signing: ${fixes.join('; ')}.`;
}

/**
 * The list the approver reads: the open items, which block signing, then the draft
 * cards, which do not, since a draft is simply left out of the published version.
 */
export function approvalWarnings(input: ApprovalInput): string[] {
  const drafts = input.cards
    .filter((c) => c.status === 'Draft')
    .map((c) => `${input.brandName(c.brandId)} card is a draft, so it will not be published.`);
  return [...approvalOpenItems(input).map((i) => i.text), ...drafts];
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

const isoDaysAgo = (days: number): string => new Date(DEMO_NOW_MS - days * 86_400_000).toISOString();

function stakeholderFor(db: SeedDB, role: AppRole): string {
  return db.stakeholders.find((s) => s.role === role)?.id ?? db.stakeholders[0].id;
}

/* B2B runs endorsed brands and B2C runs product brands, as the spec's scenarios describe. */
const CHILD_ROLE: Record<BusinessModel, BrandRoleKind> = {
  B2B: 'Endorsed brand',
  B2C: 'Product brand',
  mixed: 'Sub-brand',
};

function seededRole(brand: Brand, index: number, model: BusinessModel): BrandRoleKind {
  if (brand.parentBrandId) return CHILD_ROLE[model];
  return index === 0 ? 'Master brand' : 'Product brand';
}

function buildRoles(db: SeedDB, edb: EnterpriseDB, market: BrandMarketSeed, pack: DemoPackId): BrandRoleRecord[] {
  return db.brands.map((brand, index) => {
    /* ARCH-002, ARCH-003 (Meridian): five product brands, each with its own personas. */
    const authored = pack === 'cpg' ? authoredBrandPersonaIds(db, brand.id) : undefined;
    if (authored) return { id: `BRL-${brand.id}`, brandId: brand.id, role: 'Product brand', personaIds: authored };
    const card = market.brandCards.find((c) => c.brandId === brand.id);
    /* The incomplete card's brand has no role either, so the orphan badge has a case. */
    const incomplete = !card?.ownerStakeholderId;
    const model = businessModelOf(brand.id, edb);
    const personaIds = market.personas
      .filter((p) => p.behaviour.some((b) => b.brandId === brand.id) && (model === 'mixed' || p.businessModel === model))
      .map((p) => p.id);
    const segment = market.targetSegments.find((s) => s.id === card?.targetSegmentId);
    return {
      id: `BRL-${brand.id}`,
      brandId: brand.id,
      role: incomplete ? '' : seededRole(brand, index, model),
      personaIds: incomplete ? [] : personaIds.length > 0 ? personaIds : (segment?.personaIds ?? []),
    };
  });
}

/* B2B leads with the group name, and consumer lines mix endorsed and standalone brands. */
const SEEDED_MODEL: Record<BusinessModel, ArchitectureModel> = { B2B: 'Branded house', B2C: 'Hybrid', mixed: 'Hybrid' };

function buildPortfolios(db: SeedDB, edb: EnterpriseDB, pack: DemoPackId): PortfolioModel[] {
  /* ARCH-002 (Meridian): a consumer portfolio per business unit, endorsed by the group name. */
  if (pack === 'cpg') {
    return CPG_PORTFOLIOS.map((p) => ({ ...p, brandIds: [...p.brandIds], businessModel: 'B2C', model: 'Hybrid' }));
  }
  const tags: BusinessModel[] = ['B2B', 'B2C', 'mixed'];
  return tags.flatMap((tag) => {
    const brandIds = db.brands.filter((b) => businessModelOf(b.id, edb) === tag).map((b) => b.id);
    if (brandIds.length === 0) return [];
    const name = `${tag === 'mixed' ? 'Mixed' : tag} portfolio`;
    return [{ id: `PFM-${tag}`, name, businessModel: tag, model: SEEDED_MODEL[tag], brandIds }];
  });
}

function buildVersions(
  db: SeedDB,
  market: BrandMarketSeed,
  roles: BrandRoleRecord[],
  portfolios: PortfolioModel[],
  moved: PortfolioModel,
  pack: DemoPackId,
): ArchitectureVersion[] {
  const cmo = stakeholderFor(db, CMO_ROLE);
  const ceo = stakeholderFor(db, CEO_ROLE);
  const vpBrand = stakeholderFor(db, VP_BRAND_ROLE);
  /* RULE-001: where a pack names its newest brand, the published versions predate it, and
     the open one is the version that brings it in. */
  const newest = db.brands.find((b) => b.id === NEWEST_BRAND_OF[pack]);
  const snapshot = snapshotForVersion(market.brandCards.filter((c) => c.brandId !== newest?.id), roles);
  const movedSummary = pack === 'cpg' ? `${moved.name} moved to an endorsed brand model.` : `${moved.name} moved to ${moved.model}.`;
  const approved = (id: string, version: number, summary: string, days: number, models: PortfolioModel[]): ArchitectureVersion => ({
    id,
    version,
    status: 'Approved',
    locked: true,
    summary,
    portfolios: models,
    signOffs: [
      { gate: 'CMO', stakeholderId: cmo, signedOn: isoDaysAgo(days + 1) },
      { gate: 'CEO', stakeholderId: ceo, signedOn: isoDaysAgo(days) },
    ],
    ...snapshot,
    createdByStakeholderId: vpBrand,
    createdOn: isoDaysAgo(days + 14),
    approvedOn: isoDaysAgo(days),
    publishedOn: isoDaysAgo(days),
  });
  return [
    approved(
      'ARV-001',
      1,
      `First recorded architecture for ${db.org.name}.`,
      420,
      portfolios.map((p) => (p.id === moved.id ? { ...p, model: 'House of brands' } : p)),
    ),
    approved('ARV-002', 2, movedSummary, 120, portfolios),
    {
      id: 'ARV-003',
      version: 3,
      status: 'Draft',
      locked: false,
      summary: newest ? `Bring ${newest.name} into the architecture.` : 'Bring the newest brand into the architecture.',
      portfolios,
      signOffs: [],
      cards: [],
      roles: [],
      createdByStakeholderId: vpBrand,
      createdOn: isoDaysAgo(6),
    },
  ];
}

function buildModelChanges(db: SeedDB, moved: PortfolioModel): ModelChange[] {
  return [
    {
      id: 'MCH-001',
      versionId: 'ARV-002',
      portfolioId: moved.id,
      portfolioName: moved.name,
      fromModel: 'House of brands',
      toModel: moved.model,
      reason: moved.id === 'PFM-HC'
        ? `${moved.name} shoppers look for the ${db.org.name} name on pack backs.`
        : `Customers in the ${moved.name} look for the ${db.org.name} name on formal communications.`,
      approverStakeholderId: stakeholderFor(db, CEO_ROLE),
      requestedByStakeholderId: stakeholderFor(db, VP_BRAND_ROLE),
      requestedOn: isoDaysAgo(134),
      affectedCardIds: moved.brandIds.map((id) => `BCD-${id}`),
      status: 'Approved',
      approvedOn: isoDaysAgo(120),
    },
  ];
}

function buildNaming(db: SeedDB, edb: EnterpriseDB): NamingRequest[] {
  const lines = edb.productLines;
  const vpBrand = stakeholderFor(db, VP_BRAND_ROLE);
  const legal = stakeholderFor(db, LEGAL_ROLE);
  const nameOf = (brandId: string): string => db.brands.find((b) => b.id === brandId)?.name ?? db.org.name;
  const seeded: { status: NamingStatus; suffix: string; result: string; days: number; line: (typeof lines)[number] }[] = [
    { status: 'Clear', suffix: 'Select', result: 'No matching marks in the searched classes.', days: 30, line: lines[0] },
    { status: 'Conflict', suffix: 'Prime', result: 'An identical mark is registered to a third party in this class.', days: 18, line: lines[Math.floor(lines.length / 2)] },
    { status: 'Review', suffix: 'One', result: 'A similar mark exists in two markets, so legal is reading the filings.', days: 4, line: lines[lines.length - 1] },
  ];
  return seeded.map(({ status, suffix, result, days, line }, index) => ({
    id: `NMG-00${index + 1}`,
    proposedName: `${nameOf(line.brandId)} ${suffix}`,
    category: line.name,
    brandId: line.brandId,
    trademarkResult: result,
    status,
    requestedByStakeholderId: vpBrand,
    requestedOn: isoDaysAgo(days),
    ...(status === 'Review' ? {} : { reviewedByStakeholderId: legal, reviewedOn: isoDaysAgo(days - 2) }),
  }));
}

const cache = new Map<DemoPackId, ArchitectureSeed>();

export function getArchitectureSeed(pack: DemoPackId = activeDemoPackId()): ArchitectureSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const market = getBrandMarketSeed(pack);
  const roles = buildRoles(db, edb, market, pack);
  const portfolios = buildPortfolios(db, edb, pack);
  /* The change on record lands on the consumer side where a pack has one (Meridian: Home Care). */
  const moved = portfolios.find((p) => p.businessModel === 'B2C') ?? portfolios[0];
  const built: ArchitectureSeed = {
    roles,
    versions: buildVersions(db, market, roles, portfolios, moved, pack),
    modelChanges: buildModelChanges(db, moved),
    naming: buildNaming(db, edb),
  };
  cache.set(pack, built);
  return built;
}
