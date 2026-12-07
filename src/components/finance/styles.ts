/** Class names the budget governance tabs share, so every tab draws a header and a grid the same way. */

/** Card header laid out as title and description on the left, a chip or an action on the right. */
export const CARD_HEAD = "flex flex-row items-start justify-between gap-3 space-y-0";

/** The platform grid header: a light grey row in small grey text. */
export const GRID_HEAD = "bg-muted/50 hover:bg-muted/50 [&>th]:h-9 [&>th]:text-xs";

/** A row's trailing "open the record" button. */
export const ROW_OPEN =
  "inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
