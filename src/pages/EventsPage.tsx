/**
 * Events workspace — launches, webinars, townhalls, and conferences tied to
 * campaign lineages.
 *
 * Layout:
 *  - KPI strip: upcoming events, events this quarter, linked campaigns — all
 *    derived from the scoped event list.
 *  - Event cards grouped Upcoming (endDate >= TODAY) then Past, each showing
 *    the type chip, venue, date range, region, owner, linked campaign, and the
 *    campaign's communications scheduled inside the event window.
 *  - Per-card expand: the event's own run of show (EVT-001: time slots with an
 *    owner and a status, editable by the event roles), then the campaign's
 *    activities overlapping the event dates.
 *  - EVT-004: field roles see the events they are named on; sales roles the
 *    trade events held to meet their accounts.
 *
 * Scope: region filters directly on the event; brand and business unit filter
 * through the linked campaign. Events without a campaign cannot express
 * brand/BU and stay visible under those filters.
 */

import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  CalendarClock,
  CalendarDays,
  CalendarRange,
  ChevronDown,
  History,
  ListOrdered,
  MapPin,
  Megaphone,
  Pencil,
  Plus,
  Store,
  User,
  Users,
} from "lucide-react";

import { useLiveDB, useStoreScope, useStoreScopedDB } from "@/data/useLiveDB";
import { canEditEvent, canWriteEvents, eventsForViewer, stafferLine, type RunOfShowSlot } from "@/data/enterprise/events";
import { EventDialog, RunOfShowAgenda } from "@/components/events/EventEditing";
import { useEventStore } from "@/components/events/useEventStore";
import { Button } from "@/components/ui/button";
import { scopeLabelOf } from "@/data/enterprise/scopeLabel";
import { TODAY } from "@/data/selectors";
import { TRADE_EVENT_TYPES, type Campaign, type Event, type SeedDB } from "@/data/types";
import { useScope } from "@/lib/scope";
import { useRole } from "@/lib/rbac";
import { agencyScopeForRole } from "@/lib/agencyScope";
import { fmtDate, fmtDateShort, plural } from "@/lib/format";
import {
  communicationsInEventWindow,
  eventSendLabel,
  fmtEventRange,
  runOfShow,
} from "@/lib/eventWindow";
import { cn } from "@/lib/utils";

import { PageHeader } from "@/components/marcomm/PageHeader";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { CardHead } from "@/components/campaigns/CardHead";
import { EventsTimeline } from "@/components/events/EventsTimeline";
import { CountChip } from "@/components/platform/CountChip";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import { Card, CardContent } from "@/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { EventTypeChip } from "@/components/marcomm/EventTypeChip";
import { subjectFor } from "@/lib/restricted";

/* ------------------------------------------------------------------ */
/* Derivations                                                         */
/* ------------------------------------------------------------------ */

/** True when `isoDate` falls inside the calendar quarter containing TODAY. */
function inCurrentQuarter(isoDate: string): boolean {
  const today = new Date(`${TODAY}T00:00:00Z`);
  const qStartMonth = Math.floor(today.getUTCMonth() / 3) * 3;
  const start = Date.UTC(today.getUTCFullYear(), qStartMonth, 1);
  const end = Date.UTC(today.getUTCFullYear(), qStartMonth + 3, 1);
  const t = Date.parse(`${isoDate}T00:00:00Z`);
  return t >= start && t < end;
}

/** The events as cards, or the same events laid out on a calendar axis. */
type EventsLayout = "cards" | "timeline";

const LAYOUT_OPTIONS = [
  { value: "cards", label: "Cards" },
  { value: "timeline", label: "Timeline" },
] as const;

/**
 * "3 of 4 linked to a campaign", the summary each group's heading carries.
 * `linked` is the page's own test, so the figure counts exactly the cards
 * below it that show a campaign link.
 */
function linkedSummary(group: readonly Event[], linked: (event: Event) => boolean): string | undefined {
  if (group.length === 0) return undefined;
  return `${group.filter(linked).length} of ${group.length} linked to a campaign`;
}

