import { NEW_ORG_ROLES } from '@/lib/orgRoles';

import { orgRoleSweep } from './sweep/orgRoles';

/* The rest of the brand function, digital and the specialized functions, every tab. */
orgRoleSweep('default', NEW_ORG_ROLES.slice(18), true);
