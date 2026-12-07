/**
 * CONT-004: the agency hands assigned work back.
 *
 * An Agency User on a draft (or a reworked item) assigned to its agency submits it for
 * review: the item moves to In Review, and the content owner and the campaign owner are
 * told "Saltmarsh Creative submitted V1.1 of 'Glow Pure serum launch email' for review".
 * Every version the agency adds also reaches the campaign owner, not only the owner.
 */
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { AppRole, Content, Notification } from '@/data/types';
import { fmtDate } from '@/lib/format';
import { notify } from '@/lib/notify';

export const AGENCY_ROLE: AppRole = 'Agency User';
/** Statuses an agency hands back from. */
const SUBMITTABLE: readonly Content['status'][] = ['Draft', 'Rework'];

export const AGENCY_SUBMIT_PREFIX = 'NTF-agency-submit-';

/** Whether the Submit for review button shows, and why it is disabled when it is. */
export function agencySubmitState(
  role: AppRole,
  content: Pick<Content, 'status'>,
  agencyAssigned: boolean,
): { show: boolean; block: string | null } {
  if (role !== AGENCY_ROLE || !agencyAssigned) return { show: false, block: null };
  if (!SUBMITTABLE.includes(content.status)) {
    return { show: true, block: `${content.status} items are not handed back. Only a draft or an item in rework is submitted.` };
  }
  return { show: true, block: null };
}

/** The people told: the content owner and the campaign owner, never the submitter, once each. */
function recipients(ownerId: string | undefined, campaignOwnerId: string | undefined, actorId: string): string[] {
  return [...new Set([ownerId, campaignOwnerId].filter((id): id is string => Boolean(id) && id !== actorId))];
}

export function agencySubmittedNotices(input: {
  content: Pick<Content, 'id' | 'title' | 'ownerStakeholderId'>;
  versionNumber: string;
  agencyName: string;
  actorId: string;
  campaignOwnerId?: string;
  at?: string;
}): Notification[] {
  const { content, versionNumber, agencyName, actorId, campaignOwnerId, at = DEMO_NOW_ISO } = input;
  return recipients(content.ownerStakeholderId, campaignOwnerId, actorId).map((to) => notify({
    id: `${AGENCY_SUBMIT_PREFIX}${content.id}-${versionNumber}-${to}`,
    to,
    subjectEntity: 'Content',
    subjectId: content.id,
    message: `${agencyName} submitted ${versionNumber} of '${content.title}' for review`,
    at,
  }));
}

/** CONT-004: an agency version also reaches the campaign owner (the owner hears it through CONT-002). */
export function agencyVersionCampaignNotice(input: {
  content: Pick<Content, 'id' | 'title' | 'ownerStakeholderId'>;
  versionNumber: string;
  actor: { id: string; name: string };
  campaignOwnerId?: string;
  at?: string;
}): Notification | null {
  const { content, versionNumber, actor, campaignOwnerId, at = DEMO_NOW_ISO } = input;
  if (!campaignOwnerId || campaignOwnerId === actor.id || campaignOwnerId === content.ownerStakeholderId) return null;
  return notify({
    id: `NTF-version-added-${content.id}-${versionNumber}-${campaignOwnerId}`,
    to: campaignOwnerId,
    subjectEntity: 'Content',
    subjectId: content.id,
    message: `${actor.name} added ${versionNumber} to ${content.title} on ${fmtDate(at)}`,
    at,
  });
}
