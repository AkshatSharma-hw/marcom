/**
 * WF-007 on Meridian: the store and retail promotion chain, rule by rule. The pages are
 * proved in store-promotion-chain-pages-cpg.test.tsx.
 *
 * Meridian's store account is "Bazaar Square account" (tracker decision,
 * APPR-004), where the fix list says "Bazaar Square".
 */

import { describe, expect, it, vi } from 'vitest';

import { getEnterpriseDB } from '@/data/enterprise';
import { routablePeople } from '@/data/enterprise/access';
import { getCustomerDataSeed } from '@/data/enterprise/customerData';
import { leadReviewFor, type LeadReview } from '@/data/enterprise/orgApproval';
import { getPlanningSeed, type PlanRequest } from '@/data/enterprise/planning';
import {
  codeCampaignsFor, codeIssuedNotice, codeMarketsOf, feedNotifyBlock, feedOwnerNotice, feedRecoveredNotices, hasAskedOwner,
  retailMappedNotice,
} from '@/data/enterprise/retailHandoffs';
import { decideIntakeLeadReview, escalateIntakeLeadReview, storeBudgetBlock, storeBudgetSeed } from '@/data/enterprise/storeBudget';
import {
  checklistMissing, checklistsFor, decideChecklist, storeChecklistsFrom, submitChecklist,
} from '@/data/enterprise/storeChecklist';
import {
  DECLINE_REASON_REQUIRED, EVENT_REQUIRED, decideClearedRequest, eventFieldError, eventReviewAfter, leadDecisionNotices,
  requestsForEvent, resubmitLeadReview, shortWindow, storeBudgetLines, submittedNotice, waitingOnPlanDecision,
} from '@/data/enterprise/storePromotion';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, TODAY } from '@/data/selectors/campaignSelectors';
import { usdPerUnit } from '@/lib/money';

