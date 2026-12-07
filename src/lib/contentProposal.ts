/**
 * CONT-002. An AI draft is a proposal until a person accepts it.
 *
 * "Generate draft with AI", "Refine current version" and "Request localization" each
 * write a version marked Proposed. The item's current version does not move: the copy
 * a reviewer approved stays live until a person with the content edit right clicks
 * "Accept as current" (or rejects the proposal with a reason). Who decided, and when,
 * is kept on the version. The AI actions themselves are offered to the people the item
 * belongs to: its owner, the Content Lead, the agency assigned to it and the campaign
 * owner. Anyone else who adds a version tells the owner.
 *
 * The page asks these rules before it offers a control, and each handler asks again
 * before it writes, so a hidden or stale button is never the only guard.
 */
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import type { Content, ContentVersion, Notification } from "@/data/types";
import { fmtDate } from "@/lib/format";
import { CONTENT_EDIT_REFUSAL, canEditContent, versionSaveBlock } from "@/lib/contentVersionSave";
import type { AppRole } from "@/lib/rbac";
import { notify } from "@/lib/notify";

/** The role the fix list calls the Content Lead. */
const CONTENT_LEAD_ROLE: AppRole = "Content Manager";

/** Why an editor who is not one of the item's people cannot run an AI action on it. */
export const AI_DRAFT_REFUSAL =
  "Only the content owner, the Content Lead, the assigned agency or the campaign owner can run this";

/** True while the version waits on a person's decision. */
export const isProposed = (v: Pick<ContentVersion, "proposal">): boolean =>
  v.proposal?.state === "Proposed";

/**
 * The version the item treats as current: its pointer, else the newest version that is
 * not an open or rejected proposal. A proposal is never current by default.
 */
export function currentVersionOf<V extends Pick<ContentVersion, "id" | "proposal">>(
  content: Pick<Content, "currentVersionId">,
  newestFirst: readonly V[],
): V | undefined {
  return (
    newestFirst.find((v) => v.id === content.currentVersionId) ??
    newestFirst.find((v) => !v.proposal || v.proposal.state === "Accepted")
  );
}

/**
 * Why this person may not run an AI action on this item, or null when they may. The edit
 * right is asked first, then whether the item is theirs: owner, Content Lead, the agency
 * assigned to it (an agency user only ever sees assigned items) or the campaign owner.
 */
export function aiDraftBlock(
  role: AppRole,
  userId: string,
  content: Pick<Content, "ownerStakeholderId">,
  campaignOwnerId: string | undefined,
  agencyAssigned: boolean,
): string | null {
  if (!canEditContent(role)) return CONTENT_EDIT_REFUSAL;
  if (role === CONTENT_LEAD_ROLE) return null;
  if (content.ownerStakeholderId === userId) return null;
  if (campaignOwnerId && campaignOwnerId === userId) return null;
  if (agencyAssigned) return null;
  return AI_DRAFT_REFUSAL;
}

/** The proposal written on a new AI-produced version. */
export const proposalBy = (stakeholderId: string): NonNullable<ContentVersion["proposal"]> => ({
  state: "Proposed",
  proposedByStakeholderId: stakeholderId,
});

/**
 * Why this role may not accept or reject this version now, or null. The same edit right
 * and In Review lock as a version save (CONT-001): accepting moves the current version,
 * so it waits while an approver decides on the one in front of them.
 */
export function proposalDecisionBlock(
  role: AppRole,
  content: Pick<Content, "status">,
  version: Pick<ContentVersion, "proposal">,
): string | null {
  if (!isProposed(version)) return "Already decided";
  return versionSaveBlock(role, content);
}

export interface ProposalDecision {
  /** Patch for the version. */
  version: Pick<ContentVersion, "proposal" | "updatedAt">;
  /** Patch for the content item: the current pointer moves on an accept in its language. */
  content: Partial<Pick<Content, "currentVersionId" | "updatedAt">>;
  /** True when the accepted version is now the item's current version. */
  promoted: boolean;
}

/**
 * Accept a proposal: it becomes the current version when it is written in the current
 * version's language (or there is none). A localization in another language is accepted
 * alongside, as before, so the refine and compliance actions keep their language.
 */
export function acceptProposal(
  version: Pick<ContentVersion, "id" | "locale" | "proposal">,
  current: Pick<ContentVersion, "locale"> | undefined,
  deciderId: string,
  at: string = DEMO_NOW_ISO,
): ProposalDecision {
  const promoted = !current || current.locale === version.locale;
  return {
    version: {
      proposal: {
        state: "Accepted",
        proposedByStakeholderId: version.proposal?.proposedByStakeholderId ?? deciderId,
        decidedByStakeholderId: deciderId,
        decidedAt: at,
      },
      updatedAt: at,
    },
    content: { ...(promoted ? { currentVersionId: version.id } : {}), updatedAt: at },
    promoted,
  };
}

/** Reject a proposal with its reason. The current version does not move. */
export function rejectProposal(
  version: Pick<ContentVersion, "proposal">,
  deciderId: string,
  reason: string,
  at: string = DEMO_NOW_ISO,
): Pick<ContentVersion, "proposal" | "updatedAt"> {
  return {
    proposal: {
      state: "Rejected",
      proposedByStakeholderId: version.proposal?.proposedByStakeholderId ?? deciderId,
      decidedByStakeholderId: deciderId,
      decidedAt: at,
      reason: reason.trim(),
    },
    updatedAt: at,
  };
}

/**
 * The owner's bell item when someone else adds a version to their item: "<name> added
 * V1.1 to <title> on Oct 31, 2026" (XC-001). The actor is never told of their own work.
 * The id is stable per version and recipient, so a repeat write never duplicates it.
 */
export function versionAddedNotice(
  content: Pick<Content, "id" | "title" | "ownerStakeholderId">,
  versionNumber: string,
  actor: { id: string; name: string },
  at: string = DEMO_NOW_ISO,
): Notification | null {
  const owner = content.ownerStakeholderId;
  if (!owner || owner === actor.id) return null;
  return notify({
    id: `NTF-version-added-${content.id}-${versionNumber}-${owner}`,
    to: owner,
    subjectEntity: "Content",
    subjectId: content.id,
    message: `${actor.name} added ${versionNumber} to ${content.title} on ${fmtDate(at)}`,
    at,
  });
}

/**
 * The proposer's bell item when someone else rejects their proposal, quoting the reason
 * (XC-004: the reason is sent to the person affected).
 */
export function proposalRejectedNotice(
  content: Pick<Content, "id" | "title">,
  version: Pick<ContentVersion, "versionNumber" | "proposal">,
  actor: { id: string; name: string },
  reason: string,
  at: string = DEMO_NOW_ISO,
): Notification | null {
  const proposer = version.proposal?.proposedByStakeholderId;
  if (!proposer || proposer === actor.id) return null;
  return notify({
    id: `NTF-version-rejected-${content.id}-${version.versionNumber}-${proposer}`,
    to: proposer,
    subjectEntity: "Content",
    subjectId: content.id,
    message: `${actor.name} rejected ${version.versionNumber} on ${content.title}: ${reason.trim()}`,
    at,
  });
}
