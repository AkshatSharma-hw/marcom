/** The talent lead records each person's level in one skill on one brand. */

import { useState } from "react";
import { toast } from "sonner";

import { PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LEVELS, levelLabel, type CapabilityView } from "@/data/enterprise/people";
import type { PeopleEnv } from "./usePeopleEnv";

const OPTIONS = [0, ...LEVELS].map((level) => ({ value: String(level), label: levelLabel(level) }));

export function LevelsDialog({ env, view, onClose }: { env: PeopleEnv; view: CapabilityView; onClose: () => void }) {
  const team = env.reachable.filter((p) => p.brandIds.includes(view.brandId));
  const recordOf = (personId: string) =>
    env.personSkills.records.find((s) => s.personId === personId && s.brandId === view.brandId && s.skillId === view.skillId);
  const [levels, setLevels] = useState<Record<string, string>>(() =>
    Object.fromEntries(team.map((p) => [p.id, String(recordOf(p.id)?.level ?? 0)])),
  );

  const save = () => {
    for (const person of team) {
      const level = Number(levels[person.id]);
      const record = recordOf(person.id);
      if ((record?.level ?? 0) === level) continue;
      if (record) env.personSkills.updateIn(record.id, { level });
      else {
        env.personSkills.createIn({
          id: `PSK-${person.id}-${view.brandId}-${view.skillId}`,
          personId: person.id, brandId: view.brandId, skillId: view.skillId, level,
        });
      }
    }
    toast.success(`Levels saved for ${view.skill.name}`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit levels for {view.skill.name}</DialogTitle>
          <DialogDescription>{env.brandName(view.brandId)}. Level 0 means the person does not hold this skill here.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {team.map((person) => (
            <PickList
              key={person.id}
              label={person.name}
              value={levels[person.id]}
              onChange={(value) => setLevels((l) => ({ ...l, [person.id]: value }))}
              options={OPTIONS}
            />
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save levels</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
