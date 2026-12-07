/**
 * FR-6.1.05. The creative decision a brief left on this asset: the chosen concept,
 * why, and who approved it. Written by Briefs & testing, read here.
 */

import { Link } from "react-router-dom";

import type { ManagedAsset } from "@/data/enterprise/channelCreative";
import type { CreativeAsset } from "@/data/enterprise/creative";
import { useLiveDB } from "@/data/useLiveDB";
import { fmtDateShort } from "@/lib/format";

export function AssetDecisions({ asset }: { asset: ManagedAsset }) {
  const db = useLiveDB();
  const decisions = (asset as CreativeAsset).creativeDecisions ?? [];
  if (decisions.length === 0) return null;
  return (
    <section className="mt-4 space-y-2" data-testid="asset-decisions">
      <h3 className="text-sm font-medium">Creative decisions</h3>
      {decisions.map((decision) => (
        <div key={`${decision.briefId}-${decision.conceptId}`} className="rounded-md border p-3 text-sm">
          <div className="font-medium">{decision.conceptHeadline}</div>
          <div className="text-muted-foreground">{decision.reason}</div>
          <div className="text-xs text-muted-foreground">
            Approved by {db.stakeholders.find((s) => s.id === decision.approverStakeholderId)?.name ?? "unknown"} on{" "}
            {fmtDateShort(decision.decidedOn)}, from{" "}
            <Link to={`/creative?brief=${decision.briefId}`} className="text-info hover:underline">
              {decision.briefTitle}
            </Link>
          </div>
        </div>
      ))}
    </section>
  );
}
