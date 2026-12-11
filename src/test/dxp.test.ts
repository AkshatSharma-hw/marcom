/**
 * M6.2 Content Management and Headless DXP: each FR's acceptance check proved on
 * every pack, then again through the mounted page where the check is a block or a
 * write.
 */

import { createElement as h, useEffect, type ReactNode } from 'react';

import { DeliveryFailureControls } from '@/components/admin/DemoControls';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { BRAND_COLLECTIONS, getBrandMarketSeed, type GuardrailRule } from '@/data/enterprise/brandMarket';
import {
  CREATIVE_COLLECTIONS,
  ENTRY_STATES,
  getChannelCreativeSeed,
  type ContentEntry,
  type EntryState,
} from '@/data/enterprise/channelCreative';
import {
  APP_HEADING_LIMIT,
  CONTENT_EDITOR_ROLE,
  CONTENT_STRATEGIST_ROLE,
  CWV_WINDOW_DAYS,
  DELIVERED_STATUS,
  DELIVERY_CHANNELS,
  DESCRIPTION_LIMIT,
  DXP_COLLECTIONS,
  ENTRY_MOVES,
  FAILED_STATUS,
  SEO_KEYS,
  SEO_SPECIALIST_ROLE,
  TITLE_LIMIT,
  WEB_DEVELOPER_ROLE,
  assertDxpLinks,
  canEditEntries,
  canEditMetadata,
  canEditModels,
  canMakeMove,
  canMove,
  channelPreview,
  coreWebVitals,
  cwvRating,
  deleteFieldPatch,
  deliveryAlertId,
  deliveryAlertsDue,
  deliveryResponse,
  deliverySuccess,
  deprecateFieldPatch,
  dxpTiles,
  editorFor,
  emptyEntryDraft,
  emptyFieldDraft,
  emptyTypeDraft,
  entryFromDraft,
  entryInScope,
  fieldDeleteDecision,
  fieldFromDraft,
  fieldInUse,
  fieldProblems,
  fieldUsage,
  formFrom,
  formIsDirty,
  getDxpSeed,
  guardrailBlocks,
  headingProblems,
  isEditable,
  lastSuccessAt,
  logForEntry,
  missingRequired,
  modelReading,
  moveRefusal,
  nextAttempt,
  nextEntryId,
  openFailures,
  pageFor,
  pageFromEntry,
  parseHeadings,
  personaKey,
  personasFor,
  publishCheck,
  publishWrites,
  readingOf,
  resolveBlock,
  saveNeedsReview,
  saveWrites,
  seoCheck,
  slugify,
  stateChange,
  typeFromDraft,
  upsertFieldPatch,
  moveNoteProblem,
  needsChangeNote,
  validateEntryDraft,
  validateFieldDraft,
  validateForm,
  validateSchedule,
  validateTypeDraft,
  withdrawWrites,
  type ContentTypeDef,
  type DeliveryRecord,
  type LiveVersion,
  type PageRecord,
  type ScheduleRecord,
  type StateChange,
} from '@/data/enterprise/dxp';
import { TODAY } from '@/data/selectors/campaignSelectors';
import { getPackDB, getSeedDB } from '@/data/seed';
import type { Notification } from '@/data/types';
import type { DemoPackId } from '@/lib/demoPack';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import DxpPage from '@/pages/DxpPage';
import { useCollection, type Collection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';
import { holdEveryBrand } from './sweep/grants';

const PACKS: DemoPackId[] = ['default', 'renewable', 'cloud', 'lifesciences'];
const ACTOR = 'STK-TEST';

const typeOf = (types: readonly ContentTypeDef[], id: string): ContentTypeDef => types.find((t) => t.id === id) as ContentTypeDef;

function checkFor(pack: DemoPackId, entry: ContentEntry) {
  const seed = getDxpSeed(pack);
  const { entries } = getChannelCreativeSeed(pack);
  return publishCheck({
    brandId: entry.brandId,
    fields: entry.fields,
    type: typeOf(seed.contentTypes, entry.typeId),
    page: pageFor(entry, seed.pages),
    rules: getBrandMarketSeed(pack).rules,
    entries,
  });
}

describe.each(PACKS)('seed on the %s pack', (pack) => {
  const seed = getDxpSeed(pack);
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const { entries } = getChannelCreativeSeed(pack);

  it('links every record and memoises the seed', () => {
    expect(assertDxpLinks(seed, entries, db)).toEqual([]);
    expect(getDxpSeed(pack)).toBe(seed);
  });

  it('seeds the five content types the entries use, each with validation rules', () => {
    expect(seed.contentTypes.map((t) => t.id)).toEqual(
      expect.arrayContaining(['CTY-email', 'CTY-post', 'CTY-PR', 'CTY-script', 'CTY-page']),
    );
    for (const entry of entries) expect(seed.contentTypes.some((t) => t.id === entry.typeId)).toBe(true);
    for (const type of seed.contentTypes) {
      expect(type.fields.some((f) => f.required)).toBe(true);
      expect(type.fields.some((f) => f.maxLength > 0)).toBe(true);
    }
    expect(seed.contentTypes.some((t) => t.fields.some((f) => f.kind === 'Reference'))).toBe(true);
  });

  it('has an optional field no entry uses on every type, so a delete can go through', () => {
    for (const type of seed.contentTypes) {
      expect(type.fields.some((f) => fieldDeleteDecision(type, f.key, entries).allowed)).toBe(true);
    }
  });

  it('holds an approved email on its missing subject, and has another approved entry ready', () => {
    const email = entries.find((e) => e.state === 'Approved' && e.typeId === 'CTY-email') as ContentEntry;
    expect(checkFor(pack, email).missing.map((m) => m.key)).toEqual(['subject']);
    const ready = entries.filter((e) => e.state === 'Approved' && e.typeId !== 'CTY-email');
    expect(ready.length).toBeGreaterThan(0);
    expect(ready.every((e) => !checkFor(pack, e).blocked)).toBe(true);
  });

  it('seeds a page title over the limit on an entry that can still publish', () => {
    const long = seed.pages.find((p) => p.seoTitle.length > TITLE_LIMIT) as PageRecord;
    const entry = entries.find((e) => e.id === long.id) as ContentEntry;
    expect(entry.state).toBe('Approved');
    const check = checkFor(pack, entry);
    expect(check.blocked).toBe(false);
    expect(check.warnings.some((w) => w.includes('above the 60 limit'))).toBe(true);
  });

  it('seeds a page whose headings skip a level', () => {
    const problems = seed.pages.flatMap((p) => headingProblems(parseHeadings(p.outline)));
    expect(problems.some((p) => p.includes('jumps from H1 to H3'))).toBe(true);
  });

  it('logs every seeded entry down a legal route to the state it is in', () => {
    for (const entry of entries) {
      const log = logForEntry(seed.stateLog, entry.id);
      expect(log[0].to).toBe(entry.state);
      expect(log[log.length - 1].from).toBe('New');
      for (const row of log) {
        if (row.from !== 'New') expect(canMove(row.from, row.to)).toBe(true);
      }
    }
  });

  it('keeps a live version for each published entry and a delivery on both channels', () => {
    const published = entries.filter((e) => e.state === 'Published');
    expect(published.length).toBeGreaterThan(0);
    expect(seed.liveVersions.map((l) => l.id).sort()).toEqual(published.map((e) => e.id).sort());
    for (const entry of published) {
      const rows = seed.deliveries.filter((d) => d.entryId === entry.id && d.outcome === 'Delivered');
      expect(new Set(rows.map((d) => d.channel))).toEqual(new Set(DELIVERY_CHANNELS));
    }
  });

  it('seeds a failed delivery that left the earlier version live, then a retry', () => {
    const failed = seed.deliveries.filter((d) => d.outcome === 'Failed');
    expect(failed).toHaveLength(2);
    expect(failed.every((d) => d.status === FAILED_STATUS && d.liveVersionAfter === d.version - 1)).toBe(true);
    const live = seed.liveVersions.find((l) => l.id === failed[0].entryId) as LiveVersion;
    expect(live.version).toBe(failed[0].version);
    expect(openFailures(seed.deliveries, entries)).toEqual([]);
  });

  it('gives each brand its own domains and shares the content types', () => {
    expect(new Set(seed.domains.map((d) => d.host)).size).toBe(seed.domains.length);
    for (const brand of db.brands) {
      expect(seed.domains.filter((d) => d.brandId === brand.id).map((d) => d.channel).sort()).toEqual(['app', 'web']);
    }
    expect(seed.contentTypes.every((t) => !('brandId' in t))).toBe(true);
  });

  it('reads as documentation and case studies for B2B and product pages and promotions for B2C', () => {
    const page = typeOf(seed.contentTypes, 'CTY-page');
    const post = typeOf(seed.contentTypes, 'CTY-post');
    expect(readingOf(page, 'B2B')).toBe('Documentation page');
    expect(readingOf(post, 'B2B')).toBe('Case study');
    expect(readingOf(page, 'B2C')).toBe('Product page');
    expect(readingOf(post, 'B2C')).toBe('Promotion');
    expect(readingOf(page, 'mixed')).toBe('Page');
    for (const brand of db.brands) {
      const model = businessModelOf(brand.id, edb);
      expect(readingOf(page, model).length).toBeGreaterThan(0);
      expect(modelReading(model).length).toBeGreaterThan(0);
    }
  });

  it('finds a content editor for every brand', () => {
    for (const brand of db.brands) {
      const person = db.stakeholders.find((s) => s.id === editorFor(brand.id, db.stakeholders));
      expect(person?.role).toBe(CONTENT_EDITOR_ROLE);
    }
  });

  it('seeds a mix of Core Web Vitals, with at least one live page passing', () => {
    const live = new Set(seed.liveVersions.map((l) => l.id));
    const ratings = entries.map((e) => coreWebVitals(e.id, live.has(e.id)).overall);
    expect(new Set(ratings).size).toBeGreaterThan(1);
    expect(seed.liveVersions.some((l) => coreWebVitals(l.id, true).overall === 'Good')).toBe(true);
  });

  it('keeps entry fields as plain strings', () => {
    for (const entry of entries) {
      for (const value of Object.values(entry.fields)) expect(typeof value).toBe('string');
    }
  });
});

describe('roles', () => {
  it('maps the spec roles to app roles', () => {
    expect(CONTENT_EDITOR_ROLE).toBe('Content Manager');
    /* XC-020: content models belong to the content owners; the Platform Admin reads them. */
    expect(WEB_DEVELOPER_ROLE).toBe('Content Manager');
    expect(CONTENT_STRATEGIST_ROLE).toBe('Campaign Manager');
    expect(SEO_SPECIALIST_ROLE).toBe('Content Manager');
  });

  it('keeps models with the web developer, and entries off the developer and strategist', () => {
    expect(canEditModels('Platform Admin')).toBe(false);
    expect(canEditModels('Content Manager')).toBe(true);
    expect(canEditModels('CMO')).toBe(false);
    expect(canEditEntries('Content Manager')).toBe(true);
    expect(canEditEntries('Platform Admin')).toBe(false);
    expect(canEditEntries('Campaign Manager')).toBe(false);
    expect(canEditMetadata('Content Manager')).toBe(true);
    expect(canEditMetadata('Brand Manager')).toBe(false);
  });

  it('lets the strategist approve and schedule, and the editor publish', () => {
    expect(canMakeMove('Campaign Manager', 'In review', 'Approved')).toBe(true);
    expect(canMakeMove('Campaign Manager', 'Approved', 'Scheduled')).toBe(true);
    expect(canMakeMove('Campaign Manager', 'Draft', 'In review')).toBe(false);
    expect(canMakeMove('Content Manager', 'In review', 'Approved')).toBe(false);
    expect(canMakeMove('Content Manager', 'Draft', 'In review')).toBe(true);
    expect(canMakeMove('Content Manager', 'Approved', 'Published')).toBe(true);
    expect(canMakeMove('Brand Manager', 'Draft', 'In review')).toBe(false);
    expect(canMakeMove('Platform Admin', 'Approved', 'Published')).toBe(false);
  });
});

describe('FR-6.2.01 content model', () => {
  const seed = getDxpSeed('default');
  const { entries } = getChannelCreativeSeed('default');
  const page = typeOf(seed.contentTypes, 'CTY-page');

  it('refuses to delete a field entries use and offers deprecation', () => {
    const decision = fieldDeleteDecision(page, 'body', entries);
    expect(decision.allowed).toBe(false);
    expect(decision.offerDeprecation).toBe(true);
    expect(decision.usedBy.length).toBeGreaterThan(0);
    expect(deleteFieldPatch(page, 'body', entries)).toBeNull();
  });

  it('counts every brand, because the type is shared', () => {
    const type = typeOf(seed.contentTypes, 'CTY-email');
    const brands = new Set(fieldUsage(entries, type.id, 'body').map((e) => e.brandId));
    expect(brands.size).toBeGreaterThan(1);
  });

  it('counts a persona block as use, and an empty value as none', () => {
    expect(fieldInUse({ [personaKey('body', 'PER-001')]: 'For Uma' }, 'body')).toBe(true);
    expect(fieldInUse({ body: '   ' }, 'body')).toBe(false);
    expect(fieldInUse({ bodyText: 'Other field' }, 'body')).toBe(false);
  });

  it('deletes a field nothing uses', () => {
    expect(fieldDeleteDecision(page, 'heroAlt', entries).allowed).toBe(true);
    const patch = deleteFieldPatch(page, 'heroAlt', entries);
    expect(patch?.fields.some((f) => f.key === 'heroAlt')).toBe(false);
    expect(patch?.version).toBe(page.version + 1);
  });

  it('never removes the title', () => {
    const decision = fieldDeleteDecision(page, 'title', []);
    expect(decision.allowed).toBe(false);
    expect(decision.offerDeprecation).toBe(false);
    expect(deprecateFieldPatch(page, 'title').fields.find((f) => f.key === 'title')?.deprecated).toBe(false);
  });

  it('stops a deprecated field being required, and restores it unchanged but optional', () => {
    const type = typeOf(seed.contentTypes, 'CTY-email');
    const patched = { ...type, ...deprecateFieldPatch(type, 'subject') };
    expect(patched.fields.find((f) => f.key === 'subject')).toMatchObject({ deprecated: true, required: false });
    expect(missingRequired({ title: 'T', summary: 'S', body: 'B' }, patched)).toEqual([]);
    const restored = { ...patched, ...deprecateFieldPatch(patched, 'subject', false) };
    expect(restored.fields.find((f) => f.key === 'subject')?.deprecated).toBe(false);
  });

  it('adds a reference field only when it names its target', () => {
    const draft = { ...emptyFieldDraft(), key: 'relatedStudy', label: 'Related study', kind: 'Reference' as const };
    expect(validateFieldDraft(draft, page).referenceTypeId).toBeTruthy();
    const ok = { ...draft, referenceTypeId: 'CTY-post' };
    expect(validateFieldDraft(ok, page)).toEqual({});
    const added = upsertFieldPatch(page, fieldFromDraft(ok));
    expect(added.fields.find((f) => f.key === 'relatedStudy')).toMatchObject({ kind: 'Reference', referenceTypeId: 'CTY-post' });
  });

  it('checks a field draft', () => {
    const blank = validateFieldDraft(emptyFieldDraft(), page);
    expect(blank.label).toBeTruthy();
    expect(blank.key).toBeTruthy();
    expect(validateFieldDraft({ ...emptyFieldDraft(), label: 'Dup', key: 'body' }, page).key).toContain('already');
    expect(validateFieldDraft({ ...emptyFieldDraft(), label: 'L', key: 'ok', maxLength: '0' }, page).maxLength).toBeTruthy();
    expect(validateFieldDraft({ ...emptyFieldDraft(), label: 'L', key: 'body' }, page, 'body')).toEqual({});
  });

  it('checks a type draft and starts a new type from the base fields', () => {
    expect(validateTypeDraft(emptyTypeDraft(), seed.contentTypes).name).toBeTruthy();
    expect(validateTypeDraft({ ...emptyTypeDraft(), name: 'page' }, seed.contentTypes).name).toContain('already');
    const created = typeFromDraft({ ...emptyTypeDraft(), name: 'Case study', readsAsB2B: 'Customer story' });
    expect(created.id).toBe('CTY-case-study');
    expect(created.readsAs).toEqual({ B2B: 'Customer story', B2C: 'Case study' });
    expect(created.fields.map((f) => f.key)).toEqual(['title', 'summary', 'body']);
  });
});

describe('FR-6.2.02 entries, required fields and preview', () => {
  const seed = getDxpSeed('default');
  const { entries } = getChannelCreativeSeed('default');
  const email = typeOf(seed.contentTypes, 'CTY-email');
  const page = typeOf(seed.contentTypes, 'CTY-page');
  const sample = entries.find((e) => e.typeId === 'CTY-email') as ContentEntry;
  const record = pageFromEntry(sample);

  it('lists every missing required field and highlights each one', () => {
    const check = publishCheck({ brandId: sample.brandId, fields: { title: 'T' }, type: email, page: record, rules: [], entries });
    expect(check.blocked).toBe(true);
    expect(check.missing.map((m) => m.key)).toEqual(['summary', 'body', 'subject']);
    expect(Object.keys(check.fieldErrors)).toEqual(['summary', 'body', 'subject']);
    expect(check.summary).toContain('Subject line is required.');
  });

  it('treats a value of spaces as missing', () => {
    expect(missingRequired({ title: '   ', summary: 's', body: 'b', subject: 'x' }, email).map((m) => m.key)).toEqual(['title']);
  });

  it('applies the validation rules', () => {
    const fields = { ctaUrl: 'not-a-link', heroAlt: 'x'.repeat(126) };
    expect(fieldProblems(fields, page, entries).map((p) => p.key).sort()).toEqual(['ctaUrl', 'heroAlt']);
    const pr = typeOf(seed.contentTypes, 'CTY-PR');
    expect(fieldProblems({ embargoUntil: 'soon' }, pr, entries).map((p) => p.key)).toEqual(['embargoUntil']);
    expect(fieldProblems({ embargoUntil: '2026-09-01' }, pr, entries)).toEqual([]);
  });

  it('checks a reference exists, has the right type and is not archived', () => {
    const target = entries.find((e) => e.typeId === 'CTY-page') as ContentEntry;
    const wrong = entries.find((e) => e.typeId === 'CTY-post') as ContentEntry;
    const message = (value: string, list = entries) => fieldProblems({ relatedPage: value }, page, list)[0]?.message;
    expect(message(target.id)).toBeUndefined();
    expect(message('CNT-NOPE')).toContain('does not exist');
    expect(message(wrong.id)).toContain('wrong type');
    expect(message(target.id, [{ ...target, state: 'Archived' }])).toContain('archived');
  });

  it('allows a save with required fields empty, because those block publishing', () => {
    const form = formFrom(sample, record);
    expect(validateForm(form)).toEqual({});
    expect(validateForm({ ...form, fields: { ...form.fields, title: ' ' } }).title).toBeTruthy();
    expect(validateForm({ ...form, slug: 'not a slug' })['seo.slug']).toBeTruthy();
  });

  it('creates an entry that cannot collide with a seed content id', () => {
    const draft = { ...emptyEntryDraft('BRD-001'), title: '  New page ', typeId: 'CTY-page' };
    expect(validateEntryDraft(emptyEntryDraft())).toMatchObject({ title: expect.any(String), typeId: expect.any(String), brandId: expect.any(String) });
    expect(validateEntryDraft(draft)).toEqual({});
    const id = nextEntryId(entries);
    expect(id).toBe('ENT-001');
    expect(getPackDB('default').contents.some((c) => c.id === id)).toBe(false);
    const created = entryFromDraft(draft, id);
    expect(created).toMatchObject({ title: 'New page', state: 'Draft', publishedOn: '', fields: { title: 'New page' } });
    expect(nextEntryId([...entries, created])).toBe('ENT-002');
  });

  it('sends a content edit after review back to draft, and logs it', () => {
    const approved = { ...sample, state: 'Approved' as EntryState };
    const form = formFrom(approved, record);
    form.fields.body = 'Rewritten';
    expect(saveNeedsReview(approved, form)).toBe(true);
    const writes = saveWrites(approved, record, form, ACTOR);
    expect(writes.entryPatch).toMatchObject({ state: 'Draft' });
    expect(writes.log).toMatchObject({ from: 'Approved', to: 'Draft', actorId: ACTOR });
    expect(canMove('Approved', 'Draft')).toBe(true);
  });

  it('leaves the state alone for a metadata edit or an edit in draft', () => {
    const approved = { ...sample, state: 'Approved' as EntryState };
    const metadata = { ...formFrom(approved, record), seoTitle: 'Shorter' };
    expect(formIsDirty(approved, record, metadata)).toBe(true);
    expect(saveNeedsReview(approved, metadata)).toBe(false);
    const writes = saveWrites(approved, record, metadata, ACTOR);
    expect(writes.entryPatch).toBeNull();
    expect(writes.log).toBeNull();
    expect(writes.pagePatch).toMatchObject({ seoTitle: 'Shorter' });

    const draft = { ...sample, state: 'Draft' as EntryState };
    const form = formFrom(draft, record);
    form.fields.body = 'Rewritten';
    const drafted = saveWrites(draft, record, form, ACTOR);
    expect(drafted.entryPatch?.state).toBeUndefined();
    expect(drafted.log).toBeNull();
  });

  it('drops a schedule when an edit undoes the approval', () => {
    const scheduled = { ...sample, state: 'Scheduled' as EntryState };
    const form = formFrom(scheduled, record);
    form.fields.body = 'Rewritten';
    expect(saveWrites(scheduled, record, form, ACTOR).clearSchedule).toBe(true);
  });

  it('keeps the entry title in step with its title field and stores plain strings', () => {
    const form = formFrom(sample, record);
    form.fields.title = 'Renamed';
    form.fields.preheader = '   ';
    form.fields[personaKey('body', 'PER-001')] = 'For this persona';
    const patch = saveWrites({ ...sample, state: 'Draft' }, record, form, ACTOR).entryPatch as Partial<ContentEntry>;
    expect(patch.title).toBe('Renamed');
    expect(patch.fields).not.toHaveProperty('preheader');
    expect(Object.values(patch.fields as Record<string, string>).every((v) => typeof v === 'string')).toBe(true);
  });

  it('closes an archived entry', () => {
    expect(isEditable('Archived')).toBe(false);
    expect(ENTRY_STATES.filter((s) => s !== 'Archived').every(isEditable)).toBe(true);
  });

  it('previews the same fields differently for web and app', () => {
    const fields = { title: 'T'.repeat(60), summary: 'S'.repeat(200), body: 'B'.repeat(400), ctaUrl: 'https://example.com' };
    const input = { fields, type: page, slug: 'a-page', host: 'www.brand.example' };
    const web = channelPreview({ ...input, channel: 'web' });
    const app = channelPreview({ ...input, channel: 'app', host: 'app.brand.example' });
    expect(web.address).toBe('https://www.brand.example/a-page');
    expect(web.heading).toBe(fields.title);
    expect(web.shortened).toBe(false);
    expect(app.address).toBe('app.brand.example/screens/a-page');
    expect(app.heading.length).toBeLessThanOrEqual(APP_HEADING_LIMIT);
    expect(app.shortened).toBe(true);
    expect(web.blocks.map((b) => b.key)).toEqual(['body', 'ctaUrl']);
  });

  it('serves a persona its own block and falls back to the default', () => {
    const fields = { title: 'T', summary: 'S', body: 'Default', [personaKey('body', 'PER-001')]: 'For Uma' };
    expect(resolveBlock(fields, 'body')).toBe('Default');
    expect(resolveBlock(fields, 'body', 'PER-001')).toBe('For Uma');
    expect(resolveBlock(fields, 'body', 'PER-002')).toBe('Default');
    const shown = channelPreview({ fields, type: page, slug: 's', host: 'h', channel: 'web', personaId: 'PER-001', personaName: 'Uma' });
    expect(shown.blocks[0].text).toBe('For Uma');
    expect(shown.personaNote).toContain('block for Uma');
    const fallback = channelPreview({ fields, type: page, slug: 's', host: 'h', channel: 'web', personaId: 'PER-002', personaName: 'Sanjay' });
    expect(fallback.blocks[0].text).toBe('Default');
    expect(fallback.personaNote).toContain('No block for Sanjay');
  });

  it('offers personas that fit the brand model', () => {
    const personas = [{ businessModel: 'B2B' as const }, { businessModel: 'B2C' as const }];
    expect(personasFor('B2B', personas)).toHaveLength(1);
    expect(personasFor('mixed', personas)).toHaveLength(2);
  });
});

describe('FR-6.2.03 workflow', () => {
  it('defines every state in the one map, and the map decides', () => {
    expect(Object.keys(ENTRY_MOVES).sort()).toEqual([...ENTRY_STATES].sort());
    for (const from of ENTRY_STATES) {
      for (const to of ENTRY_STATES) {
        expect(canMove(from, to)).toBe(ENTRY_MOVES[from].includes(to));
        expect(moveRefusal(from, to) === null).toBe(ENTRY_MOVES[from].includes(to));
      }
    }
  });

  it('refuses to schedule a draft and says so', () => {
    expect(canMove('Draft', 'Scheduled')).toBe(false);
    expect(moveRefusal('Draft', 'Scheduled')).toContain('An entry in draft cannot be scheduled');
  });

  it('only reaches published through approval', () => {
    expect(canMove('Draft', 'Published')).toBe(false);
    expect(canMove('In review', 'Published')).toBe(false);
    expect(canMove('In review', 'Scheduled')).toBe(false);
    expect(canMove('Approved', 'Published')).toBe(true);
    expect(canMove('Scheduled', 'Published')).toBe(true);
  });

  it('records from, to, who and when for a change', () => {
    const entry = { id: 'CNT-001', brandId: 'BRD-001', state: 'Draft' as EntryState };
    expect(stateChange(entry, 'In review', ACTOR, 'Ready')).toMatchObject({ entryId: 'CNT-001', from: 'Draft', to: 'In review', actorId: ACTOR, note: 'Ready' });
  });

  it('checks a schedule date', () => {
    expect(validateSchedule('')).toBeTruthy();
    expect(validateSchedule('2026-01-01')).toContain('past');
    expect(validateSchedule(TODAY)).toBeNull();
  });
});

describe('FR-6.2.04 publishing and delivery', () => {
  const seed = getDxpSeed('default');
  const { entries } = getChannelCreativeSeed('default');
  const contents = getPackDB('default').contents;
  const entry = { ...(entries.find((e) => e.state === 'Approved') as ContentEntry), title: 'New version' };
  const previous: LiveVersion = { id: entry.id, brandId: entry.brandId, version: 3, title: 'Old version', fields: { title: 'Old version' }, publishedAt: '2026-07-01T09:30:00Z' };
  const publish = (failNext: boolean, deliveries: DeliveryRecord[] = seed.deliveries, notifications: Pick<Notification, 'id'>[] = []) =>
    publishWrites({ entry, live: previous, deliveries, notifications, contents, domains: seed.domains, failNext, actorId: ACTOR, editorId: 'STK-ED' });

  it('delivers to web and app with a publish time and response status', () => {
    const writes = publish(false);
    expect(writes.deliveries.map((d) => d.channel)).toEqual([...DELIVERY_CHANNELS]);
    for (const row of writes.deliveries) {
      expect(row.at).toBeTruthy();
      expect(row).toMatchObject({ status: DELIVERED_STATUS, outcome: 'Delivered', version: 4, liveVersionAfter: 4 });
    }
    expect(writes.deliveries.map((d) => d.attempt)).toEqual([nextAttempt(seed.deliveries), nextAttempt(seed.deliveries)]);
    expect(writes.live).toMatchObject({ id: entry.id, version: 4, title: 'New version' });
    expect(writes.entryPatch).toMatchObject({ state: 'Published', publishedOn: TODAY });
    expect(writes.log).toMatchObject({ from: 'Approved', to: 'Published' });
    expect(writes.alerts).toEqual([]);
  });

  it('delivers to the brand domains', () => {
    const hosts = seed.domains.filter((d) => d.brandId === entry.brandId).map((d) => d.host);
    const written = publish(false).deliveries.map((d) => d.endpoint);
    hosts.forEach((host) => expect(written.some((url) => url.includes(host))).toBe(true));
  });

  it('keeps the previous version live on a failure, and leaves the entry where it was', () => {
    const writes = publish(true);
    expect(writes.live).toBeNull();
    expect(writes.entryPatch).toBeNull();
    expect(writes.log).toBeNull();
    for (const row of writes.deliveries) {
      expect(row).toMatchObject({ status: FAILED_STATUS, outcome: 'Failed', version: 4, liveVersionAfter: 3 });
    }
  });

  it('alerts the editor once for a failure on both channels', () => {
    const { alerts } = publish(true);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ id: deliveryAlertId(entry.id, 4), recipientStakeholderId: 'STK-ED', read: false });
    expect(alerts[0].message).toContain('v3 is still live');
  });

  it('does not alert again when the same version fails again, but does for a new one', () => {
    const first = publish(true);
    const again = publish(true, [...seed.deliveries, ...first.deliveries], first.alerts);
    expect(again.alerts).toEqual([]);
    const next = deliveryAlertsDue(
      first.deliveries.map((d) => ({ ...d, version: 5 })),
      first.alerts,
      'STK-ED',
      contents,
    );
    expect(next).toHaveLength(1);
  });

  it('only points an alert at a content page that exists', () => {
    const row = { ...publish(true).deliveries[0], entryId: 'ENT-001' };
    expect(deliveryAlertsDue([row], [], 'STK-ED', contents)[0].subjectEntity).toBe('Channel');
    expect(publish(true).alerts[0].subjectEntity).toBe('Content');
  });

  it('says nothing was live when a first publish fails', () => {
    const writes = publishWrites({ entry, live: undefined, deliveries: [], notifications: [], contents, domains: seed.domains, failNext: true, actorId: ACTOR, editorId: 'STK-ED' });
    expect(writes.deliveries[0]).toMatchObject({ version: 1, liveVersionAfter: 0 });
    expect(writes.alerts[0].message).toContain('Nothing was live');
  });

  it('holds a failure open with the last success until a retry goes through', () => {
    const failed = publish(true).deliveries;
    const rows = [...seed.deliveries, ...failed];
    const open = openFailures(rows, [entry]);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ version: 4, status: FAILED_STATUS, liveVersion: 3, lastSuccessAt: null });
    const retried = publish(false, rows).deliveries;
    expect(openFailures([...rows, ...retried], [entry])).toEqual([]);
    expect(lastSuccessAt([...rows, ...retried], entry.id)).toBe(retried[0].at);
  });

  it('stops offering a retry once the entry has moved on', () => {
    expect(openFailures(publish(true).deliveries, [{ ...entry, state: 'Draft' }])).toEqual([]);
  });

  it('answers from the live version, so a failed publish changes nothing the API serves', () => {
    const response = deliveryResponse(entry.id, previous, 'web', 'www.x.example');
    expect(response.status).toBe(DELIVERED_STATUS);
    expect(JSON.parse(response.body)).toMatchObject({ version: 3, title: 'Old version', channel: 'web' });
    expect(deliveryResponse(entry.id, undefined, 'app', 'app.x.example').status).toBe(404);
  });

  it('records a withdrawal when a live entry is archived', () => {
    const rows = withdrawWrites({ entry, live: previous, deliveries: seed.deliveries, domains: seed.domains, actorId: ACTOR });
    expect(rows.map((r) => r.kind)).toEqual(['Withdraw', 'Withdraw']);
    expect(rows.every((r) => r.liveVersionAfter === 0)).toBe(true);
  });

  it('counts delivery success over the last 28 days', () => {
    const { calls, delivered, rate } = deliverySuccess(seed.deliveries);
    expect(calls).toBeGreaterThan(0);
    expect(delivered).toBeLessThan(calls);
    expect(rate).toBeCloseTo(delivered / calls);
    expect(deliverySuccess([]).rate).toBeNull();
  });

  it('builds four tiles, each with a unit, period and source', () => {
    const tiles = dxpTiles({ entries, live: seed.liveVersions, deliveries: seed.deliveries });
    expect(tiles).toHaveLength(4);
    for (const tile of tiles) {
      expect(tile.unitLabel).toBeTruthy();
      expect(tile.periodLabel).toBeTruthy();
      expect(tile.sourceLabel).toBeTruthy();
      expect(tile.definition).toBeTruthy();
    }
    expect(tiles[2].valueText).toMatch(/^\d+\.\d%$/);
  });
});

