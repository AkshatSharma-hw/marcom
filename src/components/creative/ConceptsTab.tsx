/**
 * FR-6.1.02. The concept board: up to five per brief, compared side by side. A sixth
 * is refused until the brief owner removes one. Files are named, never stored.
 */

import { useState } from "react";
import { Eye, FileImage, Lightbulb, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  MAX_CONCEPTS, MEASURES, MEASURE_LABELS, conceptAddBlock, conceptEditBlock, conceptRemoveBlock, conceptTestLinks, conceptsOf, emptyConceptDraft,
  fmtRate, latestResult, rateOf, runningTestWarning, validateConceptDraft, winnerOf,
  type ConceptDraft, type CreativeBrief, type CreativeConcept,
} from "@/data/enterprise/creative";
import type { DraftErrors } from "@/data/enterprise/programs";
import { hasErrors } from "@/data/enterprise/stp";
import { LinkVisualDialog, RequestVisualDialog, VisualLine } from "./CreativeHandoff";
import { ConceptPreviewDialog, ConceptThumb } from "./previews";
import { BlockedNote, BriefPicker, ConceptBadge } from "./shared";
import type { CreativeEnv } from "./useCreativeEnv";

interface TabProps {
  env: CreativeEnv;
  brief: CreativeBrief | undefined;
  onPick: (id: string) => void;
  onBriefs: () => void;
}

