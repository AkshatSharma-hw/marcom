/** FR-9.2.03. Scale, fix or stop, with a reason and evidence. A fix needs a test window. */

import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import type { DecisionKind } from "@/data/enterprise/loop";
import {
  DECISION_KINDS, REVIEW_CHAIR_ROLE, decisionFromDraft, emptyDecisionDraft, linkableTests, nextPoolId,
  programBudgetPosition, programDecisionNotice, releaseFromDecision, suggestedRelease, testEvidencePath, validateDecisionDraft,
  type DecisionDraft, type DraftErrors,
} from "@/data/enterprise/programs";
import { fmtCurrency } from "@/lib/format";
import { getSeedDB } from "@/data/seed";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import type { Notification } from "@/data/types";
import { useCollection } from "@/store/DataStore";
import { ErrorSummary, Field, PickList } from "./shared";
import type { ProgramsEnv } from "./useProgramsEnv";

const NO_TEST = "none";

export interface DecisionTarget {
  programId?: string;
  testId?: string;
}

export function DecisionDialog(props: { env: ProgramsEnv; target: DecisionTarget; onClose: () => void }) {
  const { env, target, onClose } = props;
  const linked = env.tests.records.find((t) => t.id === target.testId);
  const [draft, setDraft] = useState<DecisionDraft>(() =>
    emptyDecisionDraft(linked?.programId ?? target.programId ?? "", linked),
  );
  const [errors, setErrors] = useState<DraftErrors>({});
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const change = (patch: Partial<DecisionDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const program = env.programs.records.find((p) => p.id === draft.programId);
  const currentBudget = program ? programBudgetPosition(program, env.pool.records).current : 0;
  const tests = linkableTests(draft.programId, env.tests.records);
  const programOptions = env.programs.records
    .filter((p) => p.status === "Active" || p.id === draft.programId)
    .filter((p) => p.id === draft.programId || env.scopedPrograms.includes(p));

  const pickDecision = (decision: DecisionKind) => {
    const blank = draft.releaseAmount.trim() === "";
    const suggested = decision === "Stop" && blank && program ? suggestedRelease(program, currentBudget, env.db) : null;
    change({ decision, ...(suggested === null ? {} : { releaseAmount: String(suggested) }) });
  };

  const pickTest = (value: string) => {
    const testId = value === NO_TEST ? "" : value;
    const usesTestPath = draft.evidenceLink === "" || draft.evidenceLink === testEvidencePath(draft.testId);
    change({ testId, ...(usesTestPath ? { evidenceLink: testId ? testEvidencePath(testId) : "" } : {}) });
  };

  const save = () => {
    const found = validateDecisionDraft(draft, {
      program,
      tests: env.tests.records,
      decisions: env.decisions.records,
      currentBudget,
    });
    setErrors(found);
    if (Object.values(found).some(Boolean) || !program || !env.canDecide) return;

    const decision = decisionFromDraft(draft, env.actorId);
    const id = env.decisions.createIn(decision, "DEC-");
    if (draft.testId) env.tests.updateIn(draft.testId, { decisionId: id });
    /* A decision closes this review, so the program's next one is the follow-up. */
    env.programs.updateIn(program.id, { reviewDate: decision.nextReviewDate });
    const released = draft.decision === "Stop" ? Number(draft.releaseAmount) : 0;
    if (released > 0) {
      env.pool.createIn(releaseFromDecision({ ...decision, id }, program, released, nextPoolId(env.pool.records, "REL")));
    }
    /* WF-005 step 4: the program's owner is told the decision and what it released. */
    const notice = programDecisionNotice({ decision: { ...decision, id }, program, released, at: DEMO_NOW_ISO });
    if (notice) notifications.createIn(notice);
    toast.success(`${draft.decision} decision recorded for ${program.name}`, {
      description: released > 0 ? `${fmtCurrency(released)} released to the central pool.` : undefined,
    });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Record a decision</DialogTitle>
          <DialogDescription>The review chair records one decision per program: scale, fix or stop.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <ErrorSummary errors={errors} />
          {target.testId && !linked && (
            <p role="status" className="rounded-md border p-3 text-xs text-muted-foreground">
              Test {target.testId} was not found, so choose the program yourself.
            </p>
          )}
          {linked?.decisionId && (
            <p role="status" className="rounded-md border p-3 text-xs text-muted-foreground">
              {linked.name} already has decision {linked.decisionId}. A new decision here will not replace that link.
            </p>
          )}
          {!env.canDecide && (
            <p role="status" className="rounded-md border border-warning/30 bg-warning/10 p-3 text-xs">
              The {REVIEW_CHAIR_ROLE} chairs the review, so only the {REVIEW_CHAIR_ROLE} can record this decision.
            </p>
          )}
          <PickList
            label="Program"
            value={draft.programId}
            onChange={(programId) => change({ programId, testId: "", evidenceLink: "" })}
            options={programOptions.map((p) => ({ value: p.id, label: p.name }))}
            placeholder="Choose a program"
            error={errors.programId}
          />
          <PickList
            label="Linked test"
            value={draft.testId || NO_TEST}
            onChange={pickTest}
            options={[{ value: NO_TEST, label: "No linked test" }, ...tests.map((t) => ({ value: t.id, label: `${t.id}: ${t.name}` }))]}
            error={errors.testId}
          />
          <Field label="Decision" error={errors.decision}>
            <RadioGroup
              aria-label="Decision"
              className="flex gap-4"
              value={draft.decision}
              onValueChange={(value) => pickDecision(value as DecisionKind)}
            >
              {DECISION_KINDS.map((kind) => (
                <Label key={kind} className="flex items-center gap-2 font-normal">
                  <RadioGroupItem value={kind} aria-label={kind} /> {kind}
                </Label>
              ))}
            </RadioGroup>
          </Field>
          {draft.decision === "Fix" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="window-start" label="Test window start" error={errors.windowStart}>
                <Input id="window-start" type="date" value={draft.windowStart} onChange={(e) => change({ windowStart: e.target.value })} />
              </Field>
              <Field id="window-end" label="Test window end" error={errors.windowEnd}>
                <Input id="window-end" type="date" value={draft.windowEnd} onChange={(e) => change({ windowEnd: e.target.value })} />
              </Field>
            </div>
          )}
          {draft.decision === "Stop" && (
            <Field
              id="release-amount"
              label="Budget to release to the central pool"
              error={errors.releaseAmount}
              hint={`This program holds ${fmtCurrency(currentBudget)}. The suggestion is what it has not yet committed.`}
            >
              <Input id="release-amount" inputMode="decimal" value={draft.releaseAmount} onChange={(e) => change({ releaseAmount: e.target.value })} />
            </Field>
          )}
          <Field id="decision-reason" label="Reason" error={errors.reason}>
            <Textarea id="decision-reason" rows={3} value={draft.reason} onChange={(e) => change({ reason: e.target.value })} />
          </Field>
          <Field id="decision-evidence" label="Evidence link" error={errors.evidenceLink} hint="An in-app path, such as /experiments?test=EXP-001.">
            <Input id="decision-evidence" value={draft.evidenceLink} onChange={(e) => change({ evidenceLink: e.target.value })} />
          </Field>
          <Field id="decision-next" label="Next review date" error={errors.nextReviewDate} hint="The outcome of this decision is due back on this date.">
            <Input id="decision-next" type="date" value={draft.nextReviewDate} onChange={(e) => change({ nextReviewDate: e.target.value })} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={!env.canDecide}>Save decision</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
