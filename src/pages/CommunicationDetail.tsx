/**
 * Routed detail page for one Communication — `/communications/:id`.
 *
 * This replaces the side sheet the Communications workspace used to open. A
 * sheet has no URL, so a communication could not be linked, bookmarked, opened
 * in a new tab or returned to with the back button. Everything the sheet
 * showed is here, plus the two things it could not fit: the versions of the
 * linked content, and which version each channel execution actually carries.
 *
 * ABAC (blueprint), carried over from the list unchanged:
 *  - a 'Restricted' communication stays *reachable* by id, but its subject and
 *    body render masked unless the signed-in role may read restricted comms;
 *  - the audit trail is suppressed while masked, because event details quote
 *    the subject and would defeat the masking;
 *  - an Agency User sees a communication only through an activity assigned to
 *    their agency, or a draft they own themselves — anything else reads as
 *    out of scope, not as missing.
 */

import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { CalendarClock, Gavel, Lock, Megaphone, Pause, Pencil, Play, Send, Undo2 } from "lucide-react";
import { toast } from "sonner";

import { getSeedDB } from "@/data/seed";
import { useLiveDB, useHeldCollection } from "@/data/useLiveDB";
import type {
  Approval,
  ChannelExecution,
  Communication,
  ContentVersion,
  Notification,
  SeedDB,
} from "@/data/types";
import {
  LEGAL_CLEARANCE_STAGE_ID,
  LIFT_ROLES,
  brandIdForCommunication,
  clearanceApproval,
  clearanceFor,
  clearanceRequestNotice,
  clearanceState,
  counselFor,
  freezeIncidentFor,
  liftPatches,
  liftQuestion,
  liftRefusal,
  releasedNotice,
  requestClearanceRefusal,
} from "@/data/enterprise/crisis";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import { routablePeople } from "@/data/enterprise/access";
import { COMMS_REVIEW_STAGE_ID, commsReviewApproval, commsReviewAskNotice, commsReviewerFor } from "@/data/enterprise/commsReview";
import {
  SUBJECT_MAX,
  deliveryNotice,
  deliveryRefusal,
  disclosureMismatch,
  linkedIncidentOf,
  nextMajorVersion,
  rescheduleConflict,
  withdrawnNotice,
} from "@/data/enterprise/commsRules";
import { useCollection } from "@/store/DataStore";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { blockerFor } from "@/data/selectors/blockerSelectors";
import { isPastOnDemoClock } from "@/data/selectors/campaignSelectors";
import { originOf, type OriginInfo } from "@/data/selectors/originSelectors";
import { useRole } from "@/lib/rbac";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";
import { withOrgRights } from "@/lib/orgRoles";
import { agencyScopeForRole } from "@/lib/agencyScope";
import { fmtDate, plural } from "@/lib/format";
import {
  ClassificationChip,
  CommsTypeChip,
} from "@/components/marcomm/CommsChips";
import { DEFAULT_LOCALE } from "@/lib/i18n";

import {
  RecordDetailHeader,
  RecordDetailPage,
  RecordNotFound,
} from "@/components/marcomm/RecordDetail";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { BlockerLine } from "@/components/marcomm/BlockerLine";
import { OriginChip } from "@/components/marcomm/OriginChip";
import { RecordAuditTrail } from "@/components/marcomm/RecordAuditTrail";
import { approvalRoute } from "@/components/approvals/approvalRoute";
import { distinctKinds } from "@/components/communications/channelFormat";
import { CommunicationPreview } from "@/components/communications/CommunicationPreview";
import { monthWindow } from "@/components/communications/window";
import { CountChip } from "@/components/platform/CountChip";
import { GanttChart } from "@/components/platform/GanttChart";
import { ganttTone } from "@/components/platform/tones";
import { WorkflowPreview } from "@/components/platform/WorkflowPreview";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

/* ------------------------------------------------------------------ */
/* ABAC — restricted masking (identical rule to CommunicationsPage)    */
/* ------------------------------------------------------------------ */

const RESTRICTED_READ_ROLES = [
  "Corporate Comms Manager",
  "CMO",
  "Executive",
  "Platform Admin",
] as const;

const MASKED_SUBJECT = "Restricted communication";
const MASKED_BODY = "Restricted — message body hidden for your role.";

/** Roles that may edit any drafting communication (beyond its owner). XC-020: the Platform Admin reads. */
const EDIT_ANY_ROLES: readonly string[] = withOrgRights<string>(["Corporate Comms Manager"], "communications", "E");

/* ------------------------------------------------------------------ */
/* Derivations (pure over SeedDB)                                      */
/* ------------------------------------------------------------------ */

/** Campaign a communication rolls up to via its activity, if any. */
function lineageOf(db: SeedDB, comm: Communication) {
  const activity = comm.campaignActivityId
    ? db.campaignActivities.find((a) => a.id === comm.campaignActivityId)
    : undefined;
  const campaign = activity
    ? db.campaigns.find((c) => c.id === activity.campaignId)
    : undefined;
  return { activity, campaign };
}

/**
 * Origin of a communication. A communication carries no production record of
 * its own — what it sends is the content it is bound to, so its provenance is
 * that content's provenance. Same rule as the list, so the chip cannot differ
 * between the row and the page it opens.
 */