/* Money is shown in the running company's currency, so Meridian must be running. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));

const PACK = 'cpg';
const people = routablePeople(PACK);
const db = getPackDB(PACK);
const personOf = (role: string) => {
  const found = people.find((p) => p.role === role);
  if (!found) throw new Error(`No ${role} in ${PACK}`);
  return found;
};
const coordinator = personOf('Local Promotions Coordinator');
const eventExec = personOf('Event Executive');
const smm = personOf('Store Marketing Manager');
const storeManager = personOf('Store Manager');
const tem = personOf('Corporate Event Manager');
const cmo = personOf('CMO');
const regional = personOf('Regional Retail Manager');
const eur = (amount: number) => amount * usdPerUnit('EUR', PACK);
const budgets = storeBudgetSeed(PACK);
const seedRequest = getEnterpriseDB(PACK).intakeRequests[0] as PlanRequest;
const silkHair = db.campaigns.find((c) => c.id === 'CMP-006')!;
const ctx = { people, budgets, events: db.events, at: DEMO_NOW_ISO };

const raised = (by: typeof coordinator, id: string, name: string, euros: number, eventId?: string): PlanRequest => ({
  ...seedRequest,
  id, name, status: 'Submitted', locked: false, brandId: silkHair.brandId,
  requestedBudget: eur(euros), ownerStakeholderId: by.id, requesterStakeholderId: by.id,
  ...(eventId ? { eventId } : {}),
  leadReview: leadReviewFor(by, silkHair.brandId, people, DEMO_NOW_ISO) ?? undefined,
});
const sampling = raised(coordinator, 'REQ-011', 'Silk Hair sampling days', 12_000, 'EVT-005');

describe('WF-007 step 1: a request reaches the Store Marketing Manager', () => {
  it('tells the lead "<requester> requests €12,000 for Silk Hair sampling days (Nov 14-15) at <store>."', () => {
    expect(sampling.leadReview).toMatchObject({ leadStakeholderId: smm.id, state: 'Waiting' });
    expect(submittedNotice(sampling, ctx)).toMatchObject({
      recipientStakeholderId: smm.id,
      message: 'Local Promotions Coordinator, India requests €12,000 for Silk Hair sampling days (Nov 14-15) at Bazaar Square.',
    });
    expect(shortWindow('2026-11-09', '2026-12-06')).toBe('Nov 9–Dec 6');
  });

  it('PLAN-006: the Event Executive names the event; nobody else has to', () => {
    expect(eventFieldError('Event Executive', {})).toBe(EVENT_REQUIRED);
    expect(eventFieldError('Event Executive', { eventId: 'EVT-005' })).toBeUndefined();
    expect(eventFieldError('Local Promotions Coordinator', {})).toBeUndefined();
  });
});

describe('WF-007 step 2: the store check, its notices, and what follows', () => {
  it('a cleared request reaches the CMO and the requester is told', () => {
    const plain = raised(coordinator, 'REQ-012', 'Diwali endcap', 12_000);
    const cleared = decideIntakeLeadReview(plain, 'Approved', smm.id, '', DEMO_NOW_ISO, { budgets, requests: [plain] });
    if (cleared.ok === false) throw new Error(cleared.error);
    expect(eventReviewAfter(plain, cleared.leadReview, people)).toBeNull();
    const notices = leadDecisionNotices(plain, cleared.leadReview, 'Approved', ctx);
    expect(notices.find((n) => n.recipientStakeholderId === cmo.id)?.message)
      .toBe('Diwali endcap (€12,000, Bazaar Square) was cleared by Store Marketing Manager and is waiting on your decision.');
    expect(notices.find((n) => n.recipientStakeholderId === coordinator.id)?.message)
      .toBe('Your request Diwali endcap was cleared by Store Marketing Manager and is waiting on CMO.');
    expect(waitingOnPlanDecision([{ ...plain, leadReview: cleared.leadReview }]).map((r) => r.id)).toEqual(['REQ-012']);
  });

  it('a send-back tells the requester why, and Resubmit returns it to the same manager', () => {
    const back = decideIntakeLeadReview(sampling, 'Changes requested', smm.id, 'Split it per store.', DEMO_NOW_ISO, { budgets, requests: [sampling] });
    if (back.ok === false) throw new Error(back.error);
    expect(leadDecisionNotices(sampling, back.leadReview, 'Changes requested', ctx)).toEqual([
      expect.objectContaining({ recipientStakeholderId: coordinator.id, message: 'Your request Silk Hair sampling days needs changes from Store Marketing Manager: Split it per store.' }),
    ]);
    expect(resubmitLeadReview(back.leadReview, smm.id, DEMO_NOW_ISO).ok).toBe(false);
    const again = resubmitLeadReview(back.leadReview, coordinator.id, DEMO_NOW_ISO);
    expect(again).toMatchObject({ ok: true, leadReview: { state: 'Waiting', leadStakeholderId: smm.id, resubmittedAt: DEMO_NOW_ISO } });
    if (again.ok) expect(again.leadReview.note).toBeUndefined();
  });

  it('escalation reaches the Regional Retail Manager with the reason', () => {
    const blitz = raised(coordinator, 'REQ-013', 'Mega festive blitz, all stores', 5_000_000);
    expect(storeBudgetBlock(blitz, budgets, [blitz])).toBe('Over store budget (€50,000 left) — send back or escalate to Regional Retail Manager');
    const up = escalateIntakeLeadReview(blitz, smm.id, people, 'Above the store budget.', DEMO_NOW_ISO);
    if (up.ok === false) throw new Error(up.error);
    expect(leadDecisionNotices(blitz, up.leadReview, 'Escalated', ctx)).toEqual([
      expect.objectContaining({
        recipientStakeholderId: regional.id,
        message: 'Mega festive blitz, all stores (€5,000,000, Bazaar Square) was escalated by Store Marketing Manager: Above the store budget. It is waiting on your decision.',
      }),
    ]);
  });

  it('PLAN-006: an event request cleared by the store goes on to the Trade Events Manager, still charged to the store', () => {
    const own = raised(eventExec, 'REQ-014', 'Silk Hair sampling days staffing', 12_000, 'EVT-005');
    expect(own.leadReview?.leadStakeholderId).toBe(smm.id);
    const cleared = decideIntakeLeadReview(own, 'Approved', smm.id, '', DEMO_NOW_ISO, { budgets, requests: [own] });
    if (cleared.ok === false) throw new Error(cleared.error);
    const next = eventReviewAfter(own, cleared.leadReview, people) as LeadReview;
    expect(next).toMatchObject({ leadStakeholderId: tem.id, state: 'Waiting', clearedBy: { stakeholderId: smm.id, role: 'Store Marketing Manager' } });
    expect(tem.name).toBe('Trade Events Manager, Meridian');
    expect(leadDecisionNotices(own, next, 'Approved', ctx).map((n) => [n.recipientStakeholderId, n.message])).toEqual([
      [tem.id, 'Silk Hair sampling days staffing (€12,000, Bazaar Square) was cleared by Store Marketing Manager and is waiting on your review.'],
      [eventExec.id, 'Your request Silk Hair sampling days staffing was cleared by Store Marketing Manager and is waiting on Trade Events Manager.'],
    ]);
    const atTem = { ...own, leadReview: next };
    /* The store line carries it while the Trade Events Manager reviews it. */
    expect(storeBudgetLines(smm, budgets, [atTem])[0]).toMatchObject({ cleared: eur(12_000), remaining: eur(38_000) });
    expect(waitingOnPlanDecision([atTem])).toEqual([]);
    /* The Trade Events Manager clears it: it is not routed a second time, and the CMO is told. */
    const temCleared = decideIntakeLeadReview(atTem, 'Approved', tem.id, '', DEMO_NOW_ISO, { budgets, requests: [atTem] });
    if (temCleared.ok === false) throw new Error(temCleared.error);
    expect(eventReviewAfter(atTem, temCleared.leadReview, people)).toBeNull();
    expect(leadDecisionNotices(atTem, temCleared.leadReview, 'Approved', ctx).find((n) => n.recipientStakeholderId === cmo.id)?.message)
      .toBe('Silk Hair sampling days staffing (€12,000, Bazaar Square) was cleared by Trade Events Manager and is waiting on your decision.');
    expect(requestsForEvent('EVT-005', [atTem, sampling]).map((r) => r.id)).toEqual(['REQ-014', 'REQ-011']);
  });
});

