/**
 * M2.3 Targeting and ABM: every FR-2.3 acceptance check, the SC-01 and SC-02
 * parts accounts need, and seeding on all four packs. The rules are proved on
 * the pure functions; the page tests prove the screen really calls them.
 */

import { createElement, useEffect, type ReactNode } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { TooltipProvider } from '@/components/ui/tooltip';
import { statusTone } from '@/components/marcomm/statusTone';
import { getEnterpriseDB, businessModelOf, showsAccounts } from '@/data/enterprise';
import {
  ACCOUNT_TIERS,
  BUYING_ROLES,
  DEFAULT_ACCOUNT_VIEW,
  PLAN_REVIEW_DAYS,
  TOUCH_CHANNELS,
  accountAuditEntries,
  accountCsvRows,
  accountHierarchy,
  accountRecordIds,
  accountScopeMode,
  accountsInScope,
  addDays,
  applyPatches,
  assertAccountLinks,
  assignPlay,
  assignmentsForBrand,
  canEditAccount,
  canSeeContactEmail,
  committeeCards,
  committeeForScope,
  contactFromDraft,
  engagementFor,
  filterAccounts,
  getAccountsSeed,
  individualsEmptyState,
  intentDelta,
  isIntentRising,
  isPlanReviewDue,
  maskEmail,
  milestoneState,
  missingBuyingRoles,
  mixedBrandLabel,
  nextRecordIds,
  opportunitiesFor,
  opportunityFromDraft,
  opportunityStatus,
  overdueMilestones,
  ownerOptions,
  pipelineSummary,
  planFromDraft,
  playDestinations,
  queryAccounts,
  removePlay,
  runSyncCycle,
  showsPipelineSuggestion,
  tierOneWithoutPlan,
  timelineFor,
  toUsd,
  toggleSort,
  validateContactDraft,
  validateOpportunityDraft,
  validatePlanDraft,
  validatePlayDraft,
  type Account,
  type AccountListContext,
  type AccountPlan,
  type PlayLedger,
} from '@/data/enterprise/accounts';
import { TODAY } from '@/data/selectors/campaignSelectors';
import { getPackDB } from '@/data/seed';
import type { AuditRecord } from '@/data/types';
import { RoleProvider } from '@/lib/rbac';
import { useScope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import { AccountsControls } from '@/components/admin/DemoControls';
import AccountsPage from '@/pages/AccountsPage';
import { DataProvider } from '@/store/DataProvider';

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;

function listContext(pack: (typeof PACKS)[number]): AccountListContext {
  const db = getPackDB(pack);
  const seed = getAccountsSeed(pack);
  return {
    ownerName: (id) => db.stakeholders.find((s) => s.id === id)?.name ?? id,
    brandName: (id) => db.brands.find((b) => b.id === id)?.name ?? id,
    regionName: (id) => db.regions.find((r) => r.id === id)?.code ?? id,
    openPipelineUsd: (id) => pipelineSummary(opportunitiesFor(seed.opportunities, id)).Open.usd,
    suggestedIds: new Set(
      seed.accounts.filter((a) => showsPipelineSuggestion(a, seed.opportunities)).map((a) => a.id),
    ),
  };
}

const ledgerOf = (pack: (typeof PACKS)[number]): PlayLedger => {
  const { assignments, tasks, syncs } = getAccountsSeed(pack);
  return { assignments, tasks, syncs };
};

/* ------------------------------------------------------------------ */
/* Seeding, on every pack                                              */
/* ------------------------------------------------------------------ */

describe.each(PACKS)('seed: %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getAccountsSeed(pack);

  it('holds 12 to 16 accounts with every link resolved', () => {
    expect(seed.accounts.length).toBeGreaterThanOrEqual(12);
    expect(seed.accounts.length).toBeLessThanOrEqual(16);
    expect(assertAccountLinks(seed, db, edb)).toEqual([]);
  });

  it('is memoised and deterministic', () => {
    expect(getAccountsSeed(pack)).toBe(seed);
  });

  it('puts accounts only on brands that show accounts', () => {
    for (const account of seed.accounts) {
      for (const brandId of account.brandIds) {
        expect(showsAccounts(businessModelOf(brandId, edb))).toBe(true);
      }
    }
  });

  it('uses every tier, several owners and scores in range', () => {
    expect(new Set(seed.accounts.map((a) => a.tier))).toEqual(new Set(ACCOUNT_TIERS));
    expect(new Set(seed.accounts.map((a) => a.ownerStakeholderId)).size).toBeGreaterThan(1);
    for (const account of seed.accounts) {
      expect(account.fitScore).toBeGreaterThanOrEqual(0);
      expect(account.fitScore).toBeLessThanOrEqual(100);
      expect(account.intentTrend).toHaveLength(6);
      expect(account.intentTrend[5]).toBe(account.intentScore);
    }
  });

  it('models SC-02: a parent-child hierarchy, sites and contacts', () => {
    const child = seed.accounts.find((a) => a.parentAccountId);
    expect(child).toBeDefined();
    const { ancestors } = accountHierarchy(seed.accounts, child!.id);
    expect(ancestors[0].id).toBe(child!.parentAccountId);
    expect(accountHierarchy(seed.accounts, ancestors[0].id).children).toContainEqual(child);
    for (const account of seed.accounts) {
      expect(account.sites.length).toBeGreaterThan(0);
      expect(seed.contacts.some((c) => c.accountId === account.id)).toBe(true);
    }
    expect(new Set(seed.contacts.map((c) => c.email)).size).toBe(seed.contacts.length);
  });

  it('shares an account across brands, each with its own plays', () => {
    const shared = seed.accounts.find(
      (a) => a.brandIds.length > 1 && seed.assignments.some((p) => p.accountId === a.id),
    );
    expect(shared).toBeDefined();
    const [first, second] = shared!.brandIds;
    const ofFirst = assignmentsForBrand(seed.assignments, shared!.id, first);
    const ofSecond = assignmentsForBrand(seed.assignments, shared!.id, second);
    expect(ofFirst.length).toBeGreaterThan(0);
    expect(ofSecond.length).toBeGreaterThan(0);
    expect(ofFirst.every((p) => p.brandId === first)).toBe(true);
    expect(ofSecond.every((p) => p.brandId === second)).toBe(true);
  });

  it('maps buying roles to persona records', () => {
    expect(Object.keys(seed.personaByRole).length).toBeGreaterThanOrEqual(3);
    const mapped = seed.contacts.filter((c) => c.personaId);
    expect(mapped.length).toBeGreaterThan(0);
    expect(mapped.every((c) => db.customerPersonas.some((p) => p.id === c.personaId))).toBe(true);
  });

  it('leaves a missing buying role on at least one account', () => {
    expect(seed.accounts.some((a) => missingBuyingRoles(seed.contacts, a.id).length > 0)).toBe(true);
  });

  it('gives every tier one account a plan, and one plan an overdue milestone', () => {
    expect(tierOneWithoutPlan(seed.accounts, seed.plans)).toEqual([]);
    expect(seed.plans.some((plan) => overdueMilestones(plan).length > 0)).toBe(true);
    expect(seed.plans.some((plan) => isPlanReviewDue(plan))).toBe(true);
  });

  it('leaves an account with rising intent and no open pipeline', () => {
    const suggested = seed.accounts.filter((a) => showsPipelineSuggestion(a, seed.opportunities));
    expect(suggested.length).toBeGreaterThan(0);
    expect(suggested.every(isIntentRising)).toBe(true);
  });

  it('has a rising account that open pipeline keeps quiet', () => {
    const quiet = seed.accounts.find(
      (a) => isIntentRising(a) && !showsPipelineSuggestion(a, seed.opportunities),
    );
    expect(quiet).toBeDefined();
  });

  it('dates touches on or before the demo clock, and last activity from them', () => {
    expect(seed.touches.every((t) => t.date <= TODAY)).toBe(true);
    for (const account of seed.accounts) {
      const timeline = timelineFor(seed.touches, account.id, { channel: 'all', role: 'all' });
      expect(timeline[0].date).toBe(account.lastActivity);
    }
  });

  it('names a campaign on every touch and spans several channels per account', () => {
    expect(seed.touches.every((t) => t.campaignId)).toBe(true);
    for (const account of seed.accounts) {
      const channels = new Set(seed.touches.filter((t) => t.accountId === account.id).map((t) => t.channel));
      expect(channels.size).toBeGreaterThan(1);
    }
  });

  it('seeds every active play with tasks and a running sync', () => {
    const active = seed.assignments.filter((a) => a.status === 'Active');
    expect(active.length).toBeGreaterThan(0);
    for (const assignment of active) {
      expect(seed.tasks.some((t) => t.assignmentId === assignment.id)).toBe(true);
      const syncs = seed.syncs.filter((s) => s.assignmentId === assignment.id);
      expect(syncs.length).toBeGreaterThan(0);
      expect(syncs.every((s) => s.status === 'Syncing')).toBe(true);
    }
  });

  it('keeps one removed play whose sync has stopped', () => {
    const removed = seed.assignments.find((a) => a.status === 'Removed');
    expect(removed).toBeDefined();
    const syncs = seed.syncs.filter((s) => s.assignmentId === removed!.id);
    expect(syncs.every((s) => s.status === 'Stopped' && s.stoppedAt)).toBe(true);
  });

  it('prices opportunities in the brand reporting currency', () => {
    for (const opportunity of seed.opportunities) {
      const profile = edb.brandProfiles.find((b) => b.brandId === opportunity.brandId);
      expect(opportunity.currency).toBe(profile?.reportingCurrency);
    }
  });

  it('has open, won and lost opportunities', () => {
    const totals = pipelineSummary(seed.opportunities);
    expect(totals.Open.count).toBeGreaterThan(0);
    expect(totals.Won.count).toBeGreaterThan(0);
    expect(totals.Lost.count).toBeGreaterThan(0);
  });
});

