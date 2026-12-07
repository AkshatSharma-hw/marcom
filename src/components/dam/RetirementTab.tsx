/**
 * FR-6.3.05. What should retire and why, who still has to confirm, and which
 * campaigns carry a warning. The demo clock never moves, so a labelled control
 * shows what retires when a claim lapses or a campaign ends.
 */

import { useState } from "react";
import { Link } from "react-router-dom";
import { Archive, BellOff, Clock } from "lucide-react";
import { toast } from "sonner";

import { SimulatedLabel } from "@/components/guardrails/shared";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DataList, type Column } from "@/components/programs/DataList";
import { Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  DAM_MANAGER_ROLE, OWNER_DELEGATE_ROLE, campaignAssetWarnings, campaignEnded, dayAfter, isLiveCampaign, nextDateAfter,
  ownerDecisionBlock, retireBlock, retirementCandidates,
  type CampaignAssetWarning, type OwnerConfirmation, type RetirementCandidate, type RetirementRecord,
} from "@/data/enterprise/dam";
import { inBrandScope } from "@/data/enterprise/guardrails";
import { TODAY } from "@/data/selectors/campaignSelectors";
import type { Campaign } from "@/data/types";
import { fmtDate, fmtDateShort } from "@/lib/format";
import { RetireConfirm } from "./AssetDialog";
import { RetirementBadge } from "./shared";
import type { DamEnv } from "./useDamEnv";

interface CandidateRow extends RetirementCandidate {
  id: string;
}

interface WarningRow {
  id: string;
  campaign: Campaign;
  warnings: CampaignAssetWarning[];
}

function ClockControl({ env, clock, onChange }: { env: DamEnv; clock: string; onChange: (date: string) => void }) {
  const usedClaims = new Set(env.scopedAssets.flatMap((a) => a.claimIds));
  const nextClaim = nextDateAfter(
    env.claims.records.filter((c) => c.status === "Approved" && usedClaims.has(c.id)).map((c) => c.expiresOn),
    clock,
  );
  const nextCampaign = nextDateAfter(
    env.scopedAssets.flatMap((a) => env.campaignsOf(a.id)).filter((c) => !campaignEnded(c, clock)).map((c) => c.endDate),
    clock,
  );
  return (
    <Card>
      <CardContent className="flex flex-wrap items-end gap-3 p-3">
        <Field id="dam-clock" label="Simulated date">
          <Input id="dam-clock" type="date" className="h-8 w-44" min={TODAY} value={clock} onChange={(e) => onChange(e.target.value)} />
        </Field>
        <Button variant="outline" size="sm" disabled={!nextCampaign} onClick={() => nextCampaign && onChange(dayAfter(nextCampaign))}>Next campaign end</Button>
        <Button variant="outline" size="sm" disabled={!nextClaim} onClick={() => nextClaim && onChange(dayAfter(nextClaim))}>Next claim expiry</Button>
        <Button variant="ghost" size="sm" disabled={clock === TODAY} onClick={() => onChange(TODAY)}>Back to today</Button>
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <SimulatedLabel /> The demo clock stays at {fmtDate(TODAY)}. This date only changes the list below.
        </p>
      </CardContent>
    </Card>
  );
}

function ConfirmationRow({ env, record, confirmation }: { env: DamEnv; record: RetirementRecord; confirmation: OwnerConfirmation }) {
  const { campaignId, ownerStakeholderId, decision } = confirmation;
  const ownerCanOpen = env.ownerCanOpenPage(ownerStakeholderId);
  const blocked = ownerDecisionBlock(confirmation, { id: env.actorId, role: env.role }, ownerCanOpen);
  const delegated = env.actorId !== ownerStakeholderId;
  const answer = (choice: "Confirmed" | "Declined") => {
    const refused = env.answerRetirement(record, campaignId, choice);
    if (refused) toast.error(refused);
    else toast.success(`${campaignId}: ${choice.toLowerCase()}`);
  };
  return (
    <li className="space-y-1" data-testid="dam-confirmation" data-campaign={campaignId}>
      <p className="text-sm">
        <span className="font-mono text-xs">{campaignId}</span> {env.campaignName(campaignId)}: {env.personName(ownerStakeholderId)} ({env.roleOfPerson(ownerStakeholderId)})
      </p>
      {decision !== "Waiting" && (
        <p className="text-xs text-muted-foreground">
          {decision} {fmtDateShort(confirmation.decidedOn)}
          {confirmation.decidedByStakeholderId !== ownerStakeholderId ? ` by ${env.personName(confirmation.decidedByStakeholderId)} for the owner` : ""}
        </p>
      )}
      {decision === "Waiting" && !blocked && record.state === "Waiting on owner" && (
        <div className="flex flex-wrap items-center gap-1">
          <Button size="sm" aria-label={`Confirm ${record.assetId} for ${campaignId}`} onClick={() => answer("Confirmed")}>Confirm retirement</Button>
          <Button variant="outline" size="sm" aria-label={`Decline ${record.assetId} for ${campaignId}`} onClick={() => answer("Declined")}>Decline</Button>
          {delegated && <span className="text-xs text-muted-foreground">Answering for the owner, whose role cannot open this page.</span>}
        </div>
      )}
      {decision === "Waiting" && blocked && (
        <p className="text-xs text-warning">
          Waiting on {env.personName(ownerStakeholderId)}.
          {ownerCanOpen ? " Only the campaign owner can confirm." : ` Their role cannot open this page, so the ${OWNER_DELEGATE_ROLE} answers for them.`}
        </p>
      )}
    </li>
  );
}

