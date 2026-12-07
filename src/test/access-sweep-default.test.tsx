import { focusBrandId } from '@/data/enterprise/access';
import { getPackDB } from '@/data/seed';

import { isolationSweep, regionSweep } from './sweep/isolation';

isolationSweep('default', () => ({ db: getPackDB('default'), brandId: focusBrandId('default') }));
regionSweep('default');
