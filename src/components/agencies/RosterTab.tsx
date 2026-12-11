/** FR-X5.01. The roster: one row per agency, with its contract, scope and fee terms. */

import { Link } from "react-router-dom";
import { Briefcase } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import {
  contractDates, hasContract, latestScorecard, servicesOf, weightedScore, type AgencyFocus,
  type AgencyRecord, type AgencyScorecard, type ContractDate,
} from "@/data/enterprise/agencies";
import { fmtDateShort } from "@/lib/format";
import { useScope } from "@/lib/scope";
import { AgencyStatusBadge, ContractCell, ScoreBadge } from "./shared";
import type { AgenciesEnv } from "./useAgenciesEnv";

interface Row {
  id: string;
  record: AgencyRecord;
  latest?: AgencyScorecard;
  next?: ContractDate;
}

export function RosterTab({ env, onEdit, focus }: { env: AgenciesEnv; onEdit: (id: string) => void; focus?: AgencyFocus }) {
  const { setScope } = useScope();
  /* AGY-001: from the "under contract" tile, the agencies still missing a contract reference. */
  const shown = focus === "no-contract" ? env.scoped.filter((r) => !hasContract(r)) : env.scoped;
  const rows: Row[] = shown.map((record) => ({
    id: record.id,
    record,
    latest: latestScorecard(record.id, env.scorecards.records),
    next: contractDates([record]).find((d) => d.daysAway >= 0),
  }));
  const scopeText = (r: AgencyRecord) =>
    r.scope.map((line) => `${env.brandName(line.brandId)}: ${line.services.join(", ")}`).join("; ");

  const columns: Column<Row>[] = [
    {
      key: "name", label: "Agency", sort: (r) => r.record.name, csv: (r) => r.record.name,
      cell: (r) => <Link to={`/agencies/${r.id}`} className="font-medium text-info underline-offset-2 hover:underline">{r.record.name}</Link>,
    },
    { key: "status", label: "Status", sort: (r) => r.record.status, csv: (r) => r.record.status, cell: (r) => <AgencyStatusBadge status={r.record.status} /> },
    {
      key: "contract", label: "Contract reference", sort: (r) => r.record.contractReference,
      csv: (r) => (hasContract(r.record) ? r.record.contractReference : "No contract"), cell: (r) => <ContractCell record={r.record} />,
    },
    {
      key: "services", label: "Services", csv: (r) => servicesOf(r.record).join(", "),
      cell: (r) => <span className="text-sm">{servicesOf(r.record).join(", ")}</span>,
    },
    {
      key: "scope", label: "Scope by brand", csv: (r) => scopeText(r.record),
      cell: (r) => (
        <ul className="space-y-0.5 text-xs text-muted-foreground">
          {r.record.scope.map((line) => <li key={line.brandId}>{env.brandName(line.brandId)}: {line.services.join(", ")}</li>)}
        </ul>
      ),
    },
    { key: "fees", label: "Fee terms", csv: (r) => r.record.feeTerms, cell: (r) => <span className="text-xs text-muted-foreground">{r.record.feeTerms}</span> },
    {
      key: "owner", label: "Owner", sort: (r) => env.personName(r.record.ownerStakeholderId),
      csv: (r) => env.personName(r.record.ownerStakeholderId), cell: (r) => <span className="text-sm">{env.personName(r.record.ownerStakeholderId)}</span>,
    },
    {
      key: "score", label: "Latest score", right: true, sort: (r) => (r.latest ? weightedScore(r.latest) : -1),
      csv: (r) => (r.latest ? weightedScore(r.latest).toFixed(1) : ""), cell: (r) => <ScoreBadge card={r.latest} />,
    },
    {
      key: "next", label: "Next date", sort: (r) => r.next?.date ?? "", csv: (r) => (r.next ? `${r.next.kind} ${r.next.date}` : ""),
      cell: (r) => (r.next
        ? <span className="whitespace-nowrap text-sm">{r.next.kind} {fmtDateShort(r.next.date)}</span>
        : <span className="text-xs text-muted-foreground">None</span>),
    },
    {
      key: "actions", label: "Actions",
      cell: (r) => (env.canEdit(r.record)
        ? hasContract(r.record)
          ? <Button variant="outline" size="sm" onClick={() => onEdit(r.id)} aria-label={`Edit ${r.record.name}`}>Edit</Button>
          : <Button variant="outline" size="sm" onClick={() => onEdit(r.id)} aria-label={`Add contract reference for ${r.record.name}`}>Add contract reference</Button>
        : env.canEditContract
          /* Report R63: procurement holds the contract on every agency it reads. */
          ? <Button variant="outline" size="sm" onClick={() => onEdit(r.id)} aria-label={`Edit contract of ${r.record.name}`}>Edit contract</Button>
          : null),
    },
  ];

  return (
    <DataList
      id="agencies-roster"
      rows={rows}
      columns={columns}
      text={(r) => `${r.record.name} ${r.record.contractReference} ${scopeText(r.record)} ${r.record.feeTerms}`}
      statusOf={(r) => r.record.status}
      defaultHidden={["fees"]}
      empty={
        <EmptyState
          icon={Briefcase}
          title="No agencies in this scope"
          hint="This roster holds the agencies working for the brands, regions and business units in the active scope."
          action={{ label: "Clear the scope", onClick: () => setScope({ brandId: undefined, businessUnitId: undefined, regionId: undefined }) }}
        />
      }
    />
  );
}
