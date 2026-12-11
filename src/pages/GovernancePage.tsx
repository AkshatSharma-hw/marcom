/**
 * Governance & crisis center — Blueprint Part 5 modules 14 (Governance) + 21
 * (Crisis command center), plus the Part 9 crisis-accelerated approval rules
 * (parallel, time-boxed, pre-delegated).
 *
 * Four tabs:
 *  - Crisis center: incident cards + detail view (timeline, war room, frozen
 *    sends, crisis workflow variant note) and a role-gated "Declare incident"
 *    dialog. Declaring with the send-freeze option (blueprint §45) pauses the
 *    brand's Scheduled/Live communications and drops their queued channel
 *    executions back to draft, after a confirm that lists them — every mutation
 *    lands in the audit trail. Who may declare, the war room and the freeze are
 *    rules in src/data/enterprise/crisis.ts (GOV-001). A war-room member outside
 *    the governance roles sees only the incidents they sit in.
 *    A consolidated "Brand risk" card (assets expiring ≤30d, contents in
 *    Rework, overdue approvals, active incidents) sits under the incidents.
 *  - Policies: policy cards with enforcement + which workflows carry AI gates.
 *  - Exceptions: WF-004 waiver requests — a role-gated dialog creates an
 *    In Review Approval at WFS-014 routed to the Brand Manager stakeholder,
 *    with the policy + justification carried in a parseable comment.
 *    GR-07 / FR-BG-18: a legal or regulatory policy is never waivable by a
 *    marketing role — the dialog blocks the submit and offers "Request legal
 *    review", which opens a Legal/Compliance approval at WFS-006 instead.
 *  - Audit trail: an Override log (GR-11 — waived policies and AI findings a
 *    an approver went past, derived from approvals + AI review runs), then the
 *    seed AuditRecords merged with the runtime DataStore audit. That runtime
 *    half is append-only and persisted with the record data, so what this page
 *    shows after a mutation is still there after a reload — within this
 *    browser's storage, which is not a server-side tamper-evident store.
 *
 * ABAC (blueprint): incidents classified 'Restricted' stay listed for everyone,
 * but the title masks unless the signed-in role is Corporate Comms Manager,
 * CMO, Executive, Legal/Compliance Reviewer, or Platform Admin.
 */

import { NamedText } from "@/components/platform/NamedText";
import { useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ChevronRight,
  FileSignature,
  FileText,
  Gavel,
  Hourglass,
  Image as ImageIcon,
  Lock,
  Pause,
  Scale,
  ScrollText,
  ShieldAlert,
  Siren,
  Zap,
} from "lucide-react";
import { toast } from "sonner";

import { getSeedDB } from "@/data/seed";
import { TODAY } from "@/data/selectors";
import type { OpenApproval } from "@/data/selectors/approvalCounts";
import { useOpenApprovals } from "@/components/approvals/useOpenApprovals";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import {
  canMoveIncident,
  canOfferDeclare,
  clearanceFor,
  clearanceState,
  declarationNotices,
  declareConfirmTitle,
  declareRefusal,
  incidentStepPatch,
  incidentStepRefusal,
  resolvedNotices,
  type IncidentStep,
  freezePatches,
  freezeSubjectOfCommunication,
  freezeSummary,
  sendsToFreeze,
  warRoomFor,
  warRoomIncidentsOf,
  warRoomNotices,
} from "@/data/enterprise/crisis";
import { BRAND_COLLECTIONS, getBrandMarketSeed } from "@/data/enterprise/brandMarket";
import { claimsForBrand, type ClaimRecord } from "@/data/enterprise/guardrails";
import {
  declaredBy,
  freezeCovers,
  freezeInForce,
  freezeLiftPatch,
  freezesByDefault,
  incidentLiftRefusal,
  FREEZE_LIFT_ROLES,
} from "@/lib/crisisFreeze";
import { useLiveDB, useHeldCollection, useAccessView } from "@/data/useLiveDB";
import type {
  AIReview,
  Notification,
  Approval,
  Asset,
  Campaign,
  ChannelExecution,
  Communication,
  Content,
  CrisisIncident,
  CrisisSeverity,
  Policy,
  SeedDB,
} from "@/data/types";
import { useAuditRecords, useAuditTrail, useCollection, type AuditEntry } from "@/store/DataStore";
import { canReachPath, canSeeNav, useRole, type AppRole } from "@/lib/rbac";
import { incidentMasked, subjectFor } from "@/lib/restricted";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { cn } from "@/lib/utils";

import { PageHeader } from "@/components/marcomm/PageHeader";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { HoldingStatementCard } from "@/components/governance/HoldingStatementCard";
import { IncidentFeed } from "@/components/governance/IncidentFeed";
import { IncidentStages } from "@/components/governance/IncidentStages";
import { CountChip } from "@/components/platform/CountChip";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { useRestrictedRedactor } from "@/lib/useRestrictedRedactor";
import { auditSentence } from "@/lib/labels";
import { brandLabel } from "@/data/enterprise/accessUsers";
import {
  WAIVER_OWNER_LINE,
  nudgeNotice,
  overduePlainLine,
  overdueTargetPath,
  systemActorOf,
  waiverCampaignsFor,
  waiverDueAt,
  waiverNotice,
  waitingOnId,
} from "@/data/enterprise/governanceChase";
import { auditActorName } from "@/lib/auditTrail";
import { everyone, signedInPersonIn } from "@/data/enterprise/accessUsers";

/* ------------------------------------------------------------------ */
/* ABAC — restricted-title masking (blueprint rule)                    */
/* ------------------------------------------------------------------ */

const RESTRICTED_READ_ROLES = [
  "Corporate Comms Manager",
  "CMO",
  "Executive",
  "Legal/Compliance Reviewer",
  "Platform Admin",
] as const;

const MASKED_TITLE = "Restricted incident";

/* ------------------------------------------------------------------ */
/* Exception / waiver flow — WF-004 (WFS-014 → WFS-015)                */
/* ------------------------------------------------------------------ */

/* GOV-004, XC-020: who may raise a waiver is `canRaiseWaiver` in governanceChase.ts:
   the campaign's owner, its brand's Brand Manager, or the CMO. */

/* ------------------------------------------------------------------ */
/* GR-07 / FR-BG-18 — legal failures are never waivable by marketing    */
/* ------------------------------------------------------------------ */

/**
 * Marketing roles: they own the work, so they can never sign off an exception
 * to a legal or regulatory finding on it. The Legal/Compliance Reviewer is the
 * only identity that may waive one; the Platform Admin requests no waiver (XC-020).
 */
const MARKETING_ROLES: readonly AppRole[] = [
  "Campaign Manager",
  "Content Manager",
  "Brand Manager",
  "PR Manager",
  "Internal Comms Manager",
  "CMO",
  "Agency User",
];

/** Policy kinds whose findings marketing may never waive. */
const NON_WAIVABLE_KINDS: ReadonlyArray<Policy["policyKind"]> = ["legal", "regulatory"];

const LEGAL_WAIVER_BLOCK_NOTICE =
  "Legal and regulatory findings cannot be waived by marketing roles. Route this to Legal/Compliance.";

/** GR-07 predicate — true when this role may not waive this policy kind. */
function isWaiverBlocked(role: AppRole, kind: Policy["policyKind"] | undefined): boolean {
  return kind !== undefined && NON_WAIVABLE_KINDS.includes(kind) && MARKETING_ROLES.includes(role);
}

/** WF-002 parallel brand & legal review stage — where blocked waivers land. */
const LEGAL_REVIEW_STAGE_ID = "WFS-006";

/** WF-004 entry stage — waiver justification review by the Brand Manager. */
const WAIVER_STAGE_ID = "WFS-014";
/** WF-004 elevated sign-off stage (waivers escalated to the CMO land here). */
const WAIVER_ELEVATED_STAGE_ID = "WFS-015";

const OPEN_APPROVAL_STATUSES: ReadonlyArray<Approval["status"]> = [
  "Requested",
  "In Review",
  "Escalated",
];

/**
 * The Approval entity has no policy field, so waiver approvals carry the
 * policy + justification in a parseable comment. Keep the format readable —
 * the same comment shows verbatim in the approvals inbox.
 */
const WAIVER_COMMENT_RE = /^Waiver of (\S+) — ([\s\S]*)$/;
/** GR-07 — a waiver marketing was not allowed to make, routed to Legal instead. */
const LEGAL_REVIEW_COMMENT_RE = /^Legal review requested for (\S+) — ([\s\S]*)$/;

function waiverComment(policyId: string, justification: string): string {
  return `Waiver of ${policyId} — ${justification}`;
}

function legalReviewComment(policyId: string, justification: string): string {
  return `Legal review requested for ${policyId} — ${justification}`;
}

function isWaiverApproval(a: Approval): boolean {
  return WAIVER_COMMENT_RE.test(a.comment ?? "");
}

function isLegalReviewApproval(a: Approval): boolean {
  return LEGAL_REVIEW_COMMENT_RE.test(a.comment ?? "");
}

function parseWaiverComment(comment: string | undefined): {
  policyId: string | null;
  justification: string;
} {
  const m =
    comment?.match(WAIVER_COMMENT_RE) ?? comment?.match(LEGAL_REVIEW_COMMENT_RE);
  return m
    ? { policyId: m[1], justification: m[2] }
    : { policyId: null, justification: comment ?? "" };
}

/* ------------------------------------------------------------------ */
/* Brand risk (derived) — same expiry horizon as the Asset Library      */
/* ------------------------------------------------------------------ */

const EXPIRY_WARNING_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from the demo clock (TODAY) until the ISO date; negative = past. */
function daysUntil(isoDate: string): number {
  return Math.round((Date.parse(isoDate) - Date.parse(TODAY)) / DAY_MS);
}

/* ------------------------------------------------------------------ */
/* Chips                                                               */
/* ------------------------------------------------------------------ */

const severityStyles: Record<CrisisSeverity, string> = {
  Critical: "bg-destructive/10 text-destructive border-destructive/20",
  High: "bg-destructive/10 text-destructive border-destructive/20",
  Medium: "bg-warning/10 text-warning border-warning/20",
  Low: "bg-muted text-muted-foreground border-border",
};

function SeverityChip({ severity }: { severity: CrisisSeverity }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
        severityStyles[severity],
      )}
    >
      {(severity === "Critical" || severity === "High") && (
        <AlertTriangle className="h-3 w-3" />
      )}
      {severity}
    </span>
  );
}

function EnforcementChip({ enforcement }: { enforcement: Policy["enforcement"] }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium",
        enforcement === "block"
          ? "bg-destructive/10 text-destructive border-destructive/20"
          : "bg-warning/10 text-warning border-warning/20",
      )}
    >
      {enforcement === "block" ? "Blocks approval" : "Warns"}
    </span>
  );
}

