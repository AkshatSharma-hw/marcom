import { csvCell } from "@/lib/money";
import type { ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown, X } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { matchesQuery } from "@/data/enterprise/learning";
import { ExportButton } from "@/components/marcomm/ExportButton";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { ListState, ListView } from "./useListView";

export interface Column<T> {
  key: string;
  label: string;
  cell: (row: T) => ReactNode;
  /** Omit to keep a column from being sorted, as a masked one must be. */
  sort?: (row: T) => string | number;
  /** Omit for a column that is not data, such as actions. */
  csv?: (row: T) => string | number;
  right?: boolean;
  /** XC-006. For a money column: the currency its `csv` numbers are stated in (held money is USD). */
  money?: string | ((row: T) => string);
}

const ALL = "all";

interface LearningListProps<T> {
  list: ListState;
  rows: T[];
  columns: Column<T>[];
  /** What the search box reads. Never pass a masked value here. */
  text?: (row: T) => string;
  statusOf?: (row: T) => string;
  /** Replaces the default search and status filter. */
  filter?: (rows: T[], view: ListView) => T[];
  empty: ReactNode;
  /** Extra filters, next to the status filter. */
  filters?: ReactNode;
  /** Shown under the toolbar, such as the chosen tags. */
  below?: ReactNode;
  actions?: ReactNode;
  searchLabel: string;
}

/** Sort, filter, saved views, a column chooser and a CSV of what is on screen. */
export function LearningList<T extends { id: string }>({ list, rows, columns, text, statusOf, filter, empty, filters, below, actions, searchLabel }: LearningListProps<T>) {
  const [viewName, setViewName] = useState("");
  const { view, change, views, saveView, applyView, deleteView } = list;

  const visible = columns.filter((c) => !view.hidden.includes(c.key));
  const filtered = filter
    ? filter(rows, view)
    : rows.filter((r) => matchesQuery(text?.(r) ?? "", view.search) && (!view.status || statusOf?.(r) === view.status));
  const sortBy = columns.find((c) => c.key === view.sortKey)?.sort;
  const shown = !sortBy
    ? filtered
    : [...filtered].sort((a, b) => {
        const [x, y] = [sortBy(a), sortBy(b)];
        const [left, right] = [String(x), String(y)];
        const order = typeof x === "number" && typeof y === "number" ? x - y : left.localeCompare(right, DEFAULT_LOCALE);
        return view.descending ? -order : order;
      });

  const csvRows = () => shown.map((row) => Object.fromEntries(visible.flatMap((c) => (c.csv ? [csvCell(c, row)] : []))));

  if (rows.length === 0) return <>{empty}</>;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input className="h-8 w-56" placeholder={searchLabel} aria-label={searchLabel} value={view.search} onChange={(e) => change({ search: e.target.value })} />
        {statusOf && (
          <Select value={view.status || ALL} onValueChange={(v) => change({ status: v === ALL ? "" : v })}>
            <SelectTrigger className="h-8 w-36" aria-label="Filter by status"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All statuses</SelectItem>
              {[...new Set(rows.map(statusOf))].map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        {filters}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm">Views <ChevronDown className="ml-1 h-3 w-3" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-56">
            {views.length === 0 && <DropdownMenuLabel className="font-normal text-muted-foreground">No saved views</DropdownMenuLabel>}
            {views.map((v) => (
              <DropdownMenuItem key={v.name} onSelect={() => applyView(v.name)}>
                <span className="flex-1 truncate">{v.name}</span>
                <button type="button" aria-label={`Delete view ${v.name}`} onClick={(e) => { e.stopPropagation(); deleteView(v.name); }}><X className="h-3 w-3" /></button>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <div className="flex gap-1 p-1" onKeyDown={(e) => e.stopPropagation()}>
              <Input className="h-7" placeholder="View name" aria-label="View name" value={viewName} onChange={(e) => setViewName(e.target.value)} />
              <Button size="sm" className="h-7" disabled={!viewName.trim()} onClick={() => { saveView(viewName, view); setViewName(""); }}>Save</Button>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm">Columns <ChevronDown className="ml-1 h-3 w-3" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {columns.map((c) => (
              <DropdownMenuCheckboxItem
                key={c.key}
                checked={!view.hidden.includes(c.key)}
                onSelect={(e) => e.preventDefault()}
                onCheckedChange={(on) => change({ hidden: on ? view.hidden.filter((k) => k !== c.key) : [...view.hidden, c.key] })}
              >
                {c.label}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <ExportButton filename={`learning-${list.id}.csv`} rows={csvRows} disabled={shown.length === 0} />
        <span className="text-xs text-muted-foreground">{shown.length} of {rows.length}</span>
        {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
      </div>
      {below}
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              {visible.map((c) => (
                <TableHead key={c.key} className={cn(c.right && "text-right")} aria-sort={view.sortKey === c.key ? (view.descending ? "descending" : "ascending") : undefined}>
                  {c.sort ? (
                    <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => change({ sortKey: c.key, descending: view.sortKey === c.key && !view.descending })}>
                      {c.label}
                      {view.sortKey === c.key && (view.descending ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
                    </button>
                  ) : c.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((row) => (
              <TableRow key={row.id}>
                {visible.map((c) => <TableCell key={c.key} className={cn("align-top", c.right && "text-right tabular-nums")}>{c.cell(row)}</TableCell>)}
              </TableRow>
            ))}
            {shown.length === 0 && (
              <TableRow>
                <TableCell colSpan={visible.length} className="text-center text-sm text-muted-foreground">
                  No rows match these filters. <button type="button" className="text-info underline" onClick={() => change({ search: "", status: "", source: "", tags: [] })}>Clear filters</button>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
