/**
 * ADMIN-002, XC-013, CONN-008. The demo controls, moved off the working pages into one
 * Administration panel for the Platform Admin. Each control calls the same action its page
 * used to call (the page's env hook), and asks first, saying what changes for everyone.
 * The approval clock (AGOV-001) and "Restore shipped data" sit beside them in the panel.
 */

import { useState, type ReactNode } from "react";
import { FastForward } from "lucide-react";
import { toast } from "sonner";

import { useAccessEnv } from "@/components/access/useAccessEnv";
import { SimulateDialog as SimulateConversionDialog } from "@/components/adtech/ConversionTab";
import { adtechActions, useAdtechEnv } from "@/components/adtech/useAdtechEnv";
import { useAutomationEnv } from "@/components/automation/useAutomationEnv";
import { RecordUseDialog } from "@/components/connectors/CodeDialogs";
import { useConnectorsEnv } from "@/components/connectors/useConnectorsEnv";
import { useExecutionEnv } from "@/components/execution/useExecutionEnv";
import { useIntegrationsEnv } from "@/components/integrations/useIntegrationsEnv";
import { useMarketEnv } from "@/components/market/useMarketEnv";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { deadlineRemovals } from "@/data/enterprise/accessReview";
import { getAccountsSeed, runSyncCycle, type AudienceSync } from "@/data/enterprise/accounts";
import { codeAddress, type TrackingCode } from "@/data/enterprise/connectors";
import { isClosedStatus, simulateMissedMilestone } from "@/data/enterprise/execution";
import {
  FEED_PROVIDERS, feedProviderLabel, feedSourceId, nextMarketId, refreshSource, simulatedFeedItem, type FeedProvider,
} from "@/data/enterprise/market";
import { useHeldCollection } from "@/data/useLiveDB";
import { usePrivacyEnv } from "@/components/privacy/usePrivacyEnv";
import { Switch } from "@/components/ui/switch";
import { applySyncWindow } from "@/data/enterprise/privacy";
import {
  SIMULATED_STEP_MINUTES, breachNotice, getListeningSeed, responseTimer, type Escalation,
} from "@/data/enterprise/listening";
import { SOCIAL_COLLECTIONS, getSocialSeed, inboxTimer, type InboxItem } from "@/data/enterprise/social";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { useDemoFlag, type DemoFlagId } from "@/data/useDemoFlag";
import { SIMULATED_DAYS } from "@/components/customers/IdentityTab";
import { useCollection } from "@/store/DataStore";
import { plural } from "@/lib/format";
import { useRole } from "@/lib/rbac";

/** Who sees the panel: the Platform Admin, as /admin already requires. */
export const DEMO_CONTROLS_ROLE = "Platform Admin";

/** One page's controls: the page it came from, and its buttons. */
function Group({ page, children }: { page: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={page} className="space-y-2 rounded-md border p-3">
      <p className="text-xs font-medium text-muted-foreground">{page}</p>
      <div className="flex flex-wrap items-end gap-2">{children}</div>
    </div>
  );
}

interface Ask {
  verb: string;
  object: string;
  consequence: string;
  run: () => void;
}

/** A button that confirms before it runs, in the shared XC-004 dialog. */
function useConfirm() {
  const [ask, setAsk] = useState<Ask | null>(null);
  const dialog = (
    <DecisionConfirm
      open={ask !== null}
      verb={ask?.verb ?? "Run"}
      object={ask?.object ?? ""}
      consequence={ask?.consequence ?? ""}
      onConfirm={() => {
        const run = ask?.run;
        setAsk(null);
        run?.();
      }}
      onCancel={() => setAsk(null)}
    />
  );
  const button = (label: string, next: Ask, disabled = false) => (
    <Button size="sm" variant="outline" className="h-8 text-xs" disabled={disabled} onClick={() => setAsk(next)}>
      <FastForward className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> {label}
    </Button>
  );
  return { dialog, button };
}

