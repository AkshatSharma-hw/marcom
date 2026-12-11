/**
 * EVT-001, EVT-004. Events as the event roles run them: who may create and edit an event,
 * the event's own run of show (an agenda of time slots, each with an owner and a status),
 * and who sees which events.
 *
 * Pure rules and seed only; the page writes through the DataStore, which audits each change.
 */

import type { AppRole, Event, EventStaffer, EventType, Stakeholder } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { withOrgRights } from '@/lib/orgRoles';

export const EVENT_COLLECTIONS = {
  events: 'events',
  runOfShow: 'events.runOfShow',
} as const;

/* ------------------------------------------------------------------ */
/* Who writes events                                                   */
/* ------------------------------------------------------------------ */

/**
 * EVT-001 (**Assumption**, per the fix list). New event and Edit event belong to the event
 * roles: the Event Executive, the Trade Events Manager (Corporate Event Manager) and the
 * Campaign Manager. The structure's two event roles get it from their rights row.
 */
export const EVENT_WRITE_ROLES: readonly AppRole[] = withOrgRights<AppRole>(['Campaign Manager'], 'events', 'C', 'E');

export const canWriteEvents = (role: AppRole): boolean => EVENT_WRITE_ROLES.includes(role);

/**
 * An event role edits an event in its scope: one it can see (the page is already held to its
 * stores and regions) whose linked campaign is on a brand it holds. An event with no campaign
 * has no brand to hold.
 */
export function canEditEvent(
  role: AppRole,
  actor: Pick<Stakeholder, 'brandIds'> | undefined,
  event: Pick<Event, 'campaignId'>,
  campaignBrandId: string | undefined,
): boolean {
  if (!canWriteEvents(role)) return false;
  if (!event.campaignId || !campaignBrandId || !actor) return true;
  return actor.brandIds.includes(campaignBrandId);
}

export const EVENT_READ_ONLY = 'Events are created and edited by the Event Executive, the Trade Events Manager and the Campaign Manager.';

/* ------------------------------------------------------------------ */
/* EVT-004 Who sees which events                                       */
/* ------------------------------------------------------------------ */

/** Field roles see the events they are named on. */
const FIELD_EVENT_ROLES: readonly AppRole[] = ['Field and Store Team'];
/** Sales roles see the trade events held to meet their accounts. */
const SALES_EVENT_ROLES: readonly AppRole[] = ['Sales Executive', 'Account Executive'];

export const isOnEventTeam = (event: Pick<Event, 'ownerStakeholderId' | 'staff'>, personId: string): boolean =>
  personId !== '' && (event.ownerStakeholderId === personId || (event.staff ?? []).some((s) => s.stakeholderId === personId));

/**
 * EVT-004. A field role's list is the events it supports, and a sales role's the trade events
 * with account links ("Where to meet your accounts"). Everyone else keeps the scoped list.
 */
export function eventsForViewer<T extends Pick<Event, 'ownerStakeholderId' | 'staff' | 'accountNames'>>(
  events: readonly T[],
  role: AppRole,
  personId: string,
): T[] {
  if (FIELD_EVENT_ROLES.includes(role)) return events.filter((e) => isOnEventTeam(e, personId));
  if (SALES_EVENT_ROLES.includes(role)) return events.filter((e) => (e.accountNames ?? []).length > 0);
  return [...events];
}

/** "Field and Store Team, India Modern Trade (on-site lead)". */
export const stafferLine = (staffer: EventStaffer, name: (id: string) => string): string =>
  `${name(staffer.stakeholderId)} (${staffer.role.toLowerCase()})`;

/* ------------------------------------------------------------------ */
/* New and edited events                                               */
/* ------------------------------------------------------------------ */

export const EVENT_TYPE_OPTIONS: readonly { value: EventType; label: string }[] = [
  { value: 'activation', label: 'In-store activation' },
  { value: 'sampling', label: 'Sampling' },
  { value: 'tradeshow', label: 'Trade show' },
  { value: 'internal', label: 'Internal' },
  { value: 'launch', label: 'Launch' },
  { value: 'conference', label: 'Conference' },
  { value: 'webinar', label: 'Webinar' },
  { value: 'townhall', label: 'Town hall' },
];

export interface EventDraft {
  name: string;
  eventType: EventType;
  venue: string;
  startDate: string;
  endDate: string;
  regionId: string;
  /** Empty for none. */
  campaignId: string;
  ownerStakeholderId: string;
  /** Empty for none. */
  onSiteLeadId: string;
}

