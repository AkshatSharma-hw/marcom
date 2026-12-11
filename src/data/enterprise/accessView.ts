/**
 * SC-04. The read side of scope: one pure function that turns the whole graph into
 * the part a person may see, plus one row rule for the overlay collections.
 *
 * `useLiveDB` runs `scopeDB` for a restricted person, which is how "All" comes to
 * mean all of theirs without touching eighty pages. Enterprise and shared objects
 * stay visible to every brand: a row with no brand, an empty brand list, `shared`
 * set, or an enterprise owner scope.
 */

import type {
  Asset, AppRole, Audience, Campaign, Communication, Content, EntityName, SeedDB, Stakeholder,
} from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { getEnterpriseDB } from '@/data/enterprise';
import { getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import { getCustomerDataSeed, type BrandRelationship, type Individual } from '@/data/enterprise/customerData';
import { overlayStakeholders } from '@/data/enterprise/accessUsers';
import type { HeldScope } from '@/data/enterprise/access';
import { sharedAcrossBrands } from '@/data/enterprise/assetHold';
import { storeHeld } from '@/data/enterprise/stores';

export interface AccessView extends HeldScope {
  role: AppRole;
  userId: string;
  restricted: boolean;
}

const asSet = (ids: readonly string[] | null): ReadonlySet<string> | null => (ids ? new Set(ids) : null);

const holds = (held: ReadonlySet<string> | null, id: string | undefined): boolean =>
  held === null || !id || held.has(id);

const holdsAny = (held: ReadonlySet<string> | null, ids: readonly string[] | undefined): boolean =>
  held === null || !ids || ids.length === 0 || ids.some((id) => held.has(id));

type Row = Record<string, unknown>;

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
const list = (value: unknown): string[] | undefined =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : undefined;

/** Every field name a brand, region, BU or product is carried under across the overlays. */
const BRAND_FIELDS = ['brandId', 'owningBrandId', 'ownerBrandId'];
const BRAND_LIST_FIELDS = ['brandIds', 'affectedBrandIds', 'focusBrandIds'];
const REGION_FIELDS = ['regionId'];
const REGION_LIST_FIELDS = ['regionIds', 'affectedRegionIds', 'markets'];

const isEnterpriseObject = (row: Row): boolean =>
  row.shared === true || row.ownerScope === 'Enterprise' || row.scope === 'Enterprise';

type ScopeLimits = Pick<AccessView, 'brandIds' | 'businessUnitIds' | 'regionIds' | 'productIds'>;

/**
 * A customer profile names a region and no brand. Its brand relationships say whose
 * customer it is, so a profile with none on a brand the person holds is out of scope,
 * and the Customer Relationship Specialist reads no contact details outside its own.
 */
export function individualInScope(
  person: Pick<Individual, 'id' | 'regionId'>,
  relationships: readonly Pick<BrandRelationship, 'individualId' | 'brandId'>[],
  view: Pick<ScopeLimits, 'brandIds' | 'regionIds'>,
): boolean {
  const brands = relationships.filter((r) => r.individualId === person.id).map((r) => r.brandId);
  return holds(asSet(view.regionIds), person.regionId) && holdsAny(asSet(view.brandIds), brands);
}

const relationshipsByPerson = new Map<DemoPackId, ReadonlyMap<string, BrandRelationship[]>>();

/** The seeded relationships of one profile. A merge moves none of them across brands. */
function relationshipsOf(personId: string, pack: DemoPackId): readonly BrandRelationship[] {
  let index = relationshipsByPerson.get(pack);
  if (!index) {
    const grouped = new Map<string, BrandRelationship[]>();
    for (const row of getCustomerDataSeed(pack).relationships) {
      grouped.set(row.individualId, [...(grouped.get(row.individualId) ?? []), row]);
    }
    index = grouped;
    relationshipsByPerson.set(pack, grouped);
  }
  return index.get(personId) ?? [];
}

const isCustomerProfile = (row: Row): boolean => typeof row.customerId === 'string' && typeof row.deviceId === 'string';

/**
 * The one row rule. Used by `limitRows` for overlay collections and by `scopeDB`, so a
 * row a page reads through either path answers the same way.
 */
export function rowVisible(row: object, view: ScopeLimits, hiddenCampaignIds?: ReadonlySet<string>): boolean {
  const r = row as Row;
  if (isCustomerProfile(r) && view.brandIds !== null) {
    const person = row as Individual;
    if (!individualInScope(person, relationshipsOf(person.id, activeDemoPackId()), view)) return false;
  }
  const brands = asSet(view.brandIds);
  const regions = asSet(view.regionIds);
  const units = asSet(view.businessUnitIds);
  const products = asSet(view.productIds);
  if (!isEnterpriseObject(r)) {
    if (!BRAND_FIELDS.every((f) => holds(brands, text(r[f])))) return false;
    if (!BRAND_LIST_FIELDS.every((f) => holdsAny(brands, list(r[f])))) return false;
    if (!holds(units, text(r.businessUnitId))) return false;
    if (!holds(products, text(r.productId))) return false;
  }
  if (!REGION_FIELDS.every((f) => holds(regions, text(r[f])))) return false;
  if (!REGION_LIST_FIELDS.every((f) => holdsAny(regions, list(r[f])))) return false;
  const campaignId = text(r.campaignId);
  return !(campaignId && hiddenCampaignIds?.has(campaignId));
}

/**
 * XC-003. A target segment names no region; the audiences built on it do. A region-scoped
 * reader keeps a segment when one of those audiences reaches a region they hold, or when
 * no audience is built on it yet. Brand scope is not decided here.
 */
export function segmentInRegions(
  segmentId: string,
  audiences: readonly Pick<Audience, 'segmentIds' | 'regionIds'>[],
  view: Pick<ScopeLimits, 'regionIds'>,
): boolean {
  const held = asSet(view.regionIds);
  if (held === null) return true;
  const reach = audiences.filter((a) => a.segmentIds.includes(segmentId));
  return reach.length === 0 || reach.some((a) => holdsAny(held, a.regionIds));
}

export function limitRows<T extends object>(
  rows: readonly T[],
  view: AccessView,
  hiddenCampaignIds?: ReadonlySet<string>,
): T[] {
  return view.restricted ? rows.filter((row) => rowVisible(row, view, hiddenCampaignIds)) : [...rows];
}

export const OUT_OF_SCOPE_WRITE = 'This record belongs to a scope you do not hold, so the change was refused.';
const ACCESS_REMOVED_WRITE = 'Your access has been removed, so nothing can be saved.';

/**
 * SC-16 acceptance. A write on a record the person cannot see is refused, for every
 * surface: "no rights on another brand" covers writes as well as reads.
 */
export function writeRefusal(
  row: object | undefined,
  view: AccessView,
  hiddenCampaignIds?: ReadonlySet<string>,
): string | null {
  if (view.removed) return ACCESS_REMOVED_WRITE;
  if (!view.restricted || !row) return null;
  return rowVisible(row, view, hiddenCampaignIds) ? null : OUT_OF_SCOPE_WRITE;
}

/* ------------------------------------------------------------------ */
/* Free text (XC-019)                                                  */
/* ------------------------------------------------------------------ */

/**
 * XC-019. A row with no brand of its own (a goal, a KPI, a market sizing, an agent run)
 * still belongs to the brands its text is about. One rule, for every page:
 *
 * - such a row that names only brands outside the reader's scope is not shown at all;
 *   pages say how many were left out (`hiddenLine`);
 * - such a row that names held and other brands stays, and each run of brand names in it
 *   reads as the held names plus "(+2 brands outside your scope)";
 * - a row that carries its own brand, campaign or enterprise mark is decided by the row
 *   rule (an enterprise object is always kept); its text is read the same way, so a held
 *   row's note about a sibling brand loses that sentence, never the brand's own words.
 *
 * Sentences are never rewritten into "another brand". The master brand is left alone,
 * because its name is the organisation's name and is on every enterprise object.
 */
export interface MentionReader {
  /** The brand ids a value's text names, by brand, campaign or product name. */
  brandsIn(value: unknown): ReadonlySet<string>;
  /** False for a row with no brand of its own whose text names only brands outside the scope. */
  keep(row: object): boolean;
  /** The row with sentences about other brands only left out, and each run of names cut. */
  read<T>(row: T): T;
}

const escapeName = (name: string): string => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A row placed by its own fields, which the row rule decides and whose text stays verbatim. */
export function hasOwnScope(row: object): boolean {
  const r = row as Row;
  if (isEnterpriseObject(r)) return true;
  if (BRAND_FIELDS.some((f) => typeof r[f] === 'string' && r[f] !== '')) return true;
  if (BRAND_LIST_FIELDS.some((f) => Array.isArray(r[f]) && (r[f] as unknown[]).length > 0)) return true;
  /* A content version reads its brand from its content item, so its body stays verbatim. */
  return ['campaignId', 'contentId'].some((f) => typeof r[f] === 'string' && r[f] !== '');
}

/**
 * XC-019. How many rows of a list were left out by scope, as one line:
 * "1 goal on a brand outside your scope", "3 lessons in regions outside your scope".
 */
export function hiddenLine(
  count: number,
  noun: string,
  view: Pick<AccessView, 'brandIds' | 'regionIds' | 'restricted'>,
  plural = `${noun}s`,
): string | null {
  if (!view.restricted || count <= 0) return null;
  const one = count === 1;
  const what = one ? `1 ${noun}` : `${count} ${plural}`;
  if (view.brandIds !== null && view.regionIds === null) return `${what} on ${one ? 'a brand' : 'brands'} outside your scope`;
  if (view.brandIds === null && view.regionIds !== null) return `${what} in ${one ? 'a region' : 'regions'} outside your scope`;
  return `${what} outside your brands and regions`;
}

/** "1 brand outside your scope", "3 brands outside your scope". */
export const brandsOutside = (n: number): string => `${n} brand${n === 1 ? '' : 's'} outside your scope`;

const RUN_JOINERS = [', and ', ', ', ' and ', ' & ', ' + ', ' e ', ' y '];

export function mentionReaderOf(
  db: Pick<SeedDB, 'brands' | 'campaigns' | 'org'>,
  view: Pick<AccessView, 'brandIds' | 'restricted'>,
): MentionReader | null {
  if (!view.restricted || view.brandIds === null) return null;
  const held = asSet(view.brandIds);
  const brandOf = new Map<string, string>();
  for (const b of db.brands) if (!db.org.name.includes(b.name)) brandOf.set(b.name, b.id);
  for (const c of db.campaigns) if (c.name && !brandOf.has(c.name)) brandOf.set(c.name, c.brandId);
  for (const p of getEnterpriseDB().products) if (p.name && !brandOf.has(p.name)) brandOf.set(p.name, p.brandId);
  if (![...brandOf.values()].some((id) => !holds(held, id))) return null;

  const names = [...brandOf.keys()].sort((a, b) => b.length - a.length).map(escapeName).join('|');
  const one = `(?<![\\p{L}\\p{N}])(?:${names})(?![\\p{L}\\p{N}])`;
  const joiner = RUN_JOINERS.map(escapeName).join('|');
  const single = new RegExp(one, 'gu');
  const run = new RegExp(`${one}(?:(?:${joiner})${one})*`, 'gu');
  const isHeld = (id: string): boolean => holds(held, id);

  const collect = (value: unknown, into: Set<string>): void => {
    if (typeof value === 'string') {
      for (const m of value.matchAll(single)) into.add(brandOf.get(m[0]) as string);
    } else if (Array.isArray(value)) {
      for (const item of value) collect(item, into);
    } else if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
      for (const item of Object.values(value)) collect(item, into);
    }
  };
  const brandsIn = (value: unknown): ReadonlySet<string> => {
    const found = new Set<string>();
    collect(value, found);
    return found;
  };

  const collapse = (text: string): string =>
    text.replace(run, (whole) => {
      const parts = [...whole.matchAll(single)].map((m) => m[0]);
      const outside = new Set(parts.map((p) => brandOf.get(p) as string).filter((id) => !isHeld(id)));
      if (outside.size === 0) return whole;
      const kept = parts.filter((p) => isHeld(brandOf.get(p) as string));
      if (kept.length === 0) return brandsOutside(outside.size);
      return `${kept.join(', ')} (+${brandsOutside(outside.size)})`;
    });

  /* A sentence about other brands only is left out, as its row would be; a sentence that
     also names a held brand keeps its place, with its names cut. One sentence alone (a
     name list, a query) is cut rather than emptied. */
  const rewrite = (text: string): string => {
    single.lastIndex = 0;
    if (!single.test(text)) return text;
    single.lastIndex = 0;
    const parts = text.split(/((?<=[.!?])\s+)/);
    if (parts.length === 1) return collapse(text);
    let out = '';
    for (let i = 0; i < parts.length; i += 2) {
      const named = brandsIn(parts[i]);
      if (named.size > 0 && ![...named].some(isHeld)) continue;
      out += (out ? (parts[i - 1] ?? ' ') : '') + collapse(parts[i]);
    }
    return out;
  };

  const deep = <T>(value: T): T => {
    if (typeof value === 'string') return rewrite(value) as T;
    if (Array.isArray(value)) {
      let changed = false;
      const next = value.map((item) => {
        const mapped = deep(item);
        changed = changed || mapped !== item;
        return mapped;
      });
      return (changed ? next : value) as T;
    }
    if (value !== null && typeof value === 'object') {
      if (Object.getPrototypeOf(value) !== Object.prototype) return value;
      let next: Record<string, unknown> | null = null;
      for (const [key, item] of Object.entries(value)) {
        const mapped = deep(item);
        if (mapped !== item) {
          next ??= { ...(value as Record<string, unknown>) };
          next[key] = mapped;
        }
      }
      return (next ?? value) as T;
    }
    return value;
  };

  return {
    brandsIn,
    keep: (row) => {
      if (hasOwnScope(row)) return true;
      const named = brandsIn(row);
      return named.size === 0 || [...named].some(isHeld);
    },
    read: deep,
  };
}

