/**
 * Command center — flagship dashboard.
 * Every number derives from selectors over the live DB (frozen seed + runtime
 * DataStore mutations via useLiveDB); the whole page re-derives when the
 * topbar scope (brand / BU / region) changes or a collection is mutated.
 */

import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { BAR_LABEL } from "@/components/platform/chartKit";
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Bot,
  CalendarDays,
  CheckSquare,
  ChevronRight,
  Clock,
  Compass,
  Eye,
  FileText,
  Image as ImageIcon,
  ListChecks,
  Megaphone,
  MousePointerClick,
  PieChart as PieChartIcon,
  ScrollText,
  ShieldAlert,
  ShoppingCart,
  TrendingUp,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { cardIconFor } from "@/components/platform/cardIcon";
import { IconBadge } from "@/components/platform/IconBadge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { BrandHealthSummary } from "@/components/guardrails/BrandHealthSummary";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { PageSkeleton } from "@/components/marcomm/PageSkeleton";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { BlockerLine } from "@/components/marcomm/BlockerLine";
import { OriginChip, proposedRowClass } from "@/components/marcomm/OriginChip";
import { agencyBlockerView, blockerFor, type BlockerInfo } from "@/data/selectors/blockerSelectors";
import { originOf } from "@/data/selectors/originSelectors";
import { runsForRecord } from "@/data/selectors/agentRunSelectors";

import { useHeldCollection, useLiveDB } from "@/data/useLiveDB";
import { ownedWork, ownedWorkLine } from "@/data/selectors/ownedWork";
import { EXECUTION_COLLECTIONS, campaignHealthOf, getExecutionSeed, isClosedStatus, recordOf, type ExecutionRecord, type ExecutionTask } from "@/data/enterprise/execution";
import { BRIEF_COLLECTIONS, getCreativeSeed, type CreativeBrief } from "@/data/enterprise/creative";
import { getAccountsSeed, type AccountPlan } from "@/data/enterprise/accounts";
import { plansWithAccountOwner } from "@/data/enterprise/access";
import { fmtDateShort } from "@/lib/format";
import { useBudgetBook } from "@/components/finance/useBudgetBook";
import { useOpenApprovals } from "@/components/approvals/useOpenApprovals";
import { subjectTitleOf } from "@/data/enterprise/approvalGov";
import { approvalCountsLine } from "@/data/selectors/approvalCounts";
import { campaignBurn, reasonsWithBookBurn, scopeTotal, type BookScope } from "@/data/enterprise/budgetBook";
import { canSeeBudgetLine } from "@/lib/budgetAccess";
import { scopeLabelOf } from "@/data/enterprise/scopeLabel";
import { fmtCurrency } from "@/lib/format";
import {
  atRiskCampaigns,
  campaignHealth,
  campaignKpiIds,
  campaignsInScope,
  channelMix,
  kpiAttainment,
  kpiSummary,
  totalReachText,
  metricSeries,
  pipelineByStatus,
  TODAY,
  upcomingActivities,
  type Rag,
  type Scope,
} from "@/data/selectors";
import type {
  AgentRun,
  CampaignActivity,
  CrisisIncident,
  EntityName,
  SeedDB,
} from "@/data/types";
import { aiService } from "@/services/ai";
import { CHART_MUTED, CHART_PRIMARY, CHART_SERIES } from "@/lib/chartPalette";
import { agencyScopeForRole } from "@/lib/agencyScope";
import { NAV_LABELS } from "@/lib/navLabels";
import { RIGHT_LABELS, orgCodesOn, orgRoleOf, type RightCode } from "@/lib/orgRoles";
import { canSeeNav, routeOfNav, useRole, type AppRole, type NavKey } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */

const compactNumber = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

const wholeNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

const shortDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

function formatDate(iso: string): string {
  return shortDate.format(new Date(iso));
}

/** 'Aug 13, 11:55 UTC' — run timestamps carry a time, and the time matters. */
const shortDateTime = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "UTC",
});

function formatDateTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return `${shortDateTime.format(parsed)} UTC`;
}

function formatPct(value: number, digits = 1): string {
  return `${value.toFixed(digits)}%`;
}

/* ------------------------------------------------------------------ */
/* Chart palette — the platform series colours, blue first             */
/* ------------------------------------------------------------------ */

const PRIMARY = CHART_PRIMARY;
const MUTED = CHART_MUTED;

/** Donut slices: the shared series in their fixed order, then grey for the rest. */
const DONUT_COLORS = [...CHART_SERIES, MUTED];

/** Card header laid out as title and description on the left, a count chip on the right. */
const CARD_HEAD = "flex flex-row items-start justify-between gap-3 space-y-0 pb-2";
/** The platform grid header: a light grey row in small grey text. */
const GRID_HEAD = "bg-muted/50 hover:bg-muted/50 [&>th]:h-9 [&>th]:text-xs";

const CHART_TOOLTIP_STYLE = {
  backgroundColor: "hsl(var(--popover))",
  border: "1px solid hsl(var(--border))",
  borderRadius: "0.5rem",
  fontSize: "12px",
  color: "hsl(var(--popover-foreground))",
} as const;

/* ------------------------------------------------------------------ */
/* RAG chip                                                            */
/* ------------------------------------------------------------------ */

const RAG_STYLES: Record<Rag, string> = {
  green: "border-emerald-600/20 bg-emerald-600/10 text-emerald-700 dark:text-emerald-400",
  amber: "border-amber-600/20 bg-amber-600/10 text-amber-700 dark:text-amber-400",
  red: "border-rose-600/20 bg-rose-600/10 text-rose-700 dark:text-rose-400",
};

const RAG_LABELS: Record<Rag, string> = {
  green: "On track",
  amber: "At risk",
  red: "Off track",
};

function RagChip({ rag }: { rag: Rag }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium",
        RAG_STYLES[rag],
      )}
    >
      {RAG_LABELS[rag]}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Executive digest (Executive / CMO only)                             */
/* ------------------------------------------------------------------ */

/** Severity sort for crisis incidents — most severe first. */
const SEVERITY_ORDER: Record<CrisisIncident["severity"], number> = {
  Critical: 0,
  High: 1,
  Medium: 2,
  Low: 3,
};

/** DASH-001: rows the My tasks card lists before it counts the rest. */
const MY_TASKS_SHOWN = 8;

function plural(count: number, noun: string, pluralForm?: string): string {
  return `${count} ${count === 1 ? noun : (pluralForm ?? `${noun}s`)}`;
}

interface AttentionRow {
  key: string;
  icon: LucideIcon;
  title: string;
  detail: string;
  to: string;
}

/* ------------------------------------------------------------------ */
/* Start here — role-specific first-run orientation                    */
/* ------------------------------------------------------------------ */

/**
 * A first-run pointer for each signed-in role: the few places in a broad nav
 * that role actually starts from. Every `to` is a route declared in App.tsx,
 * and every entry carries the nav key that guards it so the list is filtered
 * through the same RBAC rule the sidebar uses — a role is never pointed at a
 * page it cannot open. Nothing here is derived from data, so nothing here
 * claims a count.
 */
interface StartHereAction {
  to: string;
  navKey: NavKey;
  label: string;
  detail: string;
}

