/**
 * FR-X1.02. A customer's own view of one person. A change waits as pending until
 * the sync window closes; only then does it reach the consent records, so the gate
 * keeps its old answer until the simulate control runs.
 */

import { useState } from "react";
import { Clock, UserRound } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { PickList, SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import {
  SYNC_WINDOW_HOURS, applySyncWindow, emailOf, gateProof, personName, phoneOf, preferenceAction, preferenceLines,
  type PreferenceChange, type PreferenceLine,
} from "@/data/enterprise/privacy";
import { fmtStamp, plural } from "@/lib/format";
import { GateBadge, MaskedText } from "./shared";
import type { PrivacyEnv } from "./usePrivacyEnv";

function LineRow({ line, brand, onToggle }: { line: PreferenceLine; brand: string; onToggle: (on: boolean) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 py-2" data-testid="preference-line" data-line-id={line.id}>
      <Switch checked={line.on} onCheckedChange={onToggle} aria-label={`${line.channel} for ${brand}`} />
      <span className="w-14 text-sm">{line.channel}</span>
      {line.pending ? (
        <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <StatusBadge status="Queued">Pending</StatusBadge>
          {line.pending.to === "Withdrawn" ? "Withdrawal" : "Opt-in"} applies by {fmtStamp(line.pending.applyBy)} UTC. Until then the gate reads
          <GateBadge allowed={line.decision.allowed} />
        </span>
      ) : (
        <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <GateBadge allowed={line.decision.allowed} /> {line.decision.reason}
        </span>
      )}
    </div>
  );
}

function ProofRow({ change, env }: { change: PreferenceChange; env: PrivacyEnv }) {
  const proof = gateProof(change, env.input);
  return (
    <div className="rounded-md border p-2 text-xs" data-testid="gate-proof-row">
      <p className="font-medium">
        {change.channel} for {env.names.brandName(change.brandId)}: {change.to === "Withdrawn" ? "withdrawn" : "opted in"}
      </p>
      <div className="mt-1 grid gap-1 sm:grid-cols-2">
        <span className="flex flex-wrap items-center gap-1">
          Before: {proof.before ? <><GateBadge allowed={proof.before.allowed} /> {proof.before.reason}</> : "Not read"}
        </span>
        <span className="flex flex-wrap items-center gap-1">
          Gate now: <GateBadge allowed={proof.now.allowed} /> {proof.now.reason}
        </span>
      </div>
      {proof.sendsStopped && <p className="mt-1">Sends to this person on this channel have stopped.</p>}
    </div>
  );
}

export function PreferenceTab({ env }: { env: PrivacyEnv }) {
  const { scopedPeople, preferenceChanges, names, role } = env;
  /* Chosen once: if the default followed the waiting change, the view would jump
     to someone else the moment that change landed, and hide the gate check. */
  const [pickedId, setPickedId] = useState(
    () =>
      preferenceChanges.records.find(
        (c) => c.status === "Pending" && scopedPeople.some((p) => p.id === c.individualId),
      )?.individualId ?? "",
  );

  const changes = preferenceChanges.records;
  const pending = changes.filter((c) => c.status === "Pending");
  const person = scopedPeople.find((p) => p.id === pickedId) ?? scopedPeople[0];

  if (!person) {
    return <EmptyState icon={UserRound} title="No one in this scope" hint="The preference centre shows one person's channel choices. Widen the scope to pick someone." />;
  }

  const lines = preferenceLines(person, env.input, changes);
  const brands = [...new Set(lines.map((l) => l.brandId))];
  const landed = changes.filter((c) => c.individualId === person.id && c.status === "Applied");
  const feed = env.connectors.records.find((c) => c.system === "Consent platform");

  const toggle = (line: PreferenceLine, on: boolean) => {
    const action = preferenceAction(line, on, person.id, env.clock);
    if (action.kind === "request") {
      preferenceChanges.createIn(action.change, "PRF-");
      toast.success(`Change pending, applies within ${SYNC_WINDOW_HOURS} hours`);
    }
    if (action.kind === "cancel") {
      preferenceChanges.updateIn(action.changeId, { status: "Cancelled" });
      toast.success("Pending change cancelled");
    }
  };

  const simulateWindow = () => {
    const result = applySyncWindow(changes, env.input);
    env.applyWrites(result.writes);
    result.settled.forEach((s) => preferenceChanges.updateIn(s.id, s.patch));
    toast.success(`${plural(result.settled.length, "change")} applied`);
  };

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Card>
        <CardHeading
          title="Preference centre"
          beside={
            <>
              <SimulatedChip>Simulated customer view</SimulatedChip>
              <ExternalDataLabel feed="x1-preference-changes" />
            </>
          }
          description="What this person would see. No customer site exists, so changes here are recorded locally."
          className="pb-2"
        />
        <CardContent className="space-y-3">
          <div className="max-w-sm">
            <PickList
              label="Individual"
              value={person.id}
              onChange={setPickedId}
              options={scopedPeople.map((p) => ({ value: p.id, label: personName(p) }))}
            />
          </div>
          <div className="flex flex-wrap gap-4 text-xs">
            <span>Email: <MaskedText value={emailOf(person, role)} /></span>
            <span>Phone: <MaskedText value={phoneOf(person, role)} /></span>
            <span>Market: {names.marketName(person.regionId)}</span>
          </div>
          {brands.map((brandId) => (
            <section key={brandId} className="rounded-md border p-3" aria-label={names.brandName(brandId)}>
              <h3 className="text-sm font-medium">{names.brandName(brandId)}</h3>
              <div className="divide-y">
                {lines.filter((l) => l.brandId === brandId).map((line) => (
                  <LineRow key={line.id} line={line} brand={names.brandName(brandId)} onToggle={(on) => toggle(line, on)} />
                ))}
              </div>
            </section>
          ))}
        </CardContent>
      </Card>

      <div className="space-y-4">
        <Card>
          <CardHeading
            title="Sync window"
            beside={
              <>
                <SimulatedChip />
                <ExternalDataLabel feed="x1-consent-sync" />
              </>
            }
            description={
              <>
                A change reaches every system within {SYNC_WINDOW_HOURS} hours. The demo clock does not move, so this control stands in for that wait and applies every pending change.
              </>
            }
            className="pb-2"
          />
          <CardContent className="space-y-2">
            <Button size="sm" disabled={pending.length === 0} onClick={simulateWindow}>
              <Clock className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Simulate the sync window
            </Button>
            <p className="text-xs text-muted-foreground">
              {pending.length === 0 ? "Nothing is pending." : `${plural(pending.length, "change")} pending across all people.`}
            </p>
            {feed && (
              <p className="text-xs text-muted-foreground">
                {feed.name} feed: {feed.status}, last success {fmtStamp(feed.lastSuccessAt)} UTC
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeading
            title={<>Gate check for {personName(person)}</>}
            description="Each applied change, with the consent gate read again now."
            className="pb-2"
          />
          <CardContent className="space-y-2" data-testid="gate-proof">
            {landed.length === 0 && <p className="text-xs text-muted-foreground">No change has been applied for this person yet.</p>}
            {landed.map((change) => <ProofRow key={change.id} change={change} env={env} />)}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