describe('guardrail check before publishing', () => {
  const seed = getDxpSeed('default');
  const { entries } = getChannelCreativeSeed('default');
  const rules = getBrandMarketSeed('default').rules;
  const page = typeOf(seed.contentTypes, 'CTY-page');
  const record = pageFromEntry({ id: 'X', brandId: 'BRD-001', title: 'T' });
  const prohibited = rules.find((r) => r.type === 'Prohibited claim') as GuardrailRule;
  const ready = { title: 'T', summary: 'S', body: 'B' };

  it('blocks an entry containing a prohibited wording and names the rule', () => {
    const fields = { ...ready, body: `We offer ${prohibited.wording} every time.` };
    const check = publishCheck({ brandId: 'BRD-001', fields, type: page, page: record, rules, entries });
    expect(check.blocked).toBe(true);
    expect(check.guardrail).toHaveLength(1);
    expect(check.guardrail[0]).toMatchObject({ ruleId: prohibited.id, wording: prohibited.wording, key: 'body' });
    expect(check.summary[0]).toContain(prohibited.id);
    expect(check.summary[0]).toContain(prohibited.wording);
    expect(check.fieldErrors.body).toContain(prohibited.id);
  });

  it('is not fooled by case or hyphens, and leaves a clean entry alone', () => {
    const shouted = prohibited.wording.toUpperCase().replace(/\s+/g, '-');
    expect(guardrailBlocks('BRD-001', { ...ready, summary: shouted }, page, record, rules)).toHaveLength(1);
    expect(guardrailBlocks('BRD-001', ready, page, record, rules)).toEqual([]);
  });

  it('reads persona blocks and SEO metadata too', () => {
    const inBlock = guardrailBlocks('BRD-001', { ...ready, [personaKey('body', 'PER-001')]: prohibited.wording }, page, record, rules);
    expect(inBlock[0].key).toBe('body');
    const metadata = guardrailBlocks('BRD-001', ready, page, { ...record, seoTitle: prohibited.wording }, rules);
    expect(metadata[0].key).toBe(SEO_KEYS.title);
  });

  it('binds a brand rule to that brand only, and a corporate rule to all', () => {
    const own: GuardrailRule = { id: 'GRD-900', brandId: 'BRD-002', type: 'Prohibited claim', wording: 'cures everything', condition: 'Never.' };
    const fields = { ...ready, body: 'It cures everything' };
    expect(guardrailBlocks('BRD-002', fields, page, record, [own])).toHaveLength(1);
    expect(guardrailBlocks('BRD-003', fields, page, record, [own])).toEqual([]);
  });

  it('ignores rules that are not prohibitions', () => {
    const allowed = rules.find((r) => r.type === 'Allowed claim') as GuardrailRule;
    expect(guardrailBlocks(allowed.brandId, { ...ready, body: allowed.wording }, page, record, [allowed])).toEqual([]);
  });
});

