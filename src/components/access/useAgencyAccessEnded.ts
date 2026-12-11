/**
 * Report R18. Whether the signed-in agency person's access has ended; AgencyAccessEnded
 * shows the reason. Kept apart from the component so the component file only exports components.
 */

import { useLiveDB } from "@/data/useLiveDB";
import { agencyScopeForRole } from "@/lib/agencyScope";
import { useRole } from "@/lib/rbac";

/** Why the signed-in agency person has no access, or null. */
export function useAgencyAccessEnded(): string | null {
  const { role } = useRole();
  const db = useLiveDB();
  return agencyScopeForRole(db, role)?.endedReason ?? null;
}
