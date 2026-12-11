/** X4: business leads request access, HR then security approve, and nobody decides their own. */

import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { useState } from "react";
import { Archive, ChevronRight, KeyRound, Plus, ShieldCheck, UserCheck, UserCog } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { GrantLevel } from "@/data/enterprise/access";
import {
  HR_ROLE, REQUEST_FOR_ANYONE_ROLES, SECURITY_ROLE, requestRefusal, validateAgencyUserDraft, validateRequest,
  type AccessRequest, type AgencyUserDraft, type RequestDraft,
} from "@/data/enterprise/accessReview";
import { Input } from "@/components/ui/input";
import { useRole } from "@/lib/rbac";
import { viewOnlyLine } from "@/lib/viewAs";
import { RequestSheet } from "./RequestSheet";
import { pageLabel, requestSubject, type AccessEnv } from "./useAccessEnv";

/**
 * Where a request sits, in the page's own words for it ("Waiting on HR", "This request
 * is closed"). The status pill keeps the stored status; these name the queue it is in.
 */
type Queue = "all" | "hr" | "security" | "admin" | "closed";
const queueOf = (request: AccessRequest): Exclude<Queue, "all"> =>
  request.status === "Awaiting HR" ? "hr" : request.status === "Awaiting security" ? "security" : request.status === "Awaiting Platform Admin" ? "admin" : "closed";

const BLANK: RequestDraft = { forUserId: "", level: "Brand", scopeId: "", reason: "" };
const LEVELS: readonly GrantLevel[] = ["Brand", "Business unit", "Region"];

const STATUS_TONE: Record<AccessRequest["status"], string> = {
  "Awaiting HR": "Pending",
  "Awaiting security": "Pending",
  "Awaiting Platform Admin": "Pending",
  Approved: "On track",
  Rejected: "Archived",
};

