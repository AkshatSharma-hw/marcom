/** FR-5.1.01 and SC-09. The channel register, shared by every brand. */

import { useState } from "react";
import { CheckCircle2, ChevronRight, Plus, Radio, TriangleAlert, Zap } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { businessModelOf } from "@/data/enterprise";
import { canUseInPlan, type ChannelRegisterEntry } from "@/data/enterprise/channelCreative";
import {
  APPLIES_OPTIONS, CHANNEL_STATUSES, PESO_CLASSES, askOwnerText, channelFromDraft, draftFromChannel,
  emptyChannelDraft, fixedApplies, hasErrors, kindLabel, kindOptions, planReadiness, validateChannelDraft,
  type ChannelDraft, type DraftErrors,
} from "@/data/enterprise/channels";
import type { PesoClass } from "@/data/enterprise/types";
import { nextId } from "@/store/DataStore";
import { ChannelSheet } from "./ChannelSheet";
import { ChannelStatusBadge, PesoBadge } from "./shared";
import type { ChannelsEnv } from "./useChannelsEnv";

const UNCLASSIFIED = "none";

const appliesLabel = (value: string): string => APPLIES_OPTIONS.find((o) => o.value === value)?.label ?? value;

function ChannelDialog(props: { env: ChannelsEnv; channel?: ChannelRegisterEntry; onClose: () => void }) {
  const { env, channel, onClose } = props;
  const [draft, setDraft] = useState<ChannelDraft>(() =>
    channel ? draftFromChannel(channel) : emptyChannelDraft(env.actorId),
  );
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<ChannelDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const fixed = fixedApplies(draft.kind);

  const save = () => {
    const found = validateChannelDraft(draft, {
      channels: env.channels.records,
      lines: env.lines.records,
      channelId: channel?.id,
      modelOf: (brandId) => businessModelOf(brandId, env.edb),
    });
    setErrors(found);
    if (hasErrors(found)) return;
    const id = channel?.id ?? nextId(env.channels.records, "CHP-");
    const record = channelFromDraft(draft, id, channel);
    /* CHAN-012: the rule decides, so a stale dialog cannot save past it. */
    const outcome = env.saveChannel(record, channel);
    if (outcome.ok === false) return void setErrors({ name: outcome.error });
    toast.success(`${record.name} saved`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{channel ? `Edit ${channel.name}` : "Add channel"}</DialogTitle>
          <DialogDescription>A channel without a PESO class stays in the register but cannot be used in a plan.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <Field id="channel-name" label="Name" error={errors.name}>
            <Input id="channel-name" value={draft.name} onChange={(e) => change({ name: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <PickList
              label="Kind"
              value={draft.kind}
              onChange={(kind) => change({ kind, applies: fixedApplies(kind) ?? draft.applies })}
              options={kindOptions(channel?.kind)}
              placeholder="Choose a kind"
              error={errors.kind}
            />
            <PickList
              label="PESO class"
              value={draft.peso || UNCLASSIFIED}
              onChange={(value) => change({ peso: value === UNCLASSIFIED ? "" : (value as PesoClass) })}
              options={[{ value: UNCLASSIFIED, label: "Not classified" }, ...PESO_CLASSES.map((p) => ({ value: p, label: p }))]}
              error={errors.peso}
            />
            {/* CHAN-007: where no channel tells B2B from B2C apart, the tag is not asked for. */}
            {!env.showsApplies ? null : fixed ? (
              <Field label="Applies to" error={errors.applies} hint="This kind carries its own tag (SC-09).">
                <p className="pt-2 text-sm">{appliesLabel(fixed)}</p>
              </Field>
            ) : (
              <PickList
                label="Applies to"
                value={draft.applies}
                onChange={(value) => change({ applies: value as ChannelDraft["applies"] })}
                options={APPLIES_OPTIONS}
                error={errors.applies}
              />
            )}
            <PickList
              label="Status"
              value={draft.status}
              onChange={(value) => change({ status: value as ChannelDraft["status"] })}
              options={CHANNEL_STATUSES.map((s) => ({ value: s, label: s }))}
            />
          </div>
          <PickList
            label="Owner"
            value={draft.ownerStakeholderId}
            onChange={(ownerStakeholderId) => change({ ownerStakeholderId })}
            options={env.db.stakeholders.map((s) => ({ value: s.id, label: `${s.name}, ${s.role}` }))}
            placeholder="Choose an owner"
            error={errors.ownerStakeholderId}
            hint="The owner is the channel lead, who can edit this channel and its plan lines."
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save channel</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RegisterTab({ env }: { env: ChannelsEnv }) {
  const [editing, setEditing] = useState<ChannelRegisterEntry | "new" | null>(null);
  /** The channel open in the read-only sheet, by id, so it stays live while open. */
  const [viewingId, setViewingId] = useState<string | null>(null);
  const viewing = env.registerRows.find((c) => c.id === viewingId);

  const usable = env.registerRows.filter(canUseInPlan).length;
  const unclassified = env.registerRows.length - usable;
  const active = env.registerRows.filter((c) => c.status === "Active").length;

  const columns: Column<ChannelRegisterEntry>[] = [
    {
      key: "name",
      label: "Name",
      cell: (c) =>
        env.canEditChannelRecord(c) ? (
          <button type="button" className="text-left text-info underline" onClick={() => setEditing(c)}>{c.name}</button>
        ) : c.name,
      sort: (c) => c.name,
      csv: (c) => c.name,
    },
    { key: "kind", label: "Kind", cell: (c) => kindLabel(c.kind), sort: (c) => kindLabel(c.kind), csv: (c) => kindLabel(c.kind) },
    { key: "peso", label: "PESO class", cell: (c) => <PesoBadge peso={c.peso} />, sort: (c) => c.peso, csv: (c) => c.peso || "Not classified" },
    ...(env.showsApplies
      ? [{ key: "applies", label: "Applies to", cell: (c: ChannelRegisterEntry) => appliesLabel(c.applies), sort: (c: ChannelRegisterEntry) => c.applies, csv: (c: ChannelRegisterEntry) => appliesLabel(c.applies) }]
      : []),
    {
      key: "owner",
      label: "Owner",
      cell: (c) => env.personName(c.ownerStakeholderId),
      sort: (c) => env.personName(c.ownerStakeholderId),
      csv: (c) => env.personName(c.ownerStakeholderId),
    },
    { key: "status", label: "Status", cell: (c) => <ChannelStatusBadge status={c.status} />, sort: (c) => c.status, csv: (c) => c.status },
    {
      key: "usable",
      label: "Usable in a plan",
      cell: (c) => (
        <span className={canUseInPlan(c) ? undefined : "text-destructive"}>{planReadiness(c)}</span>
      ),
      sort: (c) => planReadiness(c),
      csv: (c) => planReadiness(c),
    },
    {
      key: "lines",
      label: "Plan lines",
      right: true,
      cell: (c) => env.linesOnChannel(c.id),
      sort: (c) => env.linesOnChannel(c.id),
      csv: (c) => env.linesOnChannel(c.id),
    },
    {
      key: "actions",
      label: "",
      cell: (c) =>
        canUseInPlan(c) ? null : env.canEditChannelRecord(c) ? (
          <Button size="sm" variant="outline" onClick={() => setEditing(c)} aria-label={`Classify ${c.name}`}>Classify</Button>
        ) : (
          /* CHAN-012: only the owner and the CMO classify a shared channel; everyone else is told whom to ask. */
          <span className="text-xs text-muted-foreground">{askOwnerText(env.personName(c.ownerStakeholderId))}</span>
        ),
    },
    {
      key: "details",
      label: "Details",
      cell: (c) => (
        <button
          type="button"
          onClick={() => setViewingId(c.id)}
          aria-label={`View the record for ${c.name}`}
          className="inline-flex rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      ),
    },
  ];

  const addButton = env.canAdd ? (
    <Button size="sm" onClick={() => setEditing("new")}>
      <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Add channel
    </Button>
  ) : undefined;

  return (
    <div className="space-y-2 pt-2">
      {env.registerRows.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="register-tiles">
          <KpiTile
            label="Channels in the register"
            value={env.registerRows.length}
            sub="After the brand in the page header is applied"
            icon={<Radio />}
          />
          <KpiTile
            label="Ready for plans"
            value={usable}
            sub={`${usable} of ${env.registerRows.length} carry a PESO class`}
            icon={<CheckCircle2 />}
          />
          {/* Red, as on the row: a channel with no class is blocked from every plan. */}
          <KpiTile
            label="Unclassified"
            value={unclassified}
            tone={unclassified > 0 ? "destructive" : "neutral"}
            alert={unclassified > 0}
            sub="Blocked from plans until classified"
            icon={<TriangleAlert />}
          />
          <KpiTile
            label="Live channels"
            value={active}
            sub={`${env.registerRows.length - active} still at the planning stage`}
            icon={<Zap />}
          />
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Channel accounts are shared by every brand. With a brand in scope, channels that do not apply to its business model are hidden.
      </p>
      <DataList
        id="channels-register"
        rows={env.registerRows}
        columns={columns}
        text={(c) => `${c.name} ${kindLabel(c.kind)} ${c.peso} ${env.personName(c.ownerStakeholderId)}`}
        statusOf={(c) => c.peso || "Not classified"}
        statusLabel="PESO classes"
        actions={addButton}
        empty={
          <EmptyState
            icon={Radio}
            title="The register lists the channels plans can use"
            action={env.canAdd ? { label: "Add channel", onClick: () => setEditing("new") } : undefined}
          />
        }
      />
      {editing && (
        <ChannelDialog
          key={editing === "new" ? "new" : editing.id}
          env={env}
          channel={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {viewing && <ChannelSheet env={env} channel={viewing} onClose={() => setViewingId(null)} />}
    </div>
  );
}
