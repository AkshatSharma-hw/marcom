/** One list with search, status filter, sort, saved views, a column chooser and CSV. */

import { isValidElement, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useSavedViews } from "@/hooks/useSavedViews";
import { ExportButton } from "@/components/marcomm/ExportButton";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { csvCell } from "@/lib/money";
import { cn } from "@/lib/utils";

export interface Column<T> {
  key: string;
  label: string;
  cell: (row: T) => ReactNode;
  sort?: (row: T) => string | number;
  /** Omit for a column that is not data, such as actions. */
  csv?: (row: T) => string | number;
  right?: boolean;
  /**
   * XC-006. For a money column: the currency its `csv` numbers are stated in (held money is
   * USD), for each row. The export then holds plain numbers in the company's reporting
   * currency, under a heading that names it ("Budget (EUR)").
   */
  money?: string | ((row: T) => string);
  /** Decimals a money cell keeps in the export, for a price per unit such as a CPM bid. */
  moneyDigits?: number;
}

interface ListView {
  search: string;
  status: string;
  sortKey: string;
  descending: boolean;
  hidden: string[];
}

/**
 * How wide a column's text runs, read from its CSV value (the column's plain
 * text). A list's columns share the width equally whatever they hold, so a
 * goal or a description sentence landed in a 120px column and wrapped to ten
 * lines, making every row of the list as tall as that one cell.
 */
type TextWidth = "short" | "medium" | "long";
const LONG_TEXT = 60;
const MEDIUM_TEXT = 28;
function textWidth<T>(column: Column<T>, rows: readonly T[]): TextWidth {
  const read = column.csv ?? column.sort;
  if (!read || rows.length === 0) return "short";
  let longest = 0;
  for (const row of rows) {
    const value = read(row);
    if (typeof value === "string" && value.length > longest) longest = value.length;
  }
  return longest > LONG_TEXT ? "long" : longest > MEDIUM_TEXT ? "medium" : "short";
}

const WIDTH_CLASS: Record<TextWidth, string> = {
  short: "",
  medium: "min-w-[9rem]",
  long: "min-w-[14rem] max-w-[24rem]",
};

/**
 * A long-text cell shows two lines with the whole text on hover. Only plain
 * text and a single span are clamped: a cell made of stacked blocks (a name
 * over its id, a badge under a count) keeps every line, because clamping it
 * would hide the second fact rather than the end of a sentence.
 */
function clampable(content: ReactNode): boolean {
  if (typeof content === "string") return true;
  return isValidElement(content) && content.type === "span";
}

/* The first column names the record. It stays in view while a wide list
   scrolls sideways, on the row's own hover colour so it does not show as a
   white block on a tinted row. */
const PIN_EDGE = "sticky left-0 z-[1] min-w-[11rem] shadow-[inset_-1px_0_0_hsl(var(--border))]";
const PINNED = `${PIN_EDGE} bg-card group-hover:bg-[color-mix(in_srgb,hsl(var(--muted))_50%,hsl(var(--card)))]`;
const PINNED_HEAD = `${PIN_EDGE} bg-[color-mix(in_srgb,hsl(var(--muted))_50%,hsl(var(--card)))]`;

const BLANK_VIEW: ListView = { search: "", status: "", sortKey: "", descending: false, hidden: [] };
const ALL = "all";

/**
 * A filter applied to the rows before they reach the list, by the filter cards
 * drawn over it.
 *
 * The list cannot see that filter, and without being told about it gets three
 * things wrong: its count reads "3 of 3" when the cards are showing 3 of 40; a
 * card that matches nothing hands it zero rows, so it draws the "nothing here
 * yet" state and drops its own toolbar; and its status dropdown offers the same
 * choice as the cards beside it. Passing this fixes all three.
 */
export interface OutsideFilter {
  /** How many rows there are before the cards narrow them. */
  total: number;
  /** Whether the cards are narrowing the rows now. */
  active: boolean;
  /** Puts the cards back to "all", for the list's own "Clear filters". */
  onClear: () => void;
  /**
   * Keep the list's status dropdown. For cards that split the rows on something
   * other than the status (overdue or not, mine or not), where the dropdown is a
   * second, different filter and not a copy of the cards.
   */
  keepStatusFilter?: boolean;
}

interface DataListProps<T> {
  id: string;
  rows: T[];
  columns: Column<T>[];
  text: (row: T) => string;
  statusOf?: (row: T) => string;
  statusLabel?: string;
  /** Columns the chooser offers but the list starts without. */
  defaultHidden?: string[];
  empty: ReactNode;
  actions?: ReactNode;
  /** Set when filter cards over the list have already narrowed `rows`. */
  outside?: OutsideFilter;
}

