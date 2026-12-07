/**
 * Which industry demo pack is active.
 *
 * A demo pack is a complete, self-consistent `SeedDB` written in one industry's
 * language. Packs are alternatives, never overlays: exactly one is loaded, and
 * every pack reuses the same id prefixes and the same record shapes so a bug
 * found in one pack is found in all of them.
 *
 * WIRED. `src/data/seed/index.ts` imports `activeDemoPackId()` and selects the
 * matching `SeedDB`, so setting the env var below really does change the data
 * the app loads. Only packs listed in `DEMO_PACKS` are selectable; a value
 * naming an unbuilt pack falls back to the default *and warns*, so a build can
 * never quietly demo the wrong industry.
 *
 * What this module does is resolve and validate a pack id:
 *
 * ```sh
 * # .env.local
 * VITE_DEMO_PACK=renewable
 * ```
 *
 * Vite inlines `import.meta.env.VITE_*` at build time. The company switcher in
 * the top bar overrides it at run time through localStorage (`marcomm-company`),
 * read once at load: the choice takes effect on the reload the switcher does.
 * That is deliberate: the seed is a frozen object assembled at module load, and
 * a live switch would mean re-deriving every memoised selector mid-session.
 * `.env.development` and `.env.production` set the first company, so the app
 * opens on it when nothing is chosen; vitest runs in `test` mode, reads neither,
 * and so runs the `default` pack.
 *
 * This module is intentionally *only* the resolver. It does not import any
 * seed data — importing it must never pull a pack's several thousand records
 * into a bundle that does not need them.
 */

/** Packs that are actually built and loadable today. */
export type DemoPackId = 'default' | 'renewable' | 'cloud' | 'lifesciences' | 'cpg' | 'hospitality' | 'itservices';

/** The env var a build reads to choose a pack. */
export const DEMO_PACK_ENV_VAR = 'VITE_DEMO_PACK';

/** Used whenever the env var is absent, empty, or not a built pack. */
export const DEFAULT_DEMO_PACK: DemoPackId = 'default';

/**
 * XC-006. A company's money settings: the currency every figure is shown in, and the
 * rates it converts at. Amounts are held in USD, so a rate is USD per one unit.
 * Configured per company, never in code that reads money.
 */
export interface CompanyMoney {
  reportingCurrency: string;
  /** USD per one unit of each currency the company's brands report in. */
  usdPerUnit: Readonly<Record<string, number>>;
  /** Where the rates come from. */
  rateSource: string;
  /**
   * XC-006. How a tile writes a large amount in short. Unset, the platform's form from the
   * UI guidelines: two decimals in millions ("$4.15M"), one in thousands from ten thousand
   * ("$260.8K"). A company whose finance reads another form sets it here.
   */
  shortForm?: MoneyShortForm;
}

/** Decimals a short amount keeps, and where thousands start being shortened. */
export interface MoneyShortForm {
  /** Decimals in millions and billions. */
  millionDigits: number;
  /** Decimals in thousands. */
  thousandDigits: number;
  /** The smallest amount written in thousands; below it the amount is written in full. */
  thousandFrom: number;
}

/** The demo companies with no treasury feed of their own share this illustrative rate. */
const ILLUSTRATIVE_USD: CompanyMoney = {
  reportingCurrency: 'USD',
  usdPerUnit: { EUR: 1.08 },
  rateSource: 'Illustrative rate; this demo company has no treasury feed.',
};

export interface DemoPackMeta {
  id: DemoPackId;
  /** Short name for a pack switcher or an admin surface. */
  label: string;
  /** The vertical the record names are written in. */
  industry: string;
  /** What this pack is the right choice for, in one sentence. */
  bestFor: string;
  /** The differentiating moment the pack was built to reach quickly. */
  showcaseMoment: string;
  /** Reporting currency and rates (XC-006). */
  money: CompanyMoney;
  /**
   * XC-B2B. What Attribution calls the money it credits, for a company that sells through
   * retailers rather than a pipeline. The figure is then one total in the reporting
   * currency, never "per account" or "per individual". Unset, each brand's business model
   * names it (pipeline, revenue, or both).
   */
  attributionWording?: { title: string; valueLabel: string };
}

/**
 * Registry of built packs. Ordered: the default first, then packs in the order
 * they were built.
 */
