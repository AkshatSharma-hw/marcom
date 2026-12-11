/**
 * The document: a configuration change needs a VP's approval (proposed).
 *
 * A module hands its collection through here. For the role that needs that approval, a
 * write is stored as a `ConfigChange` and the collection itself does not move until a VP
 * approves it on /approvals. XC-020: so does the Platform Admin's in lifecycle automation
 * (`holdsForVp`). Everyone else gets their collection back untouched.
 */

import { useMemo } from "react";
import { toast } from "sonner";

import {
  CONFIG_CHANGE_COLLECTION, HELD_FOR_VP, configChangeSummary, holdsForVp, type ConfigChange,
} from "@/data/enterprise/orgApproval";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import { useLiveDB } from "@/data/useLiveDB";
import { useRole } from "@/lib/rbac";
import { useCollection, type Collection, type StoreRecord } from "@/store/DataStore";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

const NO_CHANGES: ConfigChange[] = [];

export function useConfigHold<T extends StoreRecord>(collection: Collection<T>, collectionId: string, area: string): Collection<T> {
  const { role, userId } = useRole();
  const db = useLiveDB();
  const changes = useCollection<ConfigChange>(CONFIG_CHANGE_COLLECTION, NO_CHANGES);
  const raisedBy = signedInPersonIn(db.stakeholders, role, userId)?.id ?? "";

  return useMemo(() => {
    if (!holdsForVp(role, area)) return collection;
    const hold = (recordId: string, patch: Record<string, unknown>, summary: string): string => {
      const id = changes.createIn(
        { area, summary, collectionId, recordId, patch, raisedBy, raisedAt: DEMO_NOW_ISO, status: "Waiting" },
        "CFG-",
      );
      toast.info(HELD_FOR_VP);
      return id;
    };
    return {
      ...collection,
      createIn: (record) => hold("", record as Record<string, unknown>, `New record in ${area.toLowerCase()}`),
      /* AUTO-004: the item names the record and what changes, not only its id. */
      updateIn: (recordId, patch) =>
        void hold(recordId, patch as Record<string, unknown>, configChangeSummary(collection.records.find((r) => r.id === recordId), patch as Record<string, unknown>, recordId)),
      removeFrom: (recordId) => void hold(recordId, { removed: true }, `Removal of ${recordId}`),
    };
  }, [collection, collectionId, area, role, changes, raisedBy]);
}
