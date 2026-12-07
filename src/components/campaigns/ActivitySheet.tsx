/**
 * One campaign activity, opened from its grid row or its timeline bar.
 *
 * An activity has no page of its own, so this is where its full record is
 * read: its fields in a labelled grid, then the communications and briefs that
 * hang off it. Read only. Whether the spend figure appears at all is the
 * page's decision, which is why it arrives as a prop and is not looked up here.
 */

import type { ReactNode } from "react";

import { BlockerLine } from "@/components/marcomm/BlockerLine";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { BlockerInfo } from "@/data/selectors/blockerSelectors";
import type { CampaignActivity } from "@/data/types";
import { fmtDate, plural } from "@/lib/format";

const DAY_MS = 86_400_000;
const dayOf = (iso: string): number => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);

/** Where the activity's window sits against today, in words. */
function scheduleNote(activity: Pick<CampaignActivity, "startDate" | "endDate">, today: string): string {
  const [start, end, now] = [dayOf(activity.startDate), dayOf(activity.endDate), dayOf(today)];
  const length = Math.round((end - start) / DAY_MS) + 1;
  if (now < start) return `Starts in ${plural(Math.round((start - now) / DAY_MS), "day")}`;
  if (now > end) return `Ended ${plural(Math.round((now - end) / DAY_MS), "day")} ago`;
  return `Day ${Math.round((now - start) / DAY_MS) + 1} of ${length}`;
}

export interface ActivitySheetLine {
  id: string;
  title: string;
  status: string;
  /** Grey line under the title: an audience, a send date. */
  sub?: string;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm">{children}</dd>
    </div>
  );
}

function Lines({ title, lines, empty }: { title: string; lines: readonly ActivitySheetLine[]; empty: string }) {
  return (
    <section className="space-y-2 border-t pt-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{title}</h3>
        <CountChip>{lines.length}</CountChip>
      </div>
      {lines.length === 0 ? (
        <p className="text-xs text-muted-foreground">{empty}</p>
      ) : (
        <ul className="space-y-2">
          {lines.map((line) => (
            <li key={line.id} className="flex items-start justify-between gap-2">
              <span className="min-w-0">
                <span className="block truncate text-sm">{line.title}</span>
                {line.sub && <span className="block text-xs text-muted-foreground">{line.sub}</span>}
              </span>
              <StatusBadge status={line.status} className="shrink-0" />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ActivitySheet({
  open,
  activity,
  onClose,
  campaignName,
  channel,
  owner,
  agency,
  blocker,
  spend,
  today,
  communications,
  briefs,
}: {
  open: boolean;
  /** Stays set while the sheet slides shut, so it does not empty on the way out. */
  activity: CampaignActivity | null;
  onClose: () => void;
  campaignName: string;
  channel: string;
  owner: string;
  /** The assigned agency's name, or null when the work is in house. */
  agency: string | null;
  blocker: BlockerInfo | null;
  /** The formatted spend, or null where the page shows no budget figures. */
  spend: string | null;
  /** The demo clock. */
  today: string;
  communications: readonly ActivitySheetLine[];
  briefs: readonly ActivitySheetLine[];
}) {
  return (
    <Sheet open={open && activity !== null} onOpenChange={(next) => !next && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        {activity && (
          <div className="space-y-4">
            <SheetHeader>
              <SheetTitle className="text-base font-medium">{activity.name}</SheetTitle>
              <SheetDescription>
                Activity on {campaignName} · <span className="font-mono text-xs">{activity.id}</span>
              </SheetDescription>
            </SheetHeader>

            <div className="flex flex-col items-start gap-1">
              <StatusBadge status={activity.status} />
              <BlockerLine blocker={blocker} />
            </div>

            <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
              <Field label="Channel">{channel}</Field>
              <Field label="Owner">{owner}</Field>
              <Field label="Starts">
                <span className="tabular-nums">{fmtDate(activity.startDate)}</span>
              </Field>
              <Field label="Ends">
                <span className="tabular-nums">{fmtDate(activity.endDate)}</span>
              </Field>
              <Field label="Schedule">{scheduleNote(activity, today)}</Field>
              <Field label="Agency">{agency ?? "None assigned"}</Field>
              {spend !== null && (
                <Field label="Spend allocated">
                  <span className="tabular-nums">{spend}</span>
                </Field>
              )}
            </dl>

            <Lines
              title="Communications"
              lines={communications}
              empty="No communication is scheduled against this activity."
            />
            <Lines title="Briefs" lines={briefs} empty="No brief is written for this activity." />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
