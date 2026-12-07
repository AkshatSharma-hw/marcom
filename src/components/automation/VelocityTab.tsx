/** FR-7.2.05. Time between stages by segment, computed from the stage history. */

import { useMemo, useState } from "react";
import { Gauge } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { DataList, type Column } from "@/components/programs/DataList";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import {
  MIN_SEGMENT_RECORDS, VELOCITY_DIMENSIONS, VELOCITY_INTERVALS, fmtDays, segmentOf, velocityBySegment, velocityTiles,
  velocityTotal,
  type VelocityDimension, type VelocityRow,
} from "@/data/enterprise/automation";
import { plural } from "@/lib/format";
import { Note, PickList } from "./shared";
import { VelocityChart } from "./VelocityChart";
import type { AutomationEnv } from "./useAutomationEnv";

export function VelocityTab({ env, onOpenTab }: { env: AutomationEnv; onOpenTab: (tab: string) => void }) {
  const [dimension, setDimension] = useState<VelocityDimension>(VELOCITY_DIMENSIONS[0].id);
  const { scopedLeads, accounts } = env;
  const log = env.stageLog.records;
  const regions = env.db.regions;
  const rows = useMemo(
    () => velocityBySegment(scopedLeads, log, (lead) => segmentOf(lead, dimension, accounts, regions)),
    [scopedLeads, log, dimension, accounts, regions],
  );
  const total = useMemo(() => velocityTotal("All segments", scopedLeads, log), [scopedLeads, log]);

  if (!env.showsLeads) {
    return (
      <EmptyState
        className="mt-2"
        icon={Gauge}
        title="Velocity tracks the B2B funnel from entry to close"
        hint="This scope holds only B2C brands, which have no MQLs or opportunities."
        action={{ label: "Open triggers", onClick: () => onOpenTab("triggers") }}
      />
    );
  }

  const dimensionLabel = VELOCITY_DIMENSIONS.find((d) => d.id === dimension)?.label ?? "Segment";
  const intervalColumns: Column<VelocityRow>[] = VELOCITY_INTERVALS.map(({ id, label }) => ({
    key: id,
    label,
    right: true,
    sort: (r) => r.averages[id] ?? -1,
    csv: (r) => {
      const average = r.averages[id];
      return average === null ? "" : average.toFixed(1);
    },
    cell: (r) => {
      const average = r.averages[id];
      if (r.belowMinimum) return <span className="text-xs text-muted-foreground">No average</span>;
      if (average === null) return <span className="text-xs text-muted-foreground">Too few ({r.samples[id]})</span>;
      return fmtDays(average);
    },
  }));

  const columns: Column<VelocityRow>[] = [
    { key: "segment", label: dimensionLabel, sort: (r) => r.segment, csv: (r) => r.segment, cell: (r) => r.segment },
    { key: "records", label: "Records", right: true, sort: (r) => r.records, csv: (r) => r.records, cell: (r) => r.records },
    ...intervalColumns,
    {
      key: "note", label: "Note",
      csv: (r) => (r.belowMinimum ? "Below the minimum" : ""),
      cell: (r) => (r.belowMinimum ? <span className="text-xs text-muted-foreground" data-testid="below-minimum">Below the minimum</span> : null),
    },
  ];

  return (
    <div className="space-y-4 pt-2">
      <div className="grid gap-3 sm:grid-cols-3">
        {velocityTiles(total, "All seeded history").map((view) => <GovernedKpiTile key={view.name} {...view} />)}
      </div>
      <Note>
        Computed from each contact's stage history. The stage list has no opportunity stage, so opportunity reads as
        SQL and close reads as Customer. A segment needs {plural(MIN_SEGMENT_RECORDS, "record")} to show an average, and a
        step with fewer than that stays blank even in a larger segment.
      </Note>
      <div className="max-w-xs">
        <PickList
          label="Segment by"
          value={dimension}
          onChange={(value) => setDimension(value as VelocityDimension)}
          options={VELOCITY_DIMENSIONS.map((d) => ({ value: d.id, label: d.label }))}
        />
      </div>
      <VelocityChart rows={rows} dimensionLabel={dimensionLabel} />
      <DataList
        key={dimension}
        id="automation-velocity"
        rows={rows}
        columns={columns}
        text={(r) => r.segment}
        empty={<EmptyState icon={Gauge} title="Velocity shows how long each funnel step takes" hint="No lead sits in this scope." action={{ label: "Open lead routing", onClick: () => onOpenTab("routing") }} />}
      />
    </div>
  );
}
