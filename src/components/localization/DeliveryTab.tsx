/**
 * FR-6.4.05. Approved translations and what happened to them. A field the target left
 * empty shows in the source language with its flag, and a failed delivery shows the
 * last successful sync with a retry.
 */

import { Flag, PackageCheck, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { LocaleChip, LocaleText } from "@/components/marcomm/LocaleText";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DataList, type Column } from "@/components/programs/DataList";
import { SimulatedChip } from "@/components/programs/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DELIVERY_TARGETS, deliveriesNewestFirst, lastSyncAt, localeFields, type LocaleDelivery, type LocaleVersion, type TranslationTask,
} from "@/data/enterprise/localization";
import { fmtStamp, plural } from "@/lib/format";

import { PublishPanel } from "./PublishPanel";
import { FlagLine, MarketStatusBadge, SimulatedNote } from "./shared";
import type { LocalizationActions, LocalizationEnv } from "./useLocalizationEnv";

interface VersionRow {
  id: string;
  task: TranslationTask;
  version: LocaleVersion | undefined;
  liveVersion: number;
  title: string;
  market: string;
  brand: string;
  flagged: number;
}

interface LogRow extends LocaleDelivery {
  title: string;
}

function VersionView({ env, task, version }: { env: LocalizationEnv; task: TranslationTask; version: LocaleVersion }) {
  const labelOf = env.labelFor(task);
  return (
    <Card data-testid="locale-version">
      <CardHeader className="pb-2">
        <CardTitle>{env.entryTitle(task.entryId)}, {env.marketOf(task.marketId).name}, v{version.version}</CardTitle>
        <div className="flex flex-wrap gap-1" data-testid="locale-tags">
          {version.tags.map((tag) => <Badge key={tag} variant="outline" className="font-normal">{tag}</Badge>)}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {localeFields(version, env.keysOf(task)).map((field) => (
          <div key={field.key} className="space-y-1 border-t pt-2" data-testid="locale-field" data-field={field.key} data-fallback={field.fallback}>
            <p className="text-xs text-muted-foreground">{labelOf(field.key)}</p>
            <LocaleText locale={field.locale}>{field.text}</LocaleText>
            {field.fallback && <FlagLine>No {task.locale} text was delivered for this field, so it falls back to {version.sourceLocale}.</FlagLine>}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export function DeliveryTab({ env, actions, taskId }: { env: LocalizationEnv; actions: LocalizationActions; taskId: string | null }) {
  const rows = env.visibleTasks
    .filter((task) => task.status === "Approved" || env.versionOf(task))
    .map((task): VersionRow => {
      const version = env.versionOf(task);
      return {
        id: task.id,
        task,
        version,
        liveVersion: env.liveOf(task)?.version ?? 0,
        title: env.entryTitle(task.entryId),
        market: env.marketOf(task.marketId).name,
        brand: env.brandName(task.brandId),
        flagged: version?.fallbackFields.length ?? 0,
      };
    });
  const selected = rows.find((r) => r.id === taskId);
  const log = deliveriesNewestFirst(env.visibleDeliveries).map((row): LogRow => ({ ...row, title: env.entryTitle(row.entryId) }));

  const retry = (id: string) => {
    const result = env.deliverTask(id);
    if (result.refusal) toast.error(result.refusal);
    else if (result.delivered) toast.success("Delivered to Contentful and the DAM (simulated)");
    else toast.error("Delivery failed again. Nothing changed.");
  };

  const columns: Column<VersionRow>[] = [
    {
      key: "title",
      label: "Source item",
      sort: (r) => r.title,
      csv: (r) => r.title,
      cell: (r) => (
        <button type="button" className="text-left font-medium text-info hover:underline" onClick={() => actions.openTask("delivery", r.id)}>
          {r.title}
        </button>
      ),
    },
    { key: "market", label: "Market", sort: (r) => r.market, csv: (r) => r.market, cell: (r) => <span className="flex flex-wrap items-center gap-1">{r.market} <LocaleChip locale={r.task.locale} className="whitespace-nowrap" /></span> },
    { key: "brand", label: "Brand", sort: (r) => r.brand, csv: (r) => r.brand, cell: (r) => r.brand },
    { key: "status", label: "Task status", sort: (r) => r.task.status, csv: (r) => r.task.status, cell: (r) => <MarketStatusBadge status={r.task.status} /> },
    { key: "delivered", label: "Delivered", right: true, sort: (r) => r.version?.version ?? 0, csv: (r) => r.version?.version ?? "", cell: (r) => (r.version ? `v${r.version.version}` : "Not yet") },
    { key: "live", label: "Live", right: true, sort: (r) => r.liveVersion, csv: (r) => r.liveVersion || "", cell: (r) => (r.liveVersion ? `v${r.liveVersion}` : "Not live") },
    {
      key: "flags",
      label: "Flags",
      sort: (r) => r.flagged,
      csv: (r) => r.flagged,
      cell: (r) =>
        r.flagged > 0 ? (
          <span className="inline-flex items-center gap-1 text-xs text-warning" data-testid="version-flag">
            <Flag className="h-3 w-3" aria-hidden="true" /> {plural(r.flagged, "field")} on fallback
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">None</span>
        ),
    },
  ];

  const logColumns: Column<LogRow>[] = [
    { key: "at", label: "When", sort: (r) => r.at, csv: (r) => r.at, cell: (r) => `${fmtStamp(r.at)} UTC` },
    { key: "target", label: "Target", sort: (r) => r.target, csv: (r) => r.target, cell: (r) => r.target },
    { key: "title", label: "Source item", sort: (r) => r.title, csv: (r) => r.title, cell: (r) => r.title },
    { key: "locale", label: "Locale tag", sort: (r) => r.locale, csv: (r) => r.locale, cell: (r) => <LocaleChip locale={r.locale} className="whitespace-nowrap" /> },
    { key: "version", label: "Version", right: true, sort: (r) => r.version, csv: (r) => r.version, cell: (r) => `v${r.version}` },
    { key: "outcome", label: "Outcome", sort: (r) => r.outcome, csv: (r) => r.outcome, cell: (r) => <StatusBadge status={r.outcome === "Delivered" ? "Succeeded" : "Failed"} className="whitespace-nowrap">{r.outcome} ({r.status})</StatusBadge> },
    { key: "reference", label: "Reference", csv: (r) => r.reference, cell: (r) => <span className="font-mono text-xs">{r.reference}</span> },
  ];

  return (
    <div className="space-y-4">
      {env.failures.map((task) => (
        <div key={task.id} role="alert" data-testid="delivery-failure" className="space-y-1.5 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
          <p className="font-medium">Delivery of {env.entryTitle(task.entryId)} to {env.marketOf(task.marketId).name} failed. Nothing changed in Contentful or the DAM.</p>
          <p>
            Last successful sync:{" "}
            {DELIVERY_TARGETS.map((target) => {
              const at = lastSyncAt(env.visibleDeliveries, target);
              return `${target} ${at ? `${fmtStamp(at)} UTC` : "none yet"}`;
            }).join(", ")}.
          </p>
          {env.canManageBrand(task.brandId) && (
            <Button size="sm" variant="outline" onClick={() => retry(task.id)}>
              <RefreshCw className="mr-1 h-3 w-3" aria-hidden="true" /> Retry delivery
            </Button>
          )}
        </div>
      ))}

      <Card>
        <CardHeading
          title="Locale versions"
          right={
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                <ExternalDataLabel feed="m6.4-contentful-delivery" compact />
                <ExternalDataLabel feed="m6.4-contentful-live" compact />
                <SimulatedChip />
              </div>
            </>
          }
          className="pb-2"
        />
        <CardContent className="space-y-2">
          <DataList
            id="loc-versions"
            rows={rows}
            columns={columns}
            text={(r) => `${r.title} ${r.market} ${r.brand}`}
            statusOf={(r) => (r.liveVersion ? "Live" : r.version ? "Delivered, not live" : "Not delivered")}
            statusLabel="delivery states"
            empty={
              <EmptyState
                icon={PackageCheck}
                title="Approved translations show here"
                hint="A translation arrives once local review approves it."
                action={{ label: "Open local review", onClick: () => actions.openTab("review") }}
              />
            }
          />
          <SimulatedNote>No Contentful or DAM connection exists. A delivery writes a local record with the locale tags each system would receive.</SimulatedNote>
        </CardContent>
      </Card>

      {selected && (
        <div className="grid gap-3 xl:grid-cols-3">
          <div className="xl:col-span-2">
            {selected.version ? <VersionView env={env} task={selected.task} version={selected.version} /> : <p className="text-sm text-muted-foreground">This translation has not been delivered yet.</p>}
          </div>
          {!env.isVendor && <PublishPanel env={env} task={selected.task} />}
        </div>
      )}

      {log.length > 0 && (
        <Card>
          <CardHeading
            title="Delivery log"
            right={
              <>
                <ExternalDataLabel feed="m6.4-contentful-delivery" />
              </>
            }
            className="pb-2"
          />
          <CardContent>
            <DataList id="loc-delivery-log" rows={log} columns={logColumns} text={(r) => `${r.title} ${r.target} ${r.locale} ${r.reference}`} statusOf={(r) => r.outcome} statusLabel="outcomes" empty={null} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