export function DataList<T extends { id: string }>(props: DataListProps<T>) {
  const { id, rows, columns, text, statusOf, statusLabel = "statuses", defaultHidden = [], empty, actions, outside } = props;
  const [view, setView] = useState<ListView>({ ...BLANK_VIEW, hidden: defaultHidden });
  const [viewName, setViewName] = useState("");
  const { views, saveView, applyView, deleteView } = useSavedViews<ListView>(`programs.${id}`, setView);
  const change = (patch: Partial<ListView>) => setView((v) => ({ ...v, ...patch }));

  const visible = columns.filter((c) => !view.hidden.includes(c.key));
  const widths = new Map(visible.map((c) => [c.key, textWidth(c, rows)]));
  const needle = view.search.trim().toLowerCase();
  /* With cards over the list the dropdown is not drawn, and a status left in the
     view (from a saved view made before the cards) would then filter the rows
     with nothing on screen to say so or to undo it. */
  const ownStatusFilter = Boolean(statusOf) && (!outside || outside.keepStatusFilter === true);
  const status = ownStatusFilter ? view.status : "";
  const filtered = rows.filter(
    (r) => (!needle || text(r).toLowerCase().includes(needle)) && (!status || statusOf?.(r) === status),
  );
  const total = outside?.total ?? rows.length;
  const clearFilters = () => {
    change({ search: "", status: "" });
    outside?.onClear();
  };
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

  /* No rows at all is the caller's empty state. No rows because a card matches
     nothing is a filter result: the toolbar stays, and the table says so. */
  if (rows.length === 0 && !outside?.active) return <>{empty}</>;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input className="h-8 w-52" placeholder="Search" aria-label={`Search ${id}`} value={view.search} onChange={(e) => change({ search: e.target.value })} />
        {statusOf && ownStatusFilter && (
          <Select value={view.status || ALL} onValueChange={(v) => change({ status: v === ALL ? "" : v })}>
            <SelectTrigger className="h-8 w-44" aria-label={`Filter by ${statusLabel}`}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All {statusLabel}</SelectItem>
              {[...new Set(rows.map(statusOf))].map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm">Views <ChevronDown className="ml-1 h-3 w-3" aria-hidden="true" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-56">
            {views.length === 0 && <DropdownMenuLabel className="font-normal text-muted-foreground">No saved views</DropdownMenuLabel>}
            {views.map((v) => (
              <DropdownMenuItem key={v.name} onSelect={() => applyView(v.name)}>
                <span className="flex-1 truncate">{v.name}</span>
                <button type="button" aria-label={`Delete view ${v.name}`} onClick={(e) => { e.stopPropagation(); deleteView(v.name); }}>
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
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
            <Button variant="outline" size="sm">Columns <ChevronDown className="ml-1 h-3 w-3" aria-hidden="true" /></Button>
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
        <ExportButton filename={`${id}.csv`} rows={csvRows} disabled={shown.length === 0} />
        <span className="text-xs text-muted-foreground tabular-nums">{shown.length} of {total}</span>
        {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
      </div>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              {visible.map((c, i) => (
                <TableHead key={c.key} className={cn(c.right && "text-right", WIDTH_CLASS[widths.get(c.key) ?? "short"], i === 0 && PINNED_HEAD)} aria-sort={view.sortKey === c.key ? (view.descending ? "descending" : "ascending") : undefined}>
                  {c.sort ? (
                    <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => change({ sortKey: c.key, descending: view.sortKey === c.key && !view.descending })}>
                      {c.label}
                      {view.sortKey === c.key && (view.descending ? <ArrowDown className="h-3 w-3" aria-hidden="true" /> : <ArrowUp className="h-3 w-3" aria-hidden="true" />)}
                    </button>
                  ) : c.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((row) => (
              <TableRow key={row.id} className="group" data-testid={`${id}-row`} data-row-id={row.id}>
                {visible.map((c, i) => {
                  const width = widths.get(c.key) ?? "short";
                  const content = c.cell(row);
                  const full = width === "long" ? (c.csv ?? c.sort)?.(row) : undefined;
                  return (
                    <TableCell key={c.key} className={cn("align-top", c.right && "text-right tabular-nums", WIDTH_CLASS[width], i === 0 && PINNED)}>
                      {width === "long" && clampable(content)
                        ? <div className="line-clamp-2" title={typeof full === "string" ? full : undefined}>{content}</div>
                        : content}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
            {shown.length === 0 && (
              <TableRow>
                <TableCell colSpan={visible.length} className="text-center text-sm text-muted-foreground">
                  No rows match these filters. <button type="button" className="text-info underline" onClick={clearFilters}>Clear filters</button>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
