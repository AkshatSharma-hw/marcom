/** FR-7.4.05. Reach, engagement rate, response time and top posts, by channel. */

import { useMemo, useState } from "react";
import { BarChart3 } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { CountChip } from "@/components/platform/CountChip";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { LISTENING_WINDOW_DAYS, PERIOD_DAYS, fmtMinutes, fmtShare } from "@/data/enterprise/listening";
import {
  canSetWorkingHours, engagementReport, reportTiles, topPostsByChannel, workingHoursLabel,
  type ChannelReportRow,
} from "@/data/enterprise/social";
import { fmtCompact, fmtDateShort, plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import type { SocialEnv } from "./useSocialEnv";

const minutesText = (minutes: number | null): string => (minutes === null ? "No replies" : fmtMinutes(minutes));

export function ReportTab({ env, onOpenCalendar }: { env: SocialEnv; onOpenCalendar: () => void }) {
  const [days, setDays] = useState(LISTENING_WINDOW_DAYS);
  const { hours, modelOf, scopedAccounts } = env;

  const report = useMemo(
    () => engagementReport(env.scopedPosts, env.scopedInbox, hours, days),
    [env.scopedPosts, env.scopedInbox, hours, days],
  );
  const top = useMemo(() => topPostsByChannel(env.scopedPosts, days), [env.scopedPosts, days]);
  const models = useMemo(
    () => [...new Set(scopedAccounts.map((a) => modelOf(a.brandId)))],
    [scopedAccounts, modelOf],
  );
  const tiles = reportTiles(report, models, hours);

  const columns: Column<ChannelReportRow>[] = [
    { key: "channel", label: "Channel", cell: (r) => r.channel, sort: (r) => r.channel, csv: (r) => r.channel },
    { key: "unit", label: "Unit", cell: (r) => `Per ${r.unit}`, csv: (r) => r.unit },
    { key: "posts", label: "Posts", cell: (r) => r.posts, sort: (r) => r.posts, csv: (r) => r.posts, right: true },
    { key: "reach", label: "Reach", cell: (r) => fmtCompact(r.reach), sort: (r) => r.reach, csv: (r) => r.reach, right: true },
    { key: "engagements", label: "Engagements", cell: (r) => fmtCompact(r.engagements), sort: (r) => r.engagements, csv: (r) => r.engagements, right: true },
    { key: "rate", label: "Engagement rate", cell: (r) => fmtShare(r.engagementRate), sort: (r) => r.engagementRate, csv: (r) => fmtShare(r.engagementRate), right: true },
    { key: "response", label: "Response time", cell: (r) => minutesText(r.response.averageMinutes), sort: (r) => r.response.averageMinutes ?? -1, csv: (r) => minutesText(r.response.averageMinutes), right: true },
    { key: "counted", label: "Messages counted", cell: (r) => r.response.counted, sort: (r) => r.response.counted, csv: (r) => r.response.counted, right: true },
    { key: "excluded", label: "Left out", cell: (r) => r.response.excluded, sort: (r) => r.response.excluded, csv: (r) => r.response.excluded, right: true },
  ];

  if (report.rows.length === 0) {
    return (
      <EmptyState
        icon={BarChart3}
        title="Nothing to report in this scope"
        hint="The report reads published posts and answered messages for the accounts in the active scope."
        action={{ label: "Back to the calendar", onClick: onOpenCalendar }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4 rounded-md border p-3">
        <Select value={String(days)} onValueChange={(value) => setDays(Number(value))}>
          <SelectTrigger className="h-8 w-40" aria-label="Period"><SelectValue /></SelectTrigger>
          <SelectContent>
            {PERIOD_DAYS.map((d) => <SelectItem key={d} value={String(d)}>Last {d} days</SelectItem>)}
          </SelectContent>
        </Select>
        <div className="flex items-center gap-2">
          <Switch
            id="exclude-out-of-hours"
            checked={hours.excludeOutOfHours}
            disabled={!canSetWorkingHours(env.role)}
            onCheckedChange={(on) => env.workingHours.updateIn(hours.id, { excludeOutOfHours: on })}
          />
          <Label htmlFor="exclude-out-of-hours">Leave out messages received outside working hours</Label>
        </div>
        <span className="text-xs text-muted-foreground">{workingHoursLabel(hours)}</span>
        <ExternalDataLabel feed="m7.4-social-engagement" />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {tiles.map((tile) => <GovernedKpiTile key={tile.name} {...tile} />)}
      </div>
      <p className="text-xs text-muted-foreground" data-testid="response-basis">
        Response time counts {plural(report.response.counted, "answered message")}.{" "}
        {hours.excludeOutOfHours
          ? `${plural(report.response.excluded, "message")} received outside working hours ${report.response.excluded === 1 ? "is" : "are"} left out.`
          : "Messages received outside working hours are included."}
      </p>

      <DataList
        id="social-report"
        rows={report.rows}
        columns={columns}
        text={(r) => r.channel}
        empty={null}
      />

      <div className="grid gap-3 md:grid-cols-2">
        {top.map(({ channel, posts }) => (
          <Card key={channel.id} data-testid="top-posts" data-channel={channel.id}>
            <CardHeading
              title={<>Top posts, {channel.label.toLowerCase()}</>}
              description="Published posts ranked by engagements. Simulated figures."
              right={
                <>
                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                    <ExternalDataLabel feed="m7.4-social-engagement" compact />
                    <CountChip>last {days} days</CountChip>
                  </div>
                </>
              }
              className="pb-2"
            />
            <CardContent>
              <ol className="space-y-2 text-sm">
                {posts.map((post) => (
                  <li key={post.id} className="space-y-0.5">
                    <p className="line-clamp-2" dir="auto">{post.copy}</p>
                    <p className="text-xs text-muted-foreground">
                      {env.brandName(post.brandId)}, {fmtDateShort(post.scheduledAt)}, {post.reach.toLocaleString(DEFAULT_LOCALE)} reach,{" "}
                      {post.engagements.toLocaleString(DEFAULT_LOCALE)} engagements
                    </p>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