export function RetirementTab({ env, onOpen }: { env: DamEnv; onOpen: (id: string) => void }) {
  const [clockValue, setClock] = useState(TODAY);
  const [pending, setPending] = useState<CandidateRow | null>(null);
  /* A cleared or earlier date falls back to the demo clock. */
  const clock = clockValue >= TODAY ? clockValue : TODAY;

  const context = { claims: env.claims.records, campaignsOf: env.campaignsOf, records: env.retirements.records };
  const candidates: CandidateRow[] = retirementCandidates(env.scopedAssets, context, clock).map((c) => ({ ...c, id: c.assetId }));
  const nameOf = (id: string) => env.viewOf(id)?.name ?? id;
  /* DAM-007: the action names the person who retires it, not only the role. */
  const damManagerLine = (brandId: string): string => {
    const manager = env.db.stakeholders.find((s) => s.role === DAM_MANAGER_ROLE && s.brandIds.includes(brandId))
      ?? env.db.stakeholders.find((s) => s.role === DAM_MANAGER_ROLE);
    return manager ? `DAM manager: ${manager.name}` : "DAM manager";
  };

  const warned: WarningRow[] = env.db.campaigns
    .filter((c) => !campaignEnded(c) && inBrandScope(c.brandId, env.allowed) && env.myBrandIds.includes(c.brandId))
    .flatMap((campaign) => {
      const warnings = campaignAssetWarnings(campaign.id, env.reachable, env.usage);
      return warnings.length > 0 ? [{ id: campaign.id, campaign, warnings }] : [];
    });

  const retire = () => {
    if (!pending) return;
    const blocked = retireBlock(
      { id: pending.assetId, status: env.viewOf(pending.assetId)?.status ?? "Approved" },
      env.retirements.records,
      env.holdOf(pending.assetId)?.label ?? null,
    );
    const outcome = blocked ? { ok: false as const, error: blocked } : env.retireCandidate(pending, clock);
    if (outcome.ok === false) toast.error(outcome.error);
    else if (outcome.record.state === "Retired") toast.success(`${pending.assetId} retired`);
    else toast.warning(`${pending.assetId} is waiting on the campaign owner`);
    setPending(null);
  };

  const candidateColumns: Column<CandidateRow>[] = [
    {
      key: "asset",
      label: "Asset",
      cell: (c) => <button type="button" className="text-left hover:underline" onClick={() => onOpen(c.assetId)}><span className="block max-w-xs truncate">{nameOf(c.assetId)}</span><span className="font-mono text-xs text-muted-foreground">{c.assetId}</span></button>,
      sort: (c) => nameOf(c.assetId),
      csv: (c) => `${c.assetId} ${nameOf(c.assetId)}`,
    },
    { key: "reason", label: "Reason", cell: (c) => c.reason, sort: (c) => c.reason, csv: (c) => c.reason },
    { key: "detail", label: "Detail", cell: (c) => c.detail, csv: (c) => c.detail },
    { key: "live", label: "Live campaigns", cell: (c) => c.liveCampaignIds.join(", ") || "None", csv: (c) => c.liveCampaignIds.join("; ") },
    {
      key: "retire",
      label: "Actions",
      cell: (c) => {
        const asset = env.viewOf(c.assetId);
        const hold = env.holdOf(c.assetId)?.label;
        return asset && env.canRetire(asset)
          ? <Button variant="outline" size="sm" aria-label={`Retire ${c.assetId}`} disabled={Boolean(hold)} title={hold} onClick={() => setPending(c)}>Retire</Button>
          : <span className="text-xs text-muted-foreground">{damManagerLine(asset?.brandId ?? "")}</span>;
      },
    },
  ];

  const recordColumns: Column<RetirementRecord>[] = [
    { key: "asset", label: "Asset", cell: (r) => <><span className="block max-w-xs truncate">{nameOf(r.assetId)}</span><span className="font-mono text-xs text-muted-foreground">{r.id} · {r.assetId}</span></>, sort: (r) => nameOf(r.assetId), csv: (r) => `${r.assetId} ${nameOf(r.assetId)}` },
    {
      key: "reason",
      label: "Reason",
      cell: (r) => <>{r.reason}<span className="block text-xs text-muted-foreground">{r.detail}</span>{r.simulatedDate && <SimulatedLabel>Simulated {fmtDateShort(r.simulatedDate)}</SimulatedLabel>}</>,
      sort: (r) => r.reason,
      csv: (r) => `${r.reason}: ${r.detail}`,
    },
    { key: "state", label: "State", cell: (r) => <RetirementBadge state={r.state} />, sort: (r) => r.state, csv: (r) => r.state },
    {
      key: "owners",
      label: "Campaign owners",
      cell: (r) => (r.confirmations.length === 0
        ? <span className="text-xs text-muted-foreground">No live campaign</span>
        : <ul className="space-y-2">{r.confirmations.map((c) => <ConfirmationRow key={c.campaignId} env={env} record={r} confirmation={c} />)}</ul>),
      csv: (r) => r.confirmations.map((c) => `${c.campaignId} ${env.personName(c.ownerStakeholderId)}: ${c.decision}`).join("; "),
    },
    { key: "requested", label: "Requested", cell: (r) => fmtDateShort(r.requestedOn), sort: (r) => r.requestedOn, csv: (r) => r.requestedOn },
  ];

  const warningText = (r: WarningRow) => r.warnings.map((w) => `${w.assetId} ${w.status.toLowerCase()}`).join(", ");
  const warningColumns: Column<WarningRow>[] = [
    { key: "campaign", label: "Campaign", cell: (r) => <Link className="text-info underline" to={`/campaigns/${r.id}`}>{r.campaign.name}</Link>, sort: (r) => r.campaign.name, csv: (r) => `${r.id} ${r.campaign.name}` },
    { key: "status", label: "Campaign status", cell: (r) => <StatusBadge status={r.campaign.status} />, sort: (r) => r.campaign.status, csv: (r) => r.campaign.status },
    { key: "owner", label: "Owner", cell: (r) => env.personName(r.campaign.ownerStakeholderId), csv: (r) => env.personName(r.campaign.ownerStakeholderId) },
    {
      key: "warning",
      label: "Warning",
      cell: (r) => <ul className="text-xs text-destructive">{r.warnings.map((w) => <li key={w.assetId}>Uses {w.status.toLowerCase()} asset {w.assetId} {w.assetName}</li>)}</ul>,
      csv: warningText,
    },
  ];

  const pendingLinked = pending ? env.campaignsOf(pending.assetId) : [];

  return (
    <div className="space-y-4">
      <ClockControl env={env} clock={clock} onChange={setClock} />
      <div className="space-y-2">
        <p className="text-sm font-medium">Due to retire</p>
        <DataList
          id="dam-retire-candidates"
          rows={candidates}
          columns={candidateColumns}
          text={(c) => `${c.assetId} ${nameOf(c.assetId)} ${c.reason} ${c.detail}`}
          statusOf={(c) => c.reason}
          statusLabel="reasons"
          empty={<EmptyState icon={Clock} title="Assets are due to retire when a claim expires or their campaigns end." hint="Move the simulated date to see what comes up next." />}
        />
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">Retirements</p>
        <DataList
          id="dam-retirements"
          rows={env.scopedRetirements}
          columns={recordColumns}
          text={(r) => `${r.id} ${r.assetId} ${nameOf(r.assetId)} ${r.reason}`}
          statusOf={(r) => r.state}
          statusLabel="states"
          empty={<EmptyState icon={Archive} title="Retirements appear here with each campaign owner's answer." />}
        />
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">Campaign warnings</p>
        <p className="text-xs text-muted-foreground">Campaigns still running on a retired or expired asset.</p>
        <DataList
          id="dam-warnings"
          rows={warned}
          columns={warningColumns}
          text={(r) => `${r.id} ${r.campaign.name} ${warningText(r)}`}
          empty={<EmptyState icon={BellOff} title="A campaign using a retired or expired asset is listed here." />}
        />
      </div>
      {pending && (
        <RetireConfirm
          env={env}
          name={pending.assetId}
          linked={pendingLinked.map((c) => c.id)}
          liveIds={pendingLinked.filter((c) => isLiveCampaign(c, clock)).map((c) => c.id)}
          onConfirm={retire}
          onClose={() => setPending(null)}
        />
      )}
    </div>
  );
}
