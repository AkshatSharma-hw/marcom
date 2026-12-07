/**
 * One competitor, read only: the profile's fields in full, its launches in date
 * order and the feed changes recorded against it.
 *
 * The profile grid clips pricing and messaging to fit a row, and the change
 * feed is a separate list, so reading one rival meant reading two tables. This
 * sheet joins them. Editing stays in the profile dialog.
 */

import type { ReactNode } from "react";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { isFeedItemHighlighted, type CompetitorFeedItem, type CompetitorProfile } from "@/data/enterprise/market";
import { fmtDate, plural } from "@/lib/format";
import { SimulatedBadge, SourcedFigure } from "./shared";

function Fact({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "min-w-0 sm:col-span-2" : "min-w-0"}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm">{children}</dd>
    </div>
  );
}

export function CompetitorSheet({
  profile,
  name,
  pressures,
  sourceName,
  feed,
  onClose,
}: {
  profile: CompetitorProfile;
  name: string;
  /** The brands in scope this competitor pressures. */
  pressures: string[];
  sourceName: string;
  /** This competitor's changes, newest first. */
  feed: CompetitorFeedItem[];
  onClose: () => void;
}) {
  const launches = [...profile.launches].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const figure = (text: string) => (
    <SourcedFigure sourceName={sourceName} date={profile.date} confidence={profile.confidence}>{text}</SourcedFigure>
  );
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="overflow-y-auto sm:max-w-lg" data-testid="competitor-detail">
        <SheetHeader>
          <SheetTitle>{name}</SheetTitle>
          <SheetDescription>
            {pressures.length > 0 ? `Pressures ${pressures.join(", ")}.` : "Pressures no brand in this scope."} Estimates carry their source on hover.
          </SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-5 text-sm">
          <section className="space-y-2">
            <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Profile</h3>
            <dl className="grid gap-3 sm:grid-cols-2">
              <Fact label="Share estimate">{figure(`${profile.sharePct.toFixed(1)}%`)}</Fact>
              <Fact label="Price index (category average 100)">{figure(profile.priceIndex.toFixed(1))}</Fact>
              <Fact label="Source">{sourceName || "No source on record"}</Fact>
              <Fact label="Estimate dated">{profile.date ? fmtDate(profile.date) : "No date"} · {profile.confidence} confidence</Fact>
              <Fact label="Pricing" wide>{profile.pricing}</Fact>
              <Fact label="Messaging" wide>{profile.messaging}</Fact>
            </dl>
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Launches</h3>
              <CountChip>{plural(launches.length, "launch", "launches")}</CountChip>
            </div>
            {launches.length === 0 ? (
              <p className="text-xs text-muted-foreground">None on record.</p>
            ) : (
              <ol className="divide-y rounded-md border">
                {launches.map((launch) => (
                  <li key={`${launch.date}-${launch.title}`} className="flex items-baseline gap-3 p-2">
                    <time className="w-24 shrink-0 text-xs tabular-nums text-muted-foreground">{fmtDate(launch.date)}</time>
                    <span className="min-w-0">{launch.title}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Changes from the feed</h3>
              <CountChip>{feed.filter(isFeedItemHighlighted).length} of {feed.length} to review</CountChip>
            </div>
            {feed.length === 0 ? (
              <p className="text-xs text-muted-foreground">No change recorded against this competitor.</p>
            ) : (
              <ol className="divide-y rounded-md border">
                {feed.map((item) => (
                  <li key={item.id} className="space-y-1 p-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs tabular-nums text-muted-foreground">{fmtDate(item.date)} · {item.field} · {item.provider}</span>
                      <span className="flex items-center gap-1.5">
                        <SimulatedBadge />
                        {isFeedItemHighlighted(item)
                          ? <StatusBadge status="In review">Unreviewed</StatusBadge>
                          : <StatusBadge status="Completed">Reviewed</StatusBadge>}
                      </span>
                    </div>
                    <p className="font-medium">{item.title}</p>
                    {item.note && <p className="text-xs text-muted-foreground">{item.note}</p>}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
