/**
 * FR-X4.04 and the Global Conventions access line. A field the viewer cannot see.
 *
 * The real value never reaches the DOM on the masked branch: this renders the mask
 * itself rather than hiding the value with CSS, so there is nothing to copy, nothing in
 * a title attribute and nothing for a page search to find. Pass `field` for the shared
 * rule, or `locked` where a module has already decided.
 */

import type { ClipboardEvent, ReactNode } from "react";
import { Lock } from "lucide-react";

import { MASK, canSeeField, type RestrictedField } from "@/data/enterprise/accessMasking";
import { useRole } from "@/lib/rbac";

const stopCopy = (event: ClipboardEvent) => event.preventDefault();

interface MaskedProps {
  value?: ReactNode;
  field?: RestrictedField;
  locked?: boolean;
  testId?: string;
}

/** Just the mark, for a value the page never had. */
export function MaskMark({ testId }: { testId?: string }) {
  return (
    <span
      className="inline-flex select-none items-center gap-1 text-muted-foreground"
      data-masked="true"
      data-testid={testId}
      onCopy={stopCopy}
    >
      <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
      {/* XC-019: the one word for a masked field, read aloud as it is shown. */}
      <span>{MASK}</span>
    </span>
  );
}

export function Masked({ value, field, locked, testId }: MaskedProps) {
  const { role } = useRole();
  const masked = locked ?? (field ? !canSeeField(role, field) : true);
  if (masked) return <MaskMark testId={testId} />;
  return <span>{value}</span>;
}
