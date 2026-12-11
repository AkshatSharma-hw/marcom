/**
 * WF-004, XC-NOTIF. The hand-offs of the asset lifecycle, as bell items, in the chain
 * table's words:
 *
 *   - submit, and each signature that leaves the asset waiting on someone else: the
 *     person it now waits on ("… is waiting on your approval, due Nov 2.")
 *   - the release or the request for changes: the uploader and the brand's owner
 *   - a placement ("Mark in use"): the brand's Brand Manager
 *   - rights that run out within the warning window: the uploader, the brand's owner
 *     and the owners of the live campaigns that use the asset
 *
 * Retirement notices stay in dam.ts (`retirementNotices`), beside the retirement rule.
 * Ids are stable for one event, so a second write of the same event is a no-op.
 */

import type { Notification, NotifKind } from '@/data/types';
import { fmtDate, fmtDateShort } from '@/lib/format';
import { notify } from '@/lib/notifyItem';

/** Ids: request, decision, placement and rights expiry. NotificationPopover routes on them. */
export const ASSET_REQUEST_PREFIX = 'NTF-ASTREQ-';
export const ASSET_DECISION_PREFIX = 'NTF-ASTDEC-';
export const ASSET_IN_USE_PREFIX = 'NTF-ASTUSE-';
export const ASSET_RIGHTS_PREFIX = 'NTF-ASTRX-';

/** Rights that end within this many days are warned about. */
export const RIGHTS_WARNING_DAYS = 60;

/* XC-001: every asset bell item is built by the shared builder. */
const bell = (
  id: string,
  recipientStakeholderId: string,
  notifKind: NotifKind,
  assetId: string,
  message: string,
  at: string,
): Notification => notify({ id, to: recipientStakeholderId, kind: notifKind, subjectEntity: 'Asset', subjectId: assetId, message, at });

const sentence = (text: string): string => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);

/** Everyone once, never the person who acted, never an empty id. */
const recipients = (ids: readonly (string | undefined)[], actorId: string): string[] =>
  [...new Set(ids.filter((id): id is string => Boolean(id) && id !== actorId))];

/**
 * Step 2. "store-endcap-diwali-display.png (Brightwash) from Visual Merchandiser, India is
 * waiting on your approval, due Nov 2."
 */
export function approvalRequestNotice(input: {
  reviewId: string;
  assetId: string;
  filename: string;
  brandName: string;
  submitterName: string;
  recipientId: string;
  dueAt: string;
  at: string;
  /**
   * WF-002 step 8, on an asset carrying a claim. 'full review': the first signer hears
   * "g4-silk-one-wash-key-visual.jpg (AST-021) was submitted for full review by Graphic
   * Designer, Enterprise Marketing, due Nov 2."; 'signed': the next one hears "AST-021 signed
   * by Creative Lead, Enterprise Marketing; waiting on your decision."
   */
  claimStep?: { kind: 'full review' } | { kind: 'signed'; signerName: string };
}): Notification {
  const { reviewId, assetId, filename, brandName, submitterName, recipientId, dueAt, at, claimStep } = input;
  const message =
    claimStep?.kind === 'signed'
      ? `${assetId} signed by ${claimStep.signerName}; waiting on your decision.`
      : claimStep?.kind === 'full review'
        ? `${filename} (${assetId}) was submitted for full review by ${submitterName}, due ${fmtDateShort(dueAt)}.`
        : `${filename} (${brandName}) from ${submitterName} is waiting on your approval, due ${fmtDateShort(dueAt)}.`;
  return bell(`${ASSET_REQUEST_PREFIX}${reviewId}-${recipientId}`, recipientId, 'approval-due', assetId, message, at);
}

/**
 * Step 3. "AST-021 approved by VP of Brand, Meridian." or "AST-021 needs changes from
 * Creative Lead, Enterprise Marketing: Logo clear space is too tight; widen it." To the
 * uploader and the brand's owner, never to the person who decided.
 */
export function reviewDecisionNotices(input: {
  reviewId: string;
  assetId: string;
  decision: 'Approved' | 'Sent back';
  deciderId: string;
  deciderName: string;
  note: string;
  uploaderIds: readonly (string | undefined)[];
  brandOwnerId?: string;
  at: string;
}): Notification[] {
  const { reviewId, assetId, decision, deciderId, deciderName, note, uploaderIds, brandOwnerId, at } = input;
  const message =
    decision === 'Approved'
      ? `${assetId} approved by ${deciderName}.`
      : `${assetId} needs changes from ${deciderName}: ${sentence(note)}`;
  const kind = decision === 'Approved' ? 'approved' : 'changes';
  return recipients([...uploaderIds, brandOwnerId], deciderId).map((id) =>
    bell(`${ASSET_DECISION_PREFIX}${reviewId}-${kind}-${id}`, id, 'assignment', assetId, message, at),
  );
}

