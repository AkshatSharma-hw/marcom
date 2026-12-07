import type { ReactNode } from "react";
import { Lock, X } from "lucide-react";

import { MASKED_LABEL } from "@/data/enterprise/learning";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** Radix reserves the empty value, so "none chosen" needs a stand-in. */
export const NONE = "none";

/** No value behind it: masked data never reaches the page, a title or a copy. */
export function Masked() {
  return (
    <span className="inline-flex select-none items-center gap-1 text-xs text-muted-foreground">
      <Lock className="h-3 w-3" aria-hidden="true" /> {MASKED_LABEL}
    </span>
  );
}

export function Field({ id, label, required, error, hint, children }: { id: string; label: string; required?: boolean; error?: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>
        {label}
        {required && <span className="text-destructive"> *</span>}
      </Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

export function Pick({ id, value, onChange, options, placeholder, disabled }: { id: string; value: string; onChange: (value: string) => void; options: { value: string; label: string }[]; placeholder: string; disabled?: boolean }) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger id={id}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** The summary at the head of a form. Each message also shows beside its field. */
export function ErrorSummary({ errors }: { errors: Record<string, string | undefined> }) {
  const messages = Object.values(errors).filter(Boolean);
  if (messages.length === 0) return null;
  return (
    <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
      <p className="font-medium">Fix these before saving:</p>
      <ul className="mt-1 list-disc pl-4">
        {messages.map((message) => <li key={message}>{message}</li>)}
      </ul>
    </div>
  );
}

export function TagChip({ label, onClick, onRemove }: { label: string; onClick?: () => void; onRemove?: () => void }) {
  return (
    <Badge variant="outline" className="gap-1 rounded-md font-normal">
      {onClick ? <button type="button" className="hover:underline" onClick={onClick}>{label}</button> : label}
      {onRemove && (
        <button type="button" aria-label={`Remove ${label}`} className="text-muted-foreground hover:text-foreground" onClick={onRemove}>
          <X className="h-3 w-3" aria-hidden="true" />
        </button>
      )}
    </Badge>
  );
}
