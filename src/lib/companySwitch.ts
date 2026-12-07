/**
 * The company switch: which of the user's companies the demo shows.
 *
 * A choice is written to localStorage (`marcomm-company`) and takes effect on a reload,
 * because the seed and the demo clock are built once per page load for one pack
 * (`src/lib/demoPack.ts`). Saved edits need nothing here: the store key is
 * `marcomm-store:<pack>`, so each company keeps its own.
 */

import { COMPANY_PACKS, COMPANY_STORAGE_KEY, DEMO_PACKS, isDemoPackId, type DemoPackId } from './demoPack';

/**
 * Keys holding ids of one company's records: the scope filter and the signed-in person.
 * They are cleared on a switch. A "View as" session ends on a switch too.
 */
export const COMPANY_BOUND_KEYS: readonly string[] = ['marcomm-scope', 'marcomm-user', 'marcomm-view-as'];

/**
 * SHELL-007. The person signed in on each company, kept so a round trip comes back as
 * the same person. People belong to one company, so the role alone cannot name them.
 */
export const identityKeyOf = (pack: DemoPackId): string => `marcomm-identity:${pack}`;

interface SavedIdentity {
  role: string;
  userId?: string;
}

function readIdentity(value: string | null): SavedIdentity | null {
  if (!value) return null;
  try {
    const v = JSON.parse(value) as Partial<SavedIdentity>;
    return typeof v.role === 'string' ? { role: v.role, userId: typeof v.userId === 'string' ? v.userId : undefined } : null;
  } catch {
    return null;
  }
}

/** The person to keep for the company being left: the Platform Admin, if viewing as someone. */
function leavingIdentity(storage: SwitchStorage): SavedIdentity | null {
  try {
    const viewing = JSON.parse(storage.getItem('marcomm-view-as') ?? 'null') as { adminRole?: unknown; adminUserId?: unknown } | null;
    if (viewing && typeof viewing.adminRole === 'string') {
      return { role: viewing.adminRole, userId: typeof viewing.adminUserId === 'string' ? viewing.adminUserId : undefined };
    }
  } catch {
    /* not a view session */
  }
  const role = storage.getItem('marcomm-role');
  if (!role) return null;
  return { role, userId: storage.getItem('marcomm-user') ?? undefined };
}

export interface CompanyChoice {
  id: DemoPackId;
  label: string;
  industry: string;
  current: boolean;
}

/** The companies the switcher offers, in `COMPANY_PACKS` order, with the running one marked. */
export function companyChoices(current: DemoPackId): CompanyChoice[] {
  return COMPANY_PACKS.map((id) => ({
    id,
    label: DEMO_PACKS[id].label,
    industry: DEMO_PACKS[id].industry,
    current: id === current,
  }));
}

/** An app path ("/dashboard") as a URL under the app's base ("/marcomm/dashboard"). */
export function appUrl(path: string, base: string = import.meta.env.BASE_URL ?? '/'): string {
  const root = base.endsWith('/') ? base : `${base}/`;
  return `${root}${path.replace(/^\/+/, '')}`;
}

/** The page load the switch ends with. An object so a test can replace it. */
export const pageNavigation = {
  assign(url: string): void {
    window.location.assign(url);
  },
};

type SwitchStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * Switches to `pack` and reloads at `path`. Writes the choice, keeps the person signed in
 * on the company being left, and restores the person last signed in on `pack`. With no
 * such person the reload opens that company's picker instead of guessing one by role
 * (SHELL-007). Choosing the company already running does nothing. Returns whether a
 * switch happened.
 */
export function switchCompany(
  pack: DemoPackId,
  current: DemoPackId,
  path: string,
  storage: SwitchStorage = localStorage,
): boolean {
  if (!isDemoPackId(pack) || pack === current) return false;
  let to = path;
  try {
    const leaving = leavingIdentity(storage);
    if (leaving) storage.setItem(identityKeyOf(current), JSON.stringify(leaving));
    const returning = readIdentity(storage.getItem(identityKeyOf(pack)));
    storage.setItem(COMPANY_STORAGE_KEY, pack);
    for (const key of COMPANY_BOUND_KEYS) storage.removeItem(key);
    if (returning) {
      storage.setItem('marcomm-role', returning.role);
      if (returning.userId) storage.setItem('marcomm-user', returning.userId);
    } else {
      storage.removeItem('marcomm-role');
      to = '/login';
    }
  } catch {
    /* Storage refused: the reload would land on the same company, so do not reload. */
    return false;
  }
  pageNavigation.assign(appUrl(to));
  return true;
}
