/**
 * M6.4 Localization and Translation: each FR's acceptance check proved on every pack,
 * then again through the mounted page where the check is a block or a write.
 */

import { createElement as h, useEffect, type ReactNode } from 'react';

import { DeliveryFailureControls } from '@/components/admin/DemoControls';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { getBrandMarketSeed, type GuardrailRule } from '@/data/enterprise/brandMarket';
import { getChannelCreativeSeed, type ContentEntry } from '@/data/enterprise/channelCreative';
import { getDxpSeed } from '@/data/enterprise/dxp';
import {
  CORPORATE_GLOSSARY_ID,
  DELIVERED_STATUS,
  DELIVERY_TARGETS,
  FAILED_STATUS,
  LOCALIZATION_COLLECTIONS,
  LOCALIZATION_MANAGER_ROLE,
  LOCAL_LEGAL_ROLE,
  LOCAL_MARKETING_ROLE,
  MACHINE_DRAFT_BLOCK,
  MACHINE_DRAFT_LABEL,
  MARKET_STATUSES,
  NO_REVIEWER_LOCALE,
  RETURN_NEEDS_COMMENT,
  REVIEW_CHECKS,
  TASK_STATUSES,
  TRANSLATION_VENDOR_ROLE,
  approvedForm,
  assertLocalizationLinks,
  assignedReviewers,
  avoidHits,
  canEditGlossary,
  canManage,
  canTranslate,
  checksOwnedBy,
  deliverWrites,
  deliveryRefusal,
  draftState,
  emptyRequestDraft,
  emptyTermDraft,
  fieldLabelOf,
  getLocalizationSeed,
  glossariesFor,
  glossaryIdOf,
  glossaryReading,
  glossarySegments,
  hasErrors,
  humanApproved,
  inLocScope,
  isLocaleLive,
  kindOfTerm,
  lastSyncAt,
  liveFrom,
  liveTerms,
  localeFields,
  localeTags,
  localeVersionId,
  localizationRoleNote,
  localizationTiles,
  machineDraftPatch,
  machineDraftText,
  marketBlock,
  marketIdOf,
  marketStatus,
  marketsInScope,
  matrixEntries,
  matrixRows,
  nextRequestId,
  openFailures,
  passWrites,
  publishGate,
  reopenPatch,
  requestWrites,
  resolveLocaleFields,
  returnWrites,
  reviewRefusal,
  saveTargetPatch,
  seesTask,
  sourceTerms,
  submitRefusal,
  targetTerms,
  termFromDraft,
  termLabel,
  termsIn,
  termsUsed,
  toneRulesFor,
  translatableKeys,
  validateRequest,
  validateReturn,
  validateReviewerRow,
  validateTermDraft,
  wordingBlocks,
  type BrandTerm,
  type LocActor,
  type LocaleDelivery,
  type LocaleLiveVersion,
  type LocaleVersion,
  type LocMarket,
  type MarketReviewers,
  type RequestContext,
  type ReviewRecord,
  type TranslationRequest,
  type TranslationTask,
} from '@/data/enterprise/localization';
import { TODAY } from '@/data/selectors/campaignSelectors';
import { getPackDB, getSeedDB } from '@/data/seed';
import { exportCsv } from '@/lib/csv';
import type { GlossaryTerm, Stakeholder } from '@/data/types';
import type { DemoPackId } from '@/lib/demoPack';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import LocalizationPage from '@/pages/LocalizationPage';
import { useCollection, type Collection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';

vi.mock('@/lib/csv', () => ({ exportCsv: vi.fn() }));

const PACKS: DemoPackId[] = ['default', 'renewable', 'cloud', 'lifesciences'];
const ALL_CHECKS = REVIEW_CHECKS.map((c) => c.key);

const entriesOf = (pack: DemoPackId) => getChannelCreativeSeed(pack).entries;
const roleHolder = (pack: DemoPackId, role: AppRole) => getPackDB(pack).stakeholders.find((s) => s.role === role) as Stakeholder;
const actorFor = (pack: DemoPackId, role: AppRole): LocActor => {
  const person = roleHolder(pack, role);
  return { id: person.id, role, brandIds: person.brandIds, agencyId: person.agencyId ?? null };
};
const entryOf = (pack: DemoPackId, id: string) => entriesOf(pack).find((e) => e.id === id) as ContentEntry;
const keysFor = (pack: DemoPackId, entry: ContentEntry) =>
  translatableKeys(entry, getDxpSeed(pack).contentTypes.find((t) => t.id === entry.typeId));

function contextFor(pack: DemoPackId): RequestContext {
  const seed = getLocalizationSeed(pack);
  return {
    entries: entriesOf(pack),
    markets: seed.markets,
    reviewers: seed.reviewers,
    people: getPackDB(pack).stakeholders,
    tasks: seed.tasks,
    glossaries: seed.glossaries,
  };
}

/** The seeded task in a given state, found by what it is, never by id. */
function seeded(pack: DemoPackId) {
  const seed = getLocalizationSeed(pack);
  const find = (test: (t: TranslationTask) => boolean) => seed.tasks.find(test) as TranslationTask;
  const hasVersion = (t: TranslationTask) => seed.localeVersions.some((v) => v.taskId === t.id);
  const rules = getBrandMarketSeed(pack).rules;
  const version = (t: TranslationTask) => seed.localeVersions.find((v) => v.taskId === t.id);
  return {
    seed,
    version,
    machineInReview: find((t) => t.status === 'In review' && t.machineDrafted),
    humanInReview: find((t) => t.status === 'In review' && !t.machineDrafted),
    returned: find((t) => t.round > 1 && t.status === 'In translation'),
    notStarted: find((t) => t.status === 'Not started'),
    fallback: find((t) => (version(t)?.fallbackFields.length ?? 0) > 0),
    prohibited: find((t) => t.status === 'Approved' && hasVersion(t) && wordingBlocks(t.brandId, t.target, rules).length > 0),
    failed: find((t) => t.status === 'Approved' && !hasVersion(t)),
    live: find((t) => t.machineDrafted && t.status === 'Approved' && seed.liveVersions.some((l) => l.id === localeVersionId(t.entryId, t.marketId))),
    otherAgency: find((t) => !!t.vendorAgencyId && t.vendorAgencyId !== roleHolder(pack, TRANSLATION_VENDOR_ROLE).agencyId),
  };
}

function gateFor(pack: DemoPackId, task: TranslationTask, overrides: Partial<Parameters<typeof publishGate>[0]> = {}) {
  const entry = entryOf(pack, task.entryId);
  const seed = getLocalizationSeed(pack);
  return publishGate({
    task,
    entry,
    keys: keysFor(pack, entry),
    version: seed.localeVersions.find((v) => v.id === localeVersionId(task.entryId, task.marketId)),
    live: seed.liveVersions.find((l) => l.id === localeVersionId(task.entryId, task.marketId)),
    rules: getBrandMarketSeed(pack).rules,
    people: getPackDB(pack).stakeholders,
    ...overrides,
  });
}

describe.each(PACKS)('seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const seed = getLocalizationSeed(pack);
  const states = seeded(pack);

  it('links every record and memoises the seed', () => {
    expect(assertLocalizationLinks(seed, entriesOf(pack), db)).toEqual([]);
    expect(getLocalizationSeed(pack)).toBe(seed);
  });

  it('leaves exactly one market with no reviewer, and maps the rest', () => {
    const empty = seed.reviewers.filter((r) => !r.reviewerId || !r.legalId);
    expect(empty.map((r) => r.id)).toEqual([marketIdOf(NO_REVIEWER_LOCALE)]);
    expect(seed.reviewers).toHaveLength(seed.markets.length);
  });

  it('puts every market in a region of this pack, and every market reads a supported language', () => {
    for (const market of seed.markets) expect(db.regions.some((r) => r.id === market.regionId)).toBe(true);
    expect(seed.markets.some((m) => m.locale === 'ar-SA')).toBe(true);
    expect(seed.markets.some((m) => m.locale === 'ja-JP')).toBe(true);
  });

  it('makes one task per entry and market, and never a published task', () => {
    const pairs = seed.tasks.map((t) => `${t.entryId}|${t.marketId}`);
    expect(new Set(pairs).size).toBe(pairs.length);
    expect(seed.tasks.every((t) => (TASK_STATUSES as readonly string[]).includes(t.status))).toBe(true);
    expect(TASK_STATUSES as readonly string[]).not.toContain('Published');
  });

  it('shows every matrix status, so the matrix has each one to draw', () => {
    const shown = new Set(
      seed.tasks.map((t) => marketStatus(entryOf(pack, t.entryId), t.marketId, seed.tasks, seed.liveVersions)),
    );
    expect([...shown].sort()).toEqual([...MARKET_STATUSES].sort());
  });

  it('seeds the states each acceptance check needs', () => {
    expect(draftState(states.machineInReview)).toBe('Machine draft');
    expect(states.humanInReview.machineDrafted).toBe(false);
    expect(states.returned.returnComment).not.toBe('');
    expect(states.notStarted.target).toEqual({});
    expect(states.version(states.fallback)?.fallbackFields).toEqual(['summary']);
    expect(states.prohibited).toBeDefined();
    expect(openFailures(seed.tasks, seed.deliveries).map((t) => t.id)).toEqual([states.failed.id]);
    expect(draftState(states.live)).toBe('Machine draft, human approved');
    expect(states.otherAgency).toBeDefined();
  });

  it('routes a seeded approval through two real lanes where the marketing lead covers the brand', () => {
    const approvals = seed.reviews.filter((r) => r.decision === 'Approved');
    expect(approvals.length).toBeGreaterThan(0);
    for (const review of approvals) {
      const task = seed.tasks.find((t) => t.id === review.taskId) as TranslationTask;
      expect(task.approvedBy).toBe(review.actorId);
      expect(Object.keys(task.signOffs).sort()).toEqual([...ALL_CHECKS].sort());
    }
    expect(seed.reviews.filter((r) => r.decision === 'Returned').every((r) => r.comment !== '')).toBe(true);
  });

  it('gives each brand a glossary of its own, beside the corporate one', () => {
    expect(seed.glossaries.filter((g) => g.brandId === '').map((g) => g.id)).toEqual([CORPORATE_GLOSSARY_ID]);
    for (const brand of db.brands) expect(seed.glossaries.some((g) => g.brandId === brand.id)).toBe(true);
    expect(db.glossaryTerms.every((t) => seed.terms.some((row) => row.lexiconId === t.id))).toBe(true);
    const owned = seed.terms.filter((t) => t.glossaryId !== CORPORATE_GLOSSARY_ID);
    expect(new Set(owned.map((t) => t.glossaryId)).size).toBeGreaterThan(1);
  });

  it('gives the seeded work glossary terms to mark in source and in target', () => {
    const terms = (task: TranslationTask) => termsIn(task.glossaryId, seed.terms);
    const marked = (text: string, list: BrandTerm[]) => glossarySegments(text, list).some((s) => s.term);
    const entry = entryOf(pack, states.machineInReview.entryId);
    const source = Object.values(entry.fields).join(' ');
    expect(marked(source, sourceTerms(terms(states.machineInReview), entry.locale))).toBe(true);
    const inTarget = targetTerms(terms(states.machineInReview), states.machineInReview.locale, entry.locale);
    expect(marked(Object.values(states.machineInReview.target).join(' '), inTarget)).toBe(true);
  });

  it('has a tone rule for every persona', () => {
    const personas = getBrandMarketSeed(pack).personas;
    expect(seed.toneRules.map((r) => r.personaId).sort()).toEqual(personas.map((p) => p.id).sort());
    expect(seed.toneRules.every((r) => r.rule.trim() !== '')).toBe(true);
  });

  it('seeds the vendor work on a brand the agency user holds, and another agency beside it', () => {
    const vendor = actorFor(pack, TRANSLATION_VENDOR_ROLE);
    const own = seed.tasks.filter((t) => seesTask(vendor, t));
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((t) => vendor.brandIds.includes(t.brandId))).toBe(true);
    expect(seesTask(vendor, states.otherAgency)).toBe(false);
  });

  it('leaves a source from each side of the model where the pack has both', () => {
    const edb = getEnterpriseDB(pack);
    const models = new Set(seed.requests.map((r) => businessModelOf(r.brandId, edb)));
    expect(models.size).toBeGreaterThan(1);
  });
});

