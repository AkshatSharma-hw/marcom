/** FR-6.3.01. The intake folder: uploads not yet approved, and what each one still needs. */

import { FolderInput } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { submissionBlock, type AssetView } from "@/data/enterprise/dam";
import { MediaThumb, StageBadge } from "./shared";
import type { DamEnv } from "./useDamEnv";

const missingText = (a: AssetView): string => a.missing.join(", ");

export function IntakeTab({ env, onOpen, onUpload }: { env: DamEnv; onOpen: (id: string) => void; onUpload: () => void }) {
  const rows = env.scopedAssets.filter((a) => a.status === "Intake");
  /* Same submit and toast as the sheet's Approval tab. */
  const submit = (a: AssetView) => {
    const made = env.submit(a);
    if (made.route === "Fast track") toast.success(`${a.id} fast tracked and approved`);
    else toast.warning(`${a.id} routed to full review`);
  };
  const columns: Column<AssetView>[] = [
    { key: "thumb", label: "Preview", cell: (a) => <MediaThumb mediaType={a.mediaType} seed={a.id} className="h-10 w-14" /> },
    {
      key: "asset",
      label: "File",
      cell: (a) => <><span className="block max-w-xs truncate">{a.name}</span><span className="font-mono text-xs text-muted-foreground">{a.id}</span></>,
      sort: (a) => a.name,
      csv: (a) => `${a.id} ${a.name}`,
    },
    { key: "brand", label: "Brand", cell: (a) => env.brandName(a.brandId), sort: (a) => env.brandName(a.brandId), csv: (a) => env.brandName(a.brandId) },
    { key: "stage", label: "Status", cell: (a) => <StageBadge stage={a.stage} />, sort: (a) => a.stage, csv: (a) => a.stage },
    {
      key: "missing",
      label: "Missing",
      cell: (a) => (a.missing.length > 0 ? <span data-testid="dam-missing">{missingText(a)}</span> : "Nothing"),
      sort: missingText,
      csv: missingText,
    },
    { key: "uploaded", label: "Uploaded by", cell: (a) => (a.uploadedByStakeholderId ? env.personName(a.uploadedByStakeholderId) : "Seeded"), csv: (a) => (a.uploadedByStakeholderId ? env.personName(a.uploadedByStakeholderId) : "Seeded") },
    {
      key: "open",
      label: "Actions",
      cell: (a) => (
        <div className="flex flex-wrap gap-1">
          {/* DAM-009: a ready asset is submitted from its row, by whoever may submit it in the sheet. */}
          {a.stage === "Ready for approval" && env.canEdit(a) && submissionBlock(a, env.reviews.records, undefined, env.claims.records) === null && (
            <Button size="sm" onClick={() => submit(a)}>Submit for approval</Button>
          )}
          <Button variant="ghost" size="sm" aria-label={`Open ${a.id}`} onClick={() => onOpen(a.id)}>Open</Button>
        </div>
      ),
    },
  ];
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        Nothing here reaches a channel. Required: market, channel, claim ID, usage rights and expiry date. Open a file to finish it and submit it for approval.
      </p>
      <DataList
        id="dam-intake"
        rows={rows}
        columns={columns}
        text={(a) => `${a.id} ${a.name} ${env.brandName(a.brandId)} ${missingText(a)}`}
        statusOf={(a) => a.stage}
        statusLabel="statuses"
        empty={
          <EmptyState
            icon={FolderInput}
            title="The intake folder holds uploads until their metadata is complete and they are approved."
            {...(env.canUpload ? { action: { label: "Upload a master", onClick: onUpload } } : {})}
          />
        }
      />
    </div>
  );
}
