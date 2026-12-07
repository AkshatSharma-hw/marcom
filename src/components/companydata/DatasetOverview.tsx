/**
 * The data set at a glance: how much it holds, and a line per department that opens a
 * read-only sheet of that department's tables and columns. Every figure is counted from
 * the data set on the page. Nothing here reads a cell value, so there is nothing to mask
 * beyond saying which columns the role will find masked.
 */

import { useState } from "react";
import { Building2, ChevronRight, Lock, Rows3, Table2 } from "lucide-react";
import { Link } from "react-router-dom";

import { KpiTile } from "@/components/marcomm/KpiTile";
import { CountChip } from "@/components/platform/CountChip";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { CompanyDataset, CompanyDepartment } from "@/data/companies";
import type { AppRole } from "@/data/types";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";
import { columnHeading, columnOpenTo, reachableLinks } from "./companyDataRules";

const count = (value: number): string => value.toLocaleString(DEFAULT_LOCALE);

/** What one department holds, and how much of it this role will find masked. */
function sizeOf(department: CompanyDepartment, role: AppRole) {
  const columns = department.tables.flatMap((table) => table.columns);
  return {
    tables: department.tables.length,
    rows: department.tables.reduce((total, table) => total + table.rows.length, 0),
    columns: columns.length,
    restricted: columns.filter((column) => column.restricted).length,
    masked: columns.filter((column) => !columnOpenTo(role, column)).length,
  };
}

