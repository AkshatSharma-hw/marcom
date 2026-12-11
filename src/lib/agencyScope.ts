/**
 * Agency scoping for the Agency User persona.
 *
 * An Agency User must only see the slice of the org assigned to their agency,
 * derived through CampaignActivity.agencyId lineage:
 *
 *   Stakeholder.agencyId (explicit join, email-domain fallback) → Agency
 *     → CampaignActivity.agencyId → Campaign
 *     → Content (campaignId) → ContentVersion.assetIds → Asset
 *
 * Blueprint: agency users are hard-scoped to assigned Campaign/Brief/Asset
 * records — no Audience, Budget, KPI, Policy, or crisis visibility. List pages
 * apply `agencyScopeForRole` before their existing brand/BU/region filters;
 * route-level gating is handled separately by <RequireRole>.
 *
 * FR-X5.04: of those assets, an agency sees only the approved ones. Asset lineage
 * alone let intake and expired assets through, so `assetIds` also has to pass
 * `pickableAssets`, the rule a channel picker uses.
 */

import {
  getChannelCreativeSeed,
  pickableAssets,
  type ManagedAsset,
} from "@/data/enterprise/channelCreative";
import { getPackDB, loadedPackIds } from "@/data/seed";
import { TODAY } from "@/data/selectors/campaignSelectors";
import { agencyAccessEnded, type AgencyAccessRecord } from "@/lib/agencyAccess";
import type { AppRole, Asset, AssetStatus, SeedDB, Stakeholder } from "@/data/types";
import { activeDemoPackId, type DemoPackId } from "@/lib/demoPack";

export interface AgencyScope {
  /** The resolved agency id, or null when no agency could be matched. */
  agencyId: string | null;
  /** Display name of the resolved agency (for scoping captions). */
  agencyName: string | null;
  campaignIds: Set<string>;
  /** Activities the agency itself executes (activity.agencyId match). */
  activityIds: Set<string>;
  contentIds: Set<string>;
  assetIds: Set<string>;
  /**
   * Report R18. Set when the agency's access has ended (Inactive, no contract, past its
   * exit date): every set above is then empty, and the shell shows why.
   */
  endedReason?: string;
}

/** Whether a role's data visibility is limited to its own agency's work. */
export function isAgencyRestricted(role: AppRole): boolean {
  return role === "Agency User";
}

/** Lowercased alphanumeric form used to match agency names to email domains. */
function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Resolve the stakeholder's agency. The explicit `Stakeholder.agencyId` join
 * (seeded on agency personas) wins; otherwise fall back to matching the email
 * domain against seeded agency names (lena.kovacs@brightnorth.agency →
 * "Bright North Creative").
 */
function resolveAgencyId(db: SeedDB, stakeholder: Stakeholder): string | null {
  if (
    stakeholder.agencyId &&
    db.agencies.some((agency) => agency.id === stakeholder.agencyId)
  ) {
    return stakeholder.agencyId;
  }
  const domain = stakeholder.email.split("@")[1];
  if (!domain) return null;
  // "brightnorth.agency" → "brightnorth" (drop TLD segments)
  const domainSlug = slug(domain.split(".")[0]);
  if (!domainSlug) return null;
  const match = db.agencies.find((agency) => {
    const nameSlug = slug(agency.name);
    return nameSlug.includes(domainSlug) || domainSlug.includes(nameSlug);
  });
  return match?.id ?? null;
}

/**
 * The pack a db belongs to. `useLiveDB` rebuilds the object but leaves agencies on
 * the frozen seed, so the array itself identifies the pack. Only loaded packs are
 * asked (ENG-002: a page load fetches one pack; tests load them all).
 */
function packOf(db: Pick<SeedDB, "agencies">): DemoPackId {
  return loadedPackIds().find((pack) => getPackDB(pack).agencies === db.agencies) ?? activeDemoPackId();
}

const seededManagedAssets = (db: Pick<SeedDB, "agencies">): readonly ManagedAsset[] =>
  getChannelCreativeSeed(packOf(db)).assets;

/** The live record has the last word: DAM can clear an asset the library has since pulled. */
const APPROVED_ASSET_STATUSES: readonly AssetStatus[] = ["Approved", "In Use"];

/** FR-X5.04. The assets an agency may be shown, whatever else links them to its work. */
export function approvedAssetIds(
  assets: readonly Pick<Asset, "id" | "status">[],
  managed: readonly ManagedAsset[],
): Set<string> {
  const pickable = new Set(pickableAssets(managed).map((asset) => asset.id));
  return new Set(
    assets
      .filter((asset) => pickable.has(asset.id) && APPROVED_ASSET_STATUSES.includes(asset.status))
      .map((asset) => asset.id),
  );
}

