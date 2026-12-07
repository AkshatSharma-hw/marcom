/** FR-X5.01. An agency's record. Contract and major-partner status stay with their holders. */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { businessModelOf } from "@/data/enterprise";
import {
  AGENCY_MANAGER_ROLE, AGENCY_STATUSES, MAJOR_PARTNER_ROLE, MAJOR_PARTNER_ROLES, canChangeStatus, canEditContract, draftFromAgency,
  servicesForModel, validateAgencyDraft,
  type AgencyDraft, type AgencyRecord, type AgencyService,
} from "@/data/enterprise/agencies";
import type { DraftErrors } from "@/data/enterprise/programs";
import { LockedPick } from "./shared";
import type { AgenciesEnv } from "./useAgenciesEnv";

export function AgencyRecordDialog({ env, record, onClose }: { env: AgenciesEnv; record: AgencyRecord; onClose: () => void }) {
  const [draft, setDraft] = useState<AgencyDraft>(() => draftFromAgency(record));
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<AgencyDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const modelOf = (brandId: string) => businessModelOf(brandId, env.edb);

  const owners = env.db.stakeholders.filter(
    (s) => !s.agencyId && (s.role === AGENCY_MANAGER_ROLE || s.role === MAJOR_PARTNER_ROLE || s.id === draft.ownerStakeholderId),
  );
  const contractEditable = canEditContract(env.role);
  const statusEditable = canChangeStatus(record, env.role);

  const lineOf = (brandId: string) => draft.scope.find((l) => l.brandId === brandId);
  const toggleBrand = (brandId: string, on: boolean) =>
    change({ scope: on ? [...draft.scope, { brandId, services: [] }] : draft.scope.filter((l) => l.brandId !== brandId) });
  const toggleService = (brandId: string, service: AgencyService, on: boolean) =>
    change({
      scope: draft.scope.map((l) =>
        l.brandId !== brandId ? l : { ...l, services: on ? [...l.services, service] : l.services.filter((s) => s !== service) }),
    });

  const save = () => {
    const found = validateAgencyDraft(draft, modelOf);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    env.saveRecord(record, draft);
    toast.success(`${draft.name.trim()} saved.`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{record.name}</DialogTitle>
          <DialogDescription>The agency's contract, scope, fee terms and dates.</DialogDescription>
        </DialogHeader>
        <ErrorSummary errors={errors} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="agency-name" label="Name" error={errors.name}>
            <Input id="agency-name" value={draft.name} onChange={(e) => change({ name: e.target.value })} />
          </Field>
          <LockedPick
            id="agency-owner" label="Owner" value={draft.ownerStakeholderId} error={errors.ownerStakeholderId}
            options={owners.map((s) => ({ value: s.id, label: `${s.name}, ${s.role}` }))}
            onChange={(ownerStakeholderId) => change({ ownerStakeholderId })}
          />
          <Field
            id="agency-contract" label="Contract reference"
            hint={contractEditable ? "An agency without one cannot receive new campaign tasks." : "Procurement holds this field: the Executive role, with the CMO entering it on this page."}
          >
            <Input id="agency-contract" value={draft.contractReference} disabled={!contractEditable} onChange={(e) => change({ contractReference: e.target.value })} />
          </Field>
          <LockedPick
            id="agency-status" label="Status" value={draft.status} disabled={!statusEditable}
            hint={statusEditable ? undefined : "This is a major partner, so its status is the CMO's decision."}
            options={AGENCY_STATUSES.map((s) => ({ value: s, label: s }))}
            onChange={(status) => change({ status: status as AgencyDraft["status"] })}
          />
          <Field id="agency-renewal" label="Renewal date">
            <Input id="agency-renewal" type="date" value={draft.renewalDate} onChange={(e) => change({ renewalDate: e.target.value })} />
          </Field>
          <Field id="agency-exit" label="Exit date" error={errors.exitDate}>
            <Input id="agency-exit" type="date" value={draft.exitDate} onChange={(e) => change({ exitDate: e.target.value })} />
          </Field>
          <div className="sm:col-span-2">
            <Field id="agency-fees" label="Fee terms" error={errors.feeTerms}>
              <Textarea id="agency-fees" rows={2} value={draft.feeTerms} onChange={(e) => change({ feeTerms: e.target.value })} />
            </Field>
          </div>
          <div className="flex items-center gap-2 sm:col-span-2">
            <Checkbox
              id="agency-major" checked={draft.majorPartner} disabled={!MAJOR_PARTNER_ROLES.includes(env.role)}
              onCheckedChange={(on) => change({ majorPartner: on === true })}
            />
            <Label htmlFor="agency-major">Major partner: the CMO decides its status</Label>
          </div>
        </div>
        <Field label="Scope by brand" error={errors.scope} hint="B2B brands take ABM, events and content. B2C brands take media, creators and retail.">
          <div className="space-y-2 rounded-md border p-3">
            {env.db.brands.map((brand) => {
              const line = lineOf(brand.id);
              return (
                <div key={brand.id} className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id={`agency-brand-${brand.id}`} checked={line !== undefined}
                      onCheckedChange={(on) => toggleBrand(brand.id, on === true)}
                    />
                    <Label htmlFor={`agency-brand-${brand.id}`}>{brand.name}</Label>
                    <span className="text-xs text-muted-foreground">{modelOf(brand.id)}</span>
                  </div>
                  {line && (
                    <div className="flex flex-wrap gap-3 pl-6">
                      {servicesForModel(modelOf(brand.id)).map((service) => (
                        <div key={service} className="flex items-center gap-1.5">
                          <Checkbox
                            id={`agency-service-${brand.id}-${service}`} checked={line.services.includes(service)}
                            onCheckedChange={(on) => toggleService(brand.id, service, on === true)}
                          />
                          <Label htmlFor={`agency-service-${brand.id}-${service}`} className="font-normal">{service}</Label>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save record</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
