/** FR-4.1.05. The published version, the open version and its sign-offs, and the version history. */

import { useState } from "react";
import { GitBranchPlus, Lock } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import { DataList, type Column } from "@/components/programs/DataList";
import { Field } from "@/components/programs/shared";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  CEO_ROLE, GATE_ROLE, approvalBlockReason, approvalOpenItems, approvalWarnings, canReturnToDraft, createNextVersion, requiredGates, returnToDraftPatch,
  settledChanges, signOffBlocker, signOffPatch, versionChanges, versionEditError,
  type ArchitectureVersion, type SignOffGate,
} from "@/data/enterprise/architecture";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import { fmtDateShort, plural } from "@/lib/format";
import { BusinessModelTag, GatedLink, LockNotice, SectionTitle, VersionBadge } from "./shared";
import type { ArchitectureEnv } from "./useArchitectureEnv";

function signedLine(env: ArchitectureEnv, version: ArchitectureVersion): string {
  return version.signOffs
    .map((s) => `${s.gate}: ${env.personName(s.stakeholderId)}, ${fmtDateShort(s.signedOn)}`)
    .join("; ");
}

function SummaryEditor({ env, version }: { env: ArchitectureEnv; version: ArchitectureVersion }) {
  const [summary, setSummary] = useState(version.summary);
  const blocked = versionEditError(version);
  const save = () => {
    const error = versionEditError(version);
    if (error || !env.canEdit) {
      toast.error(error ?? "You cannot edit this version.");
      return;
    }
    env.versions.updateIn(version.id, { summary: summary.trim() });
    toast.success(`Version ${version.version} summary saved`);
  };
  return (
    <div className="space-y-2">
      <Field id={`summary-${version.id}`} label="Summary">
        <Textarea id={`summary-${version.id}`} rows={2} value={summary} disabled={Boolean(blocked) || !env.canEdit} onChange={(e) => setSummary(e.target.value)} />
      </Field>
      {!blocked && env.canEdit && <Button size="sm" variant="outline" onClick={save}>Save summary</Button>}
    </div>
  );
}

function CreateVersionButton({ env, label = "Create new version" }: { env: ArchitectureEnv; label?: string }) {
  const open = env.working;
  const create = () => {
    const { version, error } = createNextVersion(env.versions.records, env.actorId, DEMO_NOW_ISO);
    if (!version || !env.canEdit) {
      toast.error(error ?? "You cannot create a version.");
      return;
    }
    env.versions.createIn(version, "ARV-");
    toast.success(`Version ${version.version} created`, { description: "Brand cards, roles and models can change again." });
  };
  return (
    <div className="space-y-1">
      <Button size="sm" disabled={Boolean(open) || !env.canEdit} onClick={create}>
        <GitBranchPlus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> {label}
      </Button>
      {open && <p className="text-xs text-muted-foreground">Version {open.version} is already open, so work there.</p>}
    </div>
  );
}

