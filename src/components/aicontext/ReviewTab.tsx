/** FR-X2.03. A person decides any output that touches claims or budget. */

import { useState } from "react";
import { ClipboardCheck } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DataList, type Column } from "@/components/programs/DataList";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AI_PRODUCT_OWNER_TITLE, CLAIM_REVIEWER_ROLES, MASKED_LABEL, badgeStatus, canReadOutput, decideOutput, outputDecisionNotice, outputReviewerFor,
  outputTextFor, reviewBlocker, topicLabel, type OutputReview,
} from "@/data/enterprise/aiContext";
import { fmtStamp } from "@/lib/format";
import { MaskedText, NoteDialog } from "./shared";
import type { AiContextEnv } from "./useAiContextEnv";

type Pending = { decision: "Approved" | "Rejected"; review: OutputReview };

/** XC-012: "the claims answer", "the budget answer", "the claims and budget answer". */
function answerNoun(r: Pick<OutputReview, "topics">): string {
  const topics = r.topics.length > 0 ? r.topics.join(" and ") : "assistant";
  return `the ${topics} answer`;
}

export function ReviewTab({ env, onOpenSources }: { env: AiContextEnv; onOpenSources: () => void }) {
  const { access, db, reviews, scopedReviews, personName, brandNames } = env;
  /* AIC-005: a decided output names who decided; a waiting one names who it waits on. */
  const reviewerOf = (r: OutputReview): string => {
    if (r.reviewerId) return personName(r.reviewerId);
    const assignee = r.assigneeId || outputReviewerFor(r, db.stakeholders);
    return assignee ? `Waiting on ${personName(assignee)}` : "No reviewer holds these brands";
  };
  const [pending, setPending] = useState<Pending | null>(null);

  const decide = (review: OutputReview, decision: Pending["decision"], note: string): string | null => {
    const result = decideOutput(review, decision, note, access);
    if (result.error || !result.patch) return result.error;
    reviews.updateIn(review.id, result.patch);
    /* XC-001: the person who asked hears the decision. */
    if (result.event) env.tell([outputDecisionNotice({ review, event: result.event, deciderName: personName(access.stakeholderId), note })]);
    toast.success(decision === "Approved" ? "Approved. It can now be copied into an asset." : "Rejected. It cannot be used.");
    return null;
  };

  const columns: Column<OutputReview>[] = [
    {
      key: "output",
      label: "Output",
      cell: (r) => (canReadOutput(r, access)
        ? <p className="line-clamp-3 min-w-[16rem] whitespace-pre-line text-xs">{r.output}</p>
        : <MaskedText />),
      csv: (r) => outputTextFor(r, access),
    },
    { key: "query", label: "Asked", cell: (r) => <span className="text-xs">{r.query}</span>, sort: (r) => r.query, csv: (r) => r.query },
    {
      key: "topics",
      label: "Touches",
      cell: (r) => (
        <div className="flex gap-1">
          {r.topics.map((t) => <Badge key={t} variant="outline" className="font-normal">{topicLabel(t)}</Badge>)}
        </div>
      ),
      sort: (r) => r.topics.join(),
      csv: (r) => r.topics.map(topicLabel).join("; "),
    },
    { key: "brands", label: "Brands", cell: (r) => brandNames(r.brandIds), sort: (r) => brandNames(r.brandIds), csv: (r) => brandNames(r.brandIds) },
    {
      key: "requester",
      label: "Asked by",
      cell: (r) => `${personName(r.requestedBy)} (${r.requestedByRole})`,
      sort: (r) => personName(r.requestedBy),
      csv: (r) => `${personName(r.requestedBy)} (${r.requestedByRole})`,
    },
    { key: "asked", label: "Asked at", cell: (r) => fmtStamp(r.askedAt), sort: (r) => r.askedAt, csv: (r) => r.askedAt },
    {
      key: "status",
      label: "Status",
      cell: (r) => <StatusBadge status={badgeStatus(r.status)}>{r.status}</StatusBadge>,
      sort: (r) => r.status,
      csv: (r) => r.status,
    },
    {
      key: "reviewer",
      label: "Reviewer",
      cell: reviewerOf,
      csv: reviewerOf,
    },
    { key: "note", label: "Note", cell: (r) => <span className="text-xs">{r.note}</span>, csv: (r) => r.note },
    {
      key: "copied",
      label: "Copied",
      cell: (r) => (r.copiedAt ? fmtStamp(r.copiedAt) : "Not copied"),
      csv: (r) => r.copiedAt,
    },
    {
      key: "actions",
      label: "",
      right: true,
      cell: (r) => {
        if (r.status !== "Awaiting review") return null;
        const blocked = reviewBlocker(r, access);
        if (blocked) return <p className="max-w-[12rem] text-left text-xs text-muted-foreground">{blocked}</p>;
        return (
          <div className="flex justify-end gap-1.5">
            {/* XC-012: the button names the object; the id is small secondary text. */}
            <Button type="button" size="sm" onClick={() => setPending({ decision: "Approved", review: r })}>
              Approve {answerNoun(r)}<span className="ml-1 text-[10px] font-normal opacity-70">{r.id}</span>
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setPending({ decision: "Rejected", review: r })}>
              Reject {answerNoun(r)}<span className="ml-1 text-[10px] font-normal opacity-70">{r.id}</span>
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        An output with claims needs the {CLAIM_REVIEWER_ROLES.join(" or ")}. One with budget needs the CMO or the VP of the brand's function (VP of Retail, VP of Brand or VP of Digital Marketing),
        because the Legal/Compliance Reviewer cannot see budget figures: to them it shows as {MASKED_LABEL.toLowerCase()}.
        Any other output is the {AI_PRODUCT_OWNER_TITLE}'s to review.
        Nobody decides an output they asked for. An approval covers the exact text, so a changed answer comes back here.
      </p>
      <DataList
        id="aicontext.reviews"
        rows={scopedReviews}
        columns={columns}
        text={(r) => `${r.query} ${canReadOutput(r, access) ? r.output : ""} ${brandNames(r.brandIds)}`}
        statusOf={(r) => r.status}
        defaultHidden={["asked", "note", "copied"]}
        empty={
          <EmptyState
            icon={ClipboardCheck}
            title="Nothing to review here"
            hint="Assistant outputs that touch claims or budget wait here for a person."
            action={{ label: "Open the source list", onClick: onOpenSources }}
          />
        }
      />
      {pending && (
        <NoteDialog
          title={pending.decision === "Approved" ? "Approve this output?" : "Reject this output?"}
          description={pending.decision === "Approved" ? "The person who asked can then copy it into an asset." : "It stays blocked, and the person who asked sees your note."}
          noteLabel={pending.decision === "Approved" ? "Note, if you want one" : "What is wrong with it?"}
          confirmLabel={pending.decision === "Approved" ? "Approve" : "Reject"}
          destructive={pending.decision === "Rejected"}
          onSubmit={(note) => decide(pending.review, pending.decision, note)}
          onClose={() => setPending(null)}
        >
          <p className="max-h-48 overflow-y-auto whitespace-pre-line rounded-md border bg-muted/40 p-3 text-xs">{pending.review.output}</p>
        </NoteDialog>
      )}
    </div>
  );
}