describe('WF-007 step 3: the CMO decides a cleared request', () => {
  const cleared = { ...sampling, leadReview: { ...(sampling.leadReview as LeadReview), state: 'Approved' as const, decidedBy: smm.id, decidedAt: DEMO_NOW_ISO } };
  const dctx = { ...ctx, weights: getPlanningSeed(PACK).weights[0].weights };

  it('a decline needs a reason, frees the store budget, and tells the requester and the store', () => {
    expect(decideClearedRequest(cleared, 'Declined', ' ', cmo, dctx)).toEqual({ ok: false, error: DECLINE_REASON_REQUIRED });
    const out = decideClearedRequest(cleared, 'Declined', 'No sampling budget left this quarter.', cmo, dctx);
    if (out.ok === false) throw new Error(out.error);
    expect(out.patch).toMatchObject({ status: 'Declined', decidedBy: cmo.id, decisionNote: 'No sampling budget left this quarter.' });
    expect(out.notices.map((n) => n.recipientStakeholderId).sort()).toEqual([coordinator.id, smm.id].sort());
    expect(out.notices[0].message).toBe('Silk Hair sampling days (€12,000) was declined. Declined by Chief Marketing Officer, Meridian: No sampling budget left this quarter.');
    expect(storeBudgetLines(smm, budgets, [{ ...cleared, ...out.patch }])[0].remaining).toBeCloseTo(eur(50_000));
  });

  it('an approval enters the annual plan and keeps the store charge', () => {
    const out = decideClearedRequest(cleared, 'Approved', '', cmo, dctx);
    if (out.ok === false) throw new Error(out.error);
    expect(out.planLine).toMatchObject({ requestId: 'REQ-011', planned: eur(12_000) });
    expect(out.notices[0].message).toBe('Silk Hair sampling days (€12,000) was approved by Chief Marketing Officer, Meridian and entered the annual plan.');
    expect(storeBudgetLines(smm, budgets, [{ ...cleared, ...out.patch }])[0].remaining).toBeCloseTo(eur(38_000));
  });

  it('the store line is read by its own manager and the retail leads, not by the coordinator', () => {
    expect(storeBudgetLines(smm, budgets, [])).toHaveLength(1);
    expect(storeBudgetLines(cmo, budgets, [])).toHaveLength(1);
    expect(storeBudgetLines(coordinator, budgets, [])).toHaveLength(0);
  });
});

describe('WF-007 step 5 (EXEC-005): the store checklist', () => {
  const lists = storeChecklistsFrom(db, people, TODAY);

  it('Meridian has one store activation to come: Silk Hair sampling days, owned by the Store Manager', () => {
    expect(lists).toEqual([
      expect.objectContaining({ id: 'SCL-001', name: 'Silk Hair sampling days', store: 'Bazaar Square', eventId: 'EVT-005', activityId: 'ACT-018', ownerStakeholderId: storeManager.id, status: 'Open' }),
    ]);
    expect(checklistsFor(storeManager, lists)).toHaveLength(1);
    expect(checklistsFor(smm, lists)).toHaveLength(1);
    expect(checklistsFor(coordinator, lists)).toHaveLength(0);
  });

  it('submits only when stock, display and photo proof are done, and reaches the Store Marketing Manager', () => {
    const c = lists[0];
    expect(checklistMissing(c)).toEqual(['Confirm stock', 'Set up the display', 'Upload photo proof']);
    expect(submitChecklist(c, storeManager, people, DEMO_NOW_ISO)).toEqual({ ok: false, error: 'Finish before submitting: Confirm stock, Set up the display, Upload photo proof.' });
    expect(submitChecklist(c, smm, people, DEMO_NOW_ISO).ok).toBe(false);
    const ready = { ...c, done: ['stock', 'display', 'photo'] as const, photoProof: 'display-front.jpg' };
    const sent = submitChecklist({ ...ready, done: [...ready.done] }, storeManager, people, DEMO_NOW_ISO);
    if (sent.ok === false) throw new Error(sent.error);
    expect(sent.patch).toMatchObject({ status: 'Submitted', leadReview: { leadStakeholderId: smm.id, state: 'Waiting' } });
    expect(sent.notices[0]).toMatchObject({
      recipientStakeholderId: smm.id,
      message: 'Silk Hair sampling days Nov 14-15 checklist from Store Manager, Bazaar Square account is waiting on your review.',
    });
    const submitted = { ...ready, done: [...ready.done], ...sent.patch };
    expect(decideChecklist(submitted, 'Changes requested', smm, '', DEMO_NOW_ISO).ok).toBe(false);
    const back = decideChecklist(submitted, 'Changes requested', smm, 'The photo shows the wrong shelf.', DEMO_NOW_ISO);
    expect(back).toMatchObject({ ok: true, patch: { status: 'Changes requested' } });
    if (back.ok) expect(back.notices[0].message).toBe('Your Silk Hair sampling days Nov 14-15 checklist needs changes from Store Marketing Manager: The photo shows the wrong shelf.');
  });
});

