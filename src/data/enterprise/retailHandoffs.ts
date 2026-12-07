/**
 * WF-007 steps 6 and 7: the retail hand-offs that reached nobody.
 *
 * - CONN-006. A promo code is issued only on a campaign in the issuer's market, and the
 *   campaign owner is told: "Promo code SPA-RET-001-3 issued for <campaign> by Distributor
 *   Account Lead."
 * - Retail media rows mapped by hand reach the campaign owner's totals, and the owner is told:
 *   "Row RTR-004 (Daily Fresh Grocers, Oct 12, 1,465 sales) mapped to <campaign> by Trade
 *   Marketing Specialist."
 * - CMRC-001. A role that cannot open Integrations tells the failed feed's owner instead:
 *   "Commerce orders feed failed (authentication expired on the storefront API); Field and
 *   Store Team is waiting on it." On recovery each role that asked is told "Storefront
 *   orders are syncing again."
 *
 * Pure: the pages write what these return.
 */

import type { Campaign, Notification, NotifKind, Stakeholder } from '@/data/types';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { fmtDate, fmtDateShort } from '@/lib/format';
import { titleOf } from './storePromotion';

export const CODE_NOTICE_PREFIX = 'NTF-COD-';
export const RETAIL_MAP_NOTICE_PREFIX = 'NTF-RMP-';
export const FEED_NOTICE_PREFIX = 'NTF-FED-';
/** CONN-008. A code paused or resumed: its owner and its campaign's owner hear of it. */
export const CODE_PAUSE_PREFIX = 'NTF-CPZ-';
const FEED_ASK = `${FEED_NOTICE_PREFIX}ASK-`;
const FEED_OK = `${FEED_NOTICE_PREFIX}OK-`;

/**
 * **Assumption** (CONN-006): a role named for one distributor works that distributor's
 * market, the person's home region, even when its seeded grant holds every region.
 */
export const MARKET_BOUND_ROLES: readonly string[] = ['Distributor Account Lead'];

type Person = Pick<Stakeholder, 'id' | 'name' | 'role'> & { regionId?: string };

function notice(id: string, recipientId: string, subjectEntity: Notification['subjectEntity'], subjectId: string, message: string, at: string, kind: NotifKind = 'assignment'): Notification {
  return { id, recipientStakeholderId: recipientId, notifKind: kind, subjectEntity, subjectId, message, read: false, at, createdAt: at, updatedAt: at };
}

/** The markets a person issues codes in: their held regions, or their home market for a market-bound role. Null is every market. */
export function codeMarketsOf(person: Person | undefined, heldRegionIds: readonly string[] | null): readonly string[] | null {
  if (heldRegionIds) return heldRegionIds;
  if (person && MARKET_BOUND_ROLES.includes(person.role) && person.regionId) return [person.regionId];
  return null;
}

/** CONN-006. The campaigns a code can be issued on: those running in the issuer's markets. */
export function codeCampaignsFor<C extends Pick<Campaign, 'regionIds'>>(campaigns: readonly C[], markets: readonly string[] | null): C[] {
  if (!markets) return [...campaigns];
  return campaigns.filter((c) => (c.regionIds ?? []).some((r) => markets.includes(r)));
}

/** CONN-006. The campaign owner hears of a code issued on their campaign by someone else. */
export function codeIssuedNotice(
  code: { id: string; kind: string; value: string },
  campaign: Pick<Campaign, 'id' | 'name' | 'ownerStakeholderId'> | undefined,
  issuer: Person | undefined,
  at: string,
): Notification | null {
  if (!campaign?.ownerStakeholderId || !issuer || campaign.ownerStakeholderId === issuer.id) return null;
  const what = code.kind === 'Promo code' ? `Promo code ${code.value}` : `Redirect link ${code.value}`;
  return notice(`${CODE_NOTICE_PREFIX}${code.id}-${campaign.ownerStakeholderId}`, campaign.ownerStakeholderId, 'Campaign', campaign.id,
    `${what} issued for ${campaign.name} by ${titleOf(issuer, issuer.role)}.`, at);
}

/** A retail row mapped by hand reaches the campaign owner's totals, and the owner is told. */
export function retailMappedNotice(
  row: { id: string; week: string; sales: number },
  retailer: string,
  campaign: Pick<Campaign, 'id' | 'name' | 'ownerStakeholderId'> | undefined,
  actor: Person | undefined,
  at: string,
): Notification | null {
  if (!campaign?.ownerStakeholderId || !actor || campaign.ownerStakeholderId === actor.id) return null;
  const sales = row.sales.toLocaleString(DEFAULT_LOCALE);
  return notice(`${RETAIL_MAP_NOTICE_PREFIX}${row.id}-${campaign.ownerStakeholderId}`, campaign.ownerStakeholderId, 'Campaign', campaign.id,
    `Row ${row.id} (${retailer}, ${fmtDateShort(row.week)}, ${sales} sales) mapped to ${campaign.name} by ${titleOf(actor, actor.role)}.`, at);
}

interface FeedConnector {
  id: string;
  name: string;
  source: string;
  ownerStakeholderId: string;
  lastError?: string;
  status: string;
}

/** "authentication expired on the storefront API", from "Authentication expired on the storefront API." */
const lowerReason = (error: string | undefined): string => {
  const text = (error ?? 'no reason recorded').trim().replace(/\.$/, '');
  return text.charAt(0).toLowerCase() + text.slice(1);
};

