/**
 * FR-4.1.04. One naming request, read only: what was asked, what the trademark
 * search found, and where the request stands between legal and the CMO. The
 * route is drawn from the request's own fields; the decisions stay in the list.
 */

import type { ReactNode } from "react";

import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { CMO_ROLE, LEGAL_ROLE, namingApprovalBlocker, type NamingRequest } from "@/data/enterprise/architecture";
import { fmtDateShort } from "@/lib/format";
import { NamingBadge } from "./shared";
import type { ArchitectureEnv } from "./useArchitectureEnv";

function routeOf(env: ArchitectureEnv, request: NamingRequest): WorkflowStep[] {
  const blocker = namingApprovalBlocker(request);
  const reviewed = request.reviewedOn ? fmtDateShort(request.reviewedOn) : undefined;
  return [
    {
      id: "requested",
      label: "Requested",
      state: "done",
      owner: env.personName(request.requestedByStakeholderId),
      meta: fmtDateShort(request.requestedOn),
    },
    {
      id: "legal",
      label: `Legal status: ${request.status}`,
      state: request.status === "Clear" ? "done" : request.status === "Conflict" ? "blocked" : "current",
      owner: request.reviewedByStakeholderId ? env.personName(request.reviewedByStakeholderId) : LEGAL_ROLE,
      meta: reviewed,
      note: request.status === "Conflict" ? "The trademark search found a conflict" : undefined,
    },
    request.approvedOn
      ? {
          id: "approval",
          label: "Name approved",
          state: "done",
          owner: env.personName(request.approvedByStakeholderId ?? ""),
          meta: fmtDateShort(request.approvedOn),
        }
      : {
          id: "approval",
          label: "Name approval",
          state: blocker ? "upcoming" : "current",
          owner: CMO_ROLE,
          note: blocker ?? undefined,
        },
  ];
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  );
}

export function NamingSheet({ env, request, onClose }: { env: ArchitectureEnv; request: NamingRequest; onClose: () => void }) {
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="pr-6 text-base">{request.proposedName}</SheetTitle>
          <SheetDescription>
            <span className="font-mono text-xs">{request.id}</span>, {request.category}, {env.brandName(request.brandId)}
          </SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-5">
          <NamingBadge status={request.status} />

          <section className="space-y-2" aria-label="Route">
            <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Route</h3>
            <WorkflowPreview label={`Route of naming request ${request.id}`} steps={routeOf(env, request)} orientation="vertical" />
          </section>

          <section className="space-y-2" aria-label="Details">
            <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Details</h3>
            <dl className="grid grid-cols-[8.5rem_1fr] gap-x-3 gap-y-1.5 text-xs">
              <Fact label="Proposed name">{request.proposedName}</Fact>
              <Fact label="Category">{request.category}</Fact>
              <Fact label="Brand">{env.brandName(request.brandId)}</Fact>
              <Fact label="Requested by">{env.personName(request.requestedByStakeholderId)}</Fact>
              <Fact label="Requested"><span className="tabular-nums">{fmtDateShort(request.requestedOn)}</span></Fact>
              <Fact label="Legal reviewer">{request.reviewedByStakeholderId ? env.personName(request.reviewedByStakeholderId) : "Not reviewed yet"}</Fact>
            </dl>
          </section>

          <section className="space-y-1.5" aria-label="Trademark search result">
            <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Trademark search result</h3>
            <p className="rounded-md border bg-muted/40 p-2.5 text-xs">{request.trademarkResult}</p>
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
