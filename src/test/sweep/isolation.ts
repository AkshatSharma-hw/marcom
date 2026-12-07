/** Shared body of the per-pack SC-04 sweep. See harness.tsx. */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AppRole, SeedDB } from '@/data/types';
import type { DemoPackId } from '@/lib/demoPack';
import { findLeaks, installDomStubs, loadApp, mountRoute, type Offence } from './harness';
import { LIST_ROUTES, detailRoutes } from './routes';

/**
 * Route and tab, with the reason. Anything here is in the module's report, so it stays
 * short. The rulebook's legal library quotes trademark and safety clauses verbatim, and
 * its verdict tab quotes the clause to paste. SC-04 names legal boilerplate as shared by
 * all brands, and legal text may not be reworded.
 */
export const SWEEP_EXEMPTIONS: readonly { route: string; tab: string; reason: string }[] = [
  { route: '/rulebook', tab: 'Legal library', reason: 'Verbatim legal boilerplate, shared by all brands under SC-04.' },
  { route: '/rulebook', tab: 'Validation verdict', reason: 'Quotes the same clause verbatim as the fix to paste.' },
];

const exempt = (route: string, tab: string): boolean =>
  SWEEP_EXEMPTIONS.some((e) => e.route === route && e.tab === tab);

export function isolationSweep(pack: DemoPackId, seedOf: () => { db: SeedDB; brandId: string }): void {
  const { db: packDb, brandId: focus } = seedOf();
  const { held, unheld } = detailRoutes(packDb, focus);
  const routes = [...LIST_ROUTES, ...held, ...unheld];
  describe(`SC-04 route sweep, one-brand user, ${pack} pack`, () => {
    let app: Awaited<ReturnType<typeof loadApp>>;
    let forbidden: string[] = [];
    let allowed: string[] = [];

    beforeAll(async () => {
      installDomStubs();
      app = await loadApp(pack);
      const db = app.seed.getPackDB(pack);
      const brandId = app.access.focusBrandId(pack);
      const others = db.brands.filter((b) => b.id !== brandId);
      const theirCampaigns = db.campaigns.filter((c) => c.brandId !== brandId);
      const theirProducts = app.enterprise.getEnterpriseDB(pack).products.filter((p) => p.brandId !== brandId);
      forbidden = [
        ...others.map((b) => b.name),
        ...others.map((b) => b.id),
        ...theirCampaigns.map((c) => c.name),
        ...theirCampaigns.map((c) => c.id),
        ...theirProducts.map((p) => p.name),
      ];
      const mine = db.brands.find((b) => b.id === brandId)?.name ?? '';
      const myCampaigns = db.campaigns.filter((c) => c.brandId === brandId).map((c) => c.name);
      allowed = [db.org.name, mine, ...myCampaigns, ...db.brands.filter((b) => db.org.name.includes(b.name)).map((b) => b.name)];
    }, 60_000);

    afterAll(() => {
      localStorage.clear();
    });

    it.each(routes.map((route) => [route]))('%s', async (route) => {
      localStorage.clear();
      localStorage.setItem('marcomm-role', 'Brand Manager');
      localStorage.setItem('marcomm-user', app.users.overlayIdOf('oneBrand'));
      if (!app.rbac.canReachPath('Brand Manager', route)) return;
      const { texts, crashed } = await mountRoute(app.App, route);
      /* A not-found page may repeat the id the person typed, and that is no leak. */
      const typed = route.split('/').pop() ?? '';
      const offences: Offence[] = texts
        .filter(({ tab }) => !exempt(route, tab))
        .flatMap(({ tab, text }) => findLeaks(text, forbidden, [...allowed, typed]).map((leak) => ({ route, tab, ...leak })));
      expect(crashed).toBe(false);
      expect(offences).toEqual([]);
    }, 45_000);
  });
}

/** FR-X4.03 and FR-X4.06. The single-region user sees no campaign that runs elsewhere. */
export function regionSweep(pack: DemoPackId): void {
  describe(`region sweep, single-region user, ${pack} pack`, () => {
    let app: Awaited<ReturnType<typeof loadApp>>;
    let forbidden: string[] = [];
    let allowed: string[] = [];

    beforeAll(async () => {
      installDomStubs();
      app = await loadApp(pack);
      const db = app.seed.getPackDB(pack);
      const regionId = app.access.focusRegionId(pack);
      const elsewhere = db.campaigns.filter((c) => !c.regionIds.includes(regionId));
      const otherRegions = db.regions.filter((r) => r.id !== regionId);
      forbidden = [...elsewhere.map((c) => c.name), ...elsewhere.map((c) => c.id), ...otherRegions.map((r) => r.id)];
      allowed = [db.org.name, ...db.campaigns.filter((c) => c.regionIds.includes(regionId)).map((c) => c.name)];
    }, 60_000);

    afterAll(() => {
      localStorage.clear();
    });

    it.each(LIST_ROUTES.map((route) => [route]))('%s', async (route) => {
      localStorage.clear();
      localStorage.setItem('marcomm-role', 'Regional Marketing Lead');
      if (!app.rbac.canReachPath('Regional Marketing Lead', route)) return;
      const { texts, crashed } = await mountRoute(app.App, route);
      const offences = texts.flatMap(({ tab, text }) => findLeaks(text, forbidden, allowed).map((leak) => ({ route, tab, ...leak })));
      expect(crashed).toBe(false);
      expect(offences).toEqual([]);
    }, 45_000);
  });
}

/**
 * The same routes for every role: nothing may throw. Agency and on-ground roles find no
 * stakeholder in the packs and the page must cope, so this is where a role gets proved.
 */
export function roleSweep(pack: DemoPackId, roles: readonly AppRole[], openTabs: boolean): void {
  describe(`every route renders, ${pack} pack`, () => {
    let app: Awaited<ReturnType<typeof loadApp>>;

    beforeAll(async () => {
      installDomStubs();
      app = await loadApp(pack);
    }, 60_000);

    afterAll(() => {
      localStorage.clear();
    });

    describe.each(roles.map((role) => [role]))('%s', (role) => {
      it.each(LIST_ROUTES.map((route) => [route]))('%s', async (route) => {
        localStorage.clear();
        localStorage.setItem('marcomm-role', role);
        if (!app.rbac.canReachPath(role, route)) return;
        const { crashed } = await mountRoute(app.App, route, openTabs);
        expect(crashed).toBe(false);
      }, 45_000);
    });
  });
}
