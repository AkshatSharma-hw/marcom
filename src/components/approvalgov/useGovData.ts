/**
 * The module's stored records and the queue built from them, for the page, the
 * inbox and the watcher. It reads the whole graph, never the role's reach or the
 * active scope, so a scope cannot hide a deadline from the watcher.
 */

import { useCallback, useMemo } from "react";

import { getEnterpriseDB } from "@/data/enterprise";
import {
  APPROVAL_GOV_COLLECTIONS, buildQueue, classifyAsset, classifyContent, clockIso, clockMs, getApprovalGovSeed, stageFor, subjectTitleOf,
  versionRefOf,
  type ApprovalChain, type ApprovalPause, type ApprovalRecord, type EscalationRecord, type GovClock, type GovItem, type GovStep,
  type SubjectGraph, type VersionSources,
} from "@/data/enterprise/approvalGov";
import { BRAND_COLLECTIONS, getBrandMarketSeed, type BrandCard } from "@/data/enterprise/brandMarket";
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed } from "@/data/enterprise/channelCreative";
import { DAM_COLLECTIONS, getDamSeed, type AssetVersion, type DamAsset } from "@/data/enterprise/dam";
import {
  EXECUTION_COLLECTIONS, getExecutionSeed, type AssetAssessment, type ExecutionApproval, type RiskContext,
} from "@/data/enterprise/execution";
import {
  GUARDRAILS_COLLECTIONS, getGuardrailsSeed, type AssetClaimsRecord, type ClaimRecord, type RuleRecord,
} from "@/data/enterprise/guardrails";
import { getSeedDB } from "@/data/seed";
import type { Approval, Content, EntityName, Notification } from "@/data/types";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import { useCollection } from "@/store/DataStore";

export function useGovData() {
  const seed = getApprovalGovSeed();
  const market = getBrandMarketSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  const db = useLiveDB();

  const chains = useHeldCollection<ApprovalChain>(APPROVAL_GOV_COLLECTIONS.chains, seed.chains);
  const items = useHeldCollection<GovItem>(APPROVAL_GOV_COLLECTIONS.items, seed.items);
  const records = useHeldCollection<ApprovalRecord>(APPROVAL_GOV_COLLECTIONS.records, seed.records);
  const pauses = useHeldCollection<ApprovalPause>(APPROVAL_GOV_COLLECTIONS.pauses, seed.pauses);
  const escalations = useHeldCollection<EscalationRecord>(APPROVAL_GOV_COLLECTIONS.escalations, seed.escalations);
  const clock = useHeldCollection<GovClock>(APPROVAL_GOV_COLLECTIONS.clock, seed.clock);
  const approvals = useHeldCollection<Approval>("approvals", getSeedDB().approvals);
  const contents = useHeldCollection<Content>("contents", getSeedDB().contents);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const executionApprovals = useHeldCollection<ExecutionApproval>(EXECUTION_COLLECTIONS.approvals, getExecutionSeed().approvals);
  const assets = useHeldCollection<DamAsset>(CREATIVE_COLLECTIONS.assets, getChannelCreativeSeed().assets);
  const assetVersions = useHeldCollection<AssetVersion>(DAM_COLLECTIONS.versions, getDamSeed().versions);
  const overlays = useHeldCollection<AssetClaimsRecord>(GUARDRAILS_COLLECTIONS.assetClaims, getGuardrailsSeed().assetClaims);
  const rules = useHeldCollection<RuleRecord>(BRAND_COLLECTIONS.rules, market.rules);
  const claims = useHeldCollection<ClaimRecord>(BRAND_COLLECTIONS.claims, market.claims);
  const brandCards = useHeldCollection<BrandCard>(BRAND_COLLECTIONS.brandCards, market.brandCards);

  const ctx = useMemo<RiskContext>(
    () => ({ rules: rules.records, claims: claims.records, brandCards: brandCards.records, edb }),
    [rules.records, claims.records, brandCards.records, edb],
  );

  const versionSources = useMemo<VersionSources>(
    () => ({ contents: contents.records, contentVersions: db.contentVersions, assets: assets.records }),
    [contents.records, db.contentVersions, assets.records],
  );

  const graph = useMemo<SubjectGraph>(() => ({ ...db, contents: contents.records, assets: assets.records }), [db, contents.records, assets.records]);

  const assess = useCallback(
    (entity: EntityName, id: string): AssetAssessment | null => {
      if (entity === "Asset") {
        const asset = assets.records.find((a) => a.id === id);
        return asset ? classifyAsset(asset, overlays.records.find((o) => o.id === id), ctx) : null;
      }
      const contentId = entity === "ContentVersion" ? db.contentVersions.find((v) => v.id === id)?.contentId : entity === "Content" ? id : undefined;
      const content = contents.records.find((c) => c.id === contentId);
      const version = db.contentVersions.find((v) => v.id === content?.currentVersionId);
      return content && version ? classifyContent(content, version, ctx, assets.records, db.workflowStages) : null;
    },
    [assets.records, overlays.records, ctx, contents.records, db.contentVersions, db.workflowStages],
  );

  const titleOf = useCallback(
    (entity: EntityName, id: string): string => {
      if (entity === "Asset") return assets.records.find((a) => a.id === id)?.name ?? subjectTitleOf(entity, id, db);
      return subjectTitleOf(entity, id, db);
    },
    [assets.records, db],
  );

  const queue = useMemo(
    () => buildQueue({
      approvals: approvals.records,
      executionApprovals: executionApprovals.records,
      items: items.records,
      pauses: pauses.records,
      escalations: escalations.records,
      graph,
      titleOf,
      assess,
    }),
    [approvals.records, executionApprovals.records, items.records, pauses.records, escalations.records, graph, titleOf, assess],
  );

  const stageOf = useCallback(
    (item: GovItem, step: GovStep): string =>
      stageFor(contents.records.find((c) => c.id === item.subjectId)?.workflowId, step.role, db.workflows, db.workflowStages),
    [contents.records, db.workflows, db.workflowStages],
  );

  const personName = useCallback((id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? (id || "Nobody"), [db.stakeholders]);
  const brandName = useCallback((id: string) => db.brands.find((b) => b.id === id)?.name ?? (id ? id : "Enterprise"), [db.brands]);
  const versionOf = useCallback((entity: EntityName, id: string) => versionRefOf(entity, id, versionSources), [versionSources]);

  return {
    db, edb, ctx, graph, versionSources,
    chains, items, records, pauses, escalations, clock, approvals, contents, notifications, executionApprovals, assets, assetVersions, overlays,
    queue, assess, titleOf, stageOf, personName, brandName, versionOf,
    nowMs: clockMs(clock.records),
    nowIso: clockIso(clock.records),
    offsetHours: clock.records[0]?.offsetHours ?? 0,
  };
}

export type GovData = ReturnType<typeof useGovData>;
