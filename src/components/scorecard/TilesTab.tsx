/**
 * Dashboard tiles and the publish gate. A tile using a KPI outside the
 * dictionary (FR-8.3.01), with no unit (SC-07) or with an unlabelled number
 * (FR-8.1.06) stays a draft: `publishTile` refuses it and nothing is written.
 */

import { isAgencyRestricted } from "@/lib/agencyScope";
import { useState } from "react";
import { CheckCircle2, Hourglass, LayoutGrid, PencilLine, Plus } from "lucide-react";
import { toast } from "sonner";

import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { MeasureUnit } from "@/data/enterprise";
import {
  AT_RISK_ATTAINMENT,
  canAuthorTiles,
  cellFor,
  decideTilePublish,
  currentKpi,
  currentKpis,
  dictionaryInScope,
  emptyTileDraft,
  fmtKpiValue,
  agencyTileView,
  governedTileView,
  requestTilePublish,
  TILE_APPROVER_ROLE,
  tileConfidence,
  tileDraftFrom,
  tileFieldsFromDraft,
  tileFigure,
  tilePublishBlockers,
  tileRef,
  tileVisible,
  validateTileDraft,
  type ScorecardContext,
  type ScorecardTile,
  type TileDraft,
} from "@/data/enterprise/scorecard";
import { ExportButton } from "@/components/marcomm/ExportButton";
import { identityOf } from "@/data/enterprise/accessUsers";
import { routablePeople } from "@/data/enterprise/access";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { fmtDate } from "@/lib/format";
import { useRole } from "@/lib/rbac";
import { useCollection } from "@/store/DataStore";
import { DEFAULT_LOCALE } from "@/lib/i18n";

import { GovernedKpiTile } from "./GovernedKpiTile";
import { ErrorSummary, Field, PickList } from "./ScorecardForm";
import type { ScorecardModel } from "./useScorecard";

const NONE = "none";
const STATUS_FILTERS = ["All", "Published", "Awaiting approval", "Draft"] as const;
/** Published first, then those waiting on the CMO, then drafts. */
const STATUS_ORDER: Record<ScorecardTile["status"], number> = { Published: 0, "Awaiting approval": 1, Draft: 2 };

/**
 * What a tile's target bar draws: the figure over its target, turned round for
 * a KPI where lower is better. The same ratio `statusFor` cuts the status from,
 * so the bar and the pill beside it cannot disagree. Null where there is no
 * figure, no target or no dictionary KPI to read a direction from.
 */
function tileTarget(tile: ScorecardTile, ctx: ScorecardContext): { attainment: number; note: string } | null {
  const kpi = currentKpi(ctx.dictionary, tile.kpiId);
  if (!kpi) return null;
  const figure = tileFigure(tile, ctx);
  const { target } = cellFor(ctx, tileRef(tile));
  if (figure === null || target === null || target <= 0) return null;
  const higherIsBetter = kpi.direction === "up";
  const attainment = higherIsBetter ? figure / target : figure > 0 ? target / figure : Number.POSITIVE_INFINITY;
  const margin = Math.round((1 - AT_RISK_ATTAINMENT) * 100);
  return {
    attainment,
    note: `${higherIsBetter ? "Higher is better" : "Lower is better"}: on track at or better than target, at risk within ${margin}% of it.`,
  };
}
const SORTS = [
  { value: "status", label: "Published first" },
  { value: "title", label: "Title A to Z" },
] as const;

