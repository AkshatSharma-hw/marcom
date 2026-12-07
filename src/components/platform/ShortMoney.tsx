/**
 * A headline amount in its short form, with the exact figure on hover.
 *
 * The platform's tiles show large money short ("$71.23M", "$260.8K"). The
 * exact amount is one hover away and is always printed in full in the table or
 * breakdown under the tile, so nothing is lost by shortening the headline.
 */

import { fmtCurrency, fmtCurrencyShort } from "@/lib/format";

export function ShortMoney({ value }: { value: number }) {
  const exact = fmtCurrency(value);
  const short = fmtCurrencyShort(value);
  if (short === exact) return <>{exact}</>;
  return <span title={exact}>{short}</span>;
}
