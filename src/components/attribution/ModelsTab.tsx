/** FR-8.1.01. Five models side by side, the default per brand, and the roll-up. */

import { useState } from "react";
import { ArrowRight, Layers } from "lucide-react";

import { ConfidenceChip } from "@/components/scorecard/GovernedKpiTile";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { CountChip } from "@/components/platform/CountChip";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  attributionFigure, attributionLens, figureConfidence, modelLabel, type BrandRollupRow, type ChannelModelRow, type ModelChange,
} from "@/data/enterprise/attribution";
import { periodLabel } from "@/data/enterprise/connectors";
import { fmtDateShort, plural } from "@/lib/format";
import { ATTRIBUTION_MODELS } from "@/services/attribution";
import { DefaultModelDialog } from "./DefaultModelDialog";
import { ModelComparisonChart } from "./ModelComparisonChart";
import { exact, num } from "./format";
import { Money, ShiftTable } from "./shared";
import type { AttributionEnv } from "./useAttributionEnv";

export function ModelsTab({ env, onCurrentPeriod }: { env: AttributionEnv; onCurrentPeriod: () => void }) {
  const [changing, setChanging] = useState(false);
  const [viewing, setViewing] = useState<ModelChange | null>(null);
  const { comparison, defaultModelKey } = env;

  const modelColumns: Column<ChannelModelRow>[] = ATTRIBUTION_MODELS.map((model) => ({
    key: model.key,
    label: model.key === defaultModelKey ? `${model.label} (default)` : model.label,
    right: true,
    cell: (r) => <span data-testid={`credit-${model.key}`} data-value={r.credited[model.key]}>{exact(r.credited[model.key])}</span>,
    sort: (r) => r.credited[model.key],
    csv: (r) => r.credited[model.key],
  }));
  const columns: Column<ChannelModelRow>[] = [
    { key: "channel", label: "Channel", cell: (r) => <span className="font-medium">{r.name}</span>, sort: (r) => r.name, csv: (r) => r.name },
    ...modelColumns,
    { key: "touches", label: "Touches", right: true, cell: (r) => r.touches, sort: (r) => r.touches, csv: (r) => r.touches },
    { key: "connector", label: "Connector results", right: true, cell: (r) => num(r.connectorCredited), sort: (r) => r.connectorCredited, csv: (r) => r.connectorCredited },
    {
      key: "adtech",
      label: "AdTech conversions",
      right: true,
      cell: (r) => (r.viewThrough > 0 ? `${r.adtechCredited}, ${r.viewThrough} view-through` : r.adtechCredited),
      sort: (r) => r.adtechCredited,
      csv: (r) => r.adtechCredited,
    },
    { key: "viewThrough", label: "View-through", right: true, cell: (r) => r.viewThrough, sort: (r) => r.viewThrough, csv: (r) => r.viewThrough },
    { key: "sources", label: "Sources", cell: (r) => r.sources.join(", "), sort: (r) => r.sources.join(), csv: (r) => r.sources.join(", ") },
  ];

  /* ATTR-001. The brand rows and their total share one name, whatever brand is picked. */
  const rollupLens = attributionLens("mixed");
  const rowLabel = (r: BrandRollupRow) => figureConfidence(
    attributionFigure({ brandId: r.id, model: r.model, currency: r.currency, periodId: env.periodId, modelKey: r.defaultModel, value: r.value, dictionary: env.dictionary }),
    env.tests,
  );
  const rollupColumns: Column<BrandRollupRow>[] = [
    { key: "brand", label: "Brand", cell: (r) => <span className="font-medium">{r.name}</span>, sort: (r) => r.name, csv: (r) => r.name },
    { key: "model", label: "Business model", cell: (r) => r.model, sort: (r) => r.model, csv: (r) => r.model },
    { key: "default", label: "Default model", cell: (r) => modelLabel(r.defaultModel), sort: (r) => r.defaultModel, csv: (r) => modelLabel(r.defaultModel) },
    {
      key: "credited",
      label: "Conversions credited, default model",
      right: true,
      cell: (r) => <span data-testid="brand-credited" data-value={r.defaultCredited}>{exact(r.defaultCredited)}</span>,
      sort: (r) => r.defaultCredited,
      csv: (r) => r.defaultCredited,
    },
    {
      key: "value",
      label: rollupLens.valueLabel,
      right: true,
      money: (r) => r.currency,
      cell: (r) => <Money value={r.value} currency={r.currency} />,
      sort: (r) => r.value,
      csv: (r) => r.value,
    },
    {
      key: "confidence",
      label: "Label",
      cell: (r) => <ConfidenceChip label={rowLabel(r)} />,
      sort: (r) => rowLabel(r) ?? "",
      csv: (r) => rowLabel(r) ?? "",
    },
  ];

  const changes = env.modelChanges.records.filter((c) => env.selectedBrandIds.includes(c.brandId));
  const changeColumns: Column<ModelChange>[] = [
    { key: "at", label: "Changed", cell: (r) => fmtDateShort(r.changedAt), sort: (r) => r.changedAt, csv: (r) => r.changedAt },
    { key: "brand", label: "Brand", cell: (r) => env.brandName(r.brandId), sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId) },
    {
      key: "change",
      label: "Default model",
      cell: (r) => <span className="inline-flex items-center gap-1">{modelLabel(r.from)} <ArrowRight className="h-3 w-3" aria-hidden="true" /> {modelLabel(r.to)}</span>,
      sort: (r) => r.to,
      csv: (r) => `${modelLabel(r.from)} to ${modelLabel(r.to)}`,
    },
    { key: "by", label: "By", cell: (r) => env.personName(r.changedBy), sort: (r) => env.personName(r.changedBy), csv: (r) => env.personName(r.changedBy) },
    { key: "reason", label: "Reason", cell: (r) => r.reason, csv: (r) => r.reason },
    { key: "actions", label: "Actions", cell: (r) => <Button size="sm" variant="ghost" onClick={() => setViewing(r)}>Before and after</Button> },
  ];

  return (
    <div className="space-y-4">
      {comparison.rows.length > 0 && (
        <ModelComparisonChart comparison={comparison} defaultModelKey={defaultModelKey} periodText={periodLabel(env.periodId)} />
      )}
      <Card>
        <CardHeading
          title={<>Conversions credited, {periodLabel(env.periodId)}</>}
          right={
            <>
              <span className="flex items-center gap-2">
                {/* ATTR-008: where the digital conversions come from. */}
                <ExternalDataLabel feed="m8.1-web-analytics" compact />
                <ExternalDataLabel feed="m8.1-tag-manager" compact />
                <ConfidenceChip label="Modelled" />
                {defaultModelKey && env.canSetDefault && <Button size="sm" onClick={() => setChanging(true)}>Change default model</Button>}
              </span>
            </>
          }
          className="pb-2"
        />
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground" data-testid="default-model">
            {defaultModelKey
              ? `Default model for ${env.brandName(env.brandId)}: ${modelLabel(defaultModelKey)}. The analytics director sets it.`
              : "Each brand keeps its own default model. Pick a brand to see or change it."}
          </p>
          <DataList
            id="attribution-models"
            rows={comparison.rows}
            columns={columns}
            text={(r) => r.name}
            statusOf={(r) => r.sources.join(", ")}
            statusLabel="sources"
            defaultHidden={["viewThrough", "sources"]}
            empty={<EmptyState icon={Layers} title="Nothing was credited in this period." hint="Credit shows here once a campaign has touches or a channel reports results." action={{ label: "Show the current quarter", onClick: onCurrentPeriod }} />}
          />
          <div className="overflow-x-auto rounded-md border" data-testid="model-totals">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Total</TableHead>
                  {ATTRIBUTION_MODELS.map((m) => <TableHead key={m.key} className="text-right">{m.label}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow>
                  <TableCell>All conversions, {env.isRollup ? "every brand in scope" : env.brandName(env.brandId)}</TableCell>
                  {ATTRIBUTION_MODELS.map((m) => (
                    <TableCell key={m.key} className="text-right tabular-nums" data-testid={`total-${m.key}`} data-value={comparison.totals[m.key]}>
                      {exact(comparison.totals[m.key])}
                    </TableCell>
                  ))}
                </TableRow>
              </TableBody>
            </Table>
          </div>
          <p className="text-xs text-muted-foreground">
            Models move credit between channels and never change the total.
            {comparison.unattributed > 0 ? ` ${exact(comparison.unattributed)} conversions sit on campaigns with no delivered touch, so no model can place them.` : ""}
            {" "}Connector results and AdTech conversions report against one channel, so every model credits them whole to it.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeading
          title={<>Brands and enterprise roll-up, {periodLabel(env.periodId)}</>}
          description="Each brand under its own default model. The brands add up to the enterprise line under the grid."
          right={
            <>
              {env.rollup.rows.length > 0 && <CountChip className="shrink-0">{plural(env.rollup.rows.length, "brand")}</CountChip>}
            </>
          }
          className="pb-2"
        />
        <CardContent className="space-y-2">
          <DataList
            id="attribution-rollup"
            rows={env.rollup.rows}
            columns={rollupColumns}
            text={(r) => r.name}
            empty={<p className="text-sm text-muted-foreground">No brand is in this scope. Widen the scope switcher to see brands here.</p>}
          />
          <p className="text-sm" data-testid="enterprise-total" data-value={env.rollup.defaultCredited}>
            Enterprise total: {exact(env.rollup.defaultCredited)} conversions under each brand's default model.{" "}
            <span data-testid="enterprise-value" data-value={env.rollup.value}>{env.money(env.rollup.value, env.rollup.currency)} {rollupLens.valueLabel.toLowerCase()}</span>. This is the sum of the brands above.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeading
          title="Default model log"
          description="Every change of a brand's default model, with who made it and why. Before and after opens the credit it moved."
          right={
            <>
              {changes.length > 0 && <CountChip className="shrink-0">{plural(changes.length, "change")}</CountChip>}
            </>
          }
          className="pb-2"
        />
        <CardContent>
          <DataList
            id="attribution-model-log"
            rows={changes}
            columns={changeColumns}
            text={(r) => `${env.brandName(r.brandId)} ${r.reason}`}
            empty={<p className="text-sm text-muted-foreground">No default model has changed yet. Each change lists here with its before and after.</p>}
          />
        </CardContent>
      </Card>

      {changing && defaultModelKey && <DefaultModelDialog env={env} current={defaultModelKey} onClose={() => setChanging(false)} />}
      <Dialog open={viewing !== null} onOpenChange={(open) => !open && setViewing(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Before and after</DialogTitle>
            <DialogDescription>
              {viewing ? `${modelLabel(viewing.from)} to ${modelLabel(viewing.to)} for ${env.brandName(viewing.brandId)}, ${periodLabel(viewing.periodId)}, as it stood on ${fmtDateShort(viewing.changedAt)}.` : ""}
            </DialogDescription>
          </DialogHeader>
          {viewing && <ShiftTable shifts={viewing.shifts} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
