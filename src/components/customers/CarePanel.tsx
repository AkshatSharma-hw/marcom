/**
 * CUST-001. Consumer care on a profile: an opt-out per channel, a note, a case and a
 * corrected email or phone, plus the summary a support chat opens. Every rule is in
 * `src/data/enterprise/customerCare.ts`; this only collects input and commits plans.
 */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList, SimulatedChip } from "@/components/programs/shared";
import { CountChip } from "@/components/platform/CountChip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  CASE_TYPES, caseClaimsFor, casesOf, hasOptedOut, notesOf, supportChatSummary, validateCareCase, validateContact,
  type CareCaseDraft, type CareCaseErrors, type CarePlan, type CareTarget, type ContactErrors,
} from "@/data/enterprise/customerCare";
import type { BrandRelationship, ConsentChannel, Individual } from "@/data/enterprise/customerData";
import type { ProfileEvent } from "@/data/enterprise/customers";
import { fmtStamp, plural } from "@/lib/format";
import { Panel, RestrictedValue } from "./shared";
import { customerActions, type CustomersEnv } from "./useCustomersEnv";

const CHANNEL_LABEL: Record<ConsentChannel, string> = { email: "Email", SMS: "SMS", ads: "Ads" };
const NO_CHOICE = "none";

/** Says what happened, and returns whether it was stored. */
function report(plan: CarePlan<string>, done: string): boolean {
  if (plan.ok) toast.success(done);
  else toast.error(plan.refusal);
  return plan.ok;
}

export function OptOutButton(props: { env: CustomersEnv; target: CareTarget; brandId: string; channel: ConsentChannel }) {
  const { env, target, brandId, channel } = props;
  if (!env.canCare) return null;
  const brand = env.brandName(brandId);
  if (hasOptedOut(target.person, brandId, channel, env.graphView)) {
    return <p className="mt-1 text-xs text-muted-foreground">Opt-out recorded</p>;
  }
  const record = () =>
    report(customerActions(env).recordOptOut(target, brandId, channel), `Opt-out from ${CHANNEL_LABEL[channel]} recorded for ${brand}`);
  return (
    <Button
      variant="outline"
      size="sm"
      className="mt-1 h-7 px-2 text-xs"
      aria-label={`Record opt-out, ${brand}, ${CHANNEL_LABEL[channel]}`}
      onClick={record}
    >
      Record opt-out
    </Button>
  );
}

