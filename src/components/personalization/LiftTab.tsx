/**
 * FR-9.1.04. Lift is `testResult`, the same statistics as M8.2. A variant below the
 * minimum exposures has no lift value on screen or in the CSV.
 */

import { useMemo } from "react";
import { BarChart3 } from "lucide-react";

import { Panel } from "@/components/customers/shared";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DataList, type Column } from "@/components/programs/DataList";
import {
  LIFT_MEASURE, MINIMUM_EXPOSURES, brandLiftComparison, liftRows, type BrandLiftRow, type LiftRow,
} from "@/data/enterprise/personalization";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import type { PersonalizationEnv } from "./usePersonalizationEnv";

const pct = (value: number): string => `${value.toFixed(1)}%`;
const signed = (value: number): string => `${value >= 0 ? "+" : ""}${value.toFixed(1)}%`;
const count = (value: number): string => value.toLocaleString(DEFAULT_LOCALE);

interface ReportRow extends LiftRow {
  variantId: string;
  testName: string;
  unit: string;
}

export function LiftTab({ env }: { env: PersonalizationEnv }) {
  const rows = useMemo<ReportRow[]>(
    () =>
      env.scopedTests.flatMap((test) =>
        liftRows(test, env.rules.records.find((r) => r.id === test.ruleId)).map((row) => ({
          ...row,
          id: `${test.id}-${row.id}`,
          variantId: row.id,
          testName: test.name,
          unit: test.unit,
        })),
      ),
    [env.scopedTests, env.rules.records],
  );
  const brands = useMemo(
    () => brandLiftComparison(env.brandIds, env.scopedTests, env.rules.records, (id) => env.modelOf(id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- modelOf reads the frozen enterprise seed
    [env.brandIds, env.scopedTests, env.rules.records],
  );

  const columns: Column<ReportRow>[] = [
    { key: "variant", label: "Variant", cell: (r) => env.variantName(r.variantId), sort: (r) => env.variantName(r.variantId), csv: (r) => env.variantName(r.variantId) },
    { key: "test", label: "Test", cell: (r) => r.testName, sort: (r) => r.testName, csv: (r) => r.testName },
    { key: "exposures", label: "Exposures", right: true, cell: (r) => count(r.exposures), sort: (r) => r.exposures, csv: (r) => r.exposures },
    { key: "conversions", label: "Conversions", right: true, cell: (r) => count(r.conversions), sort: (r) => r.conversions, csv: (r) => r.conversions },
    { key: "unit", label: "Unit", cell: (r) => `Per ${r.unit}`, sort: (r) => r.unit, csv: (r) => r.unit },
    { key: "rate", label: "Rate", right: true, cell: (r) => (r.ratePct === null ? "No data" : pct(r.ratePct)), sort: (r) => r.ratePct ?? -1, csv: (r) => (r.ratePct === null ? "" : pct(r.ratePct)) },
    {
      key: "lift", label: "Lift vs control", right: true,
      cell: (r) => (r.result ? <span data-testid="lift-value">{signed(r.result.liftPct)}</span> : <span className="text-xs text-muted-foreground">{r.note}</span>),
      sort: (r) => r.result?.liftPct ?? Number.NEGATIVE_INFINITY,
      csv: (r) => (r.result ? signed(r.result.liftPct) : ""),
    },
    {
      key: "interval", label: "95% interval", right: true,
      cell: (r) => (r.result ? `${signed(r.result.ciLowPct)} to ${signed(r.result.ciHighPct)}` : ""),
      csv: (r) => (r.result ? `${signed(r.result.ciLowPct)} to ${signed(r.result.ciHighPct)}` : ""),
    },
    {
      key: "significant", label: "Significant",
      cell: (r) => {
        if (!r.result) return "";
        return r.result.significant ? <StatusBadge status="On track">Significant</StatusBadge> : <StatusBadge status="Draft">Not yet</StatusBadge>;
      },
      sort: (r) => (r.result?.significant ? 1 : 0),
      csv: (r) => (r.result ? (r.result.significant ? "Significant" : "Not yet") : ""),
    },
  ];

  const brandColumns: Column<BrandLiftRow>[] = [
    { key: "brand", label: "Brand", cell: (b) => env.brandName(b.id), sort: (b) => env.brandName(b.id), csv: (b) => env.brandName(b.id) },
    { key: "measure", label: "Measure", cell: (b) => `${b.measure} v${b.version}`, csv: (b) => `${b.measure} v${b.version}` },
    { key: "unit", label: "Unit", cell: (b) => `Per ${b.unit}`, sort: (b) => b.unit, csv: (b) => b.unit },
    { key: "tests", label: "Tests", right: true, cell: (b) => b.tests, sort: (b) => b.tests, csv: (b) => b.tests },
    { key: "exposures", label: "Exposures", right: true, cell: (b) => count(b.exposures), sort: (b) => b.exposures, csv: (b) => b.exposures },
    { key: "conversions", label: "Conversions", right: true, cell: (b) => count(b.conversions), sort: (b) => b.conversions, csv: (b) => b.conversions },
    { key: "rate", label: "Rate", right: true, cell: (b) => (b.ratePct === null ? "No data" : pct(b.ratePct)), sort: (b) => b.ratePct ?? -1, csv: (b) => (b.ratePct === null ? "" : pct(b.ratePct)) },
    {
      key: "best", label: "Best significant lift", right: true,
      cell: (b) => (b.bestLiftPct === null ? "None yet" : signed(b.bestLiftPct)),
      sort: (b) => b.bestLiftPct ?? Number.NEGATIVE_INFINITY,
      csv: (b) => (b.bestLiftPct === null ? "" : signed(b.bestLiftPct)),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <ExternalDataLabel feed="m9.1-variant-events" />
        <p className="text-sm text-muted-foreground">
          Lift is measured against each rule's control variant. Below {MINIMUM_EXPOSURES} exposures, on either side, no lift is shown. Counts are seeded and simulated.
        </p>
      </div>
      <DataList
        id="personalization-lift"
        rows={rows}
        columns={columns}
        text={(r) => `${env.variantName(r.variantId)} ${r.testName}`}
        statusOf={(r) => r.testName}
        statusLabel="tests"
        empty={<EmptyState icon={BarChart3} title="The lift report reads bandit tests, and none is in this scope." />}
      />
      {brands.length > 0 && (
        <Panel
          title="Brands side by side"
          note={`Every brand reads ${LIFT_MEASURE.name} v${LIFT_MEASURE.version}, a measure of this module rather than a KPI in the dictionary.`}
          action={<ExternalDataLabel feed="m9.1-variant-events" compact />}
        >
          <DataList
            id="personalization-brand-lift"
            rows={brands}
            columns={brandColumns}
            text={(b) => env.brandName(b.id)}
            empty={null}
          />
        </Panel>
      )}
    </div>
  );
}
