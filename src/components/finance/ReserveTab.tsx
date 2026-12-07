/** FR-X8.06. Used, committed and remaining, with the hit rate. No test, no spend. */

import { HELD_CURRENCY, shownCurrency } from "@/lib/money";
import { useState, type ReactNode } from "react";
import { FlaskConical, Plus, Receipt } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { KpiTile, type KpiTone } from "@/components/marcomm/KpiTile";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field, PickList, SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  EMPTY_RESERVE_DRAFT, channelReserve, fmtAmount, hasErrors, linkReserveTest, nextFinanceId, recodeReservePosting, recodeTargets,
  reservePostingNotices, reserveSpendFromDraft, reserveTestOptions, testAllowance, validateReserveSpend,
  type DraftErrors, type ReservePosition, type ReserveSpend, type ReserveSpendDraft,
} from "@/data/enterprise/finance";
import { ENTERPRISE_CURRENCY } from "@/data/enterprise/scorecard";
import { routablePeople } from "@/data/enterprise/access";
import { getSeedDB } from "@/data/seed";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import type { Notification } from "@/data/types";
import { useCollection } from "@/store/DataStore";
import { fmtDateShort, plural } from "@/lib/format";
import { fmtPctValue } from "./labels";
import { BrandCurrency, Money, SpendStatusBadge } from "./shared";
import type { FinanceEnv } from "./useFinanceEnv";

const testOption = (env: FinanceEnv, brandId: string, spends: readonly ReserveSpend[]) =>
  reserveTestOptions(brandId, env.tests.records, spends).map((t) => ({
    value: t.id,
    label: `${t.name}, ${fmtAmount(testAllowance(t, spends), env.currencyOfBrand(brandId))} left`,
  }));

