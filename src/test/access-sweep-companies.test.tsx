/**
 * Every company the switcher offers, loaded as the app loads it, with every route mounted
 * as the CMO and as three roles of the organizational structure: a VP, the Brand Manager
 * and a store role. A route the role cannot reach is skipped. Each mount must load a page
 * and not crash. It runs against whatever each company's pack is, placeholder or real.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AppRole } from '@/data/types';
import { COMPANY_PACKS, PACK_CLOCKS } from '@/lib/demoPack';
import { installDomStubs, loadApp, mountRoute } from './sweep/harness';
import { LIST_ROUTES, detailRoutes } from './sweep/routes';

type App = Awaited<ReturnType<typeof loadApp>>;

const ROLES: readonly AppRole[] = ['CMO', 'VP of Retail', 'Brand Manager', 'Store Manager'];

for (const pack of COMPANY_PACKS) {
  describe(`the ${pack} company`, () => {
    let app: App;

    beforeAll(async () => {
      installDomStubs();
      localStorage.clear();
      app = await loadApp(pack);
    }, 60_000);

    afterAll(() => {
      localStorage.clear();
    });

    it('runs on its own clock', async () => {
      const { TODAY } = await import('@/data/selectors/campaignSelectors');
      expect(TODAY).toBe(PACK_CLOCKS[pack]);
    });

    /** Mounts one route as one role and says what went wrong, if anything. */
    const open = async (role: AppRole, route: string): Promise<string | null> => {
      localStorage.clear();
      localStorage.setItem('marcomm-role', role);
      const { crashed, texts } = await mountRoute(app.App, route, false);
      const text = texts[0]?.text ?? '';
      if (crashed) return 'crashed';
      if (text.includes('This area is restricted')) return 'refused';
      return text.trim().length === 0 ? 'empty' : null;
    };

    describe.each(ROLES.map((role) => [role]))('%s', (role) => {
      it.each(LIST_ROUTES.map((route) => [route]))('%s', async (route) => {
        if (!app.rbac.canReachPath(role, route)) return;
        expect(await open(role, route)).toBeNull();
      }, 45_000);
    });

    it('opens a record of each kind for the CMO', async () => {
      const db = app.seed.getPackDB(pack);
      const held = db.brands[0] ? detailRoutes(db, db.brands[0].id).held : [];
      const failures: string[] = [];
      for (const route of held) {
        const problem = await open('CMO', route);
        if (problem) failures.push(`${route}: ${problem}`);
      }
      expect(failures).toEqual([]);
    }, 120_000);
  });
}
