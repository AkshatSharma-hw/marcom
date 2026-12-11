/**
 * M5.3 Channel Connectors: each FR's acceptance check, proved on every pack, then again
 * through the mounted page where the check is a block.
 */

import { createElement as h, useEffect, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { getChannelCreativeSeed, type ChannelRegisterEntry } from '@/data/enterprise/channelCreative';
import { MIX_PERIODS, getChannelsSeed, registerRows } from '@/data/enterprise/channels';
import {
  AGENCY_MANAGER_ROLE,
  codeAddress,
  CLEARED_MATCH,
  CONNECTOR_COLLECTIONS,
  FINANCE_ROLE,
  TRACKING_TEMPLATES,
  assertConnectorLinks,
  attributionTotals,
  batchCounts,
  brandPeople,
  buildImport,
  canEditResults,
  canMarkLive,
  canReviewCost,
  canSeeChannelFigures,
  canUploadResults,
  cellsOf,
  channelTiles,
  channelTotals,
  checkRetailRows,
  checkRows,
  codeFromDraft,
  codeState,
  compareWithAttribution,
  connectorChannels,
  consentChannelOf,
  consentCoverage,
  correctRow,
  costReviewState,
  deliveryExecutions,
  emptyCodeDraft,
  fieldError,
  getConnectorsSeed,
  inPeriod,
  isDuplicateCode,
  liveBlockers,
  manualMatch,
  missingCampaignRows,
  missingTrackingFields,
  mondayOf,
  nextFeedWeek,
  outsideWindowUses,
  parseResultsCsv,
  parseRetailCsv,
  periodRange,
  previewRows,
  resolveCampaignCode,
  resultFields,
  retailRowFrom,
  retailTiles,
  retailTotals,
  reviewableCost,
  rowCost,
  sampleResultsCsv,
  sampleRetailCsv,
  simulatedFeedRows,
  simulatedPortalCells,
  splitCsvLine,
  suggestCode,
  templateFor,
  usageCount,
  validateCodeDraft,
  validateSetupDraft,
  validateUseDraft,
  visibleCampaigns,
  type ConnectorSetup,
  type ImportContext,
  type ResultRow,
  type RetailContext,
  type RetailRow,
  type TrackingCode,
  type TrackingTemplate,
} from '@/data/enterprise/connectors';
import { filterByConsent, getCustomerDataSeed } from '@/data/enterprise/customerData';
import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import { agencyScopeForRole } from '@/lib/agencyScope';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import { ConnectorsControls } from '@/components/admin/DemoControls';
import ConnectorsPage from '@/pages/ConnectorsPage';
import { ATTRIBUTION_MODELS, attributeCampaign, campaignConversionTotal, deriveTouchpoints } from '@/services/attribution';
import { useCollection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;
const add = (values: number[]) => values.reduce((a, b) => a + b, 0);
const template = (kind: string) => templateFor(kind) as TrackingTemplate;

function ctxFor(pack: (typeof PACKS)[number], setup: ConnectorSetup, kind: string, extra: Partial<ImportContext> = {}): ImportContext {
  return {
    template: template(kind),
    setupId: setup.id,
    brandId: setup.brandId,
    campaigns: getPackDB(pack).campaigns,
    assigned: null,
    existing: getConnectorsSeed(pack).results,
    ...extra,
  };
}

const kindOf = (pack: (typeof PACKS)[number], channelId: string) =>
  getChannelCreativeSeed(pack).channels.find((c) => c.id === channelId)?.kind ?? '';

/** A live connector of the pack that has a running campaign behind it. */
function liveSetup(pack: (typeof PACKS)[number]) {
  const seed = getConnectorsSeed(pack);
  const row = seed.results.find((r) => r.status === 'Accepted') as ResultRow;
  const setup = seed.setups.find((s) => s.id === row.setupId) as ConnectorSetup;
  return { setup, kind: kindOf(pack, setup.channelId), campaignId: row.campaignId };
}

describe.each(PACKS)('seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getConnectorsSeed(pack);
  const { channels } = getChannelCreativeSeed(pack);
  const modelOf = (id: string) => businessModelOf(id, edb);

  it('keeps every link healthy and is stable between reads', () => {
    expect(assertConnectorLinks(seed, db, channels, edb.products.map((p) => p.id))).toEqual([]);
    expect(getConnectorsSeed(pack)).toBe(seed);
  });

  it('gives each channel type a template with its own required fields', () => {
    const kinds = connectorChannels(channels).map((c) => c.kind);
    for (const kind of ['retail-media', 'sampling', 'podcast', 'affiliate', 'out-of-home', 'direct-mail', 'influencer', 'partner', 'event', 'webinar']) {
      expect(kinds).toContain(kind);
    }
  });

  it('seeds a connector that cannot go live on every brand', () => {
    for (const brand of db.brands) {
      const blocked = seed.setups.filter((s) => {
        const channel = channels.find((c) => c.id === s.channelId) as ChannelRegisterEntry;
        return s.brandId === brand.id && missingTrackingFields(template(channel.kind), s.values).length > 0;
      });
      expect(blocked.length).toBeGreaterThan(0);
      expect(blocked.every((s) => s.status === 'Draft')).toBe(true);
    }
  });

  it('never seeds a live connector that breaks the live rule', () => {
    for (const setup of seed.setups.filter((s) => s.status === 'Live')) {
      expect(canMarkLive(setup, channels.find((c) => c.id === setup.channelId) as ChannelRegisterEntry)).toBe(true);
    }
  });

  it('tracks per brand and product, and holds to SC-09', () => {
    const b2bOnly = db.brands.filter((b) => modelOf(b.id) === 'B2B');
    const b2cOnly = db.brands.filter((b) => modelOf(b.id) === 'B2C');
    for (const brand of b2bOnly) {
      const kinds = seed.setups.filter((s) => s.brandId === brand.id).map((s) => kindOf(pack, s.channelId));
      expect(kinds).not.toContain('retail-media');
      expect(kinds).not.toContain('sampling');
      expect(kinds).toEqual(expect.arrayContaining(['partner', 'event', 'webinar']));
    }
    for (const brand of b2cOnly) {
      const kinds = seed.setups.filter((s) => s.brandId === brand.id).map((s) => kindOf(pack, s.channelId));
      expect(kinds).not.toContain('webinar');
      expect(kinds).toEqual(expect.arrayContaining(['retail-media', 'sampling', 'influencer', 'affiliate']));
    }
    expect(seed.setups.some((s) => s.productId !== '')).toBe(true);
    const keys = seed.setups.map((s) => `${s.brandId}|${s.productId}|${s.channelId}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('seeds a flagged code, a persona code and only unique codes', () => {
    const flagged = seed.codes.filter((c) => outsideWindowUses(c, db.campaigns.find((k) => k.id === c.campaignId)).length > 0);
    expect(flagged.length).toBeGreaterThan(0);
    expect(seed.codes.some((c) => c.personaId !== '')).toBe(true);
    expect(seed.codes.some((c) => c.kind === 'Redirect link')).toBe(true);
    const values = seed.codes.map((c) => `${c.kind}|${c.value}`);
    expect(new Set(values).size).toBe(values.length);
    expect(seed.codes.every((c) => c.uses.every((u) => u.on <= TODAY))).toBe(true);
  });

  it('seeds rejected rows with reasons and a refused file with its row numbers', () => {
    const rejected = seed.results.filter((r) => r.status === 'Rejected');
    expect(rejected.length).toBeGreaterThan(0);
    expect(rejected.every((r) => r.reason.startsWith(`Row ${r.rowNumber}:`))).toBe(true);
    const refused = seed.batches.filter((b) => b.status === 'Rejected');
    expect(refused.length).toBeGreaterThan(0);
    expect(refused.every((b) => /campaign ID is missing on rows 3, 5/.test(b.fileError))).toBe(true);
  });

  it('keeps each batch count true to its rows', () => {
    for (const batch of seed.batches.filter((b) => b.fileError === '')) {
      expect(batchCounts(batch.id, seed.results)).toEqual({ accepted: batch.accepted, rejected: batch.rejected, status: batch.status });
    }
  });

  it('seeds unmatched retail rows and a failed portal on every brand that takes retail', () => {
    const takers = db.brands.filter((b) => connectorChannels(channels, modelOf(b.id)).some((c) => c.kind === 'retail-media'));
    expect(takers.length).toBeGreaterThan(0);
    for (const brand of takers) {
      const rows = seed.retailRows.filter((r) => r.brandId === brand.id);
      expect(rows.filter((r) => r.campaignId === '').length).toBeGreaterThanOrEqual(2);
      const failed = seed.retailSources.find((s) => s.brandId === brand.id && s.status === 'Failed');
      expect(failed?.lastSuccessAt).toBeTruthy();
      expect(seed.retailSources.some((s) => s.brandId === brand.id && s.mode === 'Weekly export')).toBe(true);
    }
    for (const brand of db.brands.filter((b) => modelOf(b.id) === 'B2B')) {
      expect(seed.retailRows.some((r) => r.brandId === brand.id)).toBe(false);
    }
  });

  it('matches a retail row by the campaign id and by an issued promo code', () => {
    const matched = seed.retailRows.filter((r) => r.campaignId !== '');
    expect(matched.length).toBeGreaterThan(0);
    expect(matched.every((r) => r.matchedBy === 'Code')).toBe(true);
    expect(matched.some((r) => r.campaignCode === r.campaignId)).toBe(true);
    expect(matched.some((r) => r.campaignCode !== r.campaignId)).toBe(true);
  });

  it('gives an agency at least one assigned campaign on a brand it holds', () => {
    const agency = agencyScopeForRole(db, AGENCY_MANAGER_ROLE);
    const held = db.stakeholders.find((s) => s.role === AGENCY_MANAGER_ROLE)?.brandIds ?? [];
    expect(visibleCampaigns(db.campaigns, held, {}, agency?.campaignIds ?? null).length).toBeGreaterThan(0);
  });
});

describe('FR-5.3.01 connector setup', () => {
  const sampling = template('sampling');
  const affiliate = template('affiliate');

  it('gives sampling and affiliate the fields the spec names', () => {
    expect(sampling.fields.map((f) => f.key)).toEqual(expect.arrayContaining(['cost_per_trial', 'sampling_units']));
    expect(affiliate.fields.map((f) => f.key)).toEqual(expect.arrayContaining(['clicks', 'sales']));
    expect(new Set(TRACKING_TEMPLATES.map((t) => t.kind)).size).toBe(10);
    for (const t of TRACKING_TEMPLATES) {
      expect(t.fields.some((f) => f.key === t.reachKey)).toBe(true);
      expect(t.fields.some((f) => f.key === t.conversionKey)).toBe(true);
      expect(t.costKeys.every((k) => t.fields.some((f) => f.key === k))).toBe(true);
    }
  });

  const full = {
    fulfilment_partner: 'Partner',
    sampling_units: '20000',
    trials: '3000',
    cost_per_trial: '1.80',
  };
  const channel = { kind: 'sampling', peso: 'Paid' as const };

  it('blocks going live until every required field is set', () => {
    expect(canMarkLive({ values: full }, channel)).toBe(true);
    for (const key of Object.keys(full)) {
      const values = { ...full, [key]: '' };
      expect(canMarkLive({ values }, channel)).toBe(false);
      expect(liveBlockers({ values }, channel)).toHaveLength(1);
    }
  });

  it('does not take an unusable value as set, and leaves optional fields optional', () => {
    expect(canMarkLive({ values: { ...full, trials: 'lots' } }, channel)).toBe(false);
    expect(canMarkLive({ values: { ...full, cost_per_trial: '0' } }, channel)).toBe(false);
    expect(canMarkLive({ values: { ...full, sampling_units: '  ' } }, channel)).toBe(false);
    expect(canMarkLive({ values: { ...full, repeat_purchases: '' } }, channel)).toBe(true);
  });

  it('blocks a channel the register cannot plan, and one with no template', () => {
    expect(liveBlockers({ values: full }, { ...channel, peso: '' })).toEqual(['Give this channel a PESO class in the register.']);
    expect(canMarkLive({ values: {} }, { kind: 'analyst-relations', peso: 'Earned' })).toBe(false);
  });

  it('reads a value the same way everywhere', () => {
    const units = sampling.fields.find((f) => f.key === 'sampling_units')!;
    expect(fieldError(units, '1,200')).toBeUndefined();
    expect(fieldError(units, '1.5')).toContain('whole number');
    expect(fieldError(units, '-4')).toContain('0 or more');
    expect(fieldError(units, '')).toContain('required');
    expect(fieldError(units, '0')).toBeUndefined();
    expect(fieldError(units, '0', { positive: true })).toContain('more than 0');
  });

  describe('validateSetupDraft', () => {
    const { channels } = getChannelCreativeSeed('default');
    const { setups } = getConnectorsSeed('default');
    const edb = getEnterpriseDB('default');
    const modelOf = (id: string) => businessModelOf(id, edb);
    const b2b = getPackDB('default').brands.find((b) => modelOf(b.id) === 'B2B')!;
    const retail = channels.find((c) => c.kind === 'retail-media')!;
    const base = { setups, channels, modelOf };

    it('refuses a channel SC-09 hides from the brand', () => {
      const errors = validateSetupDraft({ brandId: b2b.id, productId: '', channelId: retail.id, values: {} }, base);
      expect(errors.channelId).toContain('does not apply');
    });

    it('refuses a second connector for the same brand, product and channel', () => {
      const [first] = setups;
      const errors = validateSetupDraft({ ...first }, base);
      expect(errors.channelId).toContain('already have a connector');
      expect(validateSetupDraft({ ...first }, { ...base, setupId: first.id }).channelId).toBeUndefined();
    });

    it('lets a draft stay incomplete but not malformed, and a live connector keep every field', () => {
      const sample = setups.find((s) => kindOf('default', s.channelId) === 'sampling')!;
      const draft = { ...sample, values: { ...sample.values, cost_per_trial: '' } };
      expect(validateSetupDraft(draft, { ...base, setupId: sample.id }).cost_per_trial).toBeUndefined();
      expect(validateSetupDraft(draft, { ...base, setupId: sample.id, live: true }).cost_per_trial).toContain('required');
      const bad = { ...sample, values: { ...sample.values, trials: 'many' } };
      expect(validateSetupDraft(bad, { ...base, setupId: sample.id }).trials).toContain('number');
    });
  });

  it('maps owners, agency managers and finance to their roles', () => {
    const channel = { ownerStakeholderId: 'OWNER' };
    expect(canEditResults('Campaign Manager', channel, 'OWNER', 'B1', ['B1'])).toBe(true);
    expect(canEditResults('Campaign Manager', channel, 'OTHER', 'B1', ['B1'])).toBe(false);
    expect(canEditResults('PR Manager', channel, 'OWNER', 'B1', ['B1'])).toBe(true);
    expect(canEditResults('Campaign Manager', channel, 'OWNER', 'B2', ['B1'])).toBe(false);
    expect(canEditResults('CMO', channel, 'OTHER', 'B2', [])).toBe(true);
    expect(canEditResults(AGENCY_MANAGER_ROLE, channel, 'AGENCY', 'B1', ['B1'])).toBe(false);
    expect(canUploadResults(AGENCY_MANAGER_ROLE, channel, 'AGENCY', 'B1', ['B1'])).toBe(true);
    expect(canUploadResults(AGENCY_MANAGER_ROLE, channel, 'AGENCY', 'B2', ['B1'])).toBe(false);
    expect(canUploadResults(FINANCE_ROLE, channel, 'FIN', 'B1', ['B1'])).toBe(false);
    expect(canReviewCost(FINANCE_ROLE)).toBe(true);
    expect(canReviewCost('CMO')).toBe(false);
    expect(canSeeChannelFigures(AGENCY_MANAGER_ROLE)).toBe(false);
    expect(canSeeChannelFigures('Executive')).toBe(true);
  });
});

describe('FR-5.3.02 codes and links', () => {
  const window = { startDate: '2026-06-01', endDate: '2026-06-30' };
  const code = (patch: Partial<TrackingCode> = {}): TrackingCode => ({
    ...codeFromDraft({ ...emptyCodeDraft('B1'), value: 'test-01', channelId: 'C1', campaignId: 'K1' }, 'TRC-X'),
    ...patch,
  });

  it('flags only a use outside the window, with both edges inside it', () => {
    const uses = [
      { on: '2026-06-01', count: 1 },
      { on: '2026-06-30', count: 2 },
      { on: '2026-05-31', count: 4 },
      { on: '2026-07-01', count: 8 },
    ];
    expect(outsideWindowUses(code({ uses }), window)).toEqual([uses[2], uses[3]]);
    expect(outsideWindowUses(code({ uses: uses.slice(0, 2) }), window)).toEqual([]);
    expect(usageCount(code({ uses }))).toBe(15);
  });

  it('reads a status from the window and the pause', () => {
    expect(codeState(code(), window, '2026-05-20')).toBe('Scheduled');
    expect(codeState(code(), window, '2026-06-10')).toBe('Live');
    expect(codeState(code(), window, '2026-07-10')).toBe('Ended');
    expect(codeState(code({ paused: true }), window, '2026-06-10')).toBe('Paused');
  });

  it('refuses a duplicate whatever its case or spacing, across brands', () => {
    const existing = [code({ value: 'SAVE-20', brandId: 'B9' })];
    expect(isDuplicateCode('Promo code', ' save-20 ', existing)).toBe(true);
    expect(isDuplicateCode('Promo code', 'SAVE-21', existing)).toBe(false);
    expect(isDuplicateCode('Redirect link', 'SAVE-20', existing)).toBe(false);
    expect(isDuplicateCode('Promo code', 'SAVE-20', existing, 'TRC-X')).toBe(false);

    const draft = { ...emptyCodeDraft('B1'), value: 'save-20', channelId: 'C1', campaignId: 'K1' };
    expect(validateCodeDraft(draft, existing).value).toContain('already exists');
  });

  it('asks for what a code and a link each need', () => {
    expect(validateCodeDraft(emptyCodeDraft('B1'), [])).toMatchObject({ channelId: expect.any(String), campaignId: expect.any(String), value: expect.any(String) });
    const link = { ...emptyCodeDraft('B1'), kind: 'Redirect link' as const, value: 'autumn-offer', channelId: 'C1', campaignId: 'K1' };
    expect(validateCodeDraft(link, []).destination).toBeTruthy();
    expect(validateCodeDraft({ ...link, destination: 'https://www.example.com/a' }, []).destination).toBeUndefined();
    expect(validateCodeDraft({ ...link, value: 'bad path!' }, []).value).toBeTruthy();
    const made = codeFromDraft({ ...link, value: ' Autumn-Offer ', destination: 'https://www.example.com/a' }, 'T');
    expect(made.value).toBe('autumn-offer');
  });

  it('suggests a code that is free', () => {
    const parts = { brandName: 'Solara', channelName: 'Affiliate', campaignId: 'CMP-001' };
    const first = suggestCode('Promo code', parts, []);
    expect(first).toBe('SOL-AFF-001-1');
    expect(suggestCode('Promo code', parts, [code({ value: first })])).toBe('SOL-AFF-001-2');
  });

  it('records a use only with a real past date and a count', () => {
    expect(Object.values(validateUseDraft('2026-08-01', '3')).filter(Boolean)).toEqual([]);
    expect(validateUseDraft('2026-08-14', '3').on).toContain('after today');
    expect(validateUseDraft('nonsense', '3').on).toBeTruthy();
    expect(validateUseDraft('2026-08-01', '0').count).toBeTruthy();
  });
});

describe('FR-5.3.03 results import', () => {
  const pack = 'default' as const;
  const { setup, kind, campaignId } = liveSetup(pack);
  const t = template(kind);
  const ctx = ctxFor(pack, setup, kind);
  const header = ['campaign_id', 'week', ...resultFields(t).map((f) => f.key)].join(',');
  const numbers = resultFields(t).map(() => '100').join(',');
  const line = (id: string, week: string, values = numbers) => `${id},${week},${values}`;

  it('accepts a clean file against the template', () => {
    const preview = parseResultsCsv([header, line(campaignId, '2026-06-29'), line(campaignId, '2026-07-06')].join('\n'), ctx);
    expect(preview.fileError).toBeUndefined();
    expect(preview.rows.map((r) => r.error)).toEqual([undefined, undefined]);
  });

  it('rejects a file with a missing campaign ID, naming the row numbers', () => {
    const csv = [header, line(campaignId, '2026-06-29'), line('', '2026-07-06'), line(campaignId, '2026-06-01'), line('', '2026-06-08')].join('\n');
    const preview = parseResultsCsv(csv, ctx);
    expect(preview.fileError).toBe('File rejected: campaign ID is missing on rows 3, 5.');
    expect(missingCampaignRows(preview.rows)).toEqual([3, 5]);
  });

  it('counts rows as the file does, so a blank line does not shift the number', () => {
    const csv = [header, line(campaignId, '2026-06-29'), '', ',,,', line('', '2026-07-06')].join('\r\n');
    expect(parseResultsCsv(csv, ctx).fileError).toBe('File rejected: campaign ID is missing on row 5.');
  });

  it('treats a file with no campaign ID column as every row missing it', () => {
    const noColumn = [header.replace('campaign_id,', ''), `2026-06-29,${numbers}`, `2026-07-06,${numbers}`].join('\n');
    expect(parseResultsCsv(noColumn, ctx).fileError).toBe('File rejected: campaign ID is missing on rows 2, 3.');
  });

  it('refuses a file missing a template column, and an empty one', () => {
    const field = resultFields(t)[0].key;
    const missing = header.split(',').filter((c) => c !== field).join(',');
    expect(parseResultsCsv(`${missing}\n${campaignId},2026-06-29`, ctx).fileError).toBe(`Missing column: ${field}.`);
    expect(parseResultsCsv('  \n', ctx).fileError).toBe('The file is empty.');
    expect(parseResultsCsv(header, ctx).fileError).toContain('no rows');
  });

  it('reads a byte order mark, spaced headers and quoted thousands', () => {
    expect(splitCsvLine('a,"1,200", b ,"say ""hi"""')).toEqual(['a', '1,200', 'b', 'say "hi"']);
    const quoted = resultFields(t).map(() => '"1,200"').join(',');
    const csv = `\uFEFF${header.replace('campaign_id', 'Campaign ID')}\n${campaignId},2026-06-29,${quoted}`;
    expect(parseResultsCsv(csv, ctx).rows[0].error).toBeUndefined();
  });

  it('gives each rejected row its own reason', () => {
    const [firstField] = resultFields(t);
    const bad = resultFields(t).map((f) => (f.key === firstField.key ? 'abc' : '10')).join(',');
    const csv = [header, line('CMP-999', '2026-06-29'), line(campaignId, 'June'), line(campaignId, '2026-09-01'), line(campaignId, '2026-02-30'), line(campaignId, '2026-06-29', bad)].join('\n');
    const reasons = parseResultsCsv(csv, ctx).rows.map((r) => r.error);
    expect(reasons[0]).toContain('Row 2: unknown campaign "CMP-999"');
    expect(reasons[1]).toContain('Row 3: week "June" is not a date');
    expect(reasons[2]).toContain('Row 4: week 2026-09-01 is in the future');
    expect(reasons[3]).toContain('Row 5');
    expect(reasons[4]).toContain(`Row 6: ${firstField.label} must be a number`);
  });

  it("treats another brand's campaign as unknown (SC-04)", () => {
    const other = getPackDB(pack).campaigns.find((c) => c.brandId !== setup.brandId)!;
    const preview = parseResultsCsv([header, line(other.id, '2026-06-29')].join('\n'), ctx);
    expect(preview.rows[0].error).toContain('unknown campaign');
  });

  it('holds an agency to its assigned campaigns', () => {
    const agency = { ...ctx, assigned: new Set<string>() };
    const preview = parseResultsCsv([header, line(campaignId, '2026-06-29')].join('\n'), agency);
    expect(preview.rows[0].error).toContain('not assigned to your agency');
    const assigned = { ...ctx, assigned: new Set([campaignId]) };
    expect(parseResultsCsv([header, line(campaignId, '2026-06-29')].join('\n'), assigned).rows[0].error).toBeUndefined();
  });

  it('refuses a week repeated in the file or already imported, by week not by date', () => {
    const repeat = parseResultsCsv([header, line(campaignId, '2026-06-29'), line(campaignId, '2026-07-01')].join('\n'), ctx);
    expect(repeat.rows[1].error).toContain('already imported');
    const row = getConnectorsSeed(pack).results.find((r) => r.setupId === setup.id && r.status === 'Accepted')!;
    const again = parseResultsCsv([header, line(row.campaignId, row.week)].join('\n'), ctx);
    expect(again.rows[0].error).toContain('already imported');
    expect(mondayOf('2026-07-01')).toBe('2026-06-29');
    expect(mondayOf('2026-06-29')).toBe('2026-06-29');
  });

  it('releases a refused file once the missing IDs are entered inline', () => {
    const csv = [header, line(campaignId, '2026-06-29'), line('', '2026-07-06')].join('\n');
    const refused = parseResultsCsv(csv, ctx);
    expect(refused.fileError).toBeTruthy();
    const fixed = refused.rows.map((r) => (r.row === 3 ? { ...r, cells: { ...r.cells, campaign_id: campaignId } } : r));
    const preview = previewRows(fixed, ctx);
    expect(preview.fileError).toBeUndefined();
    expect(preview.rows.every((r) => !r.error)).toBe(true);
  });

  it('builds an import that keeps rejected rows with their reasons and no campaign guess', () => {
    const rows = checkRows(
      [
        { row: 2, cells: { campaign_id: campaignId.toLowerCase(), week: '2026-06-29', ...Object.fromEntries(resultFields(t).map((f) => [f.key, '5'])) } },
        { row: 3, cells: { campaign_id: 'CMP-999', week: '2026-07-06' } },
      ],
      ctx,
    );
    const built = buildImport({ rows, setup, template: t, source: 'CSV upload', fileName: 'f.csv', actorId: 'A', batchId: 'B', rowId: (i) => `R${i}` });
    expect(built.batch).toMatchObject({ accepted: 1, rejected: 1, status: 'Imported with rejections', importedBy: 'A' });
    expect(built.rows[0]).toMatchObject({ status: 'Accepted', campaignId, reason: '', brandId: setup.brandId, productId: setup.productId });
    expect(built.rows[1]).toMatchObject({ status: 'Rejected', rowNumber: 3 });
    expect(built.rows[1].reason).toContain('CMP-999');
  });

  it('corrects a rejected row inline, keeping the entry when it still fails', () => {
    const seed = getConnectorsSeed(pack);
    const rejected = seed.results.find((r) => r.status === 'Rejected' && r.campaignId === 'CMP-999')!;
    const owner = seed.setups.find((s) => s.id === rejected.setupId)!;
    const c = ctxFor(pack, owner, kindOf(pack, owner.channelId));
    const still = correctRow(rejected, { ...cellsOf(rejected), campaign_id: 'CMP-998' }, c);
    expect(still).toMatchObject({ status: 'Rejected', campaignId: 'CMP-998' });
    expect(still.reason).toContain('CMP-998');

    const good = getPackDB(pack).campaigns.find((k) => k.brandId === rejected.brandId)!;
    const fixed = correctRow(rejected, { ...cellsOf(rejected), campaign_id: good.id }, c);
    expect(fixed).toMatchObject({ status: 'Accepted', reason: '', campaignId: good.id });

    const rows = seed.results.map((r) => (r.id === rejected.id ? { ...r, ...fixed } : r));
    const batch = seed.batches.find((b) => b.id === rejected.batchId)!;
    expect(batchCounts(batch.id, rows)).toMatchObject({ accepted: batch.accepted + 1, rejected: batch.rejected - 1 });
  });

  it('runs a simulated feed through the same rule, a week at a time, until it catches up', () => {
    const rows = simulatedFeedRows(setup, t, getPackDB(pack).campaigns.filter((c) => c.brandId === setup.brandId), '2026-08-03');
    expect(rows.length).toBeGreaterThan(0);
    expect(checkRows(rows, ctx).every((r) => !r.error)).toBe(true);
    expect(nextFeedWeek(['2026-07-20', '2026-07-27'])).toBe('2026-08-03');
    expect(nextFeedWeek(['2026-08-03'])).toBeNull();
    expect(nextFeedWeek([])).toBe('2026-08-03');
  });

  it('offers samples that show each outcome', () => {
    expect(parseResultsCsv(sampleResultsCsv(t, campaignId), ctx).fileError).toBeUndefined();
    expect(parseResultsCsv(sampleResultsCsv(t, campaignId), ctx).rows.every((r) => !r.error)).toBe(true);
    expect(parseResultsCsv(sampleResultsCsv(t, campaignId, { missingCampaign: true }), ctx).fileError).toContain('rows 3, 4');
  });

  it('works out a cost from the template', () => {
    expect(rowCost(template('sampling'), { cost_per_trial: '2.50', trials: '100' })).toBe(250);
    expect(rowCost(template('affiliate'), { cost: '1,000' })).toBe(1000);
  });
});

describe.each(PACKS)('FR-5.3.04 retail feed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const seed = getConnectorsSeed(pack);
  const { channels } = getChannelCreativeSeed(pack);
  const brandId = seed.retailRows[0].brandId;
  const rows = seed.retailRows.filter((r) => r.brandId === brandId);
  const retail = channels.find((c) => c.kind === 'retail-media')!;
  const source = seed.retailSources.find((s) => s.brandId === brandId && s.mode === 'Weekly export')!;
  const ctx: RetailContext = {
    sourceId: source.id,
    brandId,
    campaigns: db.campaigns,
    codes: seed.codes,
    assigned: null,
    existing: seed.retailRows,
  };

  it('never drops a row: matched and unmatched add up to everything received', () => {
    const { matched, unmatched, all } = retailTotals(rows);
    expect(matched.rows + unmatched.rows).toBe(rows.length);
    expect(matched.sales + unmatched.sales).toBe(all.sales);
    expect(matched.impressions + unmatched.impressions).toBe(all.impressions);
    expect(unmatched.rows).toBeGreaterThan(0);
    expect(retailTiles(rows).map((t) => t.valueText)).toHaveLength(3);
  });

  it('moves a mapped row into the matched totals, and back when cleared', () => {
    const stray = rows.find((r) => r.campaignId === '')!;
    const campaign = db.campaigns.find((c) => c.brandId === brandId)!;
    const before = retailTotals(rows);
    const mapped = rows.map((r) => (r.id === stray.id ? { ...r, ...manualMatch(campaign.id) } : r));
    const after = retailTotals(mapped);
    expect(after.matched.sales).toBe(before.matched.sales + stray.sales);
    expect(after.unmatched.rows).toBe(before.unmatched.rows - 1);
    expect(after.all).toEqual(before.all);
    expect(mapped.find((r) => r.id === stray.id)?.matchedBy).toBe('Manual');

    const cleared = mapped.map((r) => (r.id === stray.id ? { ...r, ...CLEARED_MATCH } : r));
    expect(retailTotals(cleared)).toEqual(before);
  });

  it('adds a mapped row to the channel totals for its period', () => {
    const stray = rows.find((r) => r.campaignId === '')!;
    const campaign = db.campaigns.find((c) => c.brandId === brandId)!;
    const periodId = MIX_PERIODS.find((p) => inPeriod(stray.week, p.id))!.id;
    const input = {
      db,
      channel: retail,
      brandId,
      periodId,
      modelKey: 'linear' as const,
      campaignIds: db.campaigns.filter((c) => c.brandId === brandId).map((c) => c.id),
      lines: getChannelsSeed(pack).lines,
      facts: getChannelsSeed(pack).periodFacts,
      results: seed.results,
    };
    const before = channelTotals({ ...input, retailRows: rows });
    const mapped = rows.map((r) => (r.id === stray.id ? { ...r, ...manualMatch(campaign.id) } : r));
    const after = channelTotals({ ...input, retailRows: mapped });
    expect(after.connectorConversions).toBe(before.connectorConversions + stray.sales);
    expect(after.connectorReach).toBe(before.connectorReach + stray.impressions);
    expect(after.connectorCost).toBe(before.connectorCost + stray.cost);
  });

  it('matches by code in any case and spacing, inside the brand only', () => {
    const campaign = db.campaigns.find((c) => c.brandId === brandId)!;
    const other = db.campaigns.find((c) => c.brandId !== brandId)!;
    expect(resolveCampaignCode(campaign.id, brandId, db.campaigns, [])).toBe(campaign.id);
    expect(resolveCampaignCode(` ${campaign.id.toLowerCase().replace('-', ' ')} `, brandId, db.campaigns, [])).toBe(campaign.id);
    expect(resolveCampaignCode(other.id, brandId, db.campaigns, [])).toBe('');
    expect(resolveCampaignCode('', brandId, db.campaigns, [])).toBe('');
    const issued = seed.codes.find((c) => c.brandId === brandId && c.kind === 'Promo code')!;
    expect(resolveCampaignCode(issued.value, brandId, db.campaigns, seed.codes)).toBe(issued.campaignId);
    expect(resolveCampaignCode(issued.value, 'BRD-XXX', db.campaigns, seed.codes)).toBe('');
  });

  it('keeps a blank or unknown code as an unmatched row on import', () => {
    const campaign = db.campaigns.find((c) => c.brandId === brandId)!;
    const csv = `week,campaign_code,impressions,sales,cost\n2026-06-29,${campaign.id},10,1,5\n2026-06-29,NOPE-1,10,1,5\n2026-06-29,,10,1,5`;
    const preview = parseRetailCsv(csv, ctx);
    expect(preview.rows.every((r) => !r.error)).toBe(true);
    const built = preview.rows.map((r, i) => retailRowFrom(r.cells, source, `X${i}`, ctx));
    expect(built.map((r) => r.matchedBy)).toEqual(['Code', '', '']);
    expect(built[1].campaignCode).toBe('NOPE-1');
  });

  it('accepts a file with no code column at all, and rejects bad figures with a reason', () => {
    const noCode = parseRetailCsv('week,impressions,sales,cost\n2026-06-29,10,1,5', ctx);
    expect(noCode.fileError).toBeUndefined();
    expect(noCode.rows[0].error).toBeUndefined();
    const bad = parseRetailCsv('week,campaign_code,impressions,sales,cost\n2026-06-29,X,lots,1,5', ctx);
    expect(bad.rows[0].error).toContain('Impressions must be a number');
    expect(parseRetailCsv('week,campaign_code\n2026-06-29,X', ctx).fileError).toContain('impressions');
  });

  it('refuses the same export twice, and an agency line for a campaign it does not hold', () => {
    const existing = seed.retailRows.find((r) => r.sourceId === source.id)!;
    const rows2 = checkRetailRows(
      [{ row: 2, cells: { week: existing.week, campaign_code: existing.campaignCode, impressions: '1', sales: '1', cost: '1' } }],
      ctx,
    );
    expect(rows2[0].error).toContain('already imported');
    const campaign = db.campaigns.find((c) => c.brandId === brandId)!;
    const agency = checkRetailRows(
      [{ row: 2, cells: { week: '2026-06-29', campaign_code: campaign.id, impressions: '1', sales: '1', cost: '1' } }],
      { ...ctx, assigned: new Set() },
    );
    expect(agency[0].error).toContain('not assigned');
  });

  it('brings a portal week with a stray code, and a sample that shows both outcomes', () => {
    const campaigns = db.campaigns.filter((c) => c.brandId === brandId);
    const cells = simulatedPortalCells(source, campaigns, '2026-08-03');
    expect(cells.length).toBeGreaterThan(0);
    const built = cells.map((c, i) => retailRowFrom(c, source, `Y${i}`, ctx));
    expect(built.filter((r) => r.campaignId === '')).toHaveLength(1);
    const sample = parseRetailCsv(sampleRetailCsv(campaigns[0].id), ctx);
    expect(sample.rows.every((r) => !r.error)).toBe(true);
    expect(sample.rows.map((r) => resolveCampaignCode(r.cells.campaign_code, brandId, db.campaigns, seed.codes) !== '')).toEqual([true, false]);
  });
});

describe.each(PACKS)('FR-5.3.05 channel view on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getConnectorsSeed(pack);
  const plan = getChannelsSeed(pack);
  const customer = getCustomerDataSeed(pack);
  const { channels } = getChannelCreativeSeed(pack);
  const linked = channels.filter((c) => c.channelId);

  const totalsOf = (channel: ChannelRegisterEntry, brandId: string, periodId: string, modelKey: (typeof ATTRIBUTION_MODELS)[number]['key'], campaignIds?: string[]) =>
    channelTotals({
      db,
      channel,
      brandId,
      periodId,
      modelKey,
      campaignIds: campaignIds ?? db.campaigns.filter((c) => c.brandId === brandId).map((c) => c.id),
      lines: plan.lines,
      facts: plan.periodFacts,
      results: seed.results,
      retailRows: seed.retailRows,
    });

  /* Worked out here from the service alone, so the check does not lean on the module. */
  function fromService(seedChannelId: string, brandId: string, periodId: string, modelKey: (typeof ATTRIBUTION_MODELS)[number]['key']) {
    const { start, end } = periodRange(periodId);
    const within = (date: string) => date.slice(0, 10) >= start && date.slice(0, 10) <= end;
    const period = { ...db, metricResults: db.metricResults.filter((m) => within(m.period)) };
    let credited = 0;
    let touches = 0;
    for (const campaign of db.campaigns.filter((c) => c.brandId === brandId)) {
      credited += attributeCampaign(period, campaign.id, modelKey).allocations.find((a) => a.channelId === seedChannelId)?.value ?? 0;
      touches += deriveTouchpoints(db, campaign.id).filter((t) => t.channelId === seedChannelId && within(t.at)).length;
    }
    return { credited, touches };
  }

  it('matches attribution for every linked channel, brand, period and model', () => {
    let compared = 0;
    let nonZero = 0;
    for (const brand of db.brands) {
      for (const channel of linked) {
        for (const period of MIX_PERIODS) {
          for (const model of ATTRIBUTION_MODELS) {
            const totals = totalsOf(channel, brand.id, period.id, model.key);
            const service = fromService(channel.channelId!, brand.id, period.id, model.key);
            expect(totals.touches).toBe(service.touches);
            expect(totals.deliveryCredited).toBeCloseTo(service.credited, 6);
            compared += 1;
            if (totals.deliveryCredited > 0) nonZero += 1;
          }
        }
      }
    }
    expect(compared).toBe(db.brands.length * linked.length * MIX_PERIODS.length * ATTRIBUTION_MODELS.length);
    expect(nonZero).toBeGreaterThan(0);
  });

  it('loses no conversion: linked channels add up to each brand total for the period', () => {
    for (const brand of db.brands) {
      for (const period of MIX_PERIODS) {
        const periodDb = { ...db, metricResults: db.metricResults.filter((m) => inPeriod(m.period, period.id)) };
        const expected = add(
          db.campaigns
            .filter((c) => c.brandId === brand.id && deriveTouchpoints(db, c.id).length > 0)
            .map((c) => campaignConversionTotal(periodDb, c.id)),
        );
        const credited = add(linked.map((c) => totalsOf(c, brand.id, period.id, 'linear').deliveryCredited));
        expect(credited).toBeCloseTo(expected, 6);
      }
    }
  });

  it('says plainly when a channel is covered and what stays out', () => {
    const brand = db.brands[0];
    const channel = linked[0];
    const totals = totalsOf(channel, brand.id, MIX_PERIODS[0].id, 'linear');
    const service = attributionTotals({
      db,
      channel,
      campaignIds: db.campaigns.filter((c) => c.brandId === brand.id).map((c) => c.id),
      periodId: MIX_PERIODS[0].id,
      modelKey: 'linear',
      results: seed.results,
      retailRows: seed.retailRows,
      conversions: [],
    });
    const check = compareWithAttribution(totals, service);
    expect(check).toMatchObject({ covered: true, matches: true });
    expect(check.rows.map((r) => r.measure)).toEqual(['Touches in the period', 'Conversions credited']);

    const skewed = compareWithAttribution({ ...totals, touches: totals.touches + 1 }, service);
    expect(skewed.matches).toBe(false);
    expect(skewed.rows[0].matches).toBe(false);

    const noSource = channels.find((c) => !c.channelId && !templateFor(c.kind))!;
    const none = compareWithAttribution(totalsOf(noSource, brand.id, MIX_PERIODS[0].id, 'linear'), null);
    expect(none).toMatchObject({ covered: false, matches: false, rows: [] });
    expect(none.notCompared[0]).toContain('no seed channel, no tracking template and no AdTech conversions');
  });

  it('counts accepted rows only, in the right period', () => {
    const accepted = seed.results.find((r) => r.status === 'Accepted')!;
    const channel = channels.find((c) => c.id === accepted.channelId)!;
    const period = MIX_PERIODS.find((p) => inPeriod(accepted.week, p.id))!;
    const totals = totalsOf(channel, accepted.brandId, period.id, 'linear');
    const own = seed.results.filter((r) => r.status === 'Accepted' && r.channelId === channel.id && r.brandId === accepted.brandId && inPeriod(r.week, period.id));
    expect(totals.connectorRows).toBe(own.length);
    const t = template(channel.kind);
    expect(totals.connectorConversions).toBe(add(own.map((r) => Number(r.values[t.conversionKey]))));
    expect(totals.connectorCost).toBeCloseTo(add(own.map((r) => rowCost(t, r.values))), 6);
    expect(add(totals.campaigns.map((c) => c.cost))).toBeCloseTo(totals.connectorCost, 6);

    const withOneMore = channelTotals({
      db,
      channel,
      brandId: accepted.brandId,
      periodId: period.id,
      modelKey: 'linear',
      campaignIds: db.campaigns.filter((c) => c.brandId === accepted.brandId).map((c) => c.id),
      lines: plan.lines,
      facts: plan.periodFacts,
      results: [...seed.results, { ...accepted, id: 'X', status: 'Rejected' as const }],
      retailRows: seed.retailRows,
    });
    expect(withOneMore.connectorRows).toBe(totals.connectorRows);
  });

  it('narrows to the campaigns in scope without touching what finance reviews', () => {
    const accepted = seed.results.find((r) => r.status === 'Accepted')!;
    const channel = channels.find((c) => c.id === accepted.channelId)!;
    const period = MIX_PERIODS.find((p) => inPeriod(accepted.week, p.id))!;
    const whole = totalsOf(channel, accepted.brandId, period.id, 'linear');
    const none = totalsOf(channel, accepted.brandId, period.id, 'linear', []);
    expect(none.connectorRows).toBe(0);
    expect(none.campaigns).toEqual([]);
    const reviewed = reviewableCost({ channel, brandId: accepted.brandId, periodId: period.id, results: seed.results, retailRows: seed.retailRows });
    expect(reviewed).toBeCloseTo(whole.connectorCost, 6);
  });

  it('reads budget from the live lines and spend from the period facts', () => {
    const line = plan.lines.find((l) => l.budget > 0)!;
    const channel = channels.find((c) => c.id === line.channelId)!;
    const totals = totalsOf(channel, line.brandId, MIX_PERIODS[0].id, 'linear');
    expect(totals.budgetPlanned).toBe(add(plan.lines.filter((l) => l.brandId === line.brandId && l.channelId === channel.id).map((l) => l.budget)));
    expect(totals.spend).toBe(plan.periodFacts.find((f) => f.brandId === line.brandId && f.channelId === channel.id && f.periodId === MIX_PERIODS[0].id)?.spend ?? 0);
    expect(totals.budgetApproved).toBeLessThanOrEqual(totals.budgetPlanned);
  });

  it('lists failed deliveries but does not count them as touches', () => {
    let failed = 0;
    for (const brand of db.brands) {
      for (const period of MIX_PERIODS) {
        const campaignIds = db.campaigns.filter((c) => c.brandId === brand.id).map((c) => c.id);
        for (const channel of linked) {
          const totals = totalsOf(channel, brand.id, period.id, 'linear');
          const listed = deliveryExecutions(db, channel.channelId!, campaignIds, period.id);
          expect(totals.touches + totals.failedExecutions).toBe(listed.length);
          expect(totals.executions.filter((e) => e.source === 'Delivery')).toHaveLength(listed.length);
          failed += totals.failedExecutions;
        }
      }
    }
    expect(failed).toBeGreaterThan(0);
  });

  it('reads consent coverage through filterByConsent, region by region', () => {
    for (const brand of db.brands) {
      const people = brandPeople(customer.individuals, customer.relationships, brand.id);
      const coverage = consentCoverage({ kind: 'email', brandId: brand.id, people, consent: customer.consent, notices: customer.notices, relationships: customer.relationships });
      const direct = filterByConsent(people, brand.id, 'email', customer.consent, customer.notices, customer.relationships);
      expect(coverage.allowed).toBe(direct.allowed.length);
      expect(coverage.people).toBe(people.length);
      expect(add(coverage.reasons.map((r) => r.count))).toBe(direct.removed.length);
      if (people.length > 0) expect(coverage.pct).toBeCloseTo((direct.allowed.length / people.length) * 100, 6);
      const region = people[0]?.regionId;
      if (region) expect(brandPeople(customer.individuals, customer.relationships, brand.id, region).every((p) => p.regionId === region)).toBe(true);
    }
  });

  it('has no consent to cover on a channel that reaches nobody by name', () => {
    expect(consentChannelOf('out-of-home')).toBeNull();
    expect(consentChannelOf('retail-media')).toBe('ads');
    expect(consentChannelOf('direct-mail')).toBe('email');
    const coverage = consentCoverage({ kind: 'podcast', brandId: db.brands[0].id, people: [], consent: [], notices: [], relationships: [] });
    expect(coverage.pct).toBeNull();
  });

  it('builds six governed tiles, with a unit, a period, a source and one decimal place', () => {
    const totals = totalsOf(linked[0], db.brands[0].id, MIX_PERIODS[0].id, 'linear');
    const people = brandPeople(customer.individuals, customer.relationships, db.brands[0].id);
    const coverage = consentCoverage({ kind: linked[0].kind, brandId: db.brands[0].id, people, consent: customer.consent, notices: customer.notices, relationships: customer.relationships });
    const tiles = channelTiles({ totals, coverage, currency: 'USD', masked: false, conversionLabel: 'sales' });
    expect(tiles.map((t) => t.name)).toEqual(['Budget', 'Spend', 'Consent coverage', 'Executions', 'Conversions credited', 'Connector results']);
    for (const tile of tiles) {
      expect(tile.unitLabel).toBeTruthy();
      expect(tile.periodLabel).toBeTruthy();
      expect(tile.sourceLabel).toBeTruthy();
      expect(tile.definition).toBeTruthy();
    }
    expect(tiles[2].valueText).toMatch(/^\d+\.\d%$/);
    const masked = channelTiles({ totals, coverage, currency: 'USD', masked: true, conversionLabel: 'sales' });
    expect(masked.filter((t) => t.masked).map((t) => t.name)).toEqual(['Budget', 'Spend', 'Consent coverage', 'Conversions credited', 'Connector results']);
    expect(masked.every((t) => t.valueHint === undefined)).toBe(true);
  });

  it('shows a brand only the channels SC-09 lets it use', () => {
    for (const brand of db.brands) {
      const model = businessModelOf(brand.id, edb);
      const kinds = registerRows(channels, model).map((c) => c.kind);
      if (model === 'B2B') expect(kinds).not.toContain('retail-media');
      if (model === 'B2C') expect(kinds).not.toContain('webinar');
    }
  });

  it('asks finance to look again when cost changes after review', () => {
    expect(costReviewState(100)).toBe('Not reviewed');
    expect(costReviewState(100, { reviewedAmount: 100 })).toBe('Reviewed');
    expect(costReviewState(120, { reviewedAmount: 100 })).toBe('Changed since review');
    for (const review of seed.costReviews) {
      const channel = channels.find((c) => c.id === review.channelId)!;
      const amount = reviewableCost({ channel, brandId: review.brandId, periodId: review.periodId, results: seed.results, retailRows: seed.retailRows });
      expect(costReviewState(amount, review)).toBe('Reviewed');
    }
  });
});

describe('periods', () => {
  it('reads a quarter into its dates', () => {
    expect(periodRange('2026-Q3')).toEqual({ start: '2026-07-01', end: '2026-09-30' });
    expect(periodRange('2026-Q1')).toEqual({ start: '2026-01-01', end: '2026-03-31' });
    expect(periodRange('2025-Q4')).toEqual({ start: '2025-10-01', end: '2025-12-31' });
    expect(inPeriod('2026-07-01T08:00:00Z', '2026-Q3')).toBe(true);
    expect(inPeriod('2026-06-30', '2026-Q3')).toBe(false);
  });
});

describe('the mounted page', () => {
  const pack = 'default' as const;
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getConnectorsSeed(pack);
  const plan = getChannelsSeed(pack);
  const { channels } = getChannelCreativeSeed(pack);
  const modelOf = (id: string) => businessModelOf(id, edb);
  const b2b = db.brands.find((b) => modelOf(b.id) === 'B2B')!;
  const b2c = db.brands.find((b) => modelOf(b.id) === 'B2C')!;
  const manager = db.stakeholders.find((s) => s.role === 'Campaign Manager')!;

  const view = {} as {
    setups: ConnectorSetup[];
    codes: TrackingCode[];
    results: ResultRow[];
    retailRows: RetailRow[];
    batches: { id: string; status: string; accepted: number; rejected: number; fileError: string; fileName: string }[];
    reviews: { channelId: string; reviewedAmount: number }[];
    sources: { id: string; status: string; lastSuccessAt: string }[];
  };

  function Probe() {
    view.setups = useCollection<ConnectorSetup>(CONNECTOR_COLLECTIONS.setups, seed.setups).records;
    view.codes = useCollection<TrackingCode>(CONNECTOR_COLLECTIONS.codes, seed.codes).records;
    view.results = useCollection<ResultRow>(CONNECTOR_COLLECTIONS.results, seed.results).records;
    view.retailRows = useCollection<RetailRow>(CONNECTOR_COLLECTIONS.retailRows, seed.retailRows).records;
    view.batches = useCollection(CONNECTOR_COLLECTIONS.batches, seed.batches).records;
    view.reviews = useCollection(CONNECTOR_COLLECTIONS.costReviews, seed.costReviews).records;
    view.sources = useCollection(CONNECTOR_COLLECTIONS.retailSources, seed.retailSources).records;
    return null;
  }

  function ScopeTo({ scope, children }: { scope: Scope; children: ReactNode }) {
    const { setScope } = useScope();
    useEffect(() => setScope(scope), [scope, setScope]);
    return children;
  }

  const mount = (path: string, role: AppRole = 'CMO', scope: Scope = {}) => {
    localStorage.setItem('marcomm-role', role);
    return render(
      h(
        MemoryRouter,
        { initialEntries: [path] },
        h(
          RoleProvider,
          null,
          h(
            ScopeProvider,
            null,
            h(DataProvider, null, h(TooltipProvider, null, h(ScopeTo, { scope, children: h(ConnectorsPage) }), h(Probe), h(ConnectorsControls))),
          ),
        ),
      ) as never,
    );
  };

  const options = (label: string) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    const offered = screen.getAllByRole('option').map((o) => o.textContent ?? '');
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    return offered;
  };
  const pick = (label: string, option: string | RegExp) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };
  const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const rowsOf = (list: string) => screen.queryAllByTestId(`${list}-row`);
  const row = (list: string, id: string) => rowsOf(list).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
  const search = (list: string, value: string) => fireEvent.change(screen.getByLabelText(`Search ${list}`), { target: { value } });

  beforeEach(() => {
    localStorage.clear();
    exportCsv.mockClear();
    Element.prototype.scrollIntoView = () => undefined;
    Element.prototype.hasPointerCapture = () => false;
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows the active scope, and links to the platform registry instead of repeating it', () => {
    mount('/connectors', 'CMO', { brandId: b2c.id });
    expect(screen.getByText(new RegExp(`Scope: ${b2c.name}`))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Platform connectors' })).toHaveAttribute('href', '/integrations');
    expect(screen.getByText('All feeds simulated')).toBeInTheDocument();
    cleanup();
    mount('/connectors', 'Executive');
    expect(screen.queryByRole('link', { name: 'Platform connectors' })).not.toBeInTheDocument();
  });

  describe('FR-5.3.01 connector setup', () => {
    const draft = seed.setups.find((s) => s.brandId === b2c.id && kindOf(pack, s.channelId) === 'sampling')!;

    it('refuses to mark a channel live with a field missing, and keeps what was entered', () => {
      mount('/connectors?tab=setup');
      search('connector-setups', draft.id);
      expect(within(row('connector-setups', draft.id)).getByText('Set cost per trial.')).toBeInTheDocument();
      click(`Open connector ${draft.id}`);

      expect(screen.getByTestId('live-blockers')).toHaveTextContent('Set cost per trial.');
      type('Trials (required)', '4200');
      click('Mark live');

      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByRole('alert')).toHaveTextContent('Cost per trial is required.');
      expect(within(dialog).getByLabelText('Trials (required)')).toHaveValue('4200');
      expect(view.setups.find((s) => s.id === draft.id)?.status).toBe('Draft');
    });

    it('marks it live once every required field is set', () => {
      mount('/connectors?tab=setup');
      search('connector-setups', draft.id);
      click(`Open connector ${draft.id}`);
      type('Cost per trial (required)', '1.85');
      expect(screen.queryByTestId('live-blockers')).not.toBeInTheDocument();
      click('Mark live');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      const saved = view.setups.find((s) => s.id === draft.id)!;
      expect(saved).toMatchObject({ status: 'Live', liveSince: TODAY });
      expect(saved.values.cost_per_trial).toBe('1.85');
      expect(within(row('connector-setups', draft.id)).getByText('Live')).toBeInTheDocument();
    });

    it('refuses to clear a required field on a live connector', () => {
      const live = seed.setups.find((s) => s.status === 'Live' && kindOf(pack, s.channelId) === 'affiliate')!;
      mount('/connectors?tab=setup');
      search('connector-setups', live.id);
      click(`Open connector ${live.id}`);
      type('Clicks (required)', '');
      click('Save');
      expect(screen.getByRole('dialog')).toHaveTextContent('Clicks is required.');
      expect(view.setups.find((s) => s.id === live.id)?.values.clicks).toBe(live.values.clicks);
    });

    it('holds an unclassified channel back with a way to the register', () => {
      const partner = seed.setups.find((s) => kindOf(pack, s.channelId) === 'partner')!;
      mount('/connectors?tab=setup');
      search('connector-setups', partner.id);
      click(`Open connector ${partner.id}`);
      click('Mark live');
      expect(screen.getByRole('dialog')).toHaveTextContent('Give this channel a PESO class in the register.');
      expect(screen.getByRole('link', { name: 'Open the channel register' })).toHaveAttribute('href', '/channels');
      expect(view.setups.find((s) => s.id === partner.id)?.status).toBe('Draft');
    });

    it('creates a connector per brand and product, offering only channels the brand may use', () => {
      mount('/connectors?tab=setup');
      click('New connector');
      pick('Brand', b2b.name);
      expect(options('Channel')).not.toContain('Retail media');
      expect(options('Channel')).toContain('Webinars');
      pick('Brand', b2c.name);
      expect(options('Channel')).toContain('Retail media');
      expect(options('Channel')).not.toContain('Webinars');
      const product = edb.products.filter((p) => p.brandId === b2c.id)[1];
      pick('Product', product.name);
      pick('Channel', 'Podcast');
      const before = view.setups.length;
      const taken = seed.setups.find((s) => s.brandId === b2c.id && s.productId === product.id && kindOf(pack, s.channelId) === 'podcast');
      click('Save');
      if (taken) {
        expect(screen.getByRole('dialog')).toHaveTextContent('already have a connector');
        expect(view.setups).toHaveLength(before);
      } else {
        expect(view.setups).toHaveLength(before + 1);
        expect(view.setups[view.setups.length - 1]).toMatchObject({ brandId: b2c.id, productId: product.id, status: 'Draft' });
      }
    });

    it('lists the template for each channel type, narrowed by SC-09', () => {
      mount('/connectors?tab=setup', 'CMO', { brandId: b2b.id });
      const kinds = rowsOf('connector-templates').map((r) => channels.find((c) => c.id === r.getAttribute('data-row-id'))?.kind);
      expect(kinds).toEqual(expect.arrayContaining(['partner', 'event', 'webinar']));
      expect(kinds).not.toContain('retail-media');
      expect(kinds).not.toContain('sampling');
    });

    it('sorts, filters and exports the list', () => {
      mount('/connectors?tab=setup');
      fireEvent.click(screen.getByRole('button', { name: 'Status' }));
      fireEvent.click(screen.getAllByRole('button', { name: /Export CSV/ })[0]);
      const [name, rows] = exportCsv.mock.calls[0];
      expect(name).toBe('connector-setups.csv');
      expect(rows).toHaveLength(seed.setups.length);
      expect(Object.keys(rows[0])).toEqual(expect.arrayContaining(['Channel', 'Brand', 'Status']));
    });
  });

  describe('FR-5.3.02 codes and links', () => {
    const flaggedCode = seed.codes.find((c) => outsideWindowUses(c, db.campaigns.find((k) => k.id === c.campaignId)).length > 0)!;
    const clean = seed.codes.find((c) => c.uses.length > 0 && outsideWindowUses(c, db.campaigns.find((k) => k.id === c.campaignId)).length === 0)!;

    it('lists status and usage, and flags the seeded code', () => {
      mount('/connectors?tab=codes');
      expect(screen.getByTestId('codes-flagged')).toBeInTheDocument();
      const seeded = within(row('connector-codes', flaggedCode.id));
      expect(seeded.getByText(/outside window/)).toBeInTheDocument();
      expect(seeded.getByText(usageCount(flaggedCode).toLocaleString('en-US'))).toBeInTheDocument();
      expect(within(row('connector-codes', clean.id)).getByText('In window')).toBeInTheDocument();
    });

    it('flags a code the moment a use lands outside its window', () => {
      const campaign = db.campaigns.find((c) => c.id === clean.campaignId)!;
      mount('/connectors?tab=codes');
      /* ADMIN-002, CONN-008: a redemption is simulated from Administration > Demo controls only. */
      expect(screen.queryByRole('button', { name: `Record a use of ${clean.value}` })).not.toBeInTheDocument();
      const panel = within(screen.getByRole('group', { name: 'Channel connectors' }));
      fireEvent.keyDown(panel.getByRole('combobox', { name: 'Code' }), { key: 'ArrowDown' });
      fireEvent.click(screen.getByRole('option', { name: codeAddress(clean) }));
      click('Simulate a redemption');
      type('Used on', '2020-01-01');
      type('Uses', '2');
      click('Record use');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(within(row('connector-codes', clean.id)).getByText('2 uses outside window')).toBeInTheDocument();
      expect(usageCount(view.codes.find((c) => c.id === clean.id)!)).toBe(usageCount(clean) + 2);
      expect(campaign.startDate > '2020-01-01').toBe(true);
    });

    it('refuses a duplicate, keeps the entry, and then issues a unique code for a persona', () => {
      mount('/connectors?tab=codes');
      const before = view.codes.length;
      click('New code or link');
      const channel = channels.find((c) => c.id === clean.channelId)!;
      pick('Brand', db.brands.find((b) => b.id === clean.brandId)!.name);
      pick('Channel', channel.name);
      pick('Campaign', db.campaigns.find((c) => c.id === clean.campaignId)!.name);
      type('Promo code', clean.kind === 'Promo code' ? clean.value.toLowerCase() : seed.codes.find((c) => c.kind === 'Promo code')!.value.toLowerCase());
      click('Issue code');
      expect(screen.getByRole('dialog')).toHaveTextContent('already exists');
      expect(view.codes).toHaveLength(before);
      expect(screen.getByLabelText('Promo code')).not.toHaveValue('');

      click('Suggest');
      const persona = options('Persona')[1];
      pick('Persona', persona);
      click('Issue code');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(view.codes).toHaveLength(before + 1);
      const [issued] = view.codes;
      expect(issued).toMatchObject({ channelId: clean.channelId, campaignId: clean.campaignId, uses: [] });
      expect(issued.personaId).not.toBe('');
    });

    it('asks a link for its destination, and shows it under the simulated domain', () => {
      mount('/connectors?tab=codes');
      click('New code or link');
      pick('Kind', 'Redirect link');
      pick('Brand', db.brands.find((b) => b.id === clean.brandId)!.name);
      pick('Channel', channels.find((c) => c.id === clean.channelId)!.name);
      pick('Campaign', db.campaigns.find((c) => c.id === clean.campaignId)!.name);
      type('Link path', 'autumn-launch');
      click('Issue link');
      expect(screen.getByRole('dialog')).toHaveTextContent('full https address');
      type('Destination', 'https://www.example.com/autumn');
      click('Issue link');
      expect(screen.getByText('https://go.example.com/autumn-launch')).toBeInTheDocument();
    });
  });

  describe('FR-5.3.03 results import', () => {
    it('rejects a file with a missing campaign ID by row number, then releases it inline', () => {
      mount('/connectors?tab=import');
      const accepted = view.results.filter((r) => r.status === 'Accepted').length;
      const batches = view.batches.length;

      click('Use sample with missing IDs');
      click('Check file');
      expect(screen.getByTestId('file-error')).toHaveTextContent('File rejected: campaign ID is missing on rows 3, 4.');
      expect(screen.getByRole('button', { name: /^Import/ })).toBeDisabled();
      expect(view.batches).toHaveLength(batches + 1);
      expect(view.batches[0]).toMatchObject({ status: 'Rejected', accepted: 0 });
      expect(view.results.filter((r) => r.status === 'Accepted')).toHaveLength(accepted);

      const campaignId = screen.getAllByTestId('staged-row')[0].children[1].textContent ?? '';
      type('Row 3 campaign_id', campaignId);
      expect(screen.getByTestId('file-error')).toHaveTextContent('on row 4.');
      type('Row 4 campaign_id', campaignId);
      expect(screen.queryByTestId('file-error')).not.toBeInTheDocument();

      click('Import 3 valid rows');
      expect(screen.queryByTestId('import-preview')).not.toBeInTheDocument();
      expect(view.results.filter((r) => r.status === 'Accepted')).toHaveLength(accepted + 3);
      expect(view.batches[0]).toMatchObject({ status: 'Imported', accepted: 3, rejected: 0, fileName: 'sample-missing-campaign.csv' });
    });

    it('shows a seeded refused file with its row numbers in the history', () => {
      mount('/connectors?tab=import');
      expect(screen.getAllByTestId('batch-file-error')[0]).toHaveTextContent('rows 3, 5');
    });

    it('saves a bad row as rejected with its reason, for correcting later', () => {
      const { setup, kind, campaignId } = liveSetup(pack);
      const t = template(kind);
      const channel = channels.find((c) => c.id === setup.channelId)!;
      mount('/connectors?tab=import');
      pick('Connector', new RegExp(`^${channel.name}, ${db.brands.find((b) => b.id === setup.brandId)!.name}, `));
      const cols = ['campaign_id', 'week', ...resultFields(t).map((f) => f.key)];
      const nums = resultFields(t).map(() => '7').join(',');
      type('Results CSV', [cols.join(','), `${campaignId},2026-06-29,${nums}`, `CMP-777,2026-07-06,${nums}`].join('\n'));
      click('Check file');
      expect(screen.getByLabelText('Row 3 campaign_id')).toHaveValue('CMP-777');
      expect(within(screen.getByTestId('import-preview')).getByText(/Row 3: unknown campaign "CMP-777"/)).toBeInTheDocument();

      const before = view.results.length;
      click('Import 1 valid row');
      expect(view.results).toHaveLength(before + 2);
      expect(view.results[1]).toMatchObject({ status: 'Rejected', campaignId: 'CMP-777' });
      expect(view.batches[0]).toMatchObject({ status: 'Imported with rejections', accepted: 1, rejected: 1 });
    });

    it('corrects a rejected row inline, and it joins the accepted results', () => {
      const rejected = seed.results.find((r) => r.status === 'Rejected' && r.campaignId === 'CMP-999')!;
      const good = db.campaigns.find((c) => c.brandId === rejected.brandId)!;
      mount('/connectors?tab=import');
      expect(within(row('connector-rejected', rejected.id)).getByText(rejected.reason)).toBeInTheDocument();

      type(`${rejected.id} campaign_id`, 'CMP-404');
      click(`Correct row ${rejected.id}`);
      expect(view.results.find((r) => r.id === rejected.id)).toMatchObject({ status: 'Rejected', campaignId: 'CMP-404' });
      expect(within(row('connector-rejected', rejected.id)).getByText(/unknown campaign "CMP-404"/)).toBeInTheDocument();
      expect(screen.getByLabelText(`${rejected.id} campaign_id`)).toHaveValue('CMP-404');

      type(`${rejected.id} campaign_id`, good.id);
      click(`Correct row ${rejected.id}`);
      expect(view.results.find((r) => r.id === rejected.id)).toMatchObject({ status: 'Accepted', campaignId: good.id, reason: '' });
      expect(row('connector-rejected', rejected.id)).toBeUndefined();
      expect(row('connector-results', rejected.id)).toBeDefined();
      const batch = seed.batches.find((b) => b.id === rejected.batchId)!;
      expect(view.batches.find((b) => b.id === batch.id)).toMatchObject({ accepted: batch.accepted + 1, rejected: batch.rejected - 1 });
    });

    it('runs the simulated feed once, then says it has caught up', () => {
      const { setup } = liveSetup(pack);
      const channel = channels.find((c) => c.id === setup.channelId)!;
      mount('/connectors?tab=import');
      pick('Connector', new RegExp(`^${channel.name}, ${db.brands.find((b) => b.id === setup.brandId)!.name}, `));
      const before = view.results.length;
      click('Run API feed');
      expect(view.results.length).toBeGreaterThan(before);
      expect(view.batches[0].fileName).toContain('Feed, week of 2026-08-03');
      const after = view.results.length;
      click('Run API feed');
      expect(view.results).toHaveLength(after);
    });

    it('holds an agency to its assigned campaigns and its own uploads', () => {
      const agency = agencyScopeForRole(db, AGENCY_MANAGER_ROLE)!;
      const held = db.stakeholders.find((s) => s.role === AGENCY_MANAGER_ROLE)!.brandIds;
      const own = visibleCampaigns(db.campaigns, held, {}, agency.campaignIds)[0];
      const notOurs = db.campaigns.find((c) => held.includes(c.brandId) && !agency.campaignIds.has(c.id))!;
      const setup = seed.setups.find((s) => s.brandId === own.brandId && s.status === 'Live' && kindOf(pack, s.channelId) !== 'retail-media')!;
      const t = template(kindOf(pack, setup.channelId));

      mount('/connectors', AGENCY_MANAGER_ROLE);
      expect(screen.getByRole('tab', { name: /Results import/ })).toHaveAttribute('data-state', 'active');
      pick('Connector', new RegExp(`^${channels.find((c) => c.id === setup.channelId)!.name}, ${db.brands.find((b) => b.id === own.brandId)!.name}`));
      const cols = ['campaign_id', 'week', ...resultFields(t).map((f) => f.key)];
      const nums = resultFields(t).map(() => '7').join(',');
      type('Results CSV', [cols.join(','), `${own.id},2026-06-29,${nums}`, `${notOurs.id},2026-07-06,${nums}`].join('\n'));
      click('Check file');
      expect(within(screen.getByTestId('import-preview')).getByText(new RegExp(`Row 3: campaign ${notOurs.id} is not assigned to your agency`))).toBeInTheDocument();
      click('Import 1 valid row');
      expect(view.results[0]).toMatchObject({ status: 'Accepted', campaignId: own.id });
      expect(view.results[1]).toMatchObject({ status: 'Rejected', campaignId: notOurs.id });

      for (const shown of rowsOf('connector-results')) {
        const result = view.results.find((r) => r.id === shown.getAttribute('data-row-id'))!;
        expect(agency.campaignIds.has(result.campaignId)).toBe(true);
      }
      expect(within(rowsOf('connector-results')[0]).getByText('Restricted')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Export CSV/ })).not.toBeInTheDocument();
    });

    it('gives someone who is not an owner nothing to upload to', () => {
      mount('/connectors?tab=import', 'PR Manager');
      expect(screen.getByText('Nothing to upload to here')).toBeInTheDocument();
      expect(screen.queryByLabelText('Results CSV')).not.toBeInTheDocument();
    });
  });

  describe('FR-5.3.04 retail media feed', () => {
    const stray = seed.retailRows.find((r) => r.campaignId === '' && r.brandId === b2c.id)!;
    const tile = (name: string) =>
      screen.getAllByTestId('governed-tile').find((t) => t.textContent?.includes(name)) as HTMLElement;
    const sales = (name: string) => Number((within(tile(name)).getByText(/^[\d,]+$/).textContent ?? '').replace(/,/g, ''));

    it('lists unmatched rows, and mapping one moves it into the matched totals', () => {
      mount('/connectors?tab=retail', 'CMO', { brandId: b2c.id });
      const [matched, unmatched, received] = [sales('Matched retailer sales'), sales('Unmatched retailer sales'), sales('Received retailer sales')];
      expect(matched + unmatched).toBe(received);
      expect(row('retail-unmatched', stray.id)).toBeDefined();

      const campaign = db.campaigns.find((c) => c.brandId === b2c.id)!;
      pick(`Campaign for ${stray.id}`, campaign.name);
      click(`Map ${stray.id}`);

      expect(view.retailRows.find((r) => r.id === stray.id)).toMatchObject({ campaignId: campaign.id, matchedBy: 'Manual' });
      expect(row('retail-unmatched', stray.id)).toBeUndefined();
      expect(row('retail-matched', stray.id)).toBeDefined();
      expect(sales('Matched retailer sales')).toBe(matched + stray.sales);
      expect(sales('Unmatched retailer sales')).toBe(unmatched - stray.sales);
      expect(sales('Received retailer sales')).toBe(received);

      click(`Clear mapping of ${stray.id}`);
      expect(row('retail-unmatched', stray.id)).toBeDefined();
      expect(sales('Matched retailer sales')).toBe(matched);
    });

    it('shows a failed portal with its last sync and a retry that restores it', () => {
      const failed = seed.retailSources.find((s) => s.status === 'Failed' && s.brandId === b2c.id)!;
      mount('/connectors?tab=retail', 'CMO', { brandId: b2c.id });
      const line = row('retail-sources', failed.id);
      expect(within(line).getByText('Failed')).toBeInTheDocument();
      expect(line.textContent).toContain('UTC');
      const before = view.retailRows.length;
      click(`Retry ${failed.retailer} ${failed.id}`);
      expect(view.sources.find((s) => s.id === failed.id)).toMatchObject({ status: 'Connected' });
      expect(view.sources.find((s) => s.id === failed.id)?.lastSuccessAt).not.toBe(failed.lastSuccessAt);
      expect(view.retailRows.length).toBeGreaterThan(before);
      const pulled = view.retailRows.slice(0, view.retailRows.length - before);
      expect(pulled.some((r) => r.campaignId === '')).toBe(true);
    });

    it('takes a weekly export, keeping the code it cannot place for mapping', () => {
      mount('/connectors?tab=retail', 'CMO', { brandId: b2c.id });
      const before = view.retailRows.length;
      click('Use sample file');
      click('Check export');
      expect(screen.getByText('1 row will wait for manual mapping.')).toBeInTheDocument();
      click('Import 2 rows');
      expect(view.retailRows).toHaveLength(before + 2);
      const added = view.retailRows.slice(0, 2);
      expect(added.map((r) => r.matchedBy)).toEqual(['Code', '']);
      expect(row('retail-unmatched', added[1].id)).toBeDefined();
    });

    it('keeps a bad export line on screen to correct, and imports nothing until then', () => {
      const campaign = db.campaigns.find((c) => c.brandId === b2c.id)!;
      mount('/connectors?tab=retail', 'CMO', { brandId: b2c.id });
      type('Weekly export CSV', `week,campaign_code,impressions,sales,cost\n2026-06-29,${campaign.id},many,1,5`);
      click('Check export');
      expect(screen.getByRole('button', { name: 'Import 1 row' })).toBeDisabled();
      type('Row 2 impressions', '500');
      expect(screen.getByRole('button', { name: 'Import 1 row' })).toBeEnabled();
    });

    it('leaves the feed read-only for anyone but the owner', () => {
      mount('/connectors?tab=retail', 'Executive', { brandId: b2c.id });
      expect(screen.queryByLabelText('Weekly export CSV')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^(Retry|Pull) / })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Map / })).not.toBeInTheDocument();
      expect(screen.getAllByText('The channel owner maps this row').length).toBeGreaterThan(0);
    });

    it('hides the feed from a B2B-only brand (SC-09)', () => {
      mount('/connectors?tab=retail', 'CMO', { brandId: b2b.id });
      expect(screen.getByText('No retail media feed in this scope')).toBeInTheDocument();
    });
  });

  describe('FR-5.3.05 channel view', () => {
    const period = MIX_PERIODS[0].id;
    const path = (channelId: string, brandId: string) => `/connectors?tab=channels&channel=${channelId}&brand=${brandId}&period=${period}`;
    const linkedChannel = channels.find((c) => c.channelId === 'CHN-001')!;
    const brandId = b2c.id;

    it('gives each channel its own view with owner, budget, consent, executions and performance', () => {
      mount(path(linkedChannel.id, brandId));
      expect(screen.getByTestId('channel-detail')).toHaveAttribute('data-channel-id', linkedChannel.id);
      expect(screen.getByRole('heading', { name: linkedChannel.name })).toBeInTheDocument();
      expect(screen.getByTestId('channel-owner')).toHaveTextContent(db.stakeholders.find((s) => s.id === linkedChannel.ownerStakeholderId)!.name);
      const tiles = within(screen.getByTestId('channel-tiles'));
      for (const name of ['Budget', 'Spend', 'Consent coverage', 'Executions', 'Conversions credited', 'Connector results']) {
        expect(tiles.getAllByText(name).length).toBeGreaterThan(0);
      }
      expect(screen.getByTestId('consent-panel')).toBeInTheDocument();
      expect(screen.getByText('Performance by campaign')).toBeInTheDocument();
    });

    it('opens from the list and comes back', () => {
      mount(`/connectors?tab=channels&brand=${brandId}`);
      expect(rowsOf('connector-channels').length).toBe(registerRows(channels, modelOf(brandId)).length);
      click(`Open ${linkedChannel.name}`);
      expect(screen.getByTestId('channel-detail')).toBeInTheDocument();
      click('All channels');
      expect(screen.queryByTestId('channel-detail')).not.toBeInTheDocument();
    });

    it('shows totals that match attribution for the same channel and period', () => {
      const brands = db.brands.filter((b) => db.campaigns.some((c) => c.brandId === b.id));
      for (const brand of brands) {
        mount(path(linkedChannel.id, brand.id));
        const check = screen.getByTestId('attribution-check');
        expect(within(check).getByText('Totals match')).toBeInTheDocument();
        const [touches, credited] = screen.getAllByTestId('attribution-row');
        const periodDb = { ...db, metricResults: db.metricResults.filter((m) => inPeriod(m.period, period)) };
        const campaigns = db.campaigns.filter((c) => c.brandId === brand.id);
        const expected = add(campaigns.map((c) => attributeCampaign(periodDb, c.id, 'linear').allocations.find((a) => a.channelId === 'CHN-001')?.value ?? 0));
        expect(Number(credited.getAttribute('data-page'))).toBeCloseTo(expected, 6);
        expect(Number(credited.getAttribute('data-attribution'))).toBeCloseTo(expected, 6);
        expect(touches.getAttribute('data-page')).toBe(touches.getAttribute('data-attribution'));
        cleanup();
      }
    });

    it('keeps matching when the attribution model changes', () => {
      mount(path(linkedChannel.id, brandId));
      pick('Attribution model', 'Last touch');
      expect(within(screen.getByTestId('attribution-check')).getByText('Totals match')).toBeInTheDocument();
    });

    it('says when nothing feeds attribution for a channel, rather than claim a match', () => {
      const noSource = channels.find((c) => c.kind === 'analyst-relations')!;
      mount(path(noSource.id, b2b.id));
      const check = within(screen.getByTestId('attribution-check'));
      expect(check.getByText('No attribution source')).toBeInTheDocument();
      expect(check.queryByText('Totals match')).not.toBeInTheDocument();
      expect(screen.getByTestId('attribution-check')).toHaveTextContent('no seed channel, no tracking template');
    });

    it('covers a connector channel: its results reach attribution and the totals match', () => {
      const connectorOnly = channels.find((c) => c.kind === 'affiliate')!;
      mount(path(connectorOnly.id, brandId));
      const check = within(screen.getByTestId('attribution-check'));
      expect(check.getByText('Totals match')).toBeInTheDocument();
      expect(check.queryByText('No attribution source')).not.toBeInTheDocument();
    });

    it('moves a channel total when a feed lands, and attribution moves with it', () => {
      const { setup } = liveSetup(pack);
      const channel = channels.find((c) => c.id === setup.channelId)!;
      const brand = db.brands.find((b) => b.id === setup.brandId)!;
      mount(`/connectors?tab=import&channel=${channel.id}&brand=${brand.id}&period=${period}`);
      const connectorRows = () => Number(/(\d+) connector rows/.exec(within(screen.getByTestId('channel-tiles')).getByText(/connector rows/).textContent ?? '')?.[1]);

      fireEvent.mouseDown(screen.getByRole('tab', { name: 'Channel view' }));
      const before = connectorRows();
      fireEvent.mouseDown(screen.getByRole('tab', { name: /Results import/ }));
      pick('Connector', new RegExp(`^${channel.name}, ${brand.name}, `));
      const stored = view.results.length;
      click('Run API feed');
      const added = view.results.length - stored;
      expect(added).toBeGreaterThan(0);

      fireEvent.mouseDown(screen.getByRole('tab', { name: 'Channel view' }));
      expect(connectorRows()).toBe(before + added);
      expect(within(screen.getByTestId('attribution-check')).getByText('Totals match')).toBeInTheDocument();
    });

    it('lets finance review cost, and nobody else', () => {
      const accepted = seed.results.find((r) => r.status === 'Accepted' && inPeriod(r.week, period) && !seed.costReviews.some((c) => c.brandId === r.brandId && c.channelId === r.channelId))!;
      const url = path(accepted.channelId, accepted.brandId);
      mount(url, 'CMO');
      expect(within(screen.getByTestId('cost-review')).queryByRole('button', { name: 'Mark cost reviewed' })).not.toBeInTheDocument();
      cleanup();

      mount(url, FINANCE_ROLE);
      const card = within(screen.getByTestId('cost-review'));
      expect(card.getByText('Not reviewed')).toBeInTheDocument();
      fireEvent.click(card.getByRole('button', { name: 'Mark cost reviewed' }));
      expect(card.getByText('Reviewed')).toBeInTheDocument();
      expect(view.reviews[0].channelId).toBe(accepted.channelId);
      expect(card.getByRole('button', { name: 'Mark cost reviewed' })).toBeDisabled();
    });

    it('masks budget, consent and attribution for an agency, which has no export at all', () => {
      const agency = agencyScopeForRole(db, AGENCY_MANAGER_ROLE)!;
      const held = db.stakeholders.find((s) => s.role === AGENCY_MANAGER_ROLE)!.brandIds;
      const own = visibleCampaigns(db.campaigns, held, {}, agency.campaignIds)[0];
      mount(`/connectors?tab=channels&brand=${own.brandId}`, AGENCY_MANAGER_ROLE);
      const first = within(rowsOf('connector-channels')[0]);
      expect(first.getAllByText('Restricted').length).toBeGreaterThanOrEqual(3);
      expect(screen.queryByRole('button', { name: /Export CSV/ })).not.toBeInTheDocument();

      click(`Open ${linkedChannel.name}`);
      expect(within(screen.getByTestId('channel-tiles')).getAllByText('Restricted')).toHaveLength(5);
      expect(screen.queryByTestId('consent-panel')).not.toBeInTheDocument();
      expect(screen.queryByTestId('cost-review')).not.toBeInTheDocument();
    });
  });

  describe('scope and roles', () => {
    it('shows a person only the brands they hold (SC-04)', () => {
      const missed = db.brands.find((b) => !manager.brandIds.includes(b.id))!;
      mount('/connectors?tab=setup', 'Campaign Manager');
      const shown = rowsOf('connector-setups').map((r) => seed.setups.find((s) => s.id === r.getAttribute('data-row-id'))!);
      expect(shown.every((s) => manager.brandIds.includes(s.brandId))).toBe(true);
      expect(shown.some((s) => s.brandId === missed.id)).toBe(false);
    });

    it('stays on held brands when the scope is pointed at another (FR-X4.03)', () => {
      const missed = db.brands.find((b) => !manager.brandIds.includes(b.id))!;
      mount('/connectors?tab=setup', 'Campaign Manager', { brandId: missed.id });
      expect(screen.queryByText('No brand of yours is in this scope')).not.toBeInTheDocument();
      expect(document.body).not.toHaveTextContent(missed.name);
    });

    it('narrows codes to the region in the scope switcher', () => {
      const region = db.regions[0];
      mount('/connectors?tab=codes', 'CMO', { regionId: region.id });
      for (const shown of rowsOf('connector-codes')) {
        const code = seed.codes.find((c) => c.id === shown.getAttribute('data-row-id'))!;
        expect(db.campaigns.find((c) => c.id === code.campaignId)?.regionIds).toContain(region.id);
      }
    });

    it('lets a non-owner read, and write nothing', () => {
      mount('/connectors?tab=codes', 'PR Manager');
      expect(screen.queryByRole('button', { name: 'New code or link' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Record a use/ })).not.toBeInTheDocument();
    });

    it('keeps planned figures out of an agency setup list', () => {
      mount('/connectors?tab=setup', AGENCY_MANAGER_ROLE);
      expect(screen.queryByRole('button', { name: /^Open connector/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'New connector' })).not.toBeInTheDocument();
    });

    it('audits a write through the store', async () => {
      const clean = seed.codes[0];
      mount('/connectors?tab=codes');
      await act(async () => {
        click(`${clean.paused ? 'Resume' : 'Pause'} ${clean.value}`);
      });
      /* CONN-008: a pause is confirmed with a reason. */
      if (!clean.paused) {
        const dialog = within(screen.getByTestId('decision-confirm'));
        fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'Code leaked on a deals forum.' } });
        fireEvent.click(dialog.getByRole('button', { name: 'Pause' }));
      }
      await waitFor(() => expect(view.codes.find((c) => c.id === clean.id)?.paused).toBe(!clean.paused));
    });
  });
});
