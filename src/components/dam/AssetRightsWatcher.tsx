/**
 * WF-004 step 5. Rights that end within the warning window are warned about by the
 * system, once per asset, expiry date and person: the uploader, the brand's Brand
 * Manager and the owners of the live campaigns using the asset. Someone already told
 * about this asset's expiry (a seeded renewal note, say) is not told again.
 *
 * It reads the whole graph, never the scope, and runs from the app shell, so the
 * warning reaches its people whichever page is open. Idempotent against the stored
 * bell items; the ref covers a second run before the first write has landed.
 */

import { useEffect, useMemo, useRef } from "react";

import { routablePeople } from "@/data/enterprise/access";
import { rightsExpiryNotices, type RightsExpiryInput } from "@/data/enterprise/assetNotices";
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed } from "@/data/enterprise/channelCreative";
import { brandApproverOf, buildUsageIndex, campaignsUsing, isLiveCampaign, type DamAsset } from "@/data/enterprise/dam";
import { getSeedDB } from "@/data/seed";
import { DEMO_NOW_ISO, TODAY } from "@/data/selectors/campaignSelectors";
import type { Notification } from "@/data/types";
import { useWholeLiveDB } from "@/data/useLiveDB";
import { useCollection, runAsSystem } from "@/store/DataStore";

export function AssetRightsWatcher() {
  const db = useWholeLiveDB();
  const register = useCollection<DamAsset>(CREATIVE_COLLECTIONS.assets, getChannelCreativeSeed().assets).records;
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const people = useMemo(() => routablePeople(), []);
  const raised = useRef(new Set<string>());

  useEffect(() => runAsSystem(() => {
    const usage = buildUsageIndex({ contentVersions: db.contentVersions, contents: db.contents });
    const inputs: RightsExpiryInput[] = register.map((asset) => {
      const live = campaignsUsing(asset.id, usage, db.campaigns).filter((c) => isLiveCampaign(c));
      return {
        assetId: asset.id,
        expiryDate: asset.expiryDate,
        retired: asset.status === "Retired",
        uploaderId: asset.uploadedByStakeholderId,
        brandOwnerId: brandApproverOf(asset.brandId, people)?.id,
        liveCampaignOwnerIds: live.map((c) => c.ownerStakeholderId),
        liveCampaignCount: live.length,
      };
    });
    const told = (assetId: string, recipientId: string) =>
      notifications.records.some(
        (n) => n.subjectEntity === "Asset" && n.subjectId === assetId && n.recipientStakeholderId === recipientId && n.notifKind === "asset-expiry",
      );
    for (const notice of rightsExpiryNotices(inputs, TODAY, DEMO_NOW_ISO, told)) {
      if (raised.current.has(notice.id)) continue;
      raised.current.add(notice.id);
      notifications.createIn(notice);
    }
  }), [db.campaigns, db.contents, db.contentVersions, register, people, notifications]);

  return null;
}