/** Roles & access: the review deadline and the Workday sync (ACCESS-012, ADMIN-002). */
export function AccessControls() {
  const env = useAccessEnv();
  const { dialog, button } = useConfirm();
  const preview = deadlineRemovals(env.lines, env.grants);
  const pending = preview.lineIds.length;
  const kept = preview.keptUserIds.map(env.personName).join(", ");
  const unsynced = env.changes.filter((c) => c.status === "Pending").length;
  return (
    <Group page="Roles & access">
      {button("Simulate deadline passing", {
        verb: "Simulate",
        object: "the review deadline",
        consequence: `${plural(pending, "unconfirmed line")} lapse and those people lose every grant, for every persona. Each person and their line owner is told.${kept ? ` ${kept} stays, so someone can still re-grant.` : ""}`,
        run: env.simulateDeadline,
      }, pending === 0)}
      {button("Simulate hourly sync", {
        verb: "Run",
        object: "the hourly role-change sync",
        consequence: `${plural(unsynced, "Workday change")} queue for the person's next login. The person and their line owners are told.`,
        run: env.runSync,
      }, unsynced === 0)}
      {dialog}
    </Group>
  );
}

/** Integrations: a failed run on one connector (FR-X7.03). */
export function IntegrationsControls() {
  const env = useIntegrationsEnv();
  const { dialog, button } = useConfirm();
  const [id, setId] = useState("");
  const connector = env.connectors.records.find((c) => c.id === id);
  return (
    <Group page="Integrations">
      <div className="w-64">
        <PickList label="Connector" value={id} onChange={setId} options={env.connectors.records.map((c) => ({ value: c.id, label: c.name }))} />
      </div>
      {button("Simulate a failed run", {
        verb: "Simulate",
        object: `a failed run on ${connector?.name ?? "the connector"}`,
        consequence: "The run is recorded as failed for everyone. Past the failure threshold the connector turns Failed and its owner is alerted.",
        run: () => connector && env.write.simulateFailure(connector),
      }, !connector)}
      {dialog}
    </Group>
  );
}

/** AdTech & paid media: one more day of delivery on every active line. */
export function AdtechControls() {
  const env = useAdtechEnv();
  const { dialog, button } = useConfirm();
  const [converting, setConverting] = useState(false);
  /* The lines the page offered it on: started, and controlled by the reader. */
  const started = env.scopedLines.filter((l) => l.status !== "Draft" && env.canControl(l));
  return (
    <Group page="AdTech & paid media">
      <Button size="sm" variant="outline" className="h-8 text-xs" disabled={started.length === 0} onClick={() => setConverting(true)}>
        <FastForward className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Simulate a conversion
      </Button>
      {converting && <SimulateConversionDialog env={env} lines={started} onClose={() => setConverting(false)} />}
      {button("Simulate next day", {
        verb: "Simulate",
        object: "the next day of delivery",
        consequence: "Every active media line delivers one more day, for every persona. Pacing, spend and alerts move with it.",
        run: () => {
          const delivered = adtechActions(env).simulateDay();
          toast.success(`${plural(delivered, "line")} delivered one more simulated day`);
        },
      })}
      {dialog}
    </Group>
  );
}

/** Market intelligence: one Klue or Crayon change into the competitor feed. */
export function MarketControls() {
  const env = useMarketEnv();
  const { dialog, button } = useConfirm();
  const simulate = (provider: FeedProvider) => {
    const item = simulatedFeedItem(provider, env.scopedCompetitors, env.feed.records);
    if (!item) return void toast.error(`${feedProviderLabel(provider)} has no competitor to report on.`);
    env.feed.createIn({ id: nextMarketId("CFI", env.feed.records), ...item });
    env.feedSources.updateIn(feedSourceId(provider), refreshSource());
    toast.success(`Simulated ${feedProviderLabel(provider)} sync added one change`);
  };
  return (
    <Group page="Market intelligence">
      {FEED_PROVIDERS.map((provider) => (
        <span key={provider}>
          {button(`Simulate ${feedProviderLabel(provider)} sync`, {
            verb: "Simulate",
            object: `a ${feedProviderLabel(provider)} sync`,
            consequence: "One competitor change lands in the feed, unreviewed, for everyone who reads Market intelligence.",
            run: () => simulate(provider),
          })}
        </span>
      ))}
      {dialog}
    </Group>
  );
}

