/** Radix selects cannot carry an empty value, so "none" stands in for it. */
export const NONE = "none";
export const fromPick = (value: string): string => (value === NONE ? "" : value);
export const toPick = (value: string): string => value || NONE;
