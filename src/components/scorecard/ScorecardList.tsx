/** A list with the global conventions: sort, filter, saved views, column chooser, CSV. */

import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown, SearchX, X } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useSavedViews } from "@/hooks/useSavedViews";
import { ExportButton } from "@/components/marcomm/ExportButton";
import { DEFAULT_LOCALE } from "@/lib/i18n";

export interface ListColumn<T> {
  key: string;
  /** Empty for an actions column, which never sorts or exports. */
  label: string;
  /** Sorts, filters and exports, so a masked column must return its masked text. */
  value: (row: T) => string | number;
  cell?: (row: T) => ReactNode;
  /** Off until chosen, to keep a wide list readable. */
  optional?: boolean;
}

interface ListView {
  search: string;
  sortKey: string;
  sortDir: "asc" | "desc";
  hidden: string[];
}

function sortRows<T>(rows: T[], value: (row: T) => string | number, direction: "asc" | "desc"): T[] {
  const sign = direction === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const [x, y] = [value(a), value(b)];
    if (typeof x === "number" && typeof y === "number") return sign * (x - y);
    const [left, right] = [String(x), String(y)];
    return sign * left.localeCompare(right, DEFAULT_LOCALE);
  });
}

export function CheckMenu({ label, items, selected, onToggle }: {
  label: string;
  items: { value: string; label: string }[];
  selected: string[];
  onToggle: (value: string, on: boolean) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">{label}<ChevronDown className="ml-1 h-3.5 w-3.5" aria-hidden="true" /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-h-72 overflow-y-auto">
        {items.map((item) => (
          <DropdownMenuCheckboxItem
            key={item.value}
            checked={selected.includes(item.value)}
            onSelect={(e) => e.preventDefault()}
            onCheckedChange={(on) => onToggle(item.value, on)}
          >
            {item.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Saved views for any view object. The same menu serves the list and the scorecard. */
export function SavedViewsMenu<F>({ pageId, current, onApply }: { pageId: string; current: F; onApply: (view: F) => void }) {
  const [name, setName] = useState("");
  const { views, saveView, applyView, deleteView } = useSavedViews<F>(pageId, onApply);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">Saved views<ChevronDown className="ml-1 h-3.5 w-3.5" aria-hidden="true" /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <div className="flex gap-1 p-1">
          <Input aria-label="View name" placeholder="View name" className="h-8" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
          <Button size="sm" disabled={!name.trim()} onClick={() => { saveView(name, current); setName(""); }}>Save</Button>
        </div>
        {views.length > 0 && <DropdownMenuSeparator />}
        {views.map((saved) => (
          <DropdownMenuItem key={saved.name} onSelect={() => applyView(saved.name)} className="justify-between">
            {saved.name}
            <button type="button" aria-label={`Delete view ${saved.name}`} onClick={(e) => { e.stopPropagation(); deleteView(saved.name); }}>
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ScorecardList<T extends { id: string }>({ listId, rows, columns, toolbar, empty, pageSize, defaultSort }: {
  listId: string;
  rows: T[];
  columns: ListColumn<T>[];
  toolbar?: ReactNode;
  empty: ReactNode;
  /** Long lists show this many, with a way to see the rest. */
  pageSize?: number;
  defaultSort?: { key: string; dir: "asc" | "desc" };
}) {
  const [view, setView] = useState<ListView>({
    search: "",
    sortKey: defaultSort?.key ?? columns[0].key,
    sortDir: defaultSort?.dir ?? "asc",
    hidden: columns.filter((c) => c.optional).map((c) => c.key),
  });
  const [shownCount, setShownCount] = useState(pageSize ?? Number.POSITIVE_INFINITY);

  const shown = columns.filter((c) => !view.hidden.includes(c.key));
  const labelled = shown.filter((c) => c.label);
  const sortColumn = columns.find((c) => c.key === view.sortKey) ?? columns[0];
  const needle = view.search.trim().toLowerCase();
  const matches = needle
    ? rows.filter((row) => columns.some((c) => c.label && String(c.value(row)).toLowerCase().includes(needle)))
    : rows;
  const sorted = sortRows(matches, sortColumn.value, view.sortDir);
  const page = sorted.slice(0, shownCount);
  const toggleSort = (key: string) =>
    setView((v) => ({ ...v, sortKey: key, sortDir: v.sortKey === key && v.sortDir === "asc" ? "desc" : "asc" }));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Filter this list" placeholder="Filter this list" className="h-9 w-52" value={view.search} onChange={(e) => setView((v) => ({ ...v, search: e.target.value }))} />
        {toolbar}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <SavedViewsMenu<ListView> pageId={`scorecard.${listId}`} current={view} onApply={setView} />
          <CheckMenu
            label="Columns"
            items={columns.filter((c) => c.label).map((c) => ({ value: c.key, label: c.label }))}
            selected={shown.map((c) => c.key)}
            onToggle={(key, on) => setView((v) => ({ ...v, hidden: on ? v.hidden.filter((k) => k !== key) : [...v.hidden, key] }))}
          />
          <ExportButton
            filename={`scorecard-${listId}.csv`}
            rows={() => sorted.map((row) => Object.fromEntries(labelled.map((c) => [c.label, c.value(row)])))}
            disabled={sorted.length === 0}
          />
        </div>
      </div>
      {rows.length === 0 ? empty : sorted.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title="Nothing matches this filter"
          hint="The filter looks across every column in this list."
          action={{ label: "Clear the filter", onClick: () => setView((v) => ({ ...v, search: "" })) }}
        />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                {shown.map((c) => (
                  <TableHead key={c.key} aria-sort={view.sortKey === c.key ? (view.sortDir === "asc" ? "ascending" : "descending") : undefined}>
                    {c.label && (
                      <button type="button" className="inline-flex items-center gap-1 whitespace-nowrap" onClick={() => toggleSort(c.key)}>
                        {c.label}
                        {view.sortKey === c.key && (view.sortDir === "asc" ? <ArrowUp className="h-3 w-3" aria-hidden="true" /> : <ArrowDown className="h-3 w-3" aria-hidden="true" />)}
                      </button>
                    )}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {page.map((row) => (
                <TableRow key={row.id}>
                  {shown.map((c) => (
                    <TableCell key={c.key} className="align-top text-sm">{c.cell ? c.cell(row) : c.value(row)}</TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {page.length < sorted.length && (
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span>Showing {page.length} of {sorted.length}. Totals and the CSV cover all of them.</span>
          <Button variant="outline" size="sm" onClick={() => setShownCount(sorted.length)}>Show all</Button>
        </div>
      )}
    </div>
  );
}
