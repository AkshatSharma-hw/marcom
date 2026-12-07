/**
 * JRN-001 · Who may push a draft to a channel, and recall it.
 *
 * A role pushes only to the channels it owns. Ownership is read two ways:
 *   - the channel's owner of record in the registry (`ownerStakeholderId`), so
 *     the Internal Communications Manager owns the Employee intranet;
 *   - the channel kinds a role runs on the page, so the PR Manager works the
 *     press desk (Press relations) and the Campaign Manager, who orchestrates
 *     consumer delivery, runs every channel.
 *
 * The Platform Admin configures the platform and reads everything else
 * (XC-020), so it never pushes or recalls, even on a channel it owns.
 *
 * Push and recall share this one rule: whoever may not create the draft may
 * not take it back either.
 */

import type { AppRole, Channel, ChannelKind, SeedDB } from '@/data/types';

/** The roles that ever run a push or a recall on Journeys & channels. */
export const CHANNEL_PUSH_ROLES: readonly AppRole[] = [
  'Campaign Manager',
  'Internal Comms Manager',
  'PR Manager',
];

/** Channel kinds each role runs, beyond the channels it owns in the registry. */
const KINDS_BY_ROLE: Partial<Record<AppRole, 'all' | readonly ChannelKind[]>> = {
  'Campaign Manager': 'all',
  'Internal Comms Manager': ['intranet'],
  'PR Manager': ['press'],
};

/** True when the role owns the channel: by kind, or as the owner of record. */
function ownsChannel(db: Pick<SeedDB, 'stakeholders'>, role: AppRole, channel: Channel): boolean {
  const kinds = KINDS_BY_ROLE[role];
  if (kinds === 'all') return true;
  if (kinds?.includes(channel.channelKind)) return true;
  const owner = db.stakeholders.find((s) => s.id === channel.ownerStakeholderId);
  return owner?.role === role;
}

/**
 * Why this role may not push to or recall from this channel, or `null` when it may.
 * The page shows the buttons only when this is `null`, and the push and recall
 * handlers refuse with this text when it is not.
 */
export function channelPushRefusal(
  db: Pick<SeedDB, 'stakeholders'>,
  role: AppRole,
  channel: Channel,
): string | null {
  if (!CHANNEL_PUSH_ROLES.includes(role)) {
    return `The ${role} reads journeys and channels only; drafts are pushed by the channel's owner.`;
  }
  if (!ownsChannel(db, role, channel)) {
    const owner = db.stakeholders.find((s) => s.id === channel.ownerStakeholderId);
    return `${channel.name} is owned by ${owner?.name ?? "its channel owner"}; the ${role} pushes only to the channels it owns.`;
  }
  return null;
}

/** True when the role may push a draft to the channel, or recall one from it. */
export const canPushToChannel = (
  db: Pick<SeedDB, 'stakeholders'>,
  role: AppRole,
  channel: Channel,
): boolean => channelPushRefusal(db, role, channel) === null;
