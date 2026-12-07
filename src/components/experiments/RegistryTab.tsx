/** FR-8.2.02. The rows come from `registryRow`, which already holds back a hidden lift. */

import { useState, type ReactNode } from "react";
import { FlaskConical, SearchX } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import {
  DEFAULT_REGISTRY_VIEW, REGISTRY_COLUMNS, queryRegistry, registryCsvRows, registryRow,
  type RegistryColumn, type RegistryRow, type RegistrySortKey, type RegistryView,
} from "@/data/enterprise/experiments";
import type { TestDesign, TestStatus } from "@/data/enterprise/loop";
import { ExportButton } from "@/components/marcomm/ExportButton";
import { fmtCompact, fmtDateShort, plural } from "@/lib/format";
import {
  CheckMenu, FilterToggle, NeedsDecisionBadge, SavedViewsMenu, SortHead, TestStatusBadge, VerdictBadge,
} from "./parts";
import { TestTimeline } from "./TestTimeline";
import type { ExperimentsEnv } from "./useExperiments";

type Layout = "grid" | "timeline";
const LAYOUTS: readonly { value: Layout; label: string }[] = [
  { value: "grid", label: "Grid" },
  { value: "timeline", label: "Timeline" },
];

const STATUSES: TestStatus[] = ["Planned", "Running", "Complete", "Stopped"];
const DESIGNS: TestDesign[] = ["A/B", "Holdout", "Geo"];

function cell(row: RegistryRow, key: RegistryColumn): ReactNode {
  switch (key) {
    case "status":
      return <TestStatusBadge status={row.status} />;
    case "brand":
      return (
        <span className="flex flex-wrap items-center gap-1">
          {row.brandNames}
          {row.crossBrand && <Badge variant="outline" className="whitespace-nowrap font-normal">Cross-brand</Badge>}
        </span>
      );
    case "design":
      return row.designName;
    case "measure":
      return row.measure;
    case "owner":
      return row.ownerName;
    case "dates":
      return (
        <span className="whitespace-nowrap tabular-nums">
          {fmtDateShort(row.startDate)} to {fmtDateShort(row.endDate)}
        </span>
      );
    case "campaign":
      return row.campaignName || <span className="text-muted-foreground">None</span>;
    case "exposure":
      return (
        <span className="whitespace-nowrap tabular-nums">
          {fmtCompact(row.exposed)} of {fmtCompact(row.plannedExposed)}
        </span>
      );
    case "lift":
      return (
        <span className="flex flex-wrap items-center gap-1 tabular-nums">
          <span className={row.liftPct === null ? "text-muted-foreground" : undefined}>{row.liftText}</span>
          {row.verdict && <VerdictBadge verdict={row.verdict} />}
        </span>
      );
    case "decision":
      return row.needsDecision ? <NeedsDecisionBadge /> : row.decisionText;
    case "stopReason":
      return <span className="block max-w-56 text-xs text-muted-foreground">{row.stopReason}</span>;
  }
}

export function RegistryTab(props: { env: ExperimentsEnv; onOpen: (id: string) => void; onDesign: () => void }) {
  const { env, onOpen, onDesign } = props;
  const [view, setView] = useState<RegistryView>(DEFAULT_REGISTRY_VIEW);
  /* How the same filtered rows are laid out. Not part of a saved view: that holds what is shown, not how. */
  const [layout, setLayout] = useState<Layout>("grid");
  const patch = (next: Partial<RegistryView>): void => setView((prev) => ({ ...prev, ...next }));

  const all = env.scoped.map((test) => registryRow(test, env.context));
  const rows = queryRegistry(all, view);
  const shown = REGISTRY_COLUMNS.filter((c) => view.columns.includes(c.key));
  const owners = [...new Map(all.map((r) => [r.ownerId, r.ownerName])).entries()].map(([value, label]) => ({ value, label }));
  const filtering =
    view.search.trim() !== "" || view.statuses.length + view.designs.length + view.ownerIds.length > 0 || view.needsDecisionOnly;
  const clearFilters = (): void => patch({ search: "", statuses: [], designs: [], ownerIds: [], needsDecisionOnly: false });
  const sortBy = (sortKey: RegistrySortKey): void =>
    setView((prev) => ({
      ...prev,
      sortKey,
      sortDir: prev.sortKey === sortKey && prev.sortDir === "asc" ? "desc" : "asc",
    }));

  if (all.length === 0) {
    return (
      <EmptyState
        icon={FlaskConical}
        title="No tests in this scope"
        hint={`The registry holds every holdout, geo and A/B test, and none matches ${env.scopeLabel}.`}
        action={{ label: "Open test design", onClick: onDesign }}
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={view.search}
          onChange={(e) => patch({ search: e.target.value })}
          placeholder="Search tests"
          aria-label="Search tests"
          className="h-8 w-56"
        />
        <CheckMenu
          label={view.statuses.length > 0 ? `Status (${view.statuses.length})` : "Status"}
          items={STATUSES.map((value) => ({ value, label: value }))}
          checked={view.statuses}
          onChange={(statuses) => patch({ statuses })}
        />
        <CheckMenu
          label={view.designs.length > 0 ? `Design (${view.designs.length})` : "Design"}
          items={DESIGNS.map((value) => ({ value, label: value }))}
          checked={view.designs}
          onChange={(designs) => patch({ designs })}
        />
        <CheckMenu
          label={view.ownerIds.length > 0 ? `Owner (${view.ownerIds.length})` : "Owner"}
          items={owners}
          checked={view.ownerIds}
          onChange={(ownerIds) => patch({ ownerIds })}
        />
        <FilterToggle on={view.needsDecisionOnly} onClick={() => patch({ needsDecisionOnly: !view.needsDecisionOnly })}>
          Needs decision
        </FilterToggle>
        {filtering && (
          <Button size="sm" variant="ghost" onClick={clearFilters}>
            Clear filters
          </Button>
        )}
        <span className="text-xs text-muted-foreground">
          {rows.length} of {plural(all.length, "test")}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <SegmentedToggle<Layout> label="Registry layout" options={LAYOUTS} value={layout} onChange={setLayout} />
          <SavedViewsMenu view={view} onApply={setView} />
          <CheckMenu
            label="Columns"
            items={REGISTRY_COLUMNS.map((c) => ({ value: c.key, label: c.label }))}
            checked={view.columns}
            onChange={(columns) => patch({ columns })}
          />
          <ExportButton filename="experiments.csv" rows={() => registryCsvRows(rows, view.columns)} disabled={rows.length === 0} />
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title="No tests match these filters"
          hint={`None of the ${plural(all.length, "test")} in scope fits the filters set above.`}
          action={{ label: "Clear filters", onClick: clearFilters }}
        />
      ) : layout === "timeline" ? (
        <TestTimeline rows={rows} env={env} onOpen={onOpen} />
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <SortHead label="Test" active={view.sortKey === "name"} dir={view.sortDir} onClick={() => sortBy("name")} />
                  {shown.map((column) => (
                    <SortHead
                      key={column.key}
                      label={column.label}
                      active={view.sortKey === column.key}
                      dir={view.sortDir}
                      onClick={() => sortBy(column.key)}
                    />
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.id} data-testid={`registry-${row.id}`}>
                    <TableCell className="min-w-56">
                      <button type="button" className="text-left font-medium hover:underline" onClick={() => onOpen(row.id)}>
                        {row.name}
                      </button>
                      <div className="text-xs text-muted-foreground">{row.id}</div>
                    </TableCell>
                    {shown.map((column) => (
                      <TableCell key={column.key}>{cell(row, column.key)}</TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
