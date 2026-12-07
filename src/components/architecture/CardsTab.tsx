/** FR-4.1.02. Every brand card in scope, with what still stops it being approved. */

import { IdCard } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { businessModelOf } from "@/data/enterprise";
import { cardApprovalBlockers } from "@/data/enterprise/architecture";
import type { BrandCard } from "@/data/enterprise/brandMarket";
import { BusinessModelTag, GatedLink } from "./shared";
import type { ArchitectureEnv } from "./useArchitectureEnv";

export function CardsTab({ env, onOpenCard }: { env: ArchitectureEnv; onOpenCard: (brandId: string) => void }) {
  const blockersOf = (c: BrandCard) => cardApprovalBlockers(c, env.cardContext);
  const check = (c: BrandCard): string => {
    if (c.status !== "Draft") return c.status;
    const found = blockersOf(c);
    return found.length > 0 ? `Blocked: ${found.map((b) => b.message).join(" ")}` : "Ready to approve";
  };
  const segment = (c: BrandCard) => (c.targetSegmentId ? env.segmentName(c.targetSegmentId) : "None");
  const owner = (c: BrandCard) => (c.ownerStakeholderId ? env.personName(c.ownerStakeholderId) : "None");
  const model = (c: BrandCard) => businessModelOf(c.brandId, env.edb);

  const columns: Column<BrandCard>[] = [
    {
      key: "name",
      label: "Name",
      sort: (c) => env.brandName(c.brandId),
      csv: (c) => env.brandName(c.brandId),
      cell: (c) => (
        <button type="button" className="text-left font-medium text-info underline" onClick={() => onOpenCard(c.brandId)}>
          {env.brandName(c.brandId)}
        </button>
      ),
    },
    { key: "job", label: "Job", csv: (c) => c.job, cell: (c) => <span className="block min-w-44 text-xs">{c.job}</span> },
    { key: "segment", label: "Target segment", sort: segment, csv: segment, cell: (c) => <span className="block min-w-36 text-xs">{segment(c)}</span> },
    { key: "rule", label: "Endorsement rule", csv: (c) => c.endorsementRule, cell: (c) => <span className="block min-w-44 text-xs">{c.endorsementRule}</span> },
    {
      key: "positioning",
      label: "Positioning",
      csv: (c) => c.positioningId ?? "",
      cell: (c) => (c.positioningId ? <GatedLink role={env.role} to="/stp">{c.positioningId}</GatedLink> : <span className="text-xs text-muted-foreground">None</span>),
    },
    { key: "owner", label: "Owner", sort: owner, csv: owner, cell: (c) => <span className="whitespace-nowrap text-xs">{owner(c)}</span> },
    { key: "status", label: "Status", sort: (c) => c.status, csv: (c) => c.status, cell: (c) => <StatusBadge status={c.status} /> },
    {
      key: "check",
      label: "Approval check",
      csv: check,
      cell: (c) => {
        const found = c.status === "Draft" ? blockersOf(c) : [];
        if (found.length === 0) return <span className="text-xs text-muted-foreground">{c.status === "Draft" ? "Ready to approve" : "None needed"}</span>;
        return (
          <span className="block min-w-44 text-xs">
            <StatusBadge status="Blocked" />
            <span className="mt-1 block text-muted-foreground">{found.map((b) => b.message).join(" ")}</span>
          </span>
        );
      },
    },
    { key: "model", label: "Business model", sort: model, csv: model, cell: (c) => <BusinessModelTag model={model(c)} /> },
    {
      key: "open",
      label: "Actions",
      cell: (c) => (
        <Button variant="outline" size="sm" aria-label={`Open card for ${env.brandName(c.brandId)}`} onClick={() => onOpenCard(c.brandId)}>Open</Button>
      ),
    },
  ];

  return (
    <DataList
      id="architecture-cards"
      rows={env.scopedCards}
      columns={columns}
      text={(c) => `${env.brandName(c.brandId)} ${c.job} ${segment(c)} ${owner(c)} ${c.endorsementRule}`}
      statusOf={(c) => c.status}
      statusLabel="statuses"
      defaultHidden={["model"]}
      empty={<EmptyState icon={IdCard} title="No brand cards in this scope" hint="A brand card records each brand's job, target, endorsement rule and owner." />}
    />
  );
}
