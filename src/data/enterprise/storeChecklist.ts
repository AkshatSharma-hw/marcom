/**
 * WF-007 step 5 (EXEC-005). **Assumption** from the fix list: each store activation carries
 * a checklist owned by the store's Store Manager (confirm stock, set up the display, upload
 * photo proof). The Store Manager submits it; it waits on the Store Marketing Manager of the
 * same store in Approvals ("From your team"), who approves it or sends it back with a reason.
 *
 * The data set holds no checklist, so one is made per store activation still to come: an
 * event held at the store's chain, or a campaign activity at the store that no such event
 * covers. Pure apart from the seed, which reads the pack.
 */

import type { CampaignActivity, Campaign, Event, Notification, Stakeholder } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import { routablePeople } from './access';
import { decideLeadReview, leadDecisionBlock, leadReviewFor, OWN_DECISION_REFUSAL, isOwnDecision, type LeadReview } from './orgApproval';
import { shortWindow, storeOfPerson, titleOf } from './storePromotion';

export const STORE_CHECKLIST_COLLECTION = 'execution.storeChecklists';

export const STORE_CHECKLIST_OWNER_ROLE = 'Store Manager';
export const STORE_CHECKLIST_REVIEWER_ROLE = 'Store Marketing Manager';

/** Notices waiting on the reviewer open Approvals; the rest open the checklist. */
export const CHECKLIST_ASK_PREFIX = 'NTF-SCL-ASK-';
export const CHECKLIST_TOLD_PREFIX = 'NTF-SCL-TOLD-';

export type ChecklistStepKey = 'stock' | 'display' | 'photo';

export const CHECKLIST_STEPS: readonly { key: ChecklistStepKey; label: string }[] = [
  { key: 'stock', label: 'Confirm stock' },
  { key: 'display', label: 'Set up the display' },
  { key: 'photo', label: 'Upload photo proof' },
];

export type ChecklistStatus = 'Open' | 'Submitted' | 'Approved' | 'Changes requested';

export interface StoreChecklist {
  id: string;
  /** "Silk Hair sampling days" */
  name: string;
  store: string;
  startDate: string;
  endDate: string;
  campaignId: string;
  brandId: string;
  eventId?: string;
  activityId?: string;
  ownerStakeholderId: string;
  done: ChecklistStepKey[];
  /** The photo's file name. The demo keeps the name only. */
  photoProof: string;
  status: ChecklistStatus;
  leadReview?: LeadReview;
}

/** Roles that read every store's checklists in their scope. */
const OVERSIGHT_ROLES: readonly string[] = ['Regional Retail Manager', 'VP of Retail', 'CMO', 'Campaign Manager'];

type SeedSource = {
  events: readonly Pick<Event, 'id' | 'name' | 'venue' | 'startDate' | 'endDate' | 'campaignId'>[];
  campaignActivities: readonly Pick<CampaignActivity, 'id' | 'name' | 'campaignId' | 'startDate' | 'endDate' | 'status'>[];
  campaigns: readonly Pick<Campaign, 'id' | 'brandId'>[];
};

/** One checklist per store activation still to come, owned by that store's Store Manager. */
export function storeChecklistsFrom(
  db: SeedSource,
  people: readonly Pick<Stakeholder, 'id' | 'name' | 'role'>[],
  today: string = TODAY,
): StoreChecklist[] {
  const out: StoreChecklist[] = [];
  const brandOf = (campaignId: string | undefined) => db.campaigns.find((c) => c.id === campaignId)?.brandId ?? '';
  for (const owner of people.filter((p) => p.role === STORE_CHECKLIST_OWNER_ROLE)) {
    const store = storeOfPerson(owner);
    if (!store) continue;
    const base = { store, ownerStakeholderId: owner.id, done: [] as ChecklistStepKey[], photoProof: '', status: 'Open' as const };
    const events = db.events.filter((e) => e.venue.includes(store) && e.endDate >= today && e.campaignId);
    for (const e of events) {
      const activity = db.campaignActivities.find((a) => a.campaignId === e.campaignId && a.name.includes(store) && a.startDate <= e.endDate && a.endDate >= e.startDate);
      out.push({ ...base, id: '', name: e.name, startDate: e.startDate, endDate: e.endDate, campaignId: e.campaignId ?? '', brandId: brandOf(e.campaignId), eventId: e.id, ...(activity ? { activityId: activity.id } : {}) });
    }
    const covered = new Set(out.map((c) => c.activityId));
    for (const a of db.campaignActivities.filter((x) => x.name.includes(store) && x.endDate >= today && x.status !== 'Completed' && !covered.has(x.id))) {
      out.push({ ...base, id: '', name: a.name, startDate: a.startDate, endDate: a.endDate, campaignId: a.campaignId, brandId: brandOf(a.campaignId), activityId: a.id });
    }
  }
  return out.map((c, i) => ({ ...c, id: `SCL-${String(i + 1).padStart(3, '0')}` }));
}

export function storeChecklistSeed(pack: DemoPackId = activeDemoPackId()): StoreChecklist[] {
  return storeChecklistsFrom(getPackDB(pack), routablePeople(pack));
}

