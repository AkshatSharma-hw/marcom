/** The module's scoped reads, rights and writes, built once and handed to each tab. */

import { useMemo } from "react";
import { toast } from "sonner";

import {
  VERB_OF, categoryFor, chainOf, classifyContent, contentOverlay, cycleRows, decisionCommentError, decisionRecords, govTiles,
  holdsBrand, isMine, isOpenItem, monthlyMetrics, nextItemId, pauseBlockReason, raisableContent, raiseApproval, raiseBlockReason, recordStateOf,
  resubmitItem, rowInScope, rowOverdue, rowVisibleTo, sideFor,
  type ApprovalChain, type ChainDraft, type GovActor, type GovItem, type GovSubjectEntity, type QueueRow, type RaiseResult, type RaiseSubject,
  type RecordState, type StepDecision, type VersionRef,
} from "@/data/enterprise/approvalGov";
import {
  CHAIN_CHANGE_COLLECTION, awaitingText, canDecideChainChange, decideChainChange, nextChainChangeId, proposeChainChange, waitingChainChangeOf,
  type ChainChange,
} from "@/data/enterprise/chainChange";
import { assetCheckInput, type DamAsset } from "@/data/enterprise/dam";
import type { ApprovalDecision, AssetAssessment, ExecutionScope } from "@/data/enterprise/execution";
import { assetInputOf } from "@/data/enterprise/guardrails";
import type { DraftErrors } from "@/data/enterprise/programs";
import { scopeText } from "@/data/enterprise/programs";
import { getSeedDB } from "@/data/seed";
import type { Content, ContentVersion, Notification } from "@/data/types";
import { contentStageNotice } from "@/lib/contentRoute";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { SLA_BOARD_ROLES, useApprovalDecisions } from "@/lib/useApprovalDecisions";
import { useExecutionDecision } from "./useExecutionDecision";
import { useGovData } from "./useGovData";
import { useHeldCollection } from "@/data/useLiveDB";
import { useCollection } from "@/store/DataStore";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

const NO_CHAIN_CHANGES: ChainChange[] = [];

/** AGOV-004: a saved chain is a proposal. It names who it waits on, or why it was refused. */
export type ChainSaveResult = { ok: true; awaiting: string } | { ok: false; errors: DraftErrors };

export interface ClassifiedRow {
  id: string;
  subjectId: string;
  entity: GovSubjectEntity;
  title: string;
  brandId: string;
  campaignId: string;
  /** SC-04: a corporate asset is visible to every brand. */
  shared: boolean;
  status: string;
  ownerStakeholderId: string;
  version: VersionRef | null;
  assessment: AssetAssessment;
  claimCount: number;
  /** The chain the rules pick for this item. */
  defaultChainId: string;
}