function NoteDialog({ env, target, onClose }: { env: CustomersEnv; target: CareTarget; onClose: () => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  const save = () => {
    const plan = customerActions(env).addNote(target, text);
    if (!plan.ok) return setError(plan.refusal);
    toast.success("Note added");
    onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add note</DialogTitle>
          <DialogDescription>Open to the roles that manage customer records, inside their own scope.</DialogDescription>
        </DialogHeader>
        <Field id="care-note" label="Note" error={error}>
          <Textarea id="care-note" value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Add note</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CaseDialog(props: { env: CustomersEnv; target: CareTarget; rows: BrandRelationship[]; onClose: () => void }) {
  const { env, target, rows, onClose } = props;
  const first = rows[0];
  const [draft, setDraft] = useState<CareCaseDraft>({
    type: "Complaint",
    brandId: first?.brandId ?? "",
    productId: first?.productId ?? "",
    claimId: "",
    description: "",
  });
  const [errors, setErrors] = useState<CareCaseErrors>({});
  const change = (patch: Partial<CareCaseDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const products = env.edb.products.filter((p) => p.brandId === draft.brandId);
  const claims = caseClaimsFor(env.claims.records, draft.brandId);
  const changeBrand = (brandId: string) =>
    change({ brandId, productId: rows.find((r) => r.brandId === brandId)?.productId ?? "", claimId: "" });

  const save = () => {
    const found = validateCareCase(draft, env.edb.products, env.claims.records);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (report(customerActions(env).openCase(target, draft), `${draft.type} opened for ${env.brandName(draft.brandId)}`)) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Open case</DialogTitle>
          <DialogDescription>A complaint or a query, filed on this profile for one brand.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <ErrorSummary errors={errors} />
          <div className="grid gap-3 sm:grid-cols-2">
            <PickList
              label="Type"
              value={draft.type}
              error={errors.type}
              options={CASE_TYPES.map((value) => ({ value, label: value }))}
              onChange={(value) => change({ type: value as CareCaseDraft["type"] })}
            />
            <PickList
              label="Brand"
              value={draft.brandId}
              error={errors.brandId}
              options={target.brandIds.map((id) => ({ value: id, label: env.brandName(id) }))}
              onChange={changeBrand}
            />
            <PickList
              label="Product"
              value={draft.productId || NO_CHOICE}
              error={errors.productId}
              options={[{ value: NO_CHOICE, label: "No product" }, ...products.map((p) => ({ value: p.id, label: p.name }))]}
              onChange={(value) => change({ productId: value === NO_CHOICE ? "" : value })}
            />
            <PickList
              label="Claim"
              value={draft.claimId || NO_CHOICE}
              error={errors.claimId}
              hint="An approved claim of this brand the consumer disputes, if any."
              options={[{ value: NO_CHOICE, label: "No claim" }, ...claims.map((c) => ({ value: c.id, label: c.wording }))]}
              onChange={(value) => change({ claimId: value === NO_CHOICE ? "" : value })}
            />
          </div>
          <Field id="care-case-description" label="What the consumer raised" error={errors.description}>
            <Textarea id="care-case-description" value={draft.description} onChange={(e) => change({ description: e.target.value })} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Open case</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CorrectContactButton({ env, target, person }: { env: CustomersEnv; target: CareTarget; person: Individual }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ email: person.email, phone: person.phone });
  const [errors, setErrors] = useState<ContactErrors>({});
  if (!env.canCare || !env.showPii) return null;
  const start = () => {
    setDraft({ email: person.email, phone: person.phone });
    setErrors({});
    setOpen(true);
  };
  const save = () => {
    const found = validateContact(draft);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (report(customerActions(env).correctContact(target, person, draft), "Contact details corrected")) setOpen(false);
  };
  return (
    <>
      <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={start}>Correct contact details</Button>
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Correct contact details</DialogTitle>
              <DialogDescription>The change is logged by field name; the values stay out of the audit trail.</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <Field id="care-email" label="Email" error={errors.email}>
                <Input id="care-email" type="email" value={draft.email} onChange={(e) => setDraft((d) => ({ ...d, email: e.target.value }))} />
              </Field>
              <Field id="care-phone" label="Phone" error={errors.phone}>
                <Input id="care-phone" type="tel" value={draft.phone} onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))} />
              </Field>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button onClick={save}>Save details</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

/** Cases and notes on the profile, with Add note and Open case for consumer care. */
export function CarePanel(props: { env: CustomersEnv; target: CareTarget; rows: BrandRelationship[] }) {
  const { env, target, rows } = props;
  const [dialog, setDialog] = useState<"note" | "case" | null>(null);
  const inScope = (brandIds: readonly string[]) => brandIds.some((id) => target.brandIds.includes(id));
  const cases = casesOf(target.person.id, env.cases.records).filter((c) => inScope([c.brandId]));
  const notes = notesOf(target.person.id, env.notes.records).filter((n) => inScope(n.brandIds));
  if (!env.canCare && cases.length === 0 && notes.length === 0) return null;
  const productName = (id: string) => env.edb.products.find((p) => p.id === id)?.name;
  const claimWording = (id: string) => env.claims.records.find((c) => c.id === id)?.wording;

  return (
    <Panel
      title="Consumer care"
      note="Cases and notes on this profile, for the brands in scope."
      testId="care-panel"
      action={
        <span className="flex flex-wrap items-center justify-end gap-2">
          <CountChip>{plural(cases.length, "case")}</CountChip>
          {env.canCare && (
            <>
              <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => setDialog("note")}>Add note</Button>
              <Button size="sm" className="h-7 px-2 text-xs" onClick={() => setDialog("case")}>Open case</Button>
            </>
          )}
        </span>
      }
    >
      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">Cases</h3>
          {cases.length === 0 ? <p className="text-sm text-muted-foreground">No cases.</p> : (
            <ul className="divide-y rounded-md border" data-testid="care-cases">
              {cases.map((c) => (
                <li key={c.id} className="space-y-0.5 p-2 text-sm" data-testid="care-case">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="font-medium">{c.type}</span>
                    <span className="text-xs text-muted-foreground">
                      {[env.brandName(c.brandId), productName(c.productId)].filter(Boolean).join(", ")}
                    </span>
                    <Badge variant="outline" className="font-normal">{c.status}</Badge>
                    <span className="ml-auto text-xs tabular-nums text-muted-foreground">{fmtStamp(c.openedAt)} UTC, {c.id}</span>
                  </div>
                  {c.claimId && <div className="text-xs text-muted-foreground">Claim: {claimWording(c.claimId) ?? c.claimId}</div>}
                  <div className="break-words"><RestrictedValue text={c.description} locked={!env.showPii} /></div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">Notes</h3>
          {notes.length === 0 ? <p className="text-sm text-muted-foreground">No notes.</p> : (
            <ul className="divide-y rounded-md border" data-testid="care-notes">
              {notes.map((n) => (
                <li key={n.id} className="space-y-0.5 p-2 text-sm">
                  <div className="text-xs tabular-nums text-muted-foreground">{fmtStamp(n.at)} UTC, by {env.personName(n.authorId)}</div>
                  <div className="whitespace-pre-wrap break-words"><RestrictedValue text={n.text} locked={!env.showPii} /></div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {dialog === "note" && <NoteDialog env={env} target={target} onClose={() => setDialog(null)} />}
      {dialog === "case" && <CaseDialog env={env} target={target} rows={rows} onClose={() => setDialog(null)} />}
    </Panel>
  );
}

/** The support chat summary, behind its event. Other events open nothing. */
export function SupportChatEvent({ env, event, rows }: { env: CustomersEnv; event: ProfileEvent; rows: BrandRelationship[] }) {
  const [open, setOpen] = useState(false);
  const summary = supportChatSummary(event, rows.find((r) => r.id === event.relationshipId), env.pack);
  if (!summary) return <span className="font-medium">{event.label}</span>;
  const panelId = `chat-${event.id}`;
  return (
    <span className="flex flex-col">
      <button
        type="button"
        className="text-left font-medium text-info hover:underline"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
      >
        {event.label}
      </button>
      {open && (
        <span id={panelId} className="mt-1 block max-w-xl space-y-0.5 text-xs" data-testid="chat-summary">
          {env.showPii ? (
            <>
              <span className="block"><span className="font-medium">{summary.topic}.</span> {summary.summary}</span>
              <span className="flex items-center gap-2 text-muted-foreground">{summary.outcome} <SimulatedChip>Seeded summary</SimulatedChip></span>
            </>
          ) : (
            <span className="block text-muted-foreground">The chat summary is open to the roles that manage customer records.</span>
          )}
        </span>
      )}
    </span>
  );
}
