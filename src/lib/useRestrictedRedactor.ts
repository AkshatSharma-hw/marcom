/**
 * The redactor for whoever is signed in.
 *
 * A component that prints text it did not assemble (a blocker reason, an audit
 * detail, a notification) wraps it in this before it reaches the page. See
 * `restricted.ts` for the rule.
 *
 * The names to mask come from the two whole collections, not from the scoped
 * view pages read. Assembled text can name a record outside the reader's
 * scope, which is exactly the record they must not see named, and the scoped
 * view would not know its name. Nothing read here is shown: it is only the
 * list of what to take out.
 */

import { useMemo } from 'react';

import { getSeedDB } from '@/data/seed';
import type { Communication, CrisisIncident } from '@/data/types';
import { useRole } from '@/lib/rbac';
import { useCollection } from '@/store/DataStore';

import { restrictedRedactor } from './restricted';

export function useRestrictedRedactor(): (text: string) => string {
  const { role, userId } = useRole();
  const communications = useCollection<Communication>('communications', getSeedDB().communications).records;
  const crisisIncidents = useCollection<CrisisIncident>('crisisIncidents', getSeedDB().crisisIncidents).records;
  return useMemo(
    () => restrictedRedactor({ communications, crisisIncidents }, role, userId),
    [communications, crisisIncidents, role, userId],
  );
}