export const DEMO_PACKS: Readonly<Record<DemoPackId, DemoPackMeta>> = Object.freeze({
  default: {
    id: 'default',
    label: 'Consumer & enterprise technology',
    industry: 'Consumer devices, smart home and enterprise infrastructure',
    bestFor:
      'General audiences and any prospect whose marketing problems are volume and coordination rather than regulation.',
    showcaseMoment:
      'A talent licence lapses inside the expiry horizon while the asset is still embedded in live content.',
    money: ILLUSTRATIVE_USD,
  },
  renewable: {
    id: 'renewable',
    label: 'Renewable energy',
    industry: 'Utility-scale solar and wind, residential solar and storage, grid-scale batteries',
    bestFor:
      'Energy, utilities, infrastructure, MENA prospects and sustainability-led corporates — claims substantiation and asset rights carry real regulatory weight here.',
    showcaseMoment:
      "A homeowner testimonial's filmed consent expires in six weeks while a live campaign still depends on it — consent expiry, not licence expiry, and invisible in every other tool.",
    money: ILLUSTRATIVE_USD,
  },
  cloud: {
    id: 'cloud',
    label: 'Cloud & enterprise software',
    industry: 'Cloud infrastructure, AI/ML services, sovereign and data-residency cloud',
    bestFor:
      'Technology, SaaS, telco and any high-velocity marketing org — content volume, launch embargoes and benchmark-claim compliance are the everyday pressures here.',
    showcaseMoment:
      'An outage is declared and the platform freezes the campaign whose core claim the incident contradicts — governance and incident response proving they belong in one system.',
    money: ILLUSTRATIVE_USD,
  },
  lifesciences: {
    id: 'lifesciences',
    label: 'Pharmaceutical & life sciences',
    industry: 'Prescription oncology, vaccines and public health, consumer OTC health',
    bestFor:
      'Pharma, medtech and any heavily regulated buyer — the pack where non-waivable approval gates and jurisdiction-specific rules are the everyday case rather than the exception.',
    showcaseMoment:
      'The safety-information block moves to a new version and the graph names every piece of content still embedding the old one — across campaigns, congress materials and HCP email.',
    money: ILLUSTRATIVE_USD,
  },
  cpg: {
    id: 'cpg',
    label: 'Meridian Consumer Group',
    industry: 'Consumer packaged goods: home care, beauty and personal care, foods and refreshment',
    bestFor: 'Consumer goods prospects: brands sold through retailers and distributors across several markets.',
    showcaseMoment: "Complaints that the Hearth Tea label does not match the box freeze every send that leads with 'Zero added sugar'.",
    money: {
      reportingCurrency: 'EUR',
      usdPerUnit: { EUR: 1.071 },
      rateSource: 'Meridian data set, Finance tab: 1.0710 USD per EUR, October 2026.',
      /* Meridian's fix list (XC-006): one decimal from €1M ("€51.9M"), none from €1K ("€486K"), whole euros below. */
      shortForm: { millionDigits: 1, thousandDigits: 0, thousandFrom: 1e3 },
    },
    attributionWording: { title: 'Sales value attribution', valueLabel: 'Sales value attributed' },
  },
  hospitality: {
    id: 'hospitality',
    label: 'Harbourline Hospitality Group',
    industry: 'Hotels: leisure, corporate and events',
    bestFor: 'Hospitality prospects: direct and partner bookings, properties and guests across markets.',
    showcaseMoment: 'Partner sites showing rates below the direct rate pause the Book Direct best-rate campaign until parity is restored.',
    money: ILLUSTRATIVE_USD,
  },
  itservices: {
    id: 'itservices',
    label: 'Halvern Technologies Group',
    industry: 'IT services: managed services, cloud and platforms, cybersecurity, consumer digital',
    bestFor: 'IT services and B2B technology prospects, with one consumer brand.',
    showcaseMoment: "A UK regulator's query on email consent pauses the consumer winter offer while the B2B campaigns run on.",
    money: ILLUSTRATIVE_USD,
  },
});

/**
 * The user's three companies, in the order the company switcher shows them. The four
 * packs above them stay for the test suite and are not offered in the switcher.
 */
