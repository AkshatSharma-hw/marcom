/** FR-7.4.01. Month and week grids and a list, all moving posts through one gate. */

import { useMemo, useRef, useState, type DragEvent } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";

import { FilteredEmpty } from "@/components/automation/detailKit";
import { filterTone } from "@/components/platform/tones";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { GanttChart, type GanttGroup } from "@/components/platform/GanttChart";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { ganttTone } from "@/components/platform/tones";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  SOCIAL_CHANNELS, byTime, canEditCalendar, channelOf, dayOf, disclosureLabel, filterByChannel, kindLabel, monthDays,
  managesSlot, movedToDay, postStatusLabel, postsOnDay, prohibitedWordingFlag, reschedule, shiftAnchor, timeOf, weekDays,
  type CalendarView, type PostStatus, type SocialPost,
} from "@/data/enterprise/social";
import { TODAY } from "@/data/selectors/campaignSelectors";
import { fmtDateShort, fmtStamp, plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { PostDialog } from "./PostDialog";
import { mediaOf } from "./media";
import { MediaThumbs } from "./PostMedia";
import { PostStatusBadge, ReviewBadge, WordingFlag } from "./shared";
import type { SocialEnv } from "./useSocialEnv";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTH_CHIP_LIMIT = 3;

/* The timeline is a fourth way to look at the same posts, so it is local to this tab. */
type View = CalendarView | "timeline";
const STATUSES: readonly PostStatus[] = ["Draft", "Scheduled", "Published", "Held"];
type StatusFilter = "all" | PostStatus;

const SNIPPET_LENGTH = 60;
const snippet = (copy: string): string => {
  const letters = [...copy];
  return letters.length > SNIPPET_LENGTH ? `${letters.slice(0, SNIPPET_LENGTH).join("")}...` : copy;
};

const STATUS_EDGE: Record<SocialPost["status"], string> = {
  Draft: "border-l-muted-foreground",
  Scheduled: "border-l-primary",
  Published: "border-l-success",
  Held: "border-l-warning",
};

interface PostChipProps {
  env: SocialEnv;
  post: SocialPost;
  movable: boolean;
  onOpen: (postId: string) => void;
  onDragStart: (event: DragEvent, postId: string) => void;
}

function PostChip({ env, post, movable, onOpen, onDragStart }: PostChipProps) {
  const channel = channelOf(post.channelId);
  const brand = env.brandName(post.brandId);
  const hint = movable ? "Press Enter to reschedule." : "Press Enter for details.";
  /* SOC-005: a draft holding blocked wording is marked on the calendar too. */
  const flag = prohibitedWordingFlag(post, env.rules.records);
  return (
    <button
      type="button"
      draggable={movable}
      onDragStart={(event) => onDragStart(event, post.id)}
      onClick={() => onOpen(post.id)}
      data-testid="calendar-post"
      data-post-id={post.id}
      aria-label={`${brand}, ${channel.label}, ${fmtStamp(post.scheduledAt)} UTC, ${post.status}.${flag ? ` ${flag}.` : ""} ${hint}`}
      className={cn(
        "block w-full truncate rounded border border-l-2 bg-card px-1.5 py-0.5 text-left text-xs transition-colors hover:bg-muted",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        STATUS_EDGE[post.status],
        movable && "cursor-grab",
      )}
    >
      <span className="tabular-nums text-muted-foreground">{timeOf(post.scheduledAt)}</span> {channel.short}
      {!env.scope.brandId && <span className="text-muted-foreground"> {brand}</span>}
      {flag && <span className="text-destructive"> Prohibited wording</span>}
    </button>
  );
}

export function CalendarTab({ env, onEdit }: { env: SocialEnv; onEdit: (postId: string) => void }) {
  const [view, setView] = useState<View>("month");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [anchor, setAnchor] = useState(TODAY);
  const [channels, setChannels] = useState<string[]>([]);
  const [openId, setOpenId] = useState("");
  const [overDay, setOverDay] = useState("");
  const [blocked, setBlocked] = useState("");
  const dragged = useRef("");

  const offered = useMemo(() => {
    const present = new Set(env.scopedAccounts.map((a) => a.channelId));
    return SOCIAL_CHANNELS.filter((c) => present.has(c.id));
  }, [env.scopedAccounts]);
  const onChannels = useMemo(() => filterByChannel(env.scopedPosts, channels), [env.scopedPosts, channels]);
  const shown = useMemo(() => (status === "all" ? onChannels : onChannels.filter((p) => p.status === status)), [onChannels, status]);
  const days = useMemo(() => (view === "week" ? weekDays(anchor) : monthDays(anchor)), [view, anchor]);
  /* The timeline pages by month, as the month grid does. */
  const step: CalendarView = view === "week" ? "week" : "month";
  const open = env.posts.records.find((p) => p.id === openId);

  const movable = (post: SocialPost) => (post.status !== "Published" && canEditCalendar(env.actor, post.brandId)) || managesSlot(post, env.actor);

  const moveTo = (postId: string, day: string) => {
    const post = env.posts.records.find((p) => p.id === postId);
    if (!post || dayOf(post.scheduledAt) === day || !movable(post)) return;
    const result = reschedule(post, movedToDay(post.scheduledAt, day), env.assets.records);
    if (result.ok === false) {
      setBlocked(result.message);
      toast.error(result.message);
      return;
    }
    setBlocked("");
    env.posts.updateIn(post.id, { scheduledAt: result.scheduledAt });
    toast.success(`Moved to ${fmtStamp(result.scheduledAt)} UTC. Simulated: nothing is posted.`);
  };

  const startDrag = (event: DragEvent, postId: string) => {
    dragged.current = postId;
    event.dataTransfer?.setData("text/plain", postId);
  };
  const drop = (event: DragEvent, day: string) => {
    event.preventDefault();
    const postId = event.dataTransfer?.getData("text/plain") || dragged.current;
    dragged.current = "";
    setOverDay("");
    if (postId) moveTo(postId, day);
  };

  const toggleChannel = (id: string) =>
    setChannels((current) => (current.includes(id) ? current.filter((c) => c !== id) : [...current, id]));

  const title = view === "week"
    ? `${fmtDateShort(days[0])} to ${fmtDateShort(days[6])}`
    : new Date(`${anchor}T00:00:00Z`).toLocaleDateString(DEFAULT_LOCALE, { month: "long", year: "numeric", timeZone: "UTC" });

  /* The anchor's month, first day to last, for the timeline's axis. */
  const monthStart = `${anchor.slice(0, 7)}-01`;
  const monthEnd = new Date(Date.UTC(Number(anchor.slice(0, 4)), Number(anchor.slice(5, 7)), 0)).toISOString().slice(0, 10);

  /* One row per account under its channel, a mark on each day a post goes out.
     Built from the list the grids already show, so scope, the agency's assigned
     campaigns and both filters hold here without being restated. */
  const timelineGroups = (): GanttGroup[] => {
    const inMonth = shown.filter((p) => dayOf(p.scheduledAt) >= monthStart && dayOf(p.scheduledAt) <= monthEnd);
    return SOCIAL_CHANNELS.flatMap((channel): GanttGroup[] => {
      const posts = inMonth.filter((p) => p.channelId === channel.id);
      if (posts.length === 0) return [];
      return [{
        id: channel.id,
        label: channel.label,
        summary: plural(posts.length, "post"),
        rows: [...new Set(posts.map((p) => p.accountId))].map((accountId) => {
          const mine = byTime(posts.filter((p) => p.accountId === accountId));
          return {
            id: accountId,
            label: env.accounts.records.find((a) => a.id === accountId)?.handle ?? accountId,
            sub: env.brandName(mine[0].brandId),
            bars: [],
            milestones: mine.map((p) => ({
              id: p.id,
              date: p.scheduledAt,
              label: `${timeOf(p.scheduledAt)} UTC, ${p.status}: ${snippet(p.copy)}`,
              tone: ganttTone(p.status),
            })),
          };
        }),
      }];
    });
  };

  const columns: Column<SocialPost>[] = [
    { key: "when", label: "Scheduled, UTC", cell: (p) => fmtStamp(p.scheduledAt), sort: (p) => p.scheduledAt, csv: (p) => p.scheduledAt },
    { key: "brand", label: "Brand", cell: (p) => env.brandName(p.brandId), sort: (p) => env.brandName(p.brandId), csv: (p) => env.brandName(p.brandId) },
    { key: "channel", label: "Channel", cell: (p) => channelOf(p.channelId).label, sort: (p) => channelOf(p.channelId).label, csv: (p) => channelOf(p.channelId).label },
    { key: "copy", label: "Copy", cell: (p) => <span className="line-clamp-2 max-w-sm" dir="auto">{p.copy}</span>, csv: (p) => p.copy },
    { key: "media", label: "Media", cell: (p) => <MediaThumbs media={mediaOf(p.assetIds, env.assets.records)} />, sort: (p) => p.assetIds.length },
    { key: "kind", label: "Kind", cell: (p) => kindLabel(p.kind), sort: (p) => p.kind, csv: (p) => kindLabel(p.kind) },
    { key: "tag", label: "Disclosure tag", cell: (p) => (p.disclosureTag ? disclosureLabel(p.disclosureTag) : "None"), csv: (p) => disclosureLabel(p.disclosureTag) },
    { key: "review", label: "Disclosure review", cell: (p) => <ReviewBadge review={p.disclosureReview} />, csv: (p) => p.disclosureReview },
    { key: "status", label: "Status", cell: (p) => (
      <span className="flex flex-wrap gap-1">
        <PostStatusBadge status={p.status} label={postStatusLabel(p, env.freeze)} />
        <WordingFlag post={p} rules={env.rules.records} />
      </span>
    ), sort: (p) => p.status, csv: (p) => postStatusLabel(p, env.freeze) },
    { key: "open", label: "Open", cell: (p) => <Button size="sm" variant="outline" onClick={() => setOpenId(p.id)}>{movable(p) ? "Reschedule" : "View"}</Button> },
  ];

  if (env.scopedPosts.length === 0) {
    return (
      <EmptyState
        icon={CalendarDays}
        title="No posts in this scope"
        hint="The calendar holds every post planned for the brand accounts in the active scope."
        action={{ label: "Write a post", onClick: () => onEdit("") }}
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Tabs value={view} onValueChange={(value) => setView(value as View)}>
          <TabsList>
            <TabsTrigger value="month" noPanel>Month</TabsTrigger>
            <TabsTrigger value="week" noPanel>Week</TabsTrigger>
            <TabsTrigger value="list" noPanel>List</TabsTrigger>
            <TabsTrigger value="timeline" noPanel>Timeline</TabsTrigger>
          </TabsList>
        </Tabs>
        {view !== "list" && (
          <div className="flex items-center gap-1">
            <Button size="icon" variant="outline" aria-label={`Previous ${step}`} onClick={() => setAnchor(shiftAnchor(anchor, step, -1))}>
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button size="sm" variant="outline" onClick={() => setAnchor(TODAY)}>Today</Button>
            <Button size="icon" variant="outline" aria-label={`Next ${step}`} onClick={() => setAnchor(shiftAnchor(anchor, step, 1))}>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
            <span className="ml-2 text-sm font-medium" data-testid="calendar-title">{title}</span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by channel">
        <span className="text-xs text-muted-foreground">Channels</span>
        <Button size="sm" variant={channels.length === 0 ? "default" : "outline"} aria-pressed={channels.length === 0} onClick={() => setChannels([])}>
          All
        </Button>
        {offered.map((channel) => (
          <Button
            key={channel.id}
            size="sm"
            variant={channels.includes(channel.id) ? "default" : "outline"}
            aria-pressed={channels.includes(channel.id)}
            onClick={() => toggleChannel(channel.id)}
          >
            {channel.label}
          </Button>
        ))}
      </div>

      <StatusFilterCards<StatusFilter>
        label="Filter posts by status"
        value={status}
        onChange={setStatus}
        options={[
          { value: "all", label: "All posts", count: onChannels.length },
          ...STATUSES.map((value) => ({
            value,
            label: value,
            count: onChannels.filter((p) => p.status === value).length,
            tone: filterTone(value),
          })),
        ]}
      />

      {blocked && (
        <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
          Not moved. {blocked}
        </div>
      )}

      {view === "list" ? (
        <DataList
          id="social-posts"
          rows={byTime(shown)}
          columns={columns}
          text={(p) => `${p.copy} ${env.brandName(p.brandId)} ${channelOf(p.channelId).label}`}
          statusOf={(p) => p.status}
          defaultHidden={["tag"]}
          empty={
            status !== "all" && onChannels.length > 0 ? (
              <FilteredEmpty onClear={() => setStatus("all")}>No post on these channels is {status.toLowerCase()}.</FilteredEmpty>
            ) : (
              <p className="text-sm text-muted-foreground">No posts on these channels. Clear the channel filter to see them all.</p>
            )
          }
        />
      ) : view === "timeline" ? (
        <>
          <p className="text-xs text-muted-foreground">
            Each account's posts for the month, one mark a post. Hover a mark for its time, status and opening words. Times are UTC.
          </p>
          <GanttChart
            label="Posts by channel and account"
            rowHeader="Account"
            start={monthStart}
            end={monthEnd}
            groups={timelineGroups()}
            emptyText="No post goes out in this month on these channels."
            legend={[
              { label: "Draft", tone: "neutral" },
              { label: "Scheduled", tone: "info" },
              { label: "Published, simulated", tone: "success" },
            ]}
          />
        </>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            Drag a post to another day. On a keyboard, tab to a post and press Enter to pick a new date and time. Times are UTC.
          </p>
          <div className="overflow-x-auto">
            <div className="min-w-[720px]">
              <div className="grid grid-cols-7 gap-px text-xs text-muted-foreground">
                {WEEKDAYS.map((name) => <div key={name} className="px-1.5 py-1">{name}</div>)}
              </div>
              <div className="grid grid-cols-7 gap-px rounded-md border bg-border">
                {days.map((day) => {
                  const posts = postsOnDay(shown, day);
                  const limit = view === "month" ? MONTH_CHIP_LIMIT : posts.length;
                  const faded = view === "month" && day.slice(0, 7) !== anchor.slice(0, 7);
                  return (
                    <div
                      key={day}
                      data-testid="calendar-day"
                      data-day={day}
                      onDragOver={(event) => { event.preventDefault(); setOverDay(day); }}
                      onDragLeave={() => setOverDay("")}
                      onDrop={(event) => drop(event, day)}
                      className={cn(
                        "space-y-1 bg-background p-1.5",
                        view === "week" ? "min-h-64" : "min-h-28",
                        day < TODAY && "bg-muted/30",
                        overDay === day && "ring-2 ring-inset ring-ring",
                      )}
                    >
                      <div className={cn("flex items-center justify-between text-xs tabular-nums", faded ? "text-muted-foreground/60" : "text-muted-foreground")}>
                        <span>{view === "week" ? fmtDateShort(day) : Number(day.slice(8))}</span>
                        {day === TODAY && <span className="font-medium text-primary">Today</span>}
                      </div>
                      {posts.slice(0, limit).map((post) => (
                        <PostChip key={post.id} env={env} post={post} movable={movable(post)} onOpen={setOpenId} onDragStart={startDrag} />
                      ))}
                      {posts.length > limit && (
                        <button
                          type="button"
                          className="text-xs text-info hover:underline"
                          onClick={() => { setAnchor(day); setView("week"); }}
                        >
                          {posts.length - limit} more
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          <p className="flex flex-wrap gap-3 text-xs text-muted-foreground">
            <span className="border-l-2 border-l-muted-foreground pl-1.5">Draft</span>
            <span className="border-l-2 border-l-primary pl-1.5">Scheduled</span>
            <span className="border-l-2 border-l-success pl-1.5">Published, simulated</span>
          </p>
        </>
      )}

      {open && (
        <PostDialog
          key={open.id}
          env={env}
          post={open}
          onClose={() => setOpenId("")}
          onEdit={(postId) => { setOpenId(""); onEdit(postId); }}
        />
      )}
    </div>
  );
}
