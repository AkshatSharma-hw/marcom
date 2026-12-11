/** FR-X2.01. The list the router reads. Nothing off it is ever retrieved. */

import { useState } from "react";
import { Check, Library, Minus, Plus, X } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import {
  GOVERNED_SOURCE_IDS, LISTING_REASON_LABEL, REMOVAL_APPROVER_ROLES, ROLE_NOTE, SOURCE_CATALOGUE, badgeStatus, canApproveSources, canDecideRemoval,
  canEditSources, decideListing, isGovernedSource, isPendingRemoval, removeFromList, removalWaitingFor, requestListing,
  sourceDecisionNotices, sourceName, sourceProfile, sourceStatusLabel, type ContextSource, type SourceDecision, type SourceProfile,
} from "@/data/enterprise/aiContext";
import { fmtDateShort } from "@/lib/format";
import { NoteDialog } from "./shared";
import type { AiContextEnv } from "./useAiContextEnv";

type SourceRow = ContextSource & SourceProfile;
type Pending = { kind: "remove" | "decline" | "ask"; source: SourceRow };

export function SourcesTab({ env }: { env: AiContextEnv }) {
  const { role, access, sources, personName } = env;
  const [pending, setPending] = useState<Pending | null>(null);
  const rows: SourceRow[] = sources.records.map((s) => ({ ...sourceProfile(s.id), ...s }));
  const edits = canEditSources(role);
  const approves = canApproveSources(role);
  /* AIC-001. A held removal is decided by each approver role once, never by whoever asked. */
  const decides = (r: SourceRow): boolean =>
    isPendingRemoval(r)
      ? canDecideRemoval(role) && r.removal?.requestedBy !== access.stakeholderId && removalWaitingFor(r).includes(role)
      : approves;
  const approvers = REMOVAL_APPROVER_ROLES.join(" and the ");
  const governedNames = GOVERNED_SOURCE_IDS.map(sourceName);
  const governedList = `${governedNames.slice(0, -1).join(", ")} or ${governedNames[governedNames.length - 1]}`;

  const apply = (id: string, result: { patch?: Partial<ContextSource>; error: string | null }, done: string): string | null => {
    if (result.error || !result.patch) return result.error;
    sources.updateIn(id, result.patch);
    toast.success(done);
    return null;
  };

  /* XC-001: a decision is applied as any change is, then its row's people are told. */
  const decide = (source: SourceRow, result: SourceDecision, done: string): string | null => {
    const failed = apply(source.id, result, done);
    if (failed || !result.patch || !result.event) return failed;
    env.tell(sourceDecisionNotices({
      before: source, after: { ...source, ...result.patch }, event: result.event,
      deciderName: personName(access.stakeholderId), deciderRole: role, people: env.db.stakeholders,
    }));
    return null;
  };

  /* AIC-002: the request carries its reason to data governance. */
  const ask = (source: SourceRow, note: string): string | null =>
    apply(source.id, requestListing(source, role, access.stakeholderId, note), `${source.name} is with data governance`);

  const approve = (source: SourceRow) => {
    const result = decideListing(source, "Approve", role, access.stakeholderId, "");
    const done = !isPendingRemoval(source)
      ? `${source.name} is on the list`
      : result.patch?.status === "Off list"
        ? `${source.name} is off the list`
        : `Removal of ${source.name} approved; it waits for the ${removalWaitingFor({ ...source, ...result.patch }).join(" and the ")}`;
    const failed = decide(source, result, done);
    if (failed) toast.error(failed);
  };

  const columns: Column<SourceRow>[] = [
    {
      key: "name",
      label: "Source",
      cell: (r) => (
        <div className="min-w-[14rem]">
          <p className="font-medium">{r.name}</p>
          <p className="text-xs text-muted-foreground">{r.summary}</p>
        </div>
      ),
      sort: (r) => r.name,
      csv: (r) => r.name,
    },
    { key: "kind", label: "Kind", cell: (r) => r.kind, sort: (r) => r.kind, csv: (r) => r.kind },
    {
      key: "status",
      label: "Status",
      cell: (r) => (
        <div>
          <StatusBadge status={badgeStatus(r.status)}>{sourceStatusLabel(r)}</StatusBadge>
          {isPendingRemoval(r) && (
            <p className="mt-1 text-xs text-muted-foreground">Still read. Waits for the {removalWaitingFor(r).join(" and the ")}.</p>
          )}
        </div>
      ),
      sort: (r) => sourceStatusLabel(r),
      csv: (r) => sourceStatusLabel(r),
    },
    { key: "readBy", label: "Answers that read it", cell: (r) => <span className="text-xs">{r.readBy}</span>, csv: (r) => r.readBy },
    {
      key: "decision",
      label: "Last decision",
      cell: (r) => (r.decidedBy ? `${personName(r.decidedBy)}, ${fmtDateShort(r.decidedOn)}` : "Not decided"),
      sort: (r) => r.decidedOn,
      csv: (r) => (r.decidedBy ? `${personName(r.decidedBy)}, ${r.decidedOn}` : "Not decided"),
    },
    { key: "note", label: "Note", cell: (r) => <span className="text-xs">{r.note}</span>, csv: (r) => r.note },
    {
      key: "actions",
      label: "",
      right: true,
      cell: (r) => (
        <div className="flex justify-end gap-1.5">
          {edits && r.status === "On list" && (
            <Button type="button" variant="outline" size="sm" onClick={() => setPending({ kind: "remove", source: r })}>
              <Minus className="mr-1 h-3 w-3" aria-hidden="true" />Remove<span className="sr-only"> {r.name}</span>
            </Button>
          )}
          {edits && r.status === "Off list" && (
            <Button type="button" variant="outline" size="sm" onClick={() => setPending({ kind: "ask", source: r })}>
              <Plus className="mr-1 h-3 w-3" aria-hidden="true" />Ask to list<span className="sr-only"> {r.name}</span>
            </Button>
          )}
          {r.status === "Awaiting approval" && decides(r) && (
            <>
              <Button type="button" size="sm" onClick={() => approve(r)}>
                <Check className="mr-1 h-3 w-3" aria-hidden="true" />Approve<span className="sr-only"> {r.name}</span>
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setPending({ kind: "decline", source: r })}>
                <X className="mr-1 h-3 w-3" aria-hidden="true" />Decline<span className="sr-only"> {r.name}</span>
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        {ROLE_NOTE} Taking {governedList} off waits for the {approvers}, and it is still read until then. Taking any other source off takes effect on the next question. Adding one waits for approval.
        {" "}The catalogue holds the {SOURCE_CATALOGUE.length} sources the assistant has a reader for.
      </p>
      <DataList
        id="aicontext.sources"
        rows={rows}
        columns={columns}
        text={(r) => `${r.name} ${r.summary} ${r.kind}`}
        statusOf={(r) => sourceStatusLabel(r)}
        defaultHidden={["note"]}
        empty={<EmptyState icon={Library} title="No source matches this filter" hint="Clear the filter to see the catalogue." />}
      />
      {pending?.kind === "remove" && (
        <NoteDialog
          title={`Take ${pending.source.name} off the list?`}
          description={
            isGovernedSource(pending.source.id)
              ? `The ${approvers} must approve this first. Until they do, the assistant keeps reading it.`
              : "The assistant stops reading it from the next question. Getting it back needs data governance."
          }
          noteLabel="Why is it coming off?"
          confirmLabel="Remove from list"
          destructive
          onSubmit={(note) =>
            apply(
              pending.source.id,
              removeFromList(pending.source, role, access.stakeholderId, note),
              isGovernedSource(pending.source.id) ? `Removal of ${pending.source.name} is awaiting approval` : `${pending.source.name} is off the list`,
            )
          }
          onClose={() => setPending(null)}
        />
      )}
      {pending?.kind === "ask" && (
        <NoteDialog
          title={`Ask to add ${pending.source.name} to the assistant's sources`}
          description="Data governance decides. The assistant does not read it until they approve."
          noteLabel={LISTING_REASON_LABEL}
          confirmLabel="Ask to list"
          onSubmit={(note) => ask(pending.source, note)}
          onClose={() => setPending(null)}
        />
      )}
      {pending?.kind === "decline" && (
        <NoteDialog
          title={isPendingRemoval(pending.source) ? `Decline removing ${pending.source.name}?` : `Decline ${pending.source.name}?`}
          description={
            isPendingRemoval(pending.source)
              ? "It stays on the list, and the assistant keeps reading it."
              : "It stays off the list, and the assistant keeps not reading it."
          }
          noteLabel="Why is it declined?"
          confirmLabel="Decline"
          onSubmit={(note) => decide(pending.source, decideListing(pending.source, "Decline", role, access.stakeholderId, note), isPendingRemoval(pending.source) ? `Removal of ${pending.source.name} is declined` : `${pending.source.name} is declined`)}
          onClose={() => setPending(null)}
        />
      )}
    </div>
  );
}