const START_HERE: Partial<Record<AppRole, readonly StartHereAction[]>> = {
  CMO: [
    { to: "/reports", navKey: "reports", label: "Board pack", detail: "The roll-up you present from" },
    { to: "/performance", navKey: "performance", label: "Performance", detail: "KPI attainment against target" },
    { to: "/budget", navKey: "budget", label: "Budget", detail: "Committed versus planned spend" },
    { to: "/approvals", navKey: "approvals", label: "Approvals", detail: "Decisions queued in your name" },
  ],
  "Campaign Manager": [
    { to: "/campaigns", navKey: "campaigns", label: "Campaigns", detail: "Your pipeline, stage by stage" },
    { to: "/calendar", navKey: "calendar", label: "Calendar", detail: "What runs, and when" },
    { to: "/approvals", navKey: "approvals", label: "Approvals", detail: "What is holding a launch up" },
    { to: "/budget", navKey: "budget", label: "Budget", detail: "Spend against each campaign" },
  ],
  "Corporate Comms Manager": [
    { to: "/communications", navKey: "communications", label: "Communications", detail: "Outbound comms and their status" },
    { to: "/pr", navKey: "pr", label: "PR & media", detail: "Media contacts and coverage" },
    { to: "/governance", navKey: "governance", label: "Governance & crisis", detail: "Open incidents and playbooks" },
    { to: "/reports", navKey: "reports", label: "Board pack", detail: "The narrative for leadership" },
  ],
  "Content Manager": [
    { to: "/content", navKey: "content", label: "Content studio", detail: "Drafts, versions and localisation" },
    { to: "/assets", navKey: "assets", label: "Asset library", detail: "Approved assets and their rights" },
    { to: "/approvals", navKey: "approvals", label: "Approvals", detail: "Content awaiting review" },
    { to: "/rulebook", navKey: "rulebook", label: "Brand rulebook", detail: "Rules your drafts are checked against" },
  ],
  "Brand Manager": [
    { to: "/rulebook", navKey: "rulebook", label: "Brand rulebook", detail: "Voice, claims and visual rules" },
    { to: "/assets", navKey: "assets", label: "Asset library", detail: "What is on-brand and in date" },
    { to: "/approvals", navKey: "approvals", label: "Approvals", detail: "Brand checks awaiting review" },
    { to: "/performance", navKey: "performance", label: "Performance", detail: "How the brand work landed" },
  ],
  "PR Manager": [
    { to: "/pr", navKey: "pr", label: "PR & media", detail: "Contacts, pitches and coverage" },
    { to: "/communications", navKey: "communications", label: "Communications", detail: "Announcements in flight" },
    { to: "/calendar", navKey: "calendar", label: "Calendar", detail: "Embargo and announcement dates" },
    { to: "/journeys", navKey: "journeys", label: "Journeys & channels", detail: "Where each message goes out" },
  ],
  "Internal Comms Manager": [
    { to: "/internal", navKey: "internal", label: "Internal comms", detail: "Employee announcements and reach" },
    { to: "/journeys", navKey: "journeys", label: "Journeys & channels", detail: "Internal channels and sequences" },
    { to: "/audiences", navKey: "audiences", label: "Audiences & personas", detail: "Who each message reaches" },
    { to: "/calendar", navKey: "calendar", label: "Calendar", detail: "Scheduled internal moments" },
  ],
  "Legal/Compliance Reviewer": [
    { to: "/approvals", navKey: "approvals", label: "Approvals", detail: "Items awaiting your review" },
    { to: "/governance", navKey: "governance", label: "Governance & crisis", detail: "Policies, incidents and audit trail" },
    { to: "/rulebook", navKey: "rulebook", label: "Brand rulebook", detail: "Claims and mandatory disclosures" },
    { to: "/audiences", navKey: "audiences", label: "Audiences & personas", detail: "Consent posture and suppression list" },
  ],
  Executive: [
    { to: "/reports", navKey: "reports", label: "Board pack", detail: "The quarter in one place" },
    { to: "/performance", navKey: "performance", label: "Performance", detail: "KPI attainment against target" },
    { to: "/campaigns", navKey: "campaigns", label: "Campaigns", detail: "What is live right now" },
    { to: "/lifecycle", navKey: "lifecycle", label: "Brand to Demand", detail: "How the operating model fits together" },
  ],
  "Agency User": [
    { to: "/campaigns", navKey: "campaigns", label: "Campaigns", detail: "The campaigns assigned to your agency" },
    { to: "/content", navKey: "content", label: "Content studio", detail: "Drafts you are producing" },
    { to: "/assets", navKey: "assets", label: "Asset library", detail: "Assets your content uses" },
    { to: "/calendar", navKey: "calendar", label: "Calendar", detail: "Delivery dates you are working to" },
  ],
  "Platform Admin": [
    { to: "/admin", navKey: "admin", label: "Administration", detail: "Roles, workspace and integrations" },
    { to: "/agents", navKey: "agents", label: "Agent catalogue", detail: "Which agents run at which stage" },
    { to: "/graph", navKey: "graph", label: "Graph explorer", detail: "How every record links up" },
    { to: "/lifecycle", navKey: "lifecycle", label: "Brand to Demand", detail: "The whole lifecycle, with live counts" },
  ],
  "Sales Executive": [
    { to: "/accounts", navKey: "accounts", label: "My accounts", detail: "The accounts you own, and their plays" },
    { to: "/campaigns", navKey: "campaigns", label: "Campaigns", detail: "What marketing is running for your book" },
    { to: "/events", navKey: "events", label: "Events", detail: "Where to meet your accounts" },
    { to: "/market", navKey: "market", label: "Market", detail: "Competitor moves worth raising" },
  ],
  "Account Executive": [
    { to: "/accounts", navKey: "accounts", label: "My accounts", detail: "The accounts you own, and their plays" },
    { to: "/automation", navKey: "automation", label: "Lead handling", detail: "Leads routed to you and their response times" },
    { to: "/events", navKey: "events", label: "Events", detail: "Where to meet your accounts" },
    { to: "/content", navKey: "content", label: "Content studio", detail: "Approved material to share" },
  ],
  "Regional Marketing Lead": [
    { to: "/campaigns", navKey: "campaigns", label: "Campaigns", detail: "What is running in your region" },
    { to: "/planning", navKey: "planning", label: "Planning", detail: "Requests and the regional plan" },
    { to: "/localization", navKey: "localization", label: "Localization", detail: "What is being adapted for your markets" },
    { to: "/performance", navKey: "performance", label: "Performance", detail: "How your region is doing" },
  ],
  "Trade Marketer": [
    { to: "/commerce", navKey: "commerce", label: "Commerce", detail: "Catalogue, retail feeds and sell-out" },
    { to: "/calendar", navKey: "calendar", label: "Calendar", detail: "Promotions and retail moments" },
    { to: "/assets", navKey: "assets", label: "Asset library", detail: "Approved trade and in-store assets" },
    { to: "/planning", navKey: "planning", label: "Planning", detail: "Trade requests and the plan" },
  ],
  "Field and Store Team": [
    { to: "/calendar", navKey: "calendar", label: "Calendar", detail: "What lands in store, and when" },
    { to: "/assets", navKey: "assets", label: "Asset library", detail: "Approved in-store material" },
    { to: "/events", navKey: "events", label: "Events", detail: "Local events you are supporting" },
    { to: "/campaigns", navKey: "campaigns", label: "Campaigns", detail: "What customers are seeing" },
  ],
  "Finance Analyst": [
    { to: "/finance", navKey: "finance", label: "Finance", detail: "Budget lines, forecast and reconciliation" },
    { to: "/budget", navKey: "budget", label: "Budget", detail: "Committed versus planned spend" },
    { to: "/attribution", navKey: "attribution", label: "Attribution", detail: "What the spend returned" },
    { to: "/programs", navKey: "programs", label: "Programs", detail: "Reviews and their allocations" },
  ],
  "Customer Success Manager": [
    { to: "/accounts", navKey: "accounts", label: "My accounts", detail: "The accounts you look after" },
    { to: "/customers", navKey: "customers", label: "Customers", detail: "Profiles and audiences, masked as your role requires" },
    { to: "/listening", navKey: "listening", label: "Listening", detail: "What customers are saying" },
    { to: "/communications", navKey: "communications", label: "Communications", detail: "What your customers have been told" },
  ],
};

/**
 * A role with no list of its own starts from what the organizational structure grants
 * it: the first modules its table names, with the rights held on each.
 */
function startHereFor(role: AppRole): readonly StartHereAction[] {
  const listed = START_HERE[role];
  if (listed) return listed;
  return (Object.keys(orgRoleOf(role)?.rights ?? {}) as NavKey[]).slice(0, 4).map((navKey) => ({
    to: routeOfNav(navKey),
    navKey,
    label: NAV_LABELS[navKey],
    detail: [...orgCodesOn(role, navKey)].map((code) => RIGHT_LABELS[code as RightCode]).join(", "),
  }));
}

/** Dismissal is per identity — each role gets its own orientation once. */
const startHereKey = (role: AppRole): string => `marcomm-start-here:${role}`;

function readStartHereDismissed(role: AppRole): boolean {
  try {
    return localStorage.getItem(startHereKey(role)) === "dismissed";
  } catch {
    // Storage unavailable — show it for the session rather than swallow it.
    return false;
  }
}

function writeStartHereDismissed(role: AppRole): void {
  try {
    localStorage.setItem(startHereKey(role), "dismissed");
  } catch {
    // Storage unavailable — the dismissal still holds for this session.
  }
}

/* ------------------------------------------------------------------ */
/* Blockers                                                            */
/* ------------------------------------------------------------------ */

/**
 * Named blocker for a blocked activity.
 *
 * blockerSelectors can only date a state it can find a record for, and campaign
 * activities are not among the record types it dates — a status-only blocker for
 * one would render "blocked · 0 days", where the 0 is an artefact rather than a
 * derived age and the reason repeats the badge beside it. So an activity only
 * gets a blocker line when it resolves to a real pending approval, which carries
 * an owner, a genuine age and an SLA position.
 */
function activityBlocker(db: SeedDB, activity: CampaignActivity) {
  const info = blockerFor(db, "CampaignActivity", activity.id, activity.status);
  return info?.approvalId ? info : null;
}

/* ------------------------------------------------------------------ */
/* Agent activity queue                                                */
/* ------------------------------------------------------------------ */

/**
 * The agent queue: what is executing, what an agent produced that is now
 * waiting on the signed-in person, and what failed.
 *
 * Every row is one `AgentRun` from the ledger or one approval whose subject
 * `originOf` reports as agent-produced. Nothing here is summarised or scored —
 * a failed run shows the error string the run actually recorded, in full.
 */

/** Roles allowed to read Restricted communication subjects — mirrors GraphExplorer. */
const RESTRICTED_VIEWERS: readonly AppRole[] = [
  "Corporate Comms Manager",
  "CMO",
  "Executive",
  "Platform Admin",
];

const MASKED_SUBJECT = "Restricted communication";

/** The collection a run's subject or product lives in, where the app holds one. */
function rowsFor(db: SeedDB, entity: string): { id: string }[] | null {
  switch (entity) {
    case "Campaign": return db.campaigns;
    case "CampaignActivity": return db.campaignActivities;
    case "Brief": return db.briefs;
    case "Communication": return db.communications;
    case "ChannelExecution": return db.channelExecutions;
    case "Content": return db.contents;
    case "ContentVersion": return db.contentVersions;
    case "Asset": return db.assets;
    case "Idea": return db.ideas;
    case "Approval": return db.approvals;
    case "Brand": return db.brands;
    case "Competitor": return db.competitors;
    case "CrisisIncident": return db.crisisIncidents;
    case "Journey": return db.journeys;
    case "KPI": return db.kpis;
    case "MetricResult": return db.metricResults;
    default: return null;
  }
}

/**
 * Readable name of the record a run touched. A content version reads through
 * its content item, a restricted communication is masked for roles that may not
 * read it, and anything with no title field falls back to its id — which is a
 * real handle a user can search on, not a placeholder.
 */
