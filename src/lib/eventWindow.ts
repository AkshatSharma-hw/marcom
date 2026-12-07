/**
 * Event-window derivations, shared by the `/events` list and the `/events/:id`
 * record page.
 *
 * Both surfaces answer the same two questions — what is scheduled inside the
 * event's dates, and which campaign activities overlap it — and a second
 * implementation of a date-window overlap is exactly the kind of thing that
 * quietly drifts. Pure functions over `SeedDB`, so they live outside the
 * component modules that consume them.
 */

import type { CampaignActivity, Communication, Event, SeedDB } from "@/data/types";
import { fmtDate, fmtDateShort } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";

/** 'Sep 1, 2026' for single-day events, 'Sep 1 – Sep 3, 2026' otherwise. */
export function fmtEventRange(event: Event): string {
  if (event.startDate === event.endDate) return fmtDate(event.startDate);
  return `${fmtDateShort(event.startDate)} – ${fmtDate(event.endDate)}`;
}

const scheduledInside = (c: Pick<Communication, "scheduledAt">, event: Event): boolean => {
  const day = (c.scheduledAt ?? "").slice(0, 10);
  return day !== "" && day >= event.startDate && day <= event.endDate;
};

/**
 * The linked campaign's communications that land inside the event window: one scheduled
 * inside it, or (EVT-002) a live series whose activity keeps sending across the event's
 * dates, such as an email or social series that runs all season.
 */
export function communicationsInEventWindow(db: SeedDB, event: Event): Communication[] {
  if (!event.campaignId) return [];
  const activities = new Map(
    db.campaignActivities
      .filter((a) => a.campaignId === event.campaignId)
      .map((a) => [a.id, a]),
  );
  return db.communications
    .filter((c) => {
      const activity = c.campaignActivityId ? activities.get(c.campaignActivityId) : undefined;
      if (!activity) return false;
      if (scheduledInside(c, event)) return true;
      return c.status === "Live" && activity.startDate <= event.endDate && activity.endDate >= event.startDate;
    })
    .sort((a, b) => (a.scheduledAt ?? "").localeCompare(b.scheduledAt ?? "", DEFAULT_LOCALE));
}

/** EVT-002. When a send lands in the window: its scheduled date, or the event days for a live series. */
export function eventSendLabel(c: Pick<Communication, "scheduledAt">, event: Event): string {
  return scheduledInside(c, event) ? fmtDate(c.scheduledAt ?? "") : `Live series, sending ${fmtEventRange(event)}`;
}

/**
 * The linked campaign's activities whose window overlaps the event dates.
 *
 * This is a DATE OVERLAP, not an agenda — no record in the model holds a
 * running order, and nothing here invents one.
 */
export function runOfShow(db: SeedDB, event: Event): CampaignActivity[] {
  if (!event.campaignId) return [];
  return db.campaignActivities
    .filter(
      (a) =>
        a.campaignId === event.campaignId &&
        a.startDate <= event.endDate &&
        a.endDate >= event.startDate,
    )
    .sort(
      (a, b) =>
        a.startDate.localeCompare(b.startDate, DEFAULT_LOCALE) ||
        a.name.localeCompare(b.name, DEFAULT_LOCALE),
    );
}
