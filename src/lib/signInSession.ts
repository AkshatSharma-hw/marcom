/**
 * Testing report R09, R16 and R17: the demo-level part of "identity and audit live in
 * browser storage".
 *
 * There is no sign-in server, so nothing here is secure: anyone with the browser's
 * developer tools can still rewrite storage. What this module does is make the app's
 * own code path honest and make tampering visible rather than silent:
 *
 *  - The picker writes a sealed sign-in record per company (`marcomm-session:<pack>`)
 *    naming the person chosen. The role is then read from that person's record, so a
 *    `marcomm-role` or `marcomm-user` edited afterwards is repaired, not obeyed (R16).
 *  - A record whose seal does not match, or that names nobody, signs the browser out.
 *  - The production build insists on that record: a role in storage with no sign-in
 *    behind it opens the sign-in page. Development and the test runner still accept a
 *    role on its own, which is how the suites name their identity.
 *  - The record store is sealed the same way, with its audit count, so a store edited
 *    or an audit trail emptied outside the app shows a warning on every page of the
 *    production build (R09). Development and the test runner write the store by hand
 *    to set up cases, so the warning is not shown there.
 *
 * Real enforcement (a sign-in with credentials, server-side permission checks and an
 * append-only audit store the browser cannot reach) needs a backend.
 */

import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';

/** The sealed sign-in record for one company. */
export const sessionKeyOf = (pack: DemoPackId = activeDemoPackId()): string => `marcomm-session:${pack}`;

/** The seal written beside a company's record store. */
export const storeSealKeyOf = (pack: DemoPackId = activeDemoPackId()): string => `marcomm-store-seal:${pack}`;

/**
 * FNV-1a, 32 bit, as 8 hex digits. A checksum, not a signature: it tells the app that
 * storage was written by something other than its own code path. It is not a secret.
 */
export function sealOf(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

const sessionSeal = (userId: string, role: string): string => sealOf(`marcomm-session|${userId}|${role}`);

export interface SignInSession {
  userId: string;
  role: string;
}

export type SessionRead = { state: 'none' } | { state: 'invalid' } | ({ state: 'valid' } & SignInSession);

type ReadStorage = Pick<Storage, 'getItem'>;
type WriteStorage = Pick<Storage, 'setItem' | 'removeItem'>;

export function readSession(storage: ReadStorage | undefined, pack: DemoPackId = activeDemoPackId()): SessionRead {
  let raw: string | null = null;
  try {
    raw = storage?.getItem(sessionKeyOf(pack)) ?? null;
  } catch {
    return { state: 'none' };
  }
  if (raw === null) return { state: 'none' };
  try {
    const v = JSON.parse(raw) as Partial<SignInSession & { seal: string }>;
    if (typeof v.userId !== 'string' || typeof v.role !== 'string' || typeof v.seal !== 'string') return { state: 'invalid' };
    if (v.seal !== sessionSeal(v.userId, v.role)) return { state: 'invalid' };
    return { state: 'valid', userId: v.userId, role: v.role };
  } catch {
    return { state: 'invalid' };
  }
}

export function writeSession(storage: WriteStorage | undefined, session: SignInSession, pack: DemoPackId = activeDemoPackId()): void {
  try {
    storage?.setItem(sessionKeyOf(pack), JSON.stringify({ ...session, seal: sessionSeal(session.userId, session.role) }));
  } catch {
    /* storage unavailable: the sign-in lasts until reload */
  }
}

export function clearSession(storage: WriteStorage | undefined, pack: DemoPackId = activeDemoPackId()): void {
  try {
    storage?.removeItem(sessionKeyOf(pack));
  } catch {
    /* storage unavailable */
  }
}

/**
 * Whether a role in storage needs a sealed sign-in behind it, and stored grants must be
 * on record. On in a production build; off while developing and under the test runner,
 * which name identities by role. `VITE_REQUIRE_SIGN_IN` overrides either way.
 */
export function identityChecksEnforced(): boolean {
  const env = import.meta.env as Record<string, string | boolean | undefined>;
  const raw = String(env.VITE_REQUIRE_SIGN_IN ?? '').trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(raw)) return true;
  if (['false', '0', 'no', 'off'].includes(raw)) return false;
  return !env.DEV && env.MODE !== 'test';
}

/* ------------------------------------------------------------------ */
/* Record store seal (R09)                                             */
/* ------------------------------------------------------------------ */

export interface StoreSeal {
  /** Seal of the exact payload the app last wrote. */
  seal: string;
  /** How many audit entries that payload held. The trail only ever grows. */
  auditCount: number;
}

export function sealStore(storage: WriteStorage | undefined, payload: string, auditCount: number, pack: DemoPackId = activeDemoPackId()): void {
  try {
    storage?.setItem(storeSealKeyOf(pack), JSON.stringify({ seal: sealOf(payload), auditCount } satisfies StoreSeal));
  } catch {
    /* quota exceeded or storage unavailable */
  }
}

export type StoreIntegrity = 'intact' | 'edited' | 'wiped' | 'unsealed';

/**
 * Whether the saved record store is the one the app last wrote. `edited`: the payload
 * changed outside the app. `wiped`: the store or its audit trail is gone or shorter than
 * the app left it. `unsealed`: a payload with no seal, written by something else (an
 * older build, or a hand edit that also removed the seal).
 */
export function storeIntegrity(
  payload: string | null,
  auditCount: number,
  seal: string | null,
): StoreIntegrity {
  let parsed: Partial<StoreSeal> | null = null;
  try {
    parsed = seal ? (JSON.parse(seal) as Partial<StoreSeal>) : null;
  } catch {
    return 'edited';
  }
  if (!parsed) return payload ? 'unsealed' : 'intact';
  const sealedCount = typeof parsed.auditCount === 'number' ? parsed.auditCount : 0;
  if (!payload) return sealedCount > 0 ? 'wiped' : 'intact';
  if (auditCount < sealedCount) return 'wiped';
  return parsed.seal === sealOf(payload) ? 'intact' : 'edited';
}

/** The warning each finding shows, in plain words. */
export const STORE_INTEGRITY_WARNING: Record<Exclude<StoreIntegrity, 'intact'>, string> = {
  edited:
    'Saved records were changed outside the app. Statuses and the audit trail on this device may not be what people did here.',
  wiped:
    'The audit trail on this device is shorter than the app left it: entries were removed outside the app.',
  unsealed:
    'Saved records on this device were not written by this app, so statuses and the audit trail cannot be trusted.',
};
