/**
 * `plural` exists because count phrases were written as `${xs.length} things`,
 * which reads "1 communications" on any record that has exactly one — and every
 * demo pack has such records, so it was on screen, not hypothetical.
 */

import { describe, expect, it } from "vitest";
import { fmtCurrency, fmtCurrencyShort, plural } from "@/lib/format";

describe("plural", () => {
  it("uses the singular for exactly one", () => {
    expect(plural(1, "communication")).toBe("1 communication");
    expect(plural(1, "segment")).toBe("1 segment");
  });

  it("uses the plural for zero and for many", () => {
    // Zero takes the plural in English — "0 communications", not "0 communication".
    expect(plural(0, "communication")).toBe("0 communications");
    expect(plural(11, "communication")).toBe("11 communications");
  });

  it("takes an explicit plural for irregular nouns", () => {
    expect(plural(1, "activity", "activities")).toBe("1 activity");
    expect(plural(3, "activity", "activities")).toBe("3 activities");
  });
});

/**
 * The platform's tiles show large money short ("$71.23M", "$260.8K"). The
 * first version of this divided thousands by ten thousand and printed
 * $727,618 as "$72.8K", so the unit and the point where it starts are pinned
 * separately here.
 */
describe("fmtCurrencyShort", () => {
  it("writes millions to two places and thousands to one", () => {
    expect(fmtCurrencyShort(4_150_000)).toBe("$4.15M");
    expect(fmtCurrencyShort(2_493_664)).toBe("$2.49M");
    expect(fmtCurrencyShort(71_230_000)).toBe("$71.23M");
    expect(fmtCurrencyShort(727_618)).toBe("$727.6K");
    expect(fmtCurrencyShort(260_800)).toBe("$260.8K");
    expect(fmtCurrencyShort(79_200)).toBe("$79.2K");
    expect(fmtCurrencyShort(2_000_000_000)).toBe("$2B");
  });

  it("leaves an amount under ten thousand in full", () => {
    expect(fmtCurrencyShort(9_500)).toBe(fmtCurrency(9_500));
    expect(fmtCurrencyShort(0)).toBe("$0");
  });

  it("moves up a unit when rounding fills the one below", () => {
    expect(fmtCurrencyShort(999_960)).toBe("$1M");
    expect(fmtCurrencyShort(999_996_000)).toBe("$1B");
  });

  it("keeps the sign and takes another currency", () => {
    expect(fmtCurrencyShort(-56_120)).toBe("-$56.1K");
    expect(fmtCurrencyShort(-1_250_000)).toBe("-$1.25M");
    expect(fmtCurrencyShort(8_646_931, "EUR")).toBe("€8.65M");
  });
});
