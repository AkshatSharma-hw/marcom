/**
 * FR-X4.03 and FR-X4.06. The shell's half of access, mounted inside the data store
 * and the router, which `ScopeProvider` sits above.
 *
 * It publishes the live grants up to the provider, reads the URL's scope params, shows
 * a refusal, and applies a synced Workday change when the person signs in.
 */

import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { Lock, X } from "lucide-react";

import { heldScope, scopeFromUrl, ACCESS_COLLECTIONS, seedGrants, type AccessGrant } from "@/data/enterprise/access";
import { applyAtLogin, getAccessSeed, type RoleChange } from "@/data/enterprise/accessReview";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { useCollection } from "@/store/DataStore";

/** These pages read `?brand=` as their own brand picker, so it stays a page-level choice. */
const PAGES_OWNING_BRAND_PARAM: readonly string[] = ["/personas", "/connectors", "/attribution", "/channels", "/architecture"];

export function ScopeGate() {
  const { userId, loginSeq } = useRole();
  const { pathname, search } = useLocation();
  const { publishHeld, applyUrlScope, refusal, dismissRefusal } = useScope();
  const grants = useCollection<AccessGrant>(ACCESS_COLLECTIONS.grants, seedGrants());
  const changes = useCollection<RoleChange>(ACCESS_COLLECTIONS.roleChanges, getAccessSeed().roleChanges);

  /* Before paint: a removed scope must never reach a frame as a live selection. */
  useLayoutEffect(() => {
    publishHeld(userId, heldScope(userId, grants.records));
  }, [publishHeld, userId, grants.records]);

  /* FR-X4.06. Once per sign-in, never mid-session: that is what "next login" means. */
  const appliedAt = useRef<string | null>(null);
  useEffect(() => {
    const login = `${userId}:${loginSeq}`;
    if (appliedAt.current === login) return;
    appliedAt.current = login;
    const due = applyAtLogin(userId, changes.records, grants.records);
    for (const id of due.removeGrantIds) {
      grants.updateIn(id, { status: "Removed", removedReason: "Workday role change" });
    }
    for (const grant of due.addGrants) grants.createIn(grant, "GRT-");
    for (const id of due.appliedChangeIds) changes.updateIn(id, { status: "Applied" });
  }, [userId, loginSeq, changes, grants]);

  /* A param is read when it changes, so it does not undo a later pick in the switcher. */
  const lastSearch = useRef<string | null>(null);
  useEffect(() => {
    const requested = scopeFromUrl(search);
    const key = `${pathname}?${JSON.stringify(requested)}`;
    if (lastSearch.current === key) return;
    lastSearch.current = key;
    if (Object.keys(requested).length === 0) return;
    const { brandId, ...rest } = requested;
    if (brandId && PAGES_OWNING_BRAND_PARAM.includes(pathname)) {
      applyUrlScope({ brandId }, true);
      if (Object.keys(rest).length > 0) applyUrlScope(rest);
      return;
    }
    applyUrlScope(requested);
  }, [pathname, search, applyUrlScope]);

  if (!refusal) return null;
  return (
    <div role="alert" className="flex items-center gap-2 border-b bg-destructive/10 px-4 py-2 text-sm text-destructive">
      <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">{refusal}</span>
      <button type="button" aria-label="Dismiss scope message" onClick={dismissRefusal}>
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
