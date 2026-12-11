/**
 * Report R64. The 2026 price list with its change record: the data set's rows with every
 * approved change laid over them, a "Raise change" action for the VP of Brand (pricing is
 * the VP's: a Brand Manager's pricing goes to it), and the history of every change with who decided it. A list
 * price, pack or SKU change always waits for the VP of Brand (the CMO for the VP's own);
 * nothing is edited in place. The rules are src/data/enterprise/priceChange.ts, the same
 * the marketplace catalogue on /commerce uses.
 */

import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { PriceChangesList } from "@/components/pricing/PriceChangesList";
import type { Column } from "@/components/programs/DataList";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { CompanyTable } from "@/data/companies";
import { routablePeople } from "@/data/enterprise/access";
import {
  FIELD_LABEL, PRICE_CHANGE_COLLECTION, canDecidePriceChange, changeSummary, decidePriceChange, historyOf, packProblem,
  priceAskNotices, priceDecidedNotices, priceDecisionRefusal, priceListWithChanges, raiseRefusal, reasonProblem, routedRoleFor,
  skuProblem, waitingChangeOn, type PriceChange, type PriceChangeField,
} from "@/data/enterprise/priceChange";
import { DATASET_BRAND_KEYS } from "@/data/seed/packs/cpg/base";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import type { AppRole, Notification } from "@/data/types";
import { useAccessView } from "@/data/useLiveDB";
import { getSeedDB } from "@/data/seed";
import { fmtStatedPrice } from "@/lib/money";
import { useRole } from "@/lib/rbac";
import { useCollection } from "@/store/DataStore";
import { CompanyTableView } from "./CompanyTableView";
import type { CompanyRow } from "./companyDataRules";

const NO_CHANGES: PriceChange[] = [];
const appBrandOf = (datasetBrand: string): string =>
  Object.entries(DATASET_BRAND_KEYS).find(([, key]) => key === datasetBrand)?.[0] ?? datasetBrand;

type Values = CompanyRow["values"];

interface Draft {
  field: PriceChangeField;
  value: string;
  reason: string;
}

