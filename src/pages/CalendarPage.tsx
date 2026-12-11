import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CalendarDays, ChevronRight, Megaphone } from "lucide-react";
import { CountChip } from "@/components/platform/CountChip";
import { GanttChart, type GanttGroup } from "@/components/platform/GanttChart";
import {
  StatusFilterCards,
  type StatusFilterOption,
} from "@/components/platform/StatusFilterCards";
import { ganttTone } from "@/components/platform/tones";
import { useLiveDB, useStoreScope, useStoreScopedDB } from "@/data/useLiveDB";
import { scopeLabelOf } from "@/data/enterprise/scopeLabel";
import {
  TODAY,
  activitiesInRange,
  audienceConflicts,
  communicationChannelKind,
  communicationsInRange,
  isoDateOf,
} from "@/data/selectors";
import { embargoesInRange, type PressEmbargo } from "@/data/selectors/calendarSelectors";
import { blockerFor, blockerSummary } from "@/data/selectors/blockerSelectors";
import { originOf } from "@/data/selectors/originSelectors";
import type {
  CampaignActivity,
  CampaignActivityStatus,
  ChannelKind,
  Communication,
  Event,
  EventType,
} from "@/data/types";
import { useScope } from "@/lib/scope";
import { canReachPath, useRole } from "@/lib/rbac";
import { agencyScopeForRole } from "@/lib/agencyScope";
import { cn } from "@/lib/utils";
import { fmtDate, fmtDateShort, plural } from "@/lib/format";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { BlockerLine } from "@/components/marcomm/BlockerLine";
import { OriginChip } from "@/components/marcomm/OriginChip";
import { proposedRowClass } from "@/components/marcomm/proposedRowClass";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { demoMonthDay } from "@/lib/demoClock";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { useRestrictedRedactor } from "@/lib/useRestrictedRedactor";
import { CardHeading } from "@/components/platform/CardHeading";
import { Fact, FactGrid } from "@/components/automation/detailKit";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  tradePromotionEntries,
  tradePromotionLabel,
  tradePromotionsInRange,
  weekStartOf,
  type TradePromotionEntry,
} from "@/data/enterprise/tradeCalendar";

/** The demo month around TODAY: its first and last day. */
const MONTH_START = demoMonthDay(0, 1);
const MONTH_END = demoMonthDay(1, 0);
/**
 * Both derived from the window above rather than restated, so the heading and
 * the grid can never disagree with the range the page actually queries.
 */
