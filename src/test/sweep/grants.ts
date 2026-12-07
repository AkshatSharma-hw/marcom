/**
 * For a test about a module rather than about isolation. Its actor works across brands,
 * which since SC-04 needs a grant saying so, in the same store the app reads.
 */

import { ACCESS_COLLECTIONS, seedGrants } from '@/data/enterprise/access';
import { identityOf } from '@/data/enterprise/accessUsers';
import type { AppRole } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';

export function holdEveryBrand(role: AppRole): void {
  const key = `marcomm-store:${activeDemoPackId()}`;
  const stored = JSON.parse(localStorage.getItem(key) ?? 'null') ?? { __v: 'v1', data: {}, audit: [] };
  const grant = { id: 'GRT-TEST', userId: identityOf(role)?.id, level: 'Enterprise', scopeId: '', status: 'Active', source: 'Demo overlay' };
  stored.data[ACCESS_COLLECTIONS.grants] = [...seedGrants(), grant];
  localStorage.setItem(key, JSON.stringify(stored));
}
