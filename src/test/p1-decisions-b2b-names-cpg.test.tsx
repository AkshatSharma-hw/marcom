/**
 * Decisions of 2 Dec on Meridian, proved on the rule and on the page:
 *
 * - B2B wording (CHAN-007, CRE-004, ATTR-003, ATTR-004, SOC-006, XC-010): Sparkle Dish stays
 *   a mixed brand in the data (trade accounts, deals, @sparkledish_business and the
 *   Attribution pipeline keep working); consumer-facing pages word it as a consumer brand
 *   through one vocabulary table (src/data/enterprise/vocabulary.ts).
 * - Retailer names (XC-011, BUDG-004, ACC-004, read by APPR-004 and WF-007): every
 *   "Synthetic …" retailer carries the fix list's name.
 * - CHAN-011: segments stay as they are (keep as is).
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { routablePeople } from '@/data/enterprise/access';
import { getAccountsSeed } from '@/data/enterprise/accounts';
import { SALES_TOUCH_CHANNEL, channelLabel, getAttributionSeed } from '@/data/enterprise/attribution';
import { getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import { fixedApplies, kindOptions, planRows, validateChannelDraft } from '@/data/enterprise/channels';
import { formChannelOptions, formSidesFor } from '@/data/enterprise/creative';
import { socialAccountIdsOf } from '@/data/enterprise/accessProfiles';
import { SOCIAL_CHANNELS, getSocialSeed } from '@/data/enterprise/social';
import { storeRecords } from '@/data/enterprise/stores';
import { RETAIL_TERMS, consumerFacingModel, sellsThroughRetail, term, unitWord } from '@/data/enterprise/vocabulary';
import { getPackDB } from '@/data/seed';
import type { Stakeholder } from '@/data/types';
import AttributionPage from '@/pages/AttributionPage';
import ChannelsPage from '@/pages/ChannelsPage';
import CreativePage from '@/pages/CreativePage';
import SocialPage from '@/pages/SocialPage';
import { installPageStubs, mountPage } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const edb = getEnterpriseDB(PACK);
const people = routablePeople(PACK);
const byName = (name: string): Stakeholder => {
  const found = people.find((p) => p.name === name);
  if (!found) throw new Error(`No ${name} on Meridian`);
  return found;
};
const brandId = (name: string) => db.brands.find((b) => b.name === name)!.id;
const SPARKLE = brandId('Sparkle Dish');
const SILK = brandId('Silk Hair');
const cmo = byName('Chief Marketing Officer, Meridian');
const homeCareBm = byName('Brand Manager, Home Care');
const channels = getChannelCreativeSeed(PACK).channels;

const signInAs = (who: Stakeholder, brand?: string) => {
  localStorage.setItem('marcomm-user', who.id);
  localStorage.setItem('marcomm-scope', JSON.stringify(brand ? { brandId: brand } : {}));
  return who.role;
};

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/* ------------------------------------------------------------------ */
/* XC-011, BUDG-004, ACC-004: the fix list's retailer names            */
/* ------------------------------------------------------------------ */

