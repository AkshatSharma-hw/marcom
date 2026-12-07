/**
 * The rule that decides whether an idea can be promoted into a draft campaign.
 *
 * The Ideation hub renders the Promote button from it and `/ideas/:id` explains
 * a missing campaign by naming it. Two copies would eventually disagree with
 * the button, so both read this one.
 */

import type { IdeaStatus } from "@/data/types";
import type { AppRole } from "@/lib/rbac";

/**
 * Roles allowed to promote an idea into a draft campaign. Promoting creates a
 * campaign, so every role here must also pass `campaignCreateRefusal`
 * (src/lib/campaignCreate.ts, CAMP-009). The Platform Admin reads campaigns
 * only (XC-020), so it no longer promotes.
 */
export const PROMOTE_ROLES: readonly AppRole[] = [
  "CMO",
  "Campaign Manager",
  /* IDEA-004 (Assumption): a Brand Manager or Head of Brand promotes ideas of the brands they hold. */
  "Brand Manager",
];

/** IDEA-004. Roles that promote only the ideas of brands they hold. */
const HELD_BRAND_PROMOTE_ROLES: readonly AppRole[] = ["Brand Manager"];

/** One rule for the button and the write: the role, and for a Brand Manager the idea's brand. */
export function canPromoteIdea(role: AppRole, heldBrandIds: readonly string[], ideaBrandId: string): boolean {
  if (!PROMOTE_ROLES.includes(role)) return false;
  return !HELD_BRAND_PROMOTE_ROLES.includes(role) || heldBrandIds.includes(ideaBrandId);
}

/** Idea statuses the Promote to campaign action is offered on. */
export const PROMOTABLE_IDEA_STATUSES: readonly IdeaStatus[] = ["Scored", "Approved"];
