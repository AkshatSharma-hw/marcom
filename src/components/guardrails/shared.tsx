/** Small pieces the guardrails tabs share. */

import { useState, type ReactNode } from "react";
import { TriangleAlert } from "lucide-react";

import { Field } from "@/components/programs/shared";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** A multi-select with a visible label on every option. */
export function CheckList(props: {
  label: string;
  options: readonly { value: string; label: string }[];
  selected: readonly string[];
  onChange: (next: string[]) => void;
  error?: string;
  hint?: string;
  disabled?: boolean;
}) {
  const { label, options, selected, onChange, error, hint, disabled } = props;
  const name = label.toLowerCase().replace(/\s+/g, "-");
  return (
    <Field label={label} error={error} hint={hint}>
      <div role="group" aria-label={label} className="grid gap-1.5 sm:grid-cols-2">
        {options.map((option) => (
          <div key={option.value} className="flex items-center gap-2">
            <Checkbox
              id={`${name}-${option.value}`}
              checked={selected.includes(option.value)}
              disabled={disabled}
              onCheckedChange={(on) =>
                onChange(on ? [...selected, option.value] : selected.filter((v) => v !== option.value))
              }
            />
            <Label htmlFor={`${name}-${option.value}`} className="text-sm font-normal">{option.label}</Label>
          </div>
        ))}
      </div>
    </Field>
  );
}

/** Confirms a destructive step. A delete with linked records also asks for the record name. */
export function ConfirmDelete(props: {
  name: string;
  title: string;
  links: readonly string[];
  linkNote: string;
  onConfirm: () => void;
  onClose: () => void;
  description?: string;
  action?: string;
  typeToConfirm?: boolean;
}) {
  const { name, title, links, linkNote, onConfirm, onClose, description = "This cannot be undone.", action = "Delete", typeToConfirm = true } = props;
  const [typed, setTyped] = useState("");
  const asksName = typeToConfirm && links.length > 0;
  const locked = asksName && typed.trim() !== name;
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {links.length > 0 && (
          <div className="space-y-2 text-sm">
            <p>{linkNote}</p>
            <ul className="list-disc pl-4 text-xs">{links.map((link) => <li key={link}>{link}</li>)}</ul>
            {asksName && (
              <Field id="confirm-name" label={`Type ${name} to confirm`}>
                <Input id="confirm-name" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
              </Field>
            )}
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={locked} onClick={onConfirm}>{action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** A red block with its reason, for anything the rules stop outright. */
export function BlockNote({ title, children, testId }: { title: string; children: ReactNode; testId?: string }) {
  return (
    <div role="alert" data-testid={testId} className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
      <p className="flex items-center gap-1 font-medium">
        <TriangleAlert className="h-3 w-3 shrink-0" aria-hidden="true" /> {title}
      </p>
      <div className="mt-1">{children}</div>
    </div>
  );
}

/** Honest about the tracker: nothing here came from a provider. */
export function SimulatedLabel({ children = "Simulated" }: { children?: ReactNode }) {
  return <span className="rounded-sm border border-dashed px-1.5 py-0.5 text-xs text-muted-foreground">{children}</span>;
}
