/**
 * EVT-001. The stores the event pages write, shared by the events list, the event page and
 * EventEditing. Kept apart from the components so EventEditing.tsx only exports components.
 */

import { EVENT_COLLECTIONS, getRunOfShowSeed, type RunOfShowSlot } from "@/data/enterprise/events";
import { getSeedDB } from "@/data/seed";
import type { Event } from "@/data/types";
import { useHeldCollection } from "@/data/useLiveDB";

/** The two stores the event pages write: the events and their run-of-show slots. */
export function useEventStore() {
  const seedEvents = getSeedDB().events;
  const events = useHeldCollection<Event>(EVENT_COLLECTIONS.events, seedEvents);
  const slots = useHeldCollection<RunOfShowSlot>(EVENT_COLLECTIONS.runOfShow, getRunOfShowSeed(seedEvents));
  return { events, slots };
}