describe.each(PACKS)('FR-6.4.01 translation request on the %s pack', (pack) => {
  const ctx = contextFor(pack);
  const seed = getLocalizationSeed(pack);
  const free = ctx.entries.find((e) => e.state !== 'Archived' && !seed.tasks.some((t) => t.entryId === e.id)) as ContentEntry;
  const draft = (patch = {}) => ({
    ...emptyRequestDraft(free.id),
    marketIds: [marketIdOf('fr-FR'), marketIdOf('ja-JP')],
    glossaryId: glossaryIdOf(free.brandId),
    dueDate: TODAY,
    ...patch,
  });

  it('accepts a whole request and makes one task per market, each named for its reviewers', () => {
    expect(hasErrors(validateRequest(draft(), ctx))).toBe(false);
    const { request, tasks } = requestWrites(draft(), free, ctx, 'LRQ-900', 'STK-X');
    expect(request.marketIds).toHaveLength(2);
    expect(tasks.map((t) => t.marketId).sort()).toEqual(request.marketIds.slice().sort());
    for (const task of tasks) {
      expect(task.status).toBe('Not started');
      expect(task.reviewerId).not.toBe('');
      expect(task.legalId).not.toBe('');
      expect(task.dueDate).toBe(TODAY);
      expect(task.glossaryId).toBe(glossaryIdOf(free.brandId));
    }
  });

  it('refuses a market with no local reviewer', () => {
    const market = seed.markets.find((m) => m.locale === NO_REVIEWER_LOCALE) as LocMarket;
    expect(marketBlock({ market, entry: free, ...ctx })).toMatch(/no local reviewer/);
    const errors = validateRequest(draft({ marketIds: [market.id] }), ctx);
    expect(errors.marketIds).toMatch(/cannot be assigned/);
  });

  it('lets that market be assigned once the map names someone', () => {
    const market = seed.markets.find((m) => m.locale === NO_REVIEWER_LOCALE) as LocMarket;
    const reviewers = ctx.reviewers.map((row) =>
      row.id === market.id ? { ...row, reviewerId: roleHolder(pack, LOCAL_MARKETING_ROLE).id, legalId: roleHolder(pack, LOCAL_LEGAL_ROLE).id } : row,
    );
    expect(marketBlock({ market, entry: free, ...ctx, reviewers })).toBeNull();
  });

  it('asks for every field next to it, and keeps the rules on dates, glossaries and sources', () => {
    const errors = validateRequest(emptyRequestDraft(), ctx);
    expect(Object.keys(errors).sort()).toEqual(['dueDate', 'entryId', 'glossaryId', 'marketIds']);
    expect(validateRequest(draft({ dueDate: '2000-01-01' }), ctx).dueDate).toMatch(/past/);
    const archived = { ...free, state: 'Archived' as const };
    expect(validateRequest(draft(), { ...ctx, entries: [archived] }).entryId).toMatch(/archived/);
  });

  it("refuses another brand's glossary, and offers only the brand's own and the corporate one (SC-04)", () => {
    const other = seed.glossaries.find((g) => g.brandId !== '' && g.brandId !== free.brandId) as { id: string };
    expect(validateRequest(draft({ glossaryId: other.id }), ctx).glossaryId).toMatch(/another brand/);
    expect(glossariesFor(free.brandId, seed.glossaries).map((g) => g.id).sort()).toEqual(
      [CORPORATE_GLOSSARY_ID, glossaryIdOf(free.brandId)].sort(),
    );
    expect(hasErrors(validateRequest(draft({ glossaryId: CORPORATE_GLOSSARY_ID }), ctx))).toBe(false);
  });

  it('refuses a second task for the same entry and market, and the source language itself', () => {
    const task = seed.tasks[0];
    const entry = entryOf(pack, task.entryId);
    const market = seed.markets.find((m) => m.id === task.marketId) as LocMarket;
    expect(marketBlock({ market, entry, ...ctx })).toMatch(/already has a task/);
    expect(marketBlock({ market, entry: { ...entry, id: 'ENT-X', locale: market.locale }, ...ctx })).toMatch(/source language/);
  });
});

describe('FR-6.4.01 reviewers and brand rights', () => {
  const people = [
    { id: 'LEAD', brandIds: ['B1'] },
    { id: 'LEGAL', brandIds: ['B1', 'B2'] },
  ];
  const rows: MarketReviewers[] = [{ id: 'M1', reviewerId: 'LEAD', legalId: 'LEGAL' }];

  /* R53: legal no longer takes the culture lane too. With no marketing lead on the brand the
     market has no culture reviewer, so it cannot be assigned until one is named. */
  it('passes a marketing lead over on a brand they hold no rights on, and never doubles legal into culture (SC-16, R53)', () => {
    expect(assignedReviewers('M1', 'B1', rows, people)).toEqual({ reviewerId: 'LEAD', legalId: 'LEGAL' });
    expect(assignedReviewers('M1', 'B2', rows, people)).toEqual({ reviewerId: '', legalId: 'LEGAL' });
  });

  it('treats a market as unmapped when nobody on it holds the brand', () => {
    expect(assignedReviewers('M1', 'B3', rows, people)).toEqual({ reviewerId: '', legalId: '' });
    const market: LocMarket = { id: 'M1', name: 'Market', locale: 'fr-FR', regionId: 'R' };
    const block = marketBlock({ market, entry: { id: 'E', brandId: 'B3', locale: 'en-GB' }, reviewers: rows, people, tasks: [] });
    expect(block).toMatch(/no local reviewer for this brand/);
  });

  it('wants both seats filled on the map', () => {
    expect(hasErrors(validateReviewerRow({ reviewerId: 'A', legalId: '' }))).toBe(true);
    expect(hasErrors(validateReviewerRow({ reviewerId: 'A', legalId: 'B' }))).toBe(false);
  });

  it('numbers requests after the highest one', () => {
    expect(nextRequestId([{ id: 'LRQ-007' }, { id: 'other' }])).toBe('LRQ-008');
    expect(nextRequestId([])).toBe('LRQ-001');
  });
});

const term = (patch: Partial<BrandTerm>): BrandTerm => ({
  id: 'T', glossaryId: 'G', term: 'term', approved: 'term', avoid: [], locale: 'en-GB', kind: 'Name', lexiconId: '', aliases: [], ...patch,
});

