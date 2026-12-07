/** FR-2.2.04. AND and OR groups of field conditions. It holds no state of its own. */

import { Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AUDIENCE_FIELDS, OPERATORS, fieldOptions, fieldsForBrand, newCondition,
  type AudienceCondition, type AudienceFieldKey, type AudienceGroup, type AudienceRule, type FieldOptionSource,
  type Operator, type RuleJoin,
} from "@/data/enterprise/customers";

function JoinPicker(props: { label: string; value: RuleJoin; onChange: (join: RuleJoin) => void }) {
  return (
    <Select value={props.value} onValueChange={(v) => props.onChange(v as RuleJoin)}>
      <SelectTrigger className="h-7 w-20 text-xs" aria-label={props.label}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="AND">AND</SelectItem>
        <SelectItem value="OR">OR</SelectItem>
      </SelectContent>
    </Select>
  );
}

function ConditionRow(props: {
  condition: AudienceCondition;
  brandId: string;
  source: FieldOptionSource;
  onChange: (patch: Partial<AudienceCondition>) => void;
  onRemove: () => void;
}) {
  const { condition, brandId, source, onChange, onRemove } = props;
  const def = AUDIENCE_FIELDS.find((f) => f.key === condition.field) ?? AUDIENCE_FIELDS[0];
  const fields = brandId ? fieldsForBrand(brandId, source.edb) : AUDIENCE_FIELDS;
  const pickField = (key: AudienceFieldKey) => {
    const next = AUDIENCE_FIELDS.find((f) => f.key === key) ?? def;
    onChange({ field: key, operator: OPERATORS[next.type][0], value: "" });
  };
  const options = fieldOptions(condition.field, brandId, source);

  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="rule-condition">
      <Select value={condition.field} onValueChange={(v) => pickField(v as AudienceFieldKey)}>
        <SelectTrigger className="h-8 w-48" aria-label="Field"><SelectValue /></SelectTrigger>
        <SelectContent>
          {/* A field the brand no longer has stays listed so the error beside it makes sense. */}
          {[...fields, ...(fields.includes(def) ? [] : [def])].map((f) => <SelectItem key={f.key} value={f.key}>{f.label}</SelectItem>)}
        </SelectContent>
      </Select>
      <Select value={condition.operator} onValueChange={(v) => onChange({ operator: v as Operator })}>
        <SelectTrigger className="h-8 w-28" aria-label="Operator"><SelectValue /></SelectTrigger>
        <SelectContent>
          {OPERATORS[def.type].map((op) => <SelectItem key={op} value={op}>{op}</SelectItem>)}
        </SelectContent>
      </Select>
      {def.type === "choice" && (
        <Select value={condition.value} onValueChange={(value) => onChange({ value })}>
          <SelectTrigger className="h-8 w-48" aria-label="Value"><SelectValue placeholder="Choose" /></SelectTrigger>
          <SelectContent>
            {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
      {(def.type === "text" || def.type === "number") && (
        <Input
          className="h-8 w-48"
          aria-label="Value"
          inputMode={def.type === "number" ? "numeric" : undefined}
          value={condition.value}
          onChange={(e) => onChange({ value: e.target.value })}
        />
      )}
      <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Remove condition" onClick={onRemove}>
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </Button>
    </div>
  );
}

interface RuleEditorProps {
  rule: AudienceRule;
  brandId: string;
  source: FieldOptionSource;
  onChange: (rule: AudienceRule) => void;
}

/** Local ids only have to be unique inside the rule. */
function nextLocalId(rule: AudienceRule, prefix: "G" | "C"): string {
  const ids = rule.groups.flatMap((g) => [g.id, ...g.conditions.map((c) => c.id)]);
  const used = ids.filter((id) => id.startsWith(prefix)).map((id) => Number(id.slice(1)) || 0);
  return `${prefix}${Math.max(0, ...used) + 1}`;
}

export function RuleEditor({ rule, brandId, source, onChange }: RuleEditorProps) {
  const updateGroup = (groupId: string, patch: (group: AudienceGroup) => AudienceGroup) =>
    onChange({ ...rule, groups: rule.groups.map((g) => (g.id === groupId ? patch(g) : g)) });
  const addGroup = () =>
    onChange({
      ...rule,
      groups: [...rule.groups, { id: nextLocalId(rule, "G"), join: "AND", conditions: [newCondition(nextLocalId(rule, "C"))] }],
    });

  return (
    <div className="space-y-2" data-testid="rule-editor">
      {rule.groups.map((group, index) => (
        <div key={group.id}>
          {index > 0 && (
            <div className="my-2 flex items-center gap-2 text-xs text-muted-foreground">
              <JoinPicker label="Join between groups" value={rule.join} onChange={(join) => onChange({ ...rule, join })} />
            </div>
          )}
          <div className="space-y-2 rounded-md border p-2.5" data-testid="rule-group">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              Match with
              <JoinPicker label={`Join inside group ${index + 1}`} value={group.join} onChange={(join) => updateGroup(group.id, (g) => ({ ...g, join }))} />
              {rule.groups.length > 1 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto h-7"
                  onClick={() => onChange({ ...rule, groups: rule.groups.filter((g) => g.id !== group.id) })}
                >
                  Remove group
                </Button>
              )}
            </div>
            {group.conditions.map((condition) => (
              <ConditionRow
                key={condition.id}
                condition={condition}
                brandId={brandId}
                source={source}
                onChange={(patch) =>
                  updateGroup(group.id, (g) => ({ ...g, conditions: g.conditions.map((c) => (c.id === condition.id ? { ...c, ...patch } : c)) }))
                }
                onRemove={() => updateGroup(group.id, (g) => ({ ...g, conditions: g.conditions.filter((c) => c.id !== condition.id) }))}
              />
            ))}
            <Button
              variant="outline"
              size="sm"
              className="h-7"
              onClick={() => updateGroup(group.id, (g) => ({ ...g, conditions: [...g.conditions, newCondition(nextLocalId(rule, "C"))] }))}
            >
              <Plus className="mr-1 h-3 w-3" aria-hidden="true" /> Add condition
            </Button>
          </div>
        </div>
      ))}
      <Button variant="outline" size="sm" className="h-7" onClick={addGroup}>
        <Plus className="mr-1 h-3 w-3" aria-hidden="true" /> Add group
      </Button>
    </div>
  );
}