export type EventDraftErrors = Partial<Record<keyof EventDraft, string>>;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function draftFromEvent(event: Event): EventDraft {
  return {
    name: event.name,
    eventType: event.eventType,
    venue: event.venue,
    startDate: event.startDate,
    endDate: event.endDate,
    regionId: event.regionId,
    campaignId: event.campaignId ?? '',
    ownerStakeholderId: event.ownerStakeholderId,
    onSiteLeadId: event.staff?.find((s) => s.role === ON_SITE_LEAD)?.stakeholderId ?? '',
  };
}

export const ON_SITE_LEAD = 'On-site lead';

export function validateEventDraft(draft: EventDraft): EventDraftErrors {
  const errors: EventDraftErrors = {};
  if (!draft.name.trim()) errors.name = 'Name the event.';
  if (!draft.venue.trim()) errors.venue = 'Say where it is held.';
  if (!ISO_DATE.test(draft.startDate)) errors.startDate = 'Enter the first day.';
  if (!ISO_DATE.test(draft.endDate)) errors.endDate = 'Enter the last day.';
  else if (ISO_DATE.test(draft.startDate) && draft.endDate < draft.startDate) errors.endDate = 'The last day cannot be before the first.';
  if (!draft.regionId) errors.regionId = 'Choose the region.';
  if (!draft.ownerStakeholderId) errors.ownerStakeholderId = 'Name the event owner.';
  return errors;
}

/** The record a valid draft saves as. Staff other than the on-site lead stay as they were. */
export function eventFromDraft(draft: EventDraft, id: string, at: string, before?: Event): Event {
  const others = (before?.staff ?? []).filter((s) => s.role !== ON_SITE_LEAD);
  const staff = [...(draft.onSiteLeadId ? [{ stakeholderId: draft.onSiteLeadId, role: ON_SITE_LEAD }] : []), ...others];
  const { campaignId: _campaign, staff: _staff, ...kept } = before ?? ({} as Partial<Event>);
  return {
    ...kept,
    id,
    name: draft.name.trim(),
    eventType: draft.eventType,
    venue: draft.venue.trim(),
    startDate: draft.startDate,
    endDate: draft.endDate,
    regionId: draft.regionId,
    ...(draft.campaignId ? { campaignId: draft.campaignId } : {}),
    ownerStakeholderId: draft.ownerStakeholderId,
    ...(staff.length > 0 ? { staff } : {}),
    createdAt: before?.createdAt ?? at,
    updatedAt: at,
  };
}

/* ------------------------------------------------------------------ */
/* Run of show                                                         */
/* ------------------------------------------------------------------ */

export const SLOT_STATUSES = ['Planned', 'Ready', 'Done'] as const;
export type SlotStatus = (typeof SLOT_STATUSES)[number];

/** EVT-001. One time slot on an event's agenda. */
export interface RunOfShowSlot {
  id: string;
  eventId: string;
  /** ISO date, one of the event's days. */
  date: string;
  /** "10:00", 24-hour. */
  time: string;
  activity: string;
  ownerStakeholderId: string;
  /** Who else works the slot, as written. */
  staff: string;
  vendor: string;
  kit: string;
  venueContact: string;
  /** One item per line. */
  checklist: string[];
  status: SlotStatus;
  createdAt: string;
  updatedAt: string;
}

export interface SlotDraft {
  date: string;
  time: string;
  activity: string;
  ownerStakeholderId: string;
  staff: string;
  vendor: string;
  kit: string;
  venueContact: string;
  checklist: string;
  status: SlotStatus;
}

export type SlotDraftErrors = Partial<Record<keyof SlotDraft, string>>;

export const emptySlotDraft = (event: Pick<Event, 'startDate'>): SlotDraft => ({
  date: event.startDate, time: '', activity: '', ownerStakeholderId: '', staff: '', vendor: '', kit: '', venueContact: '', checklist: '', status: 'Planned',
});

export const draftFromSlot = (slot: RunOfShowSlot): SlotDraft => ({
  date: slot.date, time: slot.time, activity: slot.activity, ownerStakeholderId: slot.ownerStakeholderId, staff: slot.staff,
  vendor: slot.vendor, kit: slot.kit, venueContact: slot.venueContact, checklist: slot.checklist.join('\n'), status: slot.status,
});

