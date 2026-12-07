/**
 * FR-X4.01. The only export control in the app.
 *
 * A role without export permission on the module gets no button at all, on any page,
 * because every list reaches `exportCsv` through here (a source test holds that to be
 * true). Rows pass the masking rule on the way out, and the matrix's runtime overrides
 * are honoured, so a Platform Admin's change bites everywhere at once.
 */

import { useContext, type ComponentProps, type ReactNode } from "react";
import { UNSAFE_LocationContext } from "react-router-dom";
import { Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import { maskExportRows } from "@/data/enterprise/accessMasking";
import { ACCESS_COLLECTIONS } from "@/data/enterprise/access";
import { exportCsv } from "@/lib/csv";
import { EXPORT_DENIED_ROLES, canDo, navKeyOfPath, useRole, type MatrixOverride, type NavKey } from "@/lib/rbac";
import { useCollection } from "@/store/DataStore";

const NO_OVERRIDES: MatrixOverride[] = [];

/** Whether a role may export from a module, with the live overrides. */
function useCanExport(navKey?: NavKey): boolean {
  const { role } = useRole();
  const overrides = useCollection<MatrixOverride>(ACCESS_COLLECTIONS.matrixOverrides, NO_OVERRIDES).records;
  /* Null outside a router, which is how a list renders on its own in a test. */
  const pathname = (useContext(UNSAFE_LocationContext) as { location?: { pathname: string } } | null)?.location?.pathname;
  const key = navKey ?? (pathname ? navKeyOfPath(pathname) : undefined);
  return key ? canDo(role, key, "export", overrides) : !EXPORT_DENIED_ROLES.includes(role);
}

interface ExportButtonProps extends Omit<ComponentProps<typeof Button>, "onClick" | "children"> {
  filename: string;
  /** Built on click, so a long list costs nothing until someone exports it. */
  rows: () => Record<string, unknown>[];
  label?: ReactNode;
  navKey?: NavKey;
  /** Replaces the default icon. Pass null for none. */
  icon?: ReactNode;
}

export function ExportButton({
  filename,
  rows,
  label = "Export CSV",
  navKey,
  icon,
  variant = "outline",
  size = "sm",
  ...button
}: ExportButtonProps) {
  const { role } = useRole();
  const allowed = useCanExport(navKey);
  if (!allowed) return null;
  return (
    <Button
      variant={variant}
      size={size}
      {...button}
      onClick={() => {
        const raw = rows();
        const masked = maskExportRows(raw, role);
        /* XC-005: the download toast says when the masking rule held fields back. */
        exportCsv(filename, masked, JSON.stringify(masked) === JSON.stringify(raw) ? undefined : "restricted fields masked");
      }}
    >
      {icon === undefined ? <Download className="mr-1 h-3 w-3" aria-hidden="true" /> : icon}
      {label}
    </Button>
  );
}
