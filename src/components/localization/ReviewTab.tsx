/**
 * FR-6.4.03. The local reviewer checks culture, local legal checks claims and legal
 * wording, and the last to sign approves the task. Either can return it, and a
 * return without a comment writes nothing.
 */

import { useState } from "react";
import { CheckCircle2, ClipboardCheck, Undo2 } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CardHeading } from "@/components/platform/CardHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  REVIEW_CHECKS, checksOutstanding, checksOwnedBy, draftState, reviewRefusal, sourceTerms, targetTerms, validateReturn,
  type ReviewCheckKey, type ReviewRecord, type TranslationTask,
} from "@/data/enterprise/localization";
import { fmtDateShort, fmtStamp } from "@/lib/format";

import { TaskRoute } from "./previews";
import { DraftBadge, FlagLine, MarkedText, Refusal } from "./shared";
import type { LocalizationActions, LocalizationEnv } from "./useLocalizationEnv";

interface QueueRow {
  id: string;
  task: TranslationTask;
  title: string;
  market: string;
  waitingOn: string;
}

interface LogRow extends ReviewRecord {
  title: string;
  market: string;
  actor: string;
}

const DECISION_TONE: Record<ReviewRecord["decision"], string> = { Passed: "In progress", Approved: "Approved", Returned: "Rework" };

