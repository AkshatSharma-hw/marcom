/**
 * M2.1 Customer research: studies, survey builder, interview coding, win-loss,
 * the insight repository and readouts. Every rule lives in
 * src/data/enterprise/research.ts; this file renders it and writes the results.
 * Qualtrics, SurveyMonkey and Salesforce are simulated and labelled as such.
 */

import { MASKED_FIELD } from "@/lib/restricted";
import { HELD_CURRENCY, heldToShown, shownCurrency } from "@/lib/money";
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowDown, ArrowUp, ChevronDown, ChevronRight, CircleHelp, ClipboardList, Copy, FlaskConical, GripVertical,
  History, Library, Lock, Plus, RefreshCw, Target, Trash2, X,
} from "lucide-react";
import { Bar, BarChart, LabelList, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";

import { CardHeading } from "@/components/platform/CardHeading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { ExternalDataLabel, ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { GanttChart } from "@/components/platform/GanttChart";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import { ganttTone } from "@/components/platform/tones";
import { StudyDetailSheet } from "@/components/research/StudyDetailSheet";
import { StudyRequests } from "@/components/research/StudyRequests";

import { businessModelOf, getEnterpriseDB, type BusinessModel, type EnterpriseDB, type Goal } from "@/data/enterprise";
import {
  BUYER_ROLES, DEAL_REASONS, MAX_REASONS, METHOD_LABELS, MISSING_LOSS_REASON, QUESTION_LABELS, SKIP_TO_END,
  STUDY_BADGE, SURVEY_BADGE, SURVEY_PROVIDERS, TAG_KINDS, UNTHEMED, answerOptions, applyCode, applySyncBatch,
  canAccessStudy, canContributeWinLoss, canEditResearch, canOpenReadout, canSkipFrom, canStartStudy,
  cleanQuestions, codeNameProblem, designsFor, emptyStudyDraft, filterInsights, getResearchSeed,
  inResearchScope, isMissingLossReason, lineSegments, locateSelection, methodsForModel, missingLossReason,
  moveQuestion, needsReview, needsSetupApproval, newQuestion, newQuota, newWinLossRecord, nextQuestionId, normaliseSelection,
  projectReadout, quotaNotice, reachedQuotas, readoutHasErrors, readoutItemsFrom, readoutLink, readoutPath,
  readoutShareBlockers, reasonsProblem, removeCode, scopedDealRows, simulatedBatch, skipProblems,
  sourceLinePath, sortRows, startStudy, studyDraftForBrand, studyInScope, studyStartBlockers, surveyCompletes,
  surveyOpenBlockers, surveyResults, syncHealth, tagValues, themeRollup, validateReadout, validateStudyDraft, validateStudyDraftSave,
  STUDY_ANALYST_ROLE, STUDY_REQUEST_COLLECTION, canRequestStudy, researchesRetail, studyAssigneeOptions, winLossApplies, type StudyRequest,
  type CodedExcerpt, type CodingLogEntry, type DealRow, type EvidenceItem, type Insight, type QuestionResult,
  type QuestionType, type Readout, type ReadoutErrors, type ReadoutItem, type ResearchCode, type ResearchScope,
  type ResearchSeed, type ResearchStudy, type StudyDraft, type StudyErrors, type StudyMethod, type Survey,
  type SurveyProvider, type SurveyQuestion, type TagKind, type TextSelection, type WinLossRecord,
} from "@/data/enterprise/research";
import { linkableGoals } from "@/data/enterprise/strategy";
import { DEMO_NOW_ISO, TODAY } from "@/data/selectors/campaignSelectors";
import type { Classification, SeedDB } from "@/data/types";
import { useHeldCollection, useHeldSeed, useLiveDB } from "@/data/useLiveDB";
import { useSavedViews } from "@/hooks/useSavedViews";
import { CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { ExportButton } from "@/components/marcomm/ExportButton";
import { fmtCurrency, fmtDate, fmtDateShort, plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { APP_ROLES, useRole, type AppRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";
import { useCollection, type Collection } from "@/store/DataStore";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { scopeLabelOf } from "@/data/enterprise/scopeLabel";

const NONE = "none";
const ENTERPRISE = "enterprise";
const NO_LOG: CodingLogEntry[] = [];
const CLASSIFICATIONS: Classification[] = ["Public", "Internal", "Confidential", "Restricted"];
const pct = (share: number): string => `${(share * 100).toFixed(1)}%`;

interface Ctx {
  db: SeedDB;
  edb: EnterpriseDB;
  seed: ResearchSeed;
  role: AppRole;
  scope: ResearchScope;
  goals: Goal[];
  /** In the active scope. */
  studies: ResearchStudy[];
  allStudies: ResearchStudy[];
  canSee: (studyId: string) => boolean;
  studyName: (studyId: string) => string;
  brandName: (brandId: string) => string;
  personaName: (personaId: string) => string;
  /** RES-005. Undefined when the scope is already everything this person holds, so clearing changes nothing. */
  clearScope?: { label: string; onClick: () => void };
  /** RES-005. "for Sparkle Dish yet" when the scope or the role is one brand, else "in this scope". */
  scopePhrase: string;
}

/* ------------------------------------------------------------------ */
/* Shared pieces                                                       */
/* ------------------------------------------------------------------ */

/** The value is never in the DOM, so it cannot be copied, searched or exported. */
function Masked({ label = MASKED_FIELD }: { label?: string }) {
  return (
    <span className="inline-flex select-none items-center gap-1 text-xs text-muted-foreground">
      <Lock className="h-3 w-3" aria-hidden="true" />
      {label}
    </span>
  );
}

const Simulated = ({ label = "Simulated" }: { label?: string }) => (
  <Badge variant="outline" className="font-normal text-muted-foreground">
    {label}
  </Badge>
);

/** The survey platform a survey's results come in from. */
function SurveyFeedLabel({ provider, compact }: { provider: SurveyProvider; compact?: boolean }) {
  return provider === "Qualtrics"
    ? <ExternalDataLabel feed="m2.1-qualtrics-responses" compact={compact} />
    : <ExternalDataLabel feed="m2.1-surveymonkey-responses" compact={compact} />;
}

function Field({ id, label, error, className, children }: { id: string; label: string; error?: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn("space-y-1", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

function Pick({ id, value, onChange, options, placeholder, disabled }: { id?: string; value: string; onChange: (value: string) => void; options: PickOption[]; placeholder?: string; disabled?: boolean }) {
  return (
    <Select value={value || undefined} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger id={id} aria-label={placeholder}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

type PickOption = { value: string; label: string };
type FieldProps = { id: string; label: string; error?: string; className?: string };

function TextField({ id, label, error, className, ...input }: FieldProps & ComponentProps<typeof Input>) {
  return <Field id={id} label={label} error={error} className={className}><Input id={id} {...input} /></Field>;
}

function PickField({ id, label, error, className, ...pick }: FieldProps & Omit<ComponentProps<typeof Pick>, "id">) {
  return <Field id={id} label={label} error={error} className={className}><Pick id={id} {...pick} /></Field>;
}

function Panel({ title, note, action, children }: { title: string; note?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardHeading title={title} description={note} right={action} className="pb-2" />
      <CardContent className="space-y-2">{children}</CardContent>
    </Card>
  );
}

/** One checkbox per item; `onChange` gets the new selection. */
function CheckList({ legend, items, selected, onChange, error, disabled, className }: { legend: string; items: PickOption[]; selected: string[]; onChange: (next: string[]) => void; error?: string; disabled?: boolean; className?: string }) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">{legend}</legend>
      <div className={className}>
        {items.map((item) => (
          <label key={item.value} className="flex items-center gap-2 text-sm">
            <Checkbox
              disabled={disabled}
              checked={selected.includes(item.value)}
              onCheckedChange={(on) => onChange(on ? [...selected, item.value] : selected.filter((v) => v !== item.value))}
            />
            {item.label}
          </label>
        ))}
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </fieldset>
  );
}

/** A dropdown of toggles, for the column chooser and the tag facets. */
function CheckMenu({ label, items, selected, onToggle, className }: { label: string; items: PickOption[]; selected: string[]; onToggle: (value: string, on: boolean) => void; className?: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className={className}>{label}<ChevronDown className="ml-1 h-3.5 w-3.5" /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-h-72 overflow-y-auto">
        {items.map((item) => (
          <DropdownMenuCheckboxItem key={item.value} checked={selected.includes(item.value)} onSelect={(e) => e.preventDefault()} onCheckedChange={(on) => onToggle(item.value, on)}>
            {item.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function FormDialog({ title, description, wide, onClose, footer, children }: { title: string; description: string; wide?: boolean; onClose: () => void; footer: ReactNode; children: ReactNode }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={cn(wide && "max-h-[90vh] max-w-2xl overflow-y-auto")}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
        <DialogFooter>{footer}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SidePanel({ title, description, onClose, children }: { title: string; description: string; onClose: () => void; children: ReactNode }) {
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-4 text-sm">{children}</div>
      </SheetContent>
    </Sheet>
  );
}

function ErrorSummary({ messages }: { messages: string[] }) {
  if (messages.length === 0) return null;
  return (
    <p role="alert" className="rounded-md border border-destructive/20 bg-destructive/10 p-2 text-xs text-destructive">
      {plural(messages.length, "field needs", "fields need")} attention. Nothing you entered has been lost.
    </p>
  );
}

/** Records with downstream links list them and need the name typed to confirm. */
function ConfirmDelete({ name, linked, onCancel, onConfirm }: { name: string; linked: string[]; onCancel: () => void; onConfirm: () => void }) {
  const [typed, setTyped] = useState("");
  const mustType = linked.length > 0;
  return (
    <FormDialog
      title={`Delete ${name}?`}
      description={mustType ? `This changes ${plural(linked.length, "linked record")}.` : "This cannot be undone."}
      onClose={onCancel}
      footer={
        <>
          <Button variant="outline" onClick={onCancel}>Cancel</Button>
          <Button variant="destructive" disabled={mustType && typed !== name} onClick={onConfirm}>Delete</Button>
        </>
      }
    >
      {mustType && (
        <>
          <ul className="max-h-40 space-y-1 overflow-auto text-sm text-muted-foreground">
            {linked.map((item) => <li key={item}>{item}</li>)}
          </ul>
          <TextField id="confirm-name" label={`Type "${name}" to confirm`} value={typed} onChange={(e) => setTyped(e.target.value)} />
        </>
      )}
    </FormDialog>
  );
}

interface Column<T> {
  key: string;
  label: string;
  /** Sorts, filters and exports, so a masked column must return its masked text. */
  value: (row: T) => string | number;
  cell?: (row: T) => ReactNode;
  /** Off until chosen, to keep a wide list's actions on screen. */
  optional?: boolean;
  /** A figure: right-aligned in tabular numerals, header included. */
  right?: boolean;
  /** The export header, where it says more than the column, such as a money column's currency. */
  csvLabel?: string;
}

interface ListView {
  search: string;
  sortKey: string;
  sortDir: "asc" | "desc";
  hidden: string[];
  extra?: unknown;
}

/** Global conventions: sort, filter, saved views, a column chooser and CSV export. */
function DataList<T extends { id: string }>({ listId, rows, columns, toolbar, empty, hideSearch, extra }: {
  listId: string;
  rows: T[];
  columns: Column<T>[];
  toolbar?: ReactNode;
  empty: ReactNode;
  hideSearch?: boolean;
  /** Filters the parent owns, kept inside saved views. */
  extra?: { value: unknown; apply: (value: unknown) => void };
}) {
  const [view, setView] = useState<ListView>({ search: "", sortKey: columns[0].key, sortDir: "asc", hidden: columns.filter((c) => c.optional).map((c) => c.key) });
  const [viewName, setViewName] = useState("");
  const { views, saveView, applyView, deleteView } = useSavedViews<ListView>(`research.${listId}`, (saved) => {
    setView(saved);
    extra?.apply(saved.extra);
  });
  const shown = columns.filter((c) => !view.hidden.includes(c.key));
  const sortColumn = columns.find((c) => c.key === view.sortKey) ?? columns[0];
  const needle = view.search.trim().toLowerCase();
  const matches = needle ? rows.filter((row) => columns.some((c) => String(c.value(row)).toLowerCase().includes(needle))) : rows;
  const sorted = sortRows(matches, sortColumn.value, view.sortDir);
  const toggleSort = (key: string) =>
    setView((v) => ({ ...v, sortKey: key, sortDir: v.sortKey === key && v.sortDir === "asc" ? "desc" : "asc" }));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {!hideSearch && (
          <Input aria-label="Filter this list" placeholder="Filter this list" className="h-9 w-52" value={view.search} onChange={(e) => setView((v) => ({ ...v, search: e.target.value }))} />
        )}
        {toolbar}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">Saved views<ChevronDown className="ml-1 h-3.5 w-3.5" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <div className="flex gap-1 p-1">
                <Input aria-label="View name" placeholder="View name" className="h-8" value={viewName} onChange={(e) => setViewName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
                <Button size="sm" disabled={!viewName.trim()} onClick={() => { saveView(viewName, { ...view, extra: extra?.value }); setViewName(""); }}>Save</Button>
              </div>
              {views.length > 0 && <DropdownMenuSeparator />}
              {views.map((saved) => (
                <DropdownMenuItem key={saved.name} onSelect={() => applyView(saved.name)} className="justify-between">
                  {saved.name}
                  <button type="button" aria-label={`Delete view ${saved.name}`} onClick={(e) => { e.stopPropagation(); deleteView(saved.name); }}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <CheckMenu
            label="Columns"
            items={columns.filter((c) => c.label).map((c) => ({ value: c.key, label: c.label }))}
            selected={shown.map((c) => c.key)}
            onToggle={(key, on) => setView((v) => ({ ...v, hidden: on ? v.hidden.filter((k) => k !== key) : [...v.hidden, key] }))}
          />
          <ExportButton
            filename={`research-${listId}.csv`}
            rows={() => sorted.map((row) => Object.fromEntries(shown.filter((c) => c.label).map((c) => [c.csvLabel ?? c.label, c.value(row)])))}
            disabled={sorted.length === 0}
          />
        </div>
      </div>
      {sorted.length === 0 ? empty : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                {shown.map((c) => (
                  <TableHead key={c.key} className={cn(c.right && "text-right")} aria-sort={view.sortKey === c.key ? (view.sortDir === "asc" ? "ascending" : "descending") : undefined}>
                    {c.label && (
                      <button type="button" className="inline-flex items-center gap-1 whitespace-nowrap" onClick={() => toggleSort(c.key)}>
                        {c.label}
                        {view.sortKey === c.key && (view.sortDir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                      </button>
                    )}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {sorted.map((row) => (
                <TableRow key={row.id}>
                  {shown.map((c) => (
                    <TableCell key={c.key} className={cn("align-top text-sm", c.right && "text-right tabular-nums")}>{c.cell ? c.cell(row) : c.value(row)}</TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {rows.length > 0 && (
        <p className="text-xs text-muted-foreground" data-testid={`research-${listId}-count`}>
          Showing {sorted.length} of {rows.length}
        </p>
      )}
    </div>
  );
}

const TextLink = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button type="button" className="text-left font-medium text-info hover:underline" onClick={onClick}>{children}</button>
);

/* ------------------------------------------------------------------ */
/* FR-2.1.01 Studies                                                   */
/* ------------------------------------------------------------------ */

function StudyForm({ ctx, initial, isNew, onClose, onSave }: { ctx: Ctx; initial: StudyDraft; isNew: boolean; onClose: () => void; onSave: (draft: StudyDraft, start: boolean) => void }) {
  const { db, edb, goals, role } = ctx;
  /* RES-001. A role that cannot approve study setup sends the study for it instead. */
  const sends = needsSetupApproval(role);
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<StudyErrors>({});
  const set = (patch: Partial<StudyDraft>) => setDraft((prev) => ({ ...prev, ...patch }));
  const modelFor = (brandId?: string): BusinessModel => (brandId ? businessModelOf(brandId, edb) : "mixed");
  const model = modelFor(draft.brandId);
  const blockers = studyStartBlockers(draft, goals, db.segments.map((s) => s.id));
  const submit = (start: boolean) => {
    /* RES-003: a draft saves with any fields filled; the full check is for starting. */
    const found = start ? validateStudyDraft(draft, model) : validateStudyDraftSave(draft);
    setErrors(found);
    if (Object.keys(found).length === 0) onSave(draft, start && blockers.length === 0);
  };
  const changeBrand = (value: string) => {
    const brandId = value === ENTERPRISE ? undefined : value;
    setDraft((prev) => studyDraftForBrand(prev, brandId, modelFor(brandId)));
  };

  return (
    <FormDialog
      wide
      title={isNew ? "New study" : draft.name}
      description={`A study can be saved at any point. Starting it needs a linked goal and at least one segment.${sends ? " It goes into field once its setup is approved." : ""}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="outline" onClick={() => submit(false)}>Save draft</Button>
          <Button disabled={blockers.length > 0} onClick={() => submit(true)}>{sends ? "Send for setup approval" : "Save and start"}</Button>
        </>
      }
    >
        <ErrorSummary messages={Object.values(errors)} />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField id="study-name" label="Study name" error={errors.name} className="sm:col-span-2" value={draft.name} onChange={(e) => set({ name: e.target.value })} />
          <Field id="study-question" label="Research question" error={errors.researchQuestion} className="sm:col-span-2">
            <Textarea id="study-question" rows={2} value={draft.researchQuestion} onChange={(e) => set({ researchQuestion: e.target.value })} />
          </Field>
          <PickField id="study-brand" label="Reach" value={draft.brandId ?? ENTERPRISE} onChange={changeBrand} options={[{ value: ENTERPRISE, label: "Enterprise-wide" }, ...db.brands.map((b) => ({ value: b.id, label: `${b.name} (${modelFor(b.id)})` }))]} />
          <PickField id="study-owner" label="Owner" error={errors.ownerStakeholderId} value={draft.ownerStakeholderId} onChange={(ownerStakeholderId) => set({ ownerStakeholderId })} placeholder="Choose an owner" options={db.stakeholders.map((s) => ({ value: s.id, label: s.name }))} />
          <PickField id="study-assignee" label="Assign to" value={draft.assigneeStakeholderId || NONE} onChange={(value) => set({ assigneeStakeholderId: value === NONE ? undefined : value })} options={[{ value: NONE, label: "Not assigned" }, ...studyAssigneeOptions(draft.brandId, db.stakeholders).map((p) => ({ value: p.id, label: p.name }))]} />
          <PickField id="study-method" label="Method" value={draft.method} onChange={(value) => { const method = value as StudyMethod; set({ method, design: designsFor(method, model)[0] }); }} options={methodsForModel(model).map((m) => ({ value: m, label: METHOD_LABELS[m] }))} />
          <PickField id="study-design" label="Design" error={errors.design} value={draft.design} onChange={(design) => set({ design })} options={designsFor(draft.method, model).map((d) => ({ value: d, label: d }))} />
          <TextField id="study-sample" label="Sample definition" error={errors.sampleDefinition} value={draft.sampleDefinition} onChange={(e) => set({ sampleDefinition: e.target.value })} />
          <TextField id="study-size" label="Sample size" error={errors.sampleSize} type="number" min={0} value={draft.sampleSize} onChange={(e) => set({ sampleSize: Number(e.target.value) })} />
          <TextField id="study-start" label="Field start" error={errors.fieldStart} type="date" value={draft.fieldStart} onChange={(e) => set({ fieldStart: e.target.value })} />
          <TextField id="study-end" label="Field end" error={errors.fieldEnd} type="date" value={draft.fieldEnd} onChange={(e) => set({ fieldEnd: e.target.value })} />
          <PickField id="study-goal" label="Linked goal" className="sm:col-span-2" value={draft.goalId || NONE} onChange={(value) => set({ goalId: value === NONE ? "" : value })} options={[{ value: NONE, label: "No goal yet" }, ...linkableGoals(goals).map((g) => ({ value: g.id, label: g.title }))]} />
          <PickField id="study-class" label="Classification" value={draft.classification} onChange={(value) => set({ classification: value as Classification })} options={CLASSIFICATIONS.map((c) => ({ value: c, label: c }))} />
          <div className="sm:col-span-2">
            <CheckList
              legend="Target segments"
              className="grid max-h-36 gap-1 overflow-y-auto rounded-md border p-2 sm:grid-cols-2"
              items={db.segments.map((segment) => ({ value: segment.id, label: segment.name }))}
              selected={draft.segmentIds}
              onChange={(segmentIds) => set({ segmentIds })}
            />
          </div>
        </div>
        {blockers.length > 0 && <p className="text-xs text-warning">Before this can start, add {blockers.join(" and ")}.</p>}
    </FormDialog>
  );
}

const NO_REQUESTS: StudyRequest[] = [];

function StudiesTab({ ctx, col, surveys }: { ctx: Ctx; col: Collection<ResearchStudy>; surveys: Survey[] }) {
  const { db, role, goals, scope } = ctx;
  const [editing, setEditing] = useState<{ id?: string; draft: StudyDraft; requestId?: string } | null>(null);
  /* RES-002: brand requests for a study, addressed to the Market Research Analyst. Not held: a request reaches its analyst whatever brands they hold. */
  const requests = useCollection<StudyRequest>(STUDY_REQUEST_COLLECTION, NO_REQUESTS);
  const { userId } = useRole();
  const { permitted } = useScope();
  const meId = (db.stakeholders.find((s) => s.id === userId && s.role === role) ?? db.stakeholders.find((s) => s.role === role))?.id ?? "";
  /* How the studies are laid out, and which one is open to read. View state only. */
  const [layout, setLayout] = useState<"list" | "timeline">("list");
  const [readingId, setReadingId] = useState<string | null>(null);
  const canEdit = canEditResearch(role);
  const segmentIds = db.segments.map((s) => s.id);
  const owner = (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? id;
  const goalTitle = (id: string) => goals.find((g) => g.id === id)?.title ?? "No goal";
  const sends = needsSetupApproval(role);
  const actor = { id: db.stakeholders.find((s) => s.role === role)?.id ?? "", role };
  /* RES-001. The rule decides whether this goes into field or waits on a setup approval. */
  const begin = (study: StudyDraft & { status: ResearchStudy["status"] }) =>
    startStudy(study, actor, db.stakeholders, goals, segmentIds, DEMO_NOW_ISO);
  const start = (study: ResearchStudy) => {
    const outcome = begin(study);
    if (outcome.ok === false) return void toast.error(outcome.error);
    col.updateIn(study.id, outcome.patch);
    toast.success(outcome.message);
  };
  const newDraft = () =>
    emptyStudyDraft({
      ownerStakeholderId: db.stakeholders.find((s) => s.role === role)?.id ?? "",
      brandId: scope.brandId,
      businessUnitId: scope.businessUnitId,
      regionIds: scope.regionId ? [scope.regionId] : [],
    });
  const save = (draft: StudyDraft, starting: boolean) => {
    const outcome = starting ? begin({ ...draft, status: "Draft" }) : null;
    const patch = outcome?.ok ? outcome.patch : { status: "Draft" as const };
    if (editing?.id) col.updateIn(editing.id, { ...draft, ...patch });
    else {
      const studyId = col.createIn({ ...draft, ...patch }, "RST-");
      if (editing?.requestId && studyId) requests.updateIn(editing.requestId, { status: "Planned", studyId });
    }
    setEditing(null);
    if (outcome?.ok === false) toast.error(`Saved ${draft.name} as a draft. ${outcome.error}`);
    else toast.success(outcome?.ok ? outcome.message : `Saved ${draft.name}`);
  };
  const columns: Column<ResearchStudy>[] = [
    {
      key: "name",
      label: "Study",
      value: (s) => s.name,
      cell: (s) => (
        <div className="min-w-64 max-w-sm">
          {canEdit && s.status === "Draft" ? <TextLink onClick={() => setEditing({ id: s.id, draft: s })}>{s.name}</TextLink> : <span className="font-medium">{s.name}</span>}
          <p className="text-xs text-muted-foreground">{s.researchQuestion}</p>
          {s.assigneeStakeholderId && <p className="text-xs" data-testid="study-assignee">Assigned to {owner(s.assigneeStakeholderId)}</p>}
        </div>
      ),
    },
    {
      key: "status",
      label: "Status",
      value: (s) => s.status,
      cell: (s) => {
        const blockers = studyStartBlockers(s, goals, segmentIds);
        return (
          <div className="w-40 space-y-1">
            <StatusBadge status={STUDY_BADGE[s.status]}>{s.status}</StatusBadge>
            {canEdit && s.status === "Draft" && <Button size="sm" className="flex" disabled={!canStartStudy(s, goals, segmentIds)} onClick={() => start(s)}>{sends ? "Send for approval" : "Start"}</Button>}
            {canEdit && s.status === "Draft" && blockers.length > 0 && <p className="text-xs text-warning">Needs {blockers.join(" and ")}</p>}
            {s.status === "Awaiting setup approval" && s.leadReview && <p className="text-xs text-muted-foreground">Waiting on {owner(s.leadReview.leadStakeholderId)}</p>}
            {s.status === "Draft" && s.leadReview?.state === "Changes requested" && <p className="text-xs text-warning">Changes requested{s.leadReview.note ? `: ${s.leadReview.note}` : ""}</p>}
            {canEdit && s.status === "In field" && <Button size="sm" variant="outline" className="flex" onClick={() => col.updateIn(s.id, { status: "Completed" })}>Complete</Button>}
          </div>
        );
      },
    },
    { key: "method", label: "Method", value: (s) => METHOD_LABELS[s.method], cell: (s) => <>{METHOD_LABELS[s.method]}<p className="text-xs text-muted-foreground">{s.design}</p></> },
    { key: "reach", label: "Reach", value: (s) => (s.brandId ? ctx.brandName(s.brandId) : "Enterprise-wide") },
    { key: "goal", label: "Linked goal", value: (s) => goalTitle(s.goalId), cell: (s) => <span className="line-clamp-2 min-w-40 max-w-56">{goalTitle(s.goalId)}</span> },
    { key: "segments", label: "Segments", right: true, value: (s) => s.segmentIds.length },
    { key: "field", label: "Field dates", value: (s) => s.fieldStart, cell: (s) => <span className="whitespace-nowrap">{fmtDate(s.fieldStart)}<br />to {fmtDate(s.fieldEnd)}</span> },
    { key: "owner", label: "Owner", value: (s) => owner(s.ownerStakeholderId) },
    { key: "sample", label: "Sample", right: true, value: (s) => s.sampleSize, optional: true },
    { key: "class", label: "Classification", value: (s) => s.classification, optional: true },
    /* The row end opens the study to read. It has no label, so it stays out of the column chooser and the export. */
    {
      key: "open",
      label: "",
      value: () => "",
      cell: (s) => (
        <Button size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground" aria-label={`View study ${s.name}`} onClick={() => setReadingId(s.id)}>
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      ),
    },
  ];

  const countIn = (status: ResearchStudy["status"]) => ctx.studies.filter((s) => s.status === status).length;
  /* The window is the span the studies themselves cover, so a rescheduled study moves the axis with it. */
  const fieldStarts = ctx.studies.map((s) => s.fieldStart).sort();
  const fieldEnds = ctx.studies.map((s) => s.fieldEnd).sort();
  const reading = ctx.studies.find((s) => s.id === readingId);
  const readingVisible = reading ? ctx.canSee(reading.id) : false;
  const readingSurveys = reading ? surveys.filter((s) => s.studyId === reading.id) : [];
  const readingTranscripts = reading ? ctx.seed.transcripts.filter((t) => t.studyId === reading.id) : [];

  return (
    <div className="space-y-3">
      <StudyRequests
        col={requests}
        people={db.stakeholders}
        meId={meId}
        canRequest={canRequestStudy(role)}
        canPlan={role === STUDY_ANALYST_ROLE}
        brands={permitted.brands}
        brandName={ctx.brandName}
        onPlan={(request) => setEditing({ draft: { ...newDraft(), brandId: request.brandId, researchQuestion: request.question }, requestId: request.id })}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionHeading
          className="min-w-0 flex-1"
          icon={<FlaskConical />}
          title="Studies in scope"
          summary={`${countIn("In field")} in field${countIn("Awaiting setup approval") > 0 ? ` · ${countIn("Awaiting setup approval")} awaiting setup approval` : ""} · ${countIn("Draft")} draft · ${countIn("Completed")} completed`}
        />
        <SegmentedToggle<"list" | "timeline">
          label="Studies layout"
          value={layout}
          onChange={setLayout}
          options={[{ value: "list", label: "List" }, { value: "timeline", label: "Timeline" }]}
        />
      </div>
      {layout === "timeline" ? (
        <ChartCard
          title="Fieldwork timeline"
          basis="Each study from its field start to its field end, coloured by status. Select a bar to read the study."
          action={<CountChip>{plural(ctx.studies.length, "study", "studies")}</CountChip>}
        >
          <GanttChart
            label="Fieldwork timeline of the studies in scope"
            rowHeader="Study"
            start={fieldStarts[0] ?? TODAY}
            end={fieldEnds[fieldEnds.length - 1] ?? TODAY}
            rows={[...ctx.studies]
              .sort((a, b) => a.fieldStart.localeCompare(b.fieldStart, DEFAULT_LOCALE))
              .map((s) => ({
                id: s.id,
                label: s.name,
                sub: `${METHOD_LABELS[s.method]} · ${owner(s.ownerStakeholderId)}`,
                bars: [{
                  id: s.id,
                  start: s.fieldStart,
                  end: s.fieldEnd,
                  label: s.name,
                  tone: ganttTone(STUDY_BADGE[s.status]),
                  detail: s.status,
                  onSelect: () => setReadingId(s.id),
                }],
              }))}
            legend={[
              { label: "Draft", tone: ganttTone(STUDY_BADGE.Draft) },
              { label: "Awaiting setup approval", tone: ganttTone(STUDY_BADGE["Awaiting setup approval"]) },
              { label: "In field", tone: ganttTone(STUDY_BADGE["In field"]) },
              { label: "Completed", tone: ganttTone(STUDY_BADGE.Completed) },
            ]}
            emptyText="No study in this scope has field dates to draw."
          />
        </ChartCard>
      ) : (
        <DataList
          listId="studies"
          rows={ctx.studies}
          columns={columns}
          toolbar={canEdit && <Button size="sm" onClick={() => setEditing({ draft: newDraft() })}><Plus className="mr-1 h-3.5 w-3.5" />New study</Button>}
          empty={<EmptyState icon={FlaskConical} title="No studies match" hint="Studies tie a research question to a goal and target segments." action={canEdit ? { label: "New study", onClick: () => setEditing({ draft: newDraft() }) } : undefined} />}
        />
      )}
      {editing && <StudyForm ctx={ctx} initial={editing.draft} isNew={!editing.id} onClose={() => setEditing(null)} onSave={save} />}
      {reading && (
        <StudyDetailSheet
          study={reading}
          ownerName={owner(reading.ownerStakeholderId)}
          goalTitle={goalTitle(reading.goalId)}
          reach={reading.brandId ? ctx.brandName(reading.brandId) : "Enterprise-wide"}
          segmentNames={reading.segmentIds.flatMap((id) => db.segments.find((segment) => segment.id === id)?.name ?? [])}
          blockers={reading.status === "Draft" ? studyStartBlockers(reading, goals, segmentIds) : []}
          outputs={readingVisible ? { surveys: readingSurveys, transcriptCount: readingTranscripts.length } : null}
          hiddenOutputCount={readingSurveys.length + readingTranscripts.length}
          insights={ctx.seed.insights.filter((i) => i.studyId === reading.id)}
          onClose={() => setReadingId(null)}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* FR-2.1.02 Survey builder                                            */
/* ------------------------------------------------------------------ */

function MobilePreview({ questions }: { questions: SurveyQuestion[] }) {
  const [currentId, setCurrentId] = useState<string | null>(questions[0]?.id ?? null);
  const [answer, setAnswer] = useState<string | null>(null);
  const index = questions.findIndex((q) => q.id === currentId);
  const question = questions[index];
  const advance = () => { setCurrentId(nextQuestionId(questions, question.id, answer)); setAnswer(null); };
  return (
    <div className="mx-auto w-60 rounded-[2rem] border-4 border-foreground/70 bg-background p-3" aria-label="Mobile preview">
      <div className="mx-auto mb-3 h-1 w-12 rounded-full bg-foreground/30" />
      <div className="flex min-h-72 flex-col gap-2">
        {question ? (
          <>
            <p className="text-[11px] text-muted-foreground">Question {index + 1} of {questions.length}</p>
            <p className="text-sm font-medium">{question.text || "Question text"}</p>
            {question.type === "open" ? <Textarea rows={3} aria-label="Answer" /> : (
              <div className={cn("gap-1", question.type === "scale" ? "flex" : "grid")}>
                {answerOptions(question).map((option) => (
                  <Button key={option} size="sm" variant={answer === option ? "default" : "outline"} className="h-auto min-h-8 flex-1 whitespace-normal" onClick={() => setAnswer(option)}>{option}</Button>
                ))}
              </div>
            )}
            <Button size="sm" className="mt-auto" onClick={advance}>Next</Button>
          </>
        ) : (
          <div className="m-auto text-center">
            <p className="text-sm font-medium">End of survey</p>
            <Button size="sm" variant="outline" className="mt-2" onClick={() => setCurrentId(questions[0]?.id ?? null)}>Restart preview</Button>
          </div>
        )}
      </div>
    </div>
  );
}

function ResultChart({ result }: { result: QuestionResult }) {
  const data = result.answers.map((a) => ({ option: a.option, Responses: a.count, label: `${a.count} (${pct(a.share)})` }));
  return (
    <ResponsiveContainer width="100%" height={data.length * 30 + 8}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 88, bottom: 0, left: 0 }} barCategoryGap={8}>
        <XAxis type="number" hide domain={[0, "dataMax"]} />
        <YAxis type="category" dataKey="option" width={132} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: CHART_MUTED }} />
        <ChartTooltip cursor={{ fill: "hsl(var(--muted))" }} contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", fontSize: 12 }} />
        <Bar dataKey="Responses" fill={CHART_PRIMARY} radius={[0, 6, 6, 0]} isAnimationActive={false}>
          <LabelList dataKey="label" position="right" style={{ fontSize: 11, fill: CHART_MUTED }} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

function SurveyTab({ ctx, col }: { ctx: Ctx; col: Collection<Survey> }) {
  const { db, role, studies, allStudies, canSee, personaName } = ctx;
  const inScope = col.records.filter((s) => studies.some((study) => study.id === s.studyId));
  const visible = inScope.filter((s) => canSee(s.studyId));
  const [selectedId, setSelectedId] = useState("");
  const [draft, setDraft] = useState<Survey | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const saved = visible.find((s) => s.id === selectedId) ?? visible[0];
  if (!saved) return <EmptyState icon={ClipboardList} title={`No surveys ${ctx.scopePhrase}`} hint="Surveys belong to a study, so they follow its brand and region." action={ctx.clearScope} />;

  const survey = draft?.id === saved.id ? draft : saved;
  const editable = survey.status === "Draft" && canEditResearch(role);
  const dirty = draft?.id === saved.id;
  const patch = (next: Partial<Survey>) => setDraft({ ...survey, ...next });
  const setQuestion = (id: string, change: Partial<SurveyQuestion>) =>
    patch({ questions: survey.questions.map((q) => (q.id === id ? { ...q, ...change } : q)) });
  const problems = skipProblems(survey.questions);
  const blockers = surveyOpenBlockers(survey, allStudies.find((s) => s.id === survey.studyId));
  const notice = quotaNotice(survey, personaName);
  const health = syncHealth(survey);
  const results = surveyResults(survey);
  const unusedPersonas = db.customerPersonas.filter((p) => !survey.quotas.some((q) => q.personaId === p.id));
  const saveDraft = () => {
    col.updateIn(survey.id, { ...survey, questions: cleanQuestions(survey.questions) });
    setDraft(null);
    toast.success("Survey saved");
  };
  const sync = () => {
    const { survey: next, run } = applySyncBatch(saved, simulatedBatch(saved), DEMO_NOW_ISO);
    col.updateIn(saved.id, { quotas: next.quotas, status: next.status, syncLog: next.syncLog });
    toast.success(`Simulated sync: ${run.accepted} accepted, ${run.rejected} rejected`);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <PickField id="survey-pick" label="Survey" className="w-72" value={saved.id} onChange={(id) => { setSelectedId(id); setDraft(null); }} options={visible.map((s) => ({ value: s.id, label: s.title }))} />
        <PickField id="survey-provider" label="Provider" className="w-40" value={survey.provider} disabled={!editable} onChange={(provider) => patch({ provider: provider as SurveyProvider })} options={SURVEY_PROVIDERS.map((p) => ({ value: p, label: p }))} />
        <TextField id="survey-external" label="Provider study ID" className="w-44" disabled={!editable} value={survey.externalStudyId} onChange={(e) => patch({ externalStudyId: e.target.value })} />
        <StatusBadge status={SURVEY_BADGE[survey.status]} className="mb-2">{survey.status}</StatusBadge>
        {visible.length < inScope.length && <span className="mb-2"><Masked label={`${plural(inScope.length - visible.length, "survey")} hidden by your role`} /></span>}
        {editable && (
          <div className="mb-0.5 ml-auto flex gap-2">
            {dirty && <Button size="sm" variant="outline" onClick={() => setDraft(null)}>Discard</Button>}
            <Button size="sm" variant="outline" disabled={!dirty || problems.length > 0} onClick={saveDraft}>Save survey</Button>
            <Button size="sm" disabled={dirty || blockers.length > 0} onClick={() => col.updateIn(survey.id, { status: "Open" })}>Open survey</Button>
          </div>
        )}
      </div>
      {editable && blockers.length > 0 && <p className="text-xs text-warning">Before this can open: {blockers.join(" ")}</p>}
      {notice && <p role="status" className="rounded-md border border-info/20 bg-info/5 p-3 text-sm">{notice}</p>}

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_20rem_16.5rem]">
        <Panel title="Questions" note="In the order a respondent meets them." action={<CountChip>{plural(survey.questions.length, "question")}</CountChip>}>
          {survey.questions.map((question, index) => {
            const iconButton = "h-8 w-8 shrink-0";
            const reorder = (to: number) => patch({ questions: moveQuestion(survey.questions, index, to) });
            const problem = problems.find((p) => p.questionId === question.id)?.message;
            return (
              <div
                key={question.id}
                draggable={editable}
                onDragStart={() => setDragFrom(index)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => { if (dragFrom !== null) patch({ questions: moveQuestion(survey.questions, dragFrom, index) }); setDragFrom(null); }}
                className="space-y-2 rounded-md border p-2"
              >
                <div className="flex items-center gap-1">
                  {editable && <GripVertical className="h-4 w-4 cursor-grab text-muted-foreground" aria-hidden="true" />}
                  <span className="w-7 text-xs font-medium text-muted-foreground">Q{index + 1}</span>
                  {editable ? <Input aria-label={`Question ${index + 1} text`} className="h-8" value={question.text} onChange={(e) => setQuestion(question.id, { text: e.target.value })} /> : <span className="text-sm">{question.text}</span>}
                  {editable && (
                    <>
                      <Button size="icon" variant="ghost" className={iconButton} disabled={index === 0} aria-label={`Move question ${index + 1} up`} onClick={() => reorder(index - 1)}><ArrowUp className="h-4 w-4" /></Button>
                      <Button size="icon" variant="ghost" className={iconButton} disabled={index === survey.questions.length - 1} aria-label={`Move question ${index + 1} down`} onClick={() => reorder(index + 1)}><ArrowDown className="h-4 w-4" /></Button>
                      <Button size="icon" variant="ghost" className={iconButton} aria-label={`Remove question ${index + 1}`} onClick={() => patch({ questions: survey.questions.filter((q) => q.id !== question.id) })}><X className="h-4 w-4" /></Button>
                    </>
                  )}
                </div>
                <p className="pl-8 text-xs text-muted-foreground">{QUESTION_LABELS[question.type]}{!editable && question.options.length > 0 && `: ${question.options.join(", ")}`}</p>
                {editable && (question.type === "single" || question.type === "multiple") && (
                  <Textarea aria-label={`Question ${index + 1} answers, one per line`} rows={Math.max(2, question.options.length)} className="ml-8 w-[calc(100%-2rem)] text-sm" value={question.options.join("\n")} onChange={(e) => setQuestion(question.id, { options: e.target.value.split("\n") })} />
                )}
                {problem && <p className="pl-8 text-xs text-destructive">{problem}</p>}
              </div>
            );
          })}
          {editable && (
            <div className="flex flex-wrap gap-2 pt-1">
              {(Object.keys(QUESTION_LABELS) as QuestionType[]).map((type) => (
                <Button key={type} size="sm" variant="outline" onClick={() => patch({ questions: [...survey.questions, newQuestion(survey.questions, type)] })}>
                  <Plus className="mr-1 h-3.5 w-3.5" />{QUESTION_LABELS[type]}
                </Button>
              ))}
            </div>
          )}
          {survey.status !== "Draft" && <p className="text-xs text-muted-foreground">Questions lock once a survey opens, so results stay comparable.</p>}
        </Panel>

        <Panel
          title="Skip logic and quotas"
          note="Completes against each persona's limit, from the last sync."
          action={<CountChip>{plural(survey.quotas.length, "quota")}</CountChip>}
        >
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">Skip logic</p>
              {survey.questions.map((question, index) => {
                if (!canSkipFrom(question)) return null;
                const targetOf = (id: string) => (id === SKIP_TO_END ? "End of survey" : `Q${survey.questions.findIndex((q) => q.id === id) + 1}`);
                if (!editable) return question.skip ? <p key={question.id} className="text-sm">Q{index + 1}: if "{question.skip.whenOption}", go to {targetOf(question.skip.goTo)}</p> : null;
                const later = survey.questions.slice(index + 1).map((q) => ({ value: q.id, label: targetOf(q.id) }));
                const setSkip = (whenOption: string, goTo: string) => setQuestion(question.id, { skip: { whenOption, goTo } });
                return (
                  <div key={question.id} className="grid grid-cols-[2rem_1fr_1fr_1.75rem] items-center gap-1">
                    <span className="text-xs text-muted-foreground">Q{index + 1}</span>
                    <Pick value={question.skip?.whenOption ?? ""} placeholder="If answer" onChange={(option) => setSkip(option, question.skip?.goTo ?? SKIP_TO_END)} options={answerOptions(question).filter(Boolean).map((o) => ({ value: o, label: o }))} />
                    <Pick value={question.skip?.goTo ?? ""} placeholder="Go to" disabled={!question.skip} onChange={(goTo) => setSkip(question.skip?.whenOption ?? "", goTo)} options={[...later, { value: SKIP_TO_END, label: "End of survey" }]} />
                    {question.skip && <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Clear skip rule on question ${index + 1}`} onClick={() => setQuestion(question.id, { skip: undefined })}><X className="h-3.5 w-3.5" /></Button>}
                  </div>
                );
              })}
            </div>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-medium text-muted-foreground">Quotas per persona</p>
                <SurveyFeedLabel provider={survey.provider} compact />
              </div>
              {survey.quotas.map((quota) => (
                <div key={quota.id} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate">{personaName(quota.personaId)}</span>
                    {editable ? (
                      <span className="flex items-center gap-1">
                        <Input aria-label={`Quota for ${personaName(quota.personaId)}`} type="number" min={1} className="h-7 w-20" value={quota.limit} onChange={(e) => patch({ quotas: survey.quotas.map((q) => (q.id === quota.id ? { ...q, limit: Number(e.target.value) } : q)) })} />
                        <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Remove quota for ${personaName(quota.personaId)}`} onClick={() => patch({ quotas: survey.quotas.filter((q) => q.id !== quota.id) })}><X className="h-3.5 w-3.5" /></Button>
                      </span>
                    ) : <span className="tabular-nums text-muted-foreground">{quota.completes} of {quota.limit}</span>}
                  </div>
                  <Progress value={Math.min(100, (quota.completes / Math.max(quota.limit, 1)) * 100)} className="h-1.5" />
                </div>
              ))}
              {editable && unusedPersonas.length > 0 && (
                <Pick value="" placeholder="Add a persona quota" onChange={(id) => patch({ quotas: [...survey.quotas, newQuota(survey.quotas, id)] })} options={unusedPersonas.map((p) => ({ value: p.id, label: p.name }))} />
              )}
            </div>
        </Panel>

        <div>
          <p className="mb-2 text-center text-xs text-muted-foreground">Mobile preview</p>
          <MobilePreview key={`${survey.id}:${survey.questions.length}`} questions={survey.questions} />
        </div>
      </div>

      <ChartCard
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span>Results from {survey.provider}</span>
            <SurveyFeedLabel provider={survey.provider} />
            <Simulated label="Simulated sync" />
          </span>
        }
        basis={
          <>
            <span className="block">Answers to each closed question, as of the last sync.</span>
            <span className="block">Study ID {survey.externalStudyId || "not set"} · {plural(surveyCompletes(survey), "response")}</span>
            {health.failed && (
              <span className="block text-destructive">
                The last sync failed. Last successful sync: {health.lastSuccessAt ? fmtDateShort(health.lastSuccessAt) : "never"}.
              </span>
            )}
          </>
        }
        action={
          <Button size="sm" variant="outline" disabled={survey.status === "Draft" || !survey.externalStudyId} onClick={sync}>
            <RefreshCw className="mr-1 h-3.5 w-3.5" />{health.failed ? "Retry sync" : "Sync results"}
          </Button>
        }
        legend={surveyCompletes(survey) === 0 ? undefined : [{ label: "Responses per answer, with its share of the respondents who reached the question", colour: CHART_PRIMARY }]}
      >
          {surveyCompletes(survey) === 0 ? <p className="text-sm text-muted-foreground">No responses yet. Results appear after the first sync.</p> : (
            <div className="grid gap-4 lg:grid-cols-2">
              {results.map((result, index) => (
                <div key={result.questionId}>
                  <p className="text-sm font-medium">Q{index + 1}. {result.text}</p>
                  <p className="mb-1 text-xs text-muted-foreground">{plural(result.reached, "respondent")} reached this question</p>
                  {result.type === "open" ? <p className="text-xs text-muted-foreground">Open text stays with the provider in this simulation.</p> : <ResultChart result={result} />}
                </div>
              ))}
            </div>
          )}
          {survey.syncLog.length > 0 && (
            <ul className="mt-4 space-y-1 border-t pt-2 text-xs text-muted-foreground">
              {[...survey.syncLog].reverse().slice(0, 4).map((run, index) => (
                <li key={`${run.at}-${index}`}>{fmtDateShort(run.at)}: {run.status}, {run.accepted} accepted, {run.rejected} rejected. {run.note}.</li>
              ))}
            </ul>
          )}
      </ChartCard>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* FR-2.1.03 Interview coding                                          */
/* ------------------------------------------------------------------ */

function CodingTab({ ctx, codesCol, excerptsCol, logCol, actor }: { ctx: Ctx; codesCol: Collection<ResearchCode>; excerptsCol: Collection<CodedExcerpt>; logCol: Collection<CodingLogEntry>; actor: string }) {
  const { seed, studies, canSee, role } = ctx;
  const [params, setParams] = useSearchParams();
  const [pending, setPending] = useState<TextSelection | null>(null);
  const [selectionError, setSelectionError] = useState("");
  const [codeName, setCodeName] = useState("");
  const [theme, setTheme] = useState("");
  const [codeError, setCodeError] = useState("");
  const [deleting, setDeleting] = useState<ResearchCode | null>(null);
  const inScope = seed.transcripts.filter((t) => studies.some((s) => s.id === t.studyId));
  const visible = inScope.filter((t) => canSee(t.studyId));
  const transcript = visible.find((t) => t.id === params.get("transcript")) ?? visible[0];
  const focusLine = params.get("line");
  useEffect(() => {
    if (focusLine) document.getElementById(`line-${focusLine}`)?.scrollIntoView?.({ block: "center" });
  }, [focusLine, transcript?.id]);
  if (!transcript) return <EmptyState icon={Lock} title="No transcripts you can open" hint="Transcripts follow their study's classification and the active scope." action={ctx.clearScope} />;

  const canEdit = canEditResearch(role);
  const excerpts = excerptsCol.records;
  const codes = codesCol.records.filter((c) => c.studyId === transcript.studyId);
  const siblingIds = seed.transcripts.filter((t) => t.studyId === transcript.studyId).map((t) => t.id);
  const studyExcerpts = excerpts.filter((e) => siblingIds.includes(e.transcriptId));
  const themes = themeRollup(codes, studyExcerpts);
  const codeLabel = (excerpt: CodedExcerpt) => codes.filter((c) => excerpt.codeIds.includes(c.id)).map((c) => c.name).join(", ");

  const capture = () => {
    if (!canEdit) return;
    const found = locateSelection(window.getSelection());
    if (!found) return;
    if (found === "across-lines") {
      setPending(null);
      setSelectionError("Select text within one line, so the excerpt can link back to it.");
      return;
    }
    const line = transcript.lines.find((l) => l.id === found.lineId);
    const span = line && normaliseSelection(line.text, found.start, found.end);
    setSelectionError("");
    setPending(span ? { transcriptId: transcript.id, lineId: found.lineId, ...span } : null);
  };
  const apply = (codeId: string, selection: TextSelection | null = pending) => {
    if (!selection) return;
    const change = applyCode(excerpts, selection, codeId);
    if (change.kind === "create") excerptsCol.createIn(change.excerpt, "EXC-");
    if (change.kind === "update") excerptsCol.updateIn(change.id, { codeIds: change.codeIds });
    setPending(null);
    window.getSelection()?.removeAllRanges();
  };
  const createCode = () => {
    const problem = codeNameProblem(codeName, codes);
    setCodeError(problem ?? "");
    if (problem) return;
    const id = codesCol.createIn({ studyId: transcript.studyId, name: codeName.trim(), theme: theme.trim() || UNTHEMED }, "COD-");
    apply(id);
    setCodeName("");
    setTheme("");
  };
  const deleteCode = (code: ResearchCode) => {
    const { updates, removedIds } = removeCode(excerpts, code.id);
    updates.forEach((u) => excerptsCol.updateIn(u.id, { codeIds: u.codeIds }));
    removedIds.forEach((id) => excerptsCol.removeFrom(id));
    codesCol.removeFrom(code.id);
    logCol.createIn({ at: DEMO_NOW_ISO, actor, codeName: code.name, excerptsChanged: updates.length, excerptsRemoved: removedIds.length }, "CLG-");
    setDeleting(null);
    toast.success(`Deleted ${code.name} from ${plural(updates.length + removedIds.length, "excerpt")}`);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <PickField id="transcript-pick" label="Transcript" className="w-80" value={transcript.id} onChange={(id) => { setPending(null); setParams({ tab: "coding", transcript: id }); }} options={visible.map((t) => ({ value: t.id, label: t.title }))} />
        <span className="mb-2 text-xs text-muted-foreground">{transcript.participant} · {fmtDateShort(transcript.heldOn)}</span>
        {visible.length < inScope.length && <span className="mb-2"><Masked label={`${plural(inScope.length - visible.length, "transcript")} hidden by your role`} /></span>}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Card>
          <CardHeading
            title="Transcript"
            description="Coded passages are highlighted; hover one to see its codes."
            right={
              <>
                <CountChip>{plural(transcript.lines.length, "line")}</CountChip>
              </>
            }
            className="pb-2"
          />
          <CardContent className="space-y-1" onMouseUp={capture} onKeyUp={capture}>
            {transcript.lines.map((line) => {
              const onLine = excerpts.filter((e) => e.transcriptId === transcript.id && e.lineId === line.id);
              return (
                <div key={line.id} id={`line-${line.id}`} className={cn("grid grid-cols-[5.5rem_1fr] gap-2 rounded-md p-1.5", focusLine === line.id && "ring-2 ring-primary")}>
                  <span className="select-none text-xs text-muted-foreground">{line.id.slice(1)}. {line.speaker}</span>
                  <p data-line-id={line.id} className="text-sm leading-relaxed">
                    {lineSegments(line.text, onLine).map((segment) => {
                      const covering = onLine.filter((e) => segment.excerptIds.includes(e.id));
                      return covering.length > 0
                        ? <mark key={segment.start} title={covering.map(codeLabel).join("; ")} className="rounded-sm bg-primary/15 text-foreground">{segment.text}</mark>
                        : <span key={segment.start}>{segment.text}</span>;
                    })}
                  </p>
                </div>
              );
            })}
          </CardContent>
        </Card>
        <div className="space-y-3">
          <Panel title="Codes" note="Each code with its theme and the excerpts it is applied to." action={<CountChip>{plural(codes.length, "code")}</CountChip>}>
              {canEdit && (
                <p className={cn("rounded-md border p-2 text-sm", selectionError ? "border-destructive/20 text-destructive" : pending ? "border-info/20 bg-info/5" : "text-muted-foreground")}>
                  {selectionError || (pending ? `Selected: "${pending.text}"` : "Highlight text in the transcript, then choose a code.")}
                </p>
              )}
              {codes.map((code) => {
                const uses = excerpts.filter((e) => e.codeIds.includes(code.id));
                return (
                  <div key={code.id} className="flex items-center gap-2 text-sm">
                    <Button size="sm" variant="outline" className="h-7" disabled={!canEdit || !pending} onClick={() => apply(code.id)}>Apply</Button>
                    <span className="min-w-0 flex-1 truncate">{code.name} <span className="text-xs text-muted-foreground">{code.theme} · {uses.length}</span></span>
                    {canEdit && <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Delete code ${code.name}`} onClick={() => setDeleting(code)}><Trash2 className="h-3.5 w-3.5" /></Button>}
                  </div>
                );
              })}
              {canEdit && (
                <div className="grid grid-cols-[1fr_1fr_auto] items-start gap-2 border-t pt-2">
                  <div>
                    <Input aria-label="New code name" placeholder="New code" className="h-8" value={codeName} onChange={(e) => setCodeName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && createCode()} />
                    {codeError && <p className="mt-1 text-xs text-destructive">{codeError}</p>}
                  </div>
                  <Input aria-label="Theme" placeholder="Theme" list="research-themes" className="h-8" value={theme} onChange={(e) => setTheme(e.target.value)} />
                  <datalist id="research-themes">{themes.map((t) => <option key={t.theme} value={t.theme} />)}</datalist>
                  <Button size="sm" className="h-8" onClick={createCode}>Add code</Button>
                </div>
              )}
          </Panel>
          <Panel title="Themes" note="Excerpts rolled up by theme, each linked back to its line." action={<CountChip>{plural(themes.length, "theme")}</CountChip>}>
              {themes.map((group) => (
                <div key={group.theme}>
                  <p className="text-sm font-medium">{group.theme} <span className="font-normal text-muted-foreground">({group.count})</span></p>
                  <ul className="mt-1 space-y-1">
                    {group.excerpts.map((excerpt) => (
                      <li key={excerpt.id} className="text-sm">
                        "{excerpt.text}" <span className="text-xs text-muted-foreground">{excerpt.codeNames.join(", ")} · </span>
                        <Link className="text-xs text-info hover:underline" to={sourceLinePath(excerpt.transcriptId, excerpt.lineId)}>Line {excerpt.lineId.slice(1)}</Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
          </Panel>
          {logCol.records.length > 0 && (
            <Panel title="Change log" action={<CountChip>{plural(logCol.records.length, "change")}</CountChip>}>
              <ul className="space-y-1 text-xs text-muted-foreground">
                {logCol.records.map((entry) => (
                  <li key={entry.id}>{fmtDateShort(entry.at)}: {entry.actor} deleted code "{entry.codeName}". {entry.excerptsChanged} excerpts changed, {entry.excerptsRemoved} removed.</li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      </div>
      {deleting && (
        <ConfirmDelete
          name={deleting.name}
          linked={excerpts.filter((e) => e.codeIds.includes(deleting.id)).map((e) => `Excerpt: ${e.text}`)}
          onCancel={() => setDeleting(null)}
          onConfirm={() => deleteCode(deleting)}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* FR-2.1.04 Win-loss                                                  */
/* ------------------------------------------------------------------ */

function OpportunitySheet({ ctx, deal, record, col, onClose }: { ctx: Ctx; deal: DealRow; record?: WinLossRecord; col: Collection<WinLossRecord>; onClose: () => void }) {
  const { db, seed, role, canSee } = ctx;
  const [draft, setDraft] = useState<WinLossRecord | undefined>(record);
  const [error, setError] = useState("");
  useEffect(() => setDraft(record), [record]);
  const canWrite = canContributeWinLoss(role) && canSee(deal.studyId);
  const create = () => col.createIn(newWinLossRecord(deal), "WLR-");
  const save = () => {
    if (!draft) return;
    const problem = reasonsProblem(draft.reasons);
    setError(problem ?? "");
    if (problem) return;
    col.updateIn(draft.id, draft);
    toast.success("Win-loss record saved");
    onClose();
  };
  const competitors = db.competitors.map((c) => ({ value: c.name, label: c.name }));
  return (
    <SidePanel title={deal.name} description="Opportunity view" onClose={onClose}>
          <div className="flex flex-wrap items-center gap-2">
            <ExternalDataLabel feed="m2.1-salesforce-winloss" />
            <Simulated label="Simulated Salesforce record" />
          </div>
          <dl className="grid grid-cols-2 gap-2">
            <div><dt className="text-xs text-muted-foreground">Stage</dt><dd>{deal.stage}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Amount</dt><dd>{fmtCurrency(deal.amount)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Closed</dt><dd>{fmtDateShort(deal.closedOn)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Brand</dt><dd>{ctx.brandName(deal.brandId)}</dd></div>
          </dl>
          {!record && (canWrite ? <Button onClick={create}>Create win-loss record</Button> : <p className="text-muted-foreground">No win-loss record yet.</p>)}
          {record && !canSee(deal.studyId) && <Masked label="Win-loss detail masked for your role" />}
          {draft && canSee(deal.studyId) && (
            <div className="space-y-3 border-t pt-3">
              <p>Outcome: {draft.outcome}</p>
              <PickField id="wl-role" label="Buyer role" disabled={!canWrite} value={draft.buyerRole} placeholder="Choose a role" onChange={(buyerRole) => setDraft({ ...draft, buyerRole })} options={BUYER_ROLES.map((r) => ({ value: r, label: r }))} />
              <CheckList legend={`Top ${MAX_REASONS} reasons`} disabled={!canWrite} items={DEAL_REASONS.map((r) => ({ value: r, label: r }))} selected={draft.reasons} onChange={(reasons) => setDraft({ ...draft, reasons })} error={error} />
              <PickField id="wl-competitor" label="Competitor" disabled={!canWrite} value={draft.competitor} placeholder="Choose a competitor" onChange={(competitor) => setDraft({ ...draft, competitor })} options={competitors} />
              <PickField id="wl-interview" label="Interview link" disabled={!canWrite} value={draft.interviewTranscriptId || NONE} onChange={(value) => setDraft({ ...draft, interviewTranscriptId: value === NONE ? "" : value })} options={[{ value: NONE, label: "No interview yet" }, ...seed.transcripts.filter((t) => t.studyId === deal.studyId).map((t) => ({ value: t.id, label: t.title }))]} />
              {canWrite && <Button onClick={save}>Save record</Button>}
            </div>
          )}
    </SidePanel>
  );
}

function WinLossTab({ ctx, col }: { ctx: Ctx; col: Collection<WinLossRecord> }) {
  const { seed, edb, scope, canSee, brandName } = ctx;
  const [preset, setPreset] = useState<"all" | "missing">("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const modelOf = (brandId: string) => businessModelOf(brandId, edb);
  if (scope.brandId && !winLossApplies(modelOf(scope.brandId))) {
    return <EmptyState icon={Library} title="Win-loss applies to B2B and mixed brands" hint={`${brandName(scope.brandId)} is a B2C brand, so it has no deals or buying committees.`} action={ctx.clearScope} />;
  }
  const rows = scopedDealRows(seed.deals, col.records, scope, edb);
  const missing = missingLossReason(rows);
  const open = rows.find((r) => r.id === openId);
  const guarded = (row: DealRow, text: string) => (canSee(row.studyId) ? text : MASKED_FIELD);
  const maskedCell = (row: DealRow, text: string) => (canSee(row.studyId) ? text || <span className="text-muted-foreground">Not set</span> : <Masked />);
  const columns: Column<DealRow>[] = [
    { key: "deal", label: "Deal", value: (r) => r.name, cell: (r) => <TextLink onClick={() => setOpenId(r.id)}>{r.name}</TextLink> },
    { key: "brand", label: "Brand", value: (r) => brandName(r.brandId), cell: (r) => <>{brandName(r.brandId)}{modelOf(r.brandId) === "mixed" && <p className="text-xs text-muted-foreground">Mixed brand, B2B record</p>}</> },
    { key: "stage", label: "Stage", value: (r) => r.stage },
    /* XC-006: exported as whole units of the reporting currency, under "Amount (EUR)" at Meridian. */
    { key: "amount", label: "Amount", csvLabel: `Amount (${shownCurrency(HELD_CURRENCY)})`, right: true, value: (r) => Math.round(heldToShown(r.amount, HELD_CURRENCY)), cell: (r) => fmtCurrency(r.amount) },
    { key: "closed", label: "Closed", value: (r) => r.closedOn, cell: (r) => <span className="whitespace-nowrap">{fmtDate(r.closedOn)}</span> },
    { key: "role", label: "Buyer role", value: (r) => guarded(r, r.record?.buyerRole ?? ""), cell: (r) => maskedCell(r, r.record?.buyerRole ?? "") },
    { key: "reasons", label: "Top reasons", value: (r) => guarded(r, r.record?.reasons.join("; ") ?? ""), cell: (r) => maskedCell(r, r.record?.reasons.join(", ") ?? "") },
    { key: "competitor", label: "Competitor", value: (r) => guarded(r, r.record?.competitor ?? ""), cell: (r) => maskedCell(r, r.record?.competitor ?? "") },
    {
      key: "interview",
      label: "Interview",
      value: (r) => guarded(r, r.record?.interviewTranscriptId ?? ""),
      cell: (r) => {
        if (!canSee(r.studyId)) return <Masked />;
        const id = r.record?.interviewTranscriptId;
        return id ? <Link className="text-info hover:underline" to={sourceLinePath(id, "L1")}>Open</Link> : <span className="text-muted-foreground">Not set</span>;
      },
    },
    {
      key: "flags",
      label: "Flags",
      value: (r) => r.missing.join("; "),
      cell: (r) => (
        <div className="flex max-w-[14rem] flex-wrap gap-1">
          {isMissingLossReason(r) && <StatusBadge status="requested">{MISSING_LOSS_REASON}</StatusBadge>}
          {r.missing.length > 0 && <span className="text-xs text-warning">Missing: {r.missing.join(", ")}</span>}
        </div>
      ),
    },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <ExternalDataLabel feed="m2.1-salesforce-winloss" />
        <Simulated label="Simulated Salesforce" />
        Open a deal to see its opportunity view; records are created from the button there.
      </div>
      <DataList
        listId="win-loss"
        rows={preset === "missing" ? missing : rows}
        columns={columns}
        extra={{ value: preset, apply: (value) => setPreset(value === "missing" ? "missing" : "all") }}
        toolbar={
          <>
            <Button size="sm" variant={preset === "all" ? "default" : "outline"} onClick={() => setPreset("all")}>All closed deals ({rows.length})</Button>
            <Button size="sm" variant={preset === "missing" ? "default" : "outline"} onClick={() => setPreset("missing")}>{MISSING_LOSS_REASON} ({missing.length})</Button>
          </>
        }
        empty={<EmptyState icon={Library} title={preset === "missing" ? "Every lost deal has a reason" : "No closed deals in this scope"} hint="Win-loss records explain why closed B2B deals went the way they did." action={preset === "missing" ? { label: "Show all closed deals", onClick: () => setPreset("all") } : undefined} />}
      />
      {open && <OpportunitySheet ctx={ctx} deal={open} record={open.record} col={col} onClose={() => setOpenId(null)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* FR-2.1.05 Repository                                                */
/* ------------------------------------------------------------------ */

function EvidenceList({ items }: { items: EvidenceItem[] }) {
  return (
    <ul className="space-y-1 text-sm">
      {items.map((item) => (
        <li key={item.id}>
          <span className="text-xs text-muted-foreground">{item.kind}: </span>{item.text}{" "}
          {item.transcriptId && item.lineId && <Link className="text-xs text-info hover:underline" to={sourceLinePath(item.transcriptId, item.lineId)}>Line {item.lineId.slice(1)}</Link>}
        </li>
      ))}
    </ul>
  );
}

function RepositoryTab({ ctx }: { ctx: Ctx }) {
  const { db, edb, seed, studies, canSee, studyName, brandName } = ctx;
  const [tags, setTags] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const inScope = seed.insights.filter((i) => studies.some((s) => s.id === i.studyId));
  const rows = filterInsights(inScope, { tags, search, studyName, evidenceVisible: (i) => canSee(i.studyId) });
  const open = inScope.find((i) => i.id === openId);
  const labelOf = (kind: TagKind, value: string): string => {
    if (kind === "segment") return db.segments.find((s) => s.id === value)?.name ?? value;
    if (kind === "channel") return edb.channelProfiles.find((c) => c.id === value)?.name ?? value;
    return kind === "brand" ? brandName(value) : value;
  };
  const tagName = (key: string) => {
    const [kind, ...value] = key.split(":");
    return labelOf(kind as TagKind, value.join(":"));
  };
  const clear = () => { setTags([]); setSearch(""); };
  const columns: Column<Insight>[] = [
    { key: "title", label: "Insight", value: (i) => i.title, cell: (i) => <div className="max-w-sm"><TextLink onClick={() => setOpenId(i.id)}>{i.title}</TextLink><p className="text-xs text-muted-foreground">{i.stages.join(", ")}</p></div> },
    { key: "study", label: "Source study", value: (i) => studyName(i.studyId) },
    { key: "confidence", label: "Confidence", value: (i) => i.confidence },
    { key: "evidence", label: "Evidence", right: true, value: (i) => i.evidence.length },
    { key: "plans", label: "Plans", right: true, value: (i) => i.usedInCampaignIds.length },
    {
      key: "captured",
      label: "Captured",
      value: (i) => i.capturedOn,
      cell: (i) => <div className="whitespace-nowrap">{fmtDate(i.capturedOn)}{needsReview(i) && <StatusBadge status="in review" className="ml-2">Review</StatusBadge>}</div>,
    },
  ];
  return (
    <div className="space-y-3">
      <DataList
        listId="repository"
        rows={rows}
        columns={columns}
        hideSearch
        extra={{
          value: { tags, search },
          apply: (value) => {
            const saved = value as { tags?: string[]; search?: string } | undefined;
            setTags(saved?.tags ?? []);
            setSearch(saved?.search ?? "");
          },
        }}
        toolbar={
          <>
            <Input aria-label="Search insights" placeholder="Search insights" className="h-9 w-52" value={search} onChange={(e) => setSearch(e.target.value)} />
            {TAG_KINDS.map((kind) => (
              <CheckMenu
                key={kind}
                label={kind}
                className="capitalize"
                items={tagValues(inScope, kind).map((tag) => ({ value: tag.key, label: `${labelOf(kind, tag.value)} (${tag.count})` }))}
                selected={tags}
                onToggle={(key, on) => setTags(on ? [...tags, key] : tags.filter((t) => t !== key))}
              />
            ))}
          </>
        }
        empty={<EmptyState icon={Library} title="No insight carries every selected tag" hint="The library holds findings from every study, tagged so they can be found again." action={{ label: "Clear filters", onClick: clear }} />}
      />
      {tags.length > 0 && <p className="text-xs text-muted-foreground">Showing insights tagged with all of: {tags.map(tagName).join(", ")}. <TextLink onClick={clear}>Clear</TextLink></p>}
      {open && (
        <SidePanel title={open.title} description={`${studyName(open.studyId)} · ${open.confidence} confidence`} onClose={() => setOpenId(null)}>
          <p>{open.implication}</p>
          <dl className="grid grid-cols-2 gap-3 border-y py-3" data-testid="insight-facts">
            <div><dt className="text-xs text-muted-foreground">Insight ID</dt><dd className="font-mono text-xs">{open.id}</dd></div>
            <div>
              <dt className="text-xs text-muted-foreground">Captured</dt>
              <dd>{fmtDate(open.capturedOn)}{needsReview(open) && <StatusBadge status="in review" className="ml-2">Review</StatusBadge>}</dd>
            </div>
            <div><dt className="text-xs text-muted-foreground">Customer stages</dt><dd>{open.stages.join(", ") || "Not tagged"}</dd></div>
            <div>
              <dt className="text-xs text-muted-foreground">Segments</dt>
              <dd>{open.segmentIds.map((id) => labelOf("segment", id)).join(", ") || "Not tagged"}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs text-muted-foreground">Channels</dt>
              <dd>{open.channelIds.map((id) => labelOf("channel", id)).join(", ") || "Not tagged"}</dd>
            </div>
          </dl>
          <div>
            <p className="mb-1 font-medium">Evidence ({open.evidence.length})</p>
            {canSee(open.studyId) ? <EvidenceList items={open.evidence} /> : <Masked label="Evidence masked for your role" />}
          </div>
          <div>
            <p className="mb-1 font-medium">Used in {plural(open.usedInCampaignIds.length, "plan")}</p>
            {open.usedInCampaignIds.map((id) => (
              <Link key={id} className="block text-info hover:underline" to={`/campaigns/${id}`}>{db.campaigns.find((c) => c.id === id)?.name ?? id}</Link>
            ))}
          </div>
        </SidePanel>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* FR-2.1.06 Readouts                                                  */
/* ------------------------------------------------------------------ */

interface BuilderDraft {
  id?: string;
  title: string;
  items: ReadoutItem[];
  shareRoles: AppRole[];
}

function ReadoutBuilder({ ctx, initial, onClose, onSave }: { ctx: Ctx; initial: BuilderDraft; onClose: () => void; onSave: (draft: BuilderDraft) => void }) {
  const { seed, studies } = ctx;
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<ReadoutErrors | null>(null);
  const available = seed.insights.filter((i) => studies.some((s) => s.id === i.studyId));
  const setItem = (insightId: string, change: Partial<ReadoutItem>) =>
    setDraft({ ...draft, items: draft.items.map((item) => (item.insightId === insightId ? { ...item, ...change } : item)) });
  const pickInsights = (ids: string[]) =>
    setDraft({
      ...draft,
      items: [
        ...draft.items.filter((item) => ids.includes(item.insightId)),
        ...readoutItemsFrom(available.filter((i) => ids.includes(i.id) && !draft.items.some((item) => item.insightId === i.id))),
      ],
    });
  const submit = () => {
    const found = validateReadout(draft);
    setErrors(found);
    if (!readoutHasErrors(found)) onSave({ ...draft, title: draft.title.trim() });
  };
  const messages = errors ? [errors.title, errors.items, ...Object.values(errors.summaries), ...Object.values(errors.implications)].filter((m): m is string => Boolean(m)) : [];
  return (
    <FormDialog
      wide
      title={draft.id ? "Edit readout" : "New readout"}
      description="Each insight gets a one-line summary and an implication. Supporting evidence comes from the insight and follows the viewer's access."
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={submit}>Save draft</Button>
        </>
      }
    >
        <ErrorSummary messages={messages} />
        <TextField id="readout-title" label="Title" error={errors?.title} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
        <CheckList
          legend="Insights"
          className="max-h-36 space-y-1 overflow-y-auto rounded-md border p-2"
          items={available.map((i) => ({ value: i.id, label: i.title }))}
          selected={draft.items.map((item) => item.insightId)}
          onChange={pickInsights}
          error={errors?.items}
        />
        {draft.items.map((item, index) => (
          <div key={item.insightId} className="grid gap-2 rounded-md border p-2">
            <TextField id={`summary-${item.insightId}`} label={`Summary ${index + 1}`} error={errors?.summaries[item.insightId]} value={item.summary} onChange={(e) => setItem(item.insightId, { summary: e.target.value })} />
            <TextField id={`implication-${item.insightId}`} label="Implication" error={errors?.implications[item.insightId]} value={item.implication} onChange={(e) => setItem(item.insightId, { implication: e.target.value })} />
          </div>
        ))}
        <CheckList
          legend="Open the link for"
          className="grid gap-1 sm:grid-cols-2"
          items={APP_ROLES.filter((r) => r !== "Agency User").map((r) => ({ value: r, label: r }))}
          selected={draft.shareRoles}
          onChange={(roles) => setDraft({ ...draft, shareRoles: roles as AppRole[] })}
        />
    </FormDialog>
  );
}

function ReadoutsTab({ ctx, col, onEdit }: { ctx: Ctx; col: Collection<Readout>; onEdit: (draft: BuilderDraft) => void }) {
  const { role, scope, db } = ctx;
  const canEdit = canEditResearch(role);
  const rows = col.records.filter((r) => canOpenReadout(r, role) && inResearchScope({ ...r, regionIds: [] }, scope));
  const copyLink = (id: string) => {
    void navigator.clipboard?.writeText(readoutLink(window.location.origin, import.meta.env.BASE_URL, id));
    toast.success("Read-only link copied");
  };
  const fresh = () => onEdit({ title: "", items: [], shareRoles: [role] });
  const columns: Column<Readout>[] = [
    { key: "title", label: "Readout", value: (r) => r.title, cell: (r) => <Link className="font-medium text-info hover:underline" to={readoutPath(r.id)}>{r.title}</Link> },
    { key: "insights", label: "Insights", right: true, value: (r) => r.items.length },
    { key: "roles", label: "Opens for", value: (r) => r.shareRoles.join(", ") || "Nobody yet", cell: (r) => <span className="line-clamp-2 max-w-xs">{r.shareRoles.join(", ") || "Nobody yet"}</span> },
    { key: "owner", label: "Owner", value: (r) => db.stakeholders.find((s) => s.id === r.ownerStakeholderId)?.name ?? "" },
    { key: "created", label: "Created", value: (r) => r.createdOn, cell: (r) => fmtDate(r.createdOn) },
    { key: "status", label: "Status", value: (r) => r.status, cell: (r) => <StatusBadge status={r.status === "Shared" ? "Published" : "Draft"}>{r.status}</StatusBadge> },
    {
      key: "actions",
      label: "",
      value: () => "",
      cell: (r) => {
        if (r.status === "Shared") return <Button size="sm" variant="outline" onClick={() => copyLink(r.id)}><Copy className="mr-1 h-3.5 w-3.5" />Copy link</Button>;
        const blockers = readoutShareBlockers(r, role);
        return (
          <div className="w-44 space-y-1">
            <div className="flex gap-1">
              <Button size="sm" variant="outline" onClick={() => onEdit({ id: r.id, title: r.title, items: r.items, shareRoles: r.shareRoles })}>Edit</Button>
              <Button size="sm" disabled={blockers.length > 0} onClick={() => col.updateIn(r.id, { status: "Shared" })}>Share</Button>
            </div>
            {blockers.length > 0 && <p className="text-xs text-warning">{blockers[0]}</p>}
          </div>
        );
      },
    },
  ];
  return (
    <DataList
      listId="readouts"
      rows={rows}
      columns={columns}
      toolbar={canEdit && <Button size="sm" onClick={fresh}><Plus className="mr-1 h-3.5 w-3.5" />New readout</Button>}
      empty={<EmptyState icon={Library} title="No readouts open for your role" hint="A readout turns selected insights into a read-only page for named roles." action={canEdit ? { label: "New readout", onClick: fresh } : undefined} />}
    />
  );
}

function ReadoutReader({ ctx, readout }: { ctx: Ctx; readout?: Readout }) {
  const { role, seed, allStudies } = ctx;
  const [previewRole, setPreviewRole] = useState<AppRole>(role);
  const back = <Link className="text-sm text-info hover:underline" to="/research?tab=readouts">Back to readouts</Link>;
  if (!readout || !canOpenReadout(readout, role)) {
    return (
      <div className="space-y-4 p-6">
        {back}
        <EmptyState icon={Lock} title="This readout is not open for your role" hint={`You are signed in as ${role}. Ask its owner to add your role.`} />
      </div>
    );
  }
  const items = projectReadout(readout, seed.insights, allStudies, role, previewRole);
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-6">
      {back}
      <PageHeader
        title={readout.title}
        description={`Read-only readout · ${plural(items.length, "insight")}${readout.status === "Draft" ? " · draft preview" : ""}`}
        actions={
          <div className="w-56">
            <Pick value={previewRole} placeholder="View as" onChange={(value) => setPreviewRole(value as AppRole)} options={[...new Set<AppRole>([role, ...readout.shareRoles])].map((r) => ({ value: r, label: `View as ${r}` }))} />
          </div>
        }
      />
      {items.map((item, index) => (
        <Card key={item.insightId}>
          <CardHeading
            title={<>{index + 1}. {item.summary}</>}
            description={
              <>
                {item.studyName}{item.confidence && ` · ${item.confidence} confidence`}
              </>
            }
            className="pb-2"
          />
          <CardContent className="space-y-2">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Supporting evidence</p>
              {item.evidenceMasked ? <Masked label={`${plural(item.evidenceCount, "item")} masked: this role has no access to the source study`} /> : <EvidenceList items={item.evidence} />}
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">Implication</p>
              <p className="text-sm">{item.implication}</p>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

function Tile({ label, value, definition, source, icon, attention }: { label: string; value: number; definition: string; source: string; icon?: ReactNode; attention?: boolean }) {
  return (
    <div title={definition}>
      {/* A count the page already flags as waiting on someone takes the same amber its rows wear. */}
      <KpiTile label={label} value={value} icon={icon} tone={attention && value > 0 ? "warning" : "neutral"} sub={`At ${fmtDateShort(TODAY)} · refreshed ${fmtDateShort(TODAY)} · ${source}`} />
    </div>
  );
}

export default function ResearchPage() {
  return (
    <ErrorBoundary>
      <ResearchContent />
    </ErrorBoundary>
  );
}

function ResearchContent() {
  const db = useLiveDB();
  const edb = useHeldSeed(getEnterpriseDB());
  const fullSeed = getResearchSeed();
  /* Collections keep the whole seed. What the tabs read directly passes the row rule. */
  const seed = useHeldSeed(fullSeed);
  const { role, currentUser } = useRole();
  const { brandId, businessUnitId, regionId, setScope, permitted } = useScope();
  const [params, setParams] = useSearchParams();
  const studiesCol = useHeldCollection<ResearchStudy>("research.studies", fullSeed.studies);
  const surveysCol = useHeldCollection<Survey>("research.surveys", fullSeed.surveys);
  const codesCol = useHeldCollection<ResearchCode>("research.codes", fullSeed.codes);
  const excerptsCol = useHeldCollection<CodedExcerpt>("research.excerpts", fullSeed.excerpts);
  const logCol = useHeldCollection<CodingLogEntry>("research.codingLog", NO_LOG);
  const winLossCol = useHeldCollection<WinLossRecord>("research.winLoss", fullSeed.winLossRecords);
  const readoutsCol = useHeldCollection<Readout>("research.readouts", fullSeed.readouts);
  /* The strategy page's own collection, so a goal retired there stops counting here. */
  const goals = useHeldCollection<Goal>("strategy.goals", edb.goals).records;
  const [builder, setBuilder] = useState<BuilderDraft | null>(null);

  const scope: ResearchScope = { brandId, businessUnitId, regionId };
  /* RES-005: clearing a selection only helps when it narrows what the person holds. */
  const narrowerThanHeld =
    (!!brandId && permitted.brands.length > 1) ||
    (!!businessUnitId && permitted.businessUnits.length > 1) ||
    (!!regionId && permitted.regions.length > 1);
  const onlyBrand = brandId ?? (permitted.brands.length === 1 ? permitted.brands[0].id : undefined);
  const allStudies = studiesCol.records;
  const studyOf = (id: string) => allStudies.find((s) => s.id === id);
  const ctx: Ctx = {
    db,
    edb,
    seed,
    role,
    scope,
    goals,
    allStudies,
    studies: allStudies.filter((s) => studyInScope(s, scope, edb)),
    canSee: (id) => canAccessStudy(role, studyOf(id)?.classification ?? "Restricted"),
    studyName: (id) => studyOf(id)?.name ?? id,
    brandName: (id) => brandLabel(db.brands, id),
    personaName: (id) => db.customerPersonas.find((p) => p.id === id)?.name ?? id,
    clearScope: narrowerThanHeld
      ? { label: "Clear scope", onClick: () => setScope({ brandId: undefined, businessUnitId: undefined, regionId: undefined }) }
      : undefined,
    scopePhrase: onlyBrand ? `for ${brandLabel(db.brands, onlyBrand)} yet` : "in this scope",
  };

  const readoutId = params.get("readout");
  if (readoutId) return <ReadoutReader ctx={ctx} readout={readoutsCol.records.find((r) => r.id === readoutId)} />;

  const inScopeIds = ctx.studies.map((s) => s.id);
  const closedByQuota = surveysCol.records.filter((s) => inScopeIds.includes(s.studyId) && s.status === "Closed" && reachedQuotas(s).length > 0);
  const lossRows = scopedDealRows(seed.deals, winLossCol.records, scope, edb);
  /* RES-004: a company selling through retailers closes no deals, so it has no win-loss. */
  const retail = researchesRetail();
  const dueReview = seed.insights.filter((i) => inScopeIds.includes(i.studyId) && needsReview(i));
  const saveReadout = (draft: BuilderDraft) => {
    if (draft.id) readoutsCol.updateIn(draft.id, { title: draft.title, items: draft.items, shareRoles: draft.shareRoles });
    else {
      readoutsCol.createIn({ title: draft.title, items: draft.items, shareRoles: draft.shareRoles, status: "Draft", ownerStakeholderId: db.stakeholders.find((s) => s.role === role)?.id ?? "", createdOn: TODAY, brandId }, "RDO-");
    }
    setBuilder(null);
    setParams({ tab: "readouts" });
    toast.success(`Saved ${draft.title}`);
  };

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Customer research"
        description={`Studies, surveys, interview coding, ${retail ? "" : "win-loss "}and the insight repository · Scope: ${scopeLabelOf({ brandId, businessUnitId, regionId }, db)}`}
      />
      <ExternalSourcesStrip module="M2.1" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile icon={<FlaskConical />} label="Studies in field" value={ctx.studies.filter((s) => s.status === "In field").length} definition="Studies in the active scope that have started and not completed." source="Seeded data" />
        <Tile icon={<Target />} label="Closed by quota" value={closedByQuota.length} definition="Surveys closed to new responses because a persona quota was reached." source="Simulated sync" />
        {retail ? (
          <Tile icon={<CircleHelp />} label="Draft studies" value={ctx.studies.filter((s) => s.status === "Draft").length} definition="Studies in the active scope not yet sent for setup approval or started." source="Seeded and local records" />
        ) : (
          <Tile icon={<CircleHelp />} attention label={MISSING_LOSS_REASON} value={missingLossReason(lossRows).length} definition="Closed-lost deals with no reason recorded, including deals with no record." source="Simulated Salesforce" />
        )}
        <Tile icon={<History />} attention label="Insights to review" value={dueReview.length} definition="Insights captured more than 18 months before the demo date." source="Seeded data" />
      </div>
      <Tabs value={params.get("tab") ?? "studies"} onValueChange={(tab) => setParams({ tab })}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="studies">Studies</TabsTrigger>
          <TabsTrigger value="surveys">Survey builder</TabsTrigger>
          <TabsTrigger value="coding">Interview coding</TabsTrigger>
          {!retail && <TabsTrigger value="winloss">Win-loss</TabsTrigger>}
          <TabsTrigger value="repository">Repository</TabsTrigger>
          <TabsTrigger value="readouts">Readouts</TabsTrigger>
        </TabsList>
        <TabsContent value="studies"><StudiesTab ctx={ctx} col={studiesCol} surveys={surveysCol.records} /></TabsContent>
        <TabsContent value="surveys"><SurveyTab ctx={ctx} col={surveysCol} /></TabsContent>
        <TabsContent value="coding"><CodingTab ctx={ctx} codesCol={codesCol} excerptsCol={excerptsCol} logCol={logCol} actor={currentUser.name} /></TabsContent>
        {!retail && <TabsContent value="winloss"><WinLossTab ctx={ctx} col={winLossCol} /></TabsContent>}
        <TabsContent value="repository"><RepositoryTab ctx={ctx} /></TabsContent>
        <TabsContent value="readouts"><ReadoutsTab ctx={ctx} col={readoutsCol} onEdit={setBuilder} /></TabsContent>
      </Tabs>
      {builder && <ReadoutBuilder ctx={ctx} initial={builder} onClose={() => setBuilder(null)} onSave={saveReadout} />}
    </div>
  );
}
