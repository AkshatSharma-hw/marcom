/**
 * The customer data layer's seed and the one consent rule. Consent is the rule
 * most worth pinning: three modules enforce it and must never disagree.
 */

import { describe, expect, it } from 'vitest';
import { getPackDB } from '@/data/seed';
import {
  assertCustomerDataLinks,
  canSeePii,
  connectorAlertsDue,
  consentDecision,
  filterByConsent,
  getCustomerDataSeed,
  isValidConsent,
  maskEmail,
  maskPhone,
  type BrandRelationship,
  type ConsentNotice,
  type ConsentRecord,
} from '@/data/enterprise/customerData';

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;

describe.each(PACKS)('customer data seed on the %s pack', (pack) => {
  const seed = getCustomerDataSeed(pack);

  it('has no dangling links', () => {
    expect(assertCustomerDataLinks(seed, getPackDB(pack))).toEqual([]);
  });

  it('SC-02: seeds a contact who is also a consumer, as one person', () => {
    const both = seed.individuals.filter((person) => {
      const kinds = seed.relationships.filter((r) => r.individualId === person.id).map((r) => r.kind);
      return kinds.includes('account-contact') && kinds.includes('customer');
    });
    expect(both.length).toBeGreaterThanOrEqual(1);
  });

  it('SC-06: gives consumers a persona, so a persona rule can match them', () => {
    const consumers = seed.relationships.filter((r) => r.kind !== 'account-contact');
    expect(consumers.some((r) => r.personaId)).toBe(true);
  });

  it('SC-02: seeds households with more than one member', () => {
    const counts = seed.households.map(
      (h) => seed.individuals.filter((p) => p.householdId === h.id).length,
    );
    expect(Math.max(...counts)).toBeGreaterThanOrEqual(2);
  });

  it('FR-2.2.02: seeds unmerged duplicates by email and by phone', () => {
    const emails = seed.individuals.map((p) => p.email);
    const phones = seed.individuals.map((p) => p.phone);
    expect(new Set(emails).size).toBeLessThan(emails.length);
    expect(new Set(phones).size).toBeLessThan(phones.length);
  });

  it('uses only fictional contact details', () => {
    for (const person of seed.individuals.filter((p) => !p.email.endsWith('@example.com'))) {
      /* Account contacts carry the addresses the accounts module seeded. */
      expect(seed.relationships.some((r) => r.individualId === person.id && r.kind === 'account-contact')).toBe(true);
    }
    for (const person of seed.individuals) expect(person.phone).toMatch(/^\+1 555 01\d\d$/);
  });

  it('FR-X1.01: seeds grants with no source, and they are not valid', () => {
    const unsourced = seed.consent.filter((r) => r.status === 'Granted' && r.source === '');
    expect(unsourced.length).toBeGreaterThan(0);
    for (const record of unsourced) expect(isValidConsent(record)).toBe(false);
  });

  it('SC-12: seeds a notice that names more than one brand', () => {
    expect(seed.notices.some((n) => n.brandIds.length > 1)).toBe(true);
  });

  it('seeds a failed feed, a delayed feed and an unowned connector', () => {
    expect(seed.connectors.filter((c) => c.status === 'Failed' && c.feedsCdp)).toHaveLength(1);
    expect(seed.connectors.filter((c) => c.status === 'Delayed')).toHaveLength(1);
    const unowned = seed.connectors.filter((c) => c.ownerStakeholderId === '');
    expect(unowned).toHaveLength(1);
    expect(unowned[0].enabled).toBe(false);
  });

  it('FR-X7.03: raises one alert for a failure, not one per refresh', () => {
    const due = connectorAlertsDue(seed.connectors, []);
    expect(due).toHaveLength(1);
    expect(due[0].recipientStakeholderId).toBe(seed.connectors.find((c) => c.status === 'Failed')?.ownerStakeholderId);
    expect(connectorAlertsDue(seed.connectors, due)).toEqual([]);
  });

  it('FR-X7.03: a new failure after a recovery raises a new alert', () => {
    const failed = seed.connectors.find((c) => c.status === 'Failed');
    if (!failed) throw new Error('no failed connector');
    const first = connectorAlertsDue([failed], []);
    const repeat = { ...failed, lastRunAt: '2026-08-13T09:00:00.000Z' };
    expect(connectorAlertsDue([repeat], first)).toEqual([]);
    const afterRecovery = { ...failed, lastSuccessAt: '2026-08-13T10:00:00.000Z' };
    expect(connectorAlertsDue([afterRecovery], first)).toHaveLength(1);
  });

  it('gives every other connector a real owner', () => {
    const ids = new Set(getPackDB(pack).stakeholders.map((s) => s.id));
    for (const connector of seed.connectors.filter((c) => c.ownerStakeholderId !== '')) {
      expect(ids.has(connector.ownerStakeholderId), connector.id).toBe(true);
    }
  });
});

