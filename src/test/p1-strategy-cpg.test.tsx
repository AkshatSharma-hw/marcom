/**
 * P1/P2 wave, Strategy & goals on Meridian (STRAT-002, 003, 004, 006, 007, 008).
 *  - STRAT-004: business units are owned by the VP of Brand and the VP of Retail, and a
 *    target or goal can be given only to the org chart's eight marketing owners.
 *  - STRAT-006: goal titles carry no source notes; the note is the goal's "Source".
 *  - STRAT-007: the company's three planning scenarios are on the Scenarios tab.
 *  - STRAT-008: the CMO, VPs and Brand Managers model private scenarios; others read.
 *  - STRAT-002/003: the Import panel says what a revenue row does, and why Import is off.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEnterpriseDB } from '@/data/enterprise';
import { routablePeople } from '@/data/enterprise/access';
import {
  canModelScenarios,
  seededScenarios,
  splitGoalSource,
  targetOwnerOptions,
  visibleScenarios,
} from '@/data/enterprise/strategyPack';
import { getPackDB } from '@/data/seed';
import { activeDemoPackId } from '@/lib/demoPack';
import StrategyPage from '@/pages/StrategyPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const edb = getEnterpriseDB(PACK);
const people = routablePeople(PACK);
const nameOf = (id: string) => people.find((p) => p.id === id)?.name;
const unitNode = (label: string) => {
  const node = edb.cascadeNodes.find((n) => n.level === 'business-unit' && n.label === label);
  if (!node) throw new Error(`No unit ${label}`);
  return node;
};
const OWNER_LIST = [
  'Chief Marketing Officer, Meridian',
  'VP of Brand, Meridian',
  'VP of Retail, Meridian',
  'VP of Digital Marketing, Meridian',
  'Head of Brand, Meridian',
  'Brand Manager, Home Care',
  'Brand Manager, Beauty & Personal Care',
  'Regional Retail Manager, India',
];

describe('STRAT-004, 006, 007, 008: the rules', () => {
  it('runs on Meridian', () => {
    expect(activeDemoPackId()).toBe(PACK);
  });

  it('STRAT-004: Home Care and Beauty & Personal Care belong to the VP of Brand, Foods & Refreshment to the VP of Retail', () => {
    expect(nameOf(unitNode('Home Care').ownerStakeholderId)).toBe('VP of Brand, Meridian');
    expect(nameOf(unitNode('Beauty & Personal Care').ownerStakeholderId)).toBe('VP of Brand, Meridian');
    expect(nameOf(unitNode('Foods & Refreshment').ownerStakeholderId)).toBe('VP of Retail, Meridian');
    expect(edb.cascadeNodes.some((n) => nameOf(n.ownerStakeholderId)?.startsWith('Chief Executive'))).toBe(false);
  });

  it('STRAT-004: the owner list is the eight org-chart marketing roles, not the whole company', () => {
    expect(people.length).toBeGreaterThan(40);
    expect(targetOwnerOptions(people, unitNode('Home Care').ownerStakeholderId, PACK).map((p) => p.name)).toEqual(OWNER_LIST);
    const names = targetOwnerOptions(people, undefined, PACK).map((p) => p.name);
    for (const outsider of ['Claims Counsel, Enterprise Legal', 'Sales Executive, India Modern Trade', 'Account Director, Saltmarsh Creative']) {
      expect(names).not.toContain(outsider);
    }
    /* A channel row owned by the Campaign Manager still reads its owner. */
    expect(targetOwnerOptions(people, 'STK-007', PACK).map((p) => p.name)).toHaveLength(9);
    /* Other companies keep everyone. */
    const other = routablePeople('default');
    expect(targetOwnerOptions(other, undefined, 'default')).toHaveLength(other.length);
  });

  it('STRAT-006: goal titles carry no brackets; the note moves to Source', () => {
    for (const goal of edb.goals) expect(goal.title, goal.id).not.toMatch(/[()]/);
    const margin = edb.goals.find((g) => g.title.startsWith('Hold Glow Pure India gross margin'));
    expect(margin?.title).toBe('Hold Glow Pure India gross margin at or above 72.0%');
    expect(margin?.source).toBe('Strategic initiative SI-2026-001 · Aug-Oct 2026 actual 72.1% (Green)');
    expect(splitGoalSource('Recover the colour care line OEE (LN-GB-001-B, 72.5% in October against an 85% target)')).toEqual({
      title: 'Recover the colour care line OEE',
      source: 'Production line LN-GB-001-B · 72.5% in October against an 85% target',
    });
    /* Other companies' goals are left as they were. */
    const db = getPackDB('default');
    expect(getEnterpriseDB('default').goals[0].title).toBe(db.strategies[0].objectives[0]);
    expect(getEnterpriseDB('default').goals[0].source).toBeUndefined();
  });

  it('STRAT-007: SC-01 to SC-03 are seeded with their drivers and the initiatives they affect', () => {
    const scenarios = seededScenarios(PACK);
    expect(scenarios.map((s) => `${s.id} ${s.name}`)).toEqual([
      'SC-01 Base case',
      'SC-02 Downside: INR weakens 8% vs EUR',
      'SC-03 Upside: UK private label growth slows',
    ]);
    const downside = scenarios[1];
    expect(downside.drivers?.map((d) => d.label)).toEqual([
      'Volume growth', 'Input cost inflation', 'INR vs EUR', 'Trade spend of gross sales', 'Net sales impact vs base', 'Gross margin',
    ]);
    expect(downside.drivers).toContainEqual({ label: 'Gross margin', value: '49.1%' });
    expect(downside.initiativeIds).toEqual(['SI-2026-001', 'SI-2026-004']);
    expect(scenarios[2].initiativeIds).toEqual(['SI-2026-002', 'SI-2026-005']);
    expect(scenarios[0].initiativeIds).toHaveLength(5);
    expect(scenarios.every((s) => s.shared && s.overrides.length === 0)).toBe(true);
    expect(seededScenarios('default')).toEqual([]);
  });

  it('STRAT-008: the CMO, VPs and Brand Managers model; a private scenario is seen only by its maker', () => {
    for (const role of ['CMO', 'VP of Brand', 'VP of Retail', 'VP of Digital Marketing', 'Brand Manager'] as const) {
      expect(canModelScenarios(role), role).toBe(true);
    }
    for (const role of ['Campaign Manager', 'Regional Marketing Lead', 'Platform Admin'] as const) {
      expect(canModelScenarios(role), role).toBe(false);
    }
    const own = { id: 'SCN-001', name: 'Mine', overrides: [], createdBy: 'VP of Brand, Meridian' };
    const all = [...seededScenarios(PACK), own];
    expect(visibleScenarios(all, 'VP of Brand, Meridian')).toHaveLength(4);
    expect(visibleScenarios(all, 'Chief Marketing Officer, Meridian')).toHaveLength(3);
  });
});

