/**
 * DXP-005. Real web copy for a company's seeded headless entries, keyed by entry id. An
 * entry with no copy here keeps the generated text, so the other demo companies are
 * unchanged. `state` moves a seeded entry so each workflow step has something on first
 * open (Meridian: one entry in review, one draft).
 */

import type { DemoPackId } from '@/lib/demoPack';
import type { EntryState } from './channelCreative';

export interface EntryCopy {
  summary: string;
  body: string;
  /** Emails only. A live email carries its subject so it passes its own Publish check. */
  subject?: string;
  state?: EntryState;
}

const MERIDIAN: Record<string, EntryCopy> = {
  'CNT-001': {
    summary: 'Buy two bottles of Sparkle Dish and get the third half price during multi-buy season.',
    body: 'Stock up for the busy season. Buy any two Sparkle Dish washing-up liquids and get the third half price, while stocks last.',
  },
  'CNT-002': {
    subject: 'Three festive recipes, one sparkling clean-up',
    summary: 'Three festive recipes for the holidays, and a quick clean-up with Sparkle Dish afterwards.',
    body: 'Roast vegetables, a one-tray bake and a winter crumble: three festive recipes for a full table. When the plates are cleared, a few drops of Sparkle Dish lift the grease so the washing-up is done before dessert.',
  },
  'CNT-003': {
    state: 'In review',
    summary: 'Meet the new Glow Pure serum: a lightweight daily serum for a fresh morning routine.',
    body: 'The new Glow Pure serum is a lightweight daily serum that layers under moisturiser. Use two drops each morning after cleansing, then follow with sunscreen.',
  },
  'CNT-004': {
    summary: 'Introduce the new Glow Pure serum to subscribers, with a link to the launch page.',
    body: 'Your morning routine has a new step. The Glow Pure serum is lightweight, layers under moisturiser and takes seconds to apply. See how it fits your routine on the launch page.',
  },
  'CNT-005': {
    subject: 'Your Hearth Tea club pack, for less',
    summary: 'Club members save on the Hearth Tea club pack this month.',
    body: 'As a Hearth Tea club member you get the club pack of 80 tea bags at the member price this month. Your favourite blends, enough for the whole household.',
  },
  'CNT-006': {
    summary: 'An autumn note for club members on the zero added sugar range.',
    body: 'Autumn is here, and so is the Hearth Tea zero added sugar range: the same slow-brewed taste, ready for colder mornings.',
  },
  'CNT-007': {
    summary: 'Share the Hearth Tea club pack: 80 tea bags for the whole household.',
    body: 'One pack, 80 tea bags, every cup the household asks for. Pick up the Hearth Tea club pack in store or online.',
  },
  'CNT-008': {
    summary: 'Brightwash colour care, now in a multi-pack.',
    body: 'Keep colours bright wash after wash. Brightwash colour care now comes in a three-bottle multi-pack.',
  },
  'CNT-009': {
    summary: 'Hearth Tea zero added sugar: slow-brewed iced tea with no added sugar.',
    body: 'Hearth Tea zero added sugar is slow-brewed from black tea leaves and lemon, with no added sugar. Serve it over ice or straight from the fridge.',
  },
  'CNT-010': {
    summary: 'A short social burst for the Hearth Tea zero added sugar range.',
    body: 'Same slow-brewed Hearth Tea, no added sugar. Find it in the chiller aisle this week.',
  },
  'CNT-011': {
    subject: 'Slow-brewed, no added sugar',
    summary: 'Introduce the Hearth Tea zero added sugar range to subscribers.',
    body: 'Meet Hearth Tea zero added sugar: slow-brewed from black tea leaves and lemon, with nothing added. Try it over ice this weekend.',
  },
  'CNT-012': {
    summary: 'The Silk Hair repair routine in three steps: shampoo, mask and leave-in.',
    body: 'Three steps to a repair routine: wash with Silk Hair Repair shampoo, leave the mask on for five minutes, then finish with the leave-in conditioner.',
  },
  'CNT-013': {
    subject: 'Your three-step Silk Hair repair routine',
    summary: 'A three-email series that walks subscribers through the Silk Hair repair routine.',
    body: 'Week one: start with Silk Hair Repair shampoo. Week two: add the five-minute mask. Week three: finish with the leave-in conditioner. Each email links to the routine page.',
  },
  'CNT-014': {
    summary: 'Gift with purchase in the US: a travel-size conditioner with any Silk Hair Repair duo.',
    body: 'Buy any Silk Hair Repair duo this month and get a travel-size conditioner free, while stocks last.',
  },
};

export const WEB_ENTRY_COPY: Partial<Record<DemoPackId, Record<string, EntryCopy>>> = { cpg: MERIDIAN };