describe('pack language', () => {
  it('writes each pack in its own names', () => {
    const names = PACKS.flatMap((pack) => getAccountsSeed(pack).accounts.map((a) => a.name));
    expect(new Set(names).size).toBe(names.length);
  });
});

/* ------------------------------------------------------------------ */
/* FR-2.3.01 account list                                              */
/* ------------------------------------------------------------------ */

describe('FR-2.3.01 account list', () => {
  const seed = getAccountsSeed('default');
  const ctx = listContext('default');

  it('shows the specified columns by default, beside the account name', () => {
    expect(DEFAULT_ACCOUNT_VIEW.columns).toEqual([
      'industry',
      'size',
      'fit',
      'intent',
      'tier',
      'owner',
      'lastActivity',
    ]);
  });

  it('acceptance: sorting by intent score keeps the filter applied', () => {
    const filtered = { ...DEFAULT_ACCOUNT_VIEW, tiers: ['Tier 2' as const], sortKey: 'name' as const };
    const before = queryAccounts(seed.accounts, filtered, ctx);
    const sorted = toggleSort(filtered, 'intent');
    const after = queryAccounts(seed.accounts, sorted, ctx);

    expect(sorted.tiers).toEqual(['Tier 2']);
    expect(after.every((a) => a.tier === 'Tier 2')).toBe(true);
    expect(new Set(after.map((a) => a.id))).toEqual(new Set(before.map((a) => a.id)));
    const scores = after.map((a) => a.intentScore);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(after.length).toBeLessThan(seed.accounts.length);
  });

  it('flips direction on a second click and keeps the filter', () => {
    const view = toggleSort({ ...DEFAULT_ACCOUNT_VIEW, ownerIds: ['STK-004'] }, 'intent');
    expect(view.sortDir).toBe('asc');
    expect(view.ownerIds).toEqual(['STK-004']);
  });

  it('filters and sorts on tier and owner together', () => {
    const owner = seed.accounts[0].ownerStakeholderId;
    const view = { ...DEFAULT_ACCOUNT_VIEW, tiers: ['Tier 1' as const], ownerIds: [owner] };
    const rows = queryAccounts(seed.accounts, toggleSort(view, 'owner'), ctx);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((a) => a.tier === 'Tier 1' && a.ownerStakeholderId === owner)).toBe(true);

    const byTier = queryAccounts(seed.accounts, toggleSort(DEFAULT_ACCOUNT_VIEW, 'tier'), ctx);
    expect(byTier[0].tier).toBe('Tier 1');
    expect(byTier[byTier.length - 1].tier).toBe('Tier 3');
    const byOwner = queryAccounts(seed.accounts, toggleSort(DEFAULT_ACCOUNT_VIEW, 'owner'), ctx);
    const owners = byOwner.map((a) => ctx.ownerName(a.ownerStakeholderId));
    expect(owners[0] <= owners[owners.length - 1]).toBe(true);
  });

  it('offers each owner once, sorted by name', () => {
    const options = ownerOptions(seed.accounts, ctx.ownerName);
    expect(new Set(options.map((o) => o.value)).size).toBe(options.length);
    expect(options.map((o) => o.label)).toEqual(options.map((o) => o.label).sort());
  });

  it('searches names and industries, and narrows to suggested accounts', () => {
    const name = seed.accounts[0].name;
    expect(
      filterAccounts(seed.accounts, { ...DEFAULT_ACCOUNT_VIEW, search: name.toLowerCase() }, ctx.suggestedIds),
    ).toContain(seed.accounts[0]);
    const suggested = filterAccounts(
      seed.accounts,
      { ...DEFAULT_ACCOUNT_VIEW, suggestedOnly: true },
      ctx.suggestedIds,
    );
    expect(suggested.map((a) => a.id).sort()).toEqual([...ctx.suggestedIds].sort());
  });

  it('exports only the rows and columns on screen', () => {
    const rows = queryAccounts(seed.accounts, { ...DEFAULT_ACCOUNT_VIEW, tiers: ['Tier 1'] }, ctx);
    const csv = accountCsvRows(rows, ['tier', 'owner'], ctx);
    expect(csv).toHaveLength(rows.length);
    expect(Object.keys(csv[0])).toEqual(['Account', 'Tier', 'Owner']);
    expect(csv.every((row) => row.Tier === 'Tier 1')).toBe(true);
  });

  it('filters by brand, business unit and region scope', () => {
    const edb = getEnterpriseDB('default');
    const account = seed.accounts[0];
    const scoped = accountsInScope(
      seed.accounts,
      { brandId: account.brandIds[0], businessUnitId: account.businessUnitId, regionId: account.regionId },
      edb,
    );
    expect(scoped).toContain(account);
    expect(scoped.every((a) => a.regionId === account.regionId)).toBe(true);
    expect(accountsInScope(seed.accounts, { regionId: 'REG-NONE' }, edb)).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* FR-2.3.02 buying committee                                          */
/* ------------------------------------------------------------------ */

describe('FR-2.3.02 buying committee', () => {
  const seed = getAccountsSeed('default');
  const gap = seed.accounts.find((a) => missingBuyingRoles(seed.contacts, a.id).length > 0)!;

  it('always shows the four roles in order', () => {
    const cards = committeeCards(seed.contacts, gap.id);
    expect(cards.map((c) => c.role)).toEqual([...BUYING_ROLES]);
    expect(cards.some((c) => c.contact === null)).toBe(true);
  });

  it('acceptance: adding a contact removes the empty card and records the change', () => {
    const [role] = missingBuyingRoles(seed.contacts, gap.id);
    const added = contactFromDraft(
      gap.id,
      role,
      { name: ' Robin Vale ', title: 'Director', email: 'robin.vale@example.test' },
      seed.contacts,
      seed.personaByRole[role],
    );
    const after = [added, ...seed.contacts];
    const card = committeeCards(after, gap.id).find((c) => c.role === role);
    expect(card?.contact?.name).toBe('Robin Vale');
    expect(missingBuyingRoles(after, gap.id)).not.toContain(role);
    expect(added.lastTouch).toBeNull();

    const audit: AuditRecord = {
      id: 'ADT-RT-0001',
      actorStakeholderId: 'STK-001',
      action: 'accounts.contacts.created',
      entityType: 'AuditRecord',
      entityId: added.id,
      at: `${TODAY}T10:00:00Z`,
      detail: 'Created',
      createdAt: `${TODAY}T10:00:00Z`,
      updatedAt: `${TODAY}T10:00:00Z`,
    };
    const ids = accountRecordIds(gap.id, { ...seed, contacts: after });
    expect(accountAuditEntries([audit], ids)).toEqual([audit]);
    expect(accountAuditEntries([{ ...audit, entityId: 'CON-999' }], ids)).toEqual([]);
  });

  it('gives a fresh id that does not clash', () => {
    const made = contactFromDraft(gap.id, 'End user', { name: 'A', title: 'B', email: 'a@b.co' }, seed.contacts, undefined);
    expect(seed.contacts.some((c) => c.id === made.id)).toBe(false);
  });

  it('refuses a blank name, blank title or bad email, next to each field', () => {
    expect(validateContactDraft({ name: '', title: '', email: 'nope' })).toEqual({
      name: expect.any(String),
      title: expect.any(String),
      email: expect.any(String),
    });
    expect(validateContactDraft({ name: 'A', title: 'B', email: 'a@b.co' })).toEqual({});
  });

  it('derives engagement from the last touch', () => {
    expect(engagementFor(addDays(TODAY, -3))).toBe('Engaged');
    expect(engagementFor(addDays(TODAY, -40))).toBe('Warming');
    expect(engagementFor(addDays(TODAY, -90))).toBe('Not engaged');
    expect(engagementFor(null)).toBe('Not engaged');
  });
});

/* ------------------------------------------------------------------ */
/* FR-2.3.03 account plan                                              */
/* ------------------------------------------------------------------ */

describe('FR-2.3.03 account plan', () => {
  const seed = getAccountsSeed('default');
  const plan = seed.plans.find((p) => overdueMilestones(p).length > 0) as AccountPlan;

  it('acceptance: a plan with no owner cannot be saved', () => {
    const draft = { ...plan, ownerStakeholderId: '' };
    expect(validatePlanDraft(draft).ownerStakeholderId).toBeDefined();
    expect(planFromDraft(plan.id, plan.accountId, draft)).toBeNull();
    expect(planFromDraft(plan.id, plan.accountId, plan)).not.toBeNull();
  });

  it('needs an objective, and complete milestones', () => {
    expect(validatePlanDraft({ ...plan, objective: ' ' }).objective).toBeDefined();
    const blank = { id: '', title: '', dueDate: '', completedOn: null };
    expect(validatePlanDraft({ ...plan, milestones: [blank] }).milestones).toBeDefined();
  });

  it('numbers a new milestone after the highest existing one', () => {
    const added = { id: '', title: 'New', dueDate: TODAY, completedOn: null };
    const saved = planFromDraft(plan.id, plan.accountId, { ...plan, milestones: [...plan.milestones, added] });
    const ids = saved!.milestones.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('overdue milestones turn amber, and a finished one never does', () => {
    const [late] = overdueMilestones(plan);
    expect(milestoneState(late)).toBe('Overdue');
    expect(statusTone('at risk')).toBe('warning');
    expect(milestoneState({ ...late, completedOn: TODAY })).toBe('Done');
    expect(milestoneState({ ...late, dueDate: addDays(TODAY, 1) })).toBe('Upcoming');
  });

  it('falls due for review a month after the last one', () => {
    expect(isPlanReviewDue({ lastReviewedOn: addDays(TODAY, -PLAN_REVIEW_DAYS) })).toBe(true);
    expect(isPlanReviewDue({ lastReviewedOn: addDays(TODAY, -PLAN_REVIEW_DAYS + 1) })).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* FR-2.3.04 plays                                                     */
/* ------------------------------------------------------------------ */

describe.each(PACKS)('FR-2.3.04 plays: %s pack', (pack) => {
  const edb = getEnterpriseDB(pack);
  const seed = getAccountsSeed(pack);
  const account = seed.accounts.find((a) => a.tier === 'Tier 3') as Account;
  const assign = (kindIndex: number) => {
    const play = seed.playLibrary[kindIndex];
    const made = assignPlay(
      {
        account,
        play,
        brandId: account.brandIds[0],
        ownerStakeholderId: account.ownerStakeholderId,
        memberCount: 4,
        assignedOn: TODAY,
      },
      ledgerOf(pack),
      edb,
    );
    return { play, made };
  };

  it('covers the four kinds of play in the library', () => {
    expect(new Set(seed.playLibrary.map((p) => p.kind)).size).toBe(4);
  });

  it('assigning creates tasks for the owner and starts a sync per destination', () => {
    const { play, made } = assign(0);
    expect(made.tasks).toHaveLength(play.taskTemplates.length);
    expect(made.tasks.every((t) => t.ownerStakeholderId === account.ownerStakeholderId)).toBe(true);
    const destinations = playDestinations(play, account.brandIds[0], edb);
    expect(destinations.length).toBeGreaterThan(0);
    expect(made.syncs.map((s) => s.destinationId)).toEqual(destinations.map((c) => c.id));
    expect(made.syncs.every((s) => s.status === 'Syncing')).toBe(true);
  });

  it('assigns ids that do not repeat, for writes made in one tick', () => {
    const { made } = assign(4);
    const ledger = ledgerOf(pack);
    expect(new Set(made.tasks.map((t) => t.id)).size).toBe(made.tasks.length);
    expect(ledger.tasks.some((t) => made.tasks.some((n) => n.id === t.id))).toBe(false);
    expect(ledger.syncs.some((s) => made.syncs.some((n) => n.id === s.id))).toBe(false);
  });

  it('acceptance: removing a play stops the audience sync within one sync cycle', () => {
    const { made } = assign(4);
    let ledger: PlayLedger = {
      assignments: [...seed.assignments, made.assignment],
      tasks: [...seed.tasks, ...made.tasks],
      syncs: [...seed.syncs, ...made.syncs],
    };
    const ownSyncs = () => ledger.syncs.filter((s) => s.assignmentId === made.assignment.id);

    ledger = { ...ledger, syncs: applyPatches(ledger.syncs, runSyncCycle(ledger.syncs)) };
    expect(ownSyncs().every((s) => s.cyclesRun === 1 && s.lastSyncAt)).toBe(true);
    const pushedBefore = ownSyncs().map((s) => s.lastSyncAt);

    const removal = removePlay(made.assignment.id, ledger, TODAY);
    ledger = {
      assignments: applyPatches(ledger.assignments, [removal.assignment]),
      tasks: applyPatches(ledger.tasks, removal.tasks),
      syncs: applyPatches(ledger.syncs, removal.syncs),
    };
    expect(ownSyncs().every((s) => s.status === 'Stopping')).toBe(true);
    expect(ledger.tasks.filter((t) => t.assignmentId === made.assignment.id).every((t) => t.status === 'Cancelled')).toBe(true);

    ledger = { ...ledger, syncs: applyPatches(ledger.syncs, runSyncCycle(ledger.syncs)) };
    expect(ownSyncs().every((s) => s.status === 'Stopped' && s.stoppedAt)).toBe(true);
    // It stopped without pushing the audience one more time.
    expect(ownSyncs().every((s) => s.cyclesRun === 1)).toBe(true);
    expect(ownSyncs().map((s) => s.lastSyncAt)).toEqual(pushedBefore);

    // Later cycles leave it alone, and other plays keep running.
    const later = runSyncCycle(ledger.syncs);
    expect(later.some((p) => ownSyncs().some((s) => s.id === p.id))).toBe(false);
    expect(later.length).toBeGreaterThan(0);
  });

  it('refuses the same play twice for a brand, and a brand off the account', () => {
    const running = seed.assignments.find((a) => a.status === 'Active')!;
    const host = seed.accounts.find((a) => a.id === running.accountId)!;
    const draft = {
      playId: running.playId,
      brandId: running.brandId,
      ownerStakeholderId: running.ownerStakeholderId,
    };
    expect(validatePlayDraft(draft, host, seed.assignments).playId).toBeDefined();
    expect(validatePlayDraft({ ...draft, brandId: 'BRD-NONE' }, host, []).brandId).toBeDefined();
    expect(validatePlayDraft(draft, host, [])).toEqual({});
  });
});

describe('nextRecordIds', () => {
  it('continues from the highest id, however the rows are ordered', () => {
    expect(nextRecordIds([{ id: 'TSK-009' }, { id: 'TSK-002' }], 'TSK-', 2)).toEqual(['TSK-010', 'TSK-011']);
    expect(nextRecordIds([], 'SYN-', 1)).toEqual(['SYN-001']);
  });
});

/* ------------------------------------------------------------------ */
/* FR-2.3.05 engagement timeline                                       */
/* ------------------------------------------------------------------ */

describe.each(PACKS)('FR-2.3.05 timeline: %s pack', (pack) => {
  const seed = getAccountsSeed(pack);
  const account = seed.accounts[0];

  it('lists all touches in date order, newest first', () => {
    const rows = timelineFor(seed.touches, account.id, { channel: 'all', role: 'all' });
    expect(rows).toHaveLength(seed.touches.filter((t) => t.accountId === account.id).length);
    const dates = rows.map((t) => t.date);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it('acceptance: a filter on one channel hides all other channels', () => {
    for (const channel of TOUCH_CHANNELS) {
      const rows = timelineFor(seed.touches, account.id, { channel, role: 'all' });
      expect(rows.every((t) => t.channel === channel)).toBe(true);
    }
    const email = timelineFor(seed.touches, account.id, { channel: 'email', role: 'all' });
    expect(email.length).toBeGreaterThan(0);
  });

  it('filters by buying role, alone and with a channel', () => {
    const rows = timelineFor(seed.touches, account.id, { channel: 'all', role: 'Champion' });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((t) => t.buyingRole === 'Champion')).toBe(true);
    const both = timelineFor(seed.touches, account.id, { channel: rows[0].channel, role: 'Champion' });
    expect(both.every((t) => t.channel === rows[0].channel && t.buyingRole === 'Champion')).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* FR-2.3.06 pipeline                                                  */
/* ------------------------------------------------------------------ */

describe.each(PACKS)('FR-2.3.06 pipeline: %s pack', (pack) => {
  const edb = getEnterpriseDB(pack);
  const seed = getAccountsSeed(pack);
  const account = seed.accounts.find((a) => showsPipelineSuggestion(a, seed.opportunities)) as Account;

  it('acceptance: the suggestion disappears once an opportunity is created', () => {
    expect(showsPipelineSuggestion(account, seed.opportunities)).toBe(true);
    const created = opportunityFromDraft(
      account.id,
      {
        name: 'New opportunity',
        brandId: account.brandIds[0],
        stage: 'Discovery',
        value: '250000',
        closeDate: addDays(TODAY, 60),
      },
      seed.opportunities,
      edb,
    );
    expect(opportunityStatus(created.stage)).toBe('Open');
    expect(seed.opportunities.some((o) => o.id === created.id)).toBe(false);
    expect(showsPipelineSuggestion(account, [created, ...seed.opportunities])).toBe(false);
  });

  it('needs rising intent as well as no pipeline', () => {
    const flat = { ...account, intentTrend: [50, 50, 50, 50, 50, 50] };
    expect(isIntentRising(flat)).toBe(false);
    expect(showsPipelineSuggestion(flat, [])).toBe(false);
    expect(intentDelta(account)).toBeGreaterThanOrEqual(10);
  });

  it('counts only open opportunities as pipeline', () => {
    const closed = seed.opportunities.filter(
      (o) => o.accountId === account.id && opportunityStatus(o.stage) !== 'Open',
    );
    expect(showsPipelineSuggestion(account, closed)).toBe(true);
  });
});

describe('pipeline rules', () => {
  it('maps stages to open, won and lost', () => {
    expect(opportunityStatus('Proposal')).toBe('Open');
    expect(opportunityStatus('Closed won')).toBe('Won');
    expect(opportunityStatus('Closed lost')).toBe('Lost');
  });

  it('refuses an incomplete opportunity', () => {
    expect(
      validateOpportunityDraft({ name: '', brandId: '', stage: 'Discovery', value: '0', closeDate: '' }),
    ).toEqual({
      name: expect.any(String),
      brandId: expect.any(String),
      value: expect.any(String),
      closeDate: expect.any(String),
    });
  });

  it('converts to USD for totals and leaves USD alone', () => {
    expect(toUsd(1000, 'USD')).toBe(1000);
    expect(toUsd(1000, 'EUR')).toBeGreaterThan(1000);
  });
});

/* ------------------------------------------------------------------ */
/* SC-01 and access                                                    */
/* ------------------------------------------------------------------ */

describe.each(PACKS)('SC-01 business model: %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getAccountsSeed(pack);
  const brands = db.brands.map((b) => b.id);
  const b2c = brands.filter((id) => businessModelOf(id, edb) === 'B2C');
  const shown = brands.filter((id) => showsAccounts(businessModelOf(id, edb)));

  it('a B2C brand shows no accounts and no buying committee cards', () => {
    for (const brandId of b2c) {
      expect(accountScopeMode(brandId, edb)).toBe('individuals');
      expect(accountsInScope(seed.accounts, { brandId }, edb)).toEqual([]);
      expect(committeeForScope(seed.contacts, seed.accounts[0].id, brandId, edb)).toEqual([]);
    }
  });

  it('every account-showing brand has accounts to demo', () => {
    for (const brandId of shown) {
      expect(accountsInScope(seed.accounts, { brandId }, edb).length).toBeGreaterThan(0);
      expect(committeeForScope(seed.contacts, seed.accounts[0].id, brandId, edb)).toHaveLength(4);
    }
  });
});

describe('SC-01 wording and access', () => {
  it('points a B2C brand at audience tiers', () => {
    const { hint } = individualsEmptyState('Solara');
    expect(hint).toContain('high-value individuals use audience tiers');
  });

  it('labels a mixed brand', () => {
    expect(mixedBrandLabel('Aureon')).toContain('mixed brand');
    expect(accountScopeMode(undefined)).toBe('all');
  });

  it('gives ABM leads edit, a brand manager only their own, and an executive none', () => {
    const account = { brandIds: ['BRD-004'], ownerStakeholderId: 'STK-004' };
    const outsider = { id: 'STK-005', brandIds: ['BRD-003'] };
    expect(canEditAccount('Campaign Manager', account)).toBe(true);
    expect(canEditAccount('Brand Manager', account, outsider)).toBe(false);
    expect(canEditAccount('Brand Manager', { ...account, ownerStakeholderId: 'STK-005' }, outsider)).toBe(true);
    expect(canEditAccount('Brand Manager', account, { ...outsider, brandIds: ['BRD-004'] })).toBe(true);
    expect(canEditAccount('Executive', account)).toBe(false);
  });

  it('masks contact email for the view-only role and the structure, as /customers does', () => {
    expect(canSeeContactEmail('Executive')).toBe(false);
    expect(canSeeContactEmail('CMO')).toBe(false);
    expect(canSeeContactEmail('Brand Manager')).toBe(false);
    expect(canSeeContactEmail('Distributor Account Lead')).toBe(false);
    expect(canSeeContactEmail('Sales Executive')).toBe(true);
    /* FR-X4.04: the mask keeps nothing of the value, not even a domain. */
    expect(maskEmail('robin.vale@example.test')).toBe('Restricted');
  });
});

/* ------------------------------------------------------------------ */
/* The screen really calls the rules (default pack)                    */
/* ------------------------------------------------------------------ */

function ScopeTo({ brandId, children }: { brandId?: string; children: ReactNode }) {
  const { setScope } = useScope();
  useEffect(() => setScope({ brandId }), [brandId, setScope]);
  return children;
}

function mountPage(path: string, brandId?: string) {
  const page = createElement(
    Routes,
    null,
    createElement(Route, { path: '/accounts', element: createElement(AccountsPage) }),
    createElement(Route, { path: '/accounts/:id', element: createElement(AccountsPage) }),
  );
  const tree = createElement(
    MemoryRouter,
    { initialEntries: [path] },
    createElement(
      RoleProvider,
      null,
      createElement(
        DataProvider,
        null,
        createElement(
          ScopeProvider,
          null,
          createElement(TooltipProvider, null, createElement(ScopeTo, { brandId, children: page }), createElement(AccountsControls)),
        ),
      ),
    ),
  );
  return render(tree);
}

const openTab = (name: string): void => {
  fireEvent.mouseDown(screen.getByRole('tab', { name }));
};

const choose = (control: string, option: string): void => {
  fireEvent.keyDown(screen.getByRole('combobox', { name: control }), { key: 'ArrowDown' });
  fireEvent.click(screen.getByRole('option', { name: option }));
};

const bodyRows = (): string[] =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[0].textContent ?? '');

describe('AccountsPage', () => {
  const seed = getAccountsSeed('default');
  const edb = getEnterpriseDB('default');
  const brands = getPackDB('default').brands;
  const b2cBrand = brands.find((b) => businessModelOf(b.id, edb) === 'B2C')!;
  const mixedBrand = brands.find((b) => businessModelOf(b.id, edb) === 'mixed')!;

  beforeEach(() => {
    cleanup();
    localStorage.clear();
    /* LOGIN-003: there is no default person any more, so the CMO these tests use is named. */
    localStorage.setItem('marcomm-role', 'CMO');
    // jsdom has none of these, and Radix Select reaches for all three.
    Element.prototype.hasPointerCapture = () => false;
    Element.prototype.scrollIntoView = () => undefined;
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  });

  it('lists every account and keeps a tier filter when sorted by intent', () => {
    mountPage('/accounts');
    expect(bodyRows()).toHaveLength(seed.accounts.length);

    fireEvent.click(screen.getByRole('button', { name: 'Tier 2' }));
    const tierTwo = seed.accounts.filter((a) => a.tier === 'Tier 2');
    expect(bodyRows()).toHaveLength(tierTwo.length);
    const before = bodyRows();

    fireEvent.click(screen.getByRole('button', { name: 'Intent score' }));
    const after = bodyRows();
    expect(after).toHaveLength(tierTwo.length);
    expect(after).toEqual([...before].reverse());
    expect(screen.getByRole('button', { name: 'Tier 2' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows the empty state and no committee cards for a B2C brand', () => {
    mountPage(`/accounts/${seed.accounts[0].id}`, b2cBrand.id);
    expect(screen.getByText(/high-value individuals use audience tiers/)).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Buying committee' })).toBeNull();
    expect(screen.queryByText('Economic buyer')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('labels a mixed brand', () => {
    mountPage('/accounts', mixedBrand.id);
    expect(screen.getByText(mixedBrandLabel(mixedBrand.name))).toBeInTheDocument();
  });

  it('adds a contact to an empty card and records the change', () => {
    const account = seed.accounts.find((a) => missingBuyingRoles(seed.contacts, a.id).length > 0)!;
    const [role] = missingBuyingRoles(seed.contacts, account.id);
    mountPage(`/accounts/${account.id}`);
    openTab('Buying committee');
    fireEvent.click(screen.getByRole('button', { name: 'Add contact' }));

    fireEvent.click(screen.getByRole('button', { name: 'Add to committee' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Fix 3 fields');

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Robin Vale' } });
    fireEvent.change(screen.getByLabelText('Job title'), { target: { value: 'Director' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'robin.vale@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add to committee' }));

    expect(screen.getByText('Robin Vale')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add contact' })).toBeNull();
    expect(screen.getByText(role)).toBeInTheDocument();

    openTab('History');
    expect(screen.getByText(/accounts\.contacts/)).toBeInTheDocument();
  });

  it('shows the overdue milestone in amber', () => {
    const plan = seed.plans.find((p) => overdueMilestones(p).length > 0)!;
    mountPage(`/accounts/${plan.accountId}`);
    openTab('Account plan');
    expect(screen.getByText('1 overdue')).toBeInTheDocument();
    expect(screen.getByText('Overdue').className).toContain('warning');

    const row = screen.getByText('Overdue').closest('li') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Mark done' }));
    expect(screen.queryByText('1 overdue')).toBeNull();
  });

  it('refuses to save a plan with no owner and keeps what was typed', () => {
    const plan = seed.plans[0];
    mountPage(`/accounts/${plan.accountId}`);
    openTab('Account plan');
    fireEvent.click(screen.getByRole('button', { name: 'Edit plan' }));
    fireEvent.change(screen.getByLabelText('Objective'), { target: { value: 'A sharper objective' } });
    choose('Owner', 'No owner');
    fireEvent.click(screen.getByRole('button', { name: 'Save plan' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Fix 1 field');
    expect(screen.getByText('Choose a plan owner.')).toBeInTheDocument();
    expect(screen.getByLabelText('Objective')).toHaveValue('A sharper objective');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText(plan.objective)).toBeInTheDocument();
  });

  it('hides every other channel when the timeline is filtered to one', () => {
    mountPage(`/accounts/${seed.accounts[0].id}`);
    openTab('Engagement');
    expect(screen.getAllByLabelText('Web').length).toBeGreaterThan(0);
    choose('Filter by channel', 'Email');
    expect(screen.getAllByLabelText('Email').length).toBeGreaterThan(0);
    for (const hidden of ['Web', 'Paid social', 'Event', 'Sales outreach']) {
      expect(screen.queryByLabelText(hidden)).toBeNull();
    }
  });

  it('masks contact email for the executive role', () => {
    localStorage.setItem('marcomm-role', 'Executive');
    mountPage(`/accounts/${seed.accounts[0].id}`);
    const contact = seed.contacts.find((c) => c.accountId === seed.accounts[0].id)!;
    expect(screen.queryByText(contact.email)).toBeNull();
    expect(screen.getAllByText(maskEmail(contact.email)).length).toBeGreaterThan(0);
    expect(screen.getByText(/Read only/)).toBeInTheDocument();
  });

  it('assigns a play, then removal stops the sync on the next cycle', () => {
    const account = seed.accounts.find(
      (a) => a.tier === 'Tier 3' && !seed.assignments.some((p) => p.accountId === a.id),
    )!;
    mountPage(`/accounts/${account.id}`);
    openTab('Plays');
    expect(screen.getByText('No plays on this account')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Assign play' })[0]);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Assign play' }));
    expect(screen.getByText(seed.playLibrary[0].taskTemplates[0].title)).toBeInTheDocument();
    expect(screen.getByText('Syncing')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    /* XC-004: a removal ends the owner's tasks, so it states why. */
    const confirm = screen.getByTestId('decision-confirm');
    fireEvent.change(within(confirm).getByRole('textbox'), { target: { value: 'Account moved to a partner agency' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove' }));
    expect(screen.getByText('Stops next cycle')).toBeInTheDocument();
    expect(screen.queryByText('Syncing')).toBeNull();

    /* ADMIN-002: the cycle runs from Administration > Demo controls, after a confirm. */
    expect(screen.queryByRole('button', { name: 'Run sync cycle (simulated)' })).toBeNull();
    fireEvent.click(within(screen.getByRole('group', { name: 'Accounts & ABM' })).getByRole('button', { name: 'Run sync cycle' }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Run' }));
    expect(screen.getByText('Stopped')).toBeInTheDocument();
    expect(screen.queryByText('Stops next cycle')).toBeNull();
  });

  it('drops the suggestion card once an opportunity is created', () => {
    const account = seed.accounts.find((a) => showsPipelineSuggestion(a, seed.opportunities))!;
    mountPage(`/accounts/${account.id}`);
    expect(screen.getByText('Intent is rising with no open pipeline')).toBeInTheDocument();

    openTab('Pipeline');
    expect(screen.getByText('Salesforce (simulated)')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Create opportunity (simulated)' })[0]);
    fireEvent.change(screen.getByLabelText('Opportunity name'), { target: { value: 'Rescue deal' } });
    fireEvent.change(screen.getByLabelText('Value'), { target: { value: '150000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create opportunity' }));

    expect(screen.getByText('Rescue deal')).toBeInTheDocument();
    expect(screen.queryByText('Intent is rising with no open pipeline')).toBeNull();
  });

  it('says an unknown id is not found', () => {
    mountPage('/accounts/ACC-999');
    expect(screen.getByText('Account not found')).toBeInTheDocument();
  });
});
