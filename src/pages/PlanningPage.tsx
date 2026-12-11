/**
 * M1.2 Marketing Resource Management and Planning: intake, scoring, capacity,
 * the annual plan and budget tracking. Every rule lives in
 * src/data/enterprise/planning.ts; this file renders and writes to the store.
 */

import { csvCell, fmtMoneyIn, HELD_CURRENCY } from "@/lib/money";
import { amountFieldLabel, heldFromAmountText, shownAmountText } from "@/lib/approvalLimits";
import { MASKED_FIELD } from "@/lib/restricted";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { canSeeBudgetLine } from "@/lib/budgetAccess";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowDown, ArrowUp, CalendarRange, ChevronDown, ChevronLeft, ChevronRight, ClipboardList, FileText, Gauge, GitPullRequestArrow, History,
  ListChecks, Lock, Minus, Plus, TriangleAlert, Unlock, Users, Wallet, X,
} from "lucide-react";
import { toast } from "sonner";

import { LeadReviewBadge } from "@/components/approvals/LeadReviewBadge";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { KpiTile, type KpiTone } from "@/components/marcomm/KpiTile";
import { ExternalDataLabel, ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CapacityLoadChart } from "@/components/planning/CapacityLoadChart";
import { PlanItemSheet } from "@/components/planning/PlanItemSheet";
import { PlanTimeline } from "@/components/planning/PlanTimeline";
import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import { StatusFilterCards, type FilterTone } from "@/components/platform/StatusFilterCards";
import { ganttTone } from "@/components/platform/tones";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

