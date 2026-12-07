/**
 * M6.3 Digital Asset Management and Creative Automation. Every rule lives in
 * `src/data/enterprise/dam.ts`; this page holds the URL state and hands each tab its
 * reads. Uploads are simulated. The asset library at /assets is the browse view of
 * the same register (ASSET-006): an upload here gets its card there, under one id.
 */

import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Upload } from "lucide-react";

import { AssetDialog } from "@/components/dam/AssetDialog";
import { UploadDialog } from "@/components/dam/AssetForm";
import { ApprovalTab } from "@/components/dam/ApprovalTab";
import { IntakeTab } from "@/components/dam/IntakeTab";
import { LibraryTab } from "@/components/dam/LibraryTab";
import { PickerTab } from "@/components/dam/PickerTab";
import { RetirementTab } from "@/components/dam/RetirementTab";
import { useDamEnv } from "@/components/dam/useDamEnv";
import { VariantsTab } from "@/components/dam/VariantsTab";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { damRoleNote } from "@/data/enterprise/dam";
import { canReachPath } from "@/lib/rbac";

const TABS = ["library", "intake", "approval", "picker", "variants", "retirement"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

function DamContent() {
  const env = useDamEnv();
  const [params, setParams] = useSearchParams();
  const [uploading, setUploading] = useState(false);
  const rawTab = params.get("tab");
  const tab: TabId = isTab(rawTab) ? rawTab : "library";

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };
  const openAsset = (asset: string) => update({ asset });

  /* SC-04: a link to an asset this user may not see opens nothing. */
  const open = env.inView(params.get("asset") ?? "");
  const intake = env.scopedAssets.filter((a) => a.status === "Intake").length;
  const inReview = env.scopedAssets.filter((a) => a.stage === "In full review").length;
  const flagged = env.scopedVariants.filter((v) => v.status === "Flagged").length;
  const waiting = env.scopedRetirements.filter((r) => r.state === "Waiting on owner").length;

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Asset operations"
        description={`Scope: ${env.scopeLabel}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {canReachPath(env.role, "/assets") && (
              <Button asChild variant="outline" size="sm"><Link to="/assets">Open the asset library</Link></Button>
            )}
            {env.canUpload && (
              <Button size="sm" onClick={() => setUploading(true)}>
                <Upload className="mr-1 h-3 w-3" aria-hidden="true" /> Upload a master
              </Button>
            )}
          </div>
        }
      />
      <p data-page-info className="text-xs text-muted-foreground" data-testid="role-note">{damRoleNote(env.role, env.me?.name)}</p>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {env.tiles.map((tile) => <GovernedKpiTile key={tile.name} {...tile} />)}
      </div>

      <Tabs value={tab} onValueChange={(next) => update({ tab: next })}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="library">Library</TabsTrigger>
          <TabsTrigger value="intake">Intake{intake > 0 ? ` (${intake})` : ""}</TabsTrigger>
          <TabsTrigger value="approval">Approval{inReview > 0 ? ` (${inReview} in full review)` : ""}</TabsTrigger>
          <TabsTrigger value="picker">Channel picker</TabsTrigger>
          <TabsTrigger value="variants">Variants{flagged > 0 ? ` (${flagged} flagged)` : ""}</TabsTrigger>
          <TabsTrigger value="retirement">Retirement{waiting > 0 ? ` (${waiting} waiting)` : ""}</TabsTrigger>
        </TabsList>
        <TabsContent value="library"><LibraryTab env={env} onOpen={openAsset} onUpload={() => setUploading(true)} /></TabsContent>
        <TabsContent value="intake"><IntakeTab env={env} onOpen={openAsset} onUpload={() => setUploading(true)} /></TabsContent>
        <TabsContent value="approval"><ApprovalTab env={env} onOpen={openAsset} /></TabsContent>
        <TabsContent value="picker"><PickerTab env={env} onOpen={openAsset} /></TabsContent>
        <TabsContent value="variants"><VariantsTab env={env} /></TabsContent>
        <TabsContent value="retirement"><RetirementTab env={env} onOpen={openAsset} /></TabsContent>
      </Tabs>

      {open && <AssetDialog key={open.id} env={env} asset={open} onClose={() => update({ asset: null })} />}
      {uploading && (
        <UploadDialog
          env={env}
          onClose={() => setUploading(false)}
          onDone={() => { setUploading(false); update({ tab: "intake" }); }}
        />
      )}
    </div>
  );
}

export default function DamPage() {
  return (
    <ErrorBoundary>
      <DamContent />
    </ErrorBoundary>
  );
}