describe('FR-6.2.05 SEO and performance', () => {
  const { entries } = getChannelCreativeSeed('default');
  const type = typeOf(getDxpSeed('default').contentTypes, 'CTY-page');
  const record = pageFromEntry({ id: 'X', brandId: 'BRD-001', title: 'T' });
  const ready = { title: 'T', summary: 'S', body: 'B' };

  it('warns on a title above the limit and does not block publishing', () => {
    const fields = { ...ready, title: 'x'.repeat(TITLE_LIMIT + 1) };
    const check = publishCheck({ brandId: 'BRD-001', fields, type, page: record, rules: [], entries });
    expect(check.blocked).toBe(false);
    expect(check.warnings[0]).toContain(`${TITLE_LIMIT + 1} characters`);
    expect(seoCheck({ ...ready, title: 'x'.repeat(TITLE_LIMIT) }, record).titleOver).toBe(false);
  });

  it('never blocks on title length, however long it is', () => {
    const fields = { ...ready, title: 'x'.repeat(400) };
    expect(publishCheck({ brandId: 'BRD-001', fields, type, page: record, rules: [], entries }).blocked).toBe(false);
  });

  it('warns on a long description without blocking', () => {
    const page = { ...record, seoDescription: 'd'.repeat(DESCRIPTION_LIMIT + 1) };
    const check = publishCheck({ brandId: 'BRD-001', fields: ready, type, page, rules: [], entries });
    expect(check.blocked).toBe(false);
    expect(seoCheck(ready, page).descriptionOver).toBe(true);
  });

  it('uses the metadata when set and the entry otherwise', () => {
    expect(seoCheck(ready, record)).toMatchObject({ title: 'T', description: 'S' });
    expect(seoCheck(ready, { ...record, seoTitle: 'Own', seoDescription: 'Own text' })).toMatchObject({ title: 'Own', description: 'Own text' });
  });

  it('reads the heading structure from the page and the body', () => {
    const headings = seoCheck({ ...ready, body: 'Text\n## From the body\n### Deeper' }, { ...record, outline: '# Page\n## Template' }).headings;
    expect(headings).toEqual([
      { level: 1, text: 'Page' },
      { level: 2, text: 'Template' },
      { level: 2, text: 'From the body' },
      { level: 3, text: 'Deeper' },
    ]);
  });

  it('finds heading problems', () => {
    expect(headingProblems(parseHeadings('# A\n## B\n### C'))).toEqual([]);
    expect(headingProblems(parseHeadings('## B'))).toEqual(['No H1 heading.']);
    expect(headingProblems(parseHeadings('# A\n# B'))[0]).toContain('2 H1 headings');
    expect(headingProblems(parseHeadings('# A\n### C'))[0]).toContain('jumps from H1 to H3');
  });

  it('rates against the published bands', () => {
    expect(cwvRating('lcpMs', 2500)).toBe('Good');
    expect(cwvRating('lcpMs', 2501)).toBe('Needs improvement');
    expect(cwvRating('lcpMs', 4000)).toBe('Poor');
    expect(cwvRating('inpMs', 200)).toBe('Good');
    expect(cwvRating('cls', 0.25)).toBe('Poor');
  });

  it('seeds 28 days ending today, the same every time', () => {
    const vitals = coreWebVitals('CNT-001', true);
    expect(vitals.series).toHaveLength(CWV_WINDOW_DAYS);
    expect(vitals.series[CWV_WINDOW_DAYS - 1].day).toBe(TODAY);
    expect(coreWebVitals('CNT-001', true)).toEqual(vitals);
    expect(coreWebVitals('CNT-002', true).lcpMs).not.toBe(vitals.lcpMs);
    expect(vitals.source).toContain('field');
    expect(coreWebVitals('CNT-001', false).source).toContain('preview');
  });

  it('takes its overall rating from the worst metric', () => {
    for (const id of ['CNT-001', 'CNT-002', 'CNT-003', 'CNT-004', 'CNT-005', 'CNT-006']) {
      const { ratings, overall } = coreWebVitals(id, true);
      const all = Object.values(ratings);
      const worst = all.includes('Poor') ? 'Poor' : all.includes('Needs improvement') ? 'Needs improvement' : 'Good';
      expect(overall).toBe(worst);
    }
  });
});

