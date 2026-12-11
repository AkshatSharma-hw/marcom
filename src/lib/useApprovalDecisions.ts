/**
 * The approvals decision path, shared by the `/approvals` inbox and the routed
 * `/approvals/:id` record page.
 *
 * Both surfaces must apply exactly the same rules — the same subject-title
 * resolution, the same GR-09 ownership test, the same status propagation onto
 * the subject. One shared hook is what stops the detail page becoming a second,
 * laxer path to the same mutation. It lives outside both component modules so
 * neither page owns the other's logic.
 */

import { toast } from "sonner";

import {
  APPROVAL_GOV_COLLECTIONS,
  clockIso,
  decideStep,
  decisionCommentError,
  getApprovalGovSeed,
  goLiveDecisionNotices,
  itemOfApproval,
  mergedComment,
  recordOfDecision,
  returnedAlert,
  rowForStep,
  spentApprovalNotices,
  stageFor,
  staleVersionReason,
  stepOfApproval,
  subjectLinks,
  subjectTitleOf,
  versionRefOf,
  type ApprovalPause,
  type ApprovalRecord,
  type EscalationRecord,
  type GovClock,
  type GovItem,
  type GovStep,
  type StepDecision,
  type VersionRef,
} from "@/data/enterprise/approvalGov";
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed } from "@/data/enterprise/channelCreative";
import { decisionFacts, type DecisionFacts } from "@/data/enterprise/decisionContext";
import { clearanceDecidedNotices, isFreezeClearance } from "@/data/enterprise/crisis";
import { isOwnCrisisDecision } from "@/lib/crisisFreeze";
import { commsReviewDecidedNotices, isCommsReview } from "@/data/enterprise/commsReview";
import { decisionCommentRequirement } from "@/data/enterprise/orgApproval";
import type { DamAsset } from "@/data/enterprise/dam";
import { getSeedDB } from "@/data/seed";
import { labelOf } from "@/lib/labels";
import type {
  Approval,
  ApprovalStatus,
  Brand,
  Brief,
  BriefStatus,
  Campaign,
  CampaignStatus,
  Communication,
  CommunicationStatus,
  Content,
  ContentStatus,
  EntityName,
  Notification,
  SeedDB,
  Stakeholder,
} from "@/data/types";
import { useLiveDB, useHeldCollection } from "@/data/useLiveDB";
import { activeDemoPackId } from "@/lib/demoPack";
import { contentRoute, contentStageNotice, nextContentStage, nextStageApproval, stageApprover, stageWithHolder } from "@/lib/contentRoute";
import { routablePeople } from "@/data/enterprise/access";
import { useRole, type AppRole } from "@/lib/rbac";
import { useCollection, type Collection } from "@/store/DataStore";
import { subjectFor } from "@/lib/restricted";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

export const PENDING: ApprovalStatus[] = ["Requested", "In Review", "Escalated"];

/**
 * GR-09 segregation of duties — the person who owns (or authored) the subject of
 * an approval may never be the person who decides it. The rule is enforced in
 * two places: the row's decision buttons are disabled, and `decide()` refuses
 * the mutation so the guard cannot be bypassed.
 */
export const SOD_NOTE =
  "Segregation of duties — you own this item; another approver must decide";

/** Roles with org-wide SLA visibility (BLUEPRINT.md Part 9 — workload visibility). */
export const SLA_BOARD_ROLES: AppRole[] = [
  "CMO",
  "Corporate Comms Manager",
  "Legal/Compliance Reviewer",
  "Platform Admin",
];

/**
 * Everything a surface needs to read and decide an approval.
 *
 * The inbox and the routed detail page (`/approvals/:id`) must apply exactly
 * the same rules — the same subject-title resolution, the same GR-09 ownership
 * test, the same status propagation onto the subject. One shared hook is what
 * stops the detail page becoming a second, laxer path to the same mutation.
 */
