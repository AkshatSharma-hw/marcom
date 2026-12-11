/** FR-2.2.04. Saved audiences, the admin's minimum size, and activation against it. */

import { useState } from "react";
import { Plus, UsersRound } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  IDENTITY_ADMIN_ROLE, SETTINGS_ID, activationCheck, audienceMembers, describeRule, draftFromAudience,
  emptyAudienceDraft, fieldOptions, validateMinimum,
  type AudienceCondition, type AudienceDraft, type CdpAudience,
} from "@/data/enterprise/customers";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import { AudienceDialog } from "./AudienceDialog";
import { AudienceBadge, Panel } from "./shared";
import type { CustomersEnv } from "./useCustomersEnv";

function MinimumSize({ env }: { env: CustomersEnv }) {
  const [text, setText] = useState(String(env.minimum));
  const [error, setError] = useState<string | null>(null);
  const save = () => {
    const problem = validateMinimum(text);
    setError(problem);
    if (problem) return;
    env.settings.updateIn(SETTINGS_ID, { minAudienceSize: Number(text) });
    toast.success(`Minimum audience size is now ${text}`);
  };
  return (
    <Panel title="Minimum audience size" note={`An audience below this cannot be activated. Set by the ${IDENTITY_ADMIN_ROLE}.`}>
      {env.isAdmin ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label htmlFor="minimum-size">Minimum profiles</Label>
            <Input id="minimum-size" className="h-8 w-24" inputMode="numeric" value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          <Button size="sm" variant="outline" disabled={text === String(env.minimum)} onClick={save}>Save</Button>
          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
      ) : (
        <p className="text-2xl font-normal tabular-nums" data-testid="minimum-size">{env.minimum}</p>
      )}
    </Panel>
  );
}

export function AudiencesTab({ env }: { env: CustomersEnv }) {
  const [editing, setEditing] = useState<AudienceDraft | null>(null);
  const countOf = (a: CdpAudience) => audienceMembers(a.rule, a.brandId, env.ctx).length;
  const checkOf = (a: CdpAudience) => activationCheck(countOf(a), env.minimum);
  const source = { db: env.db, edb: env.edb, individuals: env.individuals.records, contacts: env.contacts };
  const startNew = () => setEditing(emptyAudienceDraft(env.scope.brandId ?? "", env.actorId));

  const ruleText = (a: CdpAudience) =>
    describeRule(a.rule, (c: AudienceCondition) => fieldOptions(c.field, a.brandId, source).find((o) => o.value === c.value)?.label ?? c.value);

  const activate = (audience: CdpAudience) => {
    /* The button is off in this state; the page still refuses on its own account. */
    if (!checkOf(audience).allowed) return;
    env.audiences.updateIn(audience.id, { status: "Active", activatedAt: DEMO_NOW_ISO });
    toast.success(`${audience.name} activated`);
  };

  /* XC-005: the result is said, with what stops. */
  const deactivate = (audience: CdpAudience) => {
    env.audiences.updateIn(audience.id, { status: "Draft", activatedAt: undefined });
    const stops = audience.destinationIds
      .map((id) => env.connectors.records.find((c) => c.id === id)?.name ?? id)
      .join(" and ");
    toast.success(`${audience.name} deactivated${stops ? `: activation to ${stops} stops` : ""}`);
  };

  const columns: Column<CdpAudience>[] = [
    {
      key: "name",
      label: "Audience",
      sort: (a) => a.name,
      csv: (a) => a.name,
      cell: (a) => (
        <div className="max-w-sm space-y-0.5">
          <div className="font-medium">{a.name}</div>
          <div className="text-xs text-muted-foreground">{ruleText(a)}</div>
        </div>
      ),
    },
    { key: "rule", label: "Rule", csv: ruleText, cell: ruleText },
    { key: "brand", label: "Brand", sort: (a) => env.brandName(a.brandId), csv: (a) => env.brandName(a.brandId), cell: (a) => env.brandName(a.brandId) },
    { key: "owner", label: "Owner", sort: (a) => env.personName(a.ownerStakeholderId), csv: (a) => env.personName(a.ownerStakeholderId), cell: (a) => env.personName(a.ownerStakeholderId) },
    { key: "refresh", label: "Refresh", sort: (a) => a.refreshSchedule, csv: (a) => a.refreshSchedule, cell: (a) => a.refreshSchedule },
    {
      key: "destinations",
      label: "Destinations",
      csv: (a) => a.destinationIds.map((id) => env.connectors.records.find((c) => c.id === id)?.name ?? id).join("; "),
      cell: (a) => a.destinationIds.map((id) => env.connectors.records.find((c) => c.id === id)?.name ?? id).join(", "),
    },
    { key: "count", label: "Profiles", right: true, sort: countOf, csv: countOf, cell: countOf },
    { key: "status", label: "Status", sort: (a) => a.status, csv: (a) => a.status, cell: (a) => <AudienceBadge status={a.status} /> },
    {
      key: "actions",
      label: "Activation",
      cell: (a) => {
        const check = checkOf(a);
        return (
          <div className="min-w-44 space-y-1">
            {env.isOps && (
              <div className="flex gap-1.5">
                <Button size="sm" variant="outline" onClick={() => setEditing(draftFromAudience(a))}>Edit</Button>
                {a.status === "Draft" ? (
                  <Button size="sm" disabled={!check.allowed} aria-label={`Activate ${a.name}`} onClick={() => activate(a)}>Activate</Button>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => deactivate(a)}>Deactivate</Button>
                )}
              </div>
            )}
            {!check.allowed && <p className="text-xs text-destructive" data-testid="activation-blocked">{check.message}</p>}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-4">
      <MinimumSize key={env.minimum} env={env} />
      <SectionHeading
        icon={<UsersRound />}
        title="Saved audiences"
        summary={`${env.scopedAudiences.filter((a) => a.status === "Active").length} active · ${env.scopedAudiences.filter((a) => a.status === "Draft").length} draft · ${env.scopedAudiences.filter((a) => !checkOf(a).allowed).length} below the minimum of ${env.minimum}`}
      />
      <DataList
        id="audiences"
        rows={env.scopedAudiences}
        columns={columns}
        text={(a) => `${a.name} ${env.brandName(a.brandId)}`}
        statusOf={(a) => a.status}
        defaultHidden={["rule"]}
        actions={env.isOps ? <Button size="sm" onClick={startNew}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New audience</Button> : undefined}
        empty={
          <EmptyState
            icon={UsersRound}
            title="No audiences in this scope"
            hint="An audience is a saved rule over unified profiles that can be sent to a destination."
            action={env.isOps ? { label: "New audience", onClick: startNew } : undefined}
          />
        }
      />
      {editing && <AudienceDialog key={editing.id ?? "new"} env={env} initial={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