describe('STRAT-002, 003, 004, 006, 007, 008 on the Meridian strategy page', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const openTab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });

  it('STRAT-004: the Home Care owner select holds 8 options and reads "VP of Brand, Meridian"', () => {
    mountPage(StrategyPage, '/strategy', 'CMO');
    const select = screen.getByRole('combobox', { name: 'Owner of Home Care' });
    expect(select).toHaveTextContent('VP of Brand, Meridian');
    fireEvent.keyDown(select, { key: 'ArrowDown' });
    const options = within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(OWNER_LIST);
  });

  it('STRAT-004: the goal owner field offers the same eight people', () => {
    mountPage(StrategyPage, '/strategy', 'CMO');
    openTab('Goals');
    fireEvent.click(screen.getByRole('button', { name: /New goal/ }));
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Goal owner' }), { key: 'ArrowDown' });
    const options = within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent?.split(' · ')[0]);
    expect(options).toEqual(OWNER_LIST);
  });

  it('STRAT-006: the Goals list titles carry no brackets and the goal detail shows Source', () => {
    mountPage(StrategyPage, '/strategy', 'CMO');
    openTab('Goals');
    expect(screen.getByText('Hold Glow Pure India gross margin at or above 72.0%')).toBeInTheDocument();
    expect(screen.queryByText(/SI-2026-001;/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open Hold Glow Pure India gross margin at or above 72.0%' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Source')).toBeInTheDocument();
    expect(within(dialog).getByText('Strategic initiative SI-2026-001 · Aug-Oct 2026 actual 72.1% (Green)')).toBeInTheDocument();
  });

  it('STRAT-007: a fresh seed reads "3 saved scenarios" with SC-01 to SC-03 and their drivers', () => {
    mountPage(StrategyPage, '/strategy', 'CMO');
    openTab('Scenarios');
    expect(screen.getByText('3 saved scenarios')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Open scenario' }), { key: 'ArrowDown' });
    const options = within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['Base case', 'Downside: INR weakens 8% vs EUR', 'Upside: UK private label growth slows']);
    fireEvent.click(screen.getByRole('option', { name: 'Downside: INR weakens 8% vs EUR' }));
    expect(screen.getByText('49.1%')).toBeInTheDocument();
    expect(screen.getByText('Affects initiatives SI-2026-001, SI-2026-004.')).toBeInTheDocument();
    /* The company's scenario is read, not edited or discarded. */
    expect(screen.getByRole('spinbutton', { name: 'Scenario target for Home Care' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Discard scenario' })).toBeNull();
  });

  it('STRAT-008: the VP of Brand copies a private scenario and the live root is unchanged', () => {
    mountPage(StrategyPage, '/strategy', 'VP of Brand');
    openTab('Scenarios');
    expect(screen.getByText('Your scenarios are private and never change the live plan.')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Scenario name' }), { target: { value: 'Brand push' } });
    fireEvent.click(screen.getByRole('button', { name: 'Copy live cascade' }));
    expect(screen.getByText('4 saved scenarios')).toBeInTheDocument();
    const input = screen.getByRole('spinbutton', { name: 'Scenario target for Home Care' });
    expect(input).toBeEnabled();
    fireEvent.change(input, { target: { value: String(unitNode('Home Care').target + 1_000_000) } });
    expect(storedRows('strategy.cascadeOverrides')).toEqual([]);
    expect(storedRows<{ createdBy: string; overrides: unknown[] }>('strategy.scenarios').find((s) => s.createdBy === 'VP of Brand, Meridian')?.overrides).toHaveLength(1);
  });

  it('STRAT-008: the Regional Marketing Lead has no copy controls and reads who models scenarios', () => {
    mountPage(StrategyPage, '/strategy', 'Regional Marketing Lead');
    openTab('Scenarios');
    expect(screen.getByText('Scenarios are modelled by the CMO, the VPs and the Brand Managers.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Scenario name' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Copy live cascade' })).toBeNull();
  });

  it('STRAT-002: the Import panel says a revenue row replaces that brand target and re-adds its parents', () => {
    mountPage(StrategyPage, '/strategy', 'CMO');
    openTab('Import targets');
    expect(screen.getAllByText(/Revenue rows replace that brand's target; its business unit and the\s+company total are re-added\./).length).toBeGreaterThan(0);
    expect(screen.queryByText(/re-split the cascade/)).toBeNull();
  });

  it('STRAT-003: as VP of Brand the disabled Import says why, and the page says view only', () => {
    mountPage(StrategyPage, '/strategy', 'VP of Brand');
    expect(screen.getByText('View only: targets are set by the CMO')).toBeInTheDocument();
    openTab('Import targets');
    fireEvent.click(screen.getByRole('button', { name: 'Use sample file' }));
    fireEvent.click(screen.getByRole('button', { name: 'Preview mapping' }));
    const button = screen.getByRole('button', { name: /Import \d+ target/ });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('Only the CMO imports targets. You can preview a file.');
  });

  it('STRAT-003: the CMO sees no view-only note', () => {
    mountPage(StrategyPage, '/strategy', 'CMO');
    expect(screen.queryByText('View only: targets are set by the CMO')).toBeNull();
  });
});
