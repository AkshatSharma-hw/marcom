import { createContext, useContext, useMemo } from "react";

import { collectionForEntity, systemActorId, type AuditDraft } from "@/lib/auditTrail";
import { type StoreIntegrity } from "@/lib/signInSession";
import type { AuditRecord } from "@/data/types";

/**
 * Client-side record store for the MarComm demo.
 *
 * There is no backend and no network layer in this app — every screen ships
 * with its data as a module-level seed array. This store gives Save/Delete
 * buttons somewhere to write to, and persists to localStorage so records
 * survive a reload.
 *
 * Collections are *self-registering*: a screen passes its existing seed array
 * to `useCollection` and gets back live records plus CRUD helpers. Nothing is
 * copied into storage until it is actually mutated, so untouched modules keep
 * rendering their original seed and the payload stays small.
 *
 * Every mutation also writes an `AuditRecord` (src/data/types.ts) into a
 * durable, append-only trail persisted in the same payload as the records. The
 * shape and the append rules live in src/lib/auditTrail.ts; DataProvider
 * (src/store/DataProvider.tsx) owns the React state and the storage round-trip,
 * and this file holds the context, the hooks and the helpers it shares with it.
 *
 * Ported from the sibling governance app (ui/governance/src/app/store/DataStore.tsx).
 */

/** Every record the store manages must carry a stable string id. */
export interface StoreRecord {
  id: string;
}

export type StoredRow = StoreRecord & Record<string, unknown>;
export type Collections = Record<string, StoredRow[]>;

/**
 * Flat view of one audit record, as the audit surfaces consume it.
 *
 * This is a projection, not the source of truth — the persisted trail holds
 * full `AuditRecord`s. It stays because RecordAuditTrail, AgentActivityRail and
 * the crisis timeline all key off `recordId`/`ts`, and because those surfaces
 * merge these entries with seeded `AuditRecord`s: keeping the projection means
 * their merge keeps working unchanged now that the entries survive a reload.
 *
 * `action` covers the two trail-level events as well as the CRUD verbs —
 * a cap trim and a store reset are things that happened to the record set and
 * are recorded rather than performed silently.
 */
export interface AuditEntry {
  id: string;
  ts: number;
  collection: string;
  recordId: string;
  action: "create" | "update" | "delete" | "reset" | "trim";
  label: string;
  /** Report R10. Who made the change: a person's id, or the system (see `auditActorName`). */
  actorId: string;
}

/** Action-string suffix → the verb the flat projection exposes. */
const ENTRY_ACTIONS: Record<string, AuditEntry["action"]> = {
  created: "create",
  updated: "update",
  deleted: "delete",
  reset: "reset",
  trimmed: "trim",
};

/** `AuditRecord` → `AuditEntry`; lossless because entity ↔ collection is 1:1. */
export function toEntry(record: AuditRecord): AuditEntry {
  const suffix = record.action.slice(record.action.lastIndexOf(".") + 1);
  return {
    id: record.id,
    ts: Date.parse(record.at),
    collection: collectionForEntity(record.entityType),
    recordId: record.entityId,
    action: ENTRY_ACTIONS[suffix] ?? "update",
    label: record.detail,
    actorId: record.actorStakeholderId,
  };
}

/** Report R10. Set only while `runAsSystem` runs: the actor every write in it is filed under. */
let systemActor: string | null = null;

/**
 * Report R10. An automatic change (a status a rule moves, a watcher's notice, a clock
 * running out) is the system's, not the viewer's: every write inside `fn` is filed as
 * "System", and as "System (triggered by <person>)" when a person's action set it off.
 */
export function runAsSystem<T>(fn: () => T, triggeredById?: string): T {
  const previous = systemActor;
  systemActor = systemActorId(triggeredById);
  try {
    return fn();
  } finally {
    systemActor = previous;
  }
}

/** Report R10. The actor `runAsSystem` is filing writes under right now, or null. */
export function currentSystemActor(): string | null {
  return systemActor;
}

/** ACCESS-001. An audit entry that is not a record change, such as "Viewed as". */
export type AuditEvent = Omit<AuditDraft, "actorStakeholderId">;

export interface DataContextValue {
  /** Append one event to the durable trail, as the signed-in person. */
  recordEvent: (event: AuditEvent) => void;
  data: Collections;
  seeded: (collectionId: string, seed: StoredRow[]) => StoredRow[];
  createIn: (
    collectionId: string,
    seed: StoredRow[],
    record: Partial<StoredRow>,
    idPrefix?: string
  ) => string;
  updateIn: (
    collectionId: string,
    seed: StoredRow[],
    recordId: string,
    patch: Partial<StoredRow>
  ) => void;
  removeFrom: (collectionId: string, seed: StoredRow[], recordId: string) => void;
  resetCollection: (collectionId: string) => void;
  resetAll: () => void;
  audit: AuditEntry[];
  /** The durable trail itself, in the shape every audit surface already reads. */
  auditRecords: AuditRecord[];
  /**
   * R09. Whether the saved payload is the one this app last wrote. Anything else means
   * it was edited or wiped outside the app, and the shell says so on every page.
   */
  integrity: StoreIntegrity;
}

