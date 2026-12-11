/**
 * The record store's provider: the React state and the localStorage round-trip.
 * The context, the hooks and `nextId` are in src/store/DataStore.ts; this file holds
 * only the component, so fast refresh can reload it.
 */

import { useState, useEffect, useRef, useCallback, useMemo, type ReactNode } from "react";
import { toast } from "sonner";

import { activeDemoPackId } from "@/lib/demoPack";
import { appendAudit, describeCollection, diffFields, personalFieldsOf, parseAuditLog, type AuditDraft } from "@/lib/auditTrail";
import { useRole } from "@/lib/rbac";
import { ReadOnlyViewError } from "@/lib/viewAs";
import { sealStore, storeIntegrity, storeSealKeyOf, type StoreIntegrity } from "@/lib/signInSession";
import type { AuditRecord } from "@/data/types";
import {
  DataContext,
  currentSystemActor,
  nextId,
  toEntry,
  type AuditEvent,
  type Collections,
  type StoredRow,
} from "@/store/DataStore";

/**
 * Persisted state is scoped to the active demo pack.
 *
 * Records are keyed by collection id ("approvals", "campaigns"), which is not
 * unique across packs — an unscoped key meant switching VITE_DEMO_PACK loaded
 * the previous pack's mutations on top of the new pack's seed, so an approval
 * decided in one industry world reappeared, dangling, in another.
 */
const STORAGE_KEY = `marcomm-store:${activeDemoPackId()}`;
const VERSION = "v1"; // bump to discard saved data after a breaking seed change

interface PersistedState {
  data: Collections;
  audit: AuditRecord[];
  integrity: StoreIntegrity;
}

/** R09. The saved payload against the seal the app wrote beside it. */
function integrityOf(raw: string | null, auditCount: number): StoreIntegrity {
  try {
    return storeIntegrity(raw, auditCount, localStorage.getItem(storeSealKeyOf()));
  } catch {
    return "intact";
  }
}

/**
 * Read the saved payload.
 *
 * The audit trail rides in the same key as the records rather than one of its
 * own: they are written by the same mutations, they are scoped to the same demo
 * pack, and a version bump that discards stale records must discard the trail
 * describing them too — two keys would drift apart on exactly the change that
 * makes drift hardest to spot.
 */
function loadInitial(): PersistedState {
  const empty: PersistedState = { data: {}, audit: [], integrity: "intact" };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...empty, integrity: integrityOf(null, 0) };
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (
        parsed !== null &&
        typeof parsed === "object" &&
        (parsed as { __v?: unknown }).__v === VERSION &&
        typeof (parsed as { data?: unknown }).data === "object" &&
        (parsed as { data?: unknown }).data !== null
      ) {
        const audit = parseAuditLog((parsed as { audit?: unknown }).audit);
        return {
          data: (parsed as { data: Collections }).data,
          audit,
          integrity: integrityOf(raw, audit.length),
        };
      }
      return { ...empty, integrity: integrityOf(raw, 0) };
    }
  } catch {
    /* corrupt or unavailable storage — fall back to seeds */
  }
  return empty;
}

