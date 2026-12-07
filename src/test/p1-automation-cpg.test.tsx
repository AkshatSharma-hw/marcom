/**
 * Lifecycle automation P1/P2 batch at Meridian (the cpg pack): AUTO-001 (a consumer
 * lifecycle, not a B2B funnel), AUTO-003 (each trigger on its own brand's persona),
 * AUTO-004 (a held change is visible to whoever raised it, and named on the VP's item)
 * and AUTO-005 (the New trigger dialog says what is missing).
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEnterpriseDB } from '@/data/enterprise';
import { routablePeople } from '@/data/enterprise/access';
import {
  AUTOMATION_COLLECTIONS, getAutomationSeed, personaIdsFor, refillProductIds, runsConsumerLifecycle, triggerTypeOf,
  triggerTypesFor, validateTriggerDraft, emptyTriggerDraft,
} from '@/data/enterprise/automation';
import { CONSUMER_STAGES, consumerStageOf, wonBack } from '@/data/enterprise/consumerLifecycle';
import { getCustomerDataSeed } from '@/data/enterprise/customerData';
import { personaOf, personaServesBrand } from '@/data/enterprise/customers';
import { CONFIG_CHANGE_COLLECTION, configChangeSummary, type ConfigChange } from '@/data/enterprise/orgApproval';
import { getPackDB } from '@/data/seed';
import type { AppRole } from '@/lib/rbac';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import AutomationPage from '@/pages/AutomationPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts, Toaster: () => null }));

const PACK = 'cpg';
const db = getPackDB(PACK);
const edb = getEnterpriseDB(PACK);
const seed = getAutomationSeed(PACK);
const people = routablePeople(PACK);
const SPECIALIST = 'MarTech / Marketing Automation Specialist' as AppRole;
const specialist = people.find((p) => p.role === SPECIALIST)!;
const vpDigital = people.find((p) => p.role === 'VP of Digital Marketing')!;
const brandId = (name: string) => db.brands.find((b) => b.name === name)!.id;
const personaName = (id: string) => db.customerPersonas.find((p) => p.id === id)?.name;

const openAs = (personId: string, role: AppRole, Page: Parameters<typeof mountPage>[0], path: string) => {
  cleanup();
  localStorage.setItem('marcomm-user', personId);
  return mountPage(Page, path, role);
};

const pick = (scope: HTMLElement, label: string, option: string) => {
  fireEvent.keyDown(within(scope).getByRole('combobox', { name: label }), { key: 'ArrowDown' });
  fireEvent.click(screen.getByRole('option', { name: option }));
};

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AUTO-001: a consumer lifecycle, not a B2B lead funnel', () => {
  it('offers the five consumer trigger events on Meridian, and the other companies keep theirs', () => {
    expect(runsConsumerLifecycle(edb)).toBe(true);
    expect(triggerTypesFor('B2C', edb).map((t) => t.name)).toEqual([
      'Loyalty sign-up', 'First purchase', 'Refill due', 'Lapsed 60 days', 'Sample request',
    ]);
    const other = getEnterpriseDB('default');
    expect(runsConsumerLifecycle(other)).toBe(false);
    expect(triggerTypesFor('B2C', other).map((t) => t.id)).toEqual(['sign-up', 'trial-start', 'purchase', 'renewal-due', 'subscription-cancelled', 'inactivity', 'lapsed-purchase']);
    expect(triggerTypesFor('mixed', other).some((t) => t.id === 'mql-reached')).toBe(true);
    for (const t of seed.triggers) expect(triggerTypeOf(t.typeId)?.consumer, t.name).toBe(true);
  });

  it('reads a consumer stage from orders and the loyalty tier', () => {
    const today = '2026-10-31';
    expect(consumerStageOf({ lifecycleStage: 'Subscriber' }, [], today)).toBe('Prospect');
    expect(consumerStageOf({ lifecycleStage: 'Customer' }, ['2026-10-20'], today)).toBe('First purchase');
    expect(consumerStageOf({ lifecycleStage: 'Customer' }, ['2026-09-01', '2026-10-20'], today)).toBe('Repeat buyer');
    expect(consumerStageOf({ lifecycleStage: 'Advocate' }, ['2026-10-20'], today)).toBe('Loyalty member');
    expect(consumerStageOf({ lifecycleStage: 'Advocate' }, ['2026-08-01'], today)).toBe('Lapsed');
    expect(wonBack(['2026-07-01', '2026-10-01'])).toBe(true);
    expect(wonBack(['2026-09-01', '2026-10-01'])).toBe(false);
  });

  it('shows the five consumer stages and tiles, and no Lead routing, SLA or Velocity tab', async () => {
    openAs(specialist.id, 'CMO', AutomationPage, '/automation?tab=stages');
    const counts = await screen.findByTestId('stage-counts');
    for (const stage of CONSUMER_STAGES) expect(counts).toHaveTextContent(new RegExp(`${stage}: \\d+`));
    expect(counts).not.toHaveTextContent(/MQL|SQL|Subscriber/);
    const tabs = screen.getByRole('tablist');
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent?.replace(/ \(\d+\)$/, ''))).toEqual(['Triggers', 'Lifecycle stages']);
    const tiles = screen.getByTestId('automation-tiles');
    for (const name of ['Consent pass rate', 'Repeat purchase rate', 'Lapsed buyers won back']) expect(tiles).toHaveTextContent(name);
    expect(tiles).not.toHaveTextContent(/Leads routed|SLA breaches|MQLs answered/);
    expect(tiles).not.toHaveTextContent(/No buyers/);
    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/Sales owner maps|sales roles do not exist|no opportunity stage/);
  });

  it('a link to a removed tab lands on Triggers', async () => {
    for (const tab of ['routing', 'sla', 'velocity']) {
      openAs(specialist.id, 'CMO', AutomationPage, `/automation?tab=${tab}`);
      const selected = await screen.findByRole('tab', { selected: true });
      expect(selected.textContent, tab).toMatch(/^Triggers/);
    }
  });
});

describe('AUTO-003: each trigger uses its own brand\'s persona', () => {
  it('no seeded trigger pairs a brand with another brand\'s persona', () => {
    expect(seed.triggers.length).toBeGreaterThan(0);
    for (const t of seed.triggers) expect(personaServesBrand(t.personaId, t.brandId, PACK), `${t.name}: ${personaName(t.personaId)}`).toBe(true);
    const hearth = seed.triggers.filter((t) => t.brandId === brandId('Hearth Tea'));
    expect(hearth.map((t) => personaName(t.personaId))).toContain('Ingredient-conscious shopper');
    for (const t of seed.triggers.filter((x) => x.brandId === brandId('Glow Pure'))) {
      expect(['Daily skincare routine builder', 'Premium skincare enthusiast']).toContain(personaName(t.personaId));
    }
  });

  it('a refill reminder exists only for the Sparkle Dish refill pouch and the Hearth Tea club pack', () => {
    const refills = seed.triggers.filter((t) => t.typeId === 'refill-due');
    expect(refills.map((t) => t.name).sort()).toEqual(['Hearth Tea: Refill due', 'Sparkle Dish: Refill due']);
    for (const t of refills) expect(refillProductIds(edb)).toContain(t.productId);
  });

  it('the dialog and the customer profile offer a brand only its own personas', () => {
    const customer = getCustomerDataSeed(PACK);
    /* A suggestion is always the brand's own. A persona the seed assigns is kept as it is
       (REL-028 holds Ingredient-conscious shopper on Glow Pure); the trigger lists below skip it. */
    for (const r of customer.relationships.filter((x) => x.kind !== 'account-contact' && !x.personaId)) {
      expect(personaServesBrand(personaOf(r, PACK).personaId, r.brandId, PACK), r.id).toBe(true);
    }
    for (const brand of db.brands) {
      for (const type of triggerTypesFor('B2C', edb)) {
        for (const id of personaIdsFor(brand.id, type.id, { relationships: customer.relationships, pack: PACK })) {
          expect(personaServesBrand(id, brand.id, PACK), `${brand.name} ${personaName(id)}`).toBe(true);
        }
      }
    }
  });
});

