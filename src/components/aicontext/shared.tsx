/** Small pieces every tab of the AI context page uses. */

import { useState, type ReactNode } from "react";
import { Lock } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { MASKED_LABEL } from "@/data/enterprise/aiContext";

export function MaskedText() {
  return (
    <span className="inline-flex items-center gap-1 text-muted-foreground">
      <Lock className="h-3 w-3" aria-hidden="true" />
      {MASKED_LABEL}
    </span>
  );
}

/**
 * The one form on this page: a decision with a note. `onSubmit` returns the rule's
 * error, which shows at the top and by the field, and the note stays as typed.
 */
export function NoteDialog(props: {
  title: string;
  description: ReactNode;
  noteLabel: string;
  confirmLabel: string;
  destructive?: boolean;
  children?: ReactNode;
  onSubmit: (note: string) => string | null;
  onClose: () => void;
}) {
  const { title, description, noteLabel, confirmLabel, destructive, children, onSubmit, onClose } = props;
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const failed = onSubmit(note);
    if (failed) setError(failed);
    else onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {error && (
          <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
            <p className="font-medium">1 item to fix before saving</p>
            <p>{error}</p>
          </div>
        )}
        {children}
        <div className="space-y-1.5">
          <Label htmlFor="aicontext-note">{noteLabel}</Label>
          <Textarea id="aicontext-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="button" variant={destructive ? "destructive" : "default"} onClick={submit}>{confirmLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