/** Applies a reader to every array of rows in a graph or seed, leaving the listed keys whole. */
export function readRows<S extends object>(source: S, reader: MentionReader, untouched: readonly string[] = []): S {
  const out = { ...source } as Record<string, unknown>;
  for (const [key, value] of Object.entries(source)) {
    if (untouched.includes(key) || !Array.isArray(value)) continue;
    if (!value.every((row) => row !== null && typeof row === 'object')) continue;
    const kept = (value as object[]).filter((row) => reader.keep(row));
    const read = kept.map((row) => reader.read(row));
    out[key] = kept.length === value.length && read.every((r, i) => r === value[i]) ? value : read;
  }
  return out as S;
}

/* ------------------------------------------------------------------ */
/* The whole graph                                                     */
/* ------------------------------------------------------------------ */

function campaignVisible(c: Campaign, view: AccessView): boolean {
  return (
    holds(asSet(view.brandIds), c.brandId) &&
    holds(asSet(view.businessUnitIds), c.businessUnitId) &&
    holdsAny(asSet(view.regionIds), c.regionIds)
  );
}

/** Campaigns outside a person's scope, for row rules that only see a campaign id. */
export function hiddenCampaignIdsOf(campaigns: readonly Campaign[], view: AccessView): ReadonlySet<string> {
  return new Set(view.restricted ? campaigns.filter((c) => !campaignVisible(c, view)).map((c) => c.id) : []);
}

