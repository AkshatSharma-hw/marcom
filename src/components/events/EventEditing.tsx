/**
 * EVT-001. New event, Edit event and the event's own run of show, shared by the events
 * list and the event page. Rules and validation are in src/data/enterprise/events.ts; every
 * write goes through the DataStore, which audits it.
 */

import { useMemo, useState } from "react";
import { Clock, ListChecks, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { routablePeople } from "@/data/enterprise/access";
import {
  EVENT_TYPE_OPTIONS, SLOT_STATUSES, agendaOf, draftFromEvent, draftFromSlot, emptySlotDraft,
  eventFromDraft, slotFromDraft, validateEventDraft, validateSlotDraft,
  type EventDraft, type EventDraftErrors, type RunOfShowSlot, type SlotDraft, type SlotDraftErrors, type SlotStatus,
} from "@/data/enterprise/events";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import type { Event, EventType, SeedDB } from "@/data/types";
import { fmtDateShort } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { canSeeNav, useRole } from "@/lib/rbac";
import { nextId } from "@/store/DataStore";
import { useEventStore } from "@/components/events/useEventStore";

const NONE = "none";
const SLOT_TONE: Record<SlotStatus, string> = { Planned: "planned", Ready: "in progress", Done: "completed" };

/** People an event or a slot can be given to: everyone who can open Events, by name. */
function useEventPeople() {
  return useMemo(
    () =>
      routablePeople()
        .filter((p) => canSeeNav(p.role, "events"))
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name, DEFAULT_LOCALE)),
    [],
  );
}

function TextInput(props: { id: string; label: string; value: string; error?: string; type?: string; onChange: (value: string) => void }) {
  return (
    <Field id={props.id} label={props.label} error={props.error}>
      <Input id={props.id} type={props.type} value={props.value} onChange={(e) => props.onChange(e.target.value)} />
    </Field>
  );
}

/* ------------------------------------------------------------------ */
/* New event / Edit event                                              */
/* ------------------------------------------------------------------ */