function TileDialog({ model, tile, onClose }: { model: ScorecardModel; tile: ScorecardTile | null; onClose: () => void }) {
  const { db, edb, ctx, access, scope, tiles } = model;
  const [draft, setDraft] = useState<TileDraft>(tile ? tileDraftFrom(tile) : emptyTileDraft(scope.brandId));
  const [errors, setErrors] = useState<Partial<Record<keyof TileDraft, string>>>({});
  const set = (patch: Partial<TileDraft>) => setDraft((prev) => ({ ...prev, ...patch }));

  const brands = db.brands.filter((b) => access.brandIds?.has(b.id) ?? true);
  const kpis = dictionaryInScope(currentKpis(ctx.dictionary), draft.brandId || undefined, edb);
  const unknown = draft.kpiId && !currentKpi(ctx.dictionary, draft.kpiId) ? draft.kpiId : "";
  const units: MeasureUnit[] = currentKpi(ctx.dictionary, draft.kpiId)?.units ?? ["account", "individual", "household"];

  const save = () => {
    const found = validateTileDraft(draft);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (tile) {
      tiles.updateIn(tile.id, { ...tileFieldsFromDraft(draft), kpiName: unknown ? tile.kpiName : undefined });
    } else {
      tiles.createIn({ ...tileFieldsFromDraft(draft), status: "Draft" }, "SCT");
    }
    toast.success("Draft saved");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{tile ? `Edit ${tile.title}` : "New tile"}</DialogTitle>
          <DialogDescription>A draft can be saved at any point. Publishing needs a dictionary KPI, a unit and a labelled number.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <Field id="tile-title" label="Title" error={errors.title}>
            <Input id="tile-title" value={draft.title} onChange={(e) => set({ title: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <PickList
              id="tile-brand"
              label="Brand"
              value={draft.brandId || NONE}
              onChange={(value) => set({ brandId: value === NONE ? "" : value })}
              options={[
                ...(access.kind === "enterprise" ? [{ value: NONE, label: "Enterprise" }] : []),
                ...brands.map((b) => ({ value: b.id, label: b.name })),
              ]}
            />
            <PickList
              id="tile-kpi"
              label="KPI"
              value={draft.kpiId}
              placeholder="Choose a KPI"
              error={errors.kpiId}
              onChange={(kpiId) => set({ kpiId, unit: currentKpi(ctx.dictionary, kpiId)?.units[0] ?? "" })}
              options={[
                ...(unknown ? [{ value: unknown, label: `${tile?.kpiName ?? unknown} (not in the dictionary)` }] : []),
                ...kpis.map((k) => ({ value: k.kpiId, label: k.name })),
              ]}
            />
            <PickList
              id="tile-unit"
              label="Unit"
              value={draft.unit || NONE}
              onChange={(value) => set({ unit: value === NONE ? "" : (value as MeasureUnit) })}
              options={[{ value: NONE, label: "No unit" }, ...units.map((u) => ({ value: u, label: `Per ${u}` }))]}
            />
            <PickList
              id="tile-figure"
              label="Figure"
              value={draft.figureKind}
              onChange={(value) => set({ figureKind: value as TileDraft["figureKind"] })}
              options={[
                { value: "computed", label: "Computed from leaf facts" },
                { value: "manual", label: "Manual figure" },
              ]}
            />
          </div>
          {draft.figureKind === "manual" && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field id="tile-value" label="Manual value" error={errors.manualValue}>
                  <Input id="tile-value" inputMode="decimal" value={draft.manualValue} onChange={(e) => set({ manualValue: e.target.value })} />
                </Field>
                <PickList
                  id="tile-label"
                  label="Confidence label"
                  value={draft.manualLabel || NONE}
                  onChange={(value) => set({ manualLabel: value === NONE ? "" : "Judgement" })}
                  options={[{ value: NONE, label: "No label" }, { value: "Judgement", label: "Judgement" }]}
                  hint="A manual figure can only be a judgement. Tested and Modelled come from the data."
                />
              </div>
              <Field id="tile-rationale" label="What the judgement rests on">
                <Textarea id="tile-rationale" rows={2} value={draft.manualRationale} onChange={(e) => set({ manualRationale: e.target.value })} />
              </Field>
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save draft</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TilesTab({ model }: { model: ScorecardModel }) {
  const { ctx, access, scope, role, actor, tiles, db } = model;
  const [status, setStatus] = useState<(typeof STATUS_FILTERS)[number]>("All");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<(typeof SORTS)[number]["value"]>("status");
  const [editing, setEditing] = useState<ScorecardTile | "new" | null>(null);
  const canAuthor = canAuthorTiles(role);
  /* SCORE-008: a judgement tile waits on the CMO; the bell tells the CMO, and the analyst on a publish. */
  const { userId } = useRole();
  const me = identityOf(role, userId);
  const actorRef = { id: me?.id ?? role, name: actor, role };
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const noticeIds = () => new Set(notifications.records.map((n) => n.id));
  const [declining, setDeclining] = useState<ScorecardTile | null>(null);
  const isApprover = role === TILE_APPROVER_ROLE;
  /* SCORE-003: an outside agency sees no KPI result, here as on the Scorecard tab. */
  const agency = isAgencyRestricted(role);

  const visible = tiles.records.filter((t) => tileVisible(t, access, scope, ctx.facts));
  const needle = search.trim().toLowerCase();
  const rows = visible
    .filter((t) => status === "All" || t.status === status)
    .filter((t) => !needle || t.title.toLowerCase().includes(needle))
    .sort((a, b) => {
      if (sort === "title") return a.title.localeCompare(b.title, DEFAULT_LOCALE);
      return STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    });

  const publish = (tile: ScorecardTile) => {
    const result = requestTilePublish(tile, ctx, actorRef, routablePeople(), noticeIds());
    if (result.ok === false) {
      toast.error(`${tile.title} was not published. ${result.blockers[0].message}`);
      return;
    }
    tiles.updateIn(tile.id, result.patch);
    for (const n of result.notices) notifications.createIn(n);
    toast.success(result.toast);
  };

  const decide = (tile: ScorecardTile, decision: "approve" | "decline", note = "") => {
    const result = decideTilePublish(tile, decision, ctx, actorRef, note, noticeIds());
    if (result.ok === false) {
      toast.error(result.error);
      return;
    }
    tiles.updateIn(tile.id, result.patch);
    for (const n of result.notices) notifications.createIn(n);
    toast.success(result.toast);
    setDeclining(null);
  };

  const exportRows = () =>
    rows.map((tile) => {
      const kpi = currentKpi(ctx.dictionary, tile.kpiId);
      return {
        Title: tile.title,
        Status: tile.status,
        KPI: kpi?.name ?? tile.kpiName ?? tile.kpiId,
        Brand: db.brands.find((b) => b.id === tile.brandId)?.name ?? "Enterprise",
        Unit: tile.unit,
        Figure: kpi ? fmtKpiValue(kpi, tileFigure(tile, ctx)) : "",
        Confidence: tileConfidence(tile, ctx) ?? "",
      };
    });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Filter tiles" placeholder="Filter tiles" className="h-9 w-52" value={search} onChange={(e) => setSearch(e.target.value)} />
        <PickList compact label="Status" value={status} onChange={(value) => setStatus(value as typeof status)} options={STATUS_FILTERS.map((s) => ({ value: s, label: s === "All" ? "All tiles" : s }))} />
        <PickList compact label="Sort" value={sort} onChange={(value) => setSort(value as typeof sort)} options={SORTS} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <ExternalDataLabel feed="m8.3-kpi-results" compact />
          <ExportButton filename="scorecard-tiles.csv" rows={exportRows} disabled={rows.length === 0} />
          {canAuthor && (
            <Button size="sm" onClick={() => setEditing("new")}>
              <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />New tile
            </Button>
          )}
        </div>
      </div>
      {visible.length > 0 && (
        <StatusFilterCards<(typeof STATUS_FILTERS)[number]>
          label="Filter tiles by status"
          value={status}
          onChange={setStatus}
          options={[
            { value: "All", label: "All tiles", count: visible.length },
            {
              value: "Published",
              label: "Published",
              count: visible.filter((t) => t.status === "Published").length,
              tone: "success",
              icon: <CheckCircle2 />,
            },
            {
              value: "Awaiting approval",
              label: "Awaiting CMO approval",
              count: visible.filter((t) => t.status === "Awaiting approval").length,
              tone: "info",
              icon: <Hourglass />,
            },
            {
              value: "Draft",
              label: "Draft",
              count: visible.filter((t) => t.status === "Draft").length,
              icon: <PencilLine />,
            },
          ]}
        />
      )}
      {access.kind === "agency" && rows.length > 0 && (
        <p className="text-xs text-muted-foreground">Figures here cover your assigned campaigns only, not the whole brand.</p>
      )}

      {rows.length === 0 ? (
        <EmptyState
          icon={LayoutGrid}
          title="No tiles in this view"
          hint="Tiles put one governed KPI on a dashboard, with its unit, period and confidence label."
          action={canAuthor ? { label: "New tile", onClick: () => setEditing("new") } : { label: "Show all tiles", onClick: () => { setStatus("All"); setSearch(""); } }}
        />
      ) : (
        <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((tile) => {
            const blockers = tile.status === "Draft" ? tilePublishBlockers(tile, ctx) : [];
            const target = agency ? null : tileTarget(tile, ctx);
            const view = governedTileView(tile, ctx);
            return (
              <GovernedKpiTile
                key={tile.id}
                {...(agency ? agencyTileView(view) : view)}
                title={tile.title}
                attainment={target?.attainment}
                targetNote={target?.note}
                footer={
                  tile.status === "Published" ? (
                    <div className="space-y-1 text-xs text-muted-foreground">
                      {tile.figureKind === "manual" && <p>Rests on: {tile.manualRationale}</p>}
                      <p>Published {fmtDate(tile.publishedAt ?? "")} by {tile.publishedBy}, on v{tile.publishedKpiVersion}, as {tile.publishedLabel}{tile.approvedBy ? `, approved by ${tile.approvedBy}` : ""}.</p>
                    </div>
                  ) : tile.status === "Awaiting approval" ? (
                    <div className="space-y-2 text-xs" data-testid={`awaiting-${tile.id}`}>
                      <p className="font-medium text-info">Awaiting CMO approval</p>
                      <p className="text-muted-foreground">
                        Asked by {tile.requestedBy} on {fmtDate(tile.requestedAt ?? "")}. Rests on: {tile.manualRationale}
                      </p>
                      {isApprover && tile.requestedById !== actorRef.id && (
                        <div className="flex items-center gap-2">
                          <Button size="sm" onClick={() => decide(tile, "approve")} aria-label={`Approve ${tile.title}`}>Approve</Button>
                          <Button size="sm" variant="outline" onClick={() => setDeclining(tile)} aria-label={`Decline ${tile.title}`}>Decline</Button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2" data-testid={`draft-${tile.id}`}>
                      {tile.declinedNote && <p className="text-xs text-muted-foreground">Declined by the CMO: {tile.declinedNote}</p>}
                      {blockers.length > 0 && (
                        <ul className="space-y-0.5 text-xs text-destructive" data-testid="publish-blockers">
                          {blockers.map((b) => <li key={`${b.field}-${b.message}`}>{b.message}</li>)}
                        </ul>
                      )}
                      {canAuthor ? (
                        <div className="flex items-center gap-2">
                          <Button size="sm" onClick={() => publish(tile)} aria-label={`Publish ${tile.title}`}>Publish</Button>
                          <Button size="sm" variant="outline" onClick={() => setEditing(tile)} aria-label={`Edit ${tile.title}`}>Edit</Button>
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">Draft. Tile authors publish this.</p>
                      )}
                    </div>
                  )
                }
              />
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground tabular-nums">Showing {rows.length} of {visible.length}</p>
        </>
      )}

      <DecisionConfirm
        open={declining !== null}
        verb="Decline"
        object={declining?.title ?? ""}
        consequence="The tile goes back to its author as a draft and does not reach the board."
        reasonRequired
        reasonLabel="Reason for declining (required)"
        onConfirm={(reason) => declining && decide(declining, "decline", reason)}
        onCancel={() => setDeclining(null)}
      />
      {editing && <TileDialog model={model} tile={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
