/**
 * ACC-002, XC-RESTRICT. An account record opens for the roles whose menu holds the page,
 * and for anyone a paid play has routed an open task to on that account: the Brand Manager
 * who approves its ad creative and Claims Counsel who clears it after them.
 */
import type { ReactNode } from "react";
import { useParams } from "react-router-dom";

import { RequireRole } from "@/components/marcomm/RequireRole";
import { getAccountsSeed, holdsOpenPlayTask, type PlayTask } from "@/data/enterprise/accounts";
import { useHeldCollection } from "@/data/useLiveDB";
import { useRole } from "@/lib/rbac";

export function AccountRoute({ children }: { children: ReactNode }) {
  const { id } = useParams();
  const { userId } = useRole();
  const tasks = useHeldCollection<PlayTask>("accounts.tasks", getAccountsSeed().tasks).records;
  const allow = Boolean(id && userId && holdsOpenPlayTask(tasks, id, userId));
  return (
    <RequireRole navKey="accounts" allow={allow}>
      {children}
    </RequireRole>
  );
}
