import { describe, it } from 'vitest';

import type { DemoPackId } from '@/lib/demoPack';
import { isNewOrgRole } from '@/lib/orgRoles';
import { APP_ROLES } from '@/lib/rbac';

import { roleSweep } from './sweep/isolation';

/**
 * Every role on another pack, first tab only. Opt-in, because one pack adds about seven
 * minutes to the suite and the default-pack sweep already opens every tab for every role:
 *
 *   SWEEP_PACK=cloud npx vitest run src/test/access-sweep-roles-packs
 *
 * The organizational structure's roles open on every pack in access-sweep-org-roles-packs,
 * which runs in the suite. Holding all 54 roles in one file ran a worker out of memory.
 */
const pack = process.env.SWEEP_PACK as DemoPackId | undefined;

if (pack) roleSweep(pack, APP_ROLES.filter((role) => !isNewOrgRole(role)), false);
else describe.skip('every role on another pack', () => it('needs SWEEP_PACK', () => undefined));