function KindChip({ kind }: { kind: Policy["policyKind"] }) {
  return (
    <span className="inline-flex items-center rounded-full border border-info/20 bg-info/10 px-2 py-0.5 text-xs font-medium capitalize text-info">
      {kind}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

/** The asterisk on a required field. Hidden from assistive tech, which reads `required`. */
function RequiredMark() {
  return (
    <span className="text-destructive" aria-hidden="true">
      {" "}
      *
    </span>
  );
}

function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
}

function WarRoomAvatars({ db, stakeholderIds }: { db: SeedDB; stakeholderIds: string[] }) {
  return (
    <div className="flex -space-x-2">
      {stakeholderIds.map((id) => {
        const s = db.stakeholders.find((st) => st.id === id);
        return (
          <span
            key={id}
            title={s ? `${s.name} — ${s.role}` : id}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-background bg-primary/10 text-[10px] font-semibold text-primary ring-1 ring-border"
          >
            {s?.avatar ?? id.slice(-2)}
          </span>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Crisis center                                                       */
/* ------------------------------------------------------------------ */

function IncidentCard({
  db,
  incident,
  titleFor,
  selected,
  onSelect,
}: {
  db: SeedDB;
  incident: CrisisIncident;
  titleFor: (i: CrisisIncident) => string;
  selected: boolean;
  onSelect: () => void;
}) {
  const masked = titleFor(incident) === MASKED_TITLE;
  const brands = incident.affectedBrandIds
    .map((id) => brandLabel(db.brands, id))
    .join(", ");
  const regions = incident.affectedRegionIds
    .map((id) => db.regions.find((r) => r.id === id)?.code ?? id)
    .join(", ");
  const holdingStatement = incident.holdingStatementContentId
    ? db.contents.find((c) => c.id === incident.holdingStatementContentId)
    : undefined;

  return (
    <Card
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      className={cn(
        "cursor-pointer transition-colors hover:border-primary/40",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        selected && "border-primary/60 ring-1 ring-primary/30",
      )}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
    >
      <CardContent className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div
              className={cn(
                "flex items-center gap-1.5 font-medium",
                masked && "italic text-muted-foreground",
              )}
            >
              {masked && <Lock className="h-3.5 w-3.5 shrink-0" />}
              {/* The card is narrow enough that longer incident names ellipsize;
                  the tooltip carries whatever the viewer is allowed to read. */}
              <span className="truncate" title={titleFor(incident)}>
                {titleFor(incident)}
              </span>
            </div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              <span className="font-mono">{incident.id}</span> · declared {fmtDateTime(incident.declaredAt)}
            </div>
          </div>
          <SeverityChip severity={incident.severity} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={incident.status} />
          <span className="text-xs text-muted-foreground">
            {brands || "No brands"} · {regions || "No regions"}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <WarRoomAvatars db={db} stakeholderIds={incident.warRoomStakeholderIds} />
          {incident.holdingStatementContentId ? (
            <Link
              to={`/content/${incident.holdingStatementContentId}`}
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-1 text-xs font-medium text-info hover:underline"
            >
              <FileText className="h-3.5 w-3.5" />
              {holdingStatement?.title ?? "Holding statement"}
            </Link>
          ) : (
            <span className="text-xs text-muted-foreground">No holding statement</span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function IncidentDetail({
  db,
  incident,
  titleFor,
  frozenSends,
  runtimeAudit,
  currentActorName,
  actorOf,
  canReadRestricted,
  stepActions,
  clearanceStateOf,
}: {
  db: SeedDB;
  incident: CrisisIncident;
  /** GOV-002 (WF-006). "Move to Resolved" and "Start post-mortem", for the lead and the CMO. */
  stepActions?: ReactNode;
  /** WF-006. Where each frozen send stands with Claims Counsel. */
  clearanceStateOf?: (c: Communication) => string;
  titleFor: (i: CrisisIncident) => string;
  /** Whether the viewer may read Restricted records, for the statement preview. */
  canReadRestricted: boolean;
  /** Paused communications for this incident's brands — live from the store. */
  frozenSends: Communication[];
  /** The store's durable trail, so a just-declared incident has a history. */
  runtimeAudit: AuditEntry[];
  /** Signed-in identity — the actor behind every runtime entry. */
  currentActorName: string;
  /** GOV-005. Who a runtime entry is credited to: the person recorded, or the system for a sweep. */
  actorOf?: (e: AuditEntry) => string;
}) {
  const redact = useRestrictedRedactor();
  /* Timeline from the incident's AuditRecords, newest first as the platform's
     activity feeds read, merged with what the app has recorded against the same record. Reading the
     seed alone meant an incident you had just declared reported "no audit
     events recorded yet" while the Audit tab three clicks away listed the
     create. Those runtime entries are persisted with the record data, so the
     timeline reads the same after a reload as it did before one. */
  const timeline = [
    ...db.auditRecords
      .filter((r) => r.entityId === incident.id)
      .map((r) => ({
        id: r.id,
        at: r.at,
        detail: r.detail,
        action: r.action,
        actorName:
          db.stakeholders.find((s) => s.id === r.actorStakeholderId)?.name ??
          r.actorStakeholderId,
      })),
    ...runtimeAudit
      .filter((e) => e.recordId === incident.id)
      .map((e) => ({
        id: e.id,
        at: new Date(e.ts).toISOString(),
        detail: e.label,
        action: e.action,
        actorName: actorOf?.(e) ?? currentActorName,
      })),
  ].sort((a, b) => b.at.localeCompare(a.at, DEFAULT_LOCALE));

  // ABAC: a masked title means the viewer has no read access to the record —
  // the summary, timeline, and roster must not leak either.
  if (titleFor(incident) === MASKED_TITLE) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
          <Siren className="h-6 w-6 text-muted-foreground" />
          <p className="text-sm font-medium">Restricted incident</p>
          <p className="max-w-md text-xs text-muted-foreground">
            Details are visible only to the crisis war room and governance roles.
          </p>
        </CardContent>
      </Card>
    );
  }

  /* Past this point the viewer may read the incident. The statement is its own
     record with its own classification, so it is checked again before its copy
     is drawn. */
  const statement = incident.holdingStatementContentId
    ? db.contents.find((c) => c.id === incident.holdingStatementContentId)
    : undefined;
  const statementReadable =
    statement !== undefined && (statement.classification !== "Restricted" || canReadRestricted);

  return (
    <div className="grid gap-3 lg:grid-cols-3">
      {/* Summary + timeline */}
      <Card className="lg:col-span-2">
        <CardHeading
          title={
            /* GOV-006: a long title clamps to two lines; the whole of it is on hover. */
            <span className="line-clamp-2 break-words" title={titleFor(incident)} data-testid="incident-detail-title">
              {titleFor(incident)}
            </span>
          }
          icon={<Siren />}
          tone="destructive"
          description={
            <>
              <span className="font-mono">{incident.id}</span> · {incident.classification} · declared{" "}
              {fmtDateTime(incident.declaredAt)}
            </>
          }
          className="pb-2"
        />
        <CardContent className="space-y-5">
          <p className="text-sm text-muted-foreground"><NamedText text={incident.summary} /></p>

          <div>
            <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Response stage
            </h3>
            <IncidentStages incident={incident} formatAt={fmtDateTime} className="mt-3" />
            {incident.resolutionNote && (
              <p className="mt-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">Resolution:</span> {incident.resolutionNote}
              </p>
            )}
            {stepActions && <div className="mt-3 flex flex-wrap gap-2">{stepActions}</div>}
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Incident timeline
              </h3>
              {timeline.length > 0 && (
                <CountChip>
                  {timeline.length} {timeline.length === 1 ? "event" : "events"}, newest first
                </CountChip>
              )}
            </div>
            {timeline.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">
                No audit events recorded for this incident yet.
              </p>
            ) : (
              <IncidentFeed
                label="Incident timeline, newest first"
                entries={timeline.map((r) => {
                  /* XC-012: "Incident declared by …", not the stored diff. */
                  const line = auditSentence({ ...r, entityType: "CrisisIncident", entityId: incident.id }, db);
                  return {
                    id: r.id,
                    time: fmtDateTime(r.at),
                    action: r.action,
                    title: line.what,
                    actor: r.actorName,
                    detail: line.sentence,
                  };
                })}
              />
            )}
          </div>
        </CardContent>
      </Card>

      {/* War room, and the note on how approvals run during an incident */}
      <div className="space-y-4">
        <Card>
          <CardHeading
            title="War room roster"
            right={
              <>
                <CountChip className="shrink-0">
                  {incident.warRoomStakeholderIds.length}{" "}
                  {incident.warRoomStakeholderIds.length === 1 ? "member" : "members"}
                </CountChip>
              </>
            }
            className="pb-2"
          />
          <CardContent className="space-y-2">
            {incident.warRoomStakeholderIds.map((id) => {
              const s = db.stakeholders.find((st) => st.id === id);
              return (
                <div key={id} className="flex items-center gap-2.5 rounded-md border p-2">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                    {s?.avatar ?? id.slice(-2)}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium" title={s?.name ?? id}>
                      {s?.name ?? id}
                    </div>
                    <div
                      className="truncate text-xs text-muted-foreground"
                      title={s?.role ?? "Stakeholder"}
                    >
                      {s?.role ?? "Stakeholder"}
                      {id === incident.leadStakeholderId ? " · Lead" : ""}
                    </div>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        {statement && statementReadable && (
          <HoldingStatementCard
            content={statement}
            version={db.contentVersions.find((v) => v.id === statement.currentVersionId)}
            brandName={brandLabel(db.brands, statement.brandId)}
          />
        )}

        <Card>
          <CardHeading
            title="Frozen sends"
            icon={<Pause />}
            tone="warning"
            right={<CountChip className="shrink-0">{frozenSends.length} paused</CountChip>}
            className="pb-2"
          />
          <CardContent className="space-y-2">
            {frozenSends.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No in-flight sends are paused for this incident&apos;s brands.
              </p>
            ) : (
              frozenSends.map((c) => (
                <Link
                  key={c.id}
                  to={`/communications/${c.id}`}
                  className="block rounded-md border p-2 transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium" title={redact(c.subject)}>
                      {redact(c.subject)}
                    </span>
                    <StatusBadge status={c.status} />
                  </div>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    <span className="font-mono">{c.id}</span>
                    {c.scheduledAt ? ` · was scheduled ${fmtDateTime(c.scheduledAt)}` : ""}
                    {clearanceStateOf ? ` · ${clearanceStateOf(c)}` : ""}
                  </div>
                </Link>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="border-warning/40 bg-warning/5">
          <CardContent className="flex gap-2.5 p-4">
            <Zap className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <p className="text-sm text-muted-foreground">
              <span className="font-medium text-foreground">Approvals:</span>{" "}
              they keep their usual reviewers and deadlines during an incident.
              Declaring an incident opens the war room and can freeze sends.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Declare incident dialog                                             */
/* ------------------------------------------------------------------ */

const SEVERITIES: CrisisSeverity[] = ["Critical", "High", "Medium", "Low"];

interface DeclareDraft {
  title: string;
  severity: CrisisSeverity;
  brandId: string;
  regionId: string;
  /** Report R43. The claim under complaint; empty freezes the brand's sends in the market. */
  claimId: string;
  summary: string;
  freezeSends: boolean;
}

/** The value the claim picker uses for "no claim named". */
const WHOLE_BRAND = "__whole-brand__";

/** GOV-006. Incident titles are reused in alerts and notices, so they stay short. */
const INCIDENT_TITLE_MAX = 120;

function DeclareIncidentDialog({
  db,
  open,
  onOpenChange,
  declarerName,
  refusalFor,
  freezeFor,
  claimsFor,
  onDeclare,
}: {
  db: SeedDB;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  declarerName: string;
  /** GOV-001. Why the signed-in person may not declare this incident, or null. */
  refusalFor: (draft: Pick<DeclareDraft, "brandId" | "regionId" | "title" | "claimId">) => string | null;
  /** GOV-001, R43. The sends a freeze would pause for the brand, market and claim, as the confirm lists them. */
  freezeFor: (brandId: string, regionId: string, claimId: string) => { count: number; summary: string; title: (incident: string) => string };
  /** R43. The claims of a brand the incident can name. */
  claimsFor: (brandId: string) => readonly Pick<ClaimRecord, "id" | "wording">[];
  onDeclare: (draft: DeclareDraft, note: string) => void;
}) {
  const [title, setTitle] = useState("");
  /* GOV-006: set when a keystroke would run past the limit; the extra characters are refused. */
  const [titleTooLong, setTitleTooLong] = useState(false);
  const [severity, setSeverity] = useState<CrisisSeverity>("High");
  // GOV-001: no default brand or region. Both are chosen, never assumed.
  const [brandId, setBrandId] = useState<string>("");
  const [regionId, setRegionId] = useState<string>("");
  const [claimId, setClaimId] = useState<string>("");
  const [summary, setSummary] = useState("");
  /* V-G01: a Low or Medium incident does not freeze sends unless the declarer ticks it. */
  const [freezeSends, setFreezeSends] = useState(freezesByDefault("High"));
  const [freezeTouched, setFreezeTouched] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const filled =
    title.trim().length > 0 && summary.trim().length > 0 && brandId !== "" && regionId !== "";
  const refusal = brandId && regionId ? refusalFor({ brandId, regionId, title, claimId }) : null;
  const canSubmit = filled && refusal === null;
  const freeze = freezeFor(brandId, regionId, claimId);
  const claims = brandId ? claimsFor(brandId) : [];
  const changeSeverity = (next: CrisisSeverity): void => {
    setSeverity(next);
    if (!freezeTouched) setFreezeSends(freezesByDefault(next));
  };

  /**
   * The dialog stays mounted between opens, so closing it must clear the draft —
   * otherwise a cancelled declaration is still sitting in the fields the next
   * time someone opens it.
   */
  const reset = (): void => {
    setTitle("");
    setTitleTooLong(false);
    setSummary("");
    setSeverity("High");
    setBrandId("");
    setRegionId("");
    setClaimId("");
    setFreezeSends(freezesByDefault("High"));
    setFreezeTouched(false);
    setConfirming(false);
  };

  const changeOpen = (next: boolean): void => {
    if (!next) reset();
    onOpenChange(next);
  };

  const declare = (note: string): void => {
    onDeclare(
      { title: title.trim(), severity, brandId, regionId, claimId, summary: summary.trim(), freezeSends },
      note,
    );
    changeOpen(false);
  };

  /* R43: every declaration is confirmed first; one that pauses sends names them. */
  const submit = (): void => {
    if (!canSubmit) return;
    setConfirming(true);
  };

  const brandName = db.brands.find((b) => b.id === brandId)?.name ?? "";

  return (
    <>
      <Dialog open={open && !confirming} onOpenChange={changeOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Declare incident</DialogTitle>
            <DialogDescription>
              Opens an Active crisis with {declarerName} in the war room, led by the
              Corporate Communications Lead. The incident is classified Restricted, and
              approvals keep their usual reviewers and deadlines.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="cri-title">
                Title<RequiredMark />
              </Label>
              <Input
                id="cri-title"
                autoFocus
                required
                value={title}
                maxLength={INCIDENT_TITLE_MAX}
                aria-describedby="cri-title-count"
                placeholder="e.g. Product recall press leak"
                onChange={(e) => {
                  const next = e.target.value;
                  setTitleTooLong(next.length > INCIDENT_TITLE_MAX);
                  setTitle(next.slice(0, INCIDENT_TITLE_MAX));
                }}
              />
              <div className="flex justify-between gap-2 text-xs">
                <span className="text-destructive" role={titleTooLong ? "alert" : undefined}>
                  {titleTooLong ? `Keep the title under ${INCIDENT_TITLE_MAX} characters` : ""}
                </span>
                <span id="cri-title-count" className="tabular-nums text-muted-foreground">
                  {title.length} / {INCIDENT_TITLE_MAX}
                </span>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="cri-severity">Severity</Label>
                <Select value={severity} onValueChange={(v) => changeSeverity(v as CrisisSeverity)}>
                  <SelectTrigger id="cri-severity">
                    <SelectValue placeholder="Severity" />
                  </SelectTrigger>
                  <SelectContent>
                    {SEVERITIES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cri-brand">
                  Brand<RequiredMark />
                </Label>
                <Select
                  value={brandId}
                  onValueChange={(v) => {
                    setBrandId(v);
                    setClaimId("");
                  }}
                >
                  <SelectTrigger id="cri-brand" aria-required="true">
                    <SelectValue placeholder="Choose" />
                  </SelectTrigger>
                  <SelectContent>
                    {db.brands.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cri-region">
                  Region<RequiredMark />
                </Label>
                <Select value={regionId} onValueChange={setRegionId}>
                  <SelectTrigger id="cri-region" aria-required="true">
                    <SelectValue placeholder="Choose" />
                  </SelectTrigger>
                  <SelectContent>
                    {db.regions.map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.code}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cri-claim">Claim under complaint</Label>
              <Select
                value={claimId === "" ? WHOLE_BRAND : claimId}
                onValueChange={(v) => setClaimId(v === WHOLE_BRAND ? "" : v)}
                disabled={brandId === ""}
              >
                <SelectTrigger id="cri-claim">
                  <SelectValue placeholder="Choose a brand first" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={WHOLE_BRAND}>None: every send of the brand in the region</SelectItem>
                  {claims.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.wording}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cri-summary">
                Summary<RequiredMark />
              </Label>
              <Textarea
                id="cri-summary"
                required
                value={summary}
                rows={3}
                placeholder="What happened, where, and what is exposed?"
                onChange={(e) => setSummary(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="cri-freeze"
                  checked={freezeSends}
                  onCheckedChange={(v) => {
                    setFreezeTouched(true);
                    setFreezeSends(v === true);
                  }}
                />
                <Label htmlFor="cri-freeze" className="text-sm font-normal">
                  Freeze sends in this brand, region and claim{freezesByDefault(severity) ? " (recommended)" : ""}
                </Label>
              </div>
              {freezeSends && brandId !== "" && regionId !== "" && (
                <p className="pl-6 text-xs text-muted-foreground">
                  {freeze.count === 0
                    ? `${brandName} has no in-flight sends to pause here.`
                    : `${freeze.count} in-flight ${freeze.count === 1 ? "send" : "sends"} for ${brandName} will be paused. You confirm the list next.`}
                  {" "}Campaigns, media lines, social posts and journeys in scope cannot resume until the freeze is lifted.
                </p>
              )}
            </div>

            {refusal ? (
              <p className="text-xs text-destructive" role="alert">
                {refusal}
              </p>
            ) : (
              !filled && (
                <p className="text-xs text-muted-foreground">
                  A title, a brand, a region and a summary are needed before the incident can be declared.
                </p>
              )
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => changeOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={submit} disabled={!canSubmit}>
              <Siren className="mr-1.5 h-4 w-4" />
              Declare incident
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <DecisionConfirm
        open={open && confirming}
        verb="Declare"
        object={title.trim() || "incident"}
        title={freezeSends ? freeze.title(title.trim() || "incident") : `Declare ${title.trim() || "incident"}?`}
        consequence={
          freezeSends
            ? `${freeze.summary}. The war room is notified.`
            : "No send is frozen. The war room is notified."
        }
        reasonRequired={false}
        destructive
        onConfirm={declare}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Policies tab                                                        */
/* ------------------------------------------------------------------ */

/**
 * Workflows whose stages carry the AI gate that checks a given policy kind.
 *
 * Read off the live collections: a version published in the workflow designer
 * writes `workflowStages`, and reading the frozen seed here meant "Enforced by
 * AI gates in …" never reflected a gate that had just been added or removed.
 */
function aiGateWorkflowsFor(
  db: SeedDB,
  kind: Policy["policyKind"],
): { name: string; stage: string }[] {
  const automation = kind === "legal" || kind === "regulatory" ? "compliance-ai" : "brand-ai";
  return db.workflowStages
    .filter((s) => s.automation === automation)
    .map((s) => ({
      name: db.workflows.find((w) => w.id === s.workflowId)?.name ?? s.workflowId,
      stage: s.name,
    }));
}

function PoliciesTab({ db, policies }: { db: SeedDB; policies: Policy[] }) {
  const blocking = policies.filter((p) => p.enforcement === "block").length;
  if (policies.length === 0) {
    return (
      <EmptyState
        icon={Scale}
        title="No policies"
        hint="Policies are the guard-rails approvals are checked against."
      />
    );
  }
  return (
    <div className="space-y-4">
      <SectionHeading
        icon={<Scale />}
        title="Policy guard-rails"
        summary={`${policies.length} ${policies.length === 1 ? "policy" : "policies"} · ${blocking} block approval · ${policies.length - blocking} warn`}
      />
      <div className="grid gap-4 md:grid-cols-2">
        {policies.map((p) => {
          const gates = aiGateWorkflowsFor(db, p.policyKind);
          return (
            <Card key={p.id}>
              <CardContent className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium">{p.name}</div>
                    <div className="mt-0.5 font-mono text-xs text-muted-foreground">{p.id}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <KindChip kind={p.policyKind} />
                    <EnforcementChip enforcement={p.enforcement} />
                  </div>
                </div>

                <p className="rounded-md border bg-muted/40 p-2.5 text-sm text-muted-foreground">
                  {p.ruleText}
                </p>

                <div>
                  <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    AI gates referencing this policy
                  </h3>
                  {gates.length === 0 ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      No workflow AI gate references this policy kind.
                    </p>
                  ) : (
                    <ul className="mt-1.5 space-y-1">
                      {gates.map((g) => (
                        <li
                          key={`${g.name}-${g.stage}`}
                          className="flex items-center gap-1.5 text-sm"
                        >
                          <Zap className="h-3.5 w-3.5 shrink-0 text-primary" />
                          <span className="font-medium">{g.name}</span>
                          <span className="text-xs text-muted-foreground">· {g.stage}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {/* The mapping is real — these workflows do carry a gate for this
                      policy kind. What does not exist is any path from a stage
                      transition to the review: it runs only when a person presses
                      the button on a record. Reading "enforced" beside a workflow
                      name told a compliance officer the opposite. */}
                  {gates.length > 0 && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Gates are run from the record by a reviewer. Reaching the stage
                      does not trigger the check on its own.
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Audit trail tab                                                     */
/* ------------------------------------------------------------------ */

interface AuditRow {
  id: string;
  at: string; // ISO
  actorName: string;
  action: string;
  entityType: string;
  entityId: string;
  detail: string;
  source: "seed" | "runtime";
}

/** DataStore collection key → entity label for runtime audit entries. */
const COLLECTION_ENTITY: Record<string, string> = {
  campaigns: "Campaign",
  communications: "Communication",
  contents: "Content",
  assets: "Asset",
  ideas: "Idea",
  approvals: "Approval",
  crisisIncidents: "CrisisIncident",
  journeys: "Journey",
  audiences: "Audience",
  briefs: "Brief",
  budgets: "Budget",
  workflows: "Workflow",
  policies: "Policy",
  events: "Event",
};

function entityForCollection(collection: string): string {
  return (
    COLLECTION_ENTITY[collection] ??
    collection.charAt(0).toUpperCase() + collection.slice(1).replace(/s$/, "")
  );
}

/* ------------------------------------------------------------------ */
/* Override log (GR-11) — approver decisions taken against the guard-rails */
/* ------------------------------------------------------------------ */

interface OverrideRow {
  id: string;
  /** ISO timestamp of the overriding decision. */
  at: string;
  kind: "Policy waived" | "AI finding overridden";
  actorName: string;
  subject: string;
  detail: string;
  /** True when the decision was made in the app, not shipped with the seed. */
  recordedHere: boolean;
}

/** Readable label for an approval/review subject, live records first. */
function subjectLabel(
  db: SeedDB,
  entity: string,
  id: string,
  live: { contents: Content[]; campaigns: Campaign[]; communications: Communication[] },
): string {
  switch (entity) {
    case "Content":
      return live.contents.find((c) => c.id === id)?.title ?? `${entity} ${id}`;
    case "Campaign":
      return live.campaigns.find((c) => c.id === id)?.name ?? `${entity} ${id}`;
    case "Communication":
      return live.communications.find((c) => c.id === id)?.subject ?? `${entity} ${id}`;
    case "Brief":
      return db.briefs.find((b) => b.id === id)?.title ?? `${entity} ${id}`;
    case "Asset":
      return db.assets.find((a) => a.id === id)?.filename ?? `${entity} ${id}`;
    case "Budget":
      return db.budgets.find((b) => b.id === id)?.name ?? `${entity} ${id}`;
    default:
      return `${entity} ${id}`;
  }
}

/**
 * GR-11 — every override is captured and reportable. Two things count as an
 * override, and both are derived (never authored) so the log cannot drift:
 *
 *  1. Policy waived — a WF-004 waiver approval that an approver granted; the
 *     policy and justification come from the approval's parseable comment.
 *  2. AI finding overridden — an AIReview that came back 'warn' or 'block' and
 *     whose subject was approved anyway afterwards (by an approval decision, or
 *     by the record itself reaching Approved after the run).
 *
 * Rows the DataStore audit has an entry for are flagged so a demo can tell its
 * own overrides apart from the ones that shipped with the seed.
 */
function buildOverrideRows({
  db,
  approvals,
  aiReviews,
  contents,
  campaigns,
  communications,
  runtimeAudit,
}: {
  db: SeedDB;
  approvals: Approval[];
  aiReviews: AIReview[];
  contents: Content[];
  campaigns: Campaign[];
  communications: Communication[];
  runtimeAudit: AuditEntry[];
}): OverrideRow[] {
  const live = { contents, campaigns, communications };
  const touched = new Set(runtimeAudit.map((e) => e.recordId));
  const actorName = (stakeholderId: string | undefined): string =>
    db.stakeholders.find((s) => s.id === stakeholderId)?.name ??
    stakeholderId ??
    "Unknown actor";

  const rows: OverrideRow[] = [];

  // 1 — granted policy waivers.
  for (const a of approvals) {
    if (a.status !== "Approved" || !isWaiverApproval(a)) continue;
    const { policyId, justification } = parseWaiverComment(a.comment);
    const policy = policyId ? db.policies.find((p) => p.id === policyId) : undefined;
    rows.push({
      id: `waiver-${a.id}`,
      at: a.decidedAt ?? a.updatedAt,
      kind: "Policy waived",
      actorName: actorName(a.approverStakeholderId),
      subject: subjectLabel(db, a.subjectEntity, a.subjectId, live),
      detail: `${policy?.name ?? policyId ?? "Policy"}${
        policy ? ` (${policy.policyKind}, ${policy.enforcement})` : ""
      } waived — ${justification || "no justification recorded"} · ${a.id}`,
      recordedHere: touched.has(a.id),
    });
  }

  // 2 — AI findings an approver went past.
  for (const review of aiReviews) {
    if (review.overallSeverity === "pass") continue;
    const blocks = review.findings.filter((f) => f.severity === "block").length;
    const warns = review.findings.filter((f) => f.severity === "warn").length;
    const findingSummary = `${blocks} block / ${warns} warn finding${
      blocks + warns === 1 ? "" : "s"
    }`;

    const decision = approvals
      .filter(
        (a) =>
          a.subjectEntity === review.subjectEntity &&
          a.subjectId === review.subjectId &&
          a.status === "Approved" &&
          (a.decidedAt ?? a.updatedAt) >= review.ranAt,
      )
      .sort((a, b) => (a.decidedAt ?? a.updatedAt).localeCompare(b.decidedAt ?? b.updatedAt, DEFAULT_LOCALE))[0];

    if (decision) {
      rows.push({
        id: `ai-${review.id}-${decision.id}`,
        at: decision.decidedAt ?? decision.updatedAt,
        kind: "AI finding overridden",
        actorName: actorName(decision.approverStakeholderId),
        subject: subjectLabel(db, review.subjectEntity, review.subjectId, live),
        detail: `Approved after ${review.id} returned '${review.overallSeverity}' (${findingSummary}) · ${decision.id}`,
        recordedHere: touched.has(decision.id) || touched.has(review.id),
      });
      continue;
    }

    // No approval row, but the record itself moved to Approved after the run.
    const record =
      review.subjectEntity === "Content"
        ? contents.find((c) => c.id === review.subjectId)
        : review.subjectEntity === "Communication"
          ? communications.find((c) => c.id === review.subjectId)
          : undefined;
    if (record && record.status === "Approved" && record.updatedAt >= review.ranAt) {
      rows.push({
        id: `ai-${review.id}-${record.id}`,
        at: record.updatedAt,
        kind: "AI finding overridden",
        actorName: actorName(record.ownerStakeholderId),
        subject: subjectLabel(db, review.subjectEntity, review.subjectId, live),
        detail: `Moved to Approved after ${review.id} returned '${review.overallSeverity}' (${findingSummary})`,
        recordedHere: touched.has(record.id) || touched.has(review.id),
      });
    }
  }

  return rows.sort((a, b) => b.at.localeCompare(a.at, DEFAULT_LOCALE));
}

function OverrideLog({ rows }: { rows: OverrideRow[] }) {
  const redact = useRestrictedRedactor();
  return (
    <Card>
      <CardHeading
        title="Override log"
        icon={<Gavel />}
        tone="warning"
        description={
          <>
            Every decision where an approver went against an AI finding or waived a
            policy — captured and reportable, derived from approvals and the AI
            review runs rather than authored by hand.
          </>
        }
        right={
          <CountChip className="shrink-0">
            {rows.length} {rows.length === 1 ? "override" : "overrides"}
          </CountChip>
        }
        className="pb-2"
      />
      <CardContent className={rows.length === 0 ? undefined : "p-0"}>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No overrides recorded. Nobody has granted a policy waiver, and no
            warn/block AI review has been approved past — the log stays empty
            until one happens.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-44">Timestamp</TableHead>
                <TableHead className="w-44">Actor</TableHead>
                <TableHead className="w-48">Override</TableHead>
                <TableHead className="w-52">Subject</TableHead>
                <TableHead>Detail</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-nowrap text-sm tabular-nums">
                    {fmtDateTime(r.at)}
                  </TableCell>
                  <TableCell className="text-sm">{r.actorName}</TableCell>
                  <TableCell className="text-sm">
                    <span className="inline-flex items-center rounded-full border border-warning/20 bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning">
                      {r.kind}
                    </span>
                    {r.recordedHere && (
                      <span className="ml-1.5 text-xs text-muted-foreground">
                        recorded in this app
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm font-medium">{redact(r.subject)}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {redact(r.detail)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

function AuditTrailTab({
  db,
  runtimeAudit,
  currentActorName,
  actorOf,
  overrides,
}: {
  db: SeedDB;
  runtimeAudit: AuditEntry[];
  currentActorName: string;
  /** GOV-005. Who a runtime entry is credited to: the person recorded, or the system for a sweep. */
  actorOf?: (e: AuditEntry) => string;
  overrides: OverrideRow[];
}) {
  const redact = useRestrictedRedactor();
  const [entityFilter, setEntityFilter] = useState<string>("all");

  const rows = useMemo<AuditRow[]>(() => {
    const seedRows: AuditRow[] = db.auditRecords.map((r) => ({
      id: r.id,
      at: r.at,
      actorName:
        db.stakeholders.find((s) => s.id === r.actorStakeholderId)?.name ??
        r.actorStakeholderId,
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      detail: r.detail,
      source: "seed",
    }));
    // GOV-005: runtime entries name the person the trail recorded; a sweep's entries read "System".
    const runtimeRows: AuditRow[] = runtimeAudit.map((e) => ({
      id: e.id,
      at: new Date(e.ts).toISOString(),
      actorName: actorOf?.(e) ?? currentActorName,
      action: `${e.collection}.${e.action}`,
      entityType: entityForCollection(e.collection),
      entityId: e.recordId,
      detail: e.label,
      source: "runtime",
    }));
    return [...seedRows, ...runtimeRows].sort((a, b) => b.at.localeCompare(a.at, DEFAULT_LOCALE));
  }, [db, runtimeAudit, currentActorName, actorOf]);

  const entityTypes = useMemo(
    () => Array.from(new Set(rows.map((r) => r.entityType))).sort(),
    [rows],
  );

  /* GOV-004 gives one-brand readers governance view: an event about another brand's record
     (its id names the brand or a campaign of it) is left out for them, as the record is. */
  const view = useAccessView();
  const inScope = useMemo(() => {
    if (view.brandIds === null) return () => true;
    /* The db here is already the reader's view, so a brand or campaign id it does not hold is another brand's. */
    const heldBrands = new Set(view.brandIds);
    const shownCampaigns = new Set(db.campaigns.filter((c) => heldBrands.has(c.brandId)).map((c) => c.id));
    const known = (id: string) => (id.startsWith("BRD-") ? heldBrands.has(id) : shownCampaigns.has(id));
    const idPattern = /(?:BRD|CMP)-[A-Z0-9]+/g;
    return (r: AuditRow) => [r.entityId, r.detail].every((text) => (text ?? "").match(idPattern)?.every(known) ?? true);
  }, [view, db.campaigns]);
  const visible = rows.filter(inScope);
  const filtered =
    entityFilter === "all" ? visible : visible.filter((r) => r.entityType === entityFilter);

  return (
    <div className="space-y-4">
      <OverrideLog rows={overrides} />

      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {filtered.length} of {visible.length} events · seed history merged with
          the durable runtime trail
        </p>
        <Select value={entityFilter} onValueChange={setEntityFilter}>
          <SelectTrigger className="w-48">
            <SelectValue placeholder="Entity type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All entity types</SelectItem>
            {entityTypes.map((t) => (
              <SelectItem key={t} value={t}>
                {t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={ScrollText}
          title="No audit events for this entity type"
          hint="Switch the entity filter, or make a change anywhere in the app to log a runtime event."
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-44">Timestamp</TableHead>
                  <TableHead className="w-44">Actor</TableHead>
                  <TableHead className="w-56">Action</TableHead>
                  <TableHead className="w-44">Entity</TableHead>
                  <TableHead>Detail</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((r) => {
                  /* XC-012: what happened, to which record by name, as one sentence. */
                  const line = auditSentence(r, db);
                  return (
                  <TableRow key={`${r.source}-${r.id}`}>
                    <TableCell className="whitespace-nowrap text-sm tabular-nums">
                      {fmtDateTime(r.at)}
                    </TableCell>
                    <TableCell className="text-sm">{r.actorName}</TableCell>
                    <TableCell className="text-sm">{line.what}</TableCell>
                    <TableCell className="text-sm">
                      <span className="font-medium">{redact(line.record && line.record !== r.entityId ? line.record : r.entityType)}</span>
                      <span className="font-mono text-xs text-muted-foreground"> · {redact(r.entityId)}</span>
                    </TableCell>
                    {/* Audit detail is free text written when the event happened,
                        and it names the record: "Crisis CRI-001 (<title>) declared". */}
                    <TableCell className="text-sm text-muted-foreground">{redact(line.sentence)}</TableCell>
                  </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Exceptions tab — WF-004 waiver requests                             */
/* ------------------------------------------------------------------ */

function RequestWaiverDialog({
  campaigns,
  policies,
  open,
  onOpenChange,
  approverName,
  role,
  legalReviewerName,
  onSubmit,
  onRequestLegalReview,
}: {
  campaigns: Campaign[];
  policies: Policy[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Brand Manager stakeholder who reviews WFS-014 waivers. */
  approverName: string;
  /** Signed-in role — drives the GR-07 / FR-BG-18 block. */
  role: AppRole;
  /** Legal/Compliance Reviewer stakeholder a blocked waiver is routed to. */
  legalReviewerName: string;
  onSubmit: (draft: { campaignId: string; policyId: string; justification: string }) => void;
  onRequestLegalReview: (draft: {
    campaignId: string;
    policyId: string;
    justification: string;
  }) => void;
}) {
  const [campaignId, setCampaignId] = useState<string>(campaigns[0]?.id ?? "");
  const [policyId, setPolicyId] = useState<string>(policies[0]?.id ?? "");
  const [justification, setJustification] = useState("");

  const policy = policies.find((p) => p.id === policyId);
  // GR-07 / FR-BG-18 — a legal or regulatory finding is never waivable by a
  // marketing role, whatever the justification says.
  const blocked = isWaiverBlocked(role, policy?.policyKind);

  const complete =
    campaignId.length > 0 && policyId.length > 0 && justification.trim().length > 0;
  const canSubmit = complete && !blocked;

  /**
   * The dialog stays mounted between opens, so closing it must clear the
   * justification — a cancelled request must not be waiting in the box the next
   * time someone opens it against a different campaign or policy.
   */
  const changeOpen = (next: boolean): void => {
    if (!next) setJustification("");
    onOpenChange(next);
  };

  const submit = (): void => {
    if (!canSubmit) return;
    onSubmit({ campaignId, policyId, justification: justification.trim() });
    changeOpen(false);
  };

  const requestLegalReview = (): void => {
    if (!complete) return;
    onRequestLegalReview({ campaignId, policyId, justification: justification.trim() });
    changeOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Request policy waiver</DialogTitle>
          <DialogDescription>
            Starts the WF-004 exception approval workflow: justification review by{" "}
            {approverName} (24h SLA), with elevated CMO sign-off on escalation.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="waiver-campaign">Campaign</Label>
              <Select value={campaignId} onValueChange={setCampaignId}>
                <SelectTrigger id="waiver-campaign">
                  <SelectValue placeholder="Campaign" />
                </SelectTrigger>
                <SelectContent>
                  {campaigns.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="waiver-policy">Policy to waive</Label>
              <Select value={policyId} onValueChange={setPolicyId}>
                <SelectTrigger id="waiver-policy">
                  <SelectValue placeholder="Policy" />
                </SelectTrigger>
                <SelectContent>
                  {policies.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      <span className="capitalize text-muted-foreground">
                        {p.policyKind}
                      </span>{" "}
                      · {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="waiver-justification">
              Justification<RequiredMark />
            </Label>
            <Textarea
              id="waiver-justification"
              autoFocus
              required
              value={justification}
              rows={4}
              placeholder="Why this campaign needs an exception, the scope, and the mitigation in place"
              onChange={(e) => setJustification(e.target.value)}
            />
            {!complete && (
              <p className="text-xs text-muted-foreground">
                A justification is needed before the request can be sent.
              </p>
            )}
          </div>

          {blocked && (
            <div
              role="alert"
              className="flex gap-2.5 rounded-md border border-destructive/40 bg-destructive/10 p-3"
            >
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-destructive">
                  {LEGAL_WAIVER_BLOCK_NOTICE}
                </p>
                <p className="text-xs text-muted-foreground">
                  {policy?.name} is a {policy?.policyKind} policy and you are signed
                  in as {role}. Requesting legal review opens an approval for{" "}
                  {legalReviewerName} instead of a waiver.
                </p>
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => changeOpen(false)}>
            Cancel
          </Button>
          {blocked && (
            <Button variant="secondary" onClick={requestLegalReview} disabled={!complete}>
              <Scale className="mr-1.5 h-4 w-4" />
              Request legal review
            </Button>
          )}
          <Button onClick={submit} disabled={!canSubmit}>
            <FileSignature className="mr-1.5 h-4 w-4" />
            Submit waiver request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function WaiverTable({
  db,
  campaigns,
  waivers,
  title,
}: {
  db: SeedDB;
  campaigns: Campaign[];
  waivers: Approval[];
  title: string;
}) {
  return (
    <Card>
      <CardHeading
        title={<>{title}</>}
        description="Newest first. A campaign name opens the campaign."
        className="pb-2"
      />
      <CardContent className="overflow-x-auto p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-52">Subject</TableHead>
              <TableHead className="w-48">Policy</TableHead>
              <TableHead>Justification</TableHead>
              <TableHead className="w-36">Status</TableHead>
              <TableHead className="w-40">SLA due</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {waivers.map((a) => {
              const { policyId, justification } = parseWaiverComment(a.comment);
              const policy = policyId
                ? db.policies.find((p) => p.id === policyId)
                : undefined;
              const campaign =
                a.subjectEntity === "Campaign"
                  ? campaigns.find((c) => c.id === a.subjectId)
                  : undefined;
              return (
                <TableRow key={a.id}>
                  <TableCell className="text-sm">
                    {campaign ? (
                      <Link
                        to={`/campaigns/${campaign.id}`}
                        className="font-medium text-info hover:underline"
                      >
                        {campaign.name}
                      </Link>
                    ) : (
                      <span className="font-medium">
                        {db.budgets.find((b) => b.id === a.subjectId)?.name ??
                          `${a.subjectEntity} ${a.subjectId}`}
                      </span>
                    )}
                    <div className="font-mono text-xs text-muted-foreground">{a.id}</div>
                  </TableCell>
                  <TableCell className="text-sm">
                    {policy ? (
                      <>
                        {policy.name}
                        <div className="font-mono text-xs text-muted-foreground">{policy.id}</div>
                      </>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {justification || "—"}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={a.status} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm tabular-nums">
                    {fmtDateTime(a.slaDueAt)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Brand risk card — consolidated derived signals                      */
/* ------------------------------------------------------------------ */

interface RiskRow {
  key: string;
  icon: typeof ImageIcon;
  category: string;
  label: string;
  detail: string;
  /** Deep link target; rows without one use onSelect instead. */
  to?: string;
  onSelect?: () => void;
  /** GOV-004. "Nudge approver" beside an overdue approval the reader can open. */
  onNudge?: () => void;
  /** XC-016. A row the reader cannot open reads as plain text. */
  plain?: boolean;
}

function BrandRiskCard({
  assets,
  contents,
  overdue,
  incidents,
  titleFor,
  subjectTitleFor,
  onSelectIncident,
  canOpen,
  personName,
  onNudge,
}: {
  assets: Asset[];
  contents: Content[];
  /** XC-007: open approvals past SLA, counted as the Board pack and Command center count them. */
  overdue: OpenApproval[];
  incidents: CrisisIncident[];
  titleFor: (i: CrisisIncident) => string;
  /** Names an approval's subject; every other row here shows a title, not an id. */
  subjectTitleFor: (entity: string, id: string) => string;
  onSelectIncident: (id: string) => void;
  /** GOV-004, XC-016. Whether the reader can open a path; a row they cannot is plain text. */
  canOpen: (path: string) => boolean;
  personName: (id: string) => string;
  /** GOV-004. Remind the person an overdue approval waits on. */
  onNudge: (approval: OpenApproval, item: string) => void;
}) {
  const rows: RiskRow[] = [
    // Assets whose usage rights lapse inside the warning horizon (Asset Library rule).
    ...assets
      .filter((a) => {
        if (!a.rightsExpiry) return false;
        const days = daysUntil(a.rightsExpiry);
        return days >= 0 && days <= EXPIRY_WARNING_DAYS;
      })
      .map((a) => ({
        key: `asset-${a.id}`,
        icon: ImageIcon,
        category: "Asset expiring",
        label: a.filename,
        detail: `rights expire in ${daysUntil(a.rightsExpiry!)}d`,
        to: "/assets",
      })),
    // Contents bounced back into Rework by an approver.
    ...contents
      .filter((c) => c.status === "Rework")
      .map((c) => ({
        key: `content-${c.id}`,
        icon: FileText,
        category: "Content in Rework",
        label: c.title,
        detail: c.id,
        to: `/content/${c.id}`,
      })),
    // Open approvals already past their SLA on the demo clock.
    ...overdue.map((a): RiskRow => {
      const item = subjectTitleFor(a.subjectEntity, a.subjectId);
      // These are org-wide, so the row is usually somebody else's queue item:
      // ?focus lands the inbox on the exact approval (or says whose it is)
      // instead of dropping the reader on their own unrelated queue. A
      // campaign-asset approval is decided on /execution.
      const to = overdueTargetPath(a);
      const base = { key: `approval-${a.id}`, icon: Hourglass, category: "Overdue approval" };
      // GOV-004, XC-016: a reader who cannot open the approval reads who it waits on.
      if (!canOpen(to)) {
        return { ...base, label: overduePlainLine(item, personName(waitingOnId(a)), a.dueAt), detail: "", plain: true };
      }
      return {
        ...base,
        label: item,
        detail: `${a.id} · SLA was ${fmtDateTime(a.dueAt)}`,
        to,
        onNudge: () => onNudge(a, item),
      };
    }),
    // Crises still open right now.
    ...incidents
      .filter((i) => i.status === "Active")
      .map((i) => ({
        key: `incident-${i.id}`,
        icon: Siren,
        category: "Active incident",
        label: titleFor(i),
        detail: `${i.id} · ${i.severity} severity`,
        onSelect: () => onSelectIncident(i.id),
      })),
  ];

  return (
    <Card>
      <CardHeading
        title="Brand risk"
        icon={<ShieldAlert />}
        tone="warning"
        description="Monitored by the Brand Execution Agent"
        className="pb-2"
      />
      <CardContent className="space-y-1.5">
        {rows.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No open brand risk signals — nothing expiring, in rework, overdue, or
            in crisis for the current data.
          </p>
        ) : (
          rows.map((row) => {
            const Icon = row.icon;
            const body = (
              <>
                <Icon className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm" title={row.detail ? `${row.label} · ${row.detail}` : row.label}>
                    <span className="font-medium">{row.label}</span>
                    {row.detail && <span className="text-muted-foreground"> · {row.detail}</span>}
                  </span>
                  <span className="block text-xs uppercase tracking-wide text-muted-foreground">
                    {row.category}
                  </span>
                </span>
                {!row.plain && (
                  <ChevronRight
                    className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                )}
              </>
            );
            const rowClass =
              "flex w-full items-start gap-2.5 rounded-md border p-2 text-left transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
            if (row.plain) {
              return (
                <div key={row.key} className="flex w-full items-start gap-2.5 rounded-md border p-2" data-testid="overdue-plain">
                  {body}
                </div>
              );
            }
            if (row.to && row.onNudge) {
              const nudge = row.onNudge;
              return (
                <div key={row.key} className="flex items-start gap-1.5">
                  <Link to={row.to} className={cn(rowClass, "min-w-0 flex-1")}>
                    {body}
                  </Link>
                  <Button
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    aria-label={`Nudge approver of ${row.label}`}
                    onClick={nudge}
                  >
                    Nudge approver
                  </Button>
                </div>
              );
            }
            return row.to ? (
              <Link key={row.key} to={row.to} className={rowClass}>
                {body}
              </Link>
            ) : (
              <button key={row.key} type="button" onClick={row.onSelect} className={rowClass}>
                {body}
              </button>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function GovernancePage() {
  /* Live, not frozen: this page reads workflow stages, audit records and
     subject titles that other surfaces write at runtime. */
  const db = useLiveDB();
  const { role, currentUser, userId } = useRole();
  const runtimeAudit = useAuditTrail();
  const runtimeRecords = useAuditRecords();
  const incidents = useHeldCollection<CrisisIncident>("crisisIncidents", getSeedDB().crisisIncidents);
  // Not held: the war room's bell items go to people whatever they hold.
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const communications = useHeldCollection<Communication>("communications", getSeedDB().communications);
  const channelExecutions = useHeldCollection<ChannelExecution>(
    "channelExecutions",
    getSeedDB().channelExecutions,
  );
  // Same collection ids as the approvals inbox / asset library / content admin,
  // so waivers land in the shared inbox and risk signals track live records.
  const approvals = useHeldCollection<Approval>("approvals", getSeedDB().approvals);
  const { counts: openApprovalCounts } = useOpenApprovals(undefined);
  const assets = useHeldCollection<Asset>("assets", getSeedDB().assets);
  const contents = useHeldCollection<Content>("contents", getSeedDB().contents);
  const campaigns = useHeldCollection<Campaign>("campaigns", getSeedDB().campaigns);
  // Same collection id ContentDetail writes its compliance runs to — the
  // override log reads them live (the seed collection is empty by design).
  const aiReviews = useHeldCollection<AIReview>("aiReviews", getSeedDB().aiReviews);

  // A bell item opens its incident: /governance?incident=CRI-003.
  const [searchParams] = useSearchParams();
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get("incident"));
  const [declareOpen, setDeclareOpen] = useState(false);
  const [waiverOpen, setWaiverOpen] = useState(false);
  const [stepping, setStepping] = useState<{ incident: CrisisIncident; step: IncidentStep } | null>(null);
  const [lifting, setLifting] = useState<CrisisIncident | null>(null);
  /* R43: the claim library, so a declaration can name the claim under complaint. */
  const claimRecords = useHeldCollection<ClaimRecord>(BRAND_COLLECTIONS.claims, getBrandMarketSeed().claims);

  // Signed-in demo identity → stakeholder: the signed-in person, else their role's first.
  const stakeholder = signedInPersonIn(db.stakeholders, role, userId);

  const canReadRestricted = (RESTRICTED_READ_ROLES as readonly string[]).includes(role);
  /* GOV-001, XC-RESTRICT: someone outside the governance roles reaches this page only
     through a war-room seat, and sees only the incidents they sit in. */
  const fullAccess = canSeeNav(role, "governance");
  const canDeclare = fullAccess && canOfferDeclare(role);
  /* GOV-004: the campaigns this person answers for; no campaign, no "Request waiver". */
  const waiverCampaigns = waiverCampaignsFor(stakeholder, campaigns.records);
  const canRequestWaiver = waiverCampaigns.length > 0;

  /* GOV-005: a runtime entry names the person the trail recorded; a sweep's reads "System". */
  const actorIds = useMemo(
    () => new Map(runtimeRecords.map((r) => [r.id, r.actorStakeholderId])),
    [runtimeRecords],
  );
  const runtimeActorOf = (e: AuditEntry): string => {
    const system = systemActorOf(e);
    if (system) return system;
    /* Report R10: the actor the trail recorded, "System" for an automatic change, never the viewer. */
    const id = actorIds.get(e.id) ?? e.actorId;
    return auditActorName(id, (person) => everyone().find((p) => p.id === person)?.name);
  };

  // WF-004 routing — WFS-014 waivers go to the Brand Manager stakeholder.
  const brandManager = db.stakeholders.find((s) => s.role === "Brand Manager");
  // GR-07 routing — blocked waivers become a legal review for this stakeholder.
  const legalReviewer = db.stakeholders.find(
    (s) => s.role === "Legal/Compliance Reviewer",
  );

  /* Every approval sitting in a WF-004 stage is a waiver request (open or
     decided). The stage is what makes it one — the subject is not. Restricting
     this to campaigns hid the seed's only two WF-004 items (APR-015, APR-027,
     both on Budgets), so this tab reported "No waiver requests" while the CMO's
     inbox listed them under the exact stage names this table is about. The
     table already renders a non-campaign subject. */
  const waiverApprovals = approvals.records
    .filter(
      (a) =>
        a.workflowStageId === WAIVER_STAGE_ID ||
        a.workflowStageId === WAIVER_ELEVATED_STAGE_ID,
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt, DEFAULT_LOCALE));

  // GR-07 — waivers marketing could not make, now sitting with Legal/Compliance.
  const legalReviewApprovals = approvals.records
    .filter(isLegalReviewApproval)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt, DEFAULT_LOCALE));
  const openWaivers = waiverApprovals.filter((a) =>
    OPEN_APPROVAL_STATUSES.includes(a.status),
  );
  const decidedWaivers = waiverApprovals.filter(
    (a) => !OPEN_APPROVAL_STATUSES.includes(a.status),
  );

  const requestWaiver = (draft: {
    campaignId: string;
    policyId: string;
    justification: string;
  }): void => {
    const campaign = waiverCampaigns.find((c) => c.id === draft.campaignId);
    if (!campaign) {
      toast.error("Waiver not requested", { description: WAIVER_OWNER_LINE });
      return;
    }
    // GR-07 / FR-BG-18 — enforced here as well as on the disabled button, so the
    // rule holds however the submit is reached.
    const policyKind = db.policies.find((p) => p.id === draft.policyId)?.policyKind;
    if (isWaiverBlocked(role, policyKind)) {
      toast.error("Waiver blocked", { description: LEGAL_WAIVER_BLOCK_NOTICE });
      return;
    }
    /* GOV-004, XC-014: dated by the demo clock, and the approver is told. */
    const iso = DEMO_NOW_ISO;
    const stage = db.workflowStages.find((s) => s.id === WAIVER_STAGE_ID);
    const approverId = brandManager?.id ?? "STK-005";
    const slaDueAt = waiverDueAt(stage?.slaHours ?? 24, iso);
    const id = approvals.createIn(
      {
        subjectEntity: "Campaign",
        subjectId: draft.campaignId,
        workflowStageId: WAIVER_STAGE_ID,
        approverStakeholderId: approverId,
        status: "In Review",
        slaDueAt,
        comment: waiverComment(draft.policyId, draft.justification),
        createdAt: iso,
        updatedAt: iso,
      },
      "APR-",
    );
    const campaignName = campaign.name;
    if (id) {
      notifications.createIn(
        waiverNotice({
          approvalId: id,
          approverId,
          campaignName,
          policyName: db.policies.find((p) => p.id === draft.policyId)?.name ?? draft.policyId,
          requesterName: stakeholder?.name ?? currentUser.name,
          dueAt: slaDueAt,
          at: iso,
        }),
      );
    }
    toast.success("Waiver request submitted — exception approval workflow started", {
      description: `${id} · ${campaignName} · routed to ${
        brandManager?.name ?? "the Brand Manager"
      } (WF-004)`,
    });
  };

  /**
   * GR-07 alternative path — instead of a waiver the marketing role may not
   * make, open a legal review approval assigned to Legal/Compliance at the
   * WF-002 brand & legal review stage. Nothing about the policy is waived.
   */
  const requestLegalReview = (draft: {
    campaignId: string;
    policyId: string;
    justification: string;
  }): void => {
    // GOV-004: the same owners raise it as a waiver, dated by the demo clock, and Legal is told.
    if (!waiverCampaigns.some((c) => c.id === draft.campaignId)) {
      toast.error("Legal review not requested", { description: WAIVER_OWNER_LINE });
      return;
    }
    const iso = DEMO_NOW_ISO;
    const stage = db.workflowStages.find((s) => s.id === LEGAL_REVIEW_STAGE_ID);
    const legalId = legalReviewer?.id ?? "STK-008";
    const slaDueAt = waiverDueAt(stage?.slaHours ?? 48, iso);
    const id = approvals.createIn(
      {
        subjectEntity: "Campaign",
        subjectId: draft.campaignId,
        workflowStageId: LEGAL_REVIEW_STAGE_ID,
        approverStakeholderId: legalId,
        status: "Requested",
        slaDueAt,
        comment: legalReviewComment(draft.policyId, draft.justification),
        createdAt: iso,
        updatedAt: iso,
      },
      "APR-",
    );
    const campaignName =
      campaigns.records.find((c) => c.id === draft.campaignId)?.name ?? draft.campaignId;
    const policyName =
      db.policies.find((p) => p.id === draft.policyId)?.name ?? draft.policyId;
    if (id) {
      notifications.createIn(
        waiverNotice({
          approvalId: id,
          approverId: legalId,
          campaignName,
          policyName,
          requesterName: stakeholder?.name ?? currentUser.name,
          dueAt: slaDueAt,
          at: iso,
          kind: "Legal review",
        }),
      );
    }
    toast.success("Routed to Legal/Compliance — no waiver granted", {
      description: `${id} · ${campaignName} · ${policyName} review assigned to ${
        legalReviewer?.name ?? "the Legal/Compliance Reviewer"
      }`,
    });
  };

  /** GOV-004. "Reminder from <name>: <item> is overdue", to the person the approval waits on. */
  const nudgeApprover = (approval: OpenApproval, item: string): void => {
    const notice = nudgeNotice({
      approval,
      item,
      fromName: stakeholder?.name ?? currentUser.name,
      existingIds: new Set(notifications.records.map((n) => n.id)),
    });
    notifications.createIn(notice);
    const to = db.stakeholders.find((s) => s.id === notice.recipientStakeholderId)?.name ?? "the approver";
    toast.success(`Reminder sent to ${to}`, { description: notice.message });
  };

  // GR-11 — derived override log for the audit tab.
  const overrides = buildOverrideRows({
    db,
    approvals: approvals.records,
    aiReviews: aiReviews.records,
    contents: contents.records,
    campaigns: campaigns.records,
    communications: communications.records,
    runtimeAudit,
  });

  const titleFor = (incident: CrisisIncident): string =>
    incidentMasked(incident, role, stakeholder?.id) ? MASKED_TITLE : incident.title;

  const sorted = (fullAccess ? incidents.records : warRoomIncidentsOf(incidents.records, stakeholder?.id))
    .slice()
    .sort((a, b) => b.declaredAt.localeCompare(a.declaredAt, DEFAULT_LOCALE));

  // Detail defaults to the active incident; clicking any card focuses it.
  const selected =
    (selectedId ? sorted.find((i) => i.id === selectedId) : undefined) ??
    sorted.find((i) => i.status === "Active");

  // Frozen sends for an incident — paused communications whose brand lineage
  // matches an affected brand, derived live from the (possibly mutated) store.
  const frozenSendsFor = (incident: CrisisIncident): Communication[] =>
    communications.records.filter(
      (c) =>
        c.status === "Paused" &&
        freezeCovers(incident, freezeSubjectOfCommunication(db, c, channelExecutions.records)),
    );

  /* GOV-001. The rules are in crisis.ts; the page supplies the live people and records. */
  const declarer = { id: stakeholder?.id ?? userId, role };
  const refusalFor = (draft: Pick<DeclareDraft, "brandId" | "regionId" | "title" | "claimId">): string | null =>
    declareRefusal(declarer, draft, db.stakeholders, db.regions, incidents.records);
  /* R43: the claims a declaration can name, and what each one covers. */
  const claimsFor = (brandId: string) =>
    claimsForBrand(claimRecords.records, brandId).filter((c) => c.brandId === brandId);
  const claimScope = (claimId: string) =>
    claimRecords.records.filter((c) => c.id === claimId).map((c) => ({ id: c.id, wording: c.wording }));
  const inFlightFor = (brandId: string, regionId: string, claimId: string): Communication[] =>
    sendsToFreeze(db, communications.records, channelExecutions.records, { brandId, regionId, claims: claimScope(claimId) });
  const subjectOf = (c: Pick<Communication, "id" | "subject" | "status">): string =>
    subjectFor(communications.records.find((r) => r.id === c.id) ?? { classification: "Internal", subject: c.subject }, role);
  const freezeFor = (brandId: string, regionId: string, claimId: string) => {
    const sends = inFlightFor(brandId, regionId, claimId);
    return {
      count: sends.length,
      summary: freezeSummary(sends, subjectOf),
      title: (incident: string) => declareConfirmTitle(incident, sends),
    };
  };

  const declareIncident = (draft: DeclareDraft, note: string): void => {
    // Enforced here as well as on the disabled button, however the submit is reached.
    const refusal = refusalFor(draft);
    if (refusal) {
      toast.error("Incident not declared", { description: refusal });
      return;
    }
    const now = DEMO_NOW_ISO;
    const room = warRoomFor({
      people: db.stakeholders,
      declarerId: declarer.id,
      brandId: draft.brandId,
      regionId: draft.regionId,
      regions: db.regions,
    });
    const lead = db.stakeholders.find((s) => s.id === room.leadId);
    const sends = draft.freezeSends ? inFlightFor(draft.brandId, draft.regionId, draft.claimId) : [];
    const id = incidents.createIn(
      {
        title: draft.title,
        severity: draft.severity,
        status: "Active",
        classification: "Restricted",
        summary: note ? `${draft.summary} Note at declaration: ${note}` : draft.summary,
        warRoomStakeholderIds: room.memberIds,
        leadStakeholderId: room.leadId,
        affectedBrandIds: [draft.brandId],
        affectedRegionIds: [draft.regionId],
        /* R43, R60: who declared it, whether it froze sends, and on which claim. */
        declaredByStakeholderId: declarer.id,
        freezesSends: draft.freezeSends,
        ...(draft.claimId ? { affectedClaims: claimScope(draft.claimId) } : {}),
        declaredAt: now,
        createdAt: now,
        updatedAt: now,
      },
      "CRI-",
    );
    setSelectedId(id);

    const brandName = brandLabel(db.brands, draft.brandId);
    const regionCode = db.regions.find((r) => r.id === draft.regionId)?.code ?? draft.regionId;
    for (const notice of warRoomNotices({
      incident: { id, title: draft.title, warRoomStakeholderIds: room.memberIds },
      brandName,
      regionCode,
      declarerName: currentUser.name,
      leadName: lead?.name,
      at: now,
    })) {
      notifications.createIn(notice);
    }
    /* WF-006: each frozen send's owner, Claims Counsel, the mentions watcher and the PR lead. */
    for (const notice of declarationNotices({
      incident: { id, title: draft.title, severity: draft.severity, warRoomStakeholderIds: room.memberIds },
      people: db.stakeholders,
      brandId: draft.brandId,
      brandName,
      regionCode,
      frozen: sends,
      at: now,
    })) {
      notifications.createIn(notice);
    }

    toast.success("Incident declared — war room assembled", {
      description: `${id} · ${draft.severity} severity · lead ${lead?.name ?? currentUser.name} · ${room.memberIds.length} members notified`,
    });

    // Blueprint §45 — CrisisDeclared freezes the brand's conflicting sends:
    // Scheduled/Live communications pause, their queued executions drop to draft.
    const patches = freezePatches(sends, channelExecutions.records);
    for (const commId of patches.communicationIds) {
      communications.updateIn(commId, { status: "Paused", updatedAt: now });
    }
    for (const executionId of patches.executionIds) {
      channelExecutions.updateIn(executionId, { status: "draft", updatedAt: now });
    }
    if (sends.length > 0) {
      toast.warning(`${sends.length} in-flight sends paused for ${brandName}`, {
        description: freezeSummary(sends, subjectOf),
      });
    }
  };

  /* GOV-002 (WF-006). The lead or the CMO resolves the incident with a note, then starts
     its post-mortem. The rule is in crisis.ts; the page only asks first. */
  const clearanceStateOf = (incident: CrisisIncident) => (c: Communication): string =>
    clearanceState(clearanceFor(approvals.records, c.id, incident));
  const moveIncident = (incident: CrisisIncident, step: IncidentStep, note: string): void => {
    const refusal = incidentStepRefusal(declarer, incident, step, note);
    if (refusal) {
      toast.error(step === "resolve" ? "Not resolved" : "Post-mortem not started", { description: refusal });
      return;
    }
    const now = DEMO_NOW_ISO;
    incidents.updateIn(incident.id, incidentStepPatch(step, now, note));
    if (step === "resolve") {
      for (const notice of resolvedNotices({ incident, note, at: now })) notifications.createIn(notice);
    }
    setStepping(null);
    toast.success(step === "resolve" ? `${incident.id} resolved` : `${incident.id} post-mortem started`);
  };
  /* R07, R60. The incident's freeze is lifted by its lead or the CMO, never by the person who
     declared it, and only once Claims Counsel has cleared every send still frozen under it. */
  const unclearedFor = (incident: CrisisIncident): string[] =>
    frozenSendsFor(incident)
      .filter((c) => clearanceState(clearanceFor(approvals.records, c.id, incident)) !== "Cleared")
      .map((c) => c.id);
  const liftIncidentFreeze = (incident: CrisisIncident, reason: string): void => {
    const refusal = incidentLiftRefusal(declarer, incident, unclearedFor(incident));
    if (refusal) {
      toast.error("Freeze not lifted", { description: refusal });
      return;
    }
    const now = DEMO_NOW_ISO;
    incidents.updateIn(incident.id, freezeLiftPatch(declarer.id, reason, now));
    for (const m of incident.warRoomStakeholderIds) {
      if (m === declarer.id) continue;
      notifications.createIn({
        id: `NTF-CRI-LFT-${incident.id}-${m}`,
        recipientStakeholderId: m,
        notifKind: "crisis",
        subjectEntity: "CrisisIncident",
        subjectId: incident.id,
        message: `${incident.id} freeze lifted by ${currentUser.name}: ${reason.trim()}`,
        read: false,
        at: now,
        createdAt: now,
        updatedAt: now,
      });
    }
    setLifting(null);
    toast.success(`${incident.id} freeze lifted`, {
      description: "Campaigns, media lines, posts and journeys in scope can resume. Each frozen send is still released on its own record.",
    });
  };
  const liftActionFor = (incident: CrisisIncident): ReactNode => {
    if (!freezeInForce(incident) || !(FREEZE_LIFT_ROLES as readonly string[]).includes(role)) return null;
    const blocked = incidentLiftRefusal(declarer, incident, unclearedFor(incident));
    return (
      <Button
        size="sm"
        variant="outline"
        onClick={() => setLifting(incident)}
        title={blocked ?? undefined}
        data-own-freeze={declaredBy(incident, declarer.id) ? "true" : undefined}
      >
        Lift incident freeze
      </Button>
    );
  };
  const stepActionsFor = (incident: CrisisIncident): ReactNode => {
    const lift = liftActionFor(incident);
    if (!canMoveIncident(declarer, incident)) return lift ?? undefined;
    if (incident.status === "Active" || incident.status === "Monitoring") {
      return (
        <>
          <Button size="sm" variant="outline" onClick={() => setStepping({ incident, step: "resolve" })}>
            Move to Resolved
          </Button>
          {lift}
        </>
      );
    }
    if (incident.status === "Resolved") {
      return (
        <>
          <Button size="sm" variant="outline" onClick={() => setStepping({ incident, step: "post-mortem" })}>
            Start post-mortem
          </Button>
          {lift}
        </>
      );
    }
    return lift ?? undefined;
  };

  /* Headline figures. Each is a count of records this page already lists, so a
     tile and the tab under it cannot disagree. Counts carry no incident detail. */
  const activeIncidents = sorted.filter((i) => i.status === "Active").length;
  const monitoringIncidents = sorted.filter((i) => i.status === "Monitoring").length;
  /* XC-007: the one count of open approvals past SLA (Board pack and Command center read it too). */
  const overdueApprovals = openApprovalCounts.pastSla.length;
  const blockingPolicies = db.policies.filter((p) => p.enforcement === "block").length;

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Governance & crisis"
        description="Crisis command center, policy guard-rails, and the full audit trail"
        actions={
          canDeclare ? (
            <Button variant="destructive" onClick={() => setDeclareOpen(true)}>
              <Siren className="mr-1.5 h-4 w-4" />
              Declare incident
            </Button>
          ) : undefined
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile
          label="Active incidents"
          value={activeIncidents}
          tone={activeIncidents > 0 ? "destructive" : "neutral"}
          alert={activeIncidents > 0}
          icon={<Siren />}
          count={`${sorted.length} on record`}
          sub={`${monitoringIncidents} being monitored`}
        />
        {fullAccess && (
          <>
            <KpiTile
              label="Open waiver requests"
              value={openWaivers.length}
              tone={openWaivers.length > 0 ? "warning" : "neutral"}
              icon={<FileSignature />}
              sub={`${decidedWaivers.length} decided · ${legalReviewApprovals.length} routed to Legal/Compliance`}
            />
            <KpiTile
              label="Overdue approvals"
              value={overdueApprovals}
              tone={overdueApprovals > 0 ? "destructive" : "neutral"}
              icon={<Hourglass />}
              sub="Open approvals past their SLA on the demo clock"
            />
            <KpiTile
              label="Policies"
              value={db.policies.length}
              icon={<Scale />}
              sub={`${blockingPolicies} block approval · ${db.policies.length - blockingPolicies} warn`}
            />
          </>
        )}
      </div>

      <Tabs defaultValue="crisis">
        <TabsList>
          <TabsTrigger value="crisis">Crisis center</TabsTrigger>
          {fullAccess && (
            <>
              <TabsTrigger value="policies">Policies</TabsTrigger>
              <TabsTrigger value="exceptions">Exceptions</TabsTrigger>
              <TabsTrigger value="audit">Audit trail</TabsTrigger>
            </>
          )}
        </TabsList>

        <TabsContent value="crisis" className="mt-4 space-y-4">
          {sorted.length === 0 ? (
            <EmptyState
              icon={ShieldAlert}
              title="No crisis incidents"
              hint="Declare an incident to assemble a war room and freeze the brand's in-flight sends."
            />
          ) : (
            <>
              <SectionHeading
                icon={<Siren />}
                tone={activeIncidents > 0 ? "destructive" : "neutral"}
                title="Incidents"
                summary={`${activeIncidents} active · ${sorted.length} on record · select one to see its detail`}
              />
              <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr))]">
                {sorted.map((incident) => (
                  <IncidentCard
                    key={incident.id}
                    db={db}
                    incident={incident}
                    titleFor={titleFor}
                    selected={selected?.id === incident.id}
                    onSelect={() => setSelectedId(incident.id)}
                  />
                ))}
              </div>
              {selected && (
                <IncidentDetail
                  db={db}
                  incident={selected}
                  titleFor={titleFor}
                  frozenSends={frozenSendsFor(selected)}
                  runtimeAudit={runtimeAudit}
                  currentActorName={currentUser.name}
                  actorOf={runtimeActorOf}
                  canReadRestricted={canReadRestricted}
                  stepActions={stepActionsFor(selected)}
                  clearanceStateOf={clearanceStateOf(selected)}
                />
              )}
            </>
          )}

          {fullAccess && (
            <BrandRiskCard
              assets={assets.records}
              contents={contents.records}
              overdue={openApprovalCounts.pastSla}
              incidents={incidents.records}
              titleFor={titleFor}
              subjectTitleFor={(entity, id) =>
                subjectLabel(db, entity, id, {
                  contents: contents.records,
                  campaigns: campaigns.records,
                  communications: communications.records,
                })
              }
              onSelectIncident={setSelectedId}
              canOpen={(path) => canReachPath(role, path.split("?")[0])}
              personName={(id) => db.stakeholders.find((s) => s.id === id)?.name ?? id}
              onNudge={nudgeApprover}
            />
          )}
        </TabsContent>

        <TabsContent value="policies" className="mt-4">
          <PoliciesTab db={db} policies={db.policies} />
        </TabsContent>

        <TabsContent value="exceptions" className="mt-4 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1">
              <p className="text-sm text-muted-foreground">
                Policy waivers route through WF-004 Exception approval — justification
                review by the Brand Manager, elevated CMO sign-off on escalation.
              </p>
              <p className="flex items-start gap-1.5 text-sm text-muted-foreground">
                <Scale className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
                <span>
                  <span className="font-medium text-foreground">
                    Legal and regulatory findings are never waivable by marketing
                    roles.
                  </span>{" "}
                  Only the Legal/Compliance Reviewer may waive one; everyone
                  else can request legal review, which opens a
                  Legal/Compliance approval instead of an exception.
                </span>
              </p>
            </div>
            {canRequestWaiver ? (
              <Button className="shrink-0" onClick={() => setWaiverOpen(true)}>
                <FileSignature className="mr-1.5 h-4 w-4" />
                Request waiver
              </Button>
            ) : (
              <p className="shrink-0 text-xs text-muted-foreground" data-testid="waiver-owner-line">
                {WAIVER_OWNER_LINE}
              </p>
            )}
          </div>

          {legalReviewApprovals.length > 0 && (
            <WaiverTable
              db={db}
              campaigns={campaigns.records}
              waivers={legalReviewApprovals}
              title={`Routed to Legal/Compliance — no waiver granted (${legalReviewApprovals.length})`}
            />
          )}

          {waiverApprovals.length === 0 ? (
            <EmptyState
              icon={FileSignature}
              title="No waiver requests"
              hint="Request a waiver to start the WF-004 exception approval workflow for a campaign."
            />
          ) : (
            <>
              {openWaivers.length > 0 && (
                <WaiverTable
                  db={db}
                  campaigns={campaigns.records}
                  waivers={openWaivers}
                  title={`Open waiver requests (${openWaivers.length})`}
                />
              )}
              {decidedWaivers.length > 0 && (
                <WaiverTable
                  db={db}
                  campaigns={campaigns.records}
                  waivers={decidedWaivers}
                  title={`Decided waiver requests (${decidedWaivers.length})`}
                />
              )}
            </>
          )}
        </TabsContent>

        <TabsContent value="audit" className="mt-4">
          <AuditTrailTab
            db={db}
            runtimeAudit={runtimeAudit}
            currentActorName={currentUser.name}
            actorOf={runtimeActorOf}
            overrides={overrides}
          />
        </TabsContent>
      </Tabs>

      <DeclareIncidentDialog
        db={db}
        open={declareOpen}
        onOpenChange={setDeclareOpen}
        declarerName={currentUser.name}
        refusalFor={refusalFor}
        freezeFor={freezeFor}
        claimsFor={claimsFor}
        onDeclare={declareIncident}
      />

      {lifting && (
        <DecisionConfirm
          open
          verb="Lift freeze"
          object={lifting.id}
          title={`Lift the ${lifting.id} freeze?`}
          consequence="Campaigns, media lines, social posts and journeys in its scope can resume. Each frozen send is still released on its own record after legal clearance."
          reasonRequired
          blocked={incidentLiftRefusal(declarer, lifting, unclearedFor(lifting))}
          onConfirm={(reason) => liftIncidentFreeze(lifting, reason)}
          onCancel={() => setLifting(null)}
        />
      )}

      {stepping && (
        <DecisionConfirm
          open
          verb={stepping.step === "resolve" ? "Resolve" : "Start post-mortem"}
          object={stepping.incident.id}
          title={
            stepping.step === "resolve"
              ? `Move ${stepping.incident.id} to Resolved?`
              : `Start the post-mortem for ${stepping.incident.id}?`
          }
          consequence={
            stepping.step === "resolve"
              ? `The war room is told. ${frozenSendsFor(stepping.incident).length} frozen sends stay paused until Claims Counsel clears each one and its freeze is lifted.`
              : "The incident moves to Post-mortem; the response is reviewed from its timeline."
          }
          reasonRequired={stepping.step === "resolve"}
          reasonLabel={stepping.step === "resolve" ? "Resolution note (required)" : undefined}
          onConfirm={(note) => moveIncident(stepping.incident, stepping.step, note)}
          onCancel={() => setStepping(null)}
        />
      )}

      <RequestWaiverDialog
        campaigns={waiverCampaigns}
        policies={db.policies}
        open={waiverOpen}
        onOpenChange={setWaiverOpen}
        approverName={brandManager?.name ?? "the Brand Manager"}
        role={role}
        legalReviewerName={legalReviewer?.name ?? "the Legal/Compliance Reviewer"}
        onSubmit={requestWaiver}
        onRequestLegalReview={requestLegalReview}
      />
    </div>
  );
}