function SpendDialog({ env, onClose }: { env: FinanceEnv; onClose: () => void }) {
  const [draft, setDraft] = useState<ReserveSpendDraft>({ ...EMPTY_RESERVE_DRAFT, brandId: env.scope.brandId ?? "" });
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<ReserveSpendDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const spends = env.reserveSpends.records;
  const brands = env.db.brands.filter((b) => env.scopedBrands.includes(b.id) && env.canPostSpend(b.id));
  const currency = draft.brandId ? env.currencyOfBrand(draft.brandId) : ENTERPRISE_CURRENCY;

  const save = () => {
    const found = validateReserveSpend(draft, { tests: env.tests.records, spends, lines: env.lines, currency });
    setErrors(found);
    if (hasErrors(found) || !env.canPostSpend(draft.brandId)) return;
    env.reserveSpends.createIn(
      reserveSpendFromDraft(draft, { id: nextFinanceId("RSP", spends), lines: env.lines, currency }),
    );
    toast.success("Posted to the reserve");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Record reserve spend</DialogTitle>
          <DialogDescription>Every posting names the test it pays for. Without one it does not post.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <ErrorSummary errors={errors} />
          <PickList label="Brand" value={draft.brandId} onChange={(brandId) => change({ brandId, testId: "" })} options={brands.map((b) => ({ value: b.id, label: b.name }))} error={errors.brandId} />
          <PickList
            label="Linked test"
            value={draft.testId}
            onChange={(testId) => change({ testId })}
            options={draft.brandId ? testOption(env, draft.brandId, spends) : []}
            placeholder={draft.brandId ? "Choose a test" : "Choose a brand first"}
            error={errors.testId}
          />
          <Field id="reserve-amount" label={`Amount (${shownCurrency(currency)})`} error={errors.amount}>
            <Input id="reserve-amount" inputMode="decimal" value={draft.amount} onChange={(e) => change({ amount: e.target.value })} />
          </Field>
          <Field id="reserve-description" label="What it pays for" error={errors.description}>
            <Textarea id="reserve-description" rows={2} value={draft.description} onChange={(e) => change({ description: e.target.value })} />
          </Field>
          <Field id="reserve-reference" label="SAP document (optional)">
            <Input id="reserve-reference" value={draft.reference} onChange={(e) => change({ reference: e.target.value })} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Post spend</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** FIN-021: a settled posting tells its brand's Brand Manager, through the same notice rule. */
function useSettledNotice(env: FinanceEnv) {
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  return (spend: ReserveSpend) => {
    const notices = reservePostingNotices([spend], {
      people: routablePeople(),
      money: (held, brandId) => fmtAmount(held, env.currencyOfBrand(brandId)),
      lines: env.lines,
      existingIds: new Set(notifications.records.map((n) => n.id)),
      at: DEMO_NOW_ISO,
    });
    for (const n of notices) notifications.createIn(n);
  };
}

function LinkDialog({ env, spend, onClose }: { env: FinanceEnv; spend: ReserveSpend; onClose: () => void }) {
  const [testId, setTestId] = useState("");
  const [error, setError] = useState("");
  const currency = env.currencyOfBrand(spend.brandId);
  const tell = useSettledNotice(env);

  const save = () => {
    const result = linkReserveTest(spend, testId, { tests: env.tests.records, spends: env.reserveSpends.records, currency });
    if (result.ok === false) {
      setError(result.error);
      return;
    }
    /* FIN-021: finance settling it is recorded, and the Brand Manager is told. */
    const patch = env.canSettleReserve ? { ...result.patch, settledByStakeholderId: env.actorId, settledOn: result.patch.postedOn } : result.patch;
    env.reserveSpends.updateIn(spend.id, patch);
    if (env.canSettleReserve) tell({ ...spend, ...patch });
    toast.success("Test linked, and the spend has posted");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Link a test to {spend.id}</DialogTitle>
          <DialogDescription>{`${fmtAmount(spend.amount, currency)} from ${env.brandName(spend.brandId)}'s reserve. It posts once it has a test.`}</DialogDescription>
        </DialogHeader>
        <PickList label="Linked test" value={testId} onChange={setTestId} options={testOption(env, spend.brandId, env.reserveSpends.records)} error={error} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Link and post</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RecodeDialog({ env, spend, onClose }: { env: FinanceEnv; spend: ReserveSpend; onClose: () => void }) {
  const [lineId, setLineId] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const tell = useSettledNotice(env);
  const currency = env.currencyOfBrand(spend.brandId);

  const save = () => {
    const result = recodeReservePosting(spend, lineId, { role: env.role, actorId: env.actorId, lines: env.lines, note });
    if (result.ok === false) {
      setError(result.error);
      return;
    }
    env.reserveSpends.updateIn(spend.id, result.patch);
    tell({ ...spend, ...result.patch });
    toast.success(`${spend.id} recoded to ${env.lineById(lineId)?.name ?? lineId}`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Recode {spend.id} to a budget line</DialogTitle>
          <DialogDescription>{`${fmtAmount(spend.amount, currency)} leaves ${env.brandName(spend.brandId)}'s reserve and counts as spend on the line you choose.`}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <PickList
            label="Budget line"
            value={lineId}
            onChange={setLineId}
            options={recodeTargets(spend, env.lines).map((l) => ({ value: l.id, label: l.name }))}
            placeholder="Choose a line"
            error={error}
          />
          <Field id="recode-note" label="Why it is recoded">
            <Textarea id="recode-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Recode</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ReserveTab({ env }: { env: FinanceEnv }) {
  const [recording, setRecording] = useState(false);
  const [linking, setLinking] = useState<ReserveSpend | null>(null);
  const [recoding, setRecoding] = useState<ReserveSpend | null>(null);
  const spends = env.reserveSpends.records.filter((s) => env.scopedBrands.includes(s.brandId));
  const canRecord = env.scopedBrands.some((id) => env.canPostSpend(id));
  const inBrand = (row: ReservePosition) => env.currencyOfBrand(row.brandId);
  const channelPlan = (brandId: string): number =>
    channelReserve(brandId, {
      lines: env.channelLines.records,
      channels: env.register,
      splits: env.splits.records,
      limits: env.limits.records,
      signoffs: env.signoffs.records,
    }).reduce((sum, row) => sum + row.parts.test, 0);

  const columns: Column<(typeof env.reserveRows)[number]>[] = [
    { key: "brand", label: "Brand", sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId), cell: (r) => <span className="font-medium">{env.brandName(r.brandId)}</span> },
    { key: "budget", label: "Reserve", right: true, money: HELD_CURRENCY, sort: (r) => r.budget, csv: (r) => r.budget, cell: (r) => <Money held={r.budget} currency={inBrand(r)} /> },
    { key: "pool", label: "From the pool", right: true, money: HELD_CURRENCY, sort: (r) => r.fromPool, csv: (r) => r.fromPool, cell: (r) => <Money held={r.fromPool} currency={inBrand(r)} /> },
    { key: "plan", label: "Channel plan split", right: true, money: inBrand, sort: (r) => channelPlan(r.brandId), csv: (r) => channelPlan(r.brandId), cell: (r) => <BrandCurrency value={channelPlan(r.brandId)} currency={inBrand(r)} /> },
    { key: "used", label: "Used", right: true, money: HELD_CURRENCY, sort: (r) => r.used, csv: (r) => r.used, cell: (r) => <Money held={r.used} currency={inBrand(r)} /> },
    { key: "committed", label: "Committed", right: true, money: HELD_CURRENCY, sort: (r) => r.committed, csv: (r) => r.committed, cell: (r) => <Money held={r.committed} currency={inBrand(r)} /> },
    { key: "remaining", label: "Remaining", right: true, money: HELD_CURRENCY, sort: (r) => r.remaining, csv: (r) => r.remaining, cell: (r) => <Money held={r.remaining} currency={inBrand(r)} /> },
    { key: "hit", label: "Hit rate", right: true, sort: (r) => r.hitRatePct ?? -1, csv: (r) => fmtPctValue(r.hitRatePct), cell: (r) => fmtPctValue(r.hitRatePct) },
  ];

  const spendColumns: Column<ReserveSpend>[] = [
    { key: "id", label: "Posting", sort: (s) => s.id, csv: (s) => s.id, cell: (s) => <span className="font-mono text-xs">{s.id}</span> },
    { key: "brand", label: "Brand", sort: (s) => env.brandName(s.brandId), csv: (s) => env.brandName(s.brandId), cell: (s) => env.brandName(s.brandId) },
    {
      key: "test", label: "Linked test", sort: (s) => s.testId, csv: (s) => (s.testId ? env.testName(s.testId) : "None"),
      cell: (s) => (s.testId ? env.testName(s.testId) : <span className="text-destructive">No linked test</span>),
    },
    { key: "description", label: "What it pays for", csv: (s) => s.description, cell: (s) => <span className="text-xs">{s.description}</span> },
    { key: "reference", label: "SAP document", sort: (s) => s.reference, csv: (s) => s.reference, cell: (s) => <span className="font-mono text-xs">{s.reference}</span> },
    { key: "on", label: "Posted", sort: (s) => s.postedOn, csv: (s) => s.postedOn, cell: (s) => fmtDateShort(s.postedOn) },
    { key: "amount", label: "Amount", right: true, money: HELD_CURRENCY, sort: (s) => s.amount, csv: (s) => s.amount, cell: (s) => <Money held={s.amount} currency={env.currencyOfBrand(s.brandId)} /> },
    { key: "status", label: "Status", sort: (s) => s.status, csv: (s) => s.status, cell: (s) => <SpendStatusBadge status={s.status} /> },
    {
      key: "actions", label: "Actions",
      cell: (s) => {
        if (s.status === "Recoded") {
          return <span className="block max-w-48 text-xs text-muted-foreground">Recoded to {env.lineById(s.lineId)?.name ?? s.lineId}{s.settleNote ? `: ${s.settleNote}` : ""}</span>;
        }
        if (s.status !== "Blocked") return null;
        /* FIN-021: finance settles a blocked posting; the brand's owner can still link its test. */
        return (
          <div className="flex flex-wrap gap-1">
            {(env.canPostSpend(s.brandId) || env.canSettleReserve) && (
              <Button size="sm" variant="outline" className="h-7" onClick={() => setLinking(s)} aria-label={`Link a test to ${s.id}`}>Link a test</Button>
            )}
            {env.canSettleReserve && (
              <Button size="sm" variant="outline" className="h-7" onClick={() => setRecoding(s)} aria-label={`Recode ${s.id} to a budget line`}>Recode to a budget line</Button>
            )}
          </div>
        );
      },
    },
  ];

  const blockedCount = spends.filter((s) => s.status === "Blocked").length;
  const openTests = env.scopedTests.filter((t) => t.status === "Planned" || t.status === "Running").length;
  /* Each tile says what its figure is made of, in the words of the note under the row. */
  const summary: { label: string; value: ReactNode; sub: string; tone?: KpiTone }[] = [
    { label: "Reserve", value: <Money held={env.reserveSum.budget} currency={env.scopeCurrency} />, sub: `Approved reserve lines and pool money, ${plural(env.reserveRows.length, "brand")}` },
    { label: "Used", value: <Money held={env.reserveSum.used} currency={env.scopeCurrency} />, sub: `Posted against a linked test, ${plural(spends.filter((s) => s.status === "Posted").length, "posting")}` },
    { label: "Committed", value: <Money held={env.reserveSum.committed} currency={env.scopeCurrency} />, sub: `What ${plural(openTests, "open test")} may still draw` },
    {
      label: "Remaining",
      value: <Money held={env.reserveSum.remaining} currency={env.scopeCurrency} />,
      sub: env.reserveSum.remaining < 0 ? "Over the reserve: used and committed exceed it" : "Reserve less used and committed",
      tone: env.reserveSum.remaining < 0 ? "destructive" : "neutral",
    },
    { label: "Hit rate", value: fmtPctValue(env.reserveSum.hitRatePct), sub: "Completed tests that found a winner" },
  ];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-5" data-testid="reserve-summary">
        {summary.map(({ label, value, sub, tone }) => (
          <div key={label} data-testid={`reserve-${label}`}>
            <KpiTile className="h-full" label={label} value={value} sub={sub} tone={tone} alert={tone === "destructive"} />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <SimulatedChip>Seeded data</SimulatedChip>
        <span>Used is what has posted. Committed is what open tests may still draw. The hit rate is the share of completed tests that found a winner, from Experiments.</span>
      </div>
      <SectionHeading icon={<FlaskConical />} title="Reserve by brand" summary={`${plural(env.reserveRows.length, "brand")} · ${plural(env.scopedTests.length, "test")} on them`} />
      <DataList
        id="finance-reserve"
        rows={env.reserveRows}
        columns={columns}
        text={(r) => env.brandName(r.brandId)}
        empty={<EmptyState icon={FlaskConical} title="No reserve in this scope" hint="The test reserve funds experiments, brand by brand." />}
      />
      <div className="space-y-2">
        <SectionHeading
          icon={<Receipt />}
          title="Postings against the reserve"
          tone={blockedCount > 0 ? "destructive" : "neutral"}
          summary={`${plural(spends.length, "posting")} · ${blockedCount} blocked`}
        />
        <DataList
          id="finance-reserve-spends"
          rows={spends}
          columns={spendColumns}
          text={(s) => `${s.id} ${env.brandName(s.brandId)} ${s.description}`}
          statusOf={(s) => s.status}
          statusLabel="statuses"
          actions={canRecord ? <Button size="sm" onClick={() => setRecording(true)}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Record spend</Button> : undefined}
          empty={
            <EmptyState
              icon={FlaskConical}
              title="No postings in this scope"
              hint="Every posting here pays for a linked test."
              action={canRecord ? { label: "Record spend", onClick: () => setRecording(true) } : undefined}
            />
          }
        />
      </div>
      {recording && <SpendDialog env={env} onClose={() => setRecording(false)} />}
      {linking && <LinkDialog env={env} spend={linking} onClose={() => setLinking(null)} />}
      {recoding && <RecodeDialog env={env} spend={recoding} onClose={() => setRecoding(null)} />}
    </div>
  );
}
