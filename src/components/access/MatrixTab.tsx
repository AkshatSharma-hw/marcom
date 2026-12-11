/** FR-X4.01. The matrix, one role at a time. Read-only for all but the Platform Admin. */

import { useState } from "react";
import { Check, Download, Eye, Lock, Minus, PencilLine, Stamp } from "lucide-react";

import { ExportButton } from "@/components/marcomm/ExportButton";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { CardHeading } from "@/components/platform/CardHeading";
import { CountChip } from "@/components/platform/CountChip";
import { PickList } from "@/components/programs/shared";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { NAV_LABELS } from "@/lib/navLabels";
import { ORG_EXPORT_ROLES, isOrgRole, orgRoleOf } from "@/lib/orgRoles";
import {
  APP_ROLES, EXPORT_DENIED_REASONS, MATRIX_ACTIONS, NAV_KEYS, canDo, canSeeNav, roleMatrixCounts, type AppRole, type MatrixAction,
  type NavKey,
} from "@/lib/rbac";
import type { AccessEnv } from "./useAccessEnv";

const ACTION_LABEL: Record<MatrixAction, string> = {
  view: "View",
  create: "Create",
  edit: "Edit",
  submit: "Submit",
  approve: "Approve",
  export: "Export",
  publish: "Publish",
  configure: "Configure",
};

/** Submit, publish and configure are the structure's codes. No other role was given them. */
const OUTSIDE_STRUCTURE_ACTIONS: readonly MatrixAction[] = ["view", "create", "edit", "approve", "export"];

const actionsShownFor = (role: AppRole): readonly MatrixAction[] =>
  isOrgRole(role) ? MATRIX_ACTIONS : OUTSIDE_STRUCTURE_ACTIONS;

function Cell({ on, label }: { on: boolean; label: string }) {
  return on ? (
    <Check className="h-4 w-4 text-success" aria-label={`${label}: yes`} />
  ) : (
    <Minus className="h-4 w-4 text-muted-foreground" aria-label={`${label}: no`} />
  );
}

