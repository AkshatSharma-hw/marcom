import { focusBrandId } from '@/data/enterprise/access';
import { getPackDB } from '@/data/seed';

import { isolationSweep, regionSweep } from './sweep/isolation';

isolationSweep('lifesciences', () => ({ db: getPackDB('lifesciences'), brandId: focusBrandId('lifesciences') }));
regionSweep('lifesciences');
