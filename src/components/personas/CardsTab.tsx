/** FR-3.3.01. The persona cards, with filter, sort, saved views, a field chooser and CSV. */

import { useState } from "react";
import { ChevronDown, UsersRound, X } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  BLANK_PERSONA_VIEW, PERSONA_FIELDS, PERSONA_SORTS, filterPersonaViews, personaExportRows,
  type PersonaListView, type PersonaSortKey, type PersonaView,
} from "@/data/enterprise/personas";
import { useSavedViews } from "@/hooks/useSavedViews";
import { ExportButton } from "@/components/marcomm/ExportButton";
import { fieldText } from "@/data/enterprise/accessMasking";
import { useScope } from "@/lib/scope";
import { PersonaCard } from "./PersonaCard";
import { ProfileDialog } from "./ProfileDialog";
import { TypedBehaviourDialog } from "./TypedBehaviourDialog";
import type { PersonasActions, PersonasEnv } from "./usePersonasEnv";

const ALL = "all";

function ViewsMenu(props: { list: PersonaListView; onApply: (list: PersonaListView) => void }) {
  const { views, saveView, applyView, deleteView } = useSavedViews<PersonaListView>("personas.cards", props.onApply);
  const [name, setName] = useState("");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">Views <ChevronDown className="ml-1 h-3 w-3" aria-hidden="true" /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56">
        {views.length === 0 && <DropdownMenuLabel className="font-normal text-muted-foreground">No saved views</DropdownMenuLabel>}
        {views.map((v) => (
          <DropdownMenuItem key={v.name} onSelect={() => applyView(v.name)}>
            <span className="flex-1 truncate">{v.name}</span>
            <button type="button" aria-label={`Delete view ${v.name}`} onClick={(e) => { e.stopPropagation(); deleteView(v.name); }}>
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <div className="flex gap-1 p-1" onKeyDown={(e) => e.stopPropagation()}>
          <Input className="h-7" placeholder="View name" aria-label="View name" value={name} onChange={(e) => setName(e.target.value)} />
          <Button size="sm" className="h-7" disabled={!name.trim()} onClick={() => { saveView(name, props.list); setName(""); }}>Save</Button>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function CardsTab({ env, actions }: { env: PersonasEnv; actions: PersonasActions }) {
  const { setScope } = useScope();
  const [list, setList] = useState<PersonaListView>(BLANK_PERSONA_VIEW);
  const [editing, setEditing] = useState<PersonaView | null>(null);
  const [typing, setTyping] = useState<{ view: PersonaView; brandId: string } | null>(null);
  const change = (patch: Partial<PersonaListView>) => setList((current) => ({ ...current, ...patch }));

  const shown = filterPersonaViews(env.views, list);

  /* FR-X4.04. Persona-level permissions reach the file as well as the card. */
  const exportRows = () =>
    personaExportRows(shown, env.brandName, list.hidden).map((row) => ({
      ...row,
      ...("Description" in row ? { Description: fieldText(env.role, "persona.transactional", row.Description) } : {}),
      ...("Consent rate" in row ? { "Consent rate": fieldText(env.role, "persona.cohort", row["Consent rate"]) } : {}),
    }));

  if (env.views.length === 0) {
    return (
      <EmptyState
        icon={UsersRound}
        title="No persona is measured on a brand in this scope."
        action={{ label: "Show all brands", onClick: () => setScope({ brandId: undefined, businessUnitId: undefined }) }}
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input className="h-8 w-52" placeholder="Search" aria-label="Search personas" value={list.search} onChange={(e) => change({ search: e.target.value })} />
        <Select value={list.model || ALL} onValueChange={(v) => change({ model: v === ALL ? "" : (v as "B2B" | "B2C") })}>
          <SelectTrigger className="h-8 w-40" aria-label="Filter by business model"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All business models</SelectItem>
            <SelectItem value="B2B">B2B</SelectItem>
            <SelectItem value="B2C">B2C</SelectItem>
          </SelectContent>
        </Select>
        <Select value={list.sortKey} onValueChange={(v) => change({ sortKey: v as PersonaSortKey })}>
          <SelectTrigger className="h-8 w-40" aria-label="Sort personas by"><SelectValue /></SelectTrigger>
          <SelectContent>
            {PERSONA_SORTS.map((s) => <SelectItem key={s.id} value={s.id}>Sort by {s.label.toLowerCase()}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button variant="outline" size="sm" onClick={() => change({ descending: !list.descending })}>
          {list.descending ? "Descending" : "Ascending"}
        </Button>
        <div className="flex items-center gap-1.5">
          <Checkbox id="alerts-only" checked={list.alertsOnly} onCheckedChange={(on) => change({ alertsOnly: on === true })} />
          <Label htmlFor="alerts-only" className="text-xs font-normal">Only with alerts</Label>
        </div>
        <ViewsMenu list={list} onApply={setList} />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm">Fields <ChevronDown className="ml-1 h-3 w-3" aria-hidden="true" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {PERSONA_FIELDS.map((f) => (
              <DropdownMenuCheckboxItem
                key={f.id}
                checked={!list.hidden.includes(f.id)}
                onSelect={(e) => e.preventDefault()}
                onCheckedChange={(on) => change({ hidden: on ? list.hidden.filter((id) => id !== f.id) : [...list.hidden, f.id] })}
              >
                {f.label}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <ExportButton filename="personas.csv" rows={exportRows} disabled={shown.length === 0} />
        <span className="text-xs text-muted-foreground">{shown.length} of {env.views.length}</span>
      </div>

      {shown.length === 0 ? (
        <EmptyState icon={UsersRound} title="No personas match these filters." action={{ label: "Clear filters", onClick: () => setList({ ...BLANK_PERSONA_VIEW, hidden: list.hidden }) }} />
      ) : (
        <div className="space-y-3">
          {shown.map((view) => (
            <PersonaCard
              key={view.id}
              env={env}
              actions={actions}
              view={view}
              hidden={list.hidden}
              onEditProfile={setEditing}
              onType={(target, brandId) => setTyping({ view: target, brandId })}
            />
          ))}
        </div>
      )}

      {editing && <ProfileDialog env={env} view={editing} onClose={() => setEditing(null)} />}
      {typing && <TypedBehaviourDialog env={env} view={typing.view} brandId={typing.brandId} onClose={() => setTyping(null)} />}
    </div>
  );
}
