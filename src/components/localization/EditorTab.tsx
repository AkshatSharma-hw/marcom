/**
 * FR-6.4.02. Source and target side by side with glossary terms marked. A machine
 * draft is a labelled placeholder, and stays marked as a draft until a human
 * reviewer approves it, whoever edits it in the meantime.
 */

import { useEffect, useState } from "react";
import { Bot, FileText, Save, SendHorizontal } from "lucide-react";
import { toast } from "sonner";

import { BlockList } from "@/components/dxp/shared";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { LocaleChip } from "@/components/marcomm/LocaleText";
import { PickList, SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  avoidHits, draftState, isEditableTask, sourceTerms, targetTerms, termsUsed, toneRulesFor, wordingBlocks, type TranslationTask,
} from "@/data/enterprise/localization";
import { fmtDateShort } from "@/lib/format";
import { localeDir, localeScript } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { MarketPreviewPair, TaskRoute } from "./previews";
import { PublishPanel } from "./PublishPanel";
import { DraftBadge, FlagLine, MarkedText, MarketStatusBadge, Refusal, SimulatedNote } from "./shared";
import type { LocalizationActions, LocalizationEnv } from "./useLocalizationEnv";

const SCRIPT_FACE = { arabic: "font-rtl", cjk: "font-cjk" } as const;

