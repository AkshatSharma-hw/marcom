/**
 * The tone each hiring status borrows from the shared status vocabulary. It sits in
 * its own file so the status pill, the role's route and the hiring timeline all read
 * one map and cannot drift apart.
 */

import type { RoleStatus } from "@/data/enterprise/people";

/* Tone follows who holds the work: a requisition waits on HR, sourcing is in motion. */
export const ROLE_TONE: Record<RoleStatus, string> = {
  Requisition: "Requested",
  Approved: "Planned",
  Sourcing: "In progress",
  Interviewing: "In progress",
  Offer: "In progress",
  "Start date set": "Scheduled",
};
