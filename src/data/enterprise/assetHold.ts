/**
 * ASSET-009. Legal hold on an asset.
 *
 * An asset tied to a crisis incident or a legal matter is evidence as well as live
 * material, so nobody archives, expires or retires it until the Claims Counsel (the
 * Legal/Compliance Reviewer) lifts the hold. The link lives on the incident
 * (`heldAssetIds`, with the matters it names in `legalMatterIds`), and a lift is kept
 * on the same record (`releasedHolds`), so every page reads one fact.
 *
 * While it is held, a shared asset stops being shared: only the people who hold its
 * brand, and the incident's war room, see it (XC-SCOPE).
 *
 * Types only are imported, so the scope rule (accessView.ts) may read this at load.
 */

import type { AppRole, CrisisIncident, Notification } from '@/data/types';

type HoldIncident = Pick<CrisisIncident, 'id' | 'heldAssetIds' | 'legalMatterIds' | 'releasedHolds' | 'warRoomStakeholderIds'>;

export interface LegalHold {
  assetId: string;
  incidentIds: string[];
  matterIds: string[];
  /** "On legal hold (CRI-002, LT-2026-006)" */
  label: string;
}

const released = (incident: HoldIncident, assetId: string): boolean =>
  (incident.releasedHolds ?? []).some((r) => r.assetId === assetId);

/** The incidents still holding this asset. */
export const holdingIncidents = <T extends HoldIncident>(assetId: string, incidents: readonly T[]): T[] =>
  incidents.filter((i) => (i.heldAssetIds ?? []).includes(assetId) && !released(i, assetId));

export const holdLabel = (refs: readonly string[]): string => `On legal hold (${refs.join(', ')})`;

/** The hold on an asset, or null when nothing holds it. */
export function legalHoldOf(assetId: string, incidents: readonly HoldIncident[]): LegalHold | null {
  const holding = holdingIncidents(assetId, incidents);
  if (holding.length === 0) return null;
  const incidentIds = holding.map((i) => i.id);
  const matterIds = [...new Set(holding.flatMap((i) => i.legalMatterIds ?? []))];
  return { assetId, incidentIds, matterIds, label: holdLabel([...incidentIds, ...matterIds]) };
}

/** Every asset on hold now. */
export const heldAssetIdsOf = (incidents: readonly HoldIncident[]): Set<string> =>
  new Set(incidents.flatMap((i) => (i.heldAssetIds ?? []).filter((id) => !released(i, id))));

/**
 * SC-04 with ASSET-009. A shared asset is open to every brand, unless it is on hold:
 * then only the incident's war room reads it beside the people who hold its brand.
 */
export function sharedAcrossBrands(
  asset: { id: string; shared?: boolean },
  incidents: readonly HoldIncident[],
  viewerId?: string,
): boolean {
  if (!asset.shared) return false;
  const holding = holdingIncidents(asset.id, incidents);
  return holding.length === 0 || (Boolean(viewerId) && holding.some((i) => i.warRoomStakeholderIds.includes(viewerId as string)));
}

/* ------------------------------------------------------------------ */
/* Lifting the hold                                                    */
/* ------------------------------------------------------------------ */

/** The Claims Counsel lifts a hold. */
export const HOLD_RELEASE_ROLE: AppRole = 'Legal/Compliance Reviewer';

export const HOLD_RELEASE_REFUSAL = 'Only the Claims Counsel can lift a legal hold.';

export function holdReleaseBlock(hold: LegalHold | null, actor: { role: AppRole }): string | null {
  if (!hold) return 'This asset is not on legal hold.';
  return actor.role === HOLD_RELEASE_ROLE ? null : HOLD_RELEASE_REFUSAL;
}

export type HoldReleaseOutcome =
  | { ok: true; patches: { incidentId: string; releasedHolds: NonNullable<CrisisIncident['releasedHolds']> }[] }
  | { ok: false; error: string };

/** Lifts every hold on the asset, with the reason kept on each incident. */
export function releaseHold(
  assetId: string,
  incidents: readonly HoldIncident[],
  actor: { id: string; role: AppRole },
  reason: string,
  at: string,
): HoldReleaseOutcome {
  const hold = legalHoldOf(assetId, incidents);
  const blocked = holdReleaseBlock(hold, actor);
  if (blocked) return { ok: false, error: blocked };
  if (!reason.trim()) return { ok: false, error: 'Say why the hold is lifted.' };
  return {
    ok: true,
    patches: holdingIncidents(assetId, incidents).map((i) => ({
      incidentId: i.id,
      releasedHolds: [...(i.releasedHolds ?? []), { assetId, releasedByStakeholderId: actor.id, at, reason: reason.trim() }],
    })),
  };
}

/** XC-NOTIF. The war room and the brand's owners hear that the hold was lifted. */
export function holdReleaseNotices(input: {
  hold: LegalHold;
  filename: string;
  incidents: readonly HoldIncident[];
  brandOwnerIds: readonly string[];
  reason: string;
  at: string;
}): Notification[] {
  const { hold, filename, incidents, brandOwnerIds, reason, at } = input;
  const recipients = [
    ...new Set([
      ...incidents.filter((i) => hold.incidentIds.includes(i.id)).flatMap((i) => i.warRoomStakeholderIds),
      ...brandOwnerIds,
    ]),
  ];
  const refs = [...hold.incidentIds, ...hold.matterIds].join(', ');
  return recipients.map((recipientStakeholderId) => ({
    id: `NTF-HOLD-${hold.assetId}-${recipientStakeholderId}-${at}`,
    recipientStakeholderId,
    notifKind: 'crisis',
    subjectEntity: 'Asset',
    subjectId: hold.assetId,
    message: `Legal hold lifted on ${filename} (${refs}): ${reason.trim()}`,
    read: false,
    at,
    createdAt: at,
    updatedAt: at,
  }));
}