describe('FR-6.4.02 glossary highlighting', () => {
  it('marks a term, whatever its case or hyphen, and only whole words', () => {
    const zero = term({ term: 'zero trust' });
    const segments = glossarySegments('Our Zero-Trust webinar on zero trusted things', [zero]);
    expect(segments.filter((s) => s.term).map((s) => s.text)).toEqual(['Zero-Trust']);
    expect(segments.map((s) => s.text).join('')).toBe('Our Zero-Trust webinar on zero trusted things');
  });

  it('prefers the longest term', () => {
    const terms = [term({ id: 'A', term: 'Volt' }), term({ id: 'B', term: 'Volt 5G' })];
    expect(glossarySegments('The Volt 5G is here', terms).find((s) => s.term)?.term?.id).toBe('B');
  });

  it('finds Japanese and Arabic terms inside running text, which has no word spaces', () => {
    const ja = term({ term: 'ボルト5G', locale: 'ja-JP' });
    expect(glossarySegments('新しいボルト5Gです', [ja]).some((s) => s.term)).toBe(true);
    const ar = term({ term: 'الطلب المسبق', locale: 'ar-SA' });
    expect(glossarySegments('افتح الطلب المسبق الآن', [ar]).find((s) => s.term)?.text).toBe('الطلب المسبق');
  });

  it('counts a short form, such as a product name without its brand', () => {
    const product = term({ term: 'Sunhaven Home Battery', aliases: ['Home Battery'] });
    expect(termsUsed('Home battery launch email', [product])).toEqual([product]);
  });

  it('marks the approved form as well as the term, without its usage note', () => {
    const rule = term({ term: 'autonomie', approved: 'autonomie de la batterie (toujours accompagnée de la note)' });
    expect(approvedForm(rule.approved)).toBe('autonomie de la batterie');
    expect(termsUsed('Une autonomie de la batterie', [rule])).toEqual([rule]);
  });

  it('marks source-language terms in the source and target-language terms in the target', () => {
    const en = term({ id: 'EN', locale: 'en-US', kind: 'Wording' });
    const name = term({ id: 'NAME', locale: 'en-GB', kind: 'Name' });
    const fr = term({ id: 'FR', locale: 'fr-FR' });
    expect(sourceTerms([en, name, fr], 'en-GB').map((t) => t.id)).toEqual(['EN', 'NAME']);
    expect(targetTerms([en, name, fr], 'fr-FR', 'en-GB').map((t) => t.id)).toEqual(['NAME', 'FR']);
  });

  it('flags a rendering the glossary says to avoid, in the target language only', () => {
    const rule = term({ term: 'précommande', approved: 'précommande', avoid: ['pre-order', 'réservation'], locale: 'fr-FR' });
    expect(avoidHits('La réservation ouvre', [rule], 'fr-FR')).toEqual([{ termId: 'T', found: 'réservation', approved: 'précommande' }]);
    expect(avoidHits('La réservation ouvre', [rule], 'de-DE')).toEqual([]);
    const script = term({ term: 'x', avoid: ['Aureon (بالحروف اللاتينية داخل نص عربي)'], locale: 'ar-SA' });
    expect(avoidHits('هذا Aureon', [script], 'ar-SA')).toHaveLength(1);
  });
});

describe('FR-6.4.02 machine draft', () => {
  const entry = { fields: { title: 'Volt 5G launch', summary: 'Short', body: 'Long' } };
  const keys = ['title', 'summary', 'body'];
  const task = getLocalizationSeed('default').tasks.find((t) => t.status === 'Not started') as TranslationTask;

  it('labels the draft, keeps the source and its terms, and gives the same draft every time', () => {
    const text = machineDraftText('Volt 5G launch', 'ja-JP');
    expect(text).toContain(MACHINE_DRAFT_LABEL);
    expect(text).toContain('not a translation');
    expect(text).toContain('ja-JP');
    expect(text).toContain('Volt 5G launch');
    expect(machineDraftText('Volt 5G launch', 'ja-JP')).toBe(text);
  });

  it('fills empty fields only, so what a person wrote stands', () => {
    const patch = machineDraftPatch({ ...task, target: { title: 'Human title' } }, entry, keys);
    expect(patch?.target?.title).toBe('Human title');
    expect(patch?.target?.summary).toContain(MACHINE_DRAFT_LABEL);
    expect(patch?.machineDrafted).toBe(true);
    expect(patch?.status).toBe('In translation');
  });

  it('has nothing to do when every field has text', () => {
    expect(machineDraftPatch({ ...task, target: { title: 'a', summary: 'b', body: 'c' } }, entry, keys)).toBeNull();
  });

  it('stays a machine draft when a person edits it, and until a human approves it', () => {
    const drafted = { ...task, ...machineDraftPatch(task, entry, keys) };
    const edited = { ...drafted, ...saveTargetPatch(drafted, { ...drafted.target, title: 'Human title' }) };
    expect(draftState(edited)).toBe('Machine draft');
    expect(draftState({ ...edited, approvedBy: 'STK-1' })).toBe('Machine draft, human approved');
  });

  it('goes back to a draft when the approval is reopened', () => {
    const approved = { ...task, machineDrafted: true, status: 'Approved' as const, approvedBy: 'STK-1' };
    const reopened = { ...approved, ...reopenPatch(approved) };
    expect(draftState(reopened)).toBe('Machine draft');
    expect(reopened.round).toBe(task.round + 1);
  });

  it('starts a task on the first change, and saves nothing when nothing changed', () => {
    expect(saveTargetPatch(task, {})).toBeNull();
    expect(saveTargetPatch(task, { title: 'x' })?.status).toBe('In translation');
  });

  it('will not send an empty task for review', () => {
    expect(submitRefusal(task, keys)).toMatch(/before sending/);
    expect(submitRefusal({ ...task, target: { title: 'x' } }, keys)).toBeNull();
    expect(submitRefusal({ ...task, target: { title: 'x' }, status: 'In review' }, keys)).toMatch(/not with the translator/);
  });

  it('counts only text fields, so links and dates are not translated', () => {
    const type = {
      fields: [
        { key: 'title', kind: 'Short text' },
        { key: 'body', kind: 'Long text' },
        { key: 'ctaUrl', kind: 'URL' },
      ],
    } as never;
    expect(translatableKeys({ fields: { title: 'a', body: 'b', 'body@PER-1': 'c', ctaUrl: 'https://x', summary: '' } }, type)).toEqual(['title', 'body', 'body@PER-1']);
    expect(fieldLabelOf('body@PER-1', { fields: [{ key: 'body', label: 'Body' }] } as never, () => 'Sam')).toBe('Body (Sam)');
  });
});

describe.each(PACKS)('FR-6.4.02 a machine draft cannot be published without human approval on the %s pack', (pack) => {
  const { machineInReview, live, seed } = seeded(pack);

  it('blocks the seeded machine draft by name', () => {
    const gate = gateFor(pack, machineInReview);
    expect(gate.machineDraft).toBe(true);
    expect(gate.blocked).toBe(true);
    expect(gate.reasons).toContain(MACHINE_DRAFT_BLOCK);
  });

  it('blocks it even with a delivered version beside it and every other check clear', () => {
    const entry = entryOf(pack, machineInReview.entryId);
    const { version } = deliverWrites({
      task: machineInReview,
      entry,
      market: seed.markets.find((m) => m.id === machineInReview.marketId) as LocMarket,
      keys: keysFor(pack, entry),
      deliveries: [],
      current: undefined,
      failNext: false,
      actorId: 'STK-X',
    });
    expect(gateFor(pack, machineInReview, { version: version as LocaleVersion }).reasons).toContain(MACHINE_DRAFT_BLOCK);
  });

  it('does not take a status or a tool name for human approval', () => {
    const forged = { ...machineInReview, status: 'Approved' as const, approvedBy: 'MT-ENGINE' };
    expect(humanApproved(forged, getPackDB(pack).stakeholders)).toBe(false);
    expect(gateFor(pack, forged).reasons).toContain(MACHINE_DRAFT_BLOCK);
    expect(deliveryRefusal(forged, undefined, getPackDB(pack).stakeholders)).toMatch(/human reviewer/);
  });

  it('clears once a human reviewer approves it', () => {
    const gate = gateFor(pack, { ...live, status: 'Approved' }, { live: undefined });
    expect(gate.machineDraft).toBe(false);
    expect(gate.blocked).toBe(false);
  });
});