export function EventDialog(props: { db: SeedDB; event?: Event; onClose: () => void }) {
  const { db, event, onClose } = props;
  const { userId } = useRole();
  const { events } = useEventStore();
  const people = useEventPeople();
  const [draft, setDraft] = useState<EventDraft>(
    event
      ? draftFromEvent(event)
      : {
          name: "", eventType: "activation", venue: "", startDate: "", endDate: "",
          regionId: db.regions[0]?.id ?? "", campaignId: "", ownerStakeholderId: userId ?? "", onSiteLeadId: "",
        },
  );
  const [errors, setErrors] = useState<EventDraftErrors>({});
  const update = (patch: Partial<EventDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const save = () => {
    const found = validateEventDraft(draft);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (event) {
      const next = eventFromDraft(draft, event.id, DEMO_NOW_ISO, event);
      events.updateIn(event.id, next);
      toast.success(`${next.name} saved`);
    } else {
      const id = nextId(events.records, "EVT-");
      const created = events.createIn(eventFromDraft(draft, id, DEMO_NOW_ISO), "EVT-");
      if (!created) return;
      toast.success(`${draft.name.trim()} created`, { description: "Add its run of show from the event card." });
    }
    onClose();
  };

  const personOptions = people.map((p) => ({ value: p.id, label: p.name }));
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{event ? `Edit event: ${event.name}` : "New event"}</DialogTitle>
          <DialogDescription>The event, where and when it runs, and who runs it.</DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] space-y-3 overflow-y-auto p-1">
          <ErrorSummary errors={errors} />
          <TextInput id="event-name" label="Name" value={draft.name} error={errors.name} onChange={(name) => update({ name })} />
          <PickList
            label="Type"
            value={draft.eventType}
            onChange={(value) => update({ eventType: value as EventType })}
            options={EVENT_TYPE_OPTIONS}
          />
          <TextInput id="event-venue" label="Venue" value={draft.venue} error={errors.venue} onChange={(venue) => update({ venue })} />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput id="event-start" label="First day" type="date" value={draft.startDate} error={errors.startDate} onChange={(startDate) => update({ startDate })} />
            <TextInput id="event-end" label="Last day" type="date" value={draft.endDate} error={errors.endDate} onChange={(endDate) => update({ endDate })} />
          </div>
          <PickList
            label="Region"
            value={draft.regionId}
            error={errors.regionId}
            onChange={(regionId) => update({ regionId })}
            options={db.regions.map((r) => ({ value: r.id, label: r.name }))}
          />
          <PickList
            label="Linked campaign"
            value={draft.campaignId || NONE}
            onChange={(value) => update({ campaignId: value === NONE ? "" : value })}
            options={[{ value: NONE, label: "No linked campaign" }, ...db.campaigns.map((c) => ({ value: c.id, label: c.name }))]}
          />
          <PickList
            label="Event owner"
            value={draft.ownerStakeholderId || NONE}
            error={errors.ownerStakeholderId}
            onChange={(value) => update({ ownerStakeholderId: value === NONE ? "" : value })}
            options={[{ value: NONE, label: "Choose the owner" }, ...personOptions]}
          />
          <PickList
            label="On-site lead"
            value={draft.onSiteLeadId || NONE}
            onChange={(value) => update({ onSiteLeadId: value === NONE ? "" : value })}
            options={[{ value: NONE, label: "No on-site lead" }, ...personOptions]}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>{event ? "Save event" : "Create event"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Run of show                                                         */
/* ------------------------------------------------------------------ */

function SlotDialog(props: { event: Event; slot?: RunOfShowSlot; onClose: () => void }) {
  const { event, slot, onClose } = props;
  const { userId } = useRole();
  const { slots } = useEventStore();
  const people = useEventPeople();
  const [draft, setDraft] = useState<SlotDraft>(
    slot ? draftFromSlot(slot) : { ...emptySlotDraft(event), ownerStakeholderId: people.some((p) => p.id === userId) ? (userId ?? "") : "" },
  );
  const [errors, setErrors] = useState<SlotDraftErrors>({});
  const update = (patch: Partial<SlotDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const days = useMemo(() => {
    const out: string[] = [];
    for (let day = event.startDate; day <= event.endDate && out.length < 31; ) {
      out.push(day);
      const next = new Date(`${day}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      day = next.toISOString().slice(0, 10);
    }
    return out;
  }, [event.startDate, event.endDate]);

  const save = () => {
    const found = validateSlotDraft(draft, event);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (slot) {
      slots.updateIn(slot.id, slotFromDraft(draft, slot.id, event.id, DEMO_NOW_ISO, slot));
      toast.success(`${draft.time} ${draft.activity.trim()} saved`);
    } else {
      const id = nextId(slots.records, "ROS-");
      if (!slots.createIn(slotFromDraft(draft, id, event.id, DEMO_NOW_ISO), "ROS-")) return;
      toast.success(`${draft.time} ${draft.activity.trim()} added to the run of show`);
    }
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{slot ? `Edit slot: ${slot.time} ${slot.activity}` : `Add a slot to ${event.name}`}</DialogTitle>
          <DialogDescription>One time slot of the running order: what happens, who owns it and what it needs.</DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] space-y-3 overflow-y-auto p-1">
          <ErrorSummary errors={errors} />
          <div className="grid gap-3 sm:grid-cols-2">
            <PickList
              label="Day"
              value={draft.date}
              error={errors.date}
              onChange={(date) => update({ date })}
              options={days.map((d) => ({ value: d, label: fmtDateShort(d) }))}
            />
            <TextInput id="slot-time" label="Start time" value={draft.time} error={errors.time} onChange={(time) => update({ time })} />
          </div>
          <TextInput id="slot-activity" label="Activity" value={draft.activity} error={errors.activity} onChange={(activity) => update({ activity })} />
          <PickList
            label="Owner"
            value={draft.ownerStakeholderId || NONE}
            error={errors.ownerStakeholderId}
            onChange={(value) => update({ ownerStakeholderId: value === NONE ? "" : value })}
            options={[{ value: NONE, label: "Choose the owner" }, ...people.map((p) => ({ value: p.id, label: p.name }))]}
          />
          <TextInput id="slot-staff" label="Staff" value={draft.staff} onChange={(staff) => update({ staff })} />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput id="slot-vendor" label="Vendor" value={draft.vendor} onChange={(vendor) => update({ vendor })} />
            <TextInput id="slot-contact" label="Venue contact" value={draft.venueContact} onChange={(venueContact) => update({ venueContact })} />
          </div>
          <TextInput id="slot-kit" label="Kit" value={draft.kit} onChange={(kit) => update({ kit })} />
          <Field id="slot-checklist" label="Checklist, one item per line">
            <Textarea id="slot-checklist" rows={3} value={draft.checklist} onChange={(e) => update({ checklist: e.target.value })} />
          </Field>
          <PickList
            label="Status"
            value={draft.status}
            onChange={(value) => update({ status: value as SlotStatus })}
            options={SLOT_STATUSES.map((s) => ({ value: s, label: s }))}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>{slot ? "Save slot" : "Add slot"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The event's running order, by day and time. An event role in scope adds and edits slots;
 * everyone else reads it.
 */
export function RunOfShowAgenda(props: { event: Event; slots: readonly RunOfShowSlot[]; canEdit: boolean; personName: (id: string) => string }) {
  const { event, slots, canEdit, personName } = props;
  const [editing, setEditing] = useState<RunOfShowSlot | "new" | null>(null);
  const agenda = agendaOf(slots, event.id);
  const multiDay = event.startDate !== event.endDate;
  return (
    <div className="space-y-2">
      {agenda.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          No running order yet.{canEdit ? " Add the first slot." : " The event's owner adds it."}
        </p>
      ) : (
        <ol className="space-y-2 border-l pl-4" data-testid="run-of-show">
          {agenda.map((slot) => (
            <li key={slot.id} className="text-sm" data-testid="run-of-show-slot">
              <div className="flex flex-wrap items-center gap-2">
                <Clock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="font-medium tabular-nums">
                  {multiDay ? `${fmtDateShort(slot.date)} ` : ""}
                  {slot.time}
                </span>
                <span className="min-w-0">{slot.activity}</span>
                <span className="text-xs text-muted-foreground">{personName(slot.ownerStakeholderId)}</span>
                <StatusBadge status={SLOT_TONE[slot.status]}>{slot.status}</StatusBadge>
                {canEdit && (
                  <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => setEditing(slot)} aria-label={`Edit ${slot.time} ${slot.activity}`}>
                    <Pencil className="mr-1 h-3 w-3" aria-hidden="true" />
                    Edit
                  </Button>
                )}
              </div>
              {(slot.staff || slot.vendor || slot.kit || slot.venueContact) && (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {[
                    slot.staff && `Staff: ${slot.staff}`,
                    slot.vendor && `Vendor: ${slot.vendor}`,
                    slot.kit && `Kit: ${slot.kit}`,
                    slot.venueContact && `Venue contact: ${slot.venueContact}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
              {slot.checklist.length > 0 && (
                <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <ListChecks className="h-3 w-3" aria-hidden="true" />
                  {slot.checklist.join(" · ")}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
      {canEdit && (
        <Button size="sm" variant="outline" onClick={() => setEditing("new")}>
          <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
          Add slot
        </Button>
      )}
      {editing && <SlotDialog event={event} slot={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
