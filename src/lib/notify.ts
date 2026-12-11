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
import { AI_OUTPUT_NOTICE_PREFIX, AI_SOURCE_NOTICE_PREFIX } from "@/data/enterprise/aiContext";
import { NAMING_NOTICE_PREFIX } from "@/data/enterprise/architecture";
import { ASSET_DECISION_PREFIX, ASSET_IN_USE_PREFIX, ASSET_REQUEST_PREFIX, ASSET_RETIRE_ASK_PREFIX, ASSET_RIGHTS_PREFIX } from "@/data/enterprise/assetNotices";
import { COMMS_REVIEW_ASK_PREFIX, COMMS_REVIEW_DECIDED_PREFIX } from "@/data/enterprise/commsReview";
import { MMM_APPROVED_PREFIX, MMM_ASK_PREFIX } from "@/data/enterprise/attribution";
import { RESERVE_NOTICE_PREFIX, SPLIT_FINANCE_PREFIX } from "@/data/enterprise/channels";
import { BRIEF_NOTICE_PREFIX, briefNoticeTab } from "@/data/enterprise/creativeNotices";
import { STOP_NOTICE_PREFIX } from "@/data/enterprise/experiments";
import { MOVE_ASK_PREFIX, MOVE_DECIDED_PREFIX, RESERVE_POSTING_PREFIX, TOTAL_NOTICE_PREFIX } from "@/data/enterprise/finance";
import { ESCALATION_FOLLOW_UP_PREFIX } from "@/data/enterprise/approvalGov";
import { NUDGE_PREFIX, WAIVER_NOTICE_PREFIX } from "@/data/enterprise/governanceChase";
import { IDEA_CAMPAIGN_PREFIX } from "@/data/enterprise/ideaPlan";
import { CHANGE_DECIDED_NOTICE_PREFIX } from "@/data/enterprise/integrations";
import { PLAYBOOK_ASK_PREFIX, PLAYBOOK_DECISION_PREFIX, REVIEW_ASK_PREFIX, REVIEW_DECISION_PREFIX } from "@/data/enterprise/learning";
import { ESCALATION_NOTICE_PREFIX, answeredEscalationIdOf } from "@/data/enterprise/listening";
import { PROPOSAL_NOTICE_PREFIX, SIZING_NOTICE_PREFIX } from "@/data/enterprise/market";
import { CONFIG_NOTICE_PREFIX } from "@/data/enterprise/orgApproval";
import { CHANGE_NOTICE_PREFIX, PLAN_LINE_ASK_PREFIX, PLAN_LINE_RETURNED_PREFIX, REQUEST_ASK_PREFIX, REQUEST_DECIDED_PREFIX } from "@/data/enterprise/planning";
import { PRICE_NOTICE_PREFIX, priceNoticeOpensCatalogue } from "@/data/enterprise/priceChange";
import { ALLOCATION_NOTICE_PREFIX, PROGRAM_DECISION_PREFIX } from "@/data/enterprise/programs";
import { HIRING_MOVE_PREFIX } from "@/data/enterprise/people";
import { CODE_NOTICE_PREFIX, CODE_PAUSE_PREFIX, FEED_NOTICE_PREFIX, RETAIL_MAP_NOTICE_PREFIX } from "@/data/enterprise/retailHandoffs";
import { POST_NOTICE_PREFIX, postNoticeOpensApprovals } from "@/data/enterprise/social";
import { CHECKLIST_ASK_PREFIX, CHECKLIST_TOLD_PREFIX } from "@/data/enterprise/storeChecklist";
import { STORE_ASK_PREFIX, STORE_TOLD_PREFIX } from "@/data/enterprise/storePromotion";
import { getSeedDB } from "@/data/seed";
import type { EntityName, Notification } from "@/data/types";
import type { DecisionEvent } from "@/lib/notifyItem";
import { NAV_KEYS, canSeeNav, routeOfNav, type AppRole, type NavKey } from "@/lib/rbac";

/* ------------------------------------------------------------------ */
/* Building a bell item                                                */
/* ------------------------------------------------------------------ */

/* The builder and the decision event live in notifyItem.ts, so a module this table reads
   (orgApproval, which any data module reads at load) builds its bell items without loading
   the table. Re-exported here for every caller. */
export { notify, notifyEach, type DecisionEvent, type NotifyEvent } from "@/lib/notifyItem";

