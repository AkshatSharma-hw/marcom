/** The two catalogue forms. A failed save keeps what was entered. */

import { useState, type FormEvent } from "react";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { BLANK_RULE, type CatalogueItem, type DraftErrors, type RuleDraft } from "@/data/enterprise/commerce";
import type { CommerceEnv } from "./useCommerceEnv";

export function PriceDialog({ env, item, onClose }: { env: CommerceEnv; item: CatalogueItem; onClose: () => void }) {
  const [text, setText] = useState(item.price === null ? "" : String(item.price));
  const [errors, setErrors] = useState<DraftErrors>({});

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = env.write.setPrice(item, text);
    setErrors(found);
    if (!Object.values(found).some(Boolean)) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>Set the price of {item.name}</DialogTitle>
            <DialogDescription>{item.sku}, in {item.currency}. The item rejoins its feeds once it passes every check.</DialogDescription>
          </DialogHeader>
          <ErrorSummary errors={errors} />
          <Field id="commerce-price" label={`Price (${item.currency})`} error={errors.price}>
            <Input id="commerce-price" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit">Save price</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RuleDialog({ env, onClose }: { env: CommerceEnv; onClose: () => void }) {
  const [draft, setDraft] = useState<RuleDraft>(BLANK_RULE);
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<RuleDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const products = env.edb.products.filter((p) => env.brandIds.includes(p.brandId) && env.heldBrandIds.includes(p.brandId));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = env.write.addRule(draft);
    setErrors(found);
    if (!Object.values(found).some(Boolean)) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>Add a catalogue rule</DialogTitle>
            <DialogDescription>A rule sends one product to one ad platform. Each item still has to pass its price and availability checks.</DialogDescription>
          </DialogHeader>
          <ErrorSummary errors={errors} />
          <PickList
            label="Product"
            value={draft.productId}
            onChange={(productId) => change({ productId })}
            options={products.map((p) => ({ value: p.id, label: `${p.name} (${env.brandName(p.brandId)})` }))}
            error={errors.productId}
          />
          <PickList
            label="Ad platform"
            value={draft.platformId}
            onChange={(platformId) => change({ platformId })}
            options={env.platforms.map((p) => ({ value: p.id, label: p.system }))}
            error={errors.platformId}
          />
          <Field id="commerce-min-stock" label="Minimum stock" error={errors.minStock} hint="An item below this stays out of the feed.">
            <Input id="commerce-min-stock" inputMode="numeric" value={draft.minStock} onChange={(e) => change({ minStock: e.target.value })} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit">Add rule</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