export interface ApprovalDecisions {
  /** Live DB — reflects decisions taken in this session, not the frozen seed. */
  db: SeedDB;
  /** Seeded stakeholder holding the signed-in role, when one does. */
  stakeholder: Stakeholder | undefined;
  approvals: Collection<Approval>;
  subjectTitle: (entity: EntityName, id: string) => string;
  approverName: (stakeholderId: string) => string;
  stageName: (workflowStageId: string) => string;
  /** Stakeholder who owns/authored the subject, when the entity records one. */
  subjectOwnerStakeholderId: (approval: Approval) => string | undefined;
  /** GR-09 — true when the signed-in stakeholder owns the approval's subject. */
  ownsSubject: (approval: Approval) => boolean;
  /** FR-X3.03 — true when this approval escalated to the signed-in stakeholder. */
  escalatedToMe: (approval: Approval) => boolean;
  /** The version a decision on this approval would cover, when the subject has versions. */
  versionOf: (approval: Approval) => VersionRef | null;
  /** The record of a decision already taken, read from the X3 log. */
  recordOf: (approval: Approval) => ApprovalRecord | undefined;
  /**
   * APPR-001. What stands in the way of this decision, what blocks Approve, and why a
   * comment is required. `decide()` applies the same block and requirement.
   */
  decisionContextOf: (approval: Approval) => DecisionContext;
  /**
   * Records the decision. Returns false when it was refused: a comment is missing
   * from a decision that sends work back, or GR-09 stopped it.
   */
  decide: (approval: Approval, status: StepDecision, verb: string, comment?: string) => boolean;
}

/** APPR-001. The facts and rules a decision dialog shows, as `decide()` applies them. */
export interface DecisionContext extends DecisionFacts {
  /** Why a comment is required whatever the decision, or null when it stays optional. */
  commentRequired: string | null;
}