export function ConceptsTab({ env, brief, onPick, onBriefs }: TabProps) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<CreativeConcept | null>(null);
  const [removing, setRemoving] = useState<CreativeConcept | null>(null);
  /* CRE-003: "Visual needed" asked of the Graphic Designer, and the asset they link. */
  const [visualFor, setVisualFor] = useState<CreativeConcept | null>(null);
  const [linkFor, setLinkFor] = useState<CreativeConcept | null>(null);
  /* Held by id, so the preview follows an edit and closes itself if the concept goes. */
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<{ title: string; text: string } | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);

  if (env.scopedBriefs.length === 0) {
    return <EmptyState icon={Lightbulb} title="No briefs in this scope" hint="Concepts sit on a brief, so a brief comes first." action={{ label: "Open briefs", onClick: onBriefs }} />;
  }

  const concepts = brief ? conceptsOf(brief.id, env.concepts.records) : [];
  /* CRE-003: the brand's Creative Lead and the brief's assignee add and edit concepts too. */
  const canWork = brief ? env.canConcept(brief) : false;
  const owner = brief ? env.isOwner(brief) : false;
  const previewing = concepts.find((c) => c.id === previewId);

  const startAdding = () => {
    if (!brief) return;
    const refused = conceptAddBlock(brief, env.concepts.records);
    setBlocked(refused ? { title: "Concept not added", text: refused } : null);
    if (!refused) setAdding(true);
  };

  /* CRE-007: the same guard as Remove, so a tested concept stays what was tested. */
  const startEditing = (concept: CreativeConcept) => {
    const refused = conceptEditBlock(concept, env.tests.records);
    setBlocked(refused ? { title: "Concept not changed", text: refused } : null);
    if (!refused) setEditing(concept);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <BriefPicker briefs={env.scopedBriefs} value={brief?.id ?? ""} onChange={(id) => { setBlocked(null); onPick(id); }} />
        {brief && canWork && (
          <Button size="sm" onClick={startAdding}><Plus className="mr-1 h-3 w-3" aria-hidden="true" /> Add concept</Button>
        )}
      </div>
      {brief && <p className="text-xs text-muted-foreground" data-testid="concept-count">{concepts.length} concepts (limit {MAX_CONCEPTS})</p>}
      {blocked && <BlockedNote title={blocked.title} items={[blocked.text]} />}

      {!brief && <p className="text-sm text-muted-foreground">Choose a brief to see its concepts.</p>}
      {brief && concepts.length === 0 && (
        <EmptyState
          icon={Lightbulb}
          title="No concepts on this brief"
          hint="A concept is the idea to test, with its image or file, headline and rationale."
          action={canWork ? { label: "Add concept", onClick: startAdding } : undefined}
        />
      )}

      {brief && concepts.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" data-testid="concept-board">
          {concepts.map((concept) => (
            <Card key={concept.id} data-testid="concept-card" data-concept-id={concept.id}>
              <CardContent className="space-y-2 p-3">
                <button
                  type="button"
                  className="block w-full rounded-md transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={`Open the preview of ${concept.id}`}
                  onClick={() => setPreviewId(concept.id)}
                >
                  <ConceptThumb concept={concept} className="aspect-auto h-20 w-full" />
                </button>
                <div className="flex items-center gap-1 text-xs text-muted-foreground">
                  <FileImage className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="max-w-full truncate">{concept.fileName}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs text-muted-foreground">{concept.id}</span>
                  <ConceptBadge status={concept.status} />
                </div>
                <p className="text-sm font-medium">{concept.headline}</p>
                <p className="text-xs text-muted-foreground">{concept.rationale}</p>
                <VisualLine env={env} concept={concept} />
                <div className="flex flex-wrap gap-1">
                  <Button size="sm" variant="ghost" className="h-7" aria-label={`Preview ${concept.id}`} onClick={() => setPreviewId(concept.id)}>
                    <Eye className="mr-1 h-3 w-3" aria-hidden="true" /> Preview
                  </Button>
                  {canWork && <Button size="sm" variant="ghost" className="h-7" aria-label={`Edit ${concept.id}`} onClick={() => startEditing(concept)}>Edit</Button>}
                  {env.canRequestVisual(brief, concept) && (
                    <Button size="sm" variant="ghost" className="h-7" aria-label={`Request a visual for ${concept.id}`} onClick={() => { setBlocked(null); setVisualFor(concept); }}>Request visual</Button>
                  )}
                  {concept.visual?.assigneeStakeholderId === env.actorId && !concept.visual.deliveredAt && (
                    <Button size="sm" variant="ghost" className="h-7" aria-label={`Link the visual for ${concept.id}`} onClick={() => { setBlocked(null); setLinkFor(concept); }}>Link visual</Button>
                  )}
                  {owner && brief.stage !== "Closed" && (
                    <Button size="sm" variant="ghost" className="h-7" aria-label={`Remove ${concept.id}`} onClick={() => { setBlocked(null); setRemoving(concept); }}>
                      <Trash2 className="mr-1 h-3 w-3" aria-hidden="true" /> Remove
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {brief && concepts.length >= 2 && <Comparison env={env} brief={brief} concepts={concepts} hidden={hidden} onHidden={setHidden} />}

      {brief && (adding || editing) && (
        <ConceptDialog
          env={env}
          brief={brief}
          concept={editing ?? undefined}
          onClose={() => { setAdding(false); setEditing(null); }}
        />
      )}
      {brief && visualFor && <RequestVisualDialog env={env} brief={brief} concept={visualFor} onClose={() => setVisualFor(null)} />}
      {brief && linkFor && <LinkVisualDialog env={env} brief={brief} concept={linkFor} onClose={() => setLinkFor(null)} />}
      {brief && removing && <RemoveDialog env={env} brief={brief} concept={removing} onClose={() => setRemoving(null)} />}
      {brief && previewing && <ConceptPreviewDialog env={env} brief={brief} concept={previewing} onClose={() => setPreviewId(null)} />}
    </div>
  );
}

function Comparison(props: {
  env: CreativeEnv;
  brief: CreativeBrief;
  concepts: CreativeConcept[];
  hidden: string[];
  onHidden: (ids: string[]) => void;
}) {
  const { env, brief, concepts, hidden, onHidden } = props;
  const shown = concepts.filter((c) => !hidden.includes(c.id));
  const test = latestResult(brief.id, env.tests.records);
  const winner = test ? winnerOf(test) : null;
  const cellOf = (id: string) => test?.cells.find((c) => c.conceptId === id);
  return (
    <section className="space-y-2" aria-label="Compare concepts" data-testid="concept-compare">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-sm font-medium">Compare side by side</h3>
        {concepts.map((c) => (
          <div key={c.id} className="flex items-center gap-1.5">
            <Checkbox
              id={`compare-${c.id}`}
              checked={!hidden.includes(c.id)}
              onCheckedChange={(on) => onHidden(on === true ? hidden.filter((id) => id !== c.id) : [...hidden, c.id])}
            />
            <Label htmlFor={`compare-${c.id}`} className="text-xs font-normal">{c.id}</Label>
          </div>
        ))}
      </div>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-32" />
              {shown.map((c) => <TableHead key={c.id}>{c.id}{winner === c.id ? " (winner)" : ""}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow><TableCell className="text-xs text-muted-foreground">Image or file</TableCell>{shown.map((c) => (
              <TableCell key={c.id} className="text-xs">
                <ConceptThumb concept={c} className="mb-1.5 aspect-auto h-12 w-20" />
                {c.fileName}
              </TableCell>
            ))}</TableRow>
            <TableRow><TableCell className="text-xs text-muted-foreground">Headline</TableCell>{shown.map((c) => <TableCell key={c.id} className="text-xs font-medium">{c.headline}</TableCell>)}</TableRow>
            <TableRow><TableCell className="text-xs text-muted-foreground">Rationale</TableCell>{shown.map((c) => <TableCell key={c.id} className="text-xs">{c.rationale}</TableCell>)}</TableRow>
            <TableRow><TableCell className="text-xs text-muted-foreground">Status</TableCell>{shown.map((c) => <TableCell key={c.id}><ConceptBadge status={c.status} /></TableCell>)}</TableRow>
            {test && MEASURES.filter((m) => test.measures.includes(m)).map((m) => (
              <TableRow key={m}>
                <TableCell className="text-xs text-muted-foreground">{MEASURE_LABELS[m]} ({test.id})</TableCell>
                {shown.map((c) => {
                  const cell = cellOf(c.id);
                  return <TableCell key={c.id} className="text-xs tabular-nums">{cell ? fmtRate(rateOf(cell, m).ratePct) : "Not tested"}</TableCell>;
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

function ConceptDialog({ env, brief, concept, onClose }: { env: CreativeEnv; brief: CreativeBrief; concept?: CreativeConcept; onClose: () => void }) {
  const [draft, setDraft] = useState<ConceptDraft>(() => (concept ? { ...concept } : emptyConceptDraft()));
  const [errors, setErrors] = useState<DraftErrors>({});
  const [refused, setRefused] = useState<string | null>(null);
  const change = (patch: Partial<ConceptDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const assets = env.assetOptionsFor(brief.brandId);
  const running = runningTestWarning(brief, env.tests.records);

  const linkAsset = (assetId: string) => {
    const asset = assets.find((a) => a.id === assetId);
    change({ assetId, fileName: asset?.name ?? draft.fileName });
  };

  const save = () => {
    const found = validateConceptDraft(draft);
    setErrors(found);
    if (hasErrors(found)) return;
    const { headline, rationale, fileName, assetId } = draft;
    const copyOnly = draft.copyOnly === true;
    if (concept) {
      /* CRE-007: held here too, in case a test started while the dialog was open. */
      const held = conceptEditBlock(concept, env.tests.records);
      setRefused(held);
      if (held) return;
      env.concepts.updateIn(concept.id, { headline, rationale, fileName, assetId, copyOnly });
    } else {
      const blocked = env.addConcept(brief, { headline, rationale, fileName, assetId, copyOnly });
      setRefused(blocked);
      if (blocked) return;
    }
    toast.success(concept ? `${concept.id} saved.` : "Concept added.");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg" data-testid="concept-dialog">
        <DialogHeader>
          <DialogTitle>{concept ? `Edit ${concept.id}` : "Add a concept"}</DialogTitle>
          <DialogDescription>Fields marked * are required. Uploads are simulated, so the file is named, not stored.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          {refused && <BlockedNote title={concept ? "Concept not changed" : "Concept not added"} items={[refused]} />}
          {!concept && running && <p className="text-xs text-warning" role="status" data-testid="concept-running-test">{running}</p>}
          <PickList
            label="Managed asset"
            value={draft.assetId}
            onChange={linkAsset}
            options={assets.map((a) => ({ value: a.id, label: a.name }))}
            placeholder="None linked"
            hint="Optional. Linking one fills the file name."
          />
          {/* CRE-006: a copy concept is words only, so the file is optional. */}
          <div className="flex items-center gap-2">
            <Checkbox id="concept-copy-only" checked={draft.copyOnly === true} onCheckedChange={(on) => change({ copyOnly: on === true })} />
            <Label htmlFor="concept-copy-only" className="text-xs font-normal">Copy only (no image or file)</Label>
          </div>
          <Field id="concept-file" label={draft.copyOnly ? "Image or file name" : "Image or file name *"} error={errors.fileName}>
            <Input id="concept-file" value={draft.fileName} onChange={(e) => change({ fileName: e.target.value })} />
          </Field>
          <Field id="concept-headline" label="Headline *" error={errors.headline}>
            <Input id="concept-headline" value={draft.headline} onChange={(e) => change({ headline: e.target.value })} />
          </Field>
          <Field id="concept-rationale" label="Rationale *" error={errors.rationale}>
            <Textarea id="concept-rationale" rows={3} value={draft.rationale} onChange={(e) => change({ rationale: e.target.value })} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save concept</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Global convention: a record with downstream links lists them and needs its name typed. */
function RemoveDialog({ env, brief, concept, onClose }: { env: CreativeEnv; brief: CreativeBrief; concept: CreativeConcept; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const blocked = conceptRemoveBlock(concept, brief, env.tests.records);
  const linked = conceptTestLinks(concept.id, env.tests.records);
  const needsName = linked.length > 0;
  const ready = !blocked && (!needsName || typed === concept.headline);

  const remove = () => {
    if (!ready) return;
    env.concepts.removeFrom(concept.id);
    toast.success(`${concept.id} removed.`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md" data-testid="remove-concept">
        <DialogHeader>
          <DialogTitle>Remove {concept.id}?</DialogTitle>
          <DialogDescription>{concept.headline}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2 text-sm">
          {blocked && <BlockedNote title="Cannot remove" items={[blocked]} />}
          {!blocked && needsName && (
            <>
              <p className="text-xs text-muted-foreground">Finished results keep this concept's headline. It appears in:</p>
              <ul className="list-disc pl-4 text-xs">{linked.map((t) => <li key={t.id}>{t.id}: {t.name}</li>)}</ul>
              <Field id="remove-name" label="Type the concept headline to confirm">
                <Input id="remove-name" value={typed} onChange={(e) => setTyped(e.target.value)} />
              </Field>
            </>
          )}
          {!blocked && !needsName && <p className="text-xs text-muted-foreground">This cannot be undone.</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" disabled={!ready} onClick={remove}>Remove concept</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
