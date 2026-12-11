/**
 * M3.4 Social Listening. Every rule lives in `src/data/enterprise/listening.ts`;
 * this page holds state and calls those functions.
 *
 * Nothing here reaches a real source or channel. Posts are seeded, and Slack and
 * Teams destinations write a local delivery record labelled simulated.
 */

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowDownUp, BellRing, ChevronRight, CircleCheck, Clock, Ear, FileText, Frown, MessagesSquare, Pencil, Plus,
  Scale, Search, Send, ShieldAlert, Trash2, TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import {
  CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { ExternalDataLabel, ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle,
} from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

import {
  DIMENSIONS, LISTENING_CHANNELS, LISTENING_LANGUAGES, LISTENING_WINDOW_DAYS, PERIOD_DAYS,
  PERSONA_NOT_AVAILABLE_LABEL, QUERY_KINDS, ROUTED_TEAM, SENTIMENT_SERIES,
  TOTAL_SERIES, activeIncidentFor, buildEscalation, buildEscalationDelivery, escalationWatchNotices, escalationWatcherIds,
  SHARED_QUERY_NOTE, buildRuleDelivery, buildSeries, buildWeeklySummary, canAnswerEscalation, canEditListening,
  canManageQuery, deleteQuery, isSharedQuery, linkedRulesLine, queryChangeRefusal,
  channelLabel, dailyRows, dashboardLink, deliveredWithinTarget, deliveryMinutes, draftFromQuery, draftFromRule,
  answerEscalation, emptyQueryDraft, emptyRuleDraft, escalationOwnerFor, estimateQueryVolume,
  evaluateAlertRule, filterPosts, flaggedPostIds, fmtChange, fmtMinutes, fmtShare, getListeningSeed,
  listeningKpis, matchesScope, parseTerms, postsAtPoint, postsForQuery, postsMatchingAny,
  publishSummary, queryFromDraft, queryKindLabel, responseTimer, ruleFromDraft, rulesUsingQuery,
  scopeKey, scopeLabel, seriesLabels, summaryContext, validateQueryDraft, validateRuleDraft,
  validateSummaryDraft, windowDates,
  RESPONSE_CHANNELS, answeredLine, canPublishSummary, summaryPublishedNotices, summarySentNotices,
  type ResponseChannel,
  type AlertDelivery, type AlertRule, type ChartSeries, type DailyRow, type Dimension,
  type Escalation, type ListeningPost, type ListeningQuery, type ListeningScope,
  type PublishedSummary, type QueryDraft, type QueryKind, type RuleDraft, type SummaryDraft,
  type TimerState,
} from "@/data/enterprise/listening";
import { useLiveDB, useHeldCollection } from "@/data/useLiveDB";
import { CHART_MUTED, CHART_PRIMARY, CHART_SERIES } from "@/lib/chartPalette";
import { ExportButton } from "@/components/marcomm/ExportButton";
import { fmtDate, fmtDateShort, fmtStamp, plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { canSeeNav, useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";
import { nextId, useAuditLogger, useCollection } from "@/store/DataStore";
import { routablePeople } from "@/data/enterprise/access";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { incidentTitleFor } from "@/lib/restricted";

const TABS = ["dashboard", "queries", "alerts", "summary", "escalations"] as const;
type TabId = (typeof TABS)[number];

/** Named lines take the palette in order; Other is always the quiet one. The
    fourth line is purple, not the palette's red: on a page about sentiment a
    red line reads as "negative" whatever it is counting. */
const LINE_COLORS = [CHART_SERIES[0], CHART_SERIES[1], CHART_SERIES[2], CHART_SERIES[4]];

/* A blue and amber pair with a grey midpoint: polarity without borrowing the
   green and red that the state taxonomy reserves for healthy and breached. */
const SENTIMENT_COLORS: Record<string, string> = {
  positive: CHART_SERIES[0],
  neutral: CHART_MUTED,
  negative: CHART_SERIES[2],
};

const CHART_TOOLTIP_STYLE = {
  backgroundColor: "hsl(var(--popover))",
  border: "1px solid hsl(var(--border))",
  borderRadius: "0.5rem",
  fontSize: "12px",
  color: "hsl(var(--popover-foreground))",
} as const;

const AXIS_TICK = { fill: CHART_MUTED, fontSize: 11 } as const;

/** The module's shared reads. Each tab takes what it needs from here. */
function useListening() {
  const seed = getListeningSeed();
  const db = useLiveDB();
  const { role } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope = useMemo<ListeningScope>(
    () => ({ brandId, businessUnitId, regionId }),
    [brandId, businessUnitId, regionId],
  );
  const queries = useHeldCollection<ListeningQuery>("listening.queries", seed.queries);
  const rules = useHeldCollection<AlertRule>("listening.alertRules", seed.alertRules);
  const deliveries = useHeldCollection<AlertDelivery>("listening.alertDeliveries", seed.alertDeliveries);
  const escalations = useHeldCollection<Escalation>("listening.escalations", seed.escalations);
  const me = db.stakeholders.find((s) => s.role === role);
  const canEdit = (brandIds: string[] = []) =>
    canEditListening(role, me?.brandIds ?? [], brandIds);
  /* LIST-004. Edit and Delete on a query and its alert rules. */
  const canManage = (query: ListeningQuery) => canManageQuery(role, me?.brandIds ?? [], query);
  const scopedQueries = queries.records.filter((q) => matchesScope(q, scope));
  return { seed, db, role, scope, queries, rules, deliveries, escalations, me, canEdit, canManage, scopedQueries };
}

/* ------------------------------------------------------------------ */
/* Small shared pieces                                                 */
/* ------------------------------------------------------------------ */

function SimulatedChip({ children = "Simulated" }: { children?: ReactNode }) {
  return (
    <Badge variant="outline" className="font-normal text-muted-foreground">
      {children}
    </Badge>
  );
}

interface FieldProps {
  id?: string;
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}

function Field({ id, label, error, hint, children }: FieldProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

function ErrorSummary({ errors }: { errors: Record<string, string | undefined> }) {
  const count = Object.values(errors).filter(Boolean).length;
  if (count === 0) return null;
  return (
    <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
      {plural(count, "item")} to fix before saving.
    </div>
  );
}

interface PickListProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
  placeholder?: string;
  error?: string;
  /** The filter-row size, used above charts rather than in a form. */
  compact?: boolean;
}

function PickList({ label, value, onChange, options, placeholder, error, compact }: PickListProps) {
  const control = (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className={cn(compact && "h-8 text-xs")} aria-label={label}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
  if (!compact) return <Field label={label} error={error}>{control}</Field>;
  return (
    <div className="min-w-36 space-y-1">
      <div className="text-xs text-muted-foreground">{label}</div>
      {control}
    </div>
  );
}

interface CheckGroupProps {
  options: readonly { value: string; label: string }[];
  selected: string[];
  onChange: (selected: string[]) => void;
}

function CheckGroup({ options, selected, onChange }: CheckGroupProps) {
  return (
    <div className="flex flex-wrap gap-3">
      {options.map((option) => (
        <label key={option.value} className="flex items-center gap-1.5 text-sm">
          <Checkbox
            checked={selected.includes(option.value)}
            onCheckedChange={(on) =>
              onChange(on === true ? [...selected, option.value] : selected.filter((v) => v !== option.value))
            }
          />
          {option.label}
        </label>
      ))}
    </div>
  );
}

interface ConfirmDeleteProps {
  name: string;
  description: string;
  /** Downstream records. Any at all means the name must be typed. */
  linked?: string[];
  onCancel: () => void;
  onConfirm: () => void;
}

function ConfirmDelete({ name, description, linked = [], onCancel, onConfirm }: ConfirmDeleteProps) {
  const [typed, setTyped] = useState("");
  return (
    <AlertDialog open onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {name}?</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {linked.length > 0 && (
          <div className="space-y-2">
            <ul className="list-disc pl-5 text-sm">
              {linked.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <Input aria-label="Type the name to confirm" value={typed} onChange={(e) => setTyped(e.target.value)} />
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={linked.length > 0 && typed.trim() !== name} onClick={onConfirm}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

interface TextFieldProps extends Omit<FieldProps, "children"> {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** Set for a multi-line field. */
  rows?: number;
  disabled?: boolean;
}

function TextField({ id, label, error, hint, value, onChange, rows, disabled }: TextFieldProps) {
  const shared = { id, value, disabled, "aria-invalid": Boolean(error) };
  return (
    <Field id={id} label={label} error={error} hint={hint}>
      {rows ? (
        <Textarea {...shared} rows={rows} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <Input {...shared} onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  );
}

interface Column<T> {
  head: ReactNode;
  cell: (row: T) => ReactNode;
  className?: string;
}

function DataTable<T extends { id: string }>({ columns, rows, testId }: { columns: Column<T>[]; rows: T[]; testId?: string }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {columns.map((column, index) => (
            <TableHead key={index} className={column.className}>
              {column.head}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id} data-testid={testId}>
            {columns.map((column, index) => (
              <TableCell key={index} className={column.className}>
                {column.cell(row)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function IconAction({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={label} onClick={onClick}>
      {children}
    </Button>
  );
}

function Destination({ kind, channel }: { kind: string; channel: string }) {
  return (
    <>
      <div>{kind}</div>
      <div className="text-xs text-muted-foreground">{channel}</div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* FR-3.4.02 Sentiment dashboard                                       */
/* ------------------------------------------------------------------ */

interface PointDotProps {
  cx?: number;
  cy?: number;
  color: string;
  radius: number;
  onOpen: () => void;
}

function PointDot({ cx, cy, color, radius, onOpen }: PointDotProps) {
  if (cx === undefined || cy === undefined) return <g />;
  return (
    <g
      className="cursor-pointer"
      onClick={(event) => {
        event.stopPropagation();
        onOpen();
      }}
    >
      {/* A transparent target well above the painted mark: nobody hits 5px. */}
      <circle cx={cx} cy={cy} r={12} fill="transparent" />
      <circle cx={cx} cy={cy} r={radius} fill={color} />
    </g>
  );
}

interface DailyChartProps {
  title: string;
  /** What the lines count and over which days. */
  basis: string;
  /** The window in a chip, e.g. "last 30 days". */
  window: string;
  rows: DailyRow[];
  series: readonly ChartSeries[];
  colorOf: (line: ChartSeries, index: number) => string;
  onPoint: (date: string, line: ChartSeries) => void;
}

interface DotArgs {
  cx?: number;
  cy?: number;
  index?: number;
  payload?: DailyRow;
}

function DailyChart({ title, basis, window, rows, series, colorOf, onPoint }: DailyChartProps) {
  return (
    <ChartCard
      title={title}
      basis={basis}
      action={
        <span className="flex flex-wrap items-center justify-end gap-2">
          <ExternalDataLabel feed="m3.4-posts" compact />
          <CountChip>{window}</CountChip>
        </span>
      }
      legend={series.map((line, index) => ({ label: line.label, colour: colorOf(line, index) }))}
      footnote="Select a point to open the posts behind it."
    >
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={rows}
              margin={{ left: 0, right: 16, top: 8 }}
              onClick={(state) => {
                if (state?.activeLabel) onPoint(String(state.activeLabel), TOTAL_SERIES);
              }}
            >
              <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
              <XAxis
                dataKey="date"
                tickFormatter={fmtDateShort}
                tick={AXIS_TICK}
                tickMargin={10}
                minTickGap={32}
                axisLine={false}
                tickLine={false}
              />
              <YAxis allowDecimals={false} tick={AXIS_TICK} axisLine={false} tickLine={false} width={32} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} labelFormatter={(value) => fmtDate(String(value))} />
              {series.map((line, index) => {
                const color = colorOf(line, index);
                const dot = (radius: number) => (args: DotArgs) => (
                  <PointDot
                    key={`${line.id}-${args.index}`}
                    cx={args.cx}
                    cy={args.cy}
                    color={color}
                    radius={radius}
                    onOpen={() => args.payload && onPoint(args.payload.date, line)}
                  />
                );
                return (
                  <Line
                    key={line.id}
                    isAnimationActive={false}
                    type="monotone"
                    dataKey={line.id}
                    name={line.label}
                    stroke={color}
                    strokeWidth={2}
                    dot={dot(2)}
                    activeDot={dot(4)}
                  />
                );
              })}
            </LineChart>
          </ResponsiveContainer>
        </div>
    </ChartCard>
  );
}

interface DashboardProps {
  posts: ListeningPost[];
  queryId: string;
  onQueryChange: (queryId: string) => void;
  onGoToQueries: () => void;
}

function DashboardTab({ posts, queryId, onQueryChange, onGoToQueries }: DashboardProps) {
  const { seed, db, role, escalations, deliveries, canEdit, scopedQueries } = useListening();
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const [period, setPeriod] = useState(LISTENING_WINDOW_DAYS);
  const [topicId, setTopicId] = useState("all");
  const [channel, setChannel] = useState("all");
  const [dimension, setDimension] = useState<Dimension>("all");
  const [drill, setDrill] = useState<{ date: string; series: ChartSeries } | null>(null);

  const dates = useMemo(() => windowDates(period), [period]);
  const query = scopedQueries.find((q) => q.id === queryId);
  const labels = useMemo(() => seriesLabels(seed.topics, db.customerPersonas), [seed.topics, db.customerPersonas]);
  const filtered = useMemo(
    () => filterPosts(posts, { query, dates, topicId, channel }),
    [posts, query, dates, topicId, channel],
  );
  const flagged = useMemo(() => flaggedPostIds(escalations.records), [escalations.records]);

  /* Ranked on the scoped posts, not the filtered ones: a filter must not
     repaint the lines it leaves behind. */
  const lines = useMemo(() => buildSeries(posts, dimension, labels), [posts, dimension, labels]);
  const columns = useMemo(
    () => [...(dimension === "all" ? [] : [TOTAL_SERIES]), ...lines, ...SENTIMENT_SERIES],
    [dimension, lines],
  );
  const rows = useMemo(() => dailyRows(filtered, dates, columns), [filtered, dates, columns]);
  const kpis = useMemo(() => listeningKpis(filtered, flagged), [filtered, flagged]);

  const drillPosts = drill ? postsAtPoint(filtered, drill.date, drill.series) : [];
  const drillCount = drill ? Number(rows.find((row) => row.date === drill.date)?.[drill.series.id] ?? 0) : 0;
  const open = (date: string, series: ChartSeries) => setDrill({ date, series });
  const colorOf = (line: ChartSeries, index: number): string => {
    // The single "all mentions" line is the measure itself, so it is the main blue.
    if (line.dimension === "all") return CHART_PRIMARY;
    return line.id === "other" ? CHART_MUTED : LINE_COLORS[index % LINE_COLORS.length];
  };
  const regionName = (id: string) => db.regions.find((r) => r.id === id)?.name ?? id;

  const flagPost = (post: ListeningPost) => {
    const brandId = post.brandIds[0];
    const record = buildEscalation({
      id: nextId(escalations.records, "LES-"),
      title: `Flagged post: ${post.text.length > 60 ? `${post.text.slice(0, 60)}...` : post.text}`,
      posts: [post],
      brandId,
      brandName: brandLabel(db.brands, brandId),
      businessUnitIds: post.businessUnitIds,
      ownerStakeholderId: escalationOwnerFor(db, brandId),
      crisisIncidentId: activeIncidentFor(db.crisisIncidents, brandId)?.id,
    });
    escalations.createIn(record);
    deliveries.createIn(buildEscalationDelivery(nextId(deliveries.records, "LAD-"), record));
    /* LIST-003: the crisis watcher of an incident brand hears of the new escalation. */
    const actorId = db.stakeholders.find((s) => s.role === role)?.id ?? "";
    escalationWatchNotices(record, routablePeople(), actorId).forEach((n) => notifications.createIn(n));
    toast.success(`Routed to ${ROUTED_TEAM.toLowerCase()} with a response timer`);
  };

  if (posts.length === 0) {
    return (
      <EmptyState
        icon={Ear}
        title="No conversation in this scope"
        hint="The dashboard charts posts matched by your queries. Widen the scope or review the queries."
        action={{ label: "Go to queries", onClick: onGoToQueries }}
      />
    );
  }

  const source = `Last ${period} days. Refreshed ${fmtDateShort(dates[dates.length - 1])}.`;
  const net = (kpis.netSentiment * 100).toFixed(1);
  const all = (label: string) => ({ value: "all", label });
  const filters = [
    {
      label: "Period",
      value: String(period),
      onChange: (v: string) => setPeriod(Number(v)),
      options: PERIOD_DAYS.map((days) => ({ value: String(days), label: `Last ${days} days` })),
    },
    {
      label: "Query",
      value: query ? queryId : "all",
      onChange: onQueryChange,
      options: [all("All queries"), ...scopedQueries.map((q) => ({ value: q.id, label: q.name }))],
    },
    {
      label: "Topic",
      value: topicId,
      onChange: setTopicId,
      options: [all("All topics"), ...seed.topics.map((t) => ({ value: t.id, label: t.name }))],
    },
    {
      label: "Channel",
      value: channel,
      onChange: setChannel,
      options: [all("All channels"), ...LISTENING_CHANNELS.map((c) => ({ value: c.id, label: c.label }))],
    },
    { label: "Break down by", value: dimension, onChange: (v: string) => setDimension(v as Dimension), options: DIMENSIONS },
  ];
  const tiles = [
    { label: "Posts", value: kpis.total, icon: <MessagesSquare />, definition: "Posts matched by the selected queries and filters." },
    { label: "Negative share", value: fmtShare(kpis.negativeShare), icon: <Frown />, definition: "Negative posts divided by all posts in the period." },
    { label: "Net sentiment", value: `${kpis.netSentiment > 0 ? "+" : ""}${net}`, icon: <Scale />, definition: "Positive share minus negative share, in percentage points." },
    /* A flagged post wears the amber "routed" pill in the drill-down, so its count does too. */
    { label: "Crisis-flagged posts", value: kpis.crisisFlagged, icon: <ShieldAlert />, tone: kpis.crisisFlagged > 0 ? ("warning" as const) : ("neutral" as const), definition: "Posts flagged as crisis-related and routed to corporate communications." },
  ];
  const windowLabel = `last ${period} days`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        {filters.map((filter) => (
          <PickList key={filter.label} compact {...filter} />
        ))}
      </div>
      {dimension === "persona" && (
        <p className="text-xs text-muted-foreground">
          Persona is known only where the source exposes it:{" "}
          {LISTENING_CHANNELS.filter((c) => c.exposesPersona).map((c) => c.label.toLowerCase()).join(", ")}.
          Everything else is counted under "{PERSONA_NOT_AVAILABLE_LABEL}".
        </p>
      )}

      <ExternalDataLabel feed="m3.4-posts" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((tile) => (
          <div key={tile.label} title={tile.definition}>
            <KpiTile label={tile.label} value={tile.value} icon={tile.icon} tone={tile.tone} sub={source} />
          </div>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <DailyChart
          title="Daily volume"
          basis={`Posts per day matched by the selected queries and filters, ${windowLabel}.`}
          window={windowLabel}
          rows={rows}
          series={lines}
          colorOf={colorOf}
          onPoint={open}
        />
        <DailyChart
          title="Daily sentiment"
          basis={`Positive, neutral and negative posts per day under the same filters, ${windowLabel}.`}
          window={windowLabel}
          rows={rows}
          series={SENTIMENT_SERIES}
          colorOf={(line) => SENTIMENT_COLORS[line.id]}
          onPoint={open}
        />
      </div>

      <Card>
        <CardHeading
          title="Daily counts"
          description="Select a count, or a point on either chart, to open the posts behind it."
          right={
            <>
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                <ExternalDataLabel feed="m3.4-posts" compact />
                <CountChip>{plural(rows.length, "day")}, newest first</CountChip>
              </div>
            </>
          }
          className="pb-2"
        />
        <CardContent>
          <div className="max-h-72 overflow-auto">
            <DataTable<DailyRow & { id: string }>
              rows={[...rows].reverse().map((row) => ({ ...row, id: row.date }))}
              columns={[
                { head: "Date", cell: (row) => fmtDateShort(row.date), className: "whitespace-nowrap" },
                ...columns.map((column) => ({
                  head: column.label,
                  className: "text-right",
                  cell: (row: DailyRow) => (
                    <button
                      type="button"
                      className="rounded-sm tabular-nums text-info underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label={`${row[column.id]} posts, ${column.label}, ${fmtDateShort(row.date)}`}
                      onClick={() => open(row.date, column)}
                    >
                      {row[column.id]}
                    </button>
                  ),
                })),
              ]}
            />
          </div>
        </CardContent>
      </Card>

      <Sheet open={drill !== null} onOpenChange={(isOpen) => !isOpen && setDrill(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          <SheetHeader>
            <SheetTitle>{drill ? `${fmtDate(drill.date)}, ${drill.series.label}` : "Posts"}</SheetTitle>
            <SheetDescription data-testid="drill-summary">
              Chart count {drillCount}. {plural(drillPosts.length, "post")} listed. Simulated sources.
            </SheetDescription>
          </SheetHeader>
          <div className="mt-3 space-y-2" data-testid="drill-posts">
            {drillPosts.map((post) => {
              const routed = post.crisis || flagged.has(post.id);
              return (
                <div key={post.id} className="space-y-1.5 rounded-md border p-3" data-testid="drill-post">
                  <p className="text-sm" dir="auto">
                    {post.text}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    <Badge variant="outline" className="font-normal capitalize">
                      {post.sentiment}
                    </Badge>
                    <span>{channelLabel(post.channel)}</span>
                    <span>{labels[post.topicId] ?? post.topicId}</span>
                    <span>{regionName(post.regionId)}</span>
                    <span>{post.language.toUpperCase()}</span>
                    <span>{fmtStamp(post.at)}</span>
                    {routed && (
                      <StatusBadge status="escalated">Routed to {ROUTED_TEAM.toLowerCase()}</StatusBadge>
                    )}
                    {!routed && canEdit(post.brandIds) && (
                      <Button size="sm" variant="ghost" className="ml-auto h-7 text-xs" onClick={() => flagPost(post)}>
                        <ShieldAlert className="mr-1 h-3.5 w-3.5" />
                        Flag as crisis
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* FR-3.4.01 Query sets                                                */
/* ------------------------------------------------------------------ */

interface QueryDialogProps {
  editing?: ListeningQuery;
  onClose: () => void;
}

function QueryDialog({ editing, onClose }: QueryDialogProps) {
  const { seed, db, scope, queries, me, role } = useListening();
  const [draft, setDraft] = useState<QueryDraft>(() =>
    editing ? draftFromQuery(editing) : emptyQueryDraft(scope.brandId),
  );
  const [attempted, setAttempted] = useState(false);
  const errors = attempted ? validateQueryDraft(draft, queries.records, editing?.id) : {};
  const estimate = useMemo(() => estimateQueryVolume(draft, seed.posts), [draft, seed.posts]);

  const save = () => {
    const result = queryFromDraft(draft, seed.brandUnits, queries.records, editing?.id);
    if (!result.ok) {
      setAttempted(true);
      return;
    }
    /* LIST-004. The query as it stands and as it would be saved must both be this person's to change. */
    const refusal = editing
      ? queryChangeRefusal(role, me?.brandIds ?? [], editing) ?? queryChangeRefusal(role, me?.brandIds ?? [], { ...editing, ...result.record })
      : null;
    if (refusal) {
      toast.error(refusal);
      return;
    }
    if (editing) queries.updateIn(editing.id, result.record);
    else queries.createIn({ ...result.record, ownerStakeholderId: me?.id ?? role }, "LQ-");
    toast.success("Query saved");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit query" : "New query"}</DialogTitle>
          <DialogDescription>
            Include terms decide what is listened to. Exclude terms and languages narrow it.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <TextField
            id="query-name"
            label="Name"
            error={errors.name}
            value={draft.name}
            onChange={(name) => setDraft({ ...draft, name })}
          />
          <PickList
            label="Type"
            value={draft.kind}
            onChange={(v) => setDraft({ ...draft, kind: v as QueryKind, productId: undefined })}
            options={QUERY_KINDS}
          />
          <Field
            label="Brands"
            error={errors.brandIds}
            hint={draft.kind === "category" ? "A shared category query can serve several brands." : undefined}
          >
            <CheckGroup
              options={db.brands.map((brand) => ({ value: brand.id, label: brand.name }))}
              selected={draft.brandIds}
              onChange={(brandIds) => setDraft({ ...draft, brandIds })}
            />
          </Field>
          <TextField
            id="query-include"
            label="Include terms"
            rows={2}
            error={errors.includeText}
            hint="Separate terms with commas. A post needs any one of them."
            value={draft.includeText}
            onChange={(includeText) => setDraft({ ...draft, includeText })}
          />
          <TextField
            id="query-exclude"
            label="Exclude terms"
            rows={2}
            hint="A post with any of these is dropped."
            value={draft.excludeText}
            onChange={(excludeText) => setDraft({ ...draft, excludeText })}
          />
          <Field label="Languages" error={errors.languages}>
            <CheckGroup
              options={LISTENING_LANGUAGES.map((l) => ({ value: l.code, label: l.label }))}
              selected={draft.languages}
              onChange={(languages) => setDraft({ ...draft, languages })}
            />
          </Field>
          <div className="rounded-md border bg-muted/40 p-3" data-testid="volume-preview">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium">Estimated volume</span>
              <span className="flex flex-wrap items-center justify-end gap-1.5">
                <ExternalDataLabel feed="m3.4-query-volume" compact />
                <SimulatedChip>Estimated from simulated sample</SimulatedChip>
              </span>
            </div>
            {parseTerms(draft.includeText).length > 0 ? (
              <p className="mt-1 text-sm tabular-nums">
                About {estimate.perDay.toFixed(1)} posts a day, {estimate.total} in the last {LISTENING_WINDOW_DAYS} days.
                Negative share {fmtShare(estimate.negativeShare)}.
              </p>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">Add an include term to see an estimate.</p>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>Save query</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type QuerySort = "name" | "kind" | "volume";

function QueriesTab() {
  const { seed, db, role, me, queries, rules, canEdit, canManage, scopedQueries } = useListening();
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const logEvent = useAuditLogger();
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<{ key: QuerySort; dir: 1 | -1 }>({ key: "name", dir: 1 });
  const [dialog, setDialog] = useState<{ editing?: ListeningQuery } | null>(null);
  const [deleting, setDeleting] = useState<ListeningQuery | null>(null);

  const volumes = useMemo(
    () => new Map(queries.records.map((q) => [q.id, postsForQuery(seed.posts, q).length])),
    [queries.records, seed.posts],
  );
  const needle = search.trim().toLowerCase();
  const visible = scopedQueries
    .filter((q) => !needle || [q.name, ...q.includeTerms].some((text) => text.toLowerCase().includes(needle)))
    .sort((a, b) => {
      if (sort.key === "volume") return ((volumes.get(a.id) ?? 0) - (volumes.get(b.id) ?? 0)) * sort.dir;
      const [left, right] = [a, b].map((q) => (sort.key === "kind" ? queryKindLabel(q) : q.name));
      return left.localeCompare(right, DEFAULT_LOCALE) * sort.dir;
    });

  const brandNames = (ids: string[]) =>
    ids.map((id) => brandLabel(db.brands, id)).join(", ");
  const linked = deleting ? rulesUsingQuery(deleting.id, rules.records) : [];
  const header = (key: QuerySort, label: string) => (
    <button
      type="button"
      className="inline-flex items-center gap-1 hover:text-foreground"
      onClick={() => setSort((s) => ({ key, dir: s.key === key && s.dir === 1 ? -1 : 1 }))}
    >
      {label}
      <ArrowDownUp className="h-3 w-3" aria-hidden="true" />
    </button>
  );
  const exportRows = () =>
    visible.map((q) => ({
      name: q.name,
      type: queryKindLabel(q),
      brands: brandNames(q.brandIds),
      include: q.includeTerms.join("; "),
      exclude: q.excludeTerms.join("; "),
      languages: q.languages.join("; "),
      posts: volumes.get(q.id) ?? 0,
    }));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-64">
          <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          <Input
            className="h-9 pl-8"
            placeholder="Search queries and terms"
            aria-label="Search queries and terms"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {scopedQueries.length > 0 && (
          <span className="text-xs text-muted-foreground" data-testid="queries-count">
            Showing {visible.length} of {scopedQueries.length}
          </span>
        )}
        <ExternalDataLabel feed="m3.4-query-volume" />
        <div className="ml-auto flex gap-2">
          <ExportButton filename="listening-queries.csv" rows={exportRows} disabled={visible.length === 0} />
          {canEdit() && (
            <Button size="sm" onClick={() => setDialog({})}>
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              New query
            </Button>
          )}
        </div>
      </div>

      {scopedQueries.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No queries in this scope"
          hint="Queries decide which conversation is listened to."
          action={canEdit() ? { label: "New query", onClick: () => setDialog({}) } : undefined}
        />
      ) : (
        <Card>
          <DataTable<ListeningQuery>
            rows={visible}
            columns={[
              {
                head: header("name", "Name"),
                cell: (q) => (
                  <>
                    <div className="font-medium">{q.name}</div>
                    <div className="text-xs text-muted-foreground">{brandNames(q.brandIds)}</div>
                    {isSharedQuery(q) && !canManage(q) && (
                      <div className="text-xs text-muted-foreground">{SHARED_QUERY_NOTE}</div>
                    )}
                  </>
                ),
              },
              { head: header("kind", "Type"), cell: queryKindLabel, className: "whitespace-nowrap" },
              {
                head: "Terms",
                className: "text-sm",
                cell: (q) => (
                  <>
                    <div>{q.includeTerms.join(", ")}</div>
                    <div className="text-xs text-muted-foreground">
                      Excludes {q.excludeTerms.join(", ") || "nothing"}. Languages {q.languages.join(" ").toUpperCase()}.
                    </div>
                  </>
                ),
              },
              {
                head: header("volume", `Posts, ${LISTENING_WINDOW_DAYS} days`),
                cell: (q) => volumes.get(q.id) ?? 0,
                className: "whitespace-nowrap text-right tabular-nums",
              },
              {
                head: "",
                className: "w-28 whitespace-nowrap text-right",
                cell: (q) => (
                  <>
                    {canManage(q) && (
                      <>
                        <IconAction label={`Edit ${q.name}`} onClick={() => setDialog({ editing: q })}>
                          <Pencil className="h-3.5 w-3.5" />
                        </IconAction>
                        <IconAction label={`Delete ${q.name}`} onClick={() => setDeleting(q)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </IconAction>
                      </>
                    )}
                    {/* The row end opens the query's own conversation on the dashboard. */}
                    <Link
                      to={dashboardLink(q.id)}
                      aria-label={`Open ${q.name} on the dashboard`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md align-middle text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </>
                ),
              },
            ]}
          />
          {visible.length === 0 && (
            <p className="border-t px-4 py-6 text-center text-sm text-muted-foreground">
              No query or term matches this search.{" "}
              <button type="button" className="text-info hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setSearch("")}>
                Clear the search
              </button>
            </p>
          )}
        </Card>
      )}

      {dialog && <QueryDialog editing={dialog.editing} onClose={() => setDialog(null)} />}
      {deleting && (
        <ConfirmDelete
          name={deleting.name}
          description={
            linked.length > 0
              ? `${linkedRulesLine(linked.length)}. Type the query name to confirm.`
              : "Its posts leave the dashboard unless another query matches them."
          }
          linked={linked.map((rule) => rule.name)}
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            /* LIST-004. Checked, logged and told, in the rule. */
            const result = deleteQuery({
              role,
              actor: { id: me?.id ?? "", name: me?.name ?? role, brandIds: me?.brandIds ?? [] },
              query: deleting,
              rules: rules.records,
              people: routablePeople(),
            });
            setDeleting(null);
            if (result.ok === false) {
              toast.error(result.reason);
              return;
            }
            for (const id of result.ruleIds) rules.removeFrom(id);
            queries.removeFrom(deleting.id);
            logEvent({ action: "listening.query.deleted", entityType: "AuditRecord", entityId: deleting.id, detail: result.logLine });
            for (const notice of result.notices) notifications.createIn(notice);
            toast.success("Query deleted");
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* FR-3.4.03 Alert rules                                               */
/* ------------------------------------------------------------------ */

function RuleDialog({ editing, onClose }: { editing?: AlertRule; onClose: () => void }) {
  const { rules, role, me, scopedQueries: inScope, canManage } = useListening();
  /* LIST-004. A rule hangs on a query, so it is set only on a query this person manages. */
  const scopedQueries = inScope.filter(canManage);
  const [draft, setDraft] = useState<RuleDraft>(() =>
    editing ? draftFromRule(editing) : emptyRuleDraft(scopedQueries[0]?.id),
  );
  const [attempted, setAttempted] = useState(false);
  const errors = attempted ? validateRuleDraft(draft) : {};

  const save = () => {
    const result = ruleFromDraft(draft);
    if (!result.ok) {
      setAttempted(true);
      return;
    }
    const touched = [result.record.queryId, editing?.queryId].flatMap((id) => inScope.filter((q) => q.id === id));
    const refusal = touched.map((q) => queryChangeRefusal(role, me?.brandIds ?? [], q)).find(Boolean);
    if (refusal) {
      toast.error(refusal);
      return;
    }
    if (editing) rules.updateIn(editing.id, result.record);
    else rules.createIn(result.record, "LAR-");
    toast.success("Rule saved");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit alert rule" : "New alert rule"}</DialogTitle>
          <DialogDescription>The alert carries the query name, the change and a link to the dashboard.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <TextField
            id="rule-name"
            label="Name"
            error={errors.name}
            value={draft.name}
            onChange={(name) => setDraft({ ...draft, name })}
          />
          <PickList
            label="Query"
            placeholder="Choose a query"
            value={draft.queryId}
            error={errors.queryId}
            onChange={(queryId) => setDraft({ ...draft, queryId })}
            options={scopedQueries.map((q) => ({ value: q.id, label: q.name }))}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <PickList
              label="Measure"
              value={draft.metric}
              onChange={(v) => setDraft({ ...draft, metric: v as RuleDraft["metric"] })}
              options={[
                { value: "volume-spike", label: "Volume spike" },
                { value: "negative-share", label: "Negative share" },
              ]}
            />
            <TextField
              id="rule-threshold"
              label={draft.metric === "volume-spike" ? "Rise above baseline, %" : "Negative share, %"}
              error={errors.thresholdText}
              value={draft.thresholdText}
              onChange={(thresholdText) => setDraft({ ...draft, thresholdText })}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <PickList
              label="Destination (simulated)"
              value={draft.destinationKind}
              onChange={(v) => setDraft({ ...draft, destinationKind: v as RuleDraft["destinationKind"] })}
              options={[
                { value: "Slack", label: "Slack" },
                { value: "Teams", label: "Teams" },
              ]}
            />
            <TextField
              id="rule-channel"
              label="Channel"
              error={errors.destinationChannel}
              value={draft.destinationChannel}
              onChange={(destinationChannel) => setDraft({ ...draft, destinationChannel })}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={draft.enabled} onCheckedChange={(enabled) => setDraft({ ...draft, enabled })} />
            Rule is on
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>Save rule</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RuleStatus({ enabled, crossed }: { enabled: boolean; crossed?: boolean }) {
  if (!enabled) return <StatusBadge status="draft">Off</StatusBadge>;
  if (crossed) return <StatusBadge status="off track">Threshold crossed</StatusBadge>;
  return <StatusBadge status="on track">Within threshold</StatusBadge>;
}

type RuleFilter = "all" | "crossed" | "within" | "off";

function AlertsTab() {
  const { seed, scope, queries, rules, deliveries, canEdit, canManage, scopedQueries } = useListening();
  const [dialog, setDialog] = useState<{ editing?: AlertRule } | null>(null);
  /* Which rules the list is narrowed to. View state only. */
  const [ruleFilter, setRuleFilter] = useState<RuleFilter>("all");

  const queryOf = (rule: AlertRule) => queries.records.find((q) => q.id === rule.queryId);
  const visibleRules = rules.records.filter((r) => scopedQueries.some((q) => q.id === r.queryId));
  const log = deliveries.records.filter((d) => matchesScope(d, scope));

  /* Rules read every post: a rule's query is its filter, and the active scope
     must not change whether it has fired. */
  const evaluations = useMemo(
    () =>
      new Map(
        rules.records.map((rule) => [
          rule.id,
          evaluateAlertRule(rule, queries.records.find((q) => q.id === rule.queryId), seed.posts),
        ]),
      ),
    [rules.records, queries.records, seed.posts],
  );

  /* The same three states the Status column shows, so a card and its rows agree. */
  const ruleState = (rule: AlertRule): Exclude<RuleFilter, "all"> =>
    !rule.enabled ? "off" : evaluations.get(rule.id)?.crossed ? "crossed" : "within";
  const ruleCount = (state: Exclude<RuleFilter, "all">) => visibleRules.filter((r) => ruleState(r) === state).length;
  const shownRules = ruleFilter === "all" ? visibleRules : visibleRules.filter((r) => ruleState(r) === ruleFilter);

  const sendTest = (rule: AlertRule, query: ListeningQuery) => {
    const evaluation = evaluations.get(rule.id);
    if (!evaluation) return;
    deliveries.createIn(buildRuleDelivery(nextId(deliveries.records, "LAD-"), "test", rule, query, evaluation));
    toast.success(`Test alert logged for ${rule.destinationChannel} (simulated)`);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-muted-foreground">Each rule compares today with the last 7 days.</p>
          <ExternalDataLabel feed="m3.4-alert-checks" />
        </div>
        {canEdit() && (
          <Button size="sm" onClick={() => setDialog({})}>
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            New rule
          </Button>
        )}
      </div>

      {visibleRules.length === 0 ? (
        <EmptyState
          icon={BellRing}
          title="No alert rules in this scope"
          hint="Rules warn a channel when volume spikes or negative share climbs."
          action={canEdit() ? { label: "New rule", onClick: () => setDialog({}) } : undefined}
        />
      ) : (
        <>
          <StatusFilterCards<RuleFilter>
            label="Filter alert rules by status"
            value={ruleFilter}
            onChange={setRuleFilter}
            options={[
              { value: "all", label: "All rules", count: visibleRules.length, icon: <BellRing /> },
              { value: "crossed", label: "Threshold crossed", count: ruleCount("crossed"), tone: "destructive", icon: <TriangleAlert /> },
              { value: "within", label: "Within threshold", count: ruleCount("within"), tone: "success", icon: <CircleCheck /> },
              { value: "off", label: "Off", count: ruleCount("off"), icon: <Clock /> },
            ]}
          />
          <Card>
            <DataTable<AlertRule>
              testId="rule-row"
              rows={shownRules}
              columns={[
                {
                  head: "Rule",
                  cell: (rule) => (
                    <>
                      <div className="font-medium">{rule.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {rule.metric === "volume-spike" ? "Up" : "Negative"} {rule.thresholdPct}%
                      </div>
                    </>
                  ),
                },
                {
                  head: "Destination",
                  className: "text-sm",
                  cell: (rule) => (
                    <>
                      <Destination kind={rule.destinationKind} channel={rule.destinationChannel} />
                      <SimulatedChip />
                    </>
                  ),
                },
                { head: "Change", cell: (rule) => evaluations.get(rule.id)?.change, className: "text-sm text-muted-foreground" },
                {
                  head: "Status",
                  cell: (rule) => <RuleStatus enabled={rule.enabled} crossed={evaluations.get(rule.id)?.crossed} />,
                  className: "whitespace-nowrap",
                },
                {
                  head: "",
                  className: "w-44 whitespace-nowrap text-right",
                  cell: (rule) => {
                    const query = queryOf(rule);
                    if (!query || !canManage(query)) return null;
                    return (
                      <>
                        <Button variant="outline" size="sm" className="mr-1 h-7 text-xs" onClick={() => sendTest(rule, query)}>
                          <Send className="mr-1 h-3 w-3" />
                          Send test alert
                        </Button>
                        <IconAction label={`Edit ${rule.name}`} onClick={() => setDialog({ editing: rule })}>
                          <Pencil className="h-3.5 w-3.5" />
                        </IconAction>
                      </>
                    );
                  },
                },
              ]}
            />
            {shownRules.length === 0 && (
              <p className="border-t px-4 py-6 text-center text-sm text-muted-foreground">
                No rule in this scope is in that state.{" "}
                <button type="button" className="text-info hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setRuleFilter("all")}>
                  Show all rules
                </button>
              </p>
            )}
          </Card>
          <p className="text-xs text-muted-foreground">Showing {shownRules.length} of {visibleRules.length}</p>
        </>
      )}

      <Card>
        <CardHeading
          title="Delivery log"
          description="Times are on the demo clock. No message leaves this browser."
          right={
            <>
              <CountChip>{plural(log.length, "delivery", "deliveries")}</CountChip>
            </>
          }
          className="pb-2"
        />
        <CardContent>
          {log.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No alerts in this scope yet. Send a test alert to write the first entry.
            </p>
          ) : (
            <DataTable<AlertDelivery>
              testId="delivery-row"
              rows={log}
              columns={[
                { head: "Delivered", cell: (d) => fmtStamp(d.deliveredAt), className: "whitespace-nowrap text-sm" },
                { head: "Type", cell: (d) => d.kind, className: "text-sm capitalize" },
                {
                  head: "Destination",
                  cell: (d) => <Destination kind={d.destinationKind} channel={d.destinationChannel} />,
                  className: "text-sm",
                },
                {
                  head: "Message",
                  className: "text-sm",
                  cell: (d) => (
                    <>
                      <div>{d.queryName}</div>
                      <div className="text-xs text-muted-foreground">{d.change}</div>
                      <Link to={d.dashboardLink} className="text-xs text-info hover:underline">
                        Open dashboard
                      </Link>
                    </>
                  ),
                },
                {
                  head: "Arrival",
                  className: "whitespace-nowrap text-sm",
                  cell: (d) => (
                    <>
                      <div className="tabular-nums">{Math.round(deliveryMinutes(d) * 60)}s</div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        <SimulatedChip />
                        {deliveredWithinTarget(d) && <StatusBadge status="on track">Within 5 min</StatusBadge>}
                      </div>
                    </>
                  ),
                },
              ]}
            />
          )}
        </CardContent>
      </Card>

      {dialog && <RuleDialog editing={dialog.editing} onClose={() => setDialog(null)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* FR-3.4.04 Weekly summary                                            */
/* ------------------------------------------------------------------ */

interface SummaryEditorProps {
  /** LIST-006: without the publish right the editor sends the summary to the Social Media Manager. */
  mayPublish: boolean;
  base: SummaryDraft;
  canEdit: boolean;
  onPublish: (draft: SummaryDraft) => void;
}

function SummaryEditor({ base, canEdit, mayPublish, onPublish }: SummaryEditorProps) {
  const [draft, setDraft] = useState(base);
  const [attempted, setAttempted] = useState(false);
  const errors = attempted ? validateSummaryDraft(draft) : {};

  const setNote = (topicId: string, note: string) =>
    setDraft({ ...draft, topics: draft.topics.map((t) => (t.topicId === topicId ? { ...t, note } : t)) });

  const publish = () => {
    const invalid = Object.keys(validateSummaryDraft(draft)).length > 0;
    setAttempted(invalid);
    if (!invalid) onPublish(draft);
  };

  return (
    <Card>
      <CardHeading
        title={<>Week of {fmtDateShort(draft.weekStart)} to {fmtDateShort(draft.weekEnd)}</>}
        beside={
          <>
            <ExternalDataLabel feed="m3.4-topic-posts" />
          </>
        }
        description={
          <>
            {draft.scopeLabel}. {plural(draft.totalPosts, "post")} against {draft.previousTotalPosts} the week before.
          </>
        }
        className="pb-2"
      />
      <CardContent className="space-y-3">
        <ErrorSummary errors={errors} />
        <TextField
          id="summary-title"
          label="Title"
          error={errors.title}
          value={draft.title}
          disabled={!canEdit}
          onChange={(title) => setDraft({ ...draft, title })}
        />
        <TextField
          id="summary-narrative"
          label="Summary"
          rows={3}
          error={errors.narrative}
          value={draft.narrative}
          disabled={!canEdit}
          onChange={(narrative) => setDraft({ ...draft, narrative })}
        />
        {errors.topics && <p className="text-xs text-destructive">{errors.topics}</p>}
        {draft.topics.map((topic) => (
          <div key={topic.topicId} className="space-y-2 rounded-md border p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm font-medium">{topic.topicName}</span>
              <span className="text-xs tabular-nums text-muted-foreground">
                {plural(topic.posts, "post")}, {fmtChange(topic.changePct)} on last week, negative share{" "}
                {fmtShare(topic.negativeShare)}
              </span>
            </div>
            <Input
              aria-label={`Note on ${topic.topicName}`}
              placeholder="Add a note on this topic"
              value={topic.note}
              disabled={!canEdit}
              onChange={(e) => setNote(topic.topicId, e.target.value)}
            />
            {topic.examples.map((example) => (
              <p key={example.postId} className="text-sm text-muted-foreground" dir="auto">
                {example.text}
                <span className="ml-1.5 text-xs">
                  {channelLabel(example.channel)}, {fmtDateShort(example.date)}
                </span>
              </p>
            ))}
          </div>
        ))}
        {canEdit && (
          <div className="flex justify-end">
            <Button size="sm" onClick={publish}>
              <FileText className="mr-1.5 h-3.5 w-3.5" />
              {mayPublish ? "Publish to market intelligence" : "Send to the Social Media Manager for publishing"}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function SummaryTab({ posts }: { posts: ListeningPost[] }) {
  const { seed, db, role, scope, me, canEdit } = useListening();
  const published = useHeldCollection<PublishedSummary>("listening.publishedSummaries", seed.publishedSummaries);
  const base = useMemo(
    () => buildWeeklySummary(posts, seed.topics, summaryContext(scope, db, seed.brandUnits)),
    [posts, seed, db, scope],
  );
  const shown = published.records.filter((s) => matchesScope(s, scope));

  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const mayPublish = canPublishSummary(role);
  const publish = (draft: SummaryDraft) => {
    const people = routablePeople();
    /* LIST-006: an analyst without the publish right hands it to the Social Media Manager. */
    if (!mayPublish) {
      for (const notice of summarySentNotices(draft, { id: me?.id ?? role, name: me?.name ?? role }, people)) notifications.createIn(notice);
      toast.success("Sent to the Social Media Manager for publishing");
      return;
    }
    const record = publishSummary(draft, nextId(published.records, "LPS-"), me?.id ?? role, published.records);
    const id = published.createIn(record) || record.id;
    const brandName = (brandId: string) => db.brands.find((b) => b.id === brandId)?.name ?? brandId;
    for (const notice of summaryPublishedNotices({ ...record, id }, { id: me?.id ?? role, brandIds: me?.brandIds ?? [] }, people, brandName)) {
      notifications.createIn(notice);
    }
    toast.success("Published to market intelligence");
  };

  return (
    <div className="grid gap-3 xl:grid-cols-[2fr_1fr]">
      {/* Keyed on what it summarises: new scope or new volume, new starting text. */}
      <SummaryEditor
        key={`${scopeKey(scope)}-${base.totalPosts}`}
        base={base}
        canEdit={canEdit(scope.brandId ? [scope.brandId] : [])}
        mayPublish={mayPublish}
        onPublish={publish}
      />
      <Card>
        <CardHeading
          title="Published to market intelligence"
          description={
            <>
              Summaries published to Market intelligence, newest first.{" "}
              {canSeeNav(role, "market") && (
              <Link to="/market" className="text-info hover:underline">
              Open market intelligence
              </Link>
              )}
            </>
          }
          right={
            <>
              <CountChip>{shown.length} published</CountChip>
            </>
          }
          className="pb-2"
        />
        <CardContent className="space-y-2">
          {shown.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing published in this scope yet.</p>
          ) : (
            shown.map((summary) => (
              <div key={summary.id} className="rounded-md border p-3" data-testid="published-summary">
                <div className="text-sm font-medium">{summary.title}</div>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  Published {fmtDate(summary.publishedDate)}. {summary.scopeLabel}.
                  {summary.revision > 1 ? ` Revision ${summary.revision}.` : ""}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{summary.narrative}</p>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* FR-3.4.05 Escalation                                                */
/* ------------------------------------------------------------------ */

function TimerBadge({ state }: { state: TimerState }) {
  if (state === "breached") return <StatusBadge status="sla breached">Target missed</StatusBadge>;
  if (state === "met-late") return <StatusBadge status="sla breached">Responded late</StatusBadge>;
  if (state === "met") return <StatusBadge status="resolved">Responded in time</StatusBadge>;
  return <StatusBadge status="escalated">Awaiting response</StatusBadge>;
}

/**
 * The three steps every escalation takes, read from its own record: when it
 * opened, who it was routed to, and whether the response met its target. A
 * missed target is the one blocked step, in the same red as the timer.
 */
function escalationSteps(escalation: Escalation, timer: ReturnType<typeof responseTimer>, ownerName?: string): WorkflowStep[] {
  const responded = Boolean(escalation.respondedAt);
  return [
    { id: "opened", label: "Flagged", state: "done", meta: fmtStamp(escalation.openedAt) },
    { id: "routed", label: `With ${escalation.routedTo.toLowerCase()}`, state: "done", owner: ownerName },
    {
      id: "response",
      label: "Response",
      state: responded ? "done" : timer.state === "breached" ? "blocked" : "current",
      meta: escalation.respondedAt ? `Recorded ${fmtStamp(escalation.respondedAt)}` : `Due ${fmtStamp(timer.deadlineAt)}`,
      note: timer.state === "breached" ? "Past its target" : timer.state === "met-late" ? "Recorded after its target" : undefined,
    },
  ];
}

type EscalationFilter = "all" | "awaiting" | "missed" | "responded";

/** The escalations in scope as a queue: counts by timer state over the cards they filter. */
function EscalationQueue({ escalations }: { escalations: Escalation[] }) {
  const [filter, setFilter] = useState<EscalationFilter>("all");
  /* WF-009: a link to one record (from the social inbox) puts that record first and marks it. */
  const [params] = useSearchParams();
  const linked = params.get("escalation") ?? "";
  const stateOf = (escalation: Escalation): Exclude<EscalationFilter, "all"> => {
    const { state } = responseTimer(escalation);
    return state === "inside" ? "awaiting" : state === "breached" ? "missed" : "responded";
  };
  const count = (state: Exclude<EscalationFilter, "all">) => escalations.filter((e) => stateOf(e) === state).length;
  const filtered = filter === "all" ? escalations : escalations.filter((e) => stateOf(e) === filter);
  const shown = linked ? [...filtered.filter((e) => e.id === linked), ...filtered.filter((e) => e.id !== linked)] : filtered;

  return (
    <>
      <SectionHeading
        icon={<ShieldAlert />}
        title="Escalation queue"
        tone={count("missed") > 0 ? "destructive" : count("awaiting") > 0 ? "warning" : "neutral"}
        summary={`${count("awaiting")} awaiting a response · ${count("missed")} past target · ${count("responded")} answered`}
      />
      <StatusFilterCards<EscalationFilter>
        label="Filter escalations by response state"
        value={filter}
        onChange={setFilter}
        options={[
          { value: "all", label: "All escalations", count: escalations.length, icon: <ShieldAlert /> },
          { value: "awaiting", label: "Inside target", count: count("awaiting"), tone: "warning", icon: <Clock /> },
          { value: "missed", label: "Past target", count: count("missed"), tone: "destructive", icon: <TriangleAlert /> },
          { value: "responded", label: "Answered", count: count("responded"), tone: "success", icon: <CircleCheck /> },
        ]}
      />
      {shown.length === 0 ? (
        <p className="rounded-md border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          No escalation in this scope is in that state.{" "}
          <button type="button" className="text-info hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setFilter("all")}>
            Show all escalations
          </button>
        </p>
      ) : (
        shown.map((escalation) => <EscalationCard key={escalation.id} escalation={escalation} linked={escalation.id === linked} />)
      )}
    </>
  );
}

function EscalationCard({ escalation, linked = false }: { escalation: Escalation; linked?: boolean }) {
  const { seed, db, role, escalations, canEdit } = useListening();
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const actorId = db.stakeholders.find((s) => s.role === role)?.id ?? "";
  const timer = responseTimer(escalation);
  const incident = db.crisisIncidents.find((c) => c.id === escalation.crisisIncidentId);
  const open = !escalation.respondedAt;
  const canRespond = canAnswerEscalation(role, escalation, actorId);
  const latest = useMemo(
    () => seed.posts.filter((p) => escalation.postIds.includes(p.id)).slice(-3).reverse(),
    [seed.posts, escalation.postIds],
  );
  const owner = db.stakeholders.find((s) => s.id === escalation.ownerStakeholderId);
  /* LIST-003: the incident's crisis watcher, named on the card beside the owner. */
  const people = useMemo(() => routablePeople(), []);
  const watchers = escalationWatcherIds(escalation, people).map((id) => people.find((p) => p.id === id)?.name ?? id);
  const actorName = db.stakeholders.find((s) => s.id === actorId)?.name ?? role;
  const [responding, setResponding] = useState(false);
  const answered = answeredLine(escalation);

  return (
    <Card data-testid="escalation-card" data-row-id={escalation.id} className={cn(linked && "ring-2 ring-info")} aria-current={linked || undefined}>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle>{escalation.title}</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">{escalation.alert}</p>
          </div>
          <div className="shrink-0 text-right">
            <div
              className={cn("text-2xl font-normal tabular-nums", timer.red && "text-destructive")}
              data-testid="escalation-timer"
              data-red={timer.red}
            >
              {timer.label}
            </div>
            <div className="mt-1 flex justify-end">
              <TimerBadge state={timer.state} />
            </div>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <WorkflowPreview label={`Response route for ${escalation.title}`} steps={escalationSteps(escalation, timer, owner?.name)} />
        <div className="grid gap-3 text-sm sm:grid-cols-4">
          <div>
            <div className="text-xs text-muted-foreground">Routed to</div>
            {escalation.routedTo}
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Escalation owner</div>
            {owner?.name ?? escalation.ownerStakeholderId}
            {watchers.length > 0 && (
              <div className="mt-1 text-xs text-muted-foreground" data-testid="escalation-watcher">
                Crisis watcher: {watchers.join(", ")}
              </div>
            )}
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Opened</div>
            {fmtStamp(escalation.openedAt)}
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Respond by, {fmtMinutes(escalation.targetMinutes)} target</div>
            {fmtStamp(timer.deadlineAt)}
          </div>
        </div>
        {answered && <p className="text-sm" data-testid="escalation-answered">{answered}</p>}
        {/* An escalation from the social inbox carries its words in the alert above
            and has no listening post to quote, so this block has nothing to add. */}
        {latest.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              Latest of {plural(escalation.postIds.length, "post")}
              <ExternalDataLabel feed="m3.4-escalated-posts" compact />
            </div>
            {latest.map((post) => (
              <p key={post.id} className="rounded-md bg-muted/40 px-2.5 py-1.5 text-sm" dir="auto">
                {post.text}
              </p>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {open && canRespond && (
            <Button size="sm" onClick={() => setResponding(true)}>
              Record response
            </Button>
          )}
          {responding && (
            <RecordResponseDialog
              title={escalation.title}
              onCancel={() => setResponding(false)}
              onRecord={(response) => {
                /* WF-009 step 6 and LIST-005: held to who may answer; the escalator and the owner are told. */
                const outcome = answerEscalation(escalation, { id: actorId, role, name: actorName }, response);
                if (outcome.ok === false) return outcome.error;
                escalations.updateIn(escalation.id, outcome.patch);
                for (const notice of outcome.notices) notifications.createIn(notice);
                toast.success("Response recorded");
                setResponding(false);
                return null;
              }}
            />
          )}
          {escalation.clockOffsetMinutes > 0 && (
            <span className="text-xs text-muted-foreground">Timer moved on {fmtMinutes(escalation.clockOffsetMinutes)}</span>
          )}
          {canSeeNav(role, "governance") ? (
            <Link to="/governance" className="ml-auto text-sm text-info hover:underline">
              {incident ? `Open ${incidentTitleFor(incident, role)} in the crisis center` : "Open the crisis center"}
            </Link>
          ) : (
            <span className="ml-auto text-xs text-muted-foreground">
              The crisis center sits in Governance, which this role does not open.
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function ListeningPage() {
  return (
    <ErrorBoundary>
      <ListeningContent />
    </ErrorBoundary>
  );
}

function ListeningContent() {
  const { seed, db, scope, queries, escalations } = useListening();
  const [params, setParams] = useSearchParams();

  const tabParam = params.get("tab") as TabId | null;
  const tab: TabId = tabParam && TABS.includes(tabParam) ? tabParam : "dashboard";
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value === null) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };

  const livePosts = useMemo(() => postsMatchingAny(seed.posts, queries.records), [seed.posts, queries.records]);
  const posts = useMemo(() => livePosts.filter((p) => matchesScope(p, scope)), [livePosts, scope]);
  const shownEscalations = escalations.records.filter((e) => matchesScope(e, scope));
  const missed = shownEscalations.filter((e) => responseTimer(e).state === "breached").length;

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Social listening"
        description={`Brand, competitor and category conversation, sentiment and alerts. Scope: ${scopeLabel(scope, db)}.`}
      />

      <div data-page-info className="flex items-center gap-2 text-xs text-muted-foreground">
        <SimulatedChip />
        <span>Alerts write a delivery record for each channel they go to.</span>
      </div>
      <ExternalSourcesStrip module="M3.4" />

      <Tabs value={tab} onValueChange={(value) => setParam("tab", value)}>
        <TabsList>
          <TabsTrigger value="dashboard">Dashboard</TabsTrigger>
          <TabsTrigger value="queries">Queries</TabsTrigger>
          <TabsTrigger value="alerts">Alerts</TabsTrigger>
          <TabsTrigger value="summary">Weekly summary</TabsTrigger>
          <TabsTrigger value="escalations">
            Escalations
            {missed > 0 && (
              <span className="ml-1.5 rounded-full bg-destructive/10 px-1.5 text-xs text-destructive">{missed}</span>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="dashboard" className="mt-4">
          <DashboardTab
            posts={posts}
            queryId={params.get("query") ?? "all"}
            onQueryChange={(value) => setParam("query", value === "all" ? null : value)}
            onGoToQueries={() => setParam("tab", "queries")}
          />
        </TabsContent>

        <TabsContent value="queries" className="mt-4">
          <QueriesTab />
        </TabsContent>

        <TabsContent value="alerts" className="mt-4">
          <AlertsTab />
        </TabsContent>

        {/* Kept mounted, so unsaved edits survive a look at another tab. */}
        <TabsContent value="summary" forceMount hidden={tab !== "summary"} className="mt-4">
          <SummaryTab posts={posts} />
        </TabsContent>

        <TabsContent value="escalations" className="mt-4 space-y-3">
          {shownEscalations.length === 0 ? (
            <EmptyState
              icon={ShieldAlert}
              title="No escalations in this scope"
              hint="Posts flagged as crisis-related appear here with an owner and a response timer."
              action={{ label: "Open the dashboard", onClick: () => setParam("tab", "dashboard") }}
            />
          ) : (
            <EscalationQueue escalations={shownEscalations} />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

/** LIST-005. An escalation is answered with what was said, through which channel, by whom. */
function RecordResponseDialog({ title, onCancel, onRecord }: {
  title: string;
  onCancel: () => void;
  /** Returns the refusal, or null once recorded. */
  onRecord: (response: { text: string; channel: ResponseChannel; link: string }) => string | null;
}) {
  const [text, setText] = useState("");
  const [channel, setChannel] = useState<ResponseChannel>(RESPONSE_CHANNELS[0]);
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  return (
    <Dialog open onOpenChange={(next) => !next && onCancel()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Record the response to {title}</DialogTitle>
          <DialogDescription>What was said, and where it went out.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="response-text">Response text (required)</Label>
            <Textarea id="response-text" rows={4} value={text} onChange={(e) => setText(e.target.value)} />
            {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="response-channel">Channel</Label>
            <Select value={channel} onValueChange={(value) => setChannel(value as ResponseChannel)}>
              <SelectTrigger id="response-channel" aria-label="Channel"><SelectValue /></SelectTrigger>
              <SelectContent>
                {RESPONSE_CHANNELS.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="response-link">Link to the statement (optional)</Label>
            <Input id="response-link" value={link} onChange={(e) => setLink(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>Cancel</Button>
          <Button onClick={() => setError(onRecord({ text, channel, link }) ?? "")}>Record response</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