describe('consent rule', () => {
  const notices: ConsentNotice[] = [
    { id: 'N1', name: 'A', version: 1, brandIds: ['A'], purpose: 'p', effectiveFrom: '2026-01-01' },
    { id: 'N2', name: 'AB', version: 1, brandIds: ['A', 'B'], purpose: 'p', effectiveFrom: '2026-01-01' },
  ];
  const record = (over: Partial<ConsentRecord>): ConsentRecord => ({
    id: 'R',
    individualId: 'P',
    brandId: 'A',
    channel: 'email',
    market: 'REG-EMEA',
    status: 'Granted',
    purpose: 'p',
    date: '2026-01-01',
    source: 'Web form',
    noticeId: 'N1',
    noticeVersion: 1,
    ...over,
  });
  const ask = (brandId: string, market = 'REG-EMEA') => ({
    individualId: 'P',
    brandId,
    channel: 'email' as const,
    market,
  });

  it('allows a valid record for the brand', () => {
    expect(consentDecision(ask('A'), [record({})], notices).allowed).toBe(true);
  });

  it('SC-12: consent for one brand does not allow another unless the notice covers it', () => {
    expect(consentDecision(ask('B'), [record({})], notices).allowed).toBe(false);
    expect(consentDecision(ask('B'), [record({ noticeId: 'N2' })], notices).allowed).toBe(true);
  });

  it('a withdrawal for the brand beats a covering notice', () => {
    const records = [record({ noticeId: 'N2' }), record({ id: 'W', brandId: 'B', status: 'Withdrawn' })];
    expect(consentDecision(ask('B'), records, notices).allowed).toBe(false);
  });

  it('FR-X1.01: a grant with no source does not count, and says why', () => {
    const decision = consentDecision(ask('A'), [record({ source: '  ' })], notices);
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toContain('no source');
  });

  it('SC-11: consent in one market does not reach another', () => {
    expect(consentDecision(ask('A', 'REG-APAC'), [record({})], notices).allowed).toBe(false);
  });

  it('SC-12: a B2B contact follows the market rule', () => {
    const rel: BrandRelationship = {
      id: 'X',
      individualId: 'P',
      brandId: 'A',
      kind: 'account-contact',
      since: '2026-01-01',
    };
    expect(consentDecision(ask('A', 'REG-AMER'), [], notices, [rel]).allowed).toBe(true);
    expect(consentDecision(ask('A', 'REG-EMEA'), [], notices, [rel]).allowed).toBe(false);
    expect(consentDecision(ask('A', 'REG-AMER'), [], notices, []).allowed).toBe(false);
  });

  it('a withdrawn B2B contact stays out, even in an opt-out market', () => {
    const rel: BrandRelationship = {
      id: 'X',
      individualId: 'P',
      brandId: 'A',
      kind: 'account-contact',
      since: '2026-01-01',
    };
    const records = [record({ market: 'REG-AMER', status: 'Withdrawn' })];
    expect(consentDecision(ask('A', 'REG-AMER'), records, notices, [rel]).allowed).toBe(false);
  });

  it('FR-X1.03: a filter splits the list and counts what it removed', () => {
    const people = [
      { id: 'P', regionId: 'REG-EMEA' },
      { id: 'Q', regionId: 'REG-EMEA' },
    ];
    const result = filterByConsent(people, 'A', 'email', [record({})], notices);
    expect(result.allowed).toEqual(['P']);
    expect(result.removed).toHaveLength(1);
    expect(result.removed[0].individualId).toBe('Q');
  });
});

describe('masking', () => {
  it('FR-2.2.03: masks email and phone', () => {
    /* FR-X4.04: the mask keeps nothing of the value, not a letter, a domain or a digit; XC-019 gives it one word. */
    expect(maskEmail('amara.costa@example.com')).toBe('Restricted');
    expect(maskPhone('+1 555 0142')).toBe('Restricted');
    expect(maskEmail('')).toBe('');
  });

  it('keeps PII from the default identity, so masking shows in the demo', () => {
    expect(canSeePii('CMO')).toBe(false);
    expect(canSeePii('Platform Admin')).toBe(true);
  });
});
