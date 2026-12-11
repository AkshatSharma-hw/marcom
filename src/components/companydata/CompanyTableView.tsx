import { ChevronRight, Table2 } from "lucide-react";
import { useMemo, useState } from "react";

import { MaskMark } from "@/components/marcomm/Masked";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { CountChip } from "@/components/platform/CountChip";
import { DataList, type Column } from "@/components/programs/DataList";
import type { CompanyTable } from "@/data/companies";
import type { AppRole } from "@/data/types";
import { plural } from "@/lib/format";
import { RowSheet } from "./RowSheet";
import {
  cellText, columnHeading, columnOpenTo, csvValue, isMasked, rowsOf, searchText, sortValue, type CompanyRow,
} from "./companyDataRules";

interface CompanyTableViewProps {
  /** Prefixes the list id, so each company's saved views and CSV names stay apart. */
  listPrefix: string;
  table: CompanyTable;
  role: AppRole;
  /** Report R64: a per-row action a table carries beyond the data set's own columns. */
  extraColumns?: readonly Column<CompanyRow>[];
}

/** One department table: sort, search, a column chooser and CSV, with masked columns masked in all of them. */
export function CompanyTableView({ listPrefix, table, role, extraColumns }: CompanyTableViewProps) {
  const rows = useMemo(() => rowsOf(table), [table]);
  /* Which row's detail is open. View state only. */
  const [openId, setOpenId] = useState<string | null>(null);
  const openIndex = rows.findIndex((row) => row.id === openId);
  const columns = useMemo<Column<CompanyRow>[]>(
    () => [
      ...table.columns.map((column): Column<CompanyRow> => {
        const open = columnOpenTo(role, column);
        return {
          key: column.key,
          label: columnHeading(column),
          right: column.numeric,
          cell: (row) =>
            isMasked(role, column, row.values[column.key]) ? <MaskMark /> : cellText(row.values[column.key]),
          sort: open ? (row) => sortValue(column, row.values[column.key]) : undefined,
          csv: (row) => csvValue(role, column, row.values[column.key]),
        };
      }),
      ...(extraColumns ?? []),
      /* Named by position, never by a cell value, so the button cannot repeat a
         masked value or a column name. It carries no `csv`, so it stays out of the export. */
      {
        key: "__open",
        label: "Open",
        cell: (row) => (
          <button
            type="button"
            aria-label={`Open row ${row.id.slice(table.id.length + 1)}`}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setOpenId(row.id)}
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        ),
      },
    ],
    [table, role, extraColumns],
  );

  return (
    <section aria-label={table.title} className="space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-medium">{table.title}</h3>
          {table.description && <p className="text-xs text-muted-foreground">{table.description}</p>}
        </div>
        <CountChip className="shrink-0">
          {plural(rows.length, "row")} · {plural(table.columns.length, "column")}
        </CountChip>
      </div>
      <DataList
        id={`${listPrefix}-${table.id}`}
        rows={rows}
        columns={columns}
        text={(row) => searchText(role, table.columns, row)}
        empty={<EmptyState icon={Table2} title="No rows" hint="The data set holds this table with no rows." />}
      />
      {openIndex >= 0 && (
        <RowSheet table={table} row={rows[openIndex]} position={openIndex + 1} role={role} onClose={() => setOpenId(null)} />
      )}
    </section>
  );
}
