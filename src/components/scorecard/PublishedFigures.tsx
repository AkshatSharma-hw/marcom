/**
 * FR-8.1.06. Figures published from Attribution & MMM, each with its confidence
 * label, on the scorecard leaders read. A publish here is one the attribution
 * gate already allowed, so every row has a label by construction.
 */

import { Link } from "react-router-dom";

import { CountChip } from "@/components/platform/CountChip";
import { Badge } from "@/components/ui/badge";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import {
  ATTRIBUTION_COLLECTIONS,
  getAttributionSeed,
  type FigurePublication,
} from "@/data/enterprise/attribution";
import { useLiveDB, useHeldCollection } from "@/data/useLiveDB";
import { fmtCompact, fmtDateShort } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { canReachPath, useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";

export function PublishedFigures() {
  const db = useLiveDB();
  const { role } = useRole();
  const { brandId } = useScope();
  const { records } = useHeldCollection<FigurePublication>(
    ATTRIBUTION_COLLECTIONS.publications,
    getAttributionSeed().publications,
  );
  /* FR-8.3.04: an agency sees no performance outside its campaigns, and these
     are brand-level figures. */
  if (role === "Agency User") return null;
  const rows = records
    .filter((r) => !brandId || r.brandId === brandId)
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt, DEFAULT_LOCALE))
    .slice(0, 6);
  if (rows.length === 0) return null;

  return (
    <Card data-testid="published-figures">
      <CardHeading
        title="Published from attribution"
        level={2}
        description={
          <>
            Figures published on Attribution &amp; MMM, newest first, each as it stood when it was published.
          </>
        }
        right={
          <>
            <CountChip className="shrink-0">{rows.length} newest</CountChip>
          </>
        }
        className="pb-2"
      />
      <CardContent className="space-y-1 text-sm">
        {rows.map((row) => (
          <div key={row.id} className="flex flex-wrap items-baseline justify-between gap-2 border-b py-1 last:border-0">
            <span>
              {row.title}
              <span className="text-muted-foreground">
                {" "}
                · {db.brands.find((b) => b.id === row.brandId)?.name ?? "All brands"} · {row.periodLabel}
              </span>
            </span>
            <span className="flex items-center gap-2 tabular-nums">
              {fmtCompact(row.value)} {row.currency}
              <Badge variant="outline">{row.label}</Badge>
              <span className="text-xs text-muted-foreground">{fmtDateShort(row.publishedAt)}</span>
            </span>
          </div>
        ))}
        {canReachPath(role, "/attribution") && (
          <Link to="/attribution?tab=publish" className="text-info hover:underline">
            Open attribution
          </Link>
        )}
      </CardContent>
    </Card>
  );
}