export const COMPANY_PACKS: readonly DemoPackId[] = ['cpg', 'hospitality', 'itservices'];

/**
 * The user's three data sets name no individual, so generated people in those companies
 * (customers, account contacts) are named by role or record id rather than given an
 * invented human name.
 */
export const namesNoIndividuals = (pack: DemoPackId): boolean => COMPANY_PACKS.includes(pack);

/**
 * Each pack's demo clock: the as-of date its data is written to. The first four packs
 * share one. A company's clock is the as-of date its own data set states.
 */
export const PACK_CLOCKS: Readonly<Record<DemoPackId, string>> = Object.freeze({
  default: '2026-08-13',
  renewable: '2026-08-13',
  cloud: '2026-08-13',
  lifesciences: '2026-08-13',
  cpg: '2026-10-31',
  hospitality: '2026-11-06',
  itservices: '2026-11-05',
});

/**
 * Packs named in the demo-pack specification that are not built yet. Kept as
 * data rather than prose so a pack switcher can show them as unavailable
 * instead of silently offering a value that would fall back to the default.
 *
 * Empty today, and that is the accurate state: every pack the specification
 * names — A renewable, B cloud, C life sciences — is built, assembled and
 * registered in `DEMO_PACKS` above. The array stays because `resolveDemoPackId`
 * reads it to explain a fallback, and the next spec pack should land here first.
 */
export const PLANNED_DEMO_PACKS: readonly { id: string; label: string; note: string }[] =
  Object.freeze([]);

/** Narrows an arbitrary value to a built pack id. */
export function isDemoPackId(value: unknown): value is DemoPackId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(DEMO_PACKS, value);
}

/**
 * Resolves a raw env value to a built pack id.
 *
 * An unrecognised value falls back to the default *and says so*: a silent
 * fallback would leave a salesperson demoing the wrong industry to a prospect
 * without ever learning that their typo was ignored.
 */
export function resolveDemoPackId(raw: string | undefined | null): DemoPackId {
  const trimmed = raw?.trim();
  if (!trimmed) return DEFAULT_DEMO_PACK;
  if (isDemoPackId(trimmed)) return trimmed;

  const planned = PLANNED_DEMO_PACKS.find((p) => p.id === trimmed);
  const built = Object.keys(DEMO_PACKS).join(', ');
  console.warn(
    planned
      ? `[demoPack] ${DEMO_PACK_ENV_VAR}='${trimmed}' names a planned pack that is not built yet (${planned.note}). Falling back to '${DEFAULT_DEMO_PACK}'. Built packs: ${built}.`
      : `[demoPack] ${DEMO_PACK_ENV_VAR}='${trimmed}' is not a known pack. Falling back to '${DEFAULT_DEMO_PACK}'. Built packs: ${built}.`,
  );
  return DEFAULT_DEMO_PACK;
}

/**
 * The localStorage key the company switcher writes. It outranks the env var, so a
 * chosen company survives a reload without a rebuild.
 */
export const COMPANY_STORAGE_KEY = 'marcomm-company';

/**
 * Which pack runs, from the stored choice and the env value: a valid stored pack id,
 * else the env var, else the default. A stored value that names no pack is ignored, so
 * a stale or hand-edited entry falls through to the build's own choice.
 */
export function resolveActivePack(stored: string | null | undefined, env: string | null | undefined): DemoPackId {
  const chosen = stored?.trim();
  if (isDemoPackId(chosen)) return chosen;
  return resolveDemoPackId(env);
}

/** The stored company choice, or null where storage is missing or refuses. */
export function readStoredCompany(): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(COMPANY_STORAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * Read once, when this module loads. The seed and the demo clock are built for one pack
 * per page load, so a choice written mid-session takes effect on the reload the switcher
 * performs, never under a live page.
 */
const STORED_COMPANY = readStoredCompany();

/** The pack this page load runs: the stored company choice, else the env var, else the default. */
export function activeDemoPackId(): DemoPackId {
  return resolveActivePack(
    STORED_COMPANY,
    (import.meta.env as Record<string, string | undefined> | undefined)?.[DEMO_PACK_ENV_VAR],
  );
}

/** Metadata for the pack this build is running. */
export function activeDemoPack(): DemoPackMeta {
  return DEMO_PACKS[activeDemoPackId()];
}