describe('WF-007 steps 6 and 7: connector hand-offs', () => {
  const distributor = personOf('Distributor Account Lead');

  it('CONN-006: the Distributor Account Lead issues codes on India campaigns only, and the owner is told', () => {
    const markets = codeMarketsOf(distributor, null);
    expect(markets).toEqual(['REG-IN']);
    const sparkle = db.campaigns.filter((c) => c.brandId === 'BRD-001');
    expect(sparkle.map((c) => c.name)).toContain('Sparkle Dish Refill Pouch Launch — UK');
    expect(codeCampaignsFor(sparkle, markets).map((c) => c.name)).toEqual(['Sparkle Dish Multi-buy Season — India']);
    expect(codeCampaignsFor(sparkle, codeMarketsOf(cmo, null))).toHaveLength(sparkle.length);
    const owner = sparkle[0];
    expect(codeIssuedNotice({ id: 'TRC-009', kind: 'Promo code', value: 'SPA-RET-001-3' }, owner, distributor, DEMO_NOW_ISO)).toMatchObject({
      recipientStakeholderId: owner.ownerStakeholderId,
      message: 'Promo code SPA-RET-001-3 issued for Sparkle Dish Multi-buy Season — India by Distributor Account Lead.',
    });
  });

  it('a retail row mapped by hand tells the campaign owner', () => {
    const specialist = personOf('Trade Marketing Specialist');
    const campaign = db.campaigns.find((c) => c.id === 'CMP-001')!;
    expect(retailMappedNotice({ id: 'RTR-004', week: '2026-10-12', sales: 1465 }, 'Daily Fresh Grocers', campaign, specialist, DEMO_NOW_ISO)?.message)
      .toBe('Row RTR-004 (Daily Fresh Grocers, Oct 12, 1,465 sales) mapped to Sparkle Dish Multi-buy Season — India by Trade Marketing Specialist.');
  });

  it('CMRC-001: the failed feed tells its owner who waits, and each waiter hears of the recovery once', () => {
    const feed = getCustomerDataSeed(PACK).connectors.find((c) => c.name === 'Commerce orders')!;
    const field = personOf('Field and Store Team');
    expect(feedNotifyBlock(feed, field.id)).toBeNull();
    const ask = feedOwnerNotice(feed, field, [], DEMO_NOW_ISO);
    expect(ask).toMatchObject({
      recipientStakeholderId: feed.ownerStakeholderId,
      message: 'Commerce orders feed failed (authentication expired on the storefront API); Field and Store Team is waiting on it.',
    });
    expect(hasAskedOwner(feed.id, field.id, [ask])).toBe(true);
    const ok = feedRecoveredNotices(feed, [ask], DEMO_NOW_ISO);
    expect(ok).toEqual([expect.objectContaining({ recipientStakeholderId: field.id, message: 'Storefront orders are syncing again.' })]);
    expect(feedRecoveredNotices(feed, [ask, ...ok], DEMO_NOW_ISO)).toEqual([]);
    expect(hasAskedOwner(feed.id, field.id, [ask, ...ok])).toBe(false);
    /* Asking again after a recovery is a new ask, answered on the next recovery. */
    const again = feedOwnerNotice(feed, field, [ask, ...ok], DEMO_NOW_ISO);
    expect(again.id).not.toBe(ask.id);
    expect(feedRecoveredNotices(feed, [ask, ...ok, again], DEMO_NOW_ISO)).toHaveLength(1);
  });
});
