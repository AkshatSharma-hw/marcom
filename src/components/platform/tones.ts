/**
 * One status, one colour, on every surface.
 *
 * The state taxonomy lives in StatusBadge. A timeline bar or a section heading
 * that picked its own colour for "In flight" would eventually disagree with the
 * pill beside it, so both take their tone from the same lookup.
 */

import { statusTone } from "@/components/marcomm/StatusBadge";
import type { GanttTone } from "./GanttChart";
import type { SectionTone } from "./SectionHeading";
import type { FilterTone } from "./StatusFilterCards";

/** The timeline tone for a record's status, matching its status pill. */
export function ganttTone(status: string, entity?: string): GanttTone {
  const tone = statusTone(status, entity);
  return tone === "muted" ? "neutral" : tone;
}

/**
 * The filter-card tone for a status, matching its status pill. A status the
 * taxonomy draws in the information colour ("In progress", "Scheduled") keeps
 * it here, so the card over a list agrees with the pills in its rows.
 */
export function filterTone(status: string, entity?: string): FilterTone {
  const tone = statusTone(status, entity);
  return tone === "muted" ? "neutral" : tone;
}

/** The section-heading tone for a status, matching its status pill. */
export function sectionTone(status: string, entity?: string): SectionTone {
  const tone = statusTone(status, entity);
  return tone === "muted" ? "neutral" : tone;
}
