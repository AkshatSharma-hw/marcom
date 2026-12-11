/**
 * Unverified checks U-28 to U-31 (Coverage appendix, Table C) on Meridian (cpg).
 *  - U-28: the Chief Executive requests changes on the escalated APR-011: where it goes and
 *    who is told.
 *  - U-29: a Copywriter granted Sparkle Dish and the Add concept rule (CRE-003).
 *  - U-30: Brand Manager, Home Care's campaign KPI picker (CAMP-004): own brand and shared
 *    KPIs only, so no "another brand" mask is needed.
 *  - U-31: a page title saved on a Published entry goes live with the next published
 *    revision and is served by the delivery API.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { ACCESS_COLLECTIONS, routablePeople, seedGrants } from '@/data/enterprise/access';
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, type ContentEntry } from '@/data/enterprise/channelCreative';
import { BRIEF_COLLECTIONS, canWorkOnConcepts, getCreativeSeed } from '@/data/enterprise/creative';
import { DXP_COLLECTIONS, PUBLISHED_SAVE_NOTE, deliveryResponse, publishWrites, type LiveVersion } from '@/data/enterprise/dxp';
import { getPackDB } from '@/data/seed';
import type { Approval, AppRole, Campaign, Notification } from '@/data/types';
import { campaignKpiMeasures } from '@/data/enterprise';
import { campaignKpiOptions } from '@/lib/campaignForm';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import CampaignList from '@/pages/CampaignList';
import CreativePage from '@/pages/CreativePage';
import DxpPage from '@/pages/DxpPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), message: vi.fn(), warning: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts, Toaster: () => null }));

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const person = (id: string) => people.find((p) => p.id === id) as (typeof people)[number];

const CEO = 'STK-005';
const CMO = 'STK-001';
const CAMPAIGN_MANAGER = 'STK-007';
const COPYWRITER = 'STK-O18';
const GRAPHIC_DESIGNER = 'STK-O19';
const BM_HOME = 'STK-G09';
const CONTENT_LEAD = 'STK-002';
const SEO_SPECIALIST = 'STK-O25';
const SPARKLE = 'BRD-001';

const mountAs = (Page: () => ReactElement | null, path: string, userId: string) => {
  localStorage.setItem('marcomm-scope', JSON.stringify({}));
  localStorage.setItem('marcomm-user', userId);
  return mountPage(Page as never, path, person(userId).role as AppRole);
};
const successTexts = () => toasts.success.mock.calls.map((c) => String(c[0]));

beforeAll(() => installPageStubs());
beforeEach(() => {
  localStorage.clear();
  Object.values(toasts).forEach((fn) => fn.mockClear());
});
afterEach(() => cleanup());

/* ------------------------------------------------------------------ */
/* U-28                                                                */
/* ------------------------------------------------------------------ */

