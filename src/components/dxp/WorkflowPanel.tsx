/**
 * FR-6.2.03 and FR-6.2.04 on one entry: where it is, what stops it publishing,
 * the moves it can make and what happened to it. The buttons come from
 * `ENTRY_MOVES`, except Schedule, which a draft also shows so that it can refuse.
 */

import { useState } from "react";
import { CalendarClock, RefreshCw, Send } from "lucide-react";
import { toast } from "sonner";

import { SimulatedChip } from "@/components/programs/shared";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { ContentEntry, EntryState } from "@/data/enterprise/channelCreative";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import {
  ENTRY_MOVES, canArchiveEntries, canMakeMove, canMove, canScheduleEntries, entryAuthorId, heldByCheck, reviewHold, logForEntry, moveLabel, needsChangeNote, prohibitedRulesFor, type PublishCheck,
} from "@/data/enterprise/dxp";
import { TODAY } from "@/data/selectors/campaignSelectors";
import { fmtDate, fmtStamp, plural } from "@/lib/format";

import { EntryRoute } from "./previews";
import { BlockList, StateBadge, WarningLine } from "./shared";
import type { DxpEnv } from "./useDxpEnv";

/** Publish and Schedule have their own controls below the plain moves. */
const OWN_CONTROL: readonly EntryState[] = ["Published", "Scheduled"];

export function FailNextSwitch({ env }: { env: DxpEnv }) {
  return (
    <div className="flex items-center gap-2">
      {/* Off is the healthy state here, so it does not take the shared red-off look. */}
      <Switch
        id="dxp-fail-next"
        className="data-[state=checked]:bg-destructive data-[state=unchecked]:bg-input"
        checked={env.failNext}
        onCheckedChange={env.setFailNext}
        aria-label="Make the next delivery fail"
      />
      <Label htmlFor="dxp-fail-next" className="text-xs font-normal">Make the next delivery fail</Label>
      <SimulatedChip />
    </div>
  );
}

