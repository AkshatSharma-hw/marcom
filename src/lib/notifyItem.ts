/**
 * XC-001. How one bell item is built, and the event a decision returns beside its patch.
 *
 * Kept apart from the routing table in `notify.ts`, which reads the notice prefixes of
 * many data modules: a module the table depends on (orgApproval, for one, which any data
 * module may read at load) builds its bell items here without loading the table. The
 * routing table re-exports everything in this file, so callers may import from either.
 */

import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import type { EntityName, Notification, NotifKind } from "@/data/types";

export interface NotifyEvent {
  /** Stable, so the same event raised twice is one item: "NTF-<kind>-<subject>-<recipient>". */
  id: string;
  /** The stakeholder whose bell it lands in. */
  to: string;
  subjectEntity: EntityName;
  subjectId: string;
  message: string;
  /** Defaults to "assignment". */
  kind?: NotifKind;
  /** Defaults to the demo clock's now. */
  at?: string;
}

/**
 * XC-001. What a decision function returns beside its patch: the event, named by the bell
 * item prefix of its routing row, so who is told is read from one table (`whoGetsTold`).
 * The env hook that writes the patch writes the bell items for that row; the actor is never
 * among them.
 */
export interface DecisionEvent {
  /** The routing row's prefix ("NTF-PRQ-DEC-"). */
  notice: string;
  kind: "waiting" | "decided" | "changed";
  subjectId: string;
  actorId: string;
  /** "Approved", "Rejected", "Changes requested", "Signed" … */
  outcome: string;
}

/** One unread bell item, stamped at the event's time (the demo clock's now by default). */
export function notify(event: NotifyEvent): Notification {
  const at = event.at ?? DEMO_NOW_ISO;
  return {
    id: event.id,
    recipientStakeholderId: event.to,
    notifKind: event.kind ?? "assignment",
    subjectEntity: event.subjectEntity,
    subjectId: event.subjectId,
    message: event.message,
    read: false,
    at,
    createdAt: at,
    updatedAt: at,
  };
}

/**
 * The same item for each person who must act or whose work was decided: each once, and
 * never the person who acted. `idOf` gives each recipient's stable id.
 */
export function notifyEach(
  recipientIds: readonly (string | null | undefined)[],
  actorId: string | null | undefined,
  idOf: (recipientId: string) => string,
  event: Omit<NotifyEvent, "id" | "to">,
): Notification[] {
  const recipients = Array.from(new Set(recipientIds.filter((id): id is string => !!id && id !== actorId)));
  return recipients.map((to) => notify({ ...event, id: idOf(to), to }));
}
