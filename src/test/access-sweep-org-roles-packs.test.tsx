import type { DemoPackId } from '@/lib/demoPack';
import { NEW_ORG_ROLES } from '@/lib/orgRoles';

import { orgRoleSweep } from './sweep/orgRoles';

/* The packs differ in names and counts, so every structure role opens on each, first tab only. */
const OTHER_PACKS: readonly DemoPackId[] = ['renewable', 'cloud', 'lifesciences'];

for (const pack of OTHER_PACKS) orgRoleSweep(pack, NEW_ORG_ROLES, false);
