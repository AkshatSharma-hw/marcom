import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Archive,
  Ban,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Flag,
  Hourglass,
  Layers,
  Megaphone,
  Pause,
  PencilLine,
  Plus,
  Radio,
  SearchX,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { getSeedDB } from "@/data/seed";
import { useLiveDB, useHeldCollection } from "@/data/useLiveDB";
import { campaignsInScope } from "@/data/selectors";
import { DEMO_NOW_ISO, TODAY } from "@/data/selectors/campaignSelectors";
import { originOf, proposedCount } from "@/data/selectors/originSelectors";
import { blockerFor, blockerSummary } from "@/data/selectors/blockerSelectors";
import type { Campaign, CampaignStatus, Notification } from "@/data/types";
import { useCollection } from "@/store/DataStore";
import { useScope } from "@/lib/scope";
import { useRole } from "@/lib/rbac";
import { agencyScopeForRole } from "@/lib/agencyScope";
import {
  CAMPAIGN_OWNER_ROLE,
  campaignCreateRefusal,
  campaignCreatedNotice,
  canCreateCampaigns,
} from "@/lib/campaignCreate";
/* The campaign authoring rules live on the detail page, which owns the
   lifecycle; the list imports them rather than restating them, so "what a new
   campaign may be" and "what an existing one may become" can never diverge. */
import { CampaignFormFields, DraftErrors } from "@/pages/CampaignDetail";
import { budgetDraftOf, campaignDraftFields, validateCampaignDraft, type CampaignDraft } from "@/lib/campaignRules";
import { fmtCurrency, fmtDateShort } from "@/lib/format";
import { ExportButton } from "@/components/marcomm/ExportButton";
import { Masked } from "@/components/marcomm/Masked";
import { MASK, canSeeField } from "@/data/enterprise/accessMasking";
import { useSavedViews } from "@/hooks/useSavedViews";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { OriginChip } from "@/components/marcomm/OriginChip";
import { proposedRowClass } from "@/components/marcomm/proposedRowClass";
import { BlockerLine } from "@/components/marcomm/BlockerLine";
import { LessonSuggestions } from "@/components/learning/LessonSuggestions";
import { CampaignTimeline } from "@/components/campaigns/CampaignTimeline";
import { filterTone } from "@/components/platform/tones";
import { CountChip } from "@/components/platform/CountChip";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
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
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { useRestrictedRedactor } from "@/lib/useRestrictedRedactor";
import { Label } from "@/components/ui/label";
import { RequiredMark } from "@/components/campaigns/RequiredMark";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PLAN_LINE_PARAM, campaignFromLineBlock } from "@/data/enterprise/planning";
import { usePlanLineCampaign, type LineChoice } from "@/components/campaigns/usePlanLineCampaign";
import {
  campaignOwnerOptions,
  campaignTypeLabel,
  defaultCampaignOwner,
  GOAL_REQUIRED,
  similarCampaign,
  similarCampaignWarning,
} from "@/lib/campaignForm";
import { campaignLateLine, campaignWindowLabel } from "@/lib/campaignListLabels";
import { EXECUTION_COLLECTIONS, getExecutionSeed, type ExecutionRecord } from "@/data/enterprise/execution";

/** A Select's value for "none picked", which Radix does not allow as an empty string. */
const NO_PICK = "none";

const CAMPAIGN_STATUSES: CampaignStatus[] = [
  "Draft",
  "Planned",
  "In Approval",
  "Approved",
  "Live",
  "Paused",
  "Completed",
  "Archived",
  "Cancelled",
];

/** Proposed-vs-authored filter (UI change instructions item 1). */
type OriginFilter = "all" | "proposed" | "authored";

const ORIGIN_FILTER_LABELS: Record<OriginFilter, string> = {
  all: "All",
  proposed: "Proposed",
  authored: "Authored",
};

interface ListFilters {
  statuses: string[];
  search: string;
  /** Optional so views saved before this filter existed still apply cleanly. */
  origin?: OriginFilter;
}

