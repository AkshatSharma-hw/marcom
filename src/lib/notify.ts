/**
 * XC-001. Bell items in one place: how a `Notification` is built, and where each one opens.
 *
 *  - `notify()` builds one record the same way every writer needs it: unread, stamped by the
 *    demo clock unless the event carries its own time, created and updated at that moment.
 *    `notifyEach()` sends the same item to several people and never to the person who acted.
 *  - `NOTICE_ROUTES` is the routing table the bell reads. Rows are tried top to bottom and the
 *    first that answers wins, so a narrower prefix sits above the wider one it shares a start
 *    with (NTF-CHN-SPL- and NTF-CHN-REG- before NTF-CHN-, NTF-ADT-ASK- and NTF-ADT-INV- before
 *    NTF-ADT-, the plan-line asks before NTF-PLN-, a nudge on an execution approval before the
 *    other nudges). Add a new prefix as a new row; do not reorder the existing ones.
 *
 * A row answers with a path, with `null` (the item is about something this role cannot open,
 * so it stays put and marks itself read), or with `undefined` (not this row's business: try
 * the next). The difference matters: `open()` steps aside for a role without the page, so a
 * later row or the subject's own page can still take it; `only()` and `first()` stop there.
 */

import { playNoticeAccountId } from "@/data/enterprise/accounts";
import { UPLOAD_NOTICE_PREFIX } from "@/data/enterprise/adtech";
import { ASSET_REQUEST_PREFIX, ASSET_RIGHTS_PREFIX } from "@/data/enterprise/assetNotices";
import { MMM_APPROVED_PREFIX, MMM_ASK_PREFIX } from "@/data/enterprise/attribution";
import { RESERVE_NOTICE_PREFIX, SPLIT_FINANCE_PREFIX } from "@/data/enterprise/channels";
import { BRIEF_NOTICE_PREFIX, briefNoticeTab } from "@/data/enterprise/creativeNotices";
import { STOP_NOTICE_PREFIX } from "@/data/enterprise/experiments";
import { MOVE_ASK_PREFIX, MOVE_DECIDED_PREFIX, RESERVE_POSTING_PREFIX, TOTAL_NOTICE_PREFIX } from "@/data/enterprise/finance";
import { NUDGE_PREFIX, WAIVER_NOTICE_PREFIX } from "@/data/enterprise/governanceChase";
import { REVIEW_ASK_PREFIX, REVIEW_DECISION_PREFIX } from "@/data/enterprise/learning";
import { ESCALATION_NOTICE_PREFIX, answeredEscalationIdOf } from "@/data/enterprise/listening";
import { CHANGE_NOTICE_PREFIX, PLAN_LINE_ASK_PREFIX, PLAN_LINE_RETURNED_PREFIX, REQUEST_ASK_PREFIX, REQUEST_DECIDED_PREFIX } from "@/data/enterprise/planning";
import { ALLOCATION_NOTICE_PREFIX, PROGRAM_DECISION_PREFIX } from "@/data/enterprise/programs";
import { CODE_NOTICE_PREFIX, CODE_PAUSE_PREFIX, FEED_NOTICE_PREFIX, RETAIL_MAP_NOTICE_PREFIX } from "@/data/enterprise/retailHandoffs";
import { POST_NOTICE_PREFIX, postNoticeOpensApprovals } from "@/data/enterprise/social";
import { CHECKLIST_ASK_PREFIX, CHECKLIST_TOLD_PREFIX } from "@/data/enterprise/storeChecklist";
import { STORE_ASK_PREFIX, STORE_TOLD_PREFIX } from "@/data/enterprise/storePromotion";
import { getSeedDB } from "@/data/seed";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import type { EntityName, Notification, NotifKind } from "@/data/types";
import { NAV_KEYS, canSeeNav, routeOfNav, type AppRole, type NavKey } from "@/lib/rbac";

/* ------------------------------------------------------------------ */
/* Building a bell item                                                */
/* ------------------------------------------------------------------ */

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