/** Lifecycle automation: the SLA clock (FR-7.2.03). */
export function AutomationControls() {
  const env = useAutomationEnv();
  const { dialog, button } = useConfirm();
  const clock = env.clock.records[0];
  const advanced = clock?.advancedHours ?? 0;
  const advance = (hours: number) => clock && env.clock.updateIn(clock.id, { advancedHours: advanced + hours });
  const consequence = "Every lead's response timer moves on for everyone; leads past their SLA show as breached and alert their owners.";
  return (
    <Group page="Lifecycle automation">
      {button("Simulate 1 hour passing", { verb: "Move", object: "the SLA clock 1 hour", consequence, run: () => advance(1) }, !clock)}
      {button("Simulate 24 hours passing", { verb: "Move", object: "the SLA clock 24 hours", consequence, run: () => advance(24) }, !clock)}
      {button("Reset the SLA clock", {
        verb: "Reset",
        object: "the SLA clock",
        consequence: "The response timers go back to the demo clock for everyone.",
        run: () => clock && env.clock.updateIn(clock.id, { advancedHours: 0 }),
      }, advanced === 0)}
      {dialog}
    </Group>
  );
}

/** Campaign execution: the next milestone of one campaign is missed. */
export function ExecutionControls() {
  const env = useExecutionEnv();
  const { dialog, button } = useConfirm();
  const [id, setId] = useState("");
  /* The rows the page offered it on: open, not already late, with a milestone to miss. */
  const missable = env.rows.filter((r) => !isClosedStatus(r.campaign.status) && r.health.status !== "Late" && r.health.next);
  const row = missable.find((r) => r.id === id);
  return (
    <Group page="Campaign execution">
      <div className="w-64">
        <PickList label="Campaign" value={id} onChange={setId} options={missable.map((r) => ({ value: r.id, label: r.campaign.name }))} />
      </div>
      {button("Miss next milestone", {
        verb: "Simulate",
        object: `a missed milestone on ${row?.campaign.name ?? "the campaign"}`,
        consequence: "Its next open milestone falls due yesterday, so the campaign's health turns late for everyone and its owners are alerted.",
        run: () => {
          const milestones = row ? simulateMissedMilestone(row.record.milestones) : null;
          if (!row || !milestones) return void toast.error("That campaign has no open milestone.");
          env.saveRecord(row.id, { milestones });
          toast.success(`${row.campaign.name}: next milestone missed`);
        },
      }, !row)}
      {dialog}
    </Group>
  );
}

/** Accounts & ABM: one cycle of every play's audience sync. */
export function AccountsControls() {
  const syncs = useHeldCollection<AudienceSync>("accounts.syncs", getAccountsSeed().syncs);
  const { dialog, button } = useConfirm();
  return (
    <Group page="Accounts & ABM">
      {button("Run sync cycle", {
        verb: "Run",
        object: "one audience sync cycle",
        consequence: "Every running play's audience syncs once to its destinations, for every account owner.",
        run: () => {
          const patches = runSyncCycle(syncs.records);
          patches.forEach(({ id, patch }) => syncs.updateIn(id, patch));
          toast.success(`Sync cycle ran for ${plural(patches.length, "destination")}`);
        },
      }, syncs.records.every((s) => s.status === "Stopped"))}
      {dialog}
    </Group>
  );
}

