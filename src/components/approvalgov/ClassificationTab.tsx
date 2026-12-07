/** FR-X3.01. Each asset and content item, with the tier the rules give it and why. */

import { ShieldCheck } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { RiskChip, Section } from "@/components/execution/shared";
import { DataList, type Column } from "@/components/programs/DataList";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CLASSIFICATION_RULES } from "@/data/enterprise/approvalGov";
import { RISK_TIERS } from "@/data/enterprise/execution";
import type { ApprovalGovEnv, ClassifiedRow } from "./useApprovalGovEnv";

export function ClassificationTab({ env, onRaise }: { env: ApprovalGovEnv; onRaise?: () => void }) {
  const { gov } = env;
  const columns: Column<ClassifiedRow>[] = [
    { key: "title", label: "Item", sort: (r) => r.title, csv: (r) => r.title, cell: (r) => <span className="font-medium">{r.title}</span> },
    { key: "entity", label: "Kind", sort: (r) => r.entity, csv: (r) => r.entity, cell: (r) => r.entity },
    { key: "brand", label: "Brand", sort: (r) => gov.brandName(r.brandId), csv: (r) => gov.brandName(r.brandId), cell: (r) => gov.brandName(r.brandId) },
    { key: "tier", label: "Risk", sort: (r) => RISK_TIERS.indexOf(r.assessment.tier), csv: (r) => r.assessment.tier, cell: (r) => <RiskChip tier={r.assessment.tier} /> },
    { key: "claims", label: "Claims", right: true, sort: (r) => r.claimCount, csv: (r) => r.claimCount, cell: (r) => r.claimCount },
    { key: "route", label: "Route", sort: (r) => r.assessment.route, csv: (r) => r.assessment.route, cell: (r) => r.assessment.route },
    {
      key: "reasons", label: "Why", csv: (r) => r.assessment.reasons.join(" "),
      cell: (r) => <span className="text-xs text-muted-foreground">{r.assessment.reasons.join(" ")}</span>,
    },
    { key: "version", label: "Version", sort: (r) => r.version?.label ?? "", csv: (r) => r.version?.label ?? "", cell: (r) => r.version?.label ?? "None yet" },
  ];

  return (
    <div className="space-y-4">
      <Section title="The rules" hint="The tier comes from the M4.2 rule check, the same one Campaign execution uses. A content item is classified on its own copy; an embedded asset that is not approved brings its claims with it.">
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader><TableRow><TableHead>Risk tier</TableHead><TableHead>Rule</TableHead></TableRow></TableHeader>
            <TableBody>
              {CLASSIFICATION_RULES.map((r) => (
                <TableRow key={r.tier}>
                  <TableCell><RiskChip tier={r.tier} /></TableCell>
                  <TableCell className="text-sm">{r.rule}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Section>
      <Section title="Classified items">
        <DataList
          id="approvalgov-classified"
          rows={env.classified}
          columns={columns}
          text={(r) => `${r.title} ${r.assessment.reasons.join(" ")}`}
          statusOf={(r) => r.assessment.tier}
          statusLabel="risk tiers"
          empty={<EmptyState icon={ShieldCheck} title="No assets or content in this scope" hint="This list shows the risk tier of every asset and content item." action={onRaise && { label: "Raise an approval", onClick: onRaise }} />}
        />
      </Section>
    </div>
  );
}
