/**
 * FR-3.1.06. An analyst proposes, a reviewer decides with a reason. Approval moves
 * the live figure and keeps the old one in history; rejection touches only the
 * proposal, so the figure cannot change.
 */

import { useState } from "react";
import { GitPullRequest, History, Plus, Sigma } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { sectionTone } from "@/components/platform/tones";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { SourceConfidence } from "@/data/enterprise/brandMarket";
import {
  MARKET_ANALYST_NAME, SOURCE_CONFIDENCE_LEVELS, STRATEGY_LEAD_ROLE, approveProposal, canDecideProposal,
  emptyProposalDraft, fmtFigureValue, hasErrors, isRefinable, nextMarketId, openProposalFor, proposalDecidedNotice, proposalFromDraft, rejectProposal,
  sourceById, validateDecision, validateProposalDraft,
  type FigureProposal, type MarketErrors, type MarketFigure, type ProposalDraft,
} from "@/data/enterprise/market";
import { fmtDate } from "@/lib/format";
import type { DecisionEvent } from "@/lib/notify";
import { NoSourceBadge, ReadOnlyNote, SourcedFigure } from "./shared";
import type { MarketEnv } from "./useMarketEnv";

function ProposeDialog(props: { env: MarketEnv; figureId: string; onClose: () => void }) {
  const { env, figureId, onClose } = props;
  const [draft, setDraft] = useState<ProposalDraft>(() => emptyProposalDraft(figureId));
  const [errors, setErrors] = useState<MarketErrors>({});
  const change = (patch: Partial<ProposalDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const options = env.scopedFigures.filter(isRefinable).map((f) => ({ value: f.id, label: f.name }));
  const live = env.figures.records.find((f) => f.id === draft.figureId);

  const pickSource = (sourceId: string) =>
    change({ sourceId, confidence: draft.confidence || sourceById(env.allSources, sourceId)?.confidence || "" });

  const save = () => {
    const found = validateProposalDraft(draft, env.figures.records, env.proposals.records);
    /* MKT-003: a figure outside the reader's brands takes no proposal, whatever opened the dialog. */
    found.figureId ??= env.figureRefusal(draft.figureId) ?? undefined;
    setErrors(found);
    if (hasErrors(found)) return;
    env.proposals.createIn({ id: nextMarketId("PRP", env.proposals.records), ...proposalFromDraft(draft, env.actorId) });
    toast.success("Proposal sent for review");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Propose a new figure</DialogTitle>
          <DialogDescription>The live figure stays as it is until a reviewer approves this.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <PickList
            id="proposal-figure"
            label="Figure"
            value={draft.figureId}
            onChange={(id) => change({ figureId: id })}
            options={options}
            error={errors.figureId}
            hint="Market size comes from the sizing model, so it changes there."
          />
          {live && <p className="text-xs text-muted-foreground">Live value: {fmtFigureValue(live.value, live)}</p>}
          <Field id="proposal-value" label={live?.unit === "currency" ? `Proposed value (${live.currency})` : "Proposed value (%)"} error={errors.value}>
            <Input id="proposal-value" inputMode="decimal" value={draft.value} onChange={(e) => change({ value: e.target.value })} />
          </Field>
          <Field id="proposal-rationale" label="Why it should change" error={errors.rationale}>
            <Textarea id="proposal-rationale" value={draft.rationale} onChange={(e) => change({ rationale: e.target.value })} />
          </Field>
          <PickList id="proposal-source" label="Source" value={draft.sourceId} onChange={pickSource} options={env.sourceOptions} error={errors.sourceId} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="proposal-date" label="Date" error={errors.date}>
              <Input id="proposal-date" type="date" value={draft.date} onChange={(e) => change({ date: e.target.value })} />
            </Field>
            <PickList
              id="proposal-confidence"
              label="Confidence"
              value={draft.confidence}
              onChange={(value) => change({ confidence: value as SourceConfidence })}
              options={SOURCE_CONFIDENCE_LEVELS.map((level) => ({ value: level, label: level }))}
              error={errors.confidence}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Send for review</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DecisionDialog(props: { env: MarketEnv; proposal: FigureProposal; onClose: () => void }) {
  const { env, proposal, onClose } = props;
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<MarketErrors>({});
  const figure = env.figures.records.find((f) => f.id === proposal.figureId);

  const decide = (approved: boolean) => {
    const found = validateDecision(reason);
    setErrors(found);
    if (hasErrors(found) || !figure) return;
    /* XC-001: either way, the proposer hears the decision and its reason. */
    const tellProposer = (event: DecisionEvent) =>
      env.tell(proposalDecidedNotice({ proposal, figureName: figure.name, event, deciderName: env.personName(env.actorId), reason }));
    if (approved) {
      const result = approveProposal(proposal, figure, env.actorId, reason);
      env.figures.updateIn(figure.id, result.figure);
      env.proposals.updateIn(proposal.id, result.proposal);
      tellProposer(result.event);
      toast.success(`${figure.name} updated`);
    } else {
      const result = rejectProposal(proposal, env.actorId, reason);
      env.proposals.updateIn(proposal.id, result.proposal);
      tellProposer(result.event);
      toast.success("Proposal rejected. The live figure is unchanged");
    }
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Review proposal {proposal.id}</DialogTitle>
          <DialogDescription>{figure?.name}</DialogDescription>
        </DialogHeader>
        {figure && (
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <div><dt className="text-xs text-muted-foreground">Live value</dt><dd>{fmtFigureValue(figure.value, figure)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Proposed value</dt><dd>{fmtFigureValue(proposal.proposedValue, figure)}</dd></div>
          </dl>
        )}
        <p className="text-sm">{proposal.rationale}</p>
        <p className="text-xs text-muted-foreground">
          Source: {env.sourceName(proposal.sourceId)}, {fmtDate(proposal.date)}, {proposal.confidence} confidence. Proposed by {env.personName(proposal.proposedByStakeholderId)}.
        </p>
        <ErrorSummary errors={errors} />
        <Field id="decision-reason" label="Reason for the decision" error={errors.reason}>
          <Textarea id="decision-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" onClick={() => decide(false)}>Reject</Button>
          <Button onClick={() => decide(true)}>Approve</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function HistoryDialog({ env, figure, onClose }: { env: MarketEnv; figure: MarketFigure; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>History of {figure.name}</DialogTitle>
          <DialogDescription>Live value {fmtFigureValue(figure.value, figure)}. Values it replaced, newest first.</DialogDescription>
        </DialogHeader>
        {figure.history.length === 0 && <p className="text-sm text-muted-foreground">No earlier values.</p>}
        <ul className="space-y-2 text-sm" data-testid="figure-history">
          {figure.history.map((entry) => (
            <li key={`${entry.reference}-${entry.replacedOn}`} className="rounded-md border p-2">
              <div className="font-medium">{fmtFigureValue(entry.value, figure)}</div>
              <p className="text-xs text-muted-foreground">
                Replaced {fmtDate(entry.replacedOn)} by {env.personName(entry.replacedByStakeholderId)} ({entry.reference}). {entry.reason}
              </p>
              <p className="text-xs text-muted-foreground">Source then: {env.sourceName(entry.sourceId) || "None"}.</p>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

export function RefinementTab({ env, figureParam }: { env: MarketEnv; figureParam: string | null }) {
  const [proposing, setProposing] = useState<string | null>(env.canEdit ? figureParam : null);
  const [deciding, setDeciding] = useState<FigureProposal | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const figureOf = (id: string) => env.figures.records.find((f) => f.id === id);
  const history = viewing ? figureOf(viewing) : undefined;
  const valueOf = (p: FigureProposal) => {
    const figure = figureOf(p.figureId);
    return figure ? fmtFigureValue(p.proposedValue, figure) : String(p.proposedValue);
  };

  const proposalColumns: Column<FigureProposal>[] = [
    { key: "id", label: "Proposal", cell: (p) => <span className="font-mono text-xs">{p.id}</span>, sort: (p) => p.id, csv: (p) => p.id },
    { key: "figure", label: "Figure", cell: (p) => figureOf(p.figureId)?.name, sort: (p) => figureOf(p.figureId)?.name ?? "", csv: (p) => figureOf(p.figureId)?.name ?? "" },
    {
      key: "value",
      label: "Proposed value",
      right: true,
      cell: (p) => <SourcedFigure sourceName={env.sourceName(p.sourceId)} date={p.date} confidence={p.confidence}>{valueOf(p)}</SourcedFigure>,
      sort: (p) => p.proposedValue,
      csv: valueOf,
    },
    { key: "rationale", label: "Why", cell: (p) => <span className="block max-w-sm">{p.rationale}</span>, csv: (p) => p.rationale },
    { key: "by", label: "Proposed by", cell: (p) => env.personName(p.proposedByStakeholderId), sort: (p) => env.personName(p.proposedByStakeholderId), csv: (p) => env.personName(p.proposedByStakeholderId) },
    { key: "on", label: "Proposed on", cell: (p) => fmtDate(p.proposedOn), sort: (p) => p.proposedOn, csv: (p) => p.proposedOn },
    { key: "status", label: "Status", cell: (p) => <StatusBadge status={p.status} />, sort: (p) => p.status, csv: (p) => p.status },
    { key: "reason", label: "Decision reason", cell: (p) => <span className="block max-w-sm">{p.decisionReason || "Waiting on a reviewer"}</span>, csv: (p) => p.decisionReason },
    {
      key: "review",
      label: "Review",
      cell: (p) =>
        canDecideProposal(env.role, p, env.actorId) ? (
          <Button size="sm" aria-label={`Review ${p.id}`} onClick={() => setDeciding(p)}>Review</Button>
        ) : null,
    },
  ];

  const figureColumns: Column<MarketFigure>[] = [
    { key: "name", label: "Figure", cell: (f) => f.name, sort: (f) => f.name, csv: (f) => f.name },
    { key: "kind", label: "Kind", cell: (f) => f.kind, sort: (f) => f.kind, csv: (f) => f.kind },
    { key: "category", label: "Category", cell: (f) => env.categoryName(f.categoryId), sort: (f) => env.categoryName(f.categoryId), csv: (f) => env.categoryName(f.categoryId) },
    {
      key: "value",
      label: "Live value",
      right: true,
      cell: (f) => <SourcedFigure sourceName={env.sourceName(f.sourceId)} date={f.date} confidence={f.confidence}>{fmtFigureValue(f.value, f)}</SourcedFigure>,
      sort: (f) => f.value,
      csv: (f) => fmtFigureValue(f.value, f),
    },
    { key: "source", label: "Source", cell: (f) => env.sourceName(f.sourceId) || <NoSourceBadge />, sort: (f) => env.sourceName(f.sourceId), csv: (f) => env.sourceName(f.sourceId) || "No source" },
    {
      key: "previous",
      label: "Previous value",
      right: true,
      cell: (f) => (f.history[0] ? fmtFigureValue(f.history[0].value, f) : "None"),
      csv: (f) => (f.history[0] ? fmtFigureValue(f.history[0].value, f) : ""),
    },
    {
      key: "actions",
      label: "Actions",
      cell: (f) => (
        <span className="flex flex-wrap gap-1">
          <Button variant="ghost" size="sm" aria-label={`History of ${f.name}`} onClick={() => setViewing(f.id)}>
            <History className="mr-1 h-3 w-3" aria-hidden="true" /> History ({f.history.length})
          </Button>
          {env.canEdit && isRefinable(f) && !openProposalFor(f.id, env.proposals.records) && (
            <Button variant="outline" size="sm" aria-label={`Propose new ${f.name}`} onClick={() => setProposing(f.id)}>Propose</Button>
          )}
        </span>
      ),
    },
  ];

  const inReview = env.scopedProposals.filter((p) => p.status === "In review").length;

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        {MARKET_ANALYST_NAME} proposes and the {STRATEGY_LEAD_ROLE} approves. A rejection always carries a reason.
      </p>
      <section className="space-y-2" aria-label="Proposals">
        <SectionHeading
          icon={<GitPullRequest />}
          title="Proposals"
          tone={inReview > 0 ? sectionTone("In review") : "neutral"}
          summary={`${inReview} in review · ${env.scopedProposals.length - inReview} decided · ${env.scopedProposals.length} in scope`}
        />
        {!env.canEdit && !env.canApprove && <ReadOnlyNote who={`${MARKET_ANALYST_NAME} proposes and the ${STRATEGY_LEAD_ROLE} reviews.`} />}
        <DataList
          id="market-proposals"
          rows={env.scopedProposals}
          columns={proposalColumns}
          text={(p) => `${figureOf(p.figureId)?.name ?? ""} ${p.rationale}`}
          statusOf={(p) => p.status}
          defaultHidden={["on"]}
          actions={env.canEdit ? (
            <Button size="sm" onClick={() => setProposing("")}><Plus className="mr-1 h-3 w-3" aria-hidden="true" /> Propose a figure</Button>
          ) : undefined}
          empty={
            <EmptyState
              icon={History}
              title="Proposed changes to market figures wait here for a reviewer."
              action={env.canEdit ? { label: "Propose a figure", onClick: () => setProposing("") } : undefined}
            />
          }
        />
      </section>
      <section className="space-y-2" aria-label="Live figures">
        <SectionHeading
          icon={<Sigma />}
          title="Live figures"
          summary={`${env.scopedFigures.length} in scope · ${env.scopedFigures.filter((f) => f.history.length > 0).length} revised at least once`}
        />
        <DataList
          id="market-figures"
          rows={env.scopedFigures}
          columns={figureColumns}
          text={(f) => `${f.name} ${f.kind} ${env.categoryName(f.categoryId)}`}
          statusOf={(f) => f.kind}
          statusLabel="kinds"
          empty={<EmptyState icon={History} title="Market figures for the categories in scope appear here." action={{ label: "Show all brands", onClick: env.clearScope }} />}
        />
      </section>

      {proposing !== null && <ProposeDialog env={env} figureId={proposing} onClose={() => setProposing(null)} />}
      {deciding && <DecisionDialog key={deciding.id} env={env} proposal={deciding} onClose={() => setDeciding(null)} />}
      {history && <HistoryDialog env={env} figure={history} onClose={() => setViewing(null)} />}
    </div>
  );
}
