/**
 * One segment, read only: its definition, how it scored on each criterion and
 * the positioning statements written for it.
 *
 * The grid gives a segment one row and the edit dialog opens only for those who
 * may change it, so most roles had nowhere to read a segment in full. This
 * sheet is that place and writes nothing.
 */

import type { ReactNode } from "react";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { SEGMENT_CRITERIA } from "@/data/enterprise/brandMarket";
import { CRITERION_LABELS, fmtScore, positioningSentence, sizeWarning, weightShare } from "@/data/enterprise/stp";
import { CHART_PRIMARY } from "@/lib/chartPalette";
import { plural } from "@/lib/format";
import { ruleText } from "@/lib/labels";
import { SizeCell } from "./shared";
import type { SegmentRow, StpEnv } from "./useStpEnv";

/** Criterion scores run 0 to 10 in the segment record. */
const MAX_CRITERION_SCORE = 10;

function Fact({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "min-w-0 sm:col-span-2" : "min-w-0"}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm">{children}</dd>
    </div>
  );
}

export function SegmentSheet({ env, row, onClose }: { env: StpEnv; row: SegmentRow; onClose: () => void }) {
  const { segment, detail, size } = row;
  const statements = env.scopedPositionings.filter((p) => p.targetSegmentId === segment.id);
  const warning = sizeWarning(size);
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="overflow-y-auto sm:max-w-lg" data-testid="segment-detail">
        <SheetHeader>
          <SheetTitle>{segment.name}</SheetTitle>
          <SheetDescription>{detail?.description ?? "No description on record."}</SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-5 text-sm">
          <section className="space-y-2">
            <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Definition</h3>
            <dl className="grid gap-3 sm:grid-cols-2">
              <Fact label="Rank in this scope"><span className="tabular-nums">{row.rank}</span> of {env.rows.length}</Fact>
              <Fact label="Weighted score"><span className="tabular-nums">{fmtScore(row.score)}</span></Fact>
              <Fact label="Type">{detail?.basis ?? "Not set"}</Fact>
              <Fact label="Model">{segment.applies === "both" ? "B2B and B2C" : segment.applies}</Fact>
              <Fact label="Owner scope">{env.ownerText(segment)}</Fact>
              <Fact label="Target">{segment.isTarget ? "Yes" : "No"}</Fact>
              <Fact label="Size">
                <SizeCell size={size} />
                <span className="block text-xs text-muted-foreground">{warning ?? size.note}</span>
              </Fact>
              <Fact label="Personas">
                {segment.personaIds.length === 0 ? "None linked" : segment.personaIds.map(env.personaLabel).join(", ")}
              </Fact>
              <Fact label="Rule" wide><span className="block text-xs text-muted-foreground" title={segment.rule}>{ruleText(segment.rule)}</span></Fact>
            </dl>
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Criterion scores</h3>
              <CountChip>out of {MAX_CRITERION_SCORE}, saved weights</CountChip>
            </div>
            <ul className="space-y-1.5">
              {SEGMENT_CRITERIA.map((criterion) => (
                <li key={criterion} className="grid grid-cols-[8rem_1fr_2rem_3.5rem] items-center gap-2 text-xs">
                  <span className="truncate text-muted-foreground">{CRITERION_LABELS[criterion]}</span>
                  <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                    <span
                      className="block h-full rounded-full"
                      style={{ width: `${(segment.scores[criterion] / MAX_CRITERION_SCORE) * 100}%`, backgroundColor: CHART_PRIMARY }}
                    />
                  </span>
                  <span className="text-right tabular-nums">{segment.scores[criterion]}</span>
                  <span className="text-right tabular-nums text-muted-foreground">{weightShare(env.model.weights, criterion).toFixed(1)}%</span>
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-muted-foreground">The last column is each criterion's share of the saved weights.</p>
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Positioning for this segment</h3>
              <CountChip>{plural(statements.length, "statement")}</CountChip>
            </div>
            {statements.length === 0 ? (
              <p className="text-xs text-muted-foreground">No positioning statement in this scope targets this segment.</p>
            ) : (
              <ul className="divide-y rounded-md border">
                {statements.map((p) => (
                  <li key={p.id} className="space-y-1 p-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs">{p.id}</span>
                      <StatusBadge status={p.status} />
                    </div>
                    <p className="text-xs text-muted-foreground">{positioningSentence(p)}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
