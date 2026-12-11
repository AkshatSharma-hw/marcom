/**
 * X1 Data Governance, Privacy and Consent: each FR's acceptance check and SC-12,
 * proved on every pack, then again through the mounted page where the check is a
 * block or a write.
 */

import { createElement as h, useEffect, type ReactNode } from 'react';

import { PrivacyControls } from '@/components/admin/DemoControls';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import {
  CONSENT_CHANNELS,
  DATA_COLLECTIONS,
  consentDecision,
  filterByConsent,
  getCustomerDataSeed,
  isValidConsent,
  type BrandRelationship,
  type ConsentNotice,
  type ConsentRecord,
  type EnforcementLogEntry,
  type Individual,
} from '@/data/enterprise/customerData';
import {
  ANONYMISED_LABEL,
  DPO_ROLE,
  DSR_NEAR_DAYS,
  ENFORCEMENT_GATES,
  ERASURE_PATCH,
  MARKETING_OPS_ROLE,
  PRIVACY_COLLECTIONS,
  SECURITY_ROLE,
  SYNC_WINDOW_HOURS,
  applyConsentWrites,
  applySyncWindow,
  brandAudience,
  buildAuditReport,
  canCaptureConsent,
  canCloseRequest,
  canLogRequest,
  canRunRetention,
  completionBlockers,
  completionPatch,
  consentBasis,
  consentState,
  consentWrites,
  coverageFor,
  coverageRows,
  coverageTotals,
  currentNoticeFor,
  defaultDueOn,
  dsrAlertId,
  dsrAlertsDue,
  emptyConsentDraft,
  emptyRequestDraft,
  erasureLinks,
  erasureWrites,
  gateDryRun,
  gateExamples,
  gateProof,
  gateSummaries,
  getPrivacySeed,
  inScope,
  isPastRetention,
  mergeEnforcementLog,
  peopleInScope,
  personName,
  policyStatuses,
  preferenceAction,
  preferenceBrands,
  preferenceLines,
  privacyClock,
  privacyTiles,
  refusalPatch,
  registerRows,
  registerSearchText,
  requestFromDraft,
  requestTimer,
  RETENTION_NOTHING_DUE,
  retentionExpiry,
  retentionLog,
  retentionOwnerLine,
  retentionPreview,
  retentionRunNotices,
  runRetention,
  startRetentionRun,
  scopedBrandIds,
  scopedMarketIds,
  statutoryDays,
  validateConsentDraft,
  validateRequestDraft,
  writesFromDraft,
  type AuditInput,
  type ConsentInput,
  type DataSubjectRequest,
  type PreferenceChange,
  type RegisterNames,
  type RetentionRecord,
  type RetentionRun,
} from '@/data/enterprise/privacy';
import { getPackDB, getSeedDB } from '@/data/seed';
import { DEMO_NOW_MS, TODAY } from '@/data/selectors/campaignSelectors';
import type { Notification } from '@/data/types';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import PrivacyPage from '@/pages/PrivacyPage';
import { useCollection, type Collection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';
import { holdEveryBrand } from './sweep/grants';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;
const DAY_MS = 86_400_000;

const NAMES: RegisterNames = {
  brandName: (id) => `Brand ${id}`,
  marketName: (id) => `Market ${id}`,
  accountName: (id) => `Account ${id}`,
  personaName: (id) => `Persona ${id}`,
};

const inputOf = (pack: (typeof PACKS)[number]): ConsentInput => {
  const seed = getCustomerDataSeed(pack);
  return { individuals: seed.individuals, relationships: seed.relationships, consent: seed.consent, notices: seed.notices };
};

const auditInput = (pack: (typeof PACKS)[number], patch: Partial<AuditInput> = {}): AuditInput => {
  const db = getPackDB(pack);
  const seed = getPrivacySeed(pack);
  return {
    ...inputOf(pack),
    requests: seed.requests,
    preferenceChanges: seed.preferenceChanges,
    enforcement: seed.enforcementHistory,
    retentionRecords: seed.retentionRecords,
    retentionRuns: seed.retentionRuns,
    policies: seed.policies,
    brandIds: db.brands.map((b) => b.id),
    marketIds: db.regions.map((r) => r.id),
    brandName: NAMES.brandName,
    marketName: NAMES.marketName,
    clock: privacyClock(),
    ...patch,
  };
};

const notice = (id: string, brandIds: string[]): ConsentNotice => ({
  id, name: id, version: 1, brandIds, purpose: 'Marketing', effectiveFrom: '2026-01-01',
});
const grant = (id: string, individualId: string, brandId: string, noticeId: string, source = 'Web form'): ConsentRecord => ({
  id, individualId, brandId, channel: 'email', market: 'M', status: 'Granted', purpose: 'Marketing', date: '2026-01-02', source, noticeId, noticeVersion: 1,
});
const person = (id: string, patch: Partial<Individual> = {}): Individual => ({
  id, name: id, email: `${id}@example.com`, phone: '+1 555 0100', deviceId: 'D', customerId: 'C', regionId: 'M', language: 'en-GB', lifecycleStage: 'Customer', firstSeen: '2025-01-01', ...patch,
});
const relationship = (individualId: string, brandId: string, kind: BrandRelationship['kind'] = 'customer'): BrandRelationship => ({
  id: `${individualId}-${brandId}`, individualId, brandId, kind, since: '2025-01-01',
});

describe.each(PACKS)('X1 seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const customer = getCustomerDataSeed(pack);
  const seed = getPrivacySeed(pack);
  const input = inputOf(pack);
  const brandIds = db.brands.map((b) => b.id);
  const marketIds = db.regions.map((r) => r.id);
  const { nowMs } = privacyClock();

  it('has no dangling links', () => {
    const people = new Set(customer.individuals.map((p) => p.id));
    const brands = new Set(brandIds);
    const markets = new Set(marketIds);
    for (const r of seed.requests) {
      expect(people.has(r.individualId) && brands.has(r.brandId) && markets.has(r.market)).toBe(true);
    }
    for (const c of seed.preferenceChanges) expect(people.has(c.individualId) && brands.has(c.brandId)).toBe(true);
    for (const e of seed.enforcementHistory) expect(brands.has(e.brandId)).toBe(true);
    for (const r of seed.retentionRecords) {
      expect(people.has(r.individualId) && brands.has(r.brandId) && markets.has(r.market)).toBe(true);
      expect(seed.policies.some((p) => p.id === r.policyId)).toBe(true);
    }
  });

  it('reads in the pack language and has a DPO to notify', () => {
    expect(db.stakeholders.some((s) => s.role === DPO_ROLE)).toBe(true);
    expect(db.brands.some((b) => seed.enforcementHistory.some((e) => e.subject.length > 0 && e.brandId === b.id))).toBe(true);
    expect(seed.retentionRecords.some((r) => db.brands.some((b) => r.description.includes(b.name)))).toBe(true);
  });

  describe('FR-X1.01 consent register', () => {
    it('shows a record with no source as not valid and counts it nowhere', () => {
      const unsourced = customer.consent.filter((r) => r.status === 'Granted' && r.source === '');
      expect(unsourced.length).toBeGreaterThan(0);
      for (const r of unsourced) expect(consentState(r)).toBe('Not valid');

      const rows = coverageRows(brandIds, marketIds, input);
      const counted = rows.reduce((n, row) => n + row.validRecords, 0);
      expect(counted).toBe(customer.consent.filter(isValidConsent).length);
      expect(rows.reduce((n, row) => n + row.notValidRecords, 0)).toBe(unsourced.length);
    });

    it('carries purpose, date, source and notice version on every register row', () => {
      const rows = registerRows(customer.consent, input, NAMES, 'Legal/Compliance Reviewer');
      expect(rows).toHaveLength(customer.consent.length);
      for (const row of rows) {
        expect(row.record.purpose).not.toBe('');
        expect(row.record.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(row.notice).toContain(`v${row.record.noticeVersion}`);
      }
    });

    it('shows the market rule as the basis for a B2B contact, and opt-in for an individual', () => {
      const rows = registerRows(customer.consent, input, NAMES, 'Legal/Compliance Reviewer');
      const contacts = customer.relationships.filter((r) => r.kind === 'account-contact');
      const contactRow = rows.find((row) => contacts.some((c) => c.individualId === row.record.individualId && c.brandId === row.record.brandId));
      expect(contactRow?.basis).toMatch(/^Contact at Account .* rule: opt-(in|out)$/);
      const individualRow = rows.find((row) => !contacts.some((c) => c.individualId === row.record.individualId && c.brandId === row.record.brandId));
      expect(individualRow?.basis).toBe('Individual opt-in');
    });

    it('masks the email for a role without PII, in the row and in its search text', () => {
      const masked = registerRows(customer.consent, input, NAMES, 'CMO');
      const open = registerRows(customer.consent, input, NAMES, 'Legal/Compliance Reviewer');
      const email = customer.individuals[0].email;
      expect(open.some((row) => registerSearchText(row).includes(email))).toBe(true);
      expect(masked.some((row) => registerSearchText(row).includes(email))).toBe(false);
      for (const row of masked) expect(row.contact.text).not.toContain(email);
    });
  });

  describe('SC-12 consent per brand and market', () => {
    it('reports coverage for every brand and market with people in it, per channel', () => {
      const rows = coverageRows(brandIds, marketIds, input);
      expect(rows.length).toBeGreaterThan(brandIds.length);
      for (const row of rows) {
        expect(row.channels.map((c) => c.channel)).toEqual(CONSENT_CHANNELS);
        for (const line of row.channels) {
          expect(line.covered).toBe(line.byConsent + line.byNotice + line.byMarketRule);
          expect(line.covered).toBeLessThanOrEqual(row.population);
        }
      }
      expect(rows.some((row) => row.channels.some((c) => c.byNotice > 0))).toBe(true);
    });

    it('gives each outcome of the rule a live case the gate tool can load', () => {
      const examples = gateExamples(input, brandIds, marketIds);
      const decisionFor = (label: string) => {
        const example = examples.find((e) => e.label === label);
        expect(example, label).toBeDefined();
        return consentDecision(example?.query as never, input.consent, input.notices, input.relationships);
      };
      expect(decisionFor('Valid consent').allowed).toBe(true);
      expect(decisionFor('Withdrawn').allowed).toBe(false);
      expect(decisionFor('No source')).toMatchObject({ allowed: false, reason: 'Consent has no source, so it is not valid.' });
      expect(decisionFor('Other brand, not covered').allowed).toBe(false);
      expect(decisionFor('Other brand, notice covers it')).toMatchObject({ allowed: true, reason: 'Covered by a notice that names this brand.' });
      expect(decisionFor('B2B contact, opt-out market')).toMatchObject({ allowed: true, reason: 'B2B contact in an opt-out market.' });
      expect(decisionFor('B2B contact, opt-in market').allowed).toBe(false);
    });
  });

  describe('FR-X1.02 preference centre', () => {
    const waiting = seed.preferenceChanges.find((c) => c.status === 'Pending') as PreferenceChange;
    const query = { individualId: waiting.individualId, brandId: waiting.brandId, channel: waiting.channel, market: waiting.market };

    it('seeds a pending withdrawal, and the gate holds until the window closes', () => {
      expect(waiting.to).toBe('Withdrawn');
      expect(Date.parse(waiting.applyBy) - Date.parse(waiting.requestedAt)).toBe(SYNC_WINDOW_HOURS * 3_600_000);
      expect(consentDecision(query, input.consent, input.notices, input.relationships).allowed).toBe(true);
    });

    it('stops sends to the same person once the sync window has run', () => {
      const result = applySyncWindow(seed.preferenceChanges, input);
      const after = consentDecision(query, result.consent, input.notices, input.relationships);
      expect(after).toMatchObject({ allowed: false, reason: `Withdrawn for ${waiting.channel}.` });

      const list = customer.individuals.filter((p) => p.id === waiting.individualId);
      const send = filterByConsent(list, waiting.brandId, waiting.channel, result.consent, input.notices, input.relationships);
      expect(send.allowed).toEqual([]);
      expect(send.removed).toHaveLength(1);

      const settled = { ...waiting, ...result.settled.find((s) => s.id === waiting.id)?.patch };
      expect(settled).toMatchObject({ status: 'Applied', appliedAt: waiting.applyBy });
      expect(settled.gateBefore?.allowed).toBe(true);
      expect(settled.gateAfter?.allowed).toBe(false);
      expect(gateProof(settled, { ...input, consent: result.consent }).sendsStopped).toBe(true);
    });

    it('seeds an applied change that matches the register', () => {
      const landed = seed.preferenceChanges.find((c) => c.status === 'Applied') as PreferenceChange;
      const proof = gateProof(landed, input);
      expect(proof.sendsStopped).toBe(true);
    });

    it('lists every brand a person holds, and each channel', () => {
      const someone = customer.individuals.find((p) => p.id === waiting.individualId) as Individual;
      const lines = preferenceLines(someone, input, seed.preferenceChanges);
      expect(lines).toHaveLength(preferenceBrands(someone, input).length * CONSENT_CHANNELS.length);
      expect(lines.find((l) => l.pending)?.on).toBe(false);
    });
  });

  describe('FR-X1.03 enforcement', () => {
    it('seeds a history from the real rule for every gate, and it removed people', () => {
      const summaries = gateSummaries(seed.enforcementHistory);
      expect(summaries.map((s) => s.gate)).toEqual(ENFORCEMENT_GATES.map((g) => g.gate));
      for (const summary of summaries) {
        expect(summary.runs).toBeGreaterThan(0);
        expect(summary.removed).toBeGreaterThan(0);
        expect(summary.removed).toBeLessThanOrEqual(summary.checked);
      }
    });

    it('removes the same people the gate refuses, with a count', () => {
      const brandId = brandIds[0];
      const market = customer.individuals[0].regionId;
      const dry = gateDryRun(brandId, 'email', market, input);
      const refused = brandAudience(brandId, market, input).filter(
        (individualId) => !consentDecision({ individualId, brandId, channel: 'email', market }, input.consent, input.notices, input.relationships).allowed,
      );
      expect(dry.removed).toBe(refused.length);
      expect(dry.checked).toBe(dry.allowed + dry.removed);
    });
  });

  describe('FR-X1.04 data subject requests', () => {
    const open = seed.requests.filter((r) => r.status === 'Open');
    const states = open.map((r) => requestTimer(r, nowMs).state);

    it('seeds one request inside its deadline, one near it and one overdue', () => {
      expect(open).toHaveLength(3);
      expect([...states].sort()).toEqual(['Near deadline', 'Overdue', 'Within deadline']);
      expect(new Set(open.map((r) => r.individualId)).size).toBe(3);
      expect(new Set(seed.requests.map((r) => r.type))).toEqual(new Set(['Access', 'Erasure', 'Correction']));
    });

    it('notifies the DPO once, however often it is checked', () => {
      const dpo = db.stakeholders.find((s) => s.role === DPO_ROLE)?.id;
      const first = dsrAlertsDue(seed.requests, db.notifications, nowMs, dpo);
      expect(first).toHaveLength(1);
      expect(first[0]).toMatchObject({ recipientStakeholderId: dpo, notifKind: 'sla-breach' });
      expect(first[0].message).not.toContain(personName(customer.individuals.find((p) => p.id === first[0].subjectId)));
      expect(dsrAlertsDue(seed.requests, [...db.notifications, ...first], nowMs, dpo)).toEqual([]);
    });

    it('seeds an erasure on a consumer who is no one else\'s demo', () => {
      const erasure = open.find((r) => r.type === 'Erasure') as DataSubjectRequest;
      expect(completionBlockers(erasure)).toEqual([]);
      expect(customer.relationships.filter((r) => r.individualId === erasure.individualId)).toHaveLength(1);
      expect(customer.relationships.find((r) => r.individualId === erasure.individualId)?.kind).not.toBe('account-contact');
    });

    it('erasure blanks the person, and they then fail every gate', () => {
      const erasure = open.find((r) => r.type === 'Erasure') as DataSubjectRequest;
      const writes = erasureWrites(erasure, input, seed.preferenceChanges, TODAY);
      expect(writes.individualPatch).toEqual({ anonymised: true, name: '', email: '', phone: '', deviceId: '' });
      const consent = applyConsentWrites(input.consent, writes.consent);
      const theirs = consent.filter((r) => r.individualId === erasure.individualId);
      expect(theirs.length).toBeGreaterThan(0);
      expect(theirs.every((r) => r.status === 'Withdrawn')).toBe(true);
      for (const brandId of brandIds) {
        for (const channel of CONSENT_CHANNELS) {
          const decision = consentDecision({ individualId: erasure.individualId, brandId, channel, market: erasure.market }, consent, input.notices, input.relationships);
          expect(decision.allowed).toBe(false);
        }
      }
    });
  });

  describe('FR-X1.05 retention', () => {
    it('gives each data type a period and seeds records past it', () => {
      const statuses = policyStatuses(seed.retentionRecords, seed.policies, nowMs);
      expect(new Set(seed.policies.map((p) => p.dataType)).size).toBe(seed.policies.length);
      for (const status of statuses) {
        expect(status.periodDays).toBeGreaterThan(0);
        expect(status.pastRetention).toBeGreaterThan(0);
        expect(status.held).toBeGreaterThan(status.pastRetention);
      }
    });

    it('a record past retention is absent from the next run\'s output', () => {
      const expired = seed.retentionRecords.filter((r) => isPastRetention(r, seed.policies.find((p) => p.id === r.policyId) as never, nowMs));
      expect(expired.length).toBeGreaterThan(0);
      const first = runRetention(seed.retentionRecords, seed.policies, nowMs);
      for (const record of expired) expect(first.output.some((r) => r.id === record.id)).toBe(false);
      expect(first.removed.map((r) => r.id).sort()).toEqual(expired.map((r) => r.id).sort());

      const second = runRetention(first.output, seed.policies, nowMs);
      expect(second.removed).toEqual([]);
      expect(second.output).toEqual(first.output);
    });

    it('a record still within retention passes it, and is removed once the clock tips it over', () => {
      const first = runRetention(seed.retentionRecords, seed.policies, nowMs);
      const soonest = first.output
        .map((r) => ({ r, expiry: retentionExpiry(r, seed.policies.find((p) => p.id === r.policyId) as never) }))
        .sort((a, b) => (a.expiry < b.expiry ? -1 : 1))[0];
      const dayAfter = Date.parse(`${soonest.expiry}T23:59:59Z`) + DAY_MS;
      expect(soonest.expiry > TODAY).toBe(true);
      expect(runRetention(first.output, seed.policies, dayAfter).removed.map((r) => r.id)).toContain(soonest.r.id);
    });

    it('logs what it did, line by line', () => {
      const result = runRetention(seed.retentionRecords, seed.policies, nowMs);
      const log = retentionLog(result, privacyClock().nowIso, 'Test');
      expect(log.scanned).toBe(seed.retentionRecords.length);
      expect(log.deleted + log.anonymised).toBe(result.removed.length);
      expect(log.kept).toBe(result.output.length);
      expect(log.removedIds).toHaveLength(result.removed.length);
      expect(log.outputIds).toHaveLength(log.kept);
      expect(log.lines.reduce((n, l) => n + l.deleted + l.anonymised + l.kept, 0)).toBe(log.scanned);
    });

    it('seeds a last run that went through the same job', () => {
      const [run] = seed.retentionRuns;
      expect(run.deleted + run.anonymised).toBeGreaterThan(0);
      expect(run.scanned).toBe(run.deleted + run.anonymised + run.kept);
    });
  });

  describe('FR-X1.06 annual audit', () => {
    it('lists coverage, requests handled and exceptions from records alone', () => {
      const report = buildAuditReport(auditInput(pack));
      expect(report.coverage.length).toBeGreaterThan(0);
      expect(report.coverageTotals.pairs).toBeGreaterThan(0);
      expect(report.requestsReceived).toBe(seed.requests.length);
      expect(report.requestsClosedLate).toBe(1);
      expect(report.requestsClosedOnTime).toBe(1);
      expect(report.requestsOverdue).toBe(1);
      const kinds = new Set(report.exceptions.map((e) => e.kind));
      expect(kinds).toEqual(new Set(['Consent with no source', 'Request overdue', 'Request closed late', 'Held past retention']));
      expect(report.exceptions.filter((e) => e.kind === 'Consent with no source')).toHaveLength(report.notValidRecords);
      expect(new Set(report.exceptions.map((e) => e.id)).size).toBe(report.exceptions.length);
      expect(report.sources.map((s) => s.collection)).toEqual(expect.arrayContaining([DATA_COLLECTIONS.consent, DATA_COLLECTIONS.enforcementLog, PRIVACY_COLLECTIONS.requests, PRIVACY_COLLECTIONS.retentionRuns]));
    });

    it('moves when a log moves, with nothing typed in', () => {
      const base = buildAuditReport(auditInput(pack));
      const result = runRetention(seed.retentionRecords, seed.policies, nowMs);
      const run: RetentionRun = { id: 'RRN-X', ...retentionLog(result, privacyClock().nowIso, 'Test') };
      const after = buildAuditReport(auditInput(pack, { retentionRecords: result.output, retentionRuns: [...seed.retentionRuns, run] }));
      expect(after.retentionRuns).toBe(base.retentionRuns + 1);
      expect(after.retentionRemoved).toBe(base.retentionRemoved + result.removed.length);
      expect(after.exceptions.some((e) => e.kind === 'Held past retention')).toBe(false);
    });

    it('is scoped to the brands and markets asked for', () => {
      const brandId = seed.requests[0].brandId;
      const report = buildAuditReport(auditInput(pack, { brandIds: [brandId] }));
      expect(report.coverage.every((r) => r.brandId === brandId)).toBe(true);
      expect(report.requestsReceived).toBe(seed.requests.filter((r) => r.brandId === brandId).length);
    });
  });
});

describe('X1 rules', () => {
  describe('SC-12 coverage', () => {
    const individuals = [person('P1'), person('P2')];
    const notices = [notice('OWN', ['A']), notice('GROUP', ['A', 'B'])];

    it('does not count consent for one brand under another', () => {
      const input: ConsentInput = {
        individuals,
        notices,
        relationships: [relationship('P1', 'A'), relationship('P1', 'B')],
        consent: [grant('R1', 'P1', 'A', 'OWN')],
      };
      const b = coverageFor('B', 'M', input).channels.find((c) => c.channel === 'email');
      expect(coverageFor('A', 'M', input).channels.find((c) => c.channel === 'email')).toMatchObject({ covered: 1, byConsent: 1 });
      expect(b).toMatchObject({ covered: 0, pct: 0 });
    });

    it('counts it where the notice names the brand, and shows how', () => {
      const input: ConsentInput = {
        individuals,
        notices,
        relationships: [relationship('P1', 'A')],
        consent: [grant('R1', 'P1', 'A', 'GROUP')],
      };
      expect(brandAudience('B', 'M', input)).toEqual(['P1']);
      expect(coverageFor('B', 'M', input).channels.find((c) => c.channel === 'email')).toMatchObject({ covered: 1, byNotice: 1, byConsent: 0 });
    });

    it('never lets a record with no source reach a brand or a count', () => {
      const input: ConsentInput = {
        individuals,
        notices,
        relationships: [relationship('P1', 'A')],
        consent: [grant('R1', 'P1', 'A', 'GROUP', '  ')],
      };
      const a = coverageFor('A', 'M', input);
      expect(a).toMatchObject({ validRecords: 0, notValidRecords: 1 });
      expect(a.channels.find((c) => c.channel === 'email')?.covered).toBe(0);
      expect(brandAudience('B', 'M', input)).toEqual([]);
    });

    it('counts a B2B contact in an opt-out market under the market rule, and not in an opt-in one', () => {
      const contact = relationship('P1', 'A', 'account-contact');
      const amer = coverageFor('A', 'REG-AMER', {
        individuals: [person('P1', { regionId: 'REG-AMER' })], notices, relationships: [contact], consent: [],
      });
      const emea = coverageFor('A', 'REG-EMEA', {
        individuals: [person('P1', { regionId: 'REG-EMEA' })], notices, relationships: [contact], consent: [],
      });
      expect(amer.channels[0]).toMatchObject({ covered: 1, byMarketRule: 1 });
      expect(emea.channels[0]).toMatchObject({ covered: 0 });
      expect(consentBasis({ individualId: 'P1', brandId: 'A', market: 'REG-AMER' }, [contact], NAMES)).toContain('opt-out');
    });

    it('leaves an anonymised person out of the audience', () => {
      const input: ConsentInput = {
        individuals: [person('P1', { anonymised: true })],
        notices,
        relationships: [relationship('P1', 'A')],
        consent: [grant('R1', 'P1', 'A', 'OWN')],
      };
      expect(brandAudience('A', 'M', input)).toEqual([]);
    });

    it('sums to one headline figure in person and channel pairs', () => {
      const rows = coverageRows(['A'], ['M'], {
        individuals, notices, relationships: [relationship('P1', 'A'), relationship('P2', 'A')], consent: [grant('R1', 'P1', 'A', 'OWN')],
      });
      expect(coverageTotals(rows)).toMatchObject({ pairs: 6, covered: 1 });
      expect(coverageTotals(rows).pct).toBeCloseTo(16.67, 1);
    });
  });

  describe('FR-X1.01 capture', () => {
    const notices = [notice('OWN', ['A']), notice('GROUP', ['A', 'B'])];
    const filled = { ...emptyConsentDraft(TODAY), individualId: 'P1', brandId: 'A', channel: 'email', market: 'M', purpose: 'Marketing', source: 'Web form', noticeId: 'OWN' };

    it('refuses a record with no source, or under a notice that does not name the brand', () => {
      expect(validateConsentDraft(filled, notices, TODAY)).toEqual({});
      expect(validateConsentDraft({ ...filled, source: ' ' }, notices, TODAY).source).toBeDefined();
      expect(validateConsentDraft({ ...filled, brandId: 'B' }, notices, TODAY).noticeId).toBe('This notice does not name the brand.');
      expect(validateConsentDraft({ ...filled, date: '2099-01-01' }, notices, TODAY).date).toBeDefined();
    });

    it('rewrites the row on a key, so an old withdrawal cannot outrank a new grant', () => {
      const old: ConsentRecord = { ...grant('CNS-005', 'P1', 'A', 'OWN'), status: 'Withdrawn' };
      const writes = writesFromDraft(filled, [old], notices);
      expect(writes.creates).toEqual([]);
      const consent = applyConsentWrites([old], writes);
      expect(consentDecision({ individualId: 'P1', brandId: 'A', channel: 'email', market: 'M' }, consent, notices).allowed).toBe(true);
    });

    it('creates a row with the next id and the brand\'s own notice when none exists', () => {
      const writes = consentWrites({ individualId: 'P1', brandId: 'B', channel: 'SMS', market: 'M' }, { status: 'Withdrawn', date: TODAY, source: 'X' }, [grant('CNS-041', 'P1', 'A', 'OWN')], [notice('ONLY-B', ['B']), notice('GROUP', ['A', 'B'])]);
      expect(writes.creates[0]).toMatchObject({ id: 'CNS-042', noticeId: 'ONLY-B', status: 'Withdrawn' });
      expect(currentNoticeFor('A', notices)?.id).toBe('OWN');
    });
  });

  describe('FR-X1.02 preference changes', () => {
    const notices = [notice('OWN', ['A']), notice('GROUP', ['A', 'B'])];
    const clock = privacyClock();
    const someone = person('P1');

    it('requests, then cancels when the switch moves back', () => {
      const input: ConsentInput = { individuals: [someone], notices, relationships: [relationship('P1', 'A')], consent: [grant('R1', 'P1', 'A', 'OWN')] };
      const line = preferenceLines(someone, input, []).find((l) => l.channel === 'email') as never as Parameters<typeof preferenceAction>[0];
      expect(preferenceAction(line, true, 'P1', clock)).toEqual({ kind: 'none' });
      const action = preferenceAction(line, false, 'P1', clock);
      expect(action).toMatchObject({ kind: 'request', change: { to: 'Withdrawn', status: 'Pending' } });
      const change = { id: 'PRF-9', ...(action as { change: Omit<PreferenceChange, 'id'> }).change };
      const waiting = preferenceLines(someone, input, [change]).find((l) => l.channel === 'email') as typeof line;
      expect(waiting.on).toBe(false);
      expect(waiting.decision.allowed).toBe(true);
      expect(preferenceAction(waiting, true, 'P1', clock)).toEqual({ kind: 'cancel', changeId: 'PRF-9' });
    });

    it('withdrawing a brand reached by a notice writes a row for that brand', () => {
      const input: ConsentInput = { individuals: [someone], notices, relationships: [relationship('P1', 'A')], consent: [grant('R1', 'P1', 'A', 'GROUP')] };
      const line = preferenceLines(someone, input, []).find((l) => l.brandId === 'B' && l.channel === 'email') as never as Parameters<typeof preferenceAction>[0];
      expect(line.decision.reason).toBe('Covered by a notice that names this brand.');
      const action = preferenceAction(line, false, 'P1', clock) as { change: Omit<PreferenceChange, 'id'> };
      const result = applySyncWindow([{ id: 'PRF-1', ...action.change }], input);
      expect(result.writes.creates).toHaveLength(1);
      expect(consentDecision({ individualId: 'P1', brandId: 'B', channel: 'email', market: 'M' }, result.consent, notices, input.relationships).allowed).toBe(false);
      expect(consentDecision({ individualId: 'P1', brandId: 'A', channel: 'email', market: 'M' }, result.consent, notices, input.relationships).allowed).toBe(true);
    });

    it('stops a B2B contact the market rule would otherwise allow', () => {
      const amer = person('P1', { regionId: 'REG-AMER' });
      const input: ConsentInput = { individuals: [amer], notices, relationships: [relationship('P1', 'A', 'account-contact')], consent: [] };
      const line = preferenceLines(amer, input, []).find((l) => l.channel === 'email') as never as Parameters<typeof preferenceAction>[0];
      expect(line.on).toBe(true);
      const action = preferenceAction(line, false, 'P1', clock) as { change: Omit<PreferenceChange, 'id'> };
      const result = applySyncWindow([{ id: 'PRF-1', ...action.change }], input);
      expect(consentDecision({ individualId: 'P1', brandId: 'A', channel: 'email', market: 'REG-AMER' }, result.consent, notices, input.relationships).allowed).toBe(false);
    });

    it('a new opt-in clears an old withdrawal and is valid', () => {
      const old: ConsentRecord = { ...grant('R1', 'P1', 'A', 'GROUP'), status: 'Withdrawn' };
      const input: ConsentInput = { individuals: [someone], notices, relationships: [relationship('P1', 'A')], consent: [old] };
      const line = preferenceLines(someone, input, []).find((l) => l.brandId === 'A' && l.channel === 'email') as never as Parameters<typeof preferenceAction>[0];
      const action = preferenceAction(line, true, 'P1', clock) as { change: Omit<PreferenceChange, 'id'> };
      const result = applySyncWindow([{ id: 'PRF-1', ...action.change }], input);
      expect(result.consent[0]).toMatchObject({ status: 'Granted', source: 'Preference centre', noticeId: 'OWN' });
    });

    it('shows an anonymised person no lines', () => {
      const input: ConsentInput = { individuals: [someone], notices, relationships: [relationship('P1', 'A')], consent: [] };
      expect(preferenceLines({ ...someone, anonymised: true }, input, [])).toEqual([]);
    });
  });

  describe('FR-X1.03 merge', () => {
    const entry = (id: string, at: string): EnforcementLogEntry => ({ id, gate: 'Audience sync', at, brandId: 'A', channel: 'email', subject: 'List', checked: 10, removed: 2 });

    it('merges live rows with the history, newest first, and marks where each came from', () => {
      const rows = mergeEnforcementLog([entry('H1', '2026-08-01T00:00:00Z')], [entry('L1', '2026-08-10T00:00:00Z'), entry('L2', '2026-07-01T00:00:00Z')]);
      expect(rows.map((r) => [r.id, r.origin])).toEqual([['L1', 'Live'], ['H1', 'Seeded history'], ['L2', 'Live']]);
    });

    it('adds up per gate, and a gate that has not run says so', () => {
      const [send, sync] = gateSummaries([entry('L1', '2026-08-10T00:00:00Z'), entry('L2', '2026-08-11T00:00:00Z')]);
      expect(sync).toMatchObject({ gate: 'Audience sync', runs: 2, checked: 20, removed: 4, lastAt: '2026-08-11T00:00:00Z' });
      expect(send).toMatchObject({ runs: 0, lastAt: null });
    });
  });

  describe('FR-X1.04 timers and requests', () => {
    const request = (dueOn: string, patch: Partial<DataSubjectRequest> = {}): DataSubjectRequest => ({
      id: 'DSR-X', individualId: 'P1', type: 'Access', brandId: 'A', market: 'REG-EMEA', receivedOn: '2026-07-01', dueOn, identityMethod: 'Document check', identityCheck: 'Passed', details: '', status: 'Open', loggedByStakeholderId: 'S', ...patch,
    });
    const dayFromToday = (n: number) => privacyClock(n).today;

    it('turns amber on the near threshold and red the day after the deadline', () => {
      expect(requestTimer(request(dayFromToday(DSR_NEAR_DAYS + 1)), DEMO_NOW_MS).state).toBe('Within deadline');
      expect(requestTimer(request(dayFromToday(DSR_NEAR_DAYS)), DEMO_NOW_MS).state).toBe('Near deadline');
      expect(requestTimer(request(TODAY), DEMO_NOW_MS)).toMatchObject({ state: 'Near deadline', text: 'Due today' });
      expect(requestTimer(request(dayFromToday(-1)), DEMO_NOW_MS)).toMatchObject({ state: 'Overdue', daysLeft: -1, text: '1 day overdue' });
    });

    it('runs on the simulated clock', () => {
      const due = request(dayFromToday(1));
      expect(requestTimer(due, privacyClock(0).nowMs).state).toBe('Near deadline');
      expect(requestTimer(due, privacyClock(2).nowMs).state).toBe('Overdue');
    });

    it('stops once closed, and says if it was late', () => {
      const late = request('2026-08-01', { status: 'Completed', closedOn: '2026-08-05' });
      expect(requestTimer(late, DEMO_NOW_MS)).toMatchObject({ state: 'Closed', text: 'Closed 4 days late' });
      expect(requestTimer(request('2026-08-01', { status: 'Completed', closedOn: '2026-08-01' }), DEMO_NOW_MS).text).toBe('Closed on time');
      expect(dsrAlertsDue([late], [], DEMO_NOW_MS, 'S')).toEqual([]);
    });

    it('raises nothing with no DPO to tell, and uses a stable id', () => {
      expect(dsrAlertsDue([request('2026-01-01')], [], DEMO_NOW_MS, undefined)).toEqual([]);
      expect(dsrAlertId('DSR-001')).toBe('NTF-DSR-DSR-001');
    });

    it('needs a passed identity check before it can complete', () => {
      expect(completionBlockers(request(TODAY))).toEqual([]);
      expect(completionBlockers(request(TODAY, { identityCheck: 'Not started' }))).toEqual(['Pass the identity check first.']);
      expect(completionBlockers(request(TODAY, { identityCheck: 'Failed' }))[0]).toContain('failed');
      expect(completionBlockers(request(TODAY, { status: 'Completed' }))).toContain('This request is already closed.');
      expect(refusalPatch(TODAY)).toMatchObject({ status: 'Refused', closedOn: TODAY });
      expect(completionPatch(request(TODAY), TODAY)).toMatchObject({ status: 'Completed', closedOn: TODAY });
    });

    it('validates the form against the market limit', () => {
      const people = [person('P1', { regionId: 'REG-EMEA' })];
      const good = { ...emptyRequestDraft(TODAY), individualId: 'P1', type: 'Access', brandId: 'A', identityMethod: 'Document check', dueOn: defaultDueOn(TODAY, 'REG-EMEA') };
      expect(validateRequestDraft(good, people, TODAY)).toEqual({});
      expect(statutoryDays('REG-AMER')).toBeGreaterThan(statutoryDays('REG-EMEA'));
      expect(validateRequestDraft({ ...emptyRequestDraft(TODAY) }, people, TODAY)).toMatchObject({ individualId: expect.any(String), type: expect.any(String), identityMethod: expect.any(String), dueOn: expect.any(String) });
      expect(validateRequestDraft({ ...good, dueOn: '2026-01-01' }, people, TODAY).dueOn).toContain('before');
      expect(validateRequestDraft({ ...good, dueOn: '2027-01-01' }, people, TODAY).dueOn).toContain('30 days');
      expect(validateRequestDraft({ ...good, type: 'Correction' }, people, TODAY).details).toBeDefined();
      expect(requestFromDraft(good, people[0], 'S')).toMatchObject({ status: 'Open', market: 'REG-EMEA', loggedByStakeholderId: 'S' });
    });

    it('erasure closes every door: a contact with no row, and a pending change', () => {
      const amer = person('P1', { regionId: 'REG-AMER' });
      const input: ConsentInput = { individuals: [amer], notices: [notice('OWN', ['A'])], relationships: [relationship('P1', 'A', 'account-contact')], consent: [] };
      const pending: PreferenceChange = { id: 'PRF-7', individualId: 'P1', brandId: 'A', channel: 'email', market: 'REG-AMER', to: 'Granted', requestedAt: 'x', applyBy: '2026-08-14T00:00:00Z', status: 'Pending' };
      const req = request(TODAY, { type: 'Erasure', market: 'REG-AMER' });
      expect(consentDecision({ individualId: 'P1', brandId: 'A', channel: 'email', market: 'REG-AMER' }, [], input.notices, input.relationships).allowed).toBe(true);
      const writes = erasureWrites(req, input, [pending], TODAY);
      expect(writes.cancelChangeIds).toEqual(['PRF-7']);
      expect(new Set(writes.consent.creates.map((r) => r.id)).size).toBe(CONSENT_CHANNELS.length);
      const consent = applyConsentWrites([], writes.consent);
      for (const channel of CONSENT_CHANNELS) {
        expect(consentDecision({ individualId: 'P1', brandId: 'A', channel, market: 'REG-AMER' }, consent, input.notices, input.relationships).allowed).toBe(false);
      }
    });

    it('names the records an erasure reaches, including what it cannot', () => {
      const contact = { ...relationship('P1', 'A', 'account-contact'), accountId: 'ACC-1' };
      const links = erasureLinks(request(TODAY), { individuals: [], notices: [], relationships: [contact], consent: [grant('R1', 'P1', 'A', 'OWN')] }, [], NAMES.accountName);
      expect(links[0]).toContain('1 consent record');
      expect(links.join(' ')).toContain('stays with the accounts module');
    });
  });

  describe('FR-X1.05 retention edges', () => {
    const policy = { id: 'P', dataType: 'X', periodDays: 10, action: 'Delete' as const };
    const record = (id: string, createdOn: string, policyId = 'P'): RetentionRecord => ({ id, policyId, description: 'X', brandId: 'A', market: 'M', individualId: 'P1', createdOn });

    it('keeps a record through its last day, and removes it the day after', () => {
      const lastDay = privacyClock(-10).today;
      expect(isPastRetention(record('R', lastDay), policy, DEMO_NOW_MS)).toBe(false);
      expect(isPastRetention(record('R', privacyClock(-11).today), policy, DEMO_NOW_MS)).toBe(true);
    });

    it('keeps a record with no rule, since nothing authorises removing it', () => {
      const result = runRetention([record('R', '2001-01-01', 'NONE')], [policy], DEMO_NOW_MS);
      expect(result.output).toHaveLength(1);
      expect(result.removed).toEqual([]);
    });

    it('previews a run with its counts, and holds Run back when nothing is due (PRIV-002)', () => {
      const records = [record('R1', '2001-01-01'), record('R2', '2001-01-01', 'A'), record('R3', privacyClock().today)];
      const policies = [policy, { ...policy, id: 'A', action: 'Anonymise' as const }];
      const preview = retentionPreview(records, policies, DEMO_NOW_MS);
      expect(preview).toMatchObject({ scanned: 3, deleted: 1, anonymised: 1, blocked: null });
      expect(preview.text).toBe('This run deletes 1 and anonymises 1 records past retention (3 scanned). This cannot be undone. Run now?');
      expect(retentionPreview([records[2]], policies, DEMO_NOW_MS).blocked).toBe(RETENTION_NOTHING_DUE);
    });

    it('tells the Platform Admin and the head of brand of a run, never the person who ran it (PRIV-002)', () => {
      const people = [
        { id: 'S-DPO', role: DPO_ROLE },
        { id: 'S-ADM', role: SECURITY_ROLE },
        { id: 'S-HOB', role: 'Brand Manager' as AppRole },
        { id: 'S-BM2', role: 'Brand Manager' as AppRole },
      ];
      const run = { id: 'RRN-002', ranAt: '2026-10-31T23:59:00Z', ranBy: 'Claims Counsel, Enterprise Legal', deleted: 6, anonymised: 4 };
      const notices = retentionRunNotices({ run, actorId: 'S-DPO', stakeholders: people });
      expect(notices.map((n) => n.recipientStakeholderId)).toEqual(['S-ADM', 'S-HOB']);
      expect(notices[0].message).toBe('Retention run RRN-002 by Claims Counsel, Enterprise Legal removed 10 records (6 deleted, 4 anonymised) on Oct 31, 2026.');
      expect(retentionRunNotices({ run, actorId: 'S-ADM', stakeholders: people }).map((n) => n.recipientStakeholderId)).toEqual(['S-HOB']);
    });

    it('reports an anonymise rule as anonymised, and takes it out of the output', () => {
      const result = runRetention([record('R', '2001-01-01')], [{ ...policy, action: 'Anonymise' }], DEMO_NOW_MS);
      expect(result.lines[0]).toMatchObject({ anonymised: 1, deleted: 0, kept: 0 });
      expect(result.output).toEqual([]);
    });
  });

  describe('roles and scope', () => {
    it('maps the spec\'s privacy roles to named app roles', () => {
      expect(DPO_ROLE).toBe('Legal/Compliance Reviewer');
      expect(MARKETING_OPS_ROLE).toBe('Campaign Manager');
      expect(SECURITY_ROLE).toBe('Platform Admin');
    });

    it('keeps closing a request with the DPO alone', () => {
      const roles: AppRole[] = ['CMO', 'Campaign Manager', 'Platform Admin', 'Legal/Compliance Reviewer'];
      expect(roles.filter(canCloseRequest)).toEqual(['Legal/Compliance Reviewer']);
      expect(roles.filter(canLogRequest)).toEqual(['Campaign Manager', 'Legal/Compliance Reviewer']);
      expect(roles.filter(canCaptureConsent)).toEqual(['Campaign Manager', 'Legal/Compliance Reviewer']);
      /* PRIV-002: a run deletes consumer records, so it is the DPO's alone (was also
         marketing ops and the Platform Admin). */
      expect(roles.filter(canRunRetention)).toEqual(['Legal/Compliance Reviewer']);
    });

    it('refuses a retention run from anyone but the DPO, and one that would remove nothing (PRIV-002)', () => {
      const db = getPackDB('default');
      const seed = getPrivacySeed('default');
      const base = { records: seed.retentionRecords, policies: seed.policies, nowMs: DEMO_NOW_MS, ranAt: privacyClock().nowIso, ranBy: 'X', stakeholders: db.stakeholders };
      for (const role of ['Campaign Manager', 'Platform Admin', 'CMO'] as AppRole[]) {
        const start = startRetentionRun({ ...base, role });
        expect(start.ok, role).toBe(false);
        if (start.ok === false) expect(start.reason).toBe(`${retentionOwnerLine(db.stakeholders)}.`);
      }
      const first = startRetentionRun({ ...base, role: DPO_ROLE });
      expect(first.ok).toBe(true);
      if (first.ok === false) return;
      const again = startRetentionRun({ ...base, role: DPO_ROLE, records: first.result.output });
      expect(again).toEqual({ ok: false, reason: `${RETENTION_NOTHING_DUE}.` });
    });

    it('narrows brands by unit and markets by region', () => {
      const db = getPackDB('default');
      const unit = db.campaigns[0].businessUnitId;
      expect(scopedBrandIds({}, db)).toHaveLength(db.brands.length);
      expect(scopedBrandIds({ brandId: db.brands[0].id }, db)).toEqual([db.brands[0].id]);
      expect(scopedBrandIds({ businessUnitId: unit }, db).length).toBeLessThan(db.brands.length);
      expect(scopedMarketIds({ regionId: db.regions[0].id }, db)).toEqual([db.regions[0].id]);
      expect(inScope({ brandId: 'A' }, ['A'], ['M'])).toBe(true);
      expect(inScope({ brandId: 'A', market: 'N' }, ['A'], ['M'])).toBe(false);
    });

    it('leaves an anonymised person out of the people in scope', () => {
      expect(peopleInScope([person('P1', { anonymised: true }), person('P2')], [relationship('P1', 'A'), relationship('P2', 'A')], ['A'], ['M']).map((p) => p.id)).toEqual(['P2']);
      expect(personName(person('P1', { anonymised: true, name: '' }))).toBe(ANONYMISED_LABEL);
    });

    it('builds tiles with a unit, a period and a source', () => {
      const tiles = privacyTiles({ totals: { pairs: 2, covered: 1, pct: 50 }, notValid: 1, requests: [], removed: 3, clock: privacyClock() });
      expect(tiles[0].valueText).toBe('50.0%');
      for (const tile of tiles) expect(tile.unitLabel && tile.periodLabel && tile.sourceLabel).toBeTruthy();
    });
  });
});

describe('X1 through the mounted page', () => {
  const db = getSeedDB();
  const customer = getCustomerDataSeed();
  const seed = getPrivacySeed();
  const input: ConsentInput = { individuals: customer.individuals, relationships: customer.relationships, consent: customer.consent, notices: customer.notices };
  const NO_LIVE: EnforcementLogEntry[] = [];
  const open = (type: string) => seed.requests.find((r) => r.type === type && r.status === 'Open') as DataSubjectRequest;
  const nameOf = (id: string) => personName(customer.individuals.find((p) => p.id === id));
  const brandName = (id: string) => db.brands.find((b) => b.id === id)?.name ?? id;

  const view = {} as {
    individuals: Individual[];
    consent: ConsentRecord[];
    requests: DataSubjectRequest[];
    changes: PreferenceChange[];
    retention: RetentionRecord[];
    runs: RetentionRun[];
    notifications: Notification[];
    live: Collection<EnforcementLogEntry>;
  };

  function Probe() {
    view.individuals = useCollection<Individual>(DATA_COLLECTIONS.individuals, customer.individuals).records;
    view.consent = useCollection<ConsentRecord>(DATA_COLLECTIONS.consent, customer.consent).records;
    view.requests = useCollection<DataSubjectRequest>(PRIVACY_COLLECTIONS.requests, seed.requests).records;
    view.changes = useCollection<PreferenceChange>(PRIVACY_COLLECTIONS.preferenceChanges, seed.preferenceChanges).records;
    view.retention = useCollection<RetentionRecord>(PRIVACY_COLLECTIONS.retentionRecords, seed.retentionRecords).records;
    view.runs = useCollection<RetentionRun>(PRIVACY_COLLECTIONS.retentionRuns, seed.retentionRuns).records;
    view.notifications = useCollection<Notification>('notifications', db.notifications).records;
    view.live = useCollection<EnforcementLogEntry>(DATA_COLLECTIONS.enforcementLog, NO_LIVE);
    return null;
  }

  function ScopeTo({ scope, children }: { scope: Scope; children: ReactNode }) {
    const { setScope } = useScope();
    useEffect(() => setScope(scope), [scope, setScope]);
    return children;
  }

  const mount = (tab: string, role: AppRole = 'CMO', scope: Scope = {}) => {
    localStorage.setItem('marcomm-role', role);
    return render(
      h(
        MemoryRouter,
        { initialEntries: [`/privacy?tab=${tab}`] },
        h(RoleProvider, null, h(ScopeProvider, null, h(DataProvider, null, h(TooltipProvider, null, h(ScopeTo, { scope, children: h(PrivacyPage) }), h(Probe), h(PrivacyControls))))),
      ) as never,
    );
  };

  const pick = (label: string, option: string | RegExp) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  /* ADMIN-002: the privacy clock and the sync window are run from Administration > Demo controls. */
  const demo = (name: string, confirm: string) => {
    fireEvent.click(within(screen.getByRole('group', { name: 'Privacy & consent' })).getByRole('button', { name: new RegExp(name) }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: confirm }));
  };
  const rowsOf = (list: string) => screen.queryAllByTestId(`${list}-row`);
  const rowOf = (list: string, id: string) => rowsOf(list).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;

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

  it('shows the active scope in the header and four governed tiles', () => {
    mount('register', 'CMO', { brandId: db.brands[0].id });
    expect(screen.getByText(new RegExp(`Scope: ${db.brands[0].name}`))).toBeInTheDocument();
    const tiles = screen.getAllByTestId('governed-tile');
    expect(tiles).toHaveLength(4);
    expect(tiles[0]).toHaveTextContent(/\d+\.\d%/);
    expect(tiles[0]).toHaveTextContent('Source:');
  });

  describe('FR-X1.01 and SC-12 register', () => {
    const unsourced = customer.consent.find((r) => r.status === 'Granted' && r.source === '') as ConsentRecord;

    it('shows a record with no source as not valid, and no list counts it', () => {
      mount('register');
      const row = rowOf('privacy-register', unsourced.id);
      expect(within(row).getByText('Not valid')).toBeInTheDocument();
      expect(within(row).getByText('No source')).toBeInTheDocument();
      const coverage = rowOf('privacy-coverage', `${unsourced.brandId}|${unsourced.market}`);
      const expected = coverageFor(unsourced.brandId, unsourced.market, input);
      expect(coverage).toHaveTextContent(`${expected.channels[0].covered} of ${expected.population}`);
    });

    it('shows coverage per brand and market, scoped', () => {
      const brandId = db.brands[1].id;
      mount('register', 'CMO', { brandId });
      const rows = rowsOf('privacy-coverage');
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.getAttribute('data-row-id')?.startsWith(`${brandId}|`))).toBe(true);
      expect(rowsOf('privacy-register').length).toBe(customer.consent.filter((r) => r.brandId === brandId).length);
    });

    it('filters by region too', () => {
      const regionId = db.regions[0].id;
      mount('register', 'CMO', { regionId });
      expect(rowsOf('privacy-register').length).toBe(customer.consent.filter((r) => r.market === regionId).length);
    });

    it('masks email in the DOM, in search and in the export for a role without PII', () => {
      const someone = customer.individuals[0];
      mount('register', 'CMO');
      expect(document.body.textContent).not.toContain(someone.email);
      const search = screen.getByLabelText('Search privacy-register');
      fireEvent.change(search, { target: { value: someone.email } });
      expect(rowsOf('privacy-register')).toHaveLength(0);
      fireEvent.change(search, { target: { value: someone.name } });
      expect(rowsOf('privacy-register').length).toBeGreaterThan(0);
      const exportButtons = screen.getAllByRole('button', { name: /Export CSV/ });
      fireEvent.click(exportButtons[1]);
      const [, rows] = exportCsv.mock.calls[0] as [string, Record<string, unknown>[]];
      expect(JSON.stringify(rows)).not.toContain(someone.email);
      expect(String(rows[0].Email)).toContain('Restricted');
    });

    it('finds the real email for a role with PII', () => {
      const someone = customer.individuals[0];
      mount('register', 'Legal/Compliance Reviewer');
      fireEvent.change(screen.getByLabelText('Search privacy-register'), { target: { value: someone.email } });
      expect(rowsOf('privacy-register').length).toBeGreaterThan(0);
    });

    it('does not offer recording consent to the CMO', () => {
      mount('register', 'CMO');
      expect(screen.queryByRole('button', { name: 'Record consent' })).not.toBeInTheDocument();
    });

    /* Scoped to one brand and market: `getByRole` walks the whole DOM, and on the
       full 342-row register each lookup takes minutes in jsdom. */
    it('blocks a capture with no source, keeps what was entered, then saves it', () => {
      const target = customer.consent.find(
        (r) => r.status === 'Not given' && r.channel === 'email' &&
          customer.relationships.some((x) => x.individualId === r.individualId && x.brandId === r.brandId && x.kind === 'customer'),
      ) as ConsentRecord;
      const before = customer.consent.length;
      const name = nameOf(target.individualId);
      mount('register', 'Campaign Manager', { brandId: target.brandId, regionId: target.market });
      click('Record consent');
      const dialog = screen.getByRole('dialog');
      pick('Person', name);
      pick('Brand', brandName(target.brandId));
      pick('Channel', 'email');
      pick('Notice', new RegExp(`^${brandName(target.brandId)} marketing notice`));
      click('Save record');
      expect(within(dialog).getByRole('alert')).toHaveTextContent('to fix before saving');
      expect(within(dialog).getAllByText(/A record with no source is not valid/).length).toBeGreaterThan(0);
      expect(view.consent.find((r) => r.id === target.id)?.status).toBe('Not given');
      expect(within(dialog).getByRole('combobox', { name: 'Person' })).toHaveTextContent(name);

      fireEvent.change(within(dialog).getByLabelText('Source'), { target: { value: 'Web form' } });
      click('Save record');
      /* One key holds one state, so this replaces the row rather than adding one. */
      expect(view.consent).toHaveLength(before);
      const saved = view.consent.find((r) => r.id === target.id) as ConsentRecord;
      expect(saved).toMatchObject({ status: 'Granted', source: 'Web form', date: TODAY });
      expect(isValidConsent(saved)).toBe(true);
    });

    /* Testing report R45: consent was accepted under any market. It is now taken in the
       person's own market, so another market is refused and nothing is written. */
    it("refuses a record in a market that is not the person's own", () => {
      holdEveryBrand('Campaign Manager');
      const target = customer.consent.find((r) => r.channel === 'email') as ConsentRecord;
      const other = db.regions.find((r) => r.id !== target.market) as { id: string; name: string };
      const before = customer.consent.length;
      mount('register', 'Campaign Manager', { brandId: target.brandId, regionId: target.market });
      click('Record consent');
      const dialog = screen.getByRole('dialog');
      pick('Person', nameOf(target.individualId));
      pick('Brand', brandName(target.brandId));
      pick('Channel', 'email');
      pick('Market', other.name);
      pick('Notice', new RegExp(`^${brandName(target.brandId)} marketing notice`));
      fireEvent.change(within(dialog).getByLabelText('Source'), { target: { value: 'Event badge scan' } });
      click('Save record');
      expect(within(dialog).getByRole('alert')).toHaveTextContent("Consent is recorded in the person's own market.");
      expect(view.consent).toHaveLength(before);
      expect(view.consent.find((r) => r.id === target.id)).toEqual(target);
    });
  });

  describe('FR-X1.02 preference centre', () => {
    const waiting = seed.preferenceChanges.find((c) => c.status === 'Pending') as PreferenceChange;
    const query = { individualId: waiting.individualId, brandId: waiting.brandId, channel: waiting.channel, market: waiting.market };
    const decideLive = () => consentDecision(query, view.consent, customer.notices, customer.relationships);
    const lineOf = (id: string) => screen.getAllByTestId('preference-line').find((l) => l.getAttribute('data-line-id') === id) as HTMLElement;

    it('labels the view simulated and opens on the waiting change', () => {
      mount('preferences');
      expect(screen.getByText('Simulated customer view')).toBeInTheDocument();
      expect(screen.getByRole('combobox', { name: 'Individual' })).toHaveTextContent(nameOf(waiting.individualId));
      expect(within(lineOf(`${waiting.brandId}|email`)).getByText('Pending')).toBeInTheDocument();
    });

    it('holds the gate during the window, then the same person fails it', () => {
      mount('preferences');
      expect(decideLive().allowed).toBe(true);
      expect(within(lineOf(`${waiting.brandId}|email`)).getByText('Allowed')).toBeInTheDocument();

      demo('Simulate the sync window', 'Apply');
      expect(decideLive()).toMatchObject({ allowed: false, reason: 'Withdrawn for email.' });
      expect(view.changes.find((c) => c.id === waiting.id)).toMatchObject({ status: 'Applied' });
      const send = filterByConsent(view.individuals.filter((p) => p.id === waiting.individualId), waiting.brandId, 'email', view.consent, customer.notices, customer.relationships);
      expect(send.removed).toHaveLength(1);

      const proof = screen.getByTestId('gate-proof');
      expect(proof).toHaveTextContent('Before:');
      expect(within(proof).getByText('Blocked')).toBeInTheDocument();
      expect(proof).toHaveTextContent('Sends to this person on this channel have stopped.');
      expect(within(screen.getByRole('group', { name: 'Privacy & consent' })).getByRole('button', { name: /Simulate the sync window/ })).toBeDisabled();
    });

    it('a new withdrawal waits as pending, and moving the switch back cancels it', () => {
      mount('preferences');
      const line = preferenceLines(customer.individuals.find((p) => p.id === waiting.individualId) as Individual, input, seed.preferenceChanges)
        .find((l) => l.on && !l.pending);
      if (!line) throw new Error('The seed needs a second live channel for this person');
      const label = `${line.channel} for ${brandName(line.brandId)}`;
      fireEvent.click(screen.getByRole('switch', { name: label }));
      expect(view.changes.filter((c) => c.status === 'Pending')).toHaveLength(2);
      expect(within(lineOf(line.id)).getByText('Pending')).toBeInTheDocument();
      expect(view.consent).toBe(customer.consent);

      fireEvent.click(screen.getByRole('switch', { name: label }));
      expect(view.changes.filter((c) => c.status === 'Pending')).toHaveLength(1);
      expect(view.changes.filter((c) => c.status === 'Cancelled')).toHaveLength(1);
    });
  });

  describe('FR-X1.03 enforcement', () => {
    it('shows each gate with the log, and leaves the live log alone', () => {
      mount('enforcement');
      const cards = screen.getAllByTestId('gate-card');
      expect(cards).toHaveLength(ENFORCEMENT_GATES.length);
      expect(cards[0]).toHaveTextContent('Sends');
      expect(rowsOf('privacy-enforcement')).toHaveLength(seed.enforcementHistory.length);
      expect(view.live.records).toEqual([]);
      expect(localStorage.getItem('marcomm-store:default') ?? '').not.toContain('ENFH-');
    });

    it('merges a row M2.2 writes live', () => {
      mount('enforcement');
      act(() => {
        view.live.createIn({ id: 'ENF-LIVE', gate: 'Audience sync', at: '2026-08-13T10:00:00Z', brandId: db.brands[0].id, channel: 'email', subject: 'Live sync', checked: 40, removed: 7 });
      });
      const row = rowOf('privacy-enforcement', 'ENF-LIVE');
      expect(row).toHaveTextContent('Live');
      expect(row).toHaveTextContent('7');
      expect(rowsOf('privacy-enforcement')).toHaveLength(seed.enforcementHistory.length + 1);
      expect(view.live.records).toHaveLength(1);
    });

    it('Try the gate gives the decision and reason, and writes nothing', () => {
      mount('enforcement');
      const result = () => screen.getByTestId('gate-result');
      click('Other brand, not covered');
      expect(within(result()).getByText('Blocked')).toBeInTheDocument();
      click('Other brand, notice covers it');
      expect(within(result()).getByText('Allowed')).toBeInTheDocument();
      expect(result()).toHaveTextContent('Covered by a notice that names this brand.');
      click('B2B contact, opt-out market');
      expect(result()).toHaveTextContent('B2B contact in an opt-out market.');
      expect(result()).toHaveTextContent('rule: opt-out');
      click('No source');
      expect(result()).toHaveTextContent('Consent has no source, so it is not valid.');
      expect(screen.getByTestId('gate-dry-run')).toHaveTextContent('would be removed');
      expect(view.live.records).toEqual([]);
    });

    it('Try the gate answers for a chosen person, brand, channel and market', () => {
      const record = customer.consent.find((r) => r.status === 'Withdrawn') as ConsentRecord;
      const region = db.regions.find((r) => r.id === record.market)?.name as string;
      mount('enforcement');
      pick('Person', nameOf(record.individualId));
      pick('Brand', brandName(record.brandId));
      pick('Channel', record.channel);
      pick('Market', region);
      expect(screen.getByTestId('gate-result')).toHaveTextContent(`Withdrawn for ${record.channel}.`);
    });
  });

  describe('FR-X1.04 requests', () => {
    const near = seed.requests.find((r) => requestTimer(r, DEMO_NOW_MS).state === 'Near deadline') as DataSubjectRequest;
    const late = seed.requests.find((r) => requestTimer(r, DEMO_NOW_MS).state === 'Overdue') as DataSubjectRequest;
    const inside = seed.requests.find((r) => requestTimer(r, DEMO_NOW_MS).state === 'Within deadline') as DataSubjectRequest;
    const alerts = () => view.notifications.filter((n) => n.id.startsWith('NTF-DSR-'));
    const timerOf = (id: string) => within(rowOf('privacy-requests', id)).getByTestId('request-timer');

    it('turns near amber and overdue red, on the fixed status tones', () => {
      mount('requests');
      expect(within(timerOf(near.id)).getByText('Near deadline').className).toContain('text-warning');
      expect(within(timerOf(late.id)).getByText('Overdue').className).toContain('text-destructive');
      // In motion, so the information blue: near-black is for actions, not states.
      expect(within(timerOf(inside.id)).getByText('Within deadline').className).toContain('text-info');
    });

    it('notifies the DPO once, across renders and remounts', () => {
      const first = mount('requests');
      const dpo = db.stakeholders.find((s) => s.role === DPO_ROLE)?.id;
      expect(alerts()).toHaveLength(1);
      expect(alerts()[0]).toMatchObject({ id: dsrAlertId(late.id), recipientStakeholderId: dpo, subjectId: late.id });
      demo('Simulate one day passing', 'Move');
      expect(alerts()).toHaveLength(1);
      first.unmount();
      mount('register');
      expect(alerts()).toHaveLength(1);
    });

    it('raises the alert whatever the scope, since a filter must not stop it', () => {
      const other = db.brands.find((b) => b.id !== late.brandId)?.id as string;
      mount('register', 'CMO', { brandId: other });
      expect(alerts()).toHaveLength(1);
    });

    it('moves a request to overdue on the simulated clock, and tells the DPO', () => {
      mount('requests');
      expect(screen.getByTestId('simulated-clock')).toHaveTextContent('Timers read against');
      const daysToDeadline = requestTimer(near, DEMO_NOW_MS).daysLeft;
      for (let day = 0; day <= daysToDeadline; day += 1) demo('Simulate one day passing', 'Move');
      expect(within(timerOf(near.id)).getByText('Overdue')).toBeInTheDocument();
      expect(alerts().map((n) => n.id).sort()).toEqual([dsrAlertId(near.id), dsrAlertId(late.id)].sort());
      demo('Reset the privacy clock', 'Reset');
      expect(within(timerOf(near.id)).getByText('Near deadline')).toBeInTheDocument();
      expect(alerts()).toHaveLength(2);
    });

    it('only the DPO can close a request', () => {
      holdEveryBrand('Campaign Manager');
      mount('requests', 'Campaign Manager');
      click(near.id);
      const dialog = screen.getByRole('dialog');
      expect(within(dialog).queryByRole('button', { name: 'Complete request' })).not.toBeInTheDocument();
      expect(dialog).toHaveTextContent('data protection officer');
    });

    it('blocks completion until the identity check passes', () => {
      mount('requests', DPO_ROLE);
      click(late.id);
      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByTestId('request-blockers')).toHaveTextContent('Pass the identity check first.');
      const complete = within(dialog).getByRole('button', { name: 'Complete request' });
      expect(complete).toBeDisabled();
      fireEvent.click(complete);
      expect(view.requests.find((r) => r.id === late.id)?.status).toBe('Open');

      click('Mark identity passed');
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Complete request' }));
      expect(view.requests.find((r) => r.id === late.id)).toMatchObject({ status: 'Completed', closedOn: TODAY });
      expect(view.individuals).toBe(customer.individuals);
    });

    it('refuses a request whose identity check failed', () => {
      mount('requests', DPO_ROLE);
      click(late.id);
      click('Mark identity failed');
      click('Refuse request');
      expect(view.requests.find((r) => r.id === late.id)).toMatchObject({ status: 'Refused', closedOn: TODAY });
    });

    it('erasure asks for the id, then blanks the person and withdraws their consent', () => {
      const erasure = open('Erasure');
      const before = customer.individuals.find((p) => p.id === erasure.individualId) as Individual;
      mount('requests', DPO_ROLE);
      click(erasure.id);
      click('Complete request');
      const confirm = screen.getByTestId('erasure-confirm');
      expect(confirm).toHaveTextContent('consent records, all set to withdrawn');
      const go = screen.getByRole('button', { name: 'Erase and complete' });
      expect(go).toBeDisabled();
      fireEvent.click(go);
      expect(view.individuals.find((p) => p.id === erasure.individualId)?.anonymised).toBeUndefined();

      fireEvent.change(within(confirm).getByLabelText(`Type ${erasure.id} to confirm`), { target: { value: erasure.id } });
      fireEvent.click(screen.getByRole('button', { name: 'Erase and complete' }));

      const after = view.individuals.find((p) => p.id === erasure.individualId) as Individual;
      expect(after).toMatchObject(ERASURE_PATCH);
      expect(after.customerId).toBe(before.customerId);
      const theirs = view.consent.filter((r) => r.individualId === erasure.individualId);
      expect(theirs.length).toBeGreaterThan(0);
      expect(theirs.every((r) => r.status === 'Withdrawn' && r.source.includes(erasure.id))).toBe(true);
      expect(view.requests.find((r) => r.id === erasure.id)).toMatchObject({ status: 'Completed', outcome: 'Profile anonymised and consent withdrawn.' });
      expect(within(rowOf('privacy-requests', erasure.id)).getByText(ANONYMISED_LABEL)).toBeInTheDocument();
      for (const channel of CONSENT_CHANNELS) {
        const decision = consentDecision({ individualId: erasure.individualId, brandId: erasure.brandId, channel, market: erasure.market }, view.consent, customer.notices, customer.relationships);
        expect(decision.allowed).toBe(false);
      }
      expect(document.body.textContent).not.toContain(before.name);
    });

    it('logs a request through the form, keeping entered data on a failed save', () => {
      holdEveryBrand('Campaign Manager');
      const someone = customer.individuals.find((p) => customer.relationships.some((r) => r.individualId === p.id && r.kind === 'customer')) as Individual;
      mount('requests', 'Campaign Manager');
      click('Log request');
      const dialog = screen.getByRole('dialog');
      pick('Person', someone.name);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Log request' }));
      expect(within(dialog).getByRole('alert')).toHaveTextContent('to fix before saving');
      expect(within(dialog).getByRole('combobox', { name: 'Person' })).toHaveTextContent(someone.name);
      expect(view.requests).toHaveLength(seed.requests.length);

      pick('Request type', 'Access');
      pick('Identity check method', 'Document check');
      expect((within(dialog).getByLabelText('Deadline') as HTMLInputElement).value).toBe(defaultDueOn(TODAY, someone.regionId));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Log request' }));
      expect(view.requests).toHaveLength(seed.requests.length + 1);
      expect(view.requests[0]).toMatchObject({ id: 'DSR-006', individualId: someone.id, type: 'Access', status: 'Open', identityCheck: 'Not started' });
    });

    it('exports the list with its timers', () => {
      mount('requests');
      click(/Export CSV/);
      const [, rows] = exportCsv.mock.calls[0] as [string, Record<string, unknown>[]];
      expect(rows.some((r) => r.Timer === '2 days overdue')).toBe(true);
    });
  });

  describe('FR-X1.05 retention', () => {
    const past = seed.retentionRecords.filter((r) => isPastRetention(r, seed.policies.find((p) => p.id === r.policyId) as never, DEMO_NOW_MS));

    /* PRIV-002: the run is the DPO's, behind a preview (was one click from marketing ops). */
    it('previews, then removes records past retention, writes a log and the notices, and the next run finds nothing', () => {
      holdEveryBrand(DPO_ROLE);
      mount('retention', DPO_ROLE);
      expect(rowOf('privacy-retention-held', past[0].id)).toHaveTextContent('Past retention');
      click('Run retention job');
      const dialog = screen.getByTestId('decision-confirm');
      expect(dialog).toHaveTextContent(/This run deletes \d+ and anonymises \d+ records past retention \(\d+ scanned\)\. This cannot be undone\. Run now\?/);
      expect(view.runs).toHaveLength(seed.retentionRuns.length);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Run' }));
      expect(view.runs).toHaveLength(seed.retentionRuns.length + 1);
      const run = view.runs[0];
      expect(run).toMatchObject({ scanned: seed.retentionRecords.length, kept: seed.retentionRecords.length - past.length });
      expect(run.deleted + run.anonymised).toBe(past.length);
      expect(run.outputIds).not.toContain(past[0].id);
      expect(rowOf('privacy-retention-held', past[0].id)).toBeUndefined();
      expect(view.retention).toHaveLength(seed.retentionRecords.length - past.length);
      const notices = view.notifications.filter((n) => n.id.startsWith(`NTF-RRN-${run.id}-`));
      expect(notices.length).toBeGreaterThan(0);
      for (const n of notices) {
        expect(n.message).toContain(`Retention run ${run.id} by ${run.ranBy} removed ${run.deleted + run.anonymised} records (${run.deleted} deleted, ${run.anonymised} anonymised)`);
      }

      click('Run retention job');
      const second = screen.getByTestId('decision-confirm');
      expect(second).toHaveTextContent(RETENTION_NOTHING_DUE);
      expect(within(second).getByRole('button', { name: 'Run' })).toBeDisabled();
      fireEvent.click(within(second).getByRole('button', { name: 'Run' }));
      expect(view.runs).toHaveLength(seed.retentionRuns.length + 1);
    });

    it('catches a record once the simulated clock passes its expiry', () => {
      mount('retention', DPO_ROLE);
      const runNow = () => {
        click('Run retention job');
        const run = within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Run' });
        if ((run as HTMLButtonElement).disabled) click('Cancel');
        else fireEvent.click(run);
      };
      runNow();
      const held = view.retention.length;
      for (let day = 0; day < 6; day += 1) demo('Simulate one day passing', 'Move');
      runNow();
      expect(view.retention.length).toBeLessThan(held);
    });

    it('labels the run simulated, and shows the owner line instead of the button to everyone else', () => {
      for (const role of ['CMO', 'Campaign Manager', 'Platform Admin'] as AppRole[]) {
        mount('retention', role);
        expect(screen.getByText('Simulated run')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Run retention job' }), role).toBeNull();
        expect(screen.getByText(retentionOwnerLine(db.stakeholders))).toBeInTheDocument();
        expect(view.runs).toHaveLength(seed.retentionRuns.length);
        cleanup();
      }
    });
  });

  describe('FR-X1.06 audit report', () => {
    it('has nothing to type into, and prints', () => {
      const print = vi.fn();
      vi.stubGlobal('print', print);
      mount('audit');
      const report = document.getElementById('privacy-audit-report') as HTMLElement;
      expect(within(report).queryAllByRole('textbox')).toEqual([]);
      expect(within(report).queryAllByRole('combobox')).toEqual([]);
      expect(within(report).queryAllByRole('spinbutton')).toEqual([]);
      expect(within(report).getByTestId('report-coverage')).toHaveTextContent(/\d+\.\d% of person and channel pairs/);
      expect(within(report).getByTestId('report-requests')).toHaveTextContent('1 closed late');
      expect(within(report).getByTestId('report-exceptions')).toHaveTextContent('Consent with no source');
      fireEvent.click(within(report).getByRole('button', { name: 'Print or save as PDF' }));
      expect(print).toHaveBeenCalledTimes(1);
    });

    it('moves when the logs move', () => {
      /* PRIV-002: the DPO runs it, through the preview (was the Campaign Manager, in one click). */
      mount('retention', DPO_ROLE);
      click('Run retention job');
      fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Run' }));
      fireEvent.mouseDown(screen.getByRole('tab', { name: 'Audit report' }));
      const report = document.getElementById('privacy-audit-report') as HTMLElement;
      expect(within(report).getByTestId('report-retention')).toHaveTextContent(/^2 runs in the period/);
      expect(within(report).getByTestId('report-exceptions')).not.toHaveTextContent('Held past retention');
    });
  });

  it('shows an empty state with one action when a scope has no records', () => {
    const unit = db.businessUnits.find((u) => scopedBrandIds({ businessUnitId: u.id }, db).length === 0);
    if (!unit) return;
    mount('requests', 'Campaign Manager', { businessUnitId: unit.id });
    expect(screen.getByText('No requests in this scope')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Log request' })).toBeInTheDocument();
  });
});