const NAME_MAP: Record<string, string> = {
  'Synthetic Modern Trade Chain A': 'Bazaar Square',
  'Synthetic Modern Trade Chain A Online': 'Bazaar Square Online',
  'Synthetic Grocery Group B': 'Daily Fresh Grocers',
  'Synthetic Grocery Group B Convenience': 'Daily Fresh Express',
  'Synthetic Warehouse Club C': 'Costwise Club',
  'Synthetic Discount Chain D': 'ValuePoint Discount',
  'Synthetic Traditional Distributor F': 'Shree Ganesh Distributors',
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'test' ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('XC-011: retailer and partner names', () => {
  it('no source file names a "Synthetic …" retailer, distributor or supplier', () => {
    const hits = sourceFiles(join(process.cwd(), 'src')).flatMap((path) =>
      readFileSync(path, 'utf8').split('\n').filter((line) => /Synthetic [A-Z]/.test(line)).map((line) => `${path}: ${line.trim()}`));
    expect(hits).toEqual([]);
  });

  it('persona labels read the store and distributor names', () => {
    const names = people.map((p) => p.name);
    expect(names).toContain('Store Marketing Manager, Bazaar Square account');
    expect(names).toContain('Store Manager, Bazaar Square account');
    expect(names).toContain('Distributor Account Lead, Shree Ganesh Distributors');
  });

  it('trade accounts, stores and the retailer brief read the fixed map', () => {
    const accounts = getAccountsSeed(PACK).accounts.map((a) => a.name);
    /* Costwise Club (US) is a retailer in Master Data and the activities, not a trade account. */
    for (const name of Object.values(NAME_MAP).filter((n) => n !== 'Costwise Club')) expect(accounts, name).toContain(name);
    expect(db.campaignActivities.find((a) => a.id === 'ACT-008')?.name).toBe('Club pack discount at Costwise Club (PR-US-2026-006)');
    expect(storeRecords(PACK).map((s) => [s.id, s.name])).toEqual([
      ['RT-IN-001', 'Bazaar Square'],
      ['RT-GB-001', 'Daily Fresh Grocers'],
      ['RT-GB-002', 'ValuePoint Discount'],
    ]);
    expect(db.campaignActivities.find((a) => a.id === 'ACT-025')?.name).toBe('Gift with purchase at Mercado Ipê (PR-BR-2026-004)');
    expect(db.briefs.find((b) => b.id === 'BRF-008')?.objective).toMatch(/at ValuePoint Discount/);
  });

  it('APPR-004 and WF-007 read the store name: the Store Marketing Manager answers for Bazaar Square', () => {
    const smm = people.find((p) => p.role === 'Store Marketing Manager');
    expect(smm?.name).toBe('Store Marketing Manager, Bazaar Square account');
  });
});

describe('BUDG-004: the scenario comparison names real retailers', () => {
  it('reads "Price-off at ValuePoint Discount plus festive social" and "A second multi-buy at Daily Fresh Grocers"', () => {
    const texts = db.budgetScenarios.flatMap((s) => s.assumptions);
    expect(texts).toContain('Price-off at ValuePoint Discount plus festive social');
    expect(texts.some((t) => t.startsWith('A second multi-buy at Daily Fresh Grocers'))).toBe(true);
    expect(texts.join(' ')).not.toMatch(/Synthetic/);
  });
});

describe('ACC-004: retailer contacts read like real records', () => {
  it('Daily Fresh Express is the convenience account; emails are short and name no "synthetic" domain', () => {
    const seed = getAccountsSeed(PACK);
    const express = seed.accounts.find((a) => a.name === 'Daily Fresh Express');
    expect(express).toBeDefined();
    for (const contact of seed.contacts) {
      expect(contact.email.length).toBeLessThan(40);
      expect(contact.email).not.toMatch(/synthetic/);
    }
    for (const account of seed.accounts) expect(account.sites.every((s) => s.country === account.sites[0].country), account.name).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* XC-010: one vocabulary table                                       */
/* ------------------------------------------------------------------ */

describe('XC-010: one table of B2B words for a retailer-selling company', () => {
  it('Meridian sells through retailers; the default company does not', () => {
    expect(sellsThroughRetail(PACK)).toBe(true);
    expect(sellsThroughRetail('default')).toBe(false);
  });

  it('holds the fix list\'s replacements and leaves other companies\' words alone', () => {
    expect(RETAIL_TERMS).toMatchObject({
      Pipeline: 'Sell-in value',
      'Win rate': 'Distribution gain',
      'Buying committee': 'Customer contacts',
      'Joint success plan': 'Joint business plan',
      Salesforce: 'CRM (retail accounts)',
      'Accounts & ABM': 'Trade accounts',
      'Cost per acquisition': 'Cost per trial',
    });
    expect(term('Open pipeline', PACK)).toBe('Open sell-in value');
    expect(term('Open pipeline', 'default')).toBe('Open pipeline');
    expect(term('A word the table does not hold', PACK)).toBe('A word the table does not hold');
  });

  it('keeps Sparkle Dish mixed in the data and shows it as a consumer brand', () => {
    expect(businessModelOf(SPARKLE, edb)).toBe('mixed');
    expect(consumerFacingModel('mixed', PACK)).toBe('B2C');
    expect(consumerFacingModel('mixed', 'default')).toBe('mixed');
    expect(consumerFacingModel('B2B', PACK)).toBe('B2B');
  });
});

/* ------------------------------------------------------------------ */
/* CHAN-007: channel plan header and register                          */
/* ------------------------------------------------------------------ */

describe('CHAN-007: Sparkle Dish plans as a consumer brand', () => {
  it('offers no B2B-only channel kind but trade shows, and a trade show applies to every brand', () => {
    const kinds = kindOptions('', PACK).map((k) => k.value);
    expect(kinds).not.toEqual(expect.arrayContaining(['abm']));
    expect(kinds).not.toContain('webinar');
    expect(kinds).not.toContain('analyst-relations');
    expect(kinds).toContain('trade-show');
    expect(fixedApplies('trade-show', PACK)).toBe('both');
    expect(fixedApplies('trade-show', 'default')).toBe('B2B');
    expect(kindOptions('', 'default').map((k) => k.value)).toContain('abm');
  });

  it('saves the Trade shows channel as it stands (no "B2B only" refusal)', () => {
    const trade = channels.find((c) => c.name === 'Trade shows')!;
    const errors = validateChannelDraft(
      { name: trade.name, kind: trade.kind, peso: trade.peso, applies: trade.applies, status: trade.status, ownerStakeholderId: trade.ownerStakeholderId },
      { channels, lines: [], channelId: trade.id, modelOf: (id) => businessModelOf(id, edb) },
    );
    expect(errors.applies).toBeUndefined();
  });

  it('the Sparkle Dish plan header reads "Consumer brand, reporting in EUR"', async () => {
    mountPage(ChannelsPage, `/channels?tab=planner&brand=${SPARKLE}`, signInAs(homeCareBm));
    expect(await screen.findByText(/^Consumer brand, reporting in EUR\./)).toBeInTheDocument();
    expect(screen.queryByText(/Mixed brand/)).not.toBeInTheDocument();
  });

  it('the register has no Account-based marketing, Webinars or Analyst relations, and Add channel asks no "Applies to"', async () => {
    mountPage(ChannelsPage, '/channels?tab=register', signInAs(cmo));
    expect(await screen.findByText('Trade shows')).toBeInTheDocument();
    for (const name of ['Account-based marketing', 'Webinars', 'Analyst relations']) expect(screen.queryByText(name)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Add channel/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByText('Applies to')).not.toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/* CRE-004: brief form                                                 */
/* ------------------------------------------------------------------ */

describe('CRE-004: a Meridian brief opens on B2C with no B2B channels', () => {
  it('offers B2C only for a new Sparkle Dish brief, and both on a brief already written B2B', () => {
    expect(formSidesFor('mixed', null, PACK)).toEqual(['B2C']);
    expect(formSidesFor('mixed', 'B2B', PACK)).toEqual(['B2B', 'B2C']);
    expect(formSidesFor('mixed', null, 'default')).toEqual(['B2B', 'B2C']);
  });

  it('offers no trade show, account-based marketing, webinar or analyst relations channel', () => {
    const names = formChannelOptions(channels, 'mixed', [], PACK).map((c) => c.name);
    expect(names.length).toBeGreaterThan(0);
    for (const name of ['Trade shows', 'Account-based marketing', 'Webinars', 'Analyst relations']) expect(names).not.toContain(name);
    const trade = channels.find((c) => c.name === 'Trade shows')!;
    expect(formChannelOptions(channels, 'mixed', [trade.id], PACK).map((c) => c.name)).toContain('Trade shows');
  });

  it('as Brand Manager, Home Care, New brief for Sparkle Dish reads B2C with no B2B hint or channel', async () => {
    mountPage(CreativePage, '/creative?tab=briefs', signInAs(homeCareBm, SPARKLE));
    fireEvent.click((await screen.findAllByRole('button', { name: /New brief/ }))[0]);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('combobox', { name: /Brand/ }).textContent).toBe('Sparkle Dish');
    expect(within(dialog).getByText('B2C: Benefit and emotion-led')).toBeInTheDocument();
    expect(within(dialog).queryByText(/B2B:/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText('This brand serves both, so choose one.')).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/buying committee/)).not.toBeInTheDocument();
    for (const name of ['Trade shows', 'Account-based marketing', 'Webinars', 'Analyst relations']) {
      expect(within(dialog).queryByText(name)).not.toBeInTheDocument();
    }
    expect(within(dialog).getByText('Retail media')).toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/* ATTR-003, ATTR-004: Attribution wording                             */
/* ------------------------------------------------------------------ */

describe('ATTR-003: one unit, per purchase', () => {
  it('prints every figure unit as "purchase" on Meridian, and keeps the unit elsewhere', () => {
    for (const unit of ['account', 'individual', 'household'] as const) expect(unitWord(unit, PACK)).toBe('purchase');
    expect(unitWord('account', 'default')).toBe('account');
    expect(unitWord('', PACK)).toBe('');
  });

  it('as CMO, the Publish tab reads "purchase" in the Unit column for every brand', async () => {
    mountPage(AttributionPage, '/attribution?tab=publish', signInAs(cmo));
    const header = await screen.findAllByRole('columnheader', { name: /^Unit/ });
    expect(header.length).toBeGreaterThan(0);
    expect(screen.queryByText(/^(account|individual|household)$/)).not.toBeInTheDocument();
    expect(screen.getAllByText('purchase').length).toBeGreaterThan(0);
  });
});

describe('ATTR-004: Journeys keep the headline and read in trade words', () => {
  it('the sales touch reads as account team visits', () => {
    expect(channelLabel(SALES_TOUCH_CHANNEL, channels)).toBe('Account team visits');
  });

  it('keeps the account journeys behind the headline (the model is unchanged)', () => {
    const seed = getAttributionSeed(PACK);
    expect(seed).toBeDefined();
    expect(getAccountsSeed(PACK).opportunities.some((o) => o.brandId === SPARKLE)).toBe(true);
  });

  it('as CMO, Journeys shows no "Sales outreach", "Open pipeline" or "B2B accounts"; the trade account view stays', async () => {
    mountPage(AttributionPage, `/attribution?tab=journeys&brand=${SPARKLE}`, signInAs(cmo));
    const total = await screen.findByTestId('value-total');
    expect(total.textContent).toMatch(/^Sales value attributed: /);
    expect(total.textContent).toContain('Open and won listing and promotion deals are spread across the touches on their trade account.');
    expect(screen.queryByText('Sales outreach')).not.toBeInTheDocument();
    expect(screen.queryByText(/Open pipeline/)).not.toBeInTheDocument();
    expect(screen.queryByText(/B2B accounts/)).not.toBeInTheDocument();
    expect(screen.queryByText(/opportunit/i)).not.toBeInTheDocument();
    const influence = screen.getByTestId('account-influence');
    expect(within(influence).getByText('Trade account influence')).toBeInTheDocument();
    expect(within(influence).queryByText('Account influence')).not.toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/* SOC-006: trade social accounts stay, worded as trade channels       */
/* ------------------------------------------------------------------ */

describe('SOC-006: no Professional network or Industry community on Meridian', () => {
  const seed = getSocialSeed(PACK);

  it('the network types read as trade channels; the Specialist keeps its two accounts', () => {
    const labels = SOCIAL_CHANNELS.map((c) => c.label);
    expect(labels).not.toContain('Professional network');
    expect(labels).not.toContain('Industry community');
    expect(labels).toEqual(expect.arrayContaining(['Trade network', 'Retailer community', 'Consumer social', 'Reviews', 'Creators']));
    const specialist = byName('Social Media Specialist, Meridian');
    const handles = socialAccountIdsOf(specialist.id, PACK).map((id) => seed.accounts.find((a) => a.id === id)?.handle);
    expect(handles).toEqual(['@sparkledish_business', '@sparkledish_community']);
  });

  it('as CMO, Sparkle Dish accounts and the channel filter name no Professional network or Industry community', async () => {
    mountPage(SocialPage, '/social?tab=accounts', signInAs(cmo, SPARKLE));
    expect((await screen.findAllByTestId('social-accounts-row')).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Professional network|Industry community/)).not.toBeInTheDocument();
    expect(screen.getAllByText('Trade network').length).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------ */
/* CHAN-011: keep as is                                                */
/* ------------------------------------------------------------------ */

describe('CHAN-011 (decided: keep): segments stay shared across brands', () => {
  it('the Sparkle Dish and Silk Hair plans keep the shared consumer segments', () => {
    const segments = getBrandMarketSeed(PACK).targetSegments;
    const names = (brand: string) => planRows(segments, brand, businessModelOf(brand, edb)).map((s) => s.name);
    for (const shared of ['Time-pressed household cooks, UK and US', 'Daily skincare routine builders, India and Brazil']) {
      expect(names(SPARKLE), shared).toContain(shared);
      expect(names(SILK), shared).toContain(shared);
    }
  });
});
