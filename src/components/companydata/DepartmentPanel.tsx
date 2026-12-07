import type { CompanyDepartment } from "@/data/companies";
import type { AppRole } from "@/data/types";
import { CompanyTableView } from "./CompanyTableView";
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
        department.tables.map((table) => (
          <CompanyTableView key={table.id} listPrefix={listPrefix} table={table} role={role} />
        ))
      )}
    </div>
  );
}
