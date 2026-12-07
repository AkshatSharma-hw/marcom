/**
 * FR-6.4.01. Choose the source item, target markets, glossary and due date. A market
 * with no local reviewer shows why and cannot be ticked, and the write checks again.
 */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { emptyRequestDraft, glossaryIdOf, type RequestDraft } from "@/data/enterprise/localization";
import type { DraftErrors } from "@/data/enterprise/programs";
import { TODAY } from "@/data/selectors/campaignSelectors";
import { localeName } from "@/lib/i18n";
import { plural } from "@/lib/format";

import { FlagLine } from "./shared";
import type { LocalizationEnv } from "./useLocalizationEnv";

const IN_HOUSE = "in-house";

export function RequestDialog(props: { env: LocalizationEnv; entryId?: string; onClose: () => void }) {
  const { env, entryId, onClose } = props;
  const [draft, setDraft] = useState<RequestDraft>(() => ({
    ...emptyRequestDraft(entryId ?? ""),
    glossaryId: entryId ? glossaryIdOf(env.entryOf(entryId)?.brandId ?? "") : "",
  }));
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<RequestDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const entry = env.entryOf(draft.entryId);
  const markets = entry ? env.marketOptions(entry) : [];

  const pickEntry = (id: string) => {
    const brandId = env.entryOf(id)?.brandId ?? "";
    /* Markets and glossaries depend on the entry's brand, so they start again. */
    change({ entryId: id, marketIds: [], glossaryId: glossaryIdOf(brandId) });
  };

  const toggle = (marketId: string, on: boolean) =>
    change({ marketIds: on ? [...draft.marketIds, marketId] : draft.marketIds.filter((id) => id !== marketId) });

  const submit = () => {
    const result = env.createRequest(draft);
    if ("errors" in result) {
      setErrors(result.errors);
      return;
    }
    toast.success(`${result.id} created with ${plural(result.count, "task")}`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New translation request</DialogTitle>
          <DialogDescription>The request creates one task per market.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <PickList
            id="loc-entry"
            label="Source item"
            value={draft.entryId}
            onChange={pickEntry}
            error={errors.entryId}
            placeholder="Choose an entry"
            options={env.requestableEntries.map((e) => ({ value: e.id, label: `${e.title} (${env.brandName(e.brandId)})` }))}
          />
          {entry?.state === "Draft" && <FlagLine>This entry is still a draft, so its text may change after translation starts.</FlagLine>}

          <Field label="Target markets" error={errors.marketIds} hint={entry ? undefined : "Choose a source item to see its markets."}>
            <ul className="space-y-1.5">
              {markets.map(({ market, block }) => (
                <li key={market.id} data-testid="market-option" data-market-id={market.id} className="flex items-start gap-2">
                  <Checkbox
                    id={`loc-${market.id}`}
                    className="mt-0.5"
                    checked={draft.marketIds.includes(market.id)}
                    disabled={block !== null}
                    onCheckedChange={(on) => toggle(market.id, on === true)}
                  />
                  <div className="min-w-0">
                    <Label htmlFor={`loc-${market.id}`} className="font-normal">{market.name} <span className="text-muted-foreground">{localeName(market.locale)}</span></Label>
                    {block && <p data-testid="market-block" className="text-xs text-destructive">{block}</p>}
                  </div>
                </li>
              ))}
            </ul>
          </Field>

          <PickList
            id="loc-glossary"
            label="Glossary"
            value={draft.glossaryId}
            onChange={(glossaryId) => change({ glossaryId })}
            error={errors.glossaryId}
            placeholder="Choose a glossary"
            hint="A brand glossary inherits the corporate terms."
            options={entry ? env.glossariesOf(entry.brandId).map((g) => ({ value: g.id, label: g.name })) : []}
          />
          <Field id="loc-due" label="Due date" error={errors.dueDate}>
            <Input id="loc-due" type="date" min={TODAY} value={draft.dueDate} onChange={(e) => change({ dueDate: e.target.value })} />
          </Field>
          <PickList
            id="loc-vendor"
            label="Translation vendor"
            value={draft.vendorAgencyId || IN_HOUSE}
            onChange={(value) => change({ vendorAgencyId: value === IN_HOUSE ? "" : value })}
            hint="A vendor sees only the tasks assigned to it."
            options={[{ value: IN_HOUSE, label: "In-house" }, ...env.db.agencies.map((a) => ({ value: a.id, label: a.name }))]}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={submit}>Create request</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
