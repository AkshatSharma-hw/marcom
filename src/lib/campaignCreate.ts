/**
 * CAMP-009. Who may bring a campaign into existence, and who is told when one appears.
 *
 * Changing an existing campaign is decided per campaign in src/lib/campaignChange.ts
 * (CAMP-010); campaigns no longer follow the execution module for create or edit,
 * and task-level edits stay execution rights. A new campaign is opened only by the
 * campaign owners' roles: the CMO, the Campaign Manager and a Brand Manager on
 * their own brands. The Event Executive and the Assistant Brand Manager held
 * create here only because campaigns used to follow execution's "C"; they raise
 * an event need through Planning instead. The Platform Admin reads campaigns
 * only (XC-020).
 *
 * Every path that writes a new campaign asks this one rule: the list's
 * "New campaign" and the Ideation hub's "Promote to campaign".
 */

import type { AgencyScope } from "@/lib/agencyScope";
import { withOrgRights } from "@/lib/orgRoles";
import type { AppRole } from "@/lib/rbac";
import { fmtDate } from "@/lib/format";
import type { Notification } from "@/data/types";
import { notify } from "@/lib/notify";

/** The role the campaign plan belongs to; it is told of a campaign anyone else opens. */
export const CAMPAIGN_OWNER_ROLE: AppRole = "Campaign Manager";

/** The campaign owners' roles, plus any structure role granted campaigns C directly. */
export const CAMPAIGN_CREATE_ROLES: readonly AppRole[] = withOrgRights<AppRole>(
  ["CMO", CAMPAIGN_OWNER_ROLE],
  "campaigns",
  "C",
);

/** Where a role without create raises the need instead. */
export const CAMPAIGN_REQUEST_ROUTE = "Planning > New request";

/**
 * Why this session may not create a campaign, or null when it may.
 *
 * `brandId` and `heldBrandIds` add the "own brands" check: a campaign is opened
 * only on a brand the person holds. `heldBrandIds` null means every brand.
 */
export function campaignCreateRefusal(
  role: AppRole,
  agencyScope: AgencyScope | null,
  brand?: { id: string; name: string },
  heldBrandIds: readonly string[] | null = null,
): string | null {
  if (agencyScope !== null) {
    return "An agency reads the campaigns it executes for; it does not create campaigns.";
  }
  if (!CAMPAIGN_CREATE_ROLES.includes(role)) {
    return `Only the CMO, the Campaign Manager and a Brand Manager on their own brands create campaigns. To ask for an event or a campaign, raise it in ${CAMPAIGN_REQUEST_ROUTE}.`;
  }
  if (brand && brand.id !== "" && heldBrandIds !== null && !heldBrandIds.includes(brand.id)) {
    return `You create campaigns only on your own brands, and ${brand.name} is not one of them.`;
  }
  return null;
}

/** Whether this session may create a campaign at all, before a brand is chosen. */
export const canCreateCampaigns = (role: AppRole, agencyScope: AgencyScope | null): boolean =>
  campaignCreateRefusal(role, agencyScope) === null;

/**
 * The Campaign Manager's bell entry for a campaign someone else created, or null
 * when the Campaign Manager created it or no one holds the role.
 */
export function campaignCreatedNotice(input: {
  creatorRole: AppRole;
  creatorName: string;
  campaignId: string;
  campaignName: string;
  ownerRoleStakeholderId: string | undefined;
  at: string;
}): Notification | null {
  const { creatorRole, creatorName, campaignId, campaignName, ownerRoleStakeholderId, at } = input;
  if (creatorRole === CAMPAIGN_OWNER_ROLE || !ownerRoleStakeholderId) return null;
  return notify({
    id: `NTF-CMP-NEW-${campaignId}`,
    to: ownerRoleStakeholderId,
    subjectEntity: "Campaign",
    subjectId: campaignId,
    message: `${creatorName} created draft campaign ${campaignName} (${campaignId}) on ${fmtDate(at)}`,
    at,
  });
}
