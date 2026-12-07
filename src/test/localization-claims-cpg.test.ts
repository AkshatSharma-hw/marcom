/**
 * LOC-001. Meridian's live India dish-liquid copy carried Glow Pure's pending skincare
 * claim ("dermatologist tested", CL-2026-012). The claim term carried no brand, so it was
 * placed in the corporate glossary, every brand inherited it, and the seeded en-IN copy
 * appended the first en-IN term it found. A brand's claim now stays in that brand's
 * glossary, seeded copy takes only a plain name from its own brand, and an en-IN target
 * carries the copy the company holds in en-IN.
 */

import { describe, expect, it } from 'vitest';

import { heldScope, isRestricted, seedGrants } from '@/data/enterprise/access';
import { scopeDB } from '@/data/enterprise/accessView';
import { getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import {
  CORPORATE_GLOSSARY_ID, getLocalizationSeed, glossaryIdOf, localCopyOf, localeVersionId, marketIdOf, ownerOfTerm,
  personaLabel, sampleTermFor, termsIn, toneRulesFor, type BrandTerm,
} from '@/data/enterprise/localization';
import { getPackDB } from '@/data/seed';
import type { GlossaryTerm } from '@/data/types';
import { DEMO_PACKS, type DemoPackId } from '@/lib/demoPack';

const db = getPackDB('cpg');
const seed = getLocalizationSeed('cpg');
const brandId = (name: string) => db.brands.find((b) => b.name === name)?.id as string;
const SPARKLE_DISH = brandId('Sparkle Dish');
const GLOW_PURE = brandId('Glow Pure');
const SILK_HAIR = brandId('Silk Hair');
const CLAIM = 'dermatologist tested';

const hasTerm = (terms: readonly BrandTerm[], text: string) => terms.some((t) => t.term.toLowerCase() === text);
const glossaryOf = (id: string) => termsIn(glossaryIdOf(id), seed.terms);

describe('LOC-001 the Sparkle Dish glossary', () => {
  it('has no "dermatologist tested"', () => {
    expect(hasTerm(glossaryOf(SPARKLE_DISH), CLAIM)).toBe(false);
  });

  it('keeps the claim in Glow Pure\'s glossary only, with its condition, and out of the corporate one', () => {
    const owners = seed.terms.filter((t) => t.term === CLAIM).map((t) => t.glossaryId);
    expect(owners).toEqual([glossaryIdOf(GLOW_PURE)]);
    expect(hasTerm(termsIn(CORPORATE_GLOSSARY_ID, seed.terms), CLAIM)).toBe(false);
    for (const brand of db.brands) expect(hasTerm(glossaryOf(brand.id), CLAIM)).toBe(brand.id === GLOW_PURE);
    const term = seed.terms.find((t) => t.term === CLAIM) as BrandTerm;
    expect(term.approved).toContain('CL-2026-012');
    expect(term.kind).toBe('Wording');
  });

  it('keeps Silk Hair\'s scalp-safe claim out of every other brand\'s glossary too', () => {
    for (const brand of db.brands) expect(hasTerm(glossaryOf(brand.id), 'scalp-safe')).toBe(brand.id === SILK_HAIR);
  });
});

describe('LOC-001 the India edition of "Multi-buy season social posts"', () => {
  const entry = getChannelCreativeSeed('cpg').entries.find((e) => e.title === 'Multi-buy season social posts');
  const task = seed.tasks.find((t) => t.entryId === entry?.id && t.marketId === marketIdOf('en-IN'));
  const versionId = entry && localeVersionId(entry.id, marketIdOf('en-IN'));

  it('is the Sparkle Dish entry the editor opens, approved and live in India', () => {
    expect(entry?.brandId).toBe(SPARKLE_DISH);
    expect(task?.status).toBe('Approved');
    expect(seed.liveVersions.some((v) => v.id === versionId)).toBe(true);
  });

  it('shows the en-IN copy the company holds, without the claim', () => {
    const current = db.contentVersions.find((v) => v.id === db.contents.find((c) => c.id === entry?.id)?.currentVersionId);
    expect(current?.locale).toBe('en-IN');
    expect(task?.target.body).toBe(current?.body);
    expect(task?.target.body.toLowerCase()).not.toContain(CLAIM);
    expect(task?.target.body).not.toContain('Full copy for this entry');
  });

  it('publishes that copy, without the claim, in the live India version', () => {
    const version = seed.localeVersions.find((v) => v.id === versionId);
    const shipped = Object.values(version?.fields ?? {}).join(' ').toLowerCase();
    expect(shipped).not.toBe('');
    expect(shipped).not.toContain(CLAIM);
  });
});

describe('LOC-001 no seeded copy carries another brand\'s claim', () => {
  const claimTerms = db.glossaryTerms.filter((t): t is GlossaryTerm & { brandId: string } => Boolean(t.brandId));

  it('in any Meridian target, locale version or live version', () => {
    expect(claimTerms.length).toBeGreaterThan(0);
    const offences = [
      ...seed.tasks.map((t) => ({ id: t.id, brandId: t.brandId, text: Object.values(t.target).join(' ') })),
      ...seed.localeVersions.map((v) => {
        const task = seed.tasks.find((t) => t.id === v.taskId);
        return { id: v.id, brandId: task?.brandId ?? '', text: Object.values(v.fields).join(' ') };
      }),
    ].flatMap((row) =>
      claimTerms
        .filter((term) => term.brandId !== row.brandId && row.text.toLowerCase().includes(term.term.toLowerCase()))
        .map((term) => `${row.id} carries ${term.id} "${term.term}"`),
    );
    expect(offences).toEqual([]);
  });

  it.each(Object.keys(DEMO_PACKS) as DemoPackId[])('in sample copy on the %s pack, which takes only a plain name from its own brand', (pack) => {
    const { tasks, terms, markets } = getLocalizationSeed(pack);
    for (const task of tasks) {
      const term = sampleTermFor(task.brandId, markets.find((m) => m.id === task.marketId)?.locale ?? '', terms);
      if (!term) continue;
      expect(term.glossaryId).toBe(glossaryIdOf(task.brandId));
      expect(term.kind).toBe('Name');
    }
  });
});

describe('LOC-001 the rules behind it', () => {
  const lexicon = (patch: Partial<GlossaryTerm>): GlossaryTerm => ({
    id: 'GLS-X', term: 'dermatologist tested', approved: 'dermatologist tested', avoid: [], locale: 'en-GB',
    createdAt: '', updatedAt: '', ...patch,
  });
  const entries = getChannelCreativeSeed('cpg').entries;

  it('places a term that names its brand in that brand, never the corporate glossary', () => {
    expect(ownerOfTerm(lexicon({}), db, entries)).toBe('');
    expect(ownerOfTerm(lexicon({ brandId: GLOW_PURE }), db, entries)).toBe(GLOW_PURE);
    /* Its brand wins even over wording that names another. */
    expect(ownerOfTerm(lexicon({ term: 'Sparkle Dish tested', brandId: GLOW_PURE }), db, entries)).toBe(GLOW_PURE);
    expect(ownerOfTerm(lexicon({ brandId: 'BRD-NONE' }), db, entries)).toBe('');
  });

  it('never gives sample copy an inherited, another brand\'s or conditional term', () => {
    const row = (patch: Partial<BrandTerm>): BrandTerm => ({
      id: 'T', glossaryId: CORPORATE_GLOSSARY_ID, term: 'x', approved: 'x', avoid: [], locale: 'en-IN', kind: 'Name', lexiconId: '', aliases: [], ...patch,
    });
    const corporate = row({ id: 'C' });
    const other = row({ id: 'O', glossaryId: glossaryIdOf(GLOW_PURE) });
    const conditional = row({ id: 'W', glossaryId: glossaryIdOf(SPARKLE_DISH), kind: 'Wording' });
    const own = row({ id: 'N', glossaryId: glossaryIdOf(SPARKLE_DISH) });
    expect(sampleTermFor(SPARKLE_DISH, 'en-IN', [corporate, other, conditional])).toBeUndefined();
    expect(sampleTermFor(SPARKLE_DISH, 'en-IN', [corporate, other, conditional, own])?.id).toBe('N');
    expect(sampleTermFor(SPARKLE_DISH, 'en-GB', [own])).toBeUndefined();
  });

  it('takes local copy from the current version only, so a rejected earlier version never returns', () => {
    /* CNT-003's V1 (CV-004) was rejected for the claim; its current V2 is clean. */
    expect(localCopyOf('CNT-003', 'en-IN', db)?.toLowerCase()).not.toContain(CLAIM);
    expect(localCopyOf('CNT-001', 'en-US', db)).toBeUndefined();
    expect(localCopyOf('CNT-NONE', 'en-IN', db)).toBeUndefined();
  });
});

describe('LOC-001 tone rules name the persona', () => {
  const entry = getChannelCreativeSeed('cpg').entries.find((e) => e.title === 'Multi-buy season social posts');
  const rule = entry && toneRulesFor(entry, seed.toneRules)[0];
  const persona = db.customerPersonas.find((p) => p.id === rule?.personaId);

  it('for the Content Lead, whose scope hides the persona record', () => {
    const lead = db.stakeholders.find((s) => s.name === 'Content Lead, Enterprise Marketing');
    expect(lead).toBeDefined();
    const held = heldScope(lead?.id ?? '', seedGrants('cpg'), 'cpg');
    const scoped = scopeDB(db, { ...held, role: lead?.role ?? 'Content Manager', userId: lead?.id ?? '', restricted: isRestricted(held) }, 'cpg');
    expect(scoped.customerPersonas.some((p) => p.id === persona?.id)).toBe(false);
    expect(persona?.name).toBe('Time-pressed household cook');
    expect(personaLabel(rule?.personaId ?? '', scoped.customerPersonas, db.customerPersonas)).toBe('Time-pressed household cook');
    expect(rule?.rule).toMatch(/^Warm and direct/);
  });

  it('and shows the id only when no list holds the persona', () => {
    expect(personaLabel('PER-NONE', db.customerPersonas, db.customerPersonas)).toBe('PER-NONE');
  });
});