export function useApprovalGovEnv() {
  const gov = useGovData();
  const decisions = useApprovalDecisions();
  const decideExecution = useExecutionDecision();
  const contentVersions = useHeldCollection<ContentVersion>("contentVersions", getSeedDB().contentVersions);
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope = useMemo<ExecutionScope>(() => ({ brandId, businessUnitId, regionId }), [brandId, businessUnitId, regionId]);
  const { db, edb, ctx, chains, items, pauses, nowIso, nowMs } = gov;

  /* AGOV-004: the signed-in person, so a one-brand Brand Manager is not taken for the Head of Brand. */
  const me = signedInPersonIn(db.stakeholders, role, userId);
  const chainChanges = useCollection<ChainChange>(CHAIN_CHANGE_COLLECTION, NO_CHAIN_CHANGES);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const actor: GovActor = { role, stakeholderId: me?.id ?? "", brandIds: me?.brandIds ?? [] };

  /* SC-04 first, then the scope switcher. */
  const scopeSources = { campaigns: db.campaigns, assets: gov.assets.records };
  const inView = <T extends { brandId: string; campaignId: string; subjectId?: string }>(row: T) =>
    rowInScope(row, scope, scopeSources) &&
    rowVisibleTo({ approverStakeholderId: "", requesterStakeholderId: "", escalatedToStakeholderId: "", ...row }, actor);

  const rows = gov.queue.filter(inView);
  const scopedItems = items.records.filter(
    (i) => rowInScope(i, scope, scopeSources) &&
      (holdsBrand(actor, i.brandId) || i.requesterStakeholderId === actor.stakeholderId || i.steps.some((s) => s.reviewerStakeholderId === actor.stakeholderId)),
  );

  const records = decisionRecords({
    logged: gov.records.records,
    approvals: gov.approvals.records,
    executionApprovals: gov.executionApprovals.records,
    graph: gov.graph,
    versions: gov.versionSources,
    assetVersions: gov.assetVersions.records,
    titleOf: gov.titleOf,
  });
  const scopedRecords = records.filter(inView);
  const stateOfRecord = (id: string): RecordState => {
    const record = records.find((r) => r.id === id);
    return record ? recordStateOf(record, records, gov.versionSources) : "Not versioned";
  };

  const scopedEscalations = gov.escalations.records.filter(inView);
  const monthly = monthlyMetrics(cycleRows(rows, scopedItems), scopedEscalations, pauses.records, nowMs);
  const open = rows.filter((r) => r.open);
  const overdue = open.filter((r) => rowOverdue(r, pauses.records, nowMs));
  const tiles = govTiles(monthly, open.length, overdue.length, nowIso);

  const chainFor = (subjectBrandId: string, overlay: Parameters<typeof categoryFor>[1], assetKind?: string): string => {
    const category = categoryFor(sideFor(subjectBrandId, edb, assetKind), overlay);
    return chainOf(subjectBrandId, category, chains.records)?.id ?? "";
  };

  const classifyAssetRow = (a: DamAsset): ClassifiedRow | null => {
    const assessment = gov.assess("Asset", a.id);
    if (!assessment) return null;
    const overlay = assetCheckInput(a, assetInputOf(gov.overlays.records.find((o) => o.id === a.id)));
    return {
      id: a.id, subjectId: a.id, entity: "Asset", title: a.name, brandId: a.brandId, campaignId: "", shared: a.shared, status: a.status, ownerStakeholderId: a.uploadedByStakeholderId ?? "",
      version: gov.versionOf("Asset", a.id), assessment, claimCount: overlay.claimIds.length, defaultChainId: chainFor(a.brandId, overlay, a.kind),
    };
  };

  const classifyContentRow = (c: Content): ClassifiedRow | null => {
    const version = db.contentVersions.find((v) => v.id === c.currentVersionId);
    if (!version) return null;
    const overlay = contentOverlay(version, ctx.claims, gov.assets.records);
    return {
      id: c.id, subjectId: c.id, entity: "Content", title: c.title, brandId: c.brandId, campaignId: c.campaignId ?? "", shared: false, status: c.status, ownerStakeholderId: c.ownerStakeholderId,
      version: { id: version.id, label: version.versionNumber }, assessment: classifyContent(c, version, ctx, gov.assets.records, db.workflowStages),
      claimCount: overlay.claimIds.length, defaultChainId: chainFor(c.brandId, overlay),
    };
  };

  const classified = [
    ...gov.assets.records.flatMap((a) => classifyAssetRow(a) ?? []),
    ...gov.contents.records.flatMap((c) => classifyContentRow(c) ?? []),
  ].filter((row) => inView(row) || (row.shared && rowInScope({ ...row, brandId: "" }, scope, scopeSources)));

  const raiseOptions = classified.filter(
    (c) => (c.entity === "Asset" ? c.status !== "Retired" : raisableContent(c.status)) &&
      raiseBlockReason({ entity: c.entity, id: c.id, brandId: c.brandId }, c.version, actor, gov.queue) === null,
  );

  const raise = (row: ClassifiedRow, chainId: string): RaiseResult => {
    const subject: RaiseSubject = {
      entity: row.entity, id: row.id, title: row.title, brandId: row.brandId, campaignId: row.campaignId,
      /* An asset with no uploader on record is answered for by whoever submits it. */
      ownerStakeholderId: row.ownerStakeholderId || actor.stakeholderId,
    };
    const result = raiseApproval({
      id: nextItemId(items.records), subject, version: row.version, assessment: row.assessment, chain: chains.records.find((c) => c.id === chainId),
      actor, openRows: gov.queue, stakeholders: db.stakeholders, at: nowIso, stageOf: gov.stageOf,
    });
    if (result.ok === false) return result;
    items.createIn(result.item);
    for (const approval of result.rows) gov.approvals.createIn(approval);
    /* U-24, as CONT-005 for later stages: the reviewer the raise opens on is told on their bell. */
    for (const approval of result.rows) {
      if (!approval.approverStakeholderId || approval.approverStakeholderId === actor.stakeholderId) continue;
      const stage = db.workflowStages.find((s) => s.id === approval.workflowStageId) ?? { name: "review" };
      const notice = contentStageNotice({ approvalId: approval.id, approverId: approval.approverStakeholderId, content: { id: row.id, title: row.title }, stage, now: nowIso });
      if (!notifications.records.some((n) => n.id === notice.id)) notifications.createIn(notice);
    }
    if (row.entity === "Content") {
      gov.contents.updateIn(row.id, { status: "In Review", updatedAt: nowIso });
      if (row.version) contentVersions.updateIn(row.version.id, { approvalId: result.rows[0]?.id, updatedAt: nowIso });
    }
    return result;
  };

  const approvalOf = (row: Pick<QueueRow, "id">) => gov.approvals.records.find((a) => a.id === row.id);

  /** Who may answer this row now. The record's own rules still run when they do. */
  const canDecide = (row: QueueRow): boolean => {
    if (!row.open || row.paused || !isMine(row, actor.stakeholderId)) return false;
    if (row.source === "Execution") return row.requesterStakeholderId !== actor.stakeholderId;
    const approval = approvalOf(row);
    return approval !== undefined && !decisions.ownsSubject(approval);
  };

  /** Null when it saved. A refusal comes back as its reason, so the form keeps what was typed. */
  const decide = (row: QueueRow, status: StepDecision, comment: string): string | null => {
    const missing = decisionCommentError(status, comment);
    if (missing) return missing;
    if (row.source === "Execution") {
      const result = decideExecution(row, status as ApprovalDecision, comment);
      if (result.ok === false) return Object.values(result.errors)[0] ?? "This decision was not saved.";
      toast.success(`${VERB_OF[status]} '${row.title}'`, { description: `${row.id} · decision recorded` });
      return null;
    }
    const approval = approvalOf(row);
    if (!approval) return "This approval no longer exists.";
    return decisions.decide(approval, status, VERB_OF[status], comment) ? null : "This decision was not saved.";
  };

  const pause = (row: QueueRow, reason: string): string | null => {
    const blocked = pauseBlockReason(row, actor.stakeholderId);
    if (blocked) return blocked;
    if (!reason.trim()) return "Say what the requester needs to answer.";
    pauses.createIn({ ref: row.id, reason: reason.trim(), from: nowIso, to: "" }, "PAU-");
    return null;
  };

  const resume = (row: Pick<QueueRow, "id">) => {
    const held = pauses.records.find((p) => p.ref === row.id && p.to === "");
    if (held) pauses.updateIn(held.id, { to: nowIso });
  };

  const resubmit = (item: GovItem): string | null => {
    const result = resubmitItem(item, gov.versionOf(item.subjectEntity, item.subjectId), actor, nowIso, gov.stageOf);
    if (result.ok === false) return result.reason;
    items.updateIn(item.id, result.patch);
    for (const approval of result.rows) gov.approvals.createIn(approval);
    const held = pauses.records.find((p) => p.ref === item.id && p.to === "");
    if (held) pauses.updateIn(held.id, { to: result.closePauseFrom });
    if (item.subjectEntity === "Content") gov.contents.updateIn(item.subjectId, { status: "In Review", updatedAt: nowIso });
    return null;
  };

  /** AGOV-004. Nothing on the chain moves here: the change waits on its approvers. */
  const saveChain = (chain: ApprovalChain, draft: ChainDraft): ChainSaveResult => {
    const result = proposeChainChange({
      id: nextChainChangeId(chainChanges.records), chain, draft, actor, people: db.stakeholders, changes: chainChanges.records,
      brandName: gov.brandName(chain.brandId), at: nowIso,
    });
    if (result.ok === false) return result;
    chainChanges.createIn(result.change);
    for (const notice of result.notices) gov.notifications.createIn(notice);
    return { ok: true, awaiting: awaitingText(result.change, db.stakeholders) };
  };

  const chainChangeOf = (chainId: string): ChainChange | undefined => waitingChainChangeOf(chainChanges.records, chainId);
  const canDecideChain = (change: ChainChange): boolean => canDecideChainChange(change, { id: actor.stakeholderId, role });

  /** Null when it saved. Approval writes the chain only once every approver has signed. */
  const decideChain = (change: ChainChange, decision: "Approved" | "Rejected", note: string): string | null => {
    const outcome = decideChainChange({
      change, decision, actor: { id: actor.stakeholderId, role }, note, at: nowIso, people: db.stakeholders, brandName: gov.brandName(change.brandId),
    });
    if (outcome.ok === false) return outcome.error;
    chainChanges.updateIn(change.id, outcome.patch);
    if (outcome.chainPatch) chains.updateIn(change.chainId, outcome.chainPatch);
    for (const notice of outcome.notices) gov.notifications.createIn(notice);
    return null;
  };

  const chainAwaiting = (change: ChainChange): string => awaitingText(change, db.stakeholders);

  /* AGOV-005: a subject links to /approvals/<id> only where that page opens for this person,
     by the record page's own test: theirs to decide, a subject they own, or org-wide SLA view. */
  const opensRecord = (row: Pick<QueueRow, 'id' | 'source' | 'approverStakeholderId' | 'escalatedToStakeholderId'>): boolean => {
    if (row.source !== "Approvals") return true;
    if (isMine(row, decisions.stakeholder?.id ?? "") || SLA_BOARD_ROLES.includes(role)) return true;
    const approval = decisions.approvals.records.find((a) => a.id === row.id);
    return approval !== undefined && decisions.ownsSubject(approval);
  };

  return {
    gov, decisions, role, scope, actor, me,
    scopeLabel: scopeText(scope, db),
    rows, open, overdue, tiles, monthly,
    scopedItems,
    fastTrack: scopedItems.filter((i) => i.route === "Fast track"),
    fullReview: scopedItems.filter((i) => i.route === "Full review" || i.returnedToQueueAt !== ""),
    openItems: scopedItems.filter(isOpenItem),
    scopedRecords, stateOfRecord, scopedEscalations, classified, raiseOptions,
    rowOf: (id: string) => gov.queue.find((r) => r.id === id),
    opensRecord,
    canDecide, decide, raise, pause, resume, resubmit, saveChain, chainChangeOf, canDecideChain, decideChain, chainAwaiting,
  };
}

export type ApprovalGovEnv = ReturnType<typeof useApprovalGovEnv>;
