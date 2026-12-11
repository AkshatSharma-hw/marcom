/**
 * Unverified checks U-32 to U-38 (Coverage appendix, Table C) on Meridian (cpg). Each test
 * runs the row's "How to check" as its persona, or records the product decision taken:
 *  - U-32 Decided: delivery success is below target on purpose (one failed publish, retried).
 *  - U-33 Decided: no live search connector; DXP-007 seeds a simulated Search Console and rank
 *    tracker export that the SEO Manager's search tiles read, labelled as simulated.
 *  - U-34 Fixed: an approval notice opens Approvals focused on that approval.
 *  - U-35 Fixed: a Visual Merchandiser's own upload stays in their library; lapsed rights expire it.
 *  - U-36 Decided: no "Design source link" on upload; the data guide holds no such field.
 *  - U-37 Verified: both business-unit Brand Managers upload, request localization, confirm a retirement.
 *  - U-38 Verified: the Platform Admin has no Reforecast, Archive or finance rule controls.
 */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), message: vi.fn(), warning: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts, Toaster: () => null }));

import { TooltipProvider } from '@/components/ui/tooltip';
import { dataGuideDepartment } from '@/data/companies/cpg/data-guide';
import { routablePeople } from '@/data/enterprise/access';
import { canReforecast } from '@/data/enterprise/budgetBook';
import { CREATIVE_COLLECTIONS } from '@/data/enterprise/channelCreative';
import { DAM_COLLECTIONS, getDamSeed, requestRetirement, type RetirementRecord } from '@/data/enterprise/dam';
import { DELIVERY_TARGET, deliverySuccess, deliveryWindowNote, getDxpSeed, searchDataOf } from '@/data/enterprise/dxp';
import { feedsOfModule } from '@/data/enterprise/externalSources';
import { TOOL_IDS } from '@/data/enterprise/externalSources/types';
import { canEditRules } from '@/data/enterprise/finance';
import { managesLocalization } from '@/data/enterprise/localization';
import { getPackDB } from '@/data/seed';
import type { AppRole, ContentVersion, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { noticeRoute } from '@/lib/notify';
import { RoleProvider } from '@/lib/rbac';
import { ScopeProvider } from '@/lib/ScopeProvider';
import ApprovalDetail from '@/pages/ApprovalDetail';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import AssetLibrary from '@/pages/AssetLibrary';
import BudgetPage from '@/pages/BudgetPage';
import ContentDetail from '@/pages/ContentDetail';
import DamPage from '@/pages/DamPage';
import DxpPage from '@/pages/DxpPage';
import FinancePage from '@/pages/FinancePage';
import LocalizationPage from '@/pages/LocalizationPage';
import { DataProvider } from '@/store/DataProvider';
import { installPageStubs, storeRows, storedRows } from './sweep/orgMount';

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const person = (id: string) => {
  const found = people.find((p) => p.id === id);
  if (!found) throw new Error(`No ${id} on ${PACK}`);
  return found;
};

const CONTENT_LEAD = 'STK-002';
const PLATFORM_ADMIN = 'STK-011';
const CHIEF_EXECUTIVE = 'STK-005';
const CMO = 'STK-001';
const CAMPAIGN_MANAGER = 'STK-007';
const SEO_MANAGER = 'STK-O24';
const VISUAL_MERCHANDISER = 'STK-O07';
const GRAPHIC_DESIGNER = 'STK-O19';
const BM_BPC = 'STK-G08';
const BM_HOME_CARE = 'STK-G09';

/** Signs in as one person (role and identity), then mounts a page at a path under its route pattern. */
function mountAs(Page: ComponentType, path: string, userId: string, pattern = path.split('?')[0], brandId?: string) {
  localStorage.setItem('marcomm-scope', JSON.stringify(brandId ? { brandId } : {}));
  localStorage.setItem('marcomm-user', userId);
  localStorage.setItem('marcomm-role', person(userId).role);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <RoleProvider>
        <ScopeProvider>
          <DataProvider>
            <TooltipProvider>
              <Routes>
                <Route path={pattern} element={<Page />} />
              </Routes>
            </TooltipProvider>
          </DataProvider>
        </ScopeProvider>
      </RoleProvider>
    </MemoryRouter>,
  );
}

const settle = async (ms = 400) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
};
const live = (name: RegExp): HTMLElement[] =>
  screen.queryAllByRole('button', { name }).filter((el) => !(el as HTMLButtonElement).disabled);