import { businessModelOf, channelsForBrand, getEnterpriseDB, SCORE_CRITERIA } from "@/data/enterprise";
import type { FocusArea, Goal, IntakeStatus } from "@/data/enterprise";
import {
  COMMITTED_WARNING_PCT, INTAKE_REQUIRED_FIELDS, MAX_TASK_HOURS, PLAN_APPROVER_ROLE, SCORE_CRITERION_LABELS, YEAR_TO_DATE,
  actualsFromExtract, annualPlan, applyWeightChange, approverCandidates, budgetRow, canEditRequest, changeApproverFor, NO_CHANGE_APPROVER,
  changeAmount, changedRequestFields, changedTasks, closedPeriods, decideChangeRequest, describePatch, isApprovedRequest, plannedAmountProblem, reapprovalOf, spentOnLine,
  toleranceFor,
  changeAppliedNotices, changeAwaitsReview, changeDecisionNotices, changeWaitsOn, mediaReviewerFor, reviewChangeRequest,
  draftsFor, emptyIntakeForm, focusAreaBrandOf, focusAreasForBrands, formFromRequest, getPlanningSeed, guardPlanEdit, isOpenRequest, lineInScope,
  linePatch, lockPlan, moveTask, nextQuarterStart, openAndAttachLesson, outputTypesFor, overAllocations,
  PLAN_LINE_PARAM, campaignFromLineBlock, personInScope, personasForBrands, personasOf, planEditTarget, planningRights, planningWeeks, quarterLockState, reassignTask, requestWaitingOn,
  requestFromForm, requestInScope, requestScore, requesterOf, resubmitRefusal, scoreRequest, setTaskHours, shiftBrandPriority,
  unitOfFocusArea, validateChangeRequest, validateIntakeSubmission,
  validateWeights, weekLoad, weeksOfTask,
} from "@/data/enterprise/planning";
import type {
  BrandPriority, BudgetRow, CapacityTask, ChangeRequest, ChangeStatus, IntakeErrors, IntakeField, IntakeForm,
  OverAllocatedPerson, PlanLine, PlanLock, PlanPatch, PlanRequest, PlanningSettings, PostLaunchReview, RequestDecision,
  SapSync, ScoreWeights, WeightChange, WeightSet,
} from "@/data/enterprise/planning";
import { linkableGoals } from "@/data/enterprise/strategy";
import { DEMO_NOW_ISO, TODAY } from "@/data/selectors/campaignSelectors";
import { useAccessView, useLiveDB, useHeldCollection, useHeldSeed, useStoreScope } from "@/data/useLiveDB";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { useCollection } from "@/store/DataStore";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { ToleranceControl } from "@/components/planning/ToleranceControl";
import { useSavedViews } from "@/hooks/useSavedViews";
import { leadReviewFor, type LeadReview } from "@/data/enterprise/orgApproval";
import { brandTeamOptions } from "@/lib/campaignForm";
import { usePlanFlow } from "@/components/planning/usePlanFlow";
import { useBudgetBook } from "@/components/finance/useBudgetBook";
import { campaignCreateRefusal } from "@/lib/campaignCreate";
import { ExportButton } from "@/components/marcomm/ExportButton";
import { CHART_DESTRUCTIVE, CHART_PRIMARY } from "@/lib/chartPalette";
import { fmtCompact, fmtCurrency, fmtDate, fmtDateShort, fmtStamp, plural, fmtCurrencyShort } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { isNewOrgRole } from "@/lib/orgRoles";
import { canSeeNav, useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";
import { LEARNING_COLLECTIONS, getLearningSeed, suggestForIntake, type LearningReview } from "@/data/enterprise/learning";
import { nextId } from "@/store/DataStore";
import { scopeLabelOf } from "@/data/enterprise/scopeLabel";
import { STORE_BUDGET_COLLECTION, STORE_BUDGET_ROLE, storeBudgetSeed, type StoreBudget } from "@/data/enterprise/storeBudget";
import { storeIdOfName, storeOfPerson, storeRecords } from "@/data/enterprise/stores";
import { seededHeldScope } from "@/data/enterprise/access";
import { OWN_LINE_COLLECTION, chargeLineFor, ownLineSeed, ownLinesOf, type OwnBudgetLine } from "@/data/enterprise/ownBudgetLine";
import {
  TRADE_MECHANICS, emptyTradeRequest, tradeIntakeForm, tradeRequestErrors, type TradeRequestErrors, type TradeRequestInput,
} from "@/data/enterprise/tradeRequest";
import { StoreBudgetCard } from "@/components/finance/StoreBudgetCard";
import {
  canResubmit, eventFieldError, eventOptions, freshNotice, intakeLeadDecision, resubmitLeadReview, submittedNotice,
} from "@/data/enterprise/storePromotion";

/** The fiscal year is the calendar year of the demo clock. */
const FISCAL_YEAR_LABEL = `FY${TODAY.slice(0, 4)}`;

/* ------------------------------------------------------------------ */
/* Shared bits                                                         */
/* ------------------------------------------------------------------ */

/** StatusBadge's fixed colours: Submitted waits on a person, Declined is a rejection. */
const REQUEST_TONE: Record<IntakeStatus, string> = { Draft: "Draft", Submitted: "In Review", Approved: "Approved", Declined: "Rejected" };
const CHANGE_TONE: Record<ChangeStatus, string> = { Requested: "Requested", Approved: "Approved", Rejected: "Rejected", Applied: "Completed" };
/** The order a request moves through, for the status cards above the list. */
const REQUEST_STATUS_ORDER: readonly IntakeStatus[] = ["Draft", "Submitted", "Approved", "Declined"];
/** XC-019: the one word for a masked field, as on every other page. */
const RESTRICTED = MASKED_FIELD;

const pct = (value: number | null): string => (value === null ? "n/a" : `${value.toFixed(1)}%`);
const sign = (value: number): string => (value > 0 ? "+" : "");
const signed = (value: number): string => `${sign(value)}${fmtCurrency(value)}`;
const signedPct = (value: number | null): string => `${sign(value ?? 0)}${pct(value)}`;
/** Tiles are narrow and some packs run to tens of millions; rows keep exact figures. */
const tileMoney = (value: number): string => fmtCurrencyShort(value);

function Masked() {
  return (
    <span className="inline-flex select-none items-center gap-1 text-xs text-muted-foreground">
      <Lock className="h-3 w-3" aria-hidden="true" /> {RESTRICTED}
    </span>
  );
}

function SimulatedLabel({ children }: { children: ReactNode }) {
  return <span className="rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground">{children}</span>;
}

function ScoreBar({ value }: { value: number }) {
  return (
    <div className="flex w-32 items-center gap-2">
      <span className="w-9 text-sm tabular-nums">{value.toFixed(1)}</span>
      <Progress value={value} className="h-1.5 flex-1" aria-label={`Score ${value.toFixed(1)} of 100`} />
    </div>
  );
}

function Field({ id, label, required, error, hint, children }: { id: string; label: string; required?: boolean; error?: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>
        {label}
        {required && <span className="text-destructive"> *</span>}
      </Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

function Pick({ id, value, onChange, options, placeholder, disabled }: { id: string; value: string; onChange: (value: string) => void; options: { value: string; label: string }[]; placeholder: string; disabled?: boolean }) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger id={id}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** `external` names the outside tools a tile's figure comes from. */
function Tile({ label, value, definition, period, source, tone, icon, external }: { label: string; value: ReactNode; definition: string; period: string; source: string; tone?: KpiTone; icon?: ReactNode; external?: ReactNode }) {
  const sub = `${period}. Refreshed ${fmtDateShort(TODAY)}. ${source}.`;
  return (
    <div title={definition}>
      <KpiTile className="h-full" label={label} value={value} tone={tone} icon={icon} sub={external ? <>{sub}<span className="mt-1.5 flex flex-wrap gap-1">{external}</span></> : sub} />
    </div>
  );
}

/** Card header laid out as title and description on the left, a count chip on the right. */
const CARD_HEAD = "flex flex-row items-start justify-between gap-3 space-y-0 pb-2";
/** The platform grid header: a light grey row in small grey text. */
const GRID_HEAD = "bg-muted/50 hover:bg-muted/50 [&>th]:h-9 [&>th]:text-xs";
/** Record ids and codes read as codes. */
const CODE = "font-mono text-xs";

/** A status card's bar takes the colour of that status's pill, so the two never disagree. */
const cardTone = (badgeStatus: string): FilterTone => ganttTone(badgeStatus);
/** A row's trailing "open the record" button. */
const ROW_OPEN =
  "inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** A locked item's refused edit, with the way forward beside it. */
function Refusal({ message, onRaise }: { message: string; onRaise?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
      <span className="flex-1">{message}</span>
      {onRaise && <Button size="sm" variant="outline" onClick={onRaise}>Raise a change request</Button>}
    </div>
  );
}

function Confirm({ open, title, description, confirm, cancel = "Cancel", onCancel, onConfirm, wide, children }: { open: boolean; title: string; description: string; confirm: string; cancel?: string; onCancel: () => void; onConfirm: () => void; wide?: boolean; children?: ReactNode }) {
  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <AlertDialogContent className={cn(wide && "max-h-[85vh] max-w-2xl overflow-y-auto")}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        <AlertDialogFooter>
          <AlertDialogCancel>{cancel}</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{confirm}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/* ------------------------------------------------------------------ */
/* List with sort, filter, saved views, column chooser and CSV         */
/* ------------------------------------------------------------------ */

interface Column<T> {
  key: string;
  label: string;
  cell: (row: T) => ReactNode;
  sort?: (row: T) => string | number;
  /** Omit for a column that is not data, such as actions. */
  csv?: (row: T) => string | number;
  right?: boolean;
  /** XC-006. For a money column: the currency its `csv` numbers are stated in (held money is USD). */
  money?: string | ((row: T) => string);
  /** Keep the label for the column chooser and screen readers, but draw no header text. */
  quiet?: boolean;
}

/** The status cards a list can open with. They drive the list's own status filter. */
interface StatusCards {
  /** Names the set for assistive tech. */
  label: string;
  /** Label of the card that clears the filter. */
  all: string;
  /** The statuses to offer, in the order to draw them. */
  order: readonly string[];
  tone: (status: string) => FilterTone;
}

interface ListView {
  search: string;
  status: string;
  sortKey: string;
  descending: boolean;
  hidden: string[];
}

const BLANK_VIEW: ListView = { search: "", status: "", sortKey: "", descending: false, hidden: [] };
const ALL = "all";

function DataList<T extends { id: string }>({ id, rows, columns, text, statusOf, statusCards, empty, actions }: { id: string; rows: T[]; columns: Column<T>[]; text: (row: T) => string; statusOf?: (row: T) => string; statusCards?: StatusCards; empty: ReactNode; actions?: ReactNode }) {
  const [view, setView] = useState<ListView>(BLANK_VIEW);
  const [viewName, setViewName] = useState("");
  const { views, saveView, applyView, deleteView } = useSavedViews<ListView>(`planning.${id}`, setView);
  const change = (patch: Partial<ListView>) => setView((v) => ({ ...v, ...patch }));

  const visible = columns.filter((c) => !view.hidden.includes(c.key));
  const needle = view.search.trim().toLowerCase();
  const filtered = rows.filter(
    (r) => (!needle || text(r).toLowerCase().includes(needle)) && (!view.status || statusOf?.(r) === view.status),
  );
  const sortBy = columns.find((c) => c.key === view.sortKey)?.sort;
  const shown = !sortBy
    ? filtered
    : [...filtered].sort((a, b) => {
        const [x, y] = [sortBy(a), sortBy(b)];
        const [left, right] = [String(x), String(y)];
        const order = typeof x === "number" && typeof y === "number" ? x - y : left.localeCompare(right, DEFAULT_LOCALE);
        return view.descending ? -order : order;
      });

  const csvRows = () => shown.map((row) => Object.fromEntries(visible.flatMap((c) => (c.csv ? [csvCell(c, row)] : []))));

  if (rows.length === 0) return <>{empty}</>;

  return (
    <div className="space-y-2">
      {statusOf && statusCards && (
        <StatusFilterCards
          label={statusCards.label}
          className="pb-1"
          value={view.status || ALL}
          onChange={(value) => change({ status: value === ALL ? "" : value })}
          options={[
            { value: ALL, label: statusCards.all, count: rows.length },
            ...statusCards.order.map((status) => ({ value: status, label: status, count: rows.filter((r) => statusOf(r) === status).length, tone: statusCards.tone(status) })),
          ]}
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Input className="h-8 w-52" placeholder="Search" aria-label={`Search ${id}`} value={view.search} onChange={(e) => change({ search: e.target.value })} />
        {statusOf && (
          <Select value={view.status || ALL} onValueChange={(v) => change({ status: v === ALL ? "" : v })}>
            <SelectTrigger className="h-8 w-40" aria-label="Filter by status"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All statuses</SelectItem>
              {[...new Set(rows.map(statusOf))].map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm">Views <ChevronDown className="ml-1 h-3 w-3" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-56">
            {views.length === 0 && <DropdownMenuLabel className="font-normal text-muted-foreground">No saved views</DropdownMenuLabel>}
            {views.map((v) => (
              <DropdownMenuItem key={v.name} onSelect={() => applyView(v.name)}>
                <span className="flex-1 truncate">{v.name}</span>
                <button type="button" aria-label={`Delete view ${v.name}`} onClick={(e) => { e.stopPropagation(); deleteView(v.name); }}><X className="h-3 w-3" /></button>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <div className="flex gap-1 p-1" onKeyDown={(e) => e.stopPropagation()}>
              <Input className="h-7" placeholder="View name" aria-label="View name" value={viewName} onChange={(e) => setViewName(e.target.value)} />
              <Button size="sm" className="h-7" disabled={!viewName.trim()} onClick={() => { saveView(viewName, view); setViewName(""); }}>Save</Button>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm">Columns <ChevronDown className="ml-1 h-3 w-3" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {columns.map((c) => (
              <DropdownMenuCheckboxItem
                key={c.key}
                checked={!view.hidden.includes(c.key)}
                onSelect={(e) => e.preventDefault()}
                onCheckedChange={(on) => change({ hidden: on ? view.hidden.filter((k) => k !== c.key) : [...view.hidden, c.key] })}
              >
                {c.label}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <ExportButton filename={`${id}.csv`} rows={csvRows} disabled={shown.length === 0} />
        <span className="text-xs text-muted-foreground">{shown.length} of {rows.length}</span>
        {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
      </div>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow className={GRID_HEAD}>
              {visible.map((c) => (
                <TableHead key={c.key} className={cn(c.right && "text-right", c.quiet && "w-10")} aria-sort={view.sortKey === c.key ? (view.descending ? "descending" : "ascending") : undefined}>
                  {c.sort ? (
                    <button type="button" className="inline-flex items-center gap-1 rounded-sm transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => change({ sortKey: c.key, descending: view.sortKey === c.key && !view.descending })}>
                      {c.label}
                      {view.sortKey === c.key && (view.descending ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
                    </button>
                  ) : c.quiet ? <span className="sr-only">{c.label}</span> : c.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((row) => (
              <TableRow key={row.id}>
                {visible.map((c) => <TableCell key={c.key} className={cn("align-top", c.right && "text-right tabular-nums")}>{c.cell(row)}</TableCell>)}
              </TableRow>
            ))}
            {shown.length === 0 && (
              <TableRow>
                <TableCell colSpan={visible.length} className="text-center text-sm text-muted-foreground">
                  No rows match these filters. <button type="button" className="text-info underline" onClick={() => change({ search: "", status: "" })}>Clear filters</button>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page data                                                           */
/* ------------------------------------------------------------------ */

function usePlanning() {
  const edb = useHeldSeed(getEnterpriseDB());
  const seed = getPlanningSeed();
  const db = useLiveDB();
  const { role } = useRole();
  const { brandId, businessUnitId, regionId, limited, permitted } = useScope();
  /* PLAN-008: a store role's intake and lines are its stores'. PLAN-007: a regional role's requests are for its region. */
  const { storeIds, storeNames } = useStoreScope();
  const view = useAccessView();
  const fixedRegionId = view.regionIds?.length === 1 ? view.regionIds[0] : undefined;

  /* `intakeRequests`, `strategy.goals` and `strategy.focusAreas` are shared with
     M1.1: a goal retired there cannot take a request here, and a request raised
     here blocks removing its focus area there. */
  const requests = useHeldCollection<PlanRequest>("intakeRequests", edb.intakeRequests);
  const goals = useHeldCollection<Goal>("strategy.goals", edb.goals).records;
  const focusAreas = useHeldCollection<FocusArea>("strategy.focusAreas", edb.focusAreas).records;
  const weightSets = useHeldCollection<WeightSet>("planning.weights", seed.weights);
  const weightLog = useHeldCollection<WeightChange>("planning.weightLog", seed.weightLog);
  const tasks = useHeldCollection<CapacityTask>("planning.capacityTasks", seed.tasks);
  const priorities = useHeldCollection<BrandPriority>("planning.brandPriority", seed.brandPriority);
  const lines = useHeldCollection<PlanLine>("planning.planLines", seed.planLines);
  const locks = useHeldCollection<PlanLock>("planning.planLocks", seed.planLocks);
  const changes = useHeldCollection<ChangeRequest>("planning.changeRequests", seed.changeRequests);
  const syncs = useHeldCollection<SapSync>("planning.sapSyncs", seed.sapSyncs);
  const settings = useHeldCollection<PlanningSettings>("planning.settings", seed.settings);
  const ownLines = useHeldCollection<OwnBudgetLine>(OWN_LINE_COLLECTION, ownLineSeed()).records;

  const nameOf = <T extends { id: string; name: string }>(list: T[], id: string): string => list.find((x) => x.id === id)?.name ?? id;
  const unitOf = (r: PlanRequest) => unitOfFocusArea(r.focusAreaId, focusAreas, db.strategies);
  /* WF-001: the hand-offs (CMO decision, finance funding) write through the one flow /approvals uses. */
  const flow = usePlanFlow();
  const actorId = flow.actorId;
  const seesMoney = canSeeBudgetLine(role);

  /* XC-007: a plan line's planned amount is its finance line as it stands after applied
     moves, the figure /finance and /budget read from the one budget book. A line with no
     finance line yet keeps its own amount. */
  const { book } = useBudgetBook();
  const current = new Map(book.lines.flatMap((l) => (l.line.planLineId ? [[l.line.planLineId, l.current] as const] : [])));
  const rawPlan = annualPlan(lines.records, requests.records);
  const plan = rawPlan.map((l) => (current.has(l.id) ? { ...l, planned: current.get(l.id) as number } : l));

  return {
    edb, seed, db, role, requests, goals, focusAreas, weightSets, weightLog, tasks, priorities, lines, locks, changes, syncs, settings,
    actorId, seesMoney, unitOf, flow,
    /* CAMP-009: who may open a campaign from a funded line, on which brands. */
    campaignRefusal: (line: PlanLine) =>
      campaignCreateRefusal(role, null, { id: line.brandId, name: nameOf(db.brands, line.brandId) }, limited ? permitted.brands.map((b) => b.id) : null),
    /** The line as stored, for editing: moves are not the line's own amount. */
    rawLine: (id: string) => rawPlan.find((l) => l.id === id),
    scope: { brandId, businessUnitId, regionId, storeIds },
    storeNames,
    fixedRegionId,
    /* PLAN-007: the lines the reader owns, shown with amounts whatever their money rights. */
    ownLines: ownLinesOf(actorId, ownLines, requests.records),
    /** The own line a new request is charged to, if the requester owns one. */
    chargeOf: (formRegionId: string | undefined): { chargeLineId?: string } => {
      const lineId = chargeLineFor(actorId, formRegionId, ownLines);
      return lineId ? { chargeLineId: lineId } : {};
    },
    rights: planningRights(role),
    /* FR-X3 and the document: a specialist's submission goes to their lead first. */
    leadReviewOf: (brandId: string, status?: "Draft" | "Submitted"): { leadReview?: LeadReview; storeId?: string } => {
      const review = status === "Submitted" && isNewOrgRole(role)
        ? leadReviewFor({ id: actorId, role }, brandId, db.stakeholders, DEMO_NOW_ISO)
        : null;
      if (!review) return {};
      /* PLAN-008: a request a Store Marketing Manager reviews is for that manager's store. */
      const lead = db.stakeholders.find((s) => s.id === review.leadStakeholderId);
      const storeId = review.leadRole === STORE_BUDGET_ROLE ? storeIdOfName(storeOfPerson(lead)) : undefined;
      return { leadReview: review, ...(storeId ? { storeId } : {}) };
    },
    weights: weightSets.records[0].weights,
    tolerance: toleranceFor(settings.records[0], YEAR_TO_DATE),
    plan,
    person: (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? flow.people.find((s) => s.id === id)?.name ?? id,
    brand: (id: string) => nameOf(db.brands, id),
    focus: (id: string) => nameOf(focusAreas, id),
    money: (amount: number) => (seesMoney ? fmtCurrency(amount) : RESTRICTED),
    intakeContext: {
      goals,
      focusAreas,
      /* PLAN-003: a request takes its own brand's focus area, goal and personas only. */
      personas: db.customerPersonas,
      brandName: (id: string) => db.brands.find((b) => b.id === id)?.name ?? "a brand outside your scope",
      modelOf: (id: string) => businessModelOf(id, edb),
      channelKindsOf: (id: string) => channelsForBrand(id, edb).map((c) => c.kind),
    },
  };
}

type Planning = ReturnType<typeof usePlanning>;

interface ChangeDraft {
  kind: ChangeRequest["targetKind"];
  id: string;
  name: string;
  before: PlanPatch;
  patch: PlanPatch;
}

/* ------------------------------------------------------------------ */
/* FR-1.2.01 and FR-1.2.06: the intake form                            */
/* ------------------------------------------------------------------ */

/**
 * WF-001 step 1 and WF-007 step 1: a request waiting on a store lead tells the lead first;
 * any other submission (or one its lead cleared) reaches the CMO. One for both intake forms.
 */
function useAnnounce(p: Planning) {
  const storeBudgets = useHeldCollection<StoreBudget>(STORE_BUDGET_COLLECTION, storeBudgetSeed()).records;
  const leadNotices = useCollection<Notification>("notifications", getSeedDB().notifications);
  return (request: PlanRequest) => {
    if (request.leadReview && request.leadReview.state !== "Approved") {
      const notice = submittedNotice(request, { people: p.db.stakeholders, budgets: storeBudgets, events: p.db.events, at: DEMO_NOW_ISO });
      if (notice) leadNotices.createIn(freshNotice(notice, leadNotices.records));
    } else p.flow.submitted(request);
  };
}

/** PLAN-007: a trade request is an intake request built from the trade fields, so it enters the same chain. */
function TradeRequestDialog({ p, onClose }: { p: Planning; onClose: () => void }) {
  const [input, setInput] = useState<TradeRequestInput>(emptyTradeRequest(p.scope.brandId));
  const [errors, setErrors] = useState<TradeRequestErrors & { intake?: string[] }>({});
  const announce = useAnnounce(p);
  const update = (patch: Partial<TradeRequestInput>) => setInput((v) => ({ ...v, ...patch }));
  const retailers = storeRecords().filter((r) => !p.fixedRegionId || r.regionId === p.fixedRegionId);
  const brandFocusIds = new Set(focusAreasForBrands(p.focusAreas, input.brandId ? [input.brandId] : []).map((f) => f.id));
  const goalOptions = linkableGoals(p.goals).filter((g) => brandFocusIds.has(g.focusAreaId));

  const submit = () => {
    const found: TradeRequestErrors & { intake?: string[] } = tradeRequestErrors(input, TODAY);
    if (Object.keys(found).length > 0) return setErrors(found);
    const built = tradeIntakeForm(input, {
      requesterId: p.actorId,
      retailers,
      brandName: p.brand,
      focusAreaOfGoal: (goalId) => p.goals.find((g) => g.id === goalId)?.focusAreaId ?? "",
      personas: p.db.customerPersonas,
      regionId: p.fixedRegionId,
    });
    const intake = Object.values(validateIntakeSubmission(built.form, p.intakeContext));
    if (intake.length > 0) return setErrors({ intake });
    const record = {
      ...requestFromForm(built.form, "Submitted", p.actorId),
      trade: built.trade,
      storeId: built.storeId,
      ...p.leadReviewOf(built.form.brandId, "Submitted"),
      ...p.chargeOf(built.form.regionId),
    };
    const id = p.requests.createIn(record, "REQ-");
    announce({ ...record, id } as PlanRequest);
    toast.success(`Submitted ${id}`);
    onClose();
  };
  const errorList = [...Object.entries(errors).flatMap(([key, value]) => (key === "intake" ? (value as string[]) : [value as string]))];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New trade request</DialogTitle>
          <DialogDescription>A trade promotion at one retailer. It goes through intake like any request: your lead, then the plan decision.</DialogDescription>
        </DialogHeader>
        {errorList.length > 0 && (
          <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            <ul className="list-disc pl-5">{errorList.map((e) => <li key={e}>{e}</li>)}</ul>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="trade-brand" label="Brand" required error={errors.brandId}>
            <Pick id="trade-brand" value={input.brandId} placeholder="Choose a brand" options={p.db.brands.map((b) => ({ value: b.id, label: b.name }))} onChange={(brandId) => update({ brandId, goalId: "" })} />
          </Field>
          <Field id="trade-retailer" label="Retailer" required error={errors.retailerId}>
            <Pick id="trade-retailer" value={input.retailerId} placeholder="Choose a retailer" options={retailers.map((r) => ({ value: r.id, label: r.name }))} onChange={(retailerId) => update({ retailerId })} />
          </Field>
          <Field id="trade-mechanic" label="Mechanic" required error={errors.mechanic}>
            <Pick id="trade-mechanic" value={input.mechanic} placeholder="Choose a mechanic" options={TRADE_MECHANICS.map((m) => ({ value: m, label: m }))} onChange={(mechanic) => update({ mechanic })} />
          </Field>
          <Field id="trade-spend" label="Trade spend" required error={errors.tradeSpend}>
            <Input id="trade-spend" type="number" min={0} value={input.tradeSpend || ""} onChange={(e) => update({ tradeSpend: Number(e.target.value) })} />
          </Field>
          <Field id="trade-start" label="Starts" required error={errors.start}>
            <Input id="trade-start" type="date" value={input.start} onChange={(e) => update({ start: e.target.value })} />
          </Field>
          <Field id="trade-end" label="Ends" required error={errors.end}>
            <Input id="trade-end" type="date" value={input.end} onChange={(e) => update({ end: e.target.value })} />
          </Field>
          <div className="sm:col-span-2">
            <Field id="trade-goal" label="Goal" required error={errors.goalId} hint={input.brandId ? undefined : "Choose a brand first."}>
              <Pick id="trade-goal" disabled={!input.brandId} value={input.goalId} placeholder="Choose a goal" options={goalOptions.map((g) => ({ value: g.id, label: g.title }))} onChange={(goalId) => update({ goalId })} />
            </Field>
          </div>
          {p.fixedRegionId && <p className="text-xs text-muted-foreground sm:col-span-2">Region: {p.db.regions.find((r) => r.id === p.fixedRegionId)?.name ?? p.fixedRegionId} (fixed to your region).</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={submit}>Submit trade request</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RequestDialog({ p, initial, onClose, onRaise }: { p: Planning; initial: IntakeForm; onClose: () => void; onRaise: (draft: ChangeDraft) => void }) {
  const [form, setForm] = useState(initial);
  /* Report N2: the budget is typed in the currency the page shows, and held as stored. */
  const [budgetText, setBudgetText] = useState(initial.requestedBudget ? shownAmountText(initial.requestedBudget) : "");
  const [errors, setErrors] = useState<IntakeErrors>({});
  const [refusal, setRefusal] = useState<string | null>(null);
  const [opened, setOpened] = useState<PostLaunchReview | null>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const stored = p.requests.records.find((r) => r.id === form.id);
  /* FIN-007: a plan line finance returned is edited on its request by the requester and resubmitted. */
  const returnedLine = p.flow.returnedLineOf(stored?.id);
  const returnedToMe = returnedLine !== undefined && resubmitRefusal(returnedLine, stored, p.actorId) === null;
  const readOnly = !canEditRequest(stored, p.rights, p.actorId) && !returnedToMe;
  const isDraft = !stored || stored.status === "Draft";

  /* Submit sits at the foot of a long form and these messages at its head, so a
     failed save would otherwise look as if nothing had happened. */
  useEffect(() => {
    alertRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [errors, refusal]);

  const update = (patch: Partial<IntakeForm>) => setForm((f) => ({ ...f, ...patch }));
  const marked = (field: IntakeField) => INTAKE_REQUIRED_FIELDS.includes(field);
  const model = form.brandId ? businessModelOf(form.brandId, p.edb) : null;
  const channels = form.brandId ? channelsForBrand(form.brandId, p.edb) : p.edb.channelProfiles;
  /* PLAN-003: the chosen brand, or before one is chosen every brand the reader holds. A stored
     link that no longer fits stays listed, so it reads and submit refuses it. */
  const brandScope = form.brandId ? [form.brandId] : p.db.brands.map((b) => b.id);
  const brandFocusIds = new Set(focusAreasForBrands(p.focusAreas, brandScope).map((f) => f.id));
  const focusOptions = focusAreasForBrands(p.focusAreas, brandScope, form.focusAreaId);
  const goalOptions = linkableGoals(p.goals).filter((g) =>
    (!form.focusAreaId || g.focusAreaId === form.focusAreaId) && (brandFocusIds.has(g.focusAreaId) || g.id === form.goalId));
  const personaOptions = personasForBrands(p.db.customerPersonas, brandScope, form.personaIds);
  /* CAMP-002: the owner is the brand's campaign team or the signed-in person, who is the default. */
  const ownersFor = (brandId: string) => brandTeamOptions(p.db.stakeholders, brandId, [p.actorId, stored?.ownerStakeholderId]);
  const ownerOptions = ownersFor(form.brandId);
  /* M9.3 is the source of truth, so a review submitted there is suggested here at once. */
  const reviews = useHeldCollection<LearningReview>(LEARNING_COLLECTIONS.reviews, getLearningSeed().reviews).records;
  const suggestions = suggestForIntake(reviews, form.focusAreaId, form.channelKind);
  const errorList = Object.values(errors);

  const announce = useAnnounce(p);
  /* PLAN-005: a request sent back to its requester goes to the same lead again. */
  const resubmitting = stored !== undefined && canResubmit(stored, p.actorId);

  const save = (status?: "Draft" | "Submitted") => {
    setRefusal(null);
    if (!stored) {
      const record = { ...requestFromForm(form, status ?? "Draft", p.actorId), ...p.leadReviewOf(form.brandId, status), ...p.chargeOf(form.regionId) };
      const id = p.requests.createIn(record, "REQ-");
      if (status === "Submitted") announce({ ...record, id } as PlanRequest);
      toast.success(status === "Submitted" ? `Submitted ${id}` : `Draft ${id} saved in this browser`);
      onClose();
      return;
    }
    const before = formFromRequest(stored, p.seed.requestPersonas);
    const changed = changedRequestFields(before, form);
    const { regionId: changedRegion, ...patch } = changed;
    /* Report R01: an approved request's budget, date or scope goes back for approval. */
    const verdict = guardPlanEdit({ id: stored.id, locked: Boolean(stored.locked), approved: isApprovedRequest(stored) }, changed, p.changes.records);
    if (verdict.ok === false) return setRefusal(verdict.error);
    const fundedLine = p.plan.find((l) => l.requestId === stored.id);
    const belowSpend = patch.requestedBudget !== undefined && fundedLine ? plannedAmountProblem(Number(patch.requestedBudget), spentOnLine(fundedLine, p.seed.commitments)) : null;
    if (belowSpend) return setRefusal(belowSpend);
    const again = resubmitting && stored.leadReview ? resubmitLeadReview(stored.leadReview, p.actorId, DEMO_NOW_ISO) : null;
    if (again && again.ok === false) return setRefusal(again.error);
    const leadReview = again && again.ok ? { leadReview: again.leadReview } : p.leadReviewOf(form.brandId, status);
    /* PLAN-005: a request sent back for changes goes in again as a fresh submission. */
    const resubmitted = status === "Submitted" || again ? { changesRequested: undefined } : {};
    /* PLAN-007: the form's region is stored as the request's region list. */
    const region = changedRegion !== undefined ? { regionIds: changedRegion ? [changedRegion as string] : [] } : {};
    const update = { ...patch, ...region, savedAt: DEMO_NOW_ISO, ...(status ? { status } : {}), ...resubmitted, ...leadReview };
    p.requests.updateIn(stored.id, update);
    if (verdict.changeRequestId) p.changes.updateIn(verdict.changeRequestId, { status: "Applied" });
    if (again || status === "Submitted") announce({ ...stored, ...update } as PlanRequest);
    if (returnedToMe && returnedLine) {
      const back = p.flow.resubmitLine(returnedLine);
      if (back.ok === false) return setRefusal(back.error);
      toast.success(back.toast);
      onClose();
      return;
    }
    toast.success(again ? `Resubmitted ${stored.id} to the ${stored.leadReview?.leadRole}` : status === "Submitted" ? `Submitted ${stored.id}` : `Saved ${stored.id}`);
    onClose();
  };

  const submit = () => {
    const found = validateIntakeSubmission(form, { ...p.intakeContext, linkedGoalId: isDraft ? undefined : stored?.goalId });
    const eventError = eventFieldError(p.role, form);
    if (eventError) found.eventId = eventError;
    setErrors(found);
    if (Object.keys(found).length === 0) save(isDraft ? "Submitted" : undefined);
  };

  const raiseChange = () => {
    if (!stored) return;
    const base = formFromRequest(stored, p.seed.requestPersonas);
    const patch = changedRequestFields(base, form);
    const before = Object.fromEntries(Object.keys(patch).map((key) => [key, base[key as keyof IntakeForm]]));
    onClose();
    onRaise({ kind: "request", id: stored.id, name: stored.name, before, patch });
  };

  const attach = (reviewId: string) => {
    const result = openAndAttachLesson(form, reviewId, reviews);
    if (!result) return;
    setForm(result.form);
    setOpened(result.review);
    /* A saved request takes the attachment at once; a new one saves with the form. */
    if (stored && !stored.locked && !readOnly) p.requests.updateIn(stored.id, { lessonIds: result.form.lessonIds });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{stored ? stored.name || "Untitled draft" : "New request"}</DialogTitle>
          <DialogDescription>Fields marked with an asterisk are needed to submit. A draft can be saved at any time.</DialogDescription>
        </DialogHeader>

        <div ref={alertRef} className="space-y-2">
          {errorList.length > 0 && (
            <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              <p className="font-medium">{plural(errorList.length, "field")} to fix before this can be submitted</p>
              <ul className="mt-1 list-disc pl-5">{errorList.map((e) => <li key={e}>{e}</li>)}</ul>
            </div>
          )}
          {refusal && <Refusal message={refusal} onRaise={p.rights.canSubmit || p.rights.canEditPlan ? raiseChange : undefined} />}
          {stored && reapprovalOf(stored.id, p.changes.records) && (
            <p role="status" data-testid="reapproval-needed" className="rounded-md border border-warning/30 bg-warning/10 p-3 text-sm">
              {reapprovalOf(stored.id, p.changes.records)}: a change to this request waits for approval. The approved {fmtCurrency(stored.requestedBudget)} stands until then.
            </p>
          )}
          {stored?.changesRequested && (
            <p role="status" data-testid="changes-requested" className="rounded-md border border-warning/30 bg-warning/10 p-3 text-sm">
              Changes requested by {p.person(stored.changesRequested.by)} on {fmtDate(stored.changesRequested.at)}: {stored.changesRequested.note} Edit the request and submit it again.
            </p>
          )}
          {returnedLine?.financeReturn && (
            <p role="status" data-testid="finance-returned" className="rounded-md border border-warning/30 bg-warning/10 p-3 text-sm">
              Returned by finance ({p.person(returnedLine.financeReturn.by)}) on {fmtDate(returnedLine.financeReturn.at)}: {returnedLine.financeReturn.reason} Edit the request and resubmit it to finance.
            </p>
          )}
          {stored?.status === "Declined" && stored.decisionNote && (
            <p role="status" className="rounded-md border p-3 text-sm text-muted-foreground">
              Rejected by {p.person(stored.decidedBy ?? "")}{stored.decidedAt ? ` on ${fmtDate(stored.decidedAt)}` : ""}: {stored.decisionNote}
            </p>
          )}
        </div>

        <fieldset disabled={readOnly} className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field id="req-name" label="Request name" required={marked("name")} error={errors.name}>
              <Input id="req-name" value={form.name} onChange={(e) => update({ name: e.target.value })} />
            </Field>
          </div>
          <Field id="req-brand" label="Brand" required={marked("brandId")} error={errors.brandId} hint={model ? `${model} brand` : undefined}>
            <Pick id="req-brand" disabled={readOnly} value={form.brandId} placeholder="Choose a brand" options={p.db.brands.map((b) => ({ value: b.id, label: b.name }))}
              onChange={(brandId) => {
                const focusFits = !focusAreaBrandOf(form.focusAreaId, p.focusAreas) || focusAreaBrandOf(form.focusAreaId, p.focusAreas) === brandId;
                const personasFit = new Set(personasForBrands(p.db.customerPersonas, [brandId]).map((x) => x.id));
                update({
                  brandId, outputType: "", channelKind: channelsForBrand(brandId, p.edb).some((c) => c.kind === form.channelKind) ? form.channelKind : "",
                  ...(focusFits ? {} : { focusAreaId: "", goalId: "" }),
                  personaIds: form.personaIds.filter((id) => personasFit.has(id)),
                  ...(ownersFor(brandId).some((o) => o.id === form.ownerStakeholderId) ? {} : { ownerStakeholderId: p.actorId }),
                });
              }} />
          </Field>
          <Field id="req-focus" label="Focus area" required={marked("focusAreaId")} error={errors.focusAreaId}>
            <Pick id="req-focus" disabled={readOnly} value={form.focusAreaId} placeholder="Choose a focus area" options={focusOptions.map((f) => ({ value: f.id, label: f.name }))}
              onChange={(focusAreaId) => update({ focusAreaId, goalId: p.goals.find((g) => g.id === form.goalId)?.focusAreaId === focusAreaId ? form.goalId : "" })} />
          </Field>
          <Field id="req-goal" label="Goal" required={marked("goalId")} error={errors.goalId} hint="Retired goals are not offered.">
            <Pick id="req-goal" disabled={readOnly} value={form.goalId} placeholder="Choose a goal" options={goalOptions.map((g) => ({ value: g.id, label: g.title }))}
              onChange={(goalId) => update({ goalId, focusAreaId: p.goals.find((g) => g.id === goalId)?.focusAreaId ?? form.focusAreaId })} />
          </Field>
          <Field id="req-output" label="Output type" required={marked("outputType")} error={errors.outputType}>
            <Pick id="req-output" disabled={readOnly || !model} value={form.outputType} placeholder={model ? "Choose an output type" : "Choose a brand first"}
              options={(model ? outputTypesFor(model) : []).map((o) => ({ value: o, label: o }))} onChange={(outputType) => update({ outputType })} />
          </Field>
          {/* WF-007 (PLAN-006): an event budget names its event, and goes on to the Trade Events Manager. */}
          <Field id="req-event" label="Event" required={eventFieldError(p.role, {}) !== undefined} error={errors.eventId} hint="For a budget that pays for an event.">
            <Pick id="req-event" disabled={readOnly} value={form.eventId ?? ""} placeholder="No event"
              options={eventOptions(p.db.events, form.brandId, p.db.campaigns, TODAY, stored?.eventId).map((e) => ({ value: e.id, label: `${e.name}, ${fmtDateShort(e.startDate)}` }))}
              onChange={(eventId) => update({ eventId: eventId || undefined })} />
          </Field>
          {/* PLAN-007: a regional role's request is for its own region. */}
          <Field id="req-region" label="Region" hint={p.fixedRegionId ? "Fixed to your region." : "The market the request is for."}>
            <Pick id="req-region" disabled={readOnly || Boolean(p.fixedRegionId)} value={form.regionId ?? ""} placeholder="Any region"
              options={p.db.regions.map((r) => ({ value: r.id, label: r.name }))} onChange={(regionId) => update({ regionId: regionId || undefined })} />
          </Field>
          <Field id="req-channel" label="Channel" required={marked("channelKind")} error={errors.channelKind}>
            <Pick id="req-channel" disabled={readOnly} value={form.channelKind} placeholder="Choose a channel" options={channels.map((c) => ({ value: c.kind, label: c.name }))} onChange={(channelKind) => update({ channelKind })} />
          </Field>
          <Field id="req-budget" label={amountFieldLabel("Requested budget")} required={marked("requestedBudget")} error={errors.requestedBudget}>
            <Input id="req-budget" inputMode="decimal" value={budgetText}
              onChange={(e) => {
                setBudgetText(e.target.value);
                const held = heldFromAmountText(e.target.value, initial.requestedBudget || undefined);
                update({ requestedBudget: Number.isNaN(held) ? 0 : held });
              }} />
          </Field>
          <Field id="req-owner" label="Owner" required={marked("ownerStakeholderId")} error={errors.ownerStakeholderId}>
            <Pick id="req-owner" disabled={readOnly} value={form.ownerStakeholderId} placeholder="Choose an owner" options={ownerOptions.map((s) => ({ value: s.id, label: `${s.name}, ${s.role}` }))} onChange={(ownerStakeholderId) => update({ ownerStakeholderId })} />
          </Field>
          <Field id="req-date" label="Required by" required={marked("requiredBy")} error={errors.requiredBy}>
            <Input id="req-date" type="date" value={form.requiredBy} onChange={(e) => update({ requiredBy: e.target.value })} />
          </Field>
          <Field id="req-files" label="Attachments" hint="The demo keeps the file name only. No file content is stored.">
            <Input id="req-files" type="file" multiple
              onChange={(e) => { update({ attachments: [...new Set([...form.attachments, ...[...(e.target.files ?? [])].map((f) => f.name)])] }); e.target.value = ""; }} />
            {form.attachments.map((name) => (
              <span key={name} className="mr-1 mt-1 inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs">
                <FileText className="h-3 w-3" aria-hidden="true" /> {name}
                <button type="button" aria-label={`Remove ${name}`} onClick={() => update({ attachments: form.attachments.filter((a) => a !== name) })}><X className="h-3 w-3" /></button>
              </span>
            ))}
          </Field>

          <div className="sm:col-span-2">
            <Field id="req-personas" label="Target personas" required={marked("personaIds")} error={errors.personaIds}>
              <div id="req-personas" className="grid gap-1 rounded-md border p-2 sm:grid-cols-2">
                {personaOptions.map((persona) => (
                  <label key={persona.id} className="flex items-center gap-2 text-sm">
                    <Checkbox disabled={readOnly} checked={form.personaIds.includes(persona.id)}
                      onCheckedChange={(on) => update({ personaIds: on ? [...form.personaIds, persona.id] : form.personaIds.filter((id) => id !== persona.id) })} />
                    {persona.name}
                  </label>
                ))}
              </div>
            </Field>
          </div>

          <div className="space-y-2 sm:col-span-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium">Scoring inputs, 0 to 10, higher is better</h3>
              <ScoreBar value={scoreRequest(form.scores, p.weights)} />
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {SCORE_CRITERIA.map((c) => (
                <Field key={c} id={`req-score-${c}`} label={`${SCORE_CRITERION_LABELS[c]} (weight ${p.weights[c]})`}>
                  <Input id={`req-score-${c}`} type="number" min={0} max={10} value={form.scores[c]}
                    onChange={(e) => update({ scores: { ...form.scores, [c]: Math.min(10, Math.max(0, Number(e.target.value))) } })} />
                </Field>
              ))}
            </div>
          </div>
        </fieldset>

        <section className="space-y-2 rounded-md border p-3" aria-label="Past post-launch reviews">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium">Past post-launch reviews</h3>
            <SimulatedLabel>From the learning base</SimulatedLabel>
          </div>
          {!form.focusAreaId || !form.channelKind ? (
            <p className="text-xs text-muted-foreground">Choose a focus area and a channel to see up to five matching reviews.</p>
          ) : suggestions.length === 0 ? (
            <p className="text-xs text-muted-foreground">No past review matches this focus area and channel.</p>
          ) : (
            <ul className="space-y-1">
              {suggestions.map((review) => (
                <li key={review.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate">{review.title} <span className="text-xs text-muted-foreground">{fmtDate(review.completedOn)}</span></span>
                  <Button type="button" size="sm" variant="outline" className="h-7 shrink-0" disabled={readOnly} onClick={() => attach(review.id)}>
                    {form.lessonIds.includes(review.id) ? "Open" : "Open and attach"}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {opened && (
            <div className="space-y-1 rounded-md bg-muted p-2 text-sm">
              <p className="font-medium">{opened.title}</p>
              <p><span className="text-muted-foreground">What worked: </span>{opened.whatWorked}</p>
              <p><span className="text-muted-foreground">What slipped: </span>{opened.whatSlipped}</p>
              <p><span className="text-muted-foreground">What to change: </span>{opened.whatToChange}</p>
            </div>
          )}
          {form.lessonIds.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Attached: {form.lessonIds.map((id) => reviews.find((r) => r.id === id)?.title ?? id).join("; ")}
            </p>
          )}
        </section>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>{readOnly ? "Close" : "Cancel"}</Button>
          {!readOnly && isDraft && p.rights.canCreate && <Button variant="outline" onClick={() => save("Draft")}>Save draft</Button>}
          {!readOnly && <Button onClick={submit}>{isDraft ? "Submit request" : returnedToMe ? "Resubmit to finance" : resubmitting ? "Resubmit" : "Save changes"}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function IntakeTab({ p, onRaise }: { p: Planning; onRaise: (draft: ChangeDraft) => void }) {
  const [form, setForm] = useState<IntakeForm | null>(null);
  const [deciding, setDeciding] = useState<{ request: PlanRequest; decision: RequestDecision } | null>(null);
  const [deleting, setDeleting] = useState<PlanRequest | null>(null);

  const rows = p.requests.records.filter((r) => requestInScope(r, p.unitOf(r), p.scope));
  const drafts = draftsFor(p.requests.records, p.actorId);
  const open = (r: PlanRequest) => setForm(formFromRequest(r, p.seed.requestPersonas));
  const startNew = () => setForm({ ...emptyIntakeForm(p.actorId, p.scope.brandId), ...(p.fixedRegionId ? { regionId: p.fixedRegionId } : {}) });
  /* PLAN-007: the trade roles raise trade requests (retailer, mechanic, dates, trade spend). */
  const [trading, setTrading] = useState(false);
  const tradeForm = p.rights.canRaiseTrade;
  const seesBudget = (r: PlanRequest) => p.seesMoney || requesterOf(r) === p.actorId || r.ownerStakeholderId === p.actorId;
  const personas = (r: PlanRequest) => personasOf(r, p.seed.requestPersonas).map((id) => p.db.customerPersonas.find((x) => x.id === id)?.name ?? id).join(", ");

  /* WF-001 step 2 (XC-015): Approve, Request changes or Reject, each confirmed; the last two need a reason. */
  const decide = (note: string) => {
    if (!deciding) return;
    const { request, decision } = deciding;
    const result = p.flow.decide(request, decision, note);
    setDeciding(null);
    if (result.ok === false) return void toast.error(result.error);
    toast.success(result.toast);
  };
  /* PLAN-004: a lead (the Regional Retail Manager, the VP of Retail) clears a request from their
     team on its row, as in Approvals; the CMO keeps the final decision. */
  const storeBudgets = useHeldCollection<StoreBudget>(STORE_BUDGET_COLLECTION, storeBudgetSeed()).records;
  const leadNotices = useCollection<Notification>("notifications", getSeedDB().notifications);
  const [leading, setLeading] = useState<{ request: PlanRequest; state: "Approved" | "Changes requested" } | null>(null);
  const leadsOn = (r: PlanRequest) => r.status === "Submitted" && r.leadReview?.state === "Waiting" && r.leadReview.leadStakeholderId === p.actorId;
  const decideAsLead = (note: string) => {
    if (!leading) return;
    const { request, state } = leading;
    setLeading(null);
    const chain = { people: p.flow.people, budgets: storeBudgets, events: p.db.events, at: DEMO_NOW_ISO };
    const outcome = intakeLeadDecision(request, state, p.actorId, note, { budgets: storeBudgets, requests: p.requests.records, people: p.flow.people, chain });
    if (outcome.ok === false) return void toast.error(outcome.error);
    p.requests.updateIn(request.id, { leadReview: outcome.leadReview });
    const stored = [...leadNotices.records];
    for (const notice of outcome.notices) {
      const fresh = freshNotice(notice, stored);
      stored.push(fresh);
      leadNotices.createIn(fresh);
    }
    toast.success(state === "Approved"
      ? `${request.id} cleared: waiting on ${outcome.leadReview.state === "Waiting" ? p.person(outcome.leadReview.leadStakeholderId) : `the ${PLAN_APPROVER_ROLE}`}`
      : `${request.id} sent back to ${p.person(request.leadReview?.submittedBy ?? "")}`);
  };
  const DECISION_VERB: Record<RequestDecision, string> = { Approved: "Approve", "Changes requested": "Request changes", Declined: "Reject" };
  const DECISION_CONSEQUENCE: Record<RequestDecision, string> = {
    Approved: "It enters the annual plan as a line awaiting finance, and the requester and the Finance Analyst are told.",
    "Changes requested": "It goes back to the requester as a draft to edit and submit again. Nothing enters the plan.",
    Declined: "It stays on record as rejected and cannot be resubmitted. The requester sees your reason.",
  };

  const columns: Column<PlanRequest>[] = [
    { key: "name", label: "Request", sort: (r) => r.name, csv: (r) => r.name, cell: (r) => <button type="button" className="text-left font-medium text-info hover:underline" onClick={() => open(r)}>{r.name || "Untitled draft"}</button> },
    { key: "status", label: "Status", sort: (r) => r.status, csv: (r) => r.status, cell: (r) => <span className="inline-flex items-center gap-1"><StatusBadge status={REQUEST_TONE[r.status]}>{r.status}</StatusBadge>{r.locked && <Lock className="h-3 w-3 text-muted-foreground" aria-label="Locked" />}{r.leadReview && <LeadReviewBadge review={r.leadReview} personName={p.person} next={r.status === "Submitted" ? PLAN_APPROVER_ROLE : undefined} />}{p.flow.returnedLineOf(r.id) && <StatusBadge status="Rework">Returned by finance</StatusBadge>}</span> },
    { key: "score", label: "Score", sort: (r) => requestScore(r, p.weights), csv: (r) => requestScore(r, p.weights), cell: (r) => <ScoreBar value={requestScore(r, p.weights)} /> },
    { key: "brand", label: "Brand", sort: (r) => p.brand(r.brandId), csv: (r) => p.brand(r.brandId), cell: (r) => p.brand(r.brandId) },
    { key: "focus", label: "Focus area", sort: (r) => p.focus(r.focusAreaId), csv: (r) => p.focus(r.focusAreaId), cell: (r) => p.focus(r.focusAreaId) },
    { key: "output", label: "Output type", sort: (r) => r.outputType, csv: (r) => r.outputType, cell: (r) => r.outputType },
    { key: "personas", label: "Personas", csv: personas, cell: personas },
    { key: "budget", label: "Budget", right: true, money: HELD_CURRENCY, sort: (r) => (seesBudget(r) ? r.requestedBudget : 0), csv: (r) => (seesBudget(r) ? r.requestedBudget : RESTRICTED), cell: (r) => (seesBudget(r) ? fmtCurrency(r.requestedBudget) : <Masked />) },
    { key: "owner", label: "Owner", sort: (r) => p.person(r.ownerStakeholderId), csv: (r) => p.person(r.ownerStakeholderId), cell: (r) => p.person(r.ownerStakeholderId) },
    { key: "due", label: "Required by", sort: (r) => r.requiredBy, csv: (r) => r.requiredBy, cell: (r) => (r.requiredBy ? fmtDateShort(r.requiredBy) : "Not set") },
    {
      key: "actions", label: "Actions",
      cell: (r) => {
        if (p.rights.canApprovePlan && r.status === "Submitted" && r.requesterStakeholderId !== p.actorId && (!r.leadReview || r.leadReview.state === "Approved")) {
          return (
            <div className="flex flex-wrap gap-1">
              <Button size="sm" variant="outline" className="h-7" onClick={() => setDeciding({ request: r, decision: "Approved" })}>Approve</Button>
              <Button size="sm" variant="ghost" className="h-7" onClick={() => setDeciding({ request: r, decision: "Changes requested" })}>Request changes</Button>
              <Button size="sm" variant="ghost" className="h-7" onClick={() => setDeciding({ request: r, decision: "Declined" })}>Reject</Button>
            </div>
          );
        }
        if (leadsOn(r)) {
          return (
            <div className="flex flex-wrap gap-1">
              <Button size="sm" variant="outline" className="h-7" onClick={() => setLeading({ request: r, state: "Approved" })}>Approve</Button>
              <Button size="sm" variant="ghost" className="h-7" onClick={() => setLeading({ request: r, state: "Changes requested" })}>Send back</Button>
            </div>
          );
        }
        /* WF-001: only the CMO decides; everyone else is told who the request waits on. */
        const waiting = requestWaitingOn(r, p.flow.people);
        if (waiting) return <span className="text-xs text-muted-foreground">{waiting}</span>;
        if (r.changesRequested) return <span className="block max-w-56 text-xs text-muted-foreground">Changes requested: {r.changesRequested.note}</span>;
        if (r.status === "Declined" && r.decisionNote) return <span className="block max-w-56 text-xs text-muted-foreground">Rejected: {r.decisionNote}</span>;
        return null;
      },
    },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeading
          title="My drafts"
          level={2}
          right={
            <>
              <CountChip>{plural(drafts.length, "draft")}</CountChip>
            </>
          }
          className="pb-2"
        />
        <CardContent className="space-y-2">
          {drafts.length === 0 ? (
            <p className="text-sm text-muted-foreground">You have no drafts.</p>
          ) : (
            <ul className="divide-y">
              {drafts.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                  <span className="min-w-0 truncate">{d.name || "Untitled draft"} <span className="text-xs text-muted-foreground">{d.id}</span></span>
                  <span className="flex shrink-0 gap-1">
                    <Button size="sm" variant="outline" className="h-7" onClick={() => open(d)}>Continue</Button>
                    <Button size="sm" variant="ghost" className="h-7" onClick={() => setDeleting(d)}>Delete</Button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <SectionHeading icon={<ClipboardList />} title="Requests in scope"
        summary={`${plural(rows.length, "request")} · ${rows.filter(isOpenRequest).length} open · ${rows.filter((r) => r.status === "Approved").length} in the plan`} />
      <DataList id="requests" rows={rows} columns={columns} statusOf={(r) => r.status}
        statusCards={{ label: "Filter requests by status", all: "All requests", order: REQUEST_STATUS_ORDER, tone: (s) => cardTone(REQUEST_TONE[s as IntakeStatus] ?? s) }}
        text={(r) => `${r.id} ${r.name} ${r.outputType} ${p.person(r.ownerStakeholderId)}`}
        actions={(p.rights.canSubmit || tradeForm) && (
          <span className="flex flex-wrap gap-2">
            {tradeForm && <Button size="sm" variant="outline" onClick={() => setTrading(true)}><Plus className="mr-1 h-3 w-3" /> New trade request</Button>}
            {p.rights.canSubmit && <Button size="sm" onClick={startNew}><Plus className="mr-1 h-3 w-3" /> New request</Button>}
          </span>
        )}
        empty={<EmptyState icon={ClipboardList} title="No requests in this scope" hint="Intake is where every piece of work is requested and scored." action={p.rights.canSubmit ? { label: "New request", onClick: startNew } : undefined} />}
      />

      {form && <RequestDialog p={p} initial={form} onClose={() => setForm(null)} onRaise={onRaise} />}
      {trading && <TradeRequestDialog p={p} onClose={() => setTrading(false)} />}

      <DecisionConfirm
        open={deciding !== null}
        verb={deciding ? DECISION_VERB[deciding.decision] : "Approve"}
        object={deciding?.request.name ?? ""}
        consequence={deciding ? `${DECISION_CONSEQUENCE[deciding.decision]}${deciding.decision === "Changes requested" ? "" : ` The score is fixed at ${scoreRequest(deciding.request.scores, p.weights).toFixed(1)}.`}` : ""}
        destructive={deciding?.decision === "Declined"}
        onConfirm={decide}
        onCancel={() => setDeciding(null)}
      />

      <DecisionConfirm
        open={leading !== null}
        verb={leading?.state === "Changes requested" ? "Send back" : "Approve"}
        object={leading?.request.name ?? ""}
        consequence={leading?.state === "Changes requested"
          ? "It goes back to the requester to change and resubmit to you. Nothing enters the plan."
          : `You clear it as the first review. The ${PLAN_APPROVER_ROLE} then decides whether it enters the plan.`}
        onConfirm={decideAsLead}
        onCancel={() => setLeading(null)}
      />

      <Confirm open={deleting !== null} onCancel={() => setDeleting(null)} title="Delete this draft?" confirm="Delete draft"
        description={`${deleting?.name || "Untitled draft"} will be removed. This cannot be undone.`}
        onConfirm={() => { if (deleting) p.requests.removeFrom(deleting.id); setDeleting(null); }} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* FR-1.2.02: scoring                                                  */
/* ------------------------------------------------------------------ */

function ScoringTab({ p }: { p: Planning }) {
  const [draft, setDraft] = useState<ScoreWeights>(p.weights);
  const [errors, setErrors] = useState<ReturnType<typeof validateWeights>>({});
  const editable = p.rights.canSetWeights;
  const total = SCORE_CRITERIA.reduce((sum, c) => sum + draft[c], 0);
  const openRows = p.requests.records.filter((r) => isOpenRequest(r) && requestInScope(r, p.unitOf(r), p.scope));

  const save = () => {
    const found = validateWeights(draft);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    /* Every request, not the scoped rows: the change re-scores all of them. */
    const log = applyWeightChange(p.requests.records, p.weights, draft, p.actorId, nextId(p.weightLog.records, "WLG-"));
    if (!log) return void toast.info("No weight changed");
    p.weightSets.updateIn(p.weightSets.records[0].id, { weights: draft, setBy: p.actorId, setAt: DEMO_NOW_ISO });
    p.weightLog.createIn(log);
    toast.success(`Re-scored ${plural(log.rescored.length, "open request")}`);
  };

  const describe = (log: WeightChange) =>
    SCORE_CRITERIA.filter((c) => log.before[c] !== log.after[c]).map((c) => `${SCORE_CRITERION_LABELS[c]} ${log.before[c]} to ${log.after[c]}`).join(", ");

  const rankColumns: Column<PlanRequest>[] = [
    { key: "name", label: "Open request", sort: (r) => r.name, csv: (r) => r.name, cell: (r) => r.name || "Untitled draft" },
    { key: "status", label: "Status", sort: (r) => r.status, csv: (r) => r.status, cell: (r) => <StatusBadge status={REQUEST_TONE[r.status]}>{r.status}</StatusBadge> },
    { key: "score", label: "Score", sort: (r) => requestScore(r, p.weights), csv: (r) => requestScore(r, p.weights), cell: (r) => <ScoreBar value={requestScore(r, p.weights)} /> },
    ...SCORE_CRITERIA.map((c): Column<PlanRequest> => ({ key: c, label: SCORE_CRITERION_LABELS[c], right: true, sort: (r) => r.scores[c], csv: (r) => r.scores[c], cell: (r) => r.scores[c] })),
  ];
  const logColumns: Column<WeightChange>[] = [
    { key: "at", label: "When", sort: (l) => l.at, csv: (l) => l.at, cell: (l) => fmtStamp(l.at) },
    { key: "who", label: "Set by", sort: (l) => p.person(l.actorStakeholderId), csv: (l) => p.person(l.actorStakeholderId), cell: (l) => p.person(l.actorStakeholderId) },
    { key: "change", label: "Change", csv: describe, cell: describe },
    {
      key: "rescored", label: "Re-scored", sort: (l) => l.rescored.length, csv: (l) => l.rescored.length,
      cell: (l) => l.rescored.length === 0 ? "None open" : (
        <details>
          <summary className="cursor-pointer">{plural(l.rescored.length, "request")}</summary>
          <ul className="mt-1 text-xs text-muted-foreground">{l.rescored.map((e) => <li key={e.requestId}>{e.name || e.requestId}: {e.before.toFixed(1)} to {e.after.toFixed(1)}</li>)}</ul>
        </details>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeading
          title="Scoring weights"
          description="Set by the CMO and visible to everyone who raises a request. A change re-scores all open requests. Decided requests keep the score they were decided on."
          right={
            <>
              <CountChip className="shrink-0">{SCORE_CRITERIA.length} criteria</CountChip>
            </>
          }
          className="pb-2"
        />
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {SCORE_CRITERIA.map((c) => (
              <Field key={c} id={`weight-${c}`} label={SCORE_CRITERION_LABELS[c]} error={errors[c]}>
                <Input id={`weight-${c}`} type="number" min={0} max={100} disabled={!editable} value={draft[c]} onChange={(e) => setDraft({ ...draft, [c]: Number(e.target.value) })} />
              </Field>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className={cn("text-sm tabular-nums", total !== 100 && "text-destructive")}>Total {total} of 100</span>
            {errors.total && <span className="text-xs text-destructive">{errors.total}</span>}
            {editable ? <Button size="sm" className="ml-auto" onClick={save}>Save weights</Button> : <span className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground"><Lock className="h-3 w-3" aria-hidden="true" /> Set by the CMO</span>}
          </div>
        </CardContent>
      </Card>
      <SectionHeading icon={<ListChecks />} title="Open request ranking" summary={`${plural(openRows.length, "open request")} in scope, scored on the current weights`} />
      <DataList id="scores" rows={openRows} columns={rankColumns} text={(r) => r.name} statusOf={(r) => r.status}
        empty={<EmptyState icon={ClipboardList} title="No open requests in this scope" hint="Open requests are ranked here by their weighted score." />} />
      <SectionHeading icon={<History />} title="Weight change log" summary={plural(p.weightLog.records.length, "change")} />
      <DataList id="weight-log" rows={p.weightLog.records} columns={logColumns} text={describe} empty={<p className="text-sm text-muted-foreground">No weight has changed yet.</p>} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* FR-1.2.03: capacity                                                 */
/* ------------------------------------------------------------------ */

const WEEK_WIDTH = 68;
const NAME_WIDTH = 210;

function CapacityTab({ p, staged, setStaged }: { p: Planning; staged: CapacityTask[] | null; setStaged: (tasks: CapacityTask[] | null) => void }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; startX: number; delta: number } | null>(null);
  const [warning, setWarning] = useState<OverAllocatedPerson[] | null>(null);

  const weeks = planningWeeks();
  const editable = p.rights.canEditPlan;
  const people = p.seed.people;
  const priorities = [...p.priorities.records].sort((a, b) => a.rank - b.rank);
  const current = staged ?? p.tasks.records;
  const shown = drag && drag.delta !== 0 ? moveTask(current, drag.id, drag.delta, weeks) : current;
  const inScope = people.filter((x) => personInScope(x, p.scope));
  const teams = [...new Set(inScope.map((x) => x.team))];
  const over = overAllocations(people, shown, priorities);
  const overInScope = over.filter((o) => inScope.some((x) => x.id === o.personId));
  const selected = current.find((t) => t.id === selectedId) ?? null;
  const unsaved = staged ? changedTasks(p.tasks.records, staged).length : 0;

  const persist = () => {
    for (const task of changedTasks(p.tasks.records, current)) p.tasks.updateIn(task.id, task);
    setStaged(null);
    setWarning(null);
    toast.success("Capacity plan saved");
  };
  /* The whole team and every task, so the warning names people the scope hides. */
  const save = () => {
    const affected = overAllocations(people, current, priorities);
    if (affected.length > 0) setWarning(affected);
    else persist();
  };

  const startDrag = (e: PointerEvent<HTMLButtonElement>, task: CapacityTask) => {
    setSelectedId(task.id);
    if (!editable) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ id: task.id, startX: e.clientX, delta: 0 });
  };
  const moveDrag = (e: PointerEvent<HTMLButtonElement>) => {
    if (drag) setDrag({ ...drag, delta: Math.round((e.clientX - drag.startX) / WEEK_WIDTH) });
  };
  const endDrag = () => {
    if (drag && drag.delta !== 0) setStaged(moveTask(current, drag.id, drag.delta, weeks));
    setDrag(null);
  };
  const nudge = (e: KeyboardEvent<HTMLButtonElement>, task: CapacityTask) => {
    if (!editable || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    e.preventDefault();
    setStaged(moveTask(current, task.id, e.key === "ArrowLeft" ? -1 : 1, weeks));
  };
  const shiftBrand = (brandId: string, direction: -1 | 1) => {
    for (const row of shiftBrandPriority(priorities, brandId, direction)) {
      if (row.rank !== priorities.find((x) => x.id === row.id)?.rank) p.priorities.updateIn(row.id, { rank: row.rank });
    }
  };

  const grid = { gridTemplateColumns: `${NAME_WIDTH}px repeat(${weeks.length}, ${WEEK_WIDTH}px)` };
  /* The grid's own cells, summed by week, so the chart moves with a drag before it is saved. */
  const weekLoads = weeks.map((week) => {
    const loads = inScope.map((person) => ({ hours: weekLoad(shown, person.id, week), capacity: person.weeklyCapacityHours }));
    return {
      week,
      hours: loads.reduce((sum, l) => sum + l.hours, 0),
      capacity: loads.reduce((sum, l) => sum + l.capacity, 0),
      peopleOver: loads.filter((l) => l.hours > l.capacity).length,
    };
  });
  const tasksInScope = shown.filter((t) => inScope.some((x) => x.id === t.personId)).length;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeading
          title="Brand priority"
          description="People are shared across brands. When someone is over capacity, items are listed in this order, so the last one named is the first to move."
          right={
            <>
              <CountChip className="shrink-0">{plural(priorities.length, "brand")}</CountChip>
            </>
          }
          className="pb-2"
        />
        <CardContent>
          <ol className="flex flex-wrap gap-2">
            {priorities.map((row, index) => (
              <li key={row.id} className="inline-flex items-center gap-1 rounded border px-2 py-1 text-sm">
                <span className="tabular-nums text-muted-foreground">{row.rank}.</span> {p.brand(row.id)}
                {editable && (
                  <>
                    <button type="button" aria-label={`Raise ${p.brand(row.id)}`} disabled={index === 0} className="rounded-sm transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30" onClick={() => shiftBrand(row.id, -1)}><ChevronLeft className="h-3 w-3" /></button>
                    <button type="button" aria-label={`Lower ${p.brand(row.id)}`} disabled={index === priorities.length - 1} className="rounded-sm transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30" onClick={() => shiftBrand(row.id, 1)}><ChevronRight className="h-3 w-3" /></button>
                  </>
                )}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      {inScope.length > 0 && <CapacityLoadChart weeks={weekLoads} people={inScope.length} />}

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">
          {editable ? "Drag a bar along the weeks, or select it and use the arrow keys." : "Only the planning lead can change allocations."}
        </span>
        {unsaved > 0 && (
          <span className="ml-auto flex items-center gap-2">
            <span className="text-muted-foreground">{plural(unsaved, "unsaved change")}</span>
            <Button size="sm" variant="ghost" onClick={() => setStaged(null)}>Discard</Button>
            <Button size="sm" onClick={save}>Save allocations</Button>
          </span>
        )}
      </div>

      {inScope.length === 0 ? (
        <EmptyState icon={ClipboardList} title="Nobody in this scope" hint="The planner shows hours against capacity for each person. Widen the scope to see the team." />
      ) : (
        <ChartCard
          title="Allocation by person"
          basis={`Hours a week against each person's capacity, ${fmtDateShort(weeks[0])} to ${fmtDateShort(weeks[weeks.length - 1])} (${plural(weeks.length, "week")}). Each cell reads allocated over capacity.`}
          action={<CountChip>{plural(inScope.length, "person", "people")} · {plural(tasksInScope, "task")}</CountChip>}
          legend={[
            { label: "Allocated task", colour: CHART_PRIMARY },
            { label: "Over capacity", colour: CHART_DESTRUCTIVE },
          ]}
        >
          <div className="overflow-x-auto rounded-md border">
            <div className="grid min-w-max text-xs" style={grid}>
              <div className="sticky left-0 z-10 border-b bg-background p-2 font-medium">Team and person</div>
              {weeks.map((week) => <div key={week} className="border-b border-l p-2 text-center font-medium">{fmtDateShort(week)}</div>)}
              {teams.map((team) => (
                <div key={team} className="contents">
                  <div className="col-span-full border-b bg-muted px-2 py-1 font-medium">{team}</div>
                  {inScope.filter((x) => x.team === team).map((person) => (
                    <div key={person.id} className="contents">
                      <div className="sticky left-0 z-10 border-b bg-background p-2">
                        <div className="font-medium">{person.name}</div>
                        <div className="text-muted-foreground">{person.weeklyCapacityHours} h a week</div>
                      </div>
                      {weeks.map((week) => {
                        const hours = weekLoad(shown, person.id, week);
                        const breach = hours > person.weeklyCapacityHours;
                        return (
                          <div key={week} className={cn("border-b border-l p-2 text-center tabular-nums", breach && "bg-destructive/10 font-medium text-destructive")} aria-label={`${person.name}, week of ${fmtDateShort(week)}: ${hours} of ${person.weeklyCapacityHours} hours`}>
                            {hours}/{person.weeklyCapacityHours}
                          </div>
                        );
                      })}
                      {shown.filter((t) => t.personId === person.id).map((task) => {
                        const start = Math.max(0, weeks.indexOf(task.startWeek));
                        const span = Math.min(task.weeks, weeks.length - start);
                        const breached = over.some((o) => o.personId === person.id && o.weeks.some((w) => weeksOfTask(task).includes(w.week)));
                        return (
                          <div key={task.id} className="contents">
                            <div className="sticky left-0 z-10 truncate border-b bg-background px-2 py-1 text-muted-foreground" title={task.name}>{p.brand(task.brandId)}</div>
                            <div className="relative h-7 border-b" style={{ gridColumn: "2 / -1" }}>
                              <button type="button"
                                className={cn(
                                  "absolute inset-y-0.5 touch-none truncate rounded border px-1.5 text-left",
                                  breached ? "border-destructive/40 bg-destructive/10 text-destructive" : "border-info/30 bg-info/10",
                                  editable ? "cursor-grab active:cursor-grabbing" : "cursor-default",
                                  selectedId === task.id && "ring-2 ring-ring",
                                )}
                                style={{ left: start * WEEK_WIDTH, width: span * WEEK_WIDTH - 2 }}
                                aria-label={`${task.name}, ${task.hoursPerWeek} hours a week from ${fmtDateShort(task.startWeek)}`}
                                onPointerDown={(e) => startDrag(e, task)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={() => setDrag(null)}
                                onFocus={() => setSelectedId(task.id)} onKeyDown={(e) => nudge(e, task)}
                              >
                                {task.name} · {task.hoursPerWeek} h
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </ChartCard>
      )}

      {selected && (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-3 p-3 text-sm">
            <span className="min-w-0 flex-1 font-medium">{selected.name}</span>
            {selected.requestId && <span className="text-xs text-muted-foreground">{selected.requestId}</span>}
            <span className="inline-flex items-center gap-1">
              <Button size="icon" variant="outline" className="h-7 w-7" aria-label="Move a week earlier" disabled={!editable} onClick={() => setStaged(moveTask(current, selected.id, -1, weeks))}><ChevronLeft className="h-3 w-3" /></Button>
              <span className="w-16 text-center tabular-nums">{fmtDateShort(selected.startWeek)}</span>
              <Button size="icon" variant="outline" className="h-7 w-7" aria-label="Move a week later" disabled={!editable} onClick={() => setStaged(moveTask(current, selected.id, 1, weeks))}><ChevronRight className="h-3 w-3" /></Button>
            </span>
            <span className="inline-flex items-center gap-1">
              <Button size="icon" variant="outline" className="h-7 w-7" aria-label="One hour fewer a week" disabled={!editable || selected.hoursPerWeek <= 1} onClick={() => setStaged(setTaskHours(current, selected.id, selected.hoursPerWeek - 1))}><Minus className="h-3 w-3" /></Button>
              <span className="w-12 text-center tabular-nums">{selected.hoursPerWeek} h</span>
              <Button size="icon" variant="outline" className="h-7 w-7" aria-label="One hour more a week" disabled={!editable || selected.hoursPerWeek >= MAX_TASK_HOURS} onClick={() => setStaged(setTaskHours(current, selected.id, selected.hoursPerWeek + 1))}><Plus className="h-3 w-3" /></Button>
            </span>
            <div className="w-56">
              <Pick id="task-person" disabled={!editable} value={selected.personId} placeholder="Assign to" options={people.map((x) => ({ value: x.id, label: x.name }))} onChange={(personId) => setStaged(reassignTask(current, selected.id, personId))} />
            </div>
          </CardContent>
        </Card>
      )}

      {over.length > 0 && (
        <Card className="border-destructive/30">
          <CardHeading
            title={<span className="text-destructive">Over capacity</span>}
            icon={<TriangleAlert />}
            tone="destructive"
            right={<CountChip>{plural(overInScope.length, "person", "people")} in scope</CountChip>}
            className="pb-2"
          />
          <CardContent><OverList people={overInScope} /></CardContent>
          {over.length > overInScope.length && <CardContent className="pt-0 text-xs text-muted-foreground">{plural(over.length - overInScope.length, "more person", "more people")} over capacity outside the active scope.</CardContent>}
        </Card>
      )}

      <Confirm open={warning !== null} wide onCancel={() => setWarning(null)} onConfirm={persist} cancel="Keep editing" confirm="Save over-allocation"
        title={`${plural(warning?.length ?? 0, "person", "people")} would exceed capacity`}
        description="This covers the whole team, including anyone outside the active scope. Save anyway?">
        <OverList people={warning ?? []} />
      </Confirm>
    </div>
  );
}

function OverList({ people }: { people: OverAllocatedPerson[] }) {
  return (
    <ul className="space-y-2 text-sm">
      {people.map((person) => (
        <li key={person.personId}>
          <span className="font-medium">{person.name}</span> <span className="text-xs text-muted-foreground">{person.team}</span>
          <ul className="text-xs">
            {person.weeks.map((w) => (
              <li key={w.week}>
                <span className="tabular-nums text-destructive">Week of {fmtDateShort(w.week)}: {w.hours} of {w.capacity} h</span> <span className="text-muted-foreground">{w.items.join(", ")}</span>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ */
/* FR-1.2.04: annual plan, lock and change requests                    */
/* ------------------------------------------------------------------ */

function LineDialog({ p, line, onClose, onRaise }: { p: Planning; line: PlanLine; onClose: () => void; onRaise: (draft: ChangeDraft) => void }) {
  const [name, setName] = useState(line.name);
  /* Report N2: typed in the currency the line is shown in, named on the field; held as stored. */
  const [plannedText, setPlannedText] = useState(shownAmountText(line.planned));
  const planned = heldFromAmountText(plannedText, line.planned);
  const [refusal, setRefusal] = useState<string | null>(null);
  const target = planEditTarget(line);
  const patch = linePatch(line, { name, planned });
  /* Report R01: a line is never cut below what is spent or committed on it, and stays within the ceiling. */
  const amountError = plannedAmountProblem(planned, spentOnLine(line, p.seed.commitments)) ?? undefined;
  const invalid = !name.trim() || amountError !== undefined;

  const save = () => {
    const verdict = guardPlanEdit(target, patch, p.changes.records);
    if (verdict.ok === false) return setRefusal(verdict.error);
    if (target.kind === "request") p.requests.updateIn(target.id, patch);
    else p.lines.updateIn(target.id, patch);
    if (verdict.changeRequestId) p.changes.updateIn(verdict.changeRequestId, { status: "Applied" });
    toast.success("Plan item saved");
    onClose();
  };
  const raise = () => {
    const budgetKey = target.kind === "request" ? "requestedBudget" : "planned";
    const before = Object.fromEntries(Object.keys(patch).map((key) => [key, key === budgetKey ? line.planned : line.name]));
    onClose();
    onRaise({ kind: target.kind, id: target.id, name: line.name, before, patch });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit plan item</DialogTitle>
          <DialogDescription>{line.locked ? "This item is locked. Saving needs an approved change request for these values." : target.approved ? "This item is approved. A change to its budget goes back for approval through a change request." : "This item is not locked yet."}</DialogDescription>
        </DialogHeader>
        {refusal && <Refusal message={refusal} onRaise={p.rights.canSubmit || p.rights.canEditPlan ? raise : undefined} />}
        <Field id="line-name" label="Name" required error={name.trim() ? undefined : "Name the plan item."}>
          <Input id="line-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field id="line-planned" label={amountFieldLabel("Planned")} required error={amountError}>
          <Input id="line-planned" inputMode="decimal" value={plannedText} onChange={(e) => setPlannedText(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={invalid || Object.keys(patch).length === 0}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ChangeDialog({ p, draft, onClose }: { p: Planning; draft: ChangeDraft; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<ReturnType<typeof validateChangeRequest>>({});
  /* Report R29: the rules set the approver (brand and market, never the requester); nobody picks one.
     Report R01: above the CMO threshold that approver is the CMO. */
  const item = draft.kind === "request" ? p.requests.records.find((r) => r.id === draft.id) : p.plan.find((l) => l.id === draft.id);
  const ruled = item
    ? changeApproverFor({ brandId: item.brandId, regionIds: item.regionIds ?? [] }, p.actorId, p.flow.people, (person) => seededHeldScope(person.id).regionIds, changeAmount(draft))
    : undefined;
  const candidates = ruled ? [ruled] : [];
  const approver = ruled?.id ?? "";

  /* PLAN-011: a change to a line that books media goes to the Paid Media Manager first. */
  const reviewer = mediaReviewerFor({ targetKind: draft.kind, targetId: draft.id }, p.plan.find((l) => l.id === draft.id)?.brandId, p.seed.commitments, p.flow.people, p.actorId);

  const submit = () => {
    const record = { reason, approverStakeholderId: approver, requesterStakeholderId: p.actorId, patch: draft.patch };
    const found = validateChangeRequest(record, candidates);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const id = p.changes.createIn(
      { ...record, reason: reason.trim(), targetKind: draft.kind, targetId: draft.id, targetName: draft.name, before: draft.before, status: "Requested", raisedAt: DEMO_NOW_ISO, ...(reviewer ? { reviewerStakeholderId: reviewer.id } : {}) },
      "CHG-",
    );
    toast.success(reviewer ? `${id} sent to ${reviewer.name} for review, then ${p.person(approver)}` : `${id} sent to ${p.person(approver)}`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Raise a change request</DialogTitle>
          <DialogDescription>{draft.name}</DialogDescription>
        </DialogHeader>
        <ul className="list-disc pl-5 text-sm">{describePatch(draft, p.money).map((l) => <li key={l}>{l}</li>)}</ul>
        {errors.patch && <p className="text-xs text-destructive">{errors.patch}</p>}
        <Field id="chg-reason" label="Reason" required error={errors.reason}>
          <Textarea id="chg-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {reviewer && <p className="text-sm">Reviewer: {reviewer.name}. This line books media, so the review comes before the approver.</p>}
        <Field id="chg-approver" label="Approver" error={errors.approverStakeholderId}>
          <p id="chg-approver" data-testid="chg-approver" className="text-sm">
            {ruled ? `${ruled.name}, ${ruled.role}. Set by the rules: the approver of plan changes who holds this brand and market.` : NO_CHANGE_APPROVER}
          </p>
        </Field>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit}>Send for approval</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** PLAN-013: "Sparkle Dish Multi-buy Season — India planned €485,528 → €509,804. The Campaign Manager then applies it." */
function changeConsequence(change: ChangeRequest, decision: "Approved" | "Rejected", p: Planning): string {
  const what = describePatch(change, p.money).join("; ");
  const subject = `${change.targetName}: ${what}.`;
  if (decision === "Rejected") return `${subject} The change is not made, and ${p.person(change.requesterStakeholderId)} reads your reason.`;
  if (changeAwaitsReview(change)) return `${subject} It then goes to ${p.person(change.approverStakeholderId)} to decide.`;
  return `${subject} ${p.person(change.requesterStakeholderId)} then applies it.`;
}

function PlanTab({ p, onRaise }: { p: Planning; onRaise: (draft: ChangeDraft) => void }) {
  const navigate = useNavigate();
  const [editing, setEditing] = useState<PlanLine | null>(null);
  const [confirmLock, setConfirmLock] = useState(false);
  const [planView, setPlanView] = useState<"list" | "timeline">("list");
  /* The id, not the line, so the sheet follows an edit or a lock made while it is open. */
  const [detailId, setDetailId] = useState<string | null>(null);
  const lockState = quarterLockState(p.locks.records);
  const preview = lockPlan(p.requests.records, p.plan, p.locks.records, p.actorId);
  const toLock = preview.ok ? preview.lock.itemIds.length : 0;
  const rows = p.plan.filter((l) => lineInScope(l, p.scope));
  const planIds = new Set(rows.flatMap((l) => [l.id, l.requestId ?? l.id]));
  const changeRows = p.changes.records.filter((c) => planIds.has(c.targetId));
  const lockRecordOf = (l: PlanLine) => p.locks.records.find((x) => x.itemIds.includes(l.requestId ?? l.id));
  const lockOf = (l: PlanLine) => lockRecordOf(l)?.quarter ?? "";
  const detail = rows.find((l) => l.id === detailId) ?? null;
  const detailRequest = detail?.requestId ? p.requests.records.find((r) => r.id === detail.requestId) : undefined;
  const lockedCount = rows.filter((l) => l.locked).length;
  const fiscalYear = TODAY.slice(0, 4);

  const lock = () => {
    const result = lockPlan(p.requests.records, p.plan, p.locks.records, p.actorId);
    setConfirmLock(false);
    if (result.ok === false) return void toast.error(result.error);
    result.requestIds.forEach((id) => p.requests.updateIn(id, { locked: true }));
    result.lineIds.forEach((id) => p.lines.updateIn(id, { locked: true }));
    p.locks.createIn(result.lock);
    toast.success(`${result.lock.quarter} locked: ${plural(result.lock.itemIds.length, "item")}`);
  };

  /* PLAN-013: each decision is confirmed (a reason to reject), toasted and told. PLAN-011: the media review first. */
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const [deciding, setDeciding] = useState<{ change: ChangeRequest; decision: "Approved" | "Rejected" } | null>(null);
  const tell = (notices: readonly Notification[]) => notices.forEach((n) => notifications.createIn(n));
  const decide = (note: string) => {
    if (!deciding) return;
    const { change, decision } = deciding;
    setDeciding(null);
    const reviewing = changeAwaitsReview(change);
    const result = reviewing ? reviewChangeRequest(change, decision, p.actorId, note) : decideChangeRequest(change, decision, p.actorId, note.trim(), p.role);
    if (result.ok === false) return void toast.error(result.error);
    p.changes.updateIn(change.id, result.patch);
    const told = changeDecisionNotices(change, decision, {
      actorId: p.actorId, actorName: p.person(p.actorId), requesterName: p.person(change.requesterStakeholderId),
      approverName: p.person(change.approverStakeholderId), note, reviewing, existingIds: new Set(notifications.records.map((n) => n.id)),
    });
    tell(told.notices);
    toast.success(told.toast);
  };

  const apply = (change: ChangeRequest) => {
    const locked = change.targetKind === "request" ? p.requests.records.find((r) => r.id === change.targetId)?.locked : p.plan.find((l) => l.id === change.targetId)?.locked;
    const approved = change.targetKind === "request" ? isApprovedRequest(p.requests.records.find((r) => r.id === change.targetId)) : Boolean(p.plan.find((l) => l.id === change.targetId)?.budgetApproved);
    const verdict = guardPlanEdit({ id: change.targetId, locked: locked ?? false, approved }, change.patch, p.changes.records);
    if (verdict.ok === false) return void toast.error(verdict.error);
    if (change.targetKind === "request") p.requests.updateIn(change.targetId, change.patch);
    else p.lines.updateIn(change.targetId, change.patch);
    p.changes.updateIn(change.id, { status: "Applied" });
    tell(changeAppliedNotices(change, { actorId: p.actorId, people: p.flow.people, existingIds: new Set(notifications.records.map((n) => n.id)) }));
    toast.success(`${change.id} applied`);
  };

  const describe = (c: ChangeRequest) => describePatch(c, p.money).join("; ");

  const lineColumns: Column<PlanLine>[] = [
    { key: "name", label: "Plan item", sort: (l) => l.name, csv: (l) => l.name, cell: (l) => (l.campaignId ? <Link to={`/campaigns/${l.campaignId}`} className="font-medium text-info hover:underline">{l.name}</Link> : <span className="font-medium">{l.name}</span>) },
    { key: "source", label: "Source", sort: (l) => l.source, csv: (l) => l.source, cell: (l) => (l.source === "campaign" ? "Campaign budget" : `Request ${l.requestId}`) },
    { key: "brand", label: "Brand", sort: (l) => p.brand(l.brandId), csv: (l) => p.brand(l.brandId), cell: (l) => p.brand(l.brandId) },
    {
      key: "planned", label: "Planned", right: true, money: HELD_CURRENCY, sort: (l) => (p.seesMoney ? l.planned : 0), csv: (l) => (p.seesMoney ? l.planned : RESTRICTED),
      cell: (l) => {
        /* Report R01: the approved figure stands while a change to it waits. */
        const reapproval = reapprovalOf(l.requestId ?? l.id, p.changes.records);
        return (
          <span className="block">
            {p.seesMoney ? fmtCurrency(l.planned) : <Masked />}
            {reapproval && <StatusBadge status="Requested" className="ml-1">{reapproval}</StatusBadge>}
          </span>
        );
      },
    },
    { key: "lock", label: "Lock", sort: (l) => (l.locked ? 1 : 0), csv: (l) => (l.locked ? `Locked ${lockOf(l)}`.trim() : "Open"), cell: (l) => (l.locked ? <span className="inline-flex items-center gap-1 text-sm"><Lock className="h-3 w-3" aria-hidden="true" /> {lockOf(l) || "Locked"}</span> : <span className="inline-flex items-center gap-1 text-sm text-muted-foreground"><Unlock className="h-3 w-3" aria-hidden="true" /> Open</span>) },
    { key: "actions", label: "Actions", cell: (l) => p.seesMoney && (p.rights.canEditPlan || (l.locked && p.rights.canSubmit)) && <Button size="sm" variant="outline" className="h-7" onClick={() => setEditing(p.rawLine(l.id) ?? l)}>Edit</Button> },
    {
      key: "open", label: "Details", quiet: true,
      cell: (l) => (
        <button type="button" aria-label={`Open details for ${l.name}`} className={ROW_OPEN} onClick={() => setDetailId(l.id)}>
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      ),
    },
  ];

  const changeColumns: Column<ChangeRequest>[] = [
    { key: "id", label: "Change", sort: (c) => c.id, csv: (c) => c.id, cell: (c) => <span className={CODE}>{c.id}</span> },
    { key: "item", label: "Plan item", sort: (c) => c.targetName, csv: (c) => c.targetName, cell: (c) => c.targetName },
    { key: "what", label: "Requested change", csv: describe, cell: describe },
    { key: "reason", label: "Reason", csv: (c) => c.reason, cell: (c) => c.reason },
    { key: "by", label: "Raised by", sort: (c) => p.person(c.requesterStakeholderId), csv: (c) => p.person(c.requesterStakeholderId), cell: (c) => p.person(c.requesterStakeholderId) },
    { key: "approver", label: "Approver", sort: (c) => p.person(c.approverStakeholderId), csv: (c) => (c.reviewerStakeholderId ? `Reviewer: ${p.person(c.reviewerStakeholderId)}; ${p.person(c.approverStakeholderId)}` : p.person(c.approverStakeholderId)),
      cell: (c) => (
        <span className="block">
          {c.reviewerStakeholderId && <span className="block text-xs text-muted-foreground">Reviewer: {p.person(c.reviewerStakeholderId)}{c.reviewedAt ? `, reviewed ${fmtDateShort(c.reviewedAt)}` : ""}</span>}
          {p.person(c.approverStakeholderId)}
        </span>
      ) },
    { key: "status", label: "Status", sort: (c) => c.status, csv: (c) => c.status, cell: (c) => <StatusBadge status={CHANGE_TONE[c.status]}>{c.status}</StatusBadge> },
    {
      key: "actions", label: "Actions",
      cell: (c) => (
        <div className="flex gap-1">
          {c.status === "Requested" && changeWaitsOn(c) === p.actorId && (
            <>
              <Button size="sm" variant="outline" className="h-7" onClick={() => setDeciding({ change: c, decision: "Approved" })}>{changeAwaitsReview(c) ? "Pass to approver" : "Approve"}</Button>
              <Button size="sm" variant="ghost" className="h-7" onClick={() => setDeciding({ change: c, decision: "Rejected" })}>Reject</Button>
            </>
          )}
          {c.status === "Requested" && changeWaitsOn(c) !== p.actorId && changeAwaitsReview(c) && c.approverStakeholderId === p.actorId && (
            <span className="text-xs text-muted-foreground">Waiting on {p.person(c.reviewerStakeholderId as string)}</span>
          )}
          {c.status === "Approved" && (p.rights.canEditPlan || c.requesterStakeholderId === p.actorId) && <Button size="sm" variant="outline" className="h-7" onClick={() => apply(c)}>Apply</Button>}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 p-4">
          <div className="min-w-0 flex-1 text-sm">
            <div className="flex items-center gap-2 font-medium">
              {lockState.quarter}
              {lockState.allowed ? <StatusBadge status="Requested">Lock due</StatusBadge> : <StatusBadge status="Completed">Locked</StatusBadge>}
            </div>
            <p className="text-xs text-muted-foreground">
              {lockState.allowed
                ? `${plural(toLock, "item")} will lock. After that, an item changes only through an approved change request.`
                : `Locked. The next lock opens on ${fmtDate(nextQuarterStart(TODAY))}.`}
              {" "}Earlier locks: {p.locks.records.filter((l) => l.quarter !== lockState.quarter).map((l) => l.quarter).join(", ") || "none"}.
            </p>
          </div>
          {p.rights.canLockPlan ? (
            <Button size="sm" disabled={!lockState.allowed} onClick={() => setConfirmLock(true)}><Lock className="mr-1 h-3 w-3" /> Lock plan for {lockState.quarter}</Button>
          ) : (
            <span className="text-xs text-muted-foreground">The planning lead locks the plan.</span>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionHeading className="min-w-0 flex-1" icon={<CalendarRange />} title="Plan items"
          summary={`${plural(rows.length, "item")} · ${lockedCount} locked · ${rows.length - lockedCount} open`} />
        <SegmentedToggle label="Plan view" value={planView} onChange={(value) => setPlanView(value)}
          options={[{ value: "list", label: "List" }, { value: "timeline", label: "Timeline" }]} />
      </div>

      {planView === "list" ? (
        <DataList id="annual-plan" rows={rows} columns={lineColumns} text={(l) => `${l.id} ${l.name}`} statusOf={(l) => (l.locked ? "Locked" : "Open")}
          empty={<EmptyState icon={ClipboardList} title="No plan items in this scope" hint="Approved requests and campaign budgets make up the annual plan." />} />
      ) : rows.length === 0 ? (
        <EmptyState icon={ClipboardList} title="No plan items in this scope" hint="Approved requests and campaign budgets make up the annual plan." />
      ) : (
        <Card>
          <CardHeading
            title={<>Plan timeline, {FISCAL_YEAR_LABEL}</>}
            description="A campaign budget runs across its campaign's dates, coloured by the campaign's status. A diamond marks the date a request is required by, or the day a quarter was locked. Select a bar or a name to open the plan item."
            right={
              <>
                <CountChip className="shrink-0">{plural(rows.length, "item")}</CountChip>
              </>
            }
            className="pb-2"
          />
          <CardContent>
            <PlanTimeline
              lines={rows}
              campaigns={p.db.campaigns}
              requests={p.requests.records}
              locks={p.locks.records}
              start={`${fiscalYear}-01-01`}
              end={`${fiscalYear}-12-31`}
              yearLabel={FISCAL_YEAR_LABEL}
              brandName={p.brand}
              money={p.seesMoney ? fmtCurrency : null}
              lockQuarterOf={lockOf}
              onSelect={(l) => setDetailId(l.id)}
            />
          </CardContent>
        </Card>
      )}

      <SectionHeading icon={<GitPullRequestArrow />} title="Change requests"
        summary={changeRows.length === 0 ? "None in scope" : `${plural(changeRows.length, "request")} · ${changeRows.filter((c) => c.status === "Requested").length} awaiting a decision`} />
      <DataList id="change-requests" rows={changeRows} columns={changeColumns} text={(c) => `${c.id} ${c.targetName} ${c.reason}`} statusOf={(c) => c.status}
        empty={<p className="text-sm text-muted-foreground">No change requests in this scope. A locked item's edit raises one.</p>} />

      <DecisionConfirm
        open={deciding !== null}
        verb={deciding?.decision === "Rejected" ? "Reject" : "Approve"}
        object={deciding?.change.id ?? ""}
        consequence={deciding ? changeConsequence(deciding.change, deciding.decision, p) : ""}
        destructive={deciding?.decision === "Rejected"}
        onConfirm={decide}
        onCancel={() => setDeciding(null)}
      />

      {editing && <LineDialog p={p} line={editing} onClose={() => setEditing(null)} onRaise={onRaise} />}

      {detail && (
        <PlanItemSheet
          line={detail}
          campaign={detail.campaignId ? p.db.campaigns.find((c) => c.id === detail.campaignId) : undefined}
          request={detailRequest}
          lock={lockRecordOf(detail)}
          lockDue={lockState}
          commitments={p.seed.commitments.filter((c) => c.planLineId === detail.id)}
          changes={p.changes.records.filter((c) => c.targetId === detail.id || c.targetId === detail.requestId)}
          brandName={p.brand}
          unitName={(id) => p.db.businessUnits.find((u) => u.id === id)?.name ?? id}
          regionName={(id) => p.db.regions.find((r) => r.id === id)?.name ?? id}
          personName={p.person}
          money={p.money}
          score={detailRequest?.scoreAtDecision !== undefined ? detailRequest.scoreAtDecision.toFixed(1) : undefined}
          limit={p.flow.limit}
          onCreateCampaign={campaignFromLineBlock(detail) === null && p.campaignRefusal(detail) === null
            ? () => navigate(`/campaigns?${PLAN_LINE_PARAM}=${encodeURIComponent(detail.id)}`)
            : undefined}
          onClose={() => setDetailId(null)}
        />
      )}

      <Confirm open={confirmLock} onCancel={() => setConfirmLock(false)} onConfirm={lock} confirm="Lock plan" title={`Lock the plan for ${lockState.quarter}?`}
        description={`${plural(toLock, "item")} will lock, across every brand and unit, whatever the active scope. A lock cannot be undone.`} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* FR-1.2.05: budget tracking                                          */
/* ------------------------------------------------------------------ */

/** The three states a budget line's status filter already offers, worst last. */
const BUDGET_LINE_STATES: readonly string[] = ["Clear", `Above ${COMMITTED_WARNING_PCT}% committed`, "Outside tolerance"];
/** Same colours as the badges in the rows: amber for the commitment warning, red for a failed reconciliation. */
const BUDGET_LINE_TONE: Record<string, FilterTone> = {
  Clear: "success",
  [`Above ${COMMITTED_WARNING_PCT}% committed`]: "warning",
  "Outside tolerance": "destructive",
};

function BudgetTab({ p }: { p: Planning }) {
  const [period, setPeriod] = useState(YEAR_TO_DATE);
  const [approving, setApproving] = useState<PlanLine | null>(null);
  const { commitments, sapExtract } = p.seed;
  /* Report R27: a period reconciles at the tolerance in force for it, never one widened later. */
  const settingsRow = p.settings.records[0];
  const tolerance = toleranceFor(settingsRow, period);
  const rows = p.plan.filter((l) => lineInScope(l, p.scope)).map((l) => budgetRow(l, commitments, sapExtract, period, tolerance));
  const total = (pickValue: (r: BudgetRow) => number) => rows.reduce((sum, r) => sum + pickValue(r), 0);
  const outside = rows.filter((r) => !r.reconciliation.withinTolerance);
  const lastSync = [...p.syncs.records].sort((a, b) => b.at.localeCompare(a.at, DEFAULT_LOCALE))[0];
  const periodLabel = period === YEAR_TO_DATE ? "Year to date" : period;
  const shownMoney = (value: number) => (p.seesMoney ? fmtCurrency(value) : <Masked />);
  const shownTile = (value: number) => (p.seesMoney ? tileMoney(value) : <Masked />);
  const csvMoney = (value: number) => (p.seesMoney ? value : RESTRICTED);
  const lineMoney = (value: number) => fmtMoneyIn(value, HELD_CURRENCY);


  /* Simulated: there is no connector, so this reloads the seeded extract and
     writes a local sync record. It covers every line, whatever the scope. */
  const reload = () => {
    const stale = p.plan.filter((l) => JSON.stringify(l.actuals) !== JSON.stringify(actualsFromExtract(sapExtract, l.id)));
    for (const line of stale) p.lines.updateIn(line.id, { actuals: actualsFromExtract(sapExtract, line.id) });
    p.syncs.createIn({ at: DEMO_NOW_ISO, kind: "Manual", actorStakeholderId: p.actorId, linesUpdated: stale.length }, "SYN-");
    toast.success(`Reloaded the simulated extract: ${plural(stale.length, "line")} updated`);
  };

  /* PLAN-001 and WF-001: confirmed first, then recorded with who and when; the next person is told. */
  const approve = () => {
    if (!approving) return;
    const result = p.flow.approveLine(approving);
    setApproving(null);
    if (result.ok === false) return void toast.error(result.error);
    toast.success(result.toast);
  };

  const financeCell = (r: BudgetRow) => {
    if (r.line.budgetApproved) return <StatusBadge status="Approved" />;
    const state = p.flow.lineState(r.line);
    /* Every role outside the step reads where the line stands: "Awaiting finance" or "Awaiting CFO". */
    if (!p.rights.canApproveBudget || state.stepRole !== p.role) return <StatusBadge status="Requested">{state.status}</StatusBadge>;
    if (state.block) return <StatusBadge status="Blocked" className="whitespace-normal">{state.block}</StatusBadge>;
    return <Button size="sm" variant="outline" className="h-7" onClick={() => setApproving(r.line)}>Approve line</Button>;
  };

  const columns: Column<BudgetRow>[] = [
    { key: "line", label: "Plan line", sort: (r) => r.line.name, csv: (r) => r.line.name, cell: (r) => <span className="font-medium">{r.line.name}</span> },
    { key: "planned", label: "Planned", right: true, money: HELD_CURRENCY, sort: (r) => (p.seesMoney ? r.planned : 0), csv: (r) => csvMoney(r.planned), cell: (r) => shownMoney(r.planned) },
    {
      key: "committed", label: "Committed", right: true, money: HELD_CURRENCY, sort: (r) => (p.seesMoney ? r.committed : 0), csv: (r) => csvMoney(r.committed),
      cell: (r) => !p.seesMoney ? <Masked /> : (
        <div className="space-y-0.5">
          <div>{fmtCurrency(r.committed)}</div>
          <div className="text-xs text-muted-foreground">POs {fmtCurrency(r.purchaseOrders)}, media {fmtCurrency(r.mediaBookings)}</div>
          {r.warning && <StatusBadge status="At Risk">{pct(r.committedPct)} committed</StatusBadge>}
        </div>
      ),
    },
    { key: "actual", label: "Actual", right: true, money: HELD_CURRENCY, sort: (r) => (p.seesMoney ? r.reconciliation.actual : 0), csv: (r) => csvMoney(r.reconciliation.actual), cell: (r) => shownMoney(r.reconciliation.actual) },
    {
      key: "sap", label: "SAP extract", right: true, money: HELD_CURRENCY, sort: (r) => (p.seesMoney ? r.reconciliation.sap : 0), csv: (r) => csvMoney(r.reconciliation.sap),
      cell: (r) => !p.seesMoney ? <Masked /> : (
        <div className="space-y-0.5">
          <div>{fmtCurrency(r.reconciliation.sap)}</div>
          {!r.reconciliation.withinTolerance && <StatusBadge status="Failed">Off by {signed(r.reconciliation.difference)}</StatusBadge>}
        </div>
      ),
    },
    { key: "forecast", label: "Forecast", right: true, money: HELD_CURRENCY, sort: (r) => (p.seesMoney ? r.forecast : 0), csv: (r) => csvMoney(r.forecast), cell: (r) => shownMoney(r.forecast) },
    {
      key: "variance", label: "Variance to plan", right: true, money: HELD_CURRENCY, sort: (r) => (p.seesMoney ? r.variance : 0), csv: (r) => csvMoney(r.variance),
      cell: (r) => !p.seesMoney ? <Masked /> : <span className={cn(r.variance > 0 && "text-destructive")}>{signed(r.variance)} ({signedPct(r.variancePct)})</span>,
    },
    {
      key: "finance", label: "Finance", sort: (r) => (r.line.budgetApproved ? 1 : 0), csv: (r) => p.flow.lineState(r.line).status,
      cell: financeCell,
    },
  ];

  return (
    <div className="space-y-4">
      {/* PLAN-007: a role's own budget line reads with amounts, whatever its rights on other lines. */}
      {p.ownLines.map(({ line, committed, remaining }) => (
        <Card key={line.id} data-testid="own-budget-line" data-row-id={line.id}>
          <CardContent className="space-y-1 p-4">
            <p className="text-sm font-medium">
              {line.name}: {lineMoney(line.amount)} approved / {lineMoney(committed)} committed /{" "}
              <span className={remaining < 0 ? "text-destructive" : undefined}>{lineMoney(remaining)} remaining</span>
            </p>
            <p className="text-xs text-muted-foreground">Your requests are charged to this line. {line.basis}</p>
          </CardContent>
        </Card>
      ))}
      {/* PLAN-008: a store role reads its store line here as on /budget. */}
      {p.scope.storeIds && <StoreBudgetCard />}
      <Card>
        <CardContent className="flex flex-wrap items-end gap-4 p-4">
          <div className="w-44">
            <Field id="budget-period" label="Period">
              <Pick id="budget-period" value={period} placeholder="Period" onChange={setPeriod} options={[{ value: YEAR_TO_DATE, label: "Year to date" }, ...closedPeriods().map((m) => ({ value: m, label: m }))]} />
            </Field>
          </div>
          {settingsRow && (
            <ToleranceControl id="budget-tolerance" label="Tolerance, percent" hint="Set by finance" settings={settingsRow} canManage={p.rights.canManageExtract}
              actorId={p.actorId} personName={p.person} onPatch={(patch) => p.settings.updateIn(settingsRow.id, patch)} />
          )}
          <div className="min-w-0 flex-1 space-y-1 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <ExternalDataLabel feed="m1.2-sap-spend" />
              <ExternalDataLabel feed="m1.2-media-bookings" />
              <SimulatedLabel>Simulated SAP extract</SimulatedLabel>
              <span className="text-xs text-muted-foreground">Last sync {lastSync ? fmtStamp(lastSync.at) : "never"}</span>
            </div>
            <p className={cn("text-xs", outside.length > 0 ? "text-destructive" : "text-muted-foreground")}>
              {outside.length === 0 ? `Every line matches the extract for ${periodLabel} within ${tolerance.toFixed(1)}%.` : `${plural(outside.length, "line")} outside the ${tolerance.toFixed(1)}% tolerance for ${periodLabel}.`}
            </p>
          </div>
          {p.rights.canManageExtract && <Button size="sm" variant="outline" onClick={reload}>Reload extract</Button>}
        </CardContent>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Planned", amount: total((r) => r.planned), definition: "Sum of planned amounts on plan lines in scope.", period: FISCAL_YEAR_LABEL, source: "Seeded plan" },
          {
            label: "Committed", amount: total((r) => r.committed), definition: "Purchase orders plus media bookings on plan lines in scope.", period: FISCAL_YEAR_LABEL, source: "Seeded commitments",
            external: <><ExternalDataLabel feed="m1.2-sap-spend" compact /><ExternalDataLabel feed="m1.2-media-bookings" compact /></>,
          },
          {
            label: "Actual", amount: total((r) => r.reconciliation.actual), definition: "Actuals loaded on plan lines for the chosen period.", period: periodLabel, source: "Simulated SAP",
            external: <ExternalDataLabel feed="m1.2-sap-spend" compact />,
          },
          { label: "Forecast", amount: total((r) => r.forecast), definition: "Expected full-year spend on plan lines in scope.", period: FISCAL_YEAR_LABEL, source: "Seeded forecast" },
        ].map(({ amount, ...tile }) => <Tile key={tile.label} {...tile} value={shownTile(amount)} />)}
      </div>

      <SectionHeading icon={<Wallet />} title="Budget lines"
        summary={`${plural(rows.length, "line")} · ${rows.filter((r) => r.warning).length} above ${COMMITTED_WARNING_PCT}% committed · ${outside.length} outside tolerance`} />
      <p className="text-xs text-muted-foreground">An amber badge marks a line above {COMMITTED_WARNING_PCT}% committed.</p>
      <DataList id="budget-lines" rows={rows} columns={columns} text={(r) => `${r.id} ${r.line.name}`}
        statusCards={{ label: "Filter budget lines by reconciliation", all: "All lines", order: BUDGET_LINE_STATES, tone: (s) => BUDGET_LINE_TONE[s] ?? "neutral" }}
        statusOf={(r) => (r.reconciliation.withinTolerance ? (r.warning ? `Above ${COMMITTED_WARNING_PCT}% committed` : "Clear") : "Outside tolerance")}
        empty={<EmptyState icon={ClipboardList} title="No plan lines in this scope" hint="Budget tracking follows every line in the annual plan." />} />
      <DecisionConfirm
        open={approving !== null}
        verb="Approve"
        object={approving ? `plan line ${approving.name}, ${fmtCurrency(approving.planned)}` : ""}
        consequence={approving && !approving.financeApprovedBy && approving.planned > p.flow.limit
          ? `Above ${fmtCurrency(p.flow.limit)} the line then goes to the CFO, who funds it and is told now.`
          : "It becomes funded. The requester and the CMO are told."}
        onConfirm={approve}
        onCancel={() => setApproving(null)}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function PlanningPage() {
  return (
    <ErrorBoundary>
      <PlanningContent />
    </ErrorBoundary>
  );
}

function PlanningContent() {
  const p = usePlanning();
  const [staged, setStaged] = useState<CapacityTask[] | null>(null);
  const [changeDraft, setChangeDraft] = useState<ChangeDraft | null>(null);

  const { scope, db } = p;

  const openCount = p.requests.records.filter((r) => isOpenRequest(r) && requestInScope(r, p.unitOf(r), scope)).length;
  const lines = p.plan.filter((l) => lineInScope(l, scope));
  const planned = lines.reduce((sum, l) => sum + l.planned, 0);
  const hot = lines.filter((l) => budgetRow(l, p.seed.commitments, p.seed.sapExtract, YEAR_TO_DATE, p.tolerance).warning).length;
  const overCount = overAllocations(p.seed.people.filter((x) => personInScope(x, scope)), p.tasks.records).length;

  return (
    <div className="space-y-4 p-6">
      <PageHeader title="Planning & resources" description={`Intake, scoring, capacity, the annual plan and budget tracking. Scope: ${scopeLabelOf(scope, db, undefined, p.storeNames)}.`} />
      <ExternalSourcesStrip module="M1.2" />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Open requests" value={openCount} icon={<ClipboardList />} definition="Drafts and submitted requests that have no decision yet." period={FISCAL_YEAR_LABEL} source="Seeded" />
        <Tile label="Annual plan" value={p.seesMoney ? tileMoney(planned) : <Masked />} icon={<Wallet />} definition="Planned amount across every plan line in scope." period={FISCAL_YEAR_LABEL} source="Seeded" />
        {/* Red and amber as the tabs below draw them: an over-capacity cell is red, a line above 90% committed is amber. */}
        <Tile label="People over capacity" value={overCount} tone={overCount > 0 ? "destructive" : "neutral"} icon={<Users />} definition="People whose saved allocation exceeds their weekly hours in any week." period="Next 12 weeks" source="Seeded" />
        <Tile label="Lines above 90% committed" value={hot} tone={hot > 0 ? "warning" : "neutral"} icon={<Gauge />} definition="Plan lines whose purchase orders and media bookings exceed 90 percent of planned." period={FISCAL_YEAR_LABEL} source="Seeded" />
      </div>

      <Tabs defaultValue="intake">
        <TabsList>
          <TabsTrigger value="intake">Intake</TabsTrigger>
          <TabsTrigger value="scoring">Scoring</TabsTrigger>
          <TabsTrigger value="capacity">Capacity</TabsTrigger>
          <TabsTrigger value="plan">Annual plan</TabsTrigger>
          <TabsTrigger value="budget">Budget</TabsTrigger>
        </TabsList>
        <TabsContent value="intake"><IntakeTab p={p} onRaise={setChangeDraft} /></TabsContent>
        <TabsContent value="scoring"><ScoringTab p={p} /></TabsContent>
        <TabsContent value="capacity"><CapacityTab p={p} staged={staged} setStaged={setStaged} /></TabsContent>
        <TabsContent value="plan"><PlanTab p={p} onRaise={setChangeDraft} /></TabsContent>
        <TabsContent value="budget"><BudgetTab p={p} /></TabsContent>
      </Tabs>

      {changeDraft && <ChangeDialog p={p} draft={changeDraft} onClose={() => setChangeDraft(null)} />}
    </div>
  );
}
