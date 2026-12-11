/**
 * CAMP-010 and EXEC-013 on Meridian. A campaign is changed only by its owner, the CMO,
 * the Campaign Manager and the Brand Manager on their own brands; closing it, which
 * cannot be undone, only by its owner and the CMO. Pausing, cancelling and closing early
 * ask why, and the owner (and, on a close, the Campaign Manager) is told.
 */

import { createElement as h } from 'react';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getPackDB } from '@/data/seed';
import type { Campaign, Notification } from '@/data/types';
import { CAMPAIGN_CREATE_ROLES } from '@/lib/campaignCreate';
import {
  campaignChangeRefusal,
  campaignCloseRefusal,
  campaignClosedNotices,
  campaignEditedNotice,
  campaignMovedNotice,
  changedCampaignFields,
  statusNeedsReason,
  type CampaignActor,
} from '@/lib/campaignChange';
import { activeDemoPackId } from '@/lib/demoPack';
import { orgRoleHas } from '@/lib/orgRoles';
import { canDo, type AppRole } from '@/lib/rbac';
import CampaignDetail from '@/pages/CampaignDetail';
import { CAMPAIGN_WRITE_ROLES } from '@/lib/campaignRules';
import ExecutionPage from '@/pages/ExecutionPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const TODAY = '2026-10-31';
const AT = `${TODAY}T23:59:59Z`;

const campaign = (id: string) => db.campaigns.find((c) => c.id === id) as Campaign;
const person = (id: string) => db.stakeholders.find((s) => s.id === id);
const CAMPAIGN_MANAGER = 'STK-007';
const PR_MANAGER = 'STK-008';
const BPC_BM_ID = 'STK-G08';
/* The rules are proved on the owners the fix list found; CAMP-007 has since given CMP-006 to
   its Brand Manager and CMP-003 to the Campaign Manager, which the mounted tests read. */
const SILK_INDIA = { ...campaign('CMP-006'), ownerStakeholderId: CAMPAIGN_MANAGER };
const HEARTH_CLUB = { ...campaign('CMP-003'), ownerStakeholderId: PR_MANAGER };

const actor = (id: string, role: AppRole, name: string, brandIds: string[] | null): CampaignActor => ({
  id, role, name, brandIds, agencyScope: null,
});
const ABM = actor('STK-O14', 'Assistant Brand Manager', 'Assistant Brand Manager, Beauty & Personal Care', ['BRD-005']);
const BPC_BM = actor('STK-G08', 'Brand Manager', 'Brand Manager, Beauty & Personal Care', ['BRD-005']);
const HEAD_OF_BRAND = actor('STK-006', 'Brand Manager', 'Head of Brand, Meridian', null);
const CMO = actor('STK-001', 'CMO', 'Chief Marketing Officer, Meridian', null);
const CM = actor(CAMPAIGN_MANAGER, 'Campaign Manager', 'Campaign Manager, Meridian Marketing', null);

