/**
 * M4.1 Brand Architecture: each FR's acceptance check, proved on every pack, then
 * again through the mounted page where the check is a block.
 */

import { createElement as h, useEffect, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import {
  ARCHITECTURE_COLLECTIONS,
  ARCHITECTURE_MODELS,
  CEO_ROLE,
  CMO_ROLE,
  ENDORSEMENT_PRESETS,
  GATE_ROLE,
  LEGAL_ROLE,
  MODEL_DESCRIPTIONS,
  NAMING_STATUSES,
  VP_BRAND_ROLE,
  applyModelChange,
  approvalBlockReason,
  approvalOpenItems,
  approvalWarnings,
  architectureLinks,
  architectureLockReason,
  architectureMap,
  canApproveCard,
  canApproveName,
  canEditArchitecture,
  canReturnToDraft,
  canSetNamingStatus,
  cardApprovalBlockers,
  cardsNeedingUpdate,
  changedPortfolios,
  createNextVersion,
  draftFromCard,
  emptyNamingDraft,
  endorsementKind,
  endorserOf,
  getArchitectureSeed,
  hasErrors,
  inBrandScope,
  namingApprovalBlocker,
  namingFromDraft,
  namingStatusPatch,
  orphanGap,
  ownerOptions,
  positioningOptions,
  publishedVersion,
  requiredGates,
  returnToDraftPatch,
  settledChanges,
  signOffBlocker,
  signOffPatch,
  snapshotForVersion,
  targetSegmentOptions,
  validateCardDraft,
  validateModelChange,
  validateNamingDraft,
  versionChanges,
  versionEditError,
  workingVersion,
  type ArchitectureVersion,
  type BrandRoleRecord,
  type ModelChange,
  type NamingRequest,
  type PortfolioModel,
} from '@/data/enterprise/architecture';
import {
  BRAND_COLLECTIONS,
  getBrandMarketSeed,
  type BrandCard,
  type TargetSegment,
} from '@/data/enterprise/brandMarket';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import { RoleProvider, useRole, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import ArchitecturePage from '@/pages/ArchitecturePage';
import { useCollection, type Collection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';
import { settleOpenItems } from './sweep/architecture';
import { holdEveryBrand } from './sweep/grants';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;
const NOW = DEMO_NOW_ISO;

const incompleteCard = (cards: BrandCard[]): BrandCard => cards.find((c) => !c.ownerStakeholderId) as BrandCard;

describe.each(PACKS)('M4.1 seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const market = getBrandMarketSeed(pack);
  const seed = getArchitectureSeed(pack);
  const incomplete = incompleteCard(market.brandCards);
  const context = { segments: market.targetSegments, stakeholders: db.stakeholders };
  const map = architectureMap({ brands: db.brands, cards: market.brandCards, roles: seed.roles, edb });

  it('memoises the seed, so a collection keeps a stable reference', () => {
    expect(getArchitectureSeed(pack)).toBe(seed);
  });

  it('gives every brand a role record whose personas resolve', () => {
    expect(seed.roles.map((r) => r.brandId).sort()).toEqual(db.brands.map((b) => b.id).sort());
    const personaIds = new Set(market.personas.map((p) => p.id));
    for (const record of seed.roles) {
      expect(record.id).toBe(`BRL-${record.brandId}`);
      for (const id of record.personaIds) expect(personaIds.has(id)).toBe(true);
      if (record.brandId !== incomplete.brandId) {
        expect(record.role).not.toBe('');
        expect(record.personaIds.length).toBeGreaterThan(0);
      }
    }
  });

  it('runs endorsed brands for B2B and product brands for B2C', () => {
    const child = db.brands.filter((b) => b.parentBrandId && b.id !== incomplete.brandId);
    expect(child.length).toBeGreaterThan(0);
    for (const brand of child) {
      const expected = { B2B: 'Endorsed brand', B2C: 'Product brand', mixed: 'Sub-brand' }[businessModelOf(brand.id, edb)];
      expect(seed.roles.find((r) => r.brandId === brand.id)?.role).toBe(expected);
    }
  });

  it('FR-4.1.01 draws a node per brand and both kinds of line', () => {
    expect(map.nodes.map((n) => n.brandId).sort()).toEqual(db.brands.map((b) => b.id).sort());
    expect(new Set(map.links.map((l) => l.kind))).toEqual(new Set(['sub-brand', 'endorsement']));
    const ids = new Set(db.brands.map((b) => b.id));
    for (const link of map.links) expect(ids.has(link.from) && ids.has(link.to)).toBe(true);
    const spots = map.nodes.map((n) => `${n.x}:${n.y}`);
    expect(new Set(spots).size).toBe(spots.length);
    for (const node of map.nodes) {
      expect(node.x).toBeLessThan(map.width);
      expect(node.y).toBeLessThan(map.height);
      expect(node.cardId).toBe(`BCD-${node.brandId}`);
      expect(node.businessModel).toBe(businessModelOf(node.brandId, edb));
    }
  });

  it('FR-4.1.01 flags exactly the incomplete card’s brand as the orphan', () => {
    expect(map.nodes.filter((n) => n.orphan).map((n) => n.brandId)).toEqual([incomplete.brandId]);
  });

  it('FR-4.1.02 seeds one card that cannot be approved, and fixing it clears the block', () => {
    expect(market.brandCards.filter((c) => cardApprovalBlockers(c, context).length > 0)).toEqual([incomplete]);
    const options = targetSegmentOptions(incomplete.brandId, market.targetSegments);
    expect(options.length).toBeGreaterThan(0);
    const fixed = { targetSegmentId: options[0].id, ownerStakeholderId: ownerOptions(db.stakeholders)[0].id };
    expect(cardApprovalBlockers(fixed, context)).toEqual([]);
  });

  it('holds several brand models, each tagged, covering every brand once', () => {
    const portfolios = (seed.versions.at(-1) as ArchitectureVersion).portfolios;
    expect(portfolios.length).toBeGreaterThanOrEqual(2);
    expect(portfolios.flatMap((p) => p.brandIds).sort()).toEqual(db.brands.map((b) => b.id).sort());
    expect(new Set(portfolios.map((p) => p.model)).size).toBeGreaterThanOrEqual(2);
    for (const portfolio of portfolios) {
      for (const id of portfolio.brandIds) expect(businessModelOf(id, edb)).toBe(portfolio.businessModel);
    }
  });

  it('FR-4.1.03 only the incomplete card is out of line with the seeded models', () => {
    const working = workingVersion(seed.versions) as ArchitectureVersion;
    const impacts = working.portfolios.flatMap((p) => cardsNeedingUpdate(p, p.model, { cards: market.brandCards, roles: seed.roles }));
    expect(impacts.map((i) => i.brandId)).toEqual([incomplete.brandId]);
  });

  it('FR-4.1.03 logs the seeded model change with an approver and a reason', () => {
    expect(seed.modelChanges.length).toBeGreaterThan(0);
    for (const change of seed.modelChanges) {
      expect(change.reason).not.toBe('');
      expect(db.stakeholders.find((s) => s.id === change.approverStakeholderId)?.role).toBe(CEO_ROLE);
      const version = seed.versions.find((v) => v.id === change.versionId);
      expect(version?.portfolios.find((p) => p.id === change.portfolioId)?.model).toBe(change.toModel);
    }
  });

  it('FR-4.1.04 seeds one request in each status, written in the pack’s words', () => {
    expect(seed.naming.map((r) => r.status).sort()).toEqual([...NAMING_STATUSES].sort());
    for (const request of seed.naming) {
      expect(db.brands.some((b) => b.id === request.brandId)).toBe(true);
      expect(request.proposedName).toContain(db.brands.find((b) => b.id === request.brandId)?.name);
      expect(edb.productLines.some((l) => l.name === request.category)).toBe(true);
      expect(request.trademarkResult).not.toBe('');
    }
    expect(namingApprovalBlocker(seed.naming.find((r) => r.status === 'Conflict') as NamingRequest)).toBeDefined();
    expect(namingApprovalBlocker(seed.naming.find((r) => r.status === 'Clear') as NamingRequest)).toBeUndefined();
  });

  it('FR-4.1.05 seeds locked history, a published version and one open draft', () => {
    const locked = seed.versions.filter((v) => v.locked);
    expect(locked.length).toBe(2);
    for (const version of locked) {
      expect(version.status).toBe('Approved');
      expect(version.publishedOn).toBeDefined();
      expect(version.signOffs.map((s) => s.gate)).toEqual(['CMO', 'CEO']);
      expect(version.cards.every((c) => c.status === 'Approved')).toBe(true);
    }
    expect(publishedVersion(seed.versions)?.version).toBe(2);
    expect(workingVersion(seed.versions)?.status).toBe('Draft');
    expect(architectureLockReason(seed.versions)).toBeUndefined();
    expect(requiredGates(workingVersion(seed.versions) as ArchitectureVersion, publishedVersion(seed.versions))).toEqual(['CMO', 'VP of Brand']);
  });
});

describe('M4.1 role map', () => {
  it('maps the spec roles to the nearest app role', () => {
    expect([VP_BRAND_ROLE, CMO_ROLE, CEO_ROLE, LEGAL_ROLE]).toEqual([
      'Brand Manager', 'CMO', 'Executive', 'Legal/Compliance Reviewer',
    ]);
  });

  it('gives each role only its spec right', () => {
    const rights = (role: AppRole) => [
      canEditArchitecture(role), canApproveCard(role), canApproveName(role), canSetNamingStatus(role), canReturnToDraft(role),
    ];
    expect(rights('Brand Manager')).toEqual([true, false, false, false, true]);
    expect(rights('CMO')).toEqual([true, true, true, false, true]);
    expect(rights('Executive')).toEqual([false, false, false, false, true]);
    expect(rights('Legal/Compliance Reviewer')).toEqual([false, false, false, true, false]);
    expect(rights('Corporate Comms Manager')).toEqual([false, false, false, false, false]);
    expect(rights('Platform Admin')).toEqual([false, false, false, false, false]);
  });
});

describe('FR-4.1.01 orphan and link rules', () => {
  const brands = [
    { id: 'A', name: 'Atlas' },
    { id: 'B', name: 'Atlas Beta', parentBrandId: 'A' },
    { id: 'C', name: 'Cedar' },
  ];

  it('treats no parent and no role as an orphan', () => {
    expect(orphanGap({}, '')).toBe('No parent or role');
  });

  it('treats a parent with no role as an orphan', () => {
    expect(orphanGap({ parentBrandId: 'A' }, '')).toBe('No role');
  });

  it('treats a role that hangs off nothing as an orphan', () => {
    expect(orphanGap({}, 'Sub-brand')).toBe('No parent');
    expect(orphanGap({}, 'Endorsed brand')).toBe('No parent');
  });

  it('accepts an endorser in place of a parent, and top-level roles alone', () => {
    expect(orphanGap({}, 'Endorsed brand', { endorserId: 'A' })).toBeNull();
    expect(orphanGap({}, 'Master brand')).toBeNull();
    expect(orphanGap({}, 'Product brand')).toBeNull();
    expect(orphanGap({ parentBrandId: 'A' }, 'Sub-brand')).toBeNull();
  });

  it('leaves a retired brand out', () => {
    expect(orphanGap({}, '', { status: 'Retired' })).toBeNull();
  });

  it('reads an endorsement rule', () => {
    expect(endorsementKind('')).toBe('unset');
    expect(endorsementKind(ENDORSEMENT_PRESETS.standalone)).toBe('standalone');
    expect(endorsementKind(ENDORSEMENT_PRESETS.endorsed)).toBe('endorsed');
    expect(endorsementKind('Uses the group logo at launch only.')).toBe('custom');
  });

  it('finds the endorser named in the rule before the parent', () => {
    expect(endorserOf(brands[1], ENDORSEMENT_PRESETS.endorsed, brands)).toBe('A');
    expect(endorserOf(brands[1], 'Endorsed by Cedar at events.', brands)).toBe('C');
    expect(endorserOf(brands[2], 'Endorsed by Atlas Beta at events.', brands)).toBe('B');
    expect(endorserOf(brands[2], ENDORSEMENT_PRESETS.endorsed, brands)).toBeUndefined();
    expect(endorserOf(brands[1], ENDORSEMENT_PRESETS.standalone, brands)).toBeUndefined();
  });

  it('draws a sub-brand line from the parent and an endorsement line from the rule', () => {
    const card = (brandId: string, endorsementRule: string) => ({ brandId, endorsementRule }) as BrandCard;
    const links = architectureLinks(brands, [card('B', ENDORSEMENT_PRESETS.standalone), card('C', 'Endorsed by Atlas on launches.')]);
    expect(links.map((l) => `${l.kind}:${l.from}>${l.to}`)).toEqual(['sub-brand:A>B', 'endorsement:A>C']);
  });

  it('drops a link to a brand outside the shown set', () => {
    expect(architectureLinks([brands[1]], [])).toEqual([]);
  });

  it('places a parent loop rather than losing or hanging on it', () => {
    const loop = [{ id: 'X', name: 'X', parentBrandId: 'Y' }, { id: 'Y', name: 'Y', parentBrandId: 'X' }];
    const view = architectureMap({ brands: loop, cards: [], roles: [], edb: getEnterpriseDB('default') });
    expect(view.nodes).toHaveLength(2);
    expect(view.nodes.every((n) => n.status === 'No card')).toBe(true);
  });

  it('narrows to the scoped brand only', () => {
    expect(inBrandScope('A', undefined)).toBe(true);
    expect(inBrandScope('A', 'A')).toBe(true);
    expect(inBrandScope('B', 'A')).toBe(false);
  });
});

describe('FR-4.1.02 approval rule', () => {
  const segments = [
    { id: 'S1', isTarget: true, brandIds: [] as string[] },
    { id: 'S2', isTarget: false, brandIds: ['A'] },
    { id: 'S3', isTarget: true, brandIds: ['B'] },
  ];
  const context = { segments, stakeholders: [{ id: 'P1' }] };
  const fields = (blockers: { field: string }[]) => blockers.map((b) => b.field);

  it('blocks on a missing target segment and a missing owner', () => {
    expect(fields(cardApprovalBlockers({ targetSegmentId: '', ownerStakeholderId: '' }, context))).toEqual(['targetSegmentId', 'ownerStakeholderId']);
    expect(fields(cardApprovalBlockers({ targetSegmentId: 'S1', ownerStakeholderId: '' }, context))).toEqual(['ownerStakeholderId']);
    expect(fields(cardApprovalBlockers({ targetSegmentId: '', ownerStakeholderId: 'P1' }, context))).toEqual(['targetSegmentId']);
    expect(cardApprovalBlockers({ targetSegmentId: 'S1', ownerStakeholderId: 'P1' }, context)).toEqual([]);
  });

  it('blocks on ids that no longer resolve to a live target', () => {
    expect(fields(cardApprovalBlockers({ targetSegmentId: 'GONE', ownerStakeholderId: 'P1' }, context))).toEqual(['targetSegmentId']);
    expect(fields(cardApprovalBlockers({ targetSegmentId: 'S2', ownerStakeholderId: 'P1' }, context))).toEqual(['targetSegmentId']);
    expect(fields(cardApprovalBlockers({ targetSegmentId: 'S1', ownerStakeholderId: 'GONE' }, context))).toEqual(['ownerStakeholderId']);
  });

  it('offers a brand its own targets and the shared ones, and keeps its current pick', () => {
    expect(targetSegmentOptions('A', segments).map((s) => s.id)).toEqual(['S1']);
    expect(targetSegmentOptions('B', segments).map((s) => s.id)).toEqual(['S1', 'S3']);
    expect(targetSegmentOptions('A', segments, 'S3').map((s) => s.id)).toEqual(['S1', 'S3']);
  });

  it('offers a brand its own positionings', () => {
    const rows = [{ id: 'P1', brandId: 'A' }, { id: 'P2', brandId: 'B' }];
    expect(positioningOptions('A', rows).map((p) => p.id)).toEqual(['P1']);
    expect(positioningOptions('A', rows, 'P2').map((p) => p.id)).toEqual(['P1', 'P2']);
  });

  it('keeps agency users off the owner list', () => {
    const bm = (id: string, extra: object = {}) => ({ id, name: id, role: VP_BRAND_ROLE, brandIds: ['X'], ...extra });
    expect(ownerOptions([bm('B'), bm('A', { agencyId: 'AG' }), bm('C')]).map((s) => s.name)).toEqual(['B', 'C']);
  });

  it('ARCH-004: lists only the Brand Managers who hold the brand, plus the owner on record', () => {
    const people = [
      { id: 'H', name: 'Head', role: VP_BRAND_ROLE, brandIds: ['X', 'Y'] },
      { id: 'BX', name: 'BM X', role: VP_BRAND_ROLE, brandIds: ['X'] },
      { id: 'BY', name: 'BM Y', role: VP_BRAND_ROLE, brandIds: ['Y'] },
      { id: 'S', name: 'Sales', role: 'Sales Rep' as AppRole, brandIds: ['X'] },
    ];
    expect(ownerOptions(people, 'X').map((s) => s.id)).toEqual(['BX', 'H']);
    expect(ownerOptions(people, 'X', 'S').map((s) => s.id)).toEqual(['BX', 'H', 'S']);
  });

  const card = { id: 'BCD-A', brandId: 'A', job: 'A job', targetSegmentId: '', endorsementRule: '', ownerStakeholderId: '', status: 'Draft' } as BrandCard;

  it('keeps the job required on every save, and the rest only to approve', () => {
    expect(validateCardDraft({ ...draftFromCard(card), job: ' ' }, card, 'CMO', context).job).toBeDefined();
    expect(hasErrors(validateCardDraft(draftFromCard(card), card, 'CMO', context))).toBe(false);
    const errors = validateCardDraft({ ...draftFromCard(card), status: 'Approved' }, card, 'CMO', context);
    expect(errors.targetSegmentId).toBeDefined();
    expect(errors.ownerStakeholderId).toBeDefined();
  });

  it('lets only the CMO move a card to approved', () => {
    const ready = { ...draftFromCard(card), status: 'Approved' as const, targetSegmentId: 'S1', ownerStakeholderId: 'P1' };
    expect(hasErrors(validateCardDraft(ready, card, 'CMO', context))).toBe(false);
    expect(validateCardDraft(ready, card, 'Brand Manager', context).status).toContain('CMO');
    expect(hasErrors(validateCardDraft(ready, { status: 'Approved' }, 'Brand Manager', context))).toBe(false);
  });

  it('will not let an approved card lose its target or owner', () => {
    const emptied = { ...draftFromCard(card), status: 'Approved' as const };
    expect(hasErrors(validateCardDraft(emptied, { status: 'Approved' }, 'CMO', context))).toBe(true);
  });
});

const portfolio: PortfolioModel = { id: 'PFM-B2B', name: 'B2B portfolio', businessModel: 'B2B', model: 'Hybrid', brandIds: ['A', 'B', 'C'] };
const makeCard = (brandId: string, endorsementRule: string, status: BrandCard['status'] = 'Approved'): BrandCard => ({
  id: `BCD-${brandId}`, brandId, job: 'Job', targetSegmentId: 'S1', endorsementRule, ownerStakeholderId: 'P1', status,
});
const makeRole = (brandId: string, role: BrandRoleRecord['role']): BrandRoleRecord => ({ id: `BRL-${brandId}`, brandId, role, personaIds: [] });
const version = (overrides: Partial<ArchitectureVersion> = {}): ArchitectureVersion => ({
  id: 'ARV-003', version: 3, status: 'Draft', locked: false, summary: 'Next', portfolios: [portfolio], signOffs: [], cards: [], roles: [],
  createdByStakeholderId: 'P1', createdOn: NOW, ...overrides,
});

describe('FR-4.1.03 model rules', () => {
  const context = {
    cards: [makeCard('A', ENDORSEMENT_PRESETS.standalone), makeCard('B', ENDORSEMENT_PRESETS.endorsed), makeCard('C', ENDORSEMENT_PRESETS.standalone)],
    roles: [makeRole('A', 'Master brand'), makeRole('B', 'Sub-brand'), makeRole('C', 'Product brand')],
  };
  const stakeholders = [{ id: 'CEO', role: 'Executive' as AppRole }, { id: 'VP', role: 'Brand Manager' as AppRole }];

  it('describes each of the three models', () => {
    expect(ARCHITECTURE_MODELS).toHaveLength(3);
    for (const model of ARCHITECTURE_MODELS) expect(MODEL_DESCRIPTIONS[model].length).toBeGreaterThan(20);
  });

  it('names the cards each model would change, and spares the master brand', () => {
    const brandsFor = (model: (typeof ARCHITECTURE_MODELS)[number]) => cardsNeedingUpdate(portfolio, model, context).map((i) => i.brandId);
    expect(brandsFor('Branded house')).toEqual(['C']);
    expect(brandsFor('House of brands')).toEqual(['B']);
    expect(brandsFor('Hybrid')).toEqual([]);
  });

  it('names a card with no role or no rule under any model, and skips a retired card', () => {
    const cards = [makeCard('A', ''), makeCard('B', ENDORSEMENT_PRESETS.endorsed), makeCard('C', '', 'Retired')];
    const impacts = cardsNeedingUpdate(portfolio, 'Hybrid', { cards, roles: [makeRole('A', 'Product brand'), makeRole('B', '')] });
    expect(impacts.map((i) => i.brandId)).toEqual(['A', 'B']);
    expect(impacts[1].reasons).toEqual(['It has no brand role.']);
  });

  it('will not log a change without a reason, a CEO approver and a new model', () => {
    const good = { toModel: 'Branded house' as const, reason: 'Why', approverStakeholderId: 'CEO' };
    expect(hasErrors(validateModelChange(good, portfolio, stakeholders))).toBe(false);
    expect(validateModelChange({ ...good, reason: '  ' }, portfolio, stakeholders).reason).toBeDefined();
    expect(validateModelChange({ ...good, approverStakeholderId: '' }, portfolio, stakeholders).approverStakeholderId).toBeDefined();
    expect(validateModelChange({ ...good, approverStakeholderId: 'VP' }, portfolio, stakeholders).approverStakeholderId).toBeDefined();
    expect(validateModelChange({ ...good, toModel: 'Hybrid' }, portfolio, stakeholders).toModel).toBeDefined();
  });

  const apply = (toModel: PortfolioModel['model'], log: ModelChange[] = [], from = portfolio) =>
    applyModelChange({
      draft: { toModel, reason: 'Why', approverStakeholderId: 'CEO' },
      portfolio: from,
      working: version({ portfolios: [from] }),
      published: version({ id: 'ARV-002', version: 2, locked: true, status: 'Approved' }),
      log,
      actorId: 'VP',
      on: NOW,
      context,
    });

  it('logs who, why, the approver and the cards, and moves the portfolio', () => {
    const { entry, portfolios, supersededIds } = apply('Branded house');
    expect(entry).toMatchObject({
      versionId: 'ARV-003', fromModel: 'Hybrid', toModel: 'Branded house', reason: 'Why', approverStakeholderId: 'CEO',
      requestedByStakeholderId: 'VP', requestedOn: NOW, affectedCardIds: ['BCD-C'], status: 'Awaiting approval',
    });
    expect(portfolios[0].model).toBe('Branded house');
    expect(supersededIds).toEqual([]);
  });

  it('supersedes a pending change on the same portfolio, and a move back needs no approval', () => {
    const pending = { ...apply('Branded house').entry, id: 'MCH-002' };
    const again = apply('House of brands', [pending], { ...portfolio, model: 'Branded house' });
    expect(again.supersededIds).toEqual(['MCH-002']);
    expect(again.entry.status).toBe('Awaiting approval');
    expect(apply('Hybrid', [pending], { ...portfolio, model: 'Branded house' }).entry.status).toBe('Reverted');
  });
});

describe('FR-4.1.04 naming rules', () => {
  const request = (status: NamingRequest['status'], extra: Partial<NamingRequest> = {}) => ({ status, ...extra });

  it('blocks approval while the status is conflict', () => {
    expect(namingApprovalBlocker(request('Conflict'))).toContain('conflict');
  });

  it('waits on legal in review, and allows a clear name once', () => {
    expect(namingApprovalBlocker(request('Review'))).toContain('Legal');
    expect(namingApprovalBlocker(request('Clear'))).toBeUndefined();
    expect(namingApprovalBlocker(request('Clear', { approvedOn: NOW }))).toContain('already');
  });

  it('withdraws an approval when legal moves the name off clear', () => {
    expect(namingStatusPatch('Conflict', 'L', NOW)).toMatchObject({ status: 'Conflict', reviewedByStakeholderId: 'L', approvedOn: undefined, approvedByStakeholderId: undefined });
    expect(namingStatusPatch('Clear', 'L', NOW)).not.toHaveProperty('approvedOn');
  });

  it('needs every field, and a new request starts in review', () => {
    expect(hasErrors(validateNamingDraft(emptyNamingDraft()))).toBe(true);
    const draft = { proposedName: ' Nova ', category: 'Cat', brandId: 'A', trademarkResult: 'None' };
    expect(hasErrors(validateNamingDraft(draft))).toBe(false);
    expect(namingFromDraft(draft, 'VP', NOW)).toMatchObject({ proposedName: 'Nova', status: 'Review', requestedByStakeholderId: 'VP' });
  });
});

describe('FR-4.1.05 approval rules', () => {
  const published = version({ id: 'ARV-002', version: 2, status: 'Approved', locked: true });
  const moved = version({ portfolios: [{ ...portfolio, model: 'Branded house' }] });
  const cards = [makeCard('A', 'Stands alone.'), makeCard('B', 'Stands alone.', 'Draft')];
  const roles = [makeRole('A', 'Master brand'), makeRole('B', '')];

  it('needs the CMO and the VP of Brand with no model change, and the CEO as well with one', () => {
    expect(requiredGates(version(), published)).toEqual(['CMO', 'VP of Brand']);
    expect(requiredGates(moved, published)).toEqual(['CMO', 'VP of Brand', 'CEO']);
    expect(changedPortfolios(moved, published).map((p) => p.id)).toEqual(['PFM-B2B']);
  });

  it('drops the CEO when the model goes back to the published one', () => {
    expect(requiredGates(version({ portfolios: published.portfolios }), published)).toEqual(['CMO', 'VP of Brand']);
  });

  it('lets only the matching role sign, and only once', () => {
    const required = requiredGates(moved, published);
    expect(signOffBlocker(moved, 'CMO', 'CMO', required)).toBeUndefined();
    expect(signOffBlocker(moved, 'CEO', 'Executive', required)).toBeUndefined();
    expect(signOffBlocker(moved, 'CMO', 'Brand Manager', required)).toBeDefined();
    expect(signOffBlocker(moved, 'CEO', 'CMO', required)).toBeDefined();
    expect(signOffBlocker(version(), 'CEO', 'Executive', ['CMO'])).toContain('does not sign');
    const signed = { ...moved, signOffs: [{ gate: 'CMO' as const, stakeholderId: 'C', signedOn: NOW }] };
    expect(signOffBlocker(signed, 'CMO', 'CMO', required)).toContain('already');
    expect(signOffBlocker(published, 'CMO', 'CMO', ['CMO'])).toContain('locked');
  });

  it('approves in one step: the CMO alone locks and publishes', () => {
    const patch = signOffPatch({ version: version(), gate: 'CMO', actorId: 'C', on: NOW, required: ['CMO'], cards, roles });
    expect(patch).toMatchObject({ status: 'Approved', locked: true, approvedOn: NOW, publishedOn: NOW });
    expect(patch.cards?.map((c) => c.brandId)).toEqual(['A']);
    expect(patch.roles?.map((r) => r.brandId)).toEqual(['A']);
  });

  it('holds a model change until the last signature, in any order', () => {
    const required = requiredGates(moved, published);
    for (const [first, second, third] of [['CMO', 'VP of Brand', 'CEO'], ['CEO', 'VP of Brand', 'CMO']] as const) {
      const one = signOffPatch({ version: moved, gate: first, actorId: 'X', on: NOW, required, cards, roles });
      expect(one).toMatchObject({ status: 'In approval' });
      expect(one.locked).toBeUndefined();
      const two = signOffPatch({ version: { ...moved, ...one }, gate: second, actorId: 'Y', on: NOW, required, cards, roles });
      expect(two).toMatchObject({ status: 'In approval' });
      const three = signOffPatch({ version: { ...moved, ...one, ...two }, gate: third, actorId: 'Z', on: NOW, required, cards, roles });
      expect(three).toMatchObject({ status: 'Approved', locked: true });
      expect(three.signOffs).toHaveLength(3);
    }
  });

  it('blocks every edit of a locked version, and of one in approval until it returns to draft', () => {
    expect(versionEditError(published)).toContain('Create a new version');
    const inApproval = version({ status: 'In approval' });
    expect(versionEditError(inApproval)).toContain('Return it to draft');
    expect(versionEditError(version())).toBeUndefined();
    expect(versionEditError({ ...inApproval, ...returnToDraftPatch() })).toBeUndefined();
    expect(returnToDraftPatch().signOffs).toEqual([]);
  });

  it('locks cards, roles and models once nothing is open', () => {
    expect(architectureLockReason([published])).toContain('locked');
    expect(architectureLockReason([published, version({ status: 'In approval' })])).toContain('in approval');
    expect(architectureLockReason([published, version()])).toBeUndefined();
  });

  it('creates the next version from the published one, and only when none is open', () => {
    expect(createNextVersion([published, version()], 'VP', NOW).error).toContain('already open');
    const { version: next } = createNextVersion([published], 'VP', NOW);
    expect(next).toMatchObject({ version: 3, status: 'Draft', locked: false, signOffs: [], portfolios: published.portfolios });
  });

  it('keeps a locked version unchanged when the next one moves on', () => {
    const before = JSON.stringify(published);
    const { version: next } = createNextVersion([published], 'VP', NOW);
    const { portfolios } = applyModelChange({
      draft: { toModel: 'House of brands', reason: 'Why', approverStakeholderId: 'CEO' },
      portfolio,
      working: { ...(next as ArchitectureVersion), id: 'ARV-003' },
      published,
      log: [],
      actorId: 'VP',
      on: NOW,
      context: { cards: [], roles: [] },
    });
    expect(portfolios[0].model).toBe('House of brands');
    expect(JSON.stringify(published)).toBe(before);
  });

  it('publishes only approved cards with their roles', () => {
    const snapshot = snapshotForVersion([...cards, makeCard('C', '', 'Retired')], [...roles, makeRole('C', 'Product brand')]);
    expect(snapshot.cards.map((c) => c.brandId)).toEqual(['A']);
    expect(snapshot.roles.map((r) => r.brandId)).toEqual(['A']);
  });

  it('settles the version’s pending changes with the CEO who signed as approver', () => {
    const entry = (id: string, versionId: string, status: ModelChange['status']) =>
      ({ id, versionId, status, approverStakeholderId: 'NAMED' }) as ModelChange;
    const log = [entry('M1', 'ARV-003', 'Awaiting approval'), entry('M2', 'ARV-003', 'Superseded'), entry('M3', 'ARV-002', 'Awaiting approval')];
    const settled = settledChanges(log, { id: 'ARV-003', signOffs: [{ gate: 'CEO', stakeholderId: 'SIGNER', signedOn: NOW }] }, NOW);
    expect(settled).toEqual([{ id: 'M1', patch: { status: 'Approved', approvedOn: NOW, approverStakeholderId: 'SIGNER' } }]);
  });

  it('tells the approver what changed and what to look at', () => {
    const name = (id: string) => `Brand ${id}`;
    const before = version({ id: 'ARV-002', version: 2, status: 'Approved', locked: true, cards: [makeCard('A', 'Old.'), makeCard('Z', 'Gone.')] });
    expect(versionChanges({ working: moved, published: before, cards: [makeCard('A', 'New.'), makeCard('C', 'Added.')], brandName: name })).toEqual([
      'B2B portfolio: Hybrid to Branded house', 'Brand C card added', 'Brand A card changed', 'Brand Z card removed',
    ]);
    const warnings = approvalWarnings({ working: moved, cards, roles, brands: [{ id: 'B', name: 'Brand B' }], brandName: name });
    expect(warnings.some((w) => w.includes('orphan'))).toBe(true);
    expect(warnings.some((w) => w.includes('draft'))).toBe(true);
    expect(warnings.some((w) => w.includes('does not fit'))).toBe(true);
  });

  /* ARCH-001. This used to be a warning the approver could sign past; now it blocks. */
  it('blocks every gate while an orphan or a misfit is open, and names the fix once', () => {
    const name = (id: string) => `Brand ${id}`;
    const open = version();
    const input = { working: open, cards, roles, brands: [{ id: 'B', name: 'Brand B' }], brandName: name };
    const items = approvalOpenItems(input);
    expect(items.map((i) => i.text)).toEqual(['Brand B is an orphan: no parent or role.', 'Brand B does not fit B2B portfolio: It has no brand role.']);
    const reason = 'Resolve 2 open items before signing: give Brand B a brand role and a parent or endorser.';
    expect(approvalBlockReason(items)).toBe(reason);
    const required = requiredGates(moved, published);
    for (const gate of required) {
      expect(signOffBlocker(open, gate, GATE_ROLE[gate], required, 'X', items)).toBe(reason);
    }
    /* A draft card is only left out of the published version, so it does not block. */
    const given = { ...input, roles: [roles[0], makeRole('B', 'Product brand')] };
    expect(approvalOpenItems(given)).toEqual([]);
    expect(approvalBlockReason(approvalOpenItems(given))).toBeUndefined();
    expect(approvalWarnings(given)).toEqual([expect.stringContaining('draft')]);
    expect(signOffBlocker(open, 'CMO', CMO_ROLE, ['CMO', 'VP of Brand'], 'X', approvalOpenItems(given))).toBeUndefined();
  });

  it('names a misfit rule as its own fix', () => {
    const house = version({ portfolios: [{ ...portfolio, model: 'House of brands' }] });
    const items = approvalOpenItems({
      working: house, cards: [makeCard('C', 'Endorsed by Brand A.')], roles: [makeRole('C', 'Product brand')], brands: [], brandName: (id) => `Brand ${id}`,
    });
    expect(approvalBlockReason(items)).toBe('Resolve 1 open item before signing: make the endorsement rule of Brand C fit the house of brands model.');
  });
});

describe.each([...PACKS, 'cpg'] as const)('ARCH-001 on the %s seed', (pack) => {
  it('opens with items that block the sign-off, and names the role to give', () => {
    const db = getPackDB(pack);
    const seed = getArchitectureSeed(pack);
    const working = workingVersion(seed.versions) as ArchitectureVersion;
    const cards = getBrandMarketSeed(pack).brandCards;
    const name = (id: string) => db.brands.find((b) => b.id === id)?.name ?? id;
    /* Since ARCH-002 Meridian's seed places Silk Hair, so its open item is the role taken away. */
    const roles = pack === 'cpg' ? seed.roles.map((r) => (r.brandId === 'BRD-005' ? { ...r, role: '' as const } : r)) : seed.roles;
    const items = approvalOpenItems({ working, cards, roles, brands: db.brands, brandName: name });
    expect(items.length).toBeGreaterThan(0);
    const reason = signOffBlocker(working, 'CMO', CMO_ROLE, requiredGates(working), 'X', items);
    expect(reason).toMatch(/^Resolve \d open items before signing: give .+ a brand role/);
    if (pack === 'cpg') expect(reason).toBe('Resolve 2 open items before signing: give Silk Hair a brand role and a parent or endorser.');
  });
});

describe('M4.1 through the mounted page', () => {
  const db = getPackDB('default');
  const market = getBrandMarketSeed('default');
  const seed = getArchitectureSeed('default');
  const incomplete = incompleteCard(market.brandCards);
  const incompleteName = db.brands.find((b) => b.id === incomplete.brandId)?.name as string;
  const ceo = db.stakeholders.find((s) => s.role === CEO_ROLE);
  const owner = db.stakeholders.find((s) => s.role === VP_BRAND_ROLE);
  const segmentForIncomplete = targetSegmentOptions(incomplete.brandId, market.targetSegments)[0];

  const view = {} as {
    cards: BrandCard[];
    roles: BrandRoleRecord[];
    versions: ArchitectureVersion[];
    changes: ModelChange[];
    naming: NamingRequest[];
    segments: Collection<TargetSegment>;
    setRole: (role: AppRole) => void;
  };

  function Probe() {
    view.cards = useCollection<BrandCard>(BRAND_COLLECTIONS.brandCards, market.brandCards).records;
    view.roles = useCollection<BrandRoleRecord>(ARCHITECTURE_COLLECTIONS.roles, seed.roles).records;
    view.versions = useCollection<ArchitectureVersion>(ARCHITECTURE_COLLECTIONS.versions, seed.versions).records;
    view.changes = useCollection<ModelChange>(ARCHITECTURE_COLLECTIONS.modelChanges, seed.modelChanges).records;
    view.naming = useCollection<NamingRequest>(ARCHITECTURE_COLLECTIONS.naming, seed.naming).records;
    view.segments = useCollection<TargetSegment>(BRAND_COLLECTIONS.targetSegments, market.targetSegments);
    view.setRole = useRole().setRole;
    return null;
  }

  function ScopeTo({ scope, children }: { scope: Scope; children: ReactNode }) {
    const { setScope } = useScope();
    useEffect(() => setScope(scope), [scope, setScope]);
    return children;
  }

  const mount = (path: string, role: AppRole = 'CMO', scope: Scope = {}) => {
    localStorage.setItem('marcomm-role', role);
    return render(
      h(
        MemoryRouter,
        { initialEntries: [path] },
        h(
          RoleProvider,
          null,
          h(
            ScopeProvider,
            null,
            h(DataProvider, null, h(TooltipProvider, null, h(ScopeTo, { scope, children: h(ArchitecturePage) }), h(Probe))),
          ),
        ),
      ) as never,
    );
  };

  const pick = (label: string, option: string | RegExp) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const dialog = () => screen.getByRole('dialog');
  const nodes = () => screen.getAllByTestId('arch-node');
  const card = (id: string) => view.cards.find((c) => c.id === id) as BrandCard;
  const versionById = (id: string) => view.versions.find((v) => v.id === id) as ArchitectureVersion;
  const row = (list: string, id: string) =>
    screen.getAllByTestId(`${list}-row`).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
  const approveOpenVersion = (gate: string) => {
    click(`Approve as ${gate}`);
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Approve' }));
  };
  /** The document's two approvers. Hands the session back to the CMO. */
  const approveWithBoth = () => {
    approveOpenVersion('CMO');
    act(() => view.setRole('VP of Brand'));
    approveOpenVersion('VP of Brand');
    act(() => view.setRole('CMO'));
  };
  const changeModel = (model: string, reason: string) => {
    fireEvent.click(screen.getByRole('radio', { name: model }));
    if (reason) fireEvent.change(screen.getByLabelText('Reason for the change'), { target: { value: reason } });
    click('Save model change');
  };

  beforeEach(() => {
    localStorage.clear();
    exportCsv.mockClear();
    Element.prototype.scrollIntoView = () => undefined;
    Element.prototype.hasPointerCapture = () => false;
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  describe('FR-4.1.01 map', () => {
    it('draws every brand, both line styles and the orphan badge on its node only', () => {
      mount('/architecture');
      expect(nodes()).toHaveLength(db.brands.length);
      const kinds = screen.getAllByTestId('arch-link').map((l) => l.getAttribute('data-kind'));
      expect(new Set(kinds)).toEqual(new Set(['sub-brand', 'endorsement']));
      const flagged = nodes().filter((n) => within(n).queryByTestId('orphan-badge'));
      expect(flagged.map((n) => n.getAttribute('data-brand-id'))).toEqual([incomplete.brandId]);
      expect(flagged[0].getAttribute('aria-label')).toContain('Orphan');
      expect(within(screen.getByTestId('orphan-row')).getByText(incompleteName)).toBeInTheDocument();
    });

    it('opens the brand card on click', () => {
      mount('/architecture');
      fireEvent.click(nodes()[0]);
      expect(within(dialog()).getByRole('heading', { name: db.brands[0].name })).toBeInTheDocument();
    });

    it('makes every node a keyboard stop that opens with Enter or Space', () => {
      mount('/architecture');
      for (const node of nodes()) expect(node).toHaveAttribute('tabindex', '0');
      fireEvent.keyDown(nodes()[1], { key: 'Enter' });
      expect(within(dialog()).getByRole('heading', { name: db.brands[1].name })).toBeInTheDocument();
      click('Cancel');
      fireEvent.keyDown(nodes()[0], { key: ' ' });
      expect(within(dialog()).getByRole('heading', { name: db.brands[0].name })).toBeInTheDocument();
    });

    it('clears the orphan once the card gives the brand a role', () => {
      mount(`/architecture?brand=${incomplete.brandId}`);
      pick('Role', 'Product brand');
      click('Save card');
      expect(screen.queryByTestId('orphan-badge')).not.toBeInTheDocument();
      expect(screen.queryByTestId('orphan-row')).not.toBeInTheDocument();
    });

    it('follows the scope switcher and names the scope in the header', () => {
      mount('/architecture', 'CMO', { brandId: db.brands[0].id });
      expect(nodes().map((n) => n.getAttribute('data-brand-id'))).toEqual([db.brands[0].id]);
      expect(screen.getByText(new RegExp(`^Scope: ${db.brands[0].name}`))).toBeInTheDocument();
      expect(screen.getByText(/outside this scope/)).toBeInTheDocument();
    });

    it('moves the endorsement line when the rule changes', () => {
      mount('/architecture?brand=BRD-002');
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Use: stands alone' }));
      click('Save card');
      const links = screen.getAllByTestId('arch-link').map((l) => l.getAttribute('data-kind'));
      expect(links).toEqual(['sub-brand']);
    });
  });

  describe('FR-4.1.02 brand card', () => {
    it('shows every field on the card', () => {
      mount(`/architecture?brand=${incomplete.brandId}`);
      const form = within(dialog());
      expect(form.getByLabelText('Name')).toHaveValue(incompleteName);
      expect(form.getByLabelText('Job')).toHaveValue(incomplete.job);
      expect(form.getByLabelText('Endorsement rule')).toHaveValue(incomplete.endorsementRule);
      for (const name of ['Target segment', 'Owner', 'Positioning', 'Status', 'Role']) {
        expect(form.getByRole('combobox', { name })).toBeInTheDocument();
      }
      expect(form.getByTestId('approval-blockers')).toHaveTextContent('Choose a target segment');
    });

    it('lists the block on the seeded card in the list', () => {
      mount('/architecture?tab=cards');
      expect(row('architecture-cards', incomplete.id)).toHaveTextContent('Blocked');
      expect(row('architecture-cards', incomplete.id)).toHaveTextContent('Assign an owner');
    });

    it('blocks approval with errors by each field, writes nothing and keeps what was typed', () => {
      mount(`/architecture?brand=${incomplete.brandId}`);
      fireEvent.change(screen.getByLabelText('Job'), { target: { value: 'A sharper job' } });
      pick('Status', 'Approved');
      click('Save card');
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('2 items to fix');
      expect(within(dialog()).getAllByText('Choose a target segment before approving.').length).toBeGreaterThan(1);
      expect(within(dialog()).getAllByText('Assign an owner before approving.').length).toBeGreaterThan(1);
      expect(card(incomplete.id).status).toBe('Draft');
      expect(card(incomplete.id).job).toBe(incomplete.job);
      expect(screen.getByLabelText('Job')).toHaveValue('A sharper job');
    });

    it('still blocks with only one of the two filled in', () => {
      mount(`/architecture?brand=${incomplete.brandId}`);
      pick('Target segment', segmentForIncomplete.name);
      pick('Status', 'Approved');
      click('Save card');
      expect(card(incomplete.id).status).toBe('Draft');
    });

    it('approves the seeded card once fixed', () => {
      mount(`/architecture?brand=${incomplete.brandId}`);
      pick('Target segment', segmentForIncomplete.name);
      pick('Owner', new RegExp(`^${owner?.name}`));
      pick('Status', 'Approved');
      click('Save card');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(card(incomplete.id)).toMatchObject({
        status: 'Approved', targetSegmentId: segmentForIncomplete.id, ownerStakeholderId: owner?.id,
      });
    });

    it('lets the VP Brand fix the card but leaves approving it to the CMO', () => {
      holdEveryBrand(VP_BRAND_ROLE);
      mount(`/architecture?brand=${incomplete.brandId}`, VP_BRAND_ROLE);
      pick('Target segment', segmentForIncomplete.name);
      pick('Owner', new RegExp(`^${owner?.name}`));
      pick('Status', 'Approved');
      click('Save card');
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('Only the CMO or VP of Brand can approve');
      expect(card(incomplete.id).status).toBe('Draft');
      pick('Status', 'Draft');
      click('Save card');
      expect(card(incomplete.id)).toMatchObject({ status: 'Draft', ownerStakeholderId: owner?.id });
    });

    it('reads target segments live from M3.2', () => {
      mount(`/architecture?brand=${incomplete.brandId}`);
      act(() => view.segments.updateIn(segmentForIncomplete.id, { name: 'Renamed in targeting' }));
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Target segment' }), { key: 'ArrowDown' });
      expect(screen.getByRole('option', { name: 'Renamed in targeting' })).toBeInTheDocument();
    });

    it('asks before retiring a card', () => {
      mount(`/architecture?brand=${db.brands[0].id}`);
      pick('Status', 'Retired');
      click('Save card');
      expect(card(`BCD-${db.brands[0].id}`).status).toBe('Approved');
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Retire card' }));
      expect(card(`BCD-${db.brands[0].id}`).status).toBe('Retired');
    });

    it('is read-only for a role that does not edit', () => {
      holdEveryBrand('Corporate Comms Manager');
      mount(`/architecture?brand=${incomplete.brandId}`, 'Corporate Comms Manager');
      expect(screen.getByLabelText('Job')).toBeDisabled();
      expect(screen.getByRole('combobox', { name: 'Status' })).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Save card' })).not.toBeInTheDocument();
    });

    it('filters by scope and exports what is shown', () => {
      mount('/architecture?tab=cards', 'CMO', { brandId: incomplete.brandId });
      expect(screen.getAllByTestId('architecture-cards-row')).toHaveLength(1);
      click('Export CSV');
      const [, rows] = exportCsv.mock.calls[0];
      expect(rows).toHaveLength(1);
      expect(rows[0].Name).toBe(incompleteName);
    });
  });

  describe('brand roles', () => {
    it('links each role to target personas and shows its business model tag', () => {
      mount('/architecture?tab=roles');
      const master = row('architecture-roles', `BRL-${db.brands[0].id}`);
      expect(master).toHaveTextContent('Master brand');
      expect(master).toHaveTextContent(businessModelOf(db.brands[0].id, getEnterpriseDB('default')));
      const persona = seed.roles.find((r) => r.brandId === db.brands[0].id)?.personaIds[0] as string;
      const name = db.customerPersonas.find((p) => p.id === persona)?.name as string;
      expect(within(master).getByRole('link', { name })).toHaveAttribute('href', '/personas');
      expect(row('architecture-roles', `BRL-${incomplete.brandId}`)).toHaveTextContent('Orphan');
    });

    it('saves a role and its personas from the card', () => {
      mount(`/architecture?brand=${incomplete.brandId}`);
      pick('Role', 'Product brand');
      fireEvent.click(within(dialog()).getAllByRole('checkbox')[0]);
      click('Save card');
      expect(view.roles.find((r) => r.brandId === incomplete.brandId)).toMatchObject({
        role: 'Product brand', personaIds: [market.personas[0].id],
      });
    });
  });

  describe('FR-4.1.03 model selector', () => {
    const b2c = (seed.versions[2] as ArchitectureVersion).portfolios.find((p) => p.id === 'PFM-B2C') as PortfolioModel;

    it('offers the three models with a description of each, in one panel', () => {
      mount('/architecture?tab=model');
      const panel = within(screen.getByRole('region', { name: 'Model selector' }));
      for (const model of ARCHITECTURE_MODELS) {
        expect(panel.getByRole('radio', { name: model })).toBeInTheDocument();
        expect(panel.getByText(MODEL_DESCRIPTIONS[model])).toBeInTheDocument();
      }
    });

    it('shows which cards would need updating before anything is saved', () => {
      mount('/architecture?tab=model');
      click(new RegExp(`^${b2c.name}`));
      fireEvent.click(screen.getByRole('radio', { name: 'Branded house' }));
      const expected = cardsNeedingUpdate(b2c, 'Branded house', { cards: market.brandCards, roles: seed.roles });
      expect(expected.length).toBeGreaterThan(0);
      expect(screen.getAllByTestId('impact-row')).toHaveLength(expected.length);
      expect(versionById('ARV-003').portfolios).toEqual(seed.versions[2].portfolios);
      expect(view.changes).toHaveLength(seed.modelChanges.length);
    });

    it('will not log a change without a reason', () => {
      mount('/architecture?tab=model');
      changeModel('House of brands', '');
      expect(screen.getByRole('alert')).toHaveTextContent('Give the reason');
      expect(view.changes).toHaveLength(seed.modelChanges.length);
    });

    it('logs the change with the approver and the reason', () => {
      mount('/architecture?tab=model');
      changeModel('House of brands', 'Each line now needs its own name.');
      const entry = view.changes.find((c) => c.versionId === 'ARV-003') as ModelChange;
      expect(entry).toMatchObject({
        reason: 'Each line now needs its own name.', approverStakeholderId: ceo?.id, status: 'Awaiting approval', versionId: 'ARV-003',
      });
      const logged = row('architecture-model-log', entry.id);
      expect(logged).toHaveTextContent('Each line now needs its own name.');
      expect(logged).toHaveTextContent(ceo?.name as string);
    });

    it('shows the seeded log with approver and reason', () => {
      mount('/architecture?tab=model');
      const logged = row('architecture-model-log', seed.modelChanges[0].id);
      expect(logged).toHaveTextContent(seed.modelChanges[0].reason);
      expect(logged).toHaveTextContent(ceo?.name as string);
    });

    it('is closed to a role that does not edit', () => {
      mount('/architecture?tab=model', 'Legal/Compliance Reviewer');
      expect(screen.getByRole('radio', { name: 'House of brands' })).toBeDisabled();
    });
  });

  describe('FR-4.1.04 naming check', () => {
    const named = (status: NamingRequest['status']) => seed.naming.find((r) => r.status === status) as NamingRequest;

    it('shows the name, category, trademark result and status of each request', () => {
      mount('/architecture?tab=naming');
      for (const request of seed.naming) {
        const line = row('architecture-naming', request.id);
        for (const text of [request.proposedName, request.category, request.trademarkResult, request.status]) {
          expect(line).toHaveTextContent(text);
        }
      }
    });

    it('blocks approval of a name in conflict', () => {
      mount('/architecture?tab=naming');
      const conflict = named('Conflict');
      const button = screen.getByRole('button', { name: `Approve name ${conflict.proposedName}` });
      expect(button).toBeDisabled();
      fireEvent.click(button);
      expect(view.naming.find((r) => r.id === conflict.id)?.approvedOn).toBeUndefined();
      expect(row('architecture-naming', conflict.id)).toHaveTextContent('A name in conflict cannot be approved.');
    });

    it('approves a clear name', () => {
      mount('/architecture?tab=naming');
      click(`Approve name ${named('Clear').proposedName}`);
      expect(view.naming.find((r) => r.id === named('Clear').id)?.approvedOn).toBe(NOW);
      expect(row('architecture-naming', named('Clear').id)).toHaveTextContent('Approved by');
    });

    it('lets legal alone set the status, and a cleared conflict can then be approved', () => {
      const conflict = named('Conflict');
      const { unmount } = mount('/architecture?tab=naming');
      expect(screen.queryByRole('combobox', { name: `Legal status for ${conflict.proposedName}` })).not.toBeInTheDocument();
      unmount();
      mount('/architecture?tab=naming', LEGAL_ROLE);
      expect(screen.queryByRole('button', { name: `Approve name ${conflict.proposedName}` })).not.toBeInTheDocument();
      pick(`Legal status for ${conflict.proposedName}`, 'Clear');
      const saved = view.naming.find((r) => r.id === conflict.id);
      expect(saved?.status).toBe('Clear');
      expect(saved?.reviewedByStakeholderId).toBe(db.stakeholders.find((s) => s.role === LEGAL_ROLE)?.id);
      act(() => view.setRole('CMO'));
      expect(screen.getByRole('button', { name: `Approve name ${conflict.proposedName}` })).toBeEnabled();
    });

    it('withdraws an approved name that legal moves to conflict', () => {
      mount('/architecture?tab=naming');
      const clear = named('Clear');
      click(`Approve name ${clear.proposedName}`);
      act(() => view.setRole(LEGAL_ROLE));
      pick(`Legal status for ${clear.proposedName}`, 'Conflict');
      expect(view.naming.find((r) => r.id === clear.id)).toMatchObject({ status: 'Conflict', approvedOn: undefined });
    });

    it('records a new request, which starts in review, and needs every field', () => {
      holdEveryBrand(VP_BRAND_ROLE);
      mount('/architecture?tab=naming', VP_BRAND_ROLE);
      click('New naming request');
      click('Send to legal');
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('4 items to fix');
      fireEvent.change(screen.getByLabelText('Proposed name'), { target: { value: 'Nova' } });
      fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'Audio' } });
      fireEvent.change(screen.getByLabelText('Trademark search result'), { target: { value: 'No marks found.' } });
      pick('Brand', db.brands[0].name);
      click('Send to legal');
      expect(view.naming.find((r) => r.id === 'NMG-004')).toMatchObject({ proposedName: 'Nova', status: 'Review' });
    });
  });

  describe('FR-4.1.05 approval', () => {
    it('shows the published version with a link to the Rulebook', () => {
      mount('/architecture?tab=versions');
      const panel = within(screen.getByTestId('published-version'));
      expect(panel.getByText('Published version 2')).toBeInTheDocument();
      expect(panel.getByRole('link', { name: 'Open the Rulebook' })).toHaveAttribute('href', '/rulebook');
    });

    it('does not offer the CEO a link the role cannot open', () => {
      mount('/architecture?tab=versions', CEO_ROLE);
      const panel = within(screen.getByTestId('published-version'));
      expect(panel.queryByRole('link', { name: 'Open the Rulebook' })).not.toBeInTheDocument();
      expect(panel.getByText('Open the Rulebook')).toBeInTheDocument();
    });

    it('keeps every gate shut while the seeded orphan is open, and says why', () => {
      mount('/architecture?tab=versions');
      expect(screen.getByRole('button', { name: 'Approve as CMO' })).toBeDisabled();
      expect(screen.getByTestId('approve-blocked')).toHaveTextContent(new RegExp(`^Resolve 2 open items before signing: give ${incompleteName} a brand role and a parent or endorser; `));
      expect(versionById('ARV-003').signOffs).toEqual([]);
    });

    /* ARCH-001: these walk the sign-off route, so they start with the open items resolved. */
    it('takes the CMO and the VP of Brand when no model changed', () => {
      settleOpenItems();
      mount('/architecture?tab=versions');
      expect(screen.queryByTestId('gate-CEO')).not.toBeInTheDocument();
      approveOpenVersion('CMO');
      expect(versionById('ARV-003')).toMatchObject({ status: 'In approval', locked: false });
      act(() => view.setRole('VP of Brand'));
      approveOpenVersion('VP of Brand');
      expect(versionById('ARV-003')).toMatchObject({ status: 'Approved', locked: true, publishedOn: NOW });
      expect(within(screen.getByTestId('published-version')).getByText('Published version 3')).toBeInTheDocument();
      expect(versionById('ARV-003').cards.length).toBeGreaterThan(0);
    });

    it('offers no approval to anyone else', () => {
      for (const role of [VP_BRAND_ROLE, CEO_ROLE, LEGAL_ROLE] as AppRole[]) {
        const { unmount } = mount('/architecture?tab=versions', role);
        expect(screen.queryByRole('button', { name: /^Approve as/ })).not.toBeInTheDocument();
        unmount();
      }
    });

    it('needs the CEO as well after a model change, and logs the approver', () => {
      mount('/architecture?tab=model', VP_BRAND_ROLE);
      changeModel('House of brands', 'Each line now needs its own name.');
      cleanup();
      settleOpenItems();
      mount('/architecture?tab=versions', 'CMO');
      expect(screen.getByTestId('gate-CEO')).toHaveTextContent('not signed yet');
      approveOpenVersion('CMO');
      expect(versionById('ARV-003')).toMatchObject({ status: 'In approval', locked: false });
      expect(screen.queryByRole('button', { name: /^Approve as/ })).not.toBeInTheDocument();

      act(() => view.setRole('VP of Brand'));
      approveOpenVersion('VP of Brand');
      expect(versionById('ARV-003')).toMatchObject({ status: 'In approval', locked: false });
      act(() => view.setRole(CEO_ROLE));
      approveOpenVersion('CEO');
      expect(versionById('ARV-003')).toMatchObject({ status: 'Approved', locked: true });
      expect(versionById('ARV-003').signOffs.map((s) => s.gate)).toEqual(['CMO', 'VP of Brand', 'CEO']);
      expect(view.changes.find((c) => c.versionId === 'ARV-003')).toMatchObject({ status: 'Approved', approverStakeholderId: ceo?.id, approvedOn: NOW });
    });

    it('freezes cards and models while in approval, until it returns to draft', () => {
      mount('/architecture?tab=model');
      changeModel('House of brands', 'Each line now needs its own name.');
      cleanup();
      settleOpenItems();
      mount('/architecture?tab=versions');
      approveOpenVersion('CMO');
      expect(screen.getByTestId('lock-notice')).toHaveTextContent('in approval');
      click('Return to draft');
      expect(versionById('ARV-003')).toMatchObject({ status: 'Draft', signOffs: [] });
      expect(screen.queryByTestId('lock-notice')).not.toBeInTheDocument();
    });

    it('will not let a locked version be edited', () => {
      mount('/architecture?tab=versions');
      click('View version 2');
      expect(within(dialog()).getByTestId('lock-notice')).toHaveTextContent('Version 2 is locked. Create a new version');
      expect(within(dialog()).getByLabelText('Summary')).toBeDisabled();
      expect(within(dialog()).queryByRole('button', { name: 'Save summary' })).not.toBeInTheDocument();
    });

    it('locks cards and models after approval, and a new version opens them again', () => {
      settleOpenItems();
      mount('/architecture?tab=versions');
      approveWithBoth();
      expect(screen.getByTestId('no-working-version')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'View version 3' }));
      expect(within(dialog()).getByLabelText('Summary')).toBeDisabled();
      cleanup();

      mount(`/architecture?brand=${incomplete.brandId}`);
      expect(within(dialog()).getByTestId('lock-notice')).toHaveTextContent('Version 3 is locked');
      expect(screen.getByLabelText('Job')).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Save card' })).not.toBeInTheDocument();
      cleanup();

      mount('/architecture?tab=model');
      expect(screen.getByRole('radio', { name: 'House of brands' })).toBeDisabled();
      cleanup();

      mount('/architecture?tab=versions');
      click('Create new version');
      expect(view.versions).toHaveLength(4);
      expect(versionById('ARV-004')).toMatchObject({ version: 4, status: 'Draft', locked: false, signOffs: [] });
      expect(versionById('ARV-003').locked).toBe(true);
      cleanup();

      mount(`/architecture?brand=${incomplete.brandId}`);
      expect(screen.getByLabelText('Job')).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Save card' })).toBeInTheDocument();
    });

    it('keeps the locked record as published when later edits land', () => {
      settleOpenItems();
      mount('/architecture?tab=versions');
      approveWithBoth();
      const frozen = JSON.stringify(versionById('ARV-003'));
      click('Create new version');
      cleanup();
      mount(`/architecture?brand=${db.brands[0].id}`);
      fireEvent.change(screen.getByLabelText('Job'), { target: { value: 'A changed job' } });
      click('Save card');
      expect(card(`BCD-${db.brands[0].id}`).job).toBe('A changed job');
      expect(JSON.stringify(versionById('ARV-003'))).toBe(frozen);
    });

    it('allows only one open version, so the button waits while one is open', () => {
      mount('/architecture?tab=versions');
      click('View version 2');
      expect(within(dialog()).getByRole('button', { name: 'Create new version' })).toBeDisabled();
      expect(within(dialog()).getByText('Version 3 is already open, so work there.')).toBeInTheDocument();
    });

    it('saves the summary of the open version', () => {
      mount('/architecture?tab=versions', VP_BRAND_ROLE);
      fireEvent.change(within(screen.getByTestId('working-version')).getByLabelText('Summary'), { target: { value: 'New words' } });
      click('Save summary');
      expect(versionById('ARV-003').summary).toBe('New words');
    });
  });
});