export function MatrixTab({ env }: { env: AccessEnv }) {
  const [shown, setShown] = useState<AppRole>(env.role);
  const [search, setSearch] = useState("");
  const modules = NAV_KEYS.filter((key) => canSeeNav(shown, key)).filter((key) =>
    NAV_LABELS[key].toLowerCase().includes(search.trim().toLowerCase()),
  );
  const allowed = (key: NavKey, action: MatrixAction) => canDo(shown, key, action, env.overrides);
  const actions = actionsShownFor(shown);
  const proposed = (key: NavKey) => orgRoleOf(shown)?.proposed?.includes(key) ?? false;
  /* GRD-011: a right the structure words narrowly, such as the Creative Lead's claim signature. */
  const wording = (key: NavKey) => orgRoleOf(shown)?.rightWording?.[key];
  /* The tiles count the whole role, not the modules the filter box leaves on screen.
     ACCESS-009: one shared count, the same answer the pages' buttons get. */
  const counts = roleMatrixCounts(shown, env.overrides);
  const denied = counts.denied;
  const exportsChanged = env.overrides.filter((o) => o.role === shown).length;
  const csvRows = () =>
    modules.map((key) => ({
      Module: NAV_LABELS[key],
      ...Object.fromEntries(actions.map((a) => [ACTION_LABEL[a], allowed(key, a) ? "Yes" : "No"])),
      ...(isOrgRole(shown) ? { Proposed: proposed(key) ? "Yes" : "No" } : {}),
    }));

  return (
    <div className="space-y-3">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {!env.ownsMatrix && <Lock className="h-3 w-3" aria-hidden="true" />}
        {env.ownsMatrix
          ? "You own this matrix. Export can be changed here and takes effect at once on every page. View follows the navigation, and every other code follows the organizational structure or each module's own rules, so those columns are not edited here."
          : "Read-only. The Platform Admin owns this matrix."}
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-64">
          <PickList label="Role" value={shown} onChange={(v) => setShown(v as AppRole)} options={APP_ROLES.map((r) => ({ value: r, label: r }))} />
        </div>
        <Input className="h-9 w-52" placeholder="Filter modules" aria-label="Filter modules" value={search} onChange={(e) => setSearch(e.target.value)} />
        <CountChip className="mb-2">{modules.length} modules, {denied} denied</CountChip>
        <div className="ml-auto">
          <ExportButton filename={`role-matrix-${shown}.csv`} rows={csvRows} disabled={modules.length === 0} />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile
          label="Modules open"
          value={counts.opened}
          icon={<Eye />}
          sub={`Of ${NAV_KEYS.length} modules · ${denied} denied to ${shown}`}
        />
        <KpiTile
          label="Can create or edit"
          value={counts.createOrEdit}
          icon={<PencilLine />}
          sub={
            <>
              Of the {counts.opened} modules this role opens
              {counts.approvesOnly && (
                <span className="block" data-testid="matrix-approves-only">Head of function: approves; work starts with the team.</span>
              )}
            </>
          }
        />
        <KpiTile
          label="Can approve"
          value={counts.approve}
          icon={<Stamp />}
          sub={`Of the ${counts.opened} modules this role opens`}
        />
        <KpiTile
          label="Can export"
          value={counts.export}
          icon={<Download />}
          sub={exportsChanged > 0 ? `${exportsChanged} changed from the role default` : "As the role default, none changed"}
        />
      </div>
      {/* The table scrolls inside its own frame, so the action names and the module
          column stay in view on a long role or a narrow screen. */}
      <div className="overflow-x-auto rounded-md border [&>div]:max-h-[34rem]">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="sticky left-0 top-0 z-20 h-10 bg-card text-xs shadow-[inset_0_-1px_0_hsl(var(--border))]">Module</TableHead>
              {actions.map((a) => (
                <TableHead key={a} className="sticky top-0 z-10 h-10 bg-card text-xs shadow-[inset_0_-1px_0_hsl(var(--border))]">
                  {ACTION_LABEL[a]}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {modules.length === 0 && (
              <TableRow>
                <TableCell colSpan={actions.length + 1} className="py-8 text-center text-sm text-muted-foreground">
                  No module this role opens matches the filter.
                </TableCell>
              </TableRow>
            )}
            {modules.map((key) => (
              <TableRow key={key} data-testid={`matrix-${key}`}>
                <TableCell className="sticky left-0 z-10 whitespace-nowrap bg-card py-2.5 font-medium">
                  {NAV_LABELS[key]}
                  {proposed(key) && <Badge variant="outline" className="ml-2 font-normal">Proposed</Badge>}
                  {wording(key) && <Badge variant="outline" className="ml-2 font-normal" data-testid={`matrix-wording-${key}`}>{wording(key)}</Badge>}
                </TableCell>
                {actions.map((action) => (
                  <TableCell key={action} className="py-2.5">
                    {action === "export" && env.ownsMatrix ? (
                      <Switch
                        aria-label={`Export ${NAV_LABELS[key]} for ${shown}`}
                        checked={allowed(key, "export")}
                        onCheckedChange={(on) => env.setExport(shown, key, on)}
                      />
                    ) : (
                      <Cell on={allowed(key, action)} label={`${ACTION_LABEL[action]} ${NAV_LABELS[key]}`} />
                    )}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">
        Access is denied unless a rule grants it, so a module this role has no right on is not listed. Proposed marks a right the organizational structure has not settled yet.
      </p>
      <Card>
        <CardHeading title="Roles with no export by default" className="pb-2" />
        <CardContent className="space-y-1 p-4 pt-0 text-sm">
          <p>
            <span className="font-medium">The organizational structure.</span>{" "}
            <span className="text-muted-foreground">Of its roles, only {ORG_EXPORT_ROLES.join(", ")} export, and only where the matrix says so.</span>
          </p>
          {Object.entries(EXPORT_DENIED_REASONS).map(([deniedRole, reason]) => (
            <p key={deniedRole}><span className="font-medium">{deniedRole}.</span> <span className="text-muted-foreground">{reason}</span></p>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
