import { NEW_ORG_ROLES } from '@/lib/orgRoles';

import { orgRoleSweep } from './sweep/orgRoles';

/* The retail and brand functions, every tab. Their other half is in the -b file. */
orgRoleSweep('default', NEW_ORG_ROLES.slice(0, 18), true);
