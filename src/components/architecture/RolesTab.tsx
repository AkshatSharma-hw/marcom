/** Each brand's role, its target personas and its business model tag. */

import { Fragment } from "react";
import { Users } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { businessModelOf } from "@/data/enterprise";
import { endorserOf, orphanGap, type BrandRoleRecord } from "@/data/enterprise/architecture";
import { BusinessModelTag, GatedLink } from "./shared";
import type { ArchitectureEnv } from "./useArchitectureEnv";

export function RolesTab({ env, onOpenCard }: { env: ArchitectureEnv; onOpenCard: (brandId: string) => void }) {
  const brandOf = (r: BrandRoleRecord) => env.db.brands.find((b) => b.id === r.brandId);
  const parent = (r: BrandRoleRecord) => {
    const id = brandOf(r)?.parentBrandId;
    return id ? env.brandName(id) : "None";
  };
  const gap = (r: BrandRoleRecord) => {
    const brand = brandOf(r);
    if (!brand) return null;
    const card = env.cards.records.find((c) => c.brandId === r.brandId);
    return orphanGap(brand, r.role, { endorserId: endorserOf(brand, card?.endorsementRule ?? "", env.db.brands), status: card?.status });
  };
  const personaNames = (r: BrandRoleRecord) => r.personaIds.map((id) => env.personaName(id)).join("; ");
  const model = (r: BrandRoleRecord) => businessModelOf(r.brandId, env.edb);
  const roleText = (r: BrandRoleRecord) => r.role || "No role";

  const columns: Column<BrandRoleRecord>[] = [
    { key: "brand", label: "Brand", sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId), cell: (r) => <span className="font-medium">{env.brandName(r.brandId)}</span> },
    { key: "role", label: "Role", sort: roleText, csv: roleText, cell: (r) => roleText(r) },
    { key: "model", label: "Business model", sort: model, csv: model, cell: (r) => <BusinessModelTag model={model(r)} /> },
    {
      key: "personas",
      label: "Target personas",
      csv: personaNames,
      cell: (r) =>
        r.personaIds.length === 0 ? (
          <span className="text-xs text-muted-foreground">None linked</span>
        ) : (
          <span className="block min-w-48 text-xs">
            {r.personaIds.map((id, index) => (
              <Fragment key={id}>
                {index > 0 && ", "}
                <GatedLink role={env.role} to="/personas">{env.personaName(id)}</GatedLink>
              </Fragment>
            ))}
          </span>
        ),
    },
    { key: "parent", label: "Parent", sort: parent, csv: parent, cell: (r) => <span className="text-xs">{parent(r)}</span> },
    {
      key: "orphan",
      label: "Place on the map",
      csv: (r) => gap(r) ?? "Placed",
      cell: (r) => {
        const found = gap(r);
        return found ? <StatusBadge status="At risk">Orphan: {found}</StatusBadge> : <span className="text-xs text-muted-foreground">Placed</span>;
      },
    },
    {
      key: "open",
      label: "Actions",
      /* ARCH-005: the name says what the card lets this role do, as the dialog does. */
      cell: (r) => <Button variant="outline" size="sm" aria-label={`${env.canEdit ? "Edit" : "View"} role for ${env.brandName(r.brandId)}`} onClick={() => onOpenCard(r.brandId)}>Open card</Button>,
    },
  ];

  return (
    <DataList
      id="architecture-roles"
      rows={env.scopedRoles}
      columns={columns}
      text={(r) => `${env.brandName(r.brandId)} ${roleText(r)} ${model(r)} ${personaNames(r)}`}
      statusOf={(r) => model(r)}
      statusLabel="business models"
      empty={<EmptyState icon={Users} title="No brand roles in this scope" hint="A brand role places a brand in the architecture and links it to target personas." />}
    />
  );
}
