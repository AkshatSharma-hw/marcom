/**
 * The glossary per brand and tone rules per persona, applied per market (LOC-003). A brand's
 * labels follow its business model (see `glossaryReading`). The corporate glossary is
 * inherited by every brand and stays with the enterprise owner (SC-05).
 */

import { useState } from "react";
import { BookOpen, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { LocaleChip, LocaleText } from "@/components/marcomm/LocaleText";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { BusinessModel } from "@/data/enterprise/types";
import {
  CORPORATE_GLOSSARY_ID, emptyTermDraft, glossaryReading, termLabel, termsIn,
  type BrandTerm, type Glossary, type TermDraft, type TermKind, type ToneRule,
} from "@/data/enterprise/localization";
import type { DraftErrors } from "@/data/enterprise/programs";
import { SUPPORTED_LOCALES } from "@/lib/i18n";

import { Refusal } from "./shared";
import type { LocalizationEnv } from "./useLocalizationEnv";

const KINDS: readonly TermKind[] = ["Name", "Wording"];

function TermDialog({ env, glossary, model, onClose }: { env: LocalizationEnv; glossary: Glossary; model: BusinessModel; onClose: () => void }) {
  const [draft, setDraft] = useState<TermDraft>(() => emptyTermDraft(glossary.id));
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<TermDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const save = () => {
    const problems = env.addTerm(draft);
    if (problems) {
      setErrors(problems);
      return;
    }
    toast.success("Term added");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Add a term to {glossary.name}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <Field id="loc-term" label="Term" error={errors.term}>
            <Input id="loc-term" value={draft.term} onChange={(e) => change({ term: e.target.value })} />
          </Field>
          <Field id="loc-approved" label="Approved rendering" error={errors.approved}>
            <Input id="loc-approved" value={draft.approved} onChange={(e) => change({ approved: e.target.value })} />
          </Field>
          <Field id="loc-avoid" label="Avoid" hint="Comma separated. Renderings that must never ship.">
            <Input id="loc-avoid" value={draft.avoid} onChange={(e) => change({ avoid: e.target.value })} />
          </Field>
          <PickList
            id="loc-term-locale"
            label="Language"
            value={draft.locale}
            onChange={(locale) => change({ locale })}
            error={errors.locale}
            placeholder="Choose a language"
            options={SUPPORTED_LOCALES.map((l) => ({ value: l.code, label: l.englishName }))}
          />
          <PickList
            id="loc-term-kind"
            label="Reads as"
            value={draft.kind}
            onChange={(kind) => change({ kind: kind as TermKind })}
            options={KINDS.map((kind) => ({ value: kind, label: termLabel(kind, model) }))}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Add term</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface ToneRow extends ToneRule {
  persona: string;
}

function ToneCard({ env }: { env: LocalizationEnv }) {
  const [editing, setEditing] = useState<ToneRow | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | undefined>();

  const rows = env.toneRules.records.map((tone): ToneRow => ({ ...tone, persona: env.personaName(tone.personaId) }));

  const start = (row: ToneRow) => {
    setEditing(row);
    setText(row.rule);
    setError(undefined);
  };

  const save = () => {
    if (!editing) return;
    const refused = env.saveToneRule(editing.id, text);
    setError(refused ?? undefined);
    if (refused) return;
    setEditing(null);
    toast.success("Tone rule saved");
  };

  const columns: Column<ToneRow>[] = [
    { key: "persona", label: "Persona", sort: (r) => r.persona, csv: (r) => r.persona, cell: (r) => <span className="font-medium">{r.persona}</span> },
    { key: "rule", label: "Tone rule", sort: (r) => r.rule, csv: (r) => r.rule, cell: (r) => r.rule },
    ...(env.canRequest
      ? [{ key: "actions", label: "Actions", cell: (r: ToneRow) => <Button size="sm" variant="outline" aria-label={`Edit tone rule for ${r.persona}`} onClick={() => start(r)}>Edit</Button> }]
      : []),
  ];

  return (
    <Card>
      <CardHeading
        title="Tone rules by persona"
        description="Shown in the editor for the personas on the source entry."
        className="pb-2"
      />
      <CardContent>
        <DataList id="loc-tone" rows={rows} columns={columns} text={(r) => `${r.persona} ${r.rule}`} empty={<p className="text-sm text-muted-foreground">Tone rules show here, one for each persona.</p>} />
      </CardContent>
      {editing && (
        <Dialog open onOpenChange={(open) => !open && setEditing(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader><DialogTitle>Tone rule for {editing.persona}</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <ErrorSummary errors={{ rule: error }} />
              <Field id="loc-tone-rule" label="Tone rule" error={error}>
                <Textarea id="loc-tone-rule" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
              </Field>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
              <Button onClick={save}>Save tone rule</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </Card>
  );
}

interface TermRow extends BrandTerm {
  label: string;
  owner: string;
}

export function GlossaryTab({ env }: { env: LocalizationEnv }) {
  const brandGlossaries = env.visibleGlossaries.filter((g) => g.brandId !== "");
  const fallback = brandGlossaries.find((g) => g.brandId === env.scopeBrandId) ?? brandGlossaries[0] ?? env.visibleGlossaries[0];
  const [chosen, setChosen] = useState("");
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<BrandTerm | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);

  const glossary = env.visibleGlossaries.find((g) => g.id === chosen) ?? fallback;
  const model: BusinessModel = glossary.brandId ? env.modelOf(glossary.brandId) : "mixed";
  const mayEdit = env.canEditGlossaryOf(glossary);

  const rows = termsIn(glossary.id, env.terms).map((term): TermRow => ({
    ...term,
    label: termLabel(term.kind, model),
    owner: term.glossaryId === CORPORATE_GLOSSARY_ID ? "Corporate" : glossary.name,
  }));

  const remove = () => {
    if (!removing) return;
    const refused = env.removeTerm(removing);
    setRefusal(refused);
    if (!refused) toast.success("Term removed");
    setRemoving(null);
  };

  const columns: Column<TermRow>[] = [
    { key: "term", label: "Term", sort: (r) => r.term, csv: (r) => r.term, cell: (r) => <LocaleText locale={r.locale} showChip={false}>{r.term}</LocaleText> },
    { key: "approved", label: "Approved rendering", sort: (r) => r.approved, csv: (r) => r.approved, cell: (r) => <LocaleText locale={r.locale} showChip={false}>{r.approved}</LocaleText> },
    { key: "kind", label: "Reads as", sort: (r) => r.label, csv: (r) => r.label, cell: (r) => r.label },
    { key: "locale", label: "Language", sort: (r) => r.locale, csv: (r) => r.locale, cell: (r) => <LocaleChip locale={r.locale} className="whitespace-nowrap" /> },
    { key: "avoid", label: "Avoid", csv: (r) => r.avoid.join("; "), cell: (r) => (r.avoid.length > 0 ? <LocaleText locale={r.locale} showChip={false}>{r.avoid.join(", ")}</LocaleText> : <span className="text-xs text-muted-foreground">None</span>) },
    { key: "owner", label: "Owner", sort: (r) => r.owner, csv: (r) => r.owner, cell: (r) => r.owner },
    {
      key: "actions",
      label: "Actions",
      cell: (r) =>
        mayEdit && r.lexiconId === "" && r.glossaryId === glossary.id ? (
          <Button size="sm" variant="outline" aria-label={`Remove ${r.term}`} onClick={() => setRemoving(r)}><Trash2 className="h-3 w-3" aria-hidden="true" /></Button>
        ) : (
          <span className="text-xs text-muted-foreground">{r.lexiconId ? "In the rulebook" : "Read only"}</span>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="space-y-2 pb-2">
          <div className="max-w-sm">
            <PickList id="loc-glossary-view" label="Glossary" value={glossary.id} onChange={setChosen} options={env.visibleGlossaries.map((g) => ({ value: g.id, label: g.name }))} />
          </div>
          <p className="text-xs text-muted-foreground" data-testid="glossary-reading">
            {glossary.brandId ? glossaryReading(model) : "Every brand inherits these terms. Only the enterprise owner changes them."}
          </p>
        </CardHeader>
        <CardContent className="space-y-2">
          {refusal && <Refusal>{refusal}</Refusal>}
          <DataList
            id="loc-terms"
            rows={rows}
            columns={columns}
            text={(r) => `${r.term} ${r.approved} ${r.avoid.join(" ")}`}
            statusOf={(r) => r.label}
            statusLabel="term kinds"
            actions={mayEdit ? <Button size="sm" onClick={() => setAdding(true)}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Add term</Button> : undefined}
            empty={
              <EmptyState
                icon={BookOpen}
                title="Terms this brand controls show here"
                hint="The editor marks them in source and target text."
                action={mayEdit ? { label: "Add term", onClick: () => setAdding(true) } : undefined}
              />
            }
          />
        </CardContent>
      </Card>

      <ToneCard env={env} />

      {adding && <TermDialog env={env} glossary={glossary} model={model} onClose={() => setAdding(false)} />}
      <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removing?.term}?</AlertDialogTitle>
            <AlertDialogDescription>The editor stops marking this term. Text already translated does not change.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={remove}>Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
