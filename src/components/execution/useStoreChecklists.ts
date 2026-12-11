/** WF-007 (EXEC-005). The store checklists a reader sees, for the Execution tab, its label and its default. */

import { STORE_CHECKLIST_COLLECTION, checklistsFor, storeChecklistSeed, type StoreChecklist } from "@/data/enterprise/storeChecklist";
import { useHeldCollection, useLiveDB } from "@/data/useLiveDB";
import { useRole } from "@/lib/rbac";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

export function useStoreChecklists() {
  const db = useLiveDB();
  const { role, userId } = useRole();
  const checklists = useHeldCollection<StoreChecklist>(STORE_CHECKLIST_COLLECTION, storeChecklistSeed());
  const me = signedInPersonIn(db.stakeholders, role, userId);
  return { checklists, me, visible: checklistsFor(me, checklists.records) };
}