const EMPTY_FILTERS: ListFilters = { statuses: [], search: "", origin: "all" };

/** The same campaigns as a grid, or laid end to end on a calendar axis. */
type ListLayout = "list" | "timeline";

const LAYOUT_OPTIONS = [
  { value: "list", label: "List" },
  { value: "timeline", label: "Timeline" },
] as const;

/* Status-card values that are not a status: no status filter at all, and a
   pick of several statuses from the Status menu, which no single card stands
   for and so leaves every card unselected. */
const ALL_STATUSES = "all";
const SEVERAL_STATUSES = "several";

const STATUS_ICONS: Record<CampaignStatus, ReactNode> = {
  Draft: <PencilLine />,
  Planned: <CalendarClock />,
  "In Approval": <Hourglass />,
  Approved: <CheckCircle2 />,
  Live: <Radio />,
  Paused: <Pause />,
  Completed: <Flag />,
  Archived: <Archive />,
  Cancelled: <Ban />,
};

/**
 * The campaign workflow shipped in the ACTIVE demo pack's governance seed.
 *
 * Same lookup (and same fallback) as the promote-from-idea flow in
 * IdeationHub: a campaign created here must be governed by the same workflow
 * as one created there, or the approvals it needs would never be raised.
 */
const CAMPAIGN_WORKFLOW_ID =
  getSeedDB().workflows.find((w) => w.appliesTo === "Campaign")?.id ?? "WF-002";

/** Days added to the demo clock for a new campaign's default window. */
const DEFAULT_LEAD_DAYS = 30;
const DEFAULT_RUN_DAYS = 90;