export function validateSlotDraft(draft: SlotDraft, event: Pick<Event, 'startDate' | 'endDate'>): SlotDraftErrors {
  const errors: SlotDraftErrors = {};
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.time)) errors.time = 'Enter the start time as HH:MM, for example 10:00.';
  if (!ISO_DATE.test(draft.date) || draft.date < event.startDate || draft.date > event.endDate) errors.date = 'Choose one of the event’s days.';
  if (!draft.activity.trim()) errors.activity = 'Say what happens in this slot.';
  if (!draft.ownerStakeholderId) errors.ownerStakeholderId = 'Name who owns this slot.';
  return errors;
}

export function slotFromDraft(draft: SlotDraft, id: string, eventId: string, at: string, before?: RunOfShowSlot): RunOfShowSlot {
  return {
    id,
    eventId,
    date: draft.date,
    time: draft.time,
    activity: draft.activity.trim(),
    ownerStakeholderId: draft.ownerStakeholderId,
    staff: draft.staff.trim(),
    vendor: draft.vendor.trim(),
    kit: draft.kit.trim(),
    venueContact: draft.venueContact.trim(),
    checklist: draft.checklist.split('\n').map((line) => line.trim()).filter(Boolean),
    status: draft.status,
    createdAt: before?.createdAt ?? at,
    updatedAt: at,
  };
}

/** An event's agenda in running order: day, then time. */
export const agendaOf = (slots: readonly RunOfShowSlot[], eventId: string): RunOfShowSlot[] =>
  slots
    .filter((s) => s.eventId === eventId)
    .sort((a, b) => a.date.localeCompare(b.date, DEFAULT_LOCALE) || a.time.localeCompare(b.time, DEFAULT_LOCALE));

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

const slot = (
  id: string, eventId: string, date: string, time: string, activity: string, owner: string,
  extra: Partial<Pick<RunOfShowSlot, 'staff' | 'vendor' | 'kit' | 'venueContact' | 'checklist' | 'status'>>,
): RunOfShowSlot => ({
  id, eventId, date, time, activity, ownerStakeholderId: owner,
  staff: '', vendor: '', kit: '', venueContact: '', checklist: [], status: 'Planned',
  ...extra,
  createdAt: `${date}T00:00:00Z`, updatedAt: `${date}T00:00:00Z`,
});

/**
 * Meridian's running orders for the events its event team runs. Dates are read from the
 * events themselves, so the agenda sits on the event's own days. Other companies seed none.
 */
export function getRunOfShowSeed(events: readonly Pick<Event, 'id' | 'startDate' | 'endDate'>[], pack: DemoPackId = activeDemoPackId()): RunOfShowSlot[] {
  if (pack !== 'cpg') return [];
  const day = (id: string, last = false) => {
    const event = events.find((e) => e.id === id);
    return event ? (last ? event.endDate : event.startDate) : '';
  };
  const sampling = day('EVT-005');
  const show = day('EVT-003');
  return [
    ...(sampling
      ? [
          slot('ROS-001', 'EVT-005', sampling, '09:00', 'Set up the sampling stands, Mumbai store', 'STK-G05', {
            staff: 'Two promoters per store', kit: 'Sampling stand, 600 shampoo and conditioner sachets, shelf talkers',
            venueContact: 'Store Manager, Bazaar Square account', checklist: ['Stand placed by the hair care aisle', 'Sachets counted in', 'Gifted product disclosure card on the stand'], status: 'Ready',
          }),
          slot('ROS-002', 'EVT-005', sampling, '13:00', 'Midday restock and shelf photo', 'STK-G05', {
            staff: 'Promoters', kit: 'Reserve sachets', checklist: ['Shelf photo sent to the Visual Merchandiser'],
          }),
          slot('ROS-003', 'EVT-005', day('EVT-005', true), '17:00', 'Close down and count the sachets handed out', 'STK-O35', {
            venueContact: 'Store Manager, Bazaar Square account', checklist: ['Sachets handed out recorded', 'Stand returned to the agency'],
          }),
        ]
      : []),
    ...(show
      ? [
          slot('ROS-004', 'EVT-003', show, '08:00', 'Stand build and product wall', 'STK-O35', {
            vendor: 'Exhibition stand contractor', kit: 'Stand, Sparkle Dish refill pouch wall', venueContact: 'Exhibition centre hall manager',
          }),
        ]
      : []),
  ];
}