describe('U-28: the Chief Executive requests changes on an escalated item', () => {
  it('APR-011 needs a comment, goes back to Planned, and the campaign owner and the CMO it was escalated from are told', async () => {
    storeRows('notifications', db.notifications);
    mountAs(ApprovalsInbox, '/approvals', CEO);
    fireEvent.click(await screen.findByRole('button', { name: /Request changes/ }, { timeout: 4000 }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('This approval was escalated, so the decision needs a comment.');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Tighten the go-live date and budget split first' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Request changes' }));

    const approval = storedRows<Approval>('approvals').find((a) => a.id === 'APR-011');
    expect(approval?.status).toBe('Changes Requested');
    expect(approval?.comment).toMatch(/Tighten the go-live date and budget split first$/);
    expect(storedRows<Campaign>('campaigns').find((c) => c.id === 'CMP-002')?.status).toBe('Planned');
    /* The toast reads as a sentence (it read "Requested changes on — ..."). */
    expect(successTexts()).toContain('Requested changes — Glow Pure Lightweight Serum Launch — India moved to Planned');
    const told = storedRows<Notification>('notifications').filter((n) => n.id.startsWith('NTF-GOV-DEC-APR-011-'));
    expect(Object.fromEntries(told.map((n) => [n.recipientStakeholderId, n.message]))).toEqual({
      [CAMPAIGN_MANAGER]: 'CMP-002 Glow Pure Lightweight Serum Launch — India go-live was sent back by the Chief Executive: Tighten the go-live date and budget split first.',
      [CMO]: 'Chief Executive requested changes on CMP-002 go-live (escalated from you): Tighten the go-live date and budget split first.',
    });
    expect(await screen.findByText(/Nothing is assigned to Chief Executive, Meridian Consumer Group/)).toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/* U-29                                                                */
/* ------------------------------------------------------------------ */

describe('U-29: the Copywriter and the Graphic Designer granted Sparkle Dish, and Add concept on a Sparkle Dish brief', () => {
  /* BRF-009 is made at runtime on Silk Hair; the seeded Sparkle Dish brief at concept stage is BRF-001. */
  const brief = getCreativeSeed(PACK).briefs.find((b) => b.id === 'BRF-001')!;
  const grantSparkle = (userId: string) =>
    storeRows(ACCESS_COLLECTIONS.grants, [
      ...seedGrants(PACK),
      { id: `GRT-U29-${userId}`, userId, level: 'Brand', scopeId: SPARKLE, status: 'Active', source: 'Demo overlay' },
    ]);
  /* The concept board's picker names the open brief: a brief the reader cannot hold is not offered. */
  const onBrief = () => screen.queryAllByText(new RegExp(brief.title)).length > 0;
  const addConcept = () => screen.queryAllByRole('button', { name: /Add concept/ });

  it('the rule: the Copywriter (creative VCES) works concepts on any brand it holds; the Graphic Designer (creative V) only on a brief assigned to it', () => {
    expect(brief.brandId).toBe(SPARKLE);
    const copywriter = { role: 'Copywriter' as AppRole, brandIds: [SPARKLE], agencyCampaignIds: null, id: COPYWRITER };
    const designer = { role: 'Graphic Designer' as AppRole, brandIds: [SPARKLE], agencyCampaignIds: null, id: GRAPHIC_DESIGNER };
    expect(canWorkOnConcepts(copywriter, brief)).toBe(true);
    expect(canWorkOnConcepts({ ...copywriter, brandIds: ['BRD-005'] }, brief)).toBe(false);
    expect(canWorkOnConcepts(designer, brief)).toBe(false);
    expect(canWorkOnConcepts(designer, { ...brief, assigneeStakeholderId: GRAPHIC_DESIGNER })).toBe(true);
  });

  it('as the Silk Hair-only Copywriter, BRF-001 is not offered; granted Sparkle Dish, it opens BRF-001 with Add concept', async () => {
    mountAs(CreativePage, '/creative?tab=concepts&brief=BRF-001', COPYWRITER);
    await screen.findAllByRole('tab', {}, { timeout: 4000 });
    expect(onBrief()).toBe(false);
    cleanup();

    grantSparkle(COPYWRITER);
    mountAs(CreativePage, '/creative?tab=concepts&brief=BRF-001', COPYWRITER);
    await waitFor(() => expect(onBrief()).toBe(true), { timeout: 4000 });
    expect(addConcept().length).toBeGreaterThan(0);
  });

  it('granted Sparkle Dish, the Graphic Designer opens BRF-001 with no Add concept until the brief is assigned to it', async () => {
    grantSparkle(GRAPHIC_DESIGNER);
    mountAs(CreativePage, '/creative?tab=concepts&brief=BRF-001', GRAPHIC_DESIGNER);
    await waitFor(() => expect(onBrief()).toBe(true), { timeout: 4000 });
    expect(addConcept()).toHaveLength(0);
    cleanup();

    storeRows(BRIEF_COLLECTIONS.briefs, getCreativeSeed(PACK).briefs.map((b) => (b.id === 'BRF-001' ? { ...b, assigneeStakeholderId: GRAPHIC_DESIGNER } : b)));
    mountAs(CreativePage, '/creative?tab=concepts&brief=BRF-001', GRAPHIC_DESIGNER);
    await waitFor(() => expect(addConcept().length).toBeGreaterThan(0), { timeout: 4000 });
  });
});

/* ------------------------------------------------------------------ */
/* U-30                                                                */
/* ------------------------------------------------------------------ */

describe('U-30: the New campaign KPI picker for Brand Manager, Home Care', () => {
  const brandOfKpi = (kpiId: string): string | undefined => {
    const kpi = db.kpis.find((k) => k.id === kpiId);
    if (!kpi) return undefined;
    if (kpi.attachedTo.campaignId) return db.campaigns.find((c) => c.id === kpi.attachedTo.campaignId)?.brandId;
    if (kpi.attachedTo.strategyId) return db.strategies.find((s) => s.id === kpi.attachedTo.strategyId)?.planBrandId;
    return undefined;
  };

  it('decided (CAMP-004): only shared and Sparkle Dish KPIs are offered, so no other brand\'s KPI is listed, masked or named', () => {
    const options = campaignKpiOptions(db.kpis, SPARKLE, db.campaigns, db.strategies, [], campaignKpiMeasures(SPARKLE));
    expect(options.length).toBeGreaterThan(0);
    for (const kpi of options) expect([undefined, SPARKLE]).toContain(brandOfKpi(kpi.id));
    const otherBrands = db.kpis.filter((k) => { const b = brandOfKpi(k.id); return b !== undefined && b !== SPARKLE; });
    expect(otherBrands.length).toBeGreaterThan(0);
    for (const kpi of otherBrands) expect(options.map((o) => o.id)).not.toContain(kpi.id);
  });

  it('on /campaigns, New campaign lists those KPIs by name and none reads "another brand"', async () => {
    mountAs(CampaignList, '/campaigns', BM_HOME);
    fireEvent.click(await screen.findByRole('button', { name: /New campaign/ }, { timeout: 4000 }));
    const dialog = screen.getByRole('dialog');
    const label = within(dialog).getByText('KPIs');
    const box = label.parentElement as HTMLElement;
    const names = [...box.querySelectorAll('label')].map((l) => l.textContent ?? '');
    expect(names.length).toBeGreaterThan(0);
    expect(dialog.textContent).not.toMatch(/another brand/i);
    const offered = campaignKpiOptions(db.kpis, SPARKLE, db.campaigns, db.strategies, [], campaignKpiMeasures(SPARKLE));
    for (const kpi of offered) expect(names.some((n) => n.startsWith(kpi.name))).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* U-31                                                                */
/* ------------------------------------------------------------------ */

describe('U-31: a page title saved on a Published entry reaches the live page with the next published revision', () => {
  const NEW_TITLE = 'Silk Hair repair routine: salon care at home';
  const entryNow = (id: string) => storedRows<ContentEntry>(CREATIVE_COLLECTIONS.entries).find((e) => e.id === id) as ContentEntry;
  const liveNow = (id: string) => storedRows<LiveVersion>(DXP_COLLECTIONS.liveVersions).find((l) => l.id === id);

  it('the rule: publishWrites snapshots the page title, and the API serves the live one', () => {
    const entry = getChannelCreativeSeed(PACK).entries.find((e) => e.id === 'CNT-012') as ContentEntry;
    const writes = publishWrites({
      entry: { ...entry, state: 'Approved' }, live: undefined, deliveries: [], notifications: [], contents: [], domains: [],
      failNext: false, actorId: CONTENT_LEAD, editorId: CONTENT_LEAD, page: { seoTitle: NEW_TITLE },
    });
    expect(writes.live?.pageTitle).toBe(NEW_TITLE);
    expect(JSON.parse(deliveryResponse(entry.id, writes.live ?? undefined, 'web', 'www.x.example').body).pageTitle).toBe(NEW_TITLE);
    /* An empty page title falls back to the entry title, as on the page. */
    const plain = publishWrites({
      entry: { ...entry, state: 'Approved' }, live: undefined, deliveries: [], notifications: [], contents: [], domains: [],
      failNext: false, actorId: CONTENT_LEAD, editorId: CONTENT_LEAD, page: { seoTitle: '' },
    });
    expect(plain.live?.pageTitle).toBe(entry.fields.title);
  });

  it('the SEO Specialist saves the title on live CNT-012 ("goes live with the next published revision"); after review the Content Lead publishes v2 and Delivery serves the new title', async () => {
    mountAs(DxpPage, '/dxp?tab=entries&entry=CNT-012', SEO_SPECIALIST);
    const input = await screen.findByLabelText('Page title', {}, { timeout: 4000 });
    fireEvent.change(input, { target: { value: NEW_TITLE } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(storedRows<{ id: string; seoTitle: string }>(DXP_COLLECTIONS.pages).find((p) => p.id === 'CNT-012')?.seoTitle).toBe(NEW_TITLE));
    expect([...toasts.success.mock.calls.flat().map(String)].some((t) => t.includes(PUBLISHED_SAVE_NOTE))
      || screen.queryAllByText(PUBLISHED_SAVE_NOTE).length > 0).toBe(true);
    /* Still the live v1, which went live before the title. */
    expect(liveNow('CNT-012')?.pageTitle).toBeUndefined();
    cleanup();

    /* Start a new revision, then the review the DXP-001 and DXP-002 tests walk, then publish. */
    mountAs(DxpPage, '/dxp?tab=entries&entry=CNT-012', CONTENT_LEAD);
    fireEvent.click(await screen.findByRole('button', { name: 'Start a new revision' }, { timeout: 4000 }));
    await waitFor(() => expect(entryNow('CNT-012').state).toBe('Draft'));
    cleanup();
    storeRows(CREATIVE_COLLECTIONS.entries, storedRows<ContentEntry>(CREATIVE_COLLECTIONS.entries).map((e) => (e.id === 'CNT-012' ? { ...e, state: 'Approved' } : e)));
    mountAs(DxpPage, '/dxp?tab=entries&entry=CNT-012', CONTENT_LEAD);
    const publish = (await screen.findAllByRole('button', {}, { timeout: 4000 })).find((b) => /^Publish/.test(b.textContent?.trim() ?? '')) as HTMLElement;
    fireEvent.click(publish);
    const confirm = screen.queryByRole('alertdialog') ?? screen.queryByRole('dialog');
    if (confirm) {
      const go = within(confirm).getAllByRole('button').find((b) => /Publish/.test(b.textContent ?? '')) as HTMLElement;
      fireEvent.click(go);
    }
    await waitFor(() => expect(liveNow('CNT-012')).toMatchObject({ version: 2, pageTitle: NEW_TITLE }));
    cleanup();

    mountAs(DxpPage, '/dxp?tab=delivery', CONTENT_LEAD);
    fireEvent.click(await screen.findByRole('button', { name: /View the API response for Repair routine social/ }, { timeout: 4000 }));
    const body = JSON.parse((await screen.findByTestId('api-response')).textContent ?? '{}');
    expect(body).toMatchObject({ id: 'CNT-012', version: 2, pageTitle: NEW_TITLE });
  });
});
