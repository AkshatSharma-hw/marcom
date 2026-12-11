/**
 * CAMP-009 on Meridian. Only the campaign owners' roles create campaigns: the CMO, the
 * Campaign Manager and a Brand Manager on their own brands. The Event Executive and the
 * Assistant Brand Manager no longer gain create by following execution, and the Platform
 * Admin reads campaigns only. Anyone but the Campaign Manager opening one tells the
 * Campaign Manager.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getPackDB } from '@/data/seed';
import type { Campaign, Notification } from '@/data/types';
import {
  CAMPAIGN_CREATE_ROLES,
  CAMPAIGN_OWNER_ROLE,
  campaignCreateRefusal,
  campaignCreatedNotice,
  canCreateCampaigns,
} from '@/lib/campaignCreate';
import { activeDemoPackId } from '@/lib/demoPack';
import { PROMOTE_ROLES } from '@/lib/ideaPromotion';
import { orgRoleHas } from '@/lib/orgRoles';
import { canDo, type AppRole } from '@/lib/rbac';
import CampaignList from '@/pages/CampaignList';
import { CAMPAIGN_WRITE_ROLES, heldBudgetOf } from '@/lib/campaignRules';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const NOT_CREATORS: AppRole[] = ['Event Executive', 'Assistant Brand Manager', 'Platform Admin', 'Agency User'];

describe('CAMP-009: who creates a campaign', () => {
  it('runs on Meridian', () => {
    expect(activeDemoPackId()).toBe(PACK);
  });

  it('is the CMO, the Campaign Manager and the Brand Manager, and no one else', () => {
    expect([...CAMPAIGN_CREATE_ROLES].sort()).toEqual(['Brand Manager', 'CMO', 'Campaign Manager']);
    for (const role of NOT_CREATORS) {
      expect(canCreateCampaigns(role, null), role).toBe(false);
    }
  });

  it('no longer gives campaigns create to a role that adds execution tasks', () => {
    /* Both hold execution VCE and campaigns V; the follow used to add campaigns C. */
    for (const role of ['Event Executive', 'Assistant Brand Manager']) {
      expect(orgRoleHas(role, 'execution', 'C'), role).toBe(true);
      expect(orgRoleHas(role, 'campaigns', 'C'), role).toBe(false);
      expect(canDo(role as AppRole, 'campaigns', 'create'), role).toBe(false);
    }
    expect(orgRoleHas('Brand Manager', 'campaigns', 'C')).toBe(true);
    expect(canDo('Brand Manager', 'campaigns', 'create')).toBe(true);
    expect(canDo('Platform Admin', 'campaigns', 'create')).toBe(false);
  });

  it('tells the Event Executive why, and where to raise an event instead', () => {
    expect(campaignCreateRefusal('Event Executive', null)).toBe(
      'Only the CMO, the Campaign Manager and a Brand Manager on their own brands create campaigns. To ask for an event or a campaign, raise it in Planning > New request.',
    );
  });

  it('lets a Brand Manager create only on the brands they hold', () => {
    const [own, other] = db.brands;
    expect(campaignCreateRefusal('Brand Manager', null, { id: own.id, name: own.name }, [own.id])).toBeNull();
    expect(campaignCreateRefusal('Brand Manager', null, { id: other.id, name: other.name }, [own.id])).toBe(
      `You create campaigns only on your own brands, and ${other.name} is not one of them.`,
    );
  });

  it('keeps every creating and promoting role able to edit what it made, and the Platform Admin out', () => {
    for (const role of [...CAMPAIGN_CREATE_ROLES, ...PROMOTE_ROLES]) {
      expect(CAMPAIGN_WRITE_ROLES, role).toContain(role);
    }
    for (const role of PROMOTE_ROLES) expect(CAMPAIGN_CREATE_ROLES, role).toContain(role);
    expect(PROMOTE_ROLES).not.toContain('Platform Admin');
    expect(CAMPAIGN_WRITE_ROLES).not.toContain('Platform Admin');
  });

  it('writes the Campaign Manager a notice for a campaign anyone else opens', () => {
    const notice = campaignCreatedNotice({
      creatorRole: 'CMO',
      creatorName: 'Chief Marketing Officer, Meridian',
      campaignId: 'CMP-017',
      campaignName: 'Summer sampling',
      ownerRoleStakeholderId: 'STK-CM',
      at: '2026-10-31T23:59:59Z',
    });
    expect(notice).toMatchObject({
      recipientStakeholderId: 'STK-CM',
      subjectEntity: 'Campaign',
      subjectId: 'CMP-017',
      read: false,
      message: 'Chief Marketing Officer, Meridian created draft campaign Summer sampling (CMP-017) on Oct 31, 2026',
    });
    expect(
      campaignCreatedNotice({
        creatorRole: CAMPAIGN_OWNER_ROLE,
        creatorName: 'Campaign Manager',
        campaignId: 'CMP-017',
        campaignName: 'Summer sampling',
        ownerRoleStakeholderId: 'STK-CM',
        at: '2026-10-31T23:59:59Z',
      }),
    ).toBeNull();
  });
});

