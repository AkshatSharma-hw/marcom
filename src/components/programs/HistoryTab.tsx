/** FR-9.2.05. Every decision, with its outcome at the next review. */

import { useState } from "react";
import { Link } from "react-router-dom";
import { History } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { ProgramDecision } from "@/data/enterprise/loop";
import { followUpState, validateOutcome } from "@/data/enterprise/programs";
import { fmtDate, fmtDateShort, plural } from "@/lib/format";
import { TODAY } from "@/data/selectors/campaignSelectors";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { DataList, type Column } from "./DataList";
import { DecisionFeed, FeedCount } from "./DecisionFeed";
import { DecisionBadge, Field, FollowUpBadge } from "./shared";
import type { ProgramsEnv } from "./useProgramsEnv";

/** How many of the newest decisions the feed above the grid reads out. */
const FEED_LIMIT = 5;

function OutcomeDialog(props: { env: ProgramsEnv; decision: ProgramDecision; onClose: () => void }) {
  const { env, decision, onClose } = props;
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();

  const save = () => {
    const found = validateOutcome(text);
    setError(found);
    if (found) return;
    env.decisions.updateIn(decision.id, { outcome: text.trim() });
    toast.success(`Outcome recorded for ${decision.id}`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Record the outcome of {decision.id}</DialogTitle>
          <DialogDescription>
            {decision.decision} decision for {env.programName(decision.programId)}, due back {fmtDateShort(decision.nextReviewDate)}.
          </DialogDescription>
        </DialogHeader>
        <Field id="decision-outcome" label="Outcome at the review" error={error}>
          <Textarea id="decision-outcome" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save outcome</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function HistoryTab({ env }: { env: ProgramsEnv }) {
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const recording = env.decisions.records.find((d) => d.id === recordingId);
  const rows = [...env.scopedDecisions].sort((a, b) => b.decidedOn.localeCompare(a.decidedOn, DEFAULT_LOCALE));
  const canRecord = (d: ProgramDecision) => {
    const brandId = env.programs.records.find((p) => p.id === d.programId)?.brandId ?? "";
    return env.canDecide || env.canEdit(brandId);
  };

  const columns: Column<ProgramDecision>[] = [
    { key: "date", label: "Date", sort: (d) => d.decidedOn, csv: (d) => d.decidedOn, cell: (d) => <span className="whitespace-nowrap">{fmtDateShort(d.decidedOn)}</span> },
    { key: "program", label: "Program", sort: (d) => env.programName(d.programId), csv: (d) => env.programName(d.programId), cell: (d) => <span className="block min-w-40">{env.programName(d.programId)}<span className="block text-xs text-muted-foreground">{d.id}</span></span> },
    { key: "decision", label: "Decision", sort: (d) => d.decision, csv: (d) => d.decision, cell: (d) => <DecisionBadge decision={d.decision} /> },
    { key: "owner", label: "Owner", sort: (d) => env.personName(d.ownerStakeholderId), csv: (d) => env.personName(d.ownerStakeholderId), cell: (d) => env.personName(d.ownerStakeholderId) },
    {
      key: "reason",
      label: "Reason",
      csv: (d) => d.reason,
      cell: (d) => (
        <span className="block min-w-56 text-xs">
          {d.reason}
          <Link className="mt-1 block text-info underline" to={d.evidenceLink}>Open evidence</Link>
        </span>
      ),
    },
    {
      key: "outcome",
      label: "Outcome at next review",
      csv: (d) => d.outcome ?? "",
      cell: (d) => {
        if (d.outcome) return <span className="block min-w-44 text-xs">{d.outcome}</span>;
        /* PROG-003: an outcome is recorded from the follow-up date, not on the decision day. */
        if (d.nextReviewDate > TODAY) return <span className="whitespace-nowrap text-xs text-muted-foreground" data-testid="outcome-due">Due {fmtDate(d.nextReviewDate)}</span>;
        if (!canRecord(d)) return <span className="text-xs text-muted-foreground">None yet</span>;
        return <Button variant="outline" size="sm" className="whitespace-nowrap" onClick={() => setRecordingId(d.id)}>Record outcome</Button>;
      },
    },
    {
      key: "followUp",
      label: "Follow-up",
      sort: (d) => d.nextReviewDate,
      csv: (d) => followUpState(d),
      cell: (d) => (
        <span className="block whitespace-nowrap">
          <FollowUpBadge state={followUpState(d)} />
          <span className="mt-1 block text-xs text-muted-foreground">Due {fmtDateShort(d.nextReviewDate)}</span>
        </span>
      ),
    },
    { key: "next", label: "Next review", sort: (d) => d.nextReviewDate, csv: (d) => d.nextReviewDate, cell: (d) => <span className="whitespace-nowrap">{fmtDateShort(d.nextReviewDate)}</span> },
    { key: "evidence", label: "Evidence", csv: (d) => d.evidenceLink, cell: (d) => <span className="text-xs">{d.evidenceLink}</span> },
    { key: "window", label: "Test window", csv: (d) => (d.testWindow ? `${d.testWindow.startDate} to ${d.testWindow.endDate}` : ""), cell: (d) => (d.testWindow ? <span className="whitespace-nowrap text-xs">{fmtDateShort(d.testWindow.startDate)} to {fmtDateShort(d.testWindow.endDate)}</span> : <span className="text-xs text-muted-foreground">None</span>) },
  ];

  const overdue = rows.filter((d) => followUpState(d) === "Overdue").length;
  const awaiting = rows.filter((d) => followUpState(d) === "Awaiting review").length;

  return (
    <>
      {rows.length > 0 && (
        <div className="mb-4 space-y-3">
          <Card data-testid="decision-activity">
            <CardHeading
              title="Decision activity"
              description="The newest decisions with their reason and where the follow-up stands. The grid below holds every decision."
              right={
                <>
                  <FeedCount total={rows.length} limit={FEED_LIMIT} />
                </>
              }
              className="pb-2"
            />
            <CardContent>
              <DecisionFeed env={env} decisions={rows} limit={FEED_LIMIT} />
            </CardContent>
          </Card>
          <SectionHeading
            icon={<History />}
            title="Every decision"
            summary={`${plural(rows.length, "decision")} · ${overdue} overdue · ${awaiting} awaiting review`}
            tone={overdue > 0 ? "warning" : "neutral"}
          />
        </div>
      )}
      <DataList
        id="history"
        rows={rows}
        columns={columns}
        text={(d) => `${d.id} ${env.programName(d.programId)} ${d.decision} ${d.reason} ${d.outcome ?? ""}`}
        statusOf={(d) => followUpState(d)}
        statusLabel="follow-ups"
        defaultHidden={["next", "evidence", "window"]}
        empty={<EmptyState icon={History} title="No decisions in this scope" hint="Every scale, fix or stop decision is listed here with its outcome." />}
      />
      {recording && <OutcomeDialog env={env} decision={recording} onClose={() => setRecordingId(null)} />}
    </>
  );
}