const bellOf = (id: string) => storedRows<Notification>('notifications').filter((n) => n.recipientStakeholderId === id);
const lastToast = () => toasts.success.mock.calls.at(-1)?.[0];

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
  toasts.success.mockClear();
  toasts.error.mockClear();
});
afterEach(() => cleanup());

/** Uploads one asset from the asset library dialog, on the first brand the person may pick. */
async function uploadInLibrary(filename: string, rightsExpiry?: string): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: /Upload asset/ }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Filename'), { target: { value: filename } });
  fireEvent.keyDown(within(dialog).getByRole('combobox', { name: 'Brand' }), { key: 'ArrowDown' });
  fireEvent.click(screen.getAllByRole('option')[0]);
  /* DAM-005 (merged): the asset type is chosen on upload, never defaulted. */
  fireEvent.keyDown(within(dialog).getByRole('combobox', { name: 'Asset type' }), { key: 'ArrowDown' });
  fireEvent.click(screen.getAllByRole('option')[0]);
  if (rightsExpiry) fireEvent.change(within(dialog).getByLabelText(/Rights expiry/), { target: { value: rightsExpiry } });
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Upload asset' }));
}
const libraryRow = (filename: string) => screen.queryByText(filename)?.closest('tr') ?? null;

describe('U-32 / U-33: headless content delivery and SEO sources (decisions)', () => {
  it('runs on Meridian', () => {
    expect(activeDemoPackId()).toBe(PACK);
  });

  it('U-32: the seed holds one failed publish (both channels) and its retry, so delivery reads 10 of 12, below the 95% target', () => {
    const { deliveries } = getDxpSeed(PACK);
    expect(deliverySuccess(deliveries)).toEqual({ calls: 12, delivered: 10, rate: 10 / 12 });
    expect(DELIVERY_TARGET).toBe(0.95);
    expect(deliveryWindowNote(deliveries)).toBe('10 of 12 calls, last call Oct 24');
    /* Every failure is the newest entry's publish, retried 35 minutes later and delivered. */
    const failed = deliveries.filter((d) => d.outcome !== 'Delivered');
    expect(failed.map((d) => d.entryId)).toEqual(['CNT-001', 'CNT-001']);
    const retry = deliveries.filter((d) => d.entryId === 'CNT-001' && d.at > failed[0].at);
    expect(retry.map((d) => d.outcome)).toEqual(['Delivered', 'Delivered']);
  });

  it('U-32: as SEO Manager (Sparkle Dish and Silk Hair), the tile reads 75.0%, 6 of 8 calls, against 95.0%: the failed Sparkle Dish publish', async () => {
    const { deliveries } = getDxpSeed(PACK);
    const brandOf = new Map(db.contents.map((c) => [c.id, c.brandId]));
    const mine = deliveries.filter((d) => ['BRD-001', 'BRD-005'].includes(brandOf.get(d.entryId) ?? ''));
    expect(deliverySuccess(mine)).toEqual({ calls: 8, delivered: 6, rate: 0.75 });
    mountAs(DxpPage, '/dxp', SEO_MANAGER);
    await settle();
    const tile = screen.getAllByTestId('governed-tile').find((t) => t.textContent?.includes('Delivery success'));
    expect(tile?.textContent).toContain('75.0%');
    expect(tile?.textContent).toContain('target 95.0%');
    expect(tile?.textContent).toContain('6 of 8 calls, last call Oct 24');
    expect(tile?.textContent).toContain('Off track');
  });

  it('U-33: DXP-007 seeds simulated Search Console and rank data for the SEO tiles; no live search tool or feed is added', async () => {
    /* No connector: the outside-data feeds and the tool list are unchanged. */
    expect(feedsOfModule('M6.2', PACK).map((f) => f.tool).sort()).toEqual(['delivery-endpoints', 'web-analytics']);
    for (const tool of TOOL_IDS) expect(tool).not.toMatch(/search|rank|crawl|seo/i);
    /* DXP-007: a seeded export, labelled simulated, with pages and tracked queries. */
    const search = searchDataOf(PACK)!;
    expect(search.sourceLabel).toMatch(/^Search Console and rank tracker export \(simulated\)/);
    expect(search.pages.length).toBeGreaterThan(0);
    expect(search.queries.length).toBeGreaterThan(0);
    mountAs(DxpPage, '/dxp?tab=seo', SEO_MANAGER);
    await settle();
    expect(document.body.textContent).toMatch(/Core Web Vitals/);
    cleanup();
    mountAs(DxpPage, '/dxp', SEO_MANAGER);
    await settle();
    const tiles = screen.getAllByTestId('governed-tile').map((t) => t.textContent ?? '');
    expect(tiles.some((t) => t.includes('Organic sessions'))).toBe(true);
  });
});

