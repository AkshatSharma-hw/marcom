/** FR-X2.04. Every low-confidence answer, logged for the model owner. */

import { useState } from "react";
import { Flag } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import {
  AI_PRODUCT_OWNER_TITLE, NO_SOURCE_LABEL, badgeStatus, canTriageFlags, flagStatusLine, flagStatusOf, isUnreadFlag, readFlag,
  sourceName, type FlaggedAnswer,
} from "@/data/enterprise/aiContext";
import { fmtStamp } from "@/lib/format";
import { NoteDialog } from "./shared";
import type { AiContextEnv } from "./useAiContextEnv";

const sourcesOf = (row: FlaggedAnswer): string => row.sourceIds.map(sourceName).join(", ") || NO_SOURCE_LABEL;

export function FlagsTab({ env, onOpenSources }: { env: AiContextEnv; onOpenSources: () => void }) {
  const { role, access, flags, scopedFlags, personName } = env;
  const [pending, setPending] = useState<FlaggedAnswer | null>(null);
  const triages = canTriageFlags(role);

  const close = (flag: FlaggedAnswer, note: string): string | null => {
    const result = readFlag(flag, role, access.stakeholderId, note);
    if (result.error || !result.patch) return result.error;
    flags.updateIn(flag.id, result.patch);
    toast.success("Marked as read");
    return null;
  };

  const columns: Column<FlaggedAnswer>[] = [
    { key: "query", label: "Asked", cell: (r) => <span className="min-w-[12rem] text-xs">{r.query}</span>, sort: (r) => r.query, csv: (r) => r.query },
    { key: "excerpt", label: "Answer", cell: (r) => <p className="line-clamp-2 min-w-[14rem] text-xs">{r.excerpt}</p>, csv: (r) => r.excerpt },
    {
      key: "reason",
      label: "Why it was flagged",
      /* AIC-006: an answer with no source behind it leads to the source list, where a source is asked for. */
      cell: (r) => (r.sourceIds.length === 0 ? (
        <div>
          <p>{r.reason}</p>
          <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs text-info" onClick={onOpenSources}>
            Ask to list a source<span className="sr-only"> for {r.id}</span>
          </Button>
        </div>
      ) : r.reason),
      sort: (r) => r.reason,
      csv: (r) => r.reason,
    },
    { key: "sources", label: "Sources", cell: (r) => sourcesOf(r), sort: sourcesOf, csv: sourcesOf },
    {
      key: "asker",
      label: "Asked by",
      cell: (r) => `${personName(r.askedBy)} (${r.askedByRole})`,
      sort: (r) => personName(r.askedBy),
      csv: (r) => `${personName(r.askedBy)} (${r.askedByRole})`,
    },
    { key: "logged", label: "Logged", cell: (r) => fmtStamp(r.loggedAt), sort: (r) => r.loggedAt, csv: (r) => r.loggedAt },
    {
      key: "status",
      label: "Status",
      cell: (r) => <StatusBadge status={badgeStatus(flagStatusOf(r))}>{flagStatusLine(r, personName)}</StatusBadge>,
      sort: (r) => flagStatusOf(r),
      csv: (r) => flagStatusLine(r, personName),
    },
    { key: "note", label: "Owner note", cell: (r) => <span className="text-xs">{r.ownerNote}</span>, csv: (r) => r.ownerNote },
    {
      key: "actions",
      label: "",
      right: true,
      cell: (r) => (triages && isUnreadFlag(r) ? (
        <Button type="button" variant="outline" size="sm" onClick={() => setPending(r)}>
          Mark read<span className="sr-only"> {r.id}</span>
        </Button>
      ) : null),
    },
  ];

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        The {AI_PRODUCT_OWNER_TITLE} is the model owner and marks flags read. There is no model here: a flag means the rule had little to stand on.
        An output held for review is logged without its text, so this log never holds a second copy of it.
      </p>
      <DataList
        id="aicontext.flags"
        rows={scopedFlags}
        columns={columns}
        text={(r) => `${r.query} ${r.excerpt} ${r.reason}`}
        statusOf={(r) => flagStatusOf(r)}
        defaultHidden={["logged"]}
        empty={
          <EmptyState
            icon={Flag}
            title="No flagged answers here"
            hint="Low-confidence answers are logged here for the model owner."
            action={{ label: "Open the source list", onClick: onOpenSources }}
          />
        }
      />
      {pending && (
        <NoteDialog
          title="Mark this flag as read?"
          description={`"${pending.query}"`}
          noteLabel="Note, if you want one"
          confirmLabel="Mark read"
          onSubmit={(note) => close(pending, note)}
          onClose={() => setPending(null)}
        />
      )}
    </div>
  );
}
