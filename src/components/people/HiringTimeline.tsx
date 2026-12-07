/**
 * FR-X6.03. The hiring plan on a calendar. A role with a start date draws a bar from
 * its requisition to that date. A role with no start date yet has only one date on
 * record, so it draws a marker on its requisition day and no bar: the chart never
 * guesses when a role will be filled.
 */

import { CountChip } from "@/components/platform/CountChip";
import { GanttChart, type GanttGroup } from "@/components/platform/GanttChart";
import { ganttTone } from "@/components/platform/tones";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { disciplineName, type OpenRole } from "@/data/enterprise/people";
import { TODAY } from "@/data/selectors/campaignSelectors";
import { daysAfter } from "@/lib/demoClock";
import { plural } from "@/lib/format";
import { ROLE_TONE } from "./roleTone";
import type { PeopleEnv } from "./usePeopleEnv";

/** A week of room either side, so the first marker and the today line are not on the frame. */
const PAD_DAYS = 7;

export function HiringTimeline(props: { env: PeopleEnv; roles: readonly OpenRole[]; onOpen: (roleId: string) => void }) {
  const { env, roles, onOpen } = props;
  if (roles.length === 0) return null;

  const dated = roles.filter((r) => r.startDate !== null);
  const dates = [...roles.map((r) => r.requisitionDate), ...dated.map((r) => r.startDate as string), TODAY].sort();
  const start = daysAfter(dates[0], -PAD_DAYS);
  const end = daysAfter(dates[dates.length - 1], PAD_DAYS);

  const brandIds = [...new Set(roles.map((r) => r.brandId))];
  const groups: GanttGroup[] = brandIds.map((brandId) => {
    const own = roles.filter((r) => r.brandId === brandId);
    return {
      id: brandId,
      label: env.brandName(brandId),
      summary: plural(own.length, "role"),
      rows: own.map((role) => {
        const tone = ganttTone(ROLE_TONE[role.status]);
        return {
          id: role.id,
          label: (
            <button
              type="button"
              className="max-w-full truncate rounded-sm text-left text-info underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => onOpen(role.id)}
            >
              {role.title}
            </button>
          ),
          sub: `${disciplineName(role.disciplineId)} · ${env.personName(role.hiringManagerId)}`,
          bars: role.startDate
            ? [{
                id: role.id,
                start: role.requisitionDate,
                end: role.startDate,
                label: role.status,
                tone,
                detail: `${role.title}, requisition to start date`,
                onSelect: () => onOpen(role.id),
              }]
            : [],
          milestones: role.startDate
            ? []
            : [{ id: `${role.id}-requisition`, date: role.requisitionDate, label: `${role.title}: requisition raised, ${role.status}, no start date yet`, tone }],
        };
      }),
    };
  });

  return (
    <Card data-testid="hiring-timeline">
      <CardHeading
        title="Hiring timeline"
        description="Each role from its requisition to its start date. A role with no start date yet shows a marker on the day it was raised. Click a role or its bar to open it."
        right={
          <>
            <CountChip className="shrink-0">
              {dated.length} of {plural(roles.length, "role")} with a start date
            </CountChip>
          </>
        }
      />
      <CardContent className="pb-4">
        <GanttChart
          label="Hiring timeline"
          rowHeader="Role"
          start={start}
          end={end}
          groups={groups}
          /* Sourcing, interviewing, offer and a set start date share one tone, so they share one entry. */
          legend={[
            { label: "Requisition, waiting on HR", tone: ganttTone(ROLE_TONE.Requisition) },
            { label: "Approved", tone: ganttTone(ROLE_TONE.Approved) },
            { label: "Sourcing through start date set", tone: ganttTone(ROLE_TONE.Sourcing) },
          ]}
        />
      </CardContent>
    </Card>
  );
}
