/**
 * FR-6.2.01. Content types with their fields, references and validation rules.
 * Types are shared, so usage counts every brand's entries whatever the scope.
 */

import { useState } from "react";
import { Boxes, Plus } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DataList, type Column } from "@/components/programs/DataList";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import {
  WEB_DEVELOPER_ROLE, consumerOnly, deprecateFieldPatch, fieldUsage, type ContentField, type ContentTypeDef,
} from "@/data/enterprise/dxp";
import { fmtDateShort, plural } from "@/lib/format";

import { FieldDeleteDialog, FieldDialog, TypeDialog } from "./ModelDialogs";
import type { DxpEnv } from "./useDxpEnv";

interface TypeRow {
  id: string;
  type: ContentTypeDef;
  entries: number;
}

interface FieldRow {
  id: string;
  target: ContentField;
  used: number;
}

function rulesText(target: ContentField, nameOf: (typeId: string) => string): string {
  const rules = [
    target.required ? "Required" : "Optional",
    ...(target.maxLength > 0 ? [`max ${target.maxLength} characters`] : []),
    ...(target.kind === "URL" ? ["must be a web address"] : []),
    ...(target.kind === "Date" ? ["must be a date"] : []),
    ...(target.kind === "Reference" ? [`points at ${nameOf(target.referenceTypeId)}`] : []),
    ...(target.personalised ? ["block per persona"] : []),
  ];
  return rules.join(", ");
}

