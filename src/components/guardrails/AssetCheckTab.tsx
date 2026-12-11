/** FR-4.2.03. Every asset's rule check and route, and a scan for prohibited wording. */

import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CircleCheck, CircleDot, FileSearch, ListChecks, TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { DesignThumb } from "@/components/platform/DesignPreview";
import type { DesignFormat } from "@/components/platform/designFormats";
import { StatusFilterCards, type StatusFilterOption } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import { Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import {
  greenHitMessage, scanGreenWording, scanProhibitedWording, usageTagLabel, type AssetClaimsRecord, type AssetConflict,
} from "@/data/enterprise/guardrails";
import type { Asset } from "@/data/types";
import { useAssetRegister } from "@/components/assets/useAssetRegister";
import { approvalRouteLine } from "@/data/enterprise/assetRegister";
import { AssetCheckDialog } from "./AssetCheckDialog";
import type { GuardrailsEnv } from "./useGuardrailsEnv";

interface AssetRow {
  id: string;
  asset: Asset;
  overlay?: AssetClaimsRecord;
  conflicts: AssetConflict[];
  /** GRD-010. The live approval the Approvals queue lists for it, when one is open. */
  inApproval: string | null;
}

const checkLabel = (row: AssetRow): string => {
  if (row.conflicts.some((c) => c.kind === "Missing rule")) return "Missing rule";
  if (row.conflicts.length > 0) return "Conflict";
  return row.overlay ? "Clean" : "Not recorded";
};

function CheckCell({ row }: { row: AssetRow }) {
  const label = checkLabel(row);
  if (row.conflicts.length > 0) {
    return <StatusBadge status="Blocked">{label === "Conflict" ? `${row.conflicts.length} ${row.conflicts.length === 1 ? "conflict" : "conflicts"}` : label}</StatusBadge>;
  }
  return <StatusBadge status={row.overlay ? "Approved" : "Draft"}>{label}</StatusBadge>;
}

const routeLabel = (row: AssetRow): string => row.inApproval ?? row.overlay?.submission?.route ?? "Not submitted";

/* How the check came out, for the cards above the list. A missing rule is a conflict too. */
type Outcome = "conflict" | "clean" | "unrecorded";
type OutcomeFilter = "all" | Outcome;

const outcomeOf = (row: AssetRow): Outcome => (row.conflicts.length > 0 ? "conflict" : row.overlay ? "clean" : "unrecorded");

const OUTCOME_EMPTY: Record<Outcome, string> = {
  conflict: "No asset in this scope conflicts with the rules",
  clean: "No asset in this scope has a clean check yet",
  unrecorded: "Every asset in this scope has its claims and tags recorded",
};

/* The frame a thumbnail is drawn in, by media type. Sound has nothing to draw. */
const THUMB_FORMAT: Partial<Record<Asset["mediaType"], DesignFormat>> = { image: "social", video: "video", document: "document" };

function RouteCell({ row }: { row: AssetRow }) {
  const route = routeLabel(row);
  /* Full review waits on people, so it is amber. A fast track is a process in motion. */
  const tone = route === "Full review" || row.inApproval ? "In review" : route === "Fast track" ? "In progress" : "Draft";
  return <StatusBadge status={tone}>{route}</StatusBadge>;
}

function TextScan({ env }: { env: GuardrailsEnv }) {
  const [text, setText] = useState("");
  const hits = useMemo(() => scanProhibitedWording(text, env.scopedRules), [text, env.scopedRules]);
  /* R50: green wording is checked too, whatever the brand's own rules list. */
  const green = useMemo(() => scanGreenWording(text), [text]);
  return (
    <Card>
      <CardContent className="space-y-2 p-4">
        <Field id="scan-text" label="Scan text for prohibited wording" hint="Uses the corporate rules and the rules of the brands in scope. Nothing is saved.">
          <Textarea id="scan-text" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        {text.trim() && (
          <div data-testid="scan-result" className="text-xs">
            {hits.length === 0 && green.length === 0 ? (
              <p className="text-muted-foreground">No prohibited wording found.</p>
            ) : (
              <ul className="list-disc space-y-0.5 pl-4 text-destructive">
                {hits.map((hit) => <li key={`${hit.ruleId}-${hit.index}`}>"{hit.found}" breaks <span className="font-mono">{hit.ruleId}</span>.</li>)}
                {green.map((hit) => <li key={`green-${hit.index}`}>{greenHitMessage(hit)}</li>)}
              </ul>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function AssetCheckTab({ env, assetId, onOpen }: { env: GuardrailsEnv; assetId: string | null; onOpen: (id: string | null) => void }) {
  const [filter, setFilter] = useState<OutcomeFilter>("all");
  const register = useAssetRegister();
  const rows: AssetRow[] = env.scopedAssets
    .map((asset) => ({
      id: asset.id,
      asset,
      overlay: env.overlayFor(asset.id),
      conflicts: env.checkOf(asset),
      inApproval: approvalRouteLine(register.recordOf(asset), register.ctx),
    }))
    /* Assets with a recorded check lead, so the seeded cases are on the first screen. */
    .sort((a, b) => Number(Boolean(b.overlay)) - Number(Boolean(a.overlay)));
  const open = env.db.assets.find((a) => a.id === assetId);
  const countOf = (outcome: Outcome) => rows.filter((r) => outcomeOf(r) === outcome).length;
  const shown = filter === "all" ? rows : rows.filter((r) => outcomeOf(r) === filter);
  const options: StatusFilterOption<OutcomeFilter>[] = [
    { value: "all", label: "All assets", count: rows.length, icon: <ListChecks /> },
    { value: "conflict", label: "With conflicts", count: countOf("conflict"), tone: "destructive", icon: <TriangleAlert /> },
    { value: "clean", label: "Clean", count: countOf("clean"), tone: "success", icon: <CircleCheck /> },
    { value: "unrecorded", label: "Not recorded", count: countOf("unrecorded"), icon: <CircleDot /> },
  ];

  const tags = (r: AssetRow) => (r.overlay?.usageTags ?? []).map(usageTagLabel).join(", ");
  const conflictText = (r: AssetRow) => r.conflicts.map((c) => c.message).join(" ");
  const columns: Column<AssetRow>[] = [
    {
      key: "asset",
      label: "Asset",
      cell: (r) => {
        const format = THUMB_FORMAT[r.asset.mediaType];
        return (
          <div className="flex items-center gap-2.5">
            {format && <DesignThumb format={format} seed={r.id} label={r.asset.filename} className="aspect-auto h-9 w-12 shrink-0" />}
            <div className="min-w-0">
              <span className="block max-w-xs truncate">{r.asset.filename}</span>
              <span className="font-mono text-xs text-muted-foreground">{r.id}</span>
            </div>
          </div>
        );
      },
      sort: (r) => r.asset.filename,
      csv: (r) => `${r.id} ${r.asset.filename}`,
    },
    { key: "brand", label: "Brand", cell: (r) => env.brandName(r.asset.brandId), sort: (r) => env.brandName(r.asset.brandId), csv: (r) => env.brandName(r.asset.brandId) },
    { key: "claims", label: "Claims", cell: (r) => r.overlay?.claimIds.join(", ") ?? "", csv: (r) => r.overlay?.claimIds.join("; ") ?? "" },
    { key: "rules", label: "Cited rules", cell: (r) => r.overlay?.citedRuleIds.join(", ") ?? "", csv: (r) => r.overlay?.citedRuleIds.join("; ") ?? "" },
    { key: "tags", label: "Usage tags", cell: tags, csv: tags },
    { key: "check", label: "Rule check", cell: (r) => <CheckCell row={r} />, sort: checkLabel, csv: (r) => `${checkLabel(r)} ${conflictText(r)}`.trim() },
    { key: "route", label: "Route", cell: (r) => <RouteCell row={r} />, sort: routeLabel, csv: routeLabel },
    {
      key: "open",
      label: "Actions",
      cell: (r) => <Button variant="ghost" size="sm" aria-label={`Open ${r.id}`} onClick={() => onOpen(r.id)}>Open</Button>,
    },
  ];

  return (
    <div className="space-y-3">
      {rows.length > 0 && (
        <>
          <StatusFilterCards label="Filter assets by rule check" options={options} value={filter} onChange={(value) => setFilter(value)} />
          <div className="flex flex-wrap items-center gap-2">
            <CountChip>Showing {shown.length} of {rows.length} assets</CountChip>
            <span className="text-xs text-muted-foreground">Open an asset to see its route and record its claims, citations and tags.</span>
          </div>
        </>
      )}
      <DataList
        id="guardrails-assets"
        rows={shown}
        outside={{ total: rows.length, active: filter !== "all", onClear: () => setFilter("all") }}
        columns={columns}
        text={(r) => `${r.id} ${r.asset.filename} ${env.brandName(r.asset.brandId)} ${conflictText(r)}`}
        statusOf={checkLabel}
        statusLabel="check results"
        defaultHidden={["tags"]}
        empty={
          filter !== "all" && rows.length > 0 ? (
            <EmptyState
              icon={FileSearch}
              title={OUTCOME_EMPTY[filter]}
              hint="The other cards hold the rest of the assets in this scope."
              action={{ label: "Show all assets", onClick: () => setFilter("all") }}
            />
          ) : (
            <EmptyState
              icon={FileSearch}
              title="The asset check compares each asset's claims and tags with the rules."
              actionSlot={<Button asChild size="sm"><Link to="/assets">Open the asset library</Link></Button>}
            />
          )
        }
      />
      <TextScan env={env} />
      {open && <AssetCheckDialog key={open.id} env={env} asset={open} onClose={() => onOpen(null)} />}
    </div>
  );
}
