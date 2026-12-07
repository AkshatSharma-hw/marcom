/**
 * CONN-004. A Distributor Account Lead works its distributor's feeds, not media
 * connectors. **Assumption** from the fix list: the role sees distributor feeds only.
 *
 * The feeds are read from the distributor's trade account (ACC-001), which holds the data
 * set's sell-in and the distributor's schemes. Secondary sales (distributor to outlet) are
 * not in the data set: "Distributors have sell-in only, because their outlets are not
 * scanned." So that feed is listed as not connected rather than invented.
 */

import type { Stakeholder } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { getAccountsSeed } from './accounts';

export const DISTRIBUTOR_FEED_ROLE = 'Distributor Account Lead';

export type DistributorFeedStatus = 'Receiving' | 'Proposed' | 'Not connected';

export interface DistributorFeed {
  id: string;
  name: string;
  distributor: string;
  /** What the feed carries, in words. */
  data: string;
  status: DistributorFeedStatus;
  /** The latest figure, or why there is none. */
  latest: string;
}

/** The distributor a lead answers for, read from its title: "Distributor Account Lead, <distributor>". */
export const distributorOfPerson = (person: Pick<Stakeholder, 'name'> | undefined): string | null =>
  person?.name.split(', ').slice(1).join(', ') || null;

const monthLabel = (period: string): string =>
  new Date(`${period}-01T00:00:00Z`).toLocaleDateString(DEFAULT_LOCALE, { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** The feeds of the distributor the person answers for. Empty when it names no distributor account. */
export function distributorFeedsFor(person: Pick<Stakeholder, 'name'> | undefined, pack: DemoPackId = activeDemoPackId()): DistributorFeed[] {
  const name = distributorOfPerson(person);
  if (!name) return [];
  const seed = getAccountsSeed(pack);
  const account = seed.accounts.find((a) => a.name === name);
  const facts = account && seed.trade.find((t) => t.accountId === account.id && t.distributor);
  if (!account || !facts) return [];
  const last = facts.orders[facts.orders.length - 1];
  const schemes = facts.promotions;
  return [
    {
      id: `DFD-${facts.partnerRef}-SELLIN`,
      name: 'Sell-in orders',
      distributor: name,
      data: 'Units and value shipped to the distributor, monthly',
      status: last ? 'Receiving' : 'Not connected',
      latest: last ? `${last.units.toLocaleString(DEFAULT_LOCALE)} units in ${monthLabel(last.period)}` : 'No orders received',
    },
    {
      id: `DFD-${facts.partnerRef}-SECONDARY`,
      name: 'Secondary sales',
      distributor: name,
      data: 'Sales from the distributor to its outlets',
      status: 'Not connected',
      latest: 'Not in the data: the distributor\'s outlets are not scanned',
    },
    {
      id: `DFD-${facts.partnerRef}-SCHEMES`,
      name: 'Scheme claims',
      distributor: name,
      data: 'Claims against the distributor\'s trade schemes',
      status: schemes.length > 0 ? 'Proposed' : 'Not connected',
      latest: schemes.length > 0
        ? `No claims yet: ${schemes.map((s) => `${s.mechanic} (${s.id}, ${s.status.toLowerCase()})`).join('; ')}`
        : 'No scheme on record',
    },
  ];
}
