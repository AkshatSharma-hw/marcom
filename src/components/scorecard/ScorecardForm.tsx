/** Small form pieces the scorecard dialogs share. */

import type { ReactNode } from "react";

import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";

interface FieldProps {
  id?: string;
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}

export function Field({ id, label, error, hint, children }: FieldProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

/** The summary at the top of a form. A `form` key is shown in full; the rest are counted. */
export function ErrorSummary({ errors }: { errors: Record<string, string | undefined> }) {
  const { form, ...fields } = errors;
  const count = Object.values(fields).filter(Boolean).length;
  if (count === 0 && !form) return null;
  return (
    <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
      {form ?? `${plural(count, "item")} to fix before saving.`}
    </div>
  );
}

export interface PickOption {
  value: string;
  label: string;
}

interface PickListProps {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly PickOption[];
  placeholder?: string;
  error?: string;
  hint?: string;
  /** Filter-row size with no visible label. */
  compact?: boolean;
  className?: string;
  disabled?: boolean;
}

export function PickList({ id, label, value, onChange, options, placeholder, error, hint, compact, className, disabled }: PickListProps) {
  const control = (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger id={id} aria-label={label} className={cn(compact && "h-9 w-auto min-w-40", className)}>
        <SelectValue placeholder={placeholder ?? label} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
  if (compact) return control;
  return (
    <Field id={id} label={label} error={error} hint={hint}>
      {control}
    </Field>
  );
}