/* ------------------------------------------------------------------ */
/* Where a bell item opens                                             */
/* ------------------------------------------------------------------ */

export interface RouteContext {
  role: AppRole;
  /** Incidents whose war room the reader sits in (GOV-001). */
  seatedIds: ReadonlySet<string>;
}

/** A path, `null` to stop with nothing to open, or `undefined` to let the next row try. */
export type RouteAnswer = string | null | undefined;
type Path = string | ((n: Notification) => string);
type Answer = (n: Notification, ctx: RouteContext) => RouteAnswer;

export interface NoticeRoute {
  /** The id prefixes this row takes. */
  prefix: readonly string[];
  /** Further narrowing on the record, when the prefix alone is not enough. */
  where?: (n: Notification) => boolean;
  to: Answer;
}

const pathOf = (path: Path, n: Notification): string => (typeof path === "function" ? path(n) : path);

/** Opens `path` for a role that sees `nav`; anyone else falls through to the next row. */
const open = (nav: NavKey, path: Path): Answer => (n, { role }) =>
  canSeeNav(role, nav) ? pathOf(path, n) : undefined;

/** Opens `path` for a role that sees `nav`; anyone else gets nothing to open. */
const only = (nav: NavKey, path: Path): Answer => (n, { role }) =>
  canSeeNav(role, nav) ? pathOf(path, n) : null;

/** The first of these pages the role sees; none, nothing to open. */
const first = (...choices: readonly (readonly [NavKey, Path])[]): Answer => (n, { role }) => {
  const hit = choices.find(([nav]) => canSeeNav(role, nav));
  return hit ? pathOf(hit[1], n) : null;
};

const row = (prefix: string | readonly string[], to: Answer, where?: NoticeRoute["where"]): NoticeRoute => ({
  prefix: typeof prefix === "string" ? [prefix] : prefix,
  to,
  where,
});

/* Built on first use rather than at load: several of the modules whose prefixes it names
   build their own notices through `notify()` above, and a table read while one of them is
   still loading would find its prefix not yet defined. */
let table: readonly NoticeRoute[] | null = null;

