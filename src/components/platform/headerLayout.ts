/**
 * The title block of a card header that also carries a right-hand slot: a count
 * chip, a data-source label, a button.
 *
 * It takes whatever room the slot leaves and can be squeezed down to nine rem.
 * Past that the header wraps and the slot drops under the title, so a long
 * label can never push the header out of its card. The header itself needs
 * `flex flex-wrap`, and the slot `max-w-full`.
 */
export const HEADER_TITLE = "min-w-[9rem] flex-1 basis-0";