function RaiseDialog(props: {
  row: Values;
  skus: readonly string[];
  onRaise: (field: PriceChangeField, value: string | number, reason: string) => boolean;
  onClose: () => void;
}) {
  const { row, skus, onRaise, onClose } = props;
  const [draft, setDraft] = useState<Draft>({ field: "price", value: "", reason: "" });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const currency = String(row.currency);
  const sku = String(row.skuCode);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = draft.value.trim();
    const valueError =
      draft.field === "price"
        ? /^\d+(\.\d{1,2})?$/.test(value) && Number(value) > 0
          ? Number(value) === Number(row.listPriceLocal) ? "That is the list price already." : undefined
          : "Enter a list price above zero, with at most two decimals."
        : draft.field === "pack"
          ? packProblem(value, String(row.pack)) ?? undefined
          : skuProblem(value, sku, skus) ?? undefined;
    const found = { value: valueError, reason: reasonProblem(draft.reason) ?? undefined };
    setErrors(found);
    if (found.value || found.reason) return;
    const typed = draft.field === "price" ? Number(value) : draft.field === "sku" ? value.toUpperCase() : value;
    if (onRaise(draft.field, typed, draft.reason)) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>Raise a change to {sku}</DialogTitle>
            <DialogDescription>
              {String(row.pack)}, {fmtStatedPrice(Number(row.listPriceLocal), currency)} in {String(row.marketCode)}. The change waits for the VP of Brand; the list keeps its value until it is approved.
            </DialogDescription>
          </DialogHeader>
          <ErrorSummary errors={errors} />
          <PickList
            label="What changes"
            value={draft.field}
            onChange={(field) => setDraft({ ...draft, field: field as PriceChangeField, value: "" })}
            options={(["price", "pack", "sku"] as const).map((f) => ({ value: f, label: f === "price" ? `List price (${currency})` : FIELD_LABEL[f] }))}
          />
          <Field id="price-list-value" label={draft.field === "price" ? `New list price (${currency})` : draft.field === "pack" ? "New pack" : "New SKU code"} error={errors.value}>
            <Input id="price-list-value" value={draft.value} inputMode={draft.field === "price" ? "decimal" : undefined} onChange={(e) => setDraft({ ...draft, value: e.target.value })} />
          </Field>
          <Field id="price-list-reason" label="Reason (required)" error={errors.reason}>
            <Textarea id="price-list-reason" value={draft.reason} onChange={(e) => setDraft({ ...draft, reason: e.target.value })} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit">Raise change</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function PriceListTable({ listPrefix, table, role }: { listPrefix: string; table: CompanyTable; role: AppRole }) {
  const { userId } = useRole();
  const view = useAccessView();
  const changes = useCollection<PriceChange>(PRICE_CHANGE_COLLECTION, NO_CHANGES);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const people = useMemo(() => routablePeople(), []);
  const [raising, setRaising] = useState<Values | null>(null);

  const actor = { id: userId, role };
  const personName = (id: string) => people.find((p) => p.id === id)?.name ?? id;
  const allBrands = useMemo(() => Object.keys(DATASET_BRAND_KEYS), []);
  const heldBrandIds = view.brandIds ?? allBrands;

  const current = useMemo(() => ({ ...table, rows: priceListWithChanges(table.rows, changes.records) }), [table, changes.records]);
  const history = historyOf(changes.records, "Price list");
  const skus = current.rows.map((r) => String(r.skuCode));

  const raise = (row: Values, field: PriceChangeField, to: string | number, reason: string): boolean => {
    const sku = String(row.skuCode);
    const brandId = appBrandOf(String(row.brandId));
    const refused = raiseRefusal(role, heldBrandIds, brandId) ?? (waitingChangeOn(changes.records, "Price list", sku) ? "A change to this SKU already waits for a decision." : null);
    if (refused) {
      toast.error(refused);
      return false;
    }
    const column = field === "price" ? "listPriceLocal" : field === "pack" ? "pack" : "skuCode";
    const from = row[column];
    const routedRole = routedRoleFor(role);
    const record: Omit<PriceChange, "id"> = {
      where: "Price list", recordId: sku, sku, brandId, field,
      from: typeof from === "number" || typeof from === "string" ? from : null, to,
      currency: field === "price" ? String(row.currency) : "",
      reason: reason.trim(), waitsBecause: "A list price, pack or SKU change is always decided.",
      raisedBy: userId, raisedAt: DEMO_NOW_ISO, status: "Waiting", routedRole,
    };
    const id = changes.createIn(record, "PCH-");
    for (const n of priceAskNotices({ ...record, id }, people, DEMO_NOW_ISO)) notifications.createIn(n);
    toast.success(`${id} raised: ${changeSummary(record)}. It waits on the ${routedRole}.`);
    return true;
  };

  const decide = (change: PriceChange, decision: "Approved" | "Rejected", note: string): boolean => {
    const outcome = decidePriceChange(change, decision, actor, note, DEMO_NOW_ISO);
    if (outcome.ok === false) {
      toast.error(outcome.error);
      return false;
    }
    changes.updateIn(change.id, outcome.patch);
    for (const n of priceDecidedNotices({ ...change, ...outcome.patch }, personName(userId), DEMO_NOW_ISO)) notifications.createIn(n);
    toast.success(`${change.id} ${decision.toLowerCase()}: ${changeSummary(change)}.`);
    return true;
  };

  const canRaiseOn = (row: Values) => raiseRefusal(role, heldBrandIds, appBrandOf(String(row.brandId))) === null;
  const extraColumns: Column<CompanyRow>[] = [
    {
      key: "__change",
      label: "Change",
      cell: (r) => {
        const waiting = waitingChangeOn(changes.records, "Price list", String(r.values.skuCode));
        if (waiting) return <span className="text-xs text-muted-foreground">{waiting.id} waits on the {waiting.routedRole}</span>;
        return canRaiseOn(r.values) ? (
          <Button size="sm" variant="ghost" aria-label={`Raise a change to ${String(r.values.skuCode)}`} onClick={() => setRaising(r.values)}>Raise change</Button>
        ) : null;
      },
    },
  ];

  return (
    <div className="space-y-3">
      <CompanyTableView listPrefix={listPrefix} table={current} role={role} extraColumns={extraColumns} />
      <section aria-label="Price, pack and SKU changes" className="space-y-2">
        <div>
          <h3 className="text-sm font-medium">Price, pack and SKU changes</h3>
          <p className="text-xs text-muted-foreground">
            Pricing goes to the VP of Brand, who raises the change; another VP of Brand or the CMO decides it, never the person who raised it. An approved change shows in the list above.
          </p>
        </div>
        <PriceChangesList
          id={`${listPrefix}-price-list-changes`}
          changes={history}
          personName={personName}
          canDecide={canDecidePriceChange(role)}
          refusalFor={(c) => priceDecisionRefusal(c, actor)}
          onDecide={decide}
        />
      </section>
      {raising && (
        <RaiseDialog
          row={raising}
          skus={skus}
          onRaise={(field, value, reason) => raise(raising, field, value, reason)}
          onClose={() => setRaising(null)}
        />
      )}
    </div>
  );
}