/** CMRC-001. Why "Notify connector owner" is refused, or null. */
export function feedNotifyBlock(connector: FeedConnector, raiserId: string): string | null {
  if (connector.status === 'Healthy') return 'This feed is syncing, so there is nothing to report.';
  if (!connector.ownerStakeholderId) return 'This feed has no owner yet. Ask a Platform Admin to assign one.';
  return connector.ownerStakeholderId === raiserId ? 'You own this feed.' : null;
}

/** CMRC-001. The owner hears that the feed failed and who is waiting on it. */
export function feedOwnerNotice(connector: FeedConnector, raiser: Person, existing: readonly { id: string }[], at: string): Notification {
  const base = `${FEED_ASK}${connector.id}-${raiser.id}`;
  const taken = new Set(existing.map((n) => n.id));
  let id = base;
  for (let n = 2; taken.has(id); n += 1) id = `${base}.${n}`;
  return notice(id, connector.ownerStakeholderId, 'Stakeholder', connector.id,
    `${connector.name} feed failed (${lowerReason(connector.lastError)}); ${titleOf(raiser, raiser.role)} is waiting on it.`, at, 'sla-breach');
}

/** Whether this person has told the owner about this feed since it last recovered. */
export function hasAskedOwner(connectorId: string, raiserId: string, notices: readonly { id: string }[]): boolean {
  const count = (prefix: string) => notices.filter((n) => n.id === `${prefix}${connectorId}-${raiserId}` || n.id.startsWith(`${prefix}${connectorId}-${raiserId}.`)).length;
  return count(FEED_ASK) > count(FEED_OK);
}

/**
 * On recovery, everyone who asked since the last recovery hears "Storefront orders are
 * syncing again." Each ask is answered once.
 */
export function feedRecoveredNotices(connector: FeedConnector, notices: readonly { id: string }[], at: string): Notification[] {
  const raisers = new Set(
    notices.filter((n) => n.id.startsWith(`${FEED_ASK}${connector.id}-`))
      .map((n) => n.id.slice(`${FEED_ASK}${connector.id}-`.length).replace(/\.\d+$/, '')),
  );
  const out: Notification[] = [];
  const taken = new Set(notices.map((n) => n.id));
  for (const raiserId of raisers) {
    if (!hasAskedOwner(connector.id, raiserId, notices)) continue;
    const base = `${FEED_OK}${connector.id}-${raiserId}`;
    let id = base;
    for (let n = 2; taken.has(id); n += 1) id = `${base}.${n}`;
    taken.add(id);
    out.push(notice(id, raiserId, 'Stakeholder', connector.id, `${connector.source} orders are syncing again.`, at));
  }
  return out;
}

/**
 * CONN-008. Who sees Pause and Resume on a code: the code's owner (its channel's owner, or an
 * editor of that channel, which carries the CMO's emergency stop) and the campaign's owner.
 */
export function canPauseCode(actorId: string, campaign: Pick<Campaign, 'ownerStakeholderId'> | undefined, canEdit: boolean): boolean {
  return canEdit || (actorId !== '' && campaign?.ownerStakeholderId === actorId);
}

/**
 * CONN-008. "SPA-EVE-001-1 was paused by <name> on Oct 31, 2026: <reason>." to the code's
 * owner and the campaign owner, never to the person who paused it.
 */
export function codePausedNotices(
  code: { id: string; value: string },
  paused: boolean,
  recipients: { codeOwnerId?: string; campaign?: Pick<Campaign, 'id' | 'ownerStakeholderId'> },
  actor: Person | undefined,
  reason: string,
  at: string,
): Notification[] {
  if (!actor) return [];
  const ids = [recipients.codeOwnerId, recipients.campaign?.ownerStakeholderId]
    .filter((id): id is string => typeof id === 'string' && id !== '' && id !== actor.id);
  const verb = paused ? 'paused' : 'resumed';
  const note = reason.trim().replace(/[.\s]+$/, '');
  return [...new Set(ids)].map((id) =>
    notice(`${CODE_PAUSE_PREFIX}${code.id}-${verb}-${id}`, id, 'Campaign', recipients.campaign?.id ?? code.id,
      `${code.value} was ${verb} by ${titleOf(actor, actor.role)} on ${fmtDate(at)}${note ? `: ${note}.` : '.'}`, at));
}

/**
 * CONN-005. One line per code used outside its campaign window, naming the code, its last
 * such use, the window and who checks it: "SPA-EVE-001-1: used Nov 2 after the window
 * ended Oct 31. Campaign Manager, Meridian Marketing to check."
 */
export function outsideWindowLine(
  code: { value: string },
  outside: readonly { on: string }[],
  campaign: Pick<Campaign, 'startDate' | 'endDate'> | undefined,
  ownerName: string,
): string {
  if (!campaign || outside.length === 0) return '';
  const last = [...outside].sort((a, b) => a.on.localeCompare(b.on, DEFAULT_LOCALE))[outside.length - 1];
  const when = last.on > campaign.endDate
    ? `after the window ended ${fmtDateShort(campaign.endDate)}`
    : `before the window opened ${fmtDateShort(campaign.startDate)}`;
  const who = ownerName ? `${ownerName} to check.` : 'The campaign has no owner named to check it.';
  return `${code.value}: used ${fmtDateShort(last.on)} ${when}. ${who}`;
}
