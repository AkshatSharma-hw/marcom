/**
 * FR-7.3.02 and the ad-upload half of FR-X1.03. Audiences come from M2.2. The upload
 * is simulated; the ads consent gate it passes through is the real one, and every run
 * writes its count to the privacy enforcement log.
 */

import { useState } from "react";
import { Upload, Users } from "lucide-react";
import { toast } from "sonner";

import { FilteredEmpty } from "@/components/automation/detailKit";
import { filterTone } from "@/components/platform/tones";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { MATCH_RATE_THRESHOLD_PCT, matchWarning, type UploadRow } from "@/data/enterprise/adtech";
import { fmtStamp, plural } from "@/lib/format";
import { PersonaAudienceDialog } from "./PersonaAudienceDialog";
import { BlockedLine, TabNote, UploadBadge, WarningLine } from "./shared";
import { adtechActions, type AdtechEnv } from "./useAdtechEnv";

const RUNS = ["Completed", "Failed", "Not uploaded"] as const;
type RunFilter = "all" | (typeof RUNS)[number];

const runOf = (row: UploadRow): (typeof RUNS)[number] => row.latest?.status ?? "Not uploaded";

export function AudienceTab({ env }: { env: AdtechEnv }) {
  const [building, setBuilding] = useState(false);
  const [run, setRun] = useState<RunFilter>("all");
  const all = env.uploadList;
  const shown = run === "all" ? all : all.filter((r) => runOf(r) === run);
  const actions = adtechActions(env);
  const canBuild = env.scopedBrandIds.some(env.canUpload);

  const send = (row: UploadRow, retry = false) => {
    const upload = actions.upload(row, retry);
    if (upload.status === "Failed") {
      toast.error(`${row.destination.name} failed: ${upload.failureReason}`);
      return;
    }
    toast.success(`${plural(upload.uploaded, "row")} uploaded, ${upload.removedForConsent} removed for consent (simulated)`);
  };

  const columns: Column<UploadRow>[] = [
    {
      key: "audience",
      label: "Audience",
      sort: (r) => r.audience.name,
      csv: (r) => r.audience.name,
      cell: (r) => (
        <div className="min-w-44">
          <div className="font-medium">{r.audience.name}</div>
          <div className="text-xs text-muted-foreground">{env.brandName(r.audience.brandId)}, {r.audience.status}</div>
        </div>
      ),
    },
    { key: "destination", label: "Ad platform", sort: (r) => r.destination.name, csv: (r) => r.destination.name, cell: (r) => r.destination.name },
    { key: "members", label: "Members", right: true, sort: (r) => r.members, csv: (r) => r.members, cell: (r) => r.members },
    {
      key: "removed",
      label: "No ads consent",
      right: true,
      sort: (r) => r.wouldRemove,
      csv: (r) => r.wouldRemove,
      cell: (r) => r.wouldRemove,
    },
    {
      key: "uploaded",
      label: "Last uploaded",
      right: true,
      sort: (r) => r.lastSuccess?.uploaded ?? 0,
      csv: (r) => r.lastSuccess?.uploaded ?? "",
      cell: (r) =>
        r.lastSuccess ? (
          <div>
            {r.lastSuccess.uploaded}
            {env.showsAccountsFor(r.audience.brandId) && r.lastSuccess.accountsCovered > 0 && (
              <div className="text-xs text-muted-foreground">{plural(r.lastSuccess.accountsCovered, "account")}</div>
            )}
          </div>
        ) : (
          "None"
        ),
    },
    {
      key: "match",
      label: "Match rate",
      sort: (r) => r.lastSuccess?.matchRatePct ?? -1,
      csv: (r) => r.lastSuccess?.matchRatePct?.toFixed(1) ?? "",
      cell: (r) => {
        const warning = r.lastSuccess && matchWarning(r.lastSuccess);
        return (
          <div className="min-w-40">
            <span className="tabular-nums">{r.lastSuccess?.matchRatePct === null || !r.lastSuccess ? "No upload yet" : `${r.lastSuccess.matchRatePct.toFixed(1)}%`}</span>
            {warning && <WarningLine>{warning}</WarningLine>}
          </div>
        );
      },
    },
    {
      key: "status",
      label: "Last run",
      sort: (r) => r.latest?.status ?? "Not uploaded",
      csv: (r) => r.latest?.status ?? "Not uploaded",
      cell: (r) => (
        <div className="min-w-40 space-y-1">
          <UploadBadge status={r.latest?.status ?? "Not uploaded"} />
          {r.latest?.status === "Failed" && (
            <>
              <BlockedLine>{r.latest.failureReason}</BlockedLine>
              <div className="text-xs text-muted-foreground">
                {r.lastSuccess ? `Last success ${fmtStamp(r.lastSuccess.at)}` : "No successful upload yet"}
              </div>
            </>
          )}
          {r.latest?.status === "Completed" && <div className="text-xs text-muted-foreground">{fmtStamp(r.latest.at)}</div>}
        </div>
      ),
    },
    {
      key: "actions",
      label: "Actions",
      cell: (r) => {
        const retry = r.latest?.status === "Failed";
        /* ADT-007: the Paid Media Manager may retry a failed upload, not start a new one. */
        const allowed = retry ? env.canRetry(r.audience.brandId) : env.canUpload(r.audience.brandId);
        if (!allowed) return <span className="text-xs text-muted-foreground">View only</span>;
        if (r.blockers.length > 0) return <span className="block max-w-44 text-xs text-muted-foreground">{r.blockers.join(" ")}</span>;
        return (
          <Button size="sm" variant="outline" aria-label={`${retry ? "Retry" : "Upload"} ${r.audience.name} to ${r.destination.name}`} onClick={() => send(r, retry)}>
            <Upload className="mr-1 h-3 w-3" aria-hidden="true" /> {retry ? "Retry" : "Upload"}
          </Button>
        );
      },
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <ExternalDataLabel feed="m7.3-meta-match-rate" compact />
        <ExternalDataLabel feed="m7.3-google-match-rate" compact />
        <SimulatedChip>Simulated upload, real consent gate</SimulatedChip>
      </div>
      <TabNote>
        Each upload removes people without ads consent and logs the count in the privacy enforcement log. A match rate below {MATCH_RATE_THRESHOLD_PCT.toFixed(1)}% warns. An audience built from a persona is saved to the customer data platform as well.
      </TabNote>
      {all.length > 0 && (
        <StatusFilterCards<RunFilter>
          label="Filter audience uploads by last run"
          value={run}
          onChange={setRun}
          options={[
            { value: "all", label: "All uploads", count: all.length },
            ...RUNS.map((value) => ({
              value,
              label: value,
              count: all.filter((r) => runOf(r) === value).length,
              // As the last-run pill does: an upload not yet made reads as a draft.
              tone: filterTone(value === "Not uploaded" ? "Draft" : value),
            })),
          ]}
        />
      )}
      <DataList
        id="adtech-uploads"
        rows={shown}
        outside={{ total: all.length, active: run !== "all", onClear: () => setRun("all"), keepStatusFilter: true }}
        columns={columns}
        text={(r) => `${r.audience.name} ${r.destination.name} ${env.brandName(r.audience.brandId)}`}
        statusOf={(r) => r.latest?.status ?? "Not uploaded"}
        statusLabel="last runs"
        actions={canBuild ? <Button size="sm" onClick={() => setBuilding(true)}>Build from persona</Button> : undefined}
        empty={
          all.length > 0 ? (
            <FilteredEmpty onClear={() => setRun("all")}>No audience upload in this scope has that last run.</FilteredEmpty>
          ) : (
            <EmptyState
              icon={Users}
              title="Ad audiences come from the customer data platform, or from a persona."
              {...(canBuild ? { action: { label: "Build from persona", onClick: () => setBuilding(true) } } : {})}
            />
          )
        }
      />
      {building && <PersonaAudienceDialog env={env} onClose={() => setBuilding(false)} />}
    </div>
  );
}
