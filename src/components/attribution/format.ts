/** Number formats the attribution tabs share. Percentages show one decimal place. */

import { DEFAULT_LOCALE } from "@/lib/i18n";

export const num = (value: number): string => Math.round(value).toLocaleString(DEFAULT_LOCALE);
export const exact = (value: number): string => value.toLocaleString(DEFAULT_LOCALE, { maximumFractionDigits: 2 });
export const pct = (value: number): string => `${value.toFixed(1)}%`;

/**
 * ATTR-006. A set covering the whole brand says so ("Sparkle Dish, all products"); a product
 * set's name already starts with its brand, so the brand is never printed twice.
 */
export function inputSetLabel(set: { brandId: string; productId: string; name: string }, brandName: (id: string) => string): string {
  return set.productId ? set.name : `${brandName(set.brandId)}, all products`;
}
