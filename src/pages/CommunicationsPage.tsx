/**
 * Communications workspace — every communication in scope, split by commsType,
 * with per-row channel-execution detail and a quick "New communication" form.
 *
 * ABAC (blueprint): rows classified 'Restricted' stay visible to everyone, but
 * the subject renders as 'Restricted communication' unless the signed-in role
 * is Corporate Comms Manager, CMO, Executive or Platform Admin.
 *
 * A row's subject links to `/communications/:id`. It used to open a side sheet,
 * which had no URL: the record could not be linked, bookmarked, opened in a new
 * tab or returned to with the back button. CommunicationDetail is that sheet as
 * a page, and the draft editing that lived inside the sheet moved there with it.
 */

import { useMemo, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import {
  CheckCircle2, ChevronRight, CircleDashed, Filter, Inbox, MailPlus, Megaphone, PenLine, Plus, Radio, Send,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

import { getSeedDB } from "@/data/seed";
import { useLiveDB, useHeldCollection } from "@/data/useLiveDB";
import type {
  Classification,
  CommsType,
  Communication,
  CommunicationStatus,
  Content,
  ContentType,
  SeedDB,
} from "@/data/types";
import { aiService } from "@/services/ai";
import {
  SUBJECT_LIMIT_MESSAGE,
  SUBJECT_MAX,
  audienceAfterTypeChange,
  audiencesForType,
  brandForAudience,
  classificationForType,
  commsTypeLabel,
  draftCommunicationBody,
  newCommDefaults,
} from "@/data/enterprise/commsRules";
import { canDo, useRole } from "@/lib/rbac";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";
import { agencyScopeForRole } from "@/lib/agencyScope";
import { useScope } from "@/lib/scope";
import { fmtDate } from "@/lib/format";
import { demoYearDate } from "@/lib/demoClock";
import { cn } from "@/lib/utils";
import {
  ClassificationChip,
  CommsTypeChip,
} from "@/components/marcomm/CommsChips";
import {
  originOf,
  proposedCount,
  type OriginInfo,
} from "@/data/selectors/originSelectors";
import { blockerFor } from "@/data/selectors/blockerSelectors";

import { PageHeader } from "@/components/marcomm/PageHeader";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { OriginChip } from "@/components/marcomm/OriginChip";
import { proposedRowClass } from "@/components/marcomm/proposedRowClass";
import { BlockerLine } from "@/components/marcomm/BlockerLine";
import { formatForChannelKind } from "@/components/communications/channelFormat";
import { SendSchedule } from "@/components/communications/SendSchedule";
import { DesignThumb } from "@/components/platform/DesignPreview";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import { StatusFilterCards, type StatusFilterOption } from "@/components/platform/StatusFilterCards";
import { Button } from "@/components/ui/button";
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
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";

/* ------------------------------------------------------------------ */
/* ABAC — restricted-subject masking (blueprint rule)                  */
/* ------------------------------------------------------------------ */

const RESTRICTED_READ_ROLES = [
  "Corporate Comms Manager",
  "CMO",
  "Executive",
  "Platform Admin",
] as const;

const MASKED_SUBJECT = "Restricted communication";

/* ------------------------------------------------------------------ */
/* AI drafting — deterministic body via the aiService seam             */
/* ------------------------------------------------------------------ */

/** Comms type → the content shape the simulated provider drafts best. */
const CONTENT_TYPE_BY_COMMS: Record<CommsType, ContentType> = {
  external: "email",
  internal: "script",
  corporate: "PR",
  investor: "PR",
  /* COMM-007: point-of-sale material is a shelf talker. */
  "in-store": "shelf-talker",
};

/** The synthetic draft's timestamps: the start of the demo year. */
const SYNTHETIC_STAMP = `${demoYearDate(1, 1)}T00:00:00Z`;

/**
 * Deterministic message body (COMM-002). The rule in commsRules decides what the copy
 * starts from: an internal note names no brand, and a brand under an active incident
 * starts from its approved holding statement. Otherwise the draft goes through
 * `aiService.generateDraft` (the one AI seam — BLUEPRINT Part 10 §3) with a synthetic,
 * never-persisted Content input. The brand's tone is guidance, never pasted into the
 * copy, and neither is the audience's name. Same inputs, same output.
 */
function aiCommunicationBody(
  db: SeedDB,
  subject: string,
  commsType: CommsType,
  brandId: string | undefined,
): string {
  return draftCommunicationBody(db, { subject, commsType, brandId }, (brand) => {
    const syntheticContent: Content = {
      id: "COM-AI-DRAFT", // synthetic input only — never written to any collection
      createdAt: SYNTHETIC_STAMP,
      updatedAt: SYNTHETIC_STAMP,
      title: subject,
      contentType: CONTENT_TYPE_BY_COMMS[commsType],
      status: "Draft",
      classification: "Internal",
      brandId: brand,
      ownerStakeholderId: "",
      workflowId: "",
    };
    return aiService.generateDraft(syntheticContent, { db }).body;
  });
}

/* ------------------------------------------------------------------ */
/* Lineage helpers (pure over SeedDB)                                  */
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
 * that content's provenance. Communications with no linked content resolve
 * through the communication itself, which reports `manual` today.
 */
function commOrigin(db: SeedDB, comm: Communication): OriginInfo {
  return comm.contentId
    ? originOf(db, "Content", comm.contentId)
    : originOf(db, "Communication", comm.id);
}

/* ------------------------------------------------------------------ */
/* New communication dialog                                            */
/* ------------------------------------------------------------------ */

const COMMS_TYPES: CommsType[] = ["external", "internal", "corporate", "investor", "in-store"];
const CLASSIFICATIONS: Classification[] = [
  "Public",
  "Internal",
  "Confidential",
  "Restricted",
];

/** COMM-002: the Brand select's value for a draft written for no brand. */
const NO_BRAND = "none";

/** INT-001: what a page opening the dialog fills in, and the channels it offers. */
export interface NewCommunicationPreset {
  commsType?: CommsType;
  audienceId?: string;
  channelId?: string;
  /** The channels offered; without them the dialog has no channel field. */
  channelIds?: readonly string[];
}

export function NewCommunicationDialog({
  db,
  open,
  onOpenChange,
  ownerName,
  role,
  scopeBrandId,
  onCreate,
  preset,
}: {
  db: SeedDB;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ownerName: string;
  /** COMM-001: the dialog opens where the signed-in role writes. */
  role: string;
  /** Brand from the top-bar scope — the draft's brand when the audience names none. */
  scopeBrandId?: string;
  onCreate: (draft: {
    subject: string;
    commsType: CommsType;
    classification: Classification;
    audienceId: string;
    body?: string;
    channelId?: string;
  }) => void;
  preset?: NewCommunicationPreset;
}) {
  const defaults = newCommDefaults(role, db.audiences);
  const [subject, setSubject] = useState("");
  /* INT-001: a page that opens the dialog (Internal comms) may preset the type, audience and channel. */
  const [commsType, setCommsType] = useState<CommsType>(preset?.commsType ?? defaults.commsType);
  const [classification, setClassification] = useState<Classification>(preset?.commsType === "internal" ? "Internal" : defaults.classification);
  const [audienceId, setAudienceId] = useState<string>(preset?.audienceId ?? defaults.audienceId);
  /* COMM-002: the brand the draft is written for. It follows the audience until chosen. */
  const [brandId, setBrandId] = useState<string>(scopeBrandId ?? NO_BRAND);
  const [channelId, setChannelId] = useState<string>(preset?.channelId ?? "");
  const [body, setBody] = useState("");

  const audiences = audiencesForType(db.audiences, commsType);
  const canSubmit = subject.trim().length > 0 && subject.length <= SUBJECT_MAX && audienceId.length > 0;
  const canDraftWithAI = canSubmit;

  const changeType = (next: CommsType): void => {
    setCommsType(next);
    // Classification follows the type; the writer may still change it.
    setClassification(classificationForType(next));
    setAudienceId(audienceAfterTypeChange(db.audiences, next, audienceId));
  };

  const changeAudience = (next: string): void => {
    setAudienceId(next);
    const brand = brandForAudience(db, next);
    if (brand) setBrandId(brand);
  };

  const draftWithAI = (): void => {
    if (!canDraftWithAI) return;
    setBody(
      aiCommunicationBody(
        db,
        subject.trim(),
        commsType,
        commsType === "internal" || brandId === NO_BRAND ? undefined : brandId,
      ),
    );
  };

  const submit = (): void => {
    if (!canSubmit) return;
    onCreate({
      subject: subject.trim(),
      commsType,
      classification,
      audienceId,
      body: body.trim() ? body.trim() : undefined,
      ...(channelId ? { channelId } : {}),
    });
    setSubject("");
    setBody("");
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New communication</DialogTitle>
          <DialogDescription>
            Creates a draft owned by {ownerName}. Channels and content are attached later.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="comm-subject">Subject</Label>
              <span className="text-xs tabular-nums text-muted-foreground" data-testid="subject-counter">
                {subject.length} / {SUBJECT_MAX}
              </span>
            </div>
            <Input
              id="comm-subject"
              value={subject}
              maxLength={SUBJECT_MAX}
              placeholder="e.g. Volt5 accessory bundle teaser"
              onChange={(e) => setSubject(e.target.value.slice(0, SUBJECT_MAX))}
            />
            {subject.length >= SUBJECT_MAX && (
              <p className="text-xs text-muted-foreground">{SUBJECT_LIMIT_MESSAGE}.</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="comm-type">Type</Label>
              <Select value={commsType} onValueChange={(v) => changeType(v as CommsType)}>
                <SelectTrigger id="comm-type" aria-label="Type">
                  <SelectValue placeholder="Type" />
                </SelectTrigger>
                <SelectContent>
                  {COMMS_TYPES.map((t) => (
                    <SelectItem key={t} value={t} className={t === "in-store" ? undefined : "capitalize"}>
                      {t === "in-store" ? commsTypeLabel(t) : t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="comm-classification">Classification</Label>
              <Select
                value={classification}
                onValueChange={(v) => setClassification(v as Classification)}
              >
                <SelectTrigger id="comm-classification" aria-label="Classification">
                  <SelectValue placeholder="Classification" />
                </SelectTrigger>
                <SelectContent>
                  {CLASSIFICATIONS.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="comm-audience">Audience</Label>
            <Select value={audienceId} onValueChange={changeAudience}>
              <SelectTrigger id="comm-audience" aria-label="Audience">
                <SelectValue placeholder="Choose an audience" />
              </SelectTrigger>
              <SelectContent>
                {audiences.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {commsType !== "internal" && (
            <div className="space-y-1.5">
              <Label htmlFor="comm-brand">Brand</Label>
              <Select value={brandId} onValueChange={setBrandId}>
                <SelectTrigger id="comm-brand" aria-label="Brand">
                  <SelectValue placeholder="Brand" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_BRAND}>No brand (corporate)</SelectItem>
                  {db.brands.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {preset?.channelIds && (
            <div className="space-y-1.5">
              <Label>Channel</Label>
              <Select value={channelId} onValueChange={setChannelId}>
                <SelectTrigger aria-label="Channel">
                  <SelectValue placeholder="Channel" />
                </SelectTrigger>
                <SelectContent>
                  {preset.channelIds.map((id) => (
                    <SelectItem key={id} value={id}>
                      {db.channels.find((c) => c.id === id)?.name ?? id}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="comm-body">Message body</Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs"
                disabled={!canDraftWithAI}
                onClick={draftWithAI}
              >
                <Sparkles className="mr-1 h-3.5 w-3.5" />
                Draft with AI
              </Button>
            </div>
            <Textarea
              id="comm-body"
              value={body}
              rows={5}
              placeholder="Write the message copy, or draft it with AI from the subject, type and brand."
              onChange={(e) => setBody(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              AI drafting needs a subject and an audience; it is deterministic and
              always editable before you create the draft. A brand under an active
              incident starts from its approved holding statement.
            </p>
          </div>

          <p className="text-xs text-muted-foreground">
            Owner: {ownerName} (signed-in identity)
          </p>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!canSubmit}>
            <Plus className="mr-1 h-4 w-4" />
            Create draft
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

type TabKey = "all" | CommsType;

/** Proposed-vs-authored list filter (item 1). */
type OriginFilter = "all" | "proposed" | "authored";

/**
 * Where a communication is in its life, for the cards above the list. The
 * twelve statuses fold into five steps so the row of cards reads as a pipeline
 * rather than as a second copy of the status column.
 */
type StageFilter = "all" | "drafting" | "review" | "scheduled" | "live" | "closed";

const STAGES: {
  key: Exclude<StageFilter, "all">;
  label: string;
  statuses: readonly CommunicationStatus[];
  tone?: StatusFilterOption<StageFilter>["tone"];
}[] = [
  { key: "drafting", label: "Being drafted", statuses: ["Idea", "Briefed", "Drafting"] },
  // Review and rework both wait on a person, which is what amber means everywhere.
  { key: "review", label: "In review or rework", statuses: ["In Review", "Rework"], tone: "warning" },
  { key: "scheduled", label: "Approved or scheduled", statuses: ["Approved", "Scheduled"] },
  { key: "live", label: "Live or paused", statuses: ["Live", "Paused"], tone: "success" },
  { key: "closed", label: "Closed", statuses: ["Completed", "Archived", "Killed", "Withdrawn"] },
];

const STAGE_ICONS: Record<StageFilter, typeof Inbox> = {
  all: Inbox,
  drafting: PenLine,
  review: CircleDashed,
  scheduled: Send,
  live: Radio,
  closed: CheckCircle2,
};

/** A local switch between the table and the same rows on a calendar axis. */
type ListView = "list" | "schedule";

const VIEW_OPTIONS: readonly { value: ListView; label: string }[] = [
  { value: "list", label: "List" },
  { value: "schedule", label: "Send schedule" },
];

const TABS: { key: TabKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "external", label: "External" },
  { key: "internal", label: "Internal" },
  { key: "corporate", label: "Corporate" },
  { key: "investor", label: "Investor" },
  { key: "in-store", label: "In-store / POS" },
];

export default function CommunicationsPage() {
  // Live view of the graph: approvals decided in the inbox and content statuses
  // moved elsewhere must clear the blocker chips and the "proposed" badge here
  // without a reload — reading the frozen seed left both stale.
  const db = useLiveDB();
  const { role, userId, currentUser } = useRole();
  const { brandId, businessUnitId, regionId, setScope } = useScope();
  const communications = useHeldCollection<Communication>(
    "communications",
    getSeedDB().communications,
  );

  /* Global search links here as `/communications?id=<COM-…>`. That used to open
     a sheet over the list; the record now has its own URL, so the query form is
     kept working by forwarding it there. `replace` so the back button returns
     to wherever the search was run from, not to a redirect that fires again. */
  const [searchParams] = useSearchParams();
  const deepLinkId = searchParams.get("id");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [tab, setTab] = useState<TabKey>("all");
  const [originFilter, setOriginFilter] = useState<OriginFilter>("all");
  const [stageFilter, setStageFilter] = useState<StageFilter>("all");
  const [view, setView] = useState<ListView>("list");

  // The signed-in person (Report R10's one join), not the first holder of the role: a
  // Brand Manager for Home Care owns the drafts they create, never the Head of Brand.
  const stakeholder = signedInPersonIn(db.stakeholders, role, userId);

  // Agency users only see communications executed through their agency's
  // assigned activities, plus drafts they own themselves (blueprint scoping).
  const agencyScope = useMemo(() => agencyScopeForRole(db, role), [db, role]);
  const canCreate = canDo(role, "communications", "create");
  /* COMM-003: reviewing what an agent proposed is an edit of the communications it sends. */
  const canReview = canDo(role, "communications", "edit");

  // Every hook above runs unconditionally; the deep-link forward is the first
  // thing after them.
  if (deepLinkId) return <Navigate to={`/communications/${deepLinkId}`} replace />;

  const inAgencyScope = (comm: Communication): boolean => {
    if (!agencyScope) return true;
    if (stakeholder && comm.ownerStakeholderId === stakeholder.id) return true;
    return (
      comm.campaignActivityId !== undefined &&
      agencyScope.activityIds.has(comm.campaignActivityId)
    );
  };

  const canReadRestricted = (RESTRICTED_READ_ROLES as readonly string[]).includes(role);
  const subjectFor = (comm: Communication): string =>
    comm.classification === "Restricted" && !canReadRestricted
      ? MASKED_SUBJECT
      : comm.subject;

  // Scope: brand/BU/region live on the campaign reached via the communication's
  // activity. A communication without campaign lineage cannot match an active
  // scope filter (same convention as the content list).
  const inScope = (comm: Communication): boolean => {
    if (!brandId && !businessUnitId && !regionId) return true;
    const { campaign } = lineageOf(db, comm);
    if (!campaign) return false;
    if (brandId && campaign.brandId !== brandId) return false;
    if (businessUnitId && campaign.businessUnitId !== businessUnitId) return false;
    if (regionId && !campaign.regionIds.includes(regionId)) return false;
    return true;
  };

  const agencyVisible = communications.records.filter(inAgencyScope);
  const scoped = agencyVisible
    .filter(inScope)
    .slice()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt, DEFAULT_LOCALE));

  const scopeActive = Boolean(brandId || businessUnitId || regionId);
  const clearScope = (): void =>
    setScope({ brandId: undefined, businessUnitId: undefined, regionId: undefined });

  /**
   * Communications awaiting review because an agent produced the content they
   * send. Counted through the content records, so the number is provenance and
   * nothing else — it is zero until an agent has actually drafted something.
   */
  const proposedInScope = proposedCount(
    db,
    "Content",
    scoped.map((c) => c.contentId).filter((id): id is string => Boolean(id)),
  );

  const matchesOrigin = (comm: Communication): boolean => {
    if (originFilter === "all") return true;
    const isProposed = commOrigin(db, comm).origin === "agent";
    return originFilter === "proposed" ? isProposed : !isProposed;
  };

  const matchesStage = (comm: Communication): boolean =>
    stageFilter === "all" ||
    (STAGES.find((s) => s.key === stageFilter)?.statuses.includes(comm.status) ?? false);

  /** The rows a tab holds before the stage cards narrow them. */
  const rowsForTab = (tabKey: TabKey): Communication[] =>
    (tabKey === "all" ? scoped : scoped.filter((c) => c.commsType === tabKey)).filter(matchesOrigin);

  /* The cards count the open tab, so a count always equals the rows choosing it shows. */
  const tabRows = rowsForTab(tab);
  const stageCounts: Omit<StatusFilterOption<StageFilter>, "icon">[] = [
    { value: "all", label: "All communications", count: tabRows.length },
    ...STAGES.map((stage) => ({
      value: stage.key,
      label: stage.label,
      count: tabRows.filter((c) => stage.statuses.includes(c.status)).length,
      tone: stage.tone,
    })),
  ];
  const stageOptions: StatusFilterOption<StageFilter>[] = stageCounts.map((option) => {
    const Icon = STAGE_ICONS[option.value];
    return { ...option, icon: <Icon /> };
  });

  const channelCount = (commId: string): number =>
    db.channelExecutions.filter((x) => x.communicationId === commId).length;
  const channelName = (id: string): string =>
    db.channels.find((ch) => ch.id === id)?.name ?? id;
  /** The frame a row's thumbnail is drawn in: its first channel's, or a plain document. */
  const thumbFormat = (commId: string) => {
    /* COMM-007: point-of-sale material is drawn as print, whatever channel carries it. */
    if (db.communications.find((c) => c.id === commId)?.commsType === "in-store") return "print";
    const first = db.channelExecutions.find((x) => x.communicationId === commId);
    const kind = first ? db.channels.find((ch) => ch.id === first.channelId)?.channelKind : undefined;
    return kind ? formatForChannelKind(kind) : "document";
  };
  const audienceName = (id: string): string =>
    db.audiences.find((a) => a.id === id)?.name ?? id;
  const ownerName = (id: string): string =>
    db.stakeholders.find((s) => s.id === id)?.name ?? id;

  const createDraft = (draft: {
    subject: string;
    commsType: CommsType;
    classification: Classification;
    audienceId: string;
    body?: string;
  }): void => {
    if (!canCreate) return;
    const now = DEMO_NOW_ISO;
    const id = communications.createIn(
      {
        subject: draft.subject,
        commsType: draft.commsType,
        // 'Drafting' is the draft stage of the communication lifecycle.
        status: "Drafting",
        classification: draft.classification,
        audienceId: draft.audienceId,
        /* The signed-in person owns it; a known person outside this list is still the owner. */
        ownerStakeholderId: stakeholder?.id ?? userId,
        ...(draft.body !== undefined && { body: draft.body }),
        createdAt: now,
        updatedAt: now,
      },
      "COM-",
    );
    toast.success(`Created draft '${draft.subject}'`, {
      description: `${id} · owned by ${stakeholder?.name ?? currentUser.name}`,
    });
  };

  /**
   * Why this list is empty, and what would fill it — read off the real record
   * counts at each filtering step rather than a single generic message.
   */
  const renderEmptyState = (tabKey: TabKey) => {
    const label = TABS.find((t) => t.key === tabKey)?.label ?? "All";
    const inType =
      tabKey === "all" ? scoped : scoped.filter((c) => c.commsType === tabKey);

    if (communications.records.length === 0) {
      return (
        <EmptyState
          icon={Megaphone}
          title="No communications yet"
          hint="Nothing has been drafted. Creating one needs a subject and an audience; channels and content are attached afterwards."
          action={canCreate ? { label: "New communication", onClick: () => setDialogOpen(true) } : undefined}
        />
      );
    }

    if (agencyScope && agencyVisible.length === 0) {
      return (
        <EmptyState
          icon={Megaphone}
          title="Nothing assigned to your agency yet"
          hint={`Communications reach this list through the campaign activities assigned to ${
            agencyScope.agencyName ?? "your agency"
          }, plus drafts you own. Neither exists yet — a client-side campaign manager assigns the activity.`}
        />
      );
    }

    if (scopeActive && scoped.length === 0) {
      return (
        <EmptyState
          icon={Megaphone}
          title="No communications in this scope"
          hint={`${agencyVisible.length} visible in total, but none rolls up to a campaign matching the current brand, business unit and region scope. Standalone communications never match an active scope.`}
          action={{ label: "Clear scope filters", onClick: clearScope }}
        />
      );
    }

    if (inType.length === 0) {
      return (
        <EmptyState
          icon={Megaphone}
          title={`No ${label.toLowerCase()} communications in this scope`}
          hint={`This tab shows only communications typed '${tabKey}'. The ${scoped.length} in scope are all of other types.`}
          action={{ label: "Show all types", onClick: () => setTab("all") }}
        />
      );
    }

    return (
      <EmptyState
        icon={Megaphone}
        title={
          originFilter === "proposed"
            ? "Nothing proposed awaiting review"
            : "Everything here was proposed by an agent"
        }
        hint={
          originFilter === "proposed"
            ? `All ${inType.length} communications in this view were either authored by a person or produced by an agent and since accepted. A row lands here when an agent drafts the content the communication sends and nobody has approved it yet.`
            : `All ${inType.length} communications in this view send agent-drafted content that is still awaiting review.`
        }
        action={{ label: "Show all origins", onClick: () => setOriginFilter("all") }}
      />
    );
  };

  const renderTable = (inTab: Communication[], tabKey: TabKey) => {
    const rows = inTab.filter(matchesStage);
    if (inTab.length === 0) return renderEmptyState(tabKey);
    if (rows.length === 0) {
      const stage = STAGES.find((s) => s.key === stageFilter);
      return (
        <EmptyState
          icon={Filter}
          title={`Nothing ${stage ? stage.label.toLowerCase() : "matching"} in this view`}
          hint={`${inTab.length} ${inTab.length === 1 ? "communication is" : "communications are"} listed here, and none is ${stage ? stage.statuses.join(", ").toLowerCase() : "in that stage"}.`}
          action={{ label: "Show every stage", onClick: () => setStageFilter("all") }}
        />
      );
    }
    if (view === "schedule") {
      return (
        <SendSchedule
          communications={rows}
          executions={db.channelExecutions}
          subjectFor={subjectFor}
          audienceName={audienceName}
          channelName={channelName}
        />
      );
    }
    return (
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Subject</TableHead>
                <TableHead className="w-24">Type</TableHead>
                <TableHead className="w-64">Status</TableHead>
                <TableHead className="w-32">Classification</TableHead>
                <TableHead className="w-44">Audience</TableHead>
                <TableHead className="w-40">Owner</TableHead>
                <TableHead className="w-32">Scheduled</TableHead>
                <TableHead className="w-24 text-right">Channels</TableHead>
                <TableHead className="w-10">
                  <span className="sr-only">Open</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((c) => {
                const masked = subjectFor(c) === MASKED_SUBJECT && c.classification === "Restricted";
                const origin = commOrigin(db, c);
                return (
                  <TableRow key={c.id} className={proposedRowClass(origin.origin)}>
                    <TableCell>
                      <div className="flex items-start gap-3">
                        <DesignThumb
                          format={thumbFormat(c.id)}
                          seed={c.id}
                          label={subjectFor(c)}
                          className="hidden w-14 shrink-0 sm:block"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            {/* A real link, not a click handler on the row: it is
                                keyboard reachable, cmd-click opens the record in a
                                new tab, and the URL can be shared. A masked row
                                still links — the page masks it the same way. */}
                            {/* COMM-010: a long subject is clamped to two lines; the full subject shows on hover. */}
                            <Link
                              to={`/communications/${c.id}`}
                              title={subjectFor(c)}
                              className={cn(
                                "line-clamp-2 break-words text-left font-medium hover:underline",
                                masked ? "italic text-muted-foreground" : "text-info",
                              )}
                            >
                              {subjectFor(c)}
                            </Link>
                            <OriginChip info={origin} />
                          </div>
                          <div className="mt-0.5 font-mono text-xs text-muted-foreground">{c.id}</div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <CommsTypeChip commsType={c.commsType} />
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={c.status} />
                      <BlockerLine
                        blocker={blockerFor(db, "Communication", c.id, c.status)}
                        className="mt-1 flex max-w-[15rem]"
                      />
                    </TableCell>
                    <TableCell>
                      <ClassificationChip classification={c.classification} />
                    </TableCell>
                    <TableCell className="text-sm">{audienceName(c.audienceId)}</TableCell>
                    <TableCell className="text-sm">
                      {ownerName(c.ownerStakeholderId)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm tabular-nums">
                      {c.scheduledAt ? fmtDate(c.scheduledAt) : "—"}
                    </TableCell>
                    <TableCell className="text-right text-sm tabular-nums">
                      {channelCount(c.id)}
                    </TableCell>
                    <TableCell className="pl-0">
                      <Link
                        to={`/communications/${c.id}`}
                        aria-label={`Open ${subjectFor(c)}`}
                        className="inline-flex rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <ChevronRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <p className="border-t px-4 py-2 text-xs text-muted-foreground tabular-nums">
            Showing {rows.length} of {inTab.length}
          </p>
        </CardContent>
      </Card>
    );
  };

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Communications"
        description="Planned and in-flight communications across every channel"
        actions={
          <>
            {/* COMM-003: the counter opens the proposed rows, for the roles that review them; others do not see it. */}
            {proposedInScope > 0 && canReview && (
              <button
                type="button"
                onClick={() => {
                  setOriginFilter("proposed");
                  setStageFilter("all");
                }}
                className="inline-flex items-center gap-1 rounded-full border border-info/20 bg-info/10 px-2 py-0.5 text-xs font-medium text-info hover:underline"
              >
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                {proposedInScope} proposed awaiting review
              </button>
            )}
            {canCreate && (
              <Button onClick={() => setDialogOpen(true)}>
                <MailPlus className="mr-1.5 h-4 w-4" />
                New communication
              </Button>
            )}
          </>
        }
      />

      {agencyScope && (
        <p className="text-xs text-muted-foreground">
          Showing records assigned to {agencyScope.agencyName ?? "your agency"}
        </p>
      )}

      <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList>
            {TABS.map((t) => (
              <TabsTrigger key={t.key} value={t.key}>
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedToggle
              label="Communications view"
              options={VIEW_OPTIONS}
              value={view}
              onChange={(next) => setView(next)}
            />
            {/*
              The origin filter appears once the list actually holds an
              agent-proposed row. Origin is real provenance, so before that the
              filter could only ever return the same list.
            */}
            {proposedInScope > 0 && (
              <Select
                value={originFilter}
                onValueChange={(v) => setOriginFilter(v as OriginFilter)}
              >
                <SelectTrigger className="w-44" aria-label="Origin">
                  <SelectValue placeholder="Origin" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All origins</SelectItem>
                  <SelectItem value="proposed">Proposed</SelectItem>
                  {/* The complement of proposed, so it also holds agent-produced
                      rows a person has since accepted — those keep the sparkle
                      marker, and "Authored" alone read as a contradiction. */}
                  <SelectItem value="authored">Authored or accepted</SelectItem>
                </SelectContent>
              </Select>
            )}
          </div>
        </div>
        {tabRows.length > 0 && (
          <StatusFilterCards
            label="Filter communications by stage"
            className="mt-4"
            options={stageOptions}
            value={stageFilter}
            onChange={(next) => setStageFilter(next)}
          />
        )}
        {TABS.map((t) => (
          <TabsContent key={t.key} value={t.key} className="mt-4">
            {renderTable(rowsForTab(t.key), t.key)}
          </TabsContent>
        ))}
      </Tabs>

      {dialogOpen && (
        <NewCommunicationDialog
          db={db}
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          ownerName={stakeholder?.name ?? currentUser.name}
          role={role}
          scopeBrandId={brandId}
          onCreate={createDraft}
        />
      )}
    </div>
  );
}