/**
 * Report R18. The agency's live roster record, which `useLiveDB` carries as
 * `liveAgencyRecords`. Without it (a seed read) the roster's seeded state applies.
 */
function liveAgencyRecordOf(db: SeedDB, agencyId: string): AgencyAccessRecord | undefined {
  const live = (db as SeedDB & { liveAgencyRecords?: readonly AgencyAccessRecord[] }).liveAgencyRecords;
  return live?.find((r) => r.id === agencyId);
}

function emptyScope(): AgencyScope {
  return {
    agencyId: null,
    agencyName: null,
    campaignIds: new Set<string>(),
    activityIds: new Set<string>(),
    contentIds: new Set<string>(),
    assetIds: new Set<string>(),
  };
}

/**
 * Compute the ids an Agency User is allowed to see.
 *
 * - campaignIds: campaigns with at least one activity assigned to the agency
 * - activityIds: the agency's own activities
 * - contentIds: contents attached to those campaigns
 * - assetIds: approved assets embedded in versions of those contents
 *
 * Returns empty sets when the stakeholder cannot be matched to an agency
 * (fail closed: an unmatched agency user sees nothing, not everything).
 *
 * `managed` is the DAM register. Pass the live `dam.assets` records where a page
 * has them; without them the seeded register applies.
 */
export function scopeForAgencyUser(
  db: SeedDB,
  stakeholder: Stakeholder,
  managed: readonly ManagedAsset[] = seededManagedAssets(db),
): AgencyScope {
  const agencyId = resolveAgencyId(db, stakeholder);
  const scope = emptyScope();
  if (!agencyId) return scope;

  scope.agencyId = agencyId;
  scope.agencyName = db.agencies.find((a) => a.id === agencyId)?.name ?? null;

  /* Report R18: access follows the agency's contract and status on the live roster. An
     ended agency sees nothing, on every page that reads this scope. */
  const ended = agencyAccessEnded(liveAgencyRecordOf(db, agencyId), TODAY);
  if (ended) return { ...scope, endedReason: ended };

  for (const activity of db.campaignActivities) {
    if (activity.agencyId === agencyId) {
      scope.activityIds.add(activity.id);
      scope.campaignIds.add(activity.campaignId);
    }
  }

  for (const content of db.contents) {
    if (content.campaignId && scope.campaignIds.has(content.campaignId)) {
      scope.contentIds.add(content.id);
    }
  }

  const approved = approvedAssetIds(db.assets, managed);
  for (const version of db.contentVersions) {
    if (!scope.contentIds.has(version.contentId)) continue;
    for (const id of version.assetIds ?? []) {
      if (approved.has(id)) scope.assetIds.add(id);
    }
  }

  return scope;
}

/** A runtime upload names the agency that made it. Seeded assets never carry this. */
export type AgencyUploadedAsset = Pick<Asset, "id"> & { uploadedByAgencyId?: string };

/**
 * FR-X5.04. Whether an agency may see an asset: one on its assigned work that is
 * approved, or one it uploaded itself. Another agency's upload, or anyone else's, is out.
 */
export function agencyMaySeeAsset(asset: AgencyUploadedAsset, scope: AgencyScope): boolean {
  /* Report R18: an ended agency keeps nothing, not even its own uploads. */
  if (scope.endedReason) return false;
  if (scope.assetIds.has(asset.id)) return true;
  return scope.agencyId !== null && asset.uploadedByAgencyId === scope.agencyId;
}

/**
 * Convenience for pages: the agency scope for the signed-in role, or null when
 * the role is not agency-restricted (callers then skip agency filtering).
 * Fails closed when no seeded stakeholder holds the role.
 */
export function agencyScopeForRole(
  db: SeedDB,
  role: AppRole,
  managed?: readonly ManagedAsset[],
): AgencyScope | null {
  if (!isAgencyRestricted(role)) return null;
  const stakeholder = db.stakeholders.find((s) => s.role === role);
  if (!stakeholder) return emptyScope();
  /* `useLiveDB` carries the live DAM records, so a retirement made only in DAM reaches
     every page that reads the scope, not just the ones that pass them in. */
  const live = (db as SeedDB & { liveManagedAssets?: readonly ManagedAsset[] }).liveManagedAssets;
  return scopeForAgencyUser(db, stakeholder, managed ?? live);
}
