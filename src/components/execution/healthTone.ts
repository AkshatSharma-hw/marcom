/**
 * How a campaign's health is coloured, in one place for the badge, the status
 * cards and the timeline.
 *
 * Late is not broken: a missed milestone waits on a person, so the taxonomy keeps it
 * amber. The clock and the label are what tell it apart from at risk.
 */

import { filterTone } from "@/components/platform/tones";
import type { FilterTone } from "@/components/platform/StatusFilterCards";
import type { HealthStatus } from "@/data/enterprise/execution";

/** The status word each health status borrows its colour from. */
export const HEALTH_TONE: Record<HealthStatus, string> = { "On track": "On track", "At risk": "At risk", Late: "At risk" };

/** The status-card tone for a health status, matching its badge. */
export const healthFilterTone = (status: HealthStatus): FilterTone => filterTone(HEALTH_TONE[status]);