export function useApprovalDecisions(): ApprovalDecisions {
  /* Labels and blockers read the live DB, not the frozen seed: a campaign
     promoted on the Ideation hub, a brief created with it, or a stage published
     in the workflow designer used to render here as a raw id (`CMP-021`,
     `WFS-016`) because the decision paths below write the store while the
     lookups read the shipped dataset. */
  const db = useLiveDB();
  const { role, userId } = useRole();
  const approvals = useHeldCollection<Approval>("approvals", getSeedDB().approvals);
  // Subject collections — registered with the exact ids the rest of the app
  // uses ("contents" AdminPage/useLiveDB, "campaigns" IdeationHub/AdminPage,
  // "briefs" seed graph) so decisions surface app-wide through useLiveDB.
  const contents = useHeldCollection<Content>("contents", getSeedDB().contents);
  const briefs = useHeldCollection<Brief>("briefs", getSeedDB().briefs);
  const campaigns = useHeldCollection<Campaign>("campaigns", getSeedDB().campaigns);
  const communications = useHeldCollection<Communication>(
    "communications",
    getSeedDB().communications,
  );
  const brands = useHeldCollection<Brand>("brands", getSeedDB().brands);
  const damAssets = useHeldCollection<DamAsset>(CREATIVE_COLLECTIONS.assets, getChannelCreativeSeed().assets);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  // X3: a governed item's steps are ordinary approvals, so a decision here has to
  // advance the item, and every decision leaves a record.
  const govSeed = getApprovalGovSeed();
  const items = useHeldCollection<GovItem>(APPROVAL_GOV_COLLECTIONS.items, govSeed.items);
  const records = useHeldCollection<ApprovalRecord>(APPROVAL_GOV_COLLECTIONS.records, govSeed.records);
  const pauses = useHeldCollection<ApprovalPause>(APPROVAL_GOV_COLLECTIONS.pauses, govSeed.pauses);
  const escalations = useHeldCollection<EscalationRecord>(APPROVAL_GOV_COLLECTIONS.escalations, govSeed.escalations);
  const clock = useHeldCollection<GovClock>(APPROVAL_GOV_COLLECTIONS.clock, govSeed.clock);

  // The signed-in demo identity maps to the seed stakeholder holding that role.
  const stakeholder = signedInPersonIn(db.stakeholders, role, userId);

  /* An approval raised on a Restricted communication carries that
     communication's subject as its own title: in the inbox row, on the approval
     record and in the toast that confirms a decision. The mask follows it here,
     so all three agree with the communications pages. */
  const subjectTitle = (entity: EntityName, id: string): string => {
    if (entity === "Communication") {
      const communication = db.communications.find((c) => c.id === id);
      if (communication) return subjectFor(communication, role);
    }
    /* XC-012: a subject outside the approval pools (a policy, a KPI, a persona) still reads by name. */
    const title = subjectTitleOf(entity, id, db);
    return title === id ? labelOf(entity, id, db) : title;
  };

  const approverName = (stakeholderId: string): string =>
    db.stakeholders.find((s) => s.id === stakeholderId)?.name ?? stakeholderId;

  /**
   * Stakeholder who owns the approval's subject, when the entity records one:
   *   Content / Campaign / Communication → ownerStakeholderId
   *   Brief                              → authorStakeholderId
   *   ContentVersion                     → the parent Content's owner
   *   Asset                              → whoever uploaded it
   * Entities with no ownership field (Budget, Brand) return undefined, which
   * never matches a stakeholder id, so they stay decidable. A governed item names
   * its owner, so an asset on the X3 path has one.
   */
  const subjectOwnerStakeholderId = (approval: Approval): string | undefined => {
    const item = itemOfApproval(approval.id, items.records);
    if (item) return item.ownerStakeholderId || item.requesterStakeholderId;
    switch (approval.subjectEntity) {
      case "Content":
        return contents.records.find((c) => c.id === approval.subjectId)
          ?.ownerStakeholderId;
      case "ContentVersion": {
        const version = db.contentVersions.find((v) => v.id === approval.subjectId);
        return version
          ? contents.records.find((c) => c.id === version.contentId)?.ownerStakeholderId
          : undefined;
      }
      case "Brief":
        return briefs.records.find((b) => b.id === approval.subjectId)
          ?.authorStakeholderId;
      case "Campaign":
        return campaigns.records.find((c) => c.id === approval.subjectId)
          ?.ownerStakeholderId;
      case "Communication":
        return communications.records.find((c) => c.id === approval.subjectId)
          ?.ownerStakeholderId;
      case "Asset":
        return damAssets.records.find((a) => a.id === approval.subjectId)
          ?.uploadedByStakeholderId;
      default:
        return undefined;
    }
  };

  /**
   * GR-09 — true when the signed-in stakeholder owns the approval's subject, or
   * submitted it. FR-X3.02 is the one exception: the owner approves a low-risk
   * variant on the fast track, because a reviewer who is not the owner samples it.
   */
  const ownsSubject = (approval: Approval): boolean => {
    if (stakeholder === undefined) return false;
    const item = itemOfApproval(approval.id, items.records);
    if (item && stepOfApproval(item, approval.id)?.kind === "Owner") return false;
    return (
      subjectOwnerStakeholderId(approval) === stakeholder.id ||
      item?.requesterStakeholderId === stakeholder.id ||
      /* Report R60: the person who declared an incident does not approve its holding statement. */
      isOwnCrisisDecision({ deciderId: stakeholder.id, contentId: contentIdOfApproval(approval), incidents: db.crisisIncidents })
    );
  };

  /** The content an approval decides, where it decides one: the holding statement check reads it. */
  const contentIdOfApproval = (approval: Approval): string | undefined => {
    switch (approval.subjectEntity) {
      case "Content":
        return approval.subjectId;
      case "ContentVersion":
        return db.contentVersions.find((v) => v.id === approval.subjectId)?.contentId;
      case "Communication":
        return communications.records.find((c) => c.id === approval.subjectId)?.contentId;
      default:
        return undefined;
    }
  };

  const escalatedToMe = (approval: Approval): boolean =>
    stakeholder !== undefined &&
    escalations.records.some(
      (e) => e.rowId === approval.id && e.toStakeholderId === stakeholder.id,
    );

  const versionOf = (approval: Approval): VersionRef | null =>
    versionRefOf(approval.subjectEntity, approval.subjectId, {
      contents: contents.records,
      contentVersions: db.contentVersions,
      assets: damAssets.records,
    });

  const recordOf = (approval: Approval): ApprovalRecord | undefined =>
    records.records.find((r) => r.approvalId === approval.id);

  const decisionContextOf = (approval: Approval): DecisionContext => {
    const escalated =
      approval.status === "Escalated" || escalations.records.some((e) => e.rowId === approval.id);
    const tier = itemOfApproval(approval.id, items.records)?.tier ?? null;
    return {
      ...decisionFacts(
        approval,
        {
          campaigns: campaigns.records,
          contents: contents.records,
          contentVersions: db.contentVersions,
          briefs: briefs.records,
          approvals: approvals.records,
        },
        activeDemoPackId(),
      ),
      commentRequired: decisionCommentRequirement({ escalated, tier }),
    };
  };

  const stageName = (workflowStageId: string): string =>
    db.workflowStages.find((s) => s.id === workflowStageId)?.name ?? workflowStageId;

  /**
   * Propagate a decision onto the approval's subject record.
   *
   * Transition table (decision → subject status):
   *   Content:  Approved → 'Approved' · Rejected → 'Rework'  · Changes Requested → 'Rework'
   *   Brief:    Approved → 'Approved' · Rejected → 'Draft'   · Changes Requested → 'Draft'
   *   Campaign:      Approved → 'Approved' · Rejected → 'Planned' · Changes Requested → 'Planned'
   *   Communication: Approved → 'Approved' · Rejected → 'Rework'  · Changes Requested → 'Rework'
   *   Asset:    Approved → 'Approved' · Rejected → 'Intake'  · Changes Requested → 'Intake'
   *   Brand:    Approved → the tone proposed in the approval comment is applied
   *
   * Returns the subject's new status, or null when the subject entity has no
   * lifecycle to advance (or the record no longer exists).
   */
  const advanceSubject = (
    approval: Approval,
    decision: ApprovalStatus,
    now: string,
  ): string | null => {
    const approved = decision === "Approved";
    switch (approval.subjectEntity) {
      case "Content": {
        if (!contents.records.some((r) => r.id === approval.subjectId)) return null;
        const next: ContentStatus = approved ? "Approved" : "Rework";
        contents.updateIn(approval.subjectId, { status: next, updatedAt: now });
        return next;
      }
      case "Brief": {
        if (!briefs.records.some((r) => r.id === approval.subjectId)) return null;
        const next: BriefStatus = approved ? "Approved" : "Draft";
        briefs.updateIn(approval.subjectId, { status: next, updatedAt: now });
        return next;
      }
      case "Campaign": {
        if (!campaigns.records.some((r) => r.id === approval.subjectId)) return null;
        const next: CampaignStatus = approved ? "Approved" : "Planned";
        campaigns.updateIn(approval.subjectId, { status: next, updatedAt: now });
        return next;
      }
      case "Communication": {
        const comm = communications.records.find((r) => r.id === approval.subjectId);
        if (!comm) return null;
        /* WF-006: legal clearance of a frozen send records the decision and leaves the send
           paused. Only "Lift freeze" releases it. */
        if (isFreezeClearance(approval) && comm.status === "Paused") return null;
        const next: CommunicationStatus = approved ? "Approved" : "Rework";
        communications.updateIn(approval.subjectId, { status: next, updatedAt: now });
        return next;
      }
      case "Asset": {
        if (!damAssets.records.some((r) => r.id === approval.subjectId)) return null;
        const next = approved ? "Approved" : "Intake";
        damAssets.updateIn(approval.subjectId, { status: next });
        return next;
      }
      case "Brand": {
        if (!approved) return null;
        if (!brands.records.some((r) => r.id === approval.subjectId)) return null;
        const proposed = /^Proposed tone:\s*([\s\S]+)$/.exec(approval.comment ?? "");
        if (!proposed) return null;
        brands.updateIn(approval.subjectId, { tone: proposed[1], updatedAt: now });
        return null;
      }
      default:
        return null;
    }
  };

  /**
   * CONT-005. An approved content stage opens the next stage on the item's route (a price
   * promotion passes Claims review), and the item stays In Review until the last one.
   * Returns null when the approved stage was the last, so the subject is approved.
   */
  const openNextContentStage = (approval: Approval, now: string): string | null => {
    if (approval.subjectEntity !== "Content") return null;
    const record = contents.records.find((r) => r.id === approval.subjectId);
    if (!record) return null;
    const body = db.contentVersions.find((v) => v.id === (approval.subjectVersionId ?? record.currentVersionId))?.body ?? "";
    const stage = nextContentStage(contentRoute(record, body, db.workflows, db.workflowStages), approval.workflowStageId);
    const approver = stage && stageApprover(stage, record.brandId, routablePeople(activeDemoPackId()), record.ownerStakeholderId);
    if (!stage || !approver) return null;
    const nextId = approvals.createIn(nextStageApproval({ previous: approval, stage, approverId: approver.id, now }), "APR-");
    /* CONT-005: the next stage's approver (Claims Counsel on a price promotion) is told on the bell. */
    notifications.createIn(contentStageNotice({ approvalId: nextId, approverId: approver.id, content: record, stage, now }));
    contents.updateIn(record.id, { status: "In Review", updatedAt: now });
    return `In Review · next stage ${stageWithHolder(stage, approver.name)}`;
  };

  /** A step that opens writes its row at the subject's own workflow stage. */
  const stageOfStep = (item: GovItem, step: GovStep): string =>
    stageFor(
      contents.records.find((c) => c.id === item.subjectId)?.workflowId,
      step.role,
      db.workflows,
      db.workflowStages,
    );

  /**
   * Moves a governed item on. The subject only moves when `decideStep` says the
   * chain has finished, so one reviewer of two cannot approve it alone.
   */
  const advanceItem = (
    item: GovItem,
    approval: Approval,
    status: StepDecision,
    now: string,
  ): string | null => {
    const outcome = decideStep(item, approval.id, status, now);
    if (!outcome) return null;
    items.updateIn(item.id, outcome.patch);
    const next = { ...item, ...outcome.patch };
    for (const step of outcome.opened) approvals.createIn(rowForStep(next, step, stageOfStep(next, step)));
    for (const id of outcome.withdrawn) approvals.updateIn(id, { status: "Withdrawn", updatedAt: now });
    if (outcome.pause) pauses.createIn(outcome.pause, "PAU-");
    return outcome.subject ? advanceSubject(approval, outcome.subject, now) : null;
  };

  const decide = (
    approval: Approval,
    status: StepDecision,
    verb: string,
    comment = "",
  ): boolean => {
    // FR-X3.04 — a decision that sends work back must say why, however it is
    // reached, so the rule lives here and both surfaces only show its message.
    // APPR-001 — so must any decision on an escalated or high-risk item.
    const context = decisionContextOf(approval);
    const commentError = decisionCommentError(status, comment, context.commentRequired);
    if (commentError) {
      toast.error("A comment is needed", { description: commentError });
      return false;
    }
    // APPR-001 — a go-live waits for the brief it launches to be signed.
    if (status === "Approved" && context.approveBlock) {
      toast.error("Not approved", { description: context.approveBlock });
      return false;
    }
    // GR-09 — server-side equivalent of the disabled buttons: an owner can never
    // decide their own item, however the call is reached. The routed detail
    // page calls this same function, so the rule holds there too.
    if (ownsSubject(approval)) {
      toast.error("Blocked by segregation of duties", {
        description: `${approval.id} · you own ${subjectTitle(
          approval.subjectEntity,
          approval.subjectId,
        )} — another approver must decide it.`,
      });
      return false;
    }
    const version = versionOf(approval);
    const item = itemOfApproval(approval.id, items.records);
    if (item && stepOfApproval(item, approval.id)?.state !== "Active") {
      toast.error("This step is not open", { description: `${approval.id} has already moved on.` });
      return false;
    }
    const stale = item && status === "Approved" ? staleVersionReason(item, version) : null;
    if (stale) {
      toast.error("Not approved", { description: stale });
      return false;
    }
    // The demo clock, moved on by the simulate control, so a decision's date can
    // be measured against the requests and deadlines it answers.
    const now = clockIso(clock.records);
    const title = subjectTitle(approval.subjectEntity, approval.subjectId);
    approvals.updateIn(approval.id, {
      status,
      decidedAt: now,
      updatedAt: now,
      comment: mergedComment(approval.comment, comment),
      subjectVersionId: version?.id ?? approval.subjectVersionId,
    });
    records.createIn(
      recordOfDecision({
        approval,
        decision: status,
        approverStakeholderId: stakeholder?.id ?? approval.approverStakeholderId,
        decidedAt: now,
        comment,
        version,
        title,
        ...(item
          ? { brandId: item.brandId, campaignId: item.campaignId }
          : subjectLinks(approval.subjectEntity, approval.subjectId, {
              ...db,
              assets: damAssets.records,
            })),
      }),
    );
    const owner = subjectOwnerStakeholderId(approval);
    const goLive = approval.subjectEntity === "Campaign" ? campaigns.records.find((c) => c.id === approval.subjectId) : undefined;
    if (status !== "Approved" && owner && !goLive) {
      notifications.createIn(returnedAlert(approval, owner, title, comment, now));
    }
    /* WF-012, APPR-006: the reminders and escalation notices about it are spent, for everyone. */
    for (const id of spentApprovalNotices(approval.id, { entity: approval.subjectEntity, id: approval.subjectId }, notifications.records)) {
      notifications.removeFrom(id);
    }
    /* WF-012: a go-live decision reaches the approver it was escalated from, and the owner. */
    if (goLive) {
      const escalation = escalations.records.find((e) => e.rowId === approval.id);
      const decider = stakeholder ?? db.stakeholders.find((s) => s.id === approval.approverStakeholderId);
      for (const notice of goLiveDecisionNotices({
        approvalId: approval.id,
        campaign: goLive,
        decision: status,
        decider: { id: decider?.id ?? "", role, title: (decider?.name ?? role).split(",")[0] },
        escalatedFromId: escalation?.fromStakeholderId,
        comment,
        at: now,
      })) {
        if (notifications.records.some((n) => n.id === notice.id)) notifications.updateIn(notice.id, notice);
        else notifications.createIn(notice);
      }
    }
    /* WF-006: a decided clearance of a frozen send tells whoever asked for it, and the owner. */
    const clearedSend = isFreezeClearance(approval)
      ? communications.records.find((c) => c.id === approval.subjectId && c.status === "Paused")
      : undefined;
    if (clearedSend) {
      for (const notice of clearanceDecidedNotices({
        approval,
        decision: status,
        comm: clearedSend,
        deciderName: stakeholder?.name ?? role,
        comment,
        at: now,
      })) {
        notifications.createIn(notice);
      }
    }
    /* COMM-003: the Corporate Communications Lead's review decision reaches the author. */
    const reviewedComm = isCommsReview(approval) ? communications.records.find((c) => c.id === approval.subjectId) : undefined;
    if (reviewedComm) {
      for (const notice of commsReviewDecidedNotices({
        approval,
        decision: status,
        comm: reviewedComm,
        deciderId: stakeholder?.id ?? approval.approverStakeholderId,
        deciderName: stakeholder?.name ?? role,
        comment,
        at: now,
      })) {
        if (!notifications.records.some((n) => n.id === notice.id)) notifications.createIn(notice);
      }
    }
    const nextStatus = item
      ? advanceItem(item, approval, status, now)
      : (status === "Approved" ? openNextContentStage(approval, now) : null) ?? advanceSubject(approval, status, now);
    if (nextStatus !== null) {
      /* U-28: "Requested changes on — X" read broken; the dash form drops the trailing "on". */
      toast.success(`${verb.replace(/ on$/, "")} — ${title} moved to ${nextStatus}`, {
        description: `${approval.id} · decision recorded`,
      });
    } else {
      toast.success(`${verb} '${title}'`, {
        description: `${approval.id} · decision recorded`,
      });
    }
    return true;
  };

  return {
    db,
    stakeholder,
    approvals,
    subjectTitle,
    approverName,
    stageName,
    subjectOwnerStakeholderId,
    ownsSubject,
    escalatedToMe,
    versionOf,
    recordOf,
    decisionContextOf,
    decide,
  };
}
