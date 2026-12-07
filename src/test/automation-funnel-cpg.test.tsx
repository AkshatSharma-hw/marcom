/**
 * AUTO-002 at Meridian (the cpg pack). Meridian sells through retailers, so its account
 * contacts are retailer buyers: they stay on the trade-account pages. The lifecycle funnel
 * holds consumers only, each shown by its label with the profile id beneath, and the
 * second seeded audience is written on the loyalty programme.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { getAccountsSeed } from '@/data/enterprise/accounts';
import {
  funnelModelOf, getAutomationSeed, inFunnel, matchTriggerPeople, triggerTypeOf, type TriggerContext,
} from '@/data/enterprise/automation';
import { getCustomerDataSeed } from '@/data/enterprise/customerData';
import {
  audienceMembers, describeRule, fieldOptions, fieldsForBrand, getCustomersSeed, graphConsent, loyaltyTierOf,
} from '@/data/enterprise/customers';
import { getPackDB } from '@/data/seed';
import AutomationPage from '@/pages/AutomationPage';
import { installPageStubs, mountPage } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts, Toaster: () => null }));

const PACK = 'cpg';
const db = getPackDB(PACK);
const edb = getEnterpriseDB(PACK);
const customer = getCustomerDataSeed(PACK);
const seed = getAutomationSeed(PACK);
const { accounts, contacts } = getAccountsSeed(PACK);
/** The retailer buyers' names: Meridian writes them as a job title and the chain. */
const retailerTitles = new Set(contacts.flatMap((c) => [c.name, c.name.slice(0, c.name.lastIndexOf(', '))]));
const tradeContactIds = new Set(customer.relationships.filter((r) => r.kind === 'account-contact').map((r) => r.individualId));
const sparkle = db.brands.find((b) => b.name === 'Sparkle Dish')!.id;

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AUTO-002: the funnel holds consumers, not retailer buyers', () => {
  it('the seed holds retailer contacts, written as job titles, so the check has something to catch', () => {
    expect(retailerTitles.size).toBeGreaterThan(0);
    expect(tradeContactIds.size).toBeGreaterThan(0);
    expect(retailerTitles).toContain('Category Buyer, Dishwash');
    expect(retailerTitles).toContain('Store Operations Lead');
  });

  it('seeds no lead, routing rule, SLA or MQL trigger, and no stage history for a retailer buyer', () => {
    expect(seed.leads).toEqual([]);
    expect(seed.rules).toEqual([]);
    expect(seed.rules.map((r) => r.name).join(' ')).not.toMatch(/Named account/);
    expect(seed.slaPolicies).toEqual([]);
    expect(seed.triggers.length).toBeGreaterThan(0);
    for (const t of seed.triggers) expect(triggerTypeOf(t.typeId)?.family, t.name).not.toBe('MQL routing');
    expect(seed.stageLog.filter((row) => tradeContactIds.has(row.individualId))).toEqual([]);
  });

  it('runs the mixed brand funnel as B2C, while the brand itself stays mixed', () => {
    expect(businessModelOf(sparkle, edb)).toBe('mixed');
    expect(funnelModelOf(sparkle, edb)).toBe('B2C');
    /* A pack whose accounts are prospects keeps its funnel. */
    const other = getEnterpriseDB('default');
    const mixed = getPackDB('default').brands.find((b) => businessModelOf(b.id, other) === 'mixed')!;
    expect(funnelModelOf(mixed.id, other)).toBe('mixed');
    expect(getAutomationSeed('default').leads.length).toBeGreaterThan(0);
  });

  it('a consumer trigger never reaches a retailer buyer, even one who also buys', () => {
    expect(customer.individuals.filter((p) => !inFunnel(p.id, customer.relationships, edb)).map((p) => p.id).sort()).toEqual(
      [...tradeContactIds].sort(),
    );
    const ctx: TriggerContext = { ...customer, consent: customer.consent, leads: seed.leads, pack: PACK };
    for (const trigger of seed.triggers) {
      for (const person of matchTriggerPeople(trigger, ctx)) expect(tradeContactIds.has(person.id), trigger.name).toBe(false);
    }
  });

  it('the second audience reads (Relationship is Consumer) AND (Loyalty tier is Gold OR Silver)', () => {
    const { audiences, merges } = getCustomersSeed(PACK);
    const loyalty = audiences[1];
    const source = { db, edb, individuals: customer.individuals, contacts };
    const label = (c: (typeof loyalty.rule.groups)[number]['conditions'][number]) =>
      fieldOptions(c.field, loyalty.brandId, source).find((o) => o.value === c.value)?.label ?? c.value;
    expect(loyalty.name).toBe('Sparkle Dish loyalty members');
    expect(describeRule(loyalty.rule, label)).toBe('(Relationship is Consumer) AND (Loyalty tier is Gold OR Silver)');
    expect(fieldsForBrand(loyalty.brandId, edb).map((f) => f.label)).toContain('Loyalty tier');
    const ctx = {
      pack: PACK, individuals: customer.individuals, relationships: customer.relationships,
      consent: graphConsent(customer.consent, merges), notices: customer.notices, accounts, contacts,
    } as const;
    const members = audienceMembers(loyalty.rule, loyalty.brandId, ctx);
    expect(members.length).toBeGreaterThan(0);
    for (const person of members) expect(tradeContactIds.has(person.id)).toBe(false);
    /* Below the minimum size, so it waits as a draft rather than going out. */
    expect(loyalty.status).toBe('Draft');
  });

  it('a loyalty tier needs a programme and a consumer', () => {
    expect(loyaltyTierOf({ lifecycleStage: 'Advocate' }, [{ kind: 'customer' }], ['Gold', 'Silver', 'Bronze'])).toBe('Gold');
    expect(loyaltyTierOf({ lifecycleStage: 'Customer' }, [{ kind: 'subscriber' }], ['Gold', 'Silver', 'Bronze'])).toBe('Silver');
    expect(loyaltyTierOf({ lifecycleStage: 'Subscriber' }, [{ kind: 'customer' }], ['Gold', 'Silver', 'Bronze'])).toBe('Bronze');
    expect(loyaltyTierOf({ lifecycleStage: 'Customer' }, [{ kind: 'customer' }, { kind: 'account-contact' }], ['Gold', 'Silver'])).toBeUndefined();
    expect(loyaltyTierOf({ lifecycleStage: 'Advocate' }, [{ kind: 'customer' }], [])).toBeUndefined();
    const other = getEnterpriseDB('default');
    for (const brand of getPackDB('default').brands) {
      expect(fieldsForBrand(brand.id, other).map((f) => f.key)).not.toContain('loyaltyTier');
    }
  });
});