export function WorkflowPanel(props: {
  env: DxpEnv;
  entry: ContentEntry;
  /** The check on the form as typed, which is what the panel reports. */
  check: PublishCheck;
  dirty: boolean;
  onBlocked: () => void;
  onPublished: () => void;
}) {
  const { env, entry, check, dirty, onBlocked, onPublished } = props;
  const [refusal, setRefusal] = useState<string | null>(null);
  const [date, setDate] = useState("");
  const [archiving, setArchiving] = useState(false);
  /* DXP-001, XC-004: Back to draft asks what needs to change; Approve takes an optional comment. */
  const [confirming, setConfirming] = useState<EntryState | null>(null);

  const live = env.liveOf(entry.id);
  const schedule = env.schedules.records.find((s) => s.id === entry.id);
  const failure = env.failures.find((f) => f.entry.id === entry.id);
  const log = logForEntry(env.stateLog.records, entry.id);
  const author = entryAuthorId(env.stateLog.records, entry.id);
  const backTo = author && author !== env.actorId ? author : undefined;
  const rulesChecked = prohibitedRulesFor(entry.brandId, env.rules.records).length;
  /* DXP-003: Archive and Schedule are not shown to a role that cannot make them. */
  const plainMoves = ENTRY_MOVES[entry.state].filter(
    (to) => !OWN_CONTROL.includes(to) && (to !== "Archived" || canArchiveEntries(env.role)),
  );
  const canSchedule =
    canScheduleEntries(env.role) && (entry.state === "Draft" || entry.state === "In review" || canMove(entry.state, "Scheduled"));
  /* DXP-002: Send for review and Approve wait on the Publish check. */
  const hold = reviewHold(check);
  const canPublish = canMove(entry.state, "Published");
  const mayPublish = canPublish && canMakeMove(env.role, entry.state, "Published");

  const move = (to: EntryState, note = "") => {
    setConfirming(null);
    const refused = env.moveEntry(entry.id, to, note);
    setRefusal(refused);
    if (!refused) toast.success(`Moved to ${to.toLowerCase()}`);
  };

  const schedulePublish = () => {
    const refused = env.scheduleEntry(entry.id, date);
    setRefusal(refused);
    if (!refused) toast.success(`Scheduled for ${fmtDate(date)}`);
  };

  const publish = () => {
    if (dirty) {
      setRefusal("Save your changes before publishing.");
      return;
    }
    setRefusal(null);
    const result = env.publishEntry(entry.id);
    if (result.refusal) setRefusal(result.refusal);
    else if (result.check) onBlocked();
    else if (result.delivered) {
      onPublished();
      toast.success(`Version ${result.version} delivered to web and app (simulated)`);
    } else {
      toast.error(`Version ${result.version} failed to deliver. The live version has not changed.`);
    }
  };

  return (
    <Card>
      <CardHeading
        title="Workflow and publishing"
        right={
          <>
            <StateBadge state={entry.state} />
          </>
        }
        className="pb-2"
      />
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground" data-testid="live-line">
          {live ? `Live: v${live.version}, published ${fmtStamp(live.publishedAt)} UTC` : "Nothing live for this entry."}
          {schedule ? ` Publishes on ${fmtDate(schedule.publishOn)}.` : ""}
        </p>

        <EntryRoute env={env} entry={entry} />

        {failure && (
          <div role="alert" data-testid="delivery-failure" className="space-y-1.5 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
            <p className="font-medium">
              Delivery of v{failure.version} failed ({failure.status}).{" "}
              {failure.liveVersion > 0 ? `v${failure.liveVersion} is still live.` : "Nothing was live, so nothing changed."}
            </p>
            <p>Last success: {failure.lastSuccessAt ? `${fmtStamp(failure.lastSuccessAt)} UTC` : "none yet"}. The editor has been alerted.</p>
            {mayPublish && <Button size="sm" variant="outline" onClick={publish}><RefreshCw className="mr-1 h-3 w-3" aria-hidden="true" /> Retry delivery</Button>}
          </div>
        )}

        {refusal && <p role="alert" data-testid="move-refusal" className="rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">{refusal}</p>}

        <div className="space-y-1.5" data-testid="publish-check">
          <p className="text-xs font-medium">Publish check</p>
          {check.blocked ? (
            <BlockList quiet title={`${plural(check.summary.length, "item")} to fix before this can publish`} items={check.summary} />
          ) : (
            <p className="text-xs text-muted-foreground">Required fields and validation rules pass.</p>
          )}
          {check.guardrail.length === 0 && (
            <p className="text-xs text-muted-foreground">Guardrail check clear against {plural(rulesChecked, "prohibited rule")}.</p>
          )}
          {check.warnings.map((warning) => <WarningLine key={warning}>{warning}</WarningLine>)}
        </div>

        <div className="flex flex-wrap gap-2">
          {plainMoves.map((to) => {
            const allowed = canMakeMove(env.role, entry.state, to);
            const held = allowed && heldByCheck(entry.state, to) ? hold : null;
            return (
              <Button
                key={to}
                size="sm"
                variant="outline"
                disabled={!allowed || held !== null}
                title={allowed ? held ?? undefined : "Your role cannot make this move."}
                onClick={() =>
                  to === "Archived" && live
                    ? setArchiving(true)
                    : needsChangeNote(entry.state, to) || (entry.state === "In review" && to === "Approved")
                      ? setConfirming(to)
                      : move(to)
                }
              >
                {moveLabel(entry.state, to)}
              </Button>
            );
          })}
        </div>
        {hold && plainMoves.some((to) => heldByCheck(entry.state, to) && canMakeMove(env.role, entry.state, to)) && (
          <p className="text-xs text-muted-foreground" data-testid="review-hold">{hold}.</p>
        )}

        {canSchedule && (
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="dxp-schedule-date" className="text-xs">Publish on</Label>
              <Input id="dxp-schedule-date" type="date" className="h-8 w-40" min={TODAY} value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <Button size="sm" variant="outline" onClick={schedulePublish}>
              <CalendarClock className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Schedule
            </Button>
          </div>
        )}

        {canPublish && (
          <div className="space-y-2 rounded-md border p-3">
            <Button size="sm" disabled={!mayPublish} onClick={publish}>
              <Send className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> {moveLabel(entry.state, "Published")}
            </Button>
            <FailNextSwitch env={env} />
          </div>
        )}

        <div className="space-y-1 border-t pt-2">
          <p className="text-xs font-medium">State log</p>
          <ol className="space-y-1" data-testid="entry-log">
            {log.map((row) => (
              <li key={row.id} className="text-xs text-muted-foreground">
                {row.from === "New" ? "Created" : `${row.from} to ${row.to}`} · {env.personName(row.actorId)} · {fmtStamp(row.at)} UTC
                {row.note ? ` · ${row.note}` : ""}
              </li>
            ))}
          </ol>
        </div>
      </CardContent>

      {confirming && (
        <DecisionConfirm
          open
          verb={moveLabel(entry.state, confirming)}
          object={entry.title}
          title={confirming === "Draft" ? `Send ${entry.title} back to draft?` : undefined}
          consequence={
            confirming === "Draft"
              ? `It leaves ${entry.state.toLowerCase()} and needs review again.${backTo ? ` ${env.personName(backTo)} is told what needs to change.` : ""}`
              : "It is approved and can be scheduled or published. Your comment goes in the state log."
          }
          reasonRequired={confirming === "Draft"}
          reasonLabel={confirming === "Draft" ? "What needs to change? (required)" : "Comment (optional)"}
          onConfirm={(note) => move(confirming, note)}
          onCancel={() => setConfirming(null)}
        />
      )}

      <AlertDialog open={archiving} onOpenChange={setArchiving}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive this entry?</AlertDialogTitle>
            <AlertDialogDescription>
              {live ? `This takes v${live.version} off web and app.` : ""} It can be restored to draft, but it would need review and a new publish.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => move("Archived")}>Archive</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