describe.each(PACKS)('FR-6.4.03 local review on the %s pack', (pack) => {
  const { machineInReview: task, humanInReview } = seeded(pack);
  const reviewer = task.reviewerId;
  const legal = task.legalId;

  it('requires a comment to return, and writes nothing without one', () => {
    for (const comment of ['', '   ']) {
      const writes = returnWrites({ task, actorId: legal, comment });
      expect(writes.error).toBe(RETURN_NEEDS_COMMENT);
      expect(writes.patch).toBeUndefined();
      expect(writes.review).toBeUndefined();
      expect(validateReturn(comment)).toBe(RETURN_NEEDS_COMMENT);
    }
  });

  it('sends a return back to the translator with the comment', () => {
    const writes = returnWrites({ task, actorId: legal, comment: '  Wrong disclaimer  ' });
    expect(writes.patch?.status).toBe('In translation');
    expect(writes.patch?.returnComment).toBe('Wrong disclaimer');
    expect(writes.patch?.round).toBe(task.round + 1);
    expect(writes.review?.decision).toBe('Returned');
    expect(writes.review?.comment).toBe('Wrong disclaimer');
  });

  it('refuses anyone not named on the task, and any task not in review', () => {
    expect(reviewRefusal(task, 'STK-NOBODY')).toMatch(/Only the local reviewer/);
    expect(returnWrites({ task, actorId: 'STK-NOBODY', comment: 'x' }).error).toMatch(/Only the local reviewer/);
    expect(passWrites({ task, actorId: 'STK-NOBODY', ticked: ALL_CHECKS }).error).toMatch(/Only the local reviewer/);
    expect(reviewRefusal({ ...task, status: 'In translation' }, legal)).toMatch(/not in review/);
  });

  it('needs every check the reviewer owns before they can pass', () => {
    const owned = checksOwnedBy(task, legal);
    expect(passWrites({ task, actorId: legal, ticked: owned.slice(1) }).error).toMatch(/Confirm/);
    expect(passWrites({ task, actorId: legal, ticked: [] }).patch).toBeUndefined();
  });

  it('checks culture, claims and legal wording, and approves only when all three are passed', () => {
    expect(ALL_CHECKS).toEqual(['culture', 'claims', 'legal']);
    let current = task;
    const decisions: string[] = [];
    for (const actorId of new Set([reviewer, legal])) {
      const writes = passWrites({ task: current, actorId, ticked: ALL_CHECKS, at: '2026-08-13T09:00:00Z' });
      expect(writes.error).toBeUndefined();
      current = { ...current, ...writes.patch };
      decisions.push(writes.review?.decision as string);
    }
    expect(decisions[decisions.length - 1]).toBe('Approved');
    expect(current.status).toBe('Approved');
    expect(humanApproved(current, getPackDB(pack).stakeholders)).toBe(true);
    expect(draftState(current)).toBe('Machine draft, human approved');
  });

  it('keeps a lane already signed from signing twice', () => {
    /* R53: a task with no distinct culture reviewer has no culture lane to sign. */
    if (!humanInReview.reviewerId || humanInReview.reviewerId === humanInReview.legalId) return;
    expect(humanInReview.signOffs.culture).toBe(humanInReview.reviewerId);
    expect(passWrites({ task: humanInReview, actorId: humanInReview.reviewerId, ticked: ALL_CHECKS }).error).toMatch(/already passed/);
  });
});

describe('FR-6.4.03 lanes', () => {
  const task = { reviewerId: 'LEAD', legalId: 'LEGAL' };

  it('gives culture to the local reviewer, and claims and legal wording to local legal', () => {
    expect(checksOwnedBy(task, 'LEAD')).toEqual(['culture']);
    expect(checksOwnedBy(task, 'LEGAL')).toEqual(['claims', 'legal']);
    expect(checksOwnedBy(task, 'OTHER')).toEqual([]);
  });

  it('gives local legal all three where nobody else covers the brand', () => {
    expect(checksOwnedBy({ reviewerId: 'LEGAL', legalId: 'LEGAL' }, 'LEGAL')).toEqual(['culture', 'claims', 'legal']);
  });
});

describe.each(PACKS)('FR-6.4.04 market status on the %s pack', (pack) => {
  const { fallback, prohibited, live, seed } = seeded(pack);

  it('shows published for a market with a live record and approved for one without', () => {
    expect(marketStatus(entryOf(pack, live.entryId), live.marketId, seed.tasks, seed.liveVersions)).toBe('Published');
    for (const task of [fallback, prohibited]) {
      expect(task.status).toBe('Approved');
      expect(seed.localeVersions.some((v) => v.taskId === task.id)).toBe(true);
      expect(marketStatus(entryOf(pack, task.entryId), task.marketId, seed.tasks, seed.liveVersions)).toBe('Approved');
    }
  });

  it('reads the live record, not the task, in both directions', () => {
    const entry = entryOf(pack, live.entryId);
    expect(marketStatus(entry, live.marketId, seed.tasks, [])).toBe('Approved');
    const notLive = seed.tasks.filter((t) => t.id !== live.id);
    expect(marketStatus(entry, live.marketId, notLive, seed.liveVersions)).toBe('Published');
  });

  it('takes a market off published when the source is archived', () => {
    const entry = { ...entryOf(pack, live.entryId), state: 'Archived' as const };
    expect(isLocaleLive(entry, live.marketId, seed.liveVersions)).toBe(false);
  });

  it('says what is happening behind a live version', () => {
    const reopened = seed.tasks.map((t) => (t.id === live.id ? { ...t, ...reopenPatch(t) } : t));
    const [row] = matrixRows({
      entries: [entryOf(pack, live.entryId)],
      markets: seed.markets,
      tasks: reopened,
      versions: seed.localeVersions,
      live: seed.liveVersions,
      actor: actorFor(pack, 'CMO'),
    });
    expect(row.cells[live.marketId].status).toBe('Published');
    expect(row.cells[live.marketId].note).toBe('Update in translation');
  });

  it('flags a cell whose version is on fallback, and defaults an untouched market to not started', () => {
    const [row] = matrixRows({
      entries: [entryOf(pack, fallback.entryId)],
      markets: seed.markets,
      tasks: seed.tasks,
      versions: seed.localeVersions,
      live: seed.liveVersions,
      actor: actorFor(pack, 'CMO'),
    });
    expect(row.cells[fallback.marketId].flagged).toBe(true);
    expect(row.cells[marketIdOf(NO_REVIEWER_LOCALE)]).toMatchObject({ status: 'Not started', taskId: null, masked: false });
  });
});

describe.each(PACKS)('FR-6.4.05 locale delivery on the %s pack', (pack) => {
  const { fallback, failed, version, seed } = seeded(pack);
  const entry = entryOf(pack, fallback.entryId);
  const keys = keysFor(pack, entry);
  const market = seed.markets.find((m) => m.id === fallback.marketId) as LocMarket;

  it('falls a missing field back to the source language, and flags it', () => {
    const delivered = version(fallback) as LocaleVersion;
    expect(delivered.fallbackFields).toEqual(['summary']);
    expect(delivered.fields.summary).toBe(entry.fields.summary);
    expect(delivered.fields.title).toBe(fallback.target.title);
    const fields = localeFields(delivered, keys);
    expect(fields.find((f) => f.key === 'summary')).toMatchObject({ fallback: true, locale: entry.locale });
    expect(fields.find((f) => f.key === 'title')).toMatchObject({ fallback: false, locale: market.locale });
  });

  it('carries the flag to the publish check without blocking on it', () => {
    const gate = gateFor(pack, fallback);
    expect(gate.warnings).toEqual(['summary falls back to the source language.']);
    expect(gate.blocked).toBe(false);
  });

  it('counts a whitespace-only field as missing', () => {
    expect(resolveLocaleFields(entry, { ...fallback.target, title: '   ' }, keys).fallbackFields).toEqual(['title', 'summary']);
  });

  it('delivers to Contentful and the DAM together, with locale tags', () => {
    const writes = deliverWrites({ task: fallback, entry, market, keys, deliveries: seed.deliveries, current: undefined, failNext: false, actorId: 'STK-X' });
    expect(writes.rows.map((r) => r.target)).toEqual([...DELIVERY_TARGETS]);
    expect(new Set(writes.rows.map((r) => r.attempt)).size).toBe(1);
    for (const row of writes.rows) {
      expect(row.status).toBe(DELIVERED_STATUS);
      expect(row.tags).toEqual(localeTags(entry, market));
      expect(row.tags).toContain(`locale:${market.locale}`);
      expect(row.reference).toContain(market.locale);
    }
    expect(writes.version?.tags).toContain(`locale:${market.locale}`);
    expect(writes.version?.version).toBe(1);
  });

  it('writes no version when a delivery fails, and shows the last good sync', () => {
    const writes = deliverWrites({ task: failed, entry: entryOf(pack, failed.entryId), market, keys, deliveries: seed.deliveries, current: undefined, failNext: true, actorId: 'STK-X' });
    expect(writes.version).toBeNull();
    expect(writes.rows.every((r) => r.outcome === 'Failed' && r.status === FAILED_STATUS)).toBe(true);
    expect(lastSyncAt(seed.deliveries, 'Contentful')).not.toBeNull();
    expect(lastSyncAt(seed.deliveries, 'DAM')).not.toBeNull();
  });

  it('allows a retry after a failure, and no second delivery of the same text', () => {
    expect(deliveryRefusal(failed, undefined, getPackDB(pack).stakeholders)).toBeNull();
    expect(deliveryRefusal(fallback, version(fallback), getPackDB(pack).stakeholders)).toMatch(/already been delivered/);
    expect(deliveryRefusal({ ...fallback, round: fallback.round + 1 }, version(fallback), getPackDB(pack).stakeholders)).toBeNull();
  });

  it('counts up from the version already delivered', () => {
    const current = version(fallback) as LocaleVersion;
    const writes = deliverWrites({ task: fallback, entry, market, keys, deliveries: seed.deliveries, current, failNext: false, actorId: 'STK-X' });
    expect(writes.version?.version).toBe(current.version + 1);
  });

  it('asks for a new delivery when the delivered text is from an older round', () => {
    const newer = { ...fallback, round: fallback.round + 1 };
    expect(gateFor(pack, newer).reasons).toContain('Deliver the approved text to Contentful and the DAM first.');
  });

  it('copies a delivered version into a live record', () => {
    const delivered = version(fallback) as LocaleVersion;
    expect(liveFrom(delivered, 'STK-X', '2026-08-13T09:00:00Z')).toMatchObject({ id: delivered.id, version: delivered.version, actorId: 'STK-X' });
  });
});

