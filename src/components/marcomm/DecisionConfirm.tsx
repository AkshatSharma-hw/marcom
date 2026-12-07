/**
 * XC-004. The shared confirm for decisions and destructive actions: "<Verb> <object>?",
 * one sentence of consequence, a reason (required for Reject, Pause, Remove, Archive and
 * the like; an optional note otherwise), and "<Verb>" / "Cancel". The reason reaches the
 * caller's `onConfirm`, which stores it on the record.
 */
import { useEffect, useState, type ReactNode } from "react";

import { Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { confirmTitle, needsReason, reasonProblem } from "@/lib/decisionConfirm";
import { useViewOnlyLine } from "@/lib/rbac";

export interface DecisionConfirmProps {
  open: boolean;
  /** "Approve", "Reject", "Pause", "Archive"… The button reads the same. */
  verb: string;
  /** What is acted on, as the page names it: "MOV-002", "sparkle-dish-750ml-packshot.png". */
  object: string;
  /** One sentence: what happens, with the amount or live usage. */
  consequence: string;
  /** Where "<Verb> <object>?" does not read, a question of the same shape: "Mark the review done?". */
  title?: string;
  /** Defaults to the rule for the verb. */
  reasonRequired?: boolean;
  /** Label of the reason field. */
  reasonLabel?: string;
  destructive?: boolean;
  /** Why the action cannot go ahead (PRIV-002: "Nothing is past retention"). Shown, and the verb is held back. */
  blocked?: string | null;
  /** What the decision reaches, listed under the consequence (e.g. the items a withdrawal holds). */
  children?: ReactNode;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}

export function DecisionConfirm({
  open, verb, object, consequence, title, reasonRequired, reasonLabel, destructive, blocked: pageBlock, children, onConfirm, onCancel,
}: DecisionConfirmProps) {
  /* ACCESS-001: every shared decision holds back its verb while viewing as someone else. */
  const blocked = useViewOnlyLine() ?? pageBlock;
  const required = reasonRequired ?? needsReason(verb);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason("");
      setError(null);
    }
  }, [open]);

  const confirm = () => {
    if (blocked) return;
    const problem = reasonProblem(reason, required);
    setError(problem);
    if (!problem) onConfirm(reason.trim());
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent className="sm:max-w-md" data-testid="decision-confirm">
        <DialogHeader>
          <DialogTitle>{title ?? confirmTitle(verb, object)}</DialogTitle>
          <DialogDescription>{consequence}</DialogDescription>
        </DialogHeader>
        {children}
        <Field
          id="decision-confirm-reason"
          label={reasonLabel ?? (required ? "Reason (required)" : "Note (optional)")}
          error={error ?? undefined}
          hint={required ? "Kept on the record and sent to the person affected." : undefined}
        >
          <Textarea id="decision-confirm-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {blocked && <p className="text-xs text-muted-foreground" role="status">{blocked}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>Cancel</Button>
          <Button variant={destructive ? "destructive" : "default"} disabled={Boolean(blocked)} onClick={confirm}>{verb}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