/** Channel connectors: a redemption of one code (CONN-008), which the feed brings in live. */
export function ConnectorsControls() {
  const env = useConnectorsEnv(null);
  const [id, setId] = useState("");
  const [open, setOpen] = useState(false);
  const code = env.codes.records.find((c: TrackingCode) => c.id === id);
  return (
    <Group page="Channel connectors">
      <div className="w-64">
        <PickList label="Code" value={id} onChange={setId} options={env.codes.records.map((c: TrackingCode) => ({ value: c.id, label: codeAddress(c) }))} />
      </div>
      <Button size="sm" variant="outline" className="h-8 text-xs" disabled={!code} onClick={() => setOpen(true)}>
        <FastForward className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Simulate a redemption
      </Button>
      {open && code && <RecordUseDialog env={env} code={code} onClose={() => setOpen(false)} />}
    </Group>
  );
}

/** Privacy & consent: the privacy timers' day, and the consent sync window (ADMIN-002). */
export function PrivacyControls() {
  const env = usePrivacyEnv();
  const { dialog, button } = useConfirm();
  const pending = env.preferenceChanges.records.filter((c) => c.status === "Pending");
  return (
    <Group page="Privacy & consent">
      {button("Simulate one day passing", {
        verb: "Move",
        object: "the privacy timers one day",
        consequence: "Request, retention and consent timers read one day later for everyone; requests past their deadline alert the DPO.",
        run: () => {
          env.advanceDay();
          toast.success("Privacy timers moved on one day");
        },
      })}
      {button("Reset the privacy clock", {
        verb: "Reset",
        object: "the privacy clock",
        consequence: "The privacy timers go back to today for everyone.",
        run: () => {
          env.resetClock();
          toast.success("Privacy clock reset");
        },
      }, env.clock.dayOffset === 0)}
      {button("Simulate the sync window", {
        verb: "Apply",
        object: "every pending consent change",
        consequence: `${plural(pending.length, "pending change")} reach every system now, for every person's record.`,
        run: () => {
          const result = applySyncWindow(env.preferenceChanges.records, env.input);
          env.applyWrites(result.writes);
          result.settled.forEach((x) => env.preferenceChanges.updateIn(x.id, x.patch));
          toast.success(`${plural(result.settled.length, "change")} applied`);
        },
      }, pending.length === 0)}
      {dialog}
    </Group>
  );
}

/** A shared switch: turning it on asks first; turning it off does not. */
function FlagSwitch({ id, label, consequence }: { id: DemoFlagId; label: string; consequence: string }) {
  const flag = useDemoFlag(id);
  const [asking, setAsking] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <Switch
        id={`demo-${id}`}
        className="data-[state=checked]:bg-destructive data-[state=unchecked]:bg-input"
        checked={flag.on}
        aria-label={label}
        onCheckedChange={(on) => (on ? setAsking(true) : flag.set(false))}
      />
      <label htmlFor={`demo-${id}`} className="text-xs">{label}</label>
      <DecisionConfirm
        open={asking}
        verb="Turn on"
        object={label.charAt(0).toLowerCase() + label.slice(1)}
        consequence={consequence}
        onConfirm={() => {
          setAsking(false);
          flag.set(true);
          toast.success(`${label}: on`);
        }}
        onCancel={() => setAsking(false)}
      />
    </div>
  );
}

/** Headless content and Localization: the next delivery fails once (FR-6.2.04, FR-6.4.05). */
export function DeliveryFailureControls() {
  return (
    <>
      <Group page="Headless content">
        <FlagSwitch id="dxp-fail-next" label="Make the next delivery fail" consequence="The next publish from Headless content fails once for whoever publishes it, then the switch clears." />
      </Group>
      <Group page="Localization">
        <FlagSwitch id="localization-fail-next" label="Make the next localized delivery fail" consequence="The next localized delivery fails once for whoever delivers it, then the switch clears." />
      </Group>
    </>
  );
}

/** Customer data: the unmerge log read as it will stand after the reversal window. */
export function CustomersControls() {
  return (
    <Group page="Customer data">
      <FlagSwitch
        id="customers-log-later"
        label={`Show the unmerge log ${SIMULATED_DAYS} days later`}
        consequence="Every reader of Identity sees the unmerge log as it will stand then: merges past their reversal window can no longer be reversed."
      />
    </Group>
  );
}