function recordLabel(
  db: SeedDB,
  entity: string,
  id: string,
  canReadRestricted: boolean,
): string {
  if (entity === "ContentVersion") {
    const version = db.contentVersions.find((v) => v.id === id);
    if (version) {
      const content = db.contents.find((c) => c.id === version.contentId);
      return `${content?.title ?? version.contentId} ${version.versionNumber}`;
    }
  }
  if (entity === "Communication") {
    const comm = db.communications.find((c) => c.id === id);
    if (comm) {
      return comm.classification === "Restricted" && !canReadRestricted
        ? MASKED_SUBJECT
        : comm.subject;
    }
  }
  if (entity === "ChannelExecution") {
    const execution = db.channelExecutions.find((e) => e.id === id);
    const comm = execution && db.communications.find((c) => c.id === execution.communicationId);
    const channel = execution && db.channels.find((c) => c.id === execution.channelId);
    if (execution) {
      const subject =
        comm && (comm.classification !== "Restricted" || canReadRestricted)
          ? comm.subject
          : (comm ? MASKED_SUBJECT : execution.id);
      return channel ? `${subject} · ${channel.name}` : subject;
    }
  }

  const row = rowsFor(db, entity)?.find((r) => r.id === id) as
    | Record<string, unknown>
    | undefined;
  if (!row) return id;
  for (const key of ["title", "name", "subject", "filename", "headline"]) {
    const value = row[key];
    if (typeof value === "string" && value.length > 0) return value;
  }
  return id;
}

/**
 * Where a user goes to act on the record a run touched, or null when the app
 * has no route for it or the signed-in role cannot open the surface it lives
 * on. A row without a route still names the record — it just does not pretend
 * to be a door.
 */
function recordRoute(db: SeedDB, entity: string, id: string, role: AppRole): string | null {
  const gate = (navKey: NavKey, to: string): string | null =>
    canSeeNav(role, navKey) ? to : null;

  switch (entity) {
    case "Campaign": return gate("campaigns", `/campaigns/${id}`);
    case "CampaignActivity": return gate("campaigns", "/campaigns");
    case "Brief": {
      const brief = db.briefs.find((b) => b.id === id);
      return brief ? gate("campaigns", `/campaigns/${brief.campaignId}`) : gate("campaigns", "/campaigns");
    }
    case "Content": return gate("content", `/content/${id}`);
    case "ContentVersion": {
      const version = db.contentVersions.find((v) => v.id === id);
      return version ? gate("content", `/content/${version.contentId}`) : null;
    }
    case "Communication": return gate("communications", "/communications");
    case "ChannelExecution": return gate("governance", "/governance");
    case "CrisisIncident": return gate("governance", "/governance");
    case "Asset": return gate("assets", "/assets");
    case "Idea": return gate("ideas", "/ideas");
    case "Approval": return gate("approvals", `/approvals?focus=${id}`);
    case "Brand": return gate("rulebook", "/rulebook");
    case "Competitor": return gate("market", "/market");
    case "Journey": return gate("journeys", "/journeys");
    case "KPI":
    case "MetricResult":
      return gate("performance", "/performance");
    default: return null;
  }
}

/**
 * Wall-clock time since an ISO timestamp, as "4d 6h" / "2h 15m" / "8m".
 *
 * Measured against the viewer's own clock, which is the only honest reading of
 * "how long has this been running": the ledger records when the run started and
 * nothing has since recorded it finishing. When the viewer's clock sits before
 * the recorded start there is no elapsed time to state, so this returns null
 * and the row shows the start time alone rather than a negative duration.
 */
/** Newest first. ISO 8601 timestamps sort correctly as plain strings. */
function byStartedAtDesc(a: AgentRun, b: AgentRun): number {
  if (a.startedAt === b.startedAt) return 0;
  return a.startedAt < b.startedAt ? 1 : -1;
}

