/** FR-6.2.02. The entries in scope. A row opens the form-based editor. */

import { Link } from "react-router-dom";
import { ExternalLink, FileText, Plus } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { DesignThumb } from "@/components/platform/DesignPreview";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import type { ContentEntry } from "@/data/enterprise/channelCreative";
import { ENTRY_THUMB, readingOf, type PublishCheck } from "@/data/enterprise/dxp";
import { fmtDateShort, plural } from "@/lib/format";

import { StateBadge } from "./shared";
import type { DxpActions, DxpEnv } from "./useDxpEnv";

interface EntryRow {
  id: string;
  entry: ContentEntry;
  kind: string;
  brand: string;
  check: PublishCheck;
  liveVersion: number;
  lastChange: string;
}

/* A live entry is not broken by a field added later: it only needs it to publish again. */
function readiness(row: Pick<EntryRow, "entry" | "check">): string {
  const { entry, check } = row;
  if (!check.blocked) return "Ready";
  const items = plural(check.summary.length, "item");
  return entry.state === "Published" ? `${items} before the next publish` : `${items} to fix`;
}

export function EntriesTab({ env, actions }: { env: DxpEnv; actions: DxpActions }) {
  const rows = env.scopedEntries.map((entry): EntryRow => {
    const type = env.typeOf(entry.typeId);
    return {
      id: entry.id,
      entry,
      kind: type ? readingOf(type, env.modelOf(entry.brandId)) : entry.typeId,
      brand: env.brandName(entry.brandId),
      check: env.checkOf(entry),
      liveVersion: env.liveOf(entry.id)?.version ?? 0,
      lastChange: env.stateLog.records.filter((row) => row.entryId === entry.id).reduce((latest, row) => (row.at > latest ? row.at : latest), ""),
    };
  });

  const columns: Column<EntryRow>[] = [
    {
      key: "title",
      label: "Title",
      sort: (r) => r.entry.title,
      csv: (r) => r.entry.title,
      cell: (r) => (
        <div className="flex items-center gap-3">
          {/* Outside the button, so the button's name stays the entry's title. */}
          <DesignThumb format={ENTRY_THUMB[r.entry.typeId] ?? "web"} seed={r.id} className="aspect-auto h-9 w-14 shrink-0" />
          <div className="min-w-0">
            <button
              type="button"
              className="rounded-sm text-left font-medium text-info transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => actions.openEntry(r.id)}
            >
              {r.entry.title}
            </button>
            <div className="font-mono text-xs text-muted-foreground">{r.id}</div>
          </div>
        </div>
      ),
    },
    { key: "kind", label: "Reads as", sort: (r) => r.kind, csv: (r) => r.kind, cell: (r) => r.kind },
    { key: "brand", label: "Brand", sort: (r) => r.brand, csv: (r) => r.brand, cell: (r) => r.brand },
    { key: "state", label: "State", sort: (r) => r.entry.state, csv: (r) => r.entry.state, cell: (r) => <StateBadge state={r.entry.state} /> },
    {
      key: "live",
      label: "Live version",
      sort: (r) => r.liveVersion,
      csv: (r) => (r.liveVersion > 0 ? `v${r.liveVersion}` : "Not live"),
      cell: (r) => (r.liveVersion > 0 ? `v${r.liveVersion}` : <span className="text-muted-foreground">Not live</span>),
    },
    {
      key: "check",
      label: "Publish check",
      sort: (r) => r.check.summary.length,
      csv: readiness,
      cell: (r) => <span className={r.check.blocked && r.entry.state !== "Published" ? "text-destructive" : "text-muted-foreground"}>{readiness(r)}</span>,
    },
    {
      key: "personas",
      label: "Personas",
      csv: (r) => r.entry.personaIds.map(env.personaName).join("; "),
      cell: (r) => r.entry.personaIds.map(env.personaName).join(", ") || <span className="text-muted-foreground">None</span>,
    },
    { key: "locale", label: "Language", sort: (r) => r.entry.locale, csv: (r) => r.entry.locale, cell: (r) => r.entry.locale },
    {
      key: "changed",
      label: "Last change",
      sort: (r) => r.lastChange,
      csv: (r) => r.lastChange,
      cell: (r) => (r.lastChange ? fmtDateShort(r.lastChange) : ""),
    },
  ];

  return (
    <DataList
      id="dxp-entries"
      rows={rows}
      columns={columns}
      defaultHidden={["locale"]}
      text={(r) => `${r.entry.title} ${r.kind} ${r.brand}`}
      statusOf={(r) => r.entry.state}
      statusLabel="states"
      empty={
        <EmptyState
          icon={FileText}
          title="Entries are the content this brand publishes to web and app. None are in this scope."
          action={env.canCreate ? { label: "New entry", onClick: actions.newEntry } : undefined}
        />
      }
      actions={
        <>
          <Button variant="outline" size="sm" asChild>
            <Link to="/content"><ExternalLink className="mr-1 h-3 w-3" aria-hidden="true" /> Content studio</Link>
          </Button>
          {env.canCreate && (
            <Button size="sm" onClick={actions.newEntry}>
              <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New entry
            </Button>
          )}
        </>
      }
    />
  );
}
