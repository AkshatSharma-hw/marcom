/**
 * X4 Roles, views and privileges: the acceptance checks of FR-X4.01 to FR-X4.06,
 * SC-04, SC-05 and SC-16. The route sweep itself is in access-sweep-*.test.tsx.
 */

import { createElement } from 'react';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import App from '@/App';
import { Masked } from '@/components/marcomm/Masked';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  ACCESS_COLLECTIONS, FULL_SCOPE, accountsBrandId, accountsForViewer, clampScope, focusBrandId,
  focusRegionId, heldScope, isRestricted, refusedDimensions, scopeFromUrl, seedGrants, seededHeldScope, type AccessGrant,
  overlayAccountOwners,
} from '@/data/enterprise/access';
import { MASK, canSeeField, fieldText, maskExportRows, searchableText } from '@/data/enterprise/accessMasking';
import { OVERRIDE_BLOCKED, canOverrideObject, ownerScopeOf } from '@/data/enterprise/accessOwnerScope';
import {
  HR_ROLE, REVIEW_DEADLINE, SECURITY_ROLE, SYNC_WINDOW_MINUTES, applyAtLogin, approveRequest, canDecideLine, canRequestAccess,
  deadlineRemovals, getAccessSeed, grantFromRequest, requestRefusal, reviewOwnerOf, runSync, syncDueBy, validateRequest,
  type AccessRequest, type ReviewLine, type RoleChange,
} from '@/data/enterprise/accessReview';
import { everyone, identityOf, overlayIdOf, overlayStakeholders } from '@/data/enterprise/accessUsers';
import {
  brandsOutside, mentionReaderOf, rowVisible, scopeDB, stakeholdersFor, writeRefusal, type AccessView,
} from '@/data/enterprise/accessView';
import { getAccountsSeed } from '@/data/enterprise/accounts';
import { canOverrideClaim, getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, type ManagedAsset } from '@/data/enterprise/channelCreative';
import { getCustomerDataSeed } from '@/data/enterprise/customerData';
import { getPackDB } from '@/data/seed';
import type { AppRole, SeedDB } from '@/data/types';
import { useHeldCollection, useLiveDB } from '@/data/useLiveDB';
import { agencyMaySeeAsset, agencyScopeForRole, type AgencyScope } from '@/lib/agencyScope';
import { DEMO_PACKS, activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import {
  APP_ROLES, EXPORT_DENIED_REASONS, EXPORT_DENIED_ROLES, NAV_KEYS, ON_GROUND_ROLES, RoleProvider, canDo, canSeeNav,
} from '@/lib/rbac';
import { useScope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import { useCollection, type Collection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';
import { runDemoControl } from './sweep/demoControls';
import { MODULE_RULES } from './sweep/moduleRules';

const PACKS = Object.keys(DEMO_PACKS) as DemoPackId[];
const STORE_KEY = `marcomm-store:${activeDemoPackId()}`;

const viewFor = (role: AppRole, userId: string, pack: DemoPackId = 'default'): AccessView => {
  const held = seededHeldScope(userId, pack);
  return { ...held, role, userId, restricted: isRestricted(held) };
};

const oneBrandView = (pack: DemoPackId = 'default') => viewFor('Brand Manager', overlayIdOf('oneBrand'), pack);

/* ------------------------------------------------------------------ */
/* Seeding, on all four packs                                          */
/* ------------------------------------------------------------------ */

describe.each(PACKS)('seeding on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const seed = getAccessSeed(pack);

  it('grants every person something, from stakeholder data plus the overlay', () => {
    for (const person of everyone(pack)) {
      expect(seed.grants.some((g) => g.userId === person.id), person.name).toBe(true);
    }
    expect(seed.grants.some((g) => g.source === 'Stakeholder record')).toBe(true);
    expect(seed.grants.some((g) => g.source === 'Demo overlay')).toBe(true);
  });

  it('holds at least one single-brand and one single-region user', () => {
    const held = everyone(pack).map((p) => heldScope(p.id, seed.grants, pack));
    expect(held.some((h) => h.brandIds?.length === 1)).toBe(true);
    expect(held.some((h) => h.regionIds?.length === 1)).toBe(true);
  });

  it('gives the one-brand user exactly one brand, whatever the pack seats in the role', () => {
    const held = seededHeldScope(overlayIdOf('oneBrand'), pack);
    expect(held.brandIds).toEqual([focusBrandId(pack)]);
    expect(db.stakeholders.find((s) => s.role === 'Brand Manager')).toBeDefined();
  });

  it('seats a person on every on-ground role, whom the role lookup resolves', () => {
    for (const role of ON_GROUND_ROLES) {
      expect(identityOf(role, null, pack)?.role).toBe(role);
    }
  });

  it('seeds one pending Workday change, and reviews every person', () => {
    expect(seed.roleChanges.filter((c) => c.status === 'Pending')).toHaveLength(1);
    expect(seed.reviewLines).toHaveLength(everyone(pack).length);
    expect(seed.reviewLines.some((l) => l.decision === 'Pending')).toBe(true);
  });

  it('FR-X4.02: a sales user sees only accounts they own, and owns some', () => {
    const accounts = getAccountsSeed(pack).accounts;
    for (const key of ['sales', 'account', 'success'] as const) {
      const id = overlayIdOf(key);
      const role = overlayStakeholders(pack).find((s) => s.id === id)?.role as AppRole;
      const mine = accountsForViewer(accounts, role, id, pack);
      expect(mine.length, key).toBeGreaterThan(0);
      expect(mine.every((a) => a.ownerStakeholderId === id)).toBe(true);
      expect(mine.length).toBeLessThan(accounts.length);
    }
    expect(accounts.some((a) => a.brandIds.includes(accountsBrandId(pack)))).toBe(true);
  });

  it('SC-04: limits a one-brand user to that brand, keeping what is shared', () => {
    const view = oneBrandView(pack);
    const scoped = scopeDB(db, view, pack);
    const brand = focusBrandId(pack);
    expect(scoped.brands.map((b) => b.id)).toEqual([brand]);
    expect(scoped.campaigns.length).toBeGreaterThan(0);
    expect(scoped.campaigns.every((c) => c.brandId === brand)).toBe(true);
    expect(scoped.contents.every((c) => c.brandId === brand)).toBe(true);
    expect(scoped.ideas.every((i) => i.brandId === brand)).toBe(true);
    /* Legal boilerplate stays for everyone, word for word. */
    expect(scoped.legalClauses).toEqual(db.legalClauses);
  });

  it('SC-04: a one-brand user cannot see another brand\'s budget, audiences or assets', () => {
    const scoped = scopeDB(db, oneBrandView(pack), pack);
    const brand = focusBrandId(pack);
    const shared = new Set(getChannelCreativeSeed(pack).assets.filter((a) => a.shared).map((a) => a.id));
    expect(scoped.assets.every((a) => a.brandId === brand || shared.has(a.id))).toBe(true);
    expect(scoped.assets.length).toBeLessThan(db.assets.length);

    const mine = new Set(scoped.campaigns.map((c) => c.id));
    const allocated = scoped.budgets.flatMap((b) => b.allocations);
    expect(allocated.every((a) => mine.has(a.campaignId))).toBe(true);
    for (const budget of scoped.budgets) {
      expect(budget.amountPlanned).toBe(budget.allocations.reduce((sum, a) => sum + a.amount, 0));
    }

    const others = db.campaigns.filter((c) => c.brandId !== brand).map((c) => c.id);
    const activity = new Map(db.campaignActivities.map((a) => [a.id, a.campaignId]));
    const onlyTheirs = db.audiences.filter((audience) => {
      const reach = db.communications.filter((c) => c.audienceId === audience.id && c.campaignActivityId);
      return reach.length > 0 && reach.every((c) => others.includes(activity.get(c.campaignActivityId as string) ?? ''));
    });
    for (const audience of onlyTheirs) {
      expect(scoped.audiences.some((a) => a.id === audience.id), audience.name).toBe(false);
    }
  });
});

/* ------------------------------------------------------------------ */
/* FR-X4.01 Role matrix                                                */
/* ------------------------------------------------------------------ */

describe('FR-X4.01 role matrix', () => {
  it('view agrees with the navigation for every role and module', () => {
    for (const role of APP_ROLES) {
      for (const key of NAV_KEYS) {
        expect(canDo(role, key, 'view'), `${role} ${key}`).toBe(canSeeNav(role, key));
      }
    }
  });

  it('grants nothing on a module the role cannot open', () => {
    for (const role of APP_ROLES) {
      for (const key of NAV_KEYS.filter((k) => !canSeeNav(role, k))) {
        for (const action of ['create', 'edit', 'approve', 'export'] as const) {
          expect(canDo(role, key, action), `${role} ${key} ${action}`).toBe(false);
        }
      }
    }
  });

  it('neither claims a right a module refuses nor refuses one it grants', () => {
    for (const key of NAV_KEYS) {
      for (const role of APP_ROLES.filter((r) => canSeeNav(r, key))) {
        for (const action of ['create', 'edit', 'approve'] as const) {
          const granted = MODULE_RULES[key]?.[action]?.(role) ?? false;
          expect(canDo(role, key, action), `${role} ${key} ${action}`).toBe(granted);
        }
      }
    }
  });

  it('writes down why each role without export has none, and Agency User is one', () => {
    expect(EXPORT_DENIED_ROLES).toContain('Agency User');
    for (const role of EXPORT_DENIED_ROLES) {
      expect(EXPORT_DENIED_REASONS[role]?.length ?? 0).toBeGreaterThan(10);
      for (const key of NAV_KEYS) expect(canDo(role, key, 'export')).toBe(false);
    }
  });

  it('honours a Platform Admin override on an export cell, and only there', () => {
    const override = { id: 'MXO-1', role: 'Campaign Manager' as const, navKey: 'campaigns', allowed: false };
    expect(canDo('Campaign Manager', 'campaigns', 'export')).toBe(true);
    expect(canDo('Campaign Manager', 'campaigns', 'export', [override])).toBe(false);
    expect(canDo('Campaign Manager', 'content', 'export', [override])).toBe(true);
    expect(canDo('Campaign Manager', 'campaigns', 'edit', [override])).toBe(true);
  });
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return entry === 'test' ? [] : sourceFiles(full);
    return /\.tsx?$/.test(entry) ? [full] : [];
  });
}

describe('FR-X4.01 one export control', () => {
  const src = join(process.cwd(), 'src');
  const offenders = (pattern: RegExp, allowed: readonly string[]) =>
    sourceFiles(src)
      .map((file) => relative(src, file).split('\\').join('/'))
      .filter((file) => !allowed.includes(file) && pattern.test(readFileSync(join(src, file), 'utf8')));

  it('nothing reaches exportCsv except the shared button', () => {
    expect(offenders(/\bexportCsv\b/, ['lib/csv.ts', 'components/marcomm/ExportButton.tsx'])).toEqual([]);
  });

  it('no file writes its own export button', () => {
    expect(offenders(/>\s*Export CSV\s*</, ['components/marcomm/ExportButton.tsx'])).toEqual([]);
    expect(offenders(/createObjectURL/, ['lib/csv.ts'])).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* FR-X4.03 Scope, pure                                                */
/* ------------------------------------------------------------------ */

describe('FR-X4.03 scope rules', () => {
  const brand = focusBrandId('default');
  const held = seededHeldScope(overlayIdOf('oneBrand'), 'default');
  const other = getPackDB('default').brands.find((b) => b.id !== brand)?.id as string;

  it('clamps a selection to what is held, and leaves a held one alone', () => {
    expect(clampScope({ brandId: other }, held).brandId).toBeUndefined();
    expect(clampScope({ brandId: brand }, held).brandId).toBe(brand);
  });

  it('names the dimensions a person does not hold', () => {
    expect(refusedDimensions({ brandId: other }, held)).toEqual(['brand']);
    expect(refusedDimensions({ brandId: brand }, held)).toEqual([]);
    expect(refusedDimensions({ brandId: other }, FULL_SCOPE)).toEqual([]);
  });

  it('reads brand, bu and region from a URL', () => {
    expect(scopeFromUrl('?brand=B&bu=U&region=R&tab=x')).toEqual({ brandId: 'B', businessUnitId: 'U', regionId: 'R' });
    expect(scopeFromUrl('?tab=x')).toEqual({});
  });

  it('SC-16: a region grant and a brand grant are two limits, and enterprise is none', () => {
    const regional = seededHeldScope(overlayIdOf('regional'), 'default');
    expect(regional.brandIds).toBeNull();
    expect(regional.regionIds).toEqual([focusRegionId('default')]);
    expect(seededHeldScope(overlayIdOf('finance'), 'default')).toEqual(FULL_SCOPE);
  });

  it('SC-16: grants at product level hold that product on its brand', () => {
    const field = seededHeldScope(overlayIdOf('field'), 'default');
    expect(field.productIds).toHaveLength(1);
    expect(field.brandIds).toEqual([focusBrandId('default')]);
    expect(field.regionIds).toEqual([focusRegionId('default')]);
  });

  it('SC-16: a business unit grant holds that unit and the brands that run in it', () => {
    const db = getPackDB('default');
    const unit = db.campaigns[0].businessUnitId;
    const grant: AccessGrant = { id: 'GRT-X', userId: 'U', level: 'Business unit', scopeId: unit, status: 'Active', source: 'Access request' };
    const held = heldScope('U', [grant], 'default');
    expect(held.businessUnitIds).toContain(unit);
    expect(held.brandIds).toContain(db.campaigns[0].brandId);
    expect(held.regionIds).toBeNull();
  });

  it('a person with no active grant holds nothing', () => {
    const grants = seedGrants('default').map((g): AccessGrant => ({ ...g, status: 'Removed' }));
    expect(heldScope(overlayIdOf('oneBrand'), grants, 'default').removed).toBe(true);
  });

  it('seats the signed-in person first among their role, holding what they hold', () => {
    const db = getPackDB('default');
    const view = oneBrandView();
    const people = stakeholdersFor(db.stakeholders, view, () => null, db.brands.map((b) => b.id), 'default');
    const first = people.find((s) => s.role === 'Brand Manager');
    expect(first?.id).toBe(overlayIdOf('oneBrand'));
    expect(first?.brandIds).toEqual([focusBrandId('default')]);
  });
});

describe('SC-16 writes', () => {
  const brand = focusBrandId('default');
  const other = getPackDB('default').brands.find((b) => b.id !== brand)?.id as string;

  it('refuses a write on a record of an unheld brand, and allows its own', () => {
    expect(writeRefusal({ brandId: other }, oneBrandView())).toMatch(/scope you do not hold/);
    expect(writeRefusal({ brandId: brand }, oneBrandView())).toBeNull();
    expect(writeRefusal({ brandId: other }, viewFor('CMO', 'STK-001'))).toBeNull();
  });

  it('keeps an enterprise object visible, and treats no brand as shared', () => {
    expect(rowVisible({ brandId: other, shared: true }, oneBrandView())).toBe(true);
    expect(rowVisible({ brandIds: [] }, oneBrandView())).toBe(true);
    expect(rowVisible({ brandId: '' }, oneBrandView())).toBe(true);
    expect(rowVisible({ brandIds: [other] }, oneBrandView())).toBe(false);
  });

  it('refuses everything once access is removed', () => {
    const grants = seedGrants('default').map((g): AccessGrant => ({ ...g, status: 'Removed' }));
    const held = heldScope('STK-001', grants, 'default');
    const view = { ...held, role: 'CMO' as const, userId: 'STK-001', restricted: isRestricted(held) };
    expect(writeRefusal({ brandId: brand }, view)).toMatch(/removed/);
  });

  it('never rewrites a sentence into "another brand" (XC-019)', () => {
    const db = getPackDB('default');
    const heldName = db.brands.find((b) => b.id === focusBrandId('default'))?.name as string;
    const otherName = db.brands.find((b) => b.id !== focusBrandId('default') && !db.org.name.includes(b.name))?.name as string;
    const reader = mentionReaderOf(db, oneBrandView());
    if (!reader) throw new Error('a one-brand view needs a reader');
    /* Only another brand named, no brand of its own: not shown at all. */
    expect(reader.keep({ note: `Hold ${otherName} margin.` })).toBe(false);
    expect(reader.keep({ note: 'A company-wide goal.' })).toBe(true);
    /* Both named: kept, the other brand counted, not renamed. */
    const row = { note: `Across ${heldName} and ${otherName}.`, untouched: { a: 1 } };
    expect(reader.keep(row)).toBe(true);
    const read = reader.read(row);
    expect(read.note).toBe(`Across ${heldName} (+${brandsOutside(1)}).`);
    expect(read.untouched).toBe(row.untouched);
    expect(JSON.stringify(read)).not.toMatch(/another brand/i);
    /* A row with its own brand is decided by the row rule; a sentence about the other
       brand only leaves it, the brand's own sentence stays word for word. */
    const own = { brandId: focusBrandId('default'), note: `Our ${heldName} plan. Unlike ${otherName}.` };
    expect(reader.keep(own)).toBe(true);
    expect(reader.read(own).note).toBe(`Our ${heldName} plan.`);
  });

  it('leaves everything to a person holding the enterprise', () => {
    const db: SeedDB = getPackDB('default');
    expect(scopeDB(db, viewFor('CMO', 'STK-001'), 'default')).toBe(db);
  });
});

/* ------------------------------------------------------------------ */
/* SC-05 Owner scope                                                   */
/* ------------------------------------------------------------------ */

describe('SC-05 owner scope', () => {
  it('reads one way for every shared object', () => {
    expect(ownerScopeOf({ ownerScope: 'Business unit' })).toBe('Business unit');
    expect(ownerScopeOf({ brandIds: [] })).toBe('Enterprise');
    expect(ownerScopeOf({ brandIds: ['B'] })).toBe('Brand');
    expect(ownerScopeOf({ brandId: 'B', shared: true })).toBe('Enterprise');
    expect(ownerScopeOf({ brandId: 'B' })).toBe('Brand');
    expect(ownerScopeOf({ brandId: '', ownerScope: 'Enterprise' })).toBe('Enterprise');
    expect(ownerScopeOf({ productId: 'P', brandId: 'B' })).toBe('Product');
  });

  it('blocks overriding an enterprise object where the owner does not allow it', () => {
    expect(canOverrideObject({ brandIds: [] }, false)).toBe(false);
    expect(canOverrideObject({ brandIds: [] }, true)).toBe(true);
    expect(canOverrideObject({ brandIds: [], overrideAllowed: true }, false)).toBe(true);
    expect(canOverrideObject({ brandIds: ['B'] }, false)).toBe(true);
    expect(OVERRIDE_BLOCKED).toMatch(/only its owner/);
  });

  it('agrees with the claim rule already in place', () => {
    const enterprise = getBrandMarketSeed('default').claims.find((c) => c.ownerScope === 'Enterprise' && !c.overrideAllowed);
    expect(enterprise).toBeDefined();
    if (enterprise) {
      expect(canOverrideClaim(enterprise, focusBrandId('default'))).toBe(false);
      expect(canOverrideObject(enterprise, false)).toBe(false);
    }
  });
});

/* ------------------------------------------------------------------ */
/* FR-X4.04 Masking, pure                                              */
/* ------------------------------------------------------------------ */

describe('FR-X4.04 masking rule', () => {
  const email = 'someone@example.com';

  it('is one rule per field, for every role', () => {
    expect(canSeeField('Platform Admin', 'customer.email')).toBe(true);
    expect(canSeeField('CMO', 'customer.email')).toBe(false);
    expect(canSeeField('Executive', 'contact.email')).toBe(false);
    expect(canSeeField('Campaign Manager', 'persona.transactional')).toBe(true);
    expect(canSeeField('Content Manager', 'persona.transactional')).toBe(false);
    expect(canSeeField('Regional Marketing Lead', 'persona.cohort')).toBe(false);
  });

  it('keeps nothing of the value in the mask', () => {
    expect(fieldText('CMO', 'customer.email', email)).toBe(MASK);
    expect(fieldText('Platform Admin', 'customer.email', email)).toBe(email);
    /* XC-019: one word for every masked field, with nothing of the value in it. */
    expect(MASK).toBe('Restricted');
  });

  it('gives a search nothing to match on a masked value', () => {
    expect(searchableText('CMO', 'customer.email', email)).toBe('');
    expect(searchableText('Platform Admin', 'customer.email', email)).toBe(email);
  });

  it('masks an export column even if a list forgot to', () => {
    const rows = [{ Name: 'A', Email: email, Phone: '+1 555', Other: 'x' }];
    expect(maskExportRows(rows, 'CMO')[0]).toEqual({ Name: 'A', Email: MASK, Phone: MASK, Other: 'x' });
    expect(maskExportRows(rows, 'Platform Admin')[0]).toEqual(rows[0]);
  });
});

/* ------------------------------------------------------------------ */
/* FR-X4.05 and FR-X4.06, pure                                         */
/* ------------------------------------------------------------------ */

describe('FR-X4.05 access review', () => {
  const seed = getAccessSeed('default');
  const pendingLine = seed.reviewLines.find((l) => l.decision === 'Pending') as ReviewLine;

  it('names an owner, and a person never decides their own line', () => {
    const people = everyone('default');
    const cmo = people.find((p) => p.role === 'CMO') as (typeof people)[number];
    /* Each manager confirms their team. Outside the structure, the CMO still answers. */
    expect(reviewOwnerOf({ id: 'X', role: 'Brand Manager' }, people)).toBe(people.find((p) => p.role === 'VP of Brand')?.id);
    expect(reviewOwnerOf({ id: 'X', role: 'Campaign Manager' }, people)).toBe(cmo.id);
    expect(reviewOwnerOf(cmo, people)).not.toBe(cmo.id);
    expect(canDecideLine(pendingLine, pendingLine.ownerId, 'CMO')).toBe(true);
    expect(canDecideLine({ ...pendingLine, userId: 'ME' }, 'ME', 'Platform Admin')).toBe(false);
    expect(canDecideLine(pendingLine, 'SOMEONE', 'Brand Manager')).toBe(false);
    expect(canDecideLine({ ...pendingLine, decision: 'Confirmed' }, pendingLine.ownerId, 'CMO')).toBe(false);
  });

  it('removes unconfirmed access at the deadline, and leaves confirmed access alone', () => {
    const result = deadlineRemovals(seed.reviewLines, seed.grants);
    const pendingUsers = seed.reviewLines.filter((l) => l.decision === 'Pending').map((l) => l.userId);
    expect(result.lineIds).toHaveLength(pendingUsers.length);
    const lapsed = seed.grants.filter((g) => result.grantIds.includes(g.id));
    expect(lapsed.every((g) => pendingUsers.includes(g.userId))).toBe(true);
    expect(lapsed.length).toBeGreaterThan(0);
    expect(REVIEW_DEADLINE > '2026-08-13').toBe(true);
  });

  it('never lapses the last access owner', () => {
    const lines = seed.reviewLines.map((l): ReviewLine => ({ ...l, decision: 'Pending' }));
    const result = deadlineRemovals(lines, seed.grants);
    expect(result.keptUserIds).toHaveLength(1);
    const admin = everyone('default').find((p) => p.role === 'Platform Admin')?.id;
    expect(result.keptUserIds).toEqual([admin]);
  });
});

describe('access requests', () => {
  const request: AccessRequest = {
    id: 'ARQ-9', raisedBy: 'LEAD', forUserId: 'WHO', level: 'Brand', scopeId: 'B', reason: 'A good reason here', status: 'Awaiting HR',
  };

  it('is for business leads, with errors beside the fields', () => {
    expect(canRequestAccess('Brand Manager')).toBe(true);
    expect(canRequestAccess('Field and Store Team')).toBe(false);
    expect(Object.keys(validateRequest({ forUserId: '', level: 'Brand', scopeId: '', reason: 'x' }))).toEqual(['forUserId', 'scopeId', 'reason']);
  });

  it('goes to HR, then security, and then grants', () => {
    expect(requestRefusal(request, 'HR', HR_ROLE)).toBeNull();
    expect(requestRefusal(request, 'SEC', SECURITY_ROLE)).toMatch(/Waiting on HR/);
    const afterHr = { ...request, ...approveRequest(request, 'HR').patch };
    expect(afterHr.status).toBe('Awaiting security');
    expect(requestRefusal(afterHr, 'HR', HR_ROLE)).toMatch(/Waiting on security/);
    expect(requestRefusal(afterHr, 'SEC', SECURITY_ROLE)).toBeNull();
    const done = { ...afterHr, ...approveRequest(afterHr, 'SEC').patch };
    expect(done.status).toBe('Approved');
    expect(grantFromRequest(done)).toMatchObject({ userId: 'WHO', level: 'Brand', scopeId: 'B', status: 'Active', requestId: 'ARQ-9' });
    /* ACCESS-006: a closed request names who closed it, not "you cannot decide". */
    expect(requestRefusal(done, 'HR', HR_ROLE)).toBe('Closed: approved by SEC');
    expect(requestRefusal(done, 'LEAD', HR_ROLE)).toBe('Closed: approved by SEC');
  });

  it('never lets a person decide their own request, either way round', () => {
    expect(requestRefusal(request, 'LEAD', HR_ROLE)).toMatch(/cannot decide/);
    expect(requestRefusal(request, 'WHO', HR_ROLE)).toMatch(/cannot decide/);
  });
});

describe('FR-X4.06 role change sync', () => {
  const seed = getAccessSeed('default');
  const change = seed.roleChanges[0];

  it('lands within the hour', () => {
    const synced = runSync(seed.roleChanges);
    expect(synced).toHaveLength(1);
    const due = Date.parse(syncDueBy(change));
    expect(due - Date.parse(change.receivedAt)).toBe(SYNC_WINDOW_MINUTES * 60_000);
    expect(Date.parse(synced[0].patch.syncedAt as string)).toBeLessThanOrEqual(due);
  });

  it('does nothing until it has synced, and only for that person', () => {
    expect(applyAtLogin(change.userId, [change], seed.grants).removeGrantIds).toEqual([]);
    const synced: RoleChange = { ...change, status: 'Synced' };
    expect(applyAtLogin('SOMEONE', [synced], seed.grants).appliedChangeIds).toEqual([]);
  });

  it('moves the person out of the region at login', () => {
    const synced: RoleChange = { ...change, status: 'Synced' };
    const at = applyAtLogin(change.userId, [synced], seed.grants);
    const grants = seed.grants
      .map((g): AccessGrant => (at.removeGrantIds.includes(g.id) ? { ...g, status: 'Removed' } : g))
      .concat(at.addGrants.map((g, i) => ({ ...g, id: `NEW-${i}` })));
    const held = heldScope(change.userId, grants, 'default');
    expect(held.regionIds).toEqual([change.adds[0].scopeId]);
    expect(held.regionIds).not.toContain(change.removes[0].scopeId);
  });
});

/* ------------------------------------------------------------------ */
/* Through the mounted app                                             */
/* ------------------------------------------------------------------ */

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function stubDom() {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
  Element.prototype.scrollIntoView = () => undefined;
  Element.prototype.hasPointerCapture = () => false;
}

function signIn(role: AppRole, userId?: string) {
  localStorage.setItem('marcomm-role', role);
  if (userId) localStorage.setItem('marcomm-user', userId);
}

async function mountApp(path: string) {
  window.history.pushState({}, '', `/marcomm${path}`);
  const view = render(createElement(App));
  await screen.findByRole('main', {}, { timeout: 10_000 });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  return view;
}

const providers = (children: React.ReactNode) =>
  createElement(RoleProvider, null, createElement(ScopeProvider, null, createElement(DataProvider, null,
    createElement(TooltipProvider, null, createElement(MemoryRouter, null, children)))));

const brandOne = focusBrandId();
const otherBrand = getPackDB('default').brands.find((b) => b.id !== brandOne && !getPackDB('default').org.name.includes(b.name));

describe('mounted', () => {
  beforeEach(() => {
    localStorage.clear();
    stubDom();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.history.pushState({}, '', '/');
  });

  describe('FR-X4.01 export', () => {
    const ROUTES_WITH_EXPORT = ['/campaigns', '/content', '/programs', '/learning', '/dam'];

    it.each(ROUTES_WITH_EXPORT)('shows the button on %s to a role that may export', async (path) => {
      signIn('Platform Admin');
      await mountApp(path);
      expect((await screen.findAllByRole('button', { name: /Export CSV/ })).length).toBeGreaterThan(0);
    });

    it.each(['/campaigns', '/content', '/learning', '/dam'])('shows no button on %s to an Agency User', async (path) => {
      signIn('Agency User');
      await mountApp(path);
      expect(screen.queryByRole('button', { name: /Export/ })).not.toBeInTheDocument();
    });

    it.each(['/campaigns', '/content', '/accounts'])('shows no button on %s to a sales user', async (path) => {
      signIn('Sales Executive');
      await mountApp(path);
      expect(screen.queryByRole('button', { name: /Export/ })).not.toBeInTheDocument();
    });

    it('a Platform Admin\'s change bites on the next page, with no reload', async () => {
      const override = { id: 'MXO-001', role: 'Campaign Manager', navKey: 'campaigns', allowed: false };
      localStorage.setItem(STORE_KEY, JSON.stringify({ __v: 'v1', data: { [ACCESS_COLLECTIONS.matrixOverrides]: [override] }, audit: [] }));
      signIn('Campaign Manager');
      await mountApp('/campaigns');
      expect(screen.queryByRole('button', { name: /Export CSV/ })).not.toBeInTheDocument();
    });
  });

  describe('FR-X4.02 on-ground roles', () => {
    it('a sales user sees only accounts they own on the mounted page', async () => {
      signIn('Sales Executive');
      await mountApp('/accounts');
      const own = accountsForViewer(getAccountsSeed().accounts, 'Sales Executive', overlayIdOf('sales'));
      const theirs = getAccountsSeed().accounts.filter((a) => !own.some((o) => o.id === a.id));
      await screen.findAllByText(own[0].name);
      for (const account of theirs) expect(screen.queryByText(account.name)).not.toBeInTheDocument();
    });

    it('every on-ground role can sign in from the picker', async () => {
      await mountLogin();
      for (const role of ON_GROUND_ROLES) {
        expect(screen.getByRole('button', { name: new RegExp(`, ${role}$`) })).toBeInTheDocument();
      }
      fireEvent.click(screen.getByRole('button', { name: /, Trade Marketer$/ }));
      expect(localStorage.getItem('marcomm-role')).toBe('Trade Marketer');
      await screen.findByRole('main');
    });

    it('offers the one-brand Brand Manager as a person in their own right', async () => {
      await mountLogin();
      const name = identityOf('Brand Manager', overlayIdOf('oneBrand'))?.name as string;
      fireEvent.click(screen.getByRole('button', { name: `Sign in as ${name}, Brand Manager` }));
      expect(localStorage.getItem('marcomm-user')).toBe(overlayIdOf('oneBrand'));
    });

    async function mountLogin() {
      window.history.pushState({}, '', '/marcomm/login');
      render(createElement(App));
      await screen.findByRole('heading', { name: 'MarCom' }, { timeout: 10_000 });
    }
  });

  describe('FR-X4.03 scope', () => {
    function hook() {
      localStorage.setItem('marcomm-role', 'Brand Manager');
      localStorage.setItem('marcomm-user', overlayIdOf('oneBrand'));
      return renderHook(() => useScope(), { wrapper: ({ children }) => providers(children) });
    }

    it('offers only what is held', () => {
      const { result } = hook();
      expect(result.current.permitted.brands.map((b) => b.id)).toEqual([brandOne]);
      expect(result.current.limited).toBe(true);
    });

    it('refuses an unheld brand through setScope, and says so', () => {
      const { result } = hook();
      act(() => result.current.setScope({ brandId: otherBrand?.id }));
      expect(result.current.brandId).toBeUndefined();
      expect(result.current.refusal).toMatch(/not assigned to you/);
      act(() => result.current.setScope({ brandId: brandOne }));
      expect(result.current.brandId).toBe(brandOne);
      expect(result.current.refusal).toBeNull();
    });

    it('drops an unheld brand left in storage', () => {
      localStorage.setItem('marcomm-scope', JSON.stringify({ brandId: otherBrand?.id }));
      const { result } = hook();
      expect(result.current.brandId).toBeUndefined();
    });

    it('the acceptance check: a URL cannot select an unheld brand, and the page says so', async () => {
      signIn('Brand Manager', overlayIdOf('oneBrand'));
      await mountApp(`/campaigns?brand=${otherBrand?.id}`);
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('not assigned to you');
      /* The refusal names no brand, and the page holds to the user's own. */
      expect(alert).not.toHaveTextContent(otherBrand?.name as string);
      expect(document.body.textContent).not.toContain(getPackDB('default').campaigns.find((c) => c.brandId === otherBrand?.id)?.name);
    });

    it('a URL can select a held brand', async () => {
      signIn('Brand Manager', overlayIdOf('oneBrand'));
      await mountApp(`/campaigns?brand=${brandOne}`);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(JSON.parse(localStorage.getItem('marcomm-scope') ?? '{}').brandId).toBe(brandOne);
    });

    it('refuses the region and business unit params the same way', async () => {
      signIn('Regional Marketing Lead');
      const other = getPackDB('default').regions.find((r) => r.id !== focusRegionId());
      await mountApp(`/campaigns?region=${other?.id}`);
      expect(await screen.findByRole('alert')).toHaveTextContent('That region is not assigned to you');
    });

    it('a page that owns ?brand= keeps it, and the unheld value is still refused', async () => {
      signIn('Brand Manager', overlayIdOf('oneBrand'));
      await mountApp(`/personas?brand=${otherBrand?.id}`);
      expect(await screen.findByRole('alert')).toHaveTextContent('not assigned to you');
      expect(JSON.parse(localStorage.getItem('marcomm-scope') ?? '{}').brandId).toBeUndefined();
    });
  });

  describe('SC-16 writes through the store', () => {
    it('a held collection refuses a row of an unheld brand and leaves it unchanged', () => {
      localStorage.setItem('marcomm-role', 'Brand Manager');
      localStorage.setItem('marcomm-user', overlayIdOf('oneBrand'));
      const seed = getBrandMarketSeed().rules;
      const theirs = seed.find((r) => r.brandId && r.brandId !== brandOne);
      if (!theirs) throw new Error('no brand rule to test with');
      const { result } = renderHook(
        () => ({ held: useHeldCollection('brand.rules', seed), plain: useCollection('brand.rules', seed) }),
        { wrapper: ({ children }) => providers(children) },
      );
      expect(result.current.held.records.some((r) => r.id === theirs.id)).toBe(false);
      act(() => result.current.held.updateIn(theirs.id, { wording: 'Rewritten' }));
      expect(result.current.plain.records.find((r) => r.id === theirs.id)?.wording).toBe(theirs.wording);
    });

    it('a first write by a restricted person keeps the rows they cannot see', () => {
      localStorage.setItem('marcomm-role', 'Brand Manager');
      localStorage.setItem('marcomm-user', overlayIdOf('oneBrand'));
      const seed = getBrandMarketSeed().rules;
      const { result } = renderHook(
        () => ({ held: useHeldCollection('brand.rules', seed), plain: useCollection('brand.rules', seed) }),
        { wrapper: ({ children }) => providers(children) },
      );
      const mine = result.current.held.records[0];
      act(() => result.current.held.updateIn(mine.id, { wording: 'Edited' }));
      expect(result.current.plain.records).toHaveLength(seed.length);
    });
  });

  describe('FR-X4.04 masking', () => {
    const person = getCustomerDataSeed().individuals.find((p) => !p.anonymised && p.email) as ReturnType<typeof getCustomerDataSeed>['individuals'][number];

    async function searchFor(text: string) {
      fireEvent.click(screen.getByRole('button', { name: 'Search everything' }));
      fireEvent.change(await screen.findByPlaceholderText('Search campaigns, content, ideas, assets…'), { target: { value: text } });
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    }

    it('keeps the value out of the DOM, titles included', () => {
      localStorage.setItem('marcomm-role', 'CMO');
      const { container } = render(providers(createElement(Masked, { field: 'customer.email', value: person.email })));
      expect(container.innerHTML).not.toContain(person.email);
      expect(container.querySelector('[data-masked="true"]')).toBeInTheDocument();
      expect(container.querySelector('svg')).toBeInTheDocument();
      expect(container.querySelector('[title]')).toBeNull();
    });

    it('shows the value to a role allowed it', () => {
      localStorage.setItem('marcomm-role', 'Platform Admin');
      const { container } = render(providers(createElement(Masked, { field: 'customer.email', value: person.email })));
      expect(container).toHaveTextContent(person.email);
    });

    it('the acceptance check: the topbar search finds no match on a masked value', async () => {
      signIn('CMO');
      await mountApp('/campaigns');
      await searchFor(person.email);
      expect(await screen.findByText('No results found.')).toBeInTheDocument();
      expect(screen.queryByRole('option', { name: new RegExp(person.name) })).not.toBeInTheDocument();
    });

    it('the same search finds the person for a role that can see the value', async () => {
      signIn('Platform Admin');
      await mountApp('/campaigns');
      await searchFor(person.email);
      expect((await screen.findAllByRole('option', { name: new RegExp(person.name) })).length).toBeGreaterThan(0);
    });

    it('a name still finds the person, with no masked value on the row', async () => {
      signIn('CMO');
      await mountApp('/campaigns');
      await searchFor(person.name);
      const options = await screen.findAllByRole('option', { name: new RegExp(person.name) });
      for (const option of options) expect(option.outerHTML).not.toContain(person.email);
    });

    it('an owner-scoped role finds the contacts of its own book and no one else\'s', async () => {
      const lead = identityOf('Distributor Account Lead')?.id;
      const owners = [...overlayAccountOwners()];
      const contacts = getAccountsSeed().contacts;
      const contactOn = (accountIds: string[]) => contacts.find((c) => accountIds.includes(c.accountId) && contacts.filter((o) => o.name === c.name).length === 1);
      const mine = contactOn(owners.filter(([, owner]) => owner === lead).map(([id]) => id));
      const theirs = contactOn(owners.filter(([, owner]) => owner !== lead).map(([id]) => id));
      if (!mine || !theirs) throw new Error('the seed needs contacts on both sides of the book');
      signIn('Distributor Account Lead');
      await mountApp('/accounts');
      await searchFor(theirs.name);
      expect(screen.queryByRole('option', { name: new RegExp(theirs.name) })).not.toBeInTheDocument();
      fireEvent.change(screen.getByPlaceholderText('Search campaigns, content, ideas, assets…'), { target: { value: mine.name } });
      expect((await screen.findAllByRole('option', { name: new RegExp(mine.name) })).length).toBeGreaterThan(0);
    });

    it('Ask MarCom has nothing for a masked value either', async () => {
      signIn('CMO');
      await mountApp('/campaigns');
      fireEvent.click(screen.getByRole('button', { name: 'Ask MarCom copilot' }));
      const panel = await screen.findByRole('complementary', { name: 'MarCom copilot' }).catch(() => screen.findByLabelText('MarCom copilot'));
      fireEvent.change(within(panel).getByLabelText('Ask the MarCom copilot a question'), { target: { value: `Who is ${person.email}?` } });
      fireEvent.click(within(panel).getByRole('button', { name: 'Send question' }));
      const log = await within(panel).findByLabelText('Copilot conversation');
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
      expect(log).not.toHaveTextContent(person.name);
      expect(log.textContent?.split(person.email).length).toBe(2);
    });

    it('a CSV leaves with the mask, not the value', async () => {
      const csv = await import('@/lib/csv');
      const spy = vi.spyOn(csv, 'exportCsv').mockImplementation(() => undefined);
      signIn('CMO');
      await mountApp('/customers');
      fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Profiles' }), { button: 0 });
      fireEvent.click(await screen.findByRole('button', { name: /Export CSV/ }));
      const rows = spy.mock.calls[0][1];
      expect(JSON.stringify(rows)).not.toContain(person.email);
      expect(JSON.stringify(rows)).toContain(MASK);
      spy.mockRestore();
    });
  });

  describe('FR-X4.05 on the page', () => {
    const name = (key: Parameters<typeof overlayIdOf>[0]) => everyone().find((p) => p.id === overlayIdOf(key))?.name as string;

    it('is read-only for all but the Platform Admin', async () => {
      signIn('CMO');
      await mountApp('/access?tab=matrix');
      expect(await screen.findByText(/Read-only. The Platform Admin owns this matrix/)).toBeInTheDocument();
      expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    });

    it('lets the Platform Admin change an export cell', async () => {
      signIn('Platform Admin');
      await mountApp('/access?tab=matrix');
      const toggle = (await screen.findAllByRole('switch'))[0];
      expect(toggle).toHaveAttribute('aria-checked', 'true');
      fireEvent.click(toggle);
      await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'));
    });

    it('the acceptance check: unconfirmed access goes at the deadline, and bites', async () => {
      signIn('Platform Admin');
      /* ADMIN-002: the deadline runs from Administration > Demo controls. */
      const panel = await mountApp('/admin');
      await runDemoControl('Roles & access', 'Simulate deadline passing', 'Simulate');
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });
      panel.unmount();
      const { unmount } = await mountApp('/access?tab=review');
      await waitFor(() => expect(screen.getAllByText('Removed at deadline').length).toBeGreaterThan(0));
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });
      unmount();

      /* That persona now sees the removed state rather than data, on any page. */
      localStorage.setItem('marcomm-role', 'Trade Marketer');
      const again = await mountApp('/campaigns');
      expect(await screen.findByText('Your access has been removed')).toBeInTheDocument();
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      again.unmount();

      /* And it is recoverable, by the Platform Admin only. */
      signIn('Platform Admin');
      const admin = await mountApp('/access?tab=people');
      fireEvent.click(await screen.findByRole('button', { name: `Re-grant ${name('trade')}` }));
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });
      admin.unmount();
      localStorage.setItem('marcomm-role', 'Trade Marketer');
      await mountApp('/campaigns');
      expect(screen.queryByText('Your access has been removed')).not.toBeInTheDocument();
    });

    it('an owner confirms a line, and removing asks first', async () => {
      signIn('CMO');
      await mountApp('/access?tab=review');
      fireEvent.click(await screen.findByRole('button', { name: `Confirm ${name('trade')}` }));
      await waitFor(() => expect(screen.queryByRole('button', { name: `Confirm ${name('trade')}` })).not.toBeInTheDocument());
      fireEvent.click(screen.getByRole('button', { name: `Remove ${name('field')}` }));
      /* XC-004: removing access asks first, and needs a reason. */
      const box = await screen.findByTestId('decision-confirm');
      expect(box).toHaveTextContent(`Remove access for ${name('field')}?`);
      fireEvent.click(within(box).getByRole('button', { name: 'Remove' }));
      expect(within(box).getByText(/Give a reason/)).toBeInTheDocument();
    });

    it('a business lead raises a request, with errors beside the fields, and cannot decide it', async () => {
      signIn('Corporate Comms Manager');
      await mountApp('/access?tab=requests');
      expect(screen.queryByRole('tab', { name: /Access review/ })).not.toBeInTheDocument();
      fireEvent.click(await screen.findByRole('button', { name: 'Request access' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Raise request' }));
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getAllByText('Choose who the access is for.').length).toBe(2);
    });

    it('HR, then security, approve a request, and the grant lands', async () => {
      signIn('Executive');
      const hr = await mountApp('/access?tab=requests');
      fireEvent.click(await screen.findByRole('button', { name: 'Approve ARQ-001' }));
      await screen.findByText('Awaiting security');
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });
      hr.unmount();
      signIn('Legal/Compliance Reviewer');
      await mountApp('/access?tab=requests');
      fireEvent.click(await screen.findByRole('button', { name: 'Approve ARQ-001' }));
      await screen.findByText('Approved');
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });
      const stored = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}').data[ACCESS_COLLECTIONS.grants] as AccessGrant[];
      expect(stored.some((g) => g.source === 'Access request' && g.userId === overlayIdOf('trade'))).toBe(true);
    });
  });

  describe('FR-X4.06 on the page', () => {
    it('the acceptance check: a moved user loses the region at the next login, not before', async () => {
      const change = getAccessSeed().roleChanges[0];
      signIn('Platform Admin');
      const panel = await mountApp('/admin');
      await runDemoControl('Roles & access', 'Simulate hourly sync', 'Run');
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });
      panel.unmount();
      const admin = await mountApp('/access?tab=changes');
      await screen.findByText('Synced, waits for next login');
      expect(screen.getByText(/takes effect at that person's next login/)).toBeInTheDocument();
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });
      let stored = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}').data;
      expect(stored[ACCESS_COLLECTIONS.grants]).toBeUndefined();
      admin.unmount();

      /* The next login: the regional lead is switched in. */
      localStorage.setItem('marcomm-role', 'Regional Marketing Lead');
      localStorage.setItem('marcomm-scope', JSON.stringify({ regionId: change.removes[0].scopeId }));
      await mountApp('/campaigns');
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });
      stored = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}').data;
      const grants = stored[ACCESS_COLLECTIONS.grants] as AccessGrant[];
      const held = heldScope(change.userId, grants);
      expect(held.regionIds).toEqual([change.adds[0].scopeId]);
      expect(stored[ACCESS_COLLECTIONS.roleChanges].find((c: RoleChange) => c.id === change.id).status).toBe('Applied');
      /* A removed scope drops out of the selection. */
      expect(JSON.parse(localStorage.getItem('marcomm-scope') ?? '{}').regionId).toBeUndefined();
    });
  });

  describe('SC-05 on the page', () => {
    it('a brand-level strategy lead uses a shared segment but is told only its owner changes it', async () => {
      signIn('Campaign Manager');
      await mountApp('/stp?tab=segments');
      expect((await screen.findAllByText(OVERRIDE_BLOCKED)).length).toBeGreaterThan(0);
      expect((await screen.findAllByText('Enterprise (shared)')).length).toBeGreaterThan(0);
    });

    it('the person holding the enterprise can change it', async () => {
      signIn('CMO');
      await mountApp('/stp?tab=segments');
      await screen.findAllByText('Enterprise (shared)');
      expect(screen.queryByText(OVERRIDE_BLOCKED)).not.toBeInTheDocument();
    });

    it('shows the owner scope on the asset library', async () => {
      signIn('CMO');
      await mountApp('/dam');
      expect((await screen.findAllByText(/Brand owned/)).length).toBeGreaterThan(0);
      expect((await screen.findAllByText(/Enterprise owned/)).length).toBeGreaterThan(0);
    });
  });

  describe('the agency gaps', () => {
    it('lists an agency its own upload and not another agency\'s', async () => {
      const seeded = getPackDB('default').assets;
      const upload = (id: string, filename: string, uploadedByAgencyId: string) => ({
        ...seeded[0], id, filename, status: 'Uploaded', uploadedByAgencyId,
      });
      const assets = [...seeded, upload('AST-901', 'ours.png', 'AGY-001'), upload('AST-902', 'theirs.png', 'AGY-002')];
      localStorage.setItem(STORE_KEY, JSON.stringify({ __v: 'v1', data: { assets }, audit: [] }));
      signIn('Agency User');
      await mountApp('/assets');
      await screen.findAllByText('ours.png');
      expect(screen.queryByText('theirs.png')).not.toBeInTheDocument();
    });

    const scopeOf = (ids: string[]): AgencyScope => ({
      agencyId: 'AGY-001', agencyName: 'A', campaignIds: new Set(), activityIds: new Set(), contentIds: new Set(), assetIds: new Set(ids),
    });

    it('shows an agency its own uploads and approved work, and nobody else\'s upload', () => {
      const scope = scopeOf(['AST-1']);
      expect(agencyMaySeeAsset({ id: 'AST-1' }, scope)).toBe(true);
      expect(agencyMaySeeAsset({ id: 'AST-900', uploadedByAgencyId: 'AGY-001' }, scope)).toBe(true);
      expect(agencyMaySeeAsset({ id: 'AST-901', uploadedByAgencyId: 'AGY-002' }, scope)).toBe(false);
      expect(agencyMaySeeAsset({ id: 'AST-902' }, scope)).toBe(false);
    });

    it('reads a DAM-only retirement on a page that passes nothing in', () => {
      localStorage.setItem('marcomm-role', 'Agency User');
      const seed = getChannelCreativeSeed().assets;
      const { result } = renderHook(
        () => ({ db: useLiveDB(), dam: useCollection<ManagedAsset>(CREATIVE_COLLECTIONS.assets, seed) as Collection<ManagedAsset> }),
        { wrapper: ({ children }) => providers(children) },
      );
      const before = agencyScopeForRole(result.current.db, 'Agency User');
      const assetId = [...(before?.assetIds ?? [])][0];
      expect(assetId).toBeDefined();
      act(() => result.current.dam.updateIn(assetId, { status: 'Retired' }));
      expect(agencyScopeForRole(result.current.db, 'Agency User')?.assetIds.has(assetId)).toBe(false);
    });
  });
});
