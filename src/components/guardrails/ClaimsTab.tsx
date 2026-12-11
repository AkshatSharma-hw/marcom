/** FR-4.2.02 and SC-05. The claim library and the requests waiting on their three approvers. */

import { useState } from "react";
import { BookCheck, Plus } from "lucide-react";
import { toast } from "sonner";

import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { isSelectableClaim } from "@/data/enterprise/brandMarket";
import {
  CLAIM_ROUTE, claimDecisionBlock, claimRejectBlock, claimRequestFlags, claimRouteStatus, requestKindLabel, type ClaimRequest,
} from "@/data/enterprise/guardrailRequests";
import { stillToSign } from "@/data/enterprise/orgApproval";
import {
  claimCategoriesBySide, claimCategoryHelp, claimCategoryOf, claimStatusOf, renewBlock, type ClaimRecord,
} from "@/data/enterprise/guardrails";
import { fmtDate } from "@/lib/format";
import { ApplicabilityDialog, ClaimRequestDialog, RenewDialog } from "./ClaimDialogs";
import type { GuardrailsEnv } from "./useGuardrailsEnv";

const ALL = "all";

type Open =
  | { kind: "propose" }
  | { kind: "override" | "applicability" | "renew" | "withdraw"; claim: ClaimRecord }
  | null;

/** The product and the claims-register id under a wording, when there are any. */
function SourceLine({ parts }: { parts: string[] }) {
  const shown = parts.filter(Boolean);
  return shown.length ? <span className="block font-mono text-xs text-muted-foreground">{shown.join(" · ")}</span> : null;
}

/** GRD-007. Every rule, brief, content item, send and asset carrying the claim, by name. */
function WithdrawalList({ env, claimId }: { env: GuardrailsEnv; claimId: string }) {
  const impact = env.withdrawalImpact(claimId);
  const assetName = (id: string) => env.db.assets.find((a) => a.id === id)?.filename ?? id;
  const groups: { label: string; items: string[] }[] = [
    { label: "Rules proven by it", items: impact.ruleIds },
    { label: "Briefs that make it mandatory", items: impact.briefs.map((b) => `${b.id} ${b.title}`) },
    { label: "Content held", items: impact.contents.map((c) => `${c.id} ${c.title} (${c.status})`) },
    { label: "Sends paused", items: impact.communications.map((c) => `${c.id} ${c.subject} (${c.status})`) },
    { label: "Assets that list it", items: impact.assetIds.map((id) => `${id} ${assetName(id)}${impact.heldAssetIds.includes(id) ? " (held)" : ""}`) },
    { label: "Posts held", items: impact.posts.map((p) => `${p.id} (${p.status})`) },
  ].filter((g) => g.items.length > 0);
  if (groups.length === 0) return <p className="text-sm text-muted-foreground">Nothing carries this claim.</p>;
  return (
    <div className="max-h-64 space-y-2 overflow-y-auto text-sm" data-testid="withdraw-impact">
      {groups.map((g) => (
        <div key={g.label}>
          <p className="text-xs font-medium">{g.label}</p>
          <ul className="list-disc pl-4 text-xs">{g.items.map((item) => <li key={item}>{item}</li>)}</ul>
        </div>
      ))}
    </div>
  );
}

/** XC-004. What an approval does: the last signature puts the wording in the library. */
function claimApproveConsequence(request: ClaimRequest, env: GuardrailsEnv): string {
  const left = stillToSign(request.signOffs ?? [], CLAIM_ROUTE);
  return left.length <= 1
    ? `Your signature completes the route, so "${request.wording}" enters the claim library for ${env.brandName(request.brandId)}.`
    : `You sign "${request.wording}", and it waits on the next approver before it enters the library.`;
}

/** What a proof sheet shows: the wording and its evidence, whether a request or a library claim. */
interface ProofSubject {
  id: string;
  wording: string;
  proofLink: string;
  sourceRef?: string;
  markets: string[];
  expiresOn: string;
  attachedBy: string | null;
}

/**
 * GRD-014. "Open proof" opens the evidence here, read only, for every role that sees the
 * library. It never navigates to /governance or /research, which some signers cannot open.
 */