describe.each(PACKS)('guardrail wording check on target text on the %s pack', (pack) => {
  const { prohibited, version, seed } = seeded(pack);
  const rules = getBrandMarketSeed(pack).rules;
  const banned = rules.find((r) => r.type === 'Prohibited claim' && r.brandId === '') as GuardrailRule;

  it('stops the seeded approved text with a prohibited phrase', () => {
    const gate = gateFor(pack, prohibited);
    expect(gate.blocked).toBe(true);
    expect(gate.wording.map((w) => w.ruleId)).toContain(banned.id);
    expect(gate.reasons.some((r) => r.includes(banned.wording))).toBe(true);
    expect(gate.machineDraft).toBe(false);
  });

  it('is what stops it: clean text behind the same approval passes', () => {
    const delivered = version(prohibited) as LocaleVersion;
    const clean = { ...delivered, fields: Object.fromEntries(Object.entries(delivered.fields).map(([k, v]) => [k, v.replace(banned.wording, '')])) };
    expect(gateFor(pack, prohibited, { version: clean }).blocked).toBe(false);
  });

  it('reads source text that fell back too, because it goes out as well', () => {
    const entry = entryOf(pack, prohibited.entryId);
    const dirty = { ...entry, fields: { ...entry.fields, summary: `Now ${banned.wording}.` } };
    const task = { ...prohibited, target: { ...prohibited.target, summary: '', body: 'Clean body' } };
    const gate = gateFor(pack, task, { entry: dirty, version: undefined });
    expect(gate.wording.map((w) => w.key)).toContain('summary');
  });

  it("does not hold one brand to another brand's rule", () => {
    const task = seed.tasks[0];
    const other: GuardrailRule = { id: 'R-X', brandId: 'BRD-OTHER', type: 'Prohibited claim', wording: 'edition', condition: '' };
    expect(wordingBlocks(task.brandId, { body: 'edition' }, [other])).toEqual([]);
    expect(wordingBlocks('BRD-OTHER', { body: 'edition' }, [other])).toHaveLength(1);
  });
});

describe.each(PACKS)('roles and scope on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const { seed, otherAgency, machineInReview } = seeded(pack);
  const vendor = actorFor(pack, TRANSLATION_VENDOR_ROLE);
  const manager = actorFor(pack, LOCALIZATION_MANAGER_ROLE);

  it('lets a vendor reach its assigned work only', () => {
    const mine = seed.tasks.filter((t) => seesTask(vendor, t));
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.length).toBeLessThan(seed.tasks.length);
    expect(mine.every((t) => t.vendorAgencyId === vendor.agencyId)).toBe(true);
    expect(canTranslate(vendor, mine[0])).toBe(true);
    expect(canTranslate(vendor, otherAgency)).toBe(false);
    expect(canManage(vendor, mine[0].brandId)).toBe(false);
  });

  it('stops a vendor seeing a task of an in-house translator, or one with no agency on its actor', () => {
    const inHouse = seed.tasks.find((t) => t.vendorAgencyId === '') as TranslationTask;
    expect(seesTask(vendor, inHouse)).toBe(false);
    expect(seesTask({ ...vendor, agencyId: null }, { ...inHouse, vendorAgencyId: '' })).toBe(false);
  });

  it("masks every other cell from a vendor, and the matrix only lists items with its work", () => {
    const mine = seed.tasks.filter((t) => seesTask(vendor, t));
    const entries = matrixEntries({ entries: entriesOf(pack), tasks: mine, actor: vendor, scope: { allowed: null }, db });
    expect(entries.map((e) => e.id).sort()).toEqual([...new Set(mine.map((t) => t.entryId))].sort());
    const rows = matrixRows({ entries, markets: seed.markets, tasks: mine, versions: [], live: [], actor: vendor });
    const cells = rows.flatMap((r) => Object.values(r.cells));
    expect(cells.filter((c) => !c.masked).length).toBe(mine.length);
    expect(cells.some((c) => c.masked)).toBe(true);
  });

  it('holds the manager to their brands (SC-16)', () => {
    expect(manager.role).toBe('Content Manager');
    for (const task of seed.tasks) expect(canManage(manager, task.brandId)).toBe(manager.brandIds.includes(task.brandId));
    expect(canManage(manager, 'BRD-NOT-THEIRS')).toBe(false);
  });

  it('keeps a brand glossary with its brand, and the corporate one with the enterprise owner (SC-05)', () => {
    const own = seed.glossaries.find((g) => manager.brandIds.includes(g.brandId)) as { brandId: string };
    const other = { brandId: 'BRD-NOT-THEIRS' };
    expect(canEditGlossary(manager, own)).toBe(true);
    expect(canEditGlossary(manager, other)).toBe(false);
    expect(canEditGlossary(manager, { brandId: '' })).toBe(false);
    expect(canEditGlossary(actorFor(pack, 'CMO'), { brandId: '' })).toBe(true);
  });

  it('filters by brand and region, and offers only the markets in the region', () => {
    const task = machineInReview;
    expect(inLocScope(task, { allowed: new Set([task.brandId]), regionId: task.regionId })).toBe(true);
    expect(inLocScope(task, { allowed: new Set(['BRD-OTHER']) })).toBe(false);
    expect(inLocScope(task, { allowed: null, regionId: 'REG-OTHER' })).toBe(false);
    expect(marketsInScope(seed.markets, task.regionId).every((m) => m.regionId === task.regionId)).toBe(true);
    expect(marketsInScope(seed.markets)).toHaveLength(seed.markets.length);
  });

  it('keeps a tile on every KPI with a unit, period and source, and counts from the records', () => {
    const tiles = localizationTiles({ tasks: seed.tasks, versions: seed.localeVersions, live: seed.liveVersions });
    expect(tiles).toHaveLength(4);
    for (const tile of tiles) {
      expect(tile.unitLabel).not.toBe('');
      expect(tile.periodLabel).not.toBe('');
      expect(tile.sourceLabel).not.toBe('');
      expect(tile.definition).not.toBe('');
    }
    expect(tiles[0].valueText).toBe(String(seed.liveVersions.length));
    expect(tiles[1].status).toBe('At risk');
  });
});

describe('glossary and tone', () => {
  const seed = getLocalizationSeed('default');

  it('reads the same record differently for each model', () => {
    expect(termLabel('Name', 'B2B')).toBe('Technical term');
    expect(termLabel('Wording', 'B2B')).toBe('Legal wording');
    expect(termLabel('Name', 'B2C')).toBe('Product name');
    expect(termLabel('Wording', 'B2C')).toBe('Regulatory label');
    expect(glossaryReading('B2B')).toMatch(/technical terms and legal wording/);
    expect(glossaryReading('B2C')).toMatch(/product names and regulatory labels/);
    expect(glossaryReading(null)).toMatch(/Each brand/);
  });

  it('splits names from wording with a condition', () => {
    expect(kindOfTerm({ term: 'pre-order', approved: 'Pre-order' })).toBe('Name');
    expect(kindOfTerm({ term: 'zero trust', approved: 'zero trust (lowercase)' })).toBe('Wording');
  });

  it('inherits corporate terms into a brand glossary, not the other way round', () => {
    const glossaryId = seed.glossaries.find((g) => g.brandId !== '')?.id as string;
    const rows = [term({ id: 'A', glossaryId: CORPORATE_GLOSSARY_ID }), term({ id: 'B', glossaryId }), term({ id: 'C', glossaryId: 'GLO-OTHER' })];
    expect(termsIn(glossaryId, rows).map((t) => t.id)).toEqual(['A', 'B']);
    expect(termsIn(CORPORATE_GLOSSARY_ID, rows).map((t) => t.id)).toEqual(['A']);
  });

  it('keeps the shared lexicon as the source of truth', () => {
    const lexicon: GlossaryTerm[] = [
      { id: 'GLS-1', term: 'new wording', approved: 'new wording', avoid: ['x'], locale: 'fr-FR', createdAt: '', updatedAt: '' },
      { id: 'GLS-2', term: 'added later', approved: 'added later', avoid: [], locale: 'en-US', createdAt: '', updatedAt: '' },
    ];
    const rows = [term({ id: 'GLS-1', lexiconId: 'GLS-1', glossaryId: 'G1' }), term({ id: 'GLS-3', lexiconId: 'GLS-3' }), term({ id: 'LGT-1', lexiconId: '' })];
    const live = liveTerms(rows, lexicon);
    expect(live.find((t) => t.id === 'GLS-1')).toMatchObject({ term: 'new wording', glossaryId: 'G1', avoid: ['x'] });
    expect(live.some((t) => t.id === 'GLS-3')).toBe(false);
    expect(live.some((t) => t.id === 'LGT-1')).toBe(true);
    expect(live.find((t) => t.id === 'GLS-2')?.glossaryId).toBe(CORPORATE_GLOSSARY_ID);
  });

  it('validates a new term, and refuses a duplicate in the same language', () => {
    const draft = { ...emptyTermDraft('G'), term: 'term', approved: 'term', locale: 'en-GB' };
    expect(Object.keys(validateTermDraft(emptyTermDraft('G'), [])).sort()).toEqual(['approved', 'locale', 'term']);
    expect(hasErrors(validateTermDraft(emptyTermDraft('G'), []))).toBe(true);
    expect(hasErrors(validateTermDraft(draft, []))).toBe(false);
    expect(validateTermDraft(draft, [term({ glossaryId: 'G' })]).term).toMatch(/already has/);
    expect(termFromDraft({ ...draft, avoid: 'a, b,' }).avoid).toEqual(['a', 'b']);
  });

  it('applies the tone rule of the personas on the entry', () => {
    const rules = [{ id: 'A', personaId: 'P1', rule: 'x' }, { id: 'B', personaId: 'P2', rule: 'y' }];
    expect(toneRulesFor({ personaIds: ['P2'] }, rules).map((r) => r.id)).toEqual(['B']);
  });

  it('names the spec roles on screen', () => {
    for (const role of ['CMO', 'Content Manager', 'Agency User', 'Brand Manager', 'Legal/Compliance Reviewer', 'Executive'] as AppRole[]) {
      const note = localizationRoleNote(role);
      expect(note).toContain('Localization manager is held by Content Manager');
      expect(note).toContain('local legal by Legal/Compliance Reviewer');
    }
  });
});