function TaskEditor({ env, task }: { env: LocalizationEnv; task: TranslationTask }) {
  const [form, setForm] = useState<Record<string, string>>(task.target);
  const [refusal, setRefusal] = useState<string | null>(null);
  useEffect(() => setForm(task.target), [task.target]);

  const entry = env.entryOf(task.entryId);
  if (!entry) return <Refusal>The source entry for this task no longer exists.</Refusal>;

  const market = env.marketOf(task.marketId);
  const keys = env.keysOf(task);
  const labelOf = env.labelFor(task);
  const glossary = env.termsFor(task);
  const fromSource = sourceTerms(glossary, entry.locale);
  const inTarget = targetTerms(glossary, task.locale, entry.locale);
  const editable = isEditableTask(task) && env.canTranslateTask(task);
  const allText = keys.map((key) => form[key] ?? "").join("\n");
  const avoided = avoidHits(allText, glossary, task.locale);
  const typed = Object.fromEntries(keys.map((key) => [key, form[key] ?? ""]));
  const wording = wordingBlocks(task.brandId, typed, env.rules.records, labelOf);
  const tones = toneRulesFor(entry, env.toneRules.records);
  const script = localeScript(task.locale);

  const run = (done: string, refused: string | null) => {
    setRefusal(refused);
    if (!refused) toast.success(done);
  };

  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <div className="space-y-3 xl:col-span-2">
        <Card>
          <CardHeading
            title={<>{entry.title}</>}
            beside={
              <>
                <MarketStatusBadge status={task.status} />
                <DraftBadge task={task} />
              </>
            }
            description={
              <>
                {market.name} · {env.brandName(task.brandId)} · due {fmtDateShort(task.dueDate)} · {env.agencyName(task.vendorAgencyId)} · reviewer {env.personName(task.reviewerId)} · legal {env.personName(task.legalId)}
              </>
            }
            className="pb-2"
          />
          <CardContent className="space-y-3">
            <TaskRoute env={env} task={task} />
            {draftState(task) === "Machine draft" && (
              <p data-testid="machine-draft-banner" className="rounded-md border border-warning/30 bg-warning/5 p-2 text-xs text-warning">
                Machine draft. This is a simulated placeholder that keeps the source text and its glossary terms. It is not a translation, and it stays a draft until a human reviewer approves it.
              </p>
            )}
            {task.returnComment && editable && (
              <p data-testid="return-comment" className="rounded-md border border-warning/30 bg-warning/5 p-2 text-xs text-warning">Returned in review: {task.returnComment}</p>
            )}
            {refusal && <Refusal>{refusal}</Refusal>}

            <div className="hidden gap-3 md:grid md:grid-cols-2">
              <p className="flex items-center gap-1 text-xs font-medium">Source <LocaleChip locale={entry.locale} /></p>
              <p className="flex items-center gap-1 text-xs font-medium">Target <LocaleChip locale={task.locale} /></p>
            </div>
            {keys.map((key) => (
              <div key={key} className="grid gap-3 border-t pt-3 md:grid-cols-2" data-testid="editor-field" data-field={key}>
                <div className="space-y-1" data-testid="source-pane">
                  <p className="text-xs text-muted-foreground">{labelOf(key)}</p>
                  <MarkedText locale={entry.locale} text={entry.fields[key]} terms={fromSource} />
                </div>
                <div className="space-y-1.5" data-testid="target-pane">
                  {editable ? (
                    <>
                      <Label htmlFor={`loc-target-${key}`} className="text-xs font-normal text-muted-foreground">{labelOf(key)}, {task.locale}</Label>
                      <Textarea
                        id={`loc-target-${key}`}
                        rows={key === "body" ? 4 : 2}
                        dir={localeDir(task.locale)}
                        lang={task.locale}
                        className={cn(script && SCRIPT_FACE[script])}
                        value={form[key] ?? ""}
                        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                      />
                    </>
                  ) : (
                    <p className="text-xs text-muted-foreground">{labelOf(key)}, {task.locale}</p>
                  )}
                  {(form[key] ?? "").trim() ? (
                    <MarkedText locale={task.locale} text={form[key]} terms={inTarget} />
                  ) : (
                    <FlagLine>No target text. This field would fall back to the source language.</FlagLine>
                  )}
                </div>
              </div>
            ))}

            {editable && (
              <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                <Button size="sm" variant="outline" onClick={() => run("Machine draft added to the empty fields (simulated)", env.runMachineDraft(task.id, form))}>
                  <Bot className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Create machine draft
                </Button>
                <ExternalDataLabel feed="m6.4-machine-draft" compact />
                <SimulatedChip />
                <Button size="sm" variant="outline" onClick={() => run("Target text saved", env.saveTarget(task.id, form))}>
                  <Save className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Save
                </Button>
                <Button size="sm" onClick={() => run("Sent for local review", env.submitForReview(task.id, form))}>
                  <SendHorizontal className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Send for review
                </Button>
              </div>
            )}
            <SimulatedNote>Seeded target text is sample copy for the demo and a machine draft is a placeholder. Neither is a real translation.</SimulatedNote>
          </CardContent>
        </Card>
        <MarketPreviewPair env={env} task={task} entry={entry} target={form} />
      </div>

      <div className="space-y-3">
        <Card>
          <CardHeading title="Glossary for this market" className="pb-2" />
          <CardContent className="space-y-2">
            <p className="text-xs text-muted-foreground">{env.glossaryOf(task.glossaryId)?.name}. Marked in the text, approved rendering on hover.</p>
            <ul className="space-y-1" data-testid="terms-in-use">
              {termsUsed(allText, inTarget).map((term) => (
                <li key={term.id} className="text-xs"><span className="font-medium">{term.term}</span> <span className="text-muted-foreground">{term.approved}</span></li>
              ))}
            </ul>
            {avoided.map((hit) => <FlagLine key={`${hit.termId}-${hit.found}`}>Avoid "{hit.found}". Use "{hit.approved}".</FlagLine>)}
            <BlockList quiet title="Prohibited wording" items={wording.map((w) => w.message)} testId="editor-wording" />
          </CardContent>
        </Card>

        <Card>
          <CardHeading title="Tone rules" className="pb-2" />
          <CardContent>
            {tones.length === 0 && <p className="text-xs text-muted-foreground">This entry has no persona, so no tone rule applies.</p>}
            <ul className="space-y-1.5" data-testid="tone-rules">
              {tones.map((tone) => (
                <li key={tone.id} className="text-xs"><span className="font-medium">{env.personaName(tone.personaId)}:</span> <span className="text-muted-foreground">{tone.rule}</span></li>
              ))}
            </ul>
          </CardContent>
        </Card>

        {!env.isVendor && <PublishPanel env={env} task={task} />}
      </div>
    </div>
  );
}

export function EditorTab({ env, actions, taskId }: { env: LocalizationEnv; actions: LocalizationActions; taskId: string | null }) {
  const task = env.visibleTasks.find((t) => t.id === taskId);
  const options = env.visibleTasks.map((t) => ({ value: t.id, label: `${env.entryTitle(t.entryId)}, ${env.marketOf(t.marketId).name}` }));

  if (options.length === 0) {
    return (
      <EmptyState
        icon={FileText}
        title="The editor opens a translation task"
        hint="Source and target sit side by side here once a task exists."
        action={env.canRequest ? { label: "New translation request", onClick: () => actions.newRequest() } : undefined}
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="max-w-md">
        <PickList id="loc-task" label="Task" value={task?.id ?? ""} onChange={(id) => actions.openTask("editor", id)} placeholder="Choose a task" options={options} />
      </div>
      {task ? <TaskEditor key={task.id} env={env} task={task} /> : <p className="text-sm text-muted-foreground">Choose a task to open it side by side.</p>}
    </div>
  );
}