function ProofSheet({ env, subject, onClose }: { env: GuardrailsEnv; subject: ProofSubject; onClose: () => void }) {
  const proof = env.proofOf(subject.proofLink, subject.sourceRef);
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md" data-testid="proof-sheet">
        <DialogHeader>
          <DialogTitle>Proof for {subject.id}</DialogTitle>
          <DialogDescription>{subject.wording}</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">Proof document</dt>
          <dd>{proof.name}</dd>
          <dt className="text-muted-foreground">Summary</dt>
          <dd>{proof.summary}</dd>
          <dt className="text-muted-foreground">Valid markets</dt>
          <dd>{subject.markets.length ? subject.markets.map((m) => env.marketName(m)).join(", ") : "None"}</dd>
          <dt className="text-muted-foreground">Expires</dt>
          <dd>{subject.expiresOn ? fmtDate(subject.expiresOn) : "No expiry"}</dd>
          <dt className="text-muted-foreground">Attached by</dt>
          <dd>{subject.attachedBy ?? "Not recorded"}</dd>
        </dl>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A button, not a link: the proof opens in the sheet above. */
function OpenProof({ label, onOpen }: { label: string; onOpen: () => void }) {
  return (
    <button type="button" className="text-info underline" aria-label={label} onClick={onOpen}>Open proof</button>
  );
}

const requestProof = (env: GuardrailsEnv, r: ClaimRequest): ProofSubject => ({
  id: r.id, wording: r.wording, proofLink: r.proofLink, sourceRef: r.sourceRef, markets: r.markets, expiresOn: r.expiresOn,
  attachedBy: env.personName(r.requestedByStakeholderId),
});

/** GRD-006. What the signer is approving: the wording, the proof, the markets and the expiry. */
function ClaimFacts({ env, request, onOpenProof }: { env: GuardrailsEnv; request: ClaimRequest; onOpenProof: () => void }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs" data-testid="claim-approve-facts">
      <dt className="text-muted-foreground">Wording</dt>
      <dd>{request.wording}</dd>
      <dt className="text-muted-foreground">Proof</dt>
      <dd>{request.proofLink ? <OpenProof label={`Open proof for ${request.id}`} onOpen={onOpenProof} /> : "None attached"}</dd>
      <dt className="text-muted-foreground">Markets</dt>
      <dd>{request.markets.length ? request.markets.map((m) => env.marketName(m)).join(", ") : "None"}</dd>
      <dt className="text-muted-foreground">Expires</dt>
      <dd>{request.expiresOn ? fmtDate(request.expiresOn) : "No expiry"}</dd>
    </dl>
  );
}

function ClaimRequests({ env }: { env: GuardrailsEnv }) {
  const actor = { id: env.actorId, role: env.role, brandIds: env.myBrandIds };
  /* XC-004: both decisions are confirmed; a rejection says why, an approval may leave a note. */
  const [deciding, setDeciding] = useState<{ request: ClaimRequest; approve: boolean } | null>(null);
  const [proof, setProof] = useState<ProofSubject | null>(null);
  /* WF-003: the same decision Approvals makes, so the next signer is told either way. */
  const decide = (request: ClaimRequest, approve: boolean, note: string) => {
    setDeciding(null);
    const plan = env.decideClaim(request, approve ? "Approved" : "Rejected", note);
    if (plan.ok === false) {
      toast.error(plan.error);
      return;
    }
    if (plan.claim || !approve) toast.success(plan.message);
    else toast.info(plan.message);
  };

  const columns: Column<ClaimRequest>[] = [
    { key: "id", label: "Request", cell: (r) => <span className="whitespace-nowrap font-mono text-xs">{r.id}</span>, sort: (r) => r.id, csv: (r) => r.id },
    { key: "kind", label: "Kind", cell: (r) => requestKindLabel(r), csv: (r) => requestKindLabel(r) },
    {
      key: "wording",
      label: "Wording",
      cell: (r) => (
        <span className="block max-w-sm">
          {r.wording}
          <SourceLine parts={[r.productId ? env.productName(r.productId) : "", r.sourceRef ?? ""]} />
          {/* R50: the signers read what the environmental policy asks of green wording. */}
          {claimRequestFlags(r).map((flag) => (
            <span key={flag} className="block text-xs text-warning" data-testid="claim-request-flag">{flag}</span>
          ))}
        </span>
      ),
      sort: (r) => r.wording,
      csv: (r) => r.wording,
    },
    { key: "brand", label: "Brand", cell: (r) => env.brandName(r.brandId), sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId) },
    { key: "category", label: "Category", cell: (r) => r.category, sort: (r) => r.category, csv: (r) => r.category },
    { key: "by", label: "Requested by", cell: (r) => env.personName(r.requestedByStakeholderId), csv: (r) => env.personName(r.requestedByStakeholderId) },
    { key: "status", label: "Status", cell: (r) => <StatusBadge status={r.status} />, sort: (r) => r.status, csv: (r) => r.status },
    {
      key: "actions",
      label: "Actions",
      cell: (r) => {
        if (r.claimId) return <span className="font-mono text-xs">{r.claimId}</span>;
        const route = claimRouteStatus(r, env.role);
        const canSign = claimDecisionBlock(r, actor) === null;
        const canReject = claimRejectBlock(r, actor) === null;
        return (
          <div className="space-y-1">
            {(canSign || canReject) && (
              <div className="flex gap-1">
                {canSign && <Button size="sm" aria-label={`Approve ${r.id}`} onClick={() => setDeciding({ request: r, approve: true })}>Approve</Button>}
                {canReject && <Button variant="outline" size="sm" aria-label={`Reject ${r.id}`} onClick={() => setDeciding({ request: r, approve: false })}>Reject</Button>}
              </div>
            )}
            {route && <span className="block text-xs text-muted-foreground" data-testid="claim-route">{route}</span>}
          </div>
        );
      },
    },
  ];

  return (
    <section className="space-y-2" aria-label="Claim requests">
      <h2 className="text-sm font-medium">Claim requests</h2>
      <DataList
        id="guardrails-requests"
        rows={env.scopedRequests}
        columns={columns}
        text={(r) => `${r.id} ${r.wording} ${r.category} ${r.sourceRef ?? ""}`}
        statusOf={(r) => r.status}
        statusLabel="requests"
        empty={<p className="text-sm text-muted-foreground">No claim requests in this scope.</p>}
      />
      {deciding && (
        <DecisionConfirm
          open
          verb={deciding.approve ? "Approve" : "Reject"}
          object={deciding.request.id}
          consequence={
            deciding.approve
              ? claimApproveConsequence(deciding.request, env)
              : `${deciding.request.id} closes, and ${env.personName(deciding.request.requestedByStakeholderId)} sees your reason.`
          }
          blocked={deciding.approve ? claimDecisionBlock(deciding.request, actor) : null}
          reasonRequired
          reasonLabel={deciding.approve ? "Note on the evidence (required)" : undefined}
          onConfirm={(note) => decide(deciding.request, deciding.approve, note)}
          onCancel={() => setDeciding(null)}
        >
          {deciding.approve && <ClaimFacts env={env} request={deciding.request} onOpenProof={() => setProof(requestProof(env, deciding.request))} />}
        </DecisionConfirm>
      )}
      {proof && <ProofSheet env={env} subject={proof} onClose={() => setProof(null)} />}
    </section>
  );
}

