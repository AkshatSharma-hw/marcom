/** FR-5.2.03 and FR-5.2.04. The brand's frequency cap, and what the consent gate has done. */

import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  capDraftOf, capPatchOf, capPolicyFor, hasErrors, stepGateRows, validateCapDraft, type CapDraft, type DraftErrors,
  type OrchestrationJourney,
} from "@/data/enterprise/orchestration";
import { SYNC_WINDOW_HOURS } from "@/data/enterprise/privacy";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import { fmtDateShort, plural } from "@/lib/format";
import { ErrorSummary, Field, Note, RoleNote, SectionTitle } from "./shared";
import type { OrchestrationEnv } from "./useOrchestrationEnv";

function CapForm({ env, brandId }: { env: OrchestrationEnv; brandId: string }) {
  const policy = capPolicyFor(brandId, env.capPolicies.records);
  const [draft, setDraft] = useState<CapDraft>(() => capDraftOf(policy));
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<CapDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const canSave = env.canEditCap(brandId);

  const save = () => {
    const found = validateCapDraft(draft);
    setErrors(found);
    if (hasErrors(found)) return;
    const patch = capPatchOf(draft);
    const saved = env.saveCap(brandId, () => {
      if (env.capPolicies.records.some((p) => p.id === policy.id)) env.capPolicies.updateIn(policy.id, patch);
      else env.capPolicies.createIn({ ...policy, ...patch });
    });
    if (saved) toast.success("Frequency cap saved. It applies from the next send decision.");
  };

  const number = (id: keyof CapDraft, label: string) => (
    <Field id={`cap-${id}`} label={label} error={errors[id]}>
      <Input id={`cap-${id}`} inputMode="numeric" disabled={!canSave} value={draft[id]} onChange={(e) => change({ [id]: e.target.value })} />
    </Field>
  );

  return (
    <div className="space-y-3">
      <div>
        <SectionTitle>Frequency cap for {env.brandName(brandId)}</SectionTitle>
        <Note>
          Counted per profile on the send ledger, across all of this brand's journeys, at the moment of each send. A profile at
          either limit does not receive the next message, and the skip is logged.
        </Note>
      </div>
      <ErrorSummary errors={errors} />
      <div className="grid gap-3 sm:grid-cols-2">
        {number("perChannelMax", "Per channel: messages")}
        {number("perChannelDays", "Per channel: in days")}
        {number("acrossMax", "Across channels: messages")}
        {number("acrossDays", "Across channels: in days")}
      </div>
      {canSave && <Button size="sm" onClick={save}>Save cap</Button>}
    </div>
  );
}

function ConsentReviewCard({ env, journey }: { env: OrchestrationEnv; journey: OrchestrationJourney }) {
  const { consentReview } = journey;
  const review = () => {
    env.saveJourney(journey.id, { consentReview: { byStakeholderId: env.actorId, at: DEMO_NOW_ISO } });
    toast.success("Consent rules marked as reviewed");
  };
  return (
    <Card>
      <CardContent className="space-y-2 p-3">
        <SectionTitle>Consent rules</SectionTitle>
        <Note>
          Every send asks the one consent rule for this channel, brand and market, reading consent through the identity graph, so a
          withdrawal on a merged profile still counts. Consent is read at each send, so a withdrawal that lands stops the next
          simulated day's messages, inside the {SYNC_WINDOW_HOURS}-hour sync window.
        </Note>
        <div className="flex flex-wrap items-center gap-2">
          {consentReview ? (
            <StatusBadge status="Completed">Reviewed by {env.personName(consentReview.byStakeholderId)}, {fmtDateShort(consentReview.at)}</StatusBadge>
          ) : (
            <StatusBadge status="In review">Waiting for legal review</StatusBadge>
          )}
          {env.canReview && !consentReview && <Button size="sm" variant="outline" onClick={review}>Mark consent rules reviewed</Button>}
        </div>
        <Note>The spec's legal reviewer maps to Legal/Compliance Reviewer. A missing review does not block activation.</Note>
      </CardContent>
    </Card>
  );
}

export function GatesTab({ env, journey }: { env: OrchestrationEnv; journey: OrchestrationJourney }) {
  const rows = stepGateRows(journey, env.scopedLedger, env.context.channels);
  const logged = env.enforcement.records.filter((r) => r.gate === "Journey send" && r.subject.startsWith(`${journey.name}:`)).length;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-3">
        <RoleNote env={env} />
        <CapForm key={journey.brandId} env={env} brandId={journey.brandId} />
      </div>
      <div className="space-y-3">
        <ConsentReviewCard env={env} journey={journey} />
        <div className="space-y-1">
          <SectionHeading
            icon={<ShieldCheck />}
            title="What the gates did at each message"
            summary={`${plural(rows.length, "message step")} · ${rows.reduce((sum, r) => sum + r.consentSkips + r.capSkips, 0)} skipped`}
          />
          <div className="overflow-x-auto rounded-md border">
            <Table data-testid="gate-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Step</TableHead>
                  <TableHead>Channel</TableHead>
                  <TableHead className="text-right">Passed</TableHead>
                  <TableHead className="text-right">Consent skips</TableHead>
                  <TableHead className="text-right">Cap skips</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.stepId}>
                    <TableCell>{r.label}</TableCell>
                    <TableCell>{r.channel}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.sent}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.consentSkips}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.capSkips}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {rows.length === 0 && <Note>This journey has no message step yet, so no gate has run.</Note>}
          <Note>
            Simulated: no message was sent. Seeded history sits in the ledger. Simulated days add to the privacy enforcement log under
            the gate Journey send: {logged} {logged === 1 ? "row" : "rows"} so far for this journey.
          </Note>
        </div>
      </div>
    </div>
  );
}