const sharedAssetCache = new Map<DemoPackId, ReadonlySet<string>>();

/** SC-04. Corporate assets carry `shared` on the managed record, not the seed asset. */
function sharedAssetIds(pack: DemoPackId): ReadonlySet<string> {
  const cached = sharedAssetCache.get(pack);
  if (cached) return cached;
  const ids = new Set(getChannelCreativeSeed(pack).assets.filter((a) => a.shared).map((a) => a.id));
  sharedAssetCache.set(pack, ids);
  return ids;
}

const brandOfCommunication = (
  c: Communication,
  activityCampaign: ReadonlyMap<string, string>,
  contentById: ReadonlyMap<string, Content>,
): { campaignId?: string; contentId?: string } => ({
  campaignId: c.campaignActivityId ? activityCampaign.get(c.campaignActivityId) : undefined,
  contentId: contentById.has(c.contentId ?? '') ? c.contentId : undefined,
});

/**
 * The people a person's screens can name. The signed-in identity comes first among
 * its role with `brandIds` set to what it holds, so the many
 * `db.stakeholders.find((s) => s.role === role)` lookups resolve the right person.
 */
export function stakeholdersFor(
  seeded: readonly Stakeholder[],
  view: AccessView | null,
  heldBrandsOf: (userId: string) => readonly string[] | null,
  allBrandIds: readonly string[],
  pack: DemoPackId,
): Stakeholder[] {
  const overlay = overlayStakeholders(pack).map((s) => ({
    ...s,
    brandIds: [...(heldBrandsOf(s.id) ?? allBrandIds)],
  }));
  const people = [...seeded, ...overlay];
  if (!view) return people;
  const me = people.find((s) => s.id === view.userId);
  if (!me) return people;
  /* An agency's grants follow its assignments. Its own record still says whose brand it
     works for, which is what the module rules read. */
  const signedIn = me.agencyId ? me : { ...me, brandIds: [...(view.brandIds ?? allBrandIds)] };
  const others = people.filter((s) => s.id !== me.id);
  const firstOfRole = others.findIndex((s) => s.role === me.role);
  const at = firstOfRole === -1 ? others.length : firstOfRole;
  return [...others.slice(0, at), signedIn, ...others.slice(at)];
}