/** "Silk Hair sampling days Nov 14-15" */
export const checklistTitle = (c: Pick<StoreChecklist, 'name' | 'startDate' | 'endDate'>): string => `${c.name} ${shortWindow(c.startDate, c.endDate)}`;

/** What a person sees: their own store's checklists, or every store's for a retail lead. */
export function checklistsFor<T extends Pick<StoreChecklist, 'store'>>(
  reader: Pick<Stakeholder, 'name' | 'role'> | undefined,
  checklists: readonly T[],
): T[] {
  if (!reader) return [];
  const store = storeOfPerson(reader);
  if (store) return checklists.filter((c) => c.store === store);
  return OVERSIGHT_ROLES.includes(reader.role) ? [...checklists] : [];
}

const editable = (c: Pick<StoreChecklist, 'status'>) => c.status === 'Open' || c.status === 'Changes requested';

/** Why this person cannot tick or submit this checklist, or null. */
export function checklistEditBlock(c: Pick<StoreChecklist, 'ownerStakeholderId' | 'status'>, actorId: string): string | null {
  if (c.ownerStakeholderId !== actorId) return 'Only the store\'s Store Manager fills this checklist.';
  return editable(c) ? null : c.status === 'Approved' ? 'This checklist is approved.' : 'This checklist is waiting on the Store Marketing Manager.';
}

/** What is still missing before Submit, in the order the steps are done. */
export function checklistMissing(c: Pick<StoreChecklist, 'done' | 'photoProof'>): string[] {
  const missing = CHECKLIST_STEPS.filter((s) => !c.done.includes(s.key)).map((s) => s.label);
  if (!c.photoProof.trim() && !missing.includes('Upload photo proof')) missing.push('Upload photo proof');
  return missing;
}

type Person = Pick<Stakeholder, 'id' | 'name' | 'role'> & { brandIds: readonly string[] };

export type ChecklistOutcome =
  | { ok: false; error: string }
  | { ok: true; patch: Partial<StoreChecklist>; notices: Notification[] };

function notice(id: string, recipientId: string, c: Pick<StoreChecklist, 'id'>, message: string, at: string, kind: Notification['notifKind']): Notification {
  return {
    id, recipientStakeholderId: recipientId, notifKind: kind, subjectEntity: 'CampaignActivity', subjectId: c.id,
    message, read: false, at, createdAt: at, updatedAt: at,
  };
}

/**
 * Submit: every step ticked and a photo named. It waits on the Store Marketing Manager of
 * the same store, who is told: "Silk Hair sampling days Nov 14-15 checklist from Store
 * Manager, <store> account is waiting on your review."
 */
export function submitChecklist(c: StoreChecklist, actor: Person, people: readonly Person[], at: string): ChecklistOutcome {
  const blocked = checklistEditBlock(c, actor.id);
  if (blocked) return { ok: false, error: blocked };
  const missing = checklistMissing(c);
  if (missing.length > 0) return { ok: false, error: `Finish before submitting: ${missing.join(', ')}.` };
  const sameStore = people.filter((p) => p.role === STORE_CHECKLIST_REVIEWER_ROLE && p.id !== actor.id && storeOfPerson(p) === c.store);
  const review = sameStore[0]
    ? { submittedBy: actor.id, submittedAt: at, leadRole: sameStore[0].role, leadStakeholderId: sameStore[0].id, state: 'Waiting' as const }
    : leadReviewFor(actor, c.brandId, people, at);
  if (!review) return { ok: false, error: `No ${STORE_CHECKLIST_REVIEWER_ROLE} holds this store.` };
  return {
    ok: true,
    patch: { status: 'Submitted', leadReview: review },
    notices: [notice(`${CHECKLIST_ASK_PREFIX}${c.id}-${review.leadStakeholderId}`, review.leadStakeholderId, c,
      `${checklistTitle(c)} checklist from ${actor.name} is waiting on your review.`, at, 'approval-due')],
  };
}

/** The Store Marketing Manager's decision; a send-back needs a reason and reopens the checklist. */
export function decideChecklist(
  c: StoreChecklist,
  decision: 'Approved' | 'Changes requested',
  actor: Pick<Stakeholder, 'id' | 'name' | 'role'>,
  note: string,
  at: string,
): ChecklistOutcome {
  if (!c.leadReview) return { ok: false, error: 'This checklist has not been submitted.' };
  if (isOwnDecision(actor.id, c.ownerStakeholderId)) return { ok: false, error: OWN_DECISION_REFUSAL };
  const blocked = leadDecisionBlock(c.leadReview, actor.id);
  if (blocked) return { ok: false, error: blocked };
  if (decision === 'Changes requested' && !note.trim()) return { ok: false, error: 'Say what needs to change.' };
  const leadReview = decideLeadReview(c.leadReview, decision, actor.id, note, at);
  const by = titleOf(actor, actor.role);
  const message = decision === 'Approved'
    ? `Your ${checklistTitle(c)} checklist was approved by ${by}.`
    : `Your ${checklistTitle(c)} checklist needs changes from ${by}: ${note.trim()}`;
  return {
    ok: true,
    patch: { status: decision, leadReview },
    notices: [notice(`${CHECKLIST_TOLD_PREFIX}${c.id}-${c.ownerStakeholderId}`, c.ownerStakeholderId, c, message, at, 'assignment')],
  };
}