function DepartmentSheet(props: {
  department: CompanyDepartment;
  role: AppRole;
  onOpenTab: (departmentId: string) => void;
  onClose: () => void;
}) {
  const { department, role, onOpenTab, onClose } = props;
  const size = sizeOf(department, role);
  const links = reachableLinks(role, department.usedIn);

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full space-y-4 overflow-y-auto sm:max-w-xl" data-testid="department-detail">
        <SheetHeader>
          <SheetTitle>{department.name}</SheetTitle>
          <SheetDescription>{department.summary}</SheetDescription>
        </SheetHeader>

        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <dt className="text-xs text-muted-foreground">Tables</dt>
            <dd className="text-sm tabular-nums">{count(size.tables)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Rows</dt>
            <dd className="text-sm tabular-nums">{count(size.rows)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Columns</dt>
            <dd className="text-sm tabular-nums">{count(size.columns)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Masked for you</dt>
            <dd className="text-sm tabular-nums">{size.masked} of {size.restricted} restricted</dd>
          </div>
        </dl>

        <section className="space-y-2">
          <h3 className="text-sm font-medium">Tables</h3>
          {department.tables.length === 0 ? (
            <p className="text-sm text-muted-foreground">The data set holds no tables for this department.</p>
          ) : (
            <ul className="space-y-2">
              {department.tables.map((table) => (
                <li key={table.id} className="space-y-1.5 rounded-md border p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-sm font-medium">{table.title}</span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {plural(table.rows.length, "row")} · {plural(table.columns.length, "column")}
                    </span>
                  </div>
                  <div className="font-mono text-xs text-muted-foreground">{table.id}</div>
                  {table.description && <p className="text-xs text-muted-foreground">{table.description}</p>}
                  <ul className="flex flex-wrap gap-1">
                    {table.columns.map((column) => {
                      const open = columnOpenTo(role, column);
                      return (
                        <li
                          key={column.key}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs",
                            open ? "text-foreground" : "bg-muted text-muted-foreground",
                          )}
                        >
                          {!open && <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />}
                          {columnHeading(column)}
                          {!open && <span className="sr-only">, masked for your role</span>}
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="space-y-1.5">
          <h3 className="text-sm font-medium">Where this data also shows</h3>
          {department.usedIn.length === 0 ? (
            <p className="text-sm text-muted-foreground">No module is named for this department.</p>
          ) : links.length === 0 ? (
            <p className="text-sm text-muted-foreground">The modules that use this data are not open to your role.</p>
          ) : (
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {links.map((link) => (
                <li key={`${link.to}|${link.label}`}>
                  <Link to={link.to} className="text-info hover:underline">{link.label}</Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            onOpenTab(department.id);
            onClose();
          }}
        >
          Go to the {department.name} tables
        </Button>
      </SheetContent>
    </Sheet>
  );
}

export function DatasetOverview(props: {
  dataset: CompanyDataset;
  role: AppRole;
  /** The department whose tab is open, marked in the list. */
  activeId: string;
  onOpenTab: (departmentId: string) => void;
}) {
  const { dataset, role, activeId, onOpenTab } = props;
  const [openId, setOpenId] = useState<string | null>(null);
  const departments = dataset.departments;
  const sizes = new Map(departments.map((d) => [d.id, sizeOf(d, role)]));
  const total = (key: "tables" | "rows" | "columns" | "restricted" | "masked"): number =>
    departments.reduce((sum, d) => sum + (sizes.get(d.id)?.[key] ?? 0), 0);
  const open = departments.find((d) => d.id === openId);

  if (departments.length === 0) return null;

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile
          label="Departments"
          value={count(departments.length)}
          icon={<Building2 />}
          sub={`In the ${dataset.company} data set`}
        />
        <KpiTile
          label="Tables"
          value={count(total("tables"))}
          icon={<Table2 />}
          sub={`Across ${plural(departments.length, "department")} · ${count(total("columns"))} columns`}
        />
        <KpiTile
          label="Rows held"
          value={count(total("rows"))}
          icon={<Rows3 />}
          sub={`Across ${plural(total("tables"), "table")}, synthetic data`}
        />
        <KpiTile
          label="Columns masked for you"
          value={count(total("masked"))}
          icon={<Lock />}
          sub={`Of ${plural(total("restricted"), "budget or personal column")}, for ${role}`}
        />
      </div>

      <Card>
        <CardHeading
          title="What the data set holds"
          description="One line per department. Open one to read its tables and columns before going to its tab."
          right={
            <>
              <CountChip className="shrink-0">{plural(departments.length, "department")}</CountChip>
            </>
          }
        />
        <CardContent className="p-0">
          <div className="[&>div]:max-h-80">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="sticky top-0 z-10 h-9 bg-card text-xs">Department</TableHead>
                  <TableHead className="sticky top-0 z-10 h-9 bg-card text-right text-xs">Tables</TableHead>
                  <TableHead className="sticky top-0 z-10 h-9 bg-card text-right text-xs">Rows</TableHead>
                  <TableHead className="sticky top-0 z-10 h-9 bg-card text-right text-xs">Columns</TableHead>
                  <TableHead className="sticky top-0 z-10 h-9 whitespace-nowrap bg-card text-right text-xs">Masked for you</TableHead>
                  <TableHead className="sticky top-0 z-10 h-9 whitespace-nowrap bg-card text-right text-xs">Also shown in</TableHead>
                  <TableHead className="sticky top-0 z-10 h-9 w-10 bg-card"><span className="sr-only">Open</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {departments.map((department) => {
                  const size = sizes.get(department.id) ?? sizeOf(department, role);
                  const current = department.id === activeId;
                  return (
                    <TableRow key={department.id} data-state={current ? "selected" : undefined} data-testid="company-department-row">
                      <TableCell className="py-2">
                        <button
                          type="button"
                          className="rounded-sm text-left text-sm text-info underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          onClick={() => setOpenId(department.id)}
                        >
                          {department.name}
                        </button>
                        {current && <span className="ml-2 text-[11px] text-muted-foreground">Open below</span>}
                      </TableCell>
                      <TableCell className="py-2 text-right tabular-nums">{count(size.tables)}</TableCell>
                      <TableCell className="py-2 text-right tabular-nums">{count(size.rows)}</TableCell>
                      <TableCell className="py-2 text-right tabular-nums">{count(size.columns)}</TableCell>
                      <TableCell className="py-2 text-right tabular-nums">
                        {size.masked}
                        <span className="ml-1 text-xs text-muted-foreground">of {size.restricted}</span>
                      </TableCell>
                      <TableCell className="py-2 text-right tabular-nums">
                        {reachableLinks(role, department.usedIn).length}
                        <span className="ml-1 text-xs text-muted-foreground">of {department.usedIn.length}</span>
                      </TableCell>
                      <TableCell className="py-2 text-right">
                        <button
                          type="button"
                          aria-label={`Open the ${department.name} summary`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          onClick={() => setOpenId(department.id)}
                        >
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <p className="border-t px-4 py-2 text-xs text-muted-foreground tabular-nums">
            Showing {departments.length} of {plural(departments.length, "department")}. "Also shown in" counts the modules your role can open.
          </p>
        </CardContent>
      </Card>

      {open && <DepartmentSheet department={open} role={role} onOpenTab={onOpenTab} onClose={() => setOpenId(null)} />}
    </>
  );
}