describe('scope', () => {
  const db = getPackDB('default');
  const { entries } = getChannelCreativeSeed('default');

  it('filters by brand, and by region through the campaign', () => {
    const brandId = entries[0].brandId;
    const allowed = new Set([brandId]);
    const shown = entries.filter((e) => entryInScope(e, allowed, undefined, db));
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.every((e) => e.brandId === brandId)).toBe(true);

    const linked = entries.find((e) => db.contents.find((c) => c.id === e.id)?.campaignId) as ContentEntry;
    const campaign = db.campaigns.find((c) => c.id === db.contents.find((x) => x.id === linked.id)?.campaignId);
    const elsewhere = db.regions.find((r) => !campaign?.regionIds.includes(r.id));
    if (elsewhere) expect(entryInScope(linked, null, elsewhere.id, db)).toBe(false);
    expect(entryInScope(linked, null, campaign?.regionIds[0], db)).toBe(true);
  });

  it('keeps a created entry, which has no campaign, in every region', () => {
    expect(entryInScope({ id: 'ENT-001', brandId: 'BRD-001' }, null, db.regions[0].id, db)).toBe(true);
  });

  it('makes a slug from a title', () => {
    expect(slugify('Volt5: global launch!')).toBe('volt5-global-launch');
  });
});

describe('the mounted page', () => {
  const db = getSeedDB();
  const seed = getDxpSeed();
  const creative = getChannelCreativeSeed();
  const market = getBrandMarketSeed();
  const entries = creative.entries;
  const approvedEmail = entries.find((e) => e.state === 'Approved' && e.typeId === 'CTY-email') as ContentEntry;
  const longTitled = entries.find((e) => seed.pages.find((p) => p.id === e.id && p.seoTitle.length > TITLE_LIMIT)) as ContentEntry;
  const draft = entries.find((e) => e.state === 'Draft') as ContentEntry;
  const published = entries.find((e) => e.state === 'Published') as ContentEntry;
  const prohibited = market.rules.find((r) => r.type === 'Prohibited claim') as GuardrailRule;

  const view = {} as {
    entries: Collection<ContentEntry>;
    types: Collection<ContentTypeDef>;
    pages: Collection<PageRecord>;
    log: Collection<StateChange>;
    live: Collection<LiveVersion>;
    deliveries: Collection<DeliveryRecord>;
    schedules: Collection<ScheduleRecord>;
    notifications: Collection<Notification>;
    rules: Collection<GuardrailRule>;
  };

  function Probe() {
    view.entries = useCollection<ContentEntry>(CREATIVE_COLLECTIONS.entries, creative.entries);
    view.types = useCollection<ContentTypeDef>(DXP_COLLECTIONS.contentTypes, seed.contentTypes);
    view.pages = useCollection<PageRecord>(DXP_COLLECTIONS.pages, seed.pages);
    view.log = useCollection<StateChange>(DXP_COLLECTIONS.stateLog, seed.stateLog);
    view.live = useCollection<LiveVersion>(DXP_COLLECTIONS.liveVersions, seed.liveVersions);
    view.deliveries = useCollection<DeliveryRecord>(DXP_COLLECTIONS.deliveries, seed.deliveries);
    view.schedules = useCollection<ScheduleRecord>(DXP_COLLECTIONS.schedules, seed.schedules);
    view.notifications = useCollection<Notification>('notifications', db.notifications);
    view.rules = useCollection<GuardrailRule>(BRAND_COLLECTIONS.rules, market.rules);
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
        { initialEntries: [`/dxp?${query}`] },
        h(RoleProvider, null, h(ScopeProvider, null, h(DataProvider, null, h(TooltipProvider, null, h(ScopeTo, { scope, children: h(DxpPage) }), h(Probe), h(DeliveryFailureControls))))),
      ) as never,
    );
  };
  const open = (entry: ContentEntry, role: AppRole = 'CMO') => mount(`tab=entries&entry=${entry.id}`, role);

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
  /* XC-004: Approve and Back to draft go through the shared confirm. */
  const confirmMove = (verb: string, note = '') => {
    click(verb);
    const box = screen.getByTestId('decision-confirm');
    if (note) fireEvent.change(within(box).getByRole('textbox'), { target: { value: note } });
    fireEvent.click(within(box).getByRole('button', { name: verb }));
  };
  const rowsOf = (list: string) => screen.queryAllByTestId(`${list}-row`);
  const rowOf = (list: string, id: string) => rowsOf(list).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
  const stateOf = (id: string) => view.entries.records.find((e) => e.id === id)?.state;
  const liveOf = (id: string) => view.live.records.find((l) => l.id === id);
  const logOf = (id: string) => view.log.records.filter((row) => row.entryId === id);

  /** A published entry, revised and taken back through the workflow to Approved. */
  const reviseToApproved = (title: string) => {
    open(published);
    click('Start a new revision');
    type('Title (required)', title);
    if (published.typeId === 'CTY-email') type('Subject line (required)', 'A subject');
    click('Save changes');
    click('Send for review');
    confirmMove('Approve');
    expect(stateOf(published.id)).toBe('Approved');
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
  });

  describe('shell', () => {
    it('shows the scope, the role mapping and four governed tiles', () => {
      mount('tab=entries', 'CMO', { brandId: db.brands[0].id });
      expect(screen.getByText(new RegExp(`Scope: ${db.brands[0].name}`))).toBeInTheDocument();
      expect(screen.getByTestId('role-note').textContent).toContain('content strategist by Campaign Manager');
      expect(screen.getAllByTestId('governed-tile')).toHaveLength(4);
    });

    it('filters the entries by the active brand and reads them for its model', () => {
      const b2b = db.brands.find((b) => businessModelOf(b.id) === 'B2B') as (typeof db.brands)[number];
      mount('tab=entries', 'CMO', { brandId: b2b.id });
      const expected = entries.filter((e) => e.brandId === b2b.id);
      expect(rowsOf('dxp-entries')).toHaveLength(expected.length);
      expect(screen.getByTestId('model-reading').textContent).toContain('documentation and case studies');
    });

    it('links to the content studio', () => {
      mount('tab=entries');
      expect(screen.getByRole('link', { name: 'Content studio' }).getAttribute('href')).toBe('/content');
    });

    it('does not open an entry outside the scope from a link', () => {
      const other = db.brands.find((b) => b.id !== draft.brandId) as (typeof db.brands)[number];
      mount(`tab=entries&entry=${draft.id}`, 'CMO', { brandId: other.id });
      expect(screen.queryByText('Workflow and publishing')).toBeNull();
    });
  });

  describe('FR-6.2.01 content model editor', () => {
    it('refuses to delete a field in use, lists the entries and offers deprecation', () => {
      mount('tab=models', 'Content Manager');
      click('Delete Body');
      const dialog = screen.getByRole('alertdialog');
      expect(within(dialog).getByText('Body cannot be deleted')).toBeInTheDocument();
      expect(within(dialog).getByTestId('field-used-by').textContent).toContain(entries.find((e) => e.typeId === 'CTY-page')?.title as string);
      expect(within(dialog).queryByRole('button', { name: 'Delete field' })).toBeNull();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Deprecate instead' }));
      const body = typeOf(view.types.records, 'CTY-page').fields.find((f) => f.key === 'body');
      expect(body).toMatchObject({ deprecated: true, required: false });
      expect(rowOf('dxp-fields', 'body').textContent).toContain('Deprecated');
    });

    it('still refuses when the entries using it are outside the active scope', () => {
      const page = entries.find((e) => e.typeId === 'CTY-page') as ContentEntry;
      const other = db.brands.find((b) => !entries.some((e) => e.typeId === 'CTY-page' && e.brandId === b.id));
      mount('tab=models', 'Content Manager', other ? { brandId: other.id } : {});
      click('Delete Summary');
      expect(within(screen.getByRole('alertdialog')).getByTestId('field-used-by').textContent).toContain(page.title);
    });

    it('asks before deleting a field nothing uses, then removes it', () => {
      mount('tab=models', 'Content Manager');
      click('Delete Hero image text');
      const dialog = screen.getByRole('alertdialog');
      expect(within(dialog).getByText('Delete Hero image text?')).toBeInTheDocument();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Delete field' }));
      expect(typeOf(view.types.records, 'CTY-page').fields.some((f) => f.key === 'heroAlt')).toBe(false);
      expect(rowOf('dxp-fields', 'heroAlt')).toBeUndefined();
    });

    it('adds a reference field, showing errors beside the fields first', () => {
      mount('tab=models', 'Content Manager');
      click('Add field');
      const dialog = screen.getByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add field' }));
      expect(within(dialog).getByRole('alert').textContent).toContain('A field needs a label.');
      type('Label', 'Related post');
      type('Key', 'relatedPost');
      pick('Kind', 'Reference');
      pick('Points at', 'Post');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add field' }));
      expect(typeOf(view.types.records, 'CTY-page').fields.find((f) => f.key === 'relatedPost')).toMatchObject({ kind: 'Reference', referenceTypeId: 'CTY-post' });
    });

    it('creates a content type shared with every brand', () => {
      mount('tab=models', 'Content Manager');
      click('New content type');
      type('Name', 'Resource hub');
      click('Add content type');
      expect(view.types.records.some((t) => t.id === 'CTY-resource-hub')).toBe(true);
      expect(screen.getByText('Resource hub fields')).toBeInTheDocument();
    });

    it('is read only for everyone but the web developer', () => {
      for (const role of ['Campaign Manager', 'Platform Admin'] as const) {
        mount('tab=models', role);
        expect(screen.queryByRole('button', { name: 'Delete Body' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'New content type' })).toBeNull();
        expect(screen.getByText(/Content Manager holds the web developer role/)).toBeInTheDocument();
        cleanup();
      }
    });
  });

  describe('FR-6.2.02 entry editor', () => {
    it('creates a new entry that opens in draft, logged, with a page record', () => {
      holdEveryBrand('Content Manager');
      mount('tab=entries', 'Content Manager');
      click('New entry');
      click('Create entry');
      expect(within(screen.getByRole('dialog')).getByRole('alert').textContent).toContain('An entry needs a title.');
      type('Title', 'Launch checklist');
      pick('Brand', db.brands[0].name);
      pick('Content type', /Page/);
      click('Create entry');
      const created = view.entries.records.find((e) => e.title === 'Launch checklist') as ContentEntry;
      expect(created).toMatchObject({ id: 'ENT-001', state: 'Draft', brandId: db.brands[0].id, typeId: 'CTY-page' });
      expect(logOf(created.id)).toHaveLength(1);
      expect(logOf(created.id)[0]).toMatchObject({ from: 'New', to: 'Draft' });
      expect(view.pages.records.some((p) => p.id === created.id)).toBe(true);
      expect(screen.getByText('Workflow and publishing')).toBeInTheDocument();
    });

    it('offers each brand its own reading of the shared types', () => {
      const b2c = db.brands.find((b) => businessModelOf(b.id) === 'B2C') as (typeof db.brands)[number];
      mount('tab=entries', 'Content Manager', { brandId: b2c.id });
      click('New entry');
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Content type' }), { key: 'ArrowDown' });
      expect(screen.getByRole('option', { name: 'Product page' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'Promotion' })).toBeInTheDocument();
    });

    it('blocks publishing with a missing required field, lists it and highlights the field', () => {
      holdEveryBrand('Content Manager');
      open(approvedEmail, 'Content Manager');
      const before = view.deliveries.records.length;
      click('Publish');
      expect(screen.getByTestId('publish-block').textContent).toContain('Subject line is required.');
      const input = screen.getByLabelText('Subject line (required)');
      expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(input.className).toContain('border-destructive');
      expect(stateOf(approvedEmail.id)).toBe('Approved');
      expect(view.deliveries.records).toHaveLength(before);
      expect(liveOf(approvedEmail.id)).toBeUndefined();
    });

    it('clears the highlight once the field is filled, then saves back to draft', () => {
      holdEveryBrand('Content Manager');
      open(approvedEmail, 'Content Manager');
      click('Publish');
      type('Subject line (required)', 'Your subject');
      expect(screen.queryByTestId('publish-block')).toBeNull();
      expect(screen.getByLabelText('Subject line (required)')).toHaveAttribute('aria-invalid', 'false');
      expect(screen.getByText(/Saving sends this entry back to draft/)).toBeInTheDocument();
      click('Save changes');
      expect(stateOf(approvedEmail.id)).toBe('Draft');
      expect(view.entries.records.find((e) => e.id === approvedEmail.id)?.fields.subject).toBe('Your subject');
      expect(logOf(approvedEmail.id)[0]).toMatchObject({ from: 'Approved', to: 'Draft' });
    });

    it('asks to save before publishing unsaved changes', () => {
      open(longTitled, 'Content Manager');
      type('Page title', 'Shorter');
      click('Publish');
      expect(screen.getByTestId('move-refusal').textContent).toContain('Save your changes');
      expect(stateOf(longTitled.id)).toBe('Approved');
    });

    it('keeps what was typed when a save fails', () => {
      open(draft, 'Content Manager');
      type('Title (required)', '');
      type('Summary (required)', 'Kept text');
      click('Save changes');
      expect(screen.getByRole('alert').textContent).toContain('An entry needs a title.');
      expect(screen.getByLabelText('Title (required)')).toHaveAttribute('aria-invalid', 'true');
      expect((screen.getByLabelText('Summary (required)') as HTMLTextAreaElement).value).toBe('Kept text');
      expect(view.entries.records.find((e) => e.id === draft.id)?.fields.summary).toBe(draft.fields.summary);
    });

    it('previews the form as it is typed, for the target channel', () => {
      open(draft, 'Content Manager');
      const preview = () => screen.getByTestId('entry-preview');
      expect(preview().getAttribute('data-channel')).toBe('web');
      type('Title (required)', 'Typed just now');
      expect(preview().textContent).toContain('Typed just now');
      expect(preview().textContent).toContain('https://www.');
      tab('App');
      expect(preview().getAttribute('data-channel')).toBe('app');
      expect(preview().textContent).toContain('/screens/');
    });

    it('takes a block per persona and previews it', () => {
      open(draft, 'Content Manager');
      const personaId = draft.personaIds[0];
      const name = db.customerPersonas.find((p) => p.id === personaId)?.name as string;
      type(`Body for ${name}`, 'Written for this persona');
      pick('Preview as persona', name);
      expect(screen.getByTestId('entry-preview').textContent).toContain('Written for this persona');
      click('Save changes');
      const saved = view.entries.records.find((e) => e.id === draft.id) as ContentEntry;
      expect(saved.fields[personaKey('body', personaId)]).toBe('Written for this persona');
    });

    it('links a seeded entry to the content studio', () => {
      open(draft);
      expect(screen.getByRole('link', { name: 'Open in content studio' }).getAttribute('href')).toBe(`/content/${draft.id}`);
    });

    it('is read only for a role that does not edit', () => {
      holdEveryBrand('Brand Manager');
      open(draft, 'Brand Manager');
      expect(screen.getByLabelText('Title (required)')).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Send for review' })).toBeDisabled();
    });

    it('lets the strategist approve but not rewrite', () => {
      const reviewing = entries.find((e) => e.state === 'In review') as ContentEntry;
      open(reviewing, 'Campaign Manager');
      expect(screen.getByLabelText('Title (required)')).toBeDisabled();
      confirmMove('Approve');
      expect(stateOf(reviewing.id)).toBe('Approved');
    });
  });

  describe('FR-6.2.03 workflow', () => {
    it('refuses to schedule a draft: the state does not change and nothing is logged', () => {
      open(draft, 'CMO');
      const logged = logOf(draft.id).length;
      type('Publish on', '2026-09-01');
      click('Schedule');
      expect(screen.getByTestId('move-refusal').textContent).toContain('An entry in draft cannot be scheduled');
      expect(stateOf(draft.id)).toBe('Draft');
      expect(logOf(draft.id)).toHaveLength(logged);
      expect(view.schedules.records).toHaveLength(0);
    });

    it('logs every state change down the whole route', () => {
      open(longTitled, 'CMO');
      const before = logOf(longTitled.id).length;
      type('Publish on', '2026-09-01');
      click('Schedule');
      expect(stateOf(longTitled.id)).toBe('Scheduled');
      expect(view.schedules.records.find((s) => s.id === longTitled.id)?.publishOn).toBe('2026-09-01');
      click('Unschedule');
      expect(stateOf(longTitled.id)).toBe('Approved');
      expect(view.schedules.records).toHaveLength(0);
      confirmMove('Back to draft', 'Hold for the new pack shot');
      click('Send for review');
      confirmMove('Approve');
      click('Publish');
      expect(stateOf(longTitled.id)).toBe('Published');
      const moves = logOf(longTitled.id).slice(0, logOf(longTitled.id).length - before).map((r) => `${r.from}>${r.to}`);
      expect(moves.reverse()).toEqual([
        'Approved>Scheduled', 'Scheduled>Approved', 'Approved>Draft', 'Draft>In review', 'In review>Approved', 'Approved>Published',
      ]);
      expect(within(screen.getByTestId('entry-log')).getAllByRole('listitem').length).toBe(before + moves.length);
    });

    it('DXP-001: Back to draft is refused without what needs to change; with it, the log keeps it and the author is told', () => {
      holdEveryBrand('Content Manager');
      open(draft, 'Content Manager');
      click('Send for review');
      expect(stateOf(draft.id)).toBe('In review');
      cleanup();

      open(draft, 'CMO');
      click('Back to draft');
      const box = screen.getByTestId('decision-confirm');
      expect(box).toHaveTextContent(`Send ${draft.title} back to draft?`);
      expect(within(box).getByText('What needs to change? (required)')).toBeInTheDocument();
      fireEvent.click(within(box).getByRole('button', { name: 'Back to draft' }));
      expect(within(box).getByText(/Give a reason/)).toBeInTheDocument();
      expect(stateOf(draft.id)).toBe('In review');

      fireEvent.change(within(box).getByRole('textbox'), { target: { value: 'Swap the hero image for the new pack shot' } });
      fireEvent.click(within(box).getByRole('button', { name: 'Back to draft' }));
      expect(stateOf(draft.id)).toBe('Draft');
      const editor = db.stakeholders.find((p) => p.role === 'Content Manager')!;
      const cmo = db.stakeholders.find((p) => p.role === 'CMO')!;
      expect(logOf(draft.id).find((r) => r.from === 'In review' && r.to === 'Draft')).toMatchObject({ note: 'Swap the hero image for the new pack shot' });
      expect(within(screen.getByTestId('entry-log')).getByText(/Swap the hero image for the new pack shot/)).toBeInTheDocument();
      const told = view.notifications.records.filter((n) => n.id.startsWith('NTF-DXR-'));
      expect(told).toHaveLength(1);
      expect(told[0]).toMatchObject({
        recipientStakeholderId: editor.id,
        subjectId: draft.id,
        message: `${cmo.name} sent ${draft.title} back to draft: Swap the hero image for the new pack shot`,
      });
    });

    it('DXP-001: the move rule refuses a return to draft with no note, whatever the button', () => {
      expect(moveNoteProblem('In review', 'Draft', '')).toMatch(/Give a reason/);
      expect(moveNoteProblem('Approved', 'Draft', 'too short')).toMatch(/at least 10/);
      expect(moveNoteProblem('In review', 'Draft', 'Fix the claim wording')).toBeNull();
      /* Starting a revision of a published entry is not a return. */
      expect(needsChangeNote('Published', 'Draft')).toBe(false);
      expect(moveNoteProblem('In review', 'Approved', '')).toBeNull();
    });

    it('refuses a date in the past', () => {
      open(longTitled, 'CMO');
      click('Schedule');
      expect(screen.getByTestId('move-refusal').textContent).toContain('Choose a date');
      type('Publish on', '2026-01-01');
      click('Schedule');
      expect(screen.getByTestId('move-refusal').textContent).toContain('past');
      expect(stateOf(longTitled.id)).toBe('Approved');
    });

    it('will not schedule what could not publish', () => {
      open(approvedEmail, 'CMO');
      type('Publish on', '2026-09-01');
      click('Schedule');
      expect(screen.getByTestId('move-refusal').textContent).toContain('Subject line is required.');
      expect(stateOf(approvedEmail.id)).toBe('Approved');
    });

    it('runs a scheduled publish from the labelled control', () => {
      const { unmount } = open(longTitled, 'CMO');
      type('Publish on', '2026-09-01');
      click('Schedule');
      tab('Workflow');
      expect(rowOf('dxp-schedules', longTitled.id)).toBeDefined();
      expect(screen.getByText('Simulated clock')).toBeInTheDocument();
      click(`Run the scheduled publish for ${longTitled.title}`);
      expect(stateOf(longTitled.id)).toBe('Published');
      expect(view.schedules.records).toHaveLength(0);
      expect(liveOf(longTitled.id)?.version).toBe(1);
      unmount();
    });

    it('shows the legal moves from the map and the state of everything in scope', () => {
      mount('tab=workflow');
      expect(screen.getByTestId('legal-moves').textContent).toContain(ENTRY_MOVES.Draft.join(', '));
      expect(rowsOf('dxp-log').length).toBe(seed.stateLog.length);
      expect(within(screen.getByTestId('state-board')).getByText('Scheduled')).toBeInTheDocument();
    });

    it('asks before archiving a live entry, then takes it off web and app', () => {
      open(published, 'CMO');
      click('Archive');
      const dialog = screen.getByRole('alertdialog');
      expect(stateOf(published.id)).toBe('Published');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));
      expect(stateOf(published.id)).toBe('Archived');
      expect(liveOf(published.id)).toBeUndefined();
      expect(view.deliveries.records.filter((d) => d.kind === 'Withdraw' && d.entryId === published.id)).toHaveLength(2);
      expect(screen.getByLabelText('Title (required)')).toBeDisabled();
    });
  });

  describe('guardrail check', () => {
    it('blocks the publish and names the rule, through the page', () => {
      open(longTitled, 'CMO');
      type('Summary (required)', `We promise ${prohibited.wording} to everyone.`);
      click('Save changes');
      click('Send for review');
      confirmMove('Approve');
      expect(screen.getByTestId('publish-check').textContent).toContain(prohibited.id);
      click('Publish');
      const block = screen.getByTestId('publish-block');
      expect(block.textContent).toContain(prohibited.id);
      expect(block.textContent).toContain(prohibited.wording);
      expect(screen.getByLabelText('Summary (required)')).toHaveAttribute('aria-invalid', 'true');
      expect(stateOf(longTitled.id)).toBe('Approved');
      expect(liveOf(longTitled.id)).toBeUndefined();
    });

    it('reads the live rules, so a rule added today binds at once', () => {
      open(longTitled, 'CMO');
      act(() => {
        view.rules.createIn({ id: 'GRD-777', brandId: '', type: 'Prohibited claim', wording: longTitled.title, condition: 'Never.' });
      });
      click('Publish');
      expect(screen.getByTestId('publish-block').textContent).toContain('GRD-777');
      expect(stateOf(longTitled.id)).toBe('Approved');
    });
  });

  describe('FR-6.2.04 publishing and delivery', () => {
    it('publishes to web and app and shows each delivery with its time and status', () => {
      open(longTitled, 'Content Manager');
      click('Publish');
      expect(stateOf(longTitled.id)).toBe('Published');
      expect(liveOf(longTitled.id)).toMatchObject({ version: 1, title: longTitled.title });
      const rows = view.deliveries.records.filter((d) => d.entryId === longTitled.id);
      expect(rows.map((r) => r.channel).sort()).toEqual(['app', 'web']);
      tab(/^Delivery/);
      const shown = rowsOf('dxp-deliveries').filter((r) => r.textContent?.includes(longTitled.title));
      expect(shown).toHaveLength(2);
      expect(shown[0].textContent).toContain('200 Delivered');
      expect(shown[0].textContent).toContain('2026');
    });

    it('offers a labelled control, and a failed delivery keeps the previous version live', () => {
      const previous = seed.liveVersions.find((l) => l.id === published.id) as LiveVersion;
      reviseToApproved('The new title');
      const logged = logOf(published.id).length;
      const alerts = view.notifications.records.length;
      failNext('Headless content', 'Make the next delivery fail');
      click('Publish');

      expect(stateOf(published.id)).toBe('Approved');
      expect(liveOf(published.id)).toMatchObject({ version: previous.version, title: previous.title });
      expect(logOf(published.id)).toHaveLength(logged);
      const failed = view.deliveries.records.filter((d) => d.entryId === published.id && d.version === previous.version + 1);
      expect(failed.map((d) => d.status)).toEqual([FAILED_STATUS, FAILED_STATUS]);
      expect(failed.every((d) => d.liveVersionAfter === previous.version)).toBe(true);

      expect(view.notifications.records).toHaveLength(alerts + 1);
      const alert = view.notifications.records.find((n) => n.id === deliveryAlertId(published.id, previous.version + 1)) as Notification;
      expect(alert.message).toContain(`v${previous.version} is still live`);
      expect(alert.recipientStakeholderId).toBe(editorFor(published.brandId, db.stakeholders));

      const banner = screen.getByTestId('delivery-failure');
      expect(banner.textContent).toContain(`v${previous.version} is still live`);
      expect(banner.textContent).toContain('Last success');
      expect(within(screen.getByRole('group', { name: 'Headless content' })).getByRole('switch', { name: 'Make the next delivery fail' })).toHaveAttribute('aria-checked', 'false');

      tab(/^Delivery/);
      expect(screen.getByTestId('delivery-alert').textContent).toContain('503');
      click(`View the API response for ${previous.title}`);
      expect(JSON.parse(screen.getByTestId('api-response').textContent as string)).toMatchObject({ version: previous.version, title: previous.title });
    });

    it('alerts once when a retry fails again, and a good retry puts the new version live', () => {
      const previous = seed.liveVersions.find((l) => l.id === published.id) as LiveVersion;
      reviseToApproved('The new title');
      const alerts = view.notifications.records.length;
      failNext('Headless content', 'Make the next delivery fail');
      click('Publish');
      failNext('Headless content', 'Make the next delivery fail');
      click('Retry delivery');
      expect(view.notifications.records).toHaveLength(alerts + 1);
      expect(liveOf(published.id)?.version).toBe(previous.version);

      click('Retry delivery');
      expect(stateOf(published.id)).toBe('Published');
      expect(liveOf(published.id)).toMatchObject({ version: previous.version + 1, title: 'The new title' });
      expect(screen.queryByTestId('delivery-failure')).toBeNull();
      expect(view.notifications.records).toHaveLength(alerts + 1);
    });

    it('keeps the live version up through a revision', () => {
      const previous = seed.liveVersions.find((l) => l.id === published.id) as LiveVersion;
      open(published, 'CMO');
      click('Start a new revision');
      expect(stateOf(published.id)).toBe('Draft');
      expect(liveOf(published.id)).toMatchObject({ version: previous.version, title: previous.title });
      expect(screen.getByTestId('live-line').textContent).toContain(`v${previous.version}`);
    });

    it('keeps the control off the delivery tab (ADMIN-002), and lists the seeded failure and the domains', () => {
      mount('tab=delivery');
      expect(screen.getAllByRole('switch', { name: 'Make the next delivery fail' })).toHaveLength(1);
      expect(screen.getByText('Delivery API', { selector: 'p' })).toBeInTheDocument();
      expect(rowsOf('dxp-deliveries').some((r) => r.textContent?.includes('503 Failed'))).toBe(true);
      expect(rowsOf('dxp-domains')).toHaveLength(seed.domains.length);
      expect(rowsOf('dxp-live')).toHaveLength(seed.liveVersions.length);
    });
  });

  describe('FR-6.2.05 SEO and performance', () => {
    it('warns on a title above the limit and still publishes', () => {
      open(longTitled, 'Content Manager');
      expect(screen.getAllByTestId('seo-warning').some((w) => w.textContent?.includes('does not block publishing'))).toBe(true);
      expect(screen.getByTestId('publish-check').textContent).toContain('above the 60 limit');
      click('Publish');
      expect(screen.queryByTestId('publish-block')).toBeNull();
      expect(stateOf(longTitled.id)).toBe('Published');
    });

    it('warns as a title is typed over the limit, and that still saves and publishes', () => {
      open(longTitled, 'Content Manager');
      type('Page title', 'x'.repeat(TITLE_LIMIT));
      expect(screen.queryAllByTestId('seo-warning').some((w) => w.textContent?.includes('does not block'))).toBe(false);
      type('Page title', 'x'.repeat(TITLE_LIMIT + 5));
      expect(screen.queryAllByTestId('seo-warning').some((w) => w.textContent?.includes('does not block'))).toBe(true);
      click('Save changes');
      expect(stateOf(longTitled.id)).toBe('Approved');
      click('Publish');
      expect(stateOf(longTitled.id)).toBe('Published');
    });

    it('shows length, headings and 28-day vitals for each page', () => {
      mount('tab=seo');
      expect(rowsOf('dxp-seo')).toHaveLength(entries.length);
      const row = rowOf('dxp-seo', longTitled.id);
      expect(row.textContent).toContain(`of ${TITLE_LIMIT}`);
      expect(row.textContent).toContain(`of ${DESCRIPTION_LIMIT}`);
      click(longTitled.title);
      const detail = screen.getByTestId('seo-detail');
      expect(within(detail).getByTestId('heading-structure').textContent).toContain('H1');
      /* DXP-005: Core Web Vitals are a page measure, so the vitals are read on a page entry. */
      const page = entries.find((e) => e.typeId === 'CTY-page' && e.state !== 'Published' && e.id !== longTitled.id) as ContentEntry;
      if (longTitled.typeId !== 'CTY-page') expect(within(detail).getByTestId('cwv-not-scored')).toBeInTheDocument();
      click(page.title);
      const pageDetail = screen.getByTestId('seo-detail');
      expect(within(pageDetail).getByText('LCP', { selector: 'dt' })).toBeInTheDocument();
      expect(within(pageDetail).getByTestId('cwv-chart')).toBeInTheDocument();
      expect(within(pageDetail).getByText(/lab data, preview build/)).toBeInTheDocument();
    });

    it('labels a live page as field data, and shows a heading that skips a level', () => {
      mount('tab=seo');
      click(published.title);
      const detail = screen.getByTestId('seo-detail');
      expect(within(detail).getByText(/field data, live page/)).toBeInTheDocument();
      expect(detail.textContent).toContain('jumps from H1 to H3');
    });
  });
});
