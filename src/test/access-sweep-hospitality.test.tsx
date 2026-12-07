import { focusBrandId } from '@/data/enterprise/access';
import { getPackDB } from '@/data/seed';

import { isolationSweep, regionSweep } from './sweep/isolation';

/* The user's company: brand and region isolation on its own data, under its own clock. */
isolationSweep('hospitality', () => ({ db: getPackDB('hospitality'), brandId: focusBrandId('hospitality') }));
regionSweep('hospitality');
