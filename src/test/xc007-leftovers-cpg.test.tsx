/**
 * XC-007 leftovers on Meridian: the same figure or count on every page that shows it.
 *   - ASSET-006: /dam "All assets" and /assets "All statuses" count the same assets for the
 *     Visual Merchandiser, the Point of Sale Designer and the Graphic Designer (one library
 *     filter, `libraryFor`).
 *   - Board pack: the "Budget utilization" tile and the §4 table read the budget book, and
 *     the at-risk reasons quote the book's burn (CMP-015 "Budget burn 92%").
 *   - Execution: the approvals tab says it counts campaign-asset approvals, and no page
 *     there quotes a burn of its own.
 *   - Copilot: risk answers quote the book's burn.
 *   - CHAN-005: the channel split states its share of the brand allocation.
 */

import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEnterpriseDB } from '@/data/enterprise';
import { accessPeople } from '@/data/enterprise/access';
import {
  budgetBook, campaignAllocation, campaignBurn, campaignCommitted, scopeTotal,
} from '@/data/enterprise/budgetBook';
import { getExecutionSeed } from '@/data/enterprise/execution';
import { allocationOf, getFinanceSeed, liveLines, planningRevenue, standingPct, totalFromPct } from '@/data/enterprise/finance';
import { getPlanningSeed } from '@/data/enterprise/planning';
import { getPackDB } from '@/data/seed';
import type { AppRole } from '@/data/types';
import { fmtCurrency } from '@/lib/format';
import AssetLibrary from '@/pages/AssetLibrary';
import BoardPackPage from '@/pages/BoardPackPage';
import ChannelsPage from '@/pages/ChannelsPage';
import CommandCenter from '@/pages/CommandCenter';
import DamPage from '@/pages/DamPage';
import ExecutionPage from '@/pages/ExecutionPage';
import { routeIntent, type CopilotBudgetFigures } from '@/services/copilot';
import { installPageStubs, mountPage } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const seed = getFinanceSeed(PACK);
const planning = getPlanningSeed(PACK);
const financeTotal = totalFromPct(planningRevenue(getEnterpriseDB().cascadeNodes, new Map()), standingPct(seed.totalChanges));
const book = budgetBook({
  lines: liveLines(seed.lines, planning.planLines),
  moves: seed.moves,
  commitments: planning.commitments,
  total: financeTotal,
  budgets: db.budgets,
});
const companyTotal = scopeTotal(book, {}, db.businessUnits.map((u) => u.id));
const BOOK_BURN = 'Budget burn 92% (€154,062 committed of €168,067) vs schedule 33%';

const findText = (text: string | RegExp) => screen.findByText(text, {}, { timeout: 10_000 });

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ASSET-006: one asset count on /dam and /assets', () => {
  const people = accessPeople(PACK);
  const personOf = (name: string) => people.find((p) => p.name === name)!;
  const cardCount = (group: HTMLElement, label: string): number => {
    const card = within(group).getAllByRole('radio').find((b) => b.textContent?.startsWith(label))!;
    return Number(card.textContent!.slice(label.length));
  };
  const countOn = async (Page: Parameters<typeof mountPage>[0], path: string, person: { id: string; role: string }, group: string, label: string) => {
    localStorage.setItem('marcomm-user', person.id);
    mountPage(Page, path, person.role as AppRole);
    const count = cardCount(await screen.findByRole('radiogroup', { name: group }, { timeout: 10_000 }), label);
    cleanup();
    localStorage.clear();
    return count;
  };

  it.each([
    /* DAM-008 (decision): these two roles see their India store-display pieces only (AST-014, AST-015). */
    ['Visual Merchandiser, India', 2],
    ['POS Material Designer, India', 2],
    ['Graphic Designer, Enterprise Marketing', 4],
  ])('%s: "All assets" and "All statuses" read %i', async (name, expected) => {
    const person = personOf(name);
    expect(person).toBeDefined();
    const dam = await countOn(DamPage, '/dam', person, 'Filter the library by status', 'All assets');
    const library = await countOn(AssetLibrary, '/assets', person, 'Filter assets by status', 'All statuses');
    expect(dam).toBe(expected);
    expect(library).toBe(dam);
  });

  it('the library says what the filter hides, as /dam does', async () => {
    /* DAM-008: the Visual Merchandiser now sees only in-date store-display pieces, so the
       note is read for the VP of Retail, whose library still hides lapsed assets. */
    const person = personOf('VP of Retail, Meridian');
    localStorage.setItem('marcomm-user', person.id);
    mountPage(AssetLibrary, '/assets', person.role as AppRole);
    expect((await screen.findByTestId('assets-hidden-note', {}, { timeout: 10_000 })).textContent)
      .toMatch(/^2 expired or retired assets hidden\. Only the DAM manager/);
  });
});

