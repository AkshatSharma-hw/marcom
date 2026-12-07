/** Said on the page, because a save here does not take effect at once. */

import { holdsForVp } from "@/data/enterprise/orgApproval";
import { useRole } from "@/lib/rbac";

/**
 * `area` is the one the page's held collections pass to `useConfigHold`. `text` says which
 * changes wait, where some of the page's actions apply at once (CUST-003).
 */
export function ConfigHoldNote({ area, text }: { area: string; text?: string }) {
  const { role } = useRole();
  if (!holdsForVp(role, area)) return null;
  return (
    <p className="rounded-md border p-2 text-xs text-muted-foreground" data-testid="config-hold-note">
      {text ?? "Your changes here wait for a VP's approval on the approvals page. Until then the live setting stays as it is."}
    </p>
  );
}
