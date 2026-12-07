/**
 * The scope filters for a build that a host platform frames.
 *
 * Embedded, MarCom draws no sidebar and no top bar: the host supplies
 * navigation, search, the assistant and notifications, and drawing ours as well
 * would put two of each on one screen. The scope filters went with the top bar,
 * though, and the host has nothing to replace them: brand, business unit,
 * region and language are MarCom's own dimensions, and every page reads them.
 * Without this bar an embedded user could change scope only by editing the URL
 * (UI design guidelines, code mismatch 1).
 *
 * So this is the one piece of the top bar that stays: a slim row over the page
 * holding the four filters and nothing else. It wraps rather than collapsing
 * into a popover, because a host frame is usually narrower than a full window
 * and the filters are the whole point of the row.
 */

import { ScopeSelects } from "@/components/layout/Topbar";

export function EmbeddedScopeBar() {
  return (
    <div
      role="group"
      aria-label="Scope filters"
      data-testid="embedded-scope-bar"
      className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2"
    >
      <span className="text-xs font-medium text-muted-foreground">Scope</span>
      <ScopeSelects />
    </div>
  );
}