describe('CAMP-010: who changes a campaign', () => {
  it('runs on Meridian, on the records the fix list names', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(campaign('CMP-006')).toMatchObject({ name: 'Silk Hair Repair Ritual — India', status: 'Live', ownerStakeholderId: BPC_BM_ID });
    expect(campaign('CMP-003')).toMatchObject({ name: 'Hearth Tea Club Pack Value — US', status: 'Live', ownerStakeholderId: CAMPAIGN_MANAGER });
    expect(person(CAMPAIGN_MANAGER)?.name).toBe('Campaign Manager, Meridian Marketing');
  });

  it('no longer gives campaign edit to a role that adds execution tasks', () => {
    /* Changed from CAMP-009: campaigns followed execution's "E", so both roles edited every campaign. */
    for (const role of ['Assistant Brand Manager', 'Event Executive'] as AppRole[]) {
      expect(orgRoleHas(role, 'execution', 'E'), role).toBe(true);
      expect(orgRoleHas(role, 'campaigns', 'E'), role).toBe(false);
      expect(canDo(role, 'campaigns', 'edit'), role).toBe(false);
      expect(CAMPAIGN_WRITE_ROLES, role).not.toContain(role);
    }
    expect([...CAMPAIGN_WRITE_ROLES].sort()).toEqual(['Brand Manager', 'CMO', 'Campaign Manager']);
    expect(canDo('Brand Manager', 'campaigns', 'edit')).toBe(true);
    for (const role of CAMPAIGN_CREATE_ROLES) expect(CAMPAIGN_WRITE_ROLES, role).toContain(role);
  });

  it('refuses the Assistant Brand Manager and names who changes the campaign', () => {
    expect(campaignChangeRefusal(ABM, SILK_INDIA, 'Campaign Manager, Meridian Marketing')).toBe(
      'Read only: campaign changes go to Campaign Manager, Meridian Marketing',
    );
  });

  it('lets the owner, the CMO, the Campaign Manager and the brand\'s Brand Manager change it', () => {
    const owner = 'Campaign Manager, Meridian Marketing';
    expect(campaignChangeRefusal(CMO, SILK_INDIA, owner)).toBeNull();
    expect(campaignChangeRefusal(CM, SILK_INDIA, owner)).toBeNull();
    expect(campaignChangeRefusal(BPC_BM, SILK_INDIA, owner)).toBeNull();
    expect(campaignChangeRefusal(HEAD_OF_BRAND, SILK_INDIA, owner)).toBeNull();
    /* The Brand Manager on Beauty & Personal Care does not change a Home Care campaign. */
    expect(campaignChangeRefusal(BPC_BM, campaign('CMP-001'), owner)).toBe(`Read only: campaign changes go to ${owner}`);
    /* The PR Manager owns CMP-007 and changes it, though its role edits no other campaign. */
    const prManager = actor(PR_MANAGER, 'PR Manager', 'PR Manager, United States', ['BRD-003', 'BRD-005']);
    expect(campaignChangeRefusal(prManager, { ...campaign('CMP-007'), ownerStakeholderId: PR_MANAGER }, 'PR Manager, United States')).toBeNull();
    expect(campaignChangeRefusal(prManager, SILK_INDIA, owner)).not.toBeNull();
  });

  it('asks a reason for Paused and Cancelled, and for Completed before the end date', () => {
    expect(statusNeedsReason(SILK_INDIA, 'Paused', TODAY)).toBe(true);
    expect(statusNeedsReason(SILK_INDIA, 'Cancelled', TODAY)).toBe(true);
    expect(statusNeedsReason(SILK_INDIA, 'Completed', TODAY)).toBe(true);
    expect(statusNeedsReason({ endDate: '2026-10-01' }, 'Completed', TODAY)).toBe(false);
    expect(statusNeedsReason(SILK_INDIA, 'Live', TODAY)).toBe(false);
  });

  it('writes the owner the line for a move or an edit anyone else makes', () => {
    const moved = campaignMovedNotice({
      campaign: SILK_INDIA, from: 'Live', to: 'Paused', actor: BPC_BM, reason: 'Salon partner stock is late.', at: AT, seq: 1,
    });
    expect(moved).toMatchObject({ recipientStakeholderId: CAMPAIGN_MANAGER, subjectEntity: 'Campaign', subjectId: 'CMP-006', read: false });
    expect(moved?.message).toBe(
      'Brand Manager, Beauty & Personal Care moved Silk Hair Repair Ritual — India (CMP-006) from Live to Paused on Oct 31, 2026: Salon partner stock is late.',
    );
    expect(campaignMovedNotice({ campaign: SILK_INDIA, from: 'Live', to: 'Paused', actor: CM, reason: 'x', at: AT, seq: 1 })).toBeNull();

    const fields = changedCampaignFields(SILK_INDIA, { ...SILK_INDIA, budgetAllocation: 1, ownerStakeholderId: 'STK-G08' });
    expect(fields).toEqual(['owner', 'budget allocation']);
    expect(campaignEditedNotice({ campaign: SILK_INDIA, fields, actor: BPC_BM, at: AT, seq: 2 })?.message).toBe(
      'Brand Manager, Beauty & Personal Care changed owner and budget allocation on Silk Hair Repair Ritual — India (CMP-006) on Oct 31, 2026',
    );
    expect(campaignEditedNotice({ campaign: SILK_INDIA, fields: [], actor: BPC_BM, at: AT, seq: 2 })).toBeNull();
  });
});