export function ClaimsTab({ env }: { env: GuardrailsEnv }) {
  const [open, setOpen] = useState<Open>(null);
  const [category, setCategory] = useState(ALL);
  const [proof, setProof] = useState<ProofSubject | null>(null);

  const sides = claimCategoriesBySide();
  const categories = [...sides.B2B, ...sides.B2C];
  const categoryOf = (c: ClaimRecord) => claimCategoryOf(c, env.edb);
  const rows = env.scopedClaims.filter((c) => category === ALL || categoryOf(c) === category);
  const markets = (c: ClaimRecord) => c.markets.map(env.marketName).join(", ");
  const marketCodes = (c: ClaimRecord) => c.markets.map(env.marketCode).join(", ");
  const personas = (c: ClaimRecord) => (c.personaIds.length ? c.personaIds.map(env.personaName).join(", ") : "All personas");

  const columns: Column<ClaimRecord>[] = [
    { key: "id", label: "Claim id", cell: (c) => <span className="whitespace-nowrap font-mono text-xs">{c.id}</span>, sort: (c) => c.id, csv: (c) => c.id },
    {
      key: "wording",
      label: "Wording",
      cell: (c) => (
        <span className="block max-w-sm">
          {c.wording}
          <SourceLine parts={[c.sourceRef ?? ""]} />
        </span>
      ),
      sort: (c) => c.wording,
      csv: (c) => c.wording,
    },
    { key: "brand", label: "Brand", cell: (c) => env.brandName(c.brandId), sort: (c) => env.brandName(c.brandId), csv: (c) => env.brandName(c.brandId) },
    { key: "category", label: "Category", cell: categoryOf, sort: categoryOf, csv: categoryOf },
    { key: "status", label: "Status", cell: (c) => <StatusBadge status={claimStatusOf(c)} />, sort: (c) => claimStatusOf(c), csv: (c) => claimStatusOf(c) },
    { key: "expires", label: "Expires", cell: (c) => <span className="whitespace-nowrap">{fmtDate(c.expiresOn)}</span>, sort: (c) => c.expiresOn, csv: (c) => c.expiresOn },
    {
      key: "proof",
      label: "Proof",
      cell: (c) => (
        <OpenProof
          label={`Open proof for ${c.id}`}
          onOpen={() => setProof({ id: c.id, wording: c.wording, proofLink: c.proofLink, sourceRef: c.sourceRef, markets: c.markets, expiresOn: c.expiresOn, attachedBy: env.proofAttachedBy(c.id) })}
        />
      ),
      csv: (c) => env.proofOf(c.proofLink, c.sourceRef).name,
    },
    { key: "markets", label: "Valid markets", cell: (c) => <span title={markets(c)}>{marketCodes(c)}</span>, csv: markets },
    { key: "personas", label: "Personas", cell: personas, csv: personas },
    { key: "owner", label: "Owner", cell: (c) => c.ownerScope, sort: (c) => c.ownerScope, csv: (c) => c.ownerScope },
    {
      key: "override",
      label: "Brand override",
      cell: (c) => (c.overrideAllowed ? "Allowed" : "Not allowed"),
      csv: (c) => (c.overrideAllowed ? "Allowed" : "Not allowed"),
    },
    {
      key: "actions",
      label: "Actions",
      cell: (c) => {
        const live = isSelectableClaim(c);
        const change = env.canChange(c);
        if (!env.canPropose && !env.canApprove) return <span className="text-xs text-muted-foreground">View only</span>;
        return (
          <div className="flex flex-wrap gap-1">
            {env.canPropose && <Button variant="ghost" size="sm" aria-label={`Override ${c.id}`} onClick={() => setOpen({ kind: "override", claim: c })}>Override</Button>}
            {change && <Button variant="ghost" size="sm" aria-label={`Set applicability of ${c.id}`} onClick={() => setOpen({ kind: "applicability", claim: c })}>Applicability</Button>}
            {env.canManageClaims && renewBlock(c) === null && <Button variant="ghost" size="sm" aria-label={`Renew ${c.id}`} onClick={() => setOpen({ kind: "renew", claim: c })}>Renew</Button>}
            {env.canManageClaims && live && <Button variant="ghost" size="sm" aria-label={`Withdraw ${c.id}`} onClick={() => setOpen({ kind: "withdraw", claim: c })}>Withdraw</Button>}
          </div>
        );
      },
    },
  ];

  const propose = env.canPropose ? (
    <Button size="sm" onClick={() => setOpen({ kind: "propose" })}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Propose claim</Button>
  ) : undefined;

  const withdrawing = open?.kind === "withdraw" ? open.claim : null;

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Label htmlFor="claim-category" className="text-xs text-muted-foreground">Category</Label>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger id="claim-category" className="h-8 w-48" aria-label="Filter by category"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All categories</SelectItem>
              {categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
          <span className="text-xs text-muted-foreground">{claimCategoryHelp()}</span>
        </div>
        <DataList
          id="guardrails-claims"
          rows={rows}
          columns={columns}
          text={(c) => `${c.id} ${c.wording} ${c.sourceRef ?? ""} ${env.brandName(c.brandId)} ${categoryOf(c)} ${markets(c)} ${marketCodes(c)}`}
          statusOf={(c) => claimStatusOf(c)}
          statusLabel="statuses"
          defaultHidden={["owner", "personas"]}
          actions={propose}
          empty={
            <EmptyState
              icon={BookCheck}
              title="The claim library holds the wording legal has approved for use."
              action={env.canPropose ? { label: "Propose claim", onClick: () => setOpen({ kind: "propose" }) } : undefined}
            />
          }
        />
      </div>
      <ClaimRequests env={env} />
      {proof && <ProofSheet env={env} subject={proof} onClose={() => setProof(null)} />}
      {open?.kind === "propose" && <ClaimRequestDialog env={env} onClose={() => setOpen(null)} />}
      {open?.kind === "override" && <ClaimRequestDialog key={open.claim.id} env={env} overrides={open.claim} onClose={() => setOpen(null)} />}
      {open?.kind === "applicability" && <ApplicabilityDialog key={open.claim.id} env={env} claim={open.claim} onClose={() => setOpen(null)} />}
      {open?.kind === "renew" && <RenewDialog key={open.claim.id} env={env} claim={open.claim} onClose={() => setOpen(null)} />}
      {withdrawing && (
        <DecisionConfirm
          open
          verb="Withdraw"
          object={withdrawing.id}
          consequence="No asset form will offer it, and a renewal later needs the signers again. Everything below carries it: briefs reopen; assets, content, posts and sends are held until their copy changes. Each owner is told."
          reasonRequired
          destructive
          onCancel={() => setOpen(null)}
          onConfirm={(reason) => {
            const refused = env.withdrawClaim(withdrawing, reason);
            if (refused) {
              toast.error(refused);
              return;
            }
            toast.success(`${withdrawing.id} withdrawn`);
            setOpen(null);
          }}
        >
          <WithdrawalList env={env} claimId={withdrawing.id} />
        </DecisionConfirm>
      )}
    </div>
  );
}
