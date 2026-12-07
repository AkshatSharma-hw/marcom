/** SC-06. The business-model tag, the role type and the owner on the shared profile. */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { hasErrors, type DraftErrors } from "@/data/enterprise/automation";
import type { PersonaRoleType } from "@/data/enterprise/brandMarket";
import {
  draftFromProfile, roleTypesFor, validateProfileDraft, type PersonaView, type ProfileDraft,
} from "@/data/enterprise/personas";
import type { PersonasEnv } from "./usePersonasEnv";

export function ProfileDialog(props: { env: PersonasEnv; view: PersonaView; onClose: () => void }) {
  const { env, view, onClose } = props;
  const [draft, setDraft] = useState<ProfileDraft>(() => draftFromProfile(view.profile));
  const [errors, setErrors] = useState<DraftErrors>({});

  const save = () => {
    const found = validateProfileDraft(draft);
    setErrors(found);
    if (hasErrors(found)) return;
    env.profiles.updateIn(view.id, {
      businessModel: draft.businessModel,
      roleType: draft.roleType as PersonaRoleType,
      ownerStakeholderId: draft.ownerStakeholderId,
    });
    toast.success(`${view.persona.name} updated`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit profile</DialogTitle>
          <DialogDescription>{view.persona.name} is defined once. These fields apply on every brand that uses it.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <PickList
            label="Business model"
            value={draft.businessModel}
            onChange={(value) => setDraft({ ...draft, businessModel: value as ProfileDraft["businessModel"], roleType: "" })}
            options={[{ value: "B2B", label: "B2B" }, { value: "B2C", label: "B2C" }]}
          />
          <PickList
            label="Role type"
            value={draft.roleType}
            onChange={(value) => setDraft({ ...draft, roleType: value })}
            options={roleTypesFor(draft.businessModel).map((r) => ({ value: r, label: r }))}
            error={errors.roleType}
          />
          <PickList
            label="Persona owner"
            value={draft.ownerStakeholderId}
            onChange={(value) => setDraft({ ...draft, ownerStakeholderId: value })}
            options={env.db.stakeholders.map((s) => ({ value: s.id, label: `${s.name}, ${s.role}` }))}
            error={errors.ownerStakeholderId}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save profile</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
