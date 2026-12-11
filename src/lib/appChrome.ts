/**
 * Whether this build renders its own navigation chrome.
 *
 * MarCom runs in two situations and they want opposite things:
 *
 *  - Standalone (local development, and the hosted demo) — the module is the
 *    whole application, so it must supply its own sidebar, topbar and help rail
 *    or there is no way to move around it.
 *  - Embedded in a host platform — the host already provides navigation and its
 *    own page template. Rendering ours as well gives the user two menus, two
 *    identity chips and two scope switchers stacked on one screen.
 *
 * `IS_MENU_VISIBLE` is the single switch between them. When false the routed
 * page content renders with no sidebar, no mobile nav drawer, no topbar and no
 * help rail — the host is expected to frame it. One thing of ours stays: a slim
 * row of the scope filters (EmbeddedScopeBar), because brand, business unit,
 * region and language are MarCom's own dimensions and no host supplies them.
 *
 * Resolution order:
 *   1. `VITE_IS_MENU_VISIBLE` when set — an explicit answer always wins.
 *   2. Otherwise visible. The chrome is only hidden when a build explicitly
 *      turns it off (an embedding host sets `VITE_IS_MENU_VISIBLE=false`).
 *      Testing report R65: a production build that took the old "off unless
 *      developing" default shipped with no menu, no bell and no way to reach
 *      the approvals inbox, so the safe default is now on in every build.
 *
 * Vite inlines `import.meta.env.VITE_*` at BUILD time, so this is a property of
 * the artifact, not a runtime toggle. Set it where the build runs:
 *
 *   # .env.local, or the deploy environment
 *   VITE_IS_MENU_VISIBLE=true
 *
 * An embedded (host-framed) build must therefore set
 * `VITE_IS_MENU_VISIBLE=false` explicitly; nothing else hides the chrome.
 */

/** The env var a build reads to force chrome on or off. */
export const MENU_VISIBILITY_ENV_VAR = "VITE_IS_MENU_VISIBLE";

/**
 * Parses an env value into a decision, or null when it says nothing.
 *
 * Accepts the spellings people actually type. An unrecognised value returns
 * null rather than silently reading as false — a typo should fall through to
 * the default, not blank the navigation.
 */
export function parseMenuVisibility(raw: string | undefined | null): boolean | null {
  const value = raw?.trim().toLowerCase();
  if (!value) return null;
  if (["true", "1", "yes", "on"].includes(value)) return true;
  if (["false", "0", "no", "off"].includes(value)) return false;
  return null;
}

/**
 * The decision for a given env value. Exported so the default can be tested
 * without rebuilding: anything that is not an explicit "off" spelling — unset,
 * empty or a typo — keeps the menu and the notification bell visible, in
 * development and in a production build alike.
 */
export function resolveMenuVisibility(raw: string | undefined | null): boolean {
  const explicit = parseMenuVisibility(raw);
  return explicit === null ? true : explicit;
}

function resolve(): boolean {
  const env = import.meta.env as Record<string, string | boolean | undefined>;
  return resolveMenuVisibility(env[MENU_VISIBILITY_ENV_VAR] as string | undefined);
}

/**
 * True when this build draws its own sidebar, topbar and help rail.
 *
 * Read once at module load: it is a build-time constant, and re-reading it per
 * render would imply it can change while the app is open, which it cannot.
 */
export const IS_MENU_VISIBLE: boolean = resolve();
