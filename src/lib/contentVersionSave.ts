/**
 * CONT-001. Who may save a version on a content item, and when.
 *
 * A version save moves the item's current version, so it is an edit: only a role with the
 * content edit right may make one. And while an item is In Review the approver is deciding
 * on the version in front of them, so no one saves a version under them until the
 * decision lands. The page asks this rule before it offers the controls and the save
 * handler asks it again before it writes, so a hidden button is never the only guard.
 */
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import type { Content, Notification } from "@/data/types";
import { canDo, type AppRole } from "@/lib/rbac";
import { notify } from "@/lib/notify";

/** The tooltip on every content edit control a role without the edit right sees disabled. */
export const CONTENT_EDIT_REFUSAL = "Only the content owner or Content Lead can run this";

/** Why a version save is refused while the item waits on its approver. */
export const IN_REVIEW_LOCK = "Locked while in review";

/** True when the role holds the content edit right (the role matrix's E cell). */
export function canEditContent(role: AppRole): boolean {
  return canDo(role, "content", "edit");
}

/**
 * Why this role may not save a version on this item now, or null when it may. The edit
 * right is asked first: a read-only role is told it cannot edit at all, not that the item
 * happens to be locked.
 */
export function versionSaveBlock(role: AppRole, content: Pick<Content, "status">): string | null {
  if (!canEditContent(role)) return CONTENT_EDIT_REFUSAL;
  if (content.status === "In Review") return IN_REVIEW_LOCK;
  return null;
}

/**
 * The owner's bell item when someone else saves a version on their item: "<name> saved
 * V1.1 on <title>". The actor is never told of their own save, so an owner saving on
 * their own item raises nothing. The id is stable per version and recipient, so a repeat
 * write never duplicates the item.
 */
export function versionSavedNotice(
  content: Pick<Content, "id" | "title" | "ownerStakeholderId">,
  versionNumber: string,
  actor: { id: string; name: string },
  at: string = DEMO_NOW_ISO,
): Notification | null {
  const owner = content.ownerStakeholderId;
  if (!owner || owner === actor.id) return null;
  return notify({
    id: `NTF-version-saved-${content.id}-${versionNumber}-${owner}`,
    to: owner,
    subjectEntity: "Content",
    subjectId: content.id,
    message: `${actor.name} saved ${versionNumber} on ${content.title}`,
    at,
  });
}
