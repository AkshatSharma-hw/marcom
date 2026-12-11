/** The last step of a role records the date its starter arrives. */

import { useState } from "react";
import { toast } from "sonner";

import { Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { advancePatch, startDateError, type OpenRole } from "@/data/enterprise/people";
import type { PeopleEnv } from "./usePeopleEnv";

export function StartDateDialog({ env, role, onClose }: { env: PeopleEnv; role: OpenRole; onClose: () => void }) {
  const [date, setDate] = useState("");
  const [error, setError] = useState<string | undefined>();

  const save = () => {
    const found = startDateError(role, date);
    setError(found);
    if (found) return;
    const patch = advancePatch(role, date);
    env.roles.updateIn(role.id, patch);
    env.tellHiringMove(role, { ...role, ...patch });
    toast.success(`Start date set for ${role.title}`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Set the start date</DialogTitle>
          <DialogDescription>{role.title}</DialogDescription>
        </DialogHeader>
        <Field id="people-start-date" label="Start date" error={error}>
          <Input id="people-start-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save start date</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
