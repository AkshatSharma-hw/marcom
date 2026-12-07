/**
 * P1/P2 batch on Meridian: connectors (CONN-001, 002, 003, 005, 008), commerce (CMRC-002,
 * 003), integrations (INTEG-002, 003 partly, 004) and the cross-cutting gaps filled here:
 * the demo clock on stamps (XC-014), the restricted screen (XC-017) and the download and
 * review toasts (XC-005).
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequireRole } from '@/components/marcomm/RequireRole';
import { routablePeople } from '@/data/enterprise/access';
import { getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import { canEditResults, getConnectorsSeed, outsideWindowUses, templateFor, type TrackingCode } from '@/data/enterprise/connectors';
import { getCustomerDataSeed } from '@/data/enterprise/customerData';
import { canOperate, getIntegrationsSeed, retryBlockers, runsOf } from '@/data/enterprise/integrations';
import { CODE_PAUSE_PREFIX, codePausedNotices, outsideWindowLine } from '@/data/enterprise/retailHandoffs';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { Notification } from '@/data/types';
import { exportCsv } from '@/lib/csv';
import CommercePage from '@/pages/CommercePage';
import ConnectorsPage from '@/pages/ConnectorsPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const people = routablePeople(PACK);
const personOf = (role: string) => {
  const found = people.find((p) => p.role === role);
  if (!found) throw new Error(`No ${role} in ${PACK}`);
  return found;
};
const { channels } = getChannelCreativeSeed(PACK);
const seed = getConnectorsSeed(PACK);
const db = getPackDB(PACK);
const kindOf = (channelId: string) => channels.find((c) => c.id === channelId)?.kind;

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('CONN-001: role cards and the page agree on connector edit', () => {
  const editable = (role: string) => {
    const p = personOf(role);
    return seed.setups
      .filter((s) => canEditResults(p.role, channels.find((c) => c.id === s.channelId)!, p.id, s.brandId, p.brandIds))
      .map((s) => kindOf(s.channelId));
  };

  it('gives the Trade Marketing Specialist retail media and sampling, the PR Lead influencer and events', () => {
    expect(new Set(editable('Trade Marketing Specialist'))).toEqual(new Set(['retail-media', 'sampling']));
    /* CONN-001 (decision): the press tracking template gives the PR Lead the PR portal row too. */
    expect(new Set(editable('PR Lead / Corporate Communications Manager'))).toEqual(new Set(['influencer', 'event', 'press']));
  });

  it('as Trade Marketing Specialist the Retail media row shows Edit', () => {
    mountPage(ConnectorsPage, '/connectors?tab=setup', 'Trade Marketing Specialist');
    const retail = seed.setups.find((s) => kindOf(s.channelId) === 'retail-media')!;
    expect(screen.getByRole('button', { name: `Open connector ${retail.id}` })).toHaveTextContent('Edit');
  });
});

describe('CONN-002 and CONN-003: consumer-goods templates and connectors', () => {
  it('records an event in samples, coupons and units sold, with no lead fields', () => {
    const template = templateFor('event', PACK)!;
    expect(template.fields.map((f) => f.key)).toEqual(['event_name', 'attendees', 'samples_distributed', 'coupons_redeemed', 'units_sold', 'cost']);
    expect(template.conversionKey).toBe('units_sold');
    expect(templateFor('webinar', PACK)).toBeUndefined();
    expect(templateFor('event', 'default')!.conversionKey).toBe('qualified_leads');
  });

  it('seeds event results and rejected rows with the trade columns', () => {
    const events = seed.results.filter((r) => kindOf(seed.setups.find((s) => s.id === r.setupId)?.channelId ?? '') === 'event');
    expect(events.length).toBeGreaterThan(0);
    expect(events.some((r) => r.status === 'Rejected')).toBe(true);
    for (const row of events) {
      expect(Object.keys(row.values)).toEqual(expect.arrayContaining(['samples_distributed', 'coupons_redeemed', 'units_sold']));
      expect(Object.keys(row.values)).not.toContain('qualified_leads');
      expect(Object.keys(row.values)).not.toContain('meetings_booked');
    }
  });

  it('has no Partner marketplace or Webinars connector on any brand, Sparkle Dish included', () => {
    const kinds = seed.setups.map((s) => kindOf(s.channelId));
    expect(kinds).not.toContain('partner');
    expect(kinds).not.toContain('webinar');
    const sparkle = db.brands.find((b) => b.name === 'Sparkle Dish')!;
    expect(seed.setups.filter((s) => s.brandId === sparkle.id).length).toBeGreaterThan(0);
  });
});

