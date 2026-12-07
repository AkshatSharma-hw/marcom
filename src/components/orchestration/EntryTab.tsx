/**
 * FR-5.2.02 and FR-5.2.05. Who enters, how many a day, and the holdout. The figures
 * follow the form as it is typed, so the volume shows before anything is saved.
 */

import { useState } from "react";
import { Lock } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  MAX_HOLDOUT_PCT, brandPersonaIds, entryDraftOf, entryEventOptions, entryProblems, entryRuleFromDraft, fmtPercent, hasErrors, holdoutLocked,
  isEditable, isSharedWith, planHoldoutChange, usableAudiences, validateEntryDraft, volumeCheck, type DraftErrors, type EntryDraft,
  type EntryKind, type OrchestrationJourney,
} from "@/data/enterprise/orchestration";
import { fmtDateShort } from "@/lib/format";
import { ErrorSummary, Field, Note, PickList, RoleNote, SectionTitle, Stat, WarningNote } from "./shared";
import type { OrchestrationEnv } from "./useOrchestrationEnv";

export function EntryTab({ env, journey }: { env: OrchestrationEnv; journey: OrchestrationJourney }) {
  const [draft, setDraft] = useState<EntryDraft>(() => entryDraftOf(journey));
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<EntryDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const editable = env.canEditJourney(journey) && isEditable(journey);
  const locked = holdoutLocked(journey);
  const unit = env.unitOf(journey);
  const subject = { ...journey, entry: entryRuleFromDraft(draft) };
  const valid = !hasErrors(validateEntryDraft(draft));
  const volume = volumeCheck(subject, env.context);
  const problems = valid ? entryProblems(subject, env.context) : [];

  const audiences = usableAudiences(journey.brandId, env.context);
  const events = entryEventOptions(journey.brandId, env.context);
  const personas = brandPersonaIds(journey.brandId, env.context);

  const save = () => {
    const found = validateEntryDraft(draft);
    const holdout = planHoldoutChange(journey, draft.holdout);
    if (holdout.ok === false) found.holdout = holdout.error;
    setErrors(found);
    if (hasErrors(found) || holdout.ok === false) return;
    env.saveJourney(journey.id, { entry: entryRuleFromDraft(draft), ...holdout.patch });
    toast.success("Entry rule saved");
  };

  const togglePersona = (id: string, on: boolean) =>
    change({ personaIds: on ? [...draft.personaIds, id] : draft.personaIds.filter((p) => p !== id) });

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="space-y-3">
        <RoleNote env={env} />
        <ErrorSummary errors={errors} />
        <fieldset disabled={!editable} className="space-y-3">
          <div className="space-y-1.5">
            <Label>Entry is set by</Label>
            <RadioGroup
              className="flex gap-4"
              value={draft.kind}
              disabled={!editable}
              onValueChange={(kind) => change({ kind: kind as EntryKind })}
            >
              {(["audience", "event"] as const).map((kind) => (
                <div key={kind} className="flex items-center gap-1.5">
                  <RadioGroupItem value={kind} id={`entry-${kind}`} />
                  <Label htmlFor={`entry-${kind}`} className="font-normal">{kind === "audience" ? "Audience membership" : "An event"}</Label>
                </div>
              ))}
            </RadioGroup>
          </div>

          {draft.kind === "audience" ? (
            <PickList
              label="Entry audience"
              value={draft.audienceId}
              onChange={(audienceId) => change({ audienceId })}
              options={audiences.map((a) => ({
                value: a.id,
                label: isSharedWith(a.id, journey.brandId, env.context.shares) ? `${a.name} (shared by ${env.brandName(a.brandId)})` : a.name,
              }))}
              error={errors.audienceId}
              hint="This brand's active audiences and those shared with it. A shared audience is read against this brand's own profiles."
            />
          ) : (
            <PickList
              label="Entry event"
              value={draft.eventKey}
              onChange={(eventKey) => change({ eventKey })}
              options={events.map((e) => ({ value: e.key, label: e.label }))}
              error={errors.eventKey}
              hint="Events from the customer data platform (M2.2) and behaviour tracking (M3.3)."
            />
          )}

          <div className="space-y-1.5">
            <Label>Personas</Label>
            <Note>Leave all clear to admit every persona. Persona is held per brand on the profile.</Note>
            <div className="grid gap-1 sm:grid-cols-2">
              {personas.map((id) => (
                <div key={id} className="flex items-center gap-2">
                  <Checkbox
                    id={`persona-${id}`}
                    disabled={!editable}
                    checked={draft.personaIds.includes(id)}
                    onCheckedChange={(on) => togglePersona(id, on === true)}
                  />
                  <Label htmlFor={`persona-${id}`} className="text-xs font-normal">{env.personaName(id)}</Label>
                </div>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="daily-limit" label="Daily limit" error={errors.dailyLimit}>
              <Input id="daily-limit" inputMode="numeric" value={draft.dailyLimit} onChange={(e) => change({ dailyLimit: e.target.value })} />
            </Field>
            {draft.kind === "audience" && (
              <Field id="admit-days" label="Admit members over (days)" error={errors.admitOverDays} hint="Spreading entry lowers the daily volume.">
                <Input id="admit-days" inputMode="numeric" value={draft.admitOverDays} onChange={(e) => change({ admitOverDays: e.target.value })} />
              </Field>
            )}
          </div>
        </fieldset>

        <div className="space-y-1.5 border-t pt-3">
          <SectionTitle>Holdout</SectionTitle>
          <Field
            id="holdout-size"
            label={`Holdout size (%, up to ${MAX_HOLDOUT_PCT})`}
            error={errors.holdout}
            hint={`Measured per ${unit}, and fixed at launch.`}
          >
            <Input
              id="holdout-size"
              className="w-32"
              inputMode="numeric"
              disabled={!editable || locked}
              value={draft.holdout}
              onChange={(e) => change({ holdout: e.target.value })}
            />
          </Field>
          {locked && (
            <p className="flex items-center gap-1 text-xs text-muted-foreground" data-testid="holdout-locked">
              <Lock className="h-3 w-3" aria-hidden="true" />
              Set at {fmtPercent(journey.holdoutPct)} before launch on {fmtDateShort(journey.launchedAt)}. A holdout cannot be resized after launch.
            </p>
          )}
        </div>

        {editable && <Button size="sm" onClick={save}>Save entry rule</Button>}
      </div>

      <Card className="h-fit">
        <CardContent className="space-y-2 p-3">
          <SectionTitle>Before activation</SectionTitle>
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Expected per day" value={volume.perDay.toFixed(1)} testId="entry-volume" />
            <Stat label="Profiles matching" value={volume.entrants} />
          </div>
          <Note>{volume.basis}.</Note>
          {volume.overLimit ? <WarningNote testId="entry-volume-warning">{volume.message} Activation will ask you to confirm.</WarningNote> : <Note>{volume.message}</Note>}
          {problems.map((text) => <p key={text} className="text-xs text-destructive">{text}</p>)}
        </CardContent>
      </Card>
    </div>
  );
}