/** Provided by DataProvider (src/store/DataProvider.tsx). */
export const DataContext = createContext<DataContextValue | null>(null);

/* The random `uid()` that used to id audit entries is gone: a durable trail
   needs ids that are stable across reloads and orderable against each other,
   which is what auditTrail.ts's `ADT-RT-nnnn` sequence provides. */

/** Next sequential id following the convention already present in a collection. */
export function nextId(
  records: ReadonlyArray<{ id?: unknown; code?: unknown }>,
  prefix = "REC-"
): string {
  let learnedPrefix = prefix;
  let width = 3;
  let max = 0;
  for (const r of records) {
    const raw = String(r?.code ?? r?.id ?? "");
    const m = raw.match(/^(.*?)(\d+)$/);
    if (m) {
      learnedPrefix = m[1];
      width = Math.max(width, m[2].length);
      max = Math.max(max, parseInt(m[2], 10));
    }
  }
  return `${learnedPrefix}${String(max + 1).padStart(width, "0")}`;
}

function useStore(): DataContextValue {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useCollection must be used inside <DataProvider>");
  return ctx;
}

/**
 * Live rows when a store is mounted, else the seed. For read-only labels that can
 * also render in a test or a frame without the app's providers.
 */
export function useOptionalRecords<T extends StoreRecord>(collectionId: string, seed: T[]): T[] {
  const ctx = useContext(DataContext);
  return (ctx ? ctx.seeded(collectionId, seed as unknown as StoredRow[]) : seed) as unknown as T[];
}

export interface Collection<T extends StoreRecord> {
  /** Live records — saved copy if the collection has been touched, else the seed. */
  records: T[];
  /** Create a record; id is derived via nextId() when omitted. Returns the id. */
  createIn: (record: Omit<T, "id"> & { id?: string }, idPrefix?: string) => string;
  updateIn: (recordId: string, patch: Partial<T>) => void;
  removeFrom: (recordId: string) => void;
  /** Discard local edits for this collection and fall back to the shipped seed. */
  resetCollection: () => void;
  /** Discard local edits for every collection. */
  resetAll: () => void;
  audit: AuditEntry[];
}

/**
 * Register a screen's seed data with the store and get live records + CRUD back.
 *
 * @param collectionId stable collection key, e.g. "campaigns"
 * @param seed         the array the screen previously rendered directly
 */
export function useCollection<T extends StoreRecord>(
  collectionId: string,
  seed: T[]
): Collection<T> {
  const store = useStore();
  const seedRows = seed as unknown as StoredRow[];
  const records = store.seeded(collectionId, seedRows) as unknown as T[];

  return useMemo(
    () => ({
      records,
      createIn: (record: Omit<T, "id"> & { id?: string }, idPrefix?: string) =>
        store.createIn(collectionId, seedRows, record as Partial<StoredRow>, idPrefix),
      updateIn: (recordId: string, patch: Partial<T>) =>
        store.updateIn(collectionId, seedRows, recordId, patch as Partial<StoredRow>),
      removeFrom: (recordId: string) =>
        store.removeFrom(collectionId, seedRows, recordId),
      resetCollection: () => store.resetCollection(collectionId),
      resetAll: store.resetAll,
      audit: store.audit,
    }),
    [records, collectionId, seedRows, store]
  );
}

/** ACCESS-001. Writes one non-record event to the audit trail as the signed-in person. */
export function useAuditLogger(): (event: AuditEvent) => void {
  return useStore().recordEvent;
}

/** R09. Whether the saved records are the ones this app wrote; "intact" with no store mounted. */
export function useStoreIntegrity(): StoreIntegrity {
  return useContext(DataContext)?.integrity ?? "intact";
}

/** Flat, newest-first view of the durable trail. */
export function useAuditTrail(): AuditEntry[] {
  return useStore().audit;
}

/**
 * The durable trail as `AuditRecord`s, oldest-first.
 *
 * Same shape as `db.auditRecords`, so a surface can concatenate the seeded
 * history with what this session wrote and sort the result by `at` without
 * translating between two event vocabularies.
 */
export function useAuditRecords(): AuditRecord[] {
  return useStore().auditRecords;
}
