/**
 * Calendar selectors — unified calendar entries and audience conflict
 * detection (BLUEPRINT.md Part 5, module 10).
 *
 * A conflict is a day on which 2+ CampaignActivities or Communications
 * target the same Audience. Activities target the audiences of their
 * linked Communications across their whole date window; a Communication
 * targets its audience on its scheduled day. A Communication never
 * conflicts with its own parent activity — collisions require items
 * from independent lineages.
 */

import type { CampaignActivity, ChannelKind, Communication, SeedDB } from '../types';
import { campaignsInScope, type Scope } from './campaignSelectors';
import { DEFAULT_LOCALE } from "@/lib/i18n";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Date part of an ISO timestamp ('2026-08-13T08:00:00Z' → '2026-08-13'). */
export function isoDateOf(timestamp: string): string {
  return timestamp.slice(0, 10);
}

/** Every ISO date from start to end inclusive. */
function eachDay(rangeStart: string, rangeEnd: string): string[] {
  const days: string[] = [];
  for (let t = Date.parse(rangeStart); t <= Date.parse(rangeEnd); t += DAY_MS) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  return days;
}

/* ------------------------------------------------------------------ */
/* Calendar entries                                                    */
/* ------------------------------------------------------------------ */

/** In-scope activities whose window overlaps [rangeStart, rangeEnd] (inclusive). */
export function activitiesInRange(
  db: SeedDB,
  scope: Scope,
  rangeStart: string,
  rangeEnd: string,
): CampaignActivity[] {
  const campaignIds = new Set(campaignsInScope(db, scope).map((c) => c.id));
  return db.campaignActivities
    .filter(
      (a) =>
        campaignIds.has(a.campaignId) && a.startDate <= rangeEnd && a.endDate >= rangeStart,
    )
    .sort((a, b) => a.startDate.localeCompare(b.startDate, DEFAULT_LOCALE));
}

/**
 * Scheduled communications landing inside [rangeStart, rangeEnd].
 * Comms tied to an activity follow that activity's campaign scope;
 * comms without one (corporate/internal sends) are org-wide and
 * visible in every scope.
 */
export function communicationsInRange(
  db: SeedDB,
  scope: Scope,
  rangeStart: string,
  rangeEnd: string,
): Communication[] {
  const campaignIds = new Set(campaignsInScope(db, scope).map((c) => c.id));
  const campaignOfActivity = new Map(db.campaignActivities.map((a) => [a.id, a.campaignId]));
  return db.communications
    .filter((c) => {
      if (!c.scheduledAt) return false;
      const day = isoDateOf(c.scheduledAt);
      if (day < rangeStart || day > rangeEnd) return false;
      if (!c.campaignActivityId) return true;
      const campaignId = campaignOfActivity.get(c.campaignActivityId);
      return campaignId !== undefined && campaignIds.has(campaignId);
    })
    .sort((a, b) => (a.scheduledAt ?? '').localeCompare(b.scheduledAt ?? '', DEFAULT_LOCALE));
}

/**
 * Channel kind a communication ships through: its first ChannelExecution's
 * channel, else its parent activity's channel, else null.
 */
