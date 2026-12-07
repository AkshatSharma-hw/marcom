/**
 * FR-6.2.04. What is live, every delivery with its publish time and response
 * status, and the failure control. No API exists: every call here is a local
 * record, and the response panel reads the live version.
 */

import { useState } from "react";
import { Globe, RefreshCw, Send } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DataList, type Column } from "@/components/programs/DataList";
import { SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  CHANNEL_LABELS, DELIVERY_CHANNELS, deliveriesNewestFirst, deliveryResponse, hostFor,
  type BrandDomain, type DeliveryChannel, type DeliveryRecord, type LiveVersion,
} from "@/data/enterprise/dxp";
import { fmtStamp } from "@/lib/format";

import { StateBadge } from "./shared";
import type { DxpActions, DxpEnv } from "./useDxpEnv";
import { FailNextSwitch } from "./WorkflowPanel";

function ResponsePanel({ env, live }: { env: DxpEnv; live: LiveVersion }) {
  const [channel, setChannel] = useState<DeliveryChannel>("web");
  const response = deliveryResponse(live.id, live, channel, hostFor(live.brandId, channel, env.seed.domains));
  return (
    <Card>
      <CardHeading
        title={<>API response for {live.title}</>}
        right={
          <>
            <SimulatedChip />
          </>
        }
        className="pb-2"
      />
      <CardContent className="space-y-2">
        <Tabs value={channel} onValueChange={(next) => setChannel(next as DeliveryChannel)}>
          <TabsList className="h-8">
            {DELIVERY_CHANNELS.map((c) => <TabsTrigger key={c} value={c} className="text-xs">{CHANNEL_LABELS[c]}</TabsTrigger>)}
          </TabsList>
        </Tabs>
        <p className="break-all font-mono text-xs text-muted-foreground">GET {response.url} · {response.status}</p>
        <pre data-testid="api-response" className="max-h-64 overflow-auto rounded-md border bg-muted p-3 font-mono text-xs">{response.body}</pre>
      </CardContent>
    </Card>
  );
}