function buildRoutes(): readonly NoticeRoute[] {
  return [
    /* A listening breach files against its incident or brand, but the work is on the
       escalation timer, so it opens there for anyone who can reach it. */
    row("NTF-LST-", open("listening", "/listening?tab=escalations")),
    row("NTF-DXP-", open("dxp", "/dxp?tab=delivery")),
    /* DXP-001: an entry sent back to draft opens that entry; one sent for review, the reviewer's Approvals. */
    row("NTF-DXR-", open("dxp", (n) => `/dxp?tab=entries&entry=${encodeURIComponent(n.subjectId)}`)),
    row("NTF-DXQ-", open("approvals", "/approvals")),
    /* LOC-002: a translation waiting on local review opens Local review. */
    row("NTF-LOCR-", open("localization", "/localization?tab=review")),
    row("NTF-DQ-", open("customers", "/customers?tab=quality")),
    row("NTF-DSR-", open("privacy", "/privacy?tab=requests")),
    /* LIST-003 (WF-006). The mentions watcher's crisis line opens the escalations it watches. */
    row("NTF-WCH-", open("listening", "/listening?tab=escalations")),
    /* LIST-004. A deleted listening query opens the queries that are left. */
    row("NTF-LQD-", open("listening", "/listening?tab=queries")),
    /* LIST-005. A response recorded on an escalation opens that record in the queue. */
    row("NTF-LER-", open("listening", (n) => `/listening?tab=escalations&escalation=${n.id.slice("NTF-LER-".length)}`)),
    /* LIST-006. A summary sent for publishing opens the weekly summary; a published one, Market intelligence. */
    row("NTF-LSM-SND-", open("listening", "/listening?tab=summary")),
    row("NTF-LSM-PUB-", only("market", "/market")),
    /* PRIV-002. A retention run notice opens the run log. */
    row("NTF-RRN-", open("privacy", "/privacy?tab=retention")),
    /* XC-020, AUTO-004: an approved configuration change opens the module it changed. */
    row("NTF-CFG-", (n, { role }) => {
      const held = /^NTF-CFG-([a-z]+)-/.exec(n.id)?.[1] as NavKey | undefined;
      return held && NAV_KEYS.includes(held) && canSeeNav(role, held) ? routeOfNav(held) : undefined;
    }),
    row("NTF-SLA-", open("automation", "/automation?tab=sla")),
    /* WF-010 step 1: a channel above the reserve limit waits on the CMO in Approvals; finance's
       split-change notice opens the split where the reader may open it, and is a plain notice otherwise. */
    row(RESERVE_NOTICE_PREFIX, first(["approvals", "/approvals"], ["channels", "/channels?tab=split"])),
    row(SPLIT_FINANCE_PREFIX, only("channels", "/channels?tab=split")),
    /* WF-010 step 9: an MMM run waiting on approval, or approved, opens the run. */
    row([MMM_ASK_PREFIX, MMM_APPROVED_PREFIX], only("attribution", "/attribution?tab=run")),
    /* CHAN-002 and CHAN-012: a changed split opens the budget split, a changed channel the register.
       Both above NTF-CHN-, which is the review chain's. */
    row("NTF-CHN-SPL-", open("channels", "/channels?tab=split")),
    row("NTF-CHN-REG-", open("channels", "/channels?tab=register")),
    /* AGOV-004: a proposed or applied review chain change opens on the Chains tab. */
    row("NTF-CHN-", open("approvalgov", "/approval-governance?tab=chains")),
    /* WF-011: a step of an access request opens the requests. */
    row("NTF-ARQ-", open("access", "/access?tab=requests")),
    /* ACCESS-012: a lapse at the review deadline, or a role-change sync; WF-011 a review decision. */
    row("NTF-ACR-", open("access", (n) => (n.id.startsWith("NTF-ACR-WD-") ? "/access?tab=changes" : "/access?tab=review"))),
    /* FIN-021: a blocked or settled reserve posting opens the test reserve. */
    row(RESERVE_POSTING_PREFIX, only("finance", "/finance?tab=reserve")),
    /* ACCESS-007: someone without Roles & access reads their own access on My access. */
    row(["NTF-ARQ-", "NTF-ACR-"], () => "/my-access"),
    /* PEOPLE-001, PEOPLE-003, PEOPLE-004: a plan sent to HR, a target suggested or changed, a role raised. */
    row("NTF-PPL-", open("people", "/people")),
    /* FIN-010: a cancelled campaign's release waits on the budget structure. */
    row("NTF-REL-", open("finance", "/finance?tab=structure")),
    /* WF-001: a request waiting on the CMO, or a plan line waiting on finance, opens Approvals;
       a decided request opens Planning. Above NTF-PLN-, which the plan-line notices share. */
    row([REQUEST_ASK_PREFIX, PLAN_LINE_ASK_PREFIX], first(["approvals", "/approvals"], ["planning", "/planning"])),
    row(REQUEST_DECIDED_PREFIX, only("planning", "/planning")),
    /* FIN-007: a plan line finance returned opens the requester's request list to edit and resubmit. */
    row(PLAN_LINE_RETURNED_PREFIX, only("planning", "/planning?tab=intake")),
    /* WF-005: a move or a change to the total opens where it is decided and read. */
    row([MOVE_ASK_PREFIX, MOVE_DECIDED_PREFIX], first(["finance", "/finance?tab=reallocation"], ["programs", "/programs?tab=reallocation"])),
    row(TOTAL_NOTICE_PREFIX, only("finance", "/finance?tab=total")),
    row(PROGRAM_DECISION_PREFIX, only("programs", "/programs?tab=history")),
    row(ALLOCATION_NOTICE_PREFIX, only("programs", "/programs?tab=reallocation")),
    /* PLAN-001: an approved plan line opens the plan's budget. */
    row("NTF-PLN-", open("planning", "/planning")),
    /* ACC-002: a paid play's approvers and its trade lead open the account it runs on. The
       route lets an approver in while they hold an open task there. */
    row("NTF-PLY-", (n) => {
      const accountId = playNoticeAccountId(n.id);
      return accountId ? `/accounts/${accountId}` : null;
    }),
    /* WF-010: a waiting line budget change opens Approvals; a decision, pause or bid change opens the line's tab. */
    row("NTF-ADT-ASK-", open("approvals", "/approvals")),
    /* WF-010 step 6: a failed upload opens Audience sync; step 8: a settled invoice opens Spend tracking. */
    row(UPLOAD_NOTICE_PREFIX, only("adtech", "/adtech?tab=audiences")),
    row("NTF-ADT-INV-", first(["adtech", "/adtech?tab=invoices"], ["finance", "/finance?tab=spend"])),
    row("NTF-ADT-", only("adtech", (n) =>
      n.id.startsWith("NTF-ADT-DEC-") || n.id.startsWith("NTF-ADT-ASK-") ? "/adtech?tab=budgets" : "/adtech?tab=monitor")),
    /* WF-009. A post waiting on its reviewer opens Approvals; the author's notices the calendar. */
    row(POST_NOTICE_PREFIX, (n, ctx) =>
      postNoticeOpensApprovals(n.id) ? only("approvals", "/approvals")(n, ctx) : only("social", "/social")(n, ctx)),
    /* WF-009. An escalation opens its own record in the queue; the escalator falls back to the inbox. */
    row(ESCALATION_NOTICE_PREFIX, first(
      ["listening", (n) => `/listening?tab=escalations&escalation=${answeredEscalationIdOf(n.id) ?? n.id.slice(ESCALATION_NOTICE_PREFIX.length)}`],
      ["social", "/social?tab=inbox"],
    )),
    /* WF-003. A claim request waiting on a signature opens Approvals; a decided one, the claim library. */
    row("NTF-CRQ-SIGN-", only("approvals", "/approvals")),
    row("NTF-CRQ-DONE-", only("guardrails", "/guardrails?tab=claims")),
    /* GRD-015. A rule retirement or a change to a corporate or claim rule opens the rules. */
    row("NTF-GRD-RULE-", only("guardrails", "/guardrails?tab=rules")),
    /* WF-003. Briefs reopened by a withdrawn claim open the claims review. */
    row("NTF-CLM-", open("creative", "/creative?tab=claims"), (n) => n.subjectEntity === "Brief"),
    /* WF-002. A brief waiting on its lead opens Approvals; every other creative hand-off its tab. */
    row(BRIEF_NOTICE_PREFIX, (n, ctx) => {
      const tab = briefNoticeTab(n.id);
      if (tab === "approvals") return only("approvals", "/approvals")(n, ctx);
      return tab ? only("creative", `/creative?tab=${tab}`)(n, ctx) : undefined;
    }),
    /* LRN-003, WF-002 steps 12-13. A review waiting on its approver opens Approvals; a decided one, the reviews. */
    row(REVIEW_ASK_PREFIX, only("approvals", "/approvals")),
    row(REVIEW_DECISION_PREFIX, only("learning", "/learning?tab=reviews")),
    /* WF-007. A store request or store checklist waiting on a decision opens Approvals; the
       requester's notices open Planning > Intake, the Store Manager's its checklists. */
    row([STORE_ASK_PREFIX, CHECKLIST_ASK_PREFIX], only("approvals", "/approvals")),
    row(STORE_TOLD_PREFIX, first(["planning", "/planning?tab=intake"], ["approvals", "/approvals"])),
    row(CHECKLIST_TOLD_PREFIX, only("execution", "/execution?tab=store")),
    /* WF-007 steps 6 and 7. Codes and mapped retail rows open their connector tab; a failed
       feed opens the connector for its owner and the feed list for whoever waits on it. */
    row(CODE_NOTICE_PREFIX, only("connectors", "/connectors?tab=codes")),
    row(RETAIL_MAP_NOTICE_PREFIX, only("connectors", "/connectors?tab=retail")),
    row(FEED_NOTICE_PREFIX, first(["integrations", (n) => `/integrations?connector=${n.subjectId}`], ["commerce", "/commerce?tab=feeds"])),
    /* PLAN-011 and PLAN-013: a plan change to review, decide, apply or read opens the annual plan. */
    row(CHANGE_NOTICE_PREFIX, only("planning", "/planning?tab=plan")),
    /* SCORE-008: a tile waiting on the CMO, published, approved or declined opens the Tiles tab. */
    row("NTF-SCT-", only("scorecard", "/scorecard?tab=tiles")),
    row("NTF-CON-", open("integrations", (n) => `/integrations?connector=${n.subjectId}`)),
    /* WF-004: an asset waiting on a decision opens where it is decided; a rights warning
       opens where retirements are planned. Anyone else opens the asset in the library. */
    row(ASSET_REQUEST_PREFIX, open("dam", "/dam?tab=approval")),
    row(ASSET_RIGHTS_PREFIX, open("dam", "/dam?tab=retirement")),
    /* EXP-001. A stop, or a request to stop, opens the test on the live monitor. */
    row(STOP_NOTICE_PREFIX, only("experiments", (n) => `/experiments?tab=monitor&test=${n.subjectId}`)),
    /* GOV-004: a nudge or a waiver request opens the approval it is about. */
    row(`${NUDGE_PREFIX}EXE-`, only("execution", "/execution?tab=approvals")),
    row([NUDGE_PREFIX, WAIVER_NOTICE_PREFIX], only("approvals", (n) => `/approvals?focus=${n.subjectId}`)),
    /* CONN-008: a paused or resumed code opens the codes list; anyone else opens its campaign. */
    row(CODE_PAUSE_PREFIX, open("connectors", "/connectors?tab=codes")),
  ];
}

