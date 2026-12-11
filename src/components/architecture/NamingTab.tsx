/** FR-4.1.04. Naming requests. Legal sets the status, and a name in conflict cannot be approved. */

import { useState } from "react";
import { FileSearch, Plus } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field, SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  CMO_ROLE, LEGAL_ROLE, NAMING_STATUSES, canApproveName, canSetNamingStatus, emptyNamingDraft, hasErrors,
  namingApprovalBlocker, namingApprovedNotices, namingFromDraft, namingRequestNotices, namingStatusPatch, validateNamingDraft,
  type FieldErrors, type NamingDraft, type NamingRequest, type NamingStatus,
} from "@/data/enterprise/architecture";
import { routablePeople } from "@/data/enterprise/access";
import { getSeedDB } from "@/data/seed";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import type { Notification } from "@/data/types";
import { useCollection } from "@/store/DataStore";
import { fmtDateShort } from "@/lib/format";
import { NamingSheet } from "./NamingSheet";
import { NamingBadge, PickList } from "./shared";
import type { ArchitectureEnv } from "./useArchitectureEnv";

function NewRequestDialog({ env, onClose }: { env: ArchitectureEnv; onClose: () => void }) {
  const [draft, setDraft] = useState<NamingDraft>(() => emptyNamingDraft(env.scope.brandId));
  const [errors, setErrors] = useState<FieldErrors>({});
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const change = (patch: Partial<NamingDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const save = () => {
    const found = validateNamingDraft(draft);
    setErrors(found);
    if (hasErrors(found)) return;
    const request = namingFromDraft(draft, env.actorId, DEMO_NOW_ISO);
    const id = env.naming.createIn(request, "NMG-");
    /* "Sent to legal" is true only if Legal hears of it. */
    for (const notice of namingRequestNotices({
      requestId: id, request, brandName: env.brandName(request.brandId), requesterName: env.personName(env.actorId), people: routablePeople(),
    })) notifications.createIn(notice);
    toast.success(`Naming request ${id} sent to legal`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>New naming request</DialogTitle>
          <DialogDescription>A new request starts in review, and legal sets its status.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <ErrorSummary errors={errors} />
          <Field id="naming-name" label="Proposed name" error={errors.proposedName}>
            <Input id="naming-name" value={draft.proposedName} onChange={(e) => change({ proposedName: e.target.value })} />
          </Field>
          <Field id="naming-category" label="Category" error={errors.category}>
            <Input id="naming-category" value={draft.category} onChange={(e) => change({ category: e.target.value })} />
          </Field>
          <PickList
            label="Brand"
            value={draft.brandId}
            onChange={(brandId) => change({ brandId })}
            options={env.scopedBrands.map((b) => ({ value: b.id, label: b.name }))}
            placeholder="Choose a brand"
            error={errors.brandId}
          />
          <Field
            id="naming-result"
            label="Trademark search result"
            error={errors.trademarkResult}
            hint="No trademark database is connected, so record the result of the search your team ran."
          >
            <Textarea id="naming-result" rows={3} value={draft.trademarkResult} onChange={(e) => change({ trademarkResult: e.target.value })} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Send to legal</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function NamingTab({ env }: { env: ArchitectureEnv }) {
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = env.scopedNaming.find((r) => r.id === openId);
  const canLegal = canSetNamingStatus(env.role);
  const canApprove = canApproveName(env.role);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);

  const setStatus = (request: NamingRequest, status: NamingStatus) => {
    if (!canLegal || status === request.status) return;
    env.naming.updateIn(request.id, namingStatusPatch(status, env.actorId, DEMO_NOW_ISO));
    toast.success(`${request.proposedName} is now ${status}`, {
      description: request.approvedOn && status !== "Clear" ? "Its approval has been withdrawn." : undefined,
    });
  };

  const approve = (request: NamingRequest) => {
    const blocker = namingApprovalBlocker(request);
    if (blocker || !canApprove) {
      toast.error(blocker ?? `Only the ${CMO_ROLE} can approve a name.`);
      return;
    }
    env.naming.updateIn(request.id, { approvedByStakeholderId: env.actorId, approvedOn: DEMO_NOW_ISO });
    for (const notice of namingApprovedNotices(request, { id: env.actorId, name: env.personName(env.actorId) }, DEMO_NOW_ISO)) {
      notifications.createIn(notice);
    }
    toast.success(`${request.proposedName} approved`);
  };

  const decision = (r: NamingRequest): string =>
    r.approvedOn
      ? `Approved by ${env.personName(r.approvedByStakeholderId ?? "")}`
      : (namingApprovalBlocker(r) ?? "Ready to approve");

  const columns: Column<NamingRequest>[] = [
    {
      key: "name", label: "Proposed name", sort: (r) => r.proposedName, csv: (r) => r.proposedName,
      cell: (r) => (
        <span className="block min-w-36">
          <button
            type="button"
            className="rounded-sm text-left font-medium text-info transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setOpenId(r.id)}
          >
            {r.proposedName}
          </button>
          <span className="block font-mono text-xs text-muted-foreground">{r.id}</span>
        </span>
      ),
    },
    { key: "category", label: "Category", sort: (r) => r.category, csv: (r) => r.category, cell: (r) => <span className="text-xs">{r.category}</span> },
    { key: "brand", label: "Brand", sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId), cell: (r) => <span className="text-xs">{env.brandName(r.brandId)}</span> },
    { key: "result", label: "Trademark search result", csv: (r) => r.trademarkResult, cell: (r) => <span className="block min-w-52 text-xs">{r.trademarkResult}</span> },
    {
      key: "status",
      label: "Legal status",
      sort: (r) => r.status,
      csv: (r) => r.status,
      cell: (r) =>
        canLegal ? (
          <Select value={r.status} onValueChange={(value) => setStatus(r, value as NamingStatus)}>
            <SelectTrigger className="h-8 w-28" aria-label={`Legal status for ${r.proposedName}`}><SelectValue /></SelectTrigger>
            <SelectContent>
              {NAMING_STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
            </SelectContent>
          </Select>
        ) : (
          <NamingBadge status={r.status} />
        ),
    },
    {
      key: "decision",
      label: "Name approval",
      csv: decision,
      cell: (r) => {
        const blocker = namingApprovalBlocker(r);
        if (r.approvedOn) return <StatusBadge status="Approved">{decision(r)}</StatusBadge>;
        return (
          <span className="block min-w-40 space-y-1">
            {r.status === "Conflict" && <StatusBadge status="Blocked" />}
            {blocker && <span className="block text-xs text-muted-foreground">{blocker}</span>}
            {canApprove && (
              <Button size="sm" variant="outline" disabled={Boolean(blocker)} aria-label={`Approve name ${r.proposedName}`} onClick={() => approve(r)}>
                Approve name
              </Button>
            )}
            {!canApprove && !blocker && <span className="block text-xs text-muted-foreground">Waiting on the {CMO_ROLE}</span>}
          </span>
        );
      },
    },
    { key: "requested", label: "Requested", sort: (r) => r.requestedOn, csv: (r) => r.requestedOn, cell: (r) => <span className="whitespace-nowrap text-xs tabular-nums">{fmtDateShort(r.requestedOn)}</span> },
    { key: "reviewer", label: "Legal reviewer", csv: (r) => (r.reviewedByStakeholderId ? env.personName(r.reviewedByStakeholderId) : ""), cell: (r) => <span className="text-xs">{r.reviewedByStakeholderId ? env.personName(r.reviewedByStakeholderId) : "Not reviewed"}</span> },
  ];

  const newRequest = env.canEdit ? (
    <Button size="sm" onClick={() => setCreating(true)}>
      <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New naming request
    </Button>
  ) : undefined;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <SimulatedChip>Results typed in</SimulatedChip>
        The {LEGAL_ROLE} sets each status and the {CMO_ROLE} approves the name. Clear is the only status a name can be approved from.
      </div>
      <DataList
        id="architecture-naming"
        rows={env.scopedNaming}
        columns={columns}
        text={(r) => `${r.id} ${r.proposedName} ${r.category} ${env.brandName(r.brandId)} ${r.status} ${r.trademarkResult}`}
        statusOf={(r) => r.status}
        statusLabel="legal statuses"
        defaultHidden={["reviewer"]}
        actions={newRequest}
        empty={
          <EmptyState
            icon={FileSearch}
            title="No naming requests in this scope"
            hint="A naming request records a proposed name and its trademark search for legal to check."
            action={env.canEdit ? { label: "New naming request", onClick: () => setCreating(true) } : undefined}
          />
        }
      />
      {creating && <NewRequestDialog env={env} onClose={() => setCreating(false)} />}
      {opened && <NamingSheet env={env} request={opened} onClose={() => setOpenId(null)} />}
    </div>
  );
}
