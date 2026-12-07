/** FR-7.2.04. A contact's record: its stage, its history and the move form. */

import { useState } from "react";
import { toast } from "sonner";

import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  STAGE_REASON_CODES, contactView, hasErrors, isBackwardMove, planStageMove, stageHistoryOf, stagePath, stageTargets,
  validateStageMove,
  type DraftErrors,
} from "@/data/enterprise/automation";
import type { Individual, LifecycleStageName } from "@/data/enterprise/customerData";
import { fmtDateShort, fmtStamp } from "@/lib/format";
import { ErrorSummary, MaskedValue, Note, PickList, SectionTitle, StageBadge } from "./shared";
import type { AutomationEnv } from "./useAutomationEnv";

export function StageDialog(props: { env: AutomationEnv; person: Individual; onClose: () => void }) {
  const { env, person, onClose } = props;
  const [to, setTo] = useState<LifecycleStageName | "">("");
  const [reasonCode, setReasonCode] = useState("");
  const [errors, setErrors] = useState<DraftErrors>({});

  const lead = env.leadOf(person.id);
  const isContact = Boolean(lead);
  const view = contactView(person, env.role);
  const from = person.lifecycleStage;
  const history = stageHistoryOf(person.id, env.stageLog.records);
  const backward = Boolean(to) && isBackwardMove(from, to as LifecycleStageName);

  /* The path this person is on, read from the stage log: a stage they stood in
     carries the date they last entered it, and one they came in past was never
     theirs, so it reads as skipped rather than done. */
  const path = stagePath(isContact);
  const position = path.indexOf(from);
  const route: WorkflowStep[] = position < 0 ? [] : path.map((stage, index) => {
    const entered = [...history].reverse().find((row) => row.to === stage);
    return {
      id: stage,
      label: stage,
      state: index === position ? "current" : index > position ? "upcoming" : entered ? "done" : "skipped",
      meta: entered ? fmtDateShort(entered.at) : undefined,
    };
  });

  const save = () => {
    const found = validateStageMove({
      from,
      to,
      reasonCode,
      isContact,
      score: lead?.score ?? null,
      responded: Boolean(lead?.respondedAt),
    });
    setErrors(found);
    if (hasErrors(found) || !to) return;
    const { log, leadPatch } = planStageMove(
      { person, to, reasonCode, actorStakeholderId: env.actorId, lead, rules: env.rules.records },
      env.nowIso,
    );
    env.individuals.updateIn(person.id, { lifecycleStage: to });
    env.stageLog.createIn(log, "STG-");
    if (lead && leadPatch) env.leads.updateIn(lead.id, leadPatch);
    toast.success(`${person.name} moved to ${to}`);
    onClose();
  };

  const facts: [string, React.ReactNode][] = [
    ["Email", <MaskedValue key="email" value={view.email} masked={view.masked} />],
    ["Phone", <MaskedValue key="phone" value={view.phone} masked={view.masked} />],
    ["Region", env.regionName(person.regionId)],
    ...(lead ? ([["Account", env.accountName(lead.accountId)], ["Score", lead.score]] as [string, React.ReactNode][]) : []),
  ];

  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{person.name}</SheetTitle>
          <SheetDescription>{person.id}</SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-4 text-sm">
          <div className="flex items-center gap-2" data-testid="record-stage">
            <span className="text-xs text-muted-foreground">Lifecycle stage</span>
            <StageBadge stage={from} />
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>

          {route.length > 0 && (
            <div className="space-y-1.5">
              <SectionTitle>Lifecycle path</SectionTitle>
              <WorkflowPreview steps={route} label={`Lifecycle path of ${person.name}`} />
            </div>
          )}

          {env.canChangeStage ? (
            <div className="space-y-3 rounded-md border p-3">
              <SectionTitle>Change stage</SectionTitle>
              <ErrorSummary errors={errors} />
              <PickList
                label="New stage"
                value={to}
                onChange={(value) => { setTo(value as LifecycleStageName); setErrors({}); }}
                options={stageTargets(from, isContact).map((stage) => ({
                  value: stage,
                  label: isBackwardMove(from, stage) ? `${stage} (backward)` : stage,
                }))}
                placeholder="Choose a stage"
                error={errors.to}
              />
              {backward && (
                <PickList
                  label="Reason code"
                  value={reasonCode}
                  onChange={setReasonCode}
                  options={STAGE_REASON_CODES.map((code) => ({ value: code, label: code }))}
                  placeholder="Choose a reason"
                  hint="A move backward needs a reason code."
                  error={errors.reasonCode}
                />
              )}
              <Button size="sm" onClick={save}>Save stage</Button>
            </div>
          ) : (
            <Note>Your role can read stages. The Campaign Manager and the CMO can change them.</Note>
          )}

          <div className="space-y-1">
            <SectionTitle>Stage history</SectionTitle>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow><TableHead>When</TableHead><TableHead>Move</TableHead><TableHead>Reason</TableHead><TableHead>By</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  {history.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>{fmtStamp(row.at)} UTC</TableCell>
                      <TableCell>{row.from ? `${row.from} to ${row.to}` : `Entered at ${row.to}`}</TableCell>
                      <TableCell>{row.reasonCode || "None needed"}</TableCell>
                      <TableCell>{row.actorStakeholderId ? env.personName(row.actorStakeholderId) : row.origin}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