function RequestDialog({ env, onClose }: { env: AccessEnv; onClose: () => void }) {
  const [draft, setDraft] = useState<RequestDraft>(BLANK);
  const [tried, setTried] = useState(false);
  const errors = tried ? validateRequest(draft) : {};
  const scopes =
    draft.level === "Brand" ? env.db.brands : draft.level === "Region" ? env.db.regions : env.db.businessUnits;

  const submit = () => {
    setTried(true);
    if (Object.keys(validateRequest(draft)).length > 0) return;
    if (env.raiseRequest(draft)) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader><DialogTitle>Request access</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <PickList
            label="For"
            value={draft.forUserId}
            onChange={(forUserId) => setDraft({ ...draft, forUserId })}
            options={env.requestTargets.map((p) => ({ value: p.id, label: p.id === env.userId ? `${p.name} (you)` : `${p.name}, ${p.role}` }))}
            hint={REQUEST_FOR_ANYONE_ROLES.includes(env.role) ? undefined : "Yourself, or someone who reports to you."}
            error={errors.forUserId}
          />
          <PickList
            label="Level"
            value={draft.level}
            onChange={(level) => setDraft({ ...draft, level: level as GrantLevel, scopeId: "" })}
            options={LEVELS.map((l) => ({ value: l, label: l }))}
          />
          <PickList
            label="Scope"
            value={draft.scopeId}
            onChange={(scopeId) => setDraft({ ...draft, scopeId })}
            options={scopes.map((s) => ({ value: s.id, label: s.name }))}
            hint="Any scope listed can be requested. HR, then security, decide."
            error={errors.scopeId}
          />
          <Field id="access-reason" label="Reason" error={errors.reason}>
            <Textarea id="access-reason" value={draft.reason} onChange={(e) => setDraft({ ...draft, reason: e.target.value })} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={submit}>Raise request</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const BLANK_AGENCY_USER: AgencyUserDraft = { agencyId: "", name: "", email: "", brandId: "", reason: "" };

/**
 * Report R63. A person at an agency who is not yet in the app: their agency, name, work
 * email and the one contracted brand they work on. HR then security decide, as for any
 * scope; an agency with no contract, or a brand outside it, is refused.
 */
function AgencyUserDialog({ env, onClose }: { env: AccessEnv; onClose: () => void }) {
  const [draft, setDraft] = useState<AgencyUserDraft>(BLANK_AGENCY_USER);
  const [tried, setTried] = useState(false);
  const errors = tried ? validateAgencyUserDraft(draft) : {};
  const agency = env.agencies.find((a) => a.id === draft.agencyId);

  const submit = () => {
    setTried(true);
    if (Object.keys(validateAgencyUserDraft(draft)).length > 0) return;
    if (env.raiseAgencyUserRequest(draft)) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader><DialogTitle>Request an agency user</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <PickList
            label="Agency"
            value={draft.agencyId}
            onChange={(agencyId) => setDraft({ ...draft, agencyId, brandId: "" })}
            options={env.agencies.map((a) => ({ value: a.id, label: `${a.name} (${a.status}${a.contractReference ? "" : ", no contract"})` }))}
            hint="The agency's people reach only the brands its contract names, and nothing while it has no contract or is inactive."
            error={errors.agencyId}
          />
          <Field id="agency-user-name" label="Full name" error={errors.name}>
            <Input id="agency-user-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </Field>
          <Field id="agency-user-email" label="Work email" error={errors.email}>
            <Input id="agency-user-email" type="email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
          </Field>
          <PickList
            label="Brand"
            value={draft.brandId}
            onChange={(brandId) => setDraft({ ...draft, brandId })}
            options={env.db.brands.map((b) => ({ value: b.id, label: `${b.name}${agency && !agency.scope.some((l) => l.brandId === b.id) ? " (outside the contract)" : ""}` }))}
            error={errors.brandId}
          />
          <Field id="agency-user-reason" label="Reason" error={errors.reason}>
            <Textarea id="agency-user-reason" value={draft.reason} onChange={(e) => setDraft({ ...draft, reason: e.target.value })} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={submit}>Raise request</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RequestsTab({ env }: { env: AccessEnv }) {
  const [open, setOpen] = useState(false);
  const [onboarding, setOnboarding] = useState(false);
  /* View state only: which queue card is chosen, and which request's detail is open. */
  const [queue, setQueue] = useState<Queue>("all");
  const [detailId, setDetailId] = useState<string | null>(null);
  /* XC-004: a rejection is confirmed with a reason the requester sees. */
  const [rejecting, setRejecting] = useState<AccessRequest | null>(null);
  /* ACCESS-001: the Platform Admin viewing as someone is offered no decision. */
  const { viewingAs } = useRole();
  const decides = env.role === HR_ROLE || env.role === SECURITY_ROLE || env.ownsMatrix;
  const subject = (r: AccessRequest) => requestSubject(r, env.scopeName);
  /* ACCESS-007: a person sees the requests they raised and the ones about them. */
  const rows = decides ? env.requests : env.requests.filter((r) => r.raisedBy === env.userId || r.forUserId === env.userId);
  const shown = queue === "all" ? rows : rows.filter((r) => queueOf(r) === queue);
  const countIn = (q: Exclude<Queue, "all">) => rows.filter((r) => queueOf(r) === q).length;
  const detail = rows.find((r) => r.id === detailId);
  const requestButton = env.canRequest ? (
    <span className="flex flex-wrap gap-2">
      <Button size="sm" onClick={() => setOpen(true)}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />Request access</Button>
      <Button size="sm" variant="outline" onClick={() => setOnboarding(true)}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />Request an agency user</Button>
    </span>
  ) : undefined;

  const columns: Column<AccessRequest>[] = [
    { key: "id", label: "Request", cell: (r) => <span className="font-mono text-xs">{r.id}</span>, sort: (r) => r.id, csv: (r) => r.id },
    { key: "for", label: "For", cell: (r) => <span className="font-medium">{env.personName(r.forUserId)}</span>, sort: (r) => env.personName(r.forUserId), csv: (r) => env.personName(r.forUserId) },
    { key: "scope", label: "Scope", cell: (r) => subject(r), csv: (r) => subject(r) },
    { key: "by", label: "Raised by", cell: (r) => env.personName(r.raisedBy), csv: (r) => env.personName(r.raisedBy) },
    { key: "reason", label: "Reason", cell: (r) => r.reason, csv: (r) => r.reason },
    { key: "status", label: "Status", cell: (r) => <StatusBadge status={STATUS_TONE[r.status]}>{r.status}</StatusBadge>, sort: (r) => r.status, csv: (r) => r.status },
    {
      key: "actions",
      label: "Actions",
      cell: (r) => {
        const refusal = requestRefusal(r, env.userId, env.role) ?? (viewingAs ? viewOnlyLine(viewingAs.name) : null);
        if (refusal) return <span className="text-xs text-muted-foreground">{refusal}</span>;
        return (
          <div className="flex gap-1">
            <Button size="sm" variant="outline" onClick={() => env.approve(r)}>Approve {r.id}</Button>
            <Button size="sm" variant="outline" onClick={() => setRejecting(r)}>Reject {r.id}</Button>
          </div>
        );
      },
    },
    {
      key: "open",
      label: "Open",
      cell: (r) => (
        <button
          type="button"
          aria-label={`Open ${r.id}`}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setDetailId(r.id)}
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        A business lead requests. HR ({HR_ROLE} here) then security ({SECURITY_ROLE} here) approve, and a person never decides a request they raised or one for themselves. A request to open a page, raised from its restricted screen, goes to the Platform Admin.
      </p>
      {rows.length > 0 && (
        <div className="space-y-2">
          <StatusFilterCards<Queue>
            label="Filter requests by where they wait"
            value={queue}
            onChange={setQueue}
            options={[
              { value: "all", label: "All requests", count: rows.length, icon: <KeyRound /> },
              { value: "hr", label: "Waiting on HR", count: countIn("hr"), tone: "warning", icon: <UserCheck /> },
              { value: "security", label: "Waiting on security", count: countIn("security"), tone: "warning", icon: <ShieldCheck /> },
              ...(countIn("admin") > 0 || queue === "admin"
                ? [{ value: "admin" as const, label: "Waiting on Platform Admin", count: countIn("admin"), tone: "warning" as const, icon: <UserCog /> }]
                : []),
              { value: "closed", label: "Closed", count: countIn("closed"), icon: <Archive /> },
            ]}
          />
          <p className="text-xs text-muted-foreground tabular-nums">
            Showing {shown.length} of {rows.length} {decides ? "requests" : "requests you raised or that are about you"}. Open one to see its route.
          </p>
        </div>
      )}
      {rows.length > 0 && shown.length === 0 ? (
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          <span>
            No request sits in this queue.{" "}
            <button type="button" className="text-info hover:underline" onClick={() => setQueue("all")}>
              Show all requests
            </button>
          </span>
          {requestButton}
        </div>
      ) : (
        <DataList
          id="access-requests"
          rows={shown}
          outside={{ total: rows.length, active: queue !== "all", onClear: () => setQueue("all"), keepStatusFilter: true }}
          columns={columns}
          text={(r) => `${r.id} ${env.personName(r.forUserId)} ${r.reason}`}
          statusOf={(r) => r.status}
          empty={
            <EmptyState
              icon={KeyRound}
              title="No access requests"
              hint="Requests for a brand, business unit or region appear here until HR and security decide them."
              actionSlot={requestButton}
            />
          }
          actions={requestButton}
        />
      )}
      {open && <RequestDialog env={env} onClose={() => setOpen(false)} />}
      {onboarding && <AgencyUserDialog env={env} onClose={() => setOnboarding(false)} />}
      {detail && <RequestSheet env={env} request={detail} onClose={() => setDetailId(null)} />}
      {rejecting && (
        <DecisionConfirm
          open
          verb="Reject"
          object={rejecting.id}
          reasonLabel="Reason for rejecting (required)"
          consequence={rejecting.kind === "page"
            ? `${env.personName(rejecting.forUserId)} does not get ${pageLabel(rejecting.pageKey)}. They see your reason.`
            : `${env.personName(rejecting.forUserId)} does not get ${rejecting.level.toLowerCase()} access to ${env.scopeName(rejecting.level, rejecting.scopeId)}. ${env.personName(rejecting.raisedBy)} sees your reason.`}
          onConfirm={(reason) => {
            env.reject(rejecting, reason);
            setRejecting(null);
          }}
          onCancel={() => setRejecting(null)}
        />
      )}
    </div>
  );
}