function ReviewPanel({ env, task }: { env: LocalizationEnv; task: TranslationTask }) {
  const [ticked, setTicked] = useState<ReviewCheckKey[]>([]);
  const [comment, setComment] = useState("");
  const [commentError, setCommentError] = useState<string | undefined>();
  const [refusal, setRefusal] = useState<string | null>(null);

  const entry = env.entryOf(task.entryId);
  if (!entry) return <Refusal>The source entry for this task no longer exists.</Refusal>;

  const glossary = env.termsFor(task);
  const labelOf = env.labelFor(task);
  const owned = checksOwnedBy(task, env.actor.id);
  const mine = owned.filter((key) => !task.signOffs[key]);
  const mayDecide = reviewRefusal(task, env.actor.id) === null;
  const finishes = checksOutstanding(task).every((key) => mine.includes(key));

  const approve = () => {
    setCommentError(undefined);
    const refused = env.passChecks(task.id, ticked, comment);
    setRefusal(refused);
    if (!refused) toast.success(finishes ? "Approved" : "Your checks are passed. Waiting on the other reviewer.");
  };

  const sendBack = () => {
    const missing = validateReturn(comment);
    setCommentError(missing ?? undefined);
    if (missing) return;
    const refused = env.returnTask(task.id, comment);
    setRefusal(refused);
    if (!refused) toast.success("Returned to the translator");
  };

  return (
    <Card data-testid="review-panel">
      <CardHeader className="space-y-1 pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>{entry.title}, {env.marketOf(task.marketId).name}</CardTitle>
          <DraftBadge task={task} />
        </div>
        {draftState(task) === "Machine draft" && <FlagLine>This is a simulated machine draft, not a translation. Your approval is the human approval it needs.</FlagLine>}
      </CardHeader>
      <CardContent className="space-y-3">
        <TaskRoute env={env} task={task} />
        <ErrorSummary errors={{ comment: commentError }} />
        {refusal && <Refusal>{refusal}</Refusal>}

        {env.keysOf(task).map((key) => (
          <div key={key} className="grid gap-3 border-t pt-2 md:grid-cols-2">
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">{labelOf(key)}, source</p>
              <MarkedText locale={entry.locale} text={entry.fields[key]} terms={sourceTerms(glossary, entry.locale)} />
            </div>
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">{labelOf(key)}, {task.locale}</p>
              {(task.target[key] ?? "").trim() ? (
                <MarkedText locale={task.locale} text={task.target[key]} terms={targetTerms(glossary, task.locale, entry.locale)} />
              ) : (
                <FlagLine>No target text. This field would fall back to the source language.</FlagLine>
              )}
            </div>
          </div>
        ))}

        <fieldset className="space-y-2 border-t pt-3">
          <legend className="text-xs font-medium">Checks</legend>
          {REVIEW_CHECKS.map((check) => {
            const signedBy = task.signOffs[check.key];
            const isMine = mine.includes(check.key);
            return (
              <div key={check.key} className="flex items-start gap-2" data-testid="review-check" data-check={check.key}>
                <Checkbox
                  id={`loc-check-${check.key}`}
                  className="mt-0.5"
                  checked={!!signedBy || ticked.includes(check.key)}
                  disabled={!isMine || !mayDecide}
                  onCheckedChange={(on) => setTicked((t) => (on === true ? [...t, check.key] : t.filter((k) => k !== check.key)))}
                />
                <div>
                  <Label htmlFor={`loc-check-${check.key}`} className="font-normal">{check.label}</Label>
                  <p className="text-xs text-muted-foreground">
                    {check.hint} {signedBy ? `Passed by ${env.personName(signedBy)}.` : `For ${env.personName(task[check.lane])}.`}
                  </p>
                </div>
              </div>
            );
          })}
        </fieldset>

        {mayDecide ? (
          <>
            <Field id="loc-review-comment" label="Comment" error={commentError} hint="Required to return. Optional to approve.">
              <Textarea id="loc-review-comment" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={mine.length === 0} onClick={approve}>
                <CheckCircle2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> {finishes ? "Approve" : "Pass my checks"}
              </Button>
              <Button size="sm" variant="outline" onClick={sendBack}>
                <Undo2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Return with comment
              </Button>
            </div>
          </>
        ) : (
          <p className="text-xs text-muted-foreground" data-testid="review-read-only">
            Read only. {env.personName(task.reviewerId)} and {env.personName(task.legalId)} decide this task.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

export function ReviewTab({ env, actions, taskId }: { env: LocalizationEnv; actions: LocalizationActions; taskId: string | null }) {
  const queue = env.visibleTasks.filter((t) => t.status === "In review");
  const selected = queue.find((t) => t.id === taskId);
  const scoped = new Set(env.visibleTasks.map((t) => t.id));

  const rows = queue.map((task): QueueRow => {
    const lanes = new Set(checksOutstanding(task).map((key) => task[REVIEW_CHECKS.find((c) => c.key === key)?.lane ?? "reviewerId"]));
    return {
      id: task.id,
      task,
      title: env.entryTitle(task.entryId),
      market: env.marketOf(task.marketId).name,
      waitingOn: [...lanes].map(env.personName).join(", "),
    };
  });

  const log = env.reviews.records.filter((r) => scoped.has(r.taskId)).map((review): LogRow => {
    const task = env.taskOf(review.taskId) as TranslationTask;
    return { ...review, title: env.entryTitle(task.entryId), market: env.marketOf(task.marketId).name, actor: env.personName(review.actorId) };
  });

  const columns: Column<QueueRow>[] = [
    {
      key: "title",
      label: "Source item",
      sort: (r) => r.title,
      csv: (r) => r.title,
      cell: (r) => (
        <button type="button" className="text-left font-medium text-info hover:underline" onClick={() => actions.openTask("review", r.id)}>
          {r.title}
        </button>
      ),
    },
    { key: "market", label: "Market", sort: (r) => r.market, csv: (r) => r.market, cell: (r) => r.market },
    { key: "draft", label: "Text", sort: (r) => draftState(r.task), csv: (r) => draftState(r.task), cell: (r) => <DraftBadge task={r.task} /> },
    { key: "waiting", label: "Waiting on", sort: (r) => r.waitingOn, csv: (r) => r.waitingOn, cell: (r) => r.waitingOn },
    { key: "due", label: "Due", sort: (r) => r.task.dueDate, csv: (r) => r.task.dueDate, cell: (r) => fmtDateShort(r.task.dueDate) },
  ];

  const logColumns: Column<LogRow>[] = [
    { key: "at", label: "When", sort: (r) => r.at, csv: (r) => r.at, cell: (r) => `${fmtStamp(r.at)} UTC` },
    { key: "title", label: "Source item", sort: (r) => r.title, csv: (r) => r.title, cell: (r) => r.title },
    { key: "market", label: "Market", sort: (r) => r.market, csv: (r) => r.market, cell: (r) => r.market },
    { key: "decision", label: "Decision", sort: (r) => r.decision, csv: (r) => r.decision, cell: (r) => <StatusBadge status={DECISION_TONE[r.decision]}>{r.decision}</StatusBadge> },
    { key: "actor", label: "Reviewer", sort: (r) => r.actor, csv: (r) => r.actor, cell: (r) => r.actor },
    { key: "checks", label: "Checks", csv: (r) => r.checks.join(" "), cell: (r) => r.checks.map((key) => REVIEW_CHECKS.find((c) => c.key === key)?.label).join(", ") },
    { key: "comment", label: "Comment", csv: (r) => r.comment, cell: (r) => r.comment },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeading title="Waiting on local review" tone="warning" className="pb-2" />
        <CardContent>
          <DataList
            id="loc-review"
            rows={rows}
            columns={columns}
            text={(r) => `${r.title} ${r.market} ${r.waitingOn}`}
            empty={
              <EmptyState
                icon={ClipboardCheck}
                title="Tasks sent for review show here"
                hint="A translator sends a task here from the editor."
                action={{ label: "Open the editor", onClick: () => actions.openTab("editor") }}
              />
            }
          />
        </CardContent>
      </Card>
      {selected && <ReviewPanel key={selected.id} env={env} task={selected} />}
      {log.length > 0 && (
        <Card>
          <CardHeading title="Review history" className="pb-2" />
          <CardContent>
            <DataList id="loc-review-log" rows={log} columns={logColumns} text={(r) => `${r.title} ${r.market} ${r.actor} ${r.comment}`} statusOf={(r) => r.decision} statusLabel="decisions" empty={null} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
