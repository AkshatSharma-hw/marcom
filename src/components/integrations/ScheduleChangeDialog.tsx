/** FR-X7.05. Proposes a schedule. The live schedule moves only when this is approved. */

import { useState } from "react";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { SCHEDULE_OPTIONS, type DraftErrors } from "@/data/enterprise/integrations";
import type { IntegrationsEnv } from "./useIntegrationsEnv";

export function ScheduleChangeDialog(props: { env: IntegrationsEnv; connectorId: string; onClose: () => void }) {
  const { env, onClose } = props;
  const [connectorId, setConnectorId] = useState(props.connectorId);
  const [schedule, setSchedule] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<DraftErrors>({});
  const connector = env.scoped.find((c) => c.id === connectorId);

  const save = () => {
    if (!connector) {
      setErrors({ connector: "Choose a connector." });
      return;
    }
    const found = env.write.raise(connector, { reason, proposed: { kind: "Schedule", schedule } });
    setErrors(found);
    if (Object.values(found).every((e) => !e)) onClose();
  };

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Propose a schedule change</DialogTitle>
          <DialogDescription>
            {connector && connector.ownerStakeholderId !== ""
              ? `${env.personName(connector.ownerStakeholderId)} approves this as system owner. Until then ${connector.name} keeps its live schedule, ${connector.schedule}.`
              : "The connector's system owner approves this. Until then the live schedule stays as it is."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <PickList
            id="change-connector"
            label="Connector"
            value={connectorId}
            onChange={setConnectorId}
            options={env.scoped.map((c) => ({ value: c.id, label: c.name }))}
            error={errors.connector}
          />
          <PickList
            id="change-schedule"
            label="New schedule"
            value={schedule}
            onChange={setSchedule}
            options={SCHEDULE_OPTIONS.map((s) => ({ value: s, label: s }))}
            error={errors.schedule}
          />
          <Field id="change-reason" label="Reason for the change" error={errors.reason}>
            <Textarea id="change-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Request approval</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
