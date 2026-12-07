/**
 * WF-007 step 5 (EXEC-005). A store activation's checklist: the store's Store Manager ticks
 * stock, display and photo proof and submits it; it waits on the store's Store Marketing
 * Manager in Approvals. Everyone else who reads it sees where it stands. The rules are in
 * src/data/enterprise/storeChecklist.ts.
 */

import { useState } from "react";
import { ClipboardCheck } from "lucide-react";
import { toast } from "sonner";

import { LeadReviewBadge } from "@/components/approvals/LeadReviewBadge";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CardHeading } from "@/components/platform/CardHeading";
import { CountChip } from "@/components/platform/CountChip";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  CHECKLIST_STEPS, checklistEditBlock, checklistMissing, checklistTitle, submitChecklist, type ChecklistStepKey, type StoreChecklist,
} from "@/data/enterprise/storeChecklist";
import { freshNotice } from "@/data/enterprise/storePromotion";
import { getSeedDB } from "@/data/seed";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import type { Notification } from "@/data/types";
import { useLiveDB } from "@/data/useLiveDB";
import { useCollection } from "@/store/DataStore";
import { useStoreChecklists } from "./useStoreChecklists";

const TONE: Readonly<Record<StoreChecklist["status"], string>> = {
  Open: "Draft",
  Submitted: "Requested",
  Approved: "Approved",
  "Changes requested": "Changes requested",
};


function ChecklistCard({ c, actorId, personName, onWrite, onSubmit }: {
  c: StoreChecklist;
  actorId: string;
  personName: (id: string) => string;
  onWrite: (patch: Partial<StoreChecklist>) => void;
  onSubmit: (photoProof: string) => void;
}) {
  const [photo, setPhoto] = useState(c.photoProof);
  const blocked = checklistEditBlock(c, actorId);
  const missing = checklistMissing({ ...c, photoProof: photo });
  const toggle = (key: ChecklistStepKey, on: boolean) =>
    onWrite({ done: on ? [...new Set([...c.done, key])] : c.done.filter((k) => k !== key) });

  return (
    <li className="space-y-2 py-3 text-sm" data-testid="store-checklist" data-row-id={c.id}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0">
          <span className="block font-medium">{checklistTitle(c)}</span>
          <span className="text-xs text-muted-foreground">{c.store} · owner {personName(c.ownerStakeholderId)}</span>
        </span>
        <span className="flex flex-wrap items-center gap-1">
          <StatusBadge status={TONE[c.status]}>{c.status}</StatusBadge>
          {c.leadReview && <LeadReviewBadge review={c.leadReview} personName={personName} />}
        </span>
      </div>
      {c.leadReview?.state === "Changes requested" && c.leadReview.note && (
        <p className="text-xs text-warning">Sent back: {c.leadReview.note}</p>
      )}
      <ul className="space-y-1">
        {CHECKLIST_STEPS.map((step) => (
          <li key={step.key} className="flex items-center gap-2">
            <Checkbox
              id={`${c.id}-${step.key}`}
              checked={c.done.includes(step.key)}
              disabled={blocked !== null}
              onCheckedChange={(v) => toggle(step.key, v === true)}
              aria-label={`${step.label}, ${checklistTitle(c)}`}
            />
            <label htmlFor={`${c.id}-${step.key}`}>{step.label}</label>
          </li>
        ))}
      </ul>
      {blocked === null ? (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="h-8 w-64"
            aria-label={`Photo proof file name, ${checklistTitle(c)}`}
            placeholder="Photo file name, e.g. display-front.jpg"
            value={photo}
            onChange={(e) => setPhoto(e.target.value)}
            onBlur={() => photo !== c.photoProof && onWrite({ photoProof: photo.trim() })}
          />
          <Button
            size="sm"
            className="h-8"
            aria-label={`Submit ${checklistTitle(c)} checklist`}
            disabled={missing.length > 0}
            title={missing.length > 0 ? `Still to do: ${missing.join(", ")}` : undefined}
            onClick={() => onSubmit(photo.trim())}
          >
            Submit
          </Button>
          {missing.length > 0 && <span className="text-xs text-muted-foreground">Still to do: {missing.join(", ")}.</span>}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          {c.photoProof ? `Photo proof: ${c.photoProof}. ` : ""}
          {blocked}
        </p>
      )}
    </li>
  );
}

export function StoreChecklistTab() {
  const db = useLiveDB();
  const { checklists, me, visible } = useStoreChecklists();
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const personName = (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? id;
  const actorId = me?.id ?? "";

  if (visible.length === 0) {
    return <EmptyState icon={ClipboardCheck} title="No store activations in your scope" hint="A store activation's checklist appears here for its Store Manager." />;
  }

  const submit = (c: StoreChecklist, photoProof: string) => {
    if (!me) return;
    const outcome = submitChecklist({ ...c, photoProof }, me, db.stakeholders, DEMO_NOW_ISO);
    if (outcome.ok === false) return void toast.error(outcome.error);
    checklists.updateIn(c.id, { ...outcome.patch, photoProof });
    for (const n of outcome.notices) notifications.createIn(freshNotice(n, notifications.records));
    toast.success(`${checklistTitle(c)} checklist sent to the Store Marketing Manager`);
  };

  return (
    <Card>
      <CardHeading
        title="Store checklists"
        description="Each store activation: confirm stock, set up the display, upload photo proof, then submit it to the Store Marketing Manager."
        right={<CountChip>{visible.length} {visible.length === 1 ? "activation" : "activations"}</CountChip>}
        className="pb-2"
      />
      <CardContent>
        <ul className="divide-y">
          {visible.map((c) => (
            <ChecklistCard
              key={`${c.id}-${c.status}`}
              c={c}
              actorId={actorId}
              personName={personName}
              onWrite={(patch) => checklists.updateIn(c.id, patch)}
              onSubmit={(photoProof) => submit(c, photoProof)}
            />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
