/**
 * GS1 trade item numbers (GTIN-8, GTIN-12/UPC-A, GTIN-13/EAN, GTIN-14) and their check digit.
 * The check digit is the last digit: weights 3 and 1 alternate from the right of the rest.
 */

export const GTIN_LENGTHS: readonly number[] = [8, 12, 13, 14];

/** The digits as typed, without the spaces or hyphens a barcode label prints between groups. */
export const normalizeGtin = (text: string): string => text.replace(/[\s-]/g, '');

/** The check digit for the digits before it. */
export function gtinCheckDigit(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i += 1) {
    const digit = Number(body[body.length - 1 - i]);
    sum += digit * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

/** Why this GTIN cannot be saved, or null when it is a well-formed GTIN-8, 12, 13 or 14. */
export function gtinProblem(text: string): string | null {
  const gtin = normalizeGtin(text);
  if (!/^\d+$/.test(gtin) || !GTIN_LENGTHS.includes(gtin.length)) {
    return 'Enter a GTIN of 8, 12, 13 or 14 digits.';
  }
  const expected = gtinCheckDigit(gtin.slice(0, -1));
  if (Number(gtin[gtin.length - 1]) !== expected) {
    return `This GTIN's check digit is wrong: a GTIN starting ${gtin.slice(0, -1)} ends in ${expected}.`;
  }
  return null;
}

export const isValidGtin = (text: string): boolean => gtinProblem(text) === null;