export function DeliveryTab({ env, actions }: { env: DxpEnv; actions: DxpActions }) {
  const [viewing, setViewing] = useState<string | null>(null);
  const shown = env.scopedLive.find((l) => l.id === viewing);

  const retry = (entryId: string) => {
    const result = env.publishEntry(entryId);
    if (result.refusal) toast.error(result.refusal);
    else if (result.check) toast.error(result.check.summary.join(" "));
    else if (result.delivered) toast.success(`Version ${result.version} delivered to web and app (simulated)`);
    else toast.error(`Version ${result.version} failed to deliver. The live version has not changed.`);
  };

  const liveColumns: Column<LiveVersion>[] = [
    {
      key: "entry",
      label: "Entry",
      sort: (r) => r.title,
      csv: (r) => r.title,
      cell: (r) => <button type="button" className="text-left font-medium text-info hover:underline" onClick={() => actions.openEntry(r.id)}>{r.title}</button>,
    },
    { key: "brand", label: "Brand", sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId), cell: (r) => env.brandName(r.brandId) },
    { key: "version", label: "Live version", right: true, sort: (r) => r.version, csv: (r) => `v${r.version}`, cell: (r) => `v${r.version}` },
    { key: "published", label: "Published (UTC)", sort: (r) => r.publishedAt, csv: (r) => r.publishedAt, cell: (r) => fmtStamp(r.publishedAt) },
    {
      key: "working",
      label: "Working copy",
      sort: (r) => env.entryOf(r.id)?.state ?? "",
      csv: (r) => env.entryOf(r.id)?.state ?? "",
      cell: (r) => {
        const entry = env.entryOf(r.id);
        return entry ? <StateBadge state={entry.state} /> : null;
      },
    },
    {
      key: "view",
      label: "API",
      cell: (r) => <Button variant="ghost" size="sm" className="h-7" aria-label={`View the API response for ${r.title}`} onClick={() => setViewing(r.id)}>View response</Button>,
    },
  ];

  const deliveryColumns: Column<DeliveryRecord>[] = [
    { key: "entry", label: "Entry", sort: (r) => r.title, csv: (r) => r.title, cell: (r) => r.title },
    { key: "kind", label: "Call", sort: (r) => r.kind, csv: (r) => r.kind, cell: (r) => r.kind },
    { key: "version", label: "Version", right: true, sort: (r) => r.version, csv: (r) => `v${r.version}`, cell: (r) => `v${r.version}` },
    { key: "channel", label: "Channel", sort: (r) => r.channel, csv: (r) => CHANNEL_LABELS[r.channel], cell: (r) => CHANNEL_LABELS[r.channel] },
    { key: "at", label: "Publish time (UTC)", sort: (r) => r.attempt, csv: (r) => r.at, cell: (r) => fmtStamp(r.at) },
    {
      key: "status",
      label: "Response",
      sort: (r) => r.status,
      csv: (r) => `${r.status} ${r.outcome}`,
      cell: (r) => <StatusBadge status={r.outcome === "Failed" ? "Failed" : "Succeeded"}>{`${r.status} ${r.outcome}`}</StatusBadge>,
    },
    {
      key: "after",
      label: "Live after",
      sort: (r) => r.liveVersionAfter,
      csv: (r) => (r.liveVersionAfter > 0 ? `v${r.liveVersionAfter}` : "Nothing live"),
      cell: (r) => (r.liveVersionAfter > 0 ? `v${r.liveVersionAfter}` : "Nothing live"),
    },
    { key: "endpoint", label: "Endpoint", csv: (r) => r.endpoint, cell: (r) => <span className="font-mono text-xs">{r.endpoint}</span> },
  ];

  const domainColumns: Column<BrandDomain>[] = [
    { key: "brand", label: "Brand", sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId), cell: (r) => env.brandName(r.brandId) },
    { key: "channel", label: "Channel", sort: (r) => r.channel, csv: (r) => CHANNEL_LABELS[r.channel], cell: (r) => CHANNEL_LABELS[r.channel] },
    { key: "host", label: "Domain", sort: (r) => r.host, csv: (r) => r.host, cell: (r) => <span className="font-mono text-xs">{r.host}</span> },
  ];

  return (
    <div className="space-y-4">
      {env.failures.map((failure) => (
        <div key={failure.entry.id} role="alert" data-testid="delivery-alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          <div>
            <p className="font-medium">
              {failure.entry.title}: v{failure.version} failed to deliver ({failure.status}).{" "}
              {failure.liveVersion > 0 ? `v${failure.liveVersion} is still live.` : "Nothing was live, so nothing changed."}
            </p>
            <p className="text-xs">Last success: {failure.lastSuccessAt ? `${fmtStamp(failure.lastSuccessAt)} UTC` : "none yet"}. The editor has been alerted once.</p>
          </div>
          {env.canEdit && (
            <Button size="sm" variant="outline" onClick={() => retry(failure.entry.id)}>
              <RefreshCw className="mr-1 h-3 w-3" aria-hidden="true" /> Retry delivery
            </Button>
          )}
        </div>
      ))}

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="space-y-0.5">
            <p className="text-sm font-medium">Simulated delivery API</p>
            <p className="text-xs text-muted-foreground">No connector exists. Each publish calls web and app together and writes a local record.</p>
          </div>
          <FailNextSwitch env={env} />
        </CardContent>
      </Card>

      <Card>
        <CardHeading title="Live versions" className="pb-2" />
        <CardContent>
          <DataList
            id="dxp-live"
            rows={env.scopedLive}
            columns={liveColumns}
            text={(r) => r.title}
            empty={<EmptyState icon={Send} title="Published entries appear here with the version web and app are serving." action={{ label: "Go to entries", onClick: () => actions.openTab("entries") }} />}
          />
        </CardContent>
      </Card>

      {shown && <ResponsePanel key={shown.id} env={env} live={shown} />}

      <Card>
        <CardHeading
          title="Deliveries"
          right={
            <>
              <ExternalDataLabel feed="m6.2-delivery-status" />
            </>
          }
          className="pb-2"
        />
        <CardContent>
          <DataList
            id="dxp-deliveries"
            rows={deliveriesNewestFirst(env.scopedDeliveries)}
            columns={deliveryColumns}
            defaultHidden={["endpoint"]}
            text={(r) => `${r.title} ${r.status}`}
            statusOf={(r) => r.outcome}
            statusLabel="outcomes"
            empty={<EmptyState icon={Send} title="Each delivery to web and app is logged here with its response." action={{ label: "Go to entries", onClick: () => actions.openTab("entries") }} />}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeading title="Brand domains" className="pb-2" />
        <CardContent>
          <DataList
            id="dxp-domains"
            rows={env.scopedDomains}
            columns={domainColumns}
            text={(r) => `${env.brandName(r.brandId)} ${r.host}`}
            empty={<EmptyState icon={Globe} title="Each brand delivers to its own domains." action={{ label: "Go to entries", onClick: () => actions.openTab("entries") }} />}
          />
        </CardContent>
      </Card>
    </div>
  );
}
