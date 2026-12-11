import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  CalendarRange,
  ChevronDown,
  ChevronRight,
  Lightbulb,
  ListChecks,
  Megaphone,
  Pencil,
  Send,
  Target,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { getSeedDB } from "@/data/seed";
import { useLiveDB, useHeldCollection } from "@/data/useLiveDB";
import { useCollection } from "@/store/DataStore";
import { GATE_COLLECTION, NO_GATE_DECISIONS, launchGateBlock, type GateDecision } from "@/data/enterprise/stageGates";
import {
  campaignAgencies,
  campaignCommunications,
  campaignHealth,
  campaignKpiIds,
  campaignSpend,
  campaignTeam,
  kpiAttainment,
} from "@/data/selectors";
import { DEMO_NOW_ISO, TODAY } from "@/data/selectors/campaignSelectors";
import { blockerFor, blockerSummary } from "@/data/selectors/blockerSelectors";
import { originOf } from "@/data/selectors/originSelectors";
import type {
  Approval,
  Campaign,
  CampaignStatus,
  CampaignType,
  Classification,
  Notification,
  SeedDB,
  Stakeholder,
  WorkflowStage,
} from "@/data/types";
import { CampaignProductCard } from "@/components/marcomm/CampaignProductCard";
import { CampaignAssetWarnings } from "@/components/marcomm/CampaignAssetWarnings";
import { campaignKpiMeasures, getEnterpriseDB, needsProductLink, type CampaignProductLink, type FocusArea } from "@/data/enterprise";
import {
  BUDGET_RECONCILE_HREF,
  EXECUTION_COLLECTIONS,
  closeOutState,
  focusAreaMissing,
  getExecutionSeed,
  isClosedStatus,
  reviewFormHref,
  type ExecutionRecord,
} from "@/data/enterprise/execution";
import { LEARNING_COLLECTIONS, getLearningSeed, type LearningReview } from "@/data/enterprise/learning";
import { getPlanningSeed, type PlanLine, type PlanningSettings } from "@/data/enterprise/planning";
import { canReachPath, canSeeNav, useRole, type AppRole } from "@/lib/rbac";
import { recordHref } from "@/lib/recordRoute";
import { withOrgRights } from "@/lib/orgRoles";
import { useScope } from "@/lib/scope";
import { CAMPAIGN_OWNER_ROLE } from "@/lib/campaignCreate";
import {
  campaignChangeRefusal,
  campaignCloseRefusal,
  campaignClosedNotices,
  campaignEditedNotice,
  campaignMovedNotice,
  changedCampaignFields,
  earlyCloseQuestion,
  statusNeedsReason,
  approvalAskNotice,
  campaignBudgetProblem,
  cancelNeedsApproval,
  cancellationRequest,
  decideCampaignChange,
  decideCancellation,
  pendingChangeLine,
  splitCampaignEdit,
  type CampaignActor,
} from "@/lib/campaignChange";
import { amountFieldLabel, amountProblem, isRealIsoDate } from "@/lib/approvalLimits";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { routablePeople } from "@/data/enterprise/access";
import { ADTECH_COLLECTIONS, getAdtechSeed, type MediaLine } from "@/data/enterprise/adtech";
import { reasonProblem } from "@/lib/decisionConfirm";
import { canSeeField } from "@/data/enterprise/accessMasking";
import { agencyScopeForRole, type AgencyScope } from "@/lib/agencyScope";
import { lifecycleStageFor } from "@/lib/lifecycle";
import { cn } from "@/lib/utils";
import { fmtCurrency, fmtDate, fmtPct, fmtUnitMoney, plural } from "@/lib/format";
import { currencySymbol, isMoneyUnit } from "@/lib/money";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { LifecycleStepper } from "@/components/marcomm/LifecycleStepper";
import { BlockerLine } from "@/components/marcomm/BlockerLine";
import { RecordAuditTrail } from "@/components/marcomm/RecordAuditTrail";
import { OriginChip } from "@/components/marcomm/OriginChip";
import { proposedRowClass } from "@/components/marcomm/proposedRowClass";
import { RelationshipChips } from "@/components/marcomm/RelationshipChips";
import { ActivitySheet } from "@/components/campaigns/ActivitySheet";
import { subjectFor } from "@/lib/restricted";
import { ActivityTimeline } from "@/components/campaigns/ActivityTimeline";
import { CampaignApprovalRoute } from "@/components/campaigns/CampaignApprovalRoute";
import { useCancelledRelease } from "@/components/finance/useCancelledRelease";
import { RELEASE_PENDING_LABEL } from "@/data/enterprise/finance";
import { goLiveRequestNotice } from "@/data/enterprise/approvalGov";
import { openBriefSignOffs } from "@/data/enterprise/decisionContext";
import { CardHead } from "@/components/campaigns/CardHead";
import { RequiredMark } from "@/components/campaigns/RequiredMark";
import { contentFormat } from "@/components/content/contentFormats";
import { CountChip } from "@/components/platform/CountChip";
import { DesignThumb } from "@/components/platform/DesignPreview";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import {
  CLASSIFICATION_REQUIRED,
  NEW_CAMPAIGN_CLASSIFICATIONS,
  brandMarketIds,
  campaignKpiOptions,
  campaignOwnerOptions,
  campaignStatusToastId,
  campaignTypeLabel,
  defaultCampaignOwner,
} from "@/lib/campaignForm";
import { useRestrictedRedactor } from "@/lib/useRestrictedRedactor";
import { outsideScopeSentence, useOutsideScope } from "@/data/useOutsideScope";
import { useBudgetBook } from "@/components/finance/useBudgetBook";
import { campaignBurn } from "@/data/enterprise/budgetBook";
import { freezeRefusal } from "@/lib/crisisFreeze";
import {
  allowedTransitions,
  GO_LIVE_STAGE_LABEL,
  transitionBlockReason,
  campaignTransitionPatch,
  campaignApprovalRoute,
  validateCampaignDraft,
  campaignDraftFields,
  draftFromCampaign,
  type CampaignDraft,
} from "@/lib/campaignRules";

const CAMPAIGN_TYPES: CampaignType[] = [
  "product-launch",
  "seasonal",
  "always-on",
  "internal",
  "thought-leadership",
];


/**
 * The field set shared by "New campaign" (list) and "Edit campaign" (detail).
 *
 * One component rather than two similar forms: the create and edit paths must
 * offer exactly the same fields, or a campaign gains a property at birth that
 * can never be corrected — which is the shape of the defect this work exists
 * to fix (`kpiIds: []` written by the promote flow, uneditable ever after).
 * Status is deliberately absent: it moves only through the transition menu,
 * where the legality map applies.
 */
