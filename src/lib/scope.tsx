import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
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
import { getSeedDB } from "@/data/seed";
import { activeDemoPackId } from "@/lib/demoPack";
import { SUPPORTED_LOCALES, localeName } from "@/lib/i18n";
import { useRole } from "@/lib/rbac";

export type BrandId = string;
export type BusinessUnitId = string;
export type RegionId = string;
/** A BCP-47 tag exactly as stored on `ContentVersion.locale`. */
export type LocaleId = string;

export interface Scope {
  /** undefined = all brands */
  brandId?: BrandId;
  /** undefined = all business units */
  businessUnitId?: BusinessUnitId;
  /** undefined = all regions */
  regionId?: RegionId;
  /** undefined = all languages */
  localeId?: LocaleId;
}

export interface ScopeOption {
  id: string;
  label: string;
}

export interface ScopeContextValue extends Scope {
  /** FR-X4.03. Anything the person does not hold is refused here, whoever asks. */
  setScope: (patch: Partial<Scope>) => void;
  /** Only what this person holds, so the switcher can offer nothing else. */
  permitted: { brands: ScopeOption[]; businessUnits: ScopeOption[]; regions: ScopeOption[] };
  /** Whether "all" means less than everything for this person. */
  limited: boolean;
  /** Why the last selection was refused, until dismissed or a selection succeeds. */
  refusal: string | null;
  dismissRefusal: () => void;
  /** The URL's scope params. `onlyCheck` refuses as usual but leaves the selection alone. */
  applyUrlScope: (requested: Partial<Scope>, onlyCheck?: boolean) => void;
  /** Called from inside the data layer, which sits below this provider. */
  publishHeld: (userId: string, held: HeldScope) => void;
}

// Scope options derive from the seed graph — never hardcoded labels.
export const BRANDS: { id: BrandId; label: string }[] = getSeedDB().brands.map((b) => ({
  id: b.id,
  label: b.name,
}));

export const BUSINESS_UNITS: { id: BusinessUnitId; label: string }[] =
  getSeedDB().businessUnits.map((bu) => ({ id: bu.id, label: bu.name }));

export const REGIONS: { id: RegionId; label: string }[] = getSeedDB().regions.map((r) => ({
  id: r.id,
  label: r.name,
}));

/**
 * Language options, from the two places locale is real: `SUPPORTED_LOCALES` in
 * src/lib/i18n.ts (what the app can render and localize into) and the locales
 * content is actually held in (`ContentVersion.locale`). Neither alone is
 * enough — the first would offer languages nothing is written in, the second
 * would drop a supported language the moment the seed stops using it — so the
 * options are the union, supported locales first in their declared order (the
 * source locale leads) and anything seeded beyond them appended.
 */
export const LOCALES: { id: LocaleId; label: string }[] = (() => {
  const supported = SUPPORTED_LOCALES.map((l) => l.code);
  const seeded = [...new Set(getSeedDB().contentVersions.map((v) => v.locale))];
  const extra = seeded
    .filter((code) => !supported.includes(code))
    .sort((a, b) => a.localeCompare(b, "en-US"));
  return [...supported, ...extra].map((code) => ({
    id: code,
    // localeName falls back to the raw tag, so an unlisted seeded locale still
    // reads as itself rather than being silently relabelled.
    label: localeName(code),
  }));
})();

const ScopeContext = createContext<ScopeContextValue | undefined>(undefined);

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

export function useScope(): ScopeContextValue {
  const ctx = useContext(ScopeContext);
  if (!ctx) {
    throw new Error("useScope must be used within a ScopeProvider");
  }
  return ctx;
}