describe('U-34: the "APR-023 expired unactioned" notice opens that approval (fixed)', () => {
  const notice = db.notifications.find((n) => n.id === 'NTF-015') as Notification;

  it('APR-023 is the Refill pouch pre-launch email approval, expired, and the Content Lead holds the notice', () => {
    expect(db.approvals.find((a) => a.id === 'APR-023')).toMatchObject({ subjectEntity: 'Content', subjectId: 'CNT-017', status: 'Expired' });
    expect(notice).toMatchObject({ recipientStakeholderId: CONTENT_LEAD, subjectEntity: 'Approval', subjectId: 'APR-023' });
  });

  it('the bell link focuses APR-023 on Approvals, which says it expired and offers its record', async () => {
    const path = noticeRoute(notice, 'Content Manager');
    expect(path).toBe('/approvals?focus=APR-023');
    mountAs(ApprovalsInbox, path as string, CONTENT_LEAD);
    await settle();
    expect(screen.getByText('Approval APR-023 has already been decided (Expired), so it is no longer in a pending queue.')).toBeInTheDocument();
    const open = screen.getAllByRole('link').find((l) => l.getAttribute('href') === '/approvals/APR-023');
    expect(open?.textContent).toContain('Refill pouch pre-launch email');
  });

  it('the record opens for the Content Lead', async () => {
    mountAs(ApprovalDetail, '/approvals/APR-023', CONTENT_LEAD, '/approvals/:id');
    await settle();
    expect(document.body.textContent).toContain('Refill pouch pre-launch email');
    expect(document.body.textContent).not.toMatch(/not available|restricted/i);
  });
});

describe('U-35: Visual Merchandiser, India: own upload stays in view (fixed); lapsed rights expire it on their own', () => {
  const FILE = 'vm-endcap-india.jpg';

  it('the upload stays in the Visual Merchandiser\'s own library (it vanished before), held in intake with Catalog', async () => {
    mountAs(AssetLibrary, '/assets', VISUAL_MERCHANDISER);
    await screen.findByRole('heading', { name: 'Asset library' }, { timeout: 5000 });
    await uploadInLibrary(FILE, '2027-03-01');
    expect(lastToast()).toBe('Asset uploaded — pending cataloging');
    const row = libraryRow(FILE);
    expect(row?.textContent).toContain('Uploaded');
    expect(within(row as HTMLElement).getByRole('link', { name: 'Catalog' }).getAttribute('href')).toMatch(/^\/dam\?tab=intake&asset=AST-/);
    expect(storedRows<{ id: string; uploadedByStakeholderId?: string; name: string }>(CREATIVE_COLLECTIONS.assets).find((a) => a.name === FILE))
      .toMatchObject({ uploadedByStakeholderId: VISUAL_MERCHANDISER });
  });

  it('once approved with lapsed rights it reads Expired by itself, so Mark expired is not offered; the merchandiser reads it as hidden', async () => {
    mountAs(AssetLibrary, '/assets', VISUAL_MERCHANDISER);
    await screen.findByRole('heading', { name: 'Asset library' }, { timeout: 5000 });
    await uploadInLibrary(FILE, '2027-03-01');
    const register = storedRows<{ id: string; name: string }>(CREATIVE_COLLECTIONS.assets);
    const mine = register.find((a) => a.name === FILE) as { id: string };
    const cards = storedRows<{ id: string }>('assets');
    cleanup();
    /* The approval as in vm_a.mjs, then the rights window closes on Oct 20. */
    storeRows(CREATIVE_COLLECTIONS.assets, register.map((a) => (a.id === mine.id ? { ...a, status: 'Approved', expiryDate: '2026-10-20' } : a)));
    storeRows('assets', cards.map((c) => (c.id === mine.id ? { ...c, rightsExpiry: '2026-10-20' } : c)));

    /* The library hides lapsed assets from a role that does not see them (ASSET-006), and says so. */
    mountAs(AssetLibrary, '/assets', VISUAL_MERCHANDISER);
    await screen.findByRole('heading', { name: 'Asset library' }, { timeout: 5000 });
    expect(libraryRow(FILE)).toBeNull();
    expect(screen.getByTestId('assets-hidden-note').textContent).toMatch(/1 expired or retired asset hidden/);
    cleanup();

    /* ASSET-004: the register's status follows the recorded expiry, so the DAM manager (who
       sees lapsed assets) already reads it Expired. Nothing is left to mark, so no button. */
    mountAs(AssetLibrary, '/assets', CONTENT_LEAD, '/assets', 'BRD-001');
    await screen.findByRole('heading', { name: 'Asset library' }, { timeout: 5000 });
    const row = libraryRow(FILE) as HTMLElement;
    expect(row.textContent).toContain('Expired');
    expect(row.textContent).toContain('Oct 20, 2026');
    expect(row.textContent).toContain('Rights expired');
    expect(within(row).queryByRole('button', { name: 'Mark expired' })).toBeNull();
    expect(within(row).queryByRole('button', { name: 'Mark in use' })).toBeNull();
  });
});

