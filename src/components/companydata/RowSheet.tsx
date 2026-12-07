/**
 * One row of a department table, read-only, as a labelled list of its columns. A cell
 * the role may not read shows the same lock as the table does: this goes through
 * `isMasked`, the one rule the grid, the search and the CSV already share.
 */

import { MaskMark } from "@/components/marcomm/Masked";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { CompanyTable } from "@/data/companies";
import type { AppRole } from "@/data/types";
import { cn } from "@/lib/utils";
import { cellText, columnHeading, isMasked, type CompanyRow } from "./companyDataRules";

export function RowSheet(props: {
  table: CompanyTable;
  row: CompanyRow;
  /** One-based, as the table lists it. */
  position: number;
  role: AppRole;
  onClose: () => void;
}) {
  const { table, row, position, role, onClose } = props;
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full space-y-4 overflow-y-auto sm:max-w-lg" data-testid="company-row-detail">
        <SheetHeader>
          <SheetTitle>{table.title}</SheetTitle>
          <SheetDescription>
            Row {position} of {table.rows.length}. <span className="font-mono text-xs">{row.id}</span>
          </SheetDescription>
        </SheetHeader>
        {table.description && <p className="text-xs text-muted-foreground">{table.description}</p>}
        <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
          {table.columns.map((column) => {
            const value = row.values[column.key];
            const text = cellText(value);
            return (
              <div key={column.key}>
                <dt className="text-xs text-muted-foreground">{columnHeading(column)}</dt>
                <dd className={cn("text-sm", column.numeric && "tabular-nums")}>
                  {isMasked(role, column, value)
                    ? <MaskMark />
                    : text === ""
                      ? <span className="text-muted-foreground">Empty</span>
                      : text}
                </dd>
              </div>
            );
          })}
        </dl>
      </SheetContent>
    </Sheet>
  );
}
