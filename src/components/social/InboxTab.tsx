/** FR-7.4.03. Every channel's comments and messages in one list. */

import { useMemo, useState } from "react";
import { Inbox } from "lucide-react";

import { FilteredEmpty } from "@/components/automation/detailKit";
import { filterTone } from "@/components/platform/tones";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { SimulatedChip } from "@/components/programs/shared";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SENTIMENTS } from "@/data/enterprise/listening";
import {
  SOCIAL_CHANNELS, canSeeAllItems, channelOf, defaultInbox, filterByChannel, inboxForView, inboxState, inboxTimer, timeOf,
  type InboxItem, type InboxState, type InboxView,
} from "@/data/enterprise/social";
import { fmtDateShort, plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { InboxItemDialog } from "./InboxItemDialog";
import { InboxStateBadge, SentimentTag, TimerText } from "./shared";
import { STATE_TONE } from "./tones";
import type { SocialEnv } from "./useSocialEnv";

const ALL = "all";

const STATES = Object.keys(STATE_TONE) as InboxState[];
type StateFilter = typeof ALL | InboxState;

function Stacked({ main, sub }: { main: string; sub: string }) {
  return (
    <div className="whitespace-nowrap">
      <div>{main}</div>
      <div className="text-xs text-muted-foreground">{sub}</div>
    </div>
  );
}

export function InboxTab({ env, onOpenCalendar }: { env: SocialEnv; onOpenCalendar: () => void }) {
  const [view, setView] = useState<InboxView>("mine");
  const [channel, setChannel] = useState(ALL);
  const [sentiment, setSentiment] = useState(ALL);
  const [openId, setOpenId] = useState("");
  const [state, setState] = useState<StateFilter>(ALL);

  const mayOpenAll = canSeeAllItems(env.role);
  const rows = useMemo(() => {
    const seen = inboxForView(env.scopedInbox, env.actor, view);
    const byChannel = filterByChannel(seen, channel === ALL ? [] : [channel]);
    const bySentiment = sentiment === ALL ? byChannel : byChannel.filter((i) => i.sentiment === sentiment);
    return bySentiment.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt, DEFAULT_LOCALE));
  }, [env.scopedInbox, env.actor, view, channel, sentiment]);

  const shown = state === ALL ? rows : rows.filter((i) => inboxState(i) === state);

  const hidden = env.scopedInbox.length - defaultInbox(env.scopedInbox, env.actor.id).length;
  const open = env.inbox.records.find((i) => i.id === openId);
  const assignee = (i: InboxItem) => (i.assignedTo ? env.personName(i.assignedTo) : "Nobody yet");

  const columns: Column<InboxItem>[] = [
    { key: "received", label: "Received, UTC", cell: (i) => <Stacked main={fmtDateShort(i.receivedAt)} sub={timeOf(i.receivedAt)} />, sort: (i) => i.receivedAt, csv: (i) => i.receivedAt },
    { key: "channel", label: "Channel", cell: (i) => <Stacked main={channelOf(i.channelId).label} sub={env.brandName(i.brandId)} />, sort: (i) => channelOf(i.channelId).label, csv: (i) => `${env.brandName(i.brandId)}, ${channelOf(i.channelId).label}` },
    {
      key: "handle",
      label: "From",
      cell: (i) => (
        <div className="whitespace-nowrap">
          <button type="button" className="rounded-sm text-info transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Open ${i.handle}`} onClick={() => setOpenId(i.id)}>{i.handle}</button>
          <div className="text-xs text-muted-foreground">{i.kind === "comment" ? "Comment" : "Message"}</div>
        </div>
      ),
      sort: (i) => i.handle,
      csv: (i) => `${i.handle}, ${i.kind}`,
    },
    { key: "text", label: "Text", cell: (i) => <span className="line-clamp-2 max-w-xs" dir="auto">{i.text}</span>, csv: (i) => i.text },
    { key: "sentiment", label: "Sentiment", cell: (i) => <SentimentTag sentiment={i.sentiment} />, sort: (i) => i.sentiment, csv: (i) => i.sentiment },
    { key: "segment", label: "Community segment", cell: (i) => (i.personaId ? env.personaName(i.personaId) : "Not exposed"), csv: (i) => (i.personaId ? env.personaName(i.personaId) : "") },
    { key: "assigned", label: "Assigned to", cell: assignee, sort: assignee, csv: assignee },
    { key: "timer", label: "Response timer", cell: (i) => <TimerText timer={inboxTimer(i)} />, sort: (i) => inboxTimer(i).remainingMinutes, csv: (i) => inboxTimer(i).label },
    { key: "state", label: "State", cell: (i) => <InboxStateBadge state={inboxState(i)} />, sort: (i) => inboxState(i), csv: (i) => inboxState(i) },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {mayOpenAll && (
          <Tabs value={view} onValueChange={(value) => setView(value as InboxView)}>
            <TabsList>
              <TabsTrigger value="mine">My view</TabsTrigger>
              <TabsTrigger value="all">All items</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
        <Select value={channel} onValueChange={setChannel}>
          <SelectTrigger className="h-8 w-48" aria-label="Filter by channel"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All channels</SelectItem>
            {SOCIAL_CHANNELS.map((c) => <SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={sentiment} onValueChange={setSentiment}>
          <SelectTrigger className="h-8 w-40" aria-label="Filter by sentiment"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All sentiment</SelectItem>
            {SENTIMENTS.map((s) => <SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>)}
          </SelectContent>
        </Select>
        <ExternalDataLabel feed="m7.4-social-inbox" />
        <SimulatedChip>Simulated feed</SimulatedChip>
      </div>

      <p className="text-xs text-muted-foreground" data-testid="inbox-hidden">
        {view === "all" && mayOpenAll
          ? "Every item in scope, whoever holds it."
          : `Your view shows what is yours or unassigned. ${plural(hidden, "item")} assigned to other people ${hidden === 1 ? "is" : "are"} hidden.`}
        {!mayOpenAll && " The all-items view belongs to the community manager (Brand Manager or PR Manager)."}
      </p>

      {rows.length > 0 && (
        <StatusFilterCards<StateFilter>
          label="Filter inbox items by state"
          value={state}
          onChange={setState}
          options={[
            { value: ALL, label: "All items in view", count: rows.length },
            ...STATES.map((value) => ({
              value,
              label: value,
              count: rows.filter((i) => inboxState(i) === value).length,
              // The card takes the colour of the state pill in the grid.
              tone: filterTone(STATE_TONE[value]),
            })),
          ]}
        />
      )}
      <DataList
        id="social-inbox"
        rows={shown}
        outside={{ total: rows.length, active: state !== ALL, onClear: () => setState(ALL) }}
        columns={columns}
        text={(i) => `${i.text} ${i.handle} ${channelOf(i.channelId).label}`}
        statusOf={(i) => inboxState(i)}
        statusLabel="states"
        defaultHidden={["segment"]}
        empty={
          rows.length > 0 ? (
            <FilteredEmpty onClear={() => setState(ALL)}>No item in this view is {state.toLowerCase()}.</FilteredEmpty>
          ) : (
            <EmptyState
              icon={Inbox}
              title="Nothing in this view"
              hint="The inbox gathers comments and messages from every channel in the active scope."
              action={mayOpenAll && view === "mine"
                ? { label: "Show all items", onClick: () => setView("all") }
                : { label: "Back to the calendar", onClick: onOpenCalendar }}
            />
          )
        }
      />

      {open && <InboxItemDialog key={open.id} env={env} item={open} onClose={() => setOpenId("")} />}
    </div>
  );
}
