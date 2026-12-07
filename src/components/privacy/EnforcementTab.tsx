/** FR-X1.03: the gates, the removal log and the gate tool. */

import { ShieldCheck } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { CountChip } from "@/components/platform/CountChip";
import { DataList, type Column } from "@/components/programs/DataList";
import { Badge } from "@/components/ui/badge";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { gateSummaries, type EnforcementRow } from "@/data/enterprise/privacy";
import { fmtDate, fmtStamp, plural } from "@/lib/format";
import { GateTool } from "./GateTool";
import type { PrivacyEnv } from "./usePrivacyEnv";

export function EnforcementTab({ env }: { env: PrivacyEnv }) {
  const { brandName } = env.names;
  const gates = gateSummaries(env.scopedEnforcement);

  const columns: Column<EnforcementRow>[] = [
    { key: "at", label: "When", cell: (r) => <span className="whitespace-nowrap tabular-nums">{fmtStamp(r.at)} UTC</span>, sort: (r) => r.at, csv: (r) => r.at },
    { key: "gate", label: "Gate", cell: (r) => r.gate, sort: (r) => r.gate, csv: (r) => r.gate },
    { key: "brand", label: "Brand", cell: (r) => brandName(r.brandId), sort: (r) => brandName(r.brandId), csv: (r) => brandName(r.brandId) },
    { key: "channel", label: "Channel", cell: (r) => r.channel, sort: (r) => r.channel, csv: (r) => r.channel },
    { key: "subject", label: "List", cell: (r) => r.subject, sort: (r) => r.subject, csv: (r) => r.subject },
    { key: "checked", label: "Checked", right: true, cell: (r) => r.checked, sort: (r) => r.checked, csv: (r) => r.checked },
    { key: "removed", label: "Removed", right: true, cell: (r) => r.removed, sort: (r) => r.removed, csv: (r) => r.removed },
    {
      key: "origin",
      label: "Origin",
      cell: (r) => <Badge variant="outline" className="font-normal">{r.origin}</Badge>,
      sort: (r) => r.origin,
      csv: (r) => r.origin,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {gates.map((gate) => (
          <div key={gate.gate} data-testid="gate-card">
            <KpiTile
              className="h-full"
              label={gate.label}
              value={gate.removed}
              count={gate.module}
              sub={`removed of ${gate.checked} checked, in ${plural(gate.runs, "run")} · ${gate.lastAt ? `Last run ${fmtDate(gate.lastAt)}` : "No runs in this scope"}`}
            />
          </div>
        ))}
      </div>

      <GateTool env={env} />

      <Card>
        <CardHeading
          title="Removal log"
          description="One row each time consent takes people off a list. Live rows come from the module that ran the gate; seeded history is the same rule run over the seed and is marked as such."
          right={
            <>
              <CountChip className="shrink-0">{plural(env.scopedEnforcement.length, "run")}</CountChip>
            </>
          }
          className="pb-2"
        />
        <CardContent>
          <DataList
            id="privacy-enforcement"
            rows={env.scopedEnforcement}
            columns={columns}
            text={(r) => `${r.gate} ${brandName(r.brandId)} ${r.channel} ${r.subject}`}
            statusOf={(r) => r.gate}
            statusLabel="gates"
            empty={<EmptyState icon={ShieldCheck} title="No gate has run in this scope" hint="This log lists each send, sync or ad upload the consent gate has filtered." />}
          />
        </CardContent>
      </Card>
    </div>
  );
}
