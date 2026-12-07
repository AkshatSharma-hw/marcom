/**
 * FR-X7.02. Source and target fields with type checks. Saving raises a change
 * request (FR-X7.05), so the table of live rows here moves only on approval.
 */

import { useState } from "react";
import { ArrowRight, Cable, Plus, Trash2 } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ErrorSummary, Field } from "@/components/programs/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import type { Connector } from "@/data/enterprise/customerData";
import {
  TYPE_RULE, mappingIssues, nextMappingRowId, openChangeOf,
  type ChangeRequest, type ConnectorMapping, type DraftErrors, type FieldDef, type MappingRow,
} from "@/data/enterprise/integrations";
import { fmtStamp } from "@/lib/format";
import { ConnectorPicker } from "./shared";
import type { IntegrationsEnv } from "./useIntegrationsEnv";

function FieldSelect(props: {
  label: string;
  fields: readonly FieldDef[];
  value: string;
  disabled: boolean;
  onChange: (name: string) => void;
}) {
  return (
    <Select value={props.value} onValueChange={props.onChange} disabled={props.disabled}>
      <SelectTrigger className="h-8 w-52" aria-label={props.label}><SelectValue placeholder="Choose a field" /></SelectTrigger>
      <SelectContent>
        {props.fields.map((f) => <SelectItem key={f.name} value={f.name}>{f.name}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

const typeOf = (fields: readonly FieldDef[], name: string) => fields.find((f) => f.name === name)?.type ?? "";

function MappingEditor(props: {
  env: IntegrationsEnv;
  connector: Connector;
  mapping: ConnectorMapping;
  open?: ChangeRequest;
  onOpenTab: (tab: string) => void;
}) {
  const { env, connector, mapping, open, onOpenTab } = props;
  const [rows, setRows] = useState<MappingRow[]>(mapping.rows);
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<DraftErrors>({});
  const locked = !env.canRaise || Boolean(open);
  const issues = mappingIssues(rows, mapping);
  const change = (id: string, patch: Partial<MappingRow>) =>
    setRows((list) => list.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const wholeIssues = issues.filter((i) => i.rowId === "");

  const save = () => setErrors(env.write.raise(connector, { reason, proposed: { kind: "Mapping", rows } }));

  return (
    <div className="space-y-3">
      <ErrorSummary errors={errors} />
      <p className="text-xs text-muted-foreground">
        Live version {mapping.version}, deployed {fmtStamp(mapping.deployedAt)} UTC. Natural key: {mapping.naturalKeyField}. {TYPE_RULE}
      </p>
      {open && (
        <div data-testid="open-mapping-change" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/30 bg-warning/5 p-3 text-sm">
          <span>{open.id} is waiting on {env.personName(connector.ownerStakeholderId)}. The live mapping below stays in force until it is approved.</span>
          <Button size="sm" variant="outline" onClick={() => onOpenTab("changes")}>Open change control</Button>
        </div>
      )}
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Source field</TableHead>
              <TableHead>Type</TableHead>
              <TableHead aria-hidden="true" />
              <TableHead>Target field</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Check</TableHead>
              {!locked && <TableHead><span className="sr-only">Remove</span></TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, index) => {
              const issue = issues.find((i) => i.rowId === row.id);
              return (
                <TableRow key={row.id} data-testid="mapping-row" data-row-id={row.id}>
                  <TableCell>
                    <FieldSelect label={`Source field ${index + 1}`} fields={mapping.sourceFields} value={row.sourceField} disabled={locked} onChange={(sourceField) => change(row.id, { sourceField })} />
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {typeOf(mapping.sourceFields, row.sourceField)}
                    {row.sourceField === mapping.naturalKeyField && <Badge variant="outline" className="ml-1 font-sans font-normal">Natural key</Badge>}
                  </TableCell>
                  <TableCell><ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" /></TableCell>
                  <TableCell>
                    <FieldSelect label={`Target field ${index + 1}`} fields={mapping.targetFields} value={row.targetField} disabled={locked} onChange={(targetField) => change(row.id, { targetField })} />
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">{typeOf(mapping.targetFields, row.targetField)}</TableCell>
                  <TableCell className="text-xs">
                    {issue
                      ? <span data-testid="mapping-issue" className="text-destructive">{issue.message}</span>
                      : <span className="text-success">Types match</span>}
                  </TableCell>
                  {!locked && (
                    <TableCell>
                      <Button size="sm" variant="ghost" aria-label={`Remove row ${index + 1}`} onClick={() => setRows((list) => list.filter((r) => r.id !== row.id))}>
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      {wholeIssues.map((i) => <p key={i.message} className="text-xs text-destructive">{i.message}</p>)}

      {!env.canRaise && <p className="text-xs text-muted-foreground">Only a Platform Admin or a system owner can propose a mapping change.</p>}
      {!locked && (
        <>
          <Button size="sm" variant="outline" onClick={() => setRows((list) => [...list, { id: nextMappingRowId(list), sourceField: "", targetField: "" }])}>
            <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Add field
          </Button>
          <Field id="mapping-reason" label="Reason for the change" error={errors.reason}>
            <Textarea id="mapping-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={save}>Save and request approval</Button>
            <span className="text-xs text-muted-foreground">
              {connector.ownerStakeholderId === ""
                ? "This connector has no owner to approve a change."
                : `${env.personName(connector.ownerStakeholderId)} approves as system owner. Nothing deploys before that.`}
            </span>
          </div>
        </>
      )}
    </div>
  );
}

export function MappingTab(props: {
  env: IntegrationsEnv;
  connector?: Connector;
  onPick: (connectorId: string) => void;
  onOpenTab: (tab: string) => void;
}) {
  const { env, connector, onPick, onOpenTab } = props;
  if (!connector) {
    return <EmptyState icon={Cable} title="No connector in this scope. A mapping links a connector's source and target fields." action={{ label: "Open the registry", onClick: () => onOpenTab("registry") }} />;
  }
  const mapping = env.mappingOf(connector.id);
  const open = openChangeOf(connector.id, "Mapping", env.changes.records);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <ConnectorPicker connectors={env.scoped} value={connector.id} onChange={onPick} />
        <span className="text-muted-foreground">{connector.source} to {connector.target}</span>
      </div>
      <MappingEditor
        key={`${connector.id}-${mapping.version}-${open?.id ?? "none"}`}
        env={env}
        connector={connector}
        mapping={mapping}
        open={open}
        onOpenTab={onOpenTab}
      />
    </div>
  );
}