/** Verbatim legal text is the shared boilerplate SC-04 names, and must not be reworded or dropped. */
const UNREDACTED: readonly (keyof SeedDB)[] = ['org', 'legalClauses', 'stakeholders', 'brands'];

/**
 * A campaign running in three regions stays visible to someone holding one of them, but
 * the other two are not theirs to read, and their names are gone from this view. So the
 * row keeps only the regions held, rather than printing ids nothing can resolve.
 */
function trimRegionLists(db: SeedDB, view: AccessView): SeedDB {
  const held = asSet(view.regionIds);
  if (!held) return db;
  const trim = (row: unknown): unknown => {
    if (typeof row !== 'object' || row === null) return row;
    const fields = REGION_LIST_FIELDS.filter((f) => Array.isArray((row as Row)[f]));
    if (fields.length === 0) return row;
    return { ...row, ...Object.fromEntries(fields.map((f) => [f, ((row as Row)[f] as string[]).filter((id) => held.has(id))])) };
  };
  return Object.fromEntries(
    Object.entries(db).map(([key, rows]) => [key, Array.isArray(rows) ? rows.map(trim) : rows]),
  ) as unknown as SeedDB;
}

/** SC-04. The graph as one person may see it. */
export function scopeDB(db: SeedDB, view: AccessView, pack: DemoPackId = activeDemoPackId()): SeedDB {
  if (!view.restricted) return db;
  const scoped = trimRegionLists(limitGraph(db, view, pack), view);
  const reader = mentionReaderOf(db, view);
  return reader ? readRows(scoped, reader, UNREDACTED) : scoped;
}

