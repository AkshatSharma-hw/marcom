import { focusBrandId } from '@/data/enterprise/access';
import { getPackDB } from '@/data/seed';

import { isolationSweep, regionSweep } from './sweep/isolation';

isolationSweep('renewable', () => ({ db: getPackDB('renewable'), brandId: focusBrandId('renewable') }));
regionSweep('renewable');
