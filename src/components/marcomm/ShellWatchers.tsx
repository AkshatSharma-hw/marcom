/**
 * Rules that must run whichever page is open: a breach notifies its owner, a
 * failed feed alerts once, and an erased person's merge snapshot is wiped, none
 * of which can wait for someone to visit a particular page.
 */

import { AgencyTaskWatcher } from "@/components/agencies/AgencyTaskWatcher";
import { ApprovalGovWatcher } from "@/components/approvalgov/ApprovalGovWatcher";
import { QualityAlertWatcher } from "@/components/customers/QualityAlertWatcher";
import { CampaignLateWatcher } from "@/components/execution/CampaignLateWatcher";
import { AssetRightsWatcher } from "@/components/dam/AssetRightsWatcher";
import { ConnectorAlertWatcher } from "@/components/marcomm/ConnectorAlertWatcher";
import { ListeningBreachWatcher } from "@/components/marcomm/ListeningBreachWatcher";
import { MediaChainWatcher } from "@/components/marcomm/MediaChainWatcher";
import { ReservePostingWatcher } from "@/components/finance/ReservePostingWatcher";
import { DsrDeadlineWatcher } from "@/components/privacy/DsrDeadlineWatcher";
import { DEMO_NOW_MS } from "@/data/selectors/campaignSelectors";

export default function ShellWatchers() {
  return (
    <>
      <ListeningBreachWatcher />
      <ConnectorAlertWatcher />
      <QualityAlertWatcher />
      <CampaignLateWatcher />
      <ApprovalGovWatcher />
      <AgencyTaskWatcher />
      <AssetRightsWatcher />
      <MediaChainWatcher />
      <ReservePostingWatcher />
      {/* PRIV-001: an overdue data-subject request reaches the DPO on any page, not only after a visit to Privacy. */}
      <DsrDeadlineWatcher nowMs={DEMO_NOW_MS} />
    </>
  );
}
