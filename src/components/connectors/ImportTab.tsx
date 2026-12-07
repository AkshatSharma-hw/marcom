/** FR-5.3.03. Upload or feed, row-by-row validation, inline correction, then the saved lists. */

import { useState } from "react";
import { FileCheck, FileUp, Upload } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { CardHeading } from "@/components/platform/CardHeading";
import { PickList, SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  parseResultsCsv, previewRows, resultColumns, sampleResultsCsv, type ResultsPreview,
} from "@/data/enterprise/connectors";
import { fmtDateShort, plural } from "@/lib/format";
import { ResultsLists } from "./ResultsLists";
import { StagedRowsTable } from "./shared";
import type { ConnectorsEnv } from "./useConnectorsEnv";

const PASTED_FILE = "pasted-results.csv";

export function ImportTab({ env }: { env: ConnectorsEnv }) {
  const uploadable = env.visibleSetups.filter(
    (s) => s.status === "Live" && env.channelOf(s.channelId)?.kind !== "retail-media" && env.canUpload(s.channelId, s.brandId),
  );
  const [setupId, setSetupId] = useState("");
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState(PASTED_FILE);
  const [preview, setPreview] = useState<ResultsPreview | null>(null);
  const [editable, setEditable] = useState<ReadonlySet<number>>(new Set());

  const setup = uploadable.find((s) => s.id === setupId) ?? uploadable[0];
  const template = setup && env.templateOf(setup.channelId);
  const brandCampaigns = env.campaigns.filter((c) => c.brandId === setup?.brandId);
  const sampleCampaign = brandCampaigns.find((c) => c.status === "Live") ?? brandCampaigns[0];
  const valid = preview?.rows.filter((r) => !r.error) ?? [];
  const rejected = preview?.rows.filter((r) => r.error) ?? [];

  const reset = () => {
    setPreview(null);
    setEditable(new Set());
  };

  const check = () => {
    if (!setup || !template) return;
    const read = parseResultsCsv(text, env.importContext(setup, template));
    setPreview(read);
    setEditable(new Set(read.rows.filter((r) => r.error).map((r) => r.row)));
    /* A refused file leaves a line in the history. What was entered stays on screen. */
    if (read.fileError) env.logRejectedFile(read.fileError, read.rows.length, setup, fileName);
  };

  const correct = (row: number, column: string, value: string) => {
    if (!preview || !setup || !template) return;
    const rows = preview.rows.map((r) => (r.row === row ? { ...r, cells: { ...r.cells, [column]: value } } : r));
    setPreview(previewRows(rows, env.importContext(setup, template)));
  };

  const commit = () => {
    if (!preview || preview.fileError || !setup || !template || valid.length === 0) return;
    const batch = env.importRows(preview.rows, setup, template, "CSV upload", fileName);
    toast.success(`${plural(batch.accepted, "row")} imported${batch.rejected > 0 ? `, ${batch.rejected} kept below to correct` : ""}`);
    setText("");
    setFileName(PASTED_FILE);
    reset();
  };

  const feed = () => {
    if (!setup || !template) return;
    const { week, accepted } = env.runFeed(setup, template);
    if (!week) toast.info("This feed is up to date.");
    else if (accepted === 0) toast.info(`No campaign of yours ran in the week of ${fmtDateShort(week)}.`);
    else toast.success(`Feed brought ${plural(accepted, "row")} for the week of ${fmtDateShort(week)}`);
  };

  const load = (next: string, name: string) => {
    setText(next);
    setFileName(name);
    reset();
  };

  return (
    <div className="space-y-4">
      {setup && template ? (
        <Card>
          <CardHeading title="Import results" className="pb-2" />
          <CardContent className="space-y-3">
            <div className="max-w-xl">
              <PickList
                id="import-connector"
                label="Connector"
                value={setup.id}
                onChange={(value) => { setSetupId(value); reset(); }}
                options={uploadable.map((s) => ({
                  value: s.id,
                  label: `${env.channelName(s.channelId)}, ${env.brandName(s.brandId)}, ${env.productName(s.productId)}`,
                }))}
                hint="Live connectors you may upload to. Retail media arrives on its own tab."
              />
            </div>
            {env.agency && (
              <p className="text-xs text-muted-foreground">
                {env.agency.agencyName ?? "Your agency"} may upload for its assigned campaigns only: {env.campaigns.map((c) => c.id).join(", ") || "none in this scope"}.
              </p>
            )}
            <p className="text-xs text-muted-foreground">Columns: <span className="font-mono">{resultColumns(template).join(", ")}</span></p>
            <Textarea
              aria-label="Results CSV"
              className="min-h-28 font-mono text-xs"
              placeholder="Paste a CSV, or choose a file below"
              value={text}
              onChange={(e) => { setText(e.target.value); reset(); }}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="file"
                accept=".csv,text/csv"
                className="w-64"
                aria-label="Upload results CSV"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) load(await file.text(), file.name);
                }}
              />
              {sampleCampaign && (
                <>
                  <Button variant="outline" size="sm" onClick={() => load(sampleResultsCsv(template, sampleCampaign.id), "sample-results.csv")}>Use sample file</Button>
                  <Button variant="outline" size="sm" onClick={() => load(sampleResultsCsv(template, sampleCampaign.id, { missingCampaign: true }), "sample-missing-campaign.csv")}>
                    Use sample with missing IDs
                  </Button>
                </>
              )}
              <Button size="sm" disabled={!text.trim()} onClick={check}><Upload className="mr-1 h-3 w-3" aria-hidden="true" /> Check file</Button>
              <span className="ml-auto flex flex-wrap items-center gap-2">
                <ExternalDataLabel feed="m5.3-partner-results" compact />
                <SimulatedChip />
                <Button variant="outline" size="sm" onClick={feed}>Run API feed</Button>
              </span>
            </div>
          </CardContent>
        </Card>
      ) : (
        <EmptyState
          icon={FileUp}
          title="Nothing to upload to here"
          hint="Results go to a live connector, uploaded by its channel owner or an agency assigned to the campaign."
        />
      )}

      {preview && template && (
        <Card data-testid="import-preview">
          <CardHeading title={<>Check of {fileName}</>} icon={<FileCheck />} className="pb-2" />
          <CardContent className="space-y-3">
            {preview.fileError && (
              <p role="alert" data-testid="file-error" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                {preview.fileError}
              </p>
            )}
            {preview.rows.length > 0 && (
              <>
                <StagedRowsTable columns={resultColumns(template)} rows={preview.rows} editable={editable} onChange={correct} />
                <div className="flex flex-wrap items-center gap-3">
                  <Button disabled={Boolean(preview.fileError) || valid.length === 0} onClick={commit}>
                    Import {plural(valid.length, "valid row")}
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    {preview.fileError
                      ? "Nothing imports while the file is rejected. Enter the campaign IDs above to release it."
                      : rejected.length > 0
                        ? `${plural(rejected.length, "row")} rejected. Correct them here, or import and correct them later below.`
                        : "Every row passed the template."}
                  </span>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      <ResultsLists env={env} />
    </div>
  );
}
