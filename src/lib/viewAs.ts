/**
 * ACCESS-001 and LOGIN-003 helpers with no React in them, shared by the guard, the
 * picker, the "View as" dialog and the data store.
 */
import { DEMO_TODAY } from '@/lib/demoClock';
import { fmtDate } from '@/lib/format';
import type { AppRole } from '@/lib/rbac';

/** Who may open a view as someone else. One role, named once. */
export const VIEW_AS_ROLE: AppRole = 'Platform Admin';

/** The audit line for a view, in the fix list's wording. */
export function viewedAsDetail(name: string, adminName: string, reason: string, today: string = DEMO_TODAY): string {
  return `Viewed as ${name} by ${adminName} on ${fmtDate(today)}: ${reason.trim()}`;
}

/** ACCESS-001. Shown where a decision would be offered while viewing: no Approve, no Reject. */
export function viewOnlyLine(name: string): string {
  return `Read only while viewing as ${name}. Exit the view to decide.`;
}

/**
 * Thrown by a store write while the Platform Admin is viewing as someone. The view bar
 * swallows it, so it stops the caller's success message without a console crash.
 */
export class ReadOnlyViewError extends Error {
  constructor(name: string) {
    super(`Read only while viewing as ${name}`);
    this.name = 'ReadOnlyViewError';
  }
}

/** LOGIN-003. The picker's URL for a visitor who asked for `path`. */
export function loginUrlFor(path: string): string {
  return path && path !== '/' && !path.startsWith('/login') ? `/login?next=${encodeURIComponent(path)}` : '/login';
}

/**
 * LOGIN-003. The page to land on after a pick: `next` when it is a page inside this app,
 * else `fallback`. Anything else (another site, "//host", the picker itself) is ignored.
 */
export function safeNext(next: string | null | undefined, fallback: string): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return fallback;
  if (next === '/' || next.startsWith('/login')) return fallback;
  return next;
}
