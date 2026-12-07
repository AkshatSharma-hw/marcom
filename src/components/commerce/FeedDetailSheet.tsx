/**
 * One sales feed, opened from the status list: what it covers, when it last
 * ran and what it last brought, with the weeks it reports into reconciliation.
 * Read only: a retry stays on the list, behind its check.
 */

import { Code, DetailSection, Fact, FactGrid } from "@/components/automation/detailKit";
import { ConnectorStatusBadge } from "@/components/integrations/shared";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { commerceTabs, type FeedStatusRow } from "@/data/enterprise/commerce";
import { fmtCount } from "@/data/enterprise/personas";
import { fmtDateShort, fmtStamp, plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { ReconBadge } from "./shared";
import type { CommerceEnv } from "./useCommerceEnv";

export function FeedDetailSheet({ env, feed, onClose }: { env: CommerceEnv; feed: FeedStatusRow; onClose: () => void }) {
  /* A role that is not shown the reconciliation tab is not shown its weeks here either. */
  const showsWeeks = commerceTabs(env.role).includes("reconciliation");
  const weeks = env.reconRows
    .filter((r) => r.source === feed.name && (!feed.brandId || r.brandId === feed.brandId))
    .sort((a, b) => b.weekStart.localeCompare(a.weekStart, DEFAULT_LOCALE));
  const blockers = feed.status === "Healthy" ? [] : env.retryBlockersFor(feed);

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl" data-testid="feed-detail">
        <SheetHeader>
          <SheetTitle>{feed.name}</SheetTitle>
          <SheetDescription>
            <Code>{feed.id}</Code> · {feed.kind}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-4">
          <ConnectorStatusBadge status={feed.status} />
          {feed.lastError && <p className="text-xs text-destructive">{feed.lastError}</p>}

          <FactGrid>
            <Fact label="Brand">{feed.brandId ? env.brandName(feed.brandId) : "All consumer brands"}</Fact>
            <Fact label="Product">{feed.productId ? env.productName(feed.productId) : "All products"}</Fact>
            <Fact label="Region">{feed.regionId ? env.regionName(feed.regionId) : "All regions"}</Fact>
            <Fact label="Schedule">{feed.schedule}</Fact>
            <Fact label="Last sync">{fmtStamp(feed.lastRunAt)} UTC</Fact>
            <Fact label="Last successful sync">{fmtStamp(feed.lastSuccessAt)} UTC</Fact>
            <Fact label="Rows held"><span className="tabular-nums">{fmtCount(feed.rowCount)}</span></Fact>
            <Fact label="Rows last run"><span className="tabular-nums">{fmtCount(feed.lastRunRows)}</span></Fact>
            {feed.retriedBy && <Fact label="Retried by" wide>{env.personName(feed.retriedBy)} (simulated)</Fact>}
            {blockers[0] && <Fact label="Retry" wide>{blockers[0]}</Fact>}
          </FactGrid>

          {showsWeeks && (
            <DetailSection title="Weeks in reconciliation" chip={plural(weeks.length, "week")}>
              {weeks.length === 0 ? (
                <p className="text-xs text-muted-foreground">No week from this feed is set against the warehouse in this scope.</p>
              ) : (
                <ul className="divide-y rounded-md border">
                  {weeks.map((week) => (
                    <li key={week.id} className="flex items-center justify-between gap-2 p-2.5 text-xs">
                      <span>Week of {fmtDateShort(week.weekStart)}</span>
                      <ReconBadge state={week.state} />
                    </li>
                  ))}
                </ul>
              )}
            </DetailSection>
          )}
          <p className="text-xs text-muted-foreground">Simulated feed: syncs and retries write local records only.</p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
