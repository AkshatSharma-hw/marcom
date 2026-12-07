/**
 * PLAN-007. "New trade request" for the trade roles: retailer, mechanic, dates and trade
 * spend. It is an intake request like any other (same validation, same lead review, same
 * CMO decision), built from the four trade fields and a goal, so it enters the one chain.
 *
 * **Assumptions** (the data set has no trade request form): the mechanics offered are the
 * ones the trade promotions in the data use; the request goes on the in-store and trade
 * events channel (CHN-006, kind "event") and as output type "Promotion"; it targets every
 * persona of its brand, since a trade promotion reaches the brand's shoppers at the shelf.
 */

import type { CustomerPersona } from '@/data/types';
import { emptyIntakeForm, personasForBrands, type IntakeForm, type TradeTerms } from './planning';

export { TRADE_REQUEST_ROLES } from './planning';
import { shortWindow } from './storePromotion';
import type { StoreRecord } from './stores';


/** The mechanics the data set's trade promotions run. */
export const TRADE_MECHANICS: readonly string[] = ['Multi-buy', 'Price-off', 'Gift with purchase', 'In-store sampling', 'Display'];

export const TRADE_CHANNEL_KIND = 'event';
export const TRADE_OUTPUT_TYPE = 'Promotion';

export interface TradeRequestInput {
  brandId: string;
  retailerId: string;
  mechanic: string;
  start: string;
  end: string;
  /** Trade spend, held in USD. */
  tradeSpend: number;
  goalId: string;
}

export const emptyTradeRequest = (brandId = ''): TradeRequestInput => ({
  brandId, retailerId: '', mechanic: '', start: '', end: '', tradeSpend: 0, goalId: '',
});

export type TradeRequestErrors = Partial<Record<keyof TradeRequestInput, string>>;

/** What the trade fields need before the request goes in. The intake rules check the rest. */
export function tradeRequestErrors(input: TradeRequestInput, today: string): TradeRequestErrors {
  const errors: TradeRequestErrors = {};
  if (!input.brandId) errors.brandId = 'Choose a brand.';
  if (!input.retailerId) errors.retailerId = 'Choose a retailer.';
  if (!input.mechanic) errors.mechanic = 'Choose a mechanic.';
  if (!input.start) errors.start = 'Give a start date.';
  else if (input.start < today) errors.start = 'The promotion cannot start in the past.';
  if (!input.end) errors.end = 'Give an end date.';
  else if (input.start && input.end < input.start) errors.end = 'The promotion ends before it starts.';
  if (!(input.tradeSpend > 0)) errors.tradeSpend = 'Enter the trade spend.';
  if (!input.goalId) errors.goalId = 'Choose a goal.';
  return errors;
}

/** The intake form a trade request stands for, named "Sparkle Dish Multi-buy at Bazaar Square, Dec 1-21". */
export function tradeIntakeForm(
  input: TradeRequestInput,
  ctx: {
    requesterId: string;
    retailers: readonly StoreRecord[];
    brandName: (id: string) => string;
    focusAreaOfGoal: (goalId: string) => string;
    personas: readonly Pick<CustomerPersona, 'id' | 'servesBrandIds'>[];
    regionId?: string;
  },
): { form: IntakeForm; trade: TradeTerms; storeId: string } {
  const retailer = ctx.retailers.find((r) => r.id === input.retailerId);
  const name = `${ctx.brandName(input.brandId)} ${input.mechanic} at ${retailer?.name ?? input.retailerId}, ${shortWindow(input.start, input.end)}`;
  const form: IntakeForm = {
    ...emptyIntakeForm(ctx.requesterId, input.brandId),
    name,
    goalId: input.goalId,
    focusAreaId: ctx.focusAreaOfGoal(input.goalId),
    outputType: TRADE_OUTPUT_TYPE,
    channelKind: TRADE_CHANNEL_KIND,
    requestedBudget: input.tradeSpend,
    requiredBy: input.start,
    personaIds: personasForBrands(ctx.personas, [input.brandId]).map((p) => p.id),
    ...(ctx.regionId ?? retailer?.regionId ? { regionId: ctx.regionId ?? retailer?.regionId } : {}),
  };
  const trade: TradeTerms = { retailerId: input.retailerId, retailer: retailer?.name ?? input.retailerId, mechanic: input.mechanic, start: input.start, end: input.end };
  return { form, trade, storeId: input.retailerId };
}