describe('Board pack: budget from the book', () => {
  it('the utilization tile reads the Command center figure, with its scope', async () => {
    const pct = `${Math.round(companyTotal.utilization * 100)}%`;
    mountPage(BoardPackPage, '/reports', 'CMO');
    const sub = await findText('Committed vs total budget, All brands · All business units · All regions');
    const tile = sub.closest('[class*="rounded"]') as HTMLElement;
    expect(within(tile.parentElement ?? tile).getByText(pct)).toBeInTheDocument();
    expect(screen.queryByText('of business-unit plan')).toBeNull();
    cleanup();

    mountPage(CommandCenter, '/dashboard', 'CMO');
    const ccSub = await findText('Committed vs total budget, All brands · All business units · All regions');
    const ccTile = ccSub.closest('[class*="rounded"]') as HTMLElement;
    expect(within(ccTile.parentElement ?? ccTile).getByText(pct)).toBeInTheDocument();
  });

  it('§4: business units from the book; the Total row is the /finance total and reconciles', async () => {
    mountPage(BoardPackPage, '/reports', 'CMO');
    const residual = (await findText('Not yet in a budget line')).closest('tr') as HTMLElement;
    const total = residual.nextElementSibling as HTMLElement;
    expect(total.firstElementChild?.textContent).toBe('Total');
    expect(within(total).getByText(fmtCurrency(financeTotal))).toBeInTheDocument();
    expect(fmtCurrency(financeTotal)).toBe('€3,876,751');
    expect(within(total).getByText(fmtCurrency(companyTotal.committed))).toBeInTheDocument();
    /* The rows above add up to the Total: units' plans plus the money in no line yet. */
    expect(within(residual).getByText(fmtCurrency(companyTotal.notInLines))).toBeInTheDocument();
    const allocated = db.campaigns.reduce((sum, c) => sum + (campaignAllocation(book, c.id) ?? 0), 0);
    expect(within(total).getByText(fmtCurrency(allocated))).toBeInTheDocument();
    expect(screen.getByText(/^From the budget book, as on Budget/)).toBeInTheDocument();
  });

  it('the at-risk reasons quote the book burn for CMP-015, not 63%', async () => {
    mountPage(BoardPackPage, '/reports', 'CMO');
    const reason = await findText(new RegExp(BOOK_BURN.replace(/[()]/g, '\\$&')));
    expect(within(reason.closest('tr') as HTMLElement).getByText('Sparkle Dish Festive Price-off — UK')).toBeInTheDocument();
    expect(screen.queryByText(/Budget burn 63%/)).toBeNull();
  });
});

describe('Execution: label and burn', () => {
  it('the approvals tab says it counts campaign-asset approvals', async () => {
    const pending = getExecutionSeed(PACK).approvals.filter((a) => a.status === 'Pending').length;
    mountPage(ExecutionPage, '/execution', 'CMO');
    expect(await screen.findByRole('tab', { name: `Approvals on campaign assets (${pending})` }, { timeout: 10_000 })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /^Approvals \(/ })).toBeNull();
  });

  it.each(['campaigns', 'health'])('/execution?tab=%s quotes no burn of its own', async (tab) => {
    mountPage(ExecutionPage, `/execution?tab=${tab}`, 'CMO');
    await screen.findByRole('tab', { name: /^Approvals on campaign assets/ }, { timeout: 10_000 });
    expect(document.body.textContent).not.toMatch(/Budget burn|63% burn/);
  });
});

describe('Copilot: risk answers quote the book burn (data only)', () => {
  const budget: CopilotBudgetFigures = {
    planned: companyTotal.planned,
    committed: companyTotal.committed,
    committedOf: (id) => (campaignAllocation(book, id) === null ? null : campaignCommitted(book, id)),
    burnOf: (id) => campaignBurn(book, id),
  };

  it('a named campaign: the burn bullet and the reason are the campaign page figure', () => {
    const answer = routeIntent('Is Sparkle Dish Festive Price-off — UK at risk?', db, { role: 'CMO', budget });
    expect(answer.intent).toBe('campaign-risk');
    expect(answer.answer).toContain(BOOK_BURN);
    expect(answer.answer).not.toMatch(/Budget burn 63%/);
  });

  it('the at-risk list quotes the same line', () => {
    const answer = routeIntent('Which campaigns are at risk?', db, { role: 'CMO', budget });
    expect(answer.intent).toBe('campaign-risk');
    expect(answer.answer).toContain(`Sparkle Dish Festive Price-off — UK — red · ${BOOK_BURN}`);
    expect(answer.answer).not.toMatch(/Budget burn 63%/);
  });
});

describe('CHAN-005: the channel split against the brand allocation', () => {
  it('Sparkle Dish states the split, the allocation and what is not yet split', async () => {
    const SPARKLE = db.brands.find((b) => b.name === 'Sparkle Dish')!.id;
    const allocated = allocationOf(SPARKLE, seed.allocations, seed.moves);
    mountPage(ChannelsPage, `/channels?tab=split&brand=${SPARKLE}`, 'CMO');
    /* The allocation Budget governance and the Scorecard show (SCORE-002). */
    /* €1,064,426 since WF-010 approved more paid media, €1,063,492 since CHAN-007 dropped account-based
       marketing from the register: the test reserve follows the plan's channels. */
    expect(fmtCurrency(allocated)).toBe('€1,063,492');
    const line = await screen.findByTestId('split-allocation', {}, { timeout: 10_000 });
    expect(line.textContent).toBe('€500,000 of the €1,063,492 Sparkle Dish allocation is split by channel; €563,492 is not yet split.');
  });
});