describe('EXEC-013: who closes a campaign', () => {
  it('is the owner and the CMO; anyone else waits on the owner', () => {
    const owner = 'PR Manager, United States';
    expect(HEARTH_CLUB).toMatchObject({ name: 'Hearth Tea Club Pack Value — US', status: 'Live', ownerStakeholderId: PR_MANAGER, endDate: '2027-01-31' });
    expect(campaignCloseRefusal(HEAD_OF_BRAND, HEARTH_CLUB, owner)).toBe('Waiting on the campaign owner (PR Manager, United States)');
    expect(campaignCloseRefusal(CM, HEARTH_CLUB, owner)).toBe('Waiting on the campaign owner (PR Manager, United States)');
    expect(campaignCloseRefusal(CMO, HEARTH_CLUB, owner)).toBeNull();
    expect(campaignCloseRefusal(actor(PR_MANAGER, 'PR Manager', owner, null), HEARTH_CLUB, owner)).toBeNull();
  });

  it('tells the owner and the Campaign Manager, never the person who closed it', () => {
    const notices = campaignClosedNotices({
      campaign: HEARTH_CLUB, actor: CMO, reason: 'Club pack stock ends in November.', campaignManagerId: CAMPAIGN_MANAGER, today: TODAY, at: AT, seq: 0,
    });
    expect(notices.map((n) => n.recipientStakeholderId).sort()).toEqual([CAMPAIGN_MANAGER, PR_MANAGER]);
    expect(new Set(notices.map((n) => n.id)).size).toBe(2);
    expect(notices[0].message).toBe(
      'Hearth Tea Club Pack Value — US was closed early by Chief Marketing Officer, Meridian on Oct 31, 2026: Club pack stock ends in November.',
    );
    const byManager = campaignClosedNotices({
      campaign: { ...HEARTH_CLUB, ownerStakeholderId: CAMPAIGN_MANAGER }, actor: CM, reason: '', campaignManagerId: CAMPAIGN_MANAGER, today: TODAY, at: AT, seq: 0,
    });
    expect(byManager).toEqual([]);
  });
});

/* -------------------------------------------------------------------------- */
/* Mounted                                                                     */
/* -------------------------------------------------------------------------- */

const Pages = () =>
  h(Routes, null,
    h(Route, { path: '/campaigns/:id', element: h(CampaignDetail) }),
    h(Route, { path: '/execution', element: h(ExecutionPage) }));

/** Signs in as one person of a role, then mounts the page. */
const mountAs = (path: string, role: AppRole, userId: string) => {
  localStorage.setItem('marcomm-user', userId);
  return mountPage(Pages, path, role);
};

const notices = () => storedRows<Notification>('notifications');
const stored = (id: string) => storedRows<Campaign>('campaigns').find((c) => c.id === id);

