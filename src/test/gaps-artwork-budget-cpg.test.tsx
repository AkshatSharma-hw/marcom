/**
 * Meridian gaps: packaging artwork carries its GTIN and pack size (DAM upload, detail and
 * CSV); the campaign Edit budget is typed and shown in the company's display currency and
 * held in USD, with R01's thresholds still compared in USD; and LRN-004 for the Home Care
 * Brand Manager, whom report R19 seats on Brightwash: a Brightwash playbook draft waits on
 * the VP of Brand.
 */

import { createElement as h } from 'react';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import {
  PACKAGING_ASSET_KINDS, contentFromDraft, emptyAssetDraft, isPackagingKind, packSizeText, validateAssetDraft,
  type AssetDraft, type DamAsset, type PackSize,
} from '@/data/enterprise/dam';
import { LEARNING_COLLECTIONS, type Playbook } from '@/data/enterprise/learning';
import { getPackDB } from '@/data/seed';
import type { AppRole, Campaign, Notification } from '@/data/types';
import { CMO_APPROVAL_THRESHOLD_USD, amountFieldLabel } from '@/lib/approvalLimits';
import { budgetFieldText, draftFromCampaign, heldBudgetOf, validateCampaignDraft } from '@/lib/campaignRules';
import { activeDemoPackId } from '@/lib/demoPack';
import { gtinCheckDigit, gtinProblem, isValidGtin } from '@/lib/gtin';
import { HELD_CURRENCY, currencySymbol, heldToShown, reportingCurrency, usdPerUnit } from '@/lib/money';
import AssetLibrary from '@/pages/AssetLibrary';
import CampaignDetail from '@/pages/CampaignDetail';
import DamPage from '@/pages/DamPage';
import LearningPage from '@/pages/LearningPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const exportCsv = vi.hoisted(() => vi.fn((..._args: unknown[]) => 0));
vi.mock('@/lib/csv', () => ({ exportCsv }));

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const byName = (prefix: string) => {
  const found = people.find((p) => p.name.startsWith(prefix));
  if (!found) throw new Error(`No ${prefix} on Meridian`);
  return found;
};
const signIn = (personId: string): AppRole => {
  localStorage.setItem('marcomm-scope', JSON.stringify({}));
  localStorage.setItem('marcomm-user', personId);
  return people.find((p) => p.id === personId)?.role as AppRole;
};
const brandId = (name: string) => db.brands.find((b) => b.name === name)?.id as string;
const register = getChannelCreativeSeed(PACK).assets as (DamAsset & { kind?: string; gtin?: string; packSize?: PackSize })[];
const asset = (id: string) => register.find((a) => a.id === id) as (typeof register)[number];
const settle = () => new Promise((resolve) => setTimeout(resolve, 350));
const pick = (scope: HTMLElement, label: string, option: string) => {
  fireEvent.keyDown(within(scope).getByRole('combobox', { name: label }), { key: 'ArrowDown' });
  fireEvent.click(screen.getByRole('option', { name: option }));
};
const typeIn = (id: string, value: string) => fireEvent.change(document.getElementById(id) as HTMLElement, { target: { value } });

/* Identities. */
const CONTENT_LEAD = 'STK-002';
const GRAPHIC_DESIGNER = 'STK-O19';
const CAMPAIGN_MANAGER = 'STK-007';

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
  exportCsv.mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('runs on Meridian, which reports in EUR', () => {
  expect(activeDemoPackId()).toBe(PACK);
  expect(reportingCurrency()).toBe('EUR');
});

/* ------------------------------------------------------------------ */
/* Artwork: GTIN and pack size                                         */
/* ------------------------------------------------------------------ */

