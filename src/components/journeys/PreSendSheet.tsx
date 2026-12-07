/**
 * The pre-send check for one channel execution, drawn as the six checks the
 * gate runs, in the order it runs them.
 *
 * It is a picture of a verdict the page already holds. Every step's state and
 * note comes from the gate's own findings for that rule (a block, a reduction
 * or nothing), and the counts under the labels are read from the same
 * decision, so the sheet can never disagree with the row it was opened from.
 * The subject arrives already masked by the page.
 */

import { FieldGrid, type FieldItem } from "@/components/communications/FieldGrid";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  FREQUENCY_CAP_PER_WINDOW,
  FREQUENCY_WINDOW_DAYS,
  type SendGateDecision,
  type SendGateRule,
} from "@/data/selectors/sendGate";
import type { Channel, ChannelExecution } from "@/data/types";
import { fmtCompact, fmtDate, plural } from "@/lib/format";

const RULES: readonly { rule: SendGateRule; label: string }[] = [
  { rule: "send-freeze", label: "Send freeze" },
  { rule: "rework", label: "Rework" },
  { rule: "approval", label: "Open approval" },
  { rule: "consent", label: "Consent" },
  { rule: "suppression", label: "Suppression" },
  { rule: "frequency-cap", label: "Frequency cap" },
];

export function PreSendSheet({
  execution,
  channel,
  subject,
  gate,
  versionLabel,
  onClose,
}: {
  execution: ChannelExecution;
  channel: Channel;
  /** Already masked by the page where the role may not read it. */
  subject: string;
  gate: SendGateDecision;
  /** The content version this send carries, when it carries one. */
  versionLabel?: string;
  onClose: () => void;
}) {
  const addressable = gate.consent.filter((segment) => segment.addressable).length;
  /* What each check read, so a clear step still says what it was clear of. */
  const basis: Partial<Record<SendGateRule, string>> = {
    consent: `${addressable} of ${plural(gate.consent.length, "segment")} addressable`,
    suppression: `${plural(gate.suppression.length, "entry", "entries")} apply`,
    "frequency-cap": `${gate.recentSends.length} of ${FREQUENCY_CAP_PER_WINDOW} sends in ${FREQUENCY_WINDOW_DAYS} days`,
  };

  const steps: WorkflowStep[] = RULES.map(({ rule, label }) => {
    const findings = gate.findings.filter((finding) => finding.rule === rule);
    const blocked = findings.some((finding) => finding.effect === "block");
    return {
      id: rule,
      label,
      // A reduction lets the send through smaller, so the check itself is passed.
      state: blocked ? "blocked" : "done",
      owner: blocked ? "Stops the send" : findings.length > 0 ? "Shrinks the send" : "Clear",
      meta: basis[rule],
      note: findings.length > 0 ? findings.map((finding) => finding.reason).join(" · ") : undefined,
    };
  });

  const fields: FieldItem[] = [
    { label: "Channel", value: channel.name },
    { label: "Connector", value: <span className="font-mono text-xs">{channel.adapterKey}</span> },
    { label: "Status", value: <StatusBadge status={execution.status} /> },
    {
      label: "Scheduled",
      value: (
        <span className="tabular-nums">
          {execution.scheduledAt ? fmtDate(execution.scheduledAt) : "Not scheduled"}
        </span>
      ),
    },
    {
      label: "Addressable after consent and suppression",
      value: <span className="tabular-nums">{fmtCompact(gate.recipients)}</span>,
    },
    { label: "Version carried", value: versionLabel ?? "Sends the message body" },
  ];

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="pr-6 text-base font-medium">{subject}</SheetTitle>
          <SheetDescription className="font-mono text-xs">{execution.id}</SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-5">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[11px] uppercase tracking-wider text-muted-foreground">Pre-send check</h3>
              <StatusBadge status={gate.allowed ? "Approved" : "Blocked"}>
                {gate.allowed
                  ? gate.reductions.length > 0
                    ? "Clear, at a reduced size"
                    : "Clear to push"
                  : `Blocked by ${plural(gate.blockers.length, "check")}`}
              </StatusBadge>
            </div>
            <WorkflowPreview
              className="mt-3"
              orientation="vertical"
              label={`Pre-send check for ${execution.id}`}
              steps={steps}
            />
          </div>

          <FieldGrid fields={fields} />

          {gate.consent.length > 0 && (
            <div>
              <h3 className="text-[11px] uppercase tracking-wider text-muted-foreground">
                Consent by segment ({gate.consent.length})
              </h3>
              <ul className="mt-1.5 divide-y rounded-md border">
                {gate.consent.map((segment) => (
                  <li key={segment.segmentId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate">{segment.segmentName}</span>
                      <span className="block text-xs text-muted-foreground">
                        <span className="font-mono">{segment.segmentId}</span>
                        {segment.summary ? ` · ${segment.summary.optedInPct}% opted in` : " · no consent record"}
                      </span>
                    </span>
                    <span className="text-right text-xs tabular-nums text-muted-foreground">
                      <span className="block text-sm text-foreground">{fmtCompact(segment.reach)}</span>
                      of {fmtCompact(segment.population)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
