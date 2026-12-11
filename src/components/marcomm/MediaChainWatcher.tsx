/**
 * WF-010. The hand-offs of the media chain that wait on a state, not on a click: a channel
 * budget above its reserve limit (step 1), a failed audience upload (step 6) and an MMM run
 * waiting on approval (step 9). Each is told once, whichever page is open and however the
 * state came about (seeded, a page write, another person's change), so this sits in the shell.
 * Idempotent against the stored bell items; the ref covers a second run before a write lands.
 */

import { useEffect, useMemo, useRef } from "react";

import { businessModelOf, getEnterpriseDB } from "@/data/enterprise";
import { routablePeople } from "@/data/enterprise/access";
import { fmtMoney } from "@/data/enterprise/accounts";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { ADTECH_COLLECTIONS, getAdtechSeed, uploadFailureNotices, type AudienceUpload } from "@/data/enterprise/adtech";
import { ATTRIBUTION_COLLECTIONS, getAttributionSeed, mmmApprovalAsks, type MmmRun } from "@/data/enterprise/attribution";
import { BRAND_COLLECTIONS, getBrandMarketSeed, type TargetSegment } from "@/data/enterprise/brandMarket";
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, type ChannelRegisterEntry } from "@/data/enterprise/channelCreative";
import {
  CHANNEL_COLLECTIONS, RESERVE_APPROVER_ROLE, getChannelsSeed, reserveNotices, reserveQueue,
  type ChannelLine, type ChannelSignoff, type ChannelSplit, type ReserveLimit,
} from "@/data/enterprise/channels";
import { CUSTOMER_COLLECTIONS, getCustomersSeed, type CdpAudience } from "@/data/enterprise/customers";
import { DATA_COLLECTIONS, getCustomerDataSeed, type Connector } from "@/data/enterprise/customerData";
import { getSeedDB } from "@/data/seed";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import type { Notification } from "@/data/types";
import { useWholeLiveDB } from "@/data/useLiveDB";
import { useCollection, runAsSystem } from "@/store/DataStore";

export function MediaChainWatcher() {
  const db = useWholeLiveDB();
  const edb = getEnterpriseDB();
  const channelSeed = getChannelsSeed();
  const lines = useCollection<ChannelLine>(CHANNEL_COLLECTIONS.lines, channelSeed.lines).records;
  const splits = useCollection<ChannelSplit>(CHANNEL_COLLECTIONS.splits, channelSeed.splits).records;
  const limits = useCollection<ReserveLimit>(CHANNEL_COLLECTIONS.limits, channelSeed.limits).records;
  const signoffs = useCollection<ChannelSignoff>(CHANNEL_COLLECTIONS.signoffs, channelSeed.signoffs).records;
  const channels = useCollection<ChannelRegisterEntry>(CREATIVE_COLLECTIONS.channels, getChannelCreativeSeed().channels).records;
  const segments = useCollection<TargetSegment>(BRAND_COLLECTIONS.targetSegments, getBrandMarketSeed().targetSegments).records;
  const uploads = useCollection<AudienceUpload>(ADTECH_COLLECTIONS.uploads, getAdtechSeed().uploads).records;
  const audiences = useCollection<CdpAudience>(CUSTOMER_COLLECTIONS.audiences, getCustomersSeed().audiences).records;
  const connectors = useCollection<Connector>(DATA_COLLECTIONS.connectors, getCustomerDataSeed().connectors).records;
  const runs = useCollection<MmmRun>(ATTRIBUTION_COLLECTIONS.runs, getAttributionSeed().runs).records;
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const people = useMemo(() => routablePeople(), []);
  const raised = useRef(new Set<string>());

  useEffect(() => runAsSystem(() => {
    const existingIds = notifications.records.map((n) => n.id);
    const brandName = (id: string) => brandLabel(db.brands, id);
    const items = reserveQueue({
      brandIds: db.brands.map((b) => b.id),
      modelOf: (id) => businessModelOf(id, edb),
      segments, lines, channels, splits, limits, signoffs,
    });
    const due = [
      ...reserveNotices({
        items,
        approverId: people.find((p) => p.role === RESERVE_APPROVER_ROLE)?.id,
        brandName,
        money: (brandId) => {
          const currency = edb.brandProfiles.find((p) => p.brandId === brandId)?.reportingCurrency ?? "USD";
          return (value: number) => fmtMoney(value, currency);
        },
        existingIds,
        at: DEMO_NOW_ISO,
      }),
      ...uploadFailureNotices({ uploads, audiences, destinations: connectors, existingIds, at: DEMO_NOW_ISO }),
      ...mmmApprovalAsks({ runs, people, brandName, existingIds, at: DEMO_NOW_ISO }),
    ];
    for (const notice of due) {
      if (raised.current.has(notice.id)) continue;
      raised.current.add(notice.id);
      notifications.createIn(notice);
    }
  }), [db.brands, edb, segments, lines, channels, splits, limits, signoffs, uploads, audiences, connectors, runs, people, notifications]);

  return null;
}