/** The routing table, top row first. */
export function noticeRoutes(): readonly NoticeRoute[] {
  return (table ??= buildRoutes());
}

/** Where an item opens when no prefix row took it: the page of the record it is about. */
const ENTITY_ROUTES: Partial<Record<EntityName, Answer>> = {
  Strategy: only("strategy", "/strategy"),
  /* GOV-001, XC-RESTRICT: a war-room member opens their own incident. */
  CrisisIncident: (n, ctx) =>
    ctx.seatedIds.has(n.subjectId) ? `/governance?incident=${n.subjectId}` : only("governance", "/governance")(n, ctx),
  Approval: () => "/approvals",
  Campaign: (n) => `/campaigns/${n.subjectId}`,
  Content: (n) => `/content/${n.subjectId}`,
  /* WF-006: a frozen, cleared or released send opens its own record. */
  Communication: only("communications", (n) => `/communications/${n.subjectId}`),
  Asset: (n) => `/assets?id=${n.subjectId}`,
  CampaignActivity: (n) => {
    const activity = getSeedDB().campaignActivities.find((a) => a.id === n.subjectId);
    return activity ? `/campaigns/${activity.campaignId}` : null;
  },
};

/**
 * Route for a notification's subject, or null when there is nothing this role can open.
 *
 * Crisis notifications are addressed to the war room, which is not the same set of roles the
 * governance center admits. A war-room member opens the incident they sit in (GOV-001); anyone
 * else follows the role rule, and a crisis row with no page open to them stays put rather than
 * reaching the restricted-area notice.
 */
export function noticeRoute(
  n: Notification,
  role: AppRole,
  seatedIds: ReadonlySet<string> = new Set(),
): string | null {
  const ctx: RouteContext = { role, seatedIds };
  for (const r of noticeRoutes()) {
    if (!r.prefix.some((p) => n.id.startsWith(p))) continue;
    if (r.where && !r.where(n)) continue;
    const answer = r.to(n, ctx);
    if (answer !== undefined) return answer;
  }
  return ENTITY_ROUTES[n.subjectEntity]?.(n, ctx) ?? null;
}
