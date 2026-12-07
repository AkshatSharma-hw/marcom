/** FR-X4.04. The one rule, read out. Every masked field in the app comes from this table. */

import { Check } from "lucide-react";

import { MaskMark } from "@/components/marcomm/Masked";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FIELD_RULES, canSeeField, type RestrictedField } from "@/data/enterprise/accessMasking";
import type { AccessEnv } from "./useAccessEnv";

export function MaskingTab({ env }: { env: AccessEnv }) {
  const fields = Object.keys(FIELD_RULES) as RestrictedField[];
  const visible = fields.filter((field) => canSeeField(env.role, field)).length;
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        A masked field shows a lock in place of the value. The value is not on the page, so it cannot be copied, exported, read in a tooltip or found by search.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium">Restricted fields</h2>
        <CountChip>{visible} of {fields.length} visible to {env.role}</CountChip>
      </div>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="h-10 text-xs">Field</TableHead>
              <TableHead className="h-10 text-xs">Open to</TableHead>
              <TableHead className="h-10 text-xs">For you</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {fields.length === 0 && (
              <TableRow>
                <TableCell colSpan={3} className="py-8 text-center text-sm text-muted-foreground">No field is restricted.</TableCell>
              </TableRow>
            )}
            {fields.map((field) => (
              <TableRow key={field}>
                <TableCell className="py-2.5 align-top">
                  <div className="font-medium">{FIELD_RULES[field].label}</div>
                  <div className="font-mono text-xs text-muted-foreground">{field}</div>
                </TableCell>
                <TableCell className="py-2.5 align-top text-muted-foreground">{FIELD_RULES[field].openTo}</TableCell>
                <TableCell className="py-2.5 align-top">
                  {/* The word rides with the mark, so the column reads without relying on colour or an icon. */}
                  {canSeeField(env.role, field) ? (
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                      <Check className="h-4 w-4 text-success" aria-label="Visible to you" />
                      <StatusBadge status="On track">Visible</StatusBadge>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                      <MaskMark />
                      <StatusBadge status="Archived">Masked</StatusBadge>
                    </span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
