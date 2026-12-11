/** FR-6.3.02. The library as a grid or a list, with market, channel, status and expiry filters. */

import { useState } from "react";
import { ChevronDown, Grid2X2, Images, List, X } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { statusTone } from "@/components/marcomm/statusTone";
import { StatusFilterCards, type FilterTone } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  ASSET_STAGES, BLANK_LIBRARY_FILTERS, DAM_MANAGER_ROLE, EXPIRY_FILTERS, filterLibrary, packSizeText,
  type AssetView, type ExpiryFilter, type LibraryFilters,
} from "@/data/enterprise/dam";
import { useSavedViews } from "@/hooks/useSavedViews";
import { ExportButton } from "@/components/marcomm/ExportButton";
import { ownerScopeOf } from "@/data/enterprise/accessOwnerScope";
import { fmtDate, plural } from "@/lib/format";
import { useAssetRegister } from "@/components/assets/useAssetRegister";
import { STAGE_TONE, stageLabel } from "./previewRules";
import { MediaThumb, StageBadge, TagList } from "./shared";
import type { DamEnv } from "./useDamEnv";

const ALL = "all";
type Mode = "grid" | "list";

interface LibraryView extends LibraryFilters {
  mode: Mode;
}

function FilterSelect(props: {
  label: string;
  value: string;
  allLabel: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <Select value={props.value || ALL} onValueChange={(v) => props.onChange(v === ALL ? "" : v)}>
      <SelectTrigger className="h-8 w-44" aria-label={props.label}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{props.allLabel}</SelectItem>
        {props.options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/**
 * ASSET-005 and ASSET-006: what holds an asset from a new placement, from the one
 * register status the asset library reads too, so both pages say the same thing.
 */
function HoldLine({ line }: { line: string | null }) {
  if (!line) return null;
  return <span className="block text-xs text-warning" data-testid="dam-register-line">{line}</span>;
}

function AssetCard({ env, asset, onOpen, hold }: { env: DamEnv; asset: AssetView; onOpen: (id: string) => void; hold: string | null }) {
  return (
    <Card data-testid="dam-card" data-row-id={asset.id}>
      <CardContent className="space-y-2 p-3">
        <MediaThumb mediaType={asset.mediaType} kind={asset.kind} seed={asset.id} className="h-24 w-full" />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium" title={asset.name}>{asset.name}</p>
          <p className="text-xs text-muted-foreground">
            <span className="font-mono">{asset.id}</span> · v{asset.version} · {env.assetOwnerName(asset)}{asset.shared ? " · shared" : ""} · {ownerScopeOf(asset)} owned
          </p>
        </div>
        <div className="flex items-center justify-between gap-2">
          <StageBadge stage={asset.stage} />
          <span className="text-xs text-muted-foreground">{asset.expiryDate ? fmtDate(asset.expiryDate) : "No expiry"}</span>
        </div>
        <HoldLine line={hold} />
        <TagList tags={[...asset.tags, ...asset.personaIds.map(env.personaName)]} />
        <Button variant="outline" size="sm" className="w-full" aria-label={`Open ${asset.id}`} onClick={() => onOpen(asset.id)}>Open</Button>
      </CardContent>
    </Card>
  );
}

export function LibraryTab({ env, onOpen, onUpload }: { env: DamEnv; onOpen: (id: string) => void; onUpload: () => void }) {
  const [view, setView] = useState<LibraryView>({ ...BLANK_LIBRARY_FILTERS, mode: "grid" });
  const [search, setSearch] = useState("");
  const [viewName, setViewName] = useState("");
  const { views, saveView, applyView, deleteView } = useSavedViews<LibraryView>("dam.library", setView);
  const change = (patch: Partial<LibraryView>) => setView((v) => ({ ...v, ...patch }));
  const { statusOfRecord } = useAssetRegister();
  /* Only a line that holds the asset: the stage already says the rest. */
  const holdOf = (a: AssetView): string | null => {
    const status = statusOfRecord(a);
    return status.hold ? status.line : null;
  };

  const needle = search.trim().toLowerCase();
  const textOf = (a: AssetView) =>
    `${a.id} ${a.name} ${env.brandName(a.brandId)} ${a.kind} ${a.gtin ?? ""} ${a.tags.join(" ")} ${a.personaIds.map(env.personaName).join(" ")}`;
  const filtered = filterLibrary(env.scopedAssets, view);
  const rows = view.mode === "grid" && needle ? filtered.filter((a) => textOf(a).toLowerCase().includes(needle)) : filtered;

  const channelKinds = [...new Set(env.scopedAssets.flatMap((a) => a.channelKinds))];
  const stages = ASSET_STAGES.filter((stage) => env.scopedAssets.some((a) => a.stage === stage));
  /* The cards set the same status filter the select does. Each counts what it would
     show with the market, channel and expiry filters as they stand. */
  const beforeStage = filterLibrary(env.scopedAssets, { ...view, stage: "" });
  const stageCards = [
    { value: ALL, label: "All assets", count: beforeStage.length, tone: "neutral" as FilterTone },
    ...stages.map((stage) => {
      const tone = statusTone(STAGE_TONE[stage]);
      return {
        value: stage as string,
        label: stageLabel(stage),
        count: beforeStage.filter((a) => a.stage === stage).length,
        tone: (tone === "muted" ? "neutral" : tone) as FilterTone,
      };
    }),
  ];
  const marketCodes = (a: AssetView) => a.markets.map(env.marketCode).join(", ");
  const channelNames = (a: AssetView) => a.channelKinds.map(env.channelName).join(", ");
  const personaNames = (a: AssetView) => a.personaIds.map(env.personaName).join(", ");

  const columns: Column<AssetView>[] = [
    { key: "thumb", label: "Preview", cell: (a) => <MediaThumb mediaType={a.mediaType} seed={a.id} className="h-10 w-14" /> },
    {
      key: "asset",
      label: "Asset",
      cell: (a) => <><span className="block max-w-xs truncate">{a.name}</span><span className="font-mono text-xs text-muted-foreground">{a.id}</span></>,
      sort: (a) => a.name,
      csv: (a) => `${a.id} ${a.name}`,
    },
    { key: "brand", label: "Brand", cell: (a) => `${env.assetOwnerName(a)}${a.shared ? " (shared)" : ""}`, sort: (a) => env.assetOwnerName(a), csv: (a) => env.assetOwnerName(a) },
    { key: "owner", label: "Owner scope", cell: (a) => ownerScopeOf(a), sort: (a) => ownerScopeOf(a), csv: (a) => ownerScopeOf(a) },
    { key: "type", label: "Type", cell: (a) => a.kind, sort: (a) => a.kind, csv: (a) => a.kind },
    /* Packaging artwork: the pack's GTIN and net content. */
    { key: "gtin", label: "GTIN", cell: (a) => <span className="font-mono text-xs">{a.gtin ?? ""}</span>, sort: (a) => a.gtin ?? "", csv: (a) => a.gtin ?? "" },
    { key: "packSize", label: "Pack size", cell: (a) => packSizeText(a.packSize), sort: (a) => packSizeText(a.packSize), csv: (a) => packSizeText(a.packSize) },
    { key: "tags", label: "Tags", cell: (a) => <TagList tags={a.tags} />, csv: (a) => a.tags.join("; ") },
    { key: "personas", label: "Persona tags", cell: personaNames, csv: personaNames },
    {
      key: "status",
      label: "Status",
      cell: (a) => <><StageBadge stage={a.stage} /><HoldLine line={holdOf(a)} /></>,
      sort: (a) => a.stage,
      csv: (a) => [a.stage, holdOf(a)].filter(Boolean).join(" · "),
    },
    { key: "version", label: "Version", cell: (a) => `v${a.version}`, sort: (a) => a.version, csv: (a) => a.version, right: true },
    { key: "expiry", label: "Expiry", cell: (a) => (a.expiryDate ? fmtDate(a.expiryDate) : "None"), sort: (a) => a.expiryDate, csv: (a) => a.expiryDate },
    { key: "markets", label: "Markets", cell: marketCodes, csv: marketCodes },
    { key: "channels", label: "Channels", cell: channelNames, csv: channelNames },
    { key: "claims", label: "Claims", cell: (a) => a.claimIds.join(", "), csv: (a) => a.claimIds.join("; ") },
    { key: "rights", label: "Usage rights", cell: (a) => a.usageRights, csv: (a) => a.usageRights },
    {
      key: "open",
      label: "Actions",
      cell: (a) => <Button variant="ghost" size="sm" aria-label={`Open ${a.id}`} onClick={() => onOpen(a.id)}>Open</Button>,
    },
  ];

  const gridRows = () => rows.map((row) => Object.fromEntries(columns.flatMap((c) => (c.csv ? [[c.label, c.csv(row)]] : []))));

  const empty = (
    <EmptyState
      icon={Images}
      title="The library holds every master and its metadata."
      {...(env.canUpload ? { action: { label: "Upload a master", onClick: onUpload } } : {})}
    />
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          value={view.mode}
          onValueChange={(mode) => mode && change({ mode: mode as Mode })}
          aria-label="Library view"
        >
          <ToggleGroupItem value="grid" aria-label="Grid view"><Grid2X2 className="h-4 w-4" aria-hidden="true" /></ToggleGroupItem>
          <ToggleGroupItem value="list" aria-label="List view"><List className="h-4 w-4" aria-hidden="true" /></ToggleGroupItem>
        </ToggleGroup>
        <FilterSelect label="Filter by market" allLabel="All markets" value={view.market} options={env.marketOptions} onChange={(market) => change({ market })} />
        <FilterSelect
          label="Filter by channel"
          allLabel="All channels"
          value={view.channel}
          options={channelKinds.map((kind) => ({ value: kind, label: env.channelName(kind) }))}
          onChange={(channel) => change({ channel })}
        />
        <FilterSelect
          label="Filter by status"
          allLabel="All statuses"
          value={view.stage}
          options={stages.map((stage) => ({ value: stage, label: stageLabel(stage) }))}
          onChange={(stage) => change({ stage })}
        />
        <Select value={view.expiry} onValueChange={(expiry) => change({ expiry: expiry as ExpiryFilter })}>
          <SelectTrigger className="h-8 w-48" aria-label="Filter by expiry"><SelectValue /></SelectTrigger>
          <SelectContent>
            {EXPIRY_FILTERS.map((f) => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm">Saved filters <ChevronDown className="ml-1 h-3 w-3" aria-hidden="true" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-56">
            {views.length === 0 && <DropdownMenuLabel className="font-normal text-muted-foreground">No saved filters</DropdownMenuLabel>}
            {views.map((v) => (
              <DropdownMenuItem key={v.name} onSelect={() => applyView(v.name)}>
                <span className="flex-1 truncate">{v.name}</span>
                <button type="button" aria-label={`Delete filters ${v.name}`} onClick={(e) => { e.stopPropagation(); deleteView(v.name); }}>
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <div className="flex gap-1 p-1" onKeyDown={(e) => e.stopPropagation()}>
              <Input className="h-7" placeholder="Name" aria-label="Filter set name" value={viewName} onChange={(e) => setViewName(e.target.value)} />
              <Button size="sm" className="h-7" disabled={!viewName.trim()} onClick={() => { saveView(viewName, view); setViewName(""); }}>Save</Button>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {env.scopedAssets.length > 0 && (
        <StatusFilterCards
          label="Filter the library by status"
          options={stageCards}
          value={view.stage || ALL}
          onChange={(stage) => change({ stage: stage === ALL ? "" : stage })}
        />
      )}

      {env.hiddenLapsed > 0 && (
        <p className="text-xs text-muted-foreground" data-testid="dam-hidden-note">
          {plural(env.hiddenLapsed, "expired or retired asset")} hidden. Only the DAM manager ({DAM_MANAGER_ROLE}) sees these.
        </p>
      )}

      {view.mode === "list" ? (
        <DataList
          id="dam-library"
          rows={rows}
          columns={columns}
          text={textOf}
          defaultHidden={["markets", "channels", "claims", "rights"]}
          empty={env.scopedAssets.length === 0 ? empty : <p className="text-sm text-muted-foreground">No assets match these filters.</p>}
        />
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Input className="h-8 w-52" placeholder="Search" aria-label="Search the library" value={search} onChange={(e) => setSearch(e.target.value)} />
            <ExportButton filename="dam-library.csv" rows={gridRows} disabled={rows.length === 0} />
            <span className="text-xs text-muted-foreground">{rows.length} of {env.scopedAssets.length}</span>
          </div>
          {env.scopedAssets.length === 0 && empty}
          {env.scopedAssets.length > 0 && rows.length === 0 && (
            <p className="text-sm text-muted-foreground">No assets match these filters.</p>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {rows.map((asset) => <AssetCard key={asset.id} env={env} asset={asset} onOpen={onOpen} hold={holdOf(asset)} />)}
          </div>
        </div>
      )}
    </div>
  );
}
