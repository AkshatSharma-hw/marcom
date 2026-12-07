/**
 * RES-002. A Brand Manager asks insights for a study (brand, question, due date). The
 * request lands with the Market Research Analyst who holds the brand, who plans a study
 * from it. The analyst sees the requests addressed to them; a requester sees their own.
 */

import { useState } from "react";
import { Inbox, Plus } from "lucide-react";
import { toast } from "sonner";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  buildStudyRequest, validateStudyRequest,
  type StudyRequest, type StudyRequestDraft, type StudyRequestErrors,
} from "@/data/enterprise/research";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import type { Stakeholder } from "@/data/types";
import { fmtDate } from "@/lib/format";
import type { Collection } from "@/store/DataStore";

interface Props {
  col: Collection<StudyRequest>;
  people: readonly Stakeholder[];
  meId: string;
  /** Whether this person may ask for a study. */
  canRequest: boolean;
  /** Whether this person plans studies (sees every open request). */
  canPlan: boolean;
  brands: readonly { id: string; label: string }[];
  brandName: (id: string) => string;
  onPlan: (request: StudyRequest) => void;
}

function RequestDialog({ brands, people, onClose, onSave }: {
  brands: Props["brands"];
  people: Props["people"];
  onClose: () => void;
  onSave: (draft: StudyRequestDraft) => void;
}) {
  const [draft, setDraft] = useState<StudyRequestDraft>({ brandId: brands.length === 1 ? brands[0].id : "", question: "", dueDate: "" });
  const [errors, setErrors] = useState<StudyRequestErrors>({});
  const submit = () => {
    const found = validateStudyRequest(draft, people);
    setErrors(found);
    if (Object.keys(found).length === 0) onSave(draft);
  };
  const message = (text?: string) => text && <p className="text-xs text-destructive">{text}</p>;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Request a study</DialogTitle>
          <DialogDescription>The request goes to the Market Research Analyst for the brand, who plans the study.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="request-brand">Brand</Label>
            <Select value={draft.brandId} onValueChange={(brandId) => setDraft((d) => ({ ...d, brandId }))}>
              <SelectTrigger id="request-brand"><SelectValue placeholder="Choose the brand" /></SelectTrigger>
              <SelectContent>
                {brands.map((b) => <SelectItem key={b.id} value={b.id}>{b.label}</SelectItem>)}
              </SelectContent>
            </Select>
            {message(errors.brandId ?? errors.analyst)}
          </div>
          <div className="space-y-1">
            <Label htmlFor="request-question">Question</Label>
            <Textarea id="request-question" rows={2} value={draft.question} onChange={(e) => setDraft((d) => ({ ...d, question: e.target.value }))} />
            {message(errors.question)}
          </div>
          <div className="space-y-1">
            <Label htmlFor="request-due">Due date</Label>
            <Input id="request-due" type="date" value={draft.dueDate} onChange={(e) => setDraft((d) => ({ ...d, dueDate: e.target.value }))} />
            {message(errors.dueDate)}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={submit}>Send request</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function StudyRequests({ col, people, meId, canRequest, canPlan, brands, brandName, onPlan }: Props) {
  const [asking, setAsking] = useState(false);
  const name = (id: string) => people.find((p) => p.id === id)?.name ?? id;
  const rows = col.records.filter((r) => (canPlan && r.analystStakeholderId === meId) || r.requestedBy === meId);
  if (!canRequest && rows.length === 0) return null;
  const open = rows.filter((r) => r.status === "Open").length;
  const save = (draft: StudyRequestDraft) => {
    const record = buildStudyRequest(draft, meId, people, DEMO_NOW_ISO);
    const id = col.createIn(record, "SRQ-");
    setAsking(false);
    if (id) toast.success(`Study request ${id} sent to ${name(record.analystStakeholderId)}`);
  };
  return (
    <section className="space-y-2 rounded-md border p-3" aria-label="Study requests">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionHeading icon={<Inbox />} title="Study requests" summary={`${open} open · ${rows.length - open} planned`} />
        {canRequest && <Button size="sm" variant="outline" onClick={() => setAsking(true)}><Plus className="mr-1 h-3.5 w-3.5" />Request a study</Button>}
      </div>
      {rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">No study requests yet.</p>
      ) : (
        <ul className="divide-y text-sm" data-testid="study-requests">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
              <div className="min-w-0">
                <p className="font-medium">{r.question}</p>
                <p className="text-xs text-muted-foreground">
                  {r.id} · {brandName(r.brandId)} · due {fmtDate(r.dueDate)} · from {name(r.requestedBy)} · {r.status === "Open" ? `waiting on ${name(r.analystStakeholderId)}` : `planned as ${r.studyId}`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={r.status === "Open" ? "In review" : "Approved"}>{r.status}</StatusBadge>
                {canPlan && r.status === "Open" && <Button size="sm" onClick={() => onPlan(r)}>Plan study</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {asking && <RequestDialog brands={brands} people={people} onClose={() => setAsking(false)} onSave={save} />}
    </section>
  );
}