/**
 * Step 4. "silk-hair-salon-routine.mp4 was marked in use on Silk Hair Repair Ritual — India
 * by Content Lead, Enterprise Marketing." The library's placement records no campaign, so
 * the campaigns named are the live ones already using the asset; with none, none is named.
 */
export function inUseNotice(input: {
  assetId: string;
  filename: string;
  liveCampaignNames: readonly string[];
  actorId: string;
  actorName: string;
  brandOwnerId?: string;
  at: string;
  /** XC-004. The note from the confirm, quoted when there is one. */
  note?: string;
}): Notification | null {
  const { assetId, filename, liveCampaignNames, actorId, actorName, brandOwnerId, at } = input;
  const note = input.note?.trim() ?? '';
  const [to] = recipients([brandOwnerId], actorId);
  if (!to) return null;
  const where = liveCampaignNames.length > 0 ? ` on ${liveCampaignNames.join(', ')}` : '';
  return bell(
    `${ASSET_IN_USE_PREFIX}${assetId}-${to}-${at}`,
    to,
    'assignment',
    assetId,
    `${filename} was marked in use${where} by ${actorName}.${note ? ` Note: ${note}` : ''}`,
    at,
  );
}

export interface RightsExpiryInput {
  assetId: string;
  /** ISO date the rights end. Empty: no date, no warning. */
  expiryDate: string;
  /** A retired asset is out of every channel already. */
  retired: boolean;
  uploaderId?: string;
  brandOwnerId?: string;
  liveCampaignOwnerIds: readonly string[];
  liveCampaignCount: number;
}

/** Whether these rights end inside the warning window, today included, and have not ended yet. */
export function rightsExpiringSoon(expiryDate: string, today: string, days: number = RIGHTS_WARNING_DAYS): boolean {
  if (!expiryDate || expiryDate < today) return false;
  return Date.parse(expiryDate) - Date.parse(today) <= days * 86_400_000;
}

/**
 * Step 5. "AST-010 rights expire Dec 15, 2026; used on 2 live items." Raised by the system
 * once per asset and expiry date for each person, and not for someone already told about
 * this asset's expiry (`alreadyTold`).
 */
export function rightsExpiryNotices(
  assets: readonly RightsExpiryInput[],
  today: string,
  at: string,
  alreadyTold: (assetId: string, recipientId: string) => boolean = () => false,
): Notification[] {
  return assets.flatMap((a) => {
    if (a.retired || !rightsExpiringSoon(a.expiryDate, today)) return [];
    const n = a.liveCampaignCount;
    const use = n === 0 ? 'no live item uses it' : `used on ${n} live item${n === 1 ? '' : 's'}`;
    const message = `${a.assetId} rights expire ${fmtDate(a.expiryDate)}; ${use}.`;
    /* XC-001: stamped when the asset entered the warning window (the event), never later than now. */
    const entered = new Date(Date.parse(a.expiryDate) - RIGHTS_WARNING_DAYS * 86_400_000).toISOString().replace('.000Z', 'Z');
    const when = entered < at ? entered : at;
    return recipients([a.uploaderId, a.brandOwnerId, ...a.liveCampaignOwnerIds], '')
      .filter((id) => !alreadyTold(a.assetId, id))
      .map((id) => bell(`${ASSET_RIGHTS_PREFIX}${a.assetId}-${a.expiryDate}-${id}`, id, 'asset-expiry', a.assetId, message, when));
  });
}

/** DAM-007. An uploader's request that the DAM manager retire an asset. */
export const ASSET_RETIRE_ASK_PREFIX = 'NTF-ASTRET-';

/**
 * DAM-007. "Graphic Designer, Enterprise Marketing asks you to retire AST-009
 * hearth-tea-zero-sugar-label-closeup.jpg. Reason: …" One request per asset and person:
 * asking again is the same item.
 */
export function retirementRequestNotice(input: {
  assetId: string;
  filename: string;
  actorId: string;
  actorName: string;
  damManagerId?: string;
  reason: string;
  at: string;
}): Notification | null {
  const [to] = recipients([input.damManagerId], input.actorId);
  if (!to) return null;
  return bell(
    `${ASSET_RETIRE_ASK_PREFIX}${input.assetId}-${input.actorId}`,
    to,
    'assignment',
    input.assetId,
    `${input.actorName} asks you to retire ${input.assetId} ${input.filename}. Reason: ${sentence(input.reason)}`,
    input.at,
  );
}