describe('CONN-005: the out-of-window warning names the code, date, window and owner', () => {
  it('writes one line per code', () => {
    expect(outsideWindowLine({ value: 'SPA-EVE-001-1' }, [{ on: '2026-11-02' }], { startDate: '2026-10-01', endDate: '2026-10-31' }, 'Campaign Manager, Meridian Marketing'))
      .toBe('SPA-EVE-001-1: used Nov 2 after the window ended Oct 31. Campaign Manager, Meridian Marketing to check.');
    expect(outsideWindowLine({ value: 'X-1' }, [{ on: '2026-09-02' }], { startDate: '2026-10-01', endDate: '2026-10-31' }, 'Owner'))
      .toBe('X-1: used Sep 2 before the window opened Oct 1. Owner to check.');
  });

  it('as CMO the Codes tab lists each flagged code with its owner', () => {
    const flagged = seed.codes.find((c) => outsideWindowUses(c, db.campaigns.find((k) => k.id === c.campaignId)).length > 0)!;
    const campaign = db.campaigns.find((k) => k.id === flagged.campaignId)!;
    const owner = routablePeople(PACK).find((s) => s.id === campaign.ownerStakeholderId)!;
    mountPage(ConnectorsPage, '/connectors?tab=codes', 'CMO');
    const line = screen.getAllByTestId('codes-flagged-line').find((l) => l.getAttribute('data-row-id') === flagged.id)!;
    expect(line).toHaveTextContent(new RegExp(`^${flagged.value}: used .+ (after the window ended|before the window opened) .+\\. ${owner.name} to check\\.$`));
  });
});

describe('CONN-008: Pause asks for a reason and tells the owners; no hand-typed uses', () => {
  it('builds the notice for the code owner and the campaign owner, never the actor', () => {
    const cmo = db.stakeholders.find((s) => s.role === 'CMO')!;
    const notices = codePausedNotices({ id: 'TRC-001', value: 'SPA-EVE-001-1' }, true, { codeOwnerId: cmo.id, campaign: { id: 'CMP-001', ownerStakeholderId: 'STK-007' } }, cmo, 'Leaked on a coupon site.', DEMO_NOW_ISO);
    expect(notices.map((n) => [n.recipientStakeholderId, n.message])).toEqual([
      ['STK-007', "SPA-EVE-001-1 was paused by Chief Marketing Officer on Oct 31, 2026: Leaked on a coupon site."],
    ]);
  });

  it('as CMO, Pause confirms with a reason and the campaign owner\'s bell has the line', () => {
    mountPage(ConnectorsPage, '/connectors?tab=codes', 'CMO');
    expect(screen.queryByRole('button', { name: /^Record a use/ })).toBeNull();
    const live = seed.codes.find((c: TrackingCode) => !c.paused && screen.queryByRole('button', { name: `Pause ${c.value}` }) !== null)!;
    const campaign = db.campaigns.find((k) => k.id === live.campaignId)!;
    fireEvent.click(screen.getByRole('button', { name: `Pause ${live.value}` }));
    const dialog = within(screen.getByTestId('decision-confirm'));
    expect(dialog.getByText(`Pause ${live.value}?`)).toBeInTheDocument();
    expect(dialog.getByText(/Shoppers using it will be refused from now/)).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Pause' }));
    expect(dialog.getByText(/Give a reason/)).toBeInTheDocument();
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'Code posted on a deals forum.' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Pause' }));
    expect(storedRows<TrackingCode>('connectors.codes').find((c) => c.id === live.id)?.paused).toBe(true);
    const notice = storedRows<Notification>('notifications').find((n) => n.id.startsWith(CODE_PAUSE_PREFIX) && n.recipientStakeholderId === campaign.ownerStakeholderId);
    expect(notice?.message).toMatch(new RegExp(`^${live.value} was paused by .+ on Oct 31, 2026: Code posted on a deals forum\\.$`));
  });
});

