/**
 * Testing report R09. The saved records and audit trail live in browser storage, so
 * someone can edit or empty them outside the app. The store seals what it writes
 * (src/lib/signInSession.ts); when the seal does not match on load, every page says so
 * here instead of presenting forged statuses or a wiped trail as fact.
 */

import { ShieldAlert } from "lucide-react";

import { identityChecksEnforced, STORE_INTEGRITY_WARNING } from "@/lib/signInSession";
import { useStoreIntegrity } from "@/store/DataStore";

export function StoreIntegrityBar() {
  const integrity = useStoreIntegrity();
  /* Reported where sign-in is enforced (the production build). Development and the test
     runner write the store by hand to set up a case, which is not tampering. */
  if (integrity === "intact" || !identityChecksEnforced()) return null;
  return (
    <div
      role="alert"
      data-testid="store-integrity"
      className="flex items-center gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive"
    >
      <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">{STORE_INTEGRITY_WARNING[integrity]}</span>
    </div>
  );
}
