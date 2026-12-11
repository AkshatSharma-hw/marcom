/**
 * M1.1 Strategy and Goal Cascade. Turns company targets into marketing goals,
 * OKRs and focus areas: the cascade tree, the goal editor, focus areas with
 * their share of spend, the quarterly review, scenarios and the target import.
 *
 * The rules live in src/data/enterprise/strategy.ts; this file only renders
 * them and writes through the DataStore, which audits every change.
 */

import { Fragment, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import {
  ChevronDown, ChevronRight, CircleCheck, Crosshair, Flag, Layers, Lock, Plus, Target, Trash2, TriangleAlert, Upload, Wallet,
} from "lucide-react";
import { Line, LineChart, ResponsiveContainer } from "recharts";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel, ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { ShortMoney } from "@/components/platform/ShortMoney";
import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { GoalSheet } from "@/components/strategy/GoalSheet";
import { GoalTimeline } from "@/components/strategy/GoalTimeline";
import { GOAL_TONE, formatKpiValue, goalReading, pct1 } from "@/components/strategy/goalShared";

import {
  getEnterpriseDB,
  kpiUnitLabel,
  type CascadeNode,
  type CascadeOverride,
  type CascadeOwnerChange,
  type CascadeScenario,
  type FinanceTarget,
  type FocusArea,
  type Goal,
  type IntakeRequest,
  type KpiDefinition,
  type ReviewDecision,
} from "@/data/enterprise";
import {
  DEFAULT_GAP_THRESHOLD_PCT,
  MAX_FOCUS_AREAS,
  TARGET_CSV_COLUMNS,
  budgetNeed,
  canEditGoals,
  gapPct,
  goalAttainment,
  isGapBreached,
  livePlanYear,
  parseTargetCsv,
  requestsBlockingFocusRemoval,
  resolveCascade,
  spendByFocusArea,
  splitExact,
  toFinanceTarget,
  validateGoalDraft,
  type TargetImportResult,
} from "@/data/enterprise/strategy";
import { getPlanningSeed, type PlanLine } from "@/data/enterprise/planning";
import {
  FINANCE_COLLECTIONS, getFinanceSeed, nextFinanceId, planningRevenue, revenueTotalChange, standingTotal, totalChangeNotices, type TotalChange,
} from "@/data/enterprise/finance";
import { routablePeople } from "@/data/enterprise/access";
import { canModelScenarios, seededScenarios, targetOwnerOptions, visibleScenarios } from "@/data/enterprise/strategyPack";
import { DEMO_NOW_ISO, TODAY } from "@/data/selectors/campaignSelectors";
import { getSeedDB } from "@/data/seed";
import type { Notification, Stakeholder } from "@/data/types";
import { useLiveDB, useHeldCollection, useHeldSeed, useHiddenLine } from "@/data/useLiveDB";
import { HiddenCountNote } from "@/components/platform/HiddenCountNote";
import { CHART_PRIMARY, CHART_SERIES } from "@/lib/chartPalette";
import { fmtCompact, fmtCurrency, fmtDateShort, plural, fmtCurrencyShort } from "@/lib/format";
import { useRole } from "@/lib/rbac";
import { useScope, type Scope } from "@/lib/scope";
import { cn } from "@/lib/utils";
import { useCollection } from "@/store/DataStore";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { demoMonthDay, demoYearDate } from "@/lib/demoClock";

/** The fiscal year is the calendar year of the demo clock. */
const FISCAL_YEAR = Number(TODAY.slice(0, 4));
const NO_OVERRIDES: CascadeOverride[] = [];
const NO_OWNERS: CascadeOwnerChange[] = [];
const NO_FINANCE_TARGETS: FinanceTarget[] = [];
const THRESHOLD_SEED = [{ id: "gap-threshold", value: DEFAULT_GAP_THRESHOLD_PCT }];

/** Card header laid out as title and description on the left, a chip or a control on the right. */
const CARD_HEAD = "flex flex-row flex-wrap items-start justify-between gap-3 space-y-0";
/** The platform grid header: a light grey row in small grey text. */
const GRID_HEAD = "bg-muted/50 hover:bg-muted/50 [&>th]:h-9 [&>th]:text-xs";
/** A row's trailing "open the record" button. */
const ROW_OPEN =
  "inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
/** Keyboard focus for the page's bare icon and text buttons. */
const FOCUS_RING = "rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Whether a node sits on the path of the active scope. */
function nodeInScope(node: CascadeNode, byId: Map<string, CascadeNode>, scope: Scope): boolean {
  const refs = new Map<string, string | undefined>();
  for (let at: CascadeNode | undefined = node; at; at = at.parentId ? byId.get(at.parentId) : undefined) {
    refs.set(at.level, at.refId);
  }
  const clash = (level: string, wanted?: string): boolean =>
    wanted !== undefined && refs.has(level) && refs.get(level) !== wanted;
  return !(
    clash("business-unit", scope.businessUnitId) ||
    clash("brand", scope.brandId) ||
    clash("region", scope.regionId)
  );
}

interface OwnerChangeRequest {
  node: CascadeNode;
  ownerStakeholderId: string;
}

/* ------------------------------------------------------------------ */
/* Cascade                                                             */
/* ------------------------------------------------------------------ */

function CascadeTab({
  nodes,
  stakeholders,
  threshold,
  canEdit,
  onThreshold,
  onOwnerChange,
}: {
  nodes: CascadeNode[];
  stakeholders: Stakeholder[];
  threshold: number;
  canEdit: boolean;
  onThreshold: (value: number) => void;
  onOwnerChange: (request: OwnerChangeRequest) => void;
}) {
  const scope = useScope();
  const [open, setOpen] = useState<Set<string>>(() => new Set(["CAS-ROOT"]));
  const [dragged, setDragged] = useState<string | null>(null);

  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const childrenOf = useMemo(() => {
    const map = new Map<string, CascadeNode[]>();
    for (const node of nodes) {
      if (!node.parentId || !nodeInScope(node, byId, scope)) continue;
      map.set(node.parentId, [...(map.get(node.parentId) ?? []), node]);
    }
    return map;
  }, [nodes, byId, scope]);

  const root = nodes.find((n) => n.parentId === null);
  if (!root) return null;

  /* U-01 (STRAT-004): the drop targets are the owners the picker offers, not whoever owns a
     row today, so a drag cannot hand a target to a role the picker would refuse. */
  const owners = targetOwnerOptions(stakeholders);

  const rows: { node: CascadeNode; depth: number }[] = [];
  const walk = (node: CascadeNode, depth: number): void => {
    rows.push({ node, depth });
    if (open.has(node.id)) {
      for (const kid of childrenOf.get(node.id) ?? []) walk(kid, depth + 1);
    }
  };
  walk(root, 0);

  const toggle = (id: string): void =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const breached = nodes.filter(
    (n) => n.level === "brand" && isGapBreached(n.target, n.committed, threshold),
  ).length;
  const brandCount = nodes.filter((n) => n.level === "brand").length;
  const rootBreached = isGapBreached(root.target, root.committed, threshold);
  const rowsBreached = rows.filter(({ node }) => isGapBreached(node.target, node.committed, threshold)).length;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile
          label="Company target"
          value={fmtCurrencyShort(root.target)}
          icon={<Target />}
          sub={
            <span className="flex flex-wrap items-center gap-1.5">
              Revenue, FY{FISCAL_YEAR}
              <ExternalDataLabel feed="m1.1-planning-revenue" compact />
            </span>
          }
        />
        <KpiTile
          label="Committed"
          value={fmtCurrencyShort(root.committed)}
          icon={<Wallet />}
          count={root.target > 0 ? `${pct1((root.committed / root.target) * 100)} of target` : undefined}
          sub="Sum of channel commitments"
        />
        {/* Red on the same rule as the Gap column: a gap above the threshold. */}
        <KpiTile
          label="Gap to target"
          value={pct1(gapPct(root.target, root.committed))}
          tone={rootBreached ? "destructive" : "success"}
          alert={rootBreached}
          icon={<Crosshair />}
          count={rootBreached ? `Beyond the ${threshold}% threshold` : `Within the ${threshold}% threshold`}
          sub={`${fmtCurrency(root.target - root.committed)} uncommitted`}
        />
        <KpiTile
          label="Brands beyond threshold"
          value={breached}
          tone={breached > 0 ? "destructive" : "success"}
          icon={<TriangleAlert />}
          count={`of ${plural(brandCount, "brand")}`}
          sub={`More than ${threshold}% below target`}
        />
      </div>

      <Card>
        <CardHeader className={CARD_HEAD}>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>Target cascade</CardTitle>
              <ExternalDataLabel feed="m1.1-planning-revenue" />
            </div>
            <CardDescription className="mt-0.5 text-xs">
              Revenue targets for FY{FISCAL_YEAR}, split from company to channel. Every parent equals the sum of its children; a gap above the threshold reads red. Expand a row to see the level below.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <CountChip>{rows.length} shown · {rowsBreached} beyond threshold</CountChip>
            <Label htmlFor="gap-threshold">Gap threshold (%)</Label>
            <Input
              id="gap-threshold"
              type="number"
              min={1}
              max={25}
              className="h-8 w-20"
              value={threshold}
              disabled={!canEdit}
              onChange={(e) => {
                const value = Number(e.target.value);
                if (value >= 1 && value <= 25) onThreshold(value);
              }}
            />
            {!canEdit && <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-label="Set by the CMO" />}
          </div>
        </CardHeader>
        <CardContent className="grid gap-4 lg:grid-cols-[1fr_200px]">
          <Table>
            <TableHeader>
              <TableRow className={GRID_HEAD}>
                <TableHead>Node</TableHead>
                <TableHead className="text-right">Target</TableHead>
                <TableHead className="text-right">Committed</TableHead>
                <TableHead className="text-right">Gap</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Owner</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(({ node, depth }) => {
                const hasKids = (childrenOf.get(node.id) ?? []).length > 0;
                const red = isGapBreached(node.target, node.committed, threshold);
                return (
                  <TableRow
                    key={node.id}
                    draggable={canEdit && node.parentId !== null}
                    onDragStart={() => setDragged(node.id)}
                    onDragEnd={() => setDragged(null)}
                  >
                    <TableCell>
                      <div className="flex items-center gap-1" style={{ paddingLeft: depth * 16 }}>
                        {hasKids ? (
                          <button
                            type="button"
                            onClick={() => toggle(node.id)}
                            aria-label={`${open.has(node.id) ? "Collapse" : "Expand"} ${node.label}`}
                            aria-expanded={open.has(node.id)}
                            className={cn(FOCUS_RING, "text-muted-foreground transition-colors hover:text-foreground")}
                          >
                            {open.has(node.id) ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronRight className="h-4 w-4" />
                            )}
                          </button>
                        ) : (
                          <span className="w-4" />
                        )}
                        <span className={cn(depth < 2 && "font-medium")}>{node.label}</span>
                        <span className="text-xs text-muted-foreground">{node.level.replace("-", " ")}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{fmtCurrency(node.target)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {fmtCurrency(node.committed)}
                      {/* Committed against target, so the size of the gap reads before the percentage does. */}
                      <div className="ml-auto mt-1 h-1 w-24 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                        <div
                          className={cn("h-full rounded-full", red ? "bg-destructive" : "bg-success")}
                          style={{ width: `${node.target > 0 ? Math.min(100, Math.max(0, (node.committed / node.target) * 100)) : 0}%` }}
                        />
                      </div>
                    </TableCell>
                    <TableCell
                      className={cn("text-right tabular-nums", red && "font-medium text-destructive")}
                    >
                      {pct1(gapPct(node.target, node.committed))}
                    </TableCell>
                    <TableCell>
                      {red ? (
                        <StatusBadge status="Off track">Beyond threshold</StatusBadge>
                      ) : (
                        <StatusBadge status="On track">Within threshold</StatusBadge>
                      )}
                    </TableCell>
                    <TableCell>
                      {canEdit ? (
                        <Select
                          value={node.ownerStakeholderId}
                          onValueChange={(ownerStakeholderId) => onOwnerChange({ node, ownerStakeholderId })}
                        >
                          <SelectTrigger className="h-8 w-44" aria-label={`Owner of ${node.label}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {targetOwnerOptions(stakeholders, node.ownerStakeholderId).map((s) => (
                              <SelectItem key={s.id} value={s.id}>
                                {s.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        stakeholders.find((s) => s.id === node.ownerStakeholderId)?.name
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">
              {canEdit ? "Drag a row onto an owner to reassign it" : "Owners"}
            </div>
            {owners.map((owner) => (
              <div
                key={owner.id}
                data-testid={`owner-drop-${owner.id}`}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  const node = dragged ? byId.get(dragged) : undefined;
                  if (node && node.ownerStakeholderId !== owner.id) {
                    onOwnerChange({ node, ownerStakeholderId: owner.id });
                  }
                }}
                className={cn(
                  "rounded-md border px-2 py-1.5 text-sm transition-colors",
                  dragged && "border-primary",
                )}
              >
                {owner.name}
                <div className="text-xs text-muted-foreground">{owner.role}</div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Goals                                                               */
/* ------------------------------------------------------------------ */

function GoalDialog({
  open,
  onOpenChange,
  focusAreas,
  kpis,
  stakeholders,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  focusAreas: FocusArea[];
  kpis: KpiDefinition[];
  stakeholders: Stakeholder[];
  onSave: (draft: Omit<Goal, "id">) => void;
}) {
  const blank = {
    title: "",
    ownerStakeholderId: "",
    kpiId: "",
    targetValue: 0,
    /* From the first of next month to the end of the fiscal year. */
    startDate: demoMonthDay(1, 1),
    endDate: demoYearDate(12, 31),
    focusAreaId: "",
  };
  const [draft, setDraft] = useState(blank);
  const [search, setSearch] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const matches = kpis.filter((k) => k.name.toLowerCase().includes(search.toLowerCase()));

  const save = (): void => {
    const found = validateGoalDraft(draft, kpis);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    onSave({
      ...draft,
      currentValue: 0,
      status: "Active",
      commentary: "New goal.",
      trend: [0],
      history: [{ at: TODAY, decision: "Created", note: "Added in the goal editor.", actor: "CMO" }],
    });
    setDraft(blank);
    setSearch("");
    onOpenChange(false);
  };

  const fieldError = (key: string) =>
    errors[key] ? <p className="text-xs text-destructive">{errors[key]}</p> : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>New goal</DialogTitle>
          <DialogDescription>
            Every field marked with an asterisk is needed. The metric comes from the KPI dictionary, so two goals on the same metric always mean the same thing.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {Object.keys(errors).length > 0 && (
            <p className="rounded-md border border-destructive/30 p-2 text-sm text-destructive">
              Fix {Object.keys(errors).length} field{Object.keys(errors).length > 1 ? "s" : ""} before saving.
            </p>
          )}
          <div className="space-y-1">
            <Label htmlFor="goal-title">Goal *</Label>
            <Input
              id="goal-title"
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
            {fieldError("title")}
          </div>
          <div className="space-y-1">
            <Label>Owner *</Label>
            <Select
              value={draft.ownerStakeholderId}
              onValueChange={(ownerStakeholderId) => setDraft({ ...draft, ownerStakeholderId })}
            >
              <SelectTrigger aria-label="Goal owner">
                <SelectValue placeholder="Choose one owner" />
              </SelectTrigger>
              <SelectContent>
                {targetOwnerOptions(stakeholders).map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name} · {s.role}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {fieldError("ownerStakeholderId")}
          </div>
          <div className="space-y-1">
            <Label htmlFor="goal-metric">Metric from the KPI dictionary *</Label>
            <Input
              id="goal-metric"
              placeholder="Search metrics"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="max-h-32 overflow-y-auto rounded-md border" role="listbox" aria-label="Metrics">
              {matches.map((kpi) => (
                <button
                  key={kpi.id}
                  type="button"
                  role="option"
                  aria-selected={draft.kpiId === kpi.id}
                  onClick={() => setDraft({ ...draft, kpiId: kpi.id })}
                  className={cn(
                    "flex w-full justify-between px-2 py-1 text-left text-sm transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none",
                    draft.kpiId === kpi.id && "bg-muted font-medium",
                  )}
                >
                  <span>{kpi.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {[kpi.applies, kpiUnitLabel(kpi)].filter(Boolean).join(" · ")}
                  </span>
                </button>
              ))}
              {matches.length === 0 && (
                <p className="p-2 text-sm text-muted-foreground">No metric matches. Free text is not allowed.</p>
              )}
            </div>
            {fieldError("kpiId")}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <Label htmlFor="goal-target">Target *</Label>
              <Input
                id="goal-target"
                type="number"
                value={draft.targetValue || ""}
                onChange={(e) => setDraft({ ...draft, targetValue: Number(e.target.value) })}
              />
              {fieldError("targetValue")}
            </div>
            <div className="space-y-1">
              <Label htmlFor="goal-start">Start *</Label>
              <Input
                id="goal-start"
                type="date"
                value={draft.startDate}
                onChange={(e) => setDraft({ ...draft, startDate: e.target.value })}
              />
              {fieldError("startDate")}
            </div>
            <div className="space-y-1">
              <Label htmlFor="goal-end">End *</Label>
              <Input
                id="goal-end"
                type="date"
                value={draft.endDate}
                onChange={(e) => setDraft({ ...draft, endDate: e.target.value })}
              />
              {fieldError("endDate")}
            </div>
          </div>
          <div className="space-y-1">
            <Label>Focus area *</Label>
            <Select
              value={draft.focusAreaId}
              onValueChange={(focusAreaId) => setDraft({ ...draft, focusAreaId })}
            >
              <SelectTrigger aria-label="Goal focus area">
                <SelectValue placeholder="Choose a focus area" />
              </SelectTrigger>
              <SelectContent>
                {focusAreas.map((f) => (
                  <SelectItem key={f.id} value={f.id}>
                    {f.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {fieldError("focusAreaId")}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={save}>Save goal</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type GoalFilter = "all" | Goal["status"];
type GoalView = "list" | "timeline";

function GoalsTab({
  goals,
  focusAreas,
  kpis,
  stakeholders,
  requests,
  canEdit,
  onCreate,
  hiddenNote = null,
}: {
  goals: Goal[];
  focusAreas: FocusArea[];
  kpis: KpiDefinition[];
  stakeholders: Stakeholder[];
  requests: IntakeRequest[];
  canEdit: boolean;
  onCreate: (draft: Omit<Goal, "id">) => void;
  /** XC-019: how many goals are on brands outside the reader's scope. */
  hiddenNote?: string | null;
}) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [filter, setFilter] = useState<GoalFilter>("all");
  const [view, setView] = useState<GoalView>("list");
  /* The id, not the goal, so the sheet follows a review decision recorded on another tab. */
  const [detailId, setDetailId] = useState<string | null>(null);

  const kpiOf = (goal: Goal): KpiDefinition | undefined => kpis.find((k) => k.id === goal.kpiId);
  const ownerName = (id: string): string => stakeholders.find((s) => s.id === id)?.name ?? id;
  const active = goals.filter((g) => g.status === "Active");
  const retired = goals.filter((g) => g.status === "Retired");
  const onTarget = active.filter((g) => goalAttainment(g, kpiOf(g)) >= 1);
  const coveredFocus = new Set(active.map((g) => g.focusAreaId));
  const shown = filter === "all" ? goals : goals.filter((g) => g.status === filter);
  const detail = goals.find((g) => g.id === detailId) ?? null;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <KpiTile
          label="Active goals"
          value={active.length}
          icon={<Flag />}
          sub={`${plural(retired.length, "retired goal")} kept for the record`}
        />
        <KpiTile
          label="At or above target"
          value={onTarget.length}
          tone={active.length > 0 && onTarget.length === active.length ? "success" : "neutral"}
          icon={<CircleCheck />}
          count={`of ${active.length} active`}
          sub="Attainment of 100% or more against the goal's own metric"
        />
        <KpiTile
          label="Focus areas with a goal"
          value={coveredFocus.size}
          icon={<Layers />}
          count={`of ${focusAreas.length}`}
          sub="Focus areas that at least one active goal serves"
        />
      </div>

      <Card>
        <CardHeading
          title="Goals and OKRs"
          description="Each goal against a metric from the KPI dictionary. Hover a metric for its definition; open a row for the goal's history and linked requests."
          right={
            <>
              <div className="flex flex-wrap items-center gap-2">
                <CountChip>{plural(goals.length, "goal")}</CountChip>
                <SegmentedToggle
                  label="Goals view"
                  value={view}
                  onChange={(value) => setView(value)}
                  options={[{ value: "list", label: "List" }, { value: "timeline", label: "Timeline" }]}
                />
                {canEdit && (
                  <Button size="sm" onClick={() => setDialogOpen(true)}>
                    <Plus className="mr-1 h-4 w-4" /> New goal
                  </Button>
                )}
              </div>
            </>
          }
          className="pb-2"
        />
        <CardContent className="space-y-3">
          <StatusFilterCards
            label="Filter goals by status"
            value={filter}
            onChange={(value) => setFilter(value)}
            options={[
              { value: "all", label: "All goals", count: goals.length },
              { value: "Active", label: "Active", count: active.length, tone: "success" },
              { value: "Retired", label: "Retired", count: retired.length },
            ]}
          />
          <HiddenCountNote line={hiddenNote} />
          {view === "timeline" ? (
            <GoalTimeline
              goals={shown}
              focusAreas={focusAreas}
              kpis={kpis}
              ownerName={ownerName}
              fiscalYear={FISCAL_YEAR}
              onSelect={(goal) => setDetailId(goal.id)}
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow className={GRID_HEAD}>
                  <TableHead>Goal</TableHead>
                  <TableHead>Metric</TableHead>
                  <TableHead>Owner</TableHead>
                  <TableHead>Focus area</TableHead>
                  <TableHead className="text-right">Current</TableHead>
                  <TableHead className="text-right">Target</TableHead>
                  <TableHead className="text-right">Attainment</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-10">
                    <span className="sr-only">Open</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={9} className="py-8 text-center text-xs text-muted-foreground">
                      {goals.length === 0 ? "No goals yet." : `No ${filter.toLowerCase()} goal.`}
                    </TableCell>
                  </TableRow>
                )}
                {shown.map((goal) => {
                  const kpi = kpis.find((k) => k.id === goal.kpiId);
                  const attainment = goalAttainment(goal, kpi);
                  return (
                    <TableRow key={goal.id}>
                      <TableCell className="max-w-72 font-medium">
                        {goal.title}
                        <div className="font-mono text-xs font-normal text-muted-foreground">{goal.id}</div>
                      </TableCell>
                      <TableCell title={kpi?.definition}>
                        {kpi?.name}
                        <div className="text-xs text-muted-foreground">
                          {kpi && [kpiUnitLabel(kpi), `v${kpi.version}`].filter(Boolean).join(" · ")}
                        </div>
                      </TableCell>
                      <TableCell>{stakeholders.find((s) => s.id === goal.ownerStakeholderId)?.name}</TableCell>
                      <TableCell>{focusAreas.find((f) => f.id === goal.focusAreaId)?.name}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatKpiValue(goal.currentValue, kpi)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatKpiValue(goal.targetValue, kpi)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {pct1(attainment * 100)}
                        <div className="ml-auto mt-1 h-1 w-20 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                          <div
                            className={cn("h-full rounded-full", attainment >= 1 ? "bg-success" : "bg-info")}
                            style={{ width: `${Math.min(100, Math.max(0, attainment * 100))}%` }}
                          />
                        </div>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={GOAL_TONE[goal.status]}>{goal.status}</StatusBadge>
                      </TableCell>
                      <TableCell className="w-10 pl-0 text-right">
                        <button
                          type="button"
                          aria-label={`Open ${goal.title}`}
                          className={ROW_OPEN}
                          onClick={() => setDetailId(goal.id)}
                        >
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
          <p className="text-xs text-muted-foreground tabular-nums">
            Showing {shown.length} of {goals.length}
          </p>
        </CardContent>
        <GoalDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          focusAreas={focusAreas}
          kpis={kpis}
          stakeholders={stakeholders}
          onSave={onCreate}
        />
      </Card>

      {detail && (
        <GoalSheet
          goal={detail}
          kpi={kpiOf(detail)}
          focusArea={focusAreas.find((f) => f.id === detail.focusAreaId)}
          ownerName={ownerName(detail.ownerStakeholderId)}
          requests={requests.filter((r) => r.goalId === detail.id)}
          onClose={() => setDetailId(null)}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Focus areas                                                         */
/* ------------------------------------------------------------------ */

function FocusAreasTab({
  focusAreas,
  goals,
  requests,
  canEdit,
  onAdd,
  onRemove,
}: {
  focusAreas: FocusArea[];
  goals: Goal[];
  requests: IntakeRequest[];
  canEdit: boolean;
  onAdd: (name: string, description: string) => void;
  onRemove: (focus: FocusArea) => void;
}) {
  const db = useLiveDB();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [removing, setRemoving] = useState<FocusArea | null>(null);
  const planLines = useHeldCollection<PlanLine>("planning.planLines", getPlanningSeed().planLines).records;
  const spend = spendByFocusArea(db, focusAreas, planLines, requests);
  const totalSpend = spend.reduce((sum, row) => sum + row.spend, 0);
  const atLimit = focusAreas.length >= MAX_FOCUS_AREAS;
  const blockers = removing ? requestsBlockingFocusRemoval(removing.id, requests) : [];

  return (
    <div className="space-y-4">
      <ChartCard
        title="Share of actual spend by focus area"
        basis={`Plan-line actuals for FY${FISCAL_YEAR} to date, or campaign budget allocations where no plan line exists, each mapped to a focus area through its campaign's strategy or its intake request. Hover a segment for its share.`}
        action={<CountChip>{fmtCurrency(totalSpend)} across {plural(spend.filter((row) => row.share > 0).length, "segment")}</CountChip>}
        legend={spend.map((row, index) => ({
          label: `${row.name} · ${pct1(row.share * 100)} · ${fmtCurrency(row.spend)}`,
          colour: CHART_SERIES[index % CHART_SERIES.length],
        }))}
      >
        {totalSpend > 0 ? (
          <div className="flex h-6 w-full overflow-hidden rounded-md border" role="img" aria-label="Spend by focus area">
            {spend
              .filter((row) => row.share > 0)
              .map((row, index) => (
                <div
                  key={row.focusAreaId}
                  title={`${row.name}: ${pct1(row.share * 100)}`}
                  style={{
                    width: `${row.share * 100}%`,
                    background: CHART_SERIES[index % CHART_SERIES.length],
                  }}
                />
              ))}
          </div>
        ) : (
          <p className="rounded-md border border-dashed px-4 py-6 text-center text-xs text-muted-foreground">
            No actual spend is recorded in this scope yet.
          </p>
        )}
      </ChartCard>

      <Card>
        <CardHeading
          title={<>Focus areas ({focusAreas.length} of {MAX_FOCUS_AREAS})</>}
          description="The CMO's priorities. Each goal and each intake request names one, which is how spend is attributed above."
          right={
            <>
              <CountChip>{plural(MAX_FOCUS_AREAS - focusAreas.length, "slot")} free</CountChip>
            </>
          }
          className="pb-2"
        />
        <CardContent className="space-y-3">
          {focusAreas.map((focus) => (
            <div key={focus.id} className="flex items-start justify-between gap-3 rounded-md border p-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{focus.name}</span>
                  <CountChip>
                    {plural(goals.filter((g) => g.focusAreaId === focus.id && g.status === "Active").length, "active goal")} ·{" "}
                    {plural(requests.filter((r) => r.focusAreaId === focus.id).length, "request")}
                  </CountChip>
                </div>
                <div className="text-sm text-muted-foreground">{focus.description}</div>
              </div>
              {canEdit && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${focus.name}`}
                  onClick={() => setRemoving(focus)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          ))}
          {canEdit && (
            <div className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
              <Input
                placeholder="Name"
                aria-label="Focus area name"
                value={name}
                disabled={atLimit}
                onChange={(e) => setName(e.target.value)}
              />
              <Input
                placeholder="Description"
                aria-label="Focus area description"
                value={description}
                disabled={atLimit}
                onChange={(e) => setDescription(e.target.value)}
              />
              <Button
                disabled={atLimit || !name.trim()}
                onClick={() => {
                  onAdd(name.trim(), description.trim());
                  setName("");
                  setDescription("");
                }}
              >
                Add focus area
              </Button>
            </div>
          )}
          {atLimit && (
            <p className="text-sm text-muted-foreground">
              The limit is {MAX_FOCUS_AREAS} focus areas. Remove one to add another.
            </p>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={removing !== null} onOpenChange={(next) => !next && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {blockers.length > 0 ? "This focus area cannot be removed" : `Remove ${removing?.name}?`}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="text-sm text-muted-foreground">
                {blockers.length > 0 ? (
                  <>
                    <p>These active requests are linked to it. Move or close them first:</p>
                    <ul className="mt-2 list-disc pl-5">
                      {blockers.map((r) => (
                        <li key={r.id}>
                          {r.id}: {r.name}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p>It no longer appears on intake or in the spend chart.</p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{blockers.length > 0 ? "Close" : "Cancel"}</AlertDialogCancel>
            {blockers.length === 0 && (
              <AlertDialogAction
                onClick={() => {
                  if (removing) onRemove(removing);
                  setRemoving(null);
                }}
              >
                Remove
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Quarterly review                                                    */
/* ------------------------------------------------------------------ */

function ReviewRow({
  goal,
  kpi,
  canEdit,
  onDecide,
}: {
  goal: Goal;
  kpi: KpiDefinition | undefined;
  canEdit: boolean;
  onDecide: (goal: Goal, decision: ReviewDecision, note: string, target?: number) => void;
}) {
  const [decision, setDecision] = useState<ReviewDecision | "">("");
  const [note, setNote] = useState("");
  const [target, setTarget] = useState(goal.targetValue);
  const ready = decision !== "" && note.trim() !== "";

  return (
    <div className="grid gap-3 rounded-md border p-3 lg:grid-cols-[1fr_140px_1fr]">
      <div>
        <div className="font-medium">{goal.title}</div>
        <div className="text-sm text-muted-foreground">
          {goalReading(goal, kpi)} ·{" "}
          {pct1(goalAttainment(goal, kpi) * 100)}
        </div>
        <div className="text-sm">{goal.commentary}</div>
      </div>
      <div className="h-14" aria-label={`Trend for ${goal.title}`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={goal.trend.map((value, index) => ({ index, value }))}>
            <Line type="monotone" dataKey="value" stroke={CHART_PRIMARY} dot={false} strokeWidth={2} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      {canEdit ? (
        <div className="space-y-2">
          <div className="flex gap-2">
            <Select value={decision} onValueChange={(value) => setDecision(value as ReviewDecision)}>
              <SelectTrigger className="h-8" aria-label={`Decision for ${goal.title}`}>
                <SelectValue placeholder="Decision" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Keep">Keep</SelectItem>
                <SelectItem value="Change target">Change target</SelectItem>
                <SelectItem value="Retire">Retire</SelectItem>
              </SelectContent>
            </Select>
            {decision === "Change target" && (
              <Input
                type="number"
                className="h-8 w-28"
                aria-label="New target"
                value={target}
                onChange={(e) => setTarget(Number(e.target.value))}
              />
            )}
          </div>
          <Input
            className="h-8"
            placeholder="Reason for the record"
            aria-label={`Reason for ${goal.title}`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <Button
            size="sm"
            disabled={!ready}
            onClick={() => {
              if (decision === "") return;
              onDecide(goal, decision, note.trim(), decision === "Change target" ? target : undefined);
              setDecision("");
              setNote("");
            }}
          >
            Record decision
          </Button>
        </div>
      ) : (
        <div className="text-sm text-muted-foreground">
          Last decision: {goal.history[goal.history.length - 1]?.decision}
        </div>
      )}
    </div>
  );
}

function ReviewTab({
  goals,
  kpis,
  canEdit,
  onDecide,
}: {
  goals: Goal[];
  kpis: KpiDefinition[];
  canEdit: boolean;
  onDecide: (goal: Goal, decision: ReviewDecision, note: string, target?: number) => void;
}) {
  const active = goals.filter((g) => g.status === "Active");
  const retired = goals.filter((g) => g.status === "Retired");
  const decisionCount = goals.reduce(
    (count, goal) => count + goal.history.filter((entry) => entry.decision !== "Created").length,
    0,
  );
  return (
    <div className="space-y-4">
      <Card>
        <CardHeading
          title="Quarterly review"
          description="Every active goal with its last six readings. A decision needs a reason, goes on the record below and notifies the goal's owner."
          right={
            <>
              <CountChip>{plural(active.length, "active goal")}</CountChip>
            </>
          }
          className="pb-2"
        />
        <CardContent className="space-y-3">
          {active.length === 0 && (
            <p className="rounded-md border border-dashed px-4 py-6 text-center text-xs text-muted-foreground">
              No active goal to review.
            </p>
          )}
          {active.map((goal) => (
            <ReviewRow
              key={goal.id}
              goal={goal}
              kpi={kpis.find((k) => k.id === goal.kpiId)}
              canEdit={canEdit}
              onDecide={onDecide}
            />
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeading
          title="Decision history"
          description="Keep, change-target and retire decisions on every goal, in the order they were recorded."
          right={
            <>
              <CountChip>{plural(decisionCount, "decision")}</CountChip>
            </>
          }
          className="pb-2"
        />
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow className={GRID_HEAD}>
                <TableHead>Goal</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Decision</TableHead>
                <TableHead>Note</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {decisionCount === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="py-8 text-center text-xs text-muted-foreground">
                    No review decision has been recorded yet.
                  </TableCell>
                </TableRow>
              )}
              {goals.map((goal) => (
                <Fragment key={goal.id}>
                  {goal.history
                    .filter((entry) => entry.decision !== "Created")
                    .map((entry, index) => (
                      <TableRow key={`${goal.id}-${index}`}>
                        <TableCell>
                          {goal.title}
                          {goal.status === "Retired" && (
                            <Badge variant="outline" className="ml-2">
                              Retired
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap tabular-nums">{fmtDateShort(entry.at)}</TableCell>
                        <TableCell>{entry.decision}</TableCell>
                        <TableCell>{entry.note}</TableCell>
                      </TableRow>
                    ))}
                </Fragment>
              ))}
            </TableBody>
          </Table>
          {retired.length > 0 && (
            <p className="mt-2 text-sm text-muted-foreground">
              Retired goals stay here for the record and cannot take new requests.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Scenarios                                                           */
/* ------------------------------------------------------------------ */

function ScenariosTab({
  liveNodes,
  scenarios,
  actor,
  canModel,
  onCreate,
  onUpdate,
  onDiscard,
}: {
  liveNodes: CascadeNode[];
  scenarios: CascadeScenario[];
  actor: string;
  /** STRAT-008: the CMO, the VPs and the Brand Managers model private scenarios. */
  canModel: boolean;
  onCreate: (scenario: Omit<CascadeScenario, "id">) => string;
  onUpdate: (id: string, overrides: CascadeScenario["overrides"]) => void;
  onDiscard: (id: string) => void;
}) {
  const [name, setName] = useState("");
  const [selectedId, setSelectedId] = useState<string>("");
  const scenario = scenarios.find((s) => s.id === selectedId);
  /* A scenario the company holds is read by everyone and changed by no one. */
  const ownScenario = scenario !== undefined && !scenario.shared && scenario.createdBy === actor;

  const resolved = useMemo(
    () =>
      resolveCascade(
        liveNodes,
        new Map((scenario?.overrides ?? []).map((o) => [o.nodeId, o.target])),
      ),
    [liveNodes, scenario],
  );

  const liveRoot = liveNodes.find((n) => n.parentId === null);
  const scenarioRoot = resolved.find((n) => n.parentId === null);
  const editable = liveNodes.filter((n) => n.level === "business-unit" || n.level === "brand");

  const setTarget = (nodeId: string, target: number): void => {
    if (!scenario) return;
    const rest = scenario.overrides.filter((o) => o.nodeId !== nodeId);
    onUpdate(scenario.id, [...rest, { nodeId, target }]);
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeading
          title="Scenario check"
          description="Copy the live cascade under a name, change a business unit or brand target, and read the budget it would need. The live plan is never changed."
          right={
            <>
              <CountChip>{plural(scenarios.length, "saved scenario")}</CountChip>
            </>
          }
          className="pb-2"
        />
        <CardContent className="space-y-2">
          <p className="text-sm text-muted-foreground">
            {canModel
              ? "Your scenarios are private and never change the live plan."
              : "Scenarios are modelled by the CMO, the VPs and the Brand Managers."}
          </p>
          <div className="flex flex-wrap items-center gap-2">
          {canModel && (
            <>
              <Input
                className="w-64"
                placeholder="Scenario name"
                aria-label="Scenario name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <Button
                disabled={!name.trim()}
                onClick={() => {
                  const id = onCreate({ name: name.trim(), overrides: [], createdBy: actor });
                  setSelectedId(id);
                  /* XC-005: the copy says it was saved. */
                  toast.success(`Scenario "${name.trim()}" saved`, { description: "A copy of the live cascade. Change it here; the live cascade stays as it is." });
                  setName("");
                }}
              >
                Copy live cascade
              </Button>
            </>
          )}
          <Select value={selectedId} onValueChange={setSelectedId}>
            <SelectTrigger className="w-64" aria-label="Open scenario">
              <SelectValue placeholder="Open a scenario" />
            </SelectTrigger>
            <SelectContent>
              {scenarios.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {scenario && ownScenario && (
            <Button
              variant="outline"
              onClick={() => {
                onDiscard(scenario.id);
                setSelectedId("");
              }}
            >
              Discard scenario
            </Button>
          )}
          </div>
        </CardContent>
      </Card>

      {scenario && (scenario.drivers?.length ?? 0) > 0 && (
        <Card>
          <CardHeading
            title={scenario.name}
            description="Drivers from the company's planning scenarios for the next twelve months."
            right={<CountChip>{scenario.id}</CountChip>}
            className="pb-2"
          />
          <CardContent className="space-y-3">
            <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-3">
              {scenario.drivers?.map((driver) => (
                <div key={driver.label}>
                  <dt className="text-[11px] text-muted-foreground">{driver.label}</dt>
                  <dd className="text-sm tabular-nums">{driver.value}</dd>
                </div>
              ))}
            </dl>
            {(scenario.initiativeIds?.length ?? 0) > 0 && (
              <p className="text-sm text-muted-foreground">
                Affects initiatives {scenario.initiativeIds?.join(", ")}.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {scenario && liveRoot && scenarioRoot ? (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <KpiTile label="Live target" value={fmtCurrencyShort(liveRoot.target)} icon={<Target />} sub="Unchanged by this scenario" />
            <KpiTile
              label="Scenario target"
              value={fmtCurrencyShort(scenarioRoot.target)}
              icon={<Crosshair />}
              delta={
                liveRoot.target > 0
                  ? {
                      delta: scenarioRoot.target - liveRoot.target,
                      label: `${pct1(((scenarioRoot.target - liveRoot.target) / liveRoot.target) * 100)} against the live target`,
                    }
                  : undefined
              }
              sub={scenario.name}
            />
            <KpiTile
              label="Budget need change"
              value={<ShortMoney value={budgetNeed(scenarioRoot.target) - budgetNeed(liveRoot.target)} />}
              icon={<Wallet />}
              sub="At the current marketing share of revenue"
            />
          </div>
          <Card>
            <CardHeading
              title="Scenario targets"
              description="Business units and their brands. Each edit is saved to the scenario and re-splits the levels above and below it."
              right={
                <>
                  <CountChip>
                    {plural(editable.length, "node")} · {scenario.overrides.length} changed
                  </CountChip>
                </>
              }
              className="pb-2"
            />
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow className={GRID_HEAD}>
                    <TableHead>Node</TableHead>
                    <TableHead className="text-right">Live target</TableHead>
                    <TableHead className="text-right">Scenario target</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {editable.map((node) => {
                    const value = resolved.find((n) => n.id === node.id)?.target ?? node.target;
                    return (
                      <TableRow key={node.id}>
                        <TableCell className={cn(node.level === "business-unit" && "font-medium")}>
                          {node.level === "brand" ? `  ${node.label}` : node.label}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{fmtCurrency(node.target)}</TableCell>
                        <TableCell className="text-right">
                          <Input
                            type="number"
                            className="ml-auto h-8 w-36 text-right"
                            aria-label={`Scenario target for ${node.label}`}
                            value={value}
                            disabled={!ownScenario}
                            onChange={(e) => {
                              const next = Number(e.target.value);
                              if (next > 0) setTarget(node.id, next);
                            }}
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      ) : (
        <EmptyState
          icon={Target}
          title="No scenario open"
          hint="Copy the live cascade into a named scenario to test different targets. The live plan does not change."
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Target import                                                       */
/* ------------------------------------------------------------------ */

function ImportTab({
  brandCodes,
  imported,
  brandName,
  canEdit,
  onImport,
}: {
  brandCodes: string[];
  imported: FinanceTarget[];
  brandName: (id: string) => string;
  canEdit: boolean;
  onImport: (result: TargetImportResult) => void;
}) {
  const sample = [
    TARGET_CSV_COLUMNS.join(","),
    `${brandCodes[0]},revenue,FY${FISCAL_YEAR},48000000`,
    `${brandCodes[1]},margin,FY${FISCAL_YEAR},31`,
    `BRD-999,revenue,FY${FISCAL_YEAR},1000000`,
  ].join("\n");
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<TargetImportResult | null>(null);
  const [partial, setPartial] = useState(false);

  const errors = preview?.rows.filter((r) => r.error) ?? [];
  const good = preview?.rows.filter((r) => !r.error) ?? [];
  const canImport =
    preview !== null && !preview.fileError && good.length > 0 && (errors.length === 0 || partial);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeading
          title="Import annual targets"
          beside={<ExternalDataLabel feed="m1.1-planning-targets" />}
          description="Nothing is saved until the mapping has been previewed and the import confirmed."
          right={<CountChip>{plural(TARGET_CSV_COLUMNS.length, "column")} required</CountChip>}
        />
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Paste a CSV with the columns {TARGET_CSV_COLUMNS.join(", ")}, or upload the file. The planning
            tool connector is simulated. Revenue rows replace that brand's target; its business unit and the
            company total are re-added.
          </p>
          <Textarea
            rows={6}
            className="font-mono text-xs"
            aria-label="Target CSV"
            placeholder={sample}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setPreview(null);
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="file"
              accept=".csv,text/csv"
              className="w-64"
              aria-label="Upload target CSV"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setText(await file.text());
                setPreview(null);
              }}
            />
            <Button variant="outline" onClick={() => setText(sample)}>
              Use sample file
            </Button>
            <Button disabled={!text.trim()} onClick={() => setPreview(parseTargetCsv(text, brandCodes, `FY${FISCAL_YEAR}`))}>
              Preview mapping
            </Button>
          </div>
        </CardContent>
      </Card>

      {preview && (
        <Card>
          <CardHeading
            title="Column mapping preview"
            description="Each row of the file as it would be read. A row with an error is not imported."
            right={
              <>
                {!preview.fileError && (
                  <CountChip>
                    {good.length} ready · {errors.length} with errors
                  </CountChip>
                )}
              </>
            }
            className="pb-2"
          />
          <CardContent className="space-y-3">
            {preview.fileError ? (
              <p className="text-sm text-destructive">{preview.fileError}</p>
            ) : (
              <>
                <Table>
                  <TableHeader>
                    <TableRow className={GRID_HEAD}>
                      <TableHead>Row</TableHead>
                      {TARGET_CSV_COLUMNS.map((column) => (
                        <TableHead key={column}>{column}</TableHead>
                      ))}
                      <TableHead>Result</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.rows.map((row) => (
                      <TableRow key={row.row} className={cn(row.error && "bg-destructive/10")}>
                        <TableCell className="tabular-nums">{row.row}</TableCell>
                        {TARGET_CSV_COLUMNS.map((column) => (
                          <TableCell key={column} className={cn(column === "brand_code" && "font-mono text-xs")}>
                            {row.values[column]}
                          </TableCell>
                        ))}
                        <TableCell className={cn(row.error && "text-destructive")}>
                          {row.error ?? <StatusBadge status="Approved">Ready</StatusBadge>}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {errors.length > 0 && (
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={partial} onCheckedChange={(value) => setPartial(value === true)} />
                    Import the {good.length} valid row{good.length === 1 ? "" : "s"} and skip the errors
                  </label>
                )}
                <Button
                  disabled={!canImport || !canEdit}
                  aria-describedby={canEdit ? undefined : "import-view-only"}
                  onClick={() => {
                    onImport({ rows: good });
                    setText("");
                    setPreview(null);
                    setPartial(false);
                  }}
                >
                  <Upload className="mr-1 h-4 w-4" /> Import {good.length} target{good.length === 1 ? "" : "s"}
                </Button>
                {!canEdit && (
                  <p id="import-view-only" className="text-sm text-muted-foreground">
                    Only the CMO imports targets. You can preview a file.
                  </p>
                )}
                {errors.length > 0 && !partial && (
                  <p className="text-sm text-destructive">
                    The file is rejected until the errors are fixed or you choose a partial import.
                  </p>
                )}
              </>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeading
          title="Imported targets"
          beside={<ExternalDataLabel feed="m1.1-planning-targets" />}
          description="Targets loaded from the planning file. Revenue rows replace that brand's target; its business unit and the company total are re-added. Margin, share and growth rows are kept for reference."
          right={<CountChip>{plural(imported.length, "target")}</CountChip>}
        />
        <CardContent>
          {imported.length === 0 ? (
            <p className="text-sm text-muted-foreground">No targets imported yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className={GRID_HEAD}>
                  <TableHead>Brand</TableHead>
                  <TableHead>Metric</TableHead>
                  <TableHead>Period</TableHead>
                  <TableHead className="text-right">Target</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {imported.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>{brandName(row.brandId)}</TableCell>
                    <TableCell>{row.metric}</TableCell>
                    <TableCell>{row.period}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.target.toLocaleString("en-US")}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function StrategyPage() {
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();
  const { role, currentUser, userId } = useRole();
  const canEdit = canEditGoals(role);

  const focusCol = useHeldCollection<FocusArea>("strategy.focusAreas", edb.focusAreas);
  const goalsCol = useHeldCollection<Goal>("strategy.goals", edb.goals);
  const goalsHidden = useHiddenLine("strategy.goals", edb.goals, goalsCol.records.length, "goal");
  const overridesCol = useHeldCollection<CascadeOverride>("strategy.cascadeOverrides", NO_OVERRIDES);
  const ownersCol = useHeldCollection<CascadeOwnerChange>("strategy.cascadeOwners", NO_OWNERS);
  /* STRAT-007: the planning scenarios the company holds are there from the start. */
  const scenarioSeed = useMemo(() => seededScenarios(), []);
  const scenariosCol = useHeldCollection<CascadeScenario>("strategy.scenarios", scenarioSeed);
  const importedCol = useHeldCollection<FinanceTarget>("strategy.financeTargets", NO_FINANCE_TARGETS);
  const financeSeed = getFinanceSeed();
  const totalChangesCol = useHeldCollection<TotalChange>(FINANCE_COLLECTIONS.totalChanges, financeSeed.totalChanges);
  const settingsCol = useHeldCollection<{ id: string; value: number }>("strategy.settings", THRESHOLD_SEED);
  const requests = useHeldCollection<IntakeRequest>("intakeRequests", edb.intakeRequests).records;
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);

  const [ownerChange, setOwnerChange] = useState<OwnerChangeRequest | null>(null);

  const threshold =
    settingsCol.records.find((s) => s.id === "gap-threshold")?.value ?? DEFAULT_GAP_THRESHOLD_PCT;

  /* Scenarios read this live plan and never write to it (FR-1.1.06). */
  const liveNodes = useMemo(
    () =>
      resolveCascade(
        edb.cascadeNodes,
        new Map(overridesCol.records.map((o) => [o.id, o.target])),
        new Map(ownersCol.records.map((o) => [o.id, o.ownerStakeholderId])),
      ),
    [edb.cascadeNodes, overridesCol.records, ownersCol.records],
  );

  const notify = (recipientStakeholderId: string, subjectId: string, message: string): void => {
    notifications.createIn(
      {
        recipientStakeholderId,
        notifKind: "assignment",
        subjectEntity: "Strategy",
        subjectId,
        message,
        read: false,
        at: DEMO_NOW_ISO,
        createdAt: DEMO_NOW_ISO,
        updatedAt: DEMO_NOW_ISO,
      },
      "NTF",
    );
  };

  const confirmOwnerChange = (): void => {
    if (!ownerChange) return;
    const { node, ownerStakeholderId } = ownerChange;
    if (ownersCol.records.some((o) => o.id === node.id)) {
      ownersCol.updateIn(node.id, { ownerStakeholderId });
    } else {
      ownersCol.createIn({ id: node.id, ownerStakeholderId });
    }
    notify(ownerStakeholderId, node.id, `You now own the ${node.label} target.`);
    toast.success(`Owner of ${node.label} changed`);
    setOwnerChange(null);
  };

  const decide = (goal: Goal, decision: ReviewDecision, note: string, target?: number): void => {
    goalsCol.updateIn(goal.id, {
      status: decision === "Retire" ? "Retired" : goal.status,
      targetValue: target ?? goal.targetValue,
      history: [...goal.history, { at: TODAY, decision, note, actor: currentUser.name }],
    });
    notify(goal.ownerStakeholderId, goal.id, `Quarterly review: ${decision.toLowerCase()} on "${goal.title}".`);
    toast.success(`Recorded: ${decision}`);
  };

  const importTargets = (result: TargetImportResult): void => {
    /* A row the preview refused, such as one for another plan year, never reaches the cascade. */
    const accepted = result.rows.filter((row) => !row.error);
    /* Report R23: the overrides as they will stand, so the revenue the import moves to is known. */
    const after = new Map(overridesCol.records.map((o) => [o.id, o.target]));
    for (const row of accepted) {
      const id = importedCol.createIn(
        toFinanceTarget(row, `FTG-${importedCol.records.length + row.row}`),
        "FTG",
      );
      const imported = toFinanceTarget(row, id);
      if (imported.metric !== "revenue") continue;
      const brandNodes = liveNodes.filter((n) => n.level === "brand" && n.refId === imported.brandId);
      const shares = splitExact(imported.target, brandNodes.map((n) => n.target));
      brandNodes.forEach((node, index) => {
        after.set(node.id, shares[index]);
        if (overridesCol.records.some((o) => o.id === node.id)) {
          overridesCol.updateIn(node.id, { target: shares[index] });
        } else {
          overridesCol.createIn({ id: node.id, target: shares[index] });
        }
      });
    }
    /* Report R23: the approved marketing total does not move with the revenue. The import
       raises a change on it for the CFO, who decides it on /finance Total. */
    const standing = standingTotal(edb.cascadeNodes, new Map(overridesCol.records.map((o) => [o.id, o.target])), totalChangesCol.records);
    const raised = revenueTotalChange({
      id: nextFinanceId("TCH", totalChangesCol.records),
      fiscalYear: financeSeed.totalChanges[0]?.fiscalYear ?? livePlanYear(),
      changes: totalChangesCol.records,
      standing,
      revenue: planningRevenue(edb.cascadeNodes, after),
      proposerId: userId,
      money: fmtCurrency,
    });
    if (raised) {
      totalChangesCol.createIn(raised);
      for (const n of totalChangeNotices(raised, "proposed", {
        people: routablePeople(), revenue: standing.revenue, money: fmtCurrency,
        existingIds: new Set(notifications.records.map((x) => x.id)), actorId: userId,
      })) notifications.createIn(n);
    }
    toast.success(`Imported ${accepted.length} target${accepted.length === 1 ? "" : "s"}`, {
      description: raised ? `The marketing total stays at ${fmtCurrency(standing.total)} until the CFO decides ${raised.id}.` : undefined,
    });
  };

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Strategy & goals"
        description="Company targets cascaded into goals, OKRs and focus areas"
      />
      <p data-page-info className="text-sm text-muted-foreground">
        Requests link to these goals on{" "}
        <Link to="/planning" className="text-info hover:underline">
          Planning & resources
        </Link>
        .
      </p>
      {!canEdit && (
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Lock className="h-3.5 w-3.5" aria-hidden /> View only: targets are set by the CMO
        </p>
      )}
      <ExternalSourcesStrip module="M1.1" />
      <Tabs defaultValue="cascade">
        <TabsList>
          <TabsTrigger value="cascade">Cascade</TabsTrigger>
          <TabsTrigger value="goals">Goals</TabsTrigger>
          <TabsTrigger value="focus">Focus areas</TabsTrigger>
          <TabsTrigger value="review">Quarterly review</TabsTrigger>
          <TabsTrigger value="scenarios">Scenarios</TabsTrigger>
          <TabsTrigger value="import">Import targets</TabsTrigger>
        </TabsList>
        <TabsContent value="cascade">
          <CascadeTab
            nodes={liveNodes}
            stakeholders={db.stakeholders}
            threshold={threshold}
            canEdit={canEdit}
            onThreshold={(value) => settingsCol.updateIn("gap-threshold", { value })}
            onOwnerChange={setOwnerChange}
          />
        </TabsContent>
        <TabsContent value="goals">
          <GoalsTab
            goals={goalsCol.records}
            focusAreas={focusCol.records}
            kpis={edb.kpiDefinitions}
            stakeholders={db.stakeholders}
            requests={requests}
            canEdit={canEdit}
            hiddenNote={goalsHidden}
            onCreate={(draft) => {
              goalsCol.createIn(draft, "GOL");
              toast.success("Goal saved");
            }}
          />
        </TabsContent>
        <TabsContent value="focus">
          <FocusAreasTab
            focusAreas={focusCol.records}
            goals={goalsCol.records}
            requests={requests}
            canEdit={canEdit}
            onAdd={(name, description) => focusCol.createIn({ name, description }, "FOC")}
            onRemove={(focus) => {
              focusCol.removeFrom(focus.id);
              toast.success(`Removed ${focus.name}`);
            }}
          />
        </TabsContent>
        <TabsContent value="review">
          <ReviewTab
            goals={goalsCol.records}
            kpis={edb.kpiDefinitions}
            canEdit={canEdit}
            onDecide={decide}
          />
        </TabsContent>
        <TabsContent value="scenarios">
          <ScenariosTab
            liveNodes={liveNodes}
            scenarios={visibleScenarios(scenariosCol.records, currentUser.name)}
            actor={currentUser.name}
            canModel={canModelScenarios(role)}
            onCreate={(scenario) => scenariosCol.createIn(scenario, "SCN")}
            onUpdate={(id, overrides) => scenariosCol.updateIn(id, { overrides })}
            onDiscard={(id) => scenariosCol.removeFrom(id)}
          />
        </TabsContent>
        <TabsContent value="import">
          <ImportTab
            brandCodes={db.brands.map((b) => b.id)}
            imported={importedCol.records}
            brandName={(id) => brandLabel(db.brands, id)}
            canEdit={canEdit}
            onImport={importTargets}
          />
        </TabsContent>
      </Tabs>

      <AlertDialog open={ownerChange !== null} onOpenChange={(next) => !next && setOwnerChange(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Change owner of {ownerChange?.node.label}?</AlertDialogTitle>
            <AlertDialogDescription>
              {db.stakeholders.find((s) => s.id === ownerChange?.ownerStakeholderId)?.name} will own this
              target. The change is written to the audit log and they are notified.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmOwnerChange}>Change owner</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