describe('U-36: no "Design source link" on upload (decision)', () => {
  it('the data guide lists no brand kit, print spec or design source field', () => {
    const text = JSON.stringify(dataGuideDepartment);
    expect(text).not.toMatch(/brand kit|print spec|design source|figma/i);
  });

  it('as Graphic Designer, the DAM upload form asks for the register fields and no design source link', async () => {
    mountAs(DamPage, '/dam', GRAPHIC_DESIGNER);
    await settle();
    fireEvent.click(screen.getAllByRole('button', { name: /Upload a master/ })[0]);
    const dialog = await screen.findByRole('dialog');
    for (const label of ['File name', 'Usage rights', 'Expiry date']) expect(within(dialog).getByLabelText(label)).toBeInTheDocument();
    expect(dialog.textContent).not.toMatch(/design source|figma/i);
  });
});

describe('U-37: the business-unit Brand Managers upload, request localization and confirm a retirement', () => {
  const CASES = [
    { who: BM_HOME_CARE, brandId: 'BRD-001', file: 'bm-hc-shelf-strip.jpg', contentId: 'CNT-001', assetId: 'AST-001', campaignId: 'CMP-001' },
    { who: BM_BPC, brandId: 'BRD-005', file: 'bm-bpc-salon-poster.jpg', contentId: 'CNT-012', assetId: 'AST-011', campaignId: 'CMP-006' },
  ] as const;

  for (const c of CASES) {
    describe(person(c.who).name, () => {
      it('uploads in the asset library: toast, held in intake with Catalog, nobody notified before it is submitted', async () => {
        mountAs(AssetLibrary, '/assets', c.who);
        await screen.findByRole('heading', { name: 'Asset library' }, { timeout: 5000 });
        await uploadInLibrary(c.file);
        expect(lastToast()).toBe('Asset uploaded — pending cataloging');
        const row = libraryRow(c.file) as HTMLElement;
        expect(row.textContent).toContain('Uploaded');
        expect(within(row).getByRole('link', { name: 'Catalog' }).getAttribute('href')).toMatch(/^\/dam\?tab=intake&asset=AST-/);
        expect(storedRows<Notification>('notifications')).toEqual([]);
      });

      it('requests localization on its own campaign\'s content: a proposed draft, a toast, and the content owner told', async () => {
        const content = db.contents.find((x) => x.id === c.contentId);
        expect(db.campaigns.find((x) => x.id === content?.campaignId)?.ownerStakeholderId).toBe(c.who);
        /* The Localization page's request is the Content Lead's: the Brand Manager reviews there. */
        expect(managesLocalization('Brand Manager')).toBe(false);
        mountAs(ContentDetail, `/content/${c.contentId}`, c.who, '/content/:id');
        await settle();
        fireEvent.click(screen.getAllByRole('button', { name: /Request localization/ })[0]);
        const dialog = within(screen.getByRole('dialog'));
        fireEvent.keyDown(dialog.getByRole('combobox', { name: 'Target locale' }), { key: 'ArrowDown' });
        fireEvent.click(screen.getAllByRole('option')[0]);
        fireEvent.keyDown(dialog.getByRole('combobox', { name: 'Target region' }), { key: 'ArrowDown' });
        fireEvent.click(screen.getByRole('option', { name: /India/ }));
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Create localization draft' }));
        expect(lastToast()).toMatch(/^Localization draft V[\d.]+ proposed in /);
        const made = storedRows<ContentVersion>('contentVersions').find((v) => v.contentId === c.contentId && v.provenance?.source === 'localization');
        expect(made?.proposal).toMatchObject({ state: 'Proposed', proposedByStakeholderId: c.who });
        expect(bellOf(CAMPAIGN_MANAGER).some((n) => n.id.startsWith(`NTF-version-added-${c.contentId}-`))).toBe(true);
      });

      it('confirms a retirement waiting on it on Asset operations > Retirement: toast, and the asset retires', async () => {
        const waiting = {
          ...requestRetirement({ id: c.assetId }, db.campaigns.filter((x) => x.id === c.campaignId), {
            reason: 'Manual', detail: 'Superseded by the new master', actorId: CONTENT_LEAD,
          }),
          id: 'RET-901',
        } as RetirementRecord;
        expect(waiting.confirmations.map((x) => x.ownerStakeholderId)).toEqual([c.who]);
        storeRows(DAM_COLLECTIONS.retirements, [waiting, ...getDamSeed(PACK).retirements]);
        mountAs(DamPage, '/dam?tab=retirement', c.who);
        fireEvent.click(await screen.findByRole('button', { name: `Confirm ${c.assetId} for ${c.campaignId}` }));
        expect(lastToast()).toBe(`${c.campaignId}: confirmed`);
        await waitFor(() => expect(storedRows<RetirementRecord>(DAM_COLLECTIONS.retirements).find((r) => r.id === 'RET-901')?.state).toBe('Retired'));
        expect(storedRows<{ id: string; status: string }>(CREATIVE_COLLECTIONS.assets).find((a) => a.id === c.assetId)?.status).toBe('Retired');
      });
    });
  }

  it('the Localization page offers the Brand Managers no New translation request', async () => {
    for (const who of [BM_HOME_CARE, BM_BPC]) {
      mountAs(LocalizationPage, '/localization', who);
      await settle();
      expect(live(/New translation request/)).toEqual([]);
      cleanup();
    }
  });
});

