/** The per-profile send ledger: every decision, whether the message passed or was skipped. */

import { useState } from "react";
import { Send } from "lucide-react";

import { FilteredEmpty } from "@/components/automation/detailKit";
import { filterTone } from "@/components/platform/tones";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import {
  capPolicyFor, dateOfDay, ledgerByProfile, msOfDay, profileCapStatus, type LedgerEntry, type LedgerOutcome,
  type OrchestrationJourney,
} from "@/data/enterprise/orchestration";
import { fmtDateShort } from "@/lib/format";
import { MaskedValue, Note, OutcomeBadge, PickList, SectionTitle, SimulatedChip } from "./shared";
import { OUTCOME_TONE } from "./tones";
import type { OrchestrationEnv } from "./useOrchestrationEnv";

const OUTCOMES = Object.keys(OUTCOME_TONE) as LedgerOutcome[];
type OutcomeFilter = "all" | LedgerOutcome;

export function LedgerTab({ env, journey }: { env: OrchestrationEnv; journey: OrchestrationJourney }) {
  const [profileId, setProfileId] = useState("");
  const [outcome, setOutcome] = useState<OutcomeFilter>("all");
  const rows = env.scopedLedger.filter((r) => r.journeyId === journey.id);
  const shown = outcome === "all" ? rows : rows.filter((r) => r.outcome === outcome);
  const run = env.runOf(journey.id);
  const day = run?.day ?? 0;
  const policy = capPolicyFor(journey.brandId, env.context.capPolicies);
  const profiles = [...new Set(rows.map((r) => r.individualId))];
  /* The ledger is per profile, so this counts the person's rows from every journey. */
  const history = ledgerByProfile(env.ledgerRows, env.context.merges).get(profileId) ?? [];
  const status = profileId ? profileCapStatus(history, journey.brandId, msOfDay(day), policy) : null;

  const columns: Column<LedgerEntry>[] = [
    { key: "at", label: "Simulated date", sort: (r) => r.at, csv: (r) => r.at.slice(0, 10), cell: (r) => fmtDateShort(r.at) },
    { key: "profile", label: "Profile", sort: (r) => env.profileText(r.individualId).name, csv: (r) => env.profileText(r.individualId).name, cell: (r) => env.profileText(r.individualId).name },
    { key: "email", label: "Email", csv: (r) => env.profileText(r.individualId).email, cell: (r) => <MaskedValue value={env.profileText(r.individualId).email} masked={env.emailMasked} /> },
    { key: "step", label: "Step", sort: (r) => r.stepLabel, csv: (r) => r.stepLabel, cell: (r) => r.stepLabel },
    { key: "channel", label: "Channel", sort: (r) => env.channelName(r.channelId), csv: (r) => env.channelName(r.channelId), cell: (r) => env.channelName(r.channelId) },
    { key: "consent", label: "Consent read", sort: (r) => r.channel, csv: (r) => r.channel, cell: (r) => r.channel },
    { key: "outcome", label: "Outcome", sort: (r) => r.outcome, csv: (r) => r.outcome, cell: (r) => <OutcomeBadge outcome={r.outcome} /> },
    { key: "reason", label: "Reason", csv: (r) => r.reason, cell: (r) => <span className="text-xs text-muted-foreground">{r.reason}</span> },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <SimulatedChip>Simulated: no message was sent</SimulatedChip>
        <Note>Every send decision for this journey. Only a passed row counts towards the cap.</Note>
      </div>
      {profiles.length > 0 && (
        <div className="grid gap-3 rounded-md border p-3 sm:grid-cols-[18rem_minmax(0,1fr)]">
          <PickList
            label="Check one profile"
            value={profileId}
            onChange={setProfileId}
            options={profiles.map((id) => ({ value: id, label: env.profileText(id).name }))}
          />
          {status ? (
            <div className="space-y-1 text-xs" data-testid="profile-cap">
              <SectionTitle>On {fmtDateShort(dateOfDay(day))}</SectionTitle>
              <p>{status.across} of {policy.acrossChannels.maxMessages} messages across channels in {policy.acrossChannels.windowDays} days.</p>
              <p>{status.busiestChannel} of {policy.perChannel.maxMessages} on the busiest channel in {policy.perChannel.windowDays} days.</p>
              <StatusBadge status={status.atCap ? "Parked" : "Completed"}>{status.atCap ? "At the cap" : "Under the cap"}</StatusBadge>
            </div>
          ) : (
            <Note>Pick a profile to see its count against the cap, across all of this brand's journeys.</Note>
          )}
        </div>
      )}
      {rows.length > 0 && (
        <StatusFilterCards<OutcomeFilter>
          label="Filter send decisions by outcome"
          value={outcome}
          onChange={setOutcome}
          options={[
            { value: "all", label: "All decisions", count: rows.length },
            ...OUTCOMES.map((value) => ({
              value,
              label: value,
              count: rows.filter((r) => r.outcome === value).length,
              // The card takes the colour of the outcome pill in the grid.
              tone: filterTone(OUTCOME_TONE[value]),
            })),
          ]}
        />
      )}
      <DataList
        id="orchestration-ledger"
        rows={shown}
        outside={{ total: rows.length, active: outcome !== "all", onClear: () => setOutcome("all") }}
        columns={columns}
        text={(r) => `${env.profileText(r.individualId).name} ${r.stepLabel}`}
        statusOf={(r) => r.outcome}
        statusLabel="outcomes"
        empty={
          rows.length > 0 ? (
            <FilteredEmpty onClear={() => setOutcome("all")}>No send decision for this journey has that outcome.</FilteredEmpty>
          ) : (
            <EmptyState icon={Send} title="No send decisions yet" hint="The ledger fills as a simulated run reaches a message step." />
          )
        }
      />
    </div>
  );
}