describe('INTEG-002, INTEG-004: who runs the connectors, and the planning and market data connectors', () => {
  const connectors = getCustomerDataSeed(PACK).connectors;

  it('lets the Marketing Automation Specialist retry the failed Commerce orders feed', () => {
    const mas = personOf('MarTech / Marketing Automation Specialist');
    const feed = connectors.find((c) => c.name === 'Commerce orders')!;
    expect(canOperate(mas.role, mas.id, feed)).toBe(true);
    expect(retryBlockers(mas.role, mas.id, feed, runsOf(feed.id, getIntegrationsSeed(PACK).runs))).toEqual([]);
    expect(canOperate('Trade Marketer', personOf('Trade Marketer').id, feed)).toBe(false);
  });

  it('seeds Planning tool and Market data providers with an owner, schedule and status, on Meridian only', () => {
    for (const system of ['Planning tool', 'Market data providers']) {
      const c = connectors.find((x) => x.system === system);
      expect(c, system).toBeDefined();
      expect(people.find((p) => p.id === c!.ownerStakeholderId)?.name).toBe('Marketing Technology Admin, Meridian');
      expect(c!.status).toBe('Healthy');
      expect(c!.schedule).toBe('Daily');
    }
    expect(getIntegrationsSeed(PACK).mappings.some((m) => m.connectorId === 'CON-012')).toBe(true);
    expect(getCustomerDataSeed('default').connectors.some((c) => c.system === 'Planning tool')).toBe(false);
  });
});

describe('CMRC-002, CMRC-003: commerce feeds and empty states', () => {
  it('as Trade Marketer both disabled Retry buttons name the owner', () => {
    mountPage(CommercePage, '/commerce?tab=feeds', 'Trade Marketer');
    const expected = 'Only the connector owner (Marketing Technology Admin, Meridian) or a Platform Admin can run this.';
    const buttons = screen.getAllByRole('button', { name: /^Retry Commerce orders/ });
    expect(buttons).toHaveLength(2);
    for (const b of buttons) {
      expect(b).toBeDisabled();
      expect(b).toHaveAttribute('title', expected);
    }
  });

  it('as Field and Store Team the empty excluded list is one sentence with no dead "Show all brands"', () => {
    mountPage(CommercePage, '/commerce?tab=catalogue', 'Field and Store Team');
    expect(screen.queryByRole('button', { name: 'Show all brands' })).toBeNull();
    expect(screen.getByText(/^No product is excluded for [A-Z][\w ]+\.$/)).toBeInTheDocument();
  });
});

describe('XC-017: the restricted screen names the person and only this company\'s people', () => {
  it('as Trade Marketer on /integrations', () => {
    mountPage(() => <RequireRole navKey="integrations"><p>Integrations</p></RequireRole>, '/integrations', 'Trade Marketer');
    expect(screen.getByText('This area is restricted')).toBeInTheDocument();
    const hint = screen.getByText(/^This page is not part of your role\./);
    expect(hint).toHaveTextContent('You are signed in as Trade Marketing Manager, India (Trade Marketer).');
    expect(hint).toHaveTextContent('Marketing Technology Admin, Meridian');
    for (const template of ['Sales Executive', 'Account Executive', 'Agency User', 'Available to']) expect(hint).not.toHaveTextContent(template);
  });
});

describe('XC-014: new stamps use the demo clock', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
    });

  it('finds new Date() only in the AI run timers (a duration, not a shown date)', () => {
    const offenders = files('src')
      .filter((f) => !f.includes(`${join('src', 'test')}`))
      .flatMap((f) => readFileSync(f, 'utf8').split('\n').map((line, i) => ({ f, i, line })))
      .filter(({ line }) => line.includes('new Date()') && !/const (startedAt|finishedAt) = new Date\(\)\.toISOString\(\);/.test(line))
      .map(({ f, i, line }) => `${f}:${i + 1} ${line.trim()}`);
    expect(offenders).toEqual([]);
  });
});

describe('XC-005: actions say what they did', () => {
  it('a CSV download raises one toast with its row count', () => {
    const success = vi.spyOn(toast, 'success');
    vi.stubGlobal('URL', { ...URL, createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined });
    expect(exportCsv('connector-codes.csv', [{ a: 1 }, { a: 2 }])).toBe(2);
    expect(exportCsv('one.csv', [{ a: 1 }], 'restricted fields masked')).toBe(1);
    expect(success.mock.calls.map((c) => c[0])).toEqual([
      'connector-codes.csv downloaded (2 rows)',
      'one.csv downloaded (1 row, restricted fields masked)',
    ]);
  });
});
