/**
 * The roles the organizational structure adds, on every route each can reach. A role is
 * default deny, so this also proves a role's menu and its pages agree: a route it reaches
 * opens, it reaches no refusal, a role without export finds no export button there, and
 * no page names a brand, campaign, product or region outside the role's scope.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AppRole } from '@/data/types';
import type { DemoPackId } from '@/lib/demoPack';
import { fmtCurrency } from '@/lib/format';
import { budgetHiddenFrom } from '@/lib/orgRoles';
import { canSeeMediaMoney } from '@/lib/budgetAccess';
import { findLeaks, installDomStubs, loadApp, mountRoute } from './harness';
import { LIST_ROUTES } from './routes';

type App = Awaited<ReturnType<typeof loadApp>>;

/**
 * Route and tab, with the reason. A retirement names the campaigns waiting on it by id,
 * and a region-limited reader holds the brand, so it reads that id and never the name.
 */
const ORG_SWEEP_EXEMPTIONS: readonly { route: string; tab: RegExp; reason: string }[] = [
  { route: '/dam', tab: /^Retirement/, reason: 'A held brand\'s campaign id, on a record the reader may act on.' },
];

const exempt = (route: string, tab: string): boolean => ORG_SWEEP_EXEMPTIONS.some((e) => e.route === route && e.tab.test(tab));

/** A money figure named as spend. The other half of the check is each campaign's budget. */
const SPEND_FIGURE = /[$€£¥][0-9][0-9,.]*[KMB]?\s*(?:spend|committed)/i;

/**
 * The document keeps budget actuals and committed spend from store and specialist roles.
 * Market size, pipeline and sales are not budget, so this looks for budget figures rather
 * than for every amount.
 */
function budgetFiguresIn(app: App, pack: DemoPackId, text: string, spendAllowed = false): string[] {
  const budgets = app.seed.getPackDB(pack).campaigns.map((c) => fmtCurrency(c.budgetAllocation));
  return [...new Set(budgets.filter((figure) => text.includes(figure))), ...(spendAllowed ? [] : text.match(SPEND_FIGURE) ?? [])];
}

/**
 * ADT-006, PERF-002: the Media Buyer and the Performance Marketing Analyst read media money
 * (line budgets, caps, delivered spend) on the media pages. Campaign and plan budgets stay
 * hidden from them there too, so only the spend half of the check is lifted.
 */
const MEDIA_MONEY_ROUTES: readonly string[] = ['/adtech', '/attribution', '/performance'];

/** What a role's scope leaves out, and the names that may contain those words. */
function namesOutside(app: App, pack: DemoPackId, role: AppRole): { forbidden: string[]; allowed: string[] } {
  const db = app.seed.getPackDB(pack);
  const person = app.users.identityOf(role, null, pack);
  const held = app.access.seededHeldScope(person?.id ?? '', pack);
  const holdsBrand = (id: string) => held.brandIds === null || held.brandIds.includes(id);
  const holdsRegion = (ids: readonly string[]) => held.regionIds === null || ids.some((id) => held.regionIds?.includes(id));
  const inScope = (c: (typeof db.campaigns)[number]) => holdsBrand(c.brandId) && holdsRegion(c.regionIds);
  const hiddenBrands = db.brands.filter((b) => !holdsBrand(b.id));
  const hiddenCampaigns = db.campaigns.filter((c) => !inScope(c));
  const hiddenRegions = db.regions.filter((r) => !holdsRegion([r.id]));
  const hiddenProducts = app.enterprise.getEnterpriseDB(pack).products.filter((p) => !holdsBrand(p.brandId));
  return {
    forbidden: [
      ...hiddenBrands.flatMap((b) => [b.name, b.id]),
      ...hiddenCampaigns.flatMap((c) => [c.name, c.id]),
      ...hiddenRegions.map((r) => r.id),
      ...hiddenProducts.map((p) => p.name),
    ],
    allowed: [
      db.org.name,
      ...db.brands.filter((b) => holdsBrand(b.id) || db.org.name.includes(b.name)).map((b) => b.name),
      ...db.campaigns.filter(inScope).map((c) => c.name),
    ],
  };
}

export function orgRoleSweep(pack: DemoPackId, roles: readonly AppRole[], openTabs: boolean): void {
  describe(`every route a structure role reaches, ${pack} pack`, () => {
    let app: App;

    beforeAll(async () => {
      installDomStubs();
      app = await loadApp(pack);
    }, 60_000);

    afterAll(() => {
      localStorage.clear();
    });

    describe.each(roles.map((role) => [role]))('%s', (role) => {
      it.each(LIST_ROUTES.map((route) => [route]))('%s', async (route) => {
        if (!app.rbac.canReachPath(role, route)) return;
        localStorage.clear();
        localStorage.setItem('marcomm-role', role);
        const navKey = app.rbac.navKeyOfPath(route);
        const { crashed, texts, exportButtons } = await mountRoute(app.App, route, openTabs);
        expect(crashed).toBe(false);
        expect(texts[0].text).not.toContain('This area is restricted');
        if (navKey && !app.rbac.canDo(role, navKey, 'export')) expect(exportButtons).toEqual([]);
        const { forbidden, allowed } = namesOutside(app, pack, role);
        const shown = texts.filter(({ tab }) => !exempt(route, tab));
        expect(shown.flatMap(({ tab, text }) => findLeaks(text, forbidden, allowed).map((leak) => ({ tab, ...leak })))).toEqual([]);
        if (budgetHiddenFrom(role)) {
          const spendAllowed = MEDIA_MONEY_ROUTES.includes(route) && canSeeMediaMoney(role);
          expect(texts.flatMap(({ tab, text }) => budgetFiguresIn(app, pack, text, spendAllowed).map((figure) => ({ tab, figure })))).toEqual([]);
        }
      }, 45_000);
    });
  });
}