describe('AUTO-002 through the mounted page', () => {
  const pageHasNoRetailerTitle = () => {
    const text = document.body.textContent ?? '';
    for (const title of retailerTitles) expect(text, title).not.toContain(title);
  };

  it('lists consumers by label with the profile id beneath, and no retailer job title', async () => {
    mountPage(AutomationPage, '/automation?tab=stages', 'CMO');
    const list = await screen.findByTestId('stage-counts');
    expect(list).toBeInTheDocument();
    const consumer = customer.individuals.find((p) => !tradeContactIds.has(p.id) && !p.anonymised)!;
    const search = screen.getByLabelText('Search automation-contacts');
    fireEvent.change(search, { target: { value: consumer.customerId } });
    const button = await screen.findByRole('button', { name: consumer.name });
    expect(within(button.parentElement as HTMLElement).getByText(consumer.customerId)).toBeInTheDocument();
    fireEvent.change(search, { target: { value: '' } });
    pageHasNoRetailerTitle();
    expect(screen.queryByRole('columnheader', { name: /Account/ })).toBeNull();
  });

  it('shows no lead routing, SLA or named-account rule for retailer buyers', async () => {
    for (const tab of ['triggers', 'routing', 'sla', 'velocity']) {
      mountPage(AutomationPage, `/automation?tab=${tab}`, 'CMO');
      await screen.findByRole('tablist');
      pageHasNoRetailerTitle();
      const text = document.body.textContent ?? '';
      /* The data-source panel names the Salesforce MQL feed; no trigger, rule or lead does. */
      expect(text.match(/.{0,80}(Named account|: MQL reached|: Demo request).{0,80}/)?.[0] ?? '', tab).toBe('');
      cleanup();
    }
  });
});