describe('CAMP-010 on the Meridian campaign page', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows the Assistant Brand Manager CMP-006 read only, with who changes it', () => {
    mountAs('/campaigns/CMP-006', 'Assistant Brand Manager', 'STK-O14');
    expect(screen.getByRole('heading', { name: 'Silk Hair Repair Ritual — India' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Edit$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Change status/ })).toBeNull();
    expect(screen.getByTestId('campaign-read-only')).toHaveTextContent(
      'Read only: campaign changes go to Brand Manager, Beauty & Personal Care',
    );
  });

  /* CAMP-007 made the Brand Manager the owner of CMP-006, so the Campaign Manager pauses it and the owner hears. */
  it('asks the Campaign Manager for a reason to pause, and tells the owner, Brand Manager, Beauty & Personal Care', async () => {
    mountAs('/campaigns/CMP-006', 'Campaign Manager', CAMPAIGN_MANAGER);
    expect(screen.queryByTestId('campaign-read-only')).toBeNull();
    fireEvent.keyDown(screen.getByRole('button', { name: /Change status/ }), { key: 'Enter' });
    const paused = (await screen.findAllByRole('menuitem')).find((i) => i.textContent?.startsWith('Paused')) as HTMLElement;
    fireEvent.click(paused);

    const dialog = await screen.findByRole('dialog');
    const reason = within(dialog).getByLabelText('Reason (required)');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    expect(within(dialog).getByText(/Give a reason/)).toBeTruthy();
    expect(stored('CMP-006')?.status ?? 'Live').toBe('Live');

    fireEvent.change(reason, { target: { value: 'Salon partner stock is late.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    expect(stored('CMP-006')?.status).toBe('Paused');
    const line = notices().find((n) => n.subjectId === 'CMP-006' && n.recipientStakeholderId === BPC_BM_ID);
    expect(line?.message).toBe(
      'Campaign Manager, Meridian Marketing moved Silk Hair Repair Ritual — India (CMP-006) from Live to Paused on Oct 31, 2026: Salon partner stock is late.',
    );
  });

  it('keeps the Brand Manager on Beauty & Personal Care read only on a Home Care campaign', () => {
    mountAs('/campaigns/CMP-001', 'Brand Manager', 'STK-G08');
    expect(screen.queryByRole('button', { name: /Change status/ })).toBeNull();
  });
});

describe('EXEC-013 on the Meridian close-out', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const row = (id: string) =>
    screen.getAllByTestId('execution-closeout-row').find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;

  it('shows the Head of Brand the waiting line and no button on Hearth Tea Club Pack Value — US', () => {
    mountAs('/execution?tab=closeout', 'Brand Manager', 'STK-006');
    const hearth = row('CMP-003');
    expect(within(hearth).queryByRole('button', { name: /^Close / })).toBeNull();
    expect(within(hearth).getByTestId('close-waiting')).toHaveTextContent('Waiting on the campaign owner (Campaign Manager, Meridian Marketing)');
  });

  /* CAMP-007: the Campaign Manager owns CMP-003, so the one line reaches it once. */
  it('lets the CMO close it early only with a reason, naming the owner, and tells the owner and the Campaign Manager', () => {
    mountAs('/execution?tab=closeout', 'CMO', 'STK-001');
    fireEvent.click(within(row('CMP-003')).getByRole('button', { name: 'Close Hearth Tea Club Pack Value — US' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('Owner: Campaign Manager, Meridian Marketing.');
    const reason = within(dialog).getByLabelText('Why close before Jan 31, 2027?');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close campaign' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent(/Give a reason/);
    expect(stored('CMP-003')?.status ?? 'Live').toBe('Live');

    fireEvent.change(reason, { target: { value: 'Club pack stock ends in November.' } });
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Close campaign' }));
    expect(stored('CMP-003')).toMatchObject({ status: 'Completed', endDate: TODAY });
    const lines = notices().filter((n) => n.subjectId === 'CMP-003');
    expect(lines.map((n) => n.recipientStakeholderId)).toEqual([CAMPAIGN_MANAGER]);
    for (const n of lines) {
      expect(n.message).toBe(
        'Hearth Tea Club Pack Value — US was closed early by Chief Marketing Officer, Meridian on Oct 31, 2026: Club pack stock ends in November.',
      );
    }
  });
});