/** `TODAY` plus n days, as an ISO date. */
function isoDaysFromToday(days: number): string {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export default function CampaignList() {
  const db = useLiveDB();
  const { brandId, businessUnitId, regionId, permitted, limited } = useScope();
  const { role, userId } = useRole();
  const redact = useRestrictedRedactor();
  // Agency users are hard-scoped to their agency's assigned campaigns
  // (blueprint) — applied before the brand/BU/region scope filters below.
  const agencyScope = agencyScopeForRole(db, role);

  const navigate = useNavigate();
  /* Same collection id the read side overlays, so a campaign created here is
     immediately the record every other surface renders. */
  const campaignsCol = useHeldCollection<Campaign>("campaigns", getSeedDB().campaigns);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  /* CAMP-006: the milestones the execution health rule and its late alerts read. */
  const executionRecords = useHeldCollection<ExecutionRecord>(EXECUTION_COLLECTIONS.records, getExecutionSeed().records).records;
  /* CAMP-009: creating is the campaign owners' right, narrower than editing. */
  const canAuthor = canCreateCampaigns(role, agencyScope);

  const [filters, setFilters] = useState<ListFilters>(EMPTY_FILTERS);
  const [layout, setLayout] = useState<ListLayout>("list");
  const [draft, setDraft] = useState<CampaignDraft | null>(null);
  /* WF-001 step 4 (PLAN-012, CAMP-003): the funded plan line a new campaign is made from, or the goal of a hand-made one. */
  const lineCampaign = usePlanLineCampaign();
  const [fromLine, setFromLine] = useState<LineChoice | null>(null);
  const [goalId, setGoalId] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  const [viewName, setViewName] = useState("");
  const { views, saveView, applyView, deleteView } = useSavedViews<ListFilters>(
    "campaigns",
    setFilters,
  );

  const campaigns = campaignsInScope(db, { brandId, businessUnitId, regionId })
    .filter((c) => !agencyScope || agencyScope.campaignIds.has(c.id))
    .slice()
    .sort((a, b) => a.startDate.localeCompare(b.startDate, DEFAULT_LOCALE));

  const search = filters.search.trim().toLowerCase();
  const originFilter: OriginFilter = filters.origin ?? "all";
  /* Search and origin are applied first and on their own, because the status
     cards count what each status would show with those two still in force. A
     count taken over the whole scope would promise more rows than the click
     delivers whenever a search is typed. */
  const narrowed = campaigns.filter((c) => {
    if (search !== "" && !c.name.toLowerCase().includes(search)) return false;
    if (originFilter === "all") return true;
    const isProposed = originOf(db, "Campaign", c.id).origin === "agent";
    return originFilter === "proposed" ? isProposed : !isProposed;
  });
  const filtered = narrowed.filter(
    (c) => filters.statuses.length === 0 || filters.statuses.includes(c.status),
  );

  /* One card per status the list actually holds, so the row shows the shape of
     the portfolio rather than a run of zeros. A status picked from the menu
     keeps its card at zero, or the selection would have no card to sit on. */
  const statusCards = [
    { value: ALL_STATUSES, label: "All", count: narrowed.length, icon: <Layers /> },
    ...CAMPAIGN_STATUSES.filter(
      (status) =>
        narrowed.some((c) => c.status === status) || filters.statuses.includes(status),
    ).map((status) => ({
      value: status as string,
      label: status as string,
      count: narrowed.filter((c) => c.status === status).length,
      tone: filterTone(status, "Campaign"),
      icon: STATUS_ICONS[status],
    })),
  ];
  const statusCardValue =
    filters.statuses.length === 0
      ? ALL_STATUSES
      : filters.statuses.length === 1
        ? filters.statuses[0]
        : SEVERAL_STATUSES;
  // The cards write the same filter the Status menu does, so a saved view holds either.
  const pickStatusCard = (value: string): void =>
    setFilters((prev) => ({ ...prev, statuses: value === ALL_STATUSES ? [] : [value] }));

  // Derived from real provenance: a campaign only counts as proposed when an
  // agent produced it and nobody has confirmed it yet.
  const proposed = proposedCount(
    db,
    "Campaign",
    campaigns.map((c) => c.id),
  );

  const brandName = (id: string): string => brandLabel(db.brands, id);
  const buName = (id: string): string =>
    db.businessUnits.find((b) => b.id === id)?.name ?? id;
  const regionCodes = (ids: string[]): string =>
    ids.map((id) => db.regions.find((r) => r.id === id)?.code ?? id).join(", ");
  const ownerName = (id: string): string =>
    db.stakeholders.find((s) => s.id === id)?.name ?? id;

  // The scope actually in force, so an empty list can name its own precondition
  // instead of telling the user to widen filters it never identifies.
  const activeScope = [
    brandId ? `brand ${brandName(brandId)}` : null,
    businessUnitId ? `business unit ${buName(businessUnitId)}` : null,
    regionId ? `region ${regionCodes([regionId])}` : null,
  ].filter((part): part is string => part !== null);

  // The filters actually narrowing the list, for the same reason.
  const activeFilters = [
    search !== "" ? `matching "${filters.search.trim()}"` : null,
    filters.statuses.length > 0 ? `with status ${filters.statuses.join(", ")}` : null,
    originFilter === "proposed" ? "proposed by an agent and awaiting review" : null,
    originFilter === "authored" ? "authored by a person" : null,
  ].filter((part): part is string => part !== null);

  const toggleStatus = (status: string, checked: boolean): void => {
    setFilters((prev) => ({
      ...prev,
      statuses: checked
        ? [...prev.statuses, status]
        : prev.statuses.filter((s) => s !== status),
    }));
  };

  /**
   * A new campaign, pre-filled from what the session already implies.
   *
   * Scope wins where it is set: creating a campaign while scoped to a brand
   * and then having it vanish from the list you created it on is the kind of
   * "created an invisible record" behaviour the audit flagged elsewhere. The
   * window is anchored to the pinned demo clock (`TODAY`), never `Date.now()`,
   * so a created campaign lands inside the dataset's date universe and its
   * schedule progress means what every other surface means by it.
   */
  const newDraft = (): CampaignDraft => {
    const draftBrand = brandId ?? db.brands[0]?.id ?? "";
    return {
    name: "",
    campaignType: "product-launch",
    /* CAMP-001: chosen by the author, never defaulted. */
    classification: "",
    brandId: draftBrand,
    businessUnitId: businessUnitId ?? db.businessUnits[0]?.id ?? "",
    regionIds: regionId ? [regionId] : [],
    /* CAMP-002: the brand's campaign team, the signed-in person first when they are on it. */
    ownerStakeholderId: defaultCampaignOwner(campaignOwnerOptions(db.stakeholders, draftBrand), userId),
    budget: "",
    startDate: isoDaysFromToday(DEFAULT_LEAD_DAYS),
    endDate: isoDaysFromToday(DEFAULT_LEAD_DAYS + DEFAULT_RUN_DAYS),
    kpiIds: [],
    };
  };

  /* WF-001 step 4: the line fills brand, unit, market, owner and KPI, and fixes the budget. */
  const draftFromLine = (choice: LineChoice): CampaignDraft => ({
    ...newDraft(),
    name: choice.seed.name,
    brandId: choice.seed.brandId,
    businessUnitId: choice.seed.businessUnitId || newDraft().businessUnitId,
    regionIds: choice.seed.regionIds,
    ownerStakeholderId: choice.seed.ownerStakeholderId || newDraft().ownerStakeholderId,
    ...budgetDraftOf(Math.round(choice.seed.budget)),
    kpiIds: choice.seed.kpiIds,
  });
  const pickLine = (lineId: string, base: CampaignDraft | null) => {
    const choice = lineId === NO_PICK ? null : lineCampaign.choiceOf(lineId);
    setFromLine(choice);
    setGoalId(choice?.seed.goalId ?? "");
    if (choice) setDraft(draftFromLine(choice));
    else if (base) setDraft({ ...base, budget: "", budgetHeld: undefined });
  };
  const openNew = () => {
    setFromLine(null);
    setGoalId("");
    setDraft(newDraft());
  };

  /* PLAN-012: "Create campaign" on a funded line lands here with ?planLine=, once. */
  const lineParam = searchParams.get(PLAN_LINE_PARAM);
  useEffect(() => {
    if (!lineParam) return;
    const choice = lineCampaign.choiceOf(lineParam);
    const blocked = choice ? campaignFromLineBlock(choice.line) : "This plan line no longer exists.";
    const next = new URLSearchParams(searchParams);
    next.delete(PLAN_LINE_PARAM);
    setSearchParams(next, { replace: true });
    if (!canAuthor) return;
    if (blocked || !choice) return void toast.error("Campaign not opened", { description: blocked ?? undefined });
    setFromLine(choice);
    setGoalId(choice.seed.goalId);
    setDraft(draftFromLine(choice));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read the query once, when it arrives
  }, [lineParam]);

  /* The same rule the button reads, now with the draft's brand: a Brand Manager
     opens campaigns only on the brands they hold. */
  const createRefusal = (d: CampaignDraft): string | null =>
    campaignCreateRefusal(
      role,
      agencyScope,
      { id: d.brandId, name: brandName(d.brandId) },
      limited ? permitted.brands.map((b) => b.id) : null,
    );
  const draftRefusal = draft ? createRefusal(draft) : null;
  /* CAMP-003: a campaign serves a goal of its brand; required wherever the brand has one. */
  const goalMissing = draft !== null && goalId === "" && lineCampaign.goalsFor(draft.brandId).length > 0;
  const draftErrors = draft
    ? [
        ...(draftRefusal ? [draftRefusal] : []),
        ...(goalMissing ? [GOAL_REQUIRED] : []),
        ...validateCampaignDraft(draft),
      ]
    : [];
  /* CAMP-003: a name close to a running campaign of the brand is warned about, not refused. */
  const similar = draft
    ? similarCampaign(draft.name, draft.brandId, brandName(draft.brandId), db.campaigns)
    : null;

  const createCampaign = (): void => {
    if (!draft) return;
    // Belt and braces against a stale dialog: the button is only rendered for
    // a creating role, and the write refuses anyone else with the reason.
    const refusal = createRefusal(draft);
    if (refusal) {
      toast.error("Campaign not created", { description: refusal });
      return;
    }
    if (draftErrors.length > 0) return;
    /* PLAN-012: a campaign from a funded line spends what finance funded, not a typed figure. */
    const fields = campaignDraftFields(fromLine ? { ...draft, ...budgetDraftOf(Math.round(fromLine.seed.budget)) } : draft);
    const newId = campaignsCol.createIn(
      {
        ...fields,
        ...(fromLine?.seed.strategyId ? { strategyId: fromLine.seed.strategyId } : {}),
        /* Every campaign starts at the lifecycle origin. Letting the create
           form pick a status would put a record straight into Live or
           Completed without any of the transitions — and its spend, KPI and
           stage numbers would be describing a history that never happened. */
        status: "Draft",
        workflowId: CAMPAIGN_WORKFLOW_ID,
        createdAt: DEMO_NOW_ISO,
        updatedAt: DEMO_NOW_ISO,
      },
      "CMP-",
    );
    /* Anyone but the Campaign Manager opening a campaign tells the Campaign Manager. */
    const notice = campaignCreatedNotice({
      creatorRole: role,
      creatorName: db.stakeholders.find((s) => s.role === role)?.name ?? role,
      campaignId: newId,
      campaignName: fields.name,
      ownerRoleStakeholderId: db.stakeholders.find((s) => s.role === CAMPAIGN_OWNER_ROLE)?.id,
      at: DEMO_NOW_ISO,
    });
    if (notice) notifications.createIn(notice);
    /* WF-001 step 4: the campaign carries its goal and focus area; a funded line links to it, gets a brief, and the owner is told. */
    const creator = db.stakeholders.find((s) => s.role === role);
    lineCampaign.afterCreate({
      campaignId: newId,
      campaignName: fields.name,
      ownerId: fields.ownerStakeholderId,
      creatorId: creator?.id ?? role,
      creatorName: creator?.name ?? role,
      choice: fromLine,
      goalId,
    });
    setFromLine(null);
    setGoalId("");
    setDraft(null);
    toast.success(`Created draft campaign '${fields.name}'`, {
      description: `${newId} · ${fields.kpiIds.length === 0 ? "no KPIs attached yet" : `${fields.kpiIds.length} KPI${fields.kpiIds.length === 1 ? "" : "s"} attached`}`,
      action: { label: "Open", onClick: () => navigate(`/campaigns/${newId}`) },
    });
  };

  const exportRows = () =>
    filtered.map((c) => ({
      Campaign: c.name,
      Type: campaignTypeLabel(c.campaignType),
      Brand: brandName(c.brandId),
      "Business unit": buName(c.businessUnitId),
      Regions: regionCodes(c.regionIds),
      "Start date": c.startDate,
      "End date": c.endDate,
      // Agency users have no budget visibility (blueprint)
      ...(agencyScope ? {} : { Budget: canSeeField(role, "budget.line") ? c.budgetAllocation : MASK }),
      Owner: ownerName(c.ownerStakeholderId),
      Status: c.status,
    }));

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Campaigns"
        description={
          proposed > 0
            ? `Every campaign in scope, with budget and ownership · ${proposed} proposed awaiting review`
            : "Every campaign in scope, with budget and ownership"
        }
        actions={
          <>
            <Input
              value={filters.search}
              onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
              placeholder="Search campaigns"
              className="h-9 w-52"
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  Status
                  {filters.statuses.length > 0 && ` (${filters.statuses.length})`}
                  <ChevronDown className="ml-1 h-3.5 w-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuLabel>Filter by status</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {CAMPAIGN_STATUSES.map((status) => (
                  <DropdownMenuCheckboxItem
                    key={status}
                    checked={filters.statuses.includes(status)}
                    onCheckedChange={(checked) => toggleStatus(status, checked)}
                    onSelect={(e) => e.preventDefault()}
                  >
                    {status}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  Origin
                  {originFilter !== "all" && `: ${ORIGIN_FILTER_LABELS[originFilter]}`}
                  <ChevronDown className="ml-1 h-3.5 w-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>Proposed or authored</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuRadioGroup
                  value={originFilter}
                  onValueChange={(value) =>
                    setFilters((prev) => ({ ...prev, origin: value as OriginFilter }))
                  }
                >
                  {(Object.keys(ORIGIN_FILTER_LABELS) as OriginFilter[]).map((key) => (
                    <DropdownMenuRadioItem key={key} value={key}>
                      {ORIGIN_FILTER_LABELS[key]}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  Saved views
                  <ChevronDown className="ml-1 h-3.5 w-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel>Saved views</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {views.length === 0 ? (
                  <div className="px-2 py-1.5 text-xs text-muted-foreground">
                    No saved views yet
                  </div>
                ) : (
                  views.map((view) => (
                    <DropdownMenuItem
                      key={view.name}
                      onSelect={() => applyView(view.name)}
                      className="flex items-center justify-between gap-2"
                    >
                      <span className="truncate">{view.name}</span>
                      <button
                        type="button"
                        aria-label={`Delete view ${view.name}`}
                        className="rounded p-0.5 text-muted-foreground hover:text-destructive"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          deleteView(view.name);
                        }}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </DropdownMenuItem>
                  ))
                )}
                <DropdownMenuSeparator />
                <div
                  className="flex items-center gap-2 p-2"
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  <Input
                    value={viewName}
                    onChange={(e) => setViewName(e.target.value)}
                    placeholder="View name"
                    className="h-8"
                  />
                  <Button
                    size="sm"
                    disabled={viewName.trim() === ""}
                    onClick={() => {
                      saveView(viewName, filters);
                      setViewName("");
                    }}
                  >
                    Save
                  </Button>
                </div>
              </DropdownMenuContent>
            </DropdownMenu>
            <ExportButton filename="campaigns.csv" rows={exportRows} disabled={filtered.length === 0} />
            {/* Authoring is gated by role AND by agency scope — an Agency User
                reaches this list through assigned activities, which is read
                access to someone else's campaign, never authorship. */}
            {canAuthor && (
              <Button size="sm" onClick={openNew}>
                <Plus className="mr-1 h-3.5 w-3.5" />
                New campaign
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

      {campaigns.length === 0 ? (
        <EmptyState
          icon={Megaphone}
          title="No campaigns in this scope"
          hint={
            agencyScope
              ? `No campaign is assigned to ${agencyScope.agencyName ?? "your agency"}${
                  activeScope.length > 0 ? ` within ${activeScope.join(", ")}` : ""
                }. Assignment happens when an activity on a campaign is given to the agency.`
              : activeScope.length > 0
                ? `Nothing matches the scope in force (${activeScope.join(", ")}). Widen the brand, business unit, or region filters in the top bar to see more campaigns.`
                : "The database holds no campaigns yet, so there is nothing to scope."
          }
        />
      ) : (
        <>
          <StatusFilterCards
            label="Filter campaigns by status"
            options={statusCards}
            value={statusCardValue}
            onChange={pickStatusCard}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs tabular-nums text-muted-foreground">
              Showing {filtered.length} of {campaigns.length} in scope
            </p>
            <SegmentedToggle<ListLayout>
              label="Campaigns layout"
              options={LAYOUT_OPTIONS}
              value={layout}
              onChange={setLayout}
            />
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon={SearchX}
              title="No campaigns match these filters"
              hint={`None of the ${campaigns.length} campaigns in scope ${
                campaigns.length === 1 ? "is" : "are"
              } ${activeFilters.join(" and ")}.`}
              action={{ label: "Clear filters", onClick: () => setFilters(EMPTY_FILTERS) }}
            />
          ) : layout === "timeline" ? (
            <Card>
              <CardHeading
                title="Timeline"
                description={
                  <>
                    One bar per campaign from its start date to its end date, banded by brand and
                    coloured by status. Select a bar to open the campaign.
                  </>
                }
                right={
                  <>
                    <CountChip>
                      {filtered.length} of {campaigns.length}
                    </CountChip>
                  </>
                }
                className="pb-2"
              />
              <CardContent className="pb-4">
                {/* Drawn from `filtered`, the list the grid shows, so the agency
                    scope, the top-bar scope and every filter hold here too. */}
                <CampaignTimeline
                  campaigns={filtered}
                  statusOrder={CAMPAIGN_STATUSES}
                  brandName={brandName}
                  ownerName={ownerName}
                  detailOf={(c) => {
                    const blocker = blockerFor(db, "Campaign", c.id, c.status);
                    return blocker ? `${c.status} · ${redact(blockerSummary(blocker))}` : c.status;
                  }}
                />
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="min-w-[13rem]">Campaign</TableHead>
                      <TableHead>Brand</TableHead>
                      <TableHead>Business unit</TableHead>
                      <TableHead>Regions</TableHead>
                      <TableHead>Dates</TableHead>
                      {!agencyScope && <TableHead className="text-right">Budget</TableHead>}
                      <TableHead className="min-w-[9rem]">Owner</TableHead>
                      <TableHead className="w-56">Status</TableHead>
                      <TableHead className="w-10">
                        <span className="sr-only">Open</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((c) => {
                      const origin = originOf(db, "Campaign", c.id);
                      const blocker = blockerFor(db, "Campaign", c.id, c.status);
                      const lateLine = campaignLateLine(c, executionRecords.find((r) => r.id === c.id), TODAY);
                      return (
                      <TableRow key={c.id} className={proposedRowClass(origin.origin)}>
                        <TableCell>
                          <span className="flex flex-wrap items-center gap-2">
                            <Link
                              to={`/campaigns/${c.id}`}
                              className="font-medium text-info hover:underline"
                            >
                              {c.name}
                            </Link>
                            <OriginChip info={origin} />
                          </span>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                            <span className="font-mono">{c.id}</span>
                            <span aria-hidden="true">·</span>
                            <span>{campaignTypeLabel(c.campaignType)}</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-sm">{brandName(c.brandId)}</TableCell>
                        <TableCell className="text-sm">{buName(c.businessUnitId)}</TableCell>
                        <TableCell className="text-sm">{regionCodes(c.regionIds)}</TableCell>
                        <TableCell className="whitespace-nowrap text-sm tabular-nums">
                          {campaignWindowLabel(c.startDate, c.endDate, TODAY)}
                        </TableCell>
                        {!agencyScope && (
                          <TableCell className="text-right text-sm tabular-nums">
                            <Masked field="budget.line" value={fmtCurrency(c.budgetAllocation)} />
                          </TableCell>
                        )}
                        <TableCell className="text-sm">{ownerName(c.ownerStakeholderId)}</TableCell>
                        <TableCell>
                          {/* The blocker line needs a DEFINITE max width, not
                              `max-w-full`: a percentage resolves against a cell
                              that auto-layout has already sized to its content, so
                              the `w-56` above was ignored and the column grew to
                              fit the longest blocker string — 435px, pushing 241px
                              of the table off the right edge at 1280. */}
                          <div className="flex min-w-0 flex-col items-start gap-1">
                            <StatusBadge status={c.status} />
                            {lateLine && (
                              <span className="text-xs font-medium text-destructive" data-testid="campaign-late">{lateLine}</span>
                            )}
                            {blocker && (
                              // Bounding the width makes long blockers ellipsise,
                              // so the full line has to stay readable somewhere.
                              <span className="block max-w-48" title={redact(blockerSummary(blocker))}>
                                <BlockerLine blocker={blocker} className="max-w-full" />
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="px-2 text-right">
                          {/* The campaign name is the way in for the keyboard and
                              for a screen reader. This repeats it for the pointer
                              only, so it stays out of the tab order and is not
                              announced a second time. */}
                          <Link
                            to={`/campaigns/${c.id}`}
                            tabIndex={-1}
                            aria-hidden="true"
                            className="inline-flex rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </Link>
                        </TableCell>
                      </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {/* ------------------------------------------------------------ */}
      {/* New campaign                                                  */}
      {/* ------------------------------------------------------------ */}
      <Dialog
        open={draft !== null}
        onOpenChange={(open) => {
          if (!open) setDraft(null);
        }}
      >
        <DialogContent className="sm:max-w-lg lg:max-w-4xl">
          <DialogHeader>
            <DialogTitle>New campaign</DialogTitle>
            <DialogDescription>
              Creates a Draft campaign. It moves through the lifecycle from its own
              page, where the legal transitions are offered.
            </DialogDescription>
          </DialogHeader>

          {draft && (
            <>
              <div className="max-h-[60vh] overflow-y-auto pr-1">
                {/* Beside the form on a wide screen, so the lessons show without scrolling. */}
                <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
                  <div className="space-y-4">
                  {/* CAMP-003: the plan line and the goal a campaign serves. A funded line fills the rest. */}
                  <div className="grid gap-3 sm:grid-cols-2" data-testid="campaign-plan-link">
                    <div className="space-y-1.5">
                      <Label htmlFor="campaign-new-plan-line">Plan line</Label>
                      <Select value={fromLine?.line.id ?? NO_PICK} onValueChange={(v) => pickLine(v, draft)}>
                        <SelectTrigger id="campaign-new-plan-line" aria-label="Plan line">
                          <SelectValue placeholder="No plan line" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NO_PICK}>No plan line</SelectItem>
                          {lineCampaign.funded
                            .filter((l) => l.id === fromLine?.line.id || !createRefusal({ ...draft, brandId: l.brandId }))
                            .map((l) => (
                              <SelectItem key={l.id} value={l.id}>{l.name} · {fmtCurrency(l.planned)}</SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-muted-foreground">
                        {fromLine ? `From ${fromLine.line.id}. The budget is fixed at the funded ${fmtCurrency(fromLine.seed.budget)}.` : "Funded plan lines with no campaign yet."}
                      </p>
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1">
                        <Label htmlFor="campaign-new-goal">Goal</Label>
                        <RequiredMark />
                      </div>
                      <Select value={goalId || NO_PICK} onValueChange={(v) => setGoalId(v === NO_PICK ? "" : v)} disabled={fromLine !== null}>
                        <SelectTrigger id="campaign-new-goal" aria-label="Goal">
                          <SelectValue placeholder="No goal" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NO_PICK}>No goal</SelectItem>
                          {(fromLine && goalId ? [{ id: goalId, title: lineCampaign.goalTitle(goalId) }] : lineCampaign.goalsFor(draft.brandId)).map((g) => (
                            <SelectItem key={g.id} value={g.id}>{g.title}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-muted-foreground" data-testid="campaign-new-focus">
                        {fromLine?.seed.focusAreaId ? `Focus area: ${lineCampaign.focusName(fromLine.seed.focusAreaId)}` : "The brand's own goals."}
                      </p>
                    </div>
                  </div>
                  <CampaignFormFields
                    db={db}
                    draft={draft}
                    onChange={(next) => setDraft(fromLine ? { ...next, ...budgetDraftOf(Math.round(fromLine.seed.budget)) } : next)}
                    idPrefix="campaign-new"
                    userId={userId}
                    budgetFixed={fromLine ? fmtCurrency(fromLine.seed.budget) : undefined}
                  />
                  </div>
                  {/* The draft carries a brand but no channel or focus area yet. */}
                  <LessonSuggestions brandId={draft.brandId} />
                </div>
              </div>
              {similar && (
                <p role="status" className="rounded-md border border-warning/40 bg-warning/10 p-2 text-xs" data-testid="campaign-similar">
                  {similarCampaignWarning(similar)}
                </p>
              )}
              <DraftErrors errors={draftErrors} />
            </>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)}>
              Cancel
            </Button>
            <Button
              onClick={createCampaign}
              disabled={draft === null || draftErrors.length > 0}
            >
              <Plus className="mr-1 h-4 w-4" />
              Create draft
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
