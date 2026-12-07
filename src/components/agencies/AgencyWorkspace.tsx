/**
 * FR-X5.04. What an agency sees: its assigned campaigns, its own tasks and its approved
 * assets, and the results it reports. An Agency User cannot open /agencies, so this is a
 * tab on /execution. Every list reads the agency scope, and no budget or fee appears.
 */

import { useState } from "react";
import { Link } from "react-router-dom";
import { Briefcase, Gauge, Image as ImageIcon, ListChecks, Megaphone } from "lucide-react";

import { TaskStatusBadge } from "@/components/execution/shared";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  outcomeConfirmed, workspaceCampaigns, workspaceFees, workspaceTasks,
  type AgencyFee,
} from "@/data/enterprise/agencies";
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, type ManagedAsset } from "@/data/enterprise/channelCreative";
import { currentKpi } from "@/data/enterprise/scorecard";
import { agencyScopeForRole, type AgencyScope } from "@/lib/agencyScope";
import { fmtDate } from "@/lib/format";
import { TaskTimeline } from "./TaskTimeline";
import { useAgenciesEnv, type AgenciesEnv } from "./useAgenciesEnv";
import { useHeldCollection } from "@/data/useLiveDB";

function ResultDialog(props: { env: AgenciesEnv; fee: AgencyFee; agency: AgencyScope; onClose: () => void }) {
  const { env, fee, agency, onClose } = props;
  const [value, setValue] = useState(fee.submittedValue === null ? "" : String(fee.submittedValue));
  const [note, setNote] = useState(fee.submittedNote);
  const [error, setError] = useState("");

  const save = () => {
    const result = env.submitFeeResult(fee, { value, note }, agency);
    if (result.ok === false) setError(result.reason);
    else onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Submit a result</DialogTitle>
          <DialogDescription>{fee.label}. The agency manager confirms it against the scorecard.</DialogDescription>
        </DialogHeader>
        <Field id="result-value" label="Result" error={error}>
          <Input id="result-value" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
        </Field>
        <Field id="result-note" label="Note">
          <Textarea id="result-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Submit result</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AgencyWorkspace() {
  const env = useAgenciesEnv();
  const managed = useHeldCollection<ManagedAsset>(CREATIVE_COLLECTIONS.assets, getChannelCreativeSeed().assets);
  const [reporting, setReporting] = useState<string | null>(null);
  const agency = agencyScopeForRole(env.db, env.role, managed.records);

  if (!agency?.agencyId) {
    return (
      <EmptyState
        icon={Briefcase}
        title="No agency is linked to this sign-in"
        hint="This workspace shows one agency's campaigns, tasks and approved assets."
      />
    );
  }

  const campaigns = workspaceCampaigns(env.db.campaigns, agency);
  const tasks = workspaceTasks(env.campaignTasks.records, agency);
  const assets = env.db.assets.filter((a) => agency.assetIds.has(a.id));
  const fees = workspaceFees(env.fees.records, agency);
  const campaignName = (id: string) => campaigns.find((c) => c.id === id)?.name ?? id;
  const kpiName = (id: string) => currentKpi(env.ctx.dictionary, id)?.name ?? id;
  const fee = fees.find((f) => f.id === reporting);

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Card data-testid="workspace-campaigns">
        <CardHeading title={<>Assigned campaigns ({campaigns.length})</>} icon={<Megaphone />} className="pb-2" />
        <CardContent className="pb-4">
          {campaigns.length === 0 ? (
            <p className="text-sm text-muted-foreground">No campaign is assigned to {agency.agencyName} yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {campaigns.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                  <Link to={`/campaigns/${c.id}`} className="text-sm text-info underline-offset-2 hover:underline">{c.name}</Link>
                  <StatusBadge status={c.status} />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card data-testid="workspace-tasks">
        <CardHeading title={<>Your tasks ({tasks.length})</>} icon={<ListChecks />} className="pb-2" />
        <CardContent className="pb-4">
          {tasks.length === 0 ? (
            <p className="text-sm text-muted-foreground">No task is assigned to {agency.agencyName} yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {tasks.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                  <span className="min-w-0 text-sm">
                    {t.title}
                    <span className="block text-xs text-muted-foreground">{campaignName(t.campaignId)}, due {fmtDate(t.dueDate)}</span>
                  </span>
                  <TaskStatusBadge status={t.status} />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card data-testid="workspace-assets">
        <CardHeading title={<>Approved assets ({assets.length})</>} icon={<ImageIcon />} className="pb-2" />
        <CardContent className="pb-4">
          {assets.length === 0 ? (
            <p className="text-sm text-muted-foreground">Assets appear here once they are approved and in date.</p>
          ) : (
            <ul className="divide-y divide-border">
              {assets.map((a) => (
                <li key={a.id} className="py-2 first:pt-0 last:pb-0">
                  <Link to={`/assets/${a.id}`} className="text-sm text-info underline-offset-2 hover:underline">{a.filename}</Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card data-testid="workspace-results">
        <CardHeading title={<>Results to submit ({fees.length})</>} icon={<Gauge />} className="pb-2" />
        <CardContent className="pb-4">
          {fees.length === 0 ? (
            <p className="text-sm text-muted-foreground">Results are reported against outcome-linked fees, and {agency.agencyName} has none.</p>
          ) : (
            <ul className="divide-y divide-border">
              {fees.map((f) => {
                const confirmed = outcomeConfirmed(f);
                return (
                  <li key={f.id} className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                    <span className="min-w-0 text-sm">
                      {f.label}
                      <span className="block text-xs text-muted-foreground">
                        {kpiName(f.kpiId)}, {f.submittedValue === null ? "not reported yet" : `reported ${f.submittedValue}`}
                      </span>
                    </span>
                    {confirmed
                      ? <StatusBadge status="Approved">Confirmed</StatusBadge>
                      : <Button variant="outline" size="sm" aria-label={`Submit a result for ${f.label}`} onClick={() => setReporting(f.id)}>Submit a result</Button>}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* The same scoped tasks as the list above, laid out by their dates. */}
      {tasks.length > 0 && (
        <Card className="lg:col-span-2" data-testid="workspace-task-timeline">
          <CardHeading
            title="Task timeline"
            description="Each of your tasks from its start to its due date, grouped by campaign and coloured by status."
            className="pb-2"
          />
          <CardContent className="pb-4">
            <TaskTimeline label={`Task timeline for ${agency.agencyName ?? "your agency"}`} tasks={tasks} campaignName={campaignName} />
          </CardContent>
        </Card>
      )}

      {fee && <ResultDialog env={env} fee={fee} agency={agency} onClose={() => setReporting(null)} />}
    </div>
  );
}