describe('U-38: Marketing Technology Admin reads the M2 pages, as XC-020 says', () => {
  it('holds no Reforecast and no finance rule right', () => {
    expect(person(PLATFORM_ADMIN).role).toBe('Platform Admin');
    expect(canReforecast('Platform Admin')).toBe(false);
    expect(canEditRules('Platform Admin')).toBe(false);
  });

  it('Budget: no Reforecast for the Admin; the CMO has it', async () => {
    mountAs(BudgetPage, '/budget', PLATFORM_ADMIN);
    await settle(700);
    expect(screen.getAllByRole('heading').length).toBeGreaterThan(0);
    expect(live(/Reforecast/)).toEqual([]);
    cleanup();
    mountAs(BudgetPage, '/budget', CMO);
    await waitFor(() => expect(live(/Reforecast/).length).toBeGreaterThan(0), { timeout: 5000 });
  });

  it('Budget governance > Reallocation rules: no Add rule, Edit or Turn off for the Admin; the Chief Executive has them', async () => {
    mountAs(FinancePage, '/finance?tab=reallocation', PLATFORM_ADMIN);
    await settle();
    expect(screen.getByText('Reallocation rules')).toBeInTheDocument();
    for (const name of [/^Add rule/, /^Edit /, /^Turn (off|on) /]) expect(live(name)).toEqual([]);
    cleanup();
    mountAs(FinancePage, '/finance?tab=reallocation', CHIEF_EXECUTIVE);
    await settle();
    for (const name of [/Add rule/, /^Edit /, /^Turn (off|on) /]) expect(live(name).length).toBeGreaterThan(0);
  });

  it('Asset operations and Asset library: no upload, retire, confirm, archive or expire for the Admin', async () => {
    mountAs(DamPage, '/dam?tab=retirement', PLATFORM_ADMIN);
    await settle();
    for (const name of [/^Upload a master/, /^Retire/, /^Confirm retirement/]) expect(live(name)).toEqual([]);
    cleanup();
    mountAs(AssetLibrary, '/assets', PLATFORM_ADMIN);
    await screen.findByRole('heading', { name: 'Asset library' }, { timeout: 5000 });
    for (const name of [/^Upload asset/, /^Archive/, /^Mark expired/, /^Catalog/]) expect(live(name)).toEqual([]);
  });
});