/** Social listening: one escalation's response timer moves on (FR-3.4.05). */
export function ListeningControls() {
  const escalations = useHeldCollection<Escalation>("listening.escalations", getListeningSeed().escalations);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const { dialog, button } = useConfirm();
  const [id, setId] = useState("");
  const open = escalations.records.filter((e) => !e.respondedAt);
  const escalation = open.find((e) => e.id === id);
  return (
    <Group page="Social listening">
      <div className="w-64">
        <PickList label="Escalation" value={id} onChange={setId} options={open.map((e) => ({ value: e.id, label: e.title }))} />
      </div>
      {button(`Simulate ${SIMULATED_STEP_MINUTES} minutes passing`, {
        verb: "Move",
        object: `the response timer on ${escalation?.title ?? "the escalation"} ${SIMULATED_STEP_MINUTES} minutes`,
        consequence: "The timer moves on for everyone. Past its target, the escalation owner is told at that moment.",
        run: () => {
          if (!escalation) return;
          const moved = { ...escalation, clockOffsetMinutes: escalation.clockOffsetMinutes + SIMULATED_STEP_MINUTES };
          escalations.updateIn(escalation.id, { clockOffsetMinutes: moved.clockOffsetMinutes });
          /* XC-001: the breach notice is written at the event, not when a page next opens. */
          if (responseTimer(escalation).state === "inside" && responseTimer(moved).state === "breached") {
            const notice = breachNotice(moved);
            if (!notifications.records.some((n) => n.id === notice.id)) notifications.createIn(notice);
            toast.error("Response target missed. The escalation owner has been notified.");
          } else {
            toast.success(`${escalation.title}: timer moved on ${SIMULATED_STEP_MINUTES} minutes`);
          }
        },
      }, !escalation)}
      {dialog}
    </Group>
  );
}

/** Social publishing: one inbox item's response timer moves on. */
export function SocialControls() {
  const inbox = useHeldCollection<InboxItem>(SOCIAL_COLLECTIONS.inbox, getSocialSeed().inbox);
  const { dialog, button } = useConfirm();
  const [id, setId] = useState("");
  const open = inbox.records.filter((i) => !i.repliedAt);
  const item = open.find((i) => i.id === id);
  return (
    <Group page="Social publishing">
      <div className="w-64">
        <PickList label="Inbox item" value={id} onChange={setId} options={open.map((i) => ({ value: i.id, label: `${i.handle} (${i.id})` }))} />
      </div>
      {button(`Simulate ${SIMULATED_STEP_MINUTES} minutes passing on the inbox`, {
        verb: "Move",
        object: `the response timer on ${item?.handle ?? "the inbox item"} ${SIMULATED_STEP_MINUTES} minutes`,
        consequence: "The timer moves on for everyone who reads the inbox; past its target it turns red.",
        run: () => {
          if (!item) return;
          const clockOffsetMinutes = item.clockOffsetMinutes + SIMULATED_STEP_MINUTES;
          inbox.updateIn(item.id, { clockOffsetMinutes });
          const red = inboxTimer({ ...item, clockOffsetMinutes }).red;
          toast.success(`${item.handle}: timer moved on ${SIMULATED_STEP_MINUTES} minutes${red ? ", past its target" : ""}`);
        },
      }, !item)}
      {dialog}
    </Group>
  );
}

export function DemoControls() {
  const { role } = useRole();
  if (role !== DEMO_CONTROLS_ROLE) return null;
  return (
    <section aria-label="Demo controls" className="space-y-2" data-testid="demo-controls">
      <p className="text-sm font-medium">Demo controls</p>
      <p className="text-xs text-muted-foreground">
        These change shared records and time for every persona, so they live here and nowhere else. Each one asks first.
      </p>
      <AccessControls />
      <IntegrationsControls />
      <AdtechControls />
      <MarketControls />
      <AutomationControls />
      <ExecutionControls />
      <AccountsControls />
      <ConnectorsControls />
      <PrivacyControls />
      <DeliveryFailureControls />
      <CustomersControls />
      <ListeningControls />
      <SocialControls />
    </section>
  );
}
