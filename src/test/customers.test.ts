/**
 * M2.2 Customer Data Infrastructure and CDP: each FR's acceptance check, proved on
 * every pack, then again through the mounted page where the check is a block.
 */

import { createElement as h, useEffect, type ReactNode } from 'react';

import { CustomersControls } from '@/components/admin/DemoControls';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB, showsAccounts, showsHouseholds } from '@/data/enterprise';
import { getAccountsSeed } from '@/data/enterprise/accounts';
import {
  DATA_COLLECTIONS,
  canSeePii,
  consentDecision,
  getCustomerDataSeed,
  maskEmail,
  maskPhone,
  type BrandRelationship,
  type ConsentRecord,
  type Connector,
  type EnforcementLogEntry,
  type Individual,
} from '@/data/enterprise/customerData';
import {
  AUDIENCE_FIELDS,
  CUSTOMER_COLLECTIONS,
  DATA_OWNER_ROLE,
  DEFAULT_MIN_AUDIENCE_SIZE,
  IDENTITY_ADMIN_ROLE,
  MARKETING_OPS_ROLES,
  QUALITY_METRICS,
  REJECTION_TEXT,
  REVERSAL_WINDOW_DAYS,
  activationCheck,
  activeRules,
  applyMergePlan,
  applyUnmergePlan,
  audienceFromDraft,
  audienceMembers,
  brandIdsInScope,
  canManageAudiences,
  canManageIdentity,
  cdpDestinations,
  cdpSources,
  committeeRows,
  conditionComplete,
  connectorInScope,
  consentGrid,
  dataOwnerId,
  describeRule,
  destinationChannel,
  destinationSummaries,
  displayEmail,
  displayKey,
  displayPhone,
  emptyAudienceDraft,
  enforcementEntriesDue,
  enforcementEntry,
  enforcementEntryId,
  erasedMergePatches,
  eventTimeline,
  failedSources,
  fieldOptions,
  fieldsForBrand,
  fmtQuality,
  getCustomersSeed,
  graphConsent,
  headerTone,
  isBreached,
  lastSuccessfulRun,
  latestRun,
  mappingPath,
  matchPreview,
  mergeKeyValue,
  mergeState,
  moveRule,
  nextAudienceId,
  nextSyncId,
  peopleInScope,
  personaOf,
  planActivation,
  planMerge,
  planUnmerge,
  profileRows,
  profileSearchText,
  profileSections,
  qualityAlertId,
  qualityAlertRecipients,
  qualityAlertsDue,
  qualityReadings,
  qualityRunFrom,
  qualityTile,
  qualityTrend,
  reconcileIncidents,
  rejectionCounts,
  relationshipEvents,
  retryRequest,
  reversalDeadline,
  ruleActivationBlockers,
  ruleSignature,
  rulesInOrder,
  runSync,
  searchProfiles,
  segmentMemberships,
  survivorOfMerged,
  syncBlockers,
  syncRows,
  thresholdText,
  unmergeBlockers,
  validateAudienceDraft,
  validateMinimum,
  type AudienceContext,
  type AudienceRule,
  type CdpAudience,
  type CdpSettings,
  type GraphState,
  type IdentityRule,
  type MergeRecord,
  type QualityIncident,
  type QualityInput,
  type SyncRun,
} from '@/data/enterprise/customers';
import { ANONYMISED_LABEL, ERASURE_PATCH } from '@/data/enterprise/privacy';
import { routablePeople } from '@/data/enterprise/access';
import { getPackDB, getSeedDB } from '@/data/seed';
import { DEMO_NOW_ISO, DEMO_NOW_MS } from '@/data/selectors/campaignSelectors';
import type { AuditRecord, Notification } from '@/data/types';
import { exportCsv } from '@/lib/csv';
import type { DemoPackId } from '@/lib/demoPack';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import CustomersPage from '@/pages/CustomersPage';
import { QualityAlertWatcher } from '@/components/customers/QualityAlertWatcher';
import { useAuditRecords, useCollection, type Collection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';
import { holdEveryBrand } from './sweep/grants';

vi.mock('@/lib/csv', () => ({ exportCsv: vi.fn() }));

const PACKS: DemoPackId[] = ['default', 'renewable', 'cloud', 'lifesciences'];
const DAY = 86_400_000;

const byId = <T extends { id: string }>(rows: readonly T[]): T[] =>
  [...rows].sort((a, b) => a.id.localeCompare(b.id, DEFAULT_LOCALE));
/* JSON drops undefined, so a field left behind as undefined still counts as gone. */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function contextFor(pack: DemoPackId, merges: readonly MergeRecord[] = getCustomersSeed(pack).merges): AudienceContext {
  const base = getCustomerDataSeed(pack);
  const accounts = getAccountsSeed(pack);
  return {
    pack,
    individuals: base.individuals,
    relationships: base.relationships,
    consent: graphConsent(base.consent, merges),
    notices: base.notices,
    accounts: accounts.accounts,
    contacts: accounts.contacts,
  };
}

function qualityInputFor(pack: DemoPackId): QualityInput {
  const base = getCustomerDataSeed(pack);
  const seed = getCustomersSeed(pack);
  return {
    individuals: base.individuals,
    relationships: base.relationships,
    rules: seed.rules,
    merges: seed.merges,
    sources: cdpSources(base.connectors),
    pack,
  };
}

const stage = (id: string, value: string) => ({ id, field: 'lifecycleStage' as const, operator: 'is' as const, value });

describe.each(PACKS)('M2.2 on the %s pack', (pack) => {
  it('gives every brand an audience, so no role holding a brand has nothing to activate', () => {
    const seed = getCustomersSeed(pack);
    for (const brand of getPackDB(pack).brands) {
      expect(seed.audiences.some((a) => a.brandId === brand.id), brand.name).toBe(true);
    }
  });

  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const base = getCustomerDataSeed(pack);
  const seed = getCustomersSeed(pack);
  const accounts = getAccountsSeed(pack);
  const adminId = dataOwnerId(db.stakeholders);
  const graph: GraphState = { individuals: base.individuals, relationships: base.relationships };
  const ctx = contextFor(pack);
  const relsOf = (id: string) => base.relationships.filter((r) => r.individualId === id);

  describe('seed', () => {
    it('is memoised and deterministic', () => {
      expect(getCustomersSeed(pack)).toBe(seed);
      const first = base.relationships[0];
      expect(relationshipEvents(first, pack)).toBe(relationshipEvents(first, pack));
    });

    it('names audiences in the language of the pack', () => {
      for (const audience of seed.audiences) {
        expect(audience.name).toContain(db.brands.find((b) => b.id === audience.brandId)?.name);
      }
    });

    it('links every seeded audience to a real brand, owner and destination', () => {
      const destinations = cdpDestinations(base.connectors).map((d) => d.id);
      for (const audience of seed.audiences) {
        expect(db.stakeholders.some((s) => s.id === audience.ownerStakeholderId)).toBe(true);
        expect(audience.destinationIds.length).toBeGreaterThan(0);
        for (const id of audience.destinationIds) expect(destinations).toContain(id);
      }
    });
  });

  describe('scope', () => {
    it('reaches a person through a relationship, one brand at a time', () => {
      const brandId = db.brands[0].id;
      const scoped = peopleInScope(base.individuals, base.relationships, { brandId }, db);
      expect(scoped.individuals.length).toBeGreaterThan(0);
      expect(scoped.relationships.every((r) => r.brandId === brandId)).toBe(true);
      for (const person of scoped.individuals) {
        expect(relsOf(person.id).some((r) => r.brandId === brandId)).toBe(true);
      }
    });

    it('filters by region and by the business unit a brand runs campaigns in', () => {
      const regionId = db.regions[0].id;
      const inRegion = peopleInScope(base.individuals, base.relationships, { regionId }, db);
      expect(inRegion.individuals.every((p) => p.regionId === regionId)).toBe(true);

      const unit = db.campaigns[0].businessUnitId;
      const brands = brandIdsInScope({ businessUnitId: unit }, db);
      expect(brands).toContain(db.campaigns[0].brandId);
      for (const id of brands) {
        expect(db.campaigns.some((c) => c.brandId === id && c.businessUnitId === unit)).toBe(true);
      }
    });

    it('keeps a connector with no brand list for every brand', () => {
      expect(connectorInScope({ brandIds: [] }, ['X'])).toBe(true);
      expect(connectorInScope({ brandIds: ['Y'] }, ['X'])).toBe(false);
    });
  });

  describe('FR-2.2.01 sources', () => {
    const sources = cdpSources(base.connectors);

    it('lists only connectors that feed the CDP', () => {
      expect(sources.length).toBeGreaterThan(0);
      expect(sources.every((c) => c.feedsCdp)).toBe(true);
      expect(new Set(sources.map((c) => c.status))).toEqual(new Set(['Healthy', 'Delayed', 'Failed']));
    });

    it('turns the header amber on a failed source, and back when it recovers', () => {
      expect(failedSources(sources)).toHaveLength(1);
      expect(headerTone(sources)).toBe('amber');
      const fixed = sources.map((c): Connector => ({ ...c, status: 'Healthy' }));
      expect(headerTone(fixed)).toBe('default');
    });

    it('ignores a failed source that is turned off', () => {
      const off = sources.map((c): Connector => ({ ...c, enabled: c.status !== 'Failed' }));
      expect(headerTone(off)).toBe('default');
    });

    it('opens a source at its field mapping in Integrations', () => {
      expect(mappingPath('CON-003')).toBe('/integrations?connector=CON-003');
    });

    it('treats only connectors sourced from the CDP as destinations', () => {
      const destinations = cdpDestinations(base.connectors);
      expect(destinations.length).toBeGreaterThan(0);
      expect(destinations.every((c) => c.source === 'CDP')).toBe(true);
      expect(destinations.some((c) => c.feedsCdp)).toBe(false);
    });
  });

  describe('FR-2.2.02 identity rules', () => {
    const preview = matchPreview(seed.rules, base.individuals, base.relationships, seed.merges);
    const twinByEmail = preview.merges.find((m) => m.ruleKey === 'email');
    const twinByPhone = preview.merges.find((m) => m.ruleKey === 'phone');

    it('previews exactly the seeded duplicates, one by email and one by phone', () => {
      expect(preview.merges).toHaveLength(2);
      expect(twinByEmail).toBeDefined();
      expect(twinByPhone).toBeDefined();
      for (const merge of preview.merges) {
        const [a, b] = [merge.survivorId, merge.mergedId].map((id) => base.individuals.find((p) => p.id === id));
        expect(a?.name).toBe(b?.name);
      }
    });

    it('holds a shared phone with different names back instead of merging two people', () => {
      const phones = new Map<string, Individual[]>();
      base.individuals.forEach((p) => phones.set(p.phone, [...(phones.get(p.phone) ?? []), p]));
      const collisions = [...phones.values()].filter((g) => g.length > 1 && g[0].name !== g[1].name);
      expect(collisions.length).toBeGreaterThan(0);
      expect(preview.held.length).toBeGreaterThan(0);
      const proposed = preview.merges.flatMap((m) => [m.survivorId, m.mergedId]);
      for (const held of preview.held) {
        expect(proposed.includes(held.firstId) && proposed.includes(held.secondId)).toBe(false);
      }
    });

    it('does not merge colleagues because they share an account id', () => {
      const onlyAccount = seed.rules.map((r) => ({ ...r, enabled: r.key === 'accountId' }));
      const result = matchPreview(onlyAccount, base.individuals, base.relationships);
      expect(result.merges).toEqual([]);
      expect(result.held).toEqual([]);
    });

    it('follows the rules: an off rule finds nothing, and order credits the match', () => {
      const emailOff = seed.rules.map((r) => ({ ...r, enabled: r.key !== 'email' }));
      expect(matchPreview(emailOff, base.individuals, base.relationships).merges.some((m) => m.ruleKey === 'email')).toBe(false);

      /* A pair both rules can claim: whichever runs first takes it. */
      const person = base.individuals[0];
      const twin: Individual = { ...person, id: 'IND-TWIN', customerId: 'C-TWIN', deviceId: 'DEV-TWIN' };
      const people = [person, twin];
      const creditedTo = (rules: IdentityRule[]) => matchPreview(rules, people, [])?.merges[0]?.ruleKey;
      expect(creditedTo(seed.rules)).toBe('email');
      expect(creditedTo(moveRule(seed.rules, 'RULE-phone', -1))).toBe('phone');
    });

    it('moves a rule and keeps priorities 1 to n', () => {
      const moved = moveRule(seed.rules, 'RULE-accountId', -1);
      expect(rulesInOrder(moved).map((r) => r.priority)).toEqual([1, 2, 3, 4]);
      expect(rulesInOrder(moved)[2].key).toBe('accountId');
      expect(moveRule(seed.rules, 'RULE-email', -1)).toEqual(rulesInOrder(seed.rules));
    });

    it('will not activate without a preview of this exact order', () => {
      expect(ruleActivationBlockers(seed.rules, null)).toHaveLength(1);
      expect(ruleActivationBlockers(seed.rules, ruleSignature(seed.rules))).toEqual([]);
      const reordered = moveRule(seed.rules, 'RULE-phone', -1);
      expect(ruleActivationBlockers(reordered, ruleSignature(seed.rules))).toHaveLength(1);
      const none = seed.rules.map((r) => ({ ...r, enabled: false }));
      expect(ruleActivationBlockers(none, ruleSignature(none))[0]).toMatch(/at least one/);
      expect(activeRules(none)).toEqual([]);
    });

    it('the acceptance check: reversing restores both original profiles exactly', () => {
      const plans = planActivation(preview.merges, graph, seed.merges, adminId);
      expect(plans).toHaveLength(2);
      const merged = plans.reduce(applyMergePlan, graph);
      expect(merged.individuals).toHaveLength(graph.individuals.length - 2);
      for (const plan of plans) {
        expect(merged.individuals.some((p) => p.id === plan.record.mergedId)).toBe(false);
        expect(merged.relationships.some((r) => r.individualId === plan.record.mergedId)).toBe(false);
      }

      const restored = [...plans]
        .reverse()
        .reduce((state, plan) => applyUnmergePlan(state, plan.record, planUnmerge(plan.record, state, adminId)), merged);

      expect(plain(byId(restored.individuals))).toEqual(plain(byId(graph.individuals)));
      expect(plain(byId(restored.relationships))).toEqual(plain(byId(graph.relationships)));
    });

    it('clears a field the merge filled in, rather than leaving it behind', () => {
      const [a, b] = base.individuals;
      const survivor: Individual = { ...a, id: 'A', householdId: undefined, firstSeen: '2026-01-01', lifecycleStage: 'Subscriber' };
      const other: Individual = { ...b, id: 'B', householdId: 'HSH-X', firstSeen: '2025-01-01', lifecycleStage: 'Advocate' };
      const row = (id: string, individualId: string, brandId: string): BrandRelationship => ({
        id, individualId, brandId, kind: 'customer', since: '2026-01-01',
      });
      const state: GraphState = {
        individuals: [survivor, other],
        relationships: [row('R1', 'A', 'B1'), row('R2', 'A', 'B2'), row('R3', 'A', 'B3'), row('R4', 'B', 'B4')],
      };
      const plan = planMerge(
        { id: 'A|B', survivorId: 'A', mergedId: 'B', ruleKey: 'email', matchedValue: a.email },
        state,
        { id: 'MRG-100', at: DEMO_NOW_ISO, byStakeholderId: adminId },
      );
      if (!plan) throw new Error('no plan');
      const merged = applyMergePlan(state, plan);
      const kept = merged.individuals[0];
      expect(kept).toMatchObject({ householdId: 'HSH-X', firstSeen: '2025-01-01', lifecycleStage: 'Advocate' });
      expect(merged.relationships.filter((r) => r.individualId === 'A')).toHaveLength(4);

      const back = applyUnmergePlan(merged, plan.record, planUnmerge(plan.record, merged, adminId));
      expect(plain(byId(back.individuals))).toEqual(plain(byId(state.individuals)));
      expect(plain(byId(back.relationships))).toEqual(plain(byId(state.relationships)));
    });

    it('collapses a duplicate relationship, and a reversal brings it back', () => {
      const merge = seed.merges.find((m) => mergeState(m) === 'Reversible');
      if (!merge) throw new Error('no reversible merge');
      const plan = planUnmerge(merge, graph, adminId);
      expect(plan.recreated).toEqual(merge.before.relationships);
      const restored = applyUnmergePlan(graph, merge, plan);
      expect(restored.individuals.find((p) => p.id === merge.mergedId)).toEqual(merge.before.merged);
      expect(restored.relationships.filter((r) => r.individualId === merge.mergedId)).toHaveLength(1);
      expect(restored.individuals).toHaveLength(graph.individuals.length + 1);
    });

    it('seeds one merge in each state, against the demo clock', () => {
      expect(seed.merges.map((m) => mergeState(m)).sort()).toEqual(['Reversed', 'Reversible', 'Window closed']);
    });

    it('allows reversal for exactly 30 days', () => {
      const merge = seed.merges.find((m) => mergeState(m) === 'Reversible') as MergeRecord;
      const deadline = Date.parse(reversalDeadline(merge));
      expect(deadline - Date.parse(merge.mergedAt)).toBe(REVERSAL_WINDOW_DAYS * DAY);
      expect(unmergeBlockers(merge, seed.merges, base.individuals, deadline)).toEqual([]);
      expect(unmergeBlockers(merge, seed.merges, base.individuals, deadline + 1)[0]).toMatch(/window has closed/);
      expect(mergeState(merge, deadline + 1)).toBe('Window closed');
      const closed = seed.merges.find((m) => mergeState(m) === 'Window closed') as MergeRecord;
      expect(unmergeBlockers(closed, seed.merges, base.individuals)[0]).toMatch(/window has closed/);
    });

    it('will not reverse twice', () => {
      const reversed = seed.merges.find((m) => m.status === 'Reversed') as MergeRecord;
      expect(unmergeBlockers(reversed, seed.merges, base.individuals)).toEqual(['Already reversed.']);
    });

    it('takes merges off a profile newest first, as each snapshot is only true of its moment', () => {
      const merge = seed.merges.find((m) => mergeState(m) === 'Reversible') as MergeRecord;
      const later: MergeRecord = { ...merge, id: 'MRG-050', mergedId: 'IND-OTHER' };
      expect(unmergeBlockers(merge, [...seed.merges, later], base.individuals)[0]).toMatch(/Reverse MRG-050 first/);
      expect(unmergeBlockers(merge, [...seed.merges, { ...later, status: 'Reversed' }], base.individuals)).toEqual([]);
    });

    it('will not bring back a profile an erasure removed', () => {
      const merge = seed.merges.find((m) => mergeState(m) === 'Reversible') as MergeRecord;
      const erased = base.individuals.map((p) => (p.id === merge.survivorId ? { ...p, anonymised: true } : p));
      expect(unmergeBlockers(merge, seed.merges, erased)[0]).toMatch(/erased/);
      expect(unmergeBlockers(merge, seed.merges, base.individuals.filter((p) => p.id !== merge.survivorId))[0]).toMatch(/no longer/);
    });

    it('holds personal data only inside the snapshot, which the audit trail shows as an object', () => {
      const plan = planActivation(preview.merges.slice(0, 1), graph, seed.merges, adminId)[0];
      const { before, ...topLevel } = plan.record;
      const person = before.survivor;
      expect(JSON.stringify(topLevel)).not.toContain(person.email);
      expect(JSON.stringify(topLevel)).not.toContain(person.phone);
      expect(mergeKeyValue(plan.record)).toBe(plan.record.ruleKey === 'email' ? person.email : person.phone);
    });

    it('FR-X1.04: an erasure wipes both halves of an active merge, and only once', () => {
      const merge = seed.merges.find((m) => mergeState(m) === 'Reversible') as MergeRecord;
      const erased = base.individuals.map((p) => (p.id === merge.survivorId ? { ...p, ...ERASURE_PATCH } : p));
      const patches = erasedMergePatches(seed.merges, erased);
      expect(patches.map((p) => p.id)).toEqual([merge.id]);
      const wiped: MergeRecord = { ...merge, ...patches[0].patch };
      expect(JSON.stringify(wiped)).not.toContain(merge.before.survivor.email);
      expect(JSON.stringify(wiped)).not.toContain(merge.before.merged.email);
      expect(mergeKeyValue(wiped)).toBe('');
      expect(erasedMergePatches([wiped], erased)).toEqual([]);
    });

    it('FR-X1.04: an erasure wipes only the erased half of a reversed merge', () => {
      const merge = seed.merges.find((m) => m.status === 'Reversed') as MergeRecord;
      const erased = base.individuals.map((p) => (p.id === merge.mergedId ? { ...p, ...ERASURE_PATCH } : p));
      const [patch] = erasedMergePatches(seed.merges, erased);
      expect(patch.patch.before.merged.email).toBe('');
      expect(patch.patch.before.survivor).toEqual(merge.before.survivor);
    });

    it('does not propose a reversed pair again', () => {
      const plans = planActivation(preview.merges, graph, seed.merges, adminId);
      const reversed = plans.map((p): MergeRecord => ({ ...p.record, status: 'Reversed' }));
      const again = matchPreview(seed.rules, base.individuals, base.relationships, [...seed.merges, ...reversed]);
      expect(again.merges).toEqual([]);
      expect(again.held.filter((h) => /reversed/.test(h.reason)).length).toBeGreaterThanOrEqual(2);
    });

    it('never matches an erased profile', () => {
      const erased = base.individuals.map((p) => (p.id === twinByEmail?.mergedId ? { ...p, anonymised: true } : p));
      expect(matchPreview(seed.rules, erased, base.relationships).merges.some((m) => m.ruleKey === 'email')).toBe(false);
    });

    it('keeps a withdrawal on a merged profile in force on the survivor', () => {
      const plan = planActivation(preview.merges.slice(0, 1), graph, seed.merges, adminId)[0];
      const { survivorId, mergedId } = plan.record;
      const survivor = base.individuals.find((p) => p.id === survivorId) as Individual;
      const brandId = relsOf(survivorId)[0].brandId;
      const row = (individualId: string, status: ConsentRecord['status'], id: string): ConsentRecord => ({
        id, individualId, brandId, channel: 'email', market: survivor.regionId, status,
        purpose: 'x', date: '2026-01-01', source: 'Web form', noticeId: 'NTC-X', noticeVersion: 1,
      });
      const records = [row(survivorId, 'Granted', 'C1'), row(mergedId, 'Withdrawn', 'C2')];
      const query = { individualId: survivorId, brandId, channel: 'email' as const, market: survivor.regionId };
      expect(consentDecision(query, records, []).allowed).toBe(true);
      const view = graphConsent(records, [plan.record]);
      expect(consentDecision(query, view, []).allowed).toBe(false);
      /* The rows themselves are untouched, because X1 owns them. */
      expect(records[1].individualId).toBe(mergedId);
      /* Undone, the survivor reads only its own row again. */
      const undone = graphConsent(records, [{ ...plan.record, status: 'Reversed' }]);
      expect(consentDecision(query, undone, []).allowed).toBe(true);
    });

    it('resolves a chain of merges to the last survivor', () => {
      const first = { ...seed.merges[1], id: 'MRG-060', survivorId: 'B', mergedId: 'A' };
      const second = { ...seed.merges[1], id: 'MRG-061', survivorId: 'C', mergedId: 'B' };
      expect(survivorOfMerged('A', [first, second])).toBe('C');
      expect(survivorOfMerged('Z', [first, second])).toBeUndefined();
    });
  });

  describe('FR-2.2.03 unified profile', () => {
    const rows = profileRows(base.individuals, base.relationships, accounts.accounts);
    const contact = rows.find((r) => r.accounts.length > 0) as (typeof rows)[number];

    it('masks with the shared functions', () => {
      const person = base.individuals[0];
      expect(displayEmail(person.email, false)).toBe(maskEmail(person.email));
      expect(displayEmail(person.email, true)).toBe(person.email);
      expect(displayPhone(person.phone, false)).toBe(maskPhone(person.phone));
      expect(displayKey('email', person.email, false)).not.toContain(person.email);
      expect(displayKey('phone', person.phone, false)).not.toContain(person.phone);
      expect(displayKey('deviceId', person.deviceId, false)).toBe(person.deviceId);
    });

    it('FR-X4.04: a search for a masked value finds nothing without the PII role', () => {
      for (const row of rows.slice(0, 20)) {
        const { email, phone } = row.person;
        expect(searchProfiles(email, rows, false)).toEqual([]);
        expect(searchProfiles(phone, rows, false)).toEqual([]);
        expect(searchProfiles(maskEmail(email), rows, false)).toEqual([]);
        expect(searchProfiles(maskPhone(phone), rows, false)).toEqual([]);
        expect(profileSearchText(row, false)).not.toContain(email);
        expect(profileSearchText(row, false)).not.toContain(phone);
      }
    });

    it('finds by email, customer ID or account for a role that may see them', () => {
      const person = contact.person;
      expect(searchProfiles(person.email, rows, true).map((r) => r.id)).toContain(person.id);
      expect(searchProfiles(person.customerId, rows, false).map((r) => r.id)).toEqual([person.id]);
      const found = searchProfiles(contact.accounts[0].name, rows, false).map((r) => r.id);
      expect(found).toContain(person.id);
      expect(searchProfiles('  ', rows, false)).toHaveLength(rows.length);
    });

    it('SC-02: a contact who also buys is one person with two relationships', () => {
      const both = rows.filter(
        (r) => r.relationships.some((x) => x.kind === 'account-contact') && r.relationships.some((x) => x.kind === 'customer'),
      );
      expect(both.length).toBeGreaterThanOrEqual(1);
      for (const row of both) {
        expect(row.relationships.length).toBeGreaterThanOrEqual(2);
        expect(base.individuals.filter((p) => p.email === row.person.email)).toHaveLength(1);
      }
    });

    it('reads consent per channel from the shared rule', () => {
      const person = base.individuals[0];
      const brandIds = [...new Set(relsOf(person.id).map((r) => r.brandId))];
      const grid = consentGrid(person, brandIds, ctx.consent, ctx.notices, ctx.relationships);
      expect(grid).toHaveLength(brandIds.length * 3);
      for (const cell of grid) {
        const decision = consentDecision(
          { individualId: person.id, brandId: cell.brandId, channel: cell.channel, market: person.regionId },
          ctx.consent, ctx.notices, ctx.relationships,
        );
        expect(cell.allowed).toBe(decision.allowed);
        expect(cell.reason).toBe(decision.reason);
      }
    });

    it('SC-12: a grant for one brand does not show as allowed for another', () => {
      const person = base.individuals.find((p) => relsOf(p.id).every((r) => r.kind === 'customer')) as Individual;
      const own = relsOf(person.id)[0].brandId;
      const other = db.brands.find((b) => b.id !== own)?.id as string;
      const row: ConsentRecord = {
        id: 'C1', individualId: person.id, brandId: own, channel: 'email', market: person.regionId, status: 'Granted',
        purpose: 'x', date: '2026-01-01', source: 'Web form', noticeId: 'NTC-ONLY', noticeVersion: 1,
      };
      const notice = { id: 'NTC-ONLY', name: 'x', version: 1, brandIds: [own], purpose: 'x', effectiveFrom: '2026-01-01' };
      const cells = consentGrid(person, [own, other], [row], [notice], []).filter((c) => c.channel === 'email');
      expect(cells.map((c) => c.allowed)).toEqual([true, false]);
    });

    it('seeds a 90-day timeline, newest first, the same every time', () => {
      const timeline = eventTimeline(relsOf(base.individuals[0].id), pack);
      expect(timeline.length).toBeGreaterThanOrEqual(3);
      expect(eventTimeline(relsOf(base.individuals[0].id), pack)).toEqual(timeline);
      for (const event of timeline) {
        expect(Date.parse(event.at)).toBeLessThanOrEqual(DEMO_NOW_MS);
        expect(Date.parse(event.at)).toBeGreaterThanOrEqual(DEMO_NOW_MS - 90 * DAY);
      }
      const times = timeline.map((e) => Date.parse(e.at));
      expect(times).toEqual([...times].sort((a, b) => b - a));
    });

    it('drops an event once it is older than 90 days', () => {
      const rels = relsOf(base.individuals[0].id);
      const all = eventTimeline(rels, pack);
      const later = eventTimeline(rels, pack, DEMO_NOW_MS + 45 * DAY);
      expect(later.length).toBeLessThan(all.length + 1);
      for (const event of later) expect(Date.parse(event.at)).toBeGreaterThanOrEqual(DEMO_NOW_MS - 45 * DAY);
    });

    it('moves a person\'s events with a relationship through a merge', () => {
      const preview = matchPreview(seed.rules, base.individuals, base.relationships, seed.merges);
      const plan = planActivation(preview.merges.slice(0, 1), graph, seed.merges, adminId)[0];
      const merged = applyMergePlan(graph, plan);
      const survivorRows = merged.relationships.filter((r) => r.individualId === plan.record.survivorId);
      const before = eventTimeline(relsOf(plan.record.survivorId), pack).length;
      expect(eventTimeline(survivorRows, pack).length).toBeGreaterThanOrEqual(before);
    });

    it('holds persona per brand: changing one leaves the other', () => {
      const person = rows.find((r) => r.relationships.length > 1) as (typeof rows)[number];
      const [first, second] = person.relationships;
      const persona = db.customerPersonas[0].id;
      const before = personaOf(second, pack);
      const changed = person.relationships.map((r) => (r.id === first.id ? { ...r, personaId: persona } : r));
      expect(personaOf(changed[0], pack)).toEqual({ personaId: persona, source: 'Assigned' });
      expect(personaOf(changed[1], pack)).toEqual(before);
    });

    it('gives every relationship a real persona, and says when it is only suggested', () => {
      for (const row of base.relationships) {
        const assignment = personaOf(row, pack);
        expect(db.customerPersonas.some((p) => p.id === assignment.personaId)).toBe(true);
        expect(assignment.source).toBe(row.personaId ? 'Assigned' : 'Suggested');
      }
    });

    it('derives segment memberships through the persona', () => {
      const withSegments = base.individuals.filter((p) => segmentMemberships(relsOf(p.id), db, pack).length > 0);
      expect(withSegments.length).toBeGreaterThan(0);
      for (const segment of segmentMemberships(relsOf(withSegments[0].id), db, pack)) {
        expect(db.segments).toContainEqual(segment);
      }
    });

    it('SC-01: a B2B relationship shows no household and a B2C one no committee', () => {
      const model = (id: string) => businessModelOf(id, edb);
      for (const brand of db.brands) {
        const row: BrandRelationship = { id: 'R', individualId: 'P', brandId: brand.id, kind: 'account-contact', since: '2026-01-01' };
        const sections = profileSections([row], edb);
        expect(sections.household).toBe(showsHouseholds(model(brand.id)));
        expect(sections.committee).toBe(showsAccounts(model(brand.id)));
      }
      const consumer = base.relationships.find((r) => r.kind !== 'account-contact') as BrandRelationship;
      expect(profileSections([consumer], edb).committee).toBe(false);
    });

    it('joins a contact to the account and buying role behind it', () => {
      const committee = committeeRows(contact.relationships, accounts.accounts, accounts.contacts);
      expect(committee.length).toBeGreaterThan(0);
      expect(committee[0].account.id).toBe(contact.relationships.find((r) => r.accountId)?.accountId);
    });
  });

  describe('FR-2.2.04 audience builder', () => {
    const brandId = seed.audiences[0].brandId;
    const stageOf = (value: string) => audienceMembers(
      { join: 'AND', groups: [{ id: 'G1', join: 'AND', conditions: [stage('C1', value)] }] }, brandId, ctx,
    );

    it('combines conditions with AND and OR inside a group', () => {
      const [customers, advocates] = [stageOf('Customer'), stageOf('Advocate')];
      const or: AudienceRule = { join: 'AND', groups: [{ id: 'G1', join: 'OR', conditions: [stage('C1', 'Customer'), stage('C2', 'Advocate')] }] };
      const and: AudienceRule = { join: 'AND', groups: [{ id: 'G1', join: 'AND', conditions: [stage('C1', 'Customer'), stage('C2', 'Advocate')] }] };
      expect(audienceMembers(or, brandId, ctx)).toHaveLength(customers.length + advocates.length);
      expect(audienceMembers(and, brandId, ctx)).toEqual([]);
    });

    it('combines groups with AND and OR', () => {
      const [customers, advocates] = [stageOf('Customer'), stageOf('Advocate')];
      const groups = [
        { id: 'G1', join: 'AND' as const, conditions: [stage('C1', 'Customer')] },
        { id: 'G2', join: 'AND' as const, conditions: [stage('C2', 'Advocate')] },
      ];
      expect(audienceMembers({ join: 'OR', groups }, brandId, ctx)).toHaveLength(customers.length + advocates.length);
      expect(audienceMembers({ join: 'AND', groups }, brandId, ctx)).toEqual([]);
    });

    it('applies the field operators', () => {
      const count = (rule: AudienceRule) => audienceMembers(rule, brandId, ctx).length;
      const one = (field: 'events90' | 'household' | 'lifecycleStage', operator: 'at least' | 'at most' | 'is set' | 'is not set' | 'is not', value: string): AudienceRule => ({
        join: 'AND', groups: [{ id: 'G1', join: 'AND', conditions: [{ id: 'C1', field, operator, value }] }],
      });
      const brandPeople = new Set(ctx.relationships.filter((r) => r.brandId === brandId).map((r) => r.individualId)).size;
      expect(count(one('events90', 'at least', '0'))).toBe(brandPeople);
      expect(count(one('events90', 'at most', '-1'))).toBe(0);
      expect(count(one('lifecycleStage', 'is not', 'Customer')) + stageOf('Customer').length).toBe(brandPeople);
      expect(count(one('household', 'is set', '')) + count(one('household', 'is not set', ''))).toBe(brandPeople);
    });

    it('reads consent fields per brand, from the shared rule', () => {
      const allowed = audienceMembers(
        { join: 'AND', groups: [{ id: 'G1', join: 'AND', conditions: [{ id: 'C1', field: 'consentEmail', operator: 'is', value: 'Allowed' }] }] },
        brandId, ctx,
      );
      for (const person of allowed) {
        expect(consentDecision({ individualId: person.id, brandId, channel: 'email', market: person.regionId }, ctx.consent, ctx.notices, ctx.relationships).allowed).toBe(true);
      }
    });

    it('matches no one on an empty rule, and ignores a half-written condition', () => {
      expect(audienceMembers({ join: 'AND', groups: [] }, brandId, ctx)).toEqual([]);
      expect(audienceMembers(emptyAudienceDraft(brandId).rule, brandId, ctx)).toEqual([]);
      expect(conditionComplete(stage('C1', ''))).toBe(false);
      expect(conditionComplete({ id: 'C1', field: 'events90', operator: 'at least', value: 'many' })).toBe(false);
      expect(conditionComplete({ id: 'C1', field: 'household', operator: 'is set', value: '' })).toBe(true);
    });

    it('only counts people related to the brand, and never an erased one', () => {
      const audience = seed.audiences[0];
      const members = audienceMembers(audience.rule, audience.brandId, ctx);
      for (const person of members) expect(relsOf(person.id).some((r) => r.brandId === audience.brandId)).toBe(true);
      const erased = { ...ctx, individuals: ctx.individuals.map((p) => (p.id === members[0].id ? { ...p, anonymised: true } : p)) };
      expect(audienceMembers(audience.rule, audience.brandId, erased)).toHaveLength(members.length - 1);
    });

    it('offers no field that would answer a question about a masked value', () => {
      const keys = AUDIENCE_FIELDS.map((f) => f.key as string);
      expect(keys).not.toContain('email');
      expect(keys).not.toContain('phone');
    });

    it('SC-01: offers household fields to B2C and mixed, account fields to B2B and mixed', () => {
      for (const brand of db.brands) {
        const keys = fieldsForBrand(brand.id, edb).map((f) => f.key);
        const model = businessModelOf(brand.id, edb);
        expect(keys.includes('household')).toBe(showsHouseholds(model));
        expect(keys.includes('accountName')).toBe(showsAccounts(model));
        expect(keys.includes('buyingRole')).toBe(showsAccounts(model));
      }
    });

    it('keeps a brand\'s products to that brand in the field values', () => {
      const source = { db, edb, individuals: base.individuals, contacts: accounts.contacts };
      const products = fieldOptions('productId', brandId, source);
      for (const option of products) {
        expect(edb.products.find((p) => p.id === option.value)?.brandId).toBe(brandId);
      }
      expect(fieldOptions('regionId', brandId, source)).toHaveLength(db.regions.length);
    });

    it('the acceptance check: below the minimum is blocked with the threshold shown', () => {
      expect(activationCheck(9, 10).allowed).toBe(false);
      expect(activationCheck(9, 10).message).toContain('10');
      expect(activationCheck(10, 10).allowed).toBe(true);
    });

    it('seeds two audiences over the minimum and one under it, above nothing', () => {
      const counts = seed.audiences.map((a) => audienceMembers(a.rule, a.brandId, ctx).length);
      const blocked = seed.audiences.filter((a, i) => !activationCheck(counts[i], DEFAULT_MIN_AUDIENCE_SIZE).allowed);
      expect(blocked).toHaveLength(1);
      expect(blocked[0].status).toBe('Draft');
      expect(Math.min(...counts)).toBeGreaterThan(0);
      for (const audience of seed.audiences.filter((a) => a.status === 'Active')) {
        expect(activationCheck(audienceMembers(audience.rule, audience.brandId, ctx).length, DEFAULT_MIN_AUDIENCE_SIZE).allowed).toBe(true);
      }
    });

    it('requires a name, owner, schedule, destination and a finished rule', () => {
      const errors = validateAudienceDraft({ ...emptyAudienceDraft(), refreshSchedule: '' }, seed.audiences, edb);
      expect(Object.keys(errors).sort()).toEqual(['brandId', 'destinationIds', 'name', 'ownerStakeholderId', 'refreshSchedule', 'rule']);

      const good = {
        ...emptyAudienceDraft(brandId, adminId),
        name: 'Fresh audience',
        destinationIds: [seed.audiences[0].destinationIds[0]],
        rule: seed.audiences[0].rule,
      };
      expect(validateAudienceDraft(good, seed.audiences, edb)).toEqual({});
      expect(validateAudienceDraft({ ...good, name: seed.audiences[0].name.toUpperCase() }, seed.audiences, edb).name).toMatch(/already/);
      expect(validateAudienceDraft({ ...good, id: seed.audiences[0].id, name: seed.audiences[0].name }, seed.audiences, edb)).toEqual({});
    });

    it('rejects a field the chosen brand does not have', () => {
      const brand = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2B') as { id: string };
      const rule: AudienceRule = { join: 'AND', groups: [{ id: 'G1', join: 'AND', conditions: [{ id: 'C1', field: 'household', operator: 'is set', value: '' }] }] };
      const draft = { ...emptyAudienceDraft(brand.id, adminId), name: 'x', destinationIds: ['CON-006'], rule };
      expect(validateAudienceDraft(draft, [], edb).rule).toMatch(/does not apply/);
    });

    it('saves as a draft and keeps the status of one being edited', () => {
      const draft = { ...emptyAudienceDraft(brandId, adminId), name: '  Fresh  ' };
      const made = audienceFromDraft(draft, nextAudienceId(seed.audiences));
      expect(made).toMatchObject({ id: `CAU-${String(seed.audiences.length + 1).padStart(3, '0')}`, name: 'Fresh', status: 'Draft' });
      const active = seed.audiences[0];
      expect(audienceFromDraft(draft, active.id, active).status).toBe('Active');
    });

    it('reads a rule back in words', () => {
      expect(describeRule(seed.audiences[1].rule)).toMatch(/^\(.+\) AND \(.+ OR .+\)$/);
    });

    it('takes only a whole minimum of at least one', () => {
      expect(validateMinimum('25')).toBeNull();
      for (const bad of ['0', '-1', '2.5', 'ten']) expect(validateMinimum(bad)).not.toBeNull();
    });
  });

  describe('FR-2.2.05 activation sync', () => {
    const destinations = cdpDestinations(base.connectors);
    const audience = seed.audiences[0];
    const email = destinations.find((d) => destinationChannel(d) === 'email' && d.category === 'Marketing automation') as Connector;
    const ads = destinations.find((d) => d.category === 'Ad platform') as Connector;
    const run = (over: Partial<Parameters<typeof runSync>[0]> = {}) =>
      runSync({ id: 'SYN-100', audience, destination: email, ctx, ...over });

    it('the acceptance check: a profile with no email consent is not in the sent count', () => {
      const before = run();
      /* Not a contact: in an opt-out market the market rule would still allow one. */
      const person = base.individuals.find(
        (p) => before.sentIds.includes(p.id) && !relsOf(p.id).some((r) => r.kind === 'account-contact'),
      ) as Individual;
      expect(before.sentIds).toContain(person.id);

      /* The same person, with their email rows gone. */
      const stripped = ctx.consent.filter((r) => !(r.individualId === person.id && r.channel === 'email'));
      const after = run({ ctx: { ...ctx, consent: stripped } });
      expect(after.sentIds).not.toContain(person.id);
      expect(after.rejections.find((r) => r.individualId === person.id)?.code).toBe('CONSENT_MISSING');
      expect(after.removedForConsent).toBe(before.removedForConsent + 1);
    });

    it('never sends a row consent would stop, on any seeded or live run', () => {
      const runs = [...seed.syncRuns, ...destinations.map((destination) => run({ destination }))];
      for (const row of runs) {
        const source = seed.audiences.find((a) => a.id === row.audienceId) as CdpAudience;
        for (const id of row.sentIds) {
          const person = base.individuals.find((p) => p.id === id) as Individual;
          const decision = consentDecision(
            { individualId: id, brandId: source.brandId, channel: row.channel, market: person.regionId },
            ctx.consent, ctx.notices, ctx.relationships,
          );
          expect(decision.allowed).toBe(true);
        }
      }
    });

    it('gates each destination on its own channel', () => {
      expect(destinationChannel(email)).toBe('email');
      expect(destinationChannel(ads)).toBe('ads');
      const warehouse = destinations.find((d) => d.category === 'Warehouse') as Connector;
      expect(destinationChannel(warehouse)).toBe('email');
    });

    it('accounts for every row: sent plus rejected is what was checked', () => {
      for (const row of seed.syncRuns.filter((r) => r.status === 'Completed')) {
        expect(row.rowsSent + row.rowsRejected).toBe(row.rowsChecked);
        expect(row.rowsSent).toBe(row.sentIds.length);
        expect(row.rowsRejected).toBe(row.rejections.length);
      }
    });

    it('gives every rejection a reason code with words behind it', () => {
      const rejections = seed.syncRuns.flatMap((r) => r.rejections);
      expect(rejections.length).toBeGreaterThan(0);
      for (const rejection of rejections) {
        expect(REJECTION_TEXT[rejection.code]).toBeTruthy();
        expect(rejection.reason).not.toBe('');
      }
      const total = rejectionCounts(seed.syncRuns[0]).reduce((sum, c) => sum + c.count, 0);
      expect(total).toBe(seed.syncRuns[0].rowsRejected);
    });

    it('sorts the shared rule\'s reasons into codes', () => {
      const person = audienceMembers(audience.rule, audience.brandId, ctx).find(
        (p) => !relsOf(p.id).some((r) => r.kind === 'account-contact'),
      ) as Individual;
      const records = (status: ConsentRecord['status'], source: string): ConsentRecord[] => [{
        id: 'C1', individualId: person.id, brandId: audience.brandId, channel: 'email', market: person.regionId, status,
        purpose: 'x', date: '2026-01-01', source, noticeId: 'NTC-001', noticeVersion: 1,
      }];
      const codeFor = (consent: ConsentRecord[]) =>
        run({ ctx: { ...ctx, consent } }).rejections.find((r) => r.individualId === person.id)?.code;
      expect(codeFor(records('Withdrawn', 'Web form'))).toBe('CONSENT_WITHDRAWN');
      expect(codeFor(records('Granted', ''))).toBe('CONSENT_NO_SOURCE');
      expect(codeFor([])).toBe('CONSENT_MISSING');
    });

    it('FR-X1.03: writes the count removed to the enforcement log', () => {
      const row = run();
      expect(enforcementEntry(row, audience, email)).toEqual({
        id: enforcementEntryId(row.id),
        gate: 'Audience sync',
        at: row.at,
        brandId: audience.brandId,
        channel: 'email',
        subject: `${audience.name} to ${email.name}`,
        checked: row.rowsChecked,
        removed: row.removedForConsent,
      });
    });

    it('logs every run once, the seeded history included', () => {
      const due = enforcementEntriesDue(seed.syncRuns, [], seed.audiences, base.connectors);
      expect(due).toHaveLength(seed.syncRuns.length);
      expect(enforcementEntriesDue(seed.syncRuns, due, seed.audiences, base.connectors)).toEqual([]);
    });

    it('seeds one failed sync to retry, with nothing sent', () => {
      const failed = seed.syncRuns.filter((r) => r.status === 'Failed');
      expect(failed).toHaveLength(1);
      expect(failed[0]).toMatchObject({ rowsSent: 0, sentIds: [], failureCode: 'RATE_LIMITED' });
    });

    it('retries a failed sync, and only a failed one', () => {
      const failed = seed.syncRuns.find((r) => r.status === 'Failed') as SyncRun;
      const retry = retryRequest(failed);
      expect(retry).toEqual({ attempt: 2, retryOf: failed.id });
      expect(retryRequest(seed.syncRuns.find((r) => r.status === 'Completed') as SyncRun)).toBeNull();
      expect(retryRequest(null)).toBeNull();

      const destination = base.connectors.find((c) => c.id === failed.destinationId) as Connector;
      const next = runSync({ id: 'SYN-101', audience, destination, ctx, ...retry });
      expect(next).toMatchObject({ status: 'Completed', attempt: 2, retryOf: failed.id });
      expect(next.rowsSent).toBeGreaterThan(0);
    });

    it('re-checks consent on a retry, so a withdrawal since the failure holds', () => {
      const failed = seed.syncRuns.find((r) => r.status === 'Failed') as SyncRun;
      const destination = base.connectors.find((c) => c.id === failed.destinationId) as Connector;
      const first = runSync({ id: 'SYN-101', audience, destination, ctx });
      const person = base.individuals.find((p) => p.id === first.sentIds[0]) as Individual;
      const withdrawal: ConsentRecord = {
        id: 'C-NEW', individualId: person.id, brandId: audience.brandId, channel: first.channel, market: person.regionId,
        status: 'Withdrawn', purpose: 'x', date: '2026-08-13', source: 'Preference centre', noticeId: 'NTC-001', noticeVersion: 1,
      };
      const retried = runSync({ id: 'SYN-102', audience, destination, ctx: { ...ctx, consent: [...ctx.consent, withdrawal] }, ...retryRequest(failed) });
      expect(retried.sentIds).not.toContain(person.id);
      expect(retried.rejections.find((r) => r.individualId === person.id)?.code).toBe('CONSENT_WITHDRAWN');
    });

    it('fails, and sends nothing, while the destination is down or off', () => {
      const down = run({ destination: { ...email, status: 'Failed', lastError: 'Gateway down.' } });
      expect(down).toMatchObject({ status: 'Failed', rowsSent: 0, failureCode: 'DESTINATION_UNAVAILABLE', failureReason: 'Gateway down.' });
      expect(down.sentIds).toEqual([]);
      expect(run({ destination: { ...email, enabled: false } }).failureCode).toBe('DESTINATION_DISABLED');
    });

    it('will not sync a draft, a stranger or an audience under the minimum', () => {
      expect(syncBlockers({ ...audience, status: 'Draft' }, email, 50, 10)[0]).toMatch(/Activate/);
      const other = destinations.find((d) => !audience.destinationIds.includes(d.id)) as Connector;
      expect(syncBlockers(audience, other, 50, 10)[0]).toMatch(/does not go/);
      expect(syncBlockers(audience, email, 3, 10)[0]).toContain('10');
      expect(syncBlockers(audience, email, 10, 10)).toEqual([]);
    });

    it('shows the latest run and the last success per audience and destination', () => {
      const failed = seed.syncRuns.find((r) => r.status === 'Failed') as SyncRun;
      const retried: SyncRun = { ...failed, id: 'SYN-200', status: 'Completed' };
      const failedAgain: SyncRun = { ...failed, id: 'SYN-201' };
      const runs = [failedAgain, retried, ...seed.syncRuns];
      expect(latestRun(runs, failed.audienceId, failed.destinationId)?.id).toBe('SYN-201');
      expect(lastSuccessfulRun(runs, failed.audienceId, failed.destinationId)?.id).toBe('SYN-200');
      expect(lastSuccessfulRun(seed.syncRuns, failed.audienceId, failed.destinationId)).toBeNull();
    });

    it('sums a destination from its latest runs, so a retry replaces the failure', () => {
      const rows = syncRows(seed.audiences, destinations, seed.syncRuns);
      const summaries = destinationSummaries(destinations, rows);
      expect(summaries.map((s) => s.id)).toEqual(destinations.map((d) => d.id));
      const failed = seed.syncRuns.find((r) => r.status === 'Failed') as SyncRun;
      expect(summaries.find((s) => s.id === failed.destinationId)?.state).toBe('Failed');

      const fixed: SyncRun = { ...failed, id: nextSyncId(seed.syncRuns), status: 'Completed', rowsSent: 7 };
      const after = destinationSummaries(destinations, syncRows(seed.audiences, destinations, [...seed.syncRuns, fixed]));
      expect(after.find((s) => s.id === failed.destinationId)?.state).toBe('Completed');
      expect(summaries.find((s) => s.destination.category === 'Warehouse')?.state).toBe('Not run');
    });
  });

  describe('FR-2.2.06 data quality', () => {
    const input = qualityInputFor(pack);
    const readingOf = (key: string, from: QualityInput = input) => qualityReadings(from).find((r) => r.key === key);

    function watch(state: { input: QualityInput; incidents: QualityIncident[]; notifications: Notification[] }) {
      const { opened, closed } = reconcileIncidents(qualityReadings(state.input), state.incidents);
      state.incidents = [
        ...opened,
        ...state.incidents.map((i) => ({ ...i, ...closed.find((c) => c.id === i.id)?.patch })),
      ];
      state.notifications = [...qualityAlertsDue(state.incidents, adminId, state.notifications), ...state.notifications];
    }

    it('measures all four against a threshold', () => {
      expect(qualityReadings(input).map((r) => r.key)).toEqual(['matchRate', 'completeness', 'duplicateRate', 'latency']);
      for (const metric of QUALITY_METRICS) {
        expect(metric.threshold).toBeGreaterThan(0);
        expect(thresholdText(metric)).toMatch(/^at (least|most) /);
      }
    });

    it('computes the duplicate rate from live profiles, and merging clears it', () => {
      expect(readingOf('duplicateRate')?.value).toBeCloseTo((2 / base.individuals.length) * 100, 5);
      expect(readingOf('duplicateRate')?.breached).toBe(true);
      const preview = matchPreview(seed.rules, base.individuals, base.relationships, seed.merges);
      const plans = planActivation(preview.merges, graph, seed.merges, adminId);
      const merged = plans.reduce(applyMergePlan, graph);
      const after = { ...input, ...merged, merges: [...seed.merges, ...plans.map((p) => p.record)] };
      expect(readingOf('duplicateRate', after)).toMatchObject({ value: 0, breached: false });
    });

    it('computes latency from the slowest enabled source', () => {
      expect(readingOf('latency')?.value).toBeCloseTo(31, 5);
      expect(readingOf('latency')?.breached).toBe(true);
      const recovered = input.sources.map((c) => ({ ...c, lastSuccessAt: DEMO_NOW_ISO }));
      expect(readingOf('latency', { ...input, sources: recovered })).toMatchObject({ value: 0, breached: false });
      const off = input.sources.map((c) => ({ ...c, enabled: c.status !== 'Failed' && c.status !== 'Delayed' }));
      expect(readingOf('latency', { ...input, sources: off })?.breached).toBe(false);
    });

    it('computes the match rate from the active rules', () => {
      expect(readingOf('matchRate')?.breached).toBe(false);
      const rules = seed.rules.map((r) => ({ ...r, enabled: r.key !== 'deviceId' }));
      const value = readingOf('matchRate', { ...input, rules })?.value as number;
      expect(value).toBeLessThan(readingOf('matchRate')?.value as number);
      expect(readingOf('matchRate', { ...input, rules })?.breached).toBe(true);
    });

    it('computes completeness from live profiles, a confirmed persona included', () => {
      const before = readingOf('completeness')?.value as number;
      expect(before).toBeLessThan(100);
      const confirmed = base.relationships.map((r) => ({ ...r, personaId: r.personaId ?? personaOf(r, pack).personaId }));
      expect(readingOf('completeness', { ...input, relationships: confirmed })?.value).toBeCloseTo(100, 5);
      const blank = base.individuals.map((p) => ({ ...p, phone: '' }));
      expect(readingOf('completeness', { ...input, individuals: blank })?.value).toBeLessThan(before);
    });

    it('breaches on the right side of each threshold, and not on it', () => {
      expect(isBreached({ direction: 'up', threshold: 90 }, 89.9)).toBe(true);
      expect(isBreached({ direction: 'up', threshold: 90 }, 90)).toBe(false);
      expect(isBreached({ direction: 'down', threshold: 24 }, 24.1)).toBe(true);
      expect(isBreached({ direction: 'down', threshold: 24 }, 24)).toBe(false);
    });

    it('the acceptance check: a crossing creates exactly one alert, not one per refresh', () => {
      const state = { input, incidents: [] as QualityIncident[], notifications: [] as Notification[] };
      for (let refresh = 0; refresh < 5; refresh += 1) watch(state);
      const breached = qualityReadings(input).filter((r) => r.breached);
      expect(breached.length).toBeGreaterThan(0);
      expect(state.notifications).toHaveLength(breached.length);
      expect(state.incidents).toHaveLength(breached.length);
      expect(new Set(state.notifications.map((n) => n.id)).size).toBe(breached.length);
      for (const alert of state.notifications) {
        expect(alert.recipientStakeholderId).toBe(adminId);
        expect(alert.notifKind).toBe('sla-breach');
      }
    });

    it('treats a recovery then a second crossing as a new event, with one new alert', () => {
      const healthy = input.sources.map((c) => ({ ...c, lastSuccessAt: DEMO_NOW_ISO }));
      const state = { input, incidents: [] as QualityIncident[], notifications: [] as Notification[] };
      const latencyAlerts = () => state.notifications.filter((n) => n.subjectId === 'latency');
      watch(state);
      expect(latencyAlerts()).toHaveLength(1);

      state.input = { ...input, sources: healthy };
      watch(state);
      expect(state.incidents.find((i) => i.metric === 'latency')?.status).toBe('Closed');
      expect(latencyAlerts()).toHaveLength(1);

      state.input = input;
      watch(state);
      watch(state);
      expect(latencyAlerts()).toHaveLength(2);
      expect(latencyAlerts().map((n) => n.id).sort()).toEqual([qualityAlertId('DQI-latency-1'), qualityAlertId('DQI-latency-2')]);
    });

    it('sends nothing when no one holds the data owner role', () => {
      const incident: QualityIncident = { id: 'DQI-latency-1', metric: 'latency', status: 'Open', openedAt: DEMO_NOW_ISO, value: 31, threshold: 24 };
      expect(qualityAlertsDue([incident], '', [])).toEqual([]);
    });

    it('ends each trend on the live figure, after the seeded weeks and any refresh', () => {
      const readings = qualityReadings(input);
      const run = qualityRunFrom(readings, []);
      const trend = qualityTrend('latency', 12, [run], pack);
      expect(trend).toHaveLength(9);
      expect(trend[trend.length - 1]).toEqual({ label: 'Now', value: 12 });
      expect(trend[trend.length - 2].value).toBeCloseTo(31, 5);
      expect(qualityTrend('latency', 12, [], pack)).toEqual(qualityTrend('latency', 12, [], pack));
    });

    it('keeps the seeded history inside every threshold, so the crossing is the news', () => {
      for (const metric of QUALITY_METRICS) {
        for (const point of qualityTrend(metric.key, metric.threshold, [], pack)) {
          expect(isBreached(metric, point.value)).toBe(false);
        }
      }
    });

    it('builds a governed tile with its threshold, one decimal and a source label', () => {
      const metric = QUALITY_METRICS[3];
      const reading = readingOf('latency');
      if (!reading) throw new Error('no reading');
      const trend = qualityTrend('latency', reading.value, [], pack);
      const tile = qualityTile(metric, reading, trend, DEMO_NOW_ISO);
      expect(tile).toMatchObject({ valueText: '31.0 h', status: 'Off track', stale: false, targetText: 'at most 24.0 h' });
      expect(tile.sourceLabel).not.toBe('');
      expect(tile.trend?.improving).toBe(false);
      expect(fmtQuality('matchRate', 97.087)).toBe('97.1%');
    });
  });
});

describe('role mapping', () => {
  it('keeps identity with the admin and activation with marketing operations', () => {
    expect(canManageIdentity(IDENTITY_ADMIN_ROLE)).toBe(true);
    expect(canManageIdentity('Campaign Manager')).toBe(false);
    expect(canManageIdentity('CMO')).toBe(false);
    for (const role of MARKETING_OPS_ROLES) expect(canManageAudiences(role)).toBe(true);
    expect(canManageAudiences('CMO')).toBe(false);
    expect(canManageAudiences('Legal/Compliance Reviewer')).toBe(false);
    expect(DATA_OWNER_ROLE).toBe('Platform Admin');
  });
});

/* ------------------------------------------------------------------ */
/* The acceptance checks on the real page                              */
/* ------------------------------------------------------------------ */

/* Real renders and many clicks: the default limit is too tight beside a parallel run. */
describe('the customer data page', { timeout: 40_000 }, () => {
  const base = getCustomerDataSeed();
  const seed = getCustomersSeed();
  const db = getSeedDB();
  const edb = getEnterpriseDB();

  const view: {
    individuals?: Collection<Individual>;
    relationships?: Collection<BrandRelationship>;
    connectors?: Collection<Connector>;
    merges?: Collection<MergeRecord>;
    audiences?: Collection<CdpAudience>;
    runs?: Collection<SyncRun>;
    settings?: Collection<CdpSettings>;
    incidents?: Collection<QualityIncident>;
    log?: Collection<EnforcementLogEntry>;
    notifications?: Collection<Notification>;
    audit?: AuditRecord[];
  } = {};

  const NO_LOG: EnforcementLogEntry[] = [];

  function Probe() {
    view.individuals = useCollection<Individual>(DATA_COLLECTIONS.individuals, base.individuals);
    view.relationships = useCollection<BrandRelationship>(DATA_COLLECTIONS.relationships, base.relationships);
    view.connectors = useCollection<Connector>(DATA_COLLECTIONS.connectors, base.connectors);
    view.merges = useCollection<MergeRecord>(CUSTOMER_COLLECTIONS.merges, seed.merges);
    view.audiences = useCollection<CdpAudience>(CUSTOMER_COLLECTIONS.audiences, seed.audiences);
    view.runs = useCollection<SyncRun>(CUSTOMER_COLLECTIONS.syncRuns, seed.syncRuns);
    view.settings = useCollection<CdpSettings>(CUSTOMER_COLLECTIONS.settings, seed.settings);
    view.incidents = useCollection<QualityIncident>(CUSTOMER_COLLECTIONS.qualityIncidents, seed.qualityIncidents);
    view.log = useCollection<EnforcementLogEntry>(DATA_COLLECTIONS.enforcementLog, NO_LOG);
    view.notifications = useCollection<Notification>('notifications', db.notifications);
    view.audit = useAuditRecords();
    return null;
  }

  function ScopeTo({ brandId, children }: { brandId?: string; children: ReactNode }) {
    const { setScope } = useScope();
    useEffect(() => setScope({ brandId }), [brandId, setScope]);
    return children;
  }

  function mount(role: AppRole, path: string, brandId?: string) {
    localStorage.setItem('marcomm-role', role);
    const page = h(
      Routes,
      null,
      h(Route, { path: '/customers', element: h(CustomersPage) }),
      h(Route, { path: '/customers/:id', element: h(CustomersPage) }),
    );
    return render(
      h(
        MemoryRouter,
        { initialEntries: [path] },
        h(
          RoleProvider,
          null,
          h(
            DataProvider,
            null,
            h(ScopeProvider, null, h(TooltipProvider, null, h(QualityAlertWatcher), h(Probe), h(CustomersControls), h(ScopeTo, { brandId, children: page }))),
          ),
        ),
      ),
    );
  }

  /** Picks from a real Radix select, by keyboard as jsdom has no layout to point at. */
  function choose(trigger: HTMLElement, option: string) {
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  }

  const rowsOf = (id: string) => screen.queryAllByTestId(`${id}-row`);
  const rowFor = (id: string, rowId: string) =>
    rowsOf(id).find((r) => r.getAttribute('data-row-id') === rowId) as HTMLElement;
  const search = (list: string, text: string) =>
    fireEvent.change(screen.getByRole('textbox', { name: `Search ${list}` }), { target: { value: text } });
  const header = () => screen.getByTestId('customers-header');

  beforeAll(() => {
    class Observer {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = Observer as unknown as typeof ResizeObserver;
    Element.prototype.scrollIntoView = () => {};
    Element.prototype.hasPointerCapture = () => false;
    Element.prototype.releasePointerCapture = () => {};
  });
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(exportCsv).mockClear();
  });
  afterEach(cleanup);

  describe('FR-2.2.01', () => {
    const failed = base.connectors.find((c) => c.status === 'Failed' && c.feedsCdp) as Connector;

    it('lists each source with status, last sync and rows, and opens its field mapping', () => {
      mount('CMO', '/customers');
      expect(rowsOf('sources')).toHaveLength(cdpSources(base.connectors).length);
      const row = rowFor('sources', failed.id);
      expect(within(row).getByText('Failed')).toBeInTheDocument();
      expect(within(row).getByText(failed.lastError as string)).toBeInTheDocument();
      expect(within(row).getByRole('link', { name: `Open field mapping for ${failed.name}` })).toHaveAttribute(
        'href',
        `/integrations?connector=${failed.id}`,
      );
      expect(within(row).getByRole('link', { name: 'Retry in integrations' })).toBeInTheDocument();
      expect(within(row).getByText(/Last successful sync/)).toBeInTheDocument();
    });

    it('the acceptance check: a failed source turns the header amber, live', () => {
      mount('CMO', '/customers');
      expect(header()).toHaveAttribute('data-tone', 'amber');
      expect(header().className).toContain('bg-warning/10');
      expect(within(header()).getByTestId('failed-source')).toHaveTextContent(failed.name);

      act(() => view.connectors?.updateIn(failed.id, { status: 'Healthy' }));
      expect(header()).toHaveAttribute('data-tone', 'default');
      expect(header().className).not.toContain('bg-warning');
      expect(screen.queryByTestId('failed-source')).toBeNull();
    });

    it('shows the active scope in the header', () => {
      const brand = db.brands[0];
      mount('CMO', '/customers', brand.id);
      expect(header()).toHaveTextContent(`Scope: ${brand.name}`);
    });
  });

  describe('FR-2.2.02', () => {
    const activate = () => screen.getByRole('button', { name: 'Activate rules' });

    it('blocks activation until a preview of this order has run', () => {
      mount('Platform Admin', '/customers?tab=identity');
      expect(activate()).toBeDisabled();
      expect(screen.getByTestId('rule-blocker')).toHaveTextContent(/Run the match preview/);

      fireEvent.click(screen.getByRole('button', { name: 'Run match preview' }));
      expect(screen.getAllByTestId('preview-merge')).toHaveLength(2);
      expect(activate()).toBeEnabled();

      fireEvent.click(screen.getByRole('button', { name: 'Move Phone up' }));
      expect(activate()).toBeDisabled();
      expect(screen.queryByTestId('match-preview')).toBeNull();
    });

    it('shows the rules read only to a role that cannot set them', () => {
      mount('CMO', '/customers?tab=identity');
      expect(screen.queryByRole('button', { name: 'Run match preview' })).toBeNull();
      expect(screen.getByRole('switch', { name: 'Use the Email rule' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Move Phone up' })).toBeDisabled();
    });

    it('the acceptance check: a reversal restores both profiles and logs it', () => {
      mount('Platform Admin', '/customers?tab=identity');
      const before = {
        individuals: plain(byId(view.individuals?.records ?? [])),
        relationships: plain(byId(view.relationships?.records ?? [])),
      };

      fireEvent.click(screen.getByRole('button', { name: 'Run match preview' }));
      fireEvent.click(activate());
      expect(view.individuals?.records).toHaveLength(before.individuals.length - 2);
      expect(view.merges?.records).toHaveLength(seed.merges.length + 2);

      /* Newest first, the order the log itself enforces for a shared profile. */
      for (const mergeId of ['MRG-005', 'MRG-004']) {
        const row = rowFor('unmerge-log', mergeId);
        fireEvent.click(within(row).getByRole('button', { name: 'Reverse' }));
        const dialog = screen.getByRole('alertdialog');
        expect(dialog).toHaveTextContent(`Reverse ${mergeId}?`);
        fireEvent.click(within(dialog).getByRole('button', { name: 'Reverse merge' }));
      }

      expect(plain(byId(view.individuals?.records ?? []))).toEqual(before.individuals);
      expect(plain(byId(view.relationships?.records ?? []))).toEqual(before.relationships);

      const log = view.merges?.records.filter((m) => m.id === 'MRG-004' || m.id === 'MRG-005') ?? [];
      const adminId = db.stakeholders.find((s) => s.role === 'Platform Admin')?.id;
      for (const merge of log) {
        expect(merge).toMatchObject({ status: 'Reversed', reversedAt: DEMO_NOW_ISO, reversedByStakeholderId: adminId });
      }
      const row = rowFor('unmerge-log', 'MRG-005');
      expect(within(row).getByText('Reversed')).toBeInTheDocument();
      expect(within(row).queryByRole('button', { name: 'Reverse' })).toBeNull();
    });

    it('writes no email or phone to the audit trail when it merges and reverses', () => {
      mount('Platform Admin', '/customers?tab=identity');
      const people = view.individuals?.records ?? [];
      fireEvent.click(screen.getByRole('button', { name: 'Run match preview' }));
      const pairs = matchPreview(seed.rules, people, base.relationships, seed.merges).merges;
      fireEvent.click(activate());
      fireEvent.click(within(rowFor('unmerge-log', 'MRG-005')).getByRole('button', { name: 'Reverse' }));
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Reverse merge' }));

      const trail = JSON.stringify(view.audit);
      expect(view.audit?.some((r) => r.action === 'customers.merges.created')).toBe(true);
      for (const pair of pairs) {
        for (const id of [pair.survivorId, pair.mergedId]) {
          const person = people.find((p) => p.id === id) as Individual;
          expect(trail).not.toContain(person.email);
          expect(trail).not.toContain(person.phone);
        }
      }
    });

    it('FR-X1.04: an erased survivor cannot be reversed, and its snapshot is wiped', () => {
      mount('Platform Admin', '/customers?tab=identity');
      const open = seed.merges.find((m) => mergeState(m) === 'Reversible') as MergeRecord;
      act(() => view.individuals?.updateIn(open.survivorId, ERASURE_PATCH));

      const row = rowFor('unmerge-log', open.id);
      expect(within(row).queryByRole('button', { name: 'Reverse' })).toBeNull();
      expect(within(row).getByText(/has been erased/)).toBeInTheDocument();
      expect(within(row).getAllByText(new RegExp(ANONYMISED_LABEL)).length).toBe(2);
      expect(row.textContent).not.toContain(open.before.survivor.name);
      const stored = JSON.stringify(view.merges?.records.find((m) => m.id === open.id));
      expect(stored).not.toContain(open.before.survivor.email);
      expect(stored).not.toContain(open.before.merged.email);
    });

    it('offers no reversal once the window has closed, and a simulated jump closes the rest', () => {
      mount('Platform Admin', '/customers?tab=identity');
      const closed = seed.merges.find((m) => mergeState(m) === 'Window closed') as MergeRecord;
      const open = seed.merges.find((m) => mergeState(m) === 'Reversible') as MergeRecord;
      expect(within(rowFor('unmerge-log', closed.id)).queryByRole('button', { name: 'Reverse' })).toBeNull();
      expect(within(rowFor('unmerge-log', closed.id)).getByText(/window has closed/)).toBeInTheDocument();
      expect(within(rowFor('unmerge-log', open.id)).getByRole('button', { name: 'Reverse' })).toBeInTheDocument();

      /* ADMIN-002: the 31-days-later view is switched on from Administration > Demo controls. */
      fireEvent.click(within(screen.getByRole('group', { name: 'Customer data' })).getByRole('switch', { name: 'Show the unmerge log 31 days later' }));
      fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Turn on' }));
      expect(within(rowFor('unmerge-log', open.id)).queryByRole('button', { name: 'Reverse' })).toBeNull();
      expect(view.merges?.records.find((m) => m.id === open.id)?.status).toBe('Active');
    });

    it('reverses a seeded merge and brings back a profile that was not in the graph', () => {
      mount('Platform Admin', '/customers?tab=identity');
      const open = seed.merges.find((m) => mergeState(m) === 'Reversible') as MergeRecord;
      fireEvent.click(within(rowFor('unmerge-log', open.id)).getByRole('button', { name: 'Reverse' }));
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Reverse merge' }));
      expect(view.individuals?.records.find((p) => p.id === open.mergedId)).toEqual(open.before.merged);
      expect(view.relationships?.records.filter((r) => r.individualId === open.mergedId)).toHaveLength(1);
    });

    it('asks for confirmation, and a cancel changes nothing', () => {
      mount('Platform Admin', '/customers?tab=identity');
      const open = seed.merges.find((m) => mergeState(m) === 'Reversible') as MergeRecord;
      fireEvent.click(within(rowFor('unmerge-log', open.id)).getByRole('button', { name: 'Reverse' }));
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Keep merged' }));
      expect(view.merges?.records.find((m) => m.id === open.id)?.status).toBe('Active');
    });

    it('sends a link to a merged profile on to the survivor', () => {
      const open = seed.merges.find((m) => mergeState(m) === 'Reversible') as MergeRecord;
      mount('CMO', `/customers/${open.mergedId}`);
      expect(screen.getByText('This profile was merged')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: `Open ${open.before.survivor.name}` })).toHaveAttribute('href', `/customers/${open.survivorId}`);
    });

    it('masks a matched phone in the log for a role without PII', () => {
      mount('CMO', '/customers?tab=identity');
      const held = seed.merges.find((m) => m.ruleKey === 'phone') as MergeRecord;
      expect(canSeePii('CMO')).toBe(false);
      fireEvent.keyDown(screen.getByRole('button', { name: /Columns/ }), { key: 'Enter' });
      fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Value' }));
      expect(document.body.textContent).not.toContain(mergeKeyValue(held));
      expect(document.body.textContent).toContain(maskPhone(mergeKeyValue(held)));
    });
  });

  describe('FR-2.2.03', () => {
    const relsOf = (id: string) => base.relationships.filter((r) => r.individualId === id);
    const dual = base.individuals.find((p) => {
      const kinds = relsOf(p.id).map((r) => r.kind);
      return kinds.includes('account-contact') && kinds.includes('customer');
    }) as Individual;

    it('the acceptance check: without the PII role email and phone are masked in the DOM', () => {
      mount('CMO', `/customers/${dual.id}`);
      const page = screen.getByTestId('profile-detail');
      expect(page.textContent).not.toContain(dual.email);
      expect(page.textContent).not.toContain(dual.phone);
      expect(page.textContent).toContain(maskEmail(dual.email));
      expect(page.textContent).toContain(maskPhone(dual.phone));
      const masked = page.querySelectorAll('[data-masked="true"]');
      expect(masked).toHaveLength(2);
      for (const node of masked) {
        expect(node.querySelector('svg')).not.toBeNull();
        expect(node.getAttribute('title')).toBeNull();
      }
      expect(document.documentElement.innerHTML).not.toContain(dual.email);
    });

    it('shows the real values to a role with PII', () => {
      holdEveryBrand('Campaign Manager');
      mount('Campaign Manager', `/customers/${dual.id}`);
      const page = screen.getByTestId('profile-detail');
      expect(page.textContent).toContain(dual.email);
      expect(page.textContent).toContain(dual.phone);
      expect(page.querySelectorAll('[data-masked="true"]')).toHaveLength(0);
    });

    it('FR-X4.04: a search by a masked value finds nothing for that user', () => {
      mount('CMO', '/customers?tab=profiles');
      expect(screen.getByTestId('search-hint')).toHaveTextContent(/cannot be searched/);
      for (const text of [dual.email, dual.phone, maskEmail(dual.email), maskPhone(dual.phone)]) {
        search('profiles', text);
        expect(rowsOf('profiles')).toHaveLength(0);
      }
      search('profiles', dual.customerId);
      expect(rowsOf('profiles')).toHaveLength(1);
    });

    it('finds by email, customer ID or account with the PII role', () => {
      holdEveryBrand('Campaign Manager');
      mount('Campaign Manager', '/customers?tab=profiles');
      search('profiles', dual.email);
      expect(rowsOf('profiles').map((r) => r.getAttribute('data-row-id'))).toEqual([dual.id]);
      search('profiles', dual.customerId);
      expect(rowsOf('profiles')).toHaveLength(1);
      const account = getAccountsSeed().accounts.find((a) => a.id === relsOf(dual.id).find((r) => r.accountId)?.accountId);
      search('profiles', account?.name ?? '');
      expect(rowsOf('profiles').map((r) => r.getAttribute('data-row-id'))).toContain(dual.id);
    });

    it('masks the CSV export without the PII role, and keeps it unmasked with it', () => {
      mount('CMO', '/customers?tab=profiles');
      search('profiles', dual.customerId);
      fireEvent.click(screen.getByRole('button', { name: /Export CSV/ }));
      const rows = vi.mocked(exportCsv).mock.calls[0][1];
      expect(rows[0].Email).toBe(maskEmail(dual.email));
      expect(JSON.stringify(rows)).not.toContain(dual.email);
      cleanup();

      vi.mocked(exportCsv).mockClear();
      holdEveryBrand('Campaign Manager');
      mount('Campaign Manager', '/customers?tab=profiles');
      search('profiles', dual.customerId);
      fireEvent.click(screen.getByRole('button', { name: /Export CSV/ }));
      expect(vi.mocked(exportCsv).mock.calls[0][1][0].Email).toBe(dual.email);
    });

    it('SC-02: shows one person with both brand relationships', () => {
      mount('CMO', `/customers/${dual.id}`);
      expect(screen.getByTestId('profile-summary')).toHaveTextContent('One person, 2 brand relationships');
      expect(screen.getAllByTestId('relationship-row')).toHaveLength(2);
      expect(screen.getByText('Account contact')).toBeInTheDocument();
      expect(screen.getByText('Customer')).toBeInTheDocument();
    });

    it('shows attributes, consent per channel, segments, events and persona per brand', () => {
      mount('CMO', `/customers/${dual.id}`);
      const brands = new Set(relsOf(dual.id).map((r) => r.brandId));
      expect(screen.getAllByTestId('consent-row')).toHaveLength(brands.size);
      expect(screen.getByText(dual.customerId)).toBeInTheDocument();
      expect(screen.getByTestId('segments').children.length).toBeGreaterThan(0);
      expect(screen.getAllByTestId('event-row')).toHaveLength(eventTimeline(relsOf(dual.id)).length);
      for (const row of relsOf(dual.id)) {
        const persona = db.customerPersonas.find((p) => p.id === personaOf(row).personaId);
        expect(screen.getAllByText(persona?.name as string).length).toBeGreaterThan(0);
      }
    });

    it('SC-01: under a B2B brand the same person shows no household', () => {
      const contactRow = relsOf(dual.id).find((r) => r.kind === 'account-contact') as BrandRelationship;
      expect(businessModelOf(contactRow.brandId, edb)).toBe('B2B');
      mount('CMO', `/customers/${dual.id}`, contactRow.brandId);
      expect(screen.queryByTestId('household-panel')).toBeNull();
      expect(screen.getByTestId('committee-panel')).toBeInTheDocument();
      expect(screen.getByTestId('profile-summary')).toHaveTextContent('1 more outside the active scope');
      expect(screen.getAllByTestId('relationship-row')).toHaveLength(1);
    });

    it('SC-01: a B2C brand shows the household and no buying committee', () => {
      const consumerRow = base.relationships.find((r) => {
        const person = base.individuals.find((p) => p.id === r.individualId);
        return businessModelOf(r.brandId, edb) === 'B2C' && Boolean(person?.householdId);
      }) as BrandRelationship;
      mount('CMO', `/customers/${consumerRow.individualId}`, consumerRow.brandId);
      expect(screen.getByTestId('household-panel')).toBeInTheDocument();
      expect(screen.queryByTestId('committee-panel')).toBeNull();
    });

    it('SC-01: the list drops the household column under a B2B brand', () => {
      const brand = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2B') as { id: string };
      mount('CMO', '/customers?tab=profiles', brand.id);
      expect(screen.queryByRole('columnheader', { name: 'Household' })).toBeNull();
      expect(screen.getByRole('columnheader', { name: 'Account' })).toBeInTheDocument();
    });

    it('SC-01: the list drops the account column under a B2C brand', () => {
      const brand = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2C') as { id: string };
      mount('CMO', '/customers?tab=profiles', brand.id);
      expect(screen.queryByRole('columnheader', { name: 'Account' })).toBeNull();
      expect(screen.getByRole('columnheader', { name: 'Household' })).toBeInTheDocument();
    });

    it('FR-X1.04: shows an erased profile as anonymised, with nothing behind it', () => {
      mount('CMO', `/customers/${dual.id}`);
      act(() => view.individuals?.updateIn(dual.id, ERASURE_PATCH));
      expect(screen.getByText('This profile was erased')).toBeInTheDocument();
      expect(screen.queryByTestId('profile-detail')).toBeNull();
      cleanup();

      mount('CMO', '/customers?tab=profiles');
      act(() => view.individuals?.updateIn(dual.id, ERASURE_PATCH));
      expect(within(rowFor('profiles', dual.id)).getByRole('link', { name: ANONYMISED_LABEL })).toBeInTheDocument();
    });

    it('filters the list by the active brand', () => {
      const brand = db.brands[1];
      mount('CMO', '/customers?tab=profiles', brand.id);
      const expected = peopleInScope(base.individuals, base.relationships, { brandId: brand.id }, db).individuals;
      expect(rowsOf('profiles')).toHaveLength(expected.length);
    });

    it('hides a profile outside the active scope', () => {
      const outside = db.brands.find((b) => !relsOf(dual.id).some((r) => r.brandId === b.id)) as { id: string };
      mount('CMO', `/customers/${dual.id}`, outside.id);
      expect(screen.getByText('This profile is outside the active scope')).toBeInTheDocument();
      expect(screen.queryByTestId('profile-detail')).toBeNull();
    });

    it('sets a persona for one brand and leaves the other brand alone', () => {
      holdEveryBrand('Campaign Manager');
      mount('Campaign Manager', `/customers/${dual.id}`);
      const [first, second] = relsOf(dual.id);
      const before = second.personaId;
      const target = db.customerPersonas.find((p) => p.id !== personaOf(first).personaId) as { id: string; name: string };
      const brandName = db.brands.find((b) => b.id === first.brandId)?.name as string;
      choose(screen.getByRole('combobox', { name: `Persona for ${brandName}` }), target.name);
      expect(view.relationships?.records.find((r) => r.id === first.id)?.personaId).toBe(target.id);
      expect(view.relationships?.records.find((r) => r.id === second.id)?.personaId).toBe(before);
    });
  });

  describe('FR-2.2.04', () => {
    const small = seed.audiences.find((a) => a.status === 'Draft') as CdpAudience;
    const activateSmall = () => screen.getByRole('button', { name: `Activate ${small.name}` });

    it('the acceptance check: activation below the minimum is blocked with the threshold shown', () => {
      holdEveryBrand('Campaign Manager');
      mount('Campaign Manager', '/customers?tab=audiences');
      const row = rowFor('audiences', small.id);
      expect(activateSmall()).toBeDisabled();
      expect(within(row).getByTestId('activation-blocked')).toHaveTextContent(`minimum size is ${DEFAULT_MIN_AUDIENCE_SIZE}`);
      expect(screen.getByTestId('minimum-size')).toHaveTextContent(String(DEFAULT_MIN_AUDIENCE_SIZE));

      fireEvent.click(activateSmall());
      expect(view.audiences?.records.find((a) => a.id === small.id)?.status).toBe('Draft');
    });

    /* XC-020: the admin sets the minimum (configuration); activating the audience is its owner's. */
    it('activates once the admin has lowered the minimum to the audience', () => {
      mount('Platform Admin', '/customers?tab=audiences');
      expect(screen.queryByRole('button', { name: `Activate ${small.name}` })).toBeNull();
      fireEvent.change(screen.getByLabelText('Minimum profiles'), { target: { value: '1' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(view.settings?.records[0].minAudienceSize).toBe(1);
      cleanup();
      holdEveryBrand('Campaign Manager');
      mount('Campaign Manager', '/customers?tab=audiences');
      expect(activateSmall()).toBeEnabled();
      fireEvent.click(activateSmall());
      expect(view.audiences?.records.find((a) => a.id === small.id)).toMatchObject({ status: 'Active', activatedAt: DEMO_NOW_ISO });
    });

    it('refuses a bad minimum next to the field and keeps what was typed', () => {
      mount('Platform Admin', '/customers?tab=audiences');
      fireEvent.change(screen.getByLabelText('Minimum profiles'), { target: { value: 'ten' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(screen.getByText('Enter a whole number of 1 or more.')).toBeInTheDocument();
      expect(screen.getByLabelText('Minimum profiles')).toHaveValue('ten');
      expect(view.settings?.records[0].minAudienceSize).toBe(DEFAULT_MIN_AUDIENCE_SIZE);
    });

    it('lets only the admin set the minimum', () => {
      mount('Campaign Manager', '/customers?tab=audiences');
      expect(screen.queryByLabelText('Minimum profiles')).toBeNull();
    });

    it('shows a read-only role no way to change an audience', () => {
      mount('CMO', '/customers?tab=audiences');
      expect(screen.queryByRole('button', { name: 'New audience' })).toBeNull();
      expect(screen.queryByRole('button', { name: `Activate ${small.name}` })).toBeNull();
      expect(rowFor('audiences', small.id)).toBeInTheDocument();
    });

    it('builds an audience: errors beside the fields, a live count, then a saved record', () => {
      holdEveryBrand('Campaign Manager');
      mount('Campaign Manager', '/customers?tab=audiences');
      fireEvent.click(screen.getByRole('button', { name: 'New audience' }));
      const dialog = screen.getByRole('dialog');

      fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: '  ' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save audience' }));
      expect(within(dialog).getByRole('alert')).toHaveTextContent(/to fix before saving/);
      expect(within(dialog).getAllByText('Enter a name.')).toHaveLength(2);
      expect(view.audiences?.records).toHaveLength(seed.audiences.length);

      const brand = db.brands.find((b) => b.id === seed.audiences[0].brandId) as { id: string; name: string };
      fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'New customers' } });
      choose(within(dialog).getByRole('combobox', { name: 'Brand' }), brand.name);
      expect(within(dialog).getByLabelText('Name')).toHaveValue('New customers');
      expect(within(dialog).getByTestId('live-count')).toHaveTextContent('0 matching profiles');

      choose(within(dialog).getByRole('combobox', { name: 'Value' }), 'Customer');
      const rule: AudienceRule = { join: 'AND', groups: [{ id: 'G1', join: 'AND', conditions: [stage('C1', 'Customer')] }] };
      const count = audienceMembers(rule, brand.id, contextFor('default')).length;
      expect(within(dialog).getByTestId('live-count')).toHaveTextContent(`${count} matching profile`);

      fireEvent.click(within(dialog).getByRole('button', { name: 'Add group' }));
      expect(within(dialog).getAllByTestId('rule-group')).toHaveLength(2);
      fireEvent.click(within(dialog).getAllByRole('button', { name: 'Remove group' })[1]);
      expect(within(dialog).getAllByTestId('rule-group')).toHaveLength(1);

      const destination = cdpDestinations(base.connectors)[0];
      fireEvent.click(within(dialog).getByRole('checkbox', { name: destination.name }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save audience' }));

      expect(screen.queryByRole('dialog')).toBeNull();
      expect(view.audiences?.records.find((a) => a.name === 'New customers')).toMatchObject({
        id: `CAU-${String(getCustomersSeed().audiences.length + 1).padStart(3, '0')}`,
        brandId: brand.id,
        status: 'Draft',
        refreshSchedule: 'Daily',
        destinationIds: [destination.id],
        ownerStakeholderId: db.stakeholders.find((s) => s.role === 'Campaign Manager')?.id,
      });
    });

    it('SC-01: offers a B2B brand no household field in the builder', () => {
      holdEveryBrand('Campaign Manager');
      const brand = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2B') as { id: string };
      mount('Campaign Manager', '/customers?tab=audiences', brand.id);
      fireEvent.click(screen.getByRole('button', { name: 'New audience' }));
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Field' }), { key: 'Enter' });
      const offered = screen.getAllByRole('option').map((o) => o.textContent);
      expect(offered).toContain('Buying role');
      expect(offered).not.toContain('In a household');
    });
  });

  describe('FR-2.2.05', () => {
    const failed = seed.syncRuns.find((r) => r.status === 'Failed') as SyncRun;
    const audience = seed.audiences.find((a) => a.id === failed.audienceId) as CdpAudience;
    const adPlatform = base.connectors.find((c) => c.id === failed.destinationId) as Connector;
    const emailRun = seed.syncRuns.find((r) => r.channel === 'email' && r.audienceId === audience.id) as SyncRun;
    const journey = base.connectors.find((c) => c.id === emailRun.destinationId) as Connector;
    const pairId = (destination: Connector) => `${audience.id}|${destination.id}`;
    const retryButton = () => screen.getByRole('button', { name: `Retry ${audience.name} to ${adPlatform.name}` });
    const runsFor = (destination: Connector) =>
      view.runs?.records.filter((r) => r.audienceId === audience.id && r.destinationId === destination.id) ?? [];

    it('shows status, last run, rows sent, rows rejected and a reason code per destination', () => {
      holdEveryBrand('Campaign Manager');
      mount('Campaign Manager', '/customers?tab=activation');
      expect(screen.getAllByTestId('destination-card')).toHaveLength(cdpDestinations(base.connectors).length);
      const row = rowFor('syncs', pairId(journey));
      expect(within(row).getByText('Completed')).toBeInTheDocument();
      const cells = within(row).getAllByRole('cell');
      expect(cells[3]).toHaveTextContent('UTC');
      expect(cells[4]).toHaveTextContent(new RegExp(`^${emailRun.rowsSent}$`));
      expect(cells[5]).toHaveTextContent(new RegExp(`^${emailRun.rowsRejected}$`));
      expect(within(cells[6]).getByText(emailRun.rejections[0].code)).toBeInTheDocument();
      expect(screen.getByText('Simulated runs')).toBeInTheDocument();
    });

    it('lists each rejected row with its reason code', () => {
      holdEveryBrand('Campaign Manager');
      mount('Campaign Manager', '/customers?tab=activation');
      fireEvent.click(within(rowFor('syncs', pairId(journey))).getByRole('button', { name: 'View rows' }));
      const rows = within(screen.getByRole('dialog')).getAllByTestId('rejection-row');
      expect(rows).toHaveLength(emailRun.rowsRejected);
      expect(rows[0]).toHaveTextContent(emailRun.rejections[0].code);
    });

    it('the acceptance check: a profile with no email consent is not in the sent count', () => {
      const refused = emailRun.rejections.find((r) => r.code.startsWith('CONSENT')) as SyncRun['rejections'][number];
      holdEveryBrand('Campaign Manager');
      mount('Campaign Manager', '/customers?tab=activation');
      fireEvent.click(screen.getByRole('button', { name: `Run ${audience.name} to ${journey.name}` }));
      const latest = latestRun(view.runs?.records ?? [], audience.id, journey.id) as SyncRun;
      expect(latest.id).not.toBe(emailRun.id);
      expect(latest.sentIds).not.toContain(refused.individualId);
      expect(latest.rejections.map((r) => r.individualId)).toContain(refused.individualId);
      expect(latest.rowsSent).toBe(latest.sentIds.length);
    });

    it('FR-X1.03: each run writes the count removed to the enforcement log', () => {
      holdEveryBrand('Campaign Manager');
      mount('Campaign Manager', '/customers?tab=activation');
      const before = view.log?.records.length ?? 0;
      expect(before).toBe(seed.syncRuns.length);
      fireEvent.click(screen.getByRole('button', { name: `Run ${audience.name} to ${journey.name}` }));
      const latest = latestRun(view.runs?.records ?? [], audience.id, journey.id) as SyncRun;
      expect(view.log?.records).toHaveLength(before + 1);
      expect(view.log?.records.find((e) => e.id === enforcementEntryId(latest.id))).toMatchObject({
        gate: 'Audience sync',
        brandId: audience.brandId,
        channel: 'email',
        checked: latest.rowsChecked,
        removed: latest.removedForConsent,
      });
    });

    it('retries a failed sync from the screen', () => {
      holdEveryBrand('Campaign Manager');
      mount('Campaign Manager', '/customers?tab=activation');
      const row = rowFor('syncs', pairId(adPlatform));
      expect(within(row).getByText('Failed')).toBeInTheDocument();
      expect(within(row).getByText(/No successful sync yet/)).toBeInTheDocument();
      fireEvent.click(retryButton());
      const latest = latestRun(view.runs?.records ?? [], audience.id, adPlatform.id) as SyncRun;
      expect(latest).toMatchObject({ status: 'Completed', attempt: 2, retryOf: failed.id });
      expect(within(rowFor('syncs', pairId(adPlatform))).getByText('Completed')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: `Run ${audience.name} to ${adPlatform.name}` })).toBeInTheDocument();
    });

    it('stays failed, sends nothing and keeps the retry while the destination is down', () => {
      holdEveryBrand('Campaign Manager');
      mount('Campaign Manager', '/customers?tab=activation');
      act(() => view.connectors?.updateIn(adPlatform.id, { status: 'Failed', lastError: 'Gateway down.' }));
      fireEvent.click(retryButton());
      const latest = latestRun(view.runs?.records ?? [], audience.id, adPlatform.id) as SyncRun;
      expect(latest).toMatchObject({ status: 'Failed', attempt: 2, rowsSent: 0, failureCode: 'DESTINATION_UNAVAILABLE' });
      expect(runsFor(adPlatform)).toHaveLength(2);
      expect(retryButton()).toBeInTheDocument();

      act(() => view.connectors?.updateIn(adPlatform.id, { status: 'Healthy' }));
      fireEvent.click(retryButton());
      expect(latestRun(view.runs?.records ?? [], audience.id, adPlatform.id)).toMatchObject({ status: 'Completed', attempt: 3 });
    });

    it('blocks a draft audience, and one that has fallen under the minimum', () => {
      holdEveryBrand('Campaign Manager');
      mount('Campaign Manager', '/customers?tab=activation');
      const draft = seed.audiences.find((a) => a.status === 'Draft') as CdpAudience;
      const draftRow = rowsOf('syncs').find((r) => r.getAttribute('data-row-id')?.startsWith(draft.id)) as HTMLElement;
      expect(within(draftRow).getByTestId('sync-blocked')).toHaveTextContent('Activate the audience first.');

      act(() => view.settings?.updateIn('CDP-SETTINGS', { minAudienceSize: 1000 }));
      const row = rowFor('syncs', pairId(journey));
      expect(within(row).getByTestId('sync-blocked')).toHaveTextContent('minimum size is 1000');
      expect(within(row).queryByRole('button', { name: /^Run / })).toBeNull();
    });

    it('gives a read-only role no way to send', () => {
      mount('CMO', '/customers?tab=activation');
      expect(screen.queryByRole('button', { name: /^Run / })).toBeNull();
      expect(screen.queryByRole('button', { name: /^Retry / })).toBeNull();
    });
  });

  describe('FR-2.2.06', () => {
    /* CUST-004: the data owner's alerts, one per breach; the specialist's copies are counted apart. */
    const ownerId = db.stakeholders.find((s) => s.role === DATA_OWNER_ROLE)?.id;
    const everyAlert = () => view.notifications?.records.filter((n) => n.id.startsWith('NTF-DQ-')) ?? [];
    const alerts = () => everyAlert().filter((n) => n.recipientStakeholderId === ownerId);
    const breached = qualityReadings(qualityInputFor('default')).filter((r) => r.breached);
    const refresh = () => fireEvent.click(screen.getByRole('button', { name: 'Refresh now' }));

    it('shows all four measures with a threshold, a period and a source', () => {
      mount('Platform Admin', '/customers?tab=quality');
      const tiles = screen.getAllByTestId('governed-tile');
      expect(tiles).toHaveLength(QUALITY_METRICS.length);
      QUALITY_METRICS.forEach((metric, index) => {
        expect(tiles[index]).toHaveTextContent(metric.name);
        expect(tiles[index]).toHaveTextContent(thresholdText(metric));
        expect(tiles[index]).toHaveTextContent(metric.sourceLabel);
        expect(within(tiles[index]).getByRole('img', { name: new RegExp(`${metric.name} trend`) })).toBeInTheDocument();
      });
    });

    it('the acceptance check: a breach creates exactly one alert, not one per refresh', () => {
      mount('Platform Admin', '/customers?tab=quality');
      expect(breached.length).toBeGreaterThan(0);
      expect(alerts()).toHaveLength(breached.length);
      refresh();
      refresh();
      refresh();
      expect(alerts()).toHaveLength(breached.length);
      expect(view.incidents?.records).toHaveLength(breached.length);
      expect(rowsOf('quality-incidents')).toHaveLength(breached.length);
      expect(screen.getByText(/3 refreshes so far/)).toBeInTheDocument();
    });

    it('sends the alert to the data owner, and a copy to the Marketing Automation Specialist (CUST-004)', () => {
      mount('CMO', '/customers?tab=quality');
      const owner = db.stakeholders.find((s) => s.role === DATA_OWNER_ROLE);
      const recipients = qualityAlertRecipients(routablePeople('default'));
      expect(recipients[0]).toBe(owner?.id);
      expect(alerts()).toHaveLength(breached.length);
      for (const recipient of recipients) {
        expect(everyAlert().filter((n) => n.recipientStakeholderId === recipient)).toHaveLength(breached.length);
      }
      expect(everyAlert()).toHaveLength(breached.length * recipients.length);
      expect(rowsOf('quality-incidents')[0]).toHaveTextContent(`Sent to ${owner?.name}`);
    });

    it('raises nothing new on a reload', () => {
      mount('Platform Admin', '/customers?tab=quality');
      refresh();
      cleanup();
      mount('Platform Admin', '/customers?tab=quality');
      expect(alerts()).toHaveLength(breached.length);
      expect(view.incidents?.records).toHaveLength(breached.length);
    });

    it('cannot be hidden by the active scope', () => {
      mount('CMO', '/customers?tab=quality', db.brands[0].id);
      expect(alerts()).toHaveLength(breached.length);
    });

    it('raises from any tab, not only this one', () => {
      mount('CMO', '/customers');
      expect(alerts()).toHaveLength(breached.length);
    });

    it('closes the incident when merges clear the duplicates, with no further alert', () => {
      mount('Platform Admin', '/customers?tab=identity');
      const open = () => view.incidents?.records.filter((i) => i.status === 'Open').map((i) => i.metric);
      expect(open()).toContain('duplicateRate');
      fireEvent.click(screen.getByRole('button', { name: 'Run match preview' }));
      fireEvent.click(screen.getByRole('button', { name: 'Activate rules' }));
      expect(open()).not.toContain('duplicateRate');
      expect(alerts()).toHaveLength(breached.length);
    });
  });
});
