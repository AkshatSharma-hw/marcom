/**
 * LOGIN-003. Every page except /login needs a chosen identity. A visitor with none (a
 * fresh browser, a forwarded link, cleared or unreadable storage) is sent to the picker
 * with the page they asked for, and lands on it after choosing. There is no default
 * person to fall back on.
 */
import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { hasSavedIdentity, useRole } from "@/lib/rbac";
import { loginUrlFor } from "@/lib/viewAs";

export function RequireIdentity({ children }: { children: ReactNode }) {
  const { signedIn } = useRole();
  const location = useLocation();
  /* Both checks: the context for this tab, storage for a reset in another tab or by hand. */
  if (!signedIn || !hasSavedIdentity()) {
    return <Navigate to={loginUrlFor(`${location.pathname}${location.search}${location.hash}`)} replace />;
  }
  return <>{children}</>;
}
