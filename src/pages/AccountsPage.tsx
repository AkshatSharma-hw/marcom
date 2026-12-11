/**
 * M2.3 Targeting and Account-Based Marketing. `/accounts` is the scored account
 * list, `/accounts/:id` one account: hierarchy, buying committee, plan, plays,
 * engagement timeline and pipeline. B2B only: a B2C brand in scope shows no
 * account and no committee card, and points at audience tiers instead (SC-01).
 *
 * The rules live in src/data/enterprise/accounts.ts; this file renders them and
 * writes through the DataStore, which audits every change. Salesforce and the
 * audience sync are simulated and labelled as such.
 */

import { convertsForDisplay, shownCurrency, shownToHeld } from "@/lib/money";
import { useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import {
  ArrowDown, ArrowLeft, ArrowUp, ArrowUpDown, Building2, CalendarDays, ChevronDown, ChevronRight, Globe,
  Landmark, Lightbulb, Lock, Mail, Megaphone, Phone, Plus, SearchX, Trash2, TrendingUp,
  UserPlus, Users, X, type LucideIcon,
} from "lucide-react";

import { CardHeading } from "@/components/platform/CardHeading";
import { cardIconFor } from "@/components/platform/cardIcon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { ExternalDataLabel, ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { Masked } from "@/components/marcomm/Masked";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { ChannelMixCard } from "@/components/accounts/ChannelMixCard";
import { IntentTrendCard } from "@/components/accounts/IntentTrendCard";
import { PlanTimeline } from "@/components/accounts/PlanTimeline";
import { PlaysTimeline } from "@/components/accounts/PlaysTimeline";
import { ShortMoney } from "@/components/platform/ShortMoney";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { CountChip } from "@/components/platform/CountChip";
import { SectionHeading } from "@/components/platform/SectionHeading";

import { getEnterpriseDB, type EnterpriseDB } from "@/data/enterprise";
import {
  ACCOUNT_TIERS, BUYING_ROLES,
  PIPELINE_LAST_SYNC, PIPELINE_SOURCE, PLAN_REVIEW_DAYS, PLAY_KINDS,
  SYNC_CYCLE_MINUTES, TOUCH_CHANNELS, TOUCH_CHANNEL_LABELS,
  accountAuditEntries, accountCellValue, accountColumns, accountCsvRows, accountHierarchy, accountListTiles, accountRecordIds,
  accountScopeMode, accountsFlavour, accountsInScope, accountsWords, addDays, assignmentsForBrand, canEditAccount, canRunPlays, isAccountOwner, logCustomerMeeting, playsReadOnlyLine,
  committeeForScope, completePlayTask, contactFromDraft, creativeApprovedNotice, defaultAccountView, fmtMoney, getAccountsSeed,
  isPaidPlay, lastOrder, listingText, monthLabel, nextPromotionText, paidPlayNotices, paidPlayRoute, playTaskBlock, playTaskStep, playTaskWaitingLine, playsForAccount,
  promoCompliant, sellInUsd, startPlay, termsText, tradeFactsOf, tradeListTiles,
  individualsEmptyState, intentDelta, isIntentRising, isPlanReviewDue, milestoneState,
  mixedBrandLabel, nextReviewOn, opportunitiesFor, opportunityFromDraft,
  opportunityStatus, overdueMilestones, ownerOptions, pipelineSummary, planFromDraft,
  playDestinations, queryAccounts, removePlay, showsPipelineSuggestion, sizeBand,
  timelineFor, toUsd, toggleSort, validateContactDraft, validateOpportunityDraft, validatePlanDraft,
  validatePlayDraft,
  type Account, type AccountColumn, type AccountContact, type AccountListContext,
  type AccountListView, type AccountPlan, type AccountSortKey, type AccountTouch, type AudienceSync,
  type BuyingRole, type ContactDraft, type EngagementStatus, type FieldErrors, type Opportunity,
  type OpportunityDraft, type OpportunityStatus, type PlanDraft,
  type PlayAssignment, type PlayDraft, type PlayLedger, type PlayTask, type SyncStatus,
  type TouchChannel, type AccountsWords, type TradeAccountFacts, type MeetingDraft,
} from "@/data/enterprise/accounts";
import { DEMO_NOW_ISO, TODAY } from "@/data/selectors/campaignSelectors";
import type { Notification, SeedDB } from "@/data/types";
import { accountsForViewer, plansWithAccountOwner, routablePeople } from "@/data/enterprise/access";
import { canDecideStep } from "@/data/enterprise/orgApproval";
import { getSeedDB } from "@/data/seed";
import { useLiveDB, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";
import { NAV_LABELS } from "@/lib/navLabels";
import { useSavedViews } from "@/hooks/useSavedViews";
import { ExportButton } from "@/components/marcomm/ExportButton";
import { fmtCompact, fmtCurrency, fmtDate, fmtDateShort, fmtStamp, plural } from "@/lib/format";
import { canReachPath, useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";
import { useAuditRecords, useCollection } from "@/store/DataStore";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { scopeLabelOf } from "@/data/enterprise/scopeLabel";
import { DEFAULT_LOCALE } from "@/lib/i18n";

/* Each word below is what StatusBadge maps to the right tone in
   docs/STATE_TAXONOMY.md; the visible label is passed as children. */
const ENGAGEMENT_TONE: Record<EngagementStatus, string> = {
  Engaged: "on track",
  Warming: "in progress",
  "Not engaged": "planned",
};
const SYNC_TONE: Record<SyncStatus, string> = { Syncing: "running", Stopping: "queued", Stopped: "planned" };
const SYNC_LABEL: Record<SyncStatus, string> = {
  Syncing: "Syncing",
  Stopping: "Stops next cycle",
  Stopped: "Stopped",
};
const TASK_TONE: Record<PlayTask["status"], string> = { Open: "planned", Done: "completed", Cancelled: "withdrawn" };
const OPPORTUNITY_TONE: Record<OpportunityStatus, string> = { Open: "in progress", Won: "completed", Lost: "withdrawn" };
const MILESTONE_TONE = { Overdue: "at risk", Done: "completed", Upcoming: "planned" } as const;
const TOUCH_ICONS: Record<TouchChannel, LucideIcon> = {
  email: Mail,
  social: Megaphone,
  web: Globe,
  event: CalendarDays,
  sales: Phone,
};
const NO_OWNER = "none";

/* ------------------------------------------------------------------ */
/* Store and shared bits                                               */
/* ------------------------------------------------------------------ */

function useAccountsStore() {
  const seed = getAccountsSeed();
  const { role, userId } = useRole();
  const held = useHeldCollection<Account>("accounts.records", seed.accounts);
  /* FR-X4.02. Brand scope first, then the owner rule for sales and customer success. */
  const accounts = useMemo(
    () => ({ ...held, records: accountsForViewer(held.records, role, userId) }),
    [held, role, userId],
  );
  const heldPlans = useHeldCollection<AccountPlan>("accounts.plans", seed.plans);
  /* ACC-003: the account owner is the plan owner. */
  const plans = useMemo(
    () => ({ ...heldPlans, records: plansWithAccountOwner(heldPlans.records, seed.accounts) }),
    [heldPlans, seed.accounts],
  );
  /* ACC-003: the account owner owns its plays and the responses to their tasks; an
     approval task stays with the approver it was routed to. */
  const heldAssignments = useHeldCollection<PlayAssignment>("accounts.playAssignments", seed.assignments);
  const assignments = useMemo(
    () => ({ ...heldAssignments, records: plansWithAccountOwner(heldAssignments.records, seed.accounts) }),
    [heldAssignments, seed.accounts],
  );
  const heldTasks = useHeldCollection<PlayTask>("accounts.tasks", seed.tasks);
  const tasks = useMemo(
    () => ({
      ...heldTasks,
      records: heldTasks.records.map((t) => (t.approvalStep ? t : plansWithAccountOwner([t], seed.accounts)[0])),
    }),
    [heldTasks, seed.accounts],
  );
  return {
    seed,
    accounts,
    contacts: useHeldCollection<AccountContact>("accounts.contacts", seed.contacts),
    plans,
    assignments,
    tasks,
    syncs: useHeldCollection<AudienceSync>("accounts.syncs", seed.syncs),
    opportunities: useHeldCollection<Opportunity>("accounts.opportunities", seed.opportunities),
    touches: useHeldCollection<AccountTouch>("accounts.touches", seed.touches),
  };
}

type Store = ReturnType<typeof useAccountsStore>;

const ledgerOf = (store: Store): PlayLedger => ({
  assignments: store.assignments.records,
  tasks: store.tasks.records,
  syncs: store.syncs.records,
});

interface Env {
  db: SeedDB;
  edb: EnterpriseDB;
  store: Store;
  /** The brand in scope, if any. */
  brandId?: string;
  scopeText: string;
  personName: (stakeholderId: string) => string;
  brandName: (brandId: string) => string;
  /** ACC-001. The company's accounts are trade accounts, worded and shown as such. */
  trade: boolean;
  words: AccountsWords;
  facts: (accountId: string) => TradeAccountFacts | undefined;
}

interface TabProps {
  env: Env;
  account: Account;
  canEdit: boolean;
  /** ACC-003. Runs the plays and answers their tasks: the account owner on a trade account. */
  canRunPlays: boolean;
  onAssign: () => void;
  onCreateOpportunity: () => void;
}

const toggled = <T,>(list: T[], item: T): T[] =>
  list.includes(item) ? list.filter((value) => value !== item) : [...list, item];

/** A draft plus its field errors; a refused save keeps the draft as typed. */
function useDraft<D, E extends object>(initial: D) {
  const [draft, setDraft] = useState<D>(initial);
  const [errors, setErrors] = useState<E>({} as E);
  const update = (patch: Partial<D>): void => setDraft((prev) => ({ ...prev, ...patch }));
  /** Records the errors and says whether the draft may be saved. */
  const check = (found: E): boolean => {
    setErrors(found);
    return Object.keys(found).length === 0;
  };
  return { draft, update, errors, check };
}

function Field(props: { label: string; htmlFor?: string; error?: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={props.htmlFor}>{props.label}</Label>
      {props.children}
      {props.error && <p className="text-xs text-destructive">{props.error}</p>}
    </div>
  );
}

function TextField(props: {
  id: string; label: string; value: string; error?: string; type?: string; onChange: (value: string) => void;
}) {
  return (
    <Field label={props.label} htmlFor={props.id} error={props.error}>
      <Input id={props.id} type={props.type} value={props.value} onChange={(e) => props.onChange(e.target.value)} />
    </Field>
  );
}

function SelectBox<T extends string>(props: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  error?: string;
  /** A filter control: no visible label, and no room for an error. */
  bare?: string;
}) {
  const control = (
    <Select value={props.value} onValueChange={(next) => props.onChange(next as T)}>
      <SelectTrigger aria-label={props.label} className={props.bare}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {props.options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
  return props.bare ? control : <Field label={props.label} error={props.error}>{control}</Field>;
}

/** Errors show beside the field, with this summary at the top of the form. */
function FormDialog(props: {
  title: string; description: string; errors: object; submitLabel: string;
  onSubmit: () => void; onClose: () => void; children: ReactNode;
  /** Kept mounted, out of sight, while a confirm on top of it is open. */
  hidden?: boolean;
}) {
  const count = Object.keys(props.errors).length;
  return (
    <Dialog open={!props.hidden} onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{props.title}</DialogTitle>
          <DialogDescription>{props.description}</DialogDescription>
        </DialogHeader>
        {count > 0 && (
          <p role="alert" className="rounded-md border border-destructive/30 p-2 text-sm text-destructive">
            Fix {plural(count, "field")} before saving. Nothing you entered has been lost.
          </p>
        )}
        <div className="max-h-[60vh] space-y-3 overflow-y-auto p-1">{props.children}</div>
        <DialogFooter>
          <Button variant="outline" onClick={props.onClose}>Cancel</Button>
          <Button onClick={props.onSubmit}>{props.submitLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-sm font-medium">{children}</div>
    </div>
  );
}

function PanelIcon({ title }: { title: ReactNode }) {
  const Icon = cardIconFor(title);
  return <Icon />;
}

/** `label` sits beside the title, for the outside tool the panel's data comes in from. */
function Panel(props: {
  title: ReactNode; label?: ReactNode; note?: ReactNode; action?: ReactNode; flush?: boolean; className?: string; children: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <Card className={props.className}>
      <CardHeading
        title={props.label ? <span className="flex flex-wrap items-center gap-2">{props.title}{props.label}</span> : props.title}
        // The mark is still chosen from the words of the title when a label rides beside it.
        icon={props.icon ?? <PanelIcon title={props.title} />}
        description={props.note}
        right={props.action}
        className="pb-2"
      />
      <CardContent className={props.flush ? "p-0" : undefined}>{props.children}</CardContent>
    </Card>
  );
}

function ActionButton(props: {
  icon: LucideIcon; label: string; onClick: () => void; variant?: "outline" | "ghost"; disabled?: boolean;
}) {
  const Icon = props.icon;
  return (
    <Button size="sm" variant={props.variant} disabled={props.disabled} onClick={props.onClick}>
      <Icon className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
      {props.label}
    </Button>
  );
}

function SimulatedBar(props: { label: string; note: string; external?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {props.external}
        <Badge variant="outline" className="font-normal text-muted-foreground">{props.label}</Badge>
        <span className="text-xs text-muted-foreground">{props.note}</span>
      </div>
      <div className="flex gap-2">{props.children}</div>
    </div>
  );
}

/** Global KPI rule: definition on hover, then unit, period, refresh and source. */
function DefinedKpi(props: { label: string; value: ReactNode; definition: string; unit: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div tabIndex={0} className="h-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <KpiTile
            className="h-full"
            label={props.label}
            value={props.value}
            sub={`${props.unit} · as of ${fmtDateShort(TODAY)} · refreshed ${fmtStamp(PIPELINE_LAST_SYNC)} · seeded data`}
          />
        </div>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">{props.definition}</TooltipContent>
    </Tooltip>
  );
}

function ScoreCell({ value }: { value: number }) {
  return (
    <span className="flex items-center gap-2">
      <span className="w-6 text-right tabular-nums">{value}</span>
      <span aria-hidden="true" className="h-1.5 w-12 overflow-hidden rounded-full bg-muted">
        <span className="block h-full rounded-full bg-info" style={{ width: `${value}%` }} />
      </span>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function AccountsPage() {
  return (
    <ErrorBoundary>
      <AccountsPageContent />
    </ErrorBoundary>
  );
}

function AccountsPageContent() {
  const { id } = useParams();
  const navigate = useNavigate();
  const db = useLiveDB();
  const edb = useHeldSeed(getEnterpriseDB());
  const { brandId, businessUnitId, regionId, setScope } = useScope();
  const { role } = useRole();
  const store = useAccountsStore();

  const brandName = (value: string): string => brandLabel(db.brands, value);
  const personName = (value: string): string =>
    db.stakeholders.find((s) => s.id === value)?.name ?? value;
  const scopeText = scopeLabelOf({ brandId, businessUnitId, regionId }, db);
  const facts = (accountId: string) => tradeFactsOf(store.seed.trade, accountId);
  const trade = accountsFlavour() === "trade";
  const env: Env = { db, edb, store, brandId, scopeText, personName, brandName, trade, words: accountsWords(), facts };

  if (brandId && accountScopeMode(brandId, edb) === "individuals") {
    const copy = individualsEmptyState(brandName(brandId));
    return (
      <div className="space-y-4 p-6">
        <PageHeader title={NAV_LABELS.accounts} description={`Scope: ${scopeText}`} />
        <EmptyState
          icon={Users}
          title={copy.title}
          hint={copy.hint}
          action={
            canReachPath(role, "/audiences")
              ? { label: "Open audiences", onClick: () => navigate("/audiences") }
              : { label: "Show all brands", onClick: () => setScope({ brandId: undefined }) }
          }
        />
      </div>
    );
  }

  const inScope = accountsInScope(store.accounts.records, { brandId, businessUnitId, regionId }, edb);
  const clearScope = (): void =>
    setScope({ brandId: undefined, businessUnitId: undefined, regionId: undefined });

  return (
    <div className="space-y-4 p-6">
      {id ? (
        <AccountDetail env={env} accountId={id} inScope={inScope} />
      ) : (
        <AccountList env={env} inScope={inScope} onClearScope={clearScope} />
      )}
    </div>
  );
}

function MixedLabel({ env }: { env: Env }) {
  if (!env.brandId || accountScopeMode(env.brandId, env.edb) !== "mixed") return null;
  return (
    <p className="rounded-md border border-info/20 bg-info/5 px-3 py-2 text-sm text-muted-foreground">
      {mixedBrandLabel(env.brandName(env.brandId))}
    </p>
  );
}

/* ------------------------------------------------------------------ */
/* FR-2.3.01 account list                                              */
/* ------------------------------------------------------------------ */

function FilterToggle(props: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button size="sm" variant={props.on ? "default" : "outline"} aria-pressed={props.on} onClick={props.onClick}>
      {props.children}
    </Button>
  );
}

function SortHead(props: {
  label: string; sortKey: AccountSortKey; view: AccountListView; onSort: (key: AccountSortKey) => void;
}) {
  const { view, sortKey } = props;
  const active = view.sortKey === sortKey;
  const Icon = !active ? ArrowUpDown : view.sortDir === "asc" ? ArrowUp : ArrowDown;
  const ariaSort = !active ? "none" : view.sortDir === "asc" ? "ascending" : "descending";
  return (
    <TableHead aria-sort={ariaSort}>
      <button
        type="button"
        onClick={() => props.onSort(sortKey)}
        className="inline-flex items-center gap-1 whitespace-nowrap rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {props.label}
        <Icon className={cn("h-3 w-3", !active && "opacity-40")} aria-hidden="true" />
      </button>
    </TableHead>
  );
}

function CheckMenu<T extends string>(props: {
  label: string; items: readonly { value: T; label: string }[]; checked: T[]; onChange: (checked: T[]) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          {props.label}
          <ChevronDown className="ml-1 h-3.5 w-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {props.items.map((item) => (
          <DropdownMenuCheckboxItem
            key={item.value}
            checked={props.checked.includes(item.value)}
            onCheckedChange={() => props.onChange(toggled(props.checked, item.value))}
            onSelect={(e) => e.preventDefault()}
          >
            {item.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SavedViewsMenu(props: { view: AccountListView; onApply: (view: AccountListView) => void }) {
  const [name, setName] = useState("");
  const { views, saveView, applyView, deleteView } = useSavedViews<AccountListView>("accounts", props.onApply);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          Saved views
          <ChevronDown className="ml-1 h-3.5 w-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {views.length === 0 && <div className="px-2 py-1.5 text-xs text-muted-foreground">No saved views yet</div>}
        {views.map((saved) => (
          <DropdownMenuItem key={saved.name} onSelect={() => applyView(saved.name)} className="justify-between gap-2">
            <span className="truncate">{saved.name}</span>
            <button
              type="button"
              aria-label={`Delete view ${saved.name}`}
              className="rounded p-0.5 text-muted-foreground hover:text-destructive"
              onClick={(e) => {
                e.stopPropagation();
                deleteView(saved.name);
              }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <div className="flex items-center gap-2 p-2" onKeyDown={(e) => e.stopPropagation()}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="View name" className="h-8" />
          <Button
            size="sm"
            disabled={name.trim() === ""}
            onClick={() => {
              saveView(name, props.view);
              setName("");
            }}
          >
            Save
          </Button>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AccountList(props: { env: Env; inScope: Account[]; onClearScope: () => void }) {
  const { env, inScope, onClearScope } = props;
  const { db, store, brandId, scopeText, personName, brandName, trade, words } = env;
  const [view, setView] = useState<AccountListView>(() => defaultAccountView());
  const columns = accountColumns();
  const patch = (next: Partial<AccountListView>): void => setView((prev) => ({ ...prev, ...next }));
  const opportunities = store.opportunities.records;

  const ctx: AccountListContext = {
    ownerName: personName,
    brandName,
    regionName: (id) => db.regions.find((r) => r.id === id)?.code ?? id,
    openPipelineUsd: (accountId) =>
      pipelineSummary(opportunitiesFor(opportunities, accountId, brandId)).Open.usd,
    /* ACC-001: a trade account has no intent score and no pipeline to suggest from. */
    suggestedIds: new Set(
      trade ? [] : inScope.filter((a) => showsPipelineSuggestion(a, opportunities, brandId)).map((a) => a.id),
    ),
    ...(trade ? { trade: env.facts } : {}),
  };
  const rows = queryAccounts(inScope, view, ctx);
  const shown = columns.filter((c) => view.columns.includes(c.key));
  const filtering =
    view.search.trim() !== "" || view.tiers.length + view.ownerIds.length > 0 || view.suggestedOnly;
  const clearFilters = (): void => patch({ search: "", tiers: [], ownerIds: [], suggestedOnly: false });
  const onSort = (key: AccountSortKey): void => setView((prev) => toggleSort(prev, key));

  const cell = (account: Account, key: AccountColumn): ReactNode => {
    switch (key) {
      case "size":
        return (
          <span className="whitespace-nowrap text-muted-foreground">
            {sizeBand(account.employees)} · {fmtCompact(account.employees)}
          </span>
        );
      case "fit":
        return <ScoreCell value={account.fitScore} />;
      case "intent":
        return (
          <span className="flex items-center gap-1">
            <ScoreCell value={account.intentScore} />
            {isIntentRising(account) && (
              <TrendingUp className="h-3.5 w-3.5 text-primary" aria-label="Intent rising" />
            )}
          </span>
        );
      case "tier":
        return <Badge variant="outline" className="whitespace-nowrap">{account.tier}</Badge>;
      case "lastActivity":
        return <span className="whitespace-nowrap tabular-nums">{fmtDateShort(account.lastActivity)}</span>;
      case "openPipeline":
        return <span className="tabular-nums">{fmtCurrency(ctx.openPipelineUsd(account.id))}</span>;
      case "distribution": {
        const facts = env.facts(account.id);
        return facts ? <ScoreCell value={facts.numericDistributionPct} /> : null;
      }
      case "lastOrder": {
        const facts = env.facts(account.id);
        const order = facts && lastOrder(facts);
        return order ? (
          <span className="whitespace-nowrap tabular-nums">
            {monthLabel(order.period)} · {fmtMoney(order.valueUsd, "USD")}
          </span>
        ) : (
          <span className="text-muted-foreground">Orders through the parent</span>
        );
      }
      case "sellIn": {
        const facts = env.facts(account.id);
        return facts ? <span className="tabular-nums">{fmtMoney(sellInUsd(facts), "USD")}</span> : null;
      }
      default:
        return accountCellValue(account, key, ctx);
    }
  };

  return (
    <>
      <PageHeader
        title={NAV_LABELS.accounts}
        description={`Scope: ${scopeText}`}
        actions={
          <>
            <SavedViewsMenu view={view} onApply={setView} />
            <CheckMenu
              label="Columns"
              items={columns.map((c) => ({ value: c.key, label: c.label }))}
              checked={view.columns}
              onChange={(columns) => patch({ columns })}
            />
            <ExportButton
              filename="accounts.csv"
              rows={() => accountCsvRows(rows, view.columns, ctx)}
              disabled={rows.length === 0}
            />
          </>
        }
      />
      <MixedLabel env={env} />
      <ExternalSourcesStrip module="M2.3" />

      {inScope.length === 0 ? (
        <EmptyState
          icon={Landmark}
          title="No accounts in this scope"
          hint={words.emptyScopeHint(scopeText)}
          action={{ label: "Clear scope", onClick: onClearScope }}
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {(trade ? tradeListTiles(inScope, env.facts) : accountListTiles(inScope, ctx)).map((tile) => (
              <DefinedKpi key={tile.label} {...tile} />
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={view.search}
              onChange={(e) => patch({ search: e.target.value })}
              placeholder={words.searchPlaceholder}
              aria-label="Search accounts"
              className="h-8 w-56"
            />
            {ACCOUNT_TIERS.map((tier) => (
              <FilterToggle
                key={tier}
                on={view.tiers.includes(tier)}
                onClick={() => patch({ tiers: toggled(view.tiers, tier) })}
              >
                {tier}
              </FilterToggle>
            ))}
            <CheckMenu
              label={view.ownerIds.length > 0 ? `Owner (${view.ownerIds.length})` : "Owner"}
              items={ownerOptions(inScope, personName)}
              checked={view.ownerIds}
              onChange={(ownerIds) => patch({ ownerIds })}
            />
            {!trade && (
              <FilterToggle on={view.suggestedOnly} onClick={() => patch({ suggestedOnly: !view.suggestedOnly })}>
                Rising, no pipeline
              </FilterToggle>
            )}
            {filtering && (
              <Button size="sm" variant="ghost" onClick={clearFilters}>
                Clear filters
              </Button>
            )}
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {trade ? (
                <>
                  <ExternalDataLabel feed="m2.3-retail-crm-accounts" compact />
                  <ExternalDataLabel feed="m2.3-retailer-portals-listings" compact />
                  <ExternalDataLabel feed="m2.3-retail-crm-promotions" compact />
                  <ExternalDataLabel feed="m2.3-sap-sell-in" compact />
                </>
              ) : (
                <ExternalDataLabel feed="m2.3-salesforce-accounts" />
              )}
              <span className="text-xs text-muted-foreground">
                {rows.length} of {plural(inScope.length, "account")}
              </span>
            </div>
          </div>

          {rows.length === 0 ? (
            <EmptyState
              icon={SearchX}
              title="No accounts match these filters"
              hint={`None of the ${plural(inScope.length, "account")} in scope fits the filters set above.`}
              action={{ label: "Clear filters", onClick: clearFilters }}
            />
          ) : (
            <Card>
              <CardContent className="overflow-x-auto p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <SortHead label="Account" sortKey="name" view={view} onSort={onSort} />
                      {shown.map((c) => (
                        <SortHead key={c.key} label={c.label} sortKey={c.key} view={view} onSort={onSort} />
                      ))}
                      <TableHead className="w-10"><span className="sr-only">Open account</span></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((account) => (
                      <TableRow key={account.id}>
                        <TableCell>
                          <Link to={`/accounts/${account.id}`} className="font-medium text-info hover:underline">
                            {account.name}
                          </Link>
                          {account.brandIds.length > 1 && (
                            <div className="mt-0.5 text-xs text-muted-foreground">
                              Shared by {account.brandIds.map(brandName).join(" and ")}
                            </div>
                          )}
                        </TableCell>
                        {shown.map((c) => (
                          <TableCell key={c.key} className="text-sm">
                            {cell(account, c.key)}
                          </TableCell>
                        ))}
                        <TableCell className="w-10 text-right">
                          <Link
                            to={`/accounts/${account.id}`}
                            aria-label={`Open the record of ${account.name}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                          </Link>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Account page                                                        */
/* ------------------------------------------------------------------ */

type AccountTab = { value: string; label: string; Body: (props: TabProps) => ReactNode };

const ACCOUNT_TABS: AccountTab[] = [
  { value: "overview", label: "Overview", Body: OverviewTab },
  { value: "committee", label: "Buying committee", Body: CommitteeTab },
  { value: "plan", label: "Account plan", Body: PlanTab },
  { value: "plays", label: "Plays", Body: PlaysTab },
  { value: "timeline", label: "Engagement", Body: TimelineTab },
  { value: "pipeline", label: "Pipeline", Body: PipelineTab },
  { value: "history", label: "History", Body: HistoryTab },
];

/* ACC-001: a trade account's record. Pipeline becomes sell-in and trade terms; the B2B
   engagement timeline goes. Plays stay, for ACC-002. */
const TRADE_TABS: AccountTab[] = [
  { value: "overview", label: "Overview", Body: OverviewTab },
  { value: "committee", label: "Customer contacts", Body: CommitteeTab },
  { value: "plan", label: "Joint business plan", Body: PlanTab },
  { value: "listings", label: "Listings", Body: ListingsTab },
  { value: "promotions", label: "Promotions", Body: PromotionsTab },
  { value: "plays", label: "Plays", Body: PlaysTab },
  { value: "terms", label: "Trade terms", Body: TradeTermsTab },
  { value: "orders", label: "Orders", Body: OrdersTab },
  { value: "history", label: "History", Body: HistoryTab },
];

function AccountDetail(props: { env: Env; accountId: string; inScope: Account[] }) {
  const { env, accountId, inScope } = props;
  const { db, store, brandId, scopeText, personName, brandName, trade } = env;
  const { role, userId } = useRole();
  const navigate = useNavigate();
  const [tab, setTab] = useState("overview");
  const tabs = trade ? TRADE_TABS : ACCOUNT_TABS;
  const [assigning, setAssigning] = useState(false);
  const [creatingOpportunity, setCreatingOpportunity] = useState(false);
  const [loggingMeeting, setLoggingMeeting] = useState(false);

  const account = store.accounts.records.find((a) => a.id === accountId);
  if (!account || !inScope.some((a) => a.id === account.id)) {
    return (
      <EmptyState
        icon={Landmark}
        title={account ? `${account.name} is outside the active scope` : "Account not found"}
        hint={account ? `The active scope is ${scopeText}.` : `No account has the id ${accountId} in this pack.`}
        action={{ label: "Back to accounts", onClick: () => navigate("/accounts") }}
      />
    );
  }

  /* The signed-in person first: several people can share a role. */
  const actor = db.stakeholders.find((s) => s.id === userId) ?? db.stakeholders.find((s) => s.role === role);
  const canEdit = canEditAccount(role, account, actor);
  /* ACC-003: plays and responses are the owner's; only the owner logs a customer meeting. */
  const runsPlays = canRunPlays(role, account, actor);
  const owner = isAccountOwner(account, actor?.id ?? "");
  const facts = env.facts(account.id);
  const tabProps: TabProps = {
    env,
    account,
    canEdit,
    canRunPlays: runsPlays,
    onAssign: () => setAssigning(true),
    onCreateOpportunity: () => setCreatingOpportunity(true),
  };
  const delta = intentDelta(account);
  const startPlay = (): void => {
    setTab("plays");
    setAssigning(true);
  };

  return (
    <>
      <Link to="/accounts" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-3 w-3" aria-hidden="true" />
        All accounts
      </Link>
      <PageHeader
        title={account.name}
        description={
          trade && facts
            ? `${facts.channel} · ${account.tier} · Scope: ${scopeText}`
            : `${account.industry} · ${sizeBand(account.employees)} · Scope: ${scopeText}`
        }
      />
      <MixedLabel env={env} />
      <ExternalSourcesStrip module="M2.3" />

      <Card>
        <CardContent className="grid grid-cols-2 gap-4 p-4 md:grid-cols-3 xl:grid-cols-6">
          <Fact label="Tier">{account.tier}</Fact>
          {trade ? (
            <>
              <Fact label="Channel">{facts?.channel ?? "Not recorded"}</Fact>
              <Fact label="Listing status">{facts ? `${listingText(facts)} SKUs` : "Not recorded"}</Fact>
            </>
          ) : (
            <>
              <Fact label="Fit score">{account.fitScore}</Fact>
              <Fact label="Intent score">
                {account.intentScore}
                <span className="ml-1 text-xs font-normal text-muted-foreground">
                  {delta >= 0 ? "up" : "down"} {Math.abs(delta)} in six weeks
                </span>
              </Fact>
            </>
          )}
          <Fact label="Owner">{personName(account.ownerStakeholderId)}</Fact>
          <Fact label="Last activity">{fmtDate(account.lastActivity)}</Fact>
          <Fact label="Brands">{account.brandIds.map(brandName).join(", ")}</Fact>
        </CardContent>
      </Card>

      {!canEdit && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Lock className="h-3 w-3" aria-hidden="true" />
          Read only. Account plans are edited by the account owner, {personName(account.ownerStakeholderId)}.
        </p>
      )}
      {owner && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setLoggingMeeting(true)}>
            <Users className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Log a customer meeting
          </Button>
          <span className="text-xs text-muted-foreground">You own this account, its plan and its plays.</span>
        </div>
      )}

      {!trade && showsPipelineSuggestion(account, store.opportunities.records, brandId) && (
        <Card className="border-info/30 bg-info/5">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex min-w-0 items-start gap-3">
              <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-info" aria-hidden="true" />
              <div>
                <div className="text-sm font-medium">Intent is rising with no open pipeline</div>
                <p className="text-sm text-muted-foreground">
                  Intent is up {delta} points in six weeks. Start a play to reach the buying committee.
                </p>
              </div>
            </div>
            {canEdit && (
              <div className="flex shrink-0 gap-2">
                <Button size="sm" onClick={startPlay}>Start a play</Button>
                <Button size="sm" variant="outline" onClick={tabProps.onCreateOpportunity}>
                  Create opportunity (simulated)
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="h-auto flex-wrap justify-start">
          {tabs.map(({ value, label }) => (
            <TabsTrigger key={value} value={value}>{label}</TabsTrigger>
          ))}
        </TabsList>
        {tabs.map(({ value, Body }) => (
          <TabsContent key={value} value={value}>
            <Body {...tabProps} />
          </TabsContent>
        ))}
      </Tabs>

      {assigning && <AssignPlayDialog env={env} account={account} onClose={() => setAssigning(false)} />}
      {loggingMeeting && <MeetingDialog env={env} account={account} onClose={() => setLoggingMeeting(false)} />}
      {!trade && creatingOpportunity && (
        <OpportunityDialog env={env} account={account} onClose={() => setCreatingOpportunity(false)} />
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* SC-02 overview: hierarchy, sites, contacts                          */
/* ------------------------------------------------------------------ */

function OverviewTab({ env, account }: TabProps) {
  const { store, trade, words } = env;
  const { ancestors, children } = accountHierarchy(store.accounts.records, account.id);
  const relative = (other: Account, relation: string) => (
    <li key={other.id} className="text-sm">
      <Link to={`/accounts/${other.id}`} className="font-medium text-info hover:underline">
        {other.name}
      </Link>
      <span className="text-muted-foreground"> · {relation}</span>
    </li>
  );

  const contacts = store.contacts.records.filter((c) => c.accountId === account.id);
  const onCommittee = contacts.filter((c) => c.buyingRole).length;
  /* ACC-003: the customer meetings the account owner logged, newest first. */
  const meetings = store.touches.records
    .filter((t) => t.accountId === account.id && t.kind === "meeting")
    .sort((a, b) => b.date.localeCompare(a.date, DEFAULT_LOCALE));

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {!trade && <IntentTrendCard account={account} className="lg:col-span-2" />}
      {meetings.length > 0 && (
        <Panel
          title="Customer meetings"
          className="lg:col-span-2"
          note="Logged by the account owner."
          action={<CountChip>{plural(meetings.length, "meeting")}</CountChip>}
        >
          <ul className="divide-y" data-testid="customer-meetings">
            {meetings.map((m) => (
              <li key={m.id} className="py-2 text-sm">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-medium">{fmtDate(m.date)}</span>
                  {m.contactId && (
                    <span className="text-muted-foreground">
                      with {contacts.find((c) => c.id === m.contactId)?.name ?? m.contactId}
                    </span>
                  )}
                  {m.loggedBy && <span className="ml-auto text-xs text-muted-foreground">{env.personName(m.loggedBy)}</span>}
                </div>
                <p>{m.summary}</p>
                {m.nextStep && <p className="text-xs text-muted-foreground">Next step: {m.nextStep}</p>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Panel
        title="Hierarchy"
        label={<ExternalDataLabel feed={trade ? "m2.3-retail-crm-hierarchy" : "m2.3-salesforce-hierarchy"} />}
        note="Parent and subsidiary accounts, each opening its own record."
        action={<CountChip>{plural(ancestors.length + children.length, "linked account")}</CountChip>}
      >
        {ancestors.length + children.length === 0 ? (
          <p className="text-sm text-muted-foreground">Standalone account with no parent or subsidiaries.</p>
        ) : (
          <ul className="space-y-1">
            {ancestors.map((a) => relative(a, "parent"))}
            {children.map((a) => relative(a, "subsidiary"))}
          </ul>
        )}
      </Panel>
      <Panel
        title="Sites"
        label={<ExternalDataLabel feed={trade ? "m2.3-retail-crm-sites" : "m2.3-salesforce-sites"} />}
        note="Where the account operates."
        action={<CountChip>{plural(account.sites.length, "site")}</CountChip>}
      >
        <ul className="space-y-1">
          {account.sites.map((site) => (
            <li key={site.id} className="flex items-center gap-2 text-sm">
              <Building2 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              {site.city}, {site.country}
              <span className="text-muted-foreground">· {site.kind}</span>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel
        title="Contacts"
        label={<ExternalDataLabel feed={trade ? "m2.3-retail-crm-contacts" : "m2.3-salesforce-contacts"} />}
        className="lg:col-span-2"
        note={
          trade
            ? "Everyone known at the account, with their role and how engaged they are."
            : "Everyone known at the account, with their buying role and how engaged they are."
        }
        action={
          <CountChip>
            {plural(contacts.length, "contact")}
            {!trade && ` · ${onCommittee} on the committee`}
          </CountChip>
        }
      >
        {contacts.length === 0 && <p className="text-sm text-muted-foreground">No contacts on this account yet.</p>}
        <ul className="divide-y">
          {contacts.map((contact) => (
            <li key={contact.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
              <span className="font-medium">{contact.name}</span>
              <span className="text-muted-foreground">{contact.title}</span>
              <Masked field="contact.email" value={contact.email} />
              <span className="ml-auto text-xs text-muted-foreground">
                {contact.buyingRole ? words.roles[contact.buyingRole] : words.otherRole}
              </span>
              <StatusBadge status={ENGAGEMENT_TONE[contact.engagement]}>{contact.engagement}</StatusBadge>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* FR-2.3.02 buying committee                                          */
/* ------------------------------------------------------------------ */

/** A contact card: one of the four roles, or (on a trade account) the trade finance contact. */
type ContactSlot = BuyingRole | "other";

function CommitteeTab({ env, account, canEdit }: TabProps) {
  const { db, edb, store, brandId, trade, words } = env;
  const [adding, setAdding] = useState<ContactSlot | null>(null);
  const roleCards = committeeForScope(store.contacts.records, account.id, brandId, edb, words.roleOrder);
  /* ACC-001: a trade account's contacts include trade finance, outside the four roles. */
  const cards: { role: ContactSlot; contact: AccountContact | null }[] =
    trade && roleCards.length > 0
      ? [
          ...roleCards,
          { role: "other", contact: store.contacts.records.find((c) => c.accountId === account.id && c.buyingRole === null) ?? null },
        ]
      : roleCards;
  const filled = cards.filter((card) => card.contact).length;
  const engaged = cards.filter((card) => card.contact?.engagement === "Engaged").length;
  const label = (slot: ContactSlot): string => (slot === "other" ? words.otherRole : words.roles[slot]);

  return (
    <>
      <SectionHeading
        className="mb-3"
        icon={<Users />}
        title={words.committeeHeading}
        summary={`${filled} of ${cards.length} roles filled · ${engaged} engaged`}
        action={<ExternalDataLabel feed={trade ? "m2.3-retail-crm-contacts" : "m2.3-salesforce-contacts"} />}
      />
      <div className={cn("grid gap-3 sm:grid-cols-2", trade ? "xl:grid-cols-5" : "xl:grid-cols-4")}>
        {cards.map(({ role, contact }) => {
          const persona = db.customerPersonas.find((p) => p.id === contact?.personaId);
          return (
            <Panel key={role} title={label(role)} className={cn(!contact && "border-dashed")}>
              {contact ? (
                <div className="space-y-2">
                  <div>
                    <div className="text-sm font-medium">{contact.name}</div>
                    <div className="text-xs text-muted-foreground">{contact.title}</div>
                  </div>
                  <StatusBadge status={ENGAGEMENT_TONE[contact.engagement]}>{contact.engagement}</StatusBadge>
                  <div className="text-xs text-muted-foreground">
                    Last touch: {contact.lastTouch ? fmtDate(contact.lastTouch) : "none yet"}
                  </div>
                  {persona && <div className="text-xs text-muted-foreground">Persona: {persona.name}</div>}
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">No contact holds this role yet.</p>
                  {canEdit && (
                    <ActionButton icon={UserPlus} label="Add contact" variant="outline" onClick={() => setAdding(role)} />
                  )}
                </div>
              )}
            </Panel>
          );
        })}
      </div>
      {adding && (
        <AddContactDialog
          env={env}
          account={account}
          role={adding === "other" ? null : adding}
          onClose={() => setAdding(null)}
        />
      )}
    </>
  );
}

function AddContactDialog(props: { env: Env; account: Account; role: BuyingRole | null; onClose: () => void }) {
  const { env, account, role, onClose } = props;
  const { store, words } = env;
  const roleLabel = role ? words.roles[role] : words.otherRole;
  const { draft, update, errors, check } = useDraft<ContactDraft, FieldErrors<keyof ContactDraft>>({
    name: "",
    title: "",
    email: "",
  });

  const save = (): void => {
    if (!check(validateContactDraft(draft))) return;
    const personaId = role ? store.seed.personaByRole[role] : undefined;
    store.contacts.createIn(contactFromDraft(account.id, role, draft, store.contacts.records, personaId));
    toast.success(`${roleLabel} added to ${account.name}`);
    onClose();
  };

  return (
    <FormDialog
      title={`Add ${roleLabel.toLowerCase()}`}
      description={words.joins(account.name)}
      errors={errors}
      submitLabel={words.addSubmit}
      onSubmit={save}
      onClose={onClose}
    >
      <TextField id="contact-name" label="Name" value={draft.name} error={errors.name} onChange={(name) => update({ name })} />
      <TextField id="contact-title" label="Job title" value={draft.title} error={errors.title} onChange={(title) => update({ title })} />
      <TextField id="contact-email" label="Email" value={draft.email} error={errors.email} onChange={(email) => update({ email })} />
    </FormDialog>
  );
}

/* ------------------------------------------------------------------ */
/* FR-2.3.03 account plan                                              */
/* ------------------------------------------------------------------ */

function PlanTab({ env, account, canEdit }: TabProps) {
  const { store, brandId, personName, words } = env;
  const [draft, setDraft] = useState<PlanDraft | null>(null);
  const plan = store.plans.records.find((p) => p.accountId === account.id);
  const playNames = assignmentsForBrand(store.assignments.records, account.id, brandId)
    .filter((a) => a.status === "Active")
    .map((a) => store.seed.playLibrary.find((p) => p.id === a.playId)?.name ?? a.playId);
  const contactName = (id: string): string =>
    store.contacts.records.find((c) => c.id === id)?.name ?? id;
  if (!plan) {
    return (
      <EmptyState
        icon={Landmark}
        title={words.plansAreFor}
        hint={`${account.name} is ${account.tier}, so it runs on plays without a plan.`}
      />
    );
  }

  const overdue = overdueMilestones(plan).length;
  const completeMilestone = (id: string): void =>
    store.plans.updateIn(plan.id, {
      milestones: plan.milestones.map((m) => (m.id === id ? { ...m, completedOn: TODAY } : m)),
    });

  return (
    <div className="space-y-4">
      <Card>
        <CardHeading
          title="Objective"
          // The objective is the plan's own words, not a caption, so it keeps body size and colour.
          description={<span className="text-sm text-foreground">{plan.objective}</span>}
          right={
            canEdit && (
              <>
                <Button size="sm" variant="outline" onClick={() => store.plans.updateIn(plan.id, { lastReviewedOn: TODAY })}>
                  Mark reviewed
                </Button>
                <Button size="sm" variant="outline" onClick={() => setDraft({ ...plan })}>Edit plan</Button>
              </>
            )
          }
          className="pb-2"
        />
        <CardContent className="grid gap-4 md:grid-cols-4">
          <Fact label="Owner">{personName(plan.ownerStakeholderId)}</Fact>
          <Fact label="Monthly review">
            <span className="flex flex-wrap items-center gap-2">
              Next {fmtDateShort(nextReviewOn(plan))}
              {isPlanReviewDue(plan) && <StatusBadge status="at risk">Review due</StatusBadge>}
            </span>
          </Fact>
          <Fact label="Target stakeholders">
            {plan.targetStakeholderIds.map(contactName).join(", ") || "None chosen"}
          </Fact>
          <Fact label="Plays">{playNames.join(", ") || "None running"}</Fact>
        </CardContent>
      </Card>

      <PlanTimeline plan={plan} />

      <Panel
        title={<>Milestones {overdue > 0 && <StatusBadge status="at risk">{overdue} overdue</StatusBadge>}</>}
        action={<CountChip>{plan.milestones.filter((m) => m.completedOn).length} of {plan.milestones.length} completed</CountChip>}
      >
        <ul className="space-y-2">
          {plan.milestones.map((milestone) => {
            const state = milestoneState(milestone);
            return (
              <li
                key={milestone.id}
                className={cn(
                  "flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm",
                  state === "Overdue" && "border-warning/40 bg-warning/5",
                )}
              >
                <span className="min-w-0">
                  {milestone.title}
                  <span className="ml-2 text-xs text-muted-foreground">due {fmtDateShort(milestone.dueDate)}</span>
                </span>
                <span className="flex items-center gap-2">
                  <StatusBadge status={MILESTONE_TONE[state]}>{state}</StatusBadge>
                  {canEdit && state !== "Done" && (
                    <Button size="sm" variant="ghost" onClick={() => completeMilestone(milestone.id)}>
                      Mark done
                    </Button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="mt-2 text-xs text-muted-foreground">
          Plans are reviewed every {PLAN_REVIEW_DAYS} days. Overdue milestones wait on the plan owner.
        </p>
      </Panel>
      {draft && <PlanDialog env={env} account={account} plan={plan} initial={draft} onClose={() => setDraft(null)} />}
    </div>
  );
}

function PlanDialog(props: { env: Env; account: Account; plan: AccountPlan; initial: PlanDraft; onClose: () => void }) {
  const { env, account, plan, initial, onClose } = props;
  const { db, store } = env;
  const { draft, update, errors, check } = useDraft<PlanDraft, ReturnType<typeof validatePlanDraft>>(initial);
  const updateMilestone = (index: number, patch: Partial<PlanDraft["milestones"][number]>): void =>
    update({ milestones: draft.milestones.map((m, i) => (i === index ? { ...m, ...patch } : m)) });
  const dropMilestone = (index: number): void =>
    update({ milestones: draft.milestones.filter((_, i) => i !== index) });
  const contacts = store.contacts.records.filter((c) => c.accountId === account.id);

  const save = (): void => {
    check(validatePlanDraft(draft));
    const next = planFromDraft(plan.id, account.id, draft, plan.lastReviewedOn);
    if (!next) return;
    store.plans.updateIn(plan.id, next);
    toast.success(`${env.words.planTab} saved`);
    onClose();
  };

  return (
    <FormDialog
      title={env.words.planTab}
      description="A plan needs an owner before it can be saved."
      errors={errors}
      submitLabel="Save plan"
      onSubmit={save}
      onClose={onClose}
    >
      <Field label="Objective" htmlFor="plan-objective" error={errors.objective}>
        <Textarea id="plan-objective" value={draft.objective} onChange={(e) => update({ objective: e.target.value })} />
      </Field>
      <SelectBox
        label="Owner"
        error={errors.ownerStakeholderId}
        value={draft.ownerStakeholderId || NO_OWNER}
        onChange={(value) => update({ ownerStakeholderId: value === NO_OWNER ? "" : value })}
        options={[
          { value: NO_OWNER, label: "No owner" },
          ...db.stakeholders.map((s) => ({ value: s.id, label: s.name })),
        ]}
      />
      <Field label="Target stakeholders">
        <div>
          <CheckMenu
            label={`${draft.targetStakeholderIds.length} chosen`}
            items={contacts.map((c) => ({ value: c.id, label: `${c.name}, ${c.buyingRole ? env.words.roles[c.buyingRole] : c.title}` }))}
            checked={draft.targetStakeholderIds}
            onChange={(targetStakeholderIds) => update({ targetStakeholderIds })}
          />
        </div>
      </Field>
      <Field label="Milestones" error={errors.milestones}>
        <div className="space-y-2">
          {draft.milestones.map((milestone, index) => (
            <div key={milestone.id || `new-${index}`} className="flex items-center gap-2">
              <Input
                aria-label={`Milestone ${index + 1} title`}
                value={milestone.title}
                onChange={(e) => updateMilestone(index, { title: e.target.value })}
              />
              <Input
                aria-label={`Milestone ${index + 1} due date`}
                type="date"
                className="w-40 shrink-0"
                value={milestone.dueDate}
                onChange={(e) => updateMilestone(index, { dueDate: e.target.value })}
              />
              <Button size="icon" variant="ghost" aria-label={`Remove milestone ${index + 1}`} onClick={() => dropMilestone(index)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <ActionButton
            icon={Plus}
            label="Add milestone"
            variant="outline"
            onClick={() =>
              update({
                milestones: [...draft.milestones, { id: "", title: "", dueDate: addDays(TODAY, 30), completedOn: null }],
              })
            }
          />
        </div>
      </Field>
    </FormDialog>
  );
}

/* ------------------------------------------------------------------ */
/* FR-2.3.04 plays and audience sync                                   */
/* ------------------------------------------------------------------ */

function PlaysTab({ env, account, canRunPlays: canEdit, onAssign }: TabProps) {
  const { store, brandId, personName, brandName, words } = env;
  const { userId } = useRole();
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const [removing, setRemoving] = useState<PlayAssignment | null>(null);
  const [deciding, setDeciding] = useState<PlayTask | null>(null);
  const rows = assignmentsForBrand(store.assignments.records, account.id, brandId);
  const assignmentIds = new Set(rows.map((a) => a.id));
  const syncs = store.syncs.records.filter((s) => assignmentIds.has(s.assignmentId));
  const playTasks = store.tasks.records.filter((t) => assignmentIds.has(t.assignmentId));

  const removingOpen = removing ? store.tasks.records.filter((t) => t.assignmentId === removing.id && t.status === "Open").length : 0;
  /* XC-004: a removal ends the owner's work, so it says why; the reason stays on the play. */
  const confirmRemove = (reason: string): void => {
    if (!removing) return;
    const removal = removePlay(removing.id, ledgerOf(store), TODAY, reason, userId ?? "");
    store.assignments.updateIn(removal.assignment.id, removal.assignment.patch);
    removal.tasks.forEach(({ id, patch }) => store.tasks.updateIn(id, patch));
    removal.syncs.forEach(({ id, patch }) => store.syncs.updateIn(id, patch));
    toast.success("Play removed. Its audience sync stops at the next cycle.");
    setRemoving(null);
  };
  /* ACC-002: the owner of an approval task decides it; the rule refuses anyone else, the
     person who started the play, and Claims Counsel before the Brand Manager. */
  const decidingPlay = deciding ? store.assignments.records.find((a) => a.id === deciding.assignmentId) : undefined;
  const decisionBlock = deciding && userId ? playTaskBlock(deciding, decidingPlay, store.tasks.records, userId) : null;
  const confirmDecision = (note: string): void => {
    if (!deciding || !userId) return;
    const result = completePlayTask(deciding, decidingPlay, store.tasks.records, userId, note);
    if (result.ok === false) {
      toast.error(result.reason);
      return;
    }
    store.tasks.updateIn(deciding.id, result.patch);
    const counselTask = store.tasks.records.find((t) => t.assignmentId === deciding.assignmentId && t.approvalStep === 2);
    if (deciding.approvalStep === 1 && decidingPlay && counselTask) {
      notifications.createIn(
        creativeApprovedNotice({
          accountId: account.id,
          accountName: account.name,
          assignment: decidingPlay,
          playName: store.seed.playLibrary.find((p) => p.id === decidingPlay.playId)?.name ?? decidingPlay.playId,
          counselId: counselTask.ownerStakeholderId,
          approverName: personName(userId),
          at: DEMO_NOW_ISO,
        }),
      );
    }
    toast.success(`${deciding.title}: done`, {
      description:
        deciding.approvalStep === 1 && counselTask
          ? `${personName(counselTask.ownerStakeholderId)} clears the ad claims next, and has been told.`
          : undefined,
    });
    setDeciding(null);
  };

  return (
    <div className="space-y-3">
      <SimulatedBar
        label="Audience sync"
        note={`A live sync would run every ${SYNC_CYCLE_MINUTES} minutes.`}
      >
        {canEdit && <ActionButton icon={Plus} label="Assign play" onClick={onAssign} />}
      </SimulatedBar>
      {!canEdit && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="plays-read-only">
          <Lock className="h-3 w-3" aria-hidden="true" />
          {playsReadOnlyLine(personName(account.ownerStakeholderId))}
        </p>
      )}

      {rows.length > 0 && (
        <>
          <SectionHeading
            icon={<Megaphone />}
            title="Plays on this account"
            summary={`${rows.filter((a) => a.status === "Active").length} running · ${rows.filter((a) => a.status === "Removed").length} removed · ${plural(playTasks.filter((t) => t.status === "Open").length, "open task")}`}
          />
          <PlaysTimeline
            assignments={rows}
            tasks={playTasks}
            playName={(id) => store.seed.playLibrary.find((p) => p.id === id)?.name ?? id}
            brandName={brandName}
          />
        </>
      )}
      {rows.length === 0 && (
        <EmptyState
          icon={Megaphone}
          title="No plays on this account"
          hint={words.playsHint}
          action={canEdit ? { label: "Assign play", onClick: onAssign } : undefined}
        />
      )}
      {rows.map((assignment) => {
        const play = store.seed.playLibrary.find((p) => p.id === assignment.playId);
        return (
          <Card key={assignment.id} className={cn(assignment.status === "Removed" && "opacity-70")}>
            <CardHeading
              title={<>{play?.name ?? assignment.playId}</>}
              description={
                <>
                  {play ? words.playKinds[play.kind] : ""} · {brandName(assignment.brandId)} · Assigned {fmtDateShort(assignment.assignedOn)}
                  {assignment.budgetUsd !== undefined && ` · Budget ${fmtMoney(assignment.budgetUsd, "USD")}`}
                  {assignment.removedOn && ` · Removed ${fmtDateShort(assignment.removedOn)}`}
                  {assignment.removedReason && `: ${assignment.removedReason}`}
                </>
              }
              right={
                <>
                  {canEdit && assignment.status === "Active" && (
                    <ActionButton icon={Trash2} label="Remove" variant="ghost" onClick={() => setRemoving(assignment)} />
                  )}
                </>
              }
              className="pb-2"
            />
            <CardContent className="grid gap-4 md:grid-cols-2">
              <ul className="space-y-1">
                {store.tasks.records
                  .filter((t) => t.assignmentId === assignment.id)
                  .map((task) => (
                    <li key={task.id} className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="min-w-0">{task.title}</span>
                      <span className="text-xs text-muted-foreground">
                        {personName(task.ownerStakeholderId)} · {fmtDateShort(task.dueDate)}
                      </span>
                      <StatusBadge status={TASK_TONE[task.status]}>{task.status}</StatusBadge>
                      {task.approvalStep && task.status === "Open" && userId && canDecideStep(playTaskStep(task, assignment), userId) && (
                        <Button size="sm" variant="outline" onClick={() => setDeciding(task)}>
                          {task.approvalStep === 1 ? "Approve" : "Clear"}
                        </Button>
                      )}
                      {/* ACC-003: the owner answers the play's own tasks, with what was done. */}
                      {!task.approvalStep && task.status === "Open" && canEdit && userId && task.ownerStakeholderId === userId && (
                        <Button size="sm" variant="outline" onClick={() => setDeciding(task)}>
                          Mark done
                        </Button>
                      )}
                      {task.status === "Done" && task.note && (
                        <span className="w-full text-xs text-muted-foreground">Response: {task.note}</span>
                      )}
                      {(() => {
                        /* XC-002: everyone but the routed person reads who decides it. */
                        const line = playTaskWaitingLine(task, assignment, userId ?? "", personName);
                        return line ? <span className="text-xs text-muted-foreground" data-testid="play-task-waiting">{line}</span> : null;
                      })()}
                    </li>
                  ))}
              </ul>
              <ul className="space-y-1">
                {syncs
                  .filter((s) => s.assignmentId === assignment.id)
                  .map((sync) => (
                    <li key={sync.id} className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="min-w-0">Sync to {sync.destinationName.toLowerCase()}</span>
                      <StatusBadge status={SYNC_TONE[sync.status]}>{SYNC_LABEL[sync.status]}</StatusBadge>
                      <span className="text-xs text-muted-foreground">
                        {plural(sync.members, "member")}
                        {sync.stoppedAt
                          ? ` · stopped ${fmtStamp(sync.stoppedAt)}`
                          : sync.lastSyncAt
                            ? ` · last sync ${fmtStamp(sync.lastSyncAt)}`
                            : " · first cycle pending"}
                      </span>
                    </li>
                  ))}
              </ul>
            </CardContent>
          </Card>
        );
      })}

      <DecisionConfirm
        open={deciding !== null}
        verb={deciding?.approvalStep === 2 ? "Clear" : deciding?.approvalStep === 1 ? "Approve" : "Mark done"}
        object={deciding?.title.replace(/^(Approve|Clear) /, "") ?? ""}
        title={deciding ? `${deciding.approvalStep ? "" : "Mark done: "}${deciding.title}?` : undefined}
        consequence={
          deciding?.approvalStep === 1
            ? "The creative is approved, and Claims Counsel clears its claims next."
            : deciding?.approvalStep === 2
              ? "The ad claims are cleared, and the play can run."
              : "The task closes with your response recorded on the play."
        }
        blocked={decisionBlock}
        onConfirm={confirmDecision}
        onCancel={() => setDeciding(null)}
      />

      <DecisionConfirm
        open={removing !== null}
        verb="Remove"
        object={removing ? store.seed.playLibrary.find((p) => p.id === removing.playId)?.name ?? removing.playId : ""}
        consequence={`${plural(removingOpen, "open task")} ${removingOpen === 1 ? "is" : "are"} cancelled, and the audience sync stops at the next sync cycle.`}
        destructive
        onConfirm={confirmRemove}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}

/** ACC-003. The account owner logs a customer meeting on the account. */
function MeetingDialog(props: { env: Env; account: Account; onClose: () => void }) {
  const { env, account, onClose } = props;
  const { store } = env;
  const { userId } = useRole();
  const contacts = store.contacts.records.filter((c) => c.accountId === account.id);
  const { draft, update, errors, check } = useDraft<MeetingDraft, FieldErrors<keyof MeetingDraft | "owner">>({
    date: TODAY,
    contactId: NO_OWNER,
    summary: "",
    nextStep: "",
  });
  const save = (): void => {
    const result = logCustomerMeeting(account, draft, userId ?? "", contacts, store.touches.records, TODAY);
    if (result.ok === false) {
      check(result.errors);
      return;
    }
    store.touches.createIn(result.touch);
    store.accounts.updateIn(account.id, { lastActivity: draft.date > account.lastActivity ? draft.date : account.lastActivity });
    toast.success(`Customer meeting logged on ${account.name}`, { description: fmtDate(draft.date) });
    onClose();
  };
  return (
    <FormDialog
      title="Log a customer meeting"
      description={`A meeting with ${account.name}, kept on the account's record and history.`}
      errors={errors}
      submitLabel="Log meeting"
      onSubmit={save}
      onClose={onClose}
    >
      <TextField id="meeting-date" label="Date" type="date" value={draft.date} error={errors.date} onChange={(date) => update({ date })} />
      <SelectBox
        label="Customer contact"
        value={draft.contactId}
        onChange={(contactId) => update({ contactId })}
        options={[{ value: NO_OWNER, label: "No one in particular" }, ...contacts.map((c) => ({ value: c.id, label: `${c.name}, ${c.title}` }))]}
      />
      <Field label="What was discussed" htmlFor="meeting-summary" error={errors.summary}>
        <Textarea id="meeting-summary" value={draft.summary} onChange={(e) => update({ summary: e.target.value })} rows={3} />
      </Field>
      <TextField id="meeting-next" label="Next step (optional)" value={draft.nextStep} onChange={(nextStep) => update({ nextStep })} />
      {errors.owner && <p className="text-xs text-destructive">{errors.owner}</p>}
    </FormDialog>
  );
}

type PlayDraftErrors = FieldErrors<keyof PlayDraft | "budget">;

function AssignPlayDialog(props: { env: Env; account: Account; onClose: () => void }) {
  const { env, account, onClose } = props;
  const { edb, store, brandId, personName, brandName, words } = env;
  const { userId } = useRole();
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  /* ACC-002: a distributor account offers no paid play. */
  const facts = env.facts(account.id);
  const library = playsForAccount(store.seed.playLibrary, facts);
  const brands = brandId ? [brandId] : account.brandIds;
  const { draft, update, errors, check } = useDraft<PlayDraft, PlayDraftErrors>({
    playId: library[0].id,
    brandId: brands[0],
    ownerStakeholderId: account.ownerStakeholderId,
  });
  const [budget, setBudget] = useState("");
  const chosen = library.find((p) => p.id === draft.playId);
  const people = routablePeople();
  const governed = Boolean(chosen && isPaidPlay(chosen) && env.trade);
  const starterId = userId ?? "";

  /* XC-004: a paid play spends money, so it is confirmed with its budget and route first. */
  const [confirming, setConfirming] = useState(false);
  const attempt = () => {
    if (!chosen) return null;
    const typed = Number(budget);
    return startPlay(
      {
        account,
        play: chosen,
        brandId: draft.brandId,
        ownerStakeholderId: draft.ownerStakeholderId,
        memberCount: store.contacts.records.filter((c) => c.accountId === account.id).length,
        assignedOn: TODAY,
        starterId,
        budgetUsd: budget.trim() === "" || !Number.isFinite(typed) ? null : shownToHeld(typed, "USD"),
        facts,
        people,
      },
      ledgerOf(store),
      edb,
    );
  };

  const save = (): void => {
    if (!check(validatePlayDraft(draft, account, store.assignments.records)) || !chosen) return;
    const result = attempt();
    if (!result) return;
    if (result.ok === false) {
      check({ budget: result.reason });
      return;
    }
    if (result.route) setConfirming(true);
    else commit("");
  };

  const commit = (note: string): void => {
    setConfirming(false);
    const result = attempt();
    if (!result || !chosen) return;
    if (result.ok === false) {
      check({ budget: result.reason });
      return;
    }
    const { made, route } = result;
    store.assignments.createIn(note ? { ...made.assignment, startNote: note } : made.assignment);
    made.tasks.forEach((task) => store.tasks.createIn(task));
    made.syncs.forEach((sync) => store.syncs.createIn(sync));
    if (route) {
      paidPlayNotices({
        accountId: account.id,
        accountName: account.name,
        assignment: made.assignment,
        playName: chosen.name,
        route,
        starterId,
        name: personName,
        budgetText: fmtMoney(made.assignment.budgetUsd ?? 0, "USD"),
        at: DEMO_NOW_ISO,
      }).forEach((notice) => notifications.createIn(notice));
    }
    const own = made.tasks.filter((t) => t.ownerStakeholderId === draft.ownerStakeholderId && !t.approvalStep).length;
    toast.success(`${chosen.name} assigned`, {
      description: route
        ? `${plural(own, "task")} for ${personName(draft.ownerStakeholderId)}. The ad creative goes to ${personName(route.brand)}, then ${personName(route.legal)}.`
        : `${plural(made.tasks.length, "task")} for ${personName(draft.ownerStakeholderId)}. Audience sync started.`,
    });
    onClose();
  };

  const route = governed && chosen ? paidPlayRoute(draft.brandId, starterId, people) : null;

  const typedBudget = Number(budget);
  const budgetText = budget.trim() !== "" && Number.isFinite(typedBudget) ? fmtMoney(shownToHeld(typedBudget, "USD"), "USD") : "";

  return (
    <>
    <FormDialog
      title="Assign a play"
      description="Creates tasks for the owner and starts a simulated audience sync."
      errors={errors}
      submitLabel="Assign play"
      onSubmit={save}
      onClose={onClose}
      hidden={confirming}
    >
      <SelectBox
        label="Play library"
        error={errors.playId}
        value={draft.playId}
        onChange={(playId) => update({ playId })}
        options={PLAY_KINDS.flatMap((kind) =>
          library.filter((p) => p.kind === kind).map((p) => ({ value: p.id, label: `${words.playKinds[kind]}: ${p.name}` })),
        )}
      />
      {chosen && (
        <p className="text-xs text-muted-foreground">
          {chosen.description} Syncs to{" "}
          {playDestinations(chosen, draft.brandId, edb).map((c) => c.name.toLowerCase()).join(" and ")}, with{" "}
          {governed
            ? `${plural(chosen.taskTemplates.filter((t) => !t.approver).length, "task")} for ${personName(account.ownerStakeholderId)}. The ad creative goes to ${route ? `${personName(route.brand)}, then ${personName(route.legal)}` : "the Brand Manager, then Claims Counsel"}.`
            : `${plural(chosen.taskTemplates.length, "task")} for ${personName(account.ownerStakeholderId)}.`}
        </p>
      )}
      {governed && (
        <TextField
          id="play-budget"
          label={`Budget (${shownCurrency("USD")})`}
          type="number"
          value={budget}
          error={errors.budget}
          onChange={setBudget}
        />
      )}
      {!governed && errors.budget && <p className="text-xs text-destructive">{errors.budget}</p>}
      {brands.length > 1 && (
        <SelectBox
          label="Brand"
          error={errors.brandId}
          value={draft.brandId}
          onChange={(value) => update({ brandId: value })}
          options={brands.map((id) => ({ value: id, label: brandName(id) }))}
        />
      )}
    </FormDialog>
    <DecisionConfirm
      open={confirming}
      verb="Start"
      object={chosen ? `${chosen.name} on ${account.name}` : ""}
      consequence={
        chosen && route
          ? `It spends ${budgetText} on paid media for ${brandName(draft.brandId)} and syncs the account audience to ${playDestinations(chosen, draft.brandId, edb).map((c) => c.name.toLowerCase()).join(" and ")}. The ad creative goes to ${personName(route.brand)}, then ${personName(route.legal)}.`
          : ""
      }
      onConfirm={commit}
      onCancel={() => setConfirming(false)}
    />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* FR-2.3.05 engagement timeline                                       */
/* ------------------------------------------------------------------ */

function TimelineTab({ env, account }: TabProps) {
  const { db, store, brandId } = env;
  const [channel, setChannel] = useState<TouchChannel | "all">("all");
  const [role, setRole] = useState<BuyingRole | "all">("all");
  const touches = timelineFor(store.touches.records, account.id, { channel, role, brandId });
  /* The chart keeps every channel in view while the list is narrowed to one. */
  const acrossChannels = timelineFor(store.touches.records, account.id, { channel: "all", role, brandId });

  return (
    <div className="space-y-3">
      <ChannelMixCard touches={acrossChannels} selected={channel} onSelect={setChannel} />
      <div className="flex flex-wrap items-center gap-2">
        <SelectBox<TouchChannel | "all">
          label="Filter by channel"
          bare="h-8 w-44"
          value={channel}
          onChange={setChannel}
          options={[
            { value: "all", label: "All channels" },
            ...TOUCH_CHANNELS.map((value) => ({ value, label: TOUCH_CHANNEL_LABELS[value] })),
          ]}
        />
        <SelectBox<BuyingRole | "all">
          label="Filter by buying role"
          bare="h-8 w-48"
          value={role}
          onChange={setRole}
          options={[
            { value: "all", label: "All buying roles" },
            ...BUYING_ROLES.map((value) => ({ value, label: value })),
          ]}
        />
        <span className="text-xs text-muted-foreground">{plural(touches.length, "touch", "touches")}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <ExternalDataLabel feed="m2.3-web-engagement" />
        <ExternalDataLabel feed="m2.3-email-engagement" />
        <ExternalDataLabel feed="m2.3-social-engagement" />
        <ExternalDataLabel feed="m2.3-salesforce-activity" />
      </div>
      {touches.length === 0 ? (
        <p className="text-sm text-muted-foreground">No touches match these filters.</p>
      ) : (
        <Card>
          <CardContent className="p-0">
            <ol className="divide-y">
              {touches.map((touch) => {
                const Icon = TOUCH_ICONS[touch.channel];
                const label = TOUCH_CHANNEL_LABELS[touch.channel];
                const campaign = db.campaigns.find((c) => c.id === touch.campaignId);
                const contact = store.contacts.records.find((c) => c.id === touch.contactId);
                return (
                  <li key={touch.id} className="flex items-start gap-3 p-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted">
                      <Icon className="h-3.5 w-3.5 text-muted-foreground" aria-label={label} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm">{touch.summary}</div>
                      <div className="text-xs text-muted-foreground">
                        {label}
                        {contact && ` · ${contact.name}, ${touch.buyingRole}`}
                        {campaign && " · "}
                        {campaign && (
                          <Link to={`/campaigns/${campaign.id}`} className="text-info hover:underline">
                            {campaign.name}
                          </Link>
                        )}
                      </div>
                    </div>
                    <time className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      {fmtDateShort(touch.date)}
                    </time>
                  </li>
                );
              })}
            </ol>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* FR-2.3.06 pipeline                                                  */
/* ------------------------------------------------------------------ */

function PipelineTab({ env, account, canEdit, onCreateOpportunity }: TabProps) {
  const rows = opportunitiesFor(env.store.opportunities.records, account.id, env.brandId);
  const totals = pipelineSummary(rows);
  const summary = (["Open", "Won", "Lost"] as const)
    .map((status) => `${status} ${fmtCurrency(totals[status].usd)} (${totals[status].count})`)
    .join(" · ");
  return (
    <div className="space-y-3">
      <SimulatedBar
        label={PIPELINE_SOURCE}
        note={`Last sync ${fmtStamp(PIPELINE_LAST_SYNC)} · ${summary}`}
        external={<ExternalDataLabel feed="m2.3-salesforce-opportunities" />}
      >
        {canEdit && <ActionButton icon={Plus} label="Create opportunity (simulated)" onClick={onCreateOpportunity} />}
      </SimulatedBar>
      <div className="grid gap-3 sm:grid-cols-3" data-testid="pipeline-headline">
        {(["Open", "Won", "Lost"] as const).map((status) => (
          <KpiTile
            key={status}
            label={`${status} pipeline`}
            value={<ShortMoney value={totals[status].usd} />}
            sub={`${plural(totals[status].count, "opportunity", "opportunities")} · ${convertsForDisplay() ? shownCurrency("USD") : "USD at simulated rates"} · last sync ${fmtStamp(PIPELINE_LAST_SYNC)}`}
          />
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No opportunities for this account in the active scope.</p>
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  {["Opportunity", "Brand", "Stage", "Status", "Value", "Close date"].map((label) => (
                    <TableHead key={label} className={cn(label === "Value" && "text-right")}>{label}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => {
                  const status = opportunityStatus(row.stage);
                  const usd = fmtCurrency(toUsd(row.value, row.currency));
                  return (
                    <TableRow key={row.id}>
                      <TableCell>
                        <div className="font-medium">{row.name}</div>
                        <div className="font-mono text-xs text-muted-foreground">{row.crmRef}</div>
                      </TableCell>
                      <TableCell className="text-sm">{env.brandName(row.brandId)}</TableCell>
                      <TableCell className="text-sm">{row.stage}</TableCell>
                      <TableCell>
                        <StatusBadge status={OPPORTUNITY_TONE[status]}>{status}</StatusBadge>
                      </TableCell>
                      <TableCell
                        className="text-right text-sm tabular-nums"
                        title={row.currency === shownCurrency("USD") ? undefined : `${usd} at a simulated rate`}
                      >
                        {fmtMoney(row.value, row.currency)}
                      </TableCell>
                      <TableCell className="text-sm tabular-nums">{fmtDateShort(row.closeDate)}</TableCell>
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

function OpportunityDialog(props: { env: Env; account: Account; onClose: () => void }) {
  const { env, account, onClose } = props;
  const { edb, store, brandId, brandName } = env;
  const brands = brandId ? [brandId] : account.brandIds;
  const { draft, update, errors, check } = useDraft<OpportunityDraft, ReturnType<typeof validateOpportunityDraft>>({
    name: "",
    brandId: brands[0],
    stage: "Discovery",
    value: "",
    closeDate: addDays(TODAY, 90),
  });

  const save = (): void => {
    if (!check(validateOpportunityDraft(draft))) return;
    store.opportunities.createIn(opportunityFromDraft(account.id, draft, store.opportunities.records, edb));
    toast.success("Opportunity created locally", {
      description: "No live Salesforce connector exists, so this is a simulated record.",
    });
    onClose();
  };

  return (
    <FormDialog
      title="Create opportunity (simulated)"
      description="Writes a local record at the discovery stage, in place of a Salesforce call."
      errors={errors}
      submitLabel="Create opportunity"
      onSubmit={save}
      onClose={onClose}
    >
      <TextField id="opp-name" label="Opportunity name" value={draft.name} error={errors.name} onChange={(name) => update({ name })} />
      {brands.length > 1 && (
        <SelectBox
          label="Brand"
          error={errors.brandId}
          value={draft.brandId}
          onChange={(value) => update({ brandId: value })}
          options={brands.map((id) => ({ value: id, label: brandName(id) }))}
        />
      )}
      <TextField id="opp-value" label="Value" value={draft.value} error={errors.value} onChange={(value) => update({ value })} />
      <TextField id="opp-close" label="Close date" type="date" value={draft.closeDate} error={errors.closeDate} onChange={(closeDate) => update({ closeDate })} />
    </FormDialog>
  );
}

/* ------------------------------------------------------------------ */
/* ACC-001 trade account tabs: listings, promotions, terms, orders     */
/* ------------------------------------------------------------------ */

const LISTING_TONE = { Listed: "completed", Proposed: "in review", "Not listed": "planned" } as const;
const PROMOTION_TONE = { Run: "completed", Agreed: "approved", Proposed: "in review" } as const;

function NoTradeFacts() {
  return <p className="text-sm text-muted-foreground">No trade data is recorded for this account.</p>;
}

function SimpleTable(props: { heads: readonly string[]; numeric?: readonly string[]; children: ReactNode }) {
  return (
    <Card>
      <CardContent className="overflow-x-auto p-0">
        <Table>
          <TableHeader>
            <TableRow>
              {props.heads.map((label) => (
                <TableHead key={label} className={cn(props.numeric?.includes(label) && "text-right")}>{label}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>{props.children}</TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function ListingsTab({ env, account }: TabProps) {
  const facts = env.facts(account.id);
  if (!facts) return <NoTradeFacts />;
  return (
    <div className="space-y-3">
      <SectionHeading
        icon={<Landmark />}
        title="Listings"
        summary={`${listingText(facts)} SKUs listed · numeric distribution ${facts.numericDistributionPct}%`}
        action={<ExternalDataLabel feed="m2.3-retailer-portals-listings" />}
      />
      <SimpleTable heads={["SKU", "Product", "Status"]}>
        {facts.listings.map((listing) => (
          <TableRow key={listing.sku}>
            <TableCell className="font-mono text-xs">{listing.sku}</TableCell>
            <TableCell className="text-sm">{listing.product}</TableCell>
            <TableCell>
              <StatusBadge status={LISTING_TONE[listing.status]}>{listing.status}</StatusBadge>
            </TableCell>
          </TableRow>
        ))}
      </SimpleTable>
    </div>
  );
}

function PromotionsTab({ env, account }: TabProps) {
  const facts = env.facts(account.id);
  if (!facts) return <NoTradeFacts />;
  const rows = facts.promotions.slice().sort((a, b) => b.start.localeCompare(a.start, DEFAULT_LOCALE));
  return (
    <div className="space-y-3">
      <SectionHeading
        icon={<CalendarDays />}
        title="Promotion calendar"
        summary={`Next: ${nextPromotionText(facts)}`}
        action={<ExternalDataLabel feed="m2.3-retail-crm-promotions" />}
      />
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No promotions recorded for this account.</p>
      ) : (
        <SimpleTable
          heads={["Promotion", "Dates", "Status", "Planned spend", "Actual spend", "Uplift", "Run as agreed"]}
          numeric={["Planned spend", "Actual spend", "Uplift"]}
        >
          {rows.map((promo) => {
            const compliant = promoCompliant(promo);
            return (
              <TableRow key={promo.id}>
                <TableCell>
                  <div className="font-medium">{promo.mechanic}</div>
                  <div className="font-mono text-xs text-muted-foreground">{promo.id}</div>
                </TableCell>
                <TableCell className="whitespace-nowrap text-sm tabular-nums">
                  {fmtDateShort(promo.start)} to {fmtDateShort(promo.end)}
                </TableCell>
                <TableCell>
                  <StatusBadge status={PROMOTION_TONE[promo.status]}>{promo.status}</StatusBadge>
                </TableCell>
                <TableCell className="text-right text-sm tabular-nums">{fmtMoney(promo.plannedSpendUsd, "USD")}</TableCell>
                <TableCell className="text-right text-sm tabular-nums">
                  {promo.actualSpendUsd === null ? "Not run" : fmtMoney(promo.actualSpendUsd, "USD")}
                </TableCell>
                <TableCell className="text-right text-sm tabular-nums">
                  {promo.upliftPct === null ? "Not run" : `${promo.upliftPct}%`}
                </TableCell>
                <TableCell className="text-sm">{compliant === null ? "Not run" : compliant ? "Yes" : "No"}</TableCell>
              </TableRow>
            );
          })}
        </SimpleTable>
      )}
    </div>
  );
}

/** XC-B2B: pipeline becomes sell-in and trade terms, planned against agreed. */
function TradeTermsTab({ env, account }: TabProps) {
  const facts = env.facts(account.id);
  if (!facts) return <NoTradeFacts />;
  const { terms } = facts;
  const agreed = (value: number | null, show: (n: number) => string) => (value === null ? "Not agreed yet" : show(value));
  return (
    <div className="space-y-3">
      <Panel
        title="Trade terms"
        label={<ExternalDataLabel feed="m2.3-retail-crm-accounts" />}
        note={`${terms.kind} (${terms.contractRef}).`}
      >
        <div className="grid gap-4 sm:grid-cols-3">
          <Fact label="Status">{termsText(terms)}</Fact>
          <Fact label="Annual contract value">
            {terms.annualValueUsd === null ? "On the parent account's terms" : fmtMoney(terms.annualValueUsd, "USD")}
          </Fact>
          <Fact label="Period planned">{terms.period}</Fact>
        </div>
      </Panel>
      <SectionHeading icon={<TrendingUp />} title="Sell-in and trade terms" summary={`Planned against agreed, ${terms.period}`} />
      <SimpleTable heads={["Measure", "Planned", "Agreed"]} numeric={["Planned", "Agreed"]}>
        <TableRow>
          <TableCell className="text-sm">Volume (units)</TableCell>
          <TableCell className="text-right text-sm tabular-nums">{fmtCompact(terms.plannedUnits)}</TableCell>
          <TableCell className="text-right text-sm tabular-nums">{agreed(terms.agreedUnits, fmtCompact)}</TableCell>
        </TableRow>
        <TableRow>
          <TableCell className="text-sm">Trade spend</TableCell>
          <TableCell className="text-right text-sm tabular-nums">{fmtMoney(terms.plannedSpendUsd, "USD")}</TableCell>
          <TableCell className="text-right text-sm tabular-nums">
            {agreed(terms.agreedSpendUsd, (n) => fmtMoney(n, "USD"))}
          </TableCell>
        </TableRow>
      </SimpleTable>
    </div>
  );
}

function OrdersTab({ env, account }: TabProps) {
  const facts = env.facts(account.id);
  if (!facts) return <NoTradeFacts />;
  const rows = facts.orders.slice().sort((a, b) => b.period.localeCompare(a.period, DEFAULT_LOCALE));
  return (
    <div className="space-y-3">
      <SectionHeading
        icon={<Building2 />}
        title="Sell-in orders"
        summary={rows.length > 0 ? `${fmtMoney(sellInUsd(facts), "USD")} over ${plural(rows.length, "month")}` : undefined}
        action={<ExternalDataLabel feed="m2.3-sap-sell-in" />}
      />
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">This account orders through its parent account.</p>
      ) : (
        <SimpleTable heads={["Month", "Units", "Value"]} numeric={["Units", "Value"]}>
          {rows.map((order) => (
            <TableRow key={order.period}>
              <TableCell className="text-sm">{monthLabel(order.period)}</TableCell>
              <TableCell className="text-right text-sm tabular-nums">{fmtCompact(order.units)}</TableCell>
              <TableCell className="text-right text-sm tabular-nums">{fmtMoney(order.valueUsd, "USD")}</TableCell>
            </TableRow>
          ))}
        </SimpleTable>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Change history                                                      */
/* ------------------------------------------------------------------ */

function HistoryTab({ env, account }: TabProps) {
  const { store } = env;
  const audit = useAuditRecords();
  const entries = accountAuditEntries(
    audit,
    accountRecordIds(account.id, {
      ...ledgerOf(store),
      contacts: store.contacts.records,
      plans: store.plans.records,
      opportunities: store.opportunities.records,
      touches: store.touches.records,
    }),
  );
  if (entries.length === 0) {
    return <p className="text-sm text-muted-foreground">No changes recorded on this account yet.</p>;
  }
  return (
    <ol className="divide-y rounded-lg border">
      {entries.map((entry) => (
        <li key={entry.id} className="p-3 text-sm">
          <div className="flex flex-wrap justify-between gap-2">
            <span className="font-medium">{env.personName(entry.actorStakeholderId)}</span>
            <time className="text-xs tabular-nums text-muted-foreground">{fmtStamp(entry.at)}</time>
          </div>
          <p className="text-muted-foreground">{entry.detail}</p>
        </li>
      ))}
    </ol>
  );
}
