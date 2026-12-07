/** FR-3.1.04. Every source with refresh status and owner, then every figure and where it came from. */

import { useEffect } from "react";
import { Link } from "react-router-dom";
import { BookMarked, Hash, ListChecks } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { MARKET_ANALYST_NAME, refreshSource, type FigureLogRow, type SourceLogRow } from "@/data/enterprise/market";
import { fmtDate, plural } from "@/lib/format";
import { FreshnessBadge, NoSourceBadge, ReadOnlyNote, SimulatedBadge, SourcedFigure } from "./shared";
import type { MarketEnv } from "./useMarketEnv";

const figureStatus = (row: FigureLogRow): string => (row.flagged ? "No source" : row.stale ? "Stale" : "Fresh");

export function SourceLogTab(props: { env: MarketEnv; sourceParam: string | null; figureParam: string | null }) {
  const { env, sourceParam, figureParam } = props;
  const stale = env.sourceRows.filter((r) => r.stale).length;
  const flagged = env.figureRows.filter((r) => r.flagged).length;

  useEffect(() => {
    document.querySelector("[data-target-row]")?.scrollIntoView?.({ block: "center" });
  }, [sourceParam, figureParam]);

  const recordRefresh = (row: SourceLogRow) => {
    env.sources.updateIn(row.id, refreshSource());
    toast.success(`${row.name} marked as refreshed today`);
  };

  const sourceColumns: Column<SourceLogRow>[] = [
    {
      key: "name",
      label: "Source",
      cell: (r) => (
        <span className="flex flex-wrap items-center gap-1 font-medium" data-target-row={r.id === sourceParam ? "true" : undefined}>
          {r.name} {r.simulated && <SimulatedBadge />}
        </span>
      ),
      sort: (r) => r.name,
      csv: (r) => r.name,
    },
    { key: "origin", label: "Type", cell: (r) => r.origin, sort: (r) => r.origin, csv: (r) => r.origin },
    { key: "kind", label: "Kind", cell: (r) => r.kind, sort: (r) => r.kind, csv: (r) => r.kind },
    { key: "owner", label: "Owner", cell: (r) => env.personName(r.ownerStakeholderId), sort: (r) => env.personName(r.ownerStakeholderId), csv: (r) => env.personName(r.ownerStakeholderId) },
    { key: "date", label: "Date", cell: (r) => fmtDate(r.date), sort: (r) => r.date, csv: (r) => r.date },
    { key: "confidence", label: "Confidence", cell: (r) => r.confidence, sort: (r) => r.confidence, csv: (r) => r.confidence },
    { key: "cycle", label: "Cycle (days)", right: true, cell: (r) => r.refreshCycleDays, sort: (r) => r.refreshCycleDays, csv: (r) => r.refreshCycleDays },
    { key: "age", label: "Age (days)", right: true, cell: (r) => r.ageDays, sort: (r) => r.ageDays, csv: (r) => r.ageDays },
    { key: "status", label: "Refresh status", cell: (r) => <FreshnessBadge stale={r.stale} />, sort: (r) => (r.stale ? 0 : 1), csv: (r) => (r.stale ? "Stale" : "Fresh") },
    { key: "due", label: "Refresh due", cell: (r) => fmtDate(r.refreshDueOn), sort: (r) => r.refreshDueOn, csv: (r) => r.refreshDueOn },
    { key: "figures", label: "Figures", right: true, cell: (r) => r.figureCount, sort: (r) => r.figureCount, csv: (r) => r.figureCount },
    ...(env.canEdit
      ? [{
          key: "refresh",
          label: "Refresh",
          cell: (r: SourceLogRow) =>
            r.origin === "Source" && r.stale ? (
              <Button variant="outline" size="sm" aria-label={`Record refresh of ${r.name}`} onClick={() => recordRefresh(r)}>Record refresh</Button>
            ) : null,
        }]
      : []),
  ];

  const figureColumns: Column<FigureLogRow>[] = [
    {
      key: "name",
      label: "Figure",
      cell: (r) => <span data-target-row={r.id === figureParam ? "true" : undefined} data-no-source={r.flagged ? "true" : undefined}>{r.name}</span>,
      sort: (r) => r.name,
      csv: (r) => r.name,
    },
    { key: "area", label: "Held in", cell: (r) => r.area, sort: (r) => r.area, csv: (r) => r.area },
    {
      key: "value",
      label: "Value",
      right: true,
      cell: (r) => <SourcedFigure sourceName={r.sourceName} date={r.date} confidence={r.confidence}>{r.valueText}</SourcedFigure>,
      csv: (r) => r.valueText,
    },
    { key: "source", label: "Source", cell: (r) => r.sourceName || <NoSourceBadge />, sort: (r) => r.sourceName, csv: (r) => r.sourceName || "No source" },
    { key: "date", label: "Date", cell: (r) => (r.date ? fmtDate(r.date) : "None"), sort: (r) => r.date, csv: (r) => r.date },
    { key: "confidence", label: "Confidence", cell: (r) => r.confidence || "None", sort: (r) => r.confidence, csv: (r) => r.confidence },
    { key: "status", label: "Status", cell: (r) => (r.flagged ? <NoSourceBadge /> : <FreshnessBadge stale={r.stale} />), sort: figureStatus, csv: figureStatus },
    {
      key: "fix",
      label: "Fix",
      cell: (r) =>
        r.flagged && r.area === "Live figures" && env.canEdit ? (
          <Link to={`/market?tab=refinement&figure=${r.id}`} className="text-info hover:underline">Propose a sourced value</Link>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground" data-testid="source-log-counts">
        {stale} of {plural(env.sourceRows.length, "source")} past the refresh cycle. {plural(flagged, "figure")} with no source.
      </p>
      <section className="space-y-2 [&_tr:has([data-target-row])]:bg-primary/5" aria-label="Sources">
        <SectionHeading
          icon={<BookMarked />}
          title="Sources"
          tone={stale > 0 ? "destructive" : "success"}
          summary={`${stale} stale · ${env.sourceRows.length - stale} fresh · ${env.sourceRows.length} on record`}
        />
        {!env.canEdit && <ReadOnlyNote who={`${MARKET_ANALYST_NAME} records a refresh.`} />}
        <DataList
          id="market-sources"
          rows={env.sourceRows}
          columns={sourceColumns}
          text={(r) => `${r.name} ${r.kind} ${r.origin} ${env.personName(r.ownerStakeholderId)}`}
          statusOf={(r) => (r.stale ? "Stale" : "Fresh")}
          statusLabel="refresh status"
          defaultHidden={["kind", "age"]}
          empty={<EmptyState icon={ListChecks} title="Sources behind the market figures are listed here." action={{ label: "Show all brands", onClick: env.clearScope }} />}
        />
        <p className="text-xs text-muted-foreground">
          Published weekly summaries from <Link to="/listening" className="text-info hover:underline">Social listening</Link> are listed with their dates. Recording a refresh only moves the date, nothing is pulled.
        </p>
      </section>
      <section className="space-y-2 [&_tr:has([data-no-source])]:bg-destructive/5 [&_tr:has([data-target-row])]:bg-primary/5" aria-label="Figures">
        <SectionHeading
          icon={<Hash />}
          title="Figures"
          tone={flagged > 0 ? "destructive" : "neutral"}
          summary={`${flagged} with no source · ${env.figureRows.filter((r) => !r.flagged && r.stale).length} stale · ${env.figureRows.length} in scope`}
        />
        <DataList
          id="market-figure-log"
          rows={env.figureRows}
          columns={figureColumns}
          text={(r) => `${r.name} ${r.sourceName} ${r.area}`}
          statusOf={figureStatus}
          statusLabel="source status"
          empty={<EmptyState icon={ListChecks} title="Every figure in scope is listed here with its source." action={{ label: "Show all brands", onClick: env.clearScope }} />}
        />
      </section>
    </div>
  );
}
