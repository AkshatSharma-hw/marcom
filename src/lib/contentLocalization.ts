/**
 * CONT-007: what "Request localization" offers and what it starts from.
 *
 * The targets are the company's market languages: each region's language as its data set
 * gives it (`languageOfRegion`), plus a market's second language (India: Hindi). The item's
 * own locale is left out. A pack whose regions name no language, or a demo pack that is not one
 * of the companies (`useMarkets` false), keeps the platform list.
 */
import { languageOfRegion } from '@/data/enterprise/customerData';
import type { Region } from '@/data/types';
import { DEFAULT_LOCALE, TARGET_LOCALES, localeName } from '@/lib/i18n';

/** Languages a market reads besides its first, by region id. */
const SECOND_LANGUAGES: Readonly<Record<string, readonly string[]>> = {
  'REG-IN': ['hi-IN'],
};

/** The provenance label on a localization version, in place of a prefix in the body. */
export const MACHINE_TRANSCREATION_LABEL = 'Machine transcreation, needs local review';

export function localizationTargets(regions: readonly Pick<Region, 'id'>[], ownLocale?: string, useMarkets = true): string[] {
  const markets: string[] = [];
  for (const region of useMarkets ? regions : []) {
    for (const locale of [languageOfRegion(region.id), ...(SECOND_LANGUAGES[region.id] ?? [])]) {
      if (locale && !markets.includes(locale)) markets.push(locale);
    }
  }
  return (markets.length > 0 ? markets : [...TARGET_LOCALES]).filter((l) => l !== ownLocale);
}

/** "Portuguese (Brazil)" for a market language the app's locale table does not list. */
export function targetLocaleName(locale: string): string {
  const known = localeName(locale);
  if (known !== locale) return known;
  try {
    return new Intl.DisplayNames([DEFAULT_LOCALE], { type: 'language', languageDisplay: 'standard' }).of(locale) ?? locale;
  } catch {
    return locale;
  }
}
