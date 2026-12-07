/** FR-6.1.01. The brief register. A brief opens in its own dialog. */

import { FileText, Plus } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { DataList, type Column } from "@/components/programs/DataList";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BRIEF_GUIDES, type CreativeBrief } from "@/data/enterprise/creative";
import { fmtDateShort } from "@/lib/format";
import { ProgressBadge } from "./shared";
import type { CreativeEnv } from "./useCreativeEnv";

interface TabProps {
  env: CreativeEnv;
  onOpen: (id: string) => void;
  onNew: () => void;
}

export function BriefsTab({ env, onOpen, onNew }: TabProps) {
  const columns: Column<CreativeBrief>[] = [
    { key: "id", label: "Brief", sort: (b) => b.id, csv: (b) => b.id, cell: (b) => <span className="font-mono text-xs">{b.id}</span> },
    {
      key: "title",
      label: "Title",
      sort: (b) => b.title,
      csv: (b) => b.title,
      cell: (b) => <button type="button" className="text-left text-info underline-offset-2 hover:underline" onClick={() => onOpen(b.id)}>{b.title}</button>,
    },
    { key: "brand", label: "Brand", sort: (b) => env.brandName(b.brandId), csv: (b) => env.brandName(b.brandId), cell: (b) => env.brandName(b.brandId) },
    { key: "product", label: "Product", sort: (b) => env.productName(b.productId), csv: (b) => env.productName(b.productId), cell: (b) => env.productName(b.productId) },
    { key: "campaign", label: "Campaign", sort: (b) => env.campaignName(b.campaignId), csv: (b) => env.campaignName(b.campaignId), cell: (b) => env.campaignName(b.campaignId) },
    {
      key: "style",
      label: "Style",
      sort: (b) => b.side,
      csv: (b) => `${b.side}: ${BRIEF_GUIDES[b.side].label}`,
      cell: (b) => <Badge variant="outline" className="font-normal">{b.side}: {BRIEF_GUIDES[b.side].label}</Badge>,
    },
    { key: "owner", label: "Owner", sort: (b) => env.personName(b.ownerStakeholderId), csv: (b) => env.personName(b.ownerStakeholderId), cell: (b) => env.personName(b.ownerStakeholderId) },
    {
      key: "proof",
      label: "Proof point",
      sort: (b) => (b.proofPoint.trim() ? 1 : 0),
      csv: (b) => (b.proofPoint.trim() ? "Yes" : "Missing"),
      cell: (b) => (b.proofPoint.trim() ? "Yes" : <span className="text-destructive">Missing</span>),
    },
    { key: "deadline", label: "Deadline", sort: (b) => b.deadline, csv: (b) => b.deadline, cell: (b) => fmtDateShort(b.deadline) },
    {
      key: "progress",
      label: "Progress",
      sort: (b) => env.progressOf(b),
      csv: (b) => env.progressOf(b),
      cell: (b) => (
        <span className="inline-flex flex-wrap items-center gap-1">
          <ProgressBadge progress={env.progressOf(b)} />
          {/* CRE-002: a brief with its lead reads "In review" until the lead decides. */}
          {b.leadReview?.state === "Waiting" && <StatusBadge status="Requested">In review</StatusBadge>}
          {b.leadReview?.state === "Changes requested" && <StatusBadge status="Changes requested">Sent back</StatusBadge>}
        </span>
      ),
    },
  ];

  const action = env.canCreate ? { label: "New brief", onClick: onNew } : undefined;

  return (
    <DataList
      id="creative-briefs"
      rows={env.scopedBriefs}
      columns={columns}
      text={(b) => `${b.id} ${b.title} ${env.brandName(b.brandId)} ${env.campaignName(b.campaignId)}`}
      statusOf={(b) => env.progressOf(b)}
      statusLabel="progress"
      defaultHidden={["campaign", "owner"]}
      actions={env.canCreate && <Button size="sm" onClick={onNew}><Plus className="mr-1 h-3 w-3" aria-hidden="true" /> New brief</Button>}
      empty={<EmptyState icon={FileText} title="No briefs in this scope" hint="Briefs set the objective, message and proof for creative work." action={action} />}
    />
  );
}
