/** Every list route the nav knows. Detail routes are added per pack by the sweep. */
export const LIST_ROUTES: readonly string[] = [
  '/dashboard','/lifecycle','/strategy','/planning','/research','/accounts','/listening','/agents','/ideas','/campaigns',
  '/execution','/adtech','/social','/commerce','/attribution','/personalization','/communications','/internal','/calendar',
  '/events','/content','/assets','/approvals','/performance','/scorecard','/experiments','/programs','/learning','/reports',
  '/budget','/finance','/approval-governance','/ai-context','/access','/people','/journeys','/channels','/orchestration',
  '/connectors','/creative','/dxp','/dam','/localization','/audiences','/customers','/automation','/privacy','/integrations',
  '/market','/stp','/personas','/architecture','/guardrails','/pr','/agencies','/rulebook','/governance','/admin','/graph',
  '/company-data',
];

/** Detail routes for records the one-brand user holds, and for records it does not. */
export function detailRoutes(db: import('@/data/types').SeedDB, brandId: string): { held: string[]; unheld: string[] } {
  const mine = db.campaigns.filter((c) => c.brandId === brandId);
  const theirs = db.campaigns.filter((c) => c.brandId !== brandId);
  const myContent = db.contents.find((c) => c.brandId === brandId);
  const theirContent = db.contents.find((c) => c.brandId !== brandId && c.campaignId);
  const myAsset = db.assets.find((a) => a.brandId === brandId);
  const myIdea = db.ideas.find((i) => i.brandId === brandId);
  const theirIdea = db.ideas.find((i) => i.brandId !== brandId);
  const event = (ids: Set<string>) => db.events.find((e) => e.campaignId && ids.has(e.campaignId));
  const held = [
    mine[0] && `/campaigns/${mine[0].id}`,
    myContent && `/content/${myContent.id}`,
    myAsset && `/assets/${myAsset.id}`,
    myIdea && `/ideas/${myIdea.id}`,
    event(new Set(mine.map((c) => c.id))) && `/events/${event(new Set(mine.map((c) => c.id)))?.id}`,
  ];
  const unheld = [
    theirs[0] && `/campaigns/${theirs[0].id}`,
    theirContent && `/content/${theirContent.id}`,
    theirIdea && `/ideas/${theirIdea.id}`,
    event(new Set(theirs.map((c) => c.id))) && `/events/${event(new Set(theirs.map((c) => c.id)))?.id}`,
  ];
  return { held: held.filter(Boolean) as string[], unheld: unheld.filter(Boolean) as string[] };
}
