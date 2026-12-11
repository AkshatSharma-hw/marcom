/**
 * CPG pack: search data for Meridian's brand sites (DXP-007, WF-008).
 *
 * Shaped like a Search Console export joined to a rank tracker, for the 28 days to the demo
 * date (Oct 4 to Oct 31, 2026): clicks, impressions and average position per page, and the
 * tracked queries behind share of search and keywords in the top 10. Simulated: no search
 * connector exists, so every tile built from it says so in its source line.
 *
 * Competitor brands are fictional, as are the volumes.
 */

import { BW, GP, HT, SD, SH } from './base';

/** One page on a brand site over the window. `entryId` links a page to its headless entry, where it has one. */
export interface SearchPageRow {
  brandId: string;
  path: string;
  entryId?: string;
  clicks: number;
  impressions: number;
  /** Average position in organic results, 1 is the top. */
  avgPosition: number;
}

/**
 * One tracked query. A branded query names a brand: ours (`competitor` empty) or a rival in
 * the same category, which share of search divides by. An unbranded query is a category
 * keyword the brand's pages rank for; `avgPosition` 0 means not ranked in the top 100.
 */
export interface SearchQueryRow {
  brandId: string;
  query: string;
  branded: boolean;
  competitor?: string;
  /** Monthly searches in the brand's markets. */
  searches: number;
  avgPosition: number;
}

export const SEARCH_WINDOW_DAYS = 28;
export const SEARCH_SOURCE_LABEL = 'Search Console and rank tracker export (simulated), Oct 4 to Oct 31, 2026';

export const searchPages: SearchPageRow[] = [
  { brandId: SD, path: '/', clicks: 4_120, impressions: 61_300, avgPosition: 3.1 },
  { brandId: SD, path: '/products/sparkle-dish-750ml', clicks: 2_640, impressions: 38_900, avgPosition: 4.2 },
  { brandId: SD, path: '/offers/multi-buy-season', entryId: 'CNT-001', clicks: 1_870, impressions: 29_400, avgPosition: 5.6 },
  { brandId: SD, path: '/recipes/festive-recipes', entryId: 'CNT-002', clicks: 960, impressions: 22_100, avgPosition: 8.9 },
  { brandId: GP, path: '/', clicks: 3_310, impressions: 47_800, avgPosition: 3.8 },
  { brandId: GP, path: '/serum-launch', entryId: 'CNT-003', clicks: 1_240, impressions: 31_500, avgPosition: 9.4 },
  { brandId: GP, path: '/products/daily-cream-50g', clicks: 1_580, impressions: 24_700, avgPosition: 6.3 },
  { brandId: HT, path: '/', clicks: 2_870, impressions: 40_200, avgPosition: 2.9 },
  { brandId: HT, path: '/zero-added-sugar', entryId: 'CNT-009', clicks: 2_210, impressions: 35_600, avgPosition: 4.7 },
  { brandId: HT, path: '/club-packs', entryId: 'CNT-005', clicks: 730, impressions: 12_900, avgPosition: 11.2 },
  { brandId: BW, path: '/', clicks: 2_050, impressions: 33_400, avgPosition: 4.4 },
  { brandId: BW, path: '/products/brightwash-1-5l', clicks: 1_120, impressions: 19_800, avgPosition: 7.8 },
  { brandId: SH, path: '/', clicks: 3_560, impressions: 52_700, avgPosition: 3.3 },
  { brandId: SH, path: '/repair-routine', entryId: 'CNT-012', clicks: 2_090, impressions: 34_100, avgPosition: 5.1 },
  { brandId: SH, path: '/gift-with-purchase-us', entryId: 'CNT-014', clicks: 1_310, impressions: 21_600, avgPosition: 6.8 },
  { brandId: SH, path: '/salon-partners', clicks: 540, impressions: 14_300, avgPosition: 14.6 },
];

export const searchQueries: SearchQueryRow[] = [
  /* Sparkle Dish: dishwash. */
  { brandId: SD, query: 'sparkle dish', branded: true, searches: 74_000, avgPosition: 1.0 },
  { brandId: SD, query: 'clearwave dish gel', branded: true, competitor: 'ClearWave', searches: 88_000, avgPosition: 0 },
  { brandId: SD, query: 'brisa dishwash', branded: true, competitor: 'Brisa', searches: 41_000, avgPosition: 0 },
  { brandId: SD, query: 'dish wash liquid', branded: false, searches: 210_000, avgPosition: 6.2 },
  { brandId: SD, query: 'best dishwashing liquid', branded: false, searches: 96_000, avgPosition: 8.7 },
  { brandId: SD, query: 'dish soap refill pouch', branded: false, searches: 18_000, avgPosition: 14.3 },
  { brandId: SD, query: 'how to remove grease from pans', branded: false, searches: 52_000, avgPosition: 22.5 },
  /* Glow Pure: skin care. */
  { brandId: GP, query: 'glow pure', branded: true, searches: 39_000, avgPosition: 1.0 },
  { brandId: GP, query: 'lumea skin', branded: true, competitor: 'Lumea', searches: 61_000, avgPosition: 0 },
  { brandId: GP, query: 'lightweight face serum', branded: false, searches: 67_000, avgPosition: 9.1 },
  { brandId: GP, query: 'daily moisturiser cream', branded: false, searches: 120_000, avgPosition: 12.4 },
  /* Hearth Tea: tea. */
  { brandId: HT, query: 'hearth tea', branded: true, searches: 33_000, avgPosition: 1.0 },
  { brandId: HT, query: 'oakfield tea', branded: true, competitor: 'Oakfield', searches: 47_000, avgPosition: 0 },
  { brandId: HT, query: 'zero sugar iced tea', branded: false, searches: 44_000, avgPosition: 4.9 },
  { brandId: HT, query: 'tea bags bulk pack', branded: false, searches: 29_000, avgPosition: 10.6 },
  /* Brightwash: laundry. */
  { brandId: BW, query: 'brightwash', branded: true, searches: 28_000, avgPosition: 1.0 },
  { brandId: BW, query: 'fresca laundry', branded: true, competitor: 'Fresca', searches: 52_000, avgPosition: 0 },
  { brandId: BW, query: 'colour care detergent', branded: false, searches: 38_000, avgPosition: 7.2 },
  { brandId: BW, query: 'big pack washing liquid', branded: false, searches: 21_000, avgPosition: 16.8 },
  /* Silk Hair: hair care. */
  { brandId: SH, query: 'silk hair', branded: true, searches: 58_000, avgPosition: 1.0 },
  { brandId: SH, query: 'velora hair', branded: true, competitor: 'Velora', searches: 70_000, avgPosition: 0 },
  { brandId: SH, query: 'satinique salon', branded: true, competitor: 'Satinique', searches: 36_000, avgPosition: 0 },
  { brandId: SH, query: 'repair shampoo for damaged hair', branded: false, searches: 140_000, avgPosition: 5.4 },
  { brandId: SH, query: 'shampoo and conditioner set', branded: false, searches: 83_000, avgPosition: 9.8 },
  { brandId: SH, query: 'salon hair treatment at home', branded: false, searches: 27_000, avgPosition: 12.1 },
  { brandId: SH, query: 'hair repair routine', branded: false, searches: 31_000, avgPosition: 0 },
];
