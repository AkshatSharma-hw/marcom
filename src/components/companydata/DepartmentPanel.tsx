import type { CompanyDepartment } from "@/data/companies";
import type { AppRole } from "@/data/types";
import { PRICE_LIST_TABLE_ID } from "@/data/enterprise/priceChange";
import { CompanyTableView } from "./CompanyTableView";
import { PriceListTable } from "./PriceListTable";
import { UsedInLinks } from "./UsedInLinks";

interface DepartmentPanelProps {
  department: CompanyDepartment;
  role: AppRole;
  /** The pack id, so list ids differ between companies. */
  listPrefix: string;
}

/** One department: what it covers, its tables, and where its data also shows. */
export function DepartmentPanel({ department, role, listPrefix }: DepartmentPanelProps) {
  return (
    <div className="space-y-6">
      <p className="max-w-3xl text-sm text-muted-foreground">{department.summary}</p>
      <UsedInLinks links={department.usedIn} role={role} />
      {department.tables.length === 0 ? (
        <p className="text-sm text-muted-foreground">The data set holds no tables for this department.</p>
      ) : (
        department.tables.map((table) =>
          /* Report R64: the price list carries its change record. */
          table.id === PRICE_LIST_TABLE_ID ? (
            <PriceListTable key={table.id} listPrefix={listPrefix} table={table} role={role} />
          ) : (
            <CompanyTableView key={table.id} listPrefix={listPrefix} table={table} role={role} />
          ),
        )
      )}
    </div>
  );
}
