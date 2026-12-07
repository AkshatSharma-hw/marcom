/** FR-X2.05. What the assistant will read for each role. Counts only, no figure. */

import { ShieldCheck } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { DataList, type Column } from "@/components/programs/DataList";
import { BUDGET_LINE_ROLES, type AccessRow } from "@/data/enterprise/aiContext";
import type { AiContextEnv } from "./useAiContextEnv";

const columns: Column<AccessRow>[] = [
  { key: "role", label: "Role", cell: (r) => <span className="font-medium">{r.id}</span>, sort: (r) => r.id, csv: (r) => r.id },
  { key: "person", label: "Held by", cell: (r) => r.person, sort: (r) => r.person, csv: (r) => r.person },
  { key: "brands", label: "Brands", cell: (r) => r.brands, sort: (r) => r.brands, csv: (r) => r.brands },
  { key: "lines", label: "Budget lines", right: true, cell: (r) => r.budgetLines, sort: (r) => r.budgetLines, csv: (r) => r.budgetLines },
  { key: "readable", label: "Sources", right: true, cell: (r) => r.readable, sort: (r) => r.readable, csv: (r) => r.readable },
  { key: "withheld", label: "Withheld from them", cell: (r) => <span className="text-xs">{r.withheld}</span>, csv: (r) => r.withheld },
  {
    key: "restricted",
    label: "Restricted records",
    cell: (r) => (r.restricted ? "Readable" : "Masked"),
    sort: (r) => (r.restricted ? 1 : 0),
    csv: (r) => (r.restricted ? "Readable" : "Masked"),
  },
];

export function AccessTab({ env }: { env: AiContextEnv }) {
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        The assistant answers as the person asking. A budget line needs one of {BUDGET_LINE_ROLES.join(", ")} and the line's brand held.
        The Agency User sees its assigned campaigns only, with no budget, KPI, policy or crisis data. Anything else the role cannot open, it cannot read here.
      </p>
      <DataList
        id="aicontext.access"
        rows={env.matrix}
        columns={columns}
        text={(r) => `${r.id} ${r.person} ${r.brands}`}
        empty={<EmptyState icon={ShieldCheck} title="No role matches this filter" hint="Clear the filter to see every role." />}
      />
    </div>
  );
}
