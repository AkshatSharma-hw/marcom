/**
 * XC-019. The one line a list shows for the rows left out by scope, such as
 * "1 goal on a brand outside your scope". Renders nothing when none was left out.
 */
import { EyeOff } from "lucide-react";

export function HiddenCountNote({ line, className }: { line: string | null; className?: string }) {
  if (!line) return null;
  return (
    <p className={`flex items-center gap-1.5 text-xs text-info ${className ?? ""}`}>
      <EyeOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {line}
    </p>
  );
}