export function communicationChannelKind(
  db: SeedDB,
  communicationId: string,
): ChannelKind | null {
  const kindOf = (channelId: string): ChannelKind | null =>
    db.channels.find((c) => c.id === channelId)?.channelKind ?? null;

  const execution = db.channelExecutions.find((x) => x.communicationId === communicationId);
  if (execution) return kindOf(execution.channelId);

  const comm = db.communications.find((c) => c.id === communicationId);
  if (comm?.campaignActivityId) {
    const activity = db.campaignActivities.find((a) => a.id === comm.campaignActivityId);
    if (activity) return kindOf(activity.channelId);
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Press embargoes (CAL-006)                                           */
/* ------------------------------------------------------------------ */

/** Short names for the zones releases are announced in; others fall back to Intl's. */
const ZONE_SHORT: Record<string, string> = {
  'America/New_York': 'ET',
  'Asia/Kolkata': 'IST',
  'America/Sao_Paulo': 'BRT',
  UTC: 'UTC',
};

export interface PressEmbargo {
  contentId: string;
  title: string;
  brandId: string;
  /** The lift time, ISO UTC. */
  at: string;
  /** The day the embargo lifts in its own zone, YYYY-MM-DD. */
  day: string;
  /** "Oct 27, 09:00 ET". */
  when: string;
  /** "Embargo lifts Oct 27, 09:00 ET: Hearth Tea statement on label questions". */
  label: string;
}

/** A press release's embargo as the calendar states it, or null when it has none. */
export function pressEmbargoOf(content: {
  id: string;
  title: string;
  brandId: string;
  embargoAt?: string;
  embargoTimeZone?: string;
}): PressEmbargo | null {
  if (!content.embargoAt) return null;
  const timeZone = content.embargoTimeZone ?? 'UTC';
  const date = new Date(content.embargoAt);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const part = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const day = `${part('year')}-${part('month')}-${part('day')}`;
  const dayLabel = new Intl.DateTimeFormat(DEFAULT_LOCALE, { timeZone, month: 'short', day: 'numeric' }).format(date);
  const time = new Intl.DateTimeFormat(DEFAULT_LOCALE, {
    timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(date);
  const zone =
    ZONE_SHORT[timeZone] ??
    new Intl.DateTimeFormat(DEFAULT_LOCALE, { timeZone, timeZoneName: 'short' })
      .formatToParts(date)
      .find((p) => p.type === 'timeZoneName')?.value ??
    timeZone;
  const when = `${dayLabel}, ${time} ${zone}`;
  return {
    contentId: content.id,
    title: content.title,
    brandId: content.brandId,
    at: content.embargoAt,
    day,
    when,
    label: `Embargo lifts ${when}: ${content.title}`,
  };
}

/**
 * Press releases whose embargo lifts inside [rangeStart, rangeEnd], on the day it lifts in
 * the release's own zone. A release on a campaign follows that campaign's scope; a brand
 * statement with no campaign follows the brand in scope.
 */
export function embargoesInRange(
  db: SeedDB,
  scope: Scope,
  rangeStart: string,
  rangeEnd: string,
): PressEmbargo[] {
  const campaignIds = new Set(campaignsInScope(db, scope).map((c) => c.id));
  const brandIds = new Set(db.brands.map((b) => b.id));
  return db.contents
    .filter((c) => {
      if (c.contentType !== 'PR' || !c.embargoAt) return false;
      if (c.campaignId) return campaignIds.has(c.campaignId);
      if (scope.brandId) return c.brandId === scope.brandId;
      return brandIds.has(c.brandId);
    })
    .map(pressEmbargoOf)
    .filter((e): e is PressEmbargo => e !== null && e.day >= rangeStart && e.day <= rangeEnd)
    .sort((a, b) => a.at.localeCompare(b.at, DEFAULT_LOCALE));
}

/* ------------------------------------------------------------------ */
/* Conflict detection                                                  */
/* ------------------------------------------------------------------ */

export interface ConflictItem {
  entity: 'CampaignActivity' | 'Communication';
  id: string;
  /** Activity name or communication subject. */
  label: string;
}

export interface AudienceConflict {
  audienceId: string;
  /**
   * Distinct colliding items across the run, first-seen order. CAL-005: an activity and
   * the sends it carries are one item, listed once under the activity's name.
   */
  items: ConflictItem[];
  /** Consecutive conflict days within the queried range, ascending. */
  days: string[];
  startDay: string;
  endDay: string;
}

/**
 * Audience collisions inside [rangeStart, rangeEnd], grouped per audience
 * into runs of consecutive conflict days with their colliding items.
 *
 * CAL-005, XC-003: `db` is the reader's own view, so an audience outside their regions
 * is not in it and has no conflict to show; each activity is listed once.
 */
export function audienceConflicts(
  db: SeedDB,
  scope: Scope,
  rangeStart: string,
  rangeEnd: string,
): AudienceConflict[] {
  const activities = activitiesInRange(db, scope, rangeStart, rangeEnd);
  const comms = communicationsInRange(db, scope, rangeStart, rangeEnd);

  // Only audiences the reader can see: an India role reads India conflicts.
  const visibleAudiences = new Set(db.audiences.map((a) => a.id));

  // Structural link: an activity targets the audiences of all its comms.
  const activityAudiences = new Map<string, Set<string>>();
  for (const c of db.communications) {
    if (!c.campaignActivityId) continue;
    const set = activityAudiences.get(c.campaignActivityId) ?? new Set<string>();
    set.add(c.audienceId);
    activityAudiences.set(c.campaignActivityId, set);
  }

  // day → audienceId → items targeting that audience that day, with the
  // lineage key used to ignore comm-vs-own-parent-activity pairs.
  type Hit = ConflictItem & { lineage: string };
  const conflictsByAudience = new Map<string, Map<string, Hit[]>>();

  for (const day of eachDay(rangeStart, rangeEnd)) {
    const byAudience = new Map<string, Hit[]>();
    const add = (audienceId: string, hit: Hit): void => {
      if (!visibleAudiences.has(audienceId)) return;
      const hits = byAudience.get(audienceId) ?? [];
      hits.push(hit);
      byAudience.set(audienceId, hits);
    };

    for (const a of activities) {
      if (a.startDate > day || a.endDate < day) continue;
      for (const audienceId of activityAudiences.get(a.id) ?? []) {
        add(audienceId, { entity: 'CampaignActivity', id: a.id, label: a.name, lineage: a.id });
      }
    }
    for (const c of comms) {
      if (isoDateOf(c.scheduledAt ?? '') !== day) continue;
      add(c.audienceId, {
        entity: 'Communication',
        id: c.id,
        label: c.subject,
        lineage: c.campaignActivityId ?? `comm:${c.id}`,
      });
    }

    for (const [audienceId, hits] of byAudience) {
      const lineages = new Set(hits.map((h) => h.lineage));
      if (lineages.size < 2) continue;
      const perDay = conflictsByAudience.get(audienceId) ?? new Map<string, Hit[]>();
      perDay.set(day, hits);
      conflictsByAudience.set(audienceId, perDay);
    }
  }

  // Compress each audience's conflict days into consecutive runs,
  // unioning the colliding items across the run.
  const runs: AudienceConflict[] = [];
  for (const [audienceId, perDay] of conflictsByAudience) {
    const days = [...perDay.keys()].sort();
    let run: string[] = [];
    const flush = (): void => {
      if (run.length === 0) return;
      const items: ConflictItem[] = [];
      const seen = new Set<string>();
      for (const day of run) {
        // Activities are added before sends, so an activity names its own lineage.
        for (const { entity, id, label, lineage } of perDay.get(day) ?? []) {
          if (seen.has(lineage)) continue;
          seen.add(lineage);
          items.push({ entity, id, label });
        }
      }
      runs.push({
        audienceId,
        items,
        days: [...run],
        startDay: run[0],
        endDay: run[run.length - 1],
      });
      run = [];
    };
    for (const day of days) {
      if (run.length > 0 && Date.parse(day) - Date.parse(run[run.length - 1]) !== DAY_MS) {
        flush();
      }
      run.push(day);
    }
    flush();
  }

  return runs.sort(
    (a, b) => a.startDay.localeCompare(b.startDay, DEFAULT_LOCALE) || a.audienceId.localeCompare(b.audienceId, DEFAULT_LOCALE),
  );
}
