/**
 * ACCESS-001. "View as (read only)": the one way to see the app as another person.
 *
 * Only the Platform Admin is offered it, and `startViewAs` in rbac.ts refuses anyone
 * else, so the gate holds even if a button is added somewhere later. A reason is
 * required and lands in the audit trail as the admin, before the view opens. While the
 * view is open a bar on every page names both people, and the data store refuses every
 * write (src/store/DataProvider.tsx).
 */
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Eye } from "lucide-react";
import { Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { signInTarget } from "@/data/enterprise/accessProfiles";
import type { Stakeholder } from "@/data/types";
import { useRole } from "@/lib/rbac";
import { ReadOnlyViewError, VIEW_AS_ROLE, viewedAsDetail } from "@/lib/viewAs";
import { useAuditLogger } from "@/store/DataStore";

/** The button and its reason dialog. Renders nothing for any role but the Platform Admin. */
export function ViewAsButton({
  person,
  size,
  variant,
}: {
  person: Pick<Stakeholder, "id" | "role" | "name">;
  size?: "sm" | "default";
  variant?: "outline" | "default";
}) {
  const { role, userId, viewingAs, currentUser, startViewAs } = useRole();
  const log = useAuditLogger();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | undefined>();

  if (role !== VIEW_AS_ROLE || viewingAs) return null;
  const self = person.id === userId;

  const confirm = () => {
    if (!reason.trim()) {
      setError("Say why you need to view as this person. It goes in the audit trail.");
      return;
    }
    const target = signInTarget(person);
    /* Logged first, while the actor is still the admin. */
    log({
      action: "access.viewed_as",
      entityType: "Stakeholder",
      entityId: person.id,
      detail: viewedAsDetail(person.name, currentUser.name, reason),
    });
    if (startViewAs({ role: target.role, userId: target.userId }, reason)) {
      setOpen(false);
      navigate(target.to);
    }
  };

  return (
    <>
      <Button
        size={size}
        variant={variant}
        disabled={self}
        aria-label={`View as ${person.name}, read only`}
        onClick={() => {
          setReason("");
          setError(undefined);
          setOpen(true);
        }}
      >
        <Eye className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
        View as (read only)
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>View as {person.name}</DialogTitle>
            <DialogDescription>
              You see what {person.name} sees, read only. Nothing can be saved, approved or changed until you exit.
              The view and your reason are recorded in the audit trail under your name.
            </DialogDescription>
          </DialogHeader>
          <Field id="view-as-reason" label="Reason" error={error}>
            <Textarea id="view-as-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={confirm}>View as {person.name}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The bar on every page while a view is open, with the way back. */
export function ViewAsBar() {
  const { viewingAs, exitViewAs } = useRole();
  const navigate = useNavigate();

  /* A refused write throws to stop its caller; it is expected, so keep it off the console. */
  useEffect(() => {
    if (!viewingAs) return;
    const onError = (e: ErrorEvent) => {
      if (e.error instanceof ReadOnlyViewError) e.preventDefault();
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      if (e.reason instanceof ReadOnlyViewError) e.preventDefault();
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, [viewingAs]);

  if (!viewingAs) return null;
  return (
    <div role="status" className="flex items-center gap-2 border-b border-info/20 bg-info/10 px-4 py-2 text-sm text-info">
      <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        Viewing as {viewingAs.name}, read only — return to {viewingAs.adminName}
      </span>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          exitViewAs();
          navigate("/access");
        }}
      >
        Exit
      </Button>
    </div>
  );
}
