/** FR-6.3.03. Every version of an asset, newest first. Nothing here rewrites history. */

import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDelete } from "@/components/guardrails/shared";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  rollbackBlock, versionAvailable, versionRetireBlock, versionsOf, type AssetVersion, type AssetView,
} from "@/data/enterprise/dam";
import { fmtDate } from "@/lib/format";
import type { DamEnv } from "./useDamEnv";

function VersionState({ version, asset }: { version: AssetVersion; asset: AssetView }) {
  if (version.version === asset.version && asset.status !== "Retired") return <StatusBadge status="Approved">Current</StatusBadge>;
  if (versionAvailable(version, asset)) return <StatusBadge status="Planned">Available</StatusBadge>;
  return <StatusBadge status="Retired">Retired</StatusBadge>;
}

export function VersionsPanel({ env, asset }: { env: DamEnv; asset: AssetView }) {
  const [retiring, setRetiring] = useState<AssetVersion | null>(null);
  const rows = versionsOf(asset.id, env.versions.records);
  const canChange = env.canEdit(asset);

  const roll = (target: AssetVersion) => {
    const blocked = rollbackBlock(asset, target);
    if (blocked) {
      toast.error(blocked);
      return;
    }
    const { version, assetPatch } = env.rollback(asset, target);
    toast.success(`Version ${version.version} restores version ${target.version}`);
    if (assetPatch.status === "Intake" && asset.status !== "Intake") toast.warning("Approval reopened: the asset left channel pickers.");
  };

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        Rolling back adds a new version with the old content. Earlier versions stay available until retired.
      </p>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Version</TableHead>
              <TableHead>Change</TableHead>
              <TableHead>By</TableHead>
              <TableHead>On</TableHead>
              <TableHead>State</TableHead>
              {canChange && <TableHead>Actions</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id} data-testid="dam-version-row" data-version={row.version}>
                <TableCell className="tabular-nums">v{row.version}</TableCell>
                <TableCell className="max-w-xs text-sm">
                  {row.note}
                  <span className="block text-xs text-muted-foreground">
                    Expiry {row.content.expiryDate ? fmtDate(row.content.expiryDate) : "none"}, claims {row.content.claimIds.join(", ") || "none"}
                  </span>
                </TableCell>
                <TableCell className="text-sm">{env.personName(row.changedByStakeholderId)}</TableCell>
                <TableCell className="whitespace-nowrap text-sm">{fmtDate(row.changedOn)}</TableCell>
                <TableCell><VersionState version={row} asset={asset} /></TableCell>
                {canChange && (
                  <TableCell className="whitespace-nowrap">
                    {versionAvailable(row, asset) && row.version !== asset.version && (
                      <>
                        <Button variant="ghost" size="sm" aria-label={`Roll back to v${row.version}`} onClick={() => roll(row)}>Roll back</Button>
                        <Button variant="ghost" size="sm" aria-label={`Retire v${row.version}`} onClick={() => setRetiring(row)}>Retire</Button>
                      </>
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {retiring && (
        <ConfirmDelete
          name={`v${retiring.version}`}
          title={`Retire version ${retiring.version}?`}
          description="It can no longer be restored. The rest of the history stays."
          links={[]}
          linkNote=""
          action="Retire version"
          onClose={() => setRetiring(null)}
          onConfirm={() => {
            const blocked = versionRetireBlock(asset, retiring);
            if (blocked) toast.error(blocked);
            else env.retireVersion(retiring);
            setRetiring(null);
          }}
        />
      )}
    </div>
  );
}
