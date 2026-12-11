/**
 * FR-X4.03. The scope provider. The scope's types, options, context and `useScope` are in
 * src/lib/scope.ts; this file holds only the component, so fast refresh can reload it.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  ACCESS_COLLECTIONS,
  clampScope,
  heldScope,
  refusedDimensions,
  scopeRefusalMessage,
  seedGrants,
  type AccessGrant,
  type HeldScope,
} from "@/data/enterprise/access";
import { activeDemoPackId } from "@/lib/demoPack";
import { useRole } from "@/lib/rbac";
import {
  BRANDS,
  BUSINESS_UNITS,
  REGIONS,
  ScopeContext,
  type Scope,
  type ScopeContextValue,
  type ScopeOption,
} from "@/lib/scope";

const SCOPE_STORAGE_KEY = "marcomm-scope";

function readStoredScope(): Scope {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(SCOPE_STORAGE_KEY) ?? "{}");
    if (parsed === null || typeof parsed !== "object") return {};
    const read = (key: keyof Scope): string | undefined => {
      const value = (parsed as Record<string, unknown>)[key];
      return typeof value === "string" ? value : undefined;
    };
    return {
      brandId: read("brandId"),
      businessUnitId: read("businessUnitId"),
      regionId: read("regionId"),
      localeId: read("localeId"),
    };
  } catch {
    return {};
  }
}

/**
 * The grants as last saved. This provider sits above the data store, so it reads the
 * store's payload itself, and a reload does not start from a scope since taken away.
 */
function storedGrants(): readonly AccessGrant[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(`marcomm-store:${activeDemoPackId()}`) ?? "null");
    const rows = (saved as { data?: Record<string, unknown> } | null)?.data?.[ACCESS_COLLECTIONS.grants];
    return Array.isArray(rows) ? (rows as AccessGrant[]) : seedGrants();
  } catch {
    return seedGrants();
  }
}

const allowedOptions = (options: ScopeOption[], held: readonly string[] | null): ScopeOption[] =>
  held === null ? options : options.filter((option) => held.includes(option.id));

/**
 * FR-X4.03. The selection is held raw and read through `clampScope`, so nothing the
 * person does not hold can reach a page by any route: a stored value, a URL, a direct
 * `setScope`, or a grant removed while it was selected.
 *
 * This provider sits above the data store, so it starts from the seeded grants, and
 * ScopeGate publishes the live ones from below before anything paints.
 */
export function ScopeProvider({ children }: { children: ReactNode }) {
  const { userId } = useRole();
  const [live, setLive] = useState<{ userId: string; held: HeldScope } | null>(null);
  const [selection, setSelection] = useState<Scope>(readStoredScope);
  const [refusal, setRefusal] = useState<string | null>(null);

  const held = useMemo(
    () => (live?.userId === userId ? live.held : heldScope(userId, storedGrants())),
    [live, userId],
  );
  const permitted = useMemo(
    () => ({
      brands: allowedOptions(BRANDS, held.brandIds),
      businessUnits: allowedOptions(BUSINESS_UNITS, held.businessUnitIds),
      regions: allowedOptions(REGIONS, held.regionIds),
    }),
    [held],
  );
  const scope = useMemo(() => clampScope(selection, held), [selection, held]);

  useEffect(() => {
    try {
      localStorage.setItem(SCOPE_STORAGE_KEY, JSON.stringify(scope));
    } catch {
      /* storage unavailable — the selection still holds for this session */
    }
  }, [scope]);

  /**
   * A refused dimension keeps its old value. A URL can hold anything, so there an id
   * nobody holds is refused too, and the answer gives away nothing about which ids exist.
   */
  const request = useCallback(
    (patch: Partial<Scope>, fromUrl: boolean, onlyCheck: boolean) => {
      const unknown = (id: string | undefined, options: ScopeOption[]) =>
        fromUrl && id !== undefined && !options.some((option) => option.id === id);
      const refused = new Set(refusedDimensions(patch, held));
      if (unknown(patch.brandId, permitted.brands)) refused.add("brand");
      if (unknown(patch.businessUnitId, permitted.businessUnits)) refused.add("business unit");
      if (unknown(patch.regionId, permitted.regions)) refused.add("region");

      const accepted = { ...patch };
      if (refused.has("brand")) delete accepted.brandId;
      if (refused.has("business unit")) delete accepted.businessUnitId;
      if (refused.has("region")) delete accepted.regionId;

      setRefusal(refused.size > 0 ? scopeRefusalMessage([...refused]) : null);
      if (!onlyCheck) setSelection((prev) => ({ ...prev, ...accepted }));
    },
    [held, permitted],
  );

  const setScope = useCallback((patch: Partial<Scope>) => request(patch, false, false), [request]);
  const applyUrlScope = useCallback(
    (requested: Partial<Scope>, onlyCheck = false) => request(requested, true, onlyCheck),
    [request],
  );
  const dismissRefusal = useCallback(() => setRefusal(null), []);
  const publishHeld = useCallback((id: string, next: HeldScope) => setLive({ userId: id, held: next }), []);

  const value = useMemo<ScopeContextValue>(
    () => ({
      ...scope,
      setScope,
      permitted,
      limited: held.brandIds !== null || held.businessUnitIds !== null || held.regionIds !== null,
      refusal,
      dismissRefusal,
      applyUrlScope,
      publishHeld,
    }),
    [scope, setScope, permitted, held, refusal, dismissRefusal, applyUrlScope, publishHeld],
  );

  return <ScopeContext.Provider value={value}>{children}</ScopeContext.Provider>;
}