describe('Artwork upload: packaging artwork carries a valid GTIN and its pack size', () => {
  it('checks the GTIN as a GTIN-8, 12, 13 or 14 with its check digit', () => {
    /* Published GS1 examples: an EAN-13, a UPC-A, a GTIN-8 and a GTIN-14. */
    for (const good of ['4006381333931', '036000291452', '96385074', '10614141000415', '4006 3813 3393 1']) expect(isValidGtin(good)).toBe(true);
    expect(gtinCheckDigit('400638133393')).toBe(1);
    expect(gtinProblem('4006381333932')).toMatch(/check digit is wrong: .* ends in 1\./);
    expect(gtinProblem('12345')).toBe('Enter a GTIN of 8, 12, 13 or 14 digits.');
    expect(gtinProblem('40063813339X1')).toBe('Enter a GTIN of 8, 12, 13 or 14 digits.');
    expect(gtinProblem('123456789012345')).toBe('Enter a GTIN of 8, 12, 13 or 14 digits.');
  });

  it('requires both on a packaging type, keeps them optional on any other, and validates what is given', () => {
    expect(PACKAGING_ASSET_KINDS).toEqual(['Pack shot']);
    const ctx = { claims: [], channelKinds: ['social'] };
    const base = { ...emptyAssetDraft(brandId('Sparkle Dish')), name: 'sparkle-dish-1l-packshot.png' };
    const pack: AssetDraft = { ...base, kind: 'Pack shot' };
    expect(validateAssetDraft(pack, ctx)).toMatchObject({ gtin: expect.stringMatching(/^Enter the GTIN/), packSize: expect.stringMatching(/^Enter the pack size/) });
    const social: AssetDraft = { ...base, kind: 'Social asset' };
    expect(validateAssetDraft(social, ctx).gtin).toBeUndefined();
    expect(validateAssetDraft(social, ctx).packSize).toBeUndefined();
    expect(validateAssetDraft({ ...social, gtin: '4006381333932' }, ctx).gtin).toMatch(/check digit/);
    expect(validateAssetDraft({ ...pack, gtin: '8901234500750', packSizeAmount: '750', packSizeUnit: '' }, ctx).packSize).toBe('Choose the pack size unit.');
    expect(validateAssetDraft({ ...pack, gtin: '8901234500750', packSizeAmount: '-1', packSizeUnit: 'ml' }, ctx).packSize).toMatch(/above zero/);
    expect(validateAssetDraft({ ...pack, gtin: '8901234500750', packSizeAmount: '2.5', packSizeUnit: 'count' }, ctx).packSize).toBe('A pack size in count is a whole number.');
    const ok: AssetDraft = { ...pack, gtin: '890 1234 500750', packSizeAmount: '1.5', packSizeUnit: 'L' };
    expect(validateAssetDraft(ok, ctx).gtin).toBeUndefined();
    expect(validateAssetDraft(ok, ctx).packSize).toBeUndefined();
    expect(contentFromDraft(ok)).toMatchObject({ gtin: '8901234500750', packSize: { amount: 1.5, unit: 'L' } });
    expect(packSizeText({ amount: 1.5, unit: 'L' })).toBe('1.5 L');
  });

  it('seeds every Meridian pack shot with a valid GTIN and its pack size; other assets are not packaging', () => {
    const packs = register.filter((a) => isPackagingKind(a.kind));
    expect(packs.map((a) => a.id)).toEqual(['AST-002', 'AST-003', 'AST-005', 'AST-007', 'AST-011', 'AST-013', 'AST-014', 'AST-015', 'AST-018']);
    for (const a of packs) {
      expect(isValidGtin(a.gtin ?? ''), a.id).toBe(true);
      expect(a.packSize?.amount, a.id).toBeGreaterThan(0);
    }
    expect(asset('AST-002')).toMatchObject({ gtin: '8901234500750', packSize: { amount: 750, unit: 'ml' } });
    expect(asset('AST-015')).toMatchObject({ gtin: '8901234504154', packSize: { amount: 1.5, unit: 'L' } });
    expect(asset('AST-005')).toMatchObject({ gtin: '036123450125', packSize: { amount: 12, unit: 'count' } });
    /* The letterhead and the lifestyle photography are not pack shots. */
    for (const id of ['AST-006', 'AST-008', 'AST-020']) expect(isPackagingKind(asset(id).kind), id).toBe(false);
  });

  it('as Graphic Designer (Silk Hair): the upload form refuses a pack shot with no GTIN or a wrong check digit, then stores a valid one with its pack size', async () => {
    mountPage(DamPage, '/dam?tab=intake', signIn(GRAPHIC_DESIGNER));
    fireEvent.click(await screen.findByRole('button', { name: /Upload a master/ }));
    const dialog = await screen.findByRole('dialog');
    typeIn('dam-name', 'silk-hair-repair-shampoo-300ml-packshot.png');
    pick(dialog, 'Asset type', 'Pack shot');
    expect(within(dialog).getByText(/Required for packaging artwork\. 8, 12, 13 or 14 digits/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Upload to intake' }));
    const summary = within(dialog).getByRole('alert');
    expect(summary).toHaveTextContent(/Enter the GTIN/);
    expect(summary).toHaveTextContent(/Enter the pack size/);

    typeIn('dam-gtin', '7891234000302');
    typeIn('dam-pack-size', '300');
    pick(dialog, 'Pack size unit', 'ml');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Upload to intake' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/check digit is wrong/);

    const gtin = `789123400030${gtinCheckDigit('789123400030')}`;
    typeIn('dam-gtin', gtin);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Upload to intake' }));
    await settle();
    const stored = storedRows<DamAsset>(CREATIVE_COLLECTIONS.assets).find((a) => a.name === 'silk-hair-repair-shampoo-300ml-packshot.png');
    expect(stored).toMatchObject({ kind: 'Pack shot', gtin, packSize: { amount: 300, unit: 'ml' }, status: 'Intake' });
  });

  it('as Graphic Designer: a social asset uploads with no GTIN, the fields marked optional', async () => {
    mountPage(DamPage, '/dam?tab=intake', signIn(GRAPHIC_DESIGNER));
    fireEvent.click(await screen.findByRole('button', { name: /Upload a master/ }));
    const dialog = await screen.findByRole('dialog');
    typeIn('dam-name', 'silk-hair-salon-story.png');
    pick(dialog, 'Asset type', 'Social asset');
    expect(within(dialog).getAllByText(/^Optional for this type/)).toHaveLength(2);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Upload to intake' }));
    await settle();
    const stored = storedRows<DamAsset>(CREATIVE_COLLECTIONS.assets).find((a) => a.name === 'silk-hair-salon-story.png');
    expect(stored).toMatchObject({ kind: 'Social asset' });
    expect(stored?.gtin).toBeUndefined();
    expect(stored?.packSize).toBeUndefined();
  });

  it('as Content Manager (DAM manager) on /assets: Upload asset asks for the same GTIN and pack size on a pack shot', async () => {
    mountPage(AssetLibrary, '/assets', signIn(CONTENT_LEAD));
    fireEvent.click((await screen.findAllByRole('button', { name: /Upload asset/ }))[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Filename'), { target: { value: 'brightwash-2l-packshot.png' } });
    pick(dialog, 'Brand', 'Brightwash');
    pick(dialog, 'Asset type', 'Pack shot');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Upload asset' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/Enter the GTIN/);
    const gtin = `890123450520${gtinCheckDigit('890123450520')}`;
    typeIn('dam-gtin', gtin);
    typeIn('dam-pack-size', '2');
    pick(dialog, 'Pack size unit', 'L');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Upload asset' }));
    await settle();
    const stored = storedRows<DamAsset>(CREATIVE_COLLECTIONS.assets).find((a) => a.name === 'brightwash-2l-packshot.png');
    expect(stored).toMatchObject({ kind: 'Pack shot', gtin, packSize: { amount: 2, unit: 'L' } });
  });

  it('as Brand Manager, Home Care (reads Sparkle Dish): the detail view shows the GTIN and pack size', async () => {
    const bm = byName('Brand Manager, Home Care');
    mountPage(DamPage, '/dam?tab=library&asset=AST-002', signIn(bm.id));
    const summary = await screen.findByTestId('dam-asset-summary');
    expect(summary).toHaveTextContent('GTIN8901234500750');
    expect(summary).toHaveTextContent('Pack size750 ml');
  });

  it('as Content Manager (DAM manager): the edit form holds the seeded GTIN and pack size, and the library CSV carries both', async () => {
    mountPage(DamPage, '/dam?tab=library&asset=AST-015', signIn(CONTENT_LEAD));
    const dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByLabelText('GTIN') as HTMLInputElement).value).toBe('8901234504154');
    expect((within(dialog).getByLabelText('Pack size') as HTMLInputElement).value).toBe('1.5');
    expect(within(dialog).getByRole('combobox', { name: 'Pack size unit' })).toHaveTextContent('L');
    cleanup();

    mountPage(DamPage, '/dam?tab=library', signIn(CONTENT_LEAD));
    for (const button of await screen.findAllByRole('button', { name: /Export CSV/ })) fireEvent.click(button);
    const call = exportCsv.mock.calls.find(([name]) => name === 'dam-library.csv');
    expect(call).toBeDefined();
    const rows = call![1] as Record<string, unknown>[];
    const row = rows.find((r) => String(r.Asset).startsWith('AST-015 '));
    expect(row).toMatchObject({ Type: 'Pack shot', GTIN: '8901234504154', 'Pack size': '1.5 L' });
    const letterhead = rows.find((r) => String(r.Asset).startsWith('AST-020 '));
    expect(letterhead).toMatchObject({ GTIN: '', 'Pack size': '' });
  });
});

/* ------------------------------------------------------------------ */
/* Campaign Edit budget in the display currency                        */
/* ------------------------------------------------------------------ */

const CampaignPages = () => h(Routes, null, h(Route, { path: '/campaigns/:id', element: h(CampaignDetail) }));
const storedCampaign = (id: string) => storedRows<Campaign>('campaigns').find((c) => c.id === id);
const seededCampaign = (id: string) => db.campaigns.find((c) => c.id === id) as Campaign;

describe('Campaign Edit budget: typed and shown in the display currency, held in USD', () => {
  const eur = usdPerUnit('EUR');

  it('converts between the field and the held figure; opening and saving keeps the held figure exactly', () => {
    expect(eur).not.toBe(1);
    const campaign = seededCampaign('CMP-008');
    const draft = draftFromCampaign(campaign);
    expect(draft.budget).toBe(String(Math.round(heldToShown(campaign.budgetAllocation, HELD_CURRENCY))));
    expect(draft.budget).toBe(budgetFieldText(campaign.budgetAllocation));
    expect(heldBudgetOf(draft)).toBe(campaign.budgetAllocation);
    expect(heldBudgetOf({ budget: '100000' })).toBe(Math.round(100000 * eur));
    expect(heldBudgetOf({ budget: '1e5' })).toBeNull();
    /* The single-amount ceiling is held (USD): €9.5m is above $10m once converted. */
    expect(validateCampaignDraft({ ...draft, budget: '9500000' }).join(' ')).toMatch(/No single amount above/);
    expect(validateCampaignDraft({ ...draft, budget: '9000000' }).join(' ')).not.toMatch(/No single amount above/);
  });

  it('as Campaign Manager (STK-007): the Edit field reads in euros; €240,000 is held as USD and goes to the CMO above the USD threshold', async () => {
    const before = seededCampaign('CMP-008');
    expect(before.status).toBe('Approved');
    localStorage.setItem('marcomm-user', CAMPAIGN_MANAGER);
    mountPage(CampaignPages, '/campaigns/CMP-008', 'Campaign Manager');
    fireEvent.click(screen.getByRole('button', { name: /^Edit$/ }));
    const field = screen.getByLabelText(amountFieldLabel('Budget allocation')) as HTMLInputElement;
    expect(amountFieldLabel('Budget allocation')).toBe(`Budget allocation (${currencySymbol()})`);
    expect(currencySymbol()).toBe('€');
    expect(field.value).toBe(budgetFieldText(before.budgetAllocation));
    expect(screen.getByText('A whole amount of 0 or more, in €.')).toBeInTheDocument();

    /* €240,000 is under 250,000 as typed, but $257,040 held: the CMO threshold is read in USD. */
    expect(240000).toBeLessThan(CMO_APPROVAL_THRESHOLD_USD);
    const held = Math.round(240000 * eur);
    expect(held).toBeGreaterThan(CMO_APPROVAL_THRESHOLD_USD);
    fireEvent.change(field, { target: { value: '240000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const stored = storedCampaign('CMP-008');
    expect(stored?.budgetAllocation).toBe(before.budgetAllocation);
    expect(stored?.pendingChange).toMatchObject({ values: { budgetAllocation: held }, approverRole: 'CMO' });
    expect(screen.getByTestId('campaign-reapproval').textContent).toMatch(/above the CMO threshold/);
  });

  it('as Campaign Manager (STK-007): saving the Edit dialog untouched leaves the held budget exactly as it was', async () => {
    const before = seededCampaign('CMP-008');
    localStorage.setItem('marcomm-user', CAMPAIGN_MANAGER);
    mountPage(CampaignPages, '/campaigns/CMP-008', 'Campaign Manager');
    fireEvent.click(screen.getByRole('button', { name: /^Edit$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(storedCampaign('CMP-008')).toBeDefined());
    expect(storedCampaign('CMP-008')?.budgetAllocation).toBe(before.budgetAllocation);
    expect(storedCampaign('CMP-008')?.pendingChange).toBeUndefined();
  });
});

/* ------------------------------------------------------------------ */
/* LRN-004 and R19: Brightwash playbook by the Home Care Brand Manager */
/* ------------------------------------------------------------------ */

describe('LRN-004 with R19: the Home Care Brand Manager drafts a Brightwash playbook that waits on the VP of Brand', () => {
  const bm = byName('Brand Manager, Home Care');
  const vp = byName('VP of Brand');
  const BW = brandId('Brightwash');

  it('R19 seats Brightwash on the Home Care Brand Manager', () => {
    expect(bm.role).toBe('Brand Manager');
    expect(bm.brandIds).toContain(BW);
  });

  it('as Brand Manager, Home Care: New playbook offers Brightwash; the saved draft waits on the VP of Brand, who is told', async () => {
    localStorage.setItem('marcomm-user', bm.id);
    mountPage(LearningPage, '/learning?tab=playbooks', bm.role as AppRole);
    fireEvent.click(await screen.findByRole('button', { name: /New playbook/ }));
    const dialog = await screen.findByRole('dialog');
    const brand = within(dialog).getByLabelText('Brand');
    fireEvent.keyDown(brand, { key: 'Enter' });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toContain('Brightwash');
    fireEvent.click(screen.getByRole('option', { name: 'Brightwash' }));
    fireEvent.change(within(dialog).getByLabelText(/^Title/), { target: { value: 'Brightwash colour care multi-pack playbook' } });
    fireEvent.change(within(dialog).getByLabelText(/^What this plan is for/), { target: { value: 'Run the colour care multi-pack again in the UK.' } });
    fireEvent.click(within(dialog).getAllByRole('checkbox')[0]);
    fireEvent.change(within(dialog).getByLabelText(/^Steps, one per line/), { target: { value: 'Book the multi-pack bays early.' } });
    expect(dialog).toHaveTextContent(`becomes the current version once ${vp.name} approves it`);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save draft' }));
    await settle();
    const stored = storedRows<Playbook>(LEARNING_COLLECTIONS.playbooks).find((p) => p.versions[0]?.title === 'Brightwash colour care multi-pack playbook');
    expect(stored?.brandId).toBe(BW);
    expect(stored?.versions[0]).toMatchObject({ status: 'Draft', approverStakeholderId: vp.id, savedBy: bm.id });
    const ask = storedRows<Notification>('notifications').find((n) => n.id.startsWith('NTF-LRN-PBK-ASK-') && n.message.includes('Brightwash colour care multi-pack playbook'));
    expect(ask?.recipientStakeholderId).toBe(vp.id);
    const titleButton = await screen.findByRole('button', { name: 'Brightwash colour care multi-pack playbook' });
    expect(titleButton.closest('tr')).toHaveTextContent('Awaiting approval');
  });
});