describe('the mounted page', () => {
  /* The page reads the active pack, so these use its seed. */
  const pack: DemoPackId = 'default';
  const seed = getLocalizationSeed(pack);
  const states = seeded(pack);
  const db = getSeedDB();

  const view = {} as {
    tasks: Collection<TranslationTask>;
    requests: Collection<TranslationRequest>;
    reviews: Collection<ReviewRecord>;
    versions: Collection<LocaleVersion>;
    live: Collection<LocaleLiveVersion>;
    deliveries: Collection<LocaleDelivery>;
    reviewers: Collection<MarketReviewers>;
  };

  function Probe() {
    view.tasks = useCollection<TranslationTask>(LOCALIZATION_COLLECTIONS.tasks, seed.tasks);
    view.requests = useCollection<TranslationRequest>(LOCALIZATION_COLLECTIONS.requests, seed.requests);
    view.reviews = useCollection<ReviewRecord>(LOCALIZATION_COLLECTIONS.reviews, seed.reviews);
    view.versions = useCollection<LocaleVersion>(LOCALIZATION_COLLECTIONS.localeVersions, seed.localeVersions);
    view.live = useCollection<LocaleLiveVersion>(LOCALIZATION_COLLECTIONS.liveVersions, seed.liveVersions);
    view.deliveries = useCollection<LocaleDelivery>(LOCALIZATION_COLLECTIONS.deliveries, seed.deliveries);
    view.reviewers = useCollection<MarketReviewers>(LOCALIZATION_COLLECTIONS.reviewers, seed.reviewers);
    return null;
  }

  function ScopeTo({ scope, children }: { scope: Scope; children: ReactNode }) {
    const { setScope } = useScope();
    useEffect(() => setScope(scope), [scope, setScope]);
    return children;
  }

  const mount = (query: string, role: AppRole = 'CMO', scope: Scope = {}) => {
    localStorage.setItem('marcomm-role', role);
    return render(
      h(
        MemoryRouter,
        { initialEntries: [`/localization?${query}`] },
        h(RoleProvider, null, h(ScopeProvider, null, h(DataProvider, null, h(TooltipProvider, null, h(ScopeTo, { scope, children: h(LocalizationPage) }), h(Probe), h(DeliveryFailureControls))))),
      ) as never,
    );
  };

  /* ADMIN-002: "Make the next delivery fail" is set from Administration > Demo controls. */
  const failNext = (group: string, label: string) => {
    fireEvent.click(within(screen.getByRole('group', { name: group })).getByRole('switch', { name: label }));
    const confirm = screen.queryByTestId('decision-confirm');
    if (confirm) fireEvent.click(within(confirm).getByRole('button', { name: 'Turn on' }));
  };

  const pick = (label: string, option: string | RegExp) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const tab = (name: string | RegExp) => fireEvent.mouseDown(screen.getByRole('tab', { name }));
  const taskOf = (id: string) => view.tasks.records.find((t) => t.id === id) as TranslationTask;
  const liveOf = (task: TranslationTask) => view.live.records.find((l) => l.id === localeVersionId(task.entryId, task.marketId));
  const cellOf = (task: TranslationTask) =>
    screen.getAllByTestId('matrix-cell').find((c) => c.dataset.entry === task.entryId && c.dataset.market === task.marketId) as HTMLElement;
  const rolePerson = (role: AppRole) => db.stakeholders.find((s) => s.role === role) as Stakeholder;

  /** Both lanes sign in turn. The store carries over because a write persists it. */
  const signOff = (task: TranslationTask) => {
    const lead = mount(`tab=review&task=${task.id}`, LOCAL_MARKETING_ROLE);
    fireEvent.click(screen.getByLabelText('Culture'));
    click('Approve');
    lead.unmount();
    const legal = mount(`tab=review&task=${task.id}`, LOCAL_LEGAL_ROLE);
    fireEvent.click(screen.getByLabelText('Claims'));
    fireEvent.click(screen.getByLabelText('Legal wording'));
    click('Approve');
    legal.unmount();
  };

  beforeEach(() => {
    localStorage.clear();
    Element.prototype.scrollIntoView = () => undefined;
    Element.prototype.hasPointerCapture = () => false;
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.mocked(exportCsv).mockClear();
  });

  it('shows the scope, the role mapping and a governed tile for each KPI', () => {
    const brand = db.brands[0];
    mount('', 'CMO', { brandId: brand.id });
    expect(screen.getByText(new RegExp(`Scope: ${brand.name}`))).toBeInTheDocument();
    expect(screen.getByTestId('role-note')).toHaveTextContent('Localization manager is held by Content Manager');
    expect(screen.getAllByTestId('governed-tile')).toHaveLength(4);
  });

  describe('FR-6.4.01', () => {
    const openDialog = (entry: ContentEntry) => {
      click('New translation request');
      pick('Source item', new RegExp(entry.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    };
    const free = entriesOf(pack).find((e) => e.state !== 'Archived' && !seed.tasks.some((t) => t.entryId === e.id)) as ContentEntry;
    const optionFor = (locale: string) =>
      screen.getAllByTestId('market-option').find((o) => o.dataset.marketId === marketIdOf(locale)) as HTMLElement;

    it('will not let a market with no local reviewer be ticked, and says why', () => {
      mount('', 'CMO');
      openDialog(free);
      const row = optionFor(NO_REVIEWER_LOCALE);
      expect(within(row).getByRole('checkbox')).toBeDisabled();
      expect(within(row).getByTestId('market-block')).toHaveTextContent(/no local reviewer/);
      expect(within(optionFor('fr-FR')).getByRole('checkbox')).toBeEnabled();
    });

    it('creates one task per market ticked', () => {
      mount('', 'CMO');
      const before = view.tasks.records.length;
      openDialog(free);
      fireEvent.click(within(optionFor('fr-FR')).getByRole('checkbox'));
      fireEvent.click(within(optionFor('ja-JP')).getByRole('checkbox'));
      type('Due date', TODAY);
      click('Create request');
      expect(view.tasks.records).toHaveLength(before + 2);
      const made = view.tasks.records.filter((t) => t.entryId === free.id);
      expect(made.map((t) => t.locale).sort()).toEqual(['fr-FR', 'ja-JP']);
      expect(made.every((t) => t.status === 'Not started')).toBe(true);
      expect(view.requests.records.filter((r) => r.entryId === free.id)).toHaveLength(1);
    });

    it('shows errors by the fields and in a summary, and keeps what was entered', () => {
      mount('', 'CMO');
      openDialog(free);
      type('Due date', '2000-01-01');
      click('Create request');
      expect(screen.getByRole('alert')).toHaveTextContent('to fix before saving');
      expect(screen.getAllByText('Choose at least one target market.').length).toBeGreaterThan(1);
      expect(screen.getByLabelText('Due date')).toHaveValue('2000-01-01');
      expect(view.requests.records).toHaveLength(seed.requests.length);
    });

    it('opens the market once the reviewer map names someone', () => {
      mount('tab=reviewers', 'CMO');
      const market = seed.markets.find((m) => m.locale === NO_REVIEWER_LOCALE) as LocMarket;
      click(`Set reviewers for ${market.name}`);
      click('Save reviewers');
      expect(screen.getAllByText('Choose a local reviewer.').length).toBeGreaterThan(0);
      pick('Local reviewer', rolePerson(LOCAL_MARKETING_ROLE).name);
      pick('Local legal', rolePerson(LOCAL_LEGAL_ROLE).name);
      click('Save reviewers');
      expect(view.reviewers.records.find((r) => r.id === market.id)?.legalId).toBe(rolePerson(LOCAL_LEGAL_ROLE).id);
      tab(/Requests/);
      openDialog(entriesOf(pack).find((e) => rolePerson(LOCAL_MARKETING_ROLE).brandIds.includes(e.brandId)) as ContentEntry);
      expect(within(optionFor(NO_REVIEWER_LOCALE)).getByRole('checkbox')).toBeEnabled();
    });

    it('gives only the manager and the CMO a way to request', () => {
      mount('', LOCAL_MARKETING_ROLE);
      expect(screen.queryByRole('button', { name: 'New translation request' })).toBeNull();
    });
  });

  describe('FR-6.4.02', () => {
    const { machineInReview, notStarted, returned, live } = states;

    it('sets source and target side by side, with terms marked in both', () => {
      const entry = entryOf(pack, live.entryId);
      mount(`tab=editor&task=${live.id}`);
      const fields = screen.getAllByTestId('editor-field');
      expect(fields.map((f) => f.dataset.field)).toEqual(keysFor(pack, entry));
      for (const field of fields) {
        expect(within(field).getByTestId('source-pane')).toBeInTheDocument();
        expect(within(field).getByTestId('target-pane')).toBeInTheDocument();
      }
      const body = fields.find((f) => f.dataset.field === 'body') as HTMLElement;
      expect(within(within(body).getByTestId('target-pane')).getAllByTestId('glossary-term').length).toBeGreaterThan(0);
    });

    it('renders Arabic target text right to left through LocaleText', () => {
      mount(`tab=editor&task=${machineInReview.id}`);
      const pane = screen.getAllByTestId('target-pane')[0];
      const text = pane.querySelector('p[lang="ar-SA"]') as HTMLElement;
      expect(text).toHaveAttribute('dir', 'rtl');
      expect(text).toHaveClass('font-rtl');
    });

    it('renders Japanese target text in the CJK face, and its textarea in the same face', () => {
      mount(`tab=editor&task=${returned.id}`);
      const pane = screen.getAllByTestId('target-pane')[0];
      expect(pane.querySelector('p[lang="ja-JP"]')).toHaveClass('font-cjk');
      expect(pane.querySelector('textarea')).toHaveClass('font-cjk');
    });

    it('marks a machine draft as a simulated draft and never as a translation', () => {
      mount(`tab=editor&task=${machineInReview.id}`);
      expect(screen.getByTestId('machine-draft-banner')).toHaveTextContent('It is not a translation');
      expect(screen.getByTestId('machine-draft-banner')).toHaveTextContent('until a human reviewer approves it');
      expect(screen.getByTestId('draft-state')).toHaveTextContent('Machine draft');
    });

    it('writes a labelled draft and keeps it marked after a person edits it', () => {
      mount(`tab=editor&task=${notStarted.id}`);
      click('Create machine draft');
      const task = taskOf(notStarted.id);
      expect(task.status).toBe('In translation');
      expect(task.target.title).toContain(MACHINE_DRAFT_LABEL);
      type(/^Title, /, 'Edited by a person');
      click('Save');
      expect(taskOf(notStarted.id).target.title).toBe('Edited by a person');
      expect(screen.getByTestId('draft-state')).toHaveTextContent('Machine draft');
    });

    it('stops the publish, says why, and writes no live record', () => {
      mount(`tab=editor&task=${machineInReview.id}`);
      click('Publish');
      expect(screen.getByTestId('publish-blocked')).toHaveTextContent(MACHINE_DRAFT_BLOCK);
      expect(liveOf(machineInReview)).toBeUndefined();
      expect(view.live.records).toHaveLength(seed.liveVersions.length);
    });

    it('will not deliver a machine draft either', () => {
      mount(`tab=editor&task=${machineInReview.id}`);
      expect(screen.getByRole('button', { name: 'Deliver' })).toBeDisabled();
    });
  });

  describe('FR-6.4.03', () => {
    const { machineInReview: task } = states;
    const legal = rolePerson(LOCAL_LEGAL_ROLE);

    it('refuses a return with no comment and writes nothing', () => {
      mount(`tab=review&task=${task.id}`, LOCAL_LEGAL_ROLE);
      const panel = within(screen.getByTestId('review-panel'));
      fireEvent.click(panel.getByRole('button', { name: 'Request changes' }));
      expect(panel.getByRole('alert')).toHaveTextContent(RETURN_NEEDS_COMMENT);
      expect(taskOf(task.id).status).toBe('In review');
      expect(view.reviews.records).toHaveLength(seed.reviews.length);
    });

    it('returns with a comment, which the translator then reads in the editor', () => {
      mount(`tab=review&task=${task.id}`, LOCAL_LEGAL_ROLE);
      type('Comment', 'The disclaimer is missing');
      click('Request changes');
      expect(taskOf(task.id)).toMatchObject({ status: 'In translation', returnComment: 'The disclaimer is missing' });
      expect(view.reviews.records.find((r) => r.taskId === task.id)).toMatchObject({ decision: 'Returned', actorId: legal.id });
    });

    it('needs both lanes: the marketing lead passes culture, and legal approves', () => {
      const first = mount(`tab=review&task=${task.id}`, LOCAL_MARKETING_ROLE);
      fireEvent.click(screen.getByLabelText('Culture'));
      expect(screen.getByLabelText('Claims')).toBeDisabled();
      click('Approve');
      expect(taskOf(task.id).status).toBe('In review');
      expect(taskOf(task.id).signOffs.culture).toBe(rolePerson(LOCAL_MARKETING_ROLE).id);
      first.unmount();

      mount(`tab=review&task=${task.id}`, LOCAL_LEGAL_ROLE);
      expect(screen.getByLabelText('Culture')).toBeDisabled();
      fireEvent.click(screen.getByLabelText('Claims'));
      fireEvent.click(screen.getByLabelText('Legal wording'));
      click('Approve');
      expect(taskOf(task.id)).toMatchObject({ status: 'Approved', approvedBy: legal.id });
    });

    it('will not approve until the checks are ticked', () => {
      mount(`tab=review&task=${task.id}`, LOCAL_LEGAL_ROLE);
      click('Approve');
      expect(screen.getByTestId('loc-refusal')).toHaveTextContent(/Confirm claims and legal wording/);
      expect(taskOf(task.id).status).toBe('In review');
    });

    it('leaves the page read only for someone not named on the task', () => {
      mount(`tab=review&task=${task.id}`, LOCALIZATION_MANAGER_ROLE);
      expect(screen.getByTestId('review-read-only')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Request changes/ })).toBeNull();
    });
  });

  describe('FR-6.4.04', () => {
    const { fallback, live, notStarted, machineInReview, returned } = states;

    it('shows each status, and an approved delivered market as approved rather than published', () => {
      mount('tab=status');
      expect(cellOf(live).dataset.status).toBe('Published');
      expect(cellOf(fallback).dataset.status).toBe('Approved');
      expect(cellOf(machineInReview).dataset.status).toBe('In review');
      expect(cellOf(returned).dataset.status).toBe('In translation');
      expect(cellOf(notStarted).dataset.status).toBe('Not started');
    });

    it('moves off published the moment the live record goes, though the task has not changed', () => {
      mount(`tab=delivery&task=${live.id}`);
      click('Withdraw');
      const dialog = within(screen.getByRole('alertdialog'));
      fireEvent.click(dialog.getByRole('button', { name: 'Withdraw' }));
      expect(liveOf(live)).toBeUndefined();
      expect(taskOf(live.id).status).toBe('Approved');
      tab('Market status');
      expect(cellOf(live).dataset.status).toBe('Approved');
    });
  });

  describe('FR-6.4.05', () => {
    const { fallback, failed, prohibited } = states;

    it('shows the fallback field in the source language, and flags it', () => {
      mount(`tab=delivery&task=${fallback.id}`);
      const entry = entryOf(pack, fallback.entryId);
      const summary = screen.getAllByTestId('locale-field').find((f) => f.dataset.field === 'summary') as HTMLElement;
      expect(summary.dataset.fallback).toBe('true');
      expect(summary.querySelector(`p[lang="${entry.locale}"]`)).toHaveTextContent(entry.fields.summary);
      expect(within(summary).getByTestId('loc-flag')).toHaveTextContent(/falls back to/);
      expect(screen.getAllByTestId('version-flag').length).toBeGreaterThan(0);
      expect(screen.getByTestId('locale-tags')).toHaveTextContent(`locale:${fallback.locale}`);
    });

    it('publishes a flagged version, and the market turns published through the live record', () => {
      mount(`tab=delivery&task=${fallback.id}`);
      click('Publish');
      expect(liveOf(fallback)).toMatchObject({ version: 1, fallbackFields: ['summary'] });
      tab('Market status');
      expect(cellOf(fallback).dataset.status).toBe('Published');
      expect(within(cellOf(fallback)).getByTestId('matrix-flag')).toBeInTheDocument();
    });

    it('shows the last successful sync on a failure, and the retry writes the version', () => {
      mount('tab=delivery');
      const failure = screen.getByTestId('delivery-failure');
      expect(failure).toHaveTextContent('Last successful sync: Contentful');
      expect(failure).toHaveTextContent('DAM');
      fireEvent.click(within(failure).getByRole('button', { name: 'Retry delivery' }));
      expect(view.versions.records.some((v) => v.taskId === failed.id)).toBe(true);
      expect(screen.queryByTestId('delivery-failure')).toBeNull();
    });

    it('fails a delivery on the simulate control, then clears it', () => {
      mount(`tab=delivery&task=${failed.id}`);
      const before = view.deliveries.records.length;
      const panel = within(screen.getByTestId('publish-panel'));
      failNext('Localization', 'Make the next localized delivery fail');
      fireEvent.click(panel.getByRole('button', { name: 'Retry delivery' }));
      expect(view.deliveries.records).toHaveLength(before + 2);
      expect(view.versions.records.some((v) => v.taskId === failed.id)).toBe(false);
      expect(within(screen.getByRole('group', { name: 'Localization' })).getByRole('switch', { name: 'Make the next localized delivery fail' })).not.toBeChecked();
    });

    it('stops prohibited wording at publish, and writes no live record', () => {
      mount(`tab=delivery&task=${prohibited.id}`);
      click('Publish');
      expect(screen.getByTestId('publish-blocked')).toHaveTextContent(/prohibits/);
      expect(liveOf(prohibited)).toBeUndefined();
    });

    it('lets the prohibited text be fixed: reopen, edit, review again, deliver, publish', () => {
      const first = mount(`tab=delivery&task=${prohibited.id}`, 'CMO');
      click('Reopen');
      expect(taskOf(prohibited.id).status).toBe('Approved');
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Reopen' }));
      expect(taskOf(prohibited.id)).toMatchObject({ status: 'In translation', approvedBy: '' });
      first.unmount();

      const editor = mount(`tab=editor&task=${prohibited.id}`, 'CMO');
      expect(screen.getByTestId('editor-wording')).toHaveTextContent(/prohibits/);
      type(/^Body, /, 'Clean copy');
      expect(screen.queryByTestId('editor-wording')).toBeNull();
      click('Send for review');
      editor.unmount();

      signOff(prohibited);

      mount(`tab=delivery&task=${prohibited.id}`, 'CMO');
      click('Deliver');
      click('Publish');
      expect(liveOf(prohibited)).toMatchObject({ version: 2 });
      expect(liveOf(prohibited)?.fields.body).toBe('Clean copy');
    });
  });

  describe('the whole path', () => {
    it('takes a machine draft from the editor to live, with a human approving it', () => {
      const { notStarted: task } = states;
      const editor = mount(`tab=editor&task=${task.id}`, 'CMO');
      click('Create machine draft');
      click('Send for review');
      expect(taskOf(task.id).status).toBe('In review');
      click('Publish');
      expect(screen.getByTestId('publish-blocked')).toHaveTextContent(MACHINE_DRAFT_BLOCK);
      expect(liveOf(task)).toBeUndefined();
      editor.unmount();

      signOff(task);
      expect(draftState(taskOf(task.id))).toBe('Machine draft, human approved');

      mount(`tab=editor&task=${task.id}`, 'CMO');
      click('Deliver');
      expect(view.deliveries.records.filter((d) => d.taskId === task.id).map((d) => d.target).sort()).toEqual(['Contentful', 'DAM']);
      expect(liveOf(task)).toBeUndefined();
      tab('Market status');
      expect(cellOf(task).dataset.status).toBe('Approved');
      tab('Editor');
      click('Publish');
      expect(liveOf(task)).toBeDefined();
      tab('Market status');
      expect(cellOf(task).dataset.status).toBe('Published');
      /* Four mounts in one test: near 20 s on a loaded machine. */
    }, 60_000);
  });

  describe('glossary and tone', () => {
    const edb = getEnterpriseDB(pack);
    const brandOf = (model: 'B2B' | 'B2C') => db.brands.find((b) => businessModelOf(b.id, edb) === model) as { id: string; name: string };

    it('reads as technical terms for a B2B brand and product names for a B2C brand', () => {
      const b2b = mount('tab=glossary', 'CMO', { brandId: brandOf('B2B').id });
      expect(screen.getByTestId('glossary-reading')).toHaveTextContent('technical terms and legal wording');
      expect(screen.getAllByTestId('loc-terms-row').some((r) => within(r).queryByText('Technical term'))).toBe(true);
      b2b.unmount();
      mount('tab=glossary', 'CMO', { brandId: brandOf('B2C').id });
      expect(screen.getByTestId('glossary-reading')).toHaveTextContent('product names and regulatory labels');
      expect(screen.getAllByTestId('loc-terms-row').some((r) => within(r).queryByText('Product name'))).toBe(true);
    });

    it("shows a brand its own glossary and the corporate one, never another brand's", () => {
      const brand = brandOf('B2C');
      mount('tab=glossary', 'CMO', { brandId: brand.id });
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Glossary' }), { key: 'ArrowDown' });
      const names = screen.getAllByRole('option').map((o) => o.textContent);
      expect(names).toHaveLength(2);
      expect(names).toContain(`${brand.name} glossary`);
    });

    it('adds a term after asking for what is missing, and removes it behind a confirmation', () => {
      const brand = brandOf('B2C');
      mount('tab=glossary', 'CMO', { brandId: brand.id });
      const before = screen.getAllByTestId('loc-terms-row').length;
      click('Add term');
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add term' }));
      expect(screen.getAllByText('Enter the term.').length).toBeGreaterThan(1);
      type('Term', 'Sunset mode');
      type('Approved rendering', 'Sunset mode');
      pick('Language', 'French (France)');
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add term' }));
      expect(screen.getAllByTestId('loc-terms-row')).toHaveLength(before + 1);
      click('Remove Sunset mode');
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }));
      expect(screen.getAllByTestId('loc-terms-row')).toHaveLength(before);
    });

    it('leaves the corporate glossary to the enterprise owner (SC-05)', () => {
      mount('tab=glossary', LOCALIZATION_MANAGER_ROLE);
      pick('Glossary', seed.glossaries.find((g) => g.id === CORPORATE_GLOSSARY_ID)?.name as string);
      expect(screen.queryByRole('button', { name: 'Add term' })).toBeNull();
    });

    it('edits a tone rule, and refuses an empty one', () => {
      const persona = db.customerPersonas.find((p) => seed.toneRules.some((r) => r.personaId === p.id)) as { name: string };
      mount('tab=glossary', LOCALIZATION_MANAGER_ROLE);
      click(`Edit tone rule for ${persona.name}`);
      type('Tone rule', '  ');
      click('Save tone rule');
      expect(screen.getAllByText('A tone rule cannot be empty.').length).toBeGreaterThan(1);
      type('Tone rule', 'Short and warm.');
      click('Save tone rule');
      expect(screen.getByText('Short and warm.')).toBeInTheDocument();
    });

    it('shows the tone rule of the entry persona in the editor', () => {
      const { live } = states;
      const entry = entryOf(pack, live.entryId);
      mount(`tab=editor&task=${live.id}`);
      const shown = screen.getByTestId('tone-rules');
      for (const rule of toneRulesFor(entry, seed.toneRules)) expect(shown).toHaveTextContent(rule.rule);
    });
  });

  describe('vendors', () => {
    const vendor = rolePerson(TRANSLATION_VENDOR_ROLE);
    const mine = seed.tasks.filter((t) => t.vendorAgencyId === vendor.agencyId);
    const { otherAgency } = states;

    it('lists its assigned work only', () => {
      mount('', TRANSLATION_VENDOR_ROLE);
      const rows = screen.getAllByTestId('loc-tasks-row').map((r) => r.dataset.rowId);
      expect(rows.sort()).toEqual(mine.map((t) => t.id).sort());
      expect(rows).not.toContain(otherAgency.id);
    });

    it('cannot open another agency\'s task by link', () => {
      mount(`tab=editor&task=${otherAgency.id}`, TRANSLATION_VENDOR_ROLE);
      expect(screen.queryByTestId('editor-field')).toBeNull();
    });

    it('edits its own task, with no publishing, no local review and no reviewer map', () => {
      const own = mine.find((t) => t.status === 'In translation') as TranslationTask;
      mount(`tab=editor&task=${own.id}`, TRANSLATION_VENDOR_ROLE);
      expect(screen.getByRole('button', { name: 'Send for review' })).toBeInTheDocument();
      expect(screen.queryByTestId('publish-panel')).toBeNull();
      expect(screen.queryByRole('tab', { name: /Local review/ })).toBeNull();
      expect(screen.queryByRole('tab', { name: /Reviewer map/ })).toBeNull();
    });

    it('sees a masked cell where the work is not its own', () => {
      mount('tab=status', TRANSLATION_VENDOR_ROLE);
      const statuses = screen.getAllByTestId('matrix-cell').map((c) => c.dataset.status);
      expect(statuses).toContain('Restricted');
      expect(statuses.filter((s) => s !== 'Restricted')).toHaveLength(mine.length);
    });

    it('has no export, because a vendor is an Agency User (FR-X4.01)', () => {
      mount('tab=status', TRANSLATION_VENDOR_ROLE);
      expect(screen.queryByRole('button', { name: 'Export CSV' })).not.toBeInTheDocument();
    });
  });

  describe('scope', () => {
    it('narrows every list to the active brand', () => {
      const brandId = states.live.brandId;
      mount('', 'CMO', { brandId });
      const expected = seed.tasks.filter((t) => t.brandId === brandId).map((t) => t.id);
      expect(screen.getAllByTestId('loc-tasks-row').map((r) => r.dataset.rowId).sort()).toEqual(expected.sort());
    });

    it('narrows the matrix columns to the active region', () => {
      const regionId = seed.markets.find((m) => m.locale === 'ja-JP')?.regionId as string;
      mount('tab=status', 'CMO', { regionId });
      const shown = new Set(screen.getAllByTestId('matrix-cell').map((c) => c.dataset.market));
      expect([...shown].sort()).toEqual(seed.markets.filter((m) => m.regionId === regionId).map((m) => m.id).sort());
    });

    it('hides the task of a brand the manager does not hold', () => {
      const manager = rolePerson(LOCALIZATION_MANAGER_ROLE);
      mount('', LOCALIZATION_MANAGER_ROLE);
      const shown = screen.getAllByTestId('loc-tasks-row').map((r) => r.dataset.rowId);
      const hidden = seed.tasks.filter((t) => !manager.brandIds.includes(t.brandId));
      expect(hidden.length).toBeGreaterThan(0);
      for (const task of hidden) expect(shown).not.toContain(task.id);
    });
  });
});