/** The routing row a decision event names; undefined when the table has none. */
export function toldFor(event: Pick<DecisionEvent, "notice">): Told | undefined {
  return noticeRoutes().find((r) => r.prefix.includes(event.notice))?.told;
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

/** XC-001. Who a row's bell items go to: the event that raises them and the people told. */
export interface Told {
  /** The page the event happens on. */
  page: string;
  /** The event, in a few words ("A request is approved or declined"). */
  event: string;
  /** Who gets the bell item. The person who acted is never told of their own action. */
  who: string;
}

export interface NoticeRoute {
  /** The id prefixes this row takes. */
  prefix: readonly string[];
  /** Further narrowing on the record, when the prefix alone is not enough. */
  where?: (n: Notification) => boolean;
  to: Answer;
  /** XC-001: the event behind the row and who it tells, read by the "Who gets told" table. */
  told?: Told;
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

/** Not this row's to open: the record's own page takes it (ENTITY_ROUTES). */
const onRecord: Answer = () => undefined;

const told = (page: string, event: string, who: string): Told => ({ page, event, who });

function row(prefix: string | readonly string[], to: Answer, ...rest: [Told] | [NoticeRoute["where"], Told]): NoticeRoute {
  const [where, toldBy] = rest.length === 2 ? rest : [undefined, rest[0]];
  return { prefix: typeof prefix === "string" ? [prefix] : prefix, to, where, told: toldBy };
}

/* Built on first use rather than at load: several of the modules whose prefixes it names
   build their own notices through `notify()` above, and a table read while one of them is
   still loading would find its prefix not yet defined. */
let table: readonly NoticeRoute[] | null = null;

function buildRoutes(): readonly NoticeRoute[] {
  return [
    /* A listening breach files against its incident or brand, but the work is on the
       escalation timer, so it opens there for anyone who can reach it. */
    row("NTF-LST-", open("listening", "/listening?tab=escalations"), told("Social listening", "A listening response target is missed", "The escalation owner")),
    row("NTF-DXP-", open("dxp", "/dxp?tab=delivery"), told("Headless content", "A delivery to web or app fails", "The entry's author and the SEO Manager")),
    /* DXP-001: an entry sent back to draft opens that entry; one sent for review, the reviewer's Approvals. */
    row("NTF-DXR-", open("dxp", (n) => `/dxp?tab=entries&entry=${encodeURIComponent(n.subjectId)}`), told("Headless content", "An entry is approved or sent back to draft", "The entry's author")),
    row("NTF-DXQ-", open("approvals", "/approvals"), told("Headless content", "An entry is sent for review", "The reviewer (SEO Manager, or the Campaign Manager for digital entries)")),
    /* LOC-002: a translation waiting on local review opens Local review. */
    row("NTF-LOCR-", open("localization", "/localization?tab=review"), told("Localization", "A translation is ready for local review", "The market's Regional Marketing Lead")),
    row("NTF-DQ-", open("customers", "/customers?tab=quality"), told("Customer data", "A data quality rate passes its threshold", "The Marketing Automation Specialist and the Marketing Technology Admin")),
    row("NTF-DSR-", open("privacy", "/privacy?tab=requests"), told("Privacy & consent", "A data-subject request passes its deadline", "The DPO (Claims Counsel)")),
    /* LIST-003 (WF-006). The mentions watcher's crisis line opens the escalations it watches. */
    row("NTF-WCH-", open("listening", "/listening?tab=escalations"), told("Social listening", "A crisis is active on a brand being watched", "The watchers of the incident (Social Media Specialist)")),
    /* LIST-004. A deleted listening query opens the queries that are left. */
    row("NTF-LQD-", open("listening", "/listening?tab=queries"), told("Social listening", "A listening query is deleted", "The Social Media Manager and each brand's Brand Manager")),
    /* LIST-005. A response recorded on an escalation opens that record in the queue. */
    row("NTF-LER-", open("listening", (n) => `/listening?tab=escalations&escalation=${n.id.slice("NTF-LER-".length)}`), told("Social listening", "A response is recorded on an escalation", "The escalation owner and the person who escalated")),
    /* LIST-006. A summary sent for publishing opens the weekly summary; a published one, Market intelligence. */
    row("NTF-LSM-SND-", open("listening", "/listening?tab=summary"), told("Social listening", "A weekly summary is sent for publishing", "The Social Media Manager")),
    row("NTF-LSM-PUB-", only("market", "/market"), told("Social listening", "A weekly summary is published to Market intelligence", "The Market Research Analyst")),
    /* PRIV-002. A retention run notice opens the run log. */
    row("NTF-RRN-", open("privacy", "/privacy?tab=retention"), told("Privacy & consent", "A retention job runs", "The DPO (Claims Counsel) and the Marketing Technology Admin")),
    /* XC-020, AUTO-004: an approved configuration change opens the module it changed. */
    row(CONFIG_NOTICE_PREFIX, (n, { role }) => {
      const held = /^NTF-CFG-([a-z]+)-/.exec(n.id)?.[1] as NavKey | undefined;
      return held && NAV_KEYS.includes(held) && canSeeNav(role, held) ? routeOfNav(held) : undefined;
    }, told("Approvals", "A held configuration change is approved or rejected", "The person who asked for the change; once approved, the record's owner too")),
    row("NTF-SLA-", open("automation", "/automation?tab=sla"), told("Lifecycle automation", "A lead passes its response SLA", "The lead's account owner")),
    /* WF-010 step 1: a channel above the reserve limit waits on the CMO in Approvals; finance's
       split-change notice opens the split where the reader may open it, and is a plain notice otherwise. */
    row(RESERVE_NOTICE_PREFIX, first(["approvals", "/approvals"], ["channels", "/channels?tab=split"]), told("Channel strategy", "A channel budget goes above the reserve limit", "The CMO")),
    row(SPLIT_FINANCE_PREFIX, only("channels", "/channels?tab=split"), told("Channel strategy", "A channel split changes", "The Marketing Finance Analyst")),
    /* WF-010 step 9: an MMM run waiting on approval, or approved, opens the run. */
    row([MMM_ASK_PREFIX, MMM_APPROVED_PREFIX], only("attribution", "/attribution?tab=run"), told("Attribution & MMM", "An MMM run waits on approval, or is approved", "The CMO; then the Campaign Manager and the Performance Marketing Analyst")),
    /* CHAN-002 and CHAN-012: a changed split opens the budget split, a changed channel the register.
       Both above NTF-CHN-, which is the review chain's. */
    row("NTF-CHN-SPL-", open("channels", "/channels?tab=split"), told("Channel strategy", "A budget split is edited", "The CMO and the plan owner")),
    row("NTF-CHN-REG-", open("channels", "/channels?tab=register"), told("Channel strategy", "A channel in the register changes", "The plan owner")),
    /* AGOV-004: a proposed or applied review chain change opens on the Chains tab. */
    row("NTF-CHN-", open("approvalgov", "/approval-governance?tab=chains"), told("Approval governance", "A review chain change is proposed or applied", "The approver of the change, then the reviewers added or removed")),
    /* WF-011: a step of an access request opens the requests. */
    row("NTF-ARQ-", open("access", "/access?tab=requests"), told("Roles & access", "An access request moves a step", "HR (Chief Executive), then security (Claims Counsel), the raiser and the person")),
    /* ACCESS-012: a lapse at the review deadline, or a role-change sync; WF-011 a review decision. */
    row("NTF-ACR-", open("access", (n) => (n.id.startsWith("NTF-ACR-WD-") ? "/access?tab=changes" : "/access?tab=review")), told("Roles & access", "An access line is confirmed, removed or lapses", "The person, their line owner, the VP of the function and the Platform Admin")),
    /* FIN-021: a blocked or settled reserve posting opens the test reserve. */
    row(RESERVE_POSTING_PREFIX, only("finance", "/finance?tab=reserve"), told("Budget governance", "A test reserve posting is blocked or settled", "The Marketing Finance Analyst and the poster")),
    /* ACCESS-007: someone without Roles & access reads their own access on My access. */
    row(["NTF-ARQ-", "NTF-ACR-"], () => "/my-access", told("Roles & access", "Your own access changes (no Roles & access page)", "The person, on My access")),
    /* PEOPLE-001, PEOPLE-003, PEOPLE-004: a plan sent to HR, a target suggested or changed, a role raised. */
    row("NTF-PPL-", open("people", "/people"), told("People & capability", "A development plan is sent to HR, or a target changes", "HR (Chief Executive) and the person the plan is for")),
    /* U-73 gap: a hiring role moved on, or handed to another hiring manager, opens the hiring plan. */
    row(HIRING_MOVE_PREFIX, open("people", "/people?tab=hiring"), told("People & capability", "A hiring role moves on, or changes hiring manager", "The hiring manager (both, when it changes hands), their line manager and HR (Chief Executive)")),
    /* FIN-010: a cancelled campaign's release waits on the budget structure. */
    row("NTF-REL-", open("finance", "/finance?tab=structure"), told("Budget governance", "A cancelled campaign's budget is released", "The Marketing Finance Analyst")),
    /* WF-001: a request waiting on the CMO, or a plan line waiting on finance, opens Approvals;
       a decided request opens Planning. Above NTF-PLN-, which the plan-line notices share. */
    row([REQUEST_ASK_PREFIX, PLAN_LINE_ASK_PREFIX], first(["approvals", "/approvals"], ["planning", "/planning"]), told("Planning & resources", "A request is submitted, or a plan line waits on finance", "The CMO; then the Marketing Finance Analyst (or the Chief Executive as CFO)")),
    row(REQUEST_DECIDED_PREFIX, only("planning", "/planning"), told("Planning & resources", "A request is approved or declined", "The requester")),
    /* FIN-007: a plan line finance returned opens the requester's request list to edit and resubmit. */
    row(PLAN_LINE_RETURNED_PREFIX, only("planning", "/planning?tab=intake"), told("Planning & resources", "Finance returns a plan line", "The requester")),
    /* WF-005: a move or a change to the total opens where it is decided and read. */
    row([MOVE_ASK_PREFIX, MOVE_DECIDED_PREFIX], first(["finance", "/finance?tab=reallocation"], ["programs", "/programs?tab=reallocation"]), told("Budget governance", "A budget move is sent, approved or rejected", "The decider (Chief Executive as CFO); then the proposer, both line owners and the Marketing Finance Analyst")),
    row(TOTAL_NOTICE_PREFIX, only("finance", "/finance?tab=total"), told("Budget governance", "A change to the total budget is sent or decided", "The Chief Executive; then the CMO")),
    row(PROGRAM_DECISION_PREFIX, only("programs", "/programs?tab=history"), told("Program review", "A stop or scale decision is recorded", "The program owner")),
    row(ALLOCATION_NOTICE_PREFIX, only("programs", "/programs?tab=reallocation"), told("Program review", "An allocation is sent or decided", "The Chief Executive (CFO); then the CMO")),
    /* PLAN-001: an approved plan line opens the plan's budget. */
    row("NTF-PLN-", open("planning", "/planning"), told("Planning & resources", "A plan line is approved", "The request owner and the CMO")),
    /* ACC-002: a paid play's approvers and its trade lead open the account it runs on. The
       route lets an approver in while they hold an open task there. */
    row("NTF-PLY-", (n) => {
      const accountId = playNoticeAccountId(n.id);
      return accountId ? `/accounts/${accountId}` : null;
    }, told("Accounts & ABM", "A play starts, or a play task is assigned", "The task owner (the account owner) and the trade lead")),
    /* WF-010: a waiting line budget change opens Approvals; a decision, pause or bid change opens the line's tab. */
    row("NTF-ADT-ASK-", open("approvals", "/approvals"), told("AdTech & paid media", "A line budget change waits on approval", "The Paid Media Manager")),
    /* WF-010 step 6: a failed upload opens Audience sync; step 8: a settled invoice opens Spend tracking. */
    row(UPLOAD_NOTICE_PREFIX, only("adtech", "/adtech?tab=audiences"), told("AdTech & paid media", "An audience upload fails", "The upload owner (Campaign Manager)")),
    row("NTF-ADT-INV-", first(["adtech", "/adtech?tab=invoices"], ["finance", "/finance?tab=spend"]), told("AdTech & paid media", "An invoice is settled", "The Marketing Finance Analyst and the Paid Media Manager")),
    row("NTF-ADT-", only("adtech", (n) =>
      n.id.startsWith("NTF-ADT-DEC-") || n.id.startsWith("NTF-ADT-ASK-") ? "/adtech?tab=budgets" : "/adtech?tab=monitor"), told("AdTech & paid media", "A budget change is decided, a line paused or a bid changed", "The requester, the line owner and the Paid Media Manager")),
    /* WF-009. A post waiting on its reviewer opens Approvals; the author's notices the calendar. */
    row(POST_NOTICE_PREFIX, (n, ctx) =>
      postNoticeOpensApprovals(n.id) ? only("approvals", "/approvals")(n, ctx) : only("social", "/social")(n, ctx), told("Social publishing", "A post is sent for approval, approved, sent back or scheduled", "The Social Media Manager; then the author")),
    /* WF-009. An escalation opens its own record in the queue; the escalator falls back to the inbox. */
    row(ESCALATION_NOTICE_PREFIX, first(
      ["listening", (n) => `/listening?tab=escalations&escalation=${answeredEscalationIdOf(n.id) ?? n.id.slice(ESCALATION_NOTICE_PREFIX.length)}`],
      ["social", "/social?tab=inbox"],
    ), told("Social publishing", "An inbox item is escalated, or the escalation is answered", "The Corporate Communications Lead (or the market's PR Lead); then the escalator")),
    /* WF-003. A claim request waiting on a signature opens Approvals; a decided one, the claim library. */
    row("NTF-CRQ-SIGN-", only("approvals", "/approvals"), told("Guardrails & brand health", "A claim request waits on a signature", "The next signer (Creative Lead, VP of Brand, then Claims Counsel)")),
    row("NTF-CRQ-DONE-", only("guardrails", "/guardrails?tab=claims"), told("Guardrails & brand health", "A claim request is approved or rejected", "The requester and the brand's Campaign Manager")),
    /* GRD-015. A rule retirement or a change to a corporate or claim rule opens the rules. */
    row("NTF-GRD-RULE-", only("guardrails", "/guardrails?tab=rules"), told("Guardrails & brand health", "A rule is retired or a corporate or claim rule changes", "Claims Counsel")),
    /* WF-003. Briefs reopened by a withdrawn claim open the claims review. */
    row("NTF-CLM-", open("creative", "/creative?tab=claims"), (n) => n.subjectEntity === "Brief", told("Briefs & testing", "A withdrawn claim reopens briefs", "The brief owners and the brand's Brand Manager")),
    /* WF-002. A brief waiting on its lead opens Approvals; every other creative hand-off its tab. */
    row(BRIEF_NOTICE_PREFIX, (n, ctx) => {
      const tab = briefNoticeTab(n.id);
      if (tab === "approvals") return only("approvals", "/approvals")(n, ctx);
      return tab ? only("creative", `/creative?tab=${tab}`)(n, ctx) : undefined;
    }, told("Briefs & testing", "A brief is sent for review, decided, or ready for concepts", "The lead (Brand Manager or Creative Lead); then the author, Copywriter and Graphic Designer")),
    /* LRN-003, WF-002 steps 12-13. A review waiting on its approver opens Approvals; a decided one, the reviews. */
    row(REVIEW_ASK_PREFIX, only("approvals", "/approvals"), told("Learning base", "A review is submitted", "The VP of the author's function")),
    row(REVIEW_DECISION_PREFIX, only("learning", "/learning?tab=reviews"), told("Learning base", "A review is approved or needs changes", "The author")),
    /* LRN-004. A playbook draft waiting on its approver, and the decision told to its drafter, open the playbooks. */
    row([PLAYBOOK_ASK_PREFIX, PLAYBOOK_DECISION_PREFIX], only("learning", "/learning?tab=playbooks"), told("Learning base", "A playbook draft is submitted or decided", "The VP of Brand (the CMO for the VP's own drafts), then the drafter")),
    /* WF-007. A store request or store checklist waiting on a decision opens Approvals; the
       requester's notices open Planning > Intake, the Store Manager's its checklists. */
    row([STORE_ASK_PREFIX, CHECKLIST_ASK_PREFIX], only("approvals", "/approvals"), told("Planning & resources", "A store request or store checklist waits on a decision", "The Store Marketing Manager or the Trade Events Manager")),
    row(STORE_TOLD_PREFIX, first(["planning", "/planning?tab=intake"], ["approvals", "/approvals"]), told("Planning & resources", "A store request is decided or sent back", "The requester (Local Promotions Coordinator or Event Executive)")),
    row(CHECKLIST_TOLD_PREFIX, only("execution", "/execution?tab=store"), told("Campaign execution", "A store checklist is decided", "The Store Manager")),
    /* WF-007 steps 6 and 7. Codes and mapped retail rows open their connector tab; a failed
       feed opens the connector for its owner and the feed list for whoever waits on it. */
    row(CODE_NOTICE_PREFIX, only("connectors", "/connectors?tab=codes"), told("Channel connectors", "A promo code is issued", "The campaign owner")),
    row(RETAIL_MAP_NOTICE_PREFIX, only("connectors", "/connectors?tab=retail"), told("Channel connectors", "A retail media row is mapped, or the portal reconnects", "The Campaign Manager")),
    row(FEED_NOTICE_PREFIX, first(["integrations", (n) => `/integrations?connector=${n.subjectId}`], ["commerce", "/commerce?tab=feeds"]), told("Integrations", "A feed fails or recovers", "The connector owner and whoever waits on the feed")),
    /* PLAN-011 and PLAN-013: a plan change to review, decide, apply or read opens the annual plan. */
    row(CHANGE_NOTICE_PREFIX, only("planning", "/planning?tab=plan"), told("Planning & resources", "A plan change request is sent, decided or applied", "The CMO; then the requester and the Marketing Finance Analyst")),
    /* SCORE-008: a tile waiting on the CMO, published, approved or declined opens the Tiles tab. */
    row("NTF-SCT-", only("scorecard", "/scorecard?tab=tiles"), told("Scorecard", "A tile with a judgement figure is sent, published or decided", "The CMO and the Performance Marketing Analyst")),
    row("NTF-CON-", open("integrations", (n) => `/integrations?connector=${n.subjectId}`), told("Integrations", "A connector passes its failure threshold", "The connector owner")),
    /* XC-001, INTEG-001: a decided mapping or schedule change opens the change control of its connector. */
    row(CHANGE_DECIDED_NOTICE_PREFIX, open("integrations", (n) => `/integrations?tab=changes&connector=${n.subjectId}`), told("Integrations", "A connector change is approved and deployed, or rejected", "The person who raised the change")),
    /* XC-001, AIC-001 to AIC-005: governance of the assistant's sources and outputs. */
    row(AI_SOURCE_NOTICE_PREFIX, open("aicontext", "/ai-context?tab=sources"), told("AI context", "A source listing or removal is decided, or a removal waits on its second approver", "The person who asked; for a removal still waiting, the approver role yet to sign")),
    row(AI_OUTPUT_NOTICE_PREFIX, open("aicontext", "/ai-context?tab=review"), told("AI context", "An assistant output is approved or rejected", "The person who asked for the output")),
    /* XC-001, FR-3.1.02 and FR-3.1.06: market decisions open the tab they were made on. */
    row(SIZING_NOTICE_PREFIX, only("market", "/market?tab=sizing"), told("Market intelligence", "A market sizing is approved and its summary locked", "The person who submitted the sizing")),
    row(PROPOSAL_NOTICE_PREFIX, only("market", "/market?tab=refinement"), told("Market intelligence", "A proposed market figure is approved or rejected", "The person who proposed it")),
    /* WF-004: an asset waiting on a decision opens where it is decided; a rights warning
       opens where retirements are planned. Anyone else opens the asset in the library. */
    row(ASSET_REQUEST_PREFIX, open("dam", "/dam?tab=approval"), told("Asset operations", "An asset waits on a decision", "The next reviewer (Creative Lead, then VP of Brand)")),
    row(ASSET_RIGHTS_PREFIX, open("dam", "/dam?tab=retirement"), told("Asset operations", "An asset's rights are about to lapse", "The asset owner and the brand's Brand Manager")),
    /* DAM-007: an uploader's request to retire opens the retirements, where the DAM manager retires. */
    row(ASSET_RETIRE_ASK_PREFIX, open("dam", "/dam?tab=retirement"), told("Asset operations", "An uploader asks to retire an asset", "The DAM manager")),
    /* EXP-001. A stop, or a request to stop, opens the test on the live monitor. */
    row(STOP_NOTICE_PREFIX, only("experiments", (n) => `/experiments?tab=monitor&test=${n.subjectId}`), told("Experiments", "A test is stopped, or a stop is asked for", "The test owner, the CMO and the brand's Brand Manager")),
    /* GOV-004: a nudge or a waiver request opens the approval it is about. */
    row(`${NUDGE_PREFIX}EXE-`, only("execution", "/execution?tab=approvals"), told("Campaign execution", "An execution approval is nudged", "The approver it waits on")),
    row([NUDGE_PREFIX, WAIVER_NOTICE_PREFIX], only("approvals", (n) => `/approvals?focus=${n.subjectId}`), told("Approvals", "An approval is nudged, or a waiver is requested", "The approver it waits on")),
    /* CONN-008: a paused or resumed code opens the codes list; anyone else opens its campaign. */
    row(CODE_PAUSE_PREFIX, open("connectors", "/connectors?tab=codes"), told("Channel connectors", "A promo code is paused or resumed", "The code owner and the campaign owner")),
    /* XC-001: hand-offs whose bell item opens the record's own page (the entity routes below).
       Listed here so the "Who gets told" table covers them; they answer nothing themselves. */
    row(ASSET_DECISION_PREFIX, onRecord, told("Asset operations", "An asset is approved or sent back", "The uploader and the campaign owner")),
    row(ASSET_IN_USE_PREFIX, onRecord, told("Asset library", "An asset is archived or marked in use", "The brand owner, the campaign owner and, for crisis assets, the Corporate Communications Lead")),
    row(IDEA_CAMPAIGN_PREFIX, onRecord, told("Ideation hub", "An idea is promoted to a campaign", "The campaign owner and the idea's submitter")),
    row([COMMS_REVIEW_ASK_PREFIX, COMMS_REVIEW_DECIDED_PREFIX], onRecord, told("Communications", "A communication is sent for review, or decided", "The reviewer; then the communication's owner")),
    row(ESCALATION_FOLLOW_UP_PREFIX, onRecord, told("Approval governance", "An escalated approval is still waiting", "The person it was escalated to and the item's owner")),
    /* Report R05, R64: a price change waiting or decided opens where it was raised: the
       marketplace catalogue, or the price list on Company data's Sales tab. */
    row(PRICE_NOTICE_PREFIX, (n, ctx) =>
      priceNoticeOpensCatalogue(n.id)
        ? only("commerce", "/commerce?tab=catalogue")(n, ctx)
        : only("companydata", "/company-data?dept=sales-commercial")(n, ctx),
      told("Marketplace catalogue and Company data", "A price, pack or SKU change waits or is decided", "The VP of Brand (the CMO for the VP's own); then the person who raised it")),
    /* U-50: a naming request waiting on Legal, or an approved name, opens the naming list. */
    row(NAMING_NOTICE_PREFIX, only("architecture", "/architecture?tab=naming"), told("Brand architecture", "A naming request waits on Legal, or a name is approved", "Legal; then the requester")),
  ];
}

/** The routing table, top row first. */
export function noticeRoutes(): readonly NoticeRoute[] {
  return (table ??= buildRoutes());
}

/** XC-001. One line of the read-only "Who gets told" table on Administration. */
export interface WhoGetsToldLine extends Told {
  /** The bell item ids the line covers. */
  prefixes: readonly string[];
}

/**
 * XC-001. The "Who gets told" table, read from the routing table itself, so the table on
 * screen and the routes the bell follows cannot drift apart. The my-access row is the same
 * event as the access rows above it, seen from a reader without Roles & access, so it is
 * listed once.
 */
export function whoGetsTold(): WhoGetsToldLine[] {
  const seen = new Set<string>();
  const lines: WhoGetsToldLine[] = [];
  for (const r of noticeRoutes()) {
    if (!r.told) continue;
    const key = `${r.told.page}|${r.told.event}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push({ ...r.told, prefixes: r.prefix });
  }
  return lines;
}

/** Where an item opens when no prefix row took it: the page of the record it is about. */
const ENTITY_ROUTES: Partial<Record<EntityName, Answer>> = {
  Strategy: only("strategy", "/strategy"),
  /* GOV-001, XC-RESTRICT: a war-room member opens their own incident. */
  CrisisIncident: (n, ctx) =>
    ctx.seatedIds.has(n.subjectId) ? `/governance?incident=${n.subjectId}` : only("governance", "/governance")(n, ctx),
  /* U-34: the inbox focuses the approval, so a decided or expired one says so and offers its record. */
  Approval: (n) => `/approvals?focus=${n.subjectId}`,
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
