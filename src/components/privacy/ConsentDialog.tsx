/** FR-X1.01. Records consent with its purpose, date, source and notice version. */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { CONSENT_CAPTURE_SOURCES, CONSENT_CHANNELS } from "@/data/enterprise/customerData";
import {
  emptyConsentDraft, noticeServesMarket, personName, validateConsentDraft, writesFromDraft, type ConsentDraft,
} from "@/data/enterprise/privacy";
import type { PrivacyEnv } from "./usePrivacyEnv";

const STATUSES = ["Granted", "Withdrawn", "Not given"].map((s) => ({ value: s, label: s }));

export function ConsentDialog({ env, onClose }: { env: PrivacyEnv; onClose: () => void }) {
  const { clock, notices, consent, names, db, role, individuals } = env;
  const [draft, setDraft] = useState<ConsentDraft>(() => emptyConsentDraft(clock.today));
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const change = (patch: Partial<ConsentDraft>) => setDraft((d) => ({ ...d, ...patch }));

  /* R45: a market-specific notice (Brazil's LGPD notice) is offered in its own market only. */
  const brandNotices = notices.records.filter(
    (n) => (!draft.brandId || n.brandIds.includes(draft.brandId)) && (!draft.market || noticeServesMarket(n, draft.market)),
  );

  const pickPerson = (individualId: string) => {
    const person = env.scopedPeople.find((p) => p.id === individualId);
    change({ individualId, market: person?.regionId ?? draft.market });
  };
  const pickNotice = (noticeId: string) => {
    const notice = notices.records.find((n) => n.id === noticeId);
    change({ noticeId, purpose: draft.purpose || notice?.purpose || "" });
  };

  const save = () => {
    /* R11 and R45: who records it, the person's own market and any standing withdrawal
       are checked by the shared rule, not only the form. */
    const found = validateConsentDraft(draft, notices.records, clock.today, {
      role,
      individuals: individuals.records,
      consent: consent.records,
    });
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    env.applyWrites(writesFromDraft(draft, consent.records, notices.records));
    toast.success("Consent recorded");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
        <DialogHeader><DialogTitle>Record consent</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <p className="text-xs text-muted-foreground">
            If this person already has a record for this brand, channel and market, it is replaced, and the audit trail keeps the old values.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <PickList
              label="Person"
              value={draft.individualId}
              onChange={pickPerson}
              error={errors.individualId}
              options={env.scopedPeople.map((p) => ({ value: p.id, label: personName(p) }))}
            />
            <PickList
              label="Brand"
              value={draft.brandId}
              onChange={(brandId) => change({ brandId, noticeId: "" })}
              error={errors.brandId}
              options={env.brandIds.map((id) => ({ value: id, label: names.brandName(id) }))}
            />
            <PickList
              label="Channel"
              value={draft.channel}
              onChange={(channel) => change({ channel })}
              error={errors.channel}
              options={CONSENT_CHANNELS.map((c) => ({ value: c, label: c }))}
            />
            <PickList
              label="Market"
              value={draft.market}
              onChange={(market) => change({ market })}
              error={errors.market}
              options={db.regions.map((r) => ({ value: r.id, label: r.name }))}
            />
            <PickList label="Status" value={draft.status} onChange={(status) => change({ status })} error={errors.status} options={STATUSES} />
            <PickList
              label="Notice"
              value={draft.noticeId}
              onChange={pickNotice}
              error={errors.noticeId}
              options={brandNotices.map((n) => ({ value: n.id, label: `${n.name} v${n.version}` }))}
            />
            <Field id="consent-date" label="Date" error={errors.date}>
              <Input id="consent-date" type="date" value={draft.date} onChange={(e) => change({ date: e.target.value })} />
            </Field>
            <Field id="consent-source" label="Source" error={errors.source} hint={`How the consumer gave it: ${CONSENT_CAPTURE_SOURCES.join(", ")}.`}>
              <Input id="consent-source" value={draft.source} onChange={(e) => change({ source: e.target.value })} />
            </Field>
          </div>
          <Field id="consent-purpose" label="Purpose" error={errors.purpose}>
            <Input id="consent-purpose" value={draft.purpose} onChange={(e) => change({ purpose: e.target.value })} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save record</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