describe('AUTO-004: a held trigger change is visible to whoever raised it', () => {
  it('the row reads "Active · change to Paused awaiting VP", My pending changes lists it, and the VP item names it', async () => {
    const trigger = seed.triggers.find((t) => t.status === 'Active' && t.brandId === brandId('Glow Pure'))!;
    openAs(specialist.id, SPECIALIST, AutomationPage, '/automation?tab=triggers');
    await screen.findByRole('tablist');
    fireEvent.click(screen.getByRole('button', { name: `Edit ${trigger.name}` }));
    const dialog = await screen.findByRole('dialog');
    pick(dialog, 'Status', 'Paused');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save trigger' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const summary = `${trigger.name} — status Active → Paused`;
    const [change] = storedRows<ConfigChange>(CONFIG_CHANGE_COLLECTION);
    expect(change).toMatchObject({ area: 'Automation', recordId: trigger.id, status: 'Waiting', raisedBy: specialist.id, summary });

    const row = screen.getAllByTestId('trigger-status').find((el) => el.closest('tr')?.textContent?.includes(trigger.name))!;
    expect(row.textContent).toBe('Active · change to Paused awaiting VP');

    const mine = screen.getByTestId('my-pending-changes');
    expect(mine).toHaveTextContent('My pending changes');
    expect(mine).toHaveTextContent(trigger.name);
    expect(mine).toHaveTextContent(summary);
    expect(mine).toHaveTextContent('VP of Retail, VP of Brand or VP of Digital Marketing');
    expect(mine).toHaveTextContent('Awaiting VP');

    openAs(vpDigital.id, 'VP of Digital Marketing', ApprovalsInbox, '/approvals');
    const queue = await screen.findByTestId('config-queue');
    expect(queue).toHaveTextContent(`Automation: ${summary}`);
  });

  it('nobody else sees the raiser\'s list', async () => {
    openAs(specialist.id, 'CMO', AutomationPage, '/automation?tab=triggers');
    await screen.findByRole('tablist');
    expect(screen.queryByTestId('my-pending-changes')).toBeNull();
  });

  it('a held edit names the record and each changed value', () => {
    expect(configChangeSummary({ name: 'Glow Pure: Sign-up', status: 'Active' }, { name: 'Glow Pure: Sign-up', status: 'Paused' }, 'TRG-006'))
      .toBe('Glow Pure: Sign-up — status Active → Paused');
    expect(configChangeSummary(undefined, { status: 'Paused' }, 'TRG-006')).toBe('Change to TRG-006');
    expect(configChangeSummary({ name: 'X', status: 'Active' }, { status: 'Active' }, 'TRG-006')).toBe('Change to X');
    expect(AUTOMATION_COLLECTIONS.triggers).toBeTruthy();
  });
});

describe('AUTO-005: New trigger says what is missing', () => {
  it('the rule names the brand, persona and event source', () => {
    const errors = validateTriggerDraft({ ...emptyTriggerDraft(), name: 'Only a name' }, null, getCustomerDataSeed(PACK).connectors);
    expect(errors.brandId).toBe('Choose a brand.');
    expect(errors.personaId).toBe('Choose a persona.');
    expect(errors.eventSource).toMatch(/^Choose an event source\./);
  });

  it('Save with a name only shows the three errors beside their fields', async () => {
    openAs(specialist.id, SPECIALIST, AutomationPage, '/automation?tab=triggers');
    await screen.findByRole('tablist');
    fireEvent.click(screen.getByRole('button', { name: /New trigger/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Only a name' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save trigger' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    for (const [label, message] of [['Brand', 'Choose a brand.'], ['Persona', 'Choose a persona.'], ['Event source', /^Choose an event source\./]] as const) {
      const field = within(dialog).getByRole('combobox', { name: label }).parentElement as HTMLElement;
      expect(within(field).getByText(message)).toBeInTheDocument();
    }
  });
});
