/**
 * XC-RESTRICT, GOV-001. /governance opens for the governance roles, and for anyone seated
 * in an incident's war room, who then sees only the incidents they sit in.
 */
import type { ReactNode } from "react";

import { RequireRole } from "@/components/marcomm/RequireRole";
import { useWarRoomIncidents } from "@/components/governance/useWarRoomIncidents";

export function GovernanceRoute({ children }: { children: ReactNode }) {
  const seated = useWarRoomIncidents().length > 0;
  return (
    <RequireRole navKey="governance" allow={seated}>
      {children}
    </RequireRole>
  );
}