export function CampaignFormFields({
  db,
  draft,
  onChange,
  idPrefix,
  budgetFixed,
  userId,
}: {
  db: SeedDB;
  draft: CampaignDraft;
  onChange: (next: CampaignDraft) => void;
  /** Distinguishes label/input ids when both dialogs exist in one tree. */
  idPrefix: string;
  /** WF-001 (PLAN-012): a campaign made from a funded plan line keeps the funded amount, shown here. */
  budgetFixed?: string;
  /** CAMP-002: the signed-in person, the default owner when they may own the brand's campaign. */
  userId?: string;
}) {
  const set = <K extends keyof CampaignDraft>(key: K, value: CampaignDraft[K]): void =>
    onChange({ ...draft, [key]: value });

  /* CAMP-001, CAMP-002: the brand decides the markets and the owners offered. What the
     record already holds stays listed, so an edit never silently drops it. */
  const markets = brandMarketIds(db.campaigns, draft.brandId);
  const regionOptions = db.regions.filter((r) => markets === null || markets.includes(r.id) || draft.regionIds.includes(r.id));
  const ownersFor = (brandId: string) => campaignOwnerOptions(db.stakeholders, brandId);
  const owners = ownersFor(draft.brandId);
  const current = db.stakeholders.find((s) => s.id === draft.ownerStakeholderId);
  const ownerOptions = current && !owners.some((o) => o.id === current.id) ? [...owners, current] : owners;
  /* SCORE-005: only seed KPIs that report a Scorecard dictionary measure, named with it. */
  const kpiMeasures = campaignKpiMeasures(draft.brandId);
  const kpiOptions = campaignKpiOptions(db.kpis, draft.brandId, db.campaigns, db.strategies, draft.kpiIds, kpiMeasures);
  const classificationOptions =
    draft.classification && !NEW_CAMPAIGN_CLASSIFICATIONS.includes(draft.classification)
      ? [...NEW_CAMPAIGN_CLASSIFICATIONS, draft.classification]
      : NEW_CAMPAIGN_CLASSIFICATIONS;
  const setBrand = (brandId: string): void => {
    const nextOwners = ownersFor(brandId);
    const nextMarkets = brandMarketIds(db.campaigns, brandId);
    onChange({
      ...draft,
      brandId,
      regionIds: nextMarkets === null ? draft.regionIds : draft.regionIds.filter((id) => nextMarkets.includes(id)),
      kpiIds: campaignKpiOptions(db.kpis, brandId, db.campaigns, db.strategies, [], campaignKpiMeasures(brandId)).map((k) => k.id).filter((id) => draft.kpiIds.includes(id)),
      ownerStakeholderId: nextOwners.some((o) => o.id === draft.ownerStakeholderId)
        ? draft.ownerStakeholderId
        : defaultCampaignOwner(nextOwners, userId),
    });
  };

  const toggleId = (key: "regionIds" | "kpiIds", id: string, on: boolean): void =>
    set(
      key,
      on ? [...draft[key], id] : draft[key].filter((existing) => existing !== id),
    );

  return (
    <div className="space-y-4 py-1">
      <div className="space-y-1.5">
        <div className="flex items-center gap-1">
          <Label htmlFor={`${idPrefix}-name`}>Name</Label>
          <RequiredMark />
        </div>
        <Input
          id={`${idPrefix}-name`}
          value={draft.name}
          placeholder="e.g. Volt5 launch — EMEA"
          aria-required="true"
          onChange={(e) => set("name", e.target.value)}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label>Type</Label>
          <Select
            value={draft.campaignType}
            onValueChange={(v) => set("campaignType", v as CampaignType)}
          >
            <SelectTrigger aria-label="Type">
              <SelectValue placeholder="Type" />
            </SelectTrigger>
            <SelectContent>
              {CAMPAIGN_TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {campaignTypeLabel(t)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <Label>Classification</Label>
            <RequiredMark />
          </div>
          <Select
            value={draft.classification || undefined}
            onValueChange={(v) => set("classification", v as Classification)}
          >
            <SelectTrigger aria-label="Classification" aria-required="true">
              <SelectValue placeholder="Choose Public or Internal" />
            </SelectTrigger>
            <SelectContent>
              {classificationOptions.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <Label>Brand</Label>
            <RequiredMark />
          </div>
          <Select value={draft.brandId} onValueChange={setBrand}>
            <SelectTrigger aria-label="Brand" aria-required="true">
              <SelectValue placeholder="Brand" />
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
          <div className="flex items-center gap-1">
            <Label>Business unit</Label>
            <RequiredMark />
          </div>
          <Select
            value={draft.businessUnitId}
            onValueChange={(v) => set("businessUnitId", v)}
          >
            <SelectTrigger aria-label="Business unit" aria-required="true">
              <SelectValue placeholder="Business unit" />
            </SelectTrigger>
            <SelectContent>
              {db.businessUnits.map((b) => (
                <SelectItem key={b.id} value={b.id}>
                  {b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center gap-1">
          <Label>Regions</Label>
          <RequiredMark />
          <span className="text-xs text-muted-foreground">At least one</span>
        </div>
        <div className="max-h-28 space-y-1.5 overflow-y-auto rounded-md border p-2">
          {regionOptions.map((r) => (
            <label key={r.id} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={draft.regionIds.includes(r.id)}
                onCheckedChange={(checked) =>
                  toggleId("regionIds", r.id, checked === true)
                }
              />
              <span>
                {r.code} — {r.name}
              </span>
            </label>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <Label htmlFor={`${idPrefix}-start`}>Start date</Label>
            <RequiredMark />
          </div>
          <Input
            id={`${idPrefix}-start`}
            type="date"
            value={draft.startDate}
            aria-required="true"
            onChange={(e) => set("startDate", e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <Label htmlFor={`${idPrefix}-end`}>End date</Label>
            <RequiredMark />
          </div>
          <Input
            id={`${idPrefix}-end`}
            type="date"
            value={draft.endDate}
            // The picker cannot offer a day the form would then reject.
            min={draft.startDate || undefined}
            aria-required="true"
            onChange={(e) => set("endDate", e.target.value)}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          {/* Typed and shown in the company's display currency; saved as held (USD). */}
          <Label htmlFor={`${idPrefix}-budget`}>{amountFieldLabel("Budget allocation")}</Label>
          <Input
            id={`${idPrefix}-budget`}
            inputMode="numeric"
            value={budgetFixed ?? draft.budget}
            readOnly={budgetFixed !== undefined}
            aria-describedby={`${idPrefix}-budget-hint`}
            onChange={(e) => set("budget", e.target.value)}
          />
          <p id={`${idPrefix}-budget-hint`} className="text-xs text-muted-foreground">
            {budgetFixed !== undefined ? "Fixed at the funded amount of the plan line." : `A whole amount of 0 or more, in ${currencySymbol()}.`}
          </p>
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <Label>Owner</Label>
            <RequiredMark />
          </div>
          <Select
            value={draft.ownerStakeholderId}
            onValueChange={(v) => set("ownerStakeholderId", v)}
          >
            <SelectTrigger aria-label="Owner" aria-required="true">
              <SelectValue placeholder="Owner" />
            </SelectTrigger>
            <SelectContent>
              {ownerOptions.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name} — {s.role}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label>KPIs</Label>
        {/* The reason this field exists: the promote-from-idea flow writes
            `kpiIds: []`, and until now nothing could ever attach one — the
            campaign was measurable by nobody for the rest of its life. */}
        <div className="max-h-28 space-y-1.5 overflow-y-auto rounded-md border p-2">
          {kpiOptions.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No KPIs defined in this dataset.
            </p>
          ) : (
            kpiOptions.map((k) => (
              <label key={k.id} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={draft.kpiIds.includes(k.id)}
                  onCheckedChange={(checked) => toggleId("kpiIds", k.id, checked === true)}
                />
                <span className="truncate">
                  {k.name} <span className="text-muted-foreground">· {kpiMeasures?.get(k.id) ?? k.tier}</span>
                </span>
              </label>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

/** The Activities card as a grid, or the same activities on a calendar axis. */
type ActivityLayout = "list" | "timeline";

const ACTIVITY_LAYOUT_OPTIONS = [
  { value: "list", label: "List" },
  { value: "timeline", label: "Timeline" },
] as const;

/** Whole class strings, so Tailwind can see each one: the tile row is as wide as it has tiles. */
const TILE_COLUMNS: Record<number, string> = {
  2: "lg:grid-cols-2",
  3: "lg:grid-cols-3",
  4: "lg:grid-cols-4",
};

/** Validation errors, rendered the same way in both dialogs. */
export function DraftErrors({ errors }: { errors: string[] }) {
  if (errors.length === 0) return null;
  return (
    <ul className="space-y-1 rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">
      {errors.map((e) => (
        <li key={e}>{e}</li>
      ))}
    </ul>
  );
}

export default function CampaignDetail() {
  const { id } = useParams<{ id: string }>();
  const db = useLiveDB();
  const { role, userId, currentUser } = useRole();
  /* CAMP-010: the brands this person holds decide whether a Brand Manager changes this campaign. */
  const { permitted, limited } = useScope();
  const redact = useRestrictedRedactor();
  // Agency users are hard-scoped to their agency's assigned campaigns and have
  // no budget or KPI visibility (blueprint).
  const agencyScope = agencyScopeForRole(db, role);
  /* FR-X4.04. A budget line is for the roles the rule names, as well as being kept from agencies. */
  const budgetHidden = agencyScope !== null || !canSeeField(role, "budget.line");

  /* Write handle on the same collection id the read side overlays
     (`useLiveDB` registers "campaigns"), so an edit made here is the record
     every other surface renders a moment later. Hooks run before the
     not-found early return below, which is why they sit up here. */
  const campaignsCol = useHeldCollection<Campaign>("campaigns", getSeedDB().campaigns);
  /* Submitting for approval has to CREATE the approval — see
     `campaignApprovalRoute` for why the lifecycle is otherwise a dead end. */
  const approvalsCol = useHeldCollection<Approval>("approvals", getSeedDB().approvals);
  /* CAMP-010, EXEC-013: a change by anyone but the owner reaches the owner's bell. */
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  /* Report R41: the idea's stage gate decides whether a launch campaign can be Planned. */
  const gateDecisions = useCollection<GateDecision>(GATE_COLLECTION, NO_GATE_DECISIONS);
  const productLinks = useHeldCollection<CampaignProductLink>(
    "campaignProducts",
    getEnterpriseDB().campaignProducts,
  ).records;
  /* FR-7.1.01 and FR-7.1.05 gate the transitions below, off the same live records
     the execution page and the planning and learning pages write. */
  const planning = getPlanningSeed();
  const executionRecords = useHeldCollection<ExecutionRecord>(EXECUTION_COLLECTIONS.records, getExecutionSeed().records).records;
  const focusAreas = useHeldCollection<FocusArea>("strategy.focusAreas", getEnterpriseDB().focusAreas).records;
  const reviews = useHeldCollection<LearningReview>(LEARNING_COLLECTIONS.reviews, getLearningSeed().reviews).records;
  const planLines = useHeldCollection<PlanLine>("planning.planLines", planning.planLines).records;
  const planningSettings = useHeldCollection<PlanningSettings>("planning.settings", planning.settings).records;
  /* FIN-010: cancelling proposes releasing the unspent budget, and tells finance. */
  const cancelledRelease = useCancelledRelease();
  /* Report R28: a cancelled campaign's media lines stop. */
  const mediaLines = useHeldCollection<MediaLine>(ADTECH_COLLECTIONS.lines, getAdtechSeed().lines);
  const [pendingDecision, setPendingDecision] = useState<{ kind: "change" | "cancel"; decision: "Approved" | "Rejected" } | null>(null);
  /* XC-007: committed money and burn come from the one budget book. */
  const { book: budgetBook } = useBudgetBook();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<CampaignDraft | null>(null);
  const [pendingStatus, setPendingStatus] = useState<CampaignStatus | null>(null);
  /* XC-004: pausing, cancelling and closing early carry a reason the owner is sent. */
  const [statusReason, setStatusReason] = useState("");
  const [statusReasonError, setStatusReasonError] = useState<string | null>(null);
  /* View state only. The opened activity's id outlives the open flag, so the
     sheet keeps its content while it slides shut instead of emptying first. */
  const [activityLayout, setActivityLayout] = useState<ActivityLayout>("list");
  const [openActivityId, setOpenActivityId] = useState<string | null>(null);
  const [activityOpen, setActivityOpen] = useState(false);

  const campaign = db.campaigns.find((c) => c.id === id);
  /* XC-003: a campaign outside the reader's brands and regions is not "missing". */
  const outside = useOutsideScope("campaigns", id);

  if (!campaign || (agencyScope && !agencyScope.campaignIds.has(campaign.id))) {
    // Two different preconditions produce this screen: the record does not
    // exist, or it exists and is not assigned to the agency. Say which.
    const outOfAgencyScope = campaign !== undefined;
    return (
      <div className="p-6">
        <EmptyState
          icon={Megaphone}
          title={outOfAgencyScope || outside ? "Campaign not available" : "Campaign not found"}
          hint={
            outside && !outOfAgencyScope
              ? outsideScopeSentence("campaign", outside)
              : outOfAgencyScope
              ? `This campaign is not assigned to ${
                  agencyScope?.agencyName ?? "your agency"
                }. Access follows activity assignment — you see a campaign once one of its activities is assigned to you.`
              : `No campaign with id '${id ?? ""}' exists in the database.`
          }
          actionSlot={
            <Button asChild size="sm" variant="outline">
              <Link to="/campaigns">Back to campaigns</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const brand = db.brands.find((b) => b.id === campaign.brandId);
  const bu = db.businessUnits.find((b) => b.id === campaign.businessUnitId);
  const regions = campaign.regionIds
    .map((rid) => db.regions.find((r) => r.id === rid)?.code ?? rid)
    .join(", ");
  const owner = db.stakeholders.find((s) => s.id === campaign.ownerStakeholderId);

  const activities = db.campaignActivities
    .filter((a) => a.campaignId === campaign.id)
    .slice()
    .sort((a, b) => a.startDate.localeCompare(b.startDate, DEFAULT_LOCALE));
  const spend = campaignSpend(db, campaign.id);

  /* XC-007: committed money has one definition across the app: the purchase orders and
     media bookings on the campaign's finance line (the SAP extract's commitments), the same
     figure /budget, /finance and the Command center at-risk card show. Burn is that over
     the line as it stands after applied moves. A campaign with no finance line (no plan
     line yet) keeps the schedule-paced activity spend `campaignHealth` measures. */
  const health = campaignHealth(db, campaign.id);
  const bookBurn = campaignBurn(budgetBook, campaign.id);
  const allocation = bookBurn?.allocation ?? campaign.budgetAllocation;
  const burnFraction = bookBurn?.burn ?? health?.budgetBurn ?? 0;
  const burnPct = burnFraction * 100;
  const committed = bookBurn?.committed ?? burnFraction * campaign.budgetAllocation;
  const burnBasis = bookBurn
    ? "Purchase orders plus media bookings on the campaign's finance line, over its allocation after applied moves."
    : "Completed activities in full plus in-progress activities prorated by elapsed schedule, over the campaign allocation.";
  // Variance is measured against what has been ALLOCATED to activities, not
  // against burn — a different base from the bar below it, so it says so.
  const variance = campaign.budgetAllocation - spend;

  const team = campaignTeam(db, campaign.id);
  const agencies = campaignAgencies(db, campaign.id);
  const communications = campaignCommunications(db, campaign.id);

  /* Both directions of the campaign↔KPI relation. Reading `campaign.kpiIds`
     alone hid every KPI that names this campaign instead of being named by it —
     on CMP-009 that meant one row reading "Actual — · No data" while the four
     measured KPIs, and the "5 KPIs" chip in the header, went unexplained. */
  const kpiRows = campaignKpiIds(db, campaign.id)
    .map((kpiId) => {
      const kpi = db.kpis.find((k) => k.id === kpiId);
      return kpi ? { kpi, attainment: kpiAttainment(db, kpiId, campaign.id) } : null;
    })
    .filter((row): row is NonNullable<typeof row> => row !== null);

  const briefs = db.briefs.filter((b) => b.campaignId === campaign.id);
  const contents = db.contents.filter((c) => c.campaignId === campaign.id);

  const campaignBlocker = blockerFor(db, "Campaign", campaign.id, campaign.status);

  /* ------------------------------------------------------------------ */
  /* Authoring                                                           */
  /* ------------------------------------------------------------------ */

  /* CAMP-010: the role-level gate, then this campaign's own: its owner, the CMO, the
     Campaign Manager, or the Brand Manager on a brand they hold. EXEC-013: closing is
     the owner's and the CMO's. */
  const ownerName = owner?.name ?? campaign.ownerStakeholderId;
  const actor: CampaignActor = {
    id: userId,
    role,
    name: currentUser.name,
    brandIds: limited ? permitted.brands.map((b) => b.id) : null,
    agencyScope,
  };
  const changeRefusal = campaignChangeRefusal(actor, campaign, ownerName);
  const closeRefusal = campaignCloseRefusal(actor, campaign, ownerName);
  const canAuthor = changeRefusal === null;

  /* Whether an approval is open is not a second opinion — it is read off the
     same `blockerFor` call the header already renders, which only returns an
     `approvalId` for a *pending* approval. One definition, so the reason the
     transition menu gives can never contradict the blocker line above it. */
  const hasPendingApproval = campaignBlocker?.approvalId !== undefined;

  const approvalRoute = campaignApprovalRoute(db, campaign);

  /* The approval route card draws the campaign's own workflow, and only from
     approvals raised against this campaign at one of that workflow's stages.
     An approval at a stage of some other workflow has no step to sit on. */
  const workflow = db.workflows.find((w) => w.id === campaign.workflowId);
  const workflowStages = db.workflowStages
    .filter((s) => s.workflowId === campaign.workflowId)
    .slice()
    .sort((a, b) => a.order - b.order);
  const routeApprovals = db.approvals.filter(
    (a) =>
      a.subjectEntity === "Campaign" &&
      a.subjectId === campaign.id &&
      workflowStages.some((s) => s.id === a.workflowStageId),
  );

  const closeOut = closeOutState(campaign.id, {
    reviews,
    lines: planLines,
    extract: planning.sapExtract,
    tolerancePct: planningSettings[0]?.tolerancePct ?? 0,
  });
  const noFocusArea = focusAreaMissing(campaign.id, executionRecords, focusAreas);

  const guardInput = {
    startDate: campaign.startDate,
    endDate: campaign.endDate,
    hasPendingApproval,
    approvalRouteAvailable: approvalRoute !== null,
    productLinkMissing: needsProductLink(campaign, productLinks),
    focusAreaMissing: noFocusArea,
    closeOutBlocked: closeOut.blocked,
    kpiMissing: campaignKpiIds(db, campaign.id).length === 0,
    openBriefSignOffId: openBriefSignOffs(campaign.id, db)[0]?.id,
    /* R07: the one freeze rule, read against the live incidents. */
    crisisFreeze: freezeRefusal(
      db.crisisIncidents,
      { brandId: campaign.brandId, regionIds: campaign.regionIds, texts: [campaign.name] },
      campaign.id,
    ),
    launchGateBlocked: launchGateBlock(campaign, db.ideas, gateDecisions.records),
  };

  /* Closing cannot be undone, so it waits on the owner (EXEC-013), on this page as on
     the execution close-out. */
  const statusBlockReason = (to: CampaignStatus): string | null =>
    transitionBlockReason(campaign.status, to, guardInput) ?? (to === "Completed" ? closeRefusal : null);

  const transitionOptions = allowedTransitions(campaign.status).map((to) => ({
    to,
    blockedReason: statusBlockReason(to),
  }));

  const askStatus = (to: CampaignStatus | null): void => {
    setStatusReason("");
    setStatusReasonError(null);
    setPendingStatus(to);
  };
  const pendingNeedsReason = pendingStatus !== null && statusNeedsReason(campaign, pendingStatus, TODAY);
  const campaignManager = db.stakeholders.find((s) => s.role === CAMPAIGN_OWNER_ROLE);
  /* Who the reason reaches: the owner, and on a close the Campaign Manager too. */
  const reasonRecipients = [
    ...new Map(
      [owner, pendingStatus === "Completed" ? campaignManager : undefined]
        .filter((s): s is Stakeholder => s !== undefined && s.id !== userId)
        .map((s) => [s.id, s.name]),
    ).values(),
  ];

  /**
   * What the confirmation tells the user will happen — every consequence is
   * read off the record, not asserted. A transition that quietly restates
   * spend or closes a window is the kind of mutation this app has been
   * criticised for depicting rather than performing.
   */
  const transitionConsequences = (to: CampaignStatus): string[] => {
    const lines = [`Lifecycle stage moves to ${lifecycleStageFor("Campaign", to) ?? "—"}.`];
    if (to === "In Approval" && approvalRoute) {
      lines.push(
        `An approval is raised at the ${GO_LIVE_STAGE_LABEL} stage for ${approvalRoute.approver.name}, due in ${approvalRoute.stage.slaHours} hours. Only that decision can move this campaign to Approved.`,
      );
    }
    if (to === "Completed" && campaign.endDate > TODAY) {
      lines.push(
        `The end date moves from ${fmtDate(campaign.endDate)} to ${fmtDate(
          TODAY,
        )} — completing today closes the window, so schedule progress and budget burn agree with the status.`,
      );
    }
    if (to === "Live" || to === "Paused") {
      lines.push(
        `Committed spend keeps deriving from this campaign's ${plural(
          activities.length,
          "activity",
          "activities",
        )}; nothing on the budget is rewritten.`,
      );
    }
    if (to === "Archived") {
      lines.push("Archived is terminal — the record cannot be reopened from here.");
    }
    if (to === "Cancelled") {
      lines.push("Cancelling leaves activities, briefs and content as they are.");
      /* FIN-010: the approved budget it has not spent is offered back to the pool. */
      for (const proposed of cancelledRelease.proposedFor(campaign)) {
        lines.push(
          `Release ${proposed.text} to the pool: budget line ${proposed.line.name} reads "${RELEASE_PENDING_LABEL}" until finance decides, and the Finance Analyst is told.`,
        );
      }
    }
    return lines;
  };

  const applyTransition = (to: CampaignStatus): void => {
    // Re-checked at the call site, not just at render: the menu is built from
    // the same guard, but a stale menu (an approval decided in another tab)
    // must not be able to write an illegal status.
    const reason = changeRefusal ?? statusBlockReason(to);
    if (reason) {
      toast.error(`Cannot move ${campaign.id} to ${to}`, { id: campaignStatusToastId(campaign.id), description: reason });
      askStatus(null);
      return;
    }
    const why = statusReason.trim();
    const problem = reasonProblem(why, statusNeedsReason(campaign, to, TODAY));
    if (problem) {
      setStatusReasonError(problem);
      return;
    }
    /* Report R28: cancelling running, funded work waits for approval and a spend close-out. */
    if (to === "Cancelled" && cancelNeedsApproval(campaign)) {
      const request = cancellationRequest(actor, why, DEMO_NOW_ISO);
      if (typeof request === "string") {
        setStatusReasonError(request);
        return;
      }
      campaignsCol.updateIn(campaign.id, { pendingCancellation: request, updatedAt: DEMO_NOW_ISO });
      const approver = approverFor(request.approverRole);
      if (approver) {
        notifications.createIn(approvalAskNotice({
          kind: "CXL", campaign, recipientId: approver.id, at: DEMO_NOW_ISO, seq: notifications.records.length,
          message: `${actor.name} asks you to approve cancelling ${campaign.name} (${campaign.id}), which is ${campaign.status} with ${fmtCurrency(committed)} committed: ${why}`,
        }));
      }
      askStatus(null);
      toast.info(`Cancellation of ${campaign.id} sent for approval`, {
        id: campaignStatusToastId(campaign.id),
        description: `${campaign.name} stays ${campaign.status} until ${approver?.name ?? "the approver"} decides; then its spend is closed out and its media lines stop.`,
      });
      return;
    }
    const patch = campaignTransitionPatch(campaign, to);
    campaignsCol.updateIn(campaign.id, patch);
    if (to === "Cancelled") {
      cancelledRelease.notify(campaign, userId);
      stopMedia("Campaign cancelled");
    }

    /* CAMP-010: the owner hears of a move anyone else makes. EXEC-013: a close tells the
       owner and the Campaign Manager. */
    const seq = notifications.records.length;
    const notices =
      to === "Completed"
        ? campaignClosedNotices({
            campaign,
            actor,
            reason: why,
            campaignManagerId: campaignManager?.id,
            today: TODAY,
            at: DEMO_NOW_ISO,
            seq,
          })
        : [
            campaignMovedNotice({ campaign, from: campaign.status, to, actor, reason: why, at: DEMO_NOW_ISO, seq }),
          ].filter((n): n is Notification => n !== null);
    for (const n of notices) notifications.createIn(n);

    /* Submitting raises the real approval record, so the campaign appears in
       the approvals inbox, the blocker line resolves to it, and the Approved
       status is written by the decision rather than asserted here. */
    let raisedApprovalId: string | null = null;
    if (to === "In Approval" && approvalRoute) {
      raisedApprovalId = approvalsCol.createIn(
        {
          subjectEntity: "Campaign",
          subjectId: campaign.id,
          workflowStageId: approvalRoute.stage.id,
          approverStakeholderId: approvalRoute.approver.id,
          status: "Requested",
          // SLA is measured from the pinned demo clock, the same instant
          // blockerSelectors compares against — a wall-clock stamp here would
          // make every new approval read as breached or as negative-aged.
          slaDueAt: new Date(
            Date.parse(DEMO_NOW_ISO) + approvalRoute.stage.slaHours * 3_600_000,
          ).toISOString(),
          createdAt: DEMO_NOW_ISO,
          updatedAt: DEMO_NOW_ISO,
        },
        "APR-",
      );
      /* WF-002 step 11: the approver hears of it, with the due date. */
      if (raisedApprovalId) {
        notifications.createIn(
          goLiveRequestNotice({
            approvalId: raisedApprovalId,
            campaign,
            approverId: approvalRoute.approver.id,
            dueAt: new Date(Date.parse(DEMO_NOW_ISO) + approvalRoute.stage.slaHours * 3_600_000).toISOString(),
            at: DEMO_NOW_ISO,
          }),
        );
      }
    }

    askStatus(null);
    /* CAMP-008: one status toast per campaign; a new status replaces the last one. */
    toast.success(`${campaign.name} is now ${to}`, {
      id: campaignStatusToastId(campaign.id),
      description:
        raisedApprovalId !== null
          ? `${campaign.id} · ${raisedApprovalId} raised for ${approvalRoute?.approver.name ?? "the approver"}`
          : patch.endDate !== undefined
            ? `${campaign.id} · end date closed at ${fmtDate(patch.endDate)}`
            : `${campaign.id} · was ${campaign.status}`,
    });
  };

  /** The person who holds a decision role, the narrowest holder first. */
  function approverFor(approverRole: AppRole) {
    return routablePeople()
      .filter((p) => p.role === approverRole && p.id !== userId)
      .sort((a, b) => a.brandIds.length - b.brandIds.length)[0];
  }

  /** Report R28: the campaign's running media lines stop, with the reason on each. */
  function stopMedia(reason: string): void {
    for (const line of mediaLines.records.filter((l) => l.campaignId === campaign!.id && l.status === "Active")) {
      mediaLines.updateIn(line.id, { status: "Paused", pauseReason: reason });
    }
  }

  /** Report R02 and R28: the approver decides a held change or cancellation. */
  const decidePending = (note: string): void => {
    const asked = pendingDecision;
    setPendingDecision(null);
    if (!asked) return;
    const result = asked.kind === "change"
      ? decideCampaignChange(campaign, asked.decision, actor, note, DEMO_NOW_ISO)
      : decideCancellation(campaign, asked.decision, actor, note, { committed, spent: spend }, DEMO_NOW_ISO);
    if (result.ok === false) return void toast.error(result.error);
    const requester = asked.kind === "change" ? campaign.pendingChange?.requestedBy : campaign.pendingCancellation?.requestedBy;
    campaignsCol.updateIn(campaign.id, result.patch);
    if (asked.kind === "cancel" && asked.decision === "Approved") {
      cancelledRelease.notify(campaign, userId);
      stopMedia("Campaign cancelled");
    }
    if (requester && requester !== userId) {
      notifications.createIn(approvalAskNotice({
        kind: asked.kind === "change" ? "CHG" : "CXL", campaign, recipientId: requester, at: DEMO_NOW_ISO, seq: notifications.records.length,
        message: `${actor.name} ${asked.decision === "Approved" ? "approved" : "rejected"} the ${asked.kind === "change" ? "change to" : "cancellation of"} ${campaign.name} (${campaign.id})${note ? `: ${note}` : "."}`,
      }));
    }
    toast.success(`${asked.kind === "change" ? "Change" : "Cancellation"} ${asked.decision === "Approved" ? "approved" : "rejected"}`, { id: campaignStatusToastId(campaign.id) });
  };

  const openEdit = (): void => {
    setDraft(draftFromCampaign(campaign));
    setEditing(true);
  };

  const draftErrors = draft ? validateCampaignDraft(draft) : [];

  const saveEdit = (): void => {
    if (!draft || draftErrors.length > 0) return;
    if (changeRefusal) {
      toast.error(`Cannot save ${campaign.id}`, { description: changeRefusal });
      return;
    }
    const fields = campaignDraftFields(draft);
    /* Report R02: never below what is committed; on an approved campaign the money and dates
       go back for approval and the approved figures stand meanwhile. */
    if (fields.budgetAllocation !== campaign.budgetAllocation) {
      const problem = campaignBudgetProblem(fields.budgetAllocation, committed);
      if (problem) {
        toast.error(`Cannot save ${campaign.id}`, { description: problem });
        return;
      }
    }
    if (campaign.pendingChange && splitCampaignEdit(campaign, fields, actor, DEMO_NOW_ISO).pending) {
      toast.error(`Cannot save ${campaign.id}`, { description: "A change to its budget or dates is already waiting for approval." });
      return;
    }
    const { direct, pending } = splitCampaignEdit(campaign, fields, actor, DEMO_NOW_ISO);
    campaignsCol.updateIn(campaign.id, {
      ...direct,
      ...(pending ? { pendingChange: pending } : {}),
      // Status is not part of the draft — it moves only through the transition
      // menu, where the legality map applies.
      updatedAt: DEMO_NOW_ISO,
    });
    /* CAMP-010: the owner the campaign had before the save hears what changed. */
    const edited = campaignEditedNotice({
      campaign,
      fields: changedCampaignFields(campaign, direct),
      actor,
      at: DEMO_NOW_ISO,
      seq: notifications.records.length,
    });
    if (edited) notifications.createIn(edited);
    if (pending) {
      const approver = approverFor(pending.approverRole);
      if (approver) {
        notifications.createIn(approvalAskNotice({
          kind: "CHG", campaign, recipientId: approver.id, at: DEMO_NOW_ISO, seq: notifications.records.length + 1,
          message: `${actor.name} asks you to approve a change to ${campaign.name} (${campaign.id}). ${pendingChangeLine(pending)}`,
        }));
      }
    }
    setEditing(false);
    toast.success(pending ? `Sent ${campaign.id} for re-approval` : `Saved ${draft.name.trim()}`, {
      description: pending
        ? pendingChangeLine(pending)
        : `${campaign.id} · ${draft.kpiIds.length === 0 ? "no KPIs attached" : plural(draft.kpiIds.length, "KPI", "KPIs") + " attached"}`,
    });
  };

  // Content is drafted from a brief, so an empty content list is explained by
  // the state of this campaign's briefs — and the blocking approval, if the
  // brief is sitting in one, is a real place to go next.
  const approvedBriefs = briefs.filter((b) => b.status === "Approved");
  const unapprovedBrief = briefs.find((b) => b.status !== "Approved");
  const unapprovedBriefBlocker = unapprovedBrief
    ? blockerFor(db, "Brief", unapprovedBrief.id, unapprovedBrief.status)
    : null;

  const channelName = (cid: string): string =>
    db.channels.find((ch) => ch.id === cid)?.name ?? cid;
  const stakeholderName = (sid: string): string =>
    db.stakeholders.find((s) => s.id === sid)?.name ?? sid;

  /* The activity sheet and the timeline are both built from the lists above
     (`activities`, `communications`, `briefs`, `agencies`), never from the
     database again, so they show exactly what the tabs already show. */
  const openActivity = (activityId: string): void => {
    setOpenActivityId(activityId);
    setActivityOpen(true);
  };
  const sheetActivity = activities.find((a) => a.id === openActivityId) ?? null;
  const activityBlockerDetail = (a: (typeof activities)[number]): string => {
    const blocker = blockerFor(db, "CampaignActivity", a.id, a.status);
    return blocker ? `${a.status} · ${redact(blockerSummary(blocker))}` : a.status;
  };
  // A send is marked by its date and status only. The subject stays on the Communications tab.
  const activitySends = communications.flatMap(({ communication, activity }) =>
    communication.scheduledAt
      ? [
          {
            id: communication.id,
            activityId: activity.id,
            date: communication.scheduledAt,
            status: communication.status,
          },
        ]
      : [],
  );

  const facts: { label: string; value: string }[] = [
    { label: "Brand", value: brand?.name ?? campaign.brandId },
    { label: "Business unit", value: bu?.name ?? campaign.businessUnitId },
    { label: "Regions", value: regions },
    { label: "Type", value: campaign.campaignType },
    { label: "Owner", value: owner?.name ?? campaign.ownerStakeholderId },
    {
      label: "Window",
      value: `${fmtDate(campaign.startDate)} – ${fmtDate(campaign.endDate)}`,
    },
  ];

  /* The headline row. Every figure is one this page or `campaignHealth` already
     holds, so a tile cannot disagree with the card or the table under it, or
     with the same campaign on the performance and board pages. The budget tile
     and the KPI tile follow the page's own rules for who may read them: no
     budget tile where the Budget card is hidden, no KPI tile for an agency. */
  const measuredKpis = kpiRows.filter((row) => row.attainment !== null).length;
  const blockedActivities = health?.blockedActivities ?? 0;
  const headlineTiles: ReactNode[] = [
    <KpiTile
      key="schedule"
      label="Schedule elapsed"
      value={fmtPct(health?.scheduleProgress ?? 0)}
      icon={<CalendarRange />}
      sub={`of the window, ${fmtDate(campaign.startDate)} – ${fmtDate(campaign.endDate)}`}
    />,
    ...(budgetHidden
      ? []
      : [
          <KpiTile
            key="burn"
            label="Budget burn"
            value={`${Math.round(burnPct)}%`}
            icon={<Wallet />}
            sub={`${fmtCurrency(committed)} committed of ${fmtCurrency(allocation)}`}
          />,
        ]),
    ...(agencyScope
      ? []
      : [
          <KpiTile
            key="kpi"
            label="KPI attainment"
            value={
              health && health.kpiAttainment !== null ? fmtPct(health.kpiAttainment) : "No data"
            }
            icon={<Target />}
            sub={
              measuredKpis > 0
                ? `mean across ${plural(measuredKpis, "KPI")} with results, of ${kpiRows.length} linked`
                : kpiRows.length > 0
                  ? `none of the ${plural(kpiRows.length, "linked KPI")} has a result yet`
                  : "no KPI is linked to this campaign"
            }
          />,
        ]),
    <KpiTile
      key="activities"
      label="Activities"
      value={activities.length}
      icon={<ListChecks />}
      count={blockedActivities > 0 ? `${blockedActivities} blocked` : undefined}
      sub={`${activities.filter((a) => a.status === "In Progress").length} in progress · ${
        activities.filter((a) => a.status === "Completed").length
      } completed`}
    />,
  ];

  const budgetSummaryCard = (
    <Card>
      <CardHead
        title="Budget"
        description="What is committed so far, measured against the campaign allocation."
      />
      <CardContent className="space-y-2 pb-4">
        <div className="flex items-baseline justify-between text-sm">
          <span className="tabular-nums">
            {fmtCurrency(committed)}{" "}
            <span className="text-muted-foreground">committed to date ·</span>{" "}
            {fmtCurrency(spend)}{" "}
            <span className="text-muted-foreground">allocated to activities of</span>{" "}
            {fmtCurrency(allocation)}
          </span>
          <span
            className="text-xs tabular-nums text-muted-foreground"
            title={burnBasis}
          >
            {Math.round(burnPct)}% burn
          </span>
        </div>
        <Progress value={Math.min(100, burnPct)} className="h-2" />
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-4 p-6">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-2 mb-2 h-7 px-2 text-xs">
          <Link to="/campaigns">
            <ArrowLeft className="mr-1 h-3.5 w-3.5" />
            Campaigns
          </Link>
        </Button>
        <PageHeader
          title={campaign.name}
          description={`${campaign.classification} · ${campaign.id}`}
          actions={
            <div className="flex flex-col items-end gap-1">
              <div className="flex flex-wrap items-center justify-end gap-2">
                <StatusBadge status={campaign.status} />
                {canAuthor && (
                  <>
                    <Button variant="outline" size="sm" onClick={openEdit}>
                      <Pencil className="mr-1.5 h-3.5 w-3.5" />
                      Edit
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={transitionOptions.length === 0}
                          title={
                            transitionOptions.length === 0
                              ? `${campaign.status} is a terminal status — there is nothing to move to.`
                              : undefined
                          }
                        >
                          Change status
                          <ChevronDown className="ml-1 h-3.5 w-3.5" />
                        </Button>
                      </DropdownMenuTrigger>
                      {/* Only the legal successors appear. A status this
                          campaign cannot reach is never offered and then
                          refused — the menu IS the transition map. */}
                      <DropdownMenuContent align="end" className="w-72">
                        <DropdownMenuLabel>Move from {campaign.status} to</DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        {transitionOptions.map(({ to, blockedReason }) => (
                          <DropdownMenuItem
                            key={to}
                            disabled={blockedReason !== null}
                            onSelect={() => askStatus(to)}
                            className="flex-col items-start gap-0.5"
                          >
                            <span>{to}</span>
                            {blockedReason && (
                              <span className="text-xs text-muted-foreground">
                                Blocked: {blockedReason}
                              </span>
                            )}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </>
                )}
              </div>
              {/* Report R02 and R28: a held change or cancellation, and its decision for the approver. */}
              {campaign.pendingChange && (
                <div role="status" data-testid="campaign-reapproval" className="flex flex-wrap items-center gap-2 rounded-md border border-warning/30 bg-warning/10 p-2 text-xs">
                  <span className="min-w-0 flex-1">{pendingChangeLine(campaign.pendingChange)}</span>
                  {role === campaign.pendingChange.approverRole && campaign.pendingChange.requestedBy !== userId && (
                    <>
                      <Button size="sm" variant="outline" className="h-7" onClick={() => setPendingDecision({ kind: "change", decision: "Approved" })}>Approve change</Button>
                      <Button size="sm" variant="ghost" className="h-7" onClick={() => setPendingDecision({ kind: "change", decision: "Rejected" })}>Reject change</Button>
                    </>
                  )}
                </div>
              )}
              {campaign.pendingCancellation && (
                <div role="status" data-testid="campaign-cancel-pending" className="flex flex-wrap items-center gap-2 rounded-md border border-warning/30 bg-warning/10 p-2 text-xs">
                  <span className="min-w-0 flex-1">
                    {`Cancellation waiting for approval: ${campaign.pendingCancellation.reason} ${campaign.name} stays ${campaign.status} until the ${campaign.pendingCancellation.approverRole === "CMO" ? "CMO" : "Chief Executive"} decides; then its spend is closed out and its media lines stop.`}
                  </span>
                  {role === campaign.pendingCancellation.approverRole && campaign.pendingCancellation.requestedBy !== userId && (
                    <>
                      <Button size="sm" variant="outline" className="h-7" onClick={() => setPendingDecision({ kind: "cancel", decision: "Approved" })}>Approve cancellation</Button>
                      <Button size="sm" variant="ghost" className="h-7" onClick={() => setPendingDecision({ kind: "cancel", decision: "Rejected" })}>Reject cancellation</Button>
                    </>
                  )}
                </div>
              )}
              {campaign.spendCloseOut && (
                <p className="text-xs text-muted-foreground" data-testid="campaign-spend-closeout">
                  {`Spend closed out on cancellation: ${fmtCurrency(campaign.spendCloseOut.committed)} committed, ${fmtCurrency(campaign.spendCloseOut.spent)} spent.`}
                </p>
              )}
              <DecisionConfirm
                open={pendingDecision !== null}
                verb={pendingDecision?.decision === "Rejected" ? "Reject" : "Approve"}
                object={pendingDecision?.kind === "cancel" ? `cancelling ${campaign.id}` : `the change to ${campaign.id}`}
                consequence={
                  pendingDecision?.kind === "cancel"
                    ? pendingDecision.decision === "Approved"
                      ? `${campaign.name} is cancelled, its spend closed out at ${fmtCurrency(committed)} committed, and its media lines stop.`
                      : `${campaign.name} stays ${campaign.status}, and the requester reads your reason.`
                    : pendingDecision?.decision === "Approved"
                      ? "The campaign takes the new budget and dates."
                      : "The approved budget and dates stand, and the requester reads your reason."
                }
                reasonRequired={pendingDecision?.decision === "Rejected"}
                destructive={pendingDecision?.decision === "Rejected"}
                onConfirm={decidePending}
                onCancel={() => setPendingDecision(null)}
              />
              {/* CAMP-010: whoever may not change this campaign is told who does. */}
              {changeRefusal && agencyScope === null && (
                <p className="text-xs text-muted-foreground" data-testid="campaign-read-only">
                  {changeRefusal}
                </p>
              )}
              <BlockerLine blocker={campaignBlocker} />
              {/* A disabled menu item cannot hold a link, so the way out sits here. */}
              {canAuthor && noFocusArea && !isClosedStatus(campaign.status) && (
                <p className="text-xs text-destructive" data-testid="focus-area-gate">
                  No focus area, so this campaign cannot go live.{" "}
                  <Link className="text-info underline" to={`/execution?tab=campaigns&record=${campaign.id}`}>
                    Set it on campaign execution
                  </Link>
                </p>
              )}
              {canAuthor && closeOut.blocked && allowedTransitions(campaign.status).includes("Completed") && (
                <p className="text-xs text-destructive" data-testid="close-out-gate">
                  Cannot close yet: {[closeOut.review, closeOut.budget].filter((c) => !c.met).map((c) => c.detail).join(" ")}{" "}
                  {!closeOut.review.met && (
                    <Link className="text-info underline" to={reviewFormHref(campaign.id)}>Open the review form</Link>
                  )}
                  {!closeOut.review.met && !closeOut.budget.met && " · "}
                  {!closeOut.budget.met && (
                    <Link className="text-info underline" to={BUDGET_RECONCILE_HREF}>Reconcile the budget</Link>
                  )}
                </p>
              )}
            </div>
          }
        />
        {/* Item 11 — what this campaign is connected to, counted off the same
            traversal the Graph explorer uses, deep-linked into it. */}
        <RelationshipChips
          db={db}
          entity="Campaign"
          id={campaign.id}
          className="mt-2"
        />
        <LifecycleStepper
          stage={lifecycleStageFor("Campaign", campaign.status)}
          record={{ db, entity: "Campaign", id: campaign.id }}
          className="mt-2"
        />
      </div>

      <CampaignProductCard campaign={campaign} canEdit={canAuthor} />
      <CampaignAssetWarnings campaignId={campaign.id} />

      {/* Key facts */}
      <Card>
        <CardContent className="grid grid-cols-2 gap-x-6 gap-y-3 p-4 md:grid-cols-3 lg:grid-cols-6">
          {facts.map((f) => (
            <div key={f.label} className="min-w-0">
              <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                {f.label}
              </div>
              <div className="mt-0.5 truncate text-sm" title={f.value}>
                {f.value}
              </div>
            </div>
          ))}
          {(campaign.ideaId || campaign.strategyId) && (
            <div className="col-span-2 flex flex-wrap items-center gap-2 border-t pt-3 md:col-span-3 lg:col-span-6">
              <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
                Lineage
              </span>
              {campaign.ideaId && (
                <Link
                  to="/ideas"
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs text-foreground transition-colors hover:border-primary/50 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Lightbulb className="h-3 w-3" aria-hidden="true" />
                  Promoted from idea:{" "}
                  {db.ideas.find((i) => i.id === campaign.ideaId)?.title ?? campaign.ideaId}
                </Link>
              )}
              {campaign.strategyId && (
                <Link
                  to="/ideas"
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs text-foreground transition-colors hover:border-primary/50 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Target className="h-3 w-3" aria-hidden="true" />
                  Ladders to:{" "}
                  {db.strategies.find((s) => s.id === campaign.strategyId)?.title ??
                    campaign.strategyId}
                </Link>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Headline numbers */}
      <div className={cn("grid gap-3 sm:grid-cols-2", TILE_COLUMNS[headlineTiles.length])}>
        {headlineTiles}
      </div>

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="team">Team &amp; agencies</TabsTrigger>
          <TabsTrigger value="communications">Communications</TabsTrigger>
          {!budgetHidden && <TabsTrigger value="budget">Budget</TabsTrigger>}
        </TabsList>

        {/* ---------------------------------------------------------- */}
        {/* Overview                                                    */}
        {/* ---------------------------------------------------------- */}
        <TabsContent value="overview" className="space-y-4">
          {!budgetHidden && budgetSummaryCard}

          {/* Approval route. Shown once an approval has been raised at a stage
              of this campaign's workflow; before that there is no route to
              report, only the workflow's template. Kept from agencies, who
              read a client's campaign and take no part in approving it. */}
          {!agencyScope && routeApprovals.length > 0 && (
            <Card>
              <CardHead
                title="Approval route"
                description={`${
                  workflow?.name ?? "The campaign workflow"
                }, stage by stage, from the approvals raised for this campaign. A stage with none on record has not started.`}
              >
                <CountChip>{plural(routeApprovals.length, "approval")}</CountChip>
                {campaignBlocker?.approvalId && (
                  <Link
                    to={`/approvals?focus=${campaignBlocker.approvalId}`}
                    className="inline-flex items-center gap-1 text-xs text-info hover:underline"
                  >
                    Open the approval
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </Link>
                )}
              </CardHead>
              <CardContent className="pb-4">
                <CampaignApprovalRoute
                  stages={workflowStages}
                  approvals={routeApprovals}
                  personName={stakeholderName}
                  nowIso={DEMO_NOW_ISO}
                />
              </CardContent>
            </Card>
          )}

          {/* Activities */}
          <Card>
            <CardHead
              title="Activities"
              description={
                activityLayout === "timeline"
                  ? "Each activity from its start date to its end date, coloured by status. A diamond marks a scheduled send. Select a bar for the full record."
                  : "What runs under this campaign, in start-date order. Open an activity for its full record."
              }
            >
              <CountChip>{plural(activities.length, "activity", "activities")}</CountChip>
              {activities.length > 0 && (
                <SegmentedToggle<ActivityLayout>
                  label="Activities layout"
                  options={ACTIVITY_LAYOUT_OPTIONS}
                  value={activityLayout}
                  onChange={setActivityLayout}
                />
              )}
            </CardHead>
            <CardContent className="p-0 pt-0">
              {activities.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    icon={Megaphone}
                    title="No activities yet"
                    hint={`Activities are what commit budget and carry communications, and this campaign has none — it is ${campaign.status}${
                      budgetHidden
                        ? ""
                        : `, with the whole ${fmtCurrency(campaign.budgetAllocation)} allocation still uncommitted`
                    }.`}
                  />
                </div>
              ) : activityLayout === "timeline" ? (
                <div className="px-4 pb-4">
                  <ActivityTimeline
                    campaign={campaign}
                    activities={activities}
                    sends={activitySends}
                    channelName={channelName}
                    ownerName={stakeholderName}
                    detailOf={activityBlockerDetail}
                    onSelect={openActivity}
                  />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Activity</TableHead>
                      <TableHead>Channel</TableHead>
                      <TableHead>Dates</TableHead>
                      {!budgetHidden && (
                        <TableHead className="text-right">Spend allocated</TableHead>
                      )}
                      <TableHead>Owner</TableHead>
                      <TableHead className="w-56">Status</TableHead>
                      <TableHead className="w-10">
                        <span className="sr-only">Open</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {activities.map((a) => (
                      <TableRow key={a.id}>
                        <TableCell className="font-medium">
                          <button
                            type="button"
                            onClick={() => openActivity(a.id)}
                            className="rounded text-left font-medium transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {a.name}
                          </button>
                        </TableCell>
                        <TableCell className="text-sm">{channelName(a.channelId)}</TableCell>
                        <TableCell className="whitespace-nowrap text-sm tabular-nums">
                          {fmtDate(a.startDate)} – {fmtDate(a.endDate)}
                        </TableCell>
                        {!budgetHidden && (
                          <TableCell className="text-right text-sm tabular-nums">
                            {fmtCurrency(a.spendAllocated)}
                          </TableCell>
                        )}
                        <TableCell className="text-sm">
                          {stakeholderName(a.ownerStakeholderId)}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={a.status} />
                          <BlockerLine
                            blocker={blockerFor(db, "CampaignActivity", a.id, a.status)}
                            className="mt-1 flex"
                          />
                        </TableCell>
                        <TableCell className="px-2 text-right">
                          {/* The activity name is the way in for the keyboard
                              and for a screen reader. This repeats it for the
                              pointer only. */}
                          <button
                            type="button"
                            tabIndex={-1}
                            aria-hidden="true"
                            onClick={() => openActivity(a.id)}
                            className="inline-flex rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          {/* KPIs */}
          {!agencyScope && (
            <Card>
              <CardHead
                title="KPIs"
                description="The latest result against target for every KPI linked to this campaign."
              >
                <CountChip>{plural(kpiRows.length, "KPI")}</CountChip>
              </CardHead>
              <CardContent className="p-0 pt-0">
                {kpiRows.length === 0 ? (
                  <div className="p-4 text-sm text-muted-foreground">
                    No KPIs attached to this campaign, so nothing measures it. Results
                    roll up here only for KPIs linked to the campaign at plan time.
                  </div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>KPI</TableHead>
                        <TableHead>Tier</TableHead>
                        <TableHead className="text-right">Actual</TableHead>
                        <TableHead className="text-right">Target</TableHead>
                        <TableHead className="text-right">Attainment</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {kpiRows.map(({ kpi, attainment }) => (
                        <TableRow key={kpi.id}>
                          <TableCell className="font-medium">{kpi.name}</TableCell>
                          <TableCell className="text-sm">{kpi.tier}</TableCell>
                          <TableCell className="text-right text-sm tabular-nums">
                            {attainment
                              ? attainment.actual.toLocaleString("en-US", {
                                  maximumFractionDigits: 1,
                                })
                              : "—"}
                          </TableCell>
                          <TableCell className="text-right text-sm tabular-nums">
                            {isMoneyUnit(kpi.unit) ? fmtUnitMoney(kpi.target, kpi.unit) : `${kpi.target.toLocaleString("en-US")} ${kpi.unit}`}
                          </TableCell>
                          <TableCell className="text-right text-sm tabular-nums">
                            {attainment ? fmtPct(attainment.attainment) : "No data"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          )}

          {/* Linked briefs & content */}
          <div className="grid gap-3 lg:grid-cols-2">
            <Card>
              <CardHead
                title="Briefs"
                description="Content for this campaign is drafted from an approved brief."
              >
                <CountChip>{plural(briefs.length, "brief")}</CountChip>
              </CardHead>
              <CardContent className="pb-4">
                {briefs.length === 0 ? (
                  <div className="text-sm text-muted-foreground">
                    No brief yet. Content for this campaign is drafted from a brief, so
                    nothing downstream can start until one is written and approved.
                  </div>
                ) : (
                  <ul className="space-y-2">
                    {briefs.map((b) => (
                      <li
                        key={b.id}
                        className="flex flex-wrap items-center justify-between gap-2"
                      >
                        <span className="truncate text-sm">{b.title}</span>
                        <span className="flex flex-col items-end gap-1">
                          <StatusBadge status={b.status} />
                          <BlockerLine blocker={blockerFor(db, "Brief", b.id, b.status)} />
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHead
                title="Content"
                description="Pieces drafted for this campaign. Open one for its versions and review."
              >
                <CountChip>{plural(contents.length, "piece")}</CountChip>
              </CardHead>
              <CardContent className="pb-4">
                {contents.length === 0 ? (
                  <div className="space-y-3">
                    <p className="text-sm text-muted-foreground">
                      {briefs.length === 0
                        ? "No content yet. Drafting starts from a brief, and this campaign has none."
                        : approvedBriefs.length === 0 && unapprovedBrief
                          ? `No content yet. Drafting starts from an approved brief — “${unapprovedBrief.title}” is still ${unapprovedBrief.status}.`
                          : `No content yet. “${approvedBriefs[0].title}” is approved, so drafting can start against it.`}
                    </p>
                    {approvedBriefs.length === 0 && unapprovedBriefBlocker?.approvalId && (
                      <Button asChild size="sm" variant="outline">
                        <Link to={`/approvals?focus=${unapprovedBriefBlocker.approvalId}`}>
                          Open the brief&rsquo;s approval
                        </Link>
                      </Button>
                    )}
                  </div>
                ) : (
                  <ul className="space-y-2">
                    {contents.map((c) => {
                      const origin = originOf(db, "Content", c.id);
                      return (
                        <li
                          key={c.id}
                          className={cn(
                            "flex flex-wrap items-center justify-between gap-2 pl-2",
                            proposedRowClass(origin.origin),
                          )}
                        >
                          <span className="flex min-w-0 flex-wrap items-center gap-2">
                            {/* The artwork the piece wears in the content list
                                and on its own page, so it is the same piece here. */}
                            <DesignThumb
                              format={contentFormat(c.contentType)}
                              seed={c.id}
                              className="aspect-auto h-8 w-12 shrink-0"
                            />
                            <Link
                              to={`/content/${c.id}`}
                              className="truncate text-sm text-info hover:underline"
                            >
                              {c.title}
                            </Link>
                            <OriginChip info={origin} />
                          </span>
                          <span className="flex flex-col items-end gap-1">
                            <StatusBadge status={c.status} />
                            <BlockerLine
                              blocker={blockerFor(db, "Content", c.id, c.status)}
                            />
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* ---------------------------------------------------------- */}
        {/* Team & agencies                                             */}
        {/* ---------------------------------------------------------- */}
        <TabsContent value="team" className="space-y-4">
          <Card>
            <CardHead
              title="Team"
              description="Drawn from the campaign owner, activity owners, brief authors and approvers."
            >
              <CountChip>{plural(team.length, "person", "people")}</CountChip>
            </CardHead>
            <CardContent className="pb-4">
              {team.length === 0 ? (
                <EmptyState
                  icon={Users}
                  title="No team members"
                  hint="The team is derived from the campaign owner, activity owners, brief authors and approvers. None of those resolves to a stakeholder record, so there is nobody to list."
                />
              ) : (
                <ul className="divide-y divide-border">
                  {team.map(({ stakeholder, involvement }) => (
                    <li
                      key={stakeholder.id}
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 first:pt-0 last:pb-0"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium">
                        {stakeholder.avatar}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{stakeholder.name}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {stakeholder.role}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {involvement.map((label) => (
                          <Badge key={label} variant="secondary" className="font-normal">
                            {label}
                          </Badge>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHead
              title="Agencies"
              description="Each agency engaged on this campaign, with the activities assigned to it."
            >
              <CountChip>{plural(agencies.length, "agency", "agencies")}</CountChip>
            </CardHead>
            <CardContent className="pb-4">
              {agencies.length === 0 ? (
                <EmptyState
                  icon={Briefcase}
                  title="No agencies engaged"
                  hint={
                    activities.length === 0
                      ? "An agency is engaged by assigning it an activity, and this campaign has no activities yet."
                      : `None of this campaign's ${plural(activities.length, "activity", "activities")} is assigned to an agency.`
                  }
                />
              ) : (
                <div className="space-y-4">
                  {agencies.map(({ agency, activities: agencyActivities }) => (
                    <div key={agency.id} className="rounded-md border p-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-sm font-medium">{agency.name}</span>
                        <span className="text-xs text-muted-foreground">
                          {agency.capabilities.join(" · ")}
                        </span>
                      </div>
                      <ul className="mt-2 space-y-1.5">
                        {agencyActivities.map((a) => (
                          <li
                            key={a.id}
                            className="flex flex-wrap items-center justify-between gap-2 text-sm"
                          >
                            <span className="min-w-0 truncate">{a.name}</span>
                            <span className="flex flex-col items-end gap-1">
                              <span className="flex items-center gap-2">
                                <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                                  {fmtDate(a.startDate)} – {fmtDate(a.endDate)}
                                </span>
                                <StatusBadge status={a.status} />
                              </span>
                              <BlockerLine
                                blocker={blockerFor(db, "CampaignActivity", a.id, a.status)}
                              />
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---------------------------------------------------------- */}
        {/* Communications                                              */}
        {/* ---------------------------------------------------------- */}
        <TabsContent value="communications" className="space-y-4">
          <Card>
            <CardHead
              title="Communications"
              description="Everything scheduled against one of this campaign's activities, with its send on each channel."
            >
              <CountChip>{plural(communications.length, "communication")}</CountChip>
            </CardHead>
            <CardContent className="pb-4">
              {communications.length === 0 ? (
                <EmptyState
                  icon={Send}
                  title="No communications"
                  hint={
                    activities.length === 0
                      ? "Communications hang off an activity, and this campaign has no activities yet — so there is nothing for one to be scheduled against."
                      : `None of this campaign's ${plural(activities.length, "activity", "activities")} has a communication scheduled against it.`
                  }
                />
              ) : (
                <div className="space-y-3">
                  {communications.map(({ communication, activity, audience, executions }) => {
                    // A link only for a role that can open the communications module.
                    const href = recordHref("Communication", communication.id);
                    return (
                    <div key={communication.id} className="rounded-md border p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {href && canReachPath(role, href) ? (
                          <Link
                            to={href}
                            className="min-w-0 truncate text-sm font-medium text-info hover:underline"
                          >
                            {subjectFor(communication, role)}
                          </Link>
                        ) : (
                          <span className="min-w-0 truncate text-sm font-medium">
                            {subjectFor(communication, role)}
                          </span>
                        )}
                        <span className="flex flex-col items-end gap-1">
                          <StatusBadge status={communication.status} />
                          <BlockerLine
                            blocker={blockerFor(
                              db,
                              "Communication",
                              communication.id,
                              communication.status,
                            )}
                          />
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {activity.name}
                        {" · "}
                        {audience?.name ?? communication.audienceId}
                        {communication.scheduledAt && (
                          <>
                            {" · "}
                            <span className="tabular-nums">
                              {fmtDate(communication.scheduledAt)}
                            </span>
                          </>
                        )}
                      </div>
                      {executions.length === 0 ? (
                        <div className="mt-2 text-xs text-muted-foreground">
                          No channel executions yet — a send is created per channel once
                          the communication is scheduled, and this one is{" "}
                          {communication.status}.
                        </div>
                      ) : (
                        <ul className="mt-2 space-y-1.5">
                          {executions.map((x) => (
                            <li
                              key={x.id}
                              className="flex flex-wrap items-center justify-between gap-2 text-sm"
                            >
                              <span className="min-w-0 truncate">
                                {channelName(x.channelId)}
                              </span>
                              <span className="flex items-center gap-2">
                                {x.scheduledAt && (
                                  <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                                    {fmtDate(x.scheduledAt)}
                                  </span>
                                )}
                                <StatusBadge status={x.status} />
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---------------------------------------------------------- */}
        {/* Budget                                                      */}
        {/* ---------------------------------------------------------- */}
        {!budgetHidden && (
          <TabsContent value="budget" className="space-y-4">
            {budgetSummaryCard}

            <Card>
              <CardHead
                title="Variance"
                description="The campaign allocation against what has been assigned to activities."
              />
              <CardContent className="space-y-2 pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  {/* Names its own base. The headline is allocation minus what
                      is allocated to activities; the bar underneath is burn
                      over the same allocation. Two different numerators over
                      one denominator, so each says which it is rather than
                      both reading as "remaining". */}
                  <span className="tabular-nums">
                    {fmtCurrency(Math.abs(variance))}{" "}
                    <span className="text-muted-foreground">
                      {variance >= 0
                        ? "of allocation not yet assigned to activities"
                        : "assigned to activities beyond allocation"}
                    </span>
                  </span>
                  <StatusBadge
                    status={variance < 0 ? "Over budget" : "Under budget"}
                    className={
                      variance < 0
                        ? "bg-destructive/10 text-destructive border-destructive/20"
                        : "bg-success/10 text-success border-success/20"
                    }
                  />
                </div>
                <Progress value={Math.min(100, burnPct)} className="h-2" />
                {/* The bar above is committed / budgetAllocation, so its two
                    end labels must be exactly that numerator and denominator.
                    Labelling the left end with `spend` (allocation across all
                    activities, whatever their status) put a second, larger
                    number under the word "committed" than the Budget card two
                    rows up — the same page stating two different committed
                    figures, neither matching the bar. */}
                <div className="flex justify-between text-xs tabular-nums text-muted-foreground">
                  <span>{fmtCurrency(committed)} committed to date</span>
                  <span>{fmtCurrency(allocation)} allocation</span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHead
                title="Spend by activity"
                description="How the spend assigned so far splits across this campaign's activities."
              >
                <CountChip>{plural(activities.length, "activity", "activities")}</CountChip>
              </CardHead>
              <CardContent className="p-0 pt-0">
                {activities.length === 0 ? (
                  <div className="p-4 text-sm text-muted-foreground">
                    Spend is allocated per activity, and this campaign has no activities —
                    so its {fmtCurrency(campaign.budgetAllocation)} allocation is entirely
                    uncommitted.
                  </div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Activity</TableHead>
                        <TableHead>Channel</TableHead>
                        <TableHead className="w-56">Status</TableHead>
                        <TableHead className="text-right">Spend allocated</TableHead>
                        <TableHead className="text-right">Share of spend</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {activities.map((a) => (
                        <TableRow key={a.id}>
                          <TableCell className="font-medium">{a.name}</TableCell>
                          <TableCell className="text-sm">
                            {channelName(a.channelId)}
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={a.status} />
                            <BlockerLine
                              blocker={blockerFor(db, "CampaignActivity", a.id, a.status)}
                              className="mt-1 flex"
                            />
                          </TableCell>
                          <TableCell className="text-right text-sm tabular-nums">
                            {fmtCurrency(a.spendAllocated)}
                          </TableCell>
                          <TableCell className="text-right text-sm tabular-nums">
                            {spend > 0 ? fmtPct(a.spendAllocated / spend) : "—"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>

      <RecordAuditTrail entity="Campaign" id={campaign.id} />

      {/* ---------------------------------------------------------- */}
      {/* Activity record — read only                                 */}
      {/* ---------------------------------------------------------- */}
      <ActivitySheet
        open={activityOpen}
        activity={sheetActivity}
        onClose={() => setActivityOpen(false)}
        campaignName={campaign.name}
        channel={sheetActivity ? channelName(sheetActivity.channelId) : ""}
        owner={sheetActivity ? stakeholderName(sheetActivity.ownerStakeholderId) : ""}
        agency={
          agencies.find(({ activities: assigned }) =>
            assigned.some((a) => a.id === sheetActivity?.id),
          )?.agency.name ?? null
        }
        blocker={
          sheetActivity
            ? blockerFor(db, "CampaignActivity", sheetActivity.id, sheetActivity.status)
            : null
        }
        // Null where this page shows no budget figures, so the sheet has no field for it.
        spend={sheetActivity && !budgetHidden ? fmtCurrency(sheetActivity.spendAllocated) : null}
        today={TODAY}
        communications={communications
          .filter(({ activity }) => activity.id === sheetActivity?.id)
          .map(({ communication, audience }) => ({
            id: communication.id,
            title: subjectFor(communication, role),
            status: communication.status,
            sub: [
              audience?.name ?? communication.audienceId,
              communication.scheduledAt ? fmtDate(communication.scheduledAt) : null,
            ]
              .filter((part): part is string => part !== null)
              .join(" · "),
          }))}
        briefs={briefs
          .filter((b) => b.campaignActivityId === sheetActivity?.id)
          .map((b) => ({ id: b.id, title: b.title, status: b.status }))}
      />

      {/* ---------------------------------------------------------- */}
      {/* Edit                                                        */}
      {/* ---------------------------------------------------------- */}
      <Dialog
        open={editing && draft !== null}
        onOpenChange={(open) => {
          setEditing(open);
          if (!open) setDraft(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit campaign</DialogTitle>
            <DialogDescription>
              {campaign.id} · status stays {campaign.status}; use Change status to move
              it through the lifecycle.
            </DialogDescription>
          </DialogHeader>

          {draft && (
            <>
              <div className="max-h-[60vh] overflow-y-auto pr-1">
                <CampaignFormFields
                  db={db}
                  draft={draft}
                  onChange={setDraft}
                  idPrefix="campaign-edit"
                  userId={userId}
                />
              </div>
              <DraftErrors errors={draftErrors} />
            </>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setEditing(false);
                setDraft(null);
              }}
            >
              Cancel
            </Button>
            <Button onClick={saveEdit} disabled={draft === null || draftErrors.length > 0}>
              Save changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---------------------------------------------------------- */}
      {/* Status transition — confirmed, with its consequences named  */}
      {/* ---------------------------------------------------------- */}
      <Dialog
        open={pendingStatus !== null}
        onOpenChange={(open) => {
          if (!open) askStatus(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              Move to {pendingStatus ?? ""}?
            </DialogTitle>
            <DialogDescription>
              {campaign.name} is {campaign.status}.
            </DialogDescription>
          </DialogHeader>
          {pendingStatus && (
            <ul className="space-y-1.5 text-sm text-muted-foreground">
              {transitionConsequences(pendingStatus).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          {pendingNeedsReason && pendingStatus && (
            <div className="space-y-1.5">
              <Label htmlFor="campaign-status-reason">
                {pendingStatus === "Completed" ? earlyCloseQuestion(campaign) : "Reason (required)"}
              </Label>
              <Textarea
                id="campaign-status-reason"
                rows={3}
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
              />
              {statusReasonError ? (
                <p className="text-xs text-destructive">{statusReasonError}</p>
              ) : (
                reasonRecipients.length > 0 && (
                  <p className="text-xs text-muted-foreground">
                    Sent to {reasonRecipients.join(" and ")} with the change.
                  </p>
                )
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => askStatus(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => pendingStatus && applyTransition(pendingStatus)}
              disabled={pendingStatus === null}
            >
              Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
