import { focusBrandId } from '@/data/enterprise/access';
import { getPackDB } from '@/data/seed';

import { isolationSweep, regionSweep } from './sweep/isolation';

isolationSweep('cloud', () => ({ db: getPackDB('cloud'), brandId: focusBrandId('cloud') }));
regionSweep('cloud');