export function DataProvider({ children }: { children: ReactNode }) {
  const [initial] = useState(loadInitial);
  const [data, setData] = useState<Collections>(initial.data);
  /* Oldest-first, and only ever appended to — see appendAudit(). Deliberately
     no setter is exposed that can edit or remove an entry. */
  const [auditRecords, setAuditRecords] = useState<AuditRecord[]>(initial.audit);
  /* R09. Read once at load: what the app writes from here on is sealed as it goes, so
     the finding stays on screen for the session rather than clearing on the next save. */
  const [integrity] = useState<StoreIntegrity>(initial.integrity);
  // Lazy persistence: nothing is written to localStorage until a mutation
  // (create/update/remove/reset) actually happens in this session.
  const dirty = useRef(false);

  /* The signed-in identity is the audit actor. DataProvider therefore has to
     sit inside RoleProvider — it does, in App.tsx. Reading the role here rather
     than at each call site keeps every mutation attributable without asking
     twenty screens to pass an actor they have no other reason to know. */
  const { userId, viewingAs } = useRole();

  /* ACCESS-001. While the Platform Admin views as someone, the store takes no writes.
     Refused here, under every screen, so no button can get round it; throwing stops
     the caller before it reports a success that did not happen. */
  const refuseWhileViewing = useCallback(() => {
    if (!viewingAs) return;
    toast.error(`Not saved. You are viewing as ${viewingAs.name}, read only.`, {
      id: "view-as-read-only",
      description: `Exit the view to return to ${viewingAs.adminName}.`,
    });
    throw new ReadOnlyViewError(viewingAs.name);
  }, [viewingAs]);

  useEffect(() => {
    if (!dirty.current) return;
    try {
      const payload = JSON.stringify({ __v: VERSION, data, audit: auditRecords });
      localStorage.setItem(STORAGE_KEY, payload);
      /* R09. Sealed with its audit count, so an edit or a wiped trail shows on reload. */
      sealStore(localStorage, payload, auditRecords.length);
    } catch {
      /* quota exceeded — keep working in memory */
    }
  }, [data, auditRecords]);

  /**
   * Append one entry to the trail.
   *
   * Takes the actor from the current role and everything else from the caller;
   * `appendAudit` assigns the id and the pinned-clock timestamp so ordering
   * cannot depend on which call site got there first.
   */
  const record = useCallback(
    (draft: Omit<AuditDraft, "actorStakeholderId">) => {
      /* Report R10: read at the call, so an automatic change is filed as the system's. */
      const actor = currentSystemActor() ?? userId;
      setAuditRecords((log) =>
        appendAudit(log, { ...draft, actorStakeholderId: actor })
      );
    },
    [userId]
  );

  /** ACCESS-001. A non-record event, such as a "View as". Saved like any change. */
  const recordEvent = useCallback(
    (event: AuditEvent) => {
      dirty.current = true;
      record(event);
    },
    [record]
  );

  /** Audit one create/update/delete against a collection's entity type. */
  const logMutation = useCallback(
    (
      collectionId: string,
      recordId: string,
      verb: "created" | "updated" | "deleted",
      before: StoredRow | Record<string, never>,
      after: StoredRow | Record<string, never>
    ) => {
      const { entity, noun } = describeCollection(collectionId);
      const past = `${verb[0].toUpperCase()}${verb.slice(1)}`;
      record({
        action: `${noun}.${verb}`,
        entityType: entity,
        entityId: recordId,
        detail: `${past} ${noun} ${recordId}. ${diffFields(before, after, personalFieldsOf(collectionId))}`,
      });
    },
    [record]
  );

  /** Live rows for a collection — the saved copy if it exists, else the seed. */
  const seeded = useCallback(
    (collectionId: string, seed: StoredRow[]) => data[collectionId] ?? seed,
    [data]
  );

  const createIn = useCallback(
    (
      collectionId: string,
      seed: StoredRow[],
      record: Partial<StoredRow>,
      idPrefix?: string
    ): string => {
      refuseWhileViewing();
      const current = data[collectionId] ?? seed;
      const recordId = record.id ?? nextId(current, idPrefix);
      const row: StoredRow = { ...record, id: String(recordId) };
      dirty.current = true;
      setData((prev) => ({
        ...prev,
        [collectionId]: [row, ...(prev[collectionId] ?? seed)],
      }));
      logMutation(collectionId, String(recordId), "created", {}, row);
      return String(recordId);
    },
    [data, logMutation, refuseWhileViewing]
  );

  const updateIn = useCallback(
    (
      collectionId: string,
      seed: StoredRow[],
      recordId: string,
      patch: Partial<StoredRow>
    ) => {
      /* The "before" row is read from the render-time snapshot rather than from
         inside the setData updater: updaters must stay pure, and logging from
         one would fire twice under StrictMode. Same snapshot createIn already
         reads, with the same consequence — two updates dispatched in a single
         tick diff against the same before. */
      refuseWhileViewing();
      const before = (data[collectionId] ?? seed).find(
        (r) => String(r.id) === String(recordId)
      );
      dirty.current = true;
      setData((prev) => ({
        ...prev,
        [collectionId]: (prev[collectionId] ?? seed).map((r) =>
          String(r.id) === String(recordId) ? { ...r, ...patch } : r
        ),
      }));
      logMutation(
        collectionId,
        String(recordId),
        "updated",
        before ?? {},
        before ? { ...before, ...patch } : (patch as StoredRow)
      );
    },
    [data, logMutation, refuseWhileViewing]
  );

  const removeFrom = useCallback(
    (collectionId: string, seed: StoredRow[], recordId: string) => {
      refuseWhileViewing();
      const before = (data[collectionId] ?? seed).find(
        (r) => String(r.id) === String(recordId)
      );
      dirty.current = true;
      setData((prev) => ({
        ...prev,
        [collectionId]: (prev[collectionId] ?? seed).filter(
          (r) => String(r.id) !== String(recordId)
        ),
      }));
      /* The deleted row is the whole point of the diff here: once it is gone
         the trail is the only place its field values still exist. */
      logMutation(collectionId, String(recordId), "deleted", before ?? {}, {});
    },
    [data, logMutation, refuseWhileViewing]
  );

  /** Drop local edits for one collection so it falls back to its seed. */
  const resetCollection = useCallback(
    (collectionId: string) => {
      refuseWhileViewing();
      dirty.current = true;
      setData((prev) => {
        const next = { ...prev };
        delete next[collectionId];
        return next;
      });
      /* Discarding every edit to a collection is a bigger change than any one
         update, so it cannot be the one thing the trail stays quiet about. It
         is filed against the trail itself, not the collection's entity, because
         no single record id is being reset. */
      record({
        action: "store.reset",
        entityType: "AuditRecord",
        entityId: "",
        detail: `Runtime edits to the "${collectionId}" collection were discarded; it now renders the shipped seed. Records created or edited in it are no longer present, though their audit entries above remain.`,
      });
    },
    [record, refuseWhileViewing]
  );

  const resetAll = useCallback(() => {
    refuseWhileViewing();
    dirty.current = true;
    setData({});
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* storage unavailable — in-memory reset is enough */
    }
    /* The trail deliberately survives a full reset — it is append-only, and an
       audit log that any user can erase with one button is not evidence of
       anything. The persist effect rewrites the key immediately after this,
       with empty records and the trail intact. */
    record({
      action: "store.reset",
      entityType: "AuditRecord",
      entityId: "",
      detail:
        "Every collection was reset to its shipped seed from the admin screen. All runtime records were discarded; this trail was not.",
    });
  }, [record, refuseWhileViewing]);

  /* Newest-first, matching what the audit surfaces consumed when this was an
     unshifted in-memory array; they sort by timestamp anyway, but ties would
     otherwise resolve to whichever end the array grew from. */
  const audit = useMemo(
    () => auditRecords.map(toEntry).reverse(),
    [auditRecords]
  );

  const value = useMemo(
    () => ({
      recordEvent,
      data,
      seeded,
      createIn,
      updateIn,
      removeFrom,
      resetCollection,
      resetAll,
      audit,
      auditRecords,
      integrity,
    }),
    [
      recordEvent,
      data,
      seeded,
      createIn,
      updateIn,
      removeFrom,
      resetCollection,
      resetAll,
      audit,
      auditRecords,
      integrity,
    ]
  );

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}
