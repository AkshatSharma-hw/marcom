/**
 * FR-6.4.05 and the publish gate on one task: what stops it, delivery to Contentful
 * and the DAM, and going live. Publish stays clickable so a blocked one says why.
 */

import { useState } from "react";
import { RefreshCw, RotateCcw, Send, Upload } from "lucide-react";
import { toast } from "sonner";

import { BlockList } from "@/components/dxp/shared";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { SimulatedChip } from "@/components/programs/shared";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { deliveryRefusal, prohibitedCount, type TranslationTask } from "@/data/enterprise/localization";
import { fmtStamp, plural } from "@/lib/format";

import { FlagLine, Refusal } from "./shared";
import type { LocalizationEnv } from "./useLocalizationEnv";

export function FailNextSwitch({ env }: { env: LocalizationEnv }) {
  return (
    <div className="flex items-center gap-2">
      {/* Off is the healthy state here, so it does not take the shared red-off look. */}
      <Switch
        id="loc-fail-next"
        className="data-[state=checked]:bg-destructive data-[state=unchecked]:bg-input"
        checked={env.failNext}
        onCheckedChange={env.setFailNext}
        aria-label="Make the next delivery fail"
      />
      <Label htmlFor="loc-fail-next" className="text-xs font-normal">Make the next delivery fail</Label>
      <SimulatedChip />
    </div>
  );
}

export function PublishPanel({ env, task }: { env: LocalizationEnv; task: TranslationTask }) {
  const [refusal, setRefusal] = useState<string | null>(null);
  const [blocks, setBlocks] = useState<readonly string[]>([]);
  const [withdrawing, setWithdrawing] = useState(false);
  const [reopening, setReopening] = useState(false);

  const gate = env.gateOf(task);
  const version = env.versionOf(task);
  const live = env.liveOf(task);
  const failed = env.failures.some((t) => t.id === task.id);
  const mayAct = env.canManageBrand(task.brandId);
  const canDeliver = deliveryRefusal(task, version, env.db.stakeholders) === null;
  const rulesChecked = prohibitedCount(task.brandId, env.rules.records);

  const deliver = () => {
    setBlocks([]);
    const result = env.deliverTask(task.id);
    setRefusal(result.refusal ?? null);
    if (result.delivered) toast.success("Delivered to Contentful and the DAM (simulated)");
    else if (!result.refusal) toast.error("Delivery failed. Nothing changed in Contentful or the DAM.");
  };

  const publish = () => {
    const result = env.publishTask(task.id);
    setRefusal(result.refusal ?? null);
    setBlocks(result.gate?.reasons ?? []);
    if (result.version) toast.success(`Version ${result.version} is live for ${env.marketOf(task.marketId).name} (simulated)`);
  };

  const reopen = () => {
    const refused = env.reopenTask(task.id);
    setRefusal(refused);
    if (!refused) toast.success("Reopened. It needs local review again.");
  };

  const withdraw = () => {
    const refused = env.withdrawTask(task.id);
    setRefusal(refused);
    if (!refused) toast.success("Taken off the market (simulated)");
  };

  return (
    <Card data-testid="publish-panel">
      <CardHeading
        title="Delivery and publishing"
        right={
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              <ExternalDataLabel feed="m6.4-contentful-delivery" compact />
              <ExternalDataLabel feed="m6.4-contentful-live" compact />
              <SimulatedChip />
            </div>
          </>
        }
        className="pb-2"
      />
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground" data-testid="version-line">
          {live ? `Live: v${live.version}, published ${fmtStamp(live.publishedAt)} UTC.` : "Nothing is live for this market."}{" "}
          {version ? `Delivered: v${version.version}, ${fmtStamp(version.deliveredAt)} UTC.` : "Not delivered yet."}
        </p>

        {refusal && <Refusal>{refusal}</Refusal>}
        <BlockList title="This cannot be published" items={blocks} testId="publish-blocked" />

        <div className="space-y-1.5" data-testid="publish-gate">
          <p className="text-xs font-medium">Publish check</p>
          {gate.blocked ? (
            <BlockList quiet title={`${plural(gate.reasons.length, "item")} to clear before this can publish`} items={gate.reasons} />
          ) : (
            <p className="text-xs text-muted-foreground">Approved by a human reviewer, delivered, and clear to publish.</p>
          )}
          {gate.wording.length === 0 && (
            <p className="text-xs text-muted-foreground">Guardrail wording check clear against {plural(rulesChecked, "prohibited rule")}. It reads each rule as written, so a phrase in another language still needs the local legal check.</p>
          )}
          {gate.warnings.map((warning) => <FlagLine key={warning}>{warning}</FlagLine>)}
        </div>

        {mayAct && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={!canDeliver} onClick={deliver}>
              {failed ? <RefreshCw className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> : <Upload className="mr-1 h-3.5 w-3.5" aria-hidden="true" />}
              {failed ? "Retry delivery" : "Deliver"}
            </Button>
            <Button size="sm" onClick={publish}><Send className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Publish</Button>
            {task.status === "Approved" && (
              <Button size="sm" variant="outline" onClick={() => setReopening(true)}><RotateCcw className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Reopen</Button>
            )}
            {live && <Button size="sm" variant="outline" onClick={() => setWithdrawing(true)}>Withdraw</Button>}
          </div>
        )}
        {mayAct && canDeliver && <FailNextSwitch env={env} />}
      </CardContent>

      <AlertDialog open={reopening} onOpenChange={setReopening}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reopen this translation?</AlertDialogTitle>
            <AlertDialogDescription>
              This clears the human approval, so the text needs local review again before it can be delivered or published. {live ? `v${live.version} stays live until a new version replaces it.` : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep the approval</AlertDialogCancel>
            <AlertDialogAction onClick={reopen}>Reopen</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={withdrawing} onOpenChange={setWithdrawing}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Withdraw this locale version?</AlertDialogTitle>
            <AlertDialogDescription>
              {live ? `This takes v${live.version} off ${env.marketOf(task.marketId).name}.` : ""} The market stops showing as published. The delivered version stays and can be published again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it live</AlertDialogCancel>
            <AlertDialogAction onClick={withdraw}>Withdraw</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