function elapsedSince(iso: string, nowMs: number): string | null {
  const started = Date.parse(iso);
  if (Number.isNaN(started)) return null;
  const ms = nowMs - started;
  if (ms < 0) return null;
  const minutes = Math.floor(ms / 60000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function CommandCenter() {
  return (
    <ErrorBoundary>
      <CommandCenterContent />
    </ErrorBoundary>
  );
}

function CommandCenterContent() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), 300);
    return () => window.clearTimeout(timer);
  }, []);

  const { role } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();

  const db = useLiveDB();

  /* ---- Role orientation (item 19) ---- */

  const [startHereHidden, setStartHereHidden] = useState(() => readStartHereDismissed(role));
  // Signing in as another identity is a different orientation with its own
  // dismissal, and the picker can change the role without remounting.
  useEffect(() => {
    setStartHereHidden(readStartHereDismissed(role));
  }, [role]);

  const startHere = useMemo(
    () => startHereFor(role).filter((action) => canSeeNav(role, action.navKey)),
    [role],
  );

  const dismissStartHere = (): void => {
    writeStartHereDismissed(role);
    setStartHereHidden(true);
  };

  const scope = useMemo<Scope>(
    () => ({ brandId, businessUnitId, regionId }),
    [brandId, businessUnitId, regionId],
  );

  /** The seeded stakeholder identity for the signed-in role. */
  const currentStakeholder = useMemo(
    () => db.stakeholders.find((s) => s.role === role),
    [db, role],
  );

  // Agency users are hard-scoped to their agency's assigned records and have
  // no Budget/KPI visibility (blueprint) — rows below filter to these sets,
  // and the KPI strip is replaced with a scoped-down tile row.
  const agencyScope = useMemo(() => agencyScopeForRole(db, role), [db, role]);
  /* DASH-003: an agency reads its own deliverables' stage in neutral form, with no
     approver's name, SLA breach or sign-off, and no link into the client's inbox. */
  const shownBlocker = (blocker: BlockerInfo | null): BlockerInfo | null =>
    agencyScope ? agencyBlockerView(blocker) : blocker;

  /* XC-007 / BUDG-001: budget utilization reads the one budget book, the same
     finance lines after moves as /finance and /budget, so the three agree. */
  const budgetBookEnv = useBudgetBook();
  const bookTotal = useMemo(() => {
    const scoped: BookScope = { ...scope, ...budgetBookEnv.limits };
    const units = db.businessUnits
      .filter((bu) => !scope.businessUnitId || bu.id === scope.businessUnitId)
      .map((bu) => bu.id);
    return scopeTotal(budgetBookEnv.book, scoped, units);
  }, [db.businessUnits, scope, budgetBookEnv.book, budgetBookEnv.limits]);
  const summary = useMemo(
    () => ({ ...kpiSummary(db, scope), budgetUtilizationPct: bookTotal.utilization * 100 }),
    [db, scope, bookTotal],
  );
  const reach = totalReachText(summary);

  const pipeline = useMemo(() => {
    if (agencyScope) {
      // Re-derive the pipeline over the agency's assigned campaigns only.
      const counts = new Map<string, number>();
      for (const c of campaignsInScope(db, scope)) {
        if (!agencyScope.campaignIds.has(c.id)) continue;
        counts.set(c.status, (counts.get(c.status) ?? 0) + 1);
      }
      return [...counts.entries()].map(([status, count]) => ({ status, count }));
    }
    const counts = pipelineByStatus(db, scope);
    // Drop zero rows so the chart reads the same for every role — the agency
    // branch above already only emits statuses that actually occur.
    return (Object.entries(counts) as [string, number][])
      .filter(([, count]) => count > 0)
      .map(([status, count]) => ({ status, count }));
  }, [db, scope, agencyScope]);
  const pipelineTotal = useMemo(
    () => pipeline.reduce((sum, row) => sum + row.count, 0),
    [pipeline],
  );

  const mix = useMemo(() => channelMix(db, scope), [db, scope]);
  /** What the donut's shares are shares of: shown in the centre of the ring. */
  const mixVolume = mix.reduce((sum, slice) => sum + slice.value, 0);

  /* XC-007: one count of approvals, read the way the Approvals inbox reads it: what
     waits on this person (including escalations to them and campaign-asset approvals)
     and what is open on the brands they may see. */
  const { counts: approvalCounts } = useOpenApprovals(currentStakeholder?.id);
  const approvals = useMemo(
    () =>
      approvalCounts.waitingOnYou.flatMap((item) =>
        item.approval ? [{ approval: item.approval, subjectTitle: subjectTitleOf(item.subjectEntity, item.subjectId, db) }] : [],
      ),
    [approvalCounts, db],
  );
  /** Campaign-asset approvals raised on /execution that wait on this person. */
  const assetApprovalsWaiting = useMemo(
    () => approvalCounts.waitingOnYou.filter((item) => item.source === "Execution"),
    [approvalCounts],
  );
  const waitingCount = approvalCounts.waitingOnYou.length;

  const upcoming = useMemo(
    () =>
      upcomingActivities(db, scope, 14).filter(
        (a) => !agencyScope || agencyScope.activityIds.has(a.id),
      ),
    [db, scope, agencyScope],
  );

  /* XC-007: an at-risk campaign's budget-burn reason quotes the book's committed money
     (purchase orders + media bookings over the line after moves), as the campaign page
     does. The rating is the health rule's. Money only for a reader who may see budgets. */
  const showBudgetMoney = canSeeBudgetLine(role);
  /* DASH-002: the execution health rule that raises the late alert (a milestone past its
     date) also puts the campaign on this card, with the milestone it missed. */
  const executionRecords = useHeldCollection<ExecutionRecord>(EXECUTION_COLLECTIONS.records, getExecutionSeed().records);
  const lateReasons = useMemo(() => {
    const late = new Map<string, string[]>();
    for (const campaign of campaignsInScope(db, scope)) {
      if (isClosedStatus(campaign.status)) continue;
      const record = recordOf(campaign.id, executionRecords.records);
      if (campaignHealthOf(campaign, record, [], TODAY).status !== "Late") continue;
      const missed = record.milestones
        .filter((m) => !m.reachedOn && m.dueOn < TODAY)
        .map((m) => `Late: ${m.name.charAt(0).toLowerCase()}${m.name.slice(1)} ${fmtDateShort(m.dueOn)} missed`);
      late.set(campaign.id, missed.length > 0 ? missed : [`Late: still live after its end date of ${fmtDateShort(campaign.endDate)}`]);
    }
    return late;
  }, [db, scope, executionRecords.records]);
  const atRisk = useMemo(() => {
    const rated = atRiskCampaigns(db, scope);
    const ratedIds = new Set(rated.map(({ campaign }) => campaign.id));
    const lateOnly = campaignsInScope(db, scope)
      .filter((campaign) => lateReasons.has(campaign.id) && !ratedIds.has(campaign.id))
      .flatMap((campaign) => {
        const health = campaignHealth(db, campaign.id);
        return health ? [{ campaign, health: { ...health, rag: "amber" as const } }] : [];
      });
    const rows = [...rated, ...lateOnly].map(({ campaign, health }) => ({
      campaign,
      health: {
        ...health,
        reasons: [
          ...(lateReasons.get(campaign.id) ?? []),
          ...reasonsWithBookBurn(
            health.reasons,
            campaignBurn(budgetBookEnv.book, campaign.id),
            health.scheduleProgress,
            showBudgetMoney ? fmtCurrency : null,
          ),
        ],
      },
    }));
    if (!agencyScope) return rows;
    // Assigned campaigns only, with budget/KPI reasons stripped (no budget or
    // KPI visibility for agency users) — the RAG label stands in when every
    // reason was budget/KPI-derived.
    return rows
      .filter(({ campaign }) => agencyScope.campaignIds.has(campaign.id))
      .map(({ campaign, health }) => ({
        campaign,
        health: {
          ...health,
          reasons: health.reasons.filter((r) => !/budget|kpi/i.test(r)),
        },
      }));
  }, [db, scope, agencyScope, budgetBookEnv.book, showBudgetMoney, lateReasons]);

  /* DASH-001: what this person owns besides approvals: sign-offs on their briefs, tasks
     assigned to them and account-plan milestones past their date on plans they own. */
  const execTasks = useHeldCollection<ExecutionTask>(EXECUTION_COLLECTIONS.tasks, getExecutionSeed().tasks);
  const ownedBriefs = useHeldCollection<CreativeBrief>(BRIEF_COLLECTIONS.briefs, getCreativeSeed().briefs);
  const accountPlans = useHeldCollection<AccountPlan>("accounts.plans", getAccountsSeed().plans);
  const myWork = useMemo(() => {
    const accounts = getAccountsSeed().accounts;
    return ownedWork(currentStakeholder?.id ?? "", {
      briefs: ownedBriefs.records,
      openApprovals: approvalCounts.openOnYourBrands,
      tasks: execTasks.records,
      plans: plansWithAccountOwner(accountPlans.records, accounts),
      accounts,
    }, TODAY);
  }, [currentStakeholder, ownedBriefs.records, approvalCounts, execTasks.records, accountPlans.records]);
  const myWorkLine = ownedWorkLine(myWork);

  const reachSeries = useMemo(() => metricSeries(db, "impressions", scope), [db, scope]);

  /* ---- Origin of the records waiting on me (item 1) ---- */

  /**
   * Origin of each queued approval's *subject* — the thing a person actually
   * reviews. Derived from provenance, so only records an agent genuinely
   * produced read as proposed.
   */
  const approvalOrigins = useMemo(
    () =>
      new Map(
        approvals.map(({ approval }) => [
          approval.id,
          originOf(db, approval.subjectEntity, approval.subjectId),
        ]),
      ),
    [db, approvals],
  );

  const proposedApprovalCount = useMemo(
    () => [...approvalOrigins.values()].filter((o) => o.origin === "agent").length,
    [approvalOrigins],
  );

  /* ---- Agent activity queue (item 7) ---- */

  const canReadRestricted = RESTRICTED_VIEWERS.includes(role);

  /**
   * Runs whose subject this identity is allowed to see. Agency users are
   * hard-scoped to their agency's assigned records, so a run against anything
   * outside that set is withheld entirely rather than shown as an unnamed row —
   * and a subject whose entity has no agency-scoped set is treated as not
   * theirs, because nothing here evidences that it is.
   */
  const visibleRuns = useMemo(() => {
    if (!agencyScope) return db.agentRuns;
    return db.agentRuns.filter((run) => {
      switch (run.subjectEntity) {
        case "Campaign":
          return agencyScope.campaignIds.has(run.subjectId);
        case "CampaignActivity":
          return agencyScope.activityIds.has(run.subjectId);
        case "Content":
          return agencyScope.contentIds.has(run.subjectId);
        case "ContentVersion": {
          const version = db.contentVersions.find((v) => v.id === run.subjectId);
          return version ? agencyScope.contentIds.has(version.contentId) : false;
        }
        case "Asset":
          return agencyScope.assetIds.has(run.subjectId);
        default:
          return false;
      }
    });
  }, [db, agencyScope]);

  const runningRuns = useMemo(
    () =>
      visibleRuns
        .filter((r) => r.status === "running" || r.status === "queued")
        .slice()
        .sort(byStartedAtDesc),
    [visibleRuns],
  );

  const failedRuns = useMemo(
    () => visibleRuns.filter((r) => r.status === "failed").slice().sort(byStartedAtDesc),
    [visibleRuns],
  );

  /** Runs that have finished — what an empty "in flight" group is measured against. */
  const finishedRunCount = useMemo(
    () => visibleRuns.filter((r) => r.status === "succeeded" || r.status === "failed").length,
    [visibleRuns],
  );

  /**
   * The approvals queued in this person's name whose subject an agent produced
   * and nobody has confirmed yet — the same `originOf` derivation the approvals
   * table uses, so the panel and the table can never disagree.
   */
  const proposedForReview = useMemo(
    () =>
      approvals.filter(
        ({ approval }) => approvalOrigins.get(approval.id)?.origin === "agent",
      ),
    [approvals, approvalOrigins],
  );

  /** Name of the agent that executed a run, from the seeded roster. */
  const agentName = (agentId: string): string =>
    db.marcomAgents.find((a) => a.id === agentId)?.name ?? agentId;

  /**
   * The agent that actually produced a record awaiting review, when the ledger
   * says so. Only a run that *produced* the record counts — a review run that
   * merely read it did not write it. Content is checked through its current
   * version, because that is the row an agent produces. No matching run leaves
   * this undefined and the chip falls back to the generator on the provenance.
   */
  const producingAgentName = (entity: EntityName, id: string): string | undefined => {
    const candidates: { entity: EntityName; id: string }[] = [{ entity, id }];
    if (entity === "Content") {
      const versionId = db.contents.find((c) => c.id === id)?.currentVersionId;
      if (versionId) candidates.push({ entity: "ContentVersion", id: versionId });
    }
    for (const candidate of candidates) {
      const run = runsForRecord(db, candidate.entity, candidate.id).find(
        (r) => r.producedEntity === candidate.entity && r.producedId === candidate.id,
      );
      if (run) return agentName(run.agentId);
    }
    return undefined;
  };

  /**
   * Read once per render rather than on a timer: rAF and interval work is
   * throttled in review browsers, and a duration that silently stops updating
   * is worse than one that is correct when the page renders.
   *
   * Measured against the demo clock, not the viewer's. Every run timestamp in
   * the ledger is authored relative to TODAY, so reading them against real time
   * made an in-flight run report "4d elapsed" the moment the demo sat unused
   * for a few days — and that number grows forever. Against the demo clock the
   * same run reads in hours, and it reads the same tomorrow.
   */
  const nowMs = Date.parse(`${TODAY}T23:59:59Z`);

  /* ---- Blocked activities behind an at-risk campaign (item 9) ---- */

  /** The activities behind each at-risk campaign's "N blocked activities" reason. */
  const blockedActivitiesByCampaign = useMemo(() => {
    const map = new Map<string, CampaignActivity[]>();
    for (const { campaign } of atRisk) {
      const blocked = db.campaignActivities.filter(
        (a) => a.campaignId === campaign.id && a.status === "Blocked",
      );
      if (blocked.length > 0) map.set(campaign.id, blocked);
    }
    return map;
  }, [db, atRisk]);

  /* ---- Preconditions the empty states report (item 8) ---- */

  /** Campaigns actually assessed for risk — agency users see their own only. */
  const assessedCampaigns = useMemo(
    () =>
      campaignsInScope(db, scope).filter(
        (c) => !agencyScope || agencyScope.campaignIds.has(c.id),
      ),
    [db, scope, agencyScope],
  );

  /** Open approvals on the reader's brands — what an empty personal queue is measured against. */
  const orgPendingApprovalCount = approvalCounts.openOnYourBrands.length;

  /**
   * The first in-scope activity beyond the 14-day strip. Nothing overlapping the
   * strip means every activity the 12-month window returns starts after it, so
   * the head of that list is the next one to run.
   */
  const nextActivityBeyondWindow = useMemo(() => {
    if (upcoming.length > 0) return null;
    return (
      upcomingActivities(db, scope, 365).filter(
        (a) => !agencyScope || agencyScope.activityIds.has(a.id),
      )[0] ?? null
    );
  }, [db, scope, agencyScope, upcoming]);

  /* ---- Executive digest (rendered for Executive / CMO only) ---- */

  /** A quick action wears the mark of the page it opens, from the same list the cards use. */
  const startIcon = (label: string) => {
    const Icon = cardIconFor(label);
    return <Icon />;
  };

  /* ---- Figures for the summary row ---- */

  /** Campaigns in scope at one status, read from the same rows as the pipeline chart. */
  const statusCount = (status: string): number =>
    pipeline.find((row) => row.status === status)?.count ?? 0;
  /** Of the approvals waiting on me, how many are past their due date. */
  const myOverdueCount = approvalCounts.waitingOnYouPastSla.length;
  const nextApprovalDue = approvalCounts.waitingOnYou[0]?.dueAt as string | undefined;
  const upcomingByStatus = (status: string): number =>
    upcoming.filter((a) => a.status === status).length;
  const ragCount = (rag: "red" | "amber"): number =>
    atRisk.filter(({ health }) => health.rag === rag).length;
  const blockedBehindRisk = [...blockedActivitiesByCampaign.values()].reduce(
    (sum, list) => sum + list.length,
    0,
  );

  const isExecutiveView = role === "Executive" || role === "CMO";

  const scopedCampaigns = useMemo(() => campaignsInScope(db, scope), [db, scope]);

  const liveCampaignCount = useMemo(
    () => scopedCampaigns.filter((c) => c.status === "Live").length,
    [scopedCampaigns],
  );

  /** Mean KPI attainment across every KPI attached to an in-scope campaign. */
  const attainmentMeanPct = useMemo(() => {
    const values = scopedCampaigns
      .flatMap((c) => campaignKpiIds(db, c.id).map((kpiId) => ({ kpiId, campaignId: c.id })))
      .map(({ kpiId, campaignId }) => kpiAttainment(db, kpiId, campaignId))
      .filter((a): a is NonNullable<ReturnType<typeof kpiAttainment>> => a !== null)
      .map((a) => a.attainment);
    if (values.length === 0) return null;
    return (values.reduce((s, v) => s + v, 0) / values.length) * 100;
  }, [db, scopedCampaigns]);

  /** Open approvals on the reader's brands past their SLA: the count Governance and the Board pack show. */
  const overdueApprovalCount = approvalCounts.pastSla.length;

  /** Active crisis incidents, most severe first (SeedDB always carries the collection). */
  const activeCrises = useMemo(
    () =>
      (db.crisisIncidents ?? [])
        .filter((c) => c.status === "Active")
        .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]),
    [db],
  );

  /** Deterministic 3-sentence narrative — sentence one comes from aiService.summarize. */
  const digestText = useMemo(() => {
    const campaignSentence = aiService.summarize(
      "Campaign",
      scopedCampaigns as unknown as Record<string, unknown>[],
    );

    const attainmentClause =
      attainmentMeanPct !== null
        ? `mean KPI attainment stands at ${formatPct(attainmentMeanPct, 0)}`
        : "KPI attainment is not yet reported";
    const performanceSentence = `${plural(liveCampaignCount, "campaign is", "campaigns are")} live, ${attainmentClause}, and budget utilization is at ${formatPct(summary.budgetUtilizationPct, 0)}.`;

    const approvalClause =
      overdueApprovalCount > 0
        ? `${plural(overdueApprovalCount, "pending approval")} past SLA`
        : "no pending approvals past SLA";
    const severityBreakdown = activeCrises
      .map((c) => c.severity)
      .reduce<Map<string, number>>((m, s) => m.set(s, (m.get(s) ?? 0) + 1), new Map());
    const crisisClause =
      activeCrises.length > 0
        ? `${plural(activeCrises.length, "active crisis incident")} (${[...severityBreakdown.entries()]
            .map(([severity, count]) => `${count} ${severity}`)
            .join(", ")})`
        : "no active crisis incidents";
    const riskSentence = `Risk watch, organization-wide: ${approvalClause} and ${crisisClause}.`;

    return `${campaignSentence} ${performanceSentence} ${riskSentence}`;
  }, [scopedCampaigns, liveCampaignCount, attainmentMeanPct, summary, overdueApprovalCount, activeCrises]);

  /**
   * Where a crisis incident row leads. Incidents are held on the governance
   * surface (the same target `recordRoute` uses), so a role that can open it
   * goes there; the board pack lists the active incidents too and is the
   * fallback for a role — an Executive — that governance is closed to.
   */
  const crisisRoute = canSeeNav(role, "governance") ? "/governance" : "/reports";

  /** Up to 3 deep-linked items: crises, then my overdue approvals, then at-risk campaigns. */
  const attentionRows = useMemo<AttentionRow[]>(() => {
    const rows: AttentionRow[] = [];
    for (const incident of activeCrises) {
      if (incident.severity !== "Critical" && incident.severity !== "High") continue;
      rows.push({
        key: incident.id,
        icon: ShieldAlert,
        title: incident.title,
        detail: `${incident.severity} crisis incident — declared ${formatDate(incident.declaredAt)}`,
        to: crisisRoute,
      });
    }
    for (const { approval, subjectTitle } of approvals) {
      if (!approvalCounts.waitingOnYouPastSla.some((item) => item.id === approval.id)) continue;
      rows.push({
        key: approval.id,
        icon: Clock,
        title: subjectTitle,
        detail: `Approval past SLA — was due ${formatDate(approval.slaDueAt)}`,
        to: `/approvals?focus=${approval.id}`,
      });
    }
    for (const { campaign, health } of atRisk) {
      rows.push({
        key: campaign.id,
        icon: AlertTriangle,
        title: campaign.name,
        detail: health.reasons[0] ?? RAG_LABELS[health.rag],
        to: `/campaigns/${campaign.id}`,
      });
    }
    return rows.slice(0, 3);
  }, [activeCrises, approvals, approvalCounts, atRisk, crisisRoute]);

  const campaignName = (campaignId: string): string =>
    db.campaigns.find((c) => c.id === campaignId)?.name ?? campaignId;

  const channelName = (channelId: string): string =>
    db.channels.find((c) => c.id === channelId)?.name ?? channelId;

  const stageName = (workflowStageId: string): string =>
    db.workflowStages.find((ws) => ws.id === workflowStageId)?.name ?? workflowStageId;

  if (!ready) return <PageSkeleton />;

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Command center"
        description={`Marketing and communications overview for ${db.org.name}`}
        actions={
          proposedApprovalCount > 0 ? (
            <Link
              to="/approvals"
              className="inline-flex items-center rounded-full border border-info/20 bg-info/10 px-2 py-0.5 text-xs font-medium text-info hover:underline"
            >
              {proposedApprovalCount} proposed awaiting review
            </Link>
          ) : undefined
        }
      />

      {/* KPI strip. It opens the page: the platform's pages lead with their
          headline numbers, then the work that needs attention, then charts
          and lists. Agency users get a scoped-down tile row instead (no
          budget or KPI visibility per blueprint) */}
      {agencyScope ? (
        <>
          <p className="text-xs text-muted-foreground">
            Showing records assigned to {agencyScope.agencyName ?? "your agency"}
          </p>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <KpiTile
              label="Assigned campaigns"
              value={wholeNumber.format(agencyScope.campaignIds.size)}
              icon={<Megaphone />}
              sub="Campaigns your agency executes on"
            />
            <KpiTile
              label="Assigned activities"
              value={wholeNumber.format(agencyScope.activityIds.size)}
              icon={<ListChecks />}
              sub="Activities owned by your agency"
            />
            <KpiTile
              label="Content items"
              value={wholeNumber.format(agencyScope.contentIds.size)}
              icon={<FileText />}
              sub="Content on assigned campaigns"
            />
            <KpiTile
              label="Assets"
              value={wholeNumber.format(agencyScope.assetIds.size)}
              icon={<ImageIcon />}
              sub="Assets embedded by assigned content"
            />
          </div>
        </>
      ) : (
        /* The CRM summary row: one tile for each thing the function runs, with
           the count that matters and the four figures that explain it. Every
           figure is counted from the same records as the lists further down,
           so a tile and its list cannot disagree. */
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="command-summary">
          <KpiTile
            label="Campaigns"
            value={wholeNumber.format(pipelineTotal)}
            icon={<Megaphone />}
            count={`${statusCount("Live")} live`}
            metrics={[
              { label: "Live", value: statusCount("Live"), tone: "success" },
              { label: "In approval", value: statusCount("In Approval"), tone: statusCount("In Approval") > 0 ? "warning" : undefined },
              { label: "At risk", value: atRisk.length, tone: atRisk.length > 0 ? "warning" : undefined, basis: `of ${assessedCampaigns.length}` },
              { label: "Completed", value: statusCount("Completed") },
            ]}
          />
          <KpiTile
            label="Approvals"
            value={wholeNumber.format(waitingCount)}
            icon={<CheckSquare />}
            count="waiting on you"
            tone={myOverdueCount > 0 ? "destructive" : "neutral"}
            metrics={[
              { label: "Past SLA", value: myOverdueCount, tone: myOverdueCount > 0 ? "destructive" : undefined },
              { label: "Next due", value: nextApprovalDue ? formatDate(nextApprovalDue) : "—" },
              { label: "Open", value: orgPendingApprovalCount, basis: "on your brands" },
              { label: "Open past SLA", basis: "on your brands", value: overdueApprovalCount, tone: overdueApprovalCount > 0 ? "destructive" : undefined },
            ]}
          />
          <KpiTile
            label="Activities"
            value={wholeNumber.format(upcoming.length)}
            icon={<CalendarDays />}
            count="next 14 days"
            metrics={[
              { label: "In progress", value: upcomingByStatus("In Progress") },
              { label: "Blocked", value: upcomingByStatus("Blocked"), tone: upcomingByStatus("Blocked") > 0 ? "destructive" : undefined },
              { label: "Planned", value: upcomingByStatus("Planned") },
              { label: "Campaigns", value: new Set(upcoming.map((a) => a.campaignId)).size },
            ]}
          />
          <KpiTile
            label="Risk watch"
            value={wholeNumber.format(atRisk.length)}
            icon={<ShieldAlert />}
            count={`of ${plural(assessedCampaigns.length, "campaign")}`}
            tone={ragCount("red") > 0 ? "destructive" : atRisk.length > 0 ? "warning" : "neutral"}
            metrics={[
              { label: "Off track", value: ragCount("red"), tone: ragCount("red") > 0 ? "destructive" : undefined },
              { label: "At risk", value: ragCount("amber"), tone: ragCount("amber") > 0 ? "warning" : undefined },
              { label: "Blocked work", value: blockedBehindRisk, tone: blockedBehindRisk > 0 ? "destructive" : undefined },
              { label: "Incidents", value: activeCrises.length, tone: activeCrises.length > 0 ? "destructive" : undefined },
            ]}
          />
        </div>
      )}

      {/* Start here — role orientation, shown until dismissed */}
      {!startHereHidden && startHere.length > 0 && (
        <Card>
          <CardHeading
            title={`Start here as ${role}`}
            icon={<Compass />}
            description="The pages this role works from. Everything else stays in the sidebar, grouped by lifecycle stage."
            right={
              <Button
                variant="ghost"
                size="sm"
                className="-mr-1 -mt-1 h-7 w-7 shrink-0 p-0"
                aria-label="Dismiss orientation"
                onClick={dismissStartHere}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            }
            className="pb-2"
          />
          <CardContent>
            <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {startHere.map((action) => (
                <li key={action.to} className="relative">
                  <Link
                    to={action.to}
                    className="flex items-center gap-2.5 rounded-lg border border-border p-2.5 transition-colors hover:border-info/40 hover:bg-info/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {/* Both lines truncate inside a 4-up grid, so each carries
                        its own title — at 1280 the detail line is cut (e.g.
                        "Committed versus planned spend" needs 205px in a
                        175px box) and the tooltip is the only way to read it. */}
                    <IconBadge>{startIcon(action.label)}</IconBadge>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium" title={action.label}>
                        {action.label}
                      </div>
                      <div
                        className="truncate text-xs text-muted-foreground"
                        title={action.detail}
                      >
                        {action.detail}
                      </div>
                    </div>
                    <ChevronRight
                      className="h-4 w-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Executive view — Executive / CMO only. The digest with its attention
          list takes two thirds and the brand health tile the last third: the
          platform's main-panel-beside-a-side-panel row. The tile used to sit
          alone on a row of its own at a third of the width. */}
      {isExecutiveView && (
        <div className="grid items-start gap-3 lg:grid-cols-3">
          {/* items-start: the brand health tile keeps its own height. Stretched
              to the digest beside it, its figures sat at the foot under a
              blank middle a third of the card tall. */}
          <Card className="lg:col-span-2">
            <CardHeading
              title="Executive digest"
              icon={<ScrollText />}
              beside={
                <span className="inline-flex items-center rounded-full border border-info/20 bg-info/10 px-2 py-0.5 text-xs font-medium text-info">
                  Automatic summary
                </span>
              }
              className="pb-2"
            />
            <CardContent>
              <p className="text-sm leading-relaxed">{digestText}</p>
              <p className="mt-1.5 text-[11px] uppercase tracking-wider text-muted-foreground">
                Generated from live data
              </p>
              {attentionRows.length > 0 && (
                <div className="mt-3 border-t pt-3">
                  <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Needs your attention
                  </div>
                  <ul className="mt-2 divide-y">
                    {attentionRows.map((row) => (
                      <li key={row.key} className="relative flex items-center gap-3 py-2">
                        <row.icon
                          className="h-4 w-4 shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1">
                          <Link
                            to={row.to}
                            className="text-sm font-medium after:absolute after:inset-0 hover:underline"
                          >
                            {row.title}
                          </Link>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {row.detail}
                          </p>
                        </div>
                        <ChevronRight
                          className="h-4 w-4 shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </CardContent>
          </Card>
          <BrandHealthSummary />
        </div>
      )}

      {/* Pipeline + channel mix (channel mix is metric-derived — hidden for
          agency users, who have no KPI visibility) */}
      <SectionHeading
        icon={<BarChart3 />}
        /* An agency user is shown the pipeline only: the mix and the reach trend are metric-derived. */
        title={agencyScope ? "Pipeline" : "Pipeline and reach"}
        summary={
          agencyScope
            ? plural(pipelineTotal, "assigned campaign")
            : `${plural(pipelineTotal, "campaign")} in scope · ${plural(mix.length, "channel")} with volume`
        }
      />
      {/* The result figures sit with the charts they summarise. Hidden for the
          agency user, who has no budget or KPI visibility. */}
      {!agencyScope && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {/* The smoke suite finds each tile by its exact label and reads the
              value beside it, so the labels and their place stay as they are. */}
          <KpiTile
            label="Total reach"
            value={reach.value}
            icon={<Eye />}
            sub={reach.sub}
          />
          {/* DASH-004: a headline tile never reads a bare dash. With no engagement-rate
              result in scope the tile gives way to the sentence that says so. */}
          {summary.avgEngagementRate !== null ? (
            <KpiTile
              label="Avg engagement rate"
              value={formatPct(summary.avgEngagementRate)}
              icon={<MousePointerClick />}
              sub="Mean of rate metrics in scope"
            />
          ) : (
            <Card data-testid="engagement-empty">
              <CardContent className="flex h-full items-center gap-2.5 p-4 text-sm text-muted-foreground">
                <IconBadge tone="neutral" size="md">
                  <MousePointerClick />
                </IconBadge>
                No engagement data in scope
              </CardContent>
            </Card>
          )}
          <KpiTile
            label="Conversions"
            value={compactNumber.format(summary.conversions)}
            icon={<ShoppingCart />}
            sub="Preorders and registrations"
          />
          <KpiTile
            label="Budget utilization"
            value={formatPct(summary.budgetUtilizationPct, 0)}
            icon={<Wallet />}
            /* XC-007: the same figure as the Budget page's Utilization tile, from the
               budget book: committed (purchase orders plus media bookings) against the
               company total budget, or against the lines in a narrower scope. The tile
               names that scope (the XC-003 scope line), so a Head of Brand's company
               figure and a Brand Manager's brand figure no longer read as one label. */
            sub={`${bookTotal.isCompanyTotal ? "Committed vs total budget" : "Committed vs planned"}, ${scopeLabelOf(scope, db)}`}
          />
        </div>
      )}

      <div className={cn("grid gap-3", !agencyScope && "lg:grid-cols-2")}>
        <ChartCard
          title="Campaign pipeline"
          basis={`Campaigns ${agencyScope ? "assigned to your agency" : "in scope"} by status, as of ${formatDate(TODAY)}. A status with no campaign is left out.`}
          action={<CountChip>{plural(pipelineTotal, "campaign")}</CountChip>}
          legend={pipelineTotal > 0 ? [{ label: "Campaigns", colour: PRIMARY }] : undefined}
        >
          {pipelineTotal === 0 ? (
            <EmptyState
              icon={BarChart3}
              title="No campaigns in scope"
              hint={
                agencyScope
                  ? `The pipeline counts campaigns assigned to ${agencyScope.agencyName ?? "your agency"}; none of the ${db.campaigns.length} campaigns is. Assignment happens on the campaign record.`
                  : db.campaigns.length === 0
                    ? "The pipeline counts campaigns, and none have been created yet."
                    : `${db.campaigns.length} campaigns exist, and none match the current brand, business unit and region filter. Widen the scope in the topbar to see them.`
              }
              actionSlot={
                db.campaigns.length > 0 ? (
                  <Link
                    to="/campaigns"
                    className="text-xs font-medium text-info hover:underline"
                  >
                    Open campaigns
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={pipeline} layout="vertical" margin={{ left: 8, right: 28 }}>
                  <CartesianGrid horizontal={false} stroke="hsl(var(--border))" />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    tick={{ fill: MUTED, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="status"
                    width={88}
                    tick={{ fill: MUTED, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }}
                    contentStyle={CHART_TOOLTIP_STYLE}
                    formatter={(value: number) => [wholeNumber.format(value), "Campaigns"]}
                  />
                  {/* The count is printed at the bar's end: the chart reads without hovering. */}
                  <Bar isAnimationActive={false} dataKey="count" fill={PRIMARY} radius={[0, 6, 6, 0]} barSize={14}>
                    <LabelList dataKey="count" position="right" {...BAR_LABEL} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        {!agencyScope && (
        <ChartCard
          title="Channel mix"
          basis="Share of volume by channel in scope, from metric results tagged with a channel. The total is in the ring and the list beside it is the legend."
          action={<CountChip>{plural(mix.length, "channel")}</CountChip>}
        >
          {mix.length === 0 ? (
            <EmptyState
              icon={PieChartIcon}
              title="No channel volume in scope"
              hint={`Channel mix is built from volume metric results tagged with a channel. None of the ${db.metricResults.length} recorded results carries a channel dimension inside the current scope — tagging results by channel is what fills this chart.`}
              actionSlot={
                <Link
                  to="/performance"
                  className="text-xs font-medium text-info hover:underline"
                >
                  Open performance
                </Link>
              }
            />
          ) : (
            /* The ring keeps a floor of 11rem and the legend drops under it
               when the card is too narrow for both. Without the floor the ring
               shrank with the card until its hole was narrower than the total
               printed in it. */
            <div className="flex min-h-64 flex-wrap items-center justify-center gap-4">
              <div className="relative h-56 min-w-[11rem] flex-1">
                {/* The total sits in the ring with its unit, as on every
                    platform donut: the slices are shares of this number. */}
                <div
                  className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center leading-tight"
                  data-testid="channel-mix-total"
                >
                  <span className="text-lg font-medium tabular-nums">
                    {compactNumber.format(mixVolume)}
                  </span>
                  <span className="text-[11px] text-muted-foreground">Total</span>
                </div>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      isAnimationActive={false}
                      data={mix}
                      dataKey="value"
                      nameKey="channelName"
                      innerRadius="55%"
                      outerRadius="85%"
                      paddingAngle={2}
                      stroke="hsl(var(--background))"
                    >
                      {mix.map((slice, i) => (
                        <Cell
                          key={slice.channelId}
                          fill={DONUT_COLORS[i % DONUT_COLORS.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={CHART_TOOLTIP_STYLE}
                      formatter={(value: number, name: string) => [
                        compactNumber.format(value),
                        name,
                      ]}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="w-56 shrink-0 grow divide-y text-xs sm:grow-0">
                {mix.map((slice, i) => (
                  <li key={slice.channelId} className="flex items-center gap-2 py-1.5">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: DONUT_COLORS[i % DONUT_COLORS.length] }}
                    />
                    <span
                      className="min-w-0 flex-1 truncate text-muted-foreground"
                      title={slice.channelName}
                    >
                      {slice.channelName}
                    </span>
                    <span className="font-medium tabular-nums">{compactNumber.format(slice.value)}</span>
                    <span className="w-9 text-right tabular-nums text-muted-foreground">{formatPct(slice.share * 100, 0)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </ChartCard>
        )}
      </div>

      {/* Weekly reach trend — metric-derived, hidden for agency users */}
      {!agencyScope && (
      <ChartCard
        title="Weekly reach trend"
        basis={
          reachSeries.length > 0
            ? `Impressions recorded each week in scope, week of ${formatDate(reachSeries[0].period)} to week of ${formatDate(reachSeries[reachSeries.length - 1].period)}.`
            : "Impressions recorded each week in scope."
        }
        action={<CountChip>{plural(reachSeries.length, "week")}</CountChip>}
        legend={reachSeries.length > 0 ? [{ label: "Impressions", colour: PRIMARY }] : undefined}
      >
        {reachSeries.length === 0 ? (
          <EmptyState
            icon={TrendingUp}
            title="No impression data in scope"
            hint={`The trend plots weekly results recorded against the impressions metric. None of the ${db.metricResults.length} recorded results matches that metric inside the current scope, so there is no series to draw.`}
            actionSlot={
              <Link
                to="/performance"
                className="text-xs font-medium text-info hover:underline"
              >
                Open performance
              </Link>
            }
          />
        ) : (
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={reachSeries} margin={{ left: 8, right: 16, top: 8 }}>
                <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                <XAxis
                  dataKey="period"
                  tickFormatter={formatDate}
                  tick={{ fill: MUTED, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  /* The first tick is centred on the first data point, which
                     sits flush against the Y axis, so half its label hangs
                     left into the Y-axis gutter and lands on the bottom Y
                     tick — "Jun 8" was drawn over "0". Insetting the series
                     by half a tick label clears the two apart; the Y tick
                     labels are right-aligned to a fixed edge, so this holds
                     whatever the values format to. */
                  padding={{ left: 16 }}
                />
                <YAxis
                  tickFormatter={(v: number) => compactNumber.format(v)}
                  tick={{ fill: MUTED, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={48}
                />
                <Tooltip
                  contentStyle={CHART_TOOLTIP_STYLE}
                  labelFormatter={(label: string) => `Week of ${formatDate(label)}`}
                  formatter={(value: number) => [compactNumber.format(value), "Impressions"]}
                />
                {/* The measure is a solid line over a light fill of the same
                    blue, the platform's shape for a single trend. The Y axis
                    starts at zero, so the filled height is the true volume. */}
                <Area
                  isAnimationActive={false}
                  type="monotone"
                  dataKey="value"
                  stroke={PRIMARY}
                  strokeWidth={2}
                  fill={PRIMARY}
                  fillOpacity={0.12}
                  dot={false}
                  activeDot={{ r: 4 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </ChartCard>
      )}

      <SectionHeading
        icon={<CheckSquare />}
        title="Work in hand"
        tone={atRisk.length > 0 ? "warning" : "neutral"}
        summary={`${approvalCountsLine(approvalCounts)}${myWorkLine ? ` · ${myWorkLine}` : ""} · ${plural(upcoming.length, "activity", "activities")} in 14 days · ${plural(atRisk.length, "campaign")} at risk`}
      />

      {/* My approvals */}
      <Card>
        <CardHeading
          title="My approvals"
          description="Decisions waiting in your name, with the stage each is at and when it is due. Select a row to open it in the inbox."
          right={
            <>
              <CountChip className="shrink-0">{waitingCount} pending</CountChip>
            </>
          }
          className="pb-2"
        />
        <CardContent>
          {waitingCount === 0 ? (
            <EmptyState
              icon={CheckSquare}
              title="No pending approvals"
              hint={
                !currentStakeholder
                  ? `No stakeholder holds the ${role} role in this workspace, so no approval queue can be resolved for the signed-in identity.`
                  : agencyScope
                    ? "Nothing is assigned to you."
                    : orgPendingApprovalCount > 0
                    ? `Nothing is assigned to ${currentStakeholder.name}. ${plural(orgPendingApprovalCount, "approval is", "approvals are")} open on your brands, each waiting on a different approver.`
                    : `Nothing is assigned to ${currentStakeholder.name}, and no approval on your brands is still open.`
              }
              actionSlot={
                !agencyScope && orgPendingApprovalCount > 0 ? (
                  <Link
                    to="/approvals"
                    className="text-xs font-medium text-info hover:underline"
                  >
                    Open approvals
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow className={GRID_HEAD}>
                  <TableHead>Subject</TableHead>
                  <TableHead>Stage</TableHead>
                  <TableHead>Due</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-8">
                    <span className="sr-only">Open</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {approvals.map(({ approval, subjectTitle }) => {
                  const origin =
                    approvalOrigins.get(approval.id) ?? { origin: "manual" as const };
                  return (
                    <TableRow
                      key={approval.id}
                      className={cn("relative", proposedRowClass(origin.origin))}
                    >
                      <TableCell className="font-medium">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={`/approvals?focus=${approval.id}`}
                            className="after:absolute after:inset-0 hover:underline"
                          >
                            {subjectTitle}
                          </Link>
                          <OriginChip info={origin} className="relative" />
                        </div>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {stageName(approval.workflowStageId)}
                      </TableCell>
                      <TableCell className="tabular-nums text-muted-foreground">
                        {formatDate(approval.slaDueAt)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={approval.status} />
                        <BlockerLine
                          blocker={shownBlocker(blockerFor(
                            db,
                            approval.subjectEntity,
                            approval.subjectId,
                          ))}
                          className="relative mt-1 flex max-w-[18rem]"
                        />
                      </TableCell>
                      {/* The whole row is the link; the chevron only says so. */}
                      <TableCell className="w-8 pl-0 text-right">
                        <ChevronRight className="ml-auto h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      </TableCell>
                    </TableRow>
                  );
                })}
                {/* Campaign-asset approvals raised on /execution wait in the same queue. */}
                {assetApprovalsWaiting.map((item) => (
                  <TableRow key={item.id} className="relative">
                    <TableCell className="font-medium">
                      <Link to="/execution?tab=approvals" className="after:absolute after:inset-0 hover:underline">
                        {subjectTitleOf(item.subjectEntity, item.subjectId, db)}
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground">Campaign asset approval</TableCell>
                    <TableCell className="tabular-nums text-muted-foreground">{formatDate(item.dueAt)}</TableCell>
                    <TableCell>
                      <StatusBadge status={item.status} />
                    </TableCell>
                    <TableCell className="w-8 pl-0 text-right">
                      <ChevronRight className="ml-auto h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* DASH-001: My tasks, newest due date first, after My approvals. */}
      <Card data-testid="my-tasks">
        <CardHeading
          title="My tasks"
          description="Sign-offs on briefs you own, tasks assigned to you and account-plan milestones past their date on plans you own. Select a row to open where it is done."
          right={<CountChip className="shrink-0">{myWork.length} open</CountChip>}
          className="pb-2"
        />
        <CardContent>
          {myWork.length === 0 ? (
            <EmptyState
              icon={CheckSquare}
              title="No tasks"
              hint={currentStakeholder ? `Nothing open is owned by ${currentStakeholder.name}.` : `No stakeholder holds the ${role} role in this workspace.`}
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow className={GRID_HEAD}>
                  <TableHead>Item</TableHead>
                  <TableHead>Kind</TableHead>
                  <TableHead>Due</TableHead>
                  <TableHead className="w-8">
                    <span className="sr-only">Open</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {myWork.slice(0, MY_TASKS_SHOWN).map((item) => (
                  <TableRow key={item.key} className="relative" data-testid="my-task-row">
                    <TableCell className="font-medium">
                      <Link to={item.href} className="after:absolute after:inset-0 hover:underline">
                        {item.title}
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{item.label}</TableCell>
                    <TableCell className="tabular-nums text-muted-foreground">{formatDate(item.dueAt)}</TableCell>
                    <TableCell className="w-8 pl-0 text-right">
                      <ChevronRight className="ml-auto h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {myWork.length > MY_TASKS_SHOWN && (
            <p className="mt-2 text-xs text-muted-foreground">
              {myWork.length - MY_TASKS_SHOWN} more open. The task board lists every task.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Agent activity — the agent queue: in flight, waiting on me, failed */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center gap-2">
            <Bot className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <CardTitle>Agent activity</CardTitle>
            {canSeeNav(role, "agents") && (
              <Link
                to="/agents"
                className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-info hover:underline"
              >
                Agent catalogue
                <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            )}
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {agencyScope
              ? `Runs against records assigned to ${agencyScope.agencyName ?? "your agency"}.`
              : "Runs are listed across the org — the brand, business unit and region filter does not apply to them."}
          </p>
        </CardHeader>
        <CardContent className="space-y-5">
          {/* In flight */}
          <section>
            <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              In flight ({runningRuns.length})
            </h3>
            {runningRuns.length === 0 ? (
              <p className="mt-1.5 text-xs text-muted-foreground">
                Nothing is running or queued.{" "}
                {finishedRunCount > 0
                  ? `A run appears here the moment an agent is triggered against a record; all ${plural(finishedRunCount, "recorded run has", "recorded runs have")} finished.`
                  : "A run appears here the moment an agent is triggered against a record, and none has been."}
              </p>
            ) : (
              <ul className="mt-1 divide-y">
                {runningRuns.map((run) => {
                  const label = recordLabel(db, run.subjectEntity, run.subjectId, canReadRestricted);
                  const to = recordRoute(db, run.subjectEntity, run.subjectId, role);
                  const elapsed = elapsedSince(run.startedAt, nowMs);
                  return (
                    <li key={run.id} className="flex items-start gap-3 py-2">
                      {/* Blue: a machine owns this row (docs/STATE_TAXONOMY.md). */}
                      <span className="mt-0.5 inline-flex shrink-0 items-center rounded-full border border-info/20 bg-info/10 px-2 py-0.5 text-[11px] font-medium text-info">
                        {run.status === "running" ? "Running" : "Queued"}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-1.5">
                          <span className="text-sm font-medium">{agentName(run.agentId)}</span>
                          <span className="text-xs text-muted-foreground">on</span>
                          {to ? (
                            <Link to={to} className="text-sm text-info hover:underline">
                              {label}
                            </Link>
                          ) : (
                            <span className="text-sm">{label}</span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {run.status === "running" ? "Started" : "Queued"}{" "}
                          {formatDateTime(run.startedAt)}
                          {elapsed !== null &&
                            ` · ${elapsed} ${run.status === "running" ? "elapsed" : "in the queue"}`}
                          {run.ruleSetVersion && ` · rule set ${run.ruleSetVersion}`}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Awaiting your review */}
          <section>
            <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Awaiting your review ({proposedForReview.length})
            </h3>
            {proposedForReview.length === 0 ? (
              <p className="mt-1.5 text-xs text-muted-foreground">
                {!currentStakeholder
                  ? `No stakeholder holds the ${role} role in this workspace, so no review queue can be resolved for the signed-in identity.`
                  : approvals.length === 0
                    ? `Records an agent produced and queued for ${currentStakeholder.name} appear here. Nothing at all is queued in that name right now.`
                    : `${plural(approvals.length, "approval is", "approvals are")} queued for ${currentStakeholder.name}, and none of their subjects carries agent provenance — each was authored by a person.`}
              </p>
            ) : (
              <ul className="mt-1 divide-y">
                {proposedForReview.map(({ approval, subjectTitle }) => {
                  const origin = approvalOrigins.get(approval.id) ?? { origin: "manual" as const };
                  const producedBy = producingAgentName(
                    approval.subjectEntity,
                    approval.subjectId,
                  );
                  return (
                    <li
                      key={approval.id}
                      className={cn(
                        "relative flex items-start gap-3 py-2",
                        proposedRowClass(origin.origin),
                      )}
                    >
                      <div className="min-w-0 flex-1 pl-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={`/approvals?focus=${approval.id}`}
                            className="text-sm font-medium after:absolute after:inset-0 hover:underline"
                          >
                            {subjectTitle}
                          </Link>
                          <OriginChip
                            info={origin}
                            agentName={producedBy}
                            className="relative"
                          />
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {stageName(approval.workflowStageId)} · due{" "}
                          {formatDate(approval.slaDueAt)}
                        </p>
                      </div>
                      <StatusBadge status={approval.status} className="shrink-0" />
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Failed */}
          <section>
            <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Failed ({failedRuns.length})
            </h3>
            {failedRuns.length === 0 ? (
              <p className="mt-1.5 text-xs text-muted-foreground">
                No agent run has failed. A failure appears here with the error it
                recorded and a route to the record, so the person who owns that record
                can decide whether to run it again.
              </p>
            ) : (
              <>
                <p className="mt-1 text-xs text-muted-foreground">
                  A re-run is a decision a person takes on the record itself — this
                  ledger records runs, it does not execute them.
                </p>
                <ul className="mt-1 divide-y">
                  {failedRuns.map((run) => {
                    const label = recordLabel(db, run.subjectEntity, run.subjectId, canReadRestricted);
                    const to = recordRoute(db, run.subjectEntity, run.subjectId, role);
                    return (
                      <li key={run.id} className="flex items-start gap-3 py-2">
                        <span className="mt-0.5 inline-flex shrink-0 items-center rounded-full border border-destructive/20 bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive">
                          Failed
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-1.5">
                            <span className="text-sm font-medium">{agentName(run.agentId)}</span>
                            <span className="text-xs text-muted-foreground">on</span>
                            {to ? (
                              <Link to={to} className="text-sm text-info hover:underline">
                                {label}
                              </Link>
                            ) : (
                              <span className="text-sm">{label}</span>
                            )}
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                            {run.error ?? "The run recorded no error string."}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                            <span>
                              {formatDateTime(run.startedAt)}
                              {run.ruleSetVersion && ` · rule set ${run.ruleSetVersion}`}
                            </span>
                            {to ? (
                              <Link
                                to={to}
                                className="inline-flex items-center gap-1 font-medium text-info hover:underline"
                              >
                                Retry from the record
                                <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                              </Link>
                            ) : (
                              <span>
                                The record it ran against is not on a surface your role
                                can open.
                              </span>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </section>
        </CardContent>
      </Card>

      {/* Upcoming 14 days */}
      <Card>
        <CardHeading
          title="Upcoming 14 days"
          description={
            <>
              Activities {agencyScope ? "assigned to your agency" : "in scope"} that run at any point from {formatDate(TODAY)} for 14 days, with their campaign, channel and status.
            </>
          }
          right={
            <>
              <CountChip className="shrink-0">{plural(upcoming.length, "activity", "activities")}</CountChip>
            </>
          }
          className="pb-2"
        />
        <CardContent>
          {upcoming.length === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title="Nothing scheduled"
              hint={
                nextActivityBeyondWindow
                  ? `The strip shows activities running inside the next 14 days, and none does. The next one to run is ${nextActivityBeyondWindow.name}, starting ${formatDate(nextActivityBeyondWindow.startDate)}.`
                  : "The strip shows activities running inside the next 14 days. No activity in the current scope is scheduled to run at any point in the next 12 months."
              }
              actionSlot={
                <Link
                  to="/calendar"
                  className="text-xs font-medium text-info hover:underline"
                >
                  Open calendar
                </Link>
              }
            />
          ) : (
            <div className="flex gap-3 overflow-x-auto pb-1">
              {upcoming.map((activity) => {
                const channel = channelName(activity.channelId);
                return (
                  <div
                    key={activity.id}
                    className="w-56 shrink-0 rounded-lg border bg-card p-3"
                  >
                    <div className="text-[11px] uppercase tracking-wider text-muted-foreground tabular-nums">
                      {formatDate(activity.startDate)} – {formatDate(activity.endDate)}
                    </div>
                    <div
                      className="mt-1 truncate text-sm font-medium"
                      title={activity.name}
                    >
                      {activity.name}
                    </div>
                    <div
                      className="mt-0.5 truncate text-xs text-muted-foreground"
                      title={campaignName(activity.campaignId)}
                    >
                      {campaignName(activity.campaignId)}
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      {/* Channel names run long ("Corporate web (Sitecore / AEM)"
                          needs 190px) and the card is 224px wide with a badge
                          beside them, so the name is cut and needs its tooltip. */}
                      <span
                        className="truncate text-xs text-muted-foreground"
                        title={channel}
                      >
                        {channel}
                      </span>
                      <StatusBadge status={activity.status} />
                    </div>
                    <BlockerLine
                      blocker={shownBlocker(activityBlocker(db, activity))}
                      className="mt-1.5 flex"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* At-risk campaigns */}
      <Card>
        <CardHeading
          title="At-risk campaigns"
          description="Campaigns rated at risk or off track, with the reasons behind the rating. Select one to open the campaign."
          right={
            <>
              <CountChip className="shrink-0">
                {atRisk.length} of {plural(assessedCampaigns.length, "campaign")}
              </CountChip>
            </>
          }
          className="pb-2"
        />
        <CardContent>
          {atRisk.length === 0 ? (
            <EmptyState
              icon={AlertTriangle}
              title="No campaigns at risk"
              hint={
                assessedCampaigns.length === 0
                  ? "Risk is assessed per campaign in scope, and there are none in scope to assess. Widen the brand, business unit or region filter."
                  : assessedCampaigns.length === 1
                    ? "The one campaign in scope is green on budget burn versus schedule, KPI attainment versus schedule, and blocked activities."
                    : `All ${assessedCampaigns.length} campaigns in scope are green on budget burn versus schedule, KPI attainment versus schedule, and blocked activities.`
              }
            />
          ) : (
            <ul className="divide-y">
              {atRisk.map(({ campaign, health }) => {
                const blocked = blockedActivitiesByCampaign.get(campaign.id) ?? [];
                return (
                  <li key={campaign.id} className="relative flex items-start gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <Link
                        to={`/campaigns/${campaign.id}`}
                        className="text-sm font-medium after:absolute after:inset-0 hover:underline"
                      >
                        {campaign.name}
                      </Link>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {health.reasons.length > 0
                          ? health.reasons.join(" · ")
                          : RAG_LABELS[health.rag]}
                      </p>
                      {/* The health reason counts blocked activities; these name
                          them, and each names what is holding it up. */}
                      {blocked.map((activity) => (
                        <div
                          key={activity.id}
                          className="relative mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs"
                        >
                          <span className="text-muted-foreground">
                            Blocked: {activity.name}
                          </span>
                          <BlockerLine blocker={shownBlocker(activityBlocker(db, activity))} />
                        </div>
                      ))}
                      <BlockerLine
                        blocker={shownBlocker(blockerFor(db, "Campaign", campaign.id, campaign.status))}
                        className="relative mt-1 flex"
                        href={`/campaigns/${campaign.id}`}
                      />
                    </div>
                    <RagChip rag={health.rag} />
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