export function ModelsTab({ env }: { env: DxpEnv }) {
  const [typeId, setTypeId] = useState(env.types.records[0]?.id ?? "");
  const [addingType, setAddingType] = useState(false);
  const [fieldDialog, setFieldDialog] = useState<{ editing?: ContentField } | null>(null);
  const [deleting, setDeleting] = useState<ContentField | null>(null);

  const selected = env.types.records.find((t) => t.id === typeId);
  const nameOf = (id: string) => env.typeOf(id)?.name ?? id;
  const entries = env.entries.records;

  const typeRows = env.types.records.map((type): TypeRow => ({
    id: type.id,
    type,
    entries: entries.filter((e) => e.typeId === type.id).length,
  }));

  /* DXP-005: a consumer-only company reads each type by its consumer name, with no B2B column. */
  const consumer = consumerOnly(env.companyModels);
  const typeName = (type: TypeRow["type"]) => (consumer ? type.readsAs.B2C : type.name);
  const allTypeColumns: Column<TypeRow>[] = [
    {
      key: "name",
      label: "Content type",
      sort: (r) => typeName(r.type),
      csv: (r) => typeName(r.type),
      cell: (r) => (
        <button type="button" className="text-left font-medium text-info hover:underline" aria-pressed={r.id === typeId} onClick={() => setTypeId(r.id)}>
          {typeName(r.type)}
        </button>
      ),
    },
    { key: "b2b", label: "Reads as for B2B", sort: (r) => r.type.readsAs.B2B, csv: (r) => r.type.readsAs.B2B, cell: (r) => r.type.readsAs.B2B },
    { key: "b2c", label: "Reads as for B2C", sort: (r) => r.type.readsAs.B2C, csv: (r) => r.type.readsAs.B2C, cell: (r) => r.type.readsAs.B2C },
    { key: "fields", label: "Fields", right: true, sort: (r) => r.type.fields.length, csv: (r) => r.type.fields.length, cell: (r) => r.type.fields.length },
    { key: "entries", label: "Entries, all brands", right: true, sort: (r) => r.entries, csv: (r) => r.entries, cell: (r) => r.entries },
    { key: "version", label: "Version", right: true, sort: (r) => r.type.version, csv: (r) => r.type.version, cell: (r) => `v${r.type.version}` },
    { key: "updated", label: "Updated", sort: (r) => r.type.updatedOn, csv: (r) => r.type.updatedOn, cell: (r) => fmtDateShort(r.type.updatedOn) },
  ];
  const typeColumns = consumer ? allTypeColumns.filter((c) => c.key !== "b2b" && c.key !== "b2c") : allTypeColumns;

  const fieldRows = (selected?.fields ?? []).map((target): FieldRow => ({
    id: target.key,
    target,
    used: selected ? fieldUsage(entries, selected.id, target.key).length : 0,
  }));

  const setDeprecated = (target: ContentField, deprecated: boolean) => {
    if (!selected) return;
    env.types.updateIn(selected.id, deprecateFieldPatch(selected, target.key, deprecated));
    toast.success(deprecated ? `${target.label} deprecated. Entries keep their values.` : `${target.label} restored`);
  };

  const fieldColumns: Column<FieldRow>[] = [
    { key: "label", label: "Field", sort: (r) => r.target.label, csv: (r) => r.target.label, cell: (r) => <span className="font-medium">{r.target.label}</span> },
    { key: "key", label: "Key", sort: (r) => r.id, csv: (r) => r.id, cell: (r) => <code className="text-xs">{r.id}</code> },
    { key: "kind", label: "Kind", sort: (r) => r.target.kind, csv: (r) => r.target.kind, cell: (r) => r.target.kind },
    { key: "rules", label: "Validation and references", csv: (r) => rulesText(r.target, nameOf), cell: (r) => rulesText(r.target, nameOf) },
    { key: "used", label: "Used by", right: true, sort: (r) => r.used, csv: (r) => r.used, cell: (r) => plural(r.used, "entry", "entries") },
    {
      key: "status",
      label: "Status",
      sort: (r) => (r.target.deprecated ? 1 : 0),
      csv: (r) => (r.target.deprecated ? "Deprecated" : "Active"),
      cell: (r) => (r.target.deprecated ? <StatusBadge status="Retired">Deprecated</StatusBadge> : <Badge variant="outline" className="font-normal">In the model</Badge>),
    },
    ...(env.canModel
      ? [{
          key: "actions",
          label: "Actions",
          cell: (r: FieldRow) =>
            r.target.system ? (
              <span className="text-xs text-muted-foreground">Entry title, fixed</span>
            ) : (
              <div className="flex flex-wrap gap-1">
                <Button variant="ghost" size="sm" className="h-7" aria-label={`Edit ${r.target.label}`} onClick={() => setFieldDialog({ editing: r.target })}>Edit</Button>
                <Button variant="ghost" size="sm" className="h-7" aria-label={`${r.target.deprecated ? "Restore" : "Deprecate"} ${r.target.label}`} onClick={() => setDeprecated(r.target, !r.target.deprecated)}>
                  {r.target.deprecated ? "Restore" : "Deprecate"}
                </Button>
                <Button variant="ghost" size="sm" className="h-7" aria-label={`Delete ${r.target.label}`} onClick={() => setDeleting(r.target)}>Delete</Button>
              </div>
            ),
        }]
      : []),
  ];

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        Content types are shared by every brand. Entries and domains belong to one brand.
        {env.canModel ? "" : ` Read only: the ${WEB_DEVELOPER_ROLE} holds the web developer role and edits content models.`}
      </p>

      <DataList
        id="dxp-types"
        rows={typeRows}
        columns={typeColumns}
        text={(r) => `${r.type.name} ${r.type.readsAs.B2B} ${r.type.readsAs.B2C}`}
        empty={<EmptyState icon={Boxes} title="Content types define the fields every entry fills in." action={env.canModel ? { label: "New content type", onClick: () => setAddingType(true) } : undefined} />}
        actions={env.canModel ? (
          <Button size="sm" onClick={() => setAddingType(true)}>
            <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New content type
          </Button>
        ) : undefined}
      />

      {selected && (
        <Card>
          <CardHeading
            title={<>{selected.name} fields</>}
            description={
              <>
                {selected.description} A field in use cannot be deleted, but it can be deprecated.
              </>
            }
            className="pb-2"
          />
          <CardContent>
            <DataList
              key={selected.id}
              id="dxp-fields"
              rows={fieldRows}
              columns={fieldColumns}
              text={(r) => `${r.target.label} ${r.id} ${r.target.kind}`}
              statusOf={(r) => r.target.kind}
              statusLabel="kinds"
              empty={<EmptyState icon={Boxes} title="Fields are what an entry of this type fills in." action={env.canModel ? { label: "Add field", onClick: () => setFieldDialog({}) } : undefined} />}
              actions={env.canModel ? (
                <Button size="sm" variant="outline" onClick={() => setFieldDialog({})}>
                  <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Add field
                </Button>
              ) : undefined}
            />
          </CardContent>
        </Card>
      )}

      {addingType && <TypeDialog env={env} onClose={() => setAddingType(false)} onCreated={setTypeId} />}
      {fieldDialog && selected && <FieldDialog env={env} type={selected} editing={fieldDialog.editing} onClose={() => setFieldDialog(null)} />}
      {deleting && selected && (
        <FieldDeleteDialog
          env={env}
          type={selected}
          target={deleting}
          onClose={() => setDeleting(null)}
          onDeprecate={() => { setDeprecated(deleting, true); setDeleting(null); }}
        />
      )}
    </div>
  );
}
