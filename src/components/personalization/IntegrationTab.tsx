/** The web developer's view: where each published rule lands. No decision service exists. */

import { useState } from "react";
import { Plug } from "lucide-react";
import { toast } from "sonner";

import { Panel } from "@/components/customers/shared";
import { SimulatedLabel } from "@/components/guardrails/shared";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { DataList, type Column } from "@/components/programs/DataList";
import { Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  decisionEndpoint, decisionPayload, validatePlacement, type DecisionRule,
} from "@/data/enterprise/personalization";
import type { PersonalizationEnv } from "./usePersonalizationEnv";

function PlacementDialog(props: { env: PersonalizationEnv; rule: DecisionRule; onClose: () => void }) {
  const { env, rule, onClose } = props;
  const [value, setValue] = useState(rule.placementId);
  const [error, setError] = useState<string>();
  const save = () => {
    const problem = validatePlacement(value, rule, env.rules.records);
    setError(problem);
    if (problem) return;
    env.rules.updateIn(rule.id, { placementId: value.trim() });
    toast.success(`${rule.name} now lands on ${value.trim()}`);
    onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Placement for {rule.name}</DialogTitle>
          <DialogDescription>The slot on the page this rule fills.</DialogDescription>
        </DialogHeader>
        <Field id="placement-id" label="Placement id" error={error}>
          <Input id="placement-id" value={value} onChange={(e) => setValue(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save placement</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function IntegrationTab({ env }: { env: PersonalizationEnv }) {
  const [editing, setEditing] = useState<DecisionRule | null>(null);
  const [picked, setPicked] = useState("");
  const rules = env.scopedRules.filter((r) => r.status === "Published");
  const shown = rules.find((r) => r.id === picked) ?? rules[0];

  const columns: Column<DecisionRule>[] = [
    { key: "rule", label: "Decision rule", cell: (r) => r.name, sort: (r) => r.name, csv: (r) => r.name },
    { key: "surface", label: "Surface", cell: (r) => r.surface, sort: (r) => r.surface, csv: (r) => r.surface },
    {
      key: "placement", label: "Placement",
      cell: (r) => r.placementId || <span className="text-xs text-muted-foreground">Not placed</span>,
      sort: (r) => r.placementId, csv: (r) => r.placementId,
    },
    {
      key: "endpoint", label: "Endpoint",
      cell: (r) => (r.placementId ? <code className="text-xs">{decisionEndpoint(r.placementId)}</code> : ""),
      csv: (r) => (r.placementId ? decisionEndpoint(r.placementId) : ""),
    },
    {
      key: "actions", label: "Actions",
      cell: (r) => (
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant={r.id === shown?.id ? "secondary" : "outline"} onClick={() => setPicked(r.id)} aria-label={`Show payload for ${r.name}`}>Payload</Button>
          {env.canIntegrate && (
            <Button size="sm" variant="outline" onClick={() => setEditing(r)} aria-label={`Set placement for ${r.name}`}>Set placement</Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <DataList
        id="personalization-integration"
        rows={rules}
        columns={columns}
        text={(r) => `${r.name} ${r.placementId}`}
        empty={<EmptyState icon={Plug} title="Published rules appear here for the web developer to place." />}
      />
      {shown && (
        <Panel title={`Decision payload: ${shown.name}`} note="What a page would read. It carries content only, nothing about the person." action={<SimulatedLabel>Simulated, no decision service exists</SimulatedLabel>}>
          <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs" data-testid="decision-payload">{decisionPayload(shown, env.ctx)}</pre>
        </Panel>
      )}
      {editing && <PlacementDialog key={editing.id} env={env} rule={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
