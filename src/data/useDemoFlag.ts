/**
 * ADMIN-002. A shared demo switch ("make the next delivery fail"), held in the store so the
 * Platform Admin sets it from Administration > Demo controls and the working page reads it.
 * No working page shows the switch itself.
 */

import { useHeldCollection } from "@/data/useLiveDB";

export const DEMO_FLAGS_COLLECTION = "demo.flags";

export type DemoFlagId = "dxp-fail-next" | "localization-fail-next" | "customers-log-later";

interface DemoFlagRow {
  id: string;
  on: boolean;
}

const NO_FLAGS: DemoFlagRow[] = [];

export function useDemoFlag(id: DemoFlagId): { on: boolean; set: (on: boolean) => void } {
  const flags = useHeldCollection<DemoFlagRow>(DEMO_FLAGS_COLLECTION, NO_FLAGS);
  const row = flags.records.find((f) => f.id === id);
  return {
    on: row?.on ?? false,
    set: (on: boolean) => {
      if (row) flags.updateIn(id, { on });
      else flags.createIn({ id, on });
    },
  };
}
