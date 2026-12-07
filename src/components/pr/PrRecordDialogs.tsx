/**
 * PR-001. The four forms the PR team keeps its media records with: a new contact, a
 * logged interaction, a coverage item and a draft press release. Each checks its fields
 * and hands a valid draft to the page, which stores it.
 */

import { useState, type ReactNode } from "react";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { DraftErrors } from "@/data/enterprise/programs";
import {
  emptyContactDraft, emptyCoverageDraft, validateContactDraft, validateCoverageDraft, validateInteractionDraft,
  validateReleaseDraft,
  type ContactDraft, type CoverageDraft, type InteractionDraft, type ReleaseDraft,
} from "@/data/enterprise/prRecords";
import type { CoverageSentiment, MediaRelationship } from "@/data/types";

type Option = { value: string; label: string };

const NONE = "none";
const SENTIMENTS: readonly CoverageSentiment[] = ["Positive", "Neutral", "Negative"];
const RELATIONSHIPS: readonly MediaRelationship[] = ["Strong", "Warm", "New"];

const hasErrors = (errors: DraftErrors): boolean => Object.values(errors).some(Boolean);

function RecordDialog(props: {
  title: string;
  description: string;
  saveLabel: string;
  errors: DraftErrors;
  onSave: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{props.title}</DialogTitle>
          <DialogDescription>{props.description}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={props.errors} />
          {props.children}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={props.onClose}>Cancel</Button>
          <Button onClick={props.onSave}>{props.saveLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Validates on save; a valid draft goes to `onSave` and the dialog closes. */
function useDraft<T>(initial: T, validate: (draft: T) => DraftErrors, onSave: (draft: T) => void, onClose: () => void) {
  const [draft, setDraft] = useState<T>(initial);
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<T>) => setDraft((d) => ({ ...d, ...patch }));
  const save = () => {
    const found = validate(draft);
    setErrors(found);
    if (hasErrors(found)) return;
    onSave(draft);
    onClose();
  };
  return { draft, errors, change, save };
}

export function AddContactDialog(props: {
  regions: readonly Option[];
  defaultRegionId?: string;
  onSave: (draft: ContactDraft) => void;
  onClose: () => void;
}) {
  const { draft, errors, change, save } = useDraft(emptyContactDraft(props.defaultRegionId), validateContactDraft, props.onSave, props.onClose);
  return (
    <RecordDialog title="Add contact" description="A journalist the PR team works with." saveLabel="Add contact" errors={errors} onSave={save} onClose={props.onClose}>
      <Field id="pr-contact-name" label="Name" error={errors.name}>
        <Input id="pr-contact-name" value={draft.name} onChange={(e) => change({ name: e.target.value })} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="pr-contact-outlet" label="Outlet" error={errors.outlet}>
          <Input id="pr-contact-outlet" value={draft.outlet} onChange={(e) => change({ outlet: e.target.value })} />
        </Field>
        <Field id="pr-contact-beat" label="Beat">
          <Input id="pr-contact-beat" value={draft.beat} onChange={(e) => change({ beat: e.target.value })} />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <PickList label="Region" value={draft.regionId} onChange={(regionId) => change({ regionId })} options={props.regions} error={errors.regionId} />
        <PickList
          label="Relationship"
          value={draft.relationship}
          onChange={(relationship) => change({ relationship: relationship as MediaRelationship })}
          options={RELATIONSHIPS.map((r) => ({ value: r, label: r }))}
        />
      </div>
      <Field id="pr-contact-email" label="Email" error={errors.email}>
        <Input id="pr-contact-email" type="email" value={draft.email} onChange={(e) => change({ email: e.target.value })} />
      </Field>
    </RecordDialog>
  );
}

export function LogInteractionDialog(props: {
  today: string;
  /** Set on a contact's own page, where the contact is not chosen. */
  contactId?: string;
  contacts: readonly Option[];
  onSave: (draft: InteractionDraft) => void;
  onClose: () => void;
}) {
  const { draft, errors, change, save } = useDraft<InteractionDraft>(
    { mediaContactId: props.contactId ?? "", date: props.today, note: "" },
    (d) => validateInteractionDraft(d, props.today),
    props.onSave,
    props.onClose,
  );
  return (
    <RecordDialog title="Log interaction" description="A call, briefing or email with the journalist. It is listed on the contact's page." saveLabel="Log interaction" errors={errors} onSave={save} onClose={props.onClose}>
      {!props.contactId && (
        <PickList label="Contact" value={draft.mediaContactId} onChange={(mediaContactId) => change({ mediaContactId })} options={props.contacts} error={errors.mediaContactId} />
      )}
      <Field id="pr-interaction-date" label="Date" error={errors.date}>
        <Input id="pr-interaction-date" value={draft.date} placeholder="YYYY-MM-DD" onChange={(e) => change({ date: e.target.value })} />
      </Field>
      <Field id="pr-interaction-note" label="Note" error={errors.note}>
        <Textarea id="pr-interaction-note" rows={3} value={draft.note} onChange={(e) => change({ note: e.target.value })} />
      </Field>
    </RecordDialog>
  );
}

export function LogCoverageDialog(props: {
  today: string;
  contacts: readonly Option[];
  campaigns: readonly Option[];
  onSave: (draft: CoverageDraft) => void;
  onClose: () => void;
}) {
  const { draft, errors, change, save } = useDraft(emptyCoverageDraft(props.today), (d) => validateCoverageDraft(d, props.today), props.onSave, props.onClose);
  return (
    <RecordDialog title="Log coverage" description="An article or segment that covered the company." saveLabel="Log coverage" errors={errors} onSave={save} onClose={props.onClose}>
      <Field id="pr-coverage-headline" label="Headline" error={errors.headline}>
        <Input id="pr-coverage-headline" value={draft.headline} onChange={(e) => change({ headline: e.target.value })} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="pr-coverage-outlet" label="Outlet" error={errors.outlet}>
          <Input id="pr-coverage-outlet" value={draft.outlet} onChange={(e) => change({ outlet: e.target.value })} />
        </Field>
        <Field id="pr-coverage-date" label="Published" error={errors.publishedOn}>
          <Input id="pr-coverage-date" value={draft.publishedOn} placeholder="YYYY-MM-DD" onChange={(e) => change({ publishedOn: e.target.value })} />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <PickList
          label="Contact"
          value={draft.mediaContactId || NONE}
          onChange={(v) => change({ mediaContactId: v === NONE ? "" : v })}
          options={[{ value: NONE, label: "No contact" }, ...props.contacts]}
        />
        <PickList
          label="Campaign"
          value={draft.campaignId || NONE}
          onChange={(v) => change({ campaignId: v === NONE ? "" : v })}
          options={[{ value: NONE, label: "No campaign" }, ...props.campaigns]}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <PickList
          label="Sentiment"
          value={draft.sentiment}
          onChange={(sentiment) => change({ sentiment: sentiment as CoverageSentiment })}
          options={SENTIMENTS.map((s) => ({ value: s, label: s }))}
          error={errors.sentiment}
        />
        <Field id="pr-coverage-reach" label="Reach" error={errors.reach}>
          <Input id="pr-coverage-reach" inputMode="numeric" value={draft.reach} onChange={(e) => change({ reach: e.target.value })} />
        </Field>
      </div>
    </RecordDialog>
  );
}

export function NewReleaseDialog(props: {
  brands: readonly Option[];
  campaigns: readonly Option[];
  onSave: (draft: ReleaseDraft) => void;
  onClose: () => void;
}) {
  const { draft, errors, change, save } = useDraft<ReleaseDraft>(
    { title: "", brandId: props.brands.length === 1 ? props.brands[0].value : "", campaignId: "" },
    validateReleaseDraft,
    props.onSave,
    props.onClose,
  );
  return (
    <RecordDialog title="New press release" description="Starts as a Draft in the content studio, on the communications review workflow." saveLabel="Create draft" errors={errors} onSave={save} onClose={props.onClose}>
      <Field id="pr-release-title" label="Title" error={errors.title}>
        <Input id="pr-release-title" value={draft.title} onChange={(e) => change({ title: e.target.value })} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <PickList label="Brand" value={draft.brandId} onChange={(brandId) => change({ brandId })} options={props.brands} error={errors.brandId} />
        <PickList
          label="Campaign"
          value={draft.campaignId || NONE}
          onChange={(v) => change({ campaignId: v === NONE ? "" : v })}
          options={[{ value: NONE, label: "No campaign" }, ...props.campaigns]}
        />
      </div>
    </RecordDialog>
  );
}
