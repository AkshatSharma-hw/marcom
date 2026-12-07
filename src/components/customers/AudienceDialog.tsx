/** FR-2.2.04. Name, owner, schedule, destinations and the rule, with a live count. */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  MARKETING_OPS_ROLES, REFRESH_SCHEDULES, activationCheck, audienceMembers, destinationChannel,
  validateAudienceDraft,
  type AudienceDraft, type AudienceErrors, type FieldOptionSource,
} from "@/data/enterprise/customers";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";
import { RuleEditor } from "./RuleEditor";
import { customerActions, type CustomersEnv } from "./useCustomersEnv";

interface AudienceDialogProps {
  env: CustomersEnv;
  initial: AudienceDraft;
  onClose: () => void;
}

export function AudienceDialog({ env, initial, onClose }: AudienceDialogProps) {
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<AudienceErrors>({});
  const change = (patch: Partial<AudienceDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const count = draft.brandId ? audienceMembers(draft.rule, draft.brandId, env.ctx).length : 0;
  const check = activationCheck(count, env.minimum);
  const source: FieldOptionSource = { db: env.db, edb: env.edb, individuals: env.individuals.records, contacts: env.contacts };
  const owners = env.db.stakeholders.filter((s) => MARKETING_OPS_ROLES.includes(s.role) || s.id === draft.ownerStakeholderId);
  const brands = env.db.brands.filter((b) => env.brandIds.includes(b.id));

  const toggleDestination = (id: string, on: boolean) =>
    change({ destinationIds: on ? [...draft.destinationIds, id] : draft.destinationIds.filter((d) => d !== id) });

  const save = () => {
    const found = validateAudienceDraft(draft, env.audiences.records, env.edb);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    customerActions(env).saveAudience(draft);
    toast.success(`${draft.name.trim()} saved`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{draft.id ? "Edit audience" : "New audience"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <ErrorSummary errors={errors} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="audience-name" label="Name" error={errors.name}>
              <Input id="audience-name" value={draft.name} onChange={(e) => change({ name: e.target.value })} />
            </Field>
            <PickList
              label="Brand"
              value={draft.brandId}
              error={errors.brandId}
              hint="Consent and persona are read for this brand."
              options={brands.map((b) => ({ value: b.id, label: b.name }))}
              onChange={(brandId) => change({ brandId })}
            />
            <PickList
              label="Owner"
              value={draft.ownerStakeholderId}
              error={errors.ownerStakeholderId}
              options={owners.map((s) => ({ value: s.id, label: s.name }))}
              onChange={(ownerStakeholderId) => change({ ownerStakeholderId })}
            />
            <PickList
              label="Refresh schedule"
              value={draft.refreshSchedule}
              error={errors.refreshSchedule}
              options={REFRESH_SCHEDULES.map((value) => ({ value, label: value }))}
              onChange={(value) => change({ refreshSchedule: value as AudienceDraft["refreshSchedule"] })}
            />
          </div>

          <Field label="Destinations" error={errors.destinationIds} hint="Rows are gated on the consent channel shown beside each.">
            <div className="grid gap-1.5 sm:grid-cols-2">
              {env.destinations.map((d) => (
                <label key={d.id} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={draft.destinationIds.includes(d.id)} aria-label={d.name} onCheckedChange={(on) => toggleDestination(d.id, on === true)} />
                  {d.name}
                  <span className="text-xs text-muted-foreground">{destinationChannel(d)}</span>
                </label>
              ))}
            </div>
          </Field>

          <Field label="Rule" error={errors.rule}>
            <RuleEditor rule={draft.rule} brandId={draft.brandId} source={source} onChange={(rule) => change({ rule })} />
          </Field>

          <div
            aria-live="polite"
            data-testid="live-count"
            className={cn("rounded-md border p-2.5 text-sm", !check.allowed && "border-destructive/30 bg-destructive/5")}
          >
            <span className="font-medium tabular-nums">{plural(count, "matching profile")}</span>
            <span className={cn("ml-2 text-xs", check.allowed ? "text-muted-foreground" : "text-destructive")}>
              {check.allowed ? `Minimum size is ${env.minimum}.` : `Below the minimum of ${env.minimum}. It can be saved but not activated.`}
            </span>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save audience</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