const MONTH_LABEL = new Date(`${MONTH_START}T00:00:00Z`).toLocaleDateString(
  DEFAULT_LOCALE,
  { month: "long", year: "numeric", timeZone: "UTC" },
);
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Days from the Monday on or before `iso` (0 for a Monday). */
function weekdayIndex(iso: string): number {
  return (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
}
/**
 * CAL-007: the month grid runs whole weeks, so the days before the 1st and after the
 * last day of the month are drawn (dimmed) with what falls on them, and a send on
 * Sunday Nov 1 sits in October's last row instead of a blank cell.
 */
const GRID_START = new Date(
  Date.parse(`${MONTH_START}T00:00:00Z`) - weekdayIndex(MONTH_START) * DAY_MS,
)
  .toISOString()
  .slice(0, 10);
const GRID_END = new Date(
  Date.parse(`${MONTH_END}T00:00:00Z`) + (6 - weekdayIndex(MONTH_END)) * DAY_MS,
)
  .toISOString()
  .slice(0, 10);

/** CAL-007: days either side of an employee send in which an external send on the same brand overlaps it. */
const OVERLAP_DAYS = 7;

/** Muted chip styling per channel kind (NST palette, 400–500 accents used sparingly). */
const channelChip: Record<ChannelKind, string> = {
  email: "bg-sky-600/10 text-sky-700 dark:text-sky-400",
  social: "bg-emerald-600/10 text-emerald-700 dark:text-emerald-400",
  web: "bg-amber-600/10 text-amber-700 dark:text-amber-500",
  press: "bg-rose-600/10 text-rose-700 dark:text-rose-400",
  intranet: "bg-muted text-muted-foreground",
  event: "bg-info/10 text-info",
  SMS: "bg-sky-600/10 text-sky-700 dark:text-sky-400",
  print: "bg-muted text-muted-foreground",
  ads: "bg-amber-600/10 text-amber-700 dark:text-amber-500",
};

const fallbackChip = "bg-muted text-muted-foreground";

/** Event chips use a violet accent so they read apart from activity/comm chips. */
const eventChipClass = "bg-violet-600/10 text-violet-700 dark:text-violet-400";

/* ------------------------------------------------------------------ */
/* ABAC — restricted-subject masking (same rule as CommunicationsPage) */
/* ------------------------------------------------------------------ */

const RESTRICTED_READ_ROLES = [
  "Corporate Comms Manager",
  "CMO",
  "Executive",
  "Platform Admin",
] as const;

const MASKED_SUBJECT = "Restricted communication";

/** CAL-004: a promotion that ran is done, an agreed one is approved, a proposed one waits. */
const PROMOTION_TONE: Record<TradePromotionEntry["status"], string> = {
  Run: "Completed",
  Agreed: "Approved",
  Proposed: "Requested",
};

const eventTypeLabel: Record<EventType, string> = {
  launch: "Launch",
  townhall: "Town hall",
  webinar: "Webinar",
  conference: "Conference",
  activation: "In-store activation",
  sampling: "Sampling",
  tradeshow: "Trade show",
  internal: "Internal",
};

function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

type CalendarView = "month" | "week" | "timeline";

/** The platform grid header: a light grey row in small grey text. */
const GRID_HEAD = "bg-muted/50 hover:bg-muted/50 [&>th]:h-9 [&>th]:text-xs";
/** A row's trailing "open the record" link. */
const ROW_OPEN =
  "inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

type ActivityFilter = "all" | CampaignActivityStatus;
/** CAL-007: every send, or the employee sends with the external sends on the same brand around them. */
type SendFilter = "all" | "internal";

/** The order the activity status cards are drawn in: the lifecycle, then trouble. */
const ACTIVITY_STATUSES: readonly CampaignActivityStatus[] = [
  "Planned",
  "In Progress",
  "Completed",
  "Blocked",
];

export default function CalendarPage() {
  /* PLAN-008: a store role sees its stores' activities and events only. */
  const db = useStoreScopedDB(useLiveDB());
  const { storeNames } = useStoreScope();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope = useMemo(
    () => ({ brandId, businessUnitId, regionId }),
    [brandId, businessUnitId, regionId],
  );
  const [view, setView] = useState<CalendarView>("month");
  const [showEvents, setShowEvents] = useState(true);
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("all");
  const [sendFilter, setSendFilter] = useState<SendFilter>("all");
  /* CAL-001: the activity whose record is open in the panel. */
  const [panelActivityId, setPanelActivityId] = useState<string | null>(null);
  /* CAL-003: the event a role without Events reads in a panel here, not on a restricted page. */
  const [panelEventId, setPanelEventId] = useState<string | null>(null);
  /* CAL-004: the retailer the Trade promotions layer is narrowed to. */
  const [retailer, setRetailer] = useState<string>("all");

  const { role } = useRole();
  const canOpenEvents = canReachPath(role, "/events");
  const redact = useRestrictedRedactor();
  const canReadRestricted = (RESTRICTED_READ_ROLES as readonly string[]).includes(role);
  const subjectOf = (c: Communication): string =>
    c.classification === "Restricted" && !canReadRestricted ? MASKED_SUBJECT : c.subject;
  // Agency users only see calendar items on their agency's assigned work
  // (blueprint hard scoping); audience conflicts are hidden entirely
  // (no Audience visibility).
  const agencyScope = useMemo(() => agencyScopeForRole(db, role), [db, role]);
  const agencyActivity = (a: CampaignActivity): boolean =>
    !agencyScope || agencyScope.activityIds.has(a.id);
  const agencyComm = (c: Communication): boolean =>
    !agencyScope ||
    (c.campaignActivityId !== undefined &&
      agencyScope.activityIds.has(c.campaignActivityId));

  // Monday-start week containing TODAY.
  const weekStart = useMemo(() => {
    const offset = (new Date(`${TODAY}T00:00:00Z`).getUTCDay() + 6) % 7;
    return addDays(TODAY, -offset);
  }, []);
  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart],
  );
  const weekEnd = weekDays[6];

  // The timeline covers the month; the month grid its whole weeks; the week view its week.
  const [rangeStart, rangeEnd] =
    view === "week"
      ? [weekStart, weekEnd]
      : view === "month"
        ? [GRID_START, GRID_END]
        : [MONTH_START, MONTH_END];

  const rangeActivities = activitiesInRange(db, scope, rangeStart, rangeEnd).filter(agencyActivity);
  const rangeComms = communicationsInRange(db, scope, rangeStart, rangeEnd).filter(agencyComm);

  /* CAL-007: a send's brand, from its content or its activity's campaign: the topic an
     employee send shares with the external sends around it. */
  const brandOfComm = (c: Communication): string | undefined => {
    const content = c.contentId ? db.contents.find((x) => x.id === c.contentId) : undefined;
    if (content) return content.brandId;
    const activity = c.campaignActivityId
      ? db.campaignActivities.find((a) => a.id === c.campaignActivityId)
      : undefined;
    return activity ? db.campaigns.find((x) => x.id === activity.campaignId)?.brandId : undefined;
  };
  const isInternal = (c: Communication): boolean => c.commsType === "internal";
  const sendDay = (c: Communication): string => isoDateOf(c.scheduledAt ?? "");
  const overlapsOf = (c: Communication): Communication[] => {
    const brand = brandOfComm(c);
    if (!brand) return [];
    return communicationsInRange(
      db,
      scope,
      addDays(sendDay(c), -OVERLAP_DAYS),
      addDays(sendDay(c), OVERLAP_DAYS),
    )
      .filter(agencyComm)
      .filter((x) => !isInternal(x) && brandOfComm(x) === brand);
  };
  const internalSends = rangeComms.filter(isInternal);
  const internalOverlaps = new Map(internalSends.map((c) => [c.id, overlapsOf(c)]));

  /* CAL-001: the status filter limits the grid and its count. A status belongs to an
     activity, so a filtered grid shows that status's activities and their own sends.
     CAL-007: the Internal filter shows the employee sends and the same-brand external
     sends in view around them, and no activities. */
  const statusFiltered = activityFilter !== "all";
  const internalOnly = sendFilter === "internal";
  const activities = internalOnly
    ? []
    : statusFiltered
      ? rangeActivities.filter((a) => a.status === activityFilter)
      : rangeActivities;
  const shownActivityIdSet = new Set(activities.map((a) => a.id));
  const overlapIds = new Set([...internalOverlaps.values()].flat().map((c) => c.id));
  const comms = internalOnly
    ? rangeComms.filter((c) => isInternal(c) || overlapIds.has(c.id))
    : statusFiltered
      ? rangeComms.filter(
          (c) => c.campaignActivityId !== undefined && shownActivityIdSet.has(c.campaignActivityId),
        )
      : rangeComms;
  const conflicts = useMemo(
    () => (agencyScope ? [] : audienceConflicts(db, scope, rangeStart, rangeEnd)),
    [agencyScope, db, scope, rangeStart, rangeEnd],
  );
  const conflictDays = useMemo(
    () => new Set(conflicts.flatMap((c) => c.days)),
    [conflicts],
  );

  // Month-wide activity list for the table below, independent of the view.
  const monthActivities = activitiesInRange(db, scope, MONTH_START, MONTH_END).filter(
    agencyActivity,
  );
  // The cards' tones are the status pill's own, so a card and the badge in its rows agree.
  const activityFilterOptions: StatusFilterOption<ActivityFilter>[] = [
    { value: "all", label: "All activities", count: monthActivities.length },
    ...ACTIVITY_STATUSES.map((status) => {
      const tone = ganttTone(status, "CampaignActivity");
      return {
        value: status,
        label: status,
        count: monthActivities.filter((a) => a.status === status).length,
        tone,
      };
    }),
  ];
  const listedActivities =
    activityFilter === "all"
      ? monthActivities
      : monthActivities.filter((a) => a.status === activityFilter);

  // Events carry their own regionId, so region is the only scope axis that applies.
  // Agency users only see events tied to their assigned campaigns.
  const scopedEvents = useMemo(
    () =>
      db.events
        .filter((e) => !regionId || e.regionId === regionId)
        .filter(
          (e) =>
            !agencyScope ||
            (e.campaignId !== undefined && agencyScope.campaignIds.has(e.campaignId)),
        )
        .sort((a, b) => a.startDate.localeCompare(b.startDate, DEFAULT_LOCALE)),
    [db, regionId, agencyScope],
  );
  /* CAL-001, CAL-007: an event has no activity status and is not a send, so a filtered grid leaves it out. */
  const rangeEvents = showEvents && !statusFiltered && !internalOnly
    ? scopedEvents.filter((e) => e.startDate <= rangeEnd && e.endDate >= rangeStart)
    : [];
  /* CAL-006: press releases on the day their embargo lifts, with the lift time. An agency
     works its campaigns, not the press desk; the activity and Internal filters leave them out. */
  const rangeEmbargoes: PressEmbargo[] =
    agencyScope || statusFiltered || internalOnly
      ? []
      : embargoesInRange(db, scope, rangeStart, rangeEnd);

  /* CAL-004: trade promotions by retailer and week, in the scope in force and the
     person's own brands and regions. An agency works campaigns, not trade terms. */
  const tradeScope = {
    brandId,
    regionId,
    brandIds: db.brands.map((b) => b.id),
    regionIds: db.regions.map((r) => r.id),
  };
  const monthPromotions = agencyScope
    ? []
    : tradePromotionsInRange(tradePromotionEntries(), tradeScope, MONTH_START, MONTH_END);
  const rangePromotions = monthPromotions.filter(
    (p) => p.start <= rangeEnd && p.end >= rangeStart,
  );
  const retailers = [...new Set(monthPromotions.map((p) => p.retailer))];
  const listedPromotions =
    retailer === "all" ? monthPromotions : monthPromotions.filter((p) => p.retailer === retailer);
  const promotionLabel = (p: TradePromotionEntry): string =>
    tradePromotionLabel(p, brandLabel(db.brands, p.brandId));
  const panelEvent = panelEventId ? db.events.find((e) => e.id === panelEventId) : undefined;
  const panelActivity = panelActivityId
    ? db.campaignActivities.find((a) => a.id === panelActivityId)
    : undefined;

  const kindOf = (channelId: string): ChannelKind =>
    db.channels.find((c) => c.id === channelId)?.channelKind ?? "web";
  const campaignName = (cid: string): string =>
    db.campaigns.find((c) => c.id === cid)?.name ?? cid;
  const channelName = (cid: string): string =>
    db.channels.find((c) => c.id === cid)?.name ?? cid;
  const audienceName = (aid: string): string =>
    db.audiences.find((a) => a.id === aid)?.name ?? aid;
  const stakeholderName = (sid: string): string =>
    db.stakeholders.find((s) => s.id === sid)?.name ?? sid;

  // Preconditions behind an empty calendar: the window in view, the scope in
  // force, and events hidden by the toggle. Each is stated rather than implied.
  const rangeLabel =
    view === "week" ? `the week of ${fmtDate(weekStart)}` : MONTH_LABEL;
  const activeScope = [
    brandId ? brandLabel(db.brands, brandId) : null,
    businessUnitId
      ? db.businessUnits.find((b) => b.id === businessUnitId)?.name ?? businessUnitId
      : null,
    regionId ? db.regions.find((r) => r.id === regionId)?.code ?? regionId : null,
  ].filter((part): part is string => part !== null);
  const scopeSuffix = [
    activeScope.length > 0 ? ` for ${activeScope.join(" · ")}` : "",
    agencyScope ? ` assigned to ${agencyScope.agencyName ?? "your agency"}` : "",
  ].join("");
  const hiddenEventCount = showEvents
    ? 0
    : scopedEvents.filter((e) => e.startDate <= rangeEnd && e.endDate >= rangeStart).length;

  // The size of what the view draws, for the chip in each view card's header.
  const inViewLabel = [
    ...(internalOnly ? [] : [plural(activities.length, "activity", "activities")]),
    plural(comms.length, "send"),
    ...(showEvents && !statusFiltered && !internalOnly ? [plural(rangeEvents.length, "event")] : []),
    ...(rangeEmbargoes.length > 0 ? [plural(rangeEmbargoes.length, "embargo", "embargoes")] : []),
  ].join(" · ");
  /* CAL-001, CAL-007: what a filtered grid leaves out, said rather than implied. */
  const filterNote = internalOnly
    ? `Employee sends, with the external sends on the same brand within ${OVERLAP_DAYS} days of each.`
    : statusFiltered
      ? `${activityFilter} activities and their own sends only.`
      : null;
  const filteredEmptyText = internalOnly
    ? `No employee sends in ${rangeLabel}${scopeSuffix}.`
    : `No ${activityFilter.toLowerCase()} activities in ${rangeLabel}${scopeSuffix}.`;
  const filterLine = filterNote ? (
    <p className="mb-2 text-xs text-muted-foreground" data-testid="calendar-filter-note">
      {activities.length === 0 && comms.length === 0 ? (
        <span className="font-medium text-foreground">{filteredEmptyText} </span>
      ) : null}
      Showing {filterNote.charAt(0).toLowerCase()}
      {filterNote.slice(1)}
    </p>
  ) : null;
  const viewBasis = `Activities across their dates, sends on their send day and events on theirs.${
    agencyScope ? "" : " An amber dot marks a day with an audience conflict."
  }`;

  const activitiesOnDay = (day: string): CampaignActivity[] =>
    activities.filter((a) => a.startDate <= day && a.endDate >= day);
  const commsOnDay = (day: string): Communication[] =>
    comms.filter((c) => isoDateOf(c.scheduledAt ?? "") === day);
  const eventsOnDay = (day: string): Event[] =>
    rangeEvents.filter((e) => e.startDate <= day && e.endDate >= day);
  const embargoesOnDay = (day: string): PressEmbargo[] =>
    rangeEmbargoes.filter((e) => e.day === day);

  /* CAL-002: the month grid in whole weeks, Monday first. An activity running over more
     than one day is one bar across the top of each week it spans; a cell lists only what
     happens on that day: a one-day activity, a send, an event. */
  const gridWeeks: string[][] = [];
  for (let day = GRID_START; day <= GRID_END; day = addDays(day, 7)) {
    gridWeeks.push(Array.from({ length: 7 }, (_, i) => addDays(day, i)));
  }
  const isRunning = (a: CampaignActivity): boolean => a.startDate !== a.endDate;
  const oneDayActivitiesOn = (day: string): CampaignActivity[] =>
    activities.filter((a) => !isRunning(a) && a.startDate === day);
  const barsInWeek = (week: string[]) =>
    activities
      .filter((a) => isRunning(a) && a.startDate <= week[6] && a.endDate >= week[0])
      .map((a) => {
        const from = a.startDate < week[0] ? week[0] : a.startDate;
        const to = a.endDate > week[6] ? week[6] : a.endDate;
        return { activity: a, col: week.indexOf(from) + 1, span: week.indexOf(to) - week.indexOf(from) + 1 };
      });

  /** Tooltip text that names the blocker when a chip's record has one. */
  const chipTitle = (parts: (string | null)[]): string =>
    parts.filter((part): part is string => Boolean(part)).join(" · ");

  const activityTitle = (a: CampaignActivity): string =>
    chipTitle([
      a.name,
      campaignName(a.campaignId),
      `${fmtDateShort(a.startDate)} – ${fmtDateShort(a.endDate)}`,
      a.status,
      (() => {
        const blocker = blockerFor(db, "CampaignActivity", a.id, a.status);
        return blocker ? redact(blockerSummary(blocker)) : null;
      })(),
    ]);

  /* CAL-001: an activity opens its record in a panel. */
  const activityChip = (a: CampaignActivity) => (
    <button
      type="button"
      key={a.id}
      title={activityTitle(a)}
      aria-label={`Open activity ${a.name}`}
      onClick={() => setPanelActivityId(a.id)}
      className={cn(
        "block w-full truncate rounded px-1 py-0.5 text-left text-[11px] leading-tight hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        channelChip[kindOf(a.channelId)],
      )}
    >
      {a.name}
    </button>
  );

  const commChip = (c: Communication) => {
    const kind = communicationChannelKind(db, c.id);
    const subject = subjectOf(c);
    const blocker = blockerFor(db, "Communication", c.id, c.status);
    return (
      <div
        key={c.id}
        title={chipTitle([
          subject,
          `send to ${audienceName(c.audienceId)}`,
          blocker ? redact(blockerSummary(blocker)) : null,
        ])}
        className={cn(
          "truncate rounded px-1 py-0.5 text-[11px] font-medium leading-tight",
          kind ? channelChip[kind] : fallbackChip,
        )}
      >
        {subject}
      </div>
    );
  };

  const eventChip = (e: Event) => (
    <div
      key={e.id}
      title={`${e.name} · ${eventTypeLabel[e.eventType]} · ${e.venue}`}
      className={cn(
        "flex items-center gap-1 truncate rounded px-1 py-0.5 text-[11px] font-medium leading-tight",
        eventChipClass,
      )}
    >
      <CalendarDays className="h-2.5 w-2.5 shrink-0" />
      <span className="truncate">{e.name}</span>
    </div>
  );

  const embargoChip = (e: PressEmbargo) => (
    <div
      key={`embargo-${e.contentId}`}
      title={e.label}
      data-testid={`embargo-${e.contentId}`}
      className="flex items-center gap-1 truncate rounded bg-info/10 px-1 py-0.5 text-[11px] font-medium leading-tight text-info"
    >
      <Megaphone className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{e.label}</span>
    </div>
  );

  /* The same records as the grid, laid end to end: one band per campaign, one
     row per activity, a diamond where a communication is scheduled to send.
     Built from the scoped lists above, so the agency filter, the restricted
     subject mask and the Events toggle all hold here without being restated. */
  const timelineGroups = (): GanttGroup[] => {
    const byCampaign = new Map<string, CampaignActivity[]>();
    for (const a of activities) {
      byCampaign.set(a.campaignId, [...(byCampaign.get(a.campaignId) ?? []), a]);
    }
    const shownActivityIds = new Set(activities.map((a) => a.id));

    const groups: GanttGroup[] = [...byCampaign.entries()]
      .sort(([a], [b]) => {
        // Operands hoisted: the locale-pinning scan reads a bracket in the
        // first argument as the end of the call and reports the locale missing.
        const left = campaignName(a);
        const right = campaignName(b);
        return left.localeCompare(right, DEFAULT_LOCALE);
      })
      .map(([campaignId, items]) => ({
        id: campaignId,
        label: campaignName(campaignId),
        summary: items.length === 1 ? "1 activity" : `${items.length} activities`,
        rows: [...items]
          .sort((a, b) => a.startDate.localeCompare(b.startDate, DEFAULT_LOCALE))
          .map((a) => {
            const blocker = blockerFor(db, "CampaignActivity", a.id, a.status);
            return {
              id: a.id,
              label: a.name,
              sub: channelName(a.channelId),
              bars: [
                {
                  id: a.id,
                  start: a.startDate,
                  end: a.endDate,
                  label: a.name,
                  tone: ganttTone(a.status, "CampaignActivity"),
                  detail: blocker ? `${a.status} · ${redact(blockerSummary(blocker))}` : a.status,
                  href: `/campaigns/${a.campaignId}`,
                },
              ],
              milestones: comms
                .filter((c) => c.campaignActivityId === a.id && c.scheduledAt)
                .map((c) => ({
                  id: c.id,
                  date: c.scheduledAt ?? "",
                  label: `Send: ${subjectOf(c)}`,
                })),
            };
          }),
      }));

    // Sends that hang off no activity in view still belong on the calendar.
    const looseComms = comms.filter(
      (c) =>
        c.scheduledAt &&
        (c.campaignActivityId === undefined || !shownActivityIds.has(c.campaignActivityId)),
    );
    if (looseComms.length > 0) {
      groups.push({
        id: "communications",
        label: "Scheduled communications",
        summary: looseComms.length === 1 ? "1 send" : `${looseComms.length} sends`,
        rows: looseComms.map((c) => ({
          id: c.id,
          label: subjectOf(c),
          sub: `To ${audienceName(c.audienceId)}`,
          bars: [],
          milestones: [{ id: c.id, date: c.scheduledAt ?? "", label: `Send: ${subjectOf(c)}` }],
        })),
      });
    }

    if (rangeEvents.length > 0) {
      groups.push({
        id: "events",
        label: "Events",
        summary: rangeEvents.length === 1 ? "1 event" : `${rangeEvents.length} events`,
        rows: rangeEvents.map((e) => ({
          id: e.id,
          label: e.name,
          sub: `${eventTypeLabel[e.eventType]} · ${e.venue}`,
          bars: [
            {
              id: e.id,
              start: e.startDate,
              end: e.endDate,
              label: e.name,
              tone: "neutral" as const,
              detail: eventTypeLabel[e.eventType],
              ...(canOpenEvents
                ? { href: `/events/${e.id}` }
                : { onSelect: () => setPanelEventId(e.id) }),
            },
          ],
        })),
      });
    }
    if (rangeEmbargoes.length > 0) {
      groups.push({
        id: "press-embargoes",
        label: "Press embargoes",
        summary: plural(rangeEmbargoes.length, "embargo", "embargoes"),
        rows: rangeEmbargoes.map((e) => ({
          id: `embargo-${e.contentId}`,
          label: e.title,
          sub: `Embargo lifts ${e.when}`,
          bars: [],
          milestones: [{ id: `embargo-${e.contentId}`, date: e.at, label: e.label }],
        })),
      });
    }
    if (rangePromotions.length > 0) {
      groups.push({
        id: "trade-promotions",
        label: "Trade promotions",
        summary: plural(rangePromotions.length, "promotion"),
        rows: rangePromotions.map((p) => ({
          id: p.id,
          label: promotionLabel(p),
          sub: `${p.retailer} · ${p.status}`,
          bars: [
            {
              id: p.id,
              start: p.start,
              end: p.end,
              label: promotionLabel(p),
              tone: "neutral" as const,
              detail: `${p.mechanic} · ${p.status}`,
            },
          ],
        })),
      });
    }
    return groups;
  };

  const conflictDot = (day: string) =>
    conflictDays.has(day) ? (
      <span
        title="Audience conflict"
        className="ml-auto mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
      />
    ) : null;

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Calendar"
        description={`Campaign activities, scheduled communications, and events across ${MONTH_LABEL}${storeNames.length > 0 ? `. Scope: ${scopeLabelOf(scope, db, undefined, storeNames)}` : ""}`}
      />

      {agencyScope && (
        <p className="text-xs text-muted-foreground">
          Showing records assigned to {agencyScope.agencyName ?? "your agency"}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={view} onValueChange={(v) => setView(v as CalendarView)}>
          <TabsList>
            <TabsTrigger value="month" noPanel>Month</TabsTrigger>
            <TabsTrigger value="week" noPanel>Week</TabsTrigger>
            <TabsTrigger value="timeline" noPanel>Timeline</TabsTrigger>
          </TabsList>
        </Tabs>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
          <CalendarDays className="h-4 w-4 text-violet-600 dark:text-violet-400" />
          Events
          <Switch checked={showEvents} onCheckedChange={setShowEvents} aria-label="Events" />
        </label>
      </div>

      {/* CAL-001: the status cards limit the grid, its count and the activity list.
          CAL-007: the send cards switch the grid to the employee sends. */}
      {monthActivities.length > 0 && (
        <StatusFilterCards
          label="Filter activities by status"
          options={activityFilterOptions}
          value={activityFilter}
          onChange={(value) => {
            setActivityFilter(value);
            if (value !== "all") setSendFilter("all");
          }}
        />
      )}
      {!agencyScope && (
        <StatusFilterCards
          label="Filter sends"
          options={[
            { value: "all", label: "All sends", count: rangeComms.length },
            { value: "internal", label: "Internal", count: internalSends.length },
          ]}
          value={sendFilter}
          onChange={(value) => {
            setSendFilter(value);
            if (value === "internal") setActivityFilter("all");
          }}
        />
      )}

      {internalOnly && internalSends.length > 0 && (
        <Card data-testid="internal-sends">
          <CardHeading
            title="Employee sends and what goes out around them"
            description={
              <>
                Each employee send in view, with the external sends on the same brand within{" "}
                {OVERLAP_DAYS} days of it.
              </>
            }
            right={<CountChip className="shrink-0">{plural(internalSends.length, "send")}</CountChip>}
            className="pb-2"
          />
          <CardContent className="pb-4">
            <ul className="space-y-1.5 text-sm">
              {internalSends.map((c) => {
                const overlaps = internalOverlaps.get(c.id) ?? [];
                return (
                  <li key={c.id}>
                    <span className="font-medium">{subjectOf(c)}</span>{" "}
                    <span className="tabular-nums text-muted-foreground">
                      {c.id} · {fmtDate(sendDay(c))}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {overlaps.length === 0
                        ? "No external send on the same brand within a week."
                        : `Same brand, external: ${overlaps
                            .map((x) => `${subjectOf(x)} (${fmtDateShort(sendDay(x))})`)
                            .join(", ")}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}

      {conflicts.length > 0 && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
          <div className="flex items-center gap-2 text-sm font-medium text-amber-600 dark:text-amber-400">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {conflicts.length === 1
              ? "1 audience conflict in view"
              : `${conflicts.length} audience conflicts in view`}
          </div>
          <ul className="mt-1.5 space-y-1 pl-6 text-sm text-muted-foreground">
            {conflicts.map((c) => (
              <li key={`${c.audienceId}-${c.startDay}`}>
                <span className="font-medium text-foreground">
                  {audienceName(c.audienceId)}
                </span>{" "}
                {/* The labels are built with the conflict, away from the page, and a
                    send's label is its subject, so they are redacted here. */}
                is targeted by {c.items.map((i) => redact(i.label)).join(", ")}{" "}
                <span className="whitespace-nowrap tabular-nums">
                  ({c.startDay === c.endDay
                    ? fmtDateShort(c.startDay)
                    : `${fmtDateShort(c.startDay)} – ${fmtDateShort(c.endDay)}`})
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {activities.length === 0 && comms.length === 0 && rangeEvents.length === 0 &&
      !statusFiltered && !internalOnly ? (
        <EmptyState
          icon={CalendarDays}
          title="Nothing scheduled in this view"
          hint={
            hiddenEventCount > 0
              ? `No activity or communication falls in ${rangeLabel}${scopeSuffix}. ${
                  hiddenEventCount === 1
                    ? "1 event does, but the Events toggle is off."
                    : `${hiddenEventCount} events do, but the Events toggle is off.`
                }`
              : `No activity, communication or event falls in ${rangeLabel}${scopeSuffix}.${
                  activeScope.length > 0
                    ? " Widen the brand, business unit, or region filters in the top bar to see more."
                    : ""
                }`
          }
          action={
            hiddenEventCount > 0
              ? { label: "Show events", onClick: () => setShowEvents(true) }
              : undefined
          }
        />
      ) : view === "timeline" ? (
        <Card>
          <CardHeading
            title={<>Timeline — {MONTH_LABEL}</>}
            description={
              <>
                Activities by campaign, coloured by status. A diamond marks a scheduled send.
                Select a bar to open its campaign.
              </>
            }
            right={
              <>
                <CountChip className="shrink-0">{inViewLabel}</CountChip>
              </>
            }
            className="pb-2"
          />
          <CardContent className="pb-4">
            {filterLine}
            <GanttChart
              label={`Activity timeline for ${MONTH_LABEL}`}
              rowHeader="Activity"
              start={MONTH_START}
              end={MONTH_END}
              groups={timelineGroups()}
              legend={[
                { label: "Planned", tone: "neutral" },
                { label: "In progress", tone: "info" },
                { label: "Completed", tone: "success" },
                { label: "Blocked", tone: "destructive" },
              ]}
            />
          </CardContent>
        </Card>
      ) : view === "month" ? (
        <Card>
          <CardHeading
            title={<>{MONTH_LABEL}</>}
            description={
              <>
                {viewBasis}
              </>
            }
            right={
              <>
                <CountChip className="shrink-0">{inViewLabel}</CountChip>
              </>
            }
            className="pb-2"
          />
          <CardContent className="pb-4">
            {filterLine}
            <div className="overflow-hidden rounded-lg border bg-border">
              <div className="grid grid-cols-7 gap-px">
                {WEEKDAYS.map((d) => (
                  <div
                    key={d}
                    className="bg-muted px-2 py-1.5 text-center text-[11px] uppercase tracking-wider text-muted-foreground"
                  >
                    {d}
                  </div>
                ))}
              </div>
              {gridWeeks.map((week) => {
                const bars = barsInWeek(week);
                return (
                  <div key={week[0]} className="mt-px bg-card" data-testid={`week-${week[0]}`}>
                    {/* CAL-002: what runs across the week, once, as a bar. */}
                    {bars.length > 0 && (
                      <div className="grid grid-cols-7 gap-y-0.5 px-1 pt-1">
                        {bars.map(({ activity, col, span }) => (
                          <div
                            key={activity.id}
                            style={{ gridColumn: `${col} / span ${span}` }}
                            className="min-w-0 px-0.5"
                          >
                            {activityChip(activity)}
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="grid grid-cols-7 gap-px bg-border">
                      {week.map((iso) => {
                        const inMonth = iso >= MONTH_START && iso <= MONTH_END;
                        const dayActivities = oneDayActivitiesOn(iso);
                        const dayComms = commsOnDay(iso);
                        const dayEvents = eventsOnDay(iso);
                        const dayEmbargoes = embargoesOnDay(iso);
                        const shownEvents = dayEvents.slice(0, 1);
                        const shownActivities = dayActivities.slice(0, 2);
                        const shownComms = dayComms.slice(0, 2);
                        const extra =
                          dayEvents.length - shownEvents.length +
                          dayActivities.length - shownActivities.length +
                          dayComms.length - shownComms.length;
                        const isToday = iso === TODAY;
                        return (
                          <div
                            key={iso}
                            data-testid={`day-${iso}`}
                            className={cn("min-h-16 p-1.5", inMonth ? "bg-card" : "bg-background/60")}
                          >
                            <div className="flex items-start">
                              <div
                                className={cn(
                                  "mb-1 inline-flex h-5 w-5 items-center justify-center rounded-full text-xs tabular-nums",
                                  isToday
                                    ? "bg-primary font-medium text-primary-foreground"
                                    : inMonth
                                      ? "text-muted-foreground"
                                      : "text-muted-foreground/60",
                                )}
                              >
                                {Number(iso.slice(8, 10))}
                              </div>
                              {conflictDot(iso)}
                            </div>
                            <div className="space-y-0.5">
                              {dayEmbargoes.map(embargoChip)}
                              {shownEvents.map(eventChip)}
                              {shownActivities.map(activityChip)}
                              {shownComms.map(commChip)}
                              {extra > 0 && (
                                <div className="px-1 text-[11px] tabular-nums text-muted-foreground">
                                  +{extra} more
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeading
            title={<>Week of {fmtDate(weekStart)}</>}
            description={
              <>
                {viewBasis}
              </>
            }
            right={
              <>
                <CountChip className="shrink-0">{inViewLabel}</CountChip>
              </>
            }
            className="pb-2"
          />
          <CardContent className="pb-4">
            {filterLine}
            <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border bg-border">
              {weekDays.map((iso, i) => {
                const isToday = iso === TODAY;
                return (
                  <div
                    key={`head-${iso}`}
                    className={cn(
                      "flex items-center justify-center gap-1.5 bg-muted px-2 py-1.5 text-[11px] uppercase tracking-wider",
                      isToday ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {WEEKDAYS[i]}
                    <span
                      className={cn(
                        "inline-flex h-5 w-5 items-center justify-center rounded-full tabular-nums",
                        isToday && "bg-primary font-medium text-primary-foreground",
                      )}
                    >
                      {Number(iso.slice(8, 10))}
                    </span>
                  </div>
                );
              })}
              {weekDays.map((iso) => {
                const dayActivities = activitiesOnDay(iso);
                const dayComms = commsOnDay(iso);
                const dayEvents = eventsOnDay(iso);
                const dayEmbargoes = embargoesOnDay(iso);
                return (
                  <div key={iso} className="min-h-48 bg-card p-1.5">
                    <div className="flex items-start">{conflictDot(iso)}</div>
                    <div className="space-y-0.5">
                      {dayEmbargoes.map(embargoChip)}
                      {dayEvents.map(eventChip)}
                      {dayActivities.map(activityChip)}
                      {dayComms.map(commChip)}
                      {dayActivities.length === 0 &&
                        dayComms.length === 0 &&
                        dayEvents.length === 0 &&
                        dayEmbargoes.length === 0 && (
                          <div className="px-1 text-[11px] text-muted-foreground">—</div>
                        )}
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {scopedEvents.length > 0 && (
        <Card>
          {/* Named for what it is. This register is the whole scope, not the
              month or week drawn above it, and it does not answer to the
              Events switch — a card headed plain "Events" beside a grid
              showing August read as the month's events. */}
          <CardHeading
            title="All events in scope"
            description={
              <>
                Every event in scope by start date, whatever the view and the Events switch
                show above. Open a row for the event record.
              </>
            }
            right={<CountChip className="shrink-0">{plural(scopedEvents.length, "event")}</CountChip>}
            className="pb-2"
          />
          <CardContent className="p-0 pt-0">
            <Table>
              <TableHeader>
                <TableRow className={GRID_HEAD}>
                  <TableHead>Event</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Venue</TableHead>
                  <TableHead>Dates</TableHead>
                  <TableHead>Campaign</TableHead>
                  <TableHead>Owner</TableHead>
                  <TableHead className="w-10">
                    <span className="sr-only">Open</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {scopedEvents.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="font-medium">{e.name}</TableCell>
                    <TableCell>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium",
                          eventChipClass,
                        )}
                      >
                        <CalendarDays className="h-3 w-3 shrink-0" />
                        {eventTypeLabel[e.eventType]}
                      </span>
                    </TableCell>
                    {/* The column is capped at max-w-56, and every venue in
                        the seed is longer than that — "Tokyo International
                        Forum + global livestream" needs 353px in a 224px box.
                        Without the tooltip the tail of every venue was
                        unreachable. */}
                    <TableCell
                      className="max-w-56 truncate text-sm text-muted-foreground"
                      title={e.venue}
                    >
                      {e.venue}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm tabular-nums">
                      {e.startDate === e.endDate
                        ? fmtDate(e.startDate)
                        : `${fmtDate(e.startDate)} – ${fmtDate(e.endDate)}`}
                    </TableCell>
                    <TableCell className="text-sm">
                      {e.campaignId ? (
                        <Link
                          to={`/campaigns/${e.campaignId}`}
                          className="text-info hover:underline"
                        >
                          {campaignName(e.campaignId)}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-sm">
                      {stakeholderName(e.ownerStakeholderId)}
                    </TableCell>
                    <TableCell className="w-10 pl-0 text-right">
                      {canOpenEvents ? (
                        <Link
                          to={`/events/${e.id}`}
                          aria-label={`Open event ${e.name}`}
                          className={ROW_OPEN}
                        >
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </Link>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Open event ${e.name}`}
                          className={ROW_OPEN}
                          onClick={() => setPanelEventId(e.id)}
                        >
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {monthPromotions.length > 0 && (
        <Card data-testid="trade-promotions">
          <CardHeading
            title={<>Trade promotions — {MONTH_LABEL}</>}
            icon={<CalendarDays />}
            description={
              <>
                Each promotion running with a retailer or distributor in the month, by the
                week it starts. Taken from the trade accounts.
              </>
            }
            right={
              <CountChip className="shrink-0">
                {plural(monthPromotions.length, "promotion")}
              </CountChip>
            }
            className="pb-2"
          />
          <CardContent className="space-y-3 p-0 pt-0">
            {retailers.length > 1 && (
              <StatusFilterCards
                label="Filter trade promotions by retailer"
                value={retailer}
                onChange={setRetailer}
                options={[
                  { value: "all", label: "All retailers", count: monthPromotions.length },
                  ...retailers.map((name) => ({
                    value: name,
                    label: name,
                    count: monthPromotions.filter((p) => p.retailer === name).length,
                  })),
                ]}
              />
            )}
            <Table>
              <TableHeader>
                <TableRow className={GRID_HEAD}>
                  <TableHead>Promotion</TableHead>
                  <TableHead>Retailer</TableHead>
                  <TableHead>Week of</TableHead>
                  <TableHead>Dates</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {listedPromotions.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">{promotionLabel(p)}</TableCell>
                    <TableCell className="text-sm">{p.retailer}</TableCell>
                    <TableCell className="whitespace-nowrap text-sm tabular-nums">
                      {fmtDateShort(weekStartOf(p.start))}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm tabular-nums">
                      {fmtDate(p.start)} – {fmtDate(p.end)}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={PROMOTION_TONE[p.status]}>{p.status}</StatusBadge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {panelEvent && (
        <Sheet open onOpenChange={(open) => !open && setPanelEventId(null)}>
          <SheetContent className="w-full overflow-y-auto sm:max-w-md" data-testid="event-panel">
            <SheetHeader>
              <SheetTitle>{panelEvent.name}</SheetTitle>
              <SheetDescription>
                Read only. Your role does not open Events, so the event is shown here.
              </SheetDescription>
            </SheetHeader>
            <div className="mt-4">
              <FactGrid>
                <Fact label="Dates">
                  {panelEvent.startDate === panelEvent.endDate
                    ? fmtDate(panelEvent.startDate)
                    : `${fmtDate(panelEvent.startDate)} – ${fmtDate(panelEvent.endDate)}`}
                </Fact>
                <Fact label="Type">{eventTypeLabel[panelEvent.eventType]}</Fact>
                <Fact label="Venue" wide>{panelEvent.venue}</Fact>
                <Fact label="Campaign" wide>
                  {panelEvent.campaignId ? (
                    canReachPath(role, `/campaigns/${panelEvent.campaignId}`) ? (
                      <Link to={`/campaigns/${panelEvent.campaignId}`} className="text-info hover:underline">
                        {campaignName(panelEvent.campaignId)}
                      </Link>
                    ) : (
                      campaignName(panelEvent.campaignId)
                    )
                  ) : (
                    "None"
                  )}
                </Fact>
                <Fact label="Owner" wide>{stakeholderName(panelEvent.ownerStakeholderId)}</Fact>
              </FactGrid>
            </div>
          </SheetContent>
        </Sheet>
      )}

      {panelActivity && (
        <Sheet open onOpenChange={(open) => !open && setPanelActivityId(null)}>
          <SheetContent className="w-full overflow-y-auto sm:max-w-md" data-testid="activity-panel">
            <SheetHeader>
              <SheetTitle>{panelActivity.name}</SheetTitle>
              <SheetDescription>
                {panelActivity.id} · the activity record. Changes are made on its campaign.
              </SheetDescription>
            </SheetHeader>
            <div className="mt-4 space-y-4">
              <FactGrid>
                <Fact label="Campaign" wide>
                  {canReachPath(role, `/campaigns/${panelActivity.campaignId}`) ? (
                    <Link
                      to={`/campaigns/${panelActivity.campaignId}`}
                      className="text-info hover:underline"
                    >
                      {campaignName(panelActivity.campaignId)}
                    </Link>
                  ) : (
                    campaignName(panelActivity.campaignId)
                  )}
                </Fact>
                <Fact label="Channel">{channelName(panelActivity.channelId)}</Fact>
                <Fact label="Status">
                  <StatusBadge status={panelActivity.status} />
                </Fact>
                <Fact label="Owner" wide>{stakeholderName(panelActivity.ownerStakeholderId)}</Fact>
                <Fact label="Dates" wide>
                  {panelActivity.startDate === panelActivity.endDate
                    ? fmtDate(panelActivity.startDate)
                    : `${fmtDate(panelActivity.startDate)} – ${fmtDate(panelActivity.endDate)}`}
                </Fact>
              </FactGrid>
              <BlockerLine
                blocker={blockerFor(db, "CampaignActivity", panelActivity.id, panelActivity.status)}
                className="flex"
              />
              {(() => {
                const sends = db.communications
                  .filter((c) => c.campaignActivityId === panelActivity.id)
                  .filter(agencyComm);
                return (
                  <div>
                    <div className="mb-1 text-xs font-medium text-muted-foreground">
                      Linked sends ({sends.length})
                    </div>
                    {sends.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No send is linked to this activity.</p>
                    ) : (
                      <ul className="space-y-1 text-sm">
                        {sends.map((c) => (
                          <li key={c.id}>
                            <span className="font-medium">{subjectOf(c)}</span>{" "}
                            <span className="tabular-nums text-muted-foreground">
                              {c.id} · {c.status}
                              {c.scheduledAt ? ` · ${fmtDate(sendDay(c))}` : " · not scheduled"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })()}
            </div>
          </SheetContent>
        </Sheet>
      )}

      {/* List fallback */}
      {monthActivities.length > 0 && (
        <Card>
          {/* Always the month, including while the Week tab is selected —
              say so, rather than letting it read as the week above. */}
          <CardHeading
            title={<>Activity list — {MONTH_LABEL}</>}
            icon={<CalendarDays />}
            description={
              <>
                Every activity with dates in the month, whichever view is selected. The status
                cards above narrow this list and the grid; open a row for its campaign.
              </>
            }
            right={
              <CountChip className="shrink-0">
                {plural(monthActivities.length, "activity", "activities")}
              </CountChip>
            }
            className="pb-2"
          />
          <CardContent className="space-y-3 p-0 pt-0">
            <Table>
              <TableHeader>
                <TableRow className={GRID_HEAD}>
                  <TableHead>Activity</TableHead>
                  <TableHead>Campaign</TableHead>
                  <TableHead>Channel</TableHead>
                  <TableHead>Dates</TableHead>
                  <TableHead className="w-56">Status</TableHead>
                  <TableHead className="w-10">
                    <span className="sr-only">Open</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {listedActivities.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-xs text-muted-foreground">
                      No {activityFilter.toLowerCase()} activity in {MONTH_LABEL}.
                    </TableCell>
                  </TableRow>
                )}
                {listedActivities.map((a) => {
                  const origin = originOf(db, "CampaignActivity", a.id);
                  return (
                    <TableRow key={a.id} className={proposedRowClass(origin.origin)}>
                      <TableCell className="font-medium">
                        <span className="flex flex-wrap items-center gap-2">
                          {a.name}
                          <OriginChip info={origin} />
                        </span>
                      </TableCell>
                      <TableCell className="text-sm">{campaignName(a.campaignId)}</TableCell>
                      <TableCell className="text-sm">{channelName(a.channelId)}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm tabular-nums">
                        {fmtDate(a.startDate)} – {fmtDate(a.endDate)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={a.status} />
                        <BlockerLine
                          blocker={blockerFor(db, "CampaignActivity", a.id, a.status)}
                          className="mt-1 flex"
                        />
                      </TableCell>
                      <TableCell className="w-10 pl-0 text-right">
                        <Link
                          to={`/campaigns/${a.campaignId}`}
                          aria-label={`Open the campaign for ${a.name}`}
                          className={ROW_OPEN}
                        >
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </Link>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <p className="px-4 pb-3 text-xs text-muted-foreground tabular-nums">
              Showing {listedActivities.length} of {monthActivities.length}
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