function WorkingPanel({ env, working }: { env: ArchitectureEnv; working: ArchitectureVersion }) {
  const [confirming, setConfirming] = useState<SignOffGate | null>(null);
  const required = requiredGates(working, env.published);
  const signed = (gate: SignOffGate) => working.signOffs.find((s) => s.gate === gate);
  const brands = env.db.brands;
  const changes = versionChanges({ working, published: env.published, cards: env.cards.records, brandName: env.brandName });
  const approvalInput = { working, cards: env.cards.records, roles: env.roles.records, brands, brandName: env.brandName };
  const warnings = approvalWarnings(approvalInput);
  const openItems = approvalOpenItems(approvalInput);
  /* The gate is still shown while items are open, so the approver sees why it waits. */
  const myGate = required.find((gate) => !signOffBlocker(working, gate, env.role, required, env.actorId));
  const openReason = approvalBlockReason(openItems);
  const last = required.filter((gate) => !signed(gate)).length === 1;
  const canReturn = working.status === "In approval" && canReturnToDraft(env.role);

  /* The gates sign in any order, so every unsigned one is open at once; the
     version locks when the last of them signs. */
  const route: WorkflowStep[] = [
    ...required.map((gate): WorkflowStep => {
      const done = signed(gate);
      return {
        id: gate,
        label: `${gate} sign-off`,
        state: done ? "done" : "current",
        owner: done ? env.personName(done.stakeholderId) : `${GATE_ROLE[gate]} role`,
        meta: done ? fmtDateShort(done.signedOn) : "Waiting",
      };
    }),
    {
      id: "publish",
      label: "Locked and published",
      state: working.locked ? "done" : "upcoming",
      meta: "To the Rulebook",
    },
  ];

  const sign = (gate: SignOffGate) => {
    const blocker = signOffBlocker(working, gate, env.role, required, env.actorId, openItems);
    if (blocker) {
      toast.error(blocker);
      return;
    }
    const patch = signOffPatch({ version: working, gate, actorId: env.actorId, on: DEMO_NOW_ISO, required, cards: env.cards.records, roles: env.roles.records });
    env.versions.updateIn(working.id, patch);
    if (!patch.locked) {
      toast.success(`${gate} signed version ${working.version}`, { description: "It is waiting on the remaining sign-off." });
      return;
    }
    for (const { id, patch: settled } of settledChanges(env.modelChanges.records, { id: working.id, signOffs: patch.signOffs ?? [] }, DEMO_NOW_ISO)) {
      env.modelChanges.updateIn(id, settled);
    }
    toast.success(`Version ${working.version} approved and locked`, { description: "It is published to the Rulebook." });
  };

  return (
    <Card data-testid="working-version">
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <SectionTitle>Open version {working.version}</SectionTitle>
          <VersionBadge status={working.status} locked={working.locked} />
        </div>
        <SummaryEditor key={working.id} env={env} version={working} />

        <div className="space-y-1 text-xs">
          <p className="font-medium">Changes since the published version</p>
          {changes.length === 0 && <p className="text-muted-foreground">None yet.</p>}
          <ul className="list-disc pl-4" data-testid="version-changes">
            {changes.map((line) => <li key={line}>{line}</li>)}
          </ul>
        </div>

        {warnings.length > 0 && (
          <div className="space-y-1 rounded-md border border-warning/30 bg-warning/10 p-3 text-xs" data-testid="approval-warnings">
            <p className="font-medium">To look at before approving ({warnings.length})</p>
            <ul className="list-disc pl-4">
              {warnings.map((line) => <li key={line}>{line}</li>)}
            </ul>
          </div>
        )}

        <div className="space-y-2">
          <p className="text-xs font-medium">
            {required.includes("CEO") ? "A model changed, so the CMO, the VP of Brand and the CEO all sign." : "No model changed, so the CMO and the VP of Brand sign."}
          </p>
          <WorkflowPreview label={`Sign-off route for version ${working.version}`} steps={route} className="rounded-md border p-3" />
          <ul className="space-y-1 text-xs" data-testid="sign-offs">
            {required.map((gate) => {
              const done = signed(gate);
              return (
                <li key={gate} data-testid={`gate-${gate}`}>
                  {gate === "CEO" ? `CEO (${GATE_ROLE.CEO} role)` : gate}: {done ? `signed by ${env.personName(done.stakeholderId)}` : "not signed yet"}
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap gap-2">
            {myGate && (
              <Button size="sm" disabled={Boolean(openReason)} aria-describedby={openReason ? "approve-blocked" : undefined} onClick={() => setConfirming(myGate)}>
                Approve as {myGate}
              </Button>
            )}
            {canReturn && (
              <Button size="sm" variant="outline" onClick={() => env.versions.updateIn(working.id, returnToDraftPatch())}>Return to draft</Button>
            )}
          </div>
          {myGate && openReason && <p id="approve-blocked" className="text-xs text-muted-foreground" data-testid="approve-blocked">{openReason}</p>}
        </div>
      </CardContent>

      <AlertDialog open={confirming !== null} onOpenChange={(open) => { if (!open) setConfirming(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Approve version {working.version}?</AlertDialogTitle>
            <AlertDialogDescription>
              {last
                ? "This is the last sign-off, so the version locks and publishes to the Rulebook. It cannot be edited after that."
                : "Your sign-off is recorded. The version locks and publishes when the other approver signs."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Not yet</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (confirming) sign(confirming); setConfirming(null); }}>Approve</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

function VersionDialog({ env, version, onClose }: { env: ArchitectureEnv; version: ArchitectureVersion; onClose: () => void }) {
  const blocked = versionEditError(version);
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Version {version.version}</DialogTitle>
          <DialogDescription>{version.locked ? `Published ${fmtDateShort(version.publishedOn ?? "")}.` : "Still open."}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {blocked && <LockNotice reason={blocked} />}
          <SummaryEditor env={env} version={version} />
          <section className="space-y-1" aria-label="Models in this version">
            <SectionTitle>Models</SectionTitle>
            <ul className="space-y-1 text-sm">
              {version.portfolios.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-2">
                  <BusinessModelTag model={p.businessModel} /> {p.name}: {p.model}
                </li>
              ))}
            </ul>
          </section>
          {version.locked && (
            <section className="space-y-1" aria-label="Cards in this version">
              <SectionTitle>Published brand cards ({version.cards.length})</SectionTitle>
              <ul className="space-y-1 text-xs">
                {version.cards.map((c) => {
                  const role = version.roles.find((r) => r.brandId === c.brandId)?.role;
                  return <li key={c.id}><span className="font-medium">{env.brandName(c.brandId)}</span>{role ? `, ${role}` : ""}: {c.endorsementRule}</li>;
                })}
              </ul>
            </section>
          )}
          {version.signOffs.length > 0 && <p className="text-xs text-muted-foreground">{signedLine(env, version)}</p>}
        </div>
        <DialogFooter className="items-end gap-2">
          {version.locked && <CreateVersionButton env={env} />}
          <Button variant="outline" onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function VersionsTab({ env }: { env: ArchitectureEnv }) {
  const [viewingId, setViewingId] = useState<string | null>(null);
  const viewing = env.versions.records.find((v) => v.id === viewingId);
  const { published, working } = env;
  const rows = [...env.versions.records].sort((a, b) => b.version - a.version);
  const statusText = (v: ArchitectureVersion) => (v.id === published?.id ? "Published" : v.locked ? "Superseded" : v.status);

  const columns: Column<ArchitectureVersion>[] = [
    { key: "version", label: "Version", sort: (v) => v.version, csv: (v) => v.version, cell: (v) => <span className="font-medium">Version {v.version}</span> },
    { key: "status", label: "Status", sort: statusText, csv: statusText, cell: (v) => <span className="flex flex-wrap items-center gap-1.5"><VersionBadge status={v.status} locked={v.locked} /><span className="text-xs text-muted-foreground">{statusText(v)}</span></span> },
    { key: "summary", label: "Summary", csv: (v) => v.summary, cell: (v) => <span className="block min-w-56 text-xs">{v.summary}</span> },
    { key: "signed", label: "Signed by", csv: (v) => signedLine(env, v), cell: (v) => <span className="block min-w-48 text-xs">{signedLine(env, v) || "Not signed"}</span> },
    { key: "published", label: "Published", sort: (v) => v.publishedOn ?? "", csv: (v) => v.publishedOn ?? "", cell: (v) => <span className="whitespace-nowrap text-xs">{v.publishedOn ? fmtDateShort(v.publishedOn) : "Not published"}</span> },
    { key: "cards", label: "Cards", right: true, csv: (v) => v.cards.length, cell: (v) => v.cards.length },
    { key: "open", label: "Actions", cell: (v) => <Button variant="outline" size="sm" aria-label={`View version ${v.version}`} onClick={() => setViewingId(v.id)}>View</Button> },
  ];

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        Versions cover the whole enterprise, so the brand filter does not narrow them. The CEO signs with the {CEO_ROLE} role.
      </p>
      <div className="grid gap-3 lg:grid-cols-2">
        <Card data-testid="published-version">
          <CardContent className="space-y-2 p-4">
            {published ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <SectionTitle>Published version {published.version}</SectionTitle>
                  <VersionBadge status={published.status} locked={published.locked} />
                </div>
                <p className="text-sm">{published.summary}</p>
                <p className="text-xs text-muted-foreground">
                  Published to the Rulebook on {fmtDateShort(published.publishedOn ?? "")}, with {plural(published.cards.length, "brand card")}.
                </p>
                <p className="text-xs text-muted-foreground">{signedLine(env, published)}</p>
                <p className="text-xs">
                  <GatedLink role={env.role} to="/rulebook">Open the Rulebook</GatedLink>
                </p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No version has been published yet.</p>
            )}
          </CardContent>
        </Card>
        {working ? (
          <WorkingPanel env={env} working={working} />
        ) : (
          <Card data-testid="no-working-version">
            <CardContent className="space-y-3 p-4">
              <p className="flex items-center gap-2 text-sm font-medium"><Lock className="h-4 w-4" aria-hidden="true" /> No open version</p>
              <p className="text-xs text-muted-foreground">Version {published?.version} is locked. A change needs a new version.</p>
              <CreateVersionButton env={env} />
            </CardContent>
          </Card>
        )}
      </div>

      <section className="space-y-2" aria-label="Version history">
        <SectionTitle>Version history</SectionTitle>
        <DataList
          id="architecture-versions"
          rows={rows}
          columns={columns}
          text={(v) => `${v.version} ${v.summary} ${statusText(v)}`}
          statusOf={statusText}
          statusLabel="statuses"
          defaultHidden={["cards"]}
          empty={<EmptyState icon={GitBranchPlus} title="No versions yet" hint="Each approved architecture is kept here as a locked version." />}
        />
      </section>
      {viewing && <VersionDialog key={viewing.id} env={env} version={viewing} onClose={() => setViewingId(null)} />}
    </div>
  );
}