function limitGraph(db: SeedDB, view: AccessView, pack: DemoPackId): SeedDB {

  const brands = asSet(view.brandIds);
  const regions = asSet(view.regionIds);
  const units = asSet(view.businessUnitIds);

  const campaigns = db.campaigns.filter((c) => campaignVisible(c, view));
  const campaignIds = new Set(campaigns.map((c) => c.id));
  const hiddenCampaigns = new Set(db.campaigns.filter((c) => !campaignIds.has(c.id)).map((c) => c.id));
  const inScope = (id: string | undefined): boolean => !id || !hiddenCampaigns.has(id);

  /* XC-003. Where each brand runs, read from its campaigns. Content with no campaign
     (a corporate statement, an employee note) has no region of its own, so a
     region-scoped person sees it only when its brand runs in one of their regions:
     a Hearth Tea US holding statement is not an India role's. */
  const brandRegions = new Map<string, Set<string>>();
  for (const c of db.campaigns) {
    const set = brandRegions.get(c.brandId) ?? new Set<string>();
    for (const r of c.regionIds ?? []) set.add(r);
    brandRegions.set(c.brandId, set);
  }
  const brandRunsInHeldRegion = (brandId: string): boolean => {
    if (regions === null) return true;
    const where = brandRegions.get(brandId);
    return !where || where.size === 0 || [...where].some((r) => regions.has(r));
  };
  /* U-10. Content with no campaign whose every version names a market the person does not
     hold is that market's, not theirs: a Brazil page is not an India role's. */
  const versionRegions = new Map<string, (string | undefined)[]>();
  for (const v of db.contentVersions) versionRegions.set(v.contentId, [...(versionRegions.get(v.contentId) ?? []), v.regionId]);
  const versionsElsewhere = (contentId: string): boolean => {
    if (regions === null) return false;
    const where = versionRegions.get(contentId) ?? [];
    return where.length > 0 && where.every((r) => r !== undefined && !regions.has(r));
  };
  const contents = db.contents.filter(
    (c) =>
      holds(brands, c.brandId) &&
      inScope(c.campaignId) &&
      (c.campaignId !== undefined || (brandRunsInHeldRegion(c.brandId) && !versionsElsewhere(c.id))) &&
      !view.removed,
  );
  const contentById = new Map(contents.map((c) => [c.id, c]));
  const allContentIds = new Set(db.contents.map((c) => c.id));
  const activityCampaign = new Map(db.campaignActivities.map((a) => [a.id, a.campaignId]));

  /* A communication with no campaign and no content is corporate, so all brands see it. */
  const communications = db.communications.filter((c) => {
    if (view.removed) return false;
    const link = brandOfCommunication(c, activityCampaign, contentById);
    if (c.campaignActivityId && !inScope(link.campaignId)) return false;
    return !(c.contentId && allContentIds.has(c.contentId) && !contentById.has(c.contentId));
  });
  const communicationIds = new Set(communications.map((c) => c.id));

  /* An audience carries no brand. It belongs to whichever campaigns reach it, and one
     no campaign reaches is an enterprise audience. */
  const reachedBy = new Map<string, Set<string>>();
  for (const c of db.communications) {
    const campaignId = c.campaignActivityId ? activityCampaign.get(c.campaignActivityId) : undefined;
    if (!campaignId) continue;
    reachedBy.set(c.audienceId, (reachedBy.get(c.audienceId) ?? new Set()).add(campaignId));
  }
  const audienceVisible = (a: Audience): boolean => {
    if (view.removed || !holdsAny(regions, a.regionIds)) return false;
    const reach = reachedBy.get(a.id);
    return !reach || [...reach].some((id) => campaignIds.has(id));
  };
  const audiences = db.audiences.filter(audienceVisible);
  const audienceIds = new Set(audiences.map((a) => a.id));
  const allAudienceIds = new Set(db.audiences.map((a) => a.id));
  const audienceInScope = (id: string | undefined): boolean => !id || !allAudienceIds.has(id) || audienceIds.has(id);
  const segmentIds = new Set(audiences.flatMap((a) => a.segmentIds));
  const linkedSegments = new Set(db.audiences.flatMap((a) => a.segmentIds));

  const shared = sharedAssetIds(pack);
  /* ASSET-009: an asset on legal hold is not shared while it is held, so only its brand
     and the incident's war room read it. */
  const assetVisible = (a: Asset): boolean =>
    !view.removed &&
    (holds(brands, a.brandId) || sharedAcrossBrands({ id: a.id, shared: shared.has(a.id) }, db.crisisIncidents, view.userId));
  const assets = db.assets.filter(assetVisible);

  const ideas = db.ideas.filter(
    (i) => holds(brands, i.brandId) && holds(units, i.businessUnitId) && holds(regions, i.regionId),
  );
  const briefs = db.briefs.filter((b) => inScope(b.campaignId));
  const events = db.events.filter((e) => inScope(e.campaignId) && holds(regions, e.regionId));
  const journeys = db.journeys.filter((j) => audienceInScope(j.audienceId));
  /* XC-RESTRICT, GOV-001: a war-room member reads their incident whatever brand it is on. */
  const crisisIncidents = db.crisisIncidents.filter(
    (c) =>
      (holdsAny(brands, c.affectedBrandIds) && holdsAny(regions, c.affectedRegionIds)) ||
      (c.warRoomStakeholderIds ?? []).includes(view.userId),
  );
  const strategies = db.strategies.filter((s) => holds(units, s.businessUnitId));

  const visibleOf = <T extends { id: string }>(rows: readonly T[]) => new Set(rows.map((r) => r.id));
  const byEntity: Partial<Record<EntityName, { all: ReadonlySet<string>; visible: ReadonlySet<string> }>> = {
    Campaign: { all: visibleOf(db.campaigns), visible: campaignIds },
    Content: { all: allContentIds, visible: visibleOf(contents) },
    Brief: { all: visibleOf(db.briefs), visible: visibleOf(briefs) },
    Idea: { all: visibleOf(db.ideas), visible: visibleOf(ideas) },
    Asset: { all: visibleOf(db.assets), visible: visibleOf(assets) },
    Communication: { all: visibleOf(db.communications), visible: communicationIds },
    Audience: { all: allAudienceIds, visible: audienceIds },
    Journey: { all: visibleOf(db.journeys), visible: visibleOf(journeys) },
    Event: { all: visibleOf(db.events), visible: visibleOf(events) },
    CrisisIncident: { all: visibleOf(db.crisisIncidents), visible: visibleOf(crisisIncidents) },
  };
  /** A subject outside the known entities, or an id no list holds, is not brand data. */
  const subjectVisible = (entity: EntityName, id: string): boolean => {
    const known = byEntity[entity];
    return !known || !known.all.has(id) || known.visible.has(id);
  };

  return {
    ...db,
    brands: db.brands.filter((b) => holds(brands, b.id)),
    businessUnits: db.businessUnits.filter((b) => holds(units, b.id)),
    regions: db.regions.filter((r) => holds(regions, r.id)),
    campaigns,
    campaignActivities: db.campaignActivities.filter((a) => inScope(a.campaignId)),
    briefs,
    ideas,
    contents,
    contentVersions: db.contentVersions.filter((v) => !allContentIds.has(v.contentId) || contentById.has(v.contentId)),
    communications,
    channelExecutions: db.channelExecutions.filter((e) => communicationIds.has(e.communicationId)),
    assets,
    audiences,
    segments: db.segments.filter((s) => !linkedSegments.has(s.id) || segmentIds.has(s.id)),
    consentSummaries: db.consentSummaries.filter((c) => !linkedSegments.has(c.segmentId) || segmentIds.has(c.segmentId)),
    customerPersonas: db.customerPersonas.filter((p) => audienceInScope(p.audienceId)),
    suppressionEntries: db.suppressionEntries.filter((s) => audienceInScope(s.audienceId)),
    journeys,
    events,
    crisisIncidents,
    strategies,
    messagingHouses: db.messagingHouses.filter((m) => strategies.some((s) => s.id === m.strategyId)),
    budgets: db.budgets
      .filter((b) => holds(units, b.businessUnitId) || b.allocations.some((a) => campaignIds.has(a.campaignId)))
      .map((b) => {
        const allocations = b.allocations.filter((a) => campaignIds.has(a.campaignId));
        /* The plan is a BU total across brands, which is another brand's budget. */
        return { ...b, allocations, amountPlanned: allocations.reduce((sum, a) => sum + a.amount, 0) };
      }),
    budgetScenarios: db.budgetScenarios.filter((b) => inScope(b.campaignId)),
    kpis: db.kpis.filter((k) => inScope(k.attachedTo.campaignId)),
    metricResults: db.metricResults.filter(
      (m) =>
        inScope(m.dimensions.campaignId) &&
        holds(brands, m.dimensions.brandId) &&
        holds(units, m.dimensions.businessUnitId) &&
        holds(regions, m.dimensions.regionId) &&
        (!m.dimensions.communicationId || communicationIds.has(m.dimensions.communicationId) || !view.brandIds),
    ),
    shareOfVoice: db.shareOfVoice.filter((s) => holds(brands, s.brandId)),
    competitors: db.competitors.filter((c) => holdsAny(brands, c.focusBrandIds)),
    marketTrends: db.marketTrends.filter((t) => holds(units, t.businessUnitId)),
    marketSizings: db.marketSizings.filter((m) => holds(units, m.businessUnitId)),
    coverageItems: db.coverageItems.filter(
      (c) => inScope(c.campaignId) && (!c.communicationId || communicationIds.has(c.communicationId)),
    ),
    mediaContacts: db.mediaContacts.filter((m) => holds(regions, m.regionId)),
    channels: db.channels.filter((c) => holdsAny(regions, c.regionIds)),
    playbookPatterns: db.playbookPatterns
      .map((p) => ({ ...p, evidenceCampaignIds: p.evidenceCampaignIds.filter((id) => campaignIds.has(id)) }))
      .filter((p) => p.evidenceCampaignIds.length > 0),
    approvals: db.approvals.filter((a) => subjectVisible(a.subjectEntity, a.subjectId)),
    notifications: db.notifications.filter((n) => subjectVisible(n.subjectEntity, n.subjectId)),
    agentRuns: db.agentRuns.filter((r) => subjectVisible(r.subjectEntity, r.subjectId)),
    auditRecords: db.auditRecords.filter((r) => subjectVisible(r.entityType, r.entityId)),
    aiReviews: db.aiReviews.filter((r) => subjectVisible(r.subjectEntity, r.subjectId)),
  };
}

