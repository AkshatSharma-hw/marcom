/**
 * ASSET-006. The one asset register as both asset pages read it: the register
 * record behind a library card, and the one status `registerStatusOf` gives it.
 */

import { useCallback, useMemo } from "react";

import { registerStatusOf, type RegisterContext, type RegisterStatus } from "@/data/enterprise/assetRegister";
import {
  CREATIVE_COLLECTIONS, getChannelCreativeSeed, registerRecordOfLibraryAsset, type ManagedAsset,
} from "@/data/enterprise/channelCreative";
import { DAM_COLLECTIONS, getDamSeed, type AssetReview, type DamAsset } from "@/data/enterprise/dam";
import { EXECUTION_COLLECTIONS, getExecutionSeed, type ExecutionApproval } from "@/data/enterprise/execution";
import type { Asset } from "@/data/types";
import { useHeldCollection, useLiveDB } from "@/data/useLiveDB";

export function useAssetRegister() {
  const db = useLiveDB();
  const register = useHeldCollection<DamAsset>(CREATIVE_COLLECTIONS.assets, getChannelCreativeSeed().assets).records;
  const reviews = useHeldCollection<AssetReview>(DAM_COLLECTIONS.reviews, getDamSeed().reviews).records;
  const executionApprovals = useHeldCollection<ExecutionApproval>(
    EXECUTION_COLLECTIONS.approvals,
    getExecutionSeed().approvals,
  ).records;

  const ctx = useMemo<RegisterContext>(
    () => ({ reviews, executionApprovals, approvals: db.approvals, people: db.stakeholders }),
    [reviews, executionApprovals, db.approvals, db.stakeholders],
  );

  /** The register record behind a card. A card the register has no row for reads as the seed would build it. */
  const recordOf = useCallback(
    (card: Asset): DamAsset => register.find((r) => r.id === card.id) ?? registerRecordOfLibraryAsset(card),
    [register],
  );

  /** A card's status: the register stage, and the card's placement. */
  const statusOf = useCallback(
    (card: Asset): RegisterStatus => registerStatusOf(recordOf(card), card.status === "In Use", ctx),
    [recordOf, ctx],
  );

  /** A register record's status, placed when its library card is. */
  const statusOfRecord = useCallback(
    (record: ManagedAsset): RegisterStatus =>
      registerStatusOf(record, db.assets.find((a) => a.id === record.id)?.status === "In Use", ctx),
    [db.assets, ctx],
  );

  return { register, reviews, ctx, recordOf, statusOf, statusOfRecord };
}
