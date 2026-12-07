/**
 * The events list as a timeline: one bar per event across its dates, banded by
 * region, with a diamond where the linked campaign has a send dated inside the
 * event.
 *
 * It is handed the list the page has already scoped, and resolves each
 * campaign through the page's own lookup, so the agency scope and the top-bar
 * scope hold here without being restated.
 *
 * An event has no status field, so a bar cannot take a status colour. It takes
 * the split the page already groups by instead: an upcoming event is drawn as
 * scheduled work, a past one as inert.
 */

import { Link } from "react-router-dom";

import { GanttChart, type GanttGroup, type GanttLegendItem } from "@/components/platform/GanttChart";
import { ganttTone } from "@/components/platform/tones";
import type { Campaign, Communication, Event } from "@/data/types";
import { plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";

/** Upcoming borrows the colour of scheduled work; past stays grey. */
const UPCOMING_TONE = ganttTone("Scheduled");
const PAST_TONE = "neutral" as const;

export function EventsTimeline({
  events,
  today,
  regionName,
  campaignOf,
  sendsOf,
}: {
  /** Already scoped by the page. */
  events: readonly Event[];
  /** The demo clock, which splits upcoming from past. */
  today: string;
  regionName: (regionId: string) => string;
  campaignOf: (event: Event) => Campaign | undefined;
  /** The linked campaign's communications dated inside the event. */
  sendsOf: (event: Event) => readonly Communication[];
}) {
  if (events.length === 0) return null;

  // ISO dates order as plain strings, so the window needs no date parsing.
  const start = events.reduce((min, e) => (e.startDate < min ? e.startDate : min), events[0].startDate);
  const end = events.reduce((max, e) => (e.endDate > max ? e.endDate : max), events[0].endDate);

  const byRegion = new Map<string, Event[]>();
  for (const event of events) byRegion.set(event.regionId, [...(byRegion.get(event.regionId) ?? []), event]);

  // The name is resolved before the sort, so the comparison reads two plain values.
  const groups: GanttGroup[] = [...byRegion.entries()]
    .map(([regionId, items]) => ({ regionId, items, name: regionName(regionId) }))
    .sort((a, b) => a.name.localeCompare(b.name, DEFAULT_LOCALE))
    .map(({ regionId, items, name }) => ({
      id: regionId,
      label: name,
      summary: plural(items.length, "event"),
      rows: [...items]
        .sort((a, b) => a.startDate.localeCompare(b.startDate, DEFAULT_LOCALE) || a.name.localeCompare(b.name, DEFAULT_LOCALE))
        .map((event) => {
          const upcoming = event.endDate >= today;
          const campaign = campaignOf(event);
          return {
            id: event.id,
            // A one-day event is a sliver of a bar on a year-long axis, so the name is a link too.
            label: (
              <Link to={`/events/${event.id}`} className="text-info hover:underline">
                {event.name}
              </Link>
            ),
            sub: `${event.eventType} · ${event.venue}`,
            bars: [
              {
                id: event.id,
                start: event.startDate,
                end: event.endDate,
                label: event.name,
                tone: upcoming ? UPCOMING_TONE : PAST_TONE,
                detail: `${upcoming ? "Upcoming" : "Past"} · ${campaign ? campaign.name : "No linked campaign"}`,
                href: `/events/${event.id}`,
              },
            ],
            // The send's date and status only. Its subject stays on the card.
            milestones: sendsOf(event).map((c) => ({
              id: c.id,
              date: c.scheduledAt ?? event.startDate,
              label: `Send (${c.status})`,
            })),
          };
        }),
    }));

  const legend: GanttLegendItem[] = [
    ...(events.some((e) => e.endDate >= today) ? [{ label: "Upcoming", tone: UPCOMING_TONE }] : []),
    ...(events.some((e) => e.endDate < today) ? [{ label: "Past", tone: PAST_TONE }] : []),
  ];

  return (
    <GanttChart
      label="Events timeline"
      rowHeader="Event"
      start={start}
      end={end}
      groups={groups}
      legend={legend}
    />
  );
}