function commOrigin(db: SeedDB, comm: Communication): OriginInfo {
  return comm.contentId
    ? originOf(db, "Content", comm.contentId)
    : originOf(db, "Communication", comm.id);
}

/* ------------------------------------------------------------------ */
/* Edit draft dialog                                                   */
/* ------------------------------------------------------------------ */

function EditCommunicationDialog({
  comm,
  onSave,
  onClose,
}: {
  comm: Communication;
  onSave: (patch: { subject: string; body?: string }) => void;
  onClose: () => void;
}) {
  const [subject, setSubject] = useState(comm.subject);
  const [body, setBody] = useState(comm.body ?? "");
  const canSave = subject.trim().length > 0;

  const save = (): void => {
    if (!canSave) return;
    onSave({
      subject: subject.trim(),
      body: body.trim() ? body.trim() : undefined,
    });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit draft</DialogTitle>
          <DialogDescription>
            {comm.id} · update the subject and message body while the
            communication is still drafting.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="space-y-1.5">
            <Label htmlFor="edit-comm-subject">Subject</Label>
            <Input
              id="edit-comm-subject"
              value={subject}
              maxLength={SUBJECT_MAX}
              onChange={(e) => setSubject(e.target.value.slice(0, SUBJECT_MAX))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-comm-body">Message body</Label>
            <Textarea
              id="edit-comm-body"
              value={body}
              rows={6}
              placeholder="Message copy (optional)"
              onChange={(e) => setBody(e.target.value)}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!canSave}>
            <Pencil className="mr-1.5 h-3.5 w-3.5" />
            Save changes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* COMM-004: revise the copy of a frozen send as a new version         */
/* ------------------------------------------------------------------ */

function ReviseCopyDialog({
  comm,
  versionNumber,
  initialBody,
  onSave,
  onClose,
}: {
  comm: Communication;
  versionNumber: string;
  initialBody: string;
  onSave: (body: string) => void;
  onClose: () => void;
}) {
  const [body, setBody] = useState(initialBody);
  const changed = body.trim().length > 0 && body.trim() !== initialBody.trim();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Revise copy</DialogTitle>
          <DialogDescription>
            {comm.id} · saved as {versionNumber}. Its pending sends carry {versionNumber}; it stays paused until it is
            cleared and the freeze is lifted.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5 py-1">
          <Label htmlFor="revise-comm-body">Revised copy</Label>
          <Textarea id="revise-comm-body" value={body} rows={6} onChange={(e) => setBody(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!changed}
            onClick={() => {
              onSave(body.trim());
              onClose();
            }}
          >
            <Pencil className="mr-1.5 h-3.5 w-3.5" />
            Save as {versionNumber}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function CommunicationDetail() {
  const db = useLiveDB();
  const { id } = useParams<{ id: string }>();
  const { role, userId } = useRole();
  // Write handle only — reads go through useLiveDB, which is backed by the
  // same "communications" collection id.
  const communications = useHeldCollection<Communication>(
    "communications",
    getSeedDB().communications,
  );
  // WF-006: write handles for a frozen send's clearance and release.
  const approvals = useHeldCollection<Approval>("approvals", getSeedDB().approvals);
  const channelExecutions = useHeldCollection<ChannelExecution>("channelExecutions", getSeedDB().channelExecutions);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const [editing, setEditing] = useState(false);
  const [freezeStep, setFreezeStep] = useState<"request" | "lift" | "withdraw" | "revise" | null>(null);
  const contentVersions = useHeldCollection<ContentVersion>("contentVersions", getSeedDB().contentVersions);
  /* COMM-005: moving an approved send's delivery. */
  const [deliveryStep, setDeliveryStep] = useState<"reschedule" | "hold" | "submit" | null>(null);
  const [rescheduleAt, setRescheduleAt] = useState("");

  const comm = db.communications.find((c) => c.id === id);

  // Agency users reach a communication through an activity assigned to their
  // agency, or through a draft they own. Same predicate as the list, so a page
  // cannot become a way around the list's scoping.
  const agencyScope = agencyScopeForRole(db, role);
  /* The signed-in person, so the owner of a draft they created is recognised as its owner. */
  const stakeholder = signedInPersonIn(db.stakeholders, role, userId);
  const inAgencyScope =
    !agencyScope ||
    (comm !== undefined &&
      ((stakeholder !== undefined && comm.ownerStakeholderId === stakeholder.id) ||
        (comm.campaignActivityId !== undefined &&
          agencyScope.activityIds.has(comm.campaignActivityId))));

  if (!comm || !inAgencyScope) {
    return (
      <RecordNotFound
        icon={Megaphone}
        noun="communication"
        collection="communications"
        id={id}
        backTo="/communications"
        backLabel="communications"
        outOfScope={comm !== undefined}
        scopeHint={agencyScope?.agencyName ?? undefined}
      />
    );
  }

  const canReadRestricted = (RESTRICTED_READ_ROLES as readonly string[]).includes(role);
  const masked = comm.classification === "Restricted" && !canReadRestricted;
  const subject = masked ? MASKED_SUBJECT : comm.subject;

  const { activity, campaign } = lineageOf(db, comm);
  const audience = db.audiences.find((a) => a.id === comm.audienceId);
  const owner = db.stakeholders.find((s) => s.id === comm.ownerStakeholderId);
  const content = comm.contentId
    ? db.contents.find((c) => c.id === comm.contentId)
    : undefined;

  const executions = db.channelExecutions
    .filter((x) => x.communicationId === comm.id)
    .slice()
    .sort((a, b) =>
      (a.scheduledAt ?? "").localeCompare(b.scheduledAt ?? "", DEFAULT_LOCALE),
    );

  /* Versions of the linked content, newest first — the copy this
     communication can actually put on a channel. Executions point at one of
     these by id, so the table below can say which version each send carries
     instead of printing a bare identifier. */
  const versions = content
    ? db.contentVersions
        .filter((v) => v.contentId === content.id)
        .slice()
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt, DEFAULT_LOCALE))
    : [];
  const versionLabel = (versionId: string): string => {
    const v = versions.find((candidate) => candidate.id === versionId);
    return v ? `${v.versionNumber} · ${v.locale}` : versionId;
  };
  /** Version ids actually carried by a send — drives the "in flight" marker. */
  const scheduledVersionIds = new Set(
    executions
      .map((x) => x.contentVersionId)
      .filter((vid): vid is string => Boolean(vid)),
  );

  const origin = commOrigin(db, comm);
  const blocker = blockerFor(db, "Communication", comm.id, comm.status);
  const channelName = (cid: string): string =>
    db.channels.find((ch) => ch.id === cid)?.name ?? cid;
  const channelKind = (cid: string): string =>
    db.channels.find((ch) => ch.id === cid)?.channelKind ?? "channel";
  /* XC-012: "Employee intranet send, Nov 1", not "intranet · CHX-040". */
  const sendLabel = (x: ChannelExecution): string =>
    `${channelName(x.channelId)} send${x.scheduledAt ? `, ${new Date(x.scheduledAt).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}` : ""}`;

  /* The preview. It is drawn in the frame of each channel kind the record is
     sent on, from the copy the record holds: its own body, or where it has
     none, the current version of the content it sends. A masked record hands
     the preview its masked subject and no copy at all. */
  const previewKinds = distinctKinds(
    executions.map((x) => db.channels.find((ch) => ch.id === x.channelId)?.channelKind),
  );
  const currentVersion = content
    ? versions.find((v) => v.id === content.currentVersionId) ?? versions[0]
    : undefined;
  const previewBody = masked ? undefined : comm.body ?? currentVersion?.body;
  const previewBrand =
    db.brands.find((b) => b.id === (campaign?.brandId ?? content?.brandId))?.name ?? db.org.name;

  /* The approval route, where an approval has been raised on this record. It is
     the workflow of the most recent one, with every approval on the record laid
     over its stages. Nothing here quotes the subject or a comment. */
  const ownApprovals = db.approvals
    .filter((a) => a.subjectEntity === "Communication" && a.subjectId === comm.id)
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt, DEFAULT_LOCALE));
  const latestApproval = ownApprovals[0];
  const approvalWorkflowId = latestApproval
    ? db.workflowStages.find((s) => s.id === latestApproval.workflowStageId)?.workflowId
    : undefined;
  const approvalWorkflow = db.workflows.find((w) => w.id === approvalWorkflowId);
  const approvalSteps = latestApproval
    ? approvalRoute({
        approval: latestApproval,
        siblings: ownApprovals.slice(1),
        stages: db.workflowStages
          .filter((s) => s.workflowId === approvalWorkflowId)
          .slice()
          .sort((a, b) => a.order - b.order),
        item: undefined,
        approverName: (sid) => db.stakeholders.find((s) => s.id === sid)?.name ?? sid,
        pastSla: (a) => isPastOnDemoClock(a.slaDueAt),
        selfLabel: null,
      }).steps
    : [];

  /* Sends with a date, for the timeline on the Delivery tab. */
  const datedExecutions = executions.filter((x) => x.scheduledAt);
  const sendWindow = monthWindow(datedExecutions.map((x) => x.scheduledAt));

  /**
   * Draft editing — same rule the list applied from inside its sheet: the
   * owner may edit their own draft, the Corporate Comms Manager may edit any,
   * and a masked Restricted row is never editable (editing would
   * expose the subject and body the mask hides).
   */
  /* COMM-003: a draft, or one review sent back for changes, is edited and submitted again. */
  const canEdit =
    (comm.status === "Drafting" || comm.status === "Rework") &&
    !masked &&
    ((EDIT_ANY_ROLES as readonly string[]).includes(role) ||
      (stakeholder !== undefined && comm.ownerStakeholderId === stakeholder.id));

  const saveDraft = (patch: { subject: string; body?: string }): void => {
    if (!canEdit) return;
    communications.updateIn(comm.id, {
      subject: patch.subject,
      body: patch.body,
      updatedAt: DEMO_NOW_ISO,
    });
    toast.success(`Updated draft '${patch.subject}'`, {
      description: `${comm.id} · subject and body saved`,
    });
  };

  /* WF-006 (COMM-004, COMM-009). A send frozen under an incident is released only after
     Claims Counsel clears it: its owner or the Corporate Communications Lead asks, Claims
     Counsel decides in Approvals, and the CMO or the Corporate Communications Lead lifts
     the freeze. The rules are in crisis.ts; this page asks first and writes. */
  const actor =
    db.stakeholders.find((s) => s.id === userId && s.role === role) ?? stakeholder;
  const freezeIncident = freezeIncidentFor(db, db.crisisIncidents, comm, db.channelExecutions);
  const clearance = freezeIncident ? clearanceFor(db.approvals, comm.id, freezeIncident) : undefined;
  const actorRef = { id: actor?.id ?? userId, role };
  const requestBlock = requestClearanceRefusal(actorRef, comm, freezeIncident, clearance);
  const liftBlock = liftRefusal(actorRef, comm, freezeIncident, clearance);
  const counsel = freezeIncident
    ? counselFor(db.stakeholders, freezeIncident, brandIdForCommunication(db, comm, db.channelExecutions))
    : undefined;
  const offerRequest =
    freezeIncident !== undefined && !masked && (role === "Corporate Comms Manager" || actor?.id === comm.ownerStakeholderId);
  const offerLift = freezeIncident !== undefined && !masked && LIFT_ROLES.includes(role);

  const requestClearance = (): void => {
    if (!freezeIncident || requestBlock || !counsel) {
      toast.error("Clearance not requested", { description: requestBlock ?? "No Claims Counsel holds this brand." });
      return;
    }
    const now = DEMO_NOW_ISO;
    const stage = db.workflowStages.find((s) => s.id === LEGAL_CLEARANCE_STAGE_ID);
    const approvalId = approvals.createIn(
      clearanceApproval({
        communicationId: comm.id,
        approverId: counsel.id,
        requesterId: actorRef.id,
        at: now,
        slaHours: stage?.slaHours,
      }),
      "APR-",
    );
    notifications.createIn(
      clearanceRequestNotice({
        approvalId,
        approverId: counsel.id,
        comm,
        incidentId: freezeIncident.id,
        requesterName: actor?.name ?? role,
        at: now,
      }),
    );
    setFreezeStep(null);
    toast.success(`Legal clearance requested for ${comm.id}`, {
      description: `${approvalId} · ${counsel.name}`,
    });
  };

  const liftFreeze = (): void => {
    if (!freezeIncident || liftBlock) {
      toast.error("Freeze not lifted", { description: liftBlock ?? `${comm.id} is not frozen.` });
      return;
    }
    const now = DEMO_NOW_ISO;
    const patch = liftPatches(comm, db.channelExecutions, now);
    communications.updateIn(comm.id, { status: patch.status, updatedAt: now });
    for (const executionId of patch.executionIds) {
      channelExecutions.updateIn(executionId, { status: "queued", updatedAt: now });
    }
    notifications.createIn(
      releasedNotice({ comm, status: patch.status, incidentId: freezeIncident.id, actorName: actor?.name ?? role, at: now }),
    );
    setFreezeStep(null);
    toast.success(`${comm.id} released from the ${freezeIncident.id} freeze`, {
      description: `Now ${patch.status}`,
    });
  };

  /* COMM-004. The owner and the Corporate Communications Lead may also revise the frozen
     copy as a new version, or withdraw the send with a reason. */
  const actorId = actor?.id ?? userId;
  const corpCommsLeads = db.stakeholders.filter((s) => s.role === "Corporate Comms Manager");
  const revisedNumber = nextMajorVersion(versions.map((v) => v.versionNumber));

  const reviseCopy = (body: string): void => {
    if (!offerRequest) return;
    const now = DEMO_NOW_ISO;
    let versionId: string | undefined;
    if (content) {
      versionId = contentVersions.createIn(
        {
          contentId: content.id,
          versionNumber: revisedNumber,
          locale: currentVersion?.locale ?? DEFAULT_LOCALE,
          ...(currentVersion?.regionId && { regionId: currentVersion.regionId }),
          body,
          ...(currentVersion?.assetIds && { assetIds: currentVersion.assetIds }),
          aiGenerated: false,
          createdAt: now,
          updatedAt: now,
        },
        "CV-",
      );
      for (const x of executions) {
        if (x.status === "queued" || x.status === "draft") channelExecutions.updateIn(x.id, { contentVersionId: versionId, updatedAt: now });
      }
    }
    communications.updateIn(comm.id, { body, updatedAt: now });
    toast.success(`${comm.id} copy revised`, {
      description: versionId ? `${revisedNumber} (${versionId}) · pending sends carry it` : "Message body saved",
    });
  };

  const withdrawSend = (reason: string): void => {
    if (!offerRequest) return;
    const now = DEMO_NOW_ISO;
    communications.updateIn(comm.id, { status: "Withdrawn", updatedAt: now });
    for (const x of executions) {
      if (x.status === "queued" || x.status === "draft") channelExecutions.updateIn(x.id, { status: "draft", updatedAt: now });
    }
    const told = new Set([comm.ownerStakeholderId, ...corpCommsLeads.map((s) => s.id)]);
    told.delete(actorId);
    for (const recipientId of told) {
      notifications.createIn(withdrawnNotice({ comm, recipientId, actorName: actor?.name ?? role, reason, at: now }));
    }
    setFreezeStep(null);
    toast.success(`${comm.id} withdrawn`, { description: reason });
  };

  /* COMM-005. The incident this send answers, and moving its delivery. */
  const linkedIncident = linkedIncidentOf(comm, db.crisisIncidents);
  const deliveryBlock = deliveryRefusal(actorId, comm, linkedIncident);
  const offerDelivery = !masked && deliveryBlock === null;
  const rescheduleIso = rescheduleAt && !Number.isNaN(Date.parse(rescheduleAt)) ? new Date(rescheduleAt).toISOString() : "";
  const rescheduleBlock = rescheduleConflict(comm.id, rescheduleIso, db.channelExecutions, DEMO_NOW_ISO, channelName);

  const tellCorpComms = (kind: "rescheduled" | "held", when?: string): void => {
    const now = DEMO_NOW_ISO;
    for (const lead of corpCommsLeads) {
      if (lead.id === actorId) continue;
      notifications.createIn(deliveryNotice({ kind, comm, recipientId: lead.id, actorName: actor?.name ?? role, when, at: now }));
    }
  };

  const reschedule = (): void => {
    if (!offerDelivery || rescheduleBlock) return;
    const when = rescheduleIso;
    const now = DEMO_NOW_ISO;
    communications.updateIn(comm.id, { scheduledAt: when, updatedAt: now });
    for (const x of executions) {
      if (x.status === "queued" || x.status === "draft") channelExecutions.updateIn(x.id, { scheduledAt: when, status: "queued", updatedAt: now });
    }
    tellCorpComms("rescheduled", when);
    setDeliveryStep(null);
    toast.success(`${comm.id} rescheduled`, { description: fmtDate(when) });
  };

  const hold = (): void => {
    if (!offerDelivery) return;
    const now = DEMO_NOW_ISO;
    communications.updateIn(comm.id, { scheduledAt: undefined, updatedAt: now });
    for (const x of executions) {
      if (x.status === "queued") channelExecutions.updateIn(x.id, { status: "draft", updatedAt: now });
    }
    tellCorpComms("held");
    setDeliveryStep(null);
    toast.success(`${comm.id} held`, { description: "It does not send until it is rescheduled." });
  };

  /* COMM-003. A drafting communication goes to review from its record. */
  const submitForReview = (): void => {
    if (!canEdit) return;
    const now = DEMO_NOW_ISO;
    /* It reaches the Corporate Communications Lead's Approvals and bell (never the author's own). */
    const reviewer = commsReviewerFor(routablePeople(), brandIdForCommunication(db, comm, db.channelExecutions), actorId);
    if (!reviewer) {
      setDeliveryStep(null);
      toast.error("Not submitted", { description: "No Corporate Communications Lead holds this brand." });
      return;
    }
    const stage = db.workflowStages.find((s) => s.id === COMMS_REVIEW_STAGE_ID);
    const approvalId = approvals.createIn(
      commsReviewApproval({ communicationId: comm.id, approverId: reviewer.id, authorId: actorId, at: now, slaHours: stage?.slaHours }),
      "APR-",
    );
    notifications.createIn(commsReviewAskNotice({ approvalId, approverId: reviewer.id, comm, authorName: actor?.name ?? role, at: now }));
    communications.updateIn(comm.id, { status: "In Review", updatedAt: now });
    setDeliveryStep(null);
    toast.success(`${comm.id} submitted for review`, { description: `${approvalId} · ${reviewer.name}` });
  };

  /* COMM-006. Locale versions carry the same disclosure. */
  const disclosureProblem = masked ? null : disclosureMismatch(versions);

  const facts: { label: string; node: ReactNode }[] = [
    { label: "Type", node: <CommsTypeChip commsType={comm.commsType} /> },
    {
      label: "Classification",
      node: <ClassificationChip classification={comm.classification} />,
    },
    {
      label: "Audience",
      node: audience ? (
        <Link
          to={`/audiences/${audience.id}`}
          className="text-sm text-info hover:underline"
        >
          {audience.name}
        </Link>
      ) : (
        <span className="text-sm text-muted-foreground">{comm.audienceId}</span>
      ),
    },
    {
      label: "Owner",
      node: <span className="text-sm">{owner?.name ?? comm.ownerStakeholderId}</span>,
    },
    {
      label: "Scheduled",
      node: (
        <span className="text-sm tabular-nums">
          {comm.scheduledAt ? fmtDate(comm.scheduledAt) : "Not scheduled"}
        </span>
      ),
    },
    {
      label: "Campaign",
      node: campaign ? (
        <Link
          to={`/campaigns/${campaign.id}`}
          className="text-sm text-info hover:underline"
        >
          {campaign.name}
        </Link>
      ) : (
        <span className="text-sm text-muted-foreground">Standalone</span>
      ),
    },
    ...(linkedIncident
      ? [
          {
            label: "Linked incident",
            node: (
              <Link
                to={`/governance?incident=${linkedIncident.id}`}
                className="text-sm text-info hover:underline"
                title={`${linkedIncident.title} (${linkedIncident.id})`}
              >
                {linkedIncident.title} ({linkedIncident.id})
              </Link>
            ),
          },
        ]
      : []),
  ];

  return (
    <RecordDetailPage>
      <RecordDetailHeader
        db={db}
        entity="Communication"
        id={comm.id}
        title={subject}
        description={`${comm.classification} · ${comm.commsType}`}
        status={comm.status}
        blocker={blocker}
        backTo="/communications"
        backLabel="Communications"
        chipPrefix={<OriginChip info={origin} />}
        actions={
          canEdit || offerRequest || offerLift ? (
            <>
              {offerRequest && (
                <Button variant="outline" size="sm" onClick={() => setFreezeStep("request")}>
                  <Gavel className="mr-1.5 h-3.5 w-3.5" />
                  Request legal clearance
                </Button>
              )}
              {offerRequest && (
                <Button variant="outline" size="sm" onClick={() => setFreezeStep("revise")}>
                  <Pencil className="mr-1.5 h-3.5 w-3.5" />
                  Revise copy
                </Button>
              )}
              {offerRequest && (
                <Button variant="outline" size="sm" onClick={() => setFreezeStep("withdraw")}>
                  <Undo2 className="mr-1.5 h-3.5 w-3.5" />
                  Withdraw send
                </Button>
              )}
              {canEdit && (
                <Button variant="outline" size="sm" onClick={() => setDeliveryStep("submit")}>
                  <Send className="mr-1.5 h-3.5 w-3.5" />
                  Submit for review
                </Button>
              )}
              {offerLift && (
                <Button size="sm" onClick={() => setFreezeStep("lift")}>
                  <Play className="mr-1.5 h-3.5 w-3.5" />
                  Lift freeze
                </Button>
              )}
              {canEdit && (
                <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                  <Pencil className="mr-1.5 h-3.5 w-3.5" />
                  Edit draft
                </Button>
              )}
            </>
          ) : undefined
        }
      />

      {/* WF-006: what the send is frozen under, and where it stands with Claims Counsel. */}
      {freezeIncident && (
        <Card className="border-warning/40 bg-warning/5">
          <CardContent className="flex items-start gap-2.5 p-4 text-sm">
            <Pause className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <p data-testid="freeze-line">
              <span className="font-medium">Frozen under {freezeIncident.id}.</span>{" "}
              <span className="text-muted-foreground">
                Legal clearance: {clearanceState(clearance)}
                {clearance ? ` (${clearance.id})` : ""}. It is released only once Claims Counsel clears it and the
                CMO or the Corporate Communications Lead lifts the freeze.
              </span>
            </p>
          </CardContent>
        </Card>
      )}

      {/* Key facts */}
      <Card>
        <CardContent className="grid grid-cols-2 gap-x-6 gap-y-3 p-4 md:grid-cols-3 lg:grid-cols-6">
          {facts.map((f) => (
            <div key={f.label} className="min-w-0">
              <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                {f.label}
              </div>
              <div className="mt-0.5 truncate">{f.node}</div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="delivery">Delivery</TabsTrigger>
        </TabsList>

        {/* ---------------------------------------------------------- */}
        {/* Overview — the message, its lineage and its copy            */}
        {/* ---------------------------------------------------------- */}
        <TabsContent value="overview" className="space-y-4">
          <div className="grid gap-3 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeading
                title="Message body"
                className="pb-2"
              />
              <CardContent className="pb-4">
                {comm.body === undefined ? (
                  <p className="text-sm text-muted-foreground">
                    No copy written on the communication itself. Message bodies are
                    recorded here for high-profile comms; everything else sends the
                    body of the content version each channel execution carries.
                  </p>
                ) : masked ? (
                  <p className="flex items-center gap-1.5 rounded-md border border-dashed p-3 text-xs italic text-muted-foreground">
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                    {MASKED_BODY}
                  </p>
                ) : (
                  <p className="whitespace-pre-wrap rounded-md border bg-muted/30 p-3 text-sm leading-relaxed">
                    {comm.body}
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeading
                title="Preview"
                description={
                  <>
                    {masked
                    ? "The layout of the send, without its subject or copy."
                    : comm.body !== undefined
                    ? "The subject and message body, as the channel would lay them out."
                    : currentVersion
                    ? `The subject over ${currentVersion.versionNumber} of the linked content.`
                    : "The subject only: no copy is written or linked yet."}
                  </>
                }
                right={
                  <>
                    <CountChip>{plural(previewKinds.length, "channel kind")}</CountChip>
                  </>
                }
              />
              <CardContent className="pb-4">
                <CommunicationPreview
                  seed={comm.id}
                  subject={subject}
                  body={previewBody}
                  masked={masked}
                  brand={previewBrand}
                  kinds={previewKinds}
                />
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <Card>
              <CardHeading
                title="Campaign lineage"
                className="pb-2"
              />
              <CardContent className="pb-4">
                {campaign && activity ? (
                  <div className="rounded-md border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link
                        to={`/campaigns/${campaign.id}`}
                        className="min-w-0 truncate text-sm font-medium text-info hover:underline"
                      >
                        {campaign.name}
                      </Link>
                      <StatusBadge status={campaign.status} />
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      via activity “{activity.name}” ({activity.id})
                    </div>
                    <BlockerLine
                      blocker={blockerFor(
                        db,
                        "CampaignActivity",
                        activity.id,
                        activity.status,
                      )}
                      className="mt-1 flex max-w-full"
                    />
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Standalone communication — no campaign activity, so it carries
                    no campaign budget, brand or region and never matches a scope
                    filter on the list.
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeading
                title="Linked content"
                className="pb-2"
              />
              <CardContent className="pb-4">
                {content ? (
                  <div className="rounded-md border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link
                        to={`/content/${content.id}`}
                        className="min-w-0 truncate text-sm font-medium text-info hover:underline"
                      >
                        {content.title}
                      </Link>
                      <StatusBadge status={content.status} />
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      <span className="capitalize">{content.contentType}</span>{" "}
                      <span className="font-mono text-[10px]">{content.id}</span>
                    </div>
                    <BlockerLine
                      blocker={blockerFor(db, "Content", content.id, content.status)}
                      className="mt-1 flex max-w-full"
                    />
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No content linked yet — this communication sends the body
                    written on it. Linking content happens on the content record.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>

          {approvalSteps.length > 0 && (
            <Card>
              <CardHeading
                title="Approval route"
                description={
                  <>
                    {approvalWorkflow ? `${approvalWorkflow.name} v${approvalWorkflow.version}: its` : "The workflow's"} stages
                    in order, with the approvals raised on this communication laid over them.
                  </>
                }
                right={
                  <>
                    <CountChip>{plural(ownApprovals.length, "approval")}</CountChip>
                  </>
                }
              />
              <CardContent className="pb-4">
                <WorkflowPreview label={`Approval route for ${comm.id}`} steps={approvalSteps} />
              </CardContent>
            </Card>
          )}

          {/* Versions of the linked content */}
          <Card>
            <CardHeading
              title={<>Content versions{versions.length > 0 && ` (${versions.length})`}</>}
              className="pb-2"
            />
            <CardContent className="p-0 pt-0">
              {disclosureProblem && (
                <p role="alert" className="mx-4 mb-3 rounded-md border border-destructive/40 bg-destructive/5 p-2 text-sm text-destructive">
                  Brand check failed: {disclosureProblem}.
                </p>
              )}
              {!content ? (
                <div className="p-4 text-sm text-muted-foreground">
                  Versions belong to content, and no content is linked to this
                  communication — so there is no copy to version.
                </div>
              ) : versions.length === 0 ? (
                <div className="p-4 text-sm text-muted-foreground">
                  {masked ? "The linked content" : `“${content.title}”`} has no versions yet. A channel execution
                  carries a version, so nothing can be sent until one is drafted
                  on the content record.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-28">Version</TableHead>
                      <TableHead className="w-24">Locale</TableHead>
                      <TableHead>Copy</TableHead>
                      <TableHead className="w-44">In this send</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {versions.map((v) => (
                      <TableRow key={v.id}>
                        <TableCell className="whitespace-nowrap font-medium">
                          <Link
                            to={`/content/${content.id}`}
                            className="text-info hover:underline"
                          >
                            {v.versionNumber}
                          </Link>
                          {content.currentVersionId === v.id && (
                            <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
                              current
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-sm tabular-nums">{v.locale}</TableCell>
                        <TableCell className="max-w-0">
                          {/* The versions are the message itself. On a masked record
                              the body above is hidden, so the same copy must not be
                              readable one card further down. */}
                          <span className="block truncate text-sm text-muted-foreground">
                            {masked ? MASKED_BODY : v.body}
                          </span>
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {scheduledVersionIds.has(v.id)
                            ? "Carried by a channel execution"
                            : "Not on a channel execution"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---------------------------------------------------------- */}
        {/* Delivery — one row per (communication × channel)            */}
        {/* ---------------------------------------------------------- */}
        <TabsContent value="delivery" className="space-y-4">
          {offerDelivery && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setDeliveryStep("reschedule")}>
                <CalendarClock className="mr-1.5 h-3.5 w-3.5" />
                Reschedule
              </Button>
              {comm.scheduledAt && (
                <Button variant="outline" size="sm" onClick={() => setDeliveryStep("hold")}>
                  <Pause className="mr-1.5 h-3.5 w-3.5" />
                  Hold
                </Button>
              )}
            </div>
          )}
          {sendWindow && (
            <Card>
              <CardHeading
                title="Send timeline"
                description="One row per channel. A diamond marks the scheduled send, coloured by the execution status."
                right={
                  <>
                    <CountChip>
                      {datedExecutions.length} of {executions.length} scheduled
                    </CountChip>
                  </>
                }
              />
              <CardContent className="pb-4">
                <GanttChart
                  label={`Send timeline for ${comm.id}`}
                  rowHeader="Channel"
                  start={sendWindow.start}
                  end={sendWindow.end}
                  rows={datedExecutions.map((x) => ({
                    id: x.id,
                    /* XC-012: the send by name and date; the execution id is secondary text. */
                    label: sendLabel(x),
                    sub: x.id,
                    bars: [],
                    milestones: [
                      /* COMM-009: a frozen send's pending execution is held, with a grey marker. */
                      freezeIncident && (x.status === "queued" || x.status === "draft")
                        ? {
                            id: x.id,
                            date: x.scheduledAt ?? "",
                            label: `${channelName(x.channelId)} · Held (${freezeIncident.id})`,
                            tone: ganttTone("draft"),
                          }
                        : {
                            id: x.id,
                            date: x.scheduledAt ?? "",
                            label: `${channelName(x.channelId)} · ${x.status}`,
                            tone: ganttTone(x.status),
                          },
                    ],
                  }))}
                />
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeading
              title={<>Channel executions ({executions.length})</>}
              className="pb-2"
            />
            <CardContent className="p-0 pt-0">
              {executions.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    icon={Megaphone}
                    title="No channel executions yet"
                    hint={`One execution is created per channel when the communication is scheduled — this one is ${comm.status.toLowerCase()}${
                      comm.scheduledAt ? "" : " and has no send date"
                    }.`}
                  />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Channel</TableHead>
                      <TableHead className="w-28">Kind</TableHead>
                      <TableHead className="w-36">Scheduled</TableHead>
                      <TableHead className="w-44">Version carried</TableHead>
                      <TableHead className="w-32">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {executions.map((x) => (
                      <TableRow key={x.id}>
                        <TableCell className="font-medium">
                          {sendLabel(x)}
                          <div className="mt-0.5 font-mono text-[10px] font-normal text-muted-foreground">
                            {x.id}
                          </div>
                        </TableCell>
                        <TableCell className="text-sm capitalize">
                          {channelKind(x.channelId)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm tabular-nums">
                          {x.scheduledAt ? fmtDate(x.scheduledAt) : "Unscheduled"}
                        </TableCell>
                        <TableCell className="text-sm">
                          {x.contentVersionId ? (
                            content ? (
                              <Link
                                to={`/content/${content.id}`}
                                className="text-info hover:underline"
                              >
                                {versionLabel(x.contentVersionId)}
                              </Link>
                            ) : (
                              versionLabel(x.contentVersionId)
                            )
                          ) : (
                            <span className="text-muted-foreground">
                              Sends the message body
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          {/* COMM-009: a frozen send's pending executions are held, not queued. */}
                          {freezeIncident && (x.status === "queued" || x.status === "draft") ? (
                            <StatusBadge status="paused">Held ({freezeIncident.id})</StatusBadge>
                          ) : (
                            <StatusBadge status={x.status} />
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* The audit trail quotes subjects in its event details, so on a masked
          Restricted record it is suppressed rather than rendered — the same
          rule the sheet applied. */}
      {masked ? (
        <p className="text-xs text-muted-foreground">
          Audit trail hidden — event details quote the subject of a Restricted
          communication.
        </p>
      ) : (
        <RecordAuditTrail entity="Communication" id={comm.id} />
      )}

      {editing && (
        <EditCommunicationDialog
          comm={comm}
          onSave={saveDraft}
          onClose={() => setEditing(false)}
        />
      )}

      {freezeIncident && freezeStep === "request" && (
        <DecisionConfirm
          open
          verb="Request clearance"
          object={comm.id}
          title={`Request legal clearance of ${comm.id}?`}
          consequence={`${counsel?.name ?? "Claims Counsel"} is asked to clear it under ${freezeIncident.id}. It stays paused until it is cleared and the freeze is lifted.`}
          reasonRequired={false}
          blocked={requestBlock}
          onConfirm={requestClearance}
          onCancel={() => setFreezeStep(null)}
        />
      )}
      {freezeIncident && freezeStep === "lift" && (
        <DecisionConfirm
          open
          verb="Lift freeze"
          object={comm.id}
          title={liftQuestion(comm, freezeIncident.id, DEMO_NOW_ISO)}
          consequence={`${owner?.name ?? "The owner"} is told it is released and its pending sends queue again.`}
          reasonRequired={false}
          blocked={liftBlock}
          onConfirm={liftFreeze}
          onCancel={() => setFreezeStep(null)}
        />
      )}
      {freezeIncident && freezeStep === "revise" && (
        <ReviseCopyDialog
          comm={comm}
          versionNumber={revisedNumber}
          initialBody={comm.body ?? currentVersion?.body ?? ""}
          onSave={reviseCopy}
          onClose={() => setFreezeStep(null)}
        />
      )}
      {freezeIncident && freezeStep === "withdraw" && (
        <DecisionConfirm
          open
          verb="Withdraw"
          object={comm.id}
          title={`Withdraw ${comm.id}?`}
          consequence={`Its pending sends are taken off every channel and it reads Withdrawn. ${owner?.name ?? "The owner"} and the Corporate Communications Lead are told why.`}
          destructive
          onConfirm={withdrawSend}
          onCancel={() => setFreezeStep(null)}
        />
      )}
      {deliveryStep === "reschedule" && (
        <DecisionConfirm
          open
          verb="Reschedule"
          object={comm.id}
          title={`Reschedule ${comm.id}?`}
          consequence={`Every pending send moves to the new time and the Corporate Communications Lead is told.`}
          reasonRequired={false}
          blocked={rescheduleAt ? rescheduleBlock : "Choose a date and time."}
          onConfirm={reschedule}
          onCancel={() => setDeliveryStep(null)}
        >
          <div className="space-y-1.5">
            <Label htmlFor="reschedule-at">New send time</Label>
            <Input
              id="reschedule-at"
              type="datetime-local"
              value={rescheduleAt}
              onChange={(e) => setRescheduleAt(e.target.value)}
            />
          </div>
        </DecisionConfirm>
      )}
      {deliveryStep === "hold" && (
        <DecisionConfirm
          open
          verb="Hold"
          object={comm.id}
          title={`Hold ${comm.id}?`}
          consequence="Its pending sends stop and it has no send time until it is rescheduled. The Corporate Communications Lead is told."
          reasonRequired={false}
          onConfirm={hold}
          onCancel={() => setDeliveryStep(null)}
        />
      )}
      {deliveryStep === "submit" && (
        <DecisionConfirm
          open
          verb="Submit for review"
          object={comm.id}
          title={`Submit ${comm.id} for review?`}
          consequence="It goes to the Corporate Communications Lead, who approves it or sends it back with a reason. It cannot be edited until then."
          reasonRequired={false}
          onConfirm={submitForReview}
          onCancel={() => setDeliveryStep(null)}
        />
      )}
    </RecordDetailPage>
  );
}