/* ------------------------------------------------------------------ */
/* Event card                                                          */
/* ------------------------------------------------------------------ */

function EventCard({
  db,
  event,
  campaign,
  slots,
}: {
  db: SeedDB;
  event: Event;
  campaign?: Campaign;
  slots: readonly RunOfShowSlot[];
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const { role, userId } = useRole();
  /* EVT-001: an event role edits an event in its scope, and its run of show. */
  const actor = db.stakeholders.find((s) => s.id === userId);
  const editable = canEditEvent(role, actor, event, campaign?.brandId);
  const personName = (id: string): string => db.stakeholders.find((s) => s.id === id)?.name ?? id;
  const agendaCount = slots.filter((s) => s.eventId === event.id).length;

  const regionName =
    db.regions.find((r) => r.id === event.regionId)?.name ?? event.regionId;
  const owner = db.stakeholders.find((s) => s.id === event.ownerStakeholderId);
  const comms = communicationsInEventWindow(db, event);
  const activities = runOfShow(db, event);
  const channelName = (channelId: string): string =>
    db.channels.find((c) => c.id === channelId)?.name ?? channelId;

  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {/* The name is the card's primary cell and the way into
                  /events/:id — a real link, so it is keyboard reachable and
                  cmd-click opens a new tab. */}
              <Link
                to={`/events/${event.id}`}
                className="text-sm font-medium text-info hover:underline"
              >
                {event.name}
              </Link>
              <EventTypeChip type={event.eventType} />
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <CalendarDays className="h-3.5 w-3.5" />
                {fmtEventRange(event)}
              </span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" />
                {event.venue}
              </span>
              <span>{regionName}</span>
              {owner && (
                <span className="inline-flex items-center gap-1">
                  <User className="h-3.5 w-3.5" />
                  {owner.name}
                </span>
              )}
              {(event.staff ?? []).length > 0 && (
                <span className="inline-flex items-center gap-1" data-testid="event-staff">
                  <Users className="h-3.5 w-3.5" />
                  {(event.staff ?? []).map((s) => stafferLine(s, personName)).join(", ")}
                </span>
              )}
              {(event.accountNames ?? []).length > 0 && (
                <span className="inline-flex items-center gap-1" data-testid="event-accounts">
                  <Store className="h-3.5 w-3.5" />
                  Accounts: {(event.accountNames ?? []).join(", ")}
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {editable && (
              <Button size="sm" variant="outline" className="h-7" onClick={() => setEditing(true)}>
                <Pencil className="mr-1 h-3 w-3" aria-hidden="true" />
                Edit event
              </Button>
            )}
            {campaign ? (
              <Link
                to={`/campaigns/${campaign.id}`}
                className="text-info hover:underline"
              >
                {campaign.name}
              </Link>
            ) : (
              <span className="text-muted-foreground">No linked campaign</span>
            )}
          </div>
        </div>

        {/* Campaign communications scheduled inside the event window */}
        <div className="mt-3">
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
            Communications in event window ({comms.length})
          </div>
          {comms.length === 0 ? (
            <p className="mt-1 text-xs text-muted-foreground">
              No campaign communications scheduled during this event.
            </p>
          ) : (
            <ul className="mt-1.5 space-y-1">
              {comms.map((c) => (
                <li
                  key={c.id}
                  className="flex flex-wrap items-center gap-2 text-sm"
                >
                  <Megaphone className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0">{subjectFor(c, role)}</span>
                  <span className="text-xs text-muted-foreground">
                    {eventSendLabel(c, event)}
                  </span>
                  <StatusBadge status={c.status} />
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Run-of-show expand */}
        <Collapsible open={open} onOpenChange={setOpen} className="mt-3">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded text-xs font-medium text-info transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronDown
                className={cn(
                  "h-3.5 w-3.5 transition-transform",
                  open && "rotate-180",
                )}
              />
              Run of show ({agendaCount})
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="mt-2">
              <RunOfShowAgenda event={event} slots={slots} canEdit={editable} personName={personName} />
            </div>
            <div className="mt-3 text-[11px] uppercase tracking-wider text-muted-foreground">
              Campaign activities in the event window ({activities.length})
            </div>
            {activities.length === 0 ? (
              <p className="mt-1 text-xs text-muted-foreground">
                No campaign activities overlap this event&apos;s dates.
              </p>
            ) : (
              <ol className="mt-2 space-y-1.5 border-l pl-4">
                {activities.map((a) => (
                  <li
                    key={a.id}
                    className="flex flex-wrap items-center gap-2 text-sm"
                  >
                    <ListOrdered className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0">{a.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {channelName(a.channelId)} · {fmtDateShort(a.startDate)} –{" "}
                      {fmtDateShort(a.endDate)}
                    </span>
                    <StatusBadge status={a.status} />
                  </li>
                ))}
              </ol>
            )}
          </CollapsibleContent>
        </Collapsible>
      </CardContent>
      {editing && <EventDialog db={db} event={event} onClose={() => setEditing(false)} />}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function EventsPage() {
  /* PLAN-008: a store role sees its stores' activities and events only. */
  const db = useStoreScopedDB(useLiveDB());
  const { storeNames } = useStoreScope();
  const { brandId, businessUnitId, regionId } = useScope();
  const { role, userId } = useRole();
  const [layout, setLayout] = useState<EventsLayout>("cards");
  const [creating, setCreating] = useState(false);
  const { slots } = useEventStore();

  const campaignById = useMemo(
    () => new Map(db.campaigns.map((c) => [c.id, c])),
    [db],
  );

  // Agency users only see events tied to their assigned campaigns.
  const agencyScope = useMemo(() => agencyScopeForRole(db, role), [db, role]);

  /* Scope: region on the event itself; brand/BU via the linked campaign. */
  const events = useMemo(() => {
    /* EVT-004: a field role's events are the ones it is named on; a sales role's, the trade events with account links. */
    return eventsForViewer(db.events, role, userId ?? "")
      .filter((event) => {
        if (
          agencyScope &&
          !(
            event.campaignId !== undefined &&
            agencyScope.campaignIds.has(event.campaignId)
          )
        )
          return false;
        if (regionId && event.regionId !== regionId) return false;
        if (brandId || businessUnitId) {
          const campaign = event.campaignId
            ? campaignById.get(event.campaignId)
            : undefined;
          if (campaign) {
            if (brandId && campaign.brandId !== brandId) return false;
            if (businessUnitId && campaign.businessUnitId !== businessUnitId)
              return false;
          }
          // Events without a campaign cannot express brand/BU; keep visible.
        }
        return true;
      })
      .slice()
      .sort(
        (a, b) =>
          a.startDate.localeCompare(b.startDate, DEFAULT_LOCALE) || a.name.localeCompare(b.name, DEFAULT_LOCALE),
      );
  }, [db, campaignById, agencyScope, brandId, businessUnitId, regionId, role, userId]);

  const upcoming = events.filter((e) => e.endDate >= TODAY);
  const past = events
    .filter((e) => e.endDate < TODAY)
    .sort(
      (a, b) =>
        b.startDate.localeCompare(a.startDate, DEFAULT_LOCALE) || a.name.localeCompare(b.name, DEFAULT_LOCALE),
    );
  const eventsThisQuarter = events.filter((e) =>
    inCurrentQuarter(e.startDate),
  ).length;
  const linkedCampaignCount = new Set(
    events.flatMap((e) => (e.campaignId ? [e.campaignId] : [])),
  ).size;
  // The test each card applies before it shows a campaign link.
  const hasCampaign = (event: Event): boolean =>
    event.campaignId !== undefined && campaignById.has(event.campaignId);

  /* EVT-003: a workspace that runs trade events is described in their terms. */
  const tradeEvents = db.events.some((e) => TRADE_EVENT_TYPES.includes(e.eventType));
  const eventKinds = tradeEvents
    ? "In-store activations, sampling days and trade events"
    : "Launches, webinars, townhalls, and conferences";

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Events"
        description={storeNames.length > 0 ? `${eventKinds} at your stores. Scope: ${scopeLabelOf({ brandId, businessUnitId, regionId }, db, undefined, storeNames)}` : tradeEvents ? eventKinds : `${eventKinds} across the portfolio`}
        actions={
          canWriteEvents(role) ? (
            <Button size="sm" onClick={() => setCreating(true)}>
              <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              New event
            </Button>
          ) : undefined
        }
      />
      {creating && <EventDialog db={db} onClose={() => setCreating(false)} />}

      <div className="grid gap-3 sm:grid-cols-3">
        <KpiTile
          label="Upcoming events"
          value={upcoming.length}
          sub={`running on or after ${fmtDate(TODAY)}`}
          icon={<CalendarClock />}
          count={`${past.length} past`}
        />
        <KpiTile
          label="Events this quarter"
          value={eventsThisQuarter}
          sub="starting this calendar quarter"
          icon={<CalendarRange />}
          count={`of ${events.length} in scope`}
        />
        <KpiTile
          label="Linked campaigns"
          value={linkedCampaignCount}
          sub="distinct campaigns with an event"
          icon={<Megaphone />}
          count={`across ${plural(events.length, "event")}`}
        />
      </div>

      <p className="text-xs text-muted-foreground">
        Events also appear on the{" "}
        <Link to="/calendar" className="text-info hover:underline">
          unified calendar
        </Link>
        .
      </p>

      {events.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs tabular-nums text-muted-foreground">
            {plural(events.length, "event")} in scope, from {fmtDate(events[0].startDate)} to{" "}
            {fmtDate(events.reduce((max, e) => (e.endDate > max ? e.endDate : max), events[0].endDate))}
          </p>
          <SegmentedToggle<EventsLayout>
            label="Events layout"
            options={LAYOUT_OPTIONS}
            value={layout}
            onChange={setLayout}
          />
        </div>
      )}

      {events.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="No events in this scope"
          hint={
            agencyScope
              ? `Events are limited to those on campaigns assigned to ${agencyScope.agencyName ?? "your agency"}, and none of those campaigns has one — the top-bar filters are not what is holding this empty.`
              : "Widen the brand, business unit, or region filters in the top bar to see more events."
          }
        />
      ) : layout === "timeline" ? (
        <Card>
          <CardHead
            title="Timeline"
            description="One bar per event across its dates, banded by region. A diamond marks a send on the linked campaign dated inside the event. Select a bar to open the event."
          >
            <CountChip>
              {upcoming.length} upcoming · {past.length} past
            </CountChip>
          </CardHead>
          <CardContent className="pb-4">
            {/* Drawn from `events` and `campaignById`, the same scoped reads
                the cards use, so nothing appears here that the cards hide. */}
            <EventsTimeline
              events={events}
              today={TODAY}
              regionName={(id) => db.regions.find((r) => r.id === id)?.name ?? id}
              campaignOf={(event) =>
                event.campaignId ? campaignById.get(event.campaignId) : undefined
              }
              sendsOf={(event) => communicationsInEventWindow(db, event)}
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          <section className="space-y-3">
            <SectionHeading
              icon={<CalendarClock />}
              tone="info"
              title={`Upcoming (${upcoming.length})`}
              summary={linkedSummary(upcoming, hasCampaign)}
            />
            {upcoming.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No upcoming events in this scope.
              </p>
            ) : (
              <div className="space-y-3">
                {upcoming.map((event) => (
                  <EventCard
                    key={event.id}
                    db={db}
                    slots={slots.records}
                    event={event}
                    campaign={
                      event.campaignId
                        ? campaignById.get(event.campaignId)
                        : undefined
                    }
                  />
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <SectionHeading
              icon={<History />}
              title={`Past (${past.length})`}
              summary={linkedSummary(past, hasCampaign)}
            />
            {past.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No past events in this scope.
              </p>
            ) : (
              <div className="space-y-3">
                {past.map((event) => (
                  <EventCard
                    key={event.id}
                    db={db}
                    slots={slots.records}
                    event={event}
                    campaign={
                      event.campaignId
                        ? campaignById.get(event.campaignId)
                        : undefined
                    }
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
