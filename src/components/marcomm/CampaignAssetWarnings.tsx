/**
 * FR-6.3.05. A campaign warns when an asset it uses has expired or been retired,
 * so its owner sees it on the campaign rather than only in asset operations.
 */

import { useMemo } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import {
  CREATIVE_COLLECTIONS,
  getChannelCreativeSeed,
  type ManagedAsset,
} from "@/data/enterprise/channelCreative";
import { buildUsageIndex, campaignAssetWarnings } from "@/data/enterprise/dam";
import { useLiveDB, useHeldCollection } from "@/data/useLiveDB";
import { canReachPath, useRole } from "@/lib/rbac";

export function CampaignAssetWarnings({ campaignId }: { campaignId: string }) {
  const db = useLiveDB();
  const { role } = useRole();
  const assets = useHeldCollection<ManagedAsset>(CREATIVE_COLLECTIONS.assets, getChannelCreativeSeed().assets);
  const index = useMemo(() => buildUsageIndex(db), [db]);
  const warnings = campaignAssetWarnings(campaignId, assets.records, index);
  if (warnings.length === 0) return null;

  return (
    <Card data-testid="campaign-asset-warnings" className="border-warning/40">
      <CardContent className="flex items-start gap-3 p-4 text-sm">
        <AlertTriangle className="mt-0.5 h-4 w-4 text-warning" aria-hidden />
        <div>
          <div className="font-medium">
            {warnings.length === 1 ? "1 asset here" : `${warnings.length} assets here`} can no longer run
          </div>
          <ul className="text-muted-foreground">
            {warnings.map((warning) => (
              <li key={warning.assetId}>
                {warning.assetName}: {warning.status.toLowerCase()}
              </li>
            ))}
          </ul>
          {canReachPath(role, "/dam") && (
            <Link to="/dam" className="text-info hover:underline">
              Open asset operations
            </Link>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
