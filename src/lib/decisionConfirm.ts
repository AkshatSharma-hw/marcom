/**
 * XC-004. The one rule for a decision or a destructive action: it is confirmed in a
 * dialog that names the object and the consequence, and an action that ends, reverses
 * or stops someone's work carries a reason of at least `MIN_REASON_LENGTH` characters.
 * The reason is stored on the record and quoted in its notice (XC-001).
 */

export const MIN_REASON_LENGTH = 10;

/** Verbs that end, reverse or stop someone's work, so they need a reason. */
export const REASON_REQUIRED_VERBS = [
  'Reject', 'Send back', 'Request changes', 'Pause', 'Remove', 'Archive', 'Withdraw', 'Return',
] as const;

export const needsReason = (verb: string): boolean =>
  REASON_REQUIRED_VERBS.some((v) => verb.toLowerCase().startsWith(v.toLowerCase()));

/** Why a reason cannot be accepted, or null. An optional note is never refused. */
export function reasonProblem(reason: string, required: boolean): string | null {
  if (!required) return null;
  const text = reason.trim();
  if (text === '') return 'Give a reason. It is kept on the record and sent to the person affected.';
  if (text.length < MIN_REASON_LENGTH) return `Give a reason of at least ${MIN_REASON_LENGTH} characters.`;
  return null;
}

/** "Reject ARQ-003?" — the dialog title pattern. */
export const confirmTitle = (verb: string, object: string): string => `${verb} ${object}?`;