/**
 * PLAN-008. The graph as a store-scoped reader (Store Marketing Manager, Store Manager,
 * Field and Store Team) works it, on top of their brand and region view: only the
 * activities and events held at their stores, the campaigns those run under or that are
 * store promotions themselves, and the budget of the store campaigns. Null stores (anyone
 * else, or a pack with no stores) leave the graph as it is. Pages that work stores
 * (/execution, /calendar, /events, /budget) read it; Planning filters its own requests
 * and lines with the same `storeHeld` rule.
 */
export function storeScopeDB(db: SeedDB, storeIds: readonly string[] | null): SeedDB {
  if (storeIds === null) return db;
  const held = (row: { storeId?: string }) => storeHeld(row, storeIds);
  const campaignActivities = db.campaignActivities.filter(held);
  const events = db.events.filter(held);
  const storeCampaigns = new Set(db.campaigns.filter(held).map((c) => c.id));
  const parents = new Set([
    ...storeCampaigns,
    ...campaignActivities.map((a) => a.campaignId),
    ...events.flatMap((e) => (e.campaignId ? [e.campaignId] : [])),
  ]);
  const activityIds = new Set(campaignActivities.map((a) => a.id));
  return {
    ...db,
    campaigns: db.campaigns.filter((c) => parents.has(c.id)),
    campaignActivities,
    communications: db.communications.filter((c) => c.campaignActivityId !== undefined && activityIds.has(c.campaignActivityId)),
    events,
    budgets: db.budgets
      .map((b) => {
        const allocations = b.allocations.filter((a) => storeCampaigns.has(a.campaignId));
        return { ...b, allocations, amountPlanned: allocations.reduce((sum, a) => sum + a.amount, 0) };
      })
      .filter((b) => b.allocations.length > 0),
  };
}