describe('CAMP-009 on the Meridian campaign list', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const list = (role: AppRole) => mountPage(CampaignList, '/campaigns', role);
  const newCampaign = () => screen.queryByRole('button', { name: /New campaign/ });

  /** Opens New campaign, fills what the form requires and presses Create draft. */
  const createDraft = (name: string): Campaign | undefined => {
    fireEvent.click(newCampaign() as HTMLElement);
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: name } });
    /* CAMP-001 and CAMP-003: a classification and the brand goal are chosen, never defaulted. */
    for (const field of ['Classification', 'Goal']) {
      fireEvent.keyDown(within(dialog).getByRole('combobox', { name: field }), { key: 'ArrowDown' });
      fireEvent.click(screen.getAllByRole('option').filter((o) => !/^No /.test(o.textContent ?? ''))[0]);
    }
    fireEvent.click(within(dialog).getAllByRole('checkbox')[0]);
    fireEvent.change(within(dialog).getByLabelText(/^Budget allocation/), { target: { value: '5000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /Create draft/ }));
    return storedRows<Campaign>('campaigns').find((c) => c.name === name);
  };

  it.each(['Event Executive', 'Assistant Brand Manager', 'Platform Admin'] as AppRole[])(
    'offers %s no New campaign',
    (role) => {
      list(role);
      expect(screen.getByText(/Showing \d+ of \d+ in scope/)).toBeTruthy();
      expect(newCampaign()).toBeNull();
    },
  );

  it('offers the Campaign Manager New campaign, and Create draft makes a draft with no notice to itself', () => {
    list('Campaign Manager');
    const created = createDraft('CM sampling push');
    /* Typed in euros (Meridian's display currency) and held in USD. */
    expect(created).toMatchObject({ status: 'Draft', budgetAllocation: heldBudgetOf({ budget: '5000' }) });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(storedRows<Notification>('notifications').some((n) => n.subjectId === created?.id)).toBe(false);
  });

  it('tells the Campaign Manager when the CMO creates a campaign', () => {
    list('CMO');
    const created = createDraft('CMO sampling push') as Campaign;
    expect(created.status).toBe('Draft');
    const manager = db.stakeholders.find((s) => s.role === CAMPAIGN_OWNER_ROLE);
    const notice = storedRows<Notification>('notifications').find((n) => n.id === `NTF-CMP-NEW-${created.id}`);
    expect(notice).toMatchObject({ recipientStakeholderId: manager?.id, subjectId: created.id });
    expect(notice?.message).toMatch(new RegExp(`created draft campaign CMO sampling push \\(${created.id}\\) on Oct 31, 2026$`));
  });
});
