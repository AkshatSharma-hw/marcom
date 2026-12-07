/** Raise or edit a role. With no linked gap, the hiring manager's own justification is required. */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  DISCIPLINES, businessUnitOfBrand, canRaiseRole, draftFromRole, emptyRoleDraft, hiringManagers, linkableGaps, roleFromDraft, roleRaisedNotice, skillsForModel,
  validateRoleDraft, type OpenRole, type RoleDraft,
} from "@/data/enterprise/people";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { useRole } from "@/lib/rbac";
import { useCollection } from "@/store/DataStore";
import type { DraftErrors } from "@/data/enterprise/programs";
import type { PeopleEnv } from "./usePeopleEnv";

const NO_GAP = "none";

export function RoleDialog({ env, role, onClose }: { env: PeopleEnv; role: OpenRole | null; onClose: () => void }) {
  const { actor, allViews, seed } = env;
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const { currentUser } = useRole();
  const brands = env.db.brands.filter((b) => env.brandIds.includes(b.id) && canRaiseRole(actor, b.id));
  const [draft, setDraft] = useState<RoleDraft>(() => {
    if (role) return draftFromRole(role);
    const brandId = brands[0]?.id ?? "";
    const managers = hiringManagers(seed.people, brandId);
    /* PEOPLE-004: a Brand Manager off the roster raises for the brand's head of brand, who manages the brand teams. */
    const head = actor.role === "Brand Manager" ? managers.find((p) => p.appRole === "Brand Manager") : undefined;
    const manager = managers.find((p) => p.id === actor.personId) ?? head ?? managers[0];
    return emptyRoleDraft(brandId, manager?.id ?? "");
  });
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<RoleDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const managers = hiringManagers(seed.people, draft.brandId);
  const gaps = linkableGaps(allViews, draft.brandId);
  const ctx = { views: allViews, people: seed.people, actorId: actor.personId, previous: role ?? undefined };
  const isManager = actor.personId === draft.hiringManagerId;
  const managerName = env.personName(draft.hiringManagerId);
  const disciplines = new Set(skillsForModel(env.modelOf(draft.brandId)).map((s) => s.disciplineId));

  const save = () => {
    const found = validateRoleDraft(draft, ctx);
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    const drafted = roleFromDraft(draft, ctx);
    /* PEOPLE-004: a new role sits in its brand's business unit, so the raiser's own brand scope holds it. */
    const unit = businessUnitOfBrand(draft.brandId, env.db);
    const record = role || !unit ? drafted : { ...drafted, businessUnitId: unit };
    if (role) {
      env.roles.updateIn(role.id, record);
      toast.success(`${record.title} saved`);
      onClose();
      return;
    }
    const id = env.roles.createIn(record, "ROL-");
    /* A refused write says so once, and the dialog keeps what was typed. */
    if (!id) return;
    const notice = roleRaisedNotice({
      roleId: id, title: record.title, brandName: env.brandName(record.brandId), hiringManagerId: record.hiringManagerId,
      actorId: actor.personId, actorName: currentUser.name, justified: Boolean(record.justifiedById),
    });
    if (notice) notifications.createIn(notice);
    toast.success(
      record.hiringManagerId && record.hiringManagerId !== actor.personId
        ? `${record.title} raised. Waiting on ${managerName} (hiring manager).`
        : `${record.title} raised.`,
    );
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{role ? "Edit role" : "Raise a role"}</DialogTitle>
          <DialogDescription>Link the gap this role is raised against. With no linked gap, the hiring manager must justify it.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <ErrorSummary errors={errors} />
          <Field id="people-role-title" label="Role title" error={errors.title}>
            <Input id="people-role-title" value={draft.title} onChange={(e) => change({ title: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <PickList
              id="people-role-brand"
              label="Brand"
              value={draft.brandId}
              onChange={(brandId) => change({ brandId, gapId: "", disciplineId: "", hiringManagerId: hiringManagers(seed.people, brandId)[0]?.id ?? "" })}
              options={(role ? env.db.brands.filter((b) => b.id === role.brandId) : brands).map((b) => ({ value: b.id, label: b.name }))}
              error={errors.brandId}
            />
            <PickList
              id="people-role-manager"
              label="Hiring manager"
              value={draft.hiringManagerId}
              onChange={(hiringManagerId) => change({ hiringManagerId })}
              options={managers.map((p) => ({ value: p.id, label: p.name }))}
              error={errors.hiringManagerId}
            />
          </div>
          <PickList
            id="people-role-gap"
            label="Linked gap"
            value={draft.gapId || NO_GAP}
            onChange={(value) => change({ gapId: value === NO_GAP ? "" : value })}
            options={[
              { value: NO_GAP, label: "No linked gap" },
              ...gaps.map((v) => ({ value: v.id, label: `${v.skill.name}, ${v.gap} below target` })),
            ]}
            error={errors.gapId}
          />
          {!draft.gapId && (
            <>
              <PickList
                id="people-role-discipline"
                label="Discipline"
                value={draft.disciplineId}
                onChange={(disciplineId) => change({ disciplineId })}
                options={DISCIPLINES.filter((d) => disciplines.has(d.id)).map((d) => ({ value: d.id, label: d.name }))}
                error={errors.disciplineId}
              />
              <Field
                id="people-role-justification"
                label="Hiring manager's justification"
                error={errors.justification}
                hint={isManager ? undefined : `Only ${managerName} can write this. Link a gap, or ask ${managerName} to raise the role.`}
              >
                <Textarea
                  id="people-role-justification"
                  value={draft.justification}
                  disabled={!isManager}
                  onChange={(e) => change({ justification: e.target.value })}
                />
              </Field>
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save role</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
