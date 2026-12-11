/** FR-X5.03. Fees tied to M8.3 outcomes. A fee stays held until its outcome is confirmed. */

import { HELD_CURRENCY, shownCurrency } from "@/lib/money";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Banknote } from "lucide-react";
import { toast } from "sonner";

import { Masked } from "@/components/execution/shared";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field, PickList, SimulatedChip } from "@/components/programs/shared";
import { ConfidenceChip } from "@/components/scorecard/GovernedKpiTile";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { kpisForBrand } from "@/data/enterprise";
import {
  EARLY_RELEASE_ASK, emptyFeeDraft, feeAmountText, feeAwaitsApproval, outcomeConfirmed, outcomeGap, validateFeeDraft, type AgencyFocus, type AgencyRecord, type FeeDraft,
} from "@/data/enterprise/agencies";
import type { ReviewVerdict } from "@/data/enterprise/orgApproval";
import type { DraftErrors } from "@/data/enterprise/programs";
import { SCORECARD_PERIODS, convertedHint, fmtKpiValue } from "@/data/enterprise/scorecard";
import { FeeStateBadge } from "./shared";
import type { AgenciesEnv, FeeRow } from "./useAgenciesEnv";

const MONEY = { format: "currency" } as const;

function FeeDialog({ env, record, onClose }: { env: AgenciesEnv; record: AgencyRecord; onClose: () => void }) {
  const [draft, setDraft] = useState<FeeDraft>(() => emptyFeeDraft(record));
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<FeeDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const save = () => {
    const found = validateFeeDraft(draft, record, env.edb);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    env.createFee(record.id, draft);
    toast.success(`${draft.label.trim()} added. It waits on approval by the CMO or procurement, then is held until its outcome is confirmed.`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add an outcome-linked fee</DialogTitle>
          <DialogDescription>{record.name}. The measures come from the KPI dictionary behind the scorecard.</DialogDescription>
        </DialogHeader>
        <ErrorSummary errors={errors} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field id="fee-label" label="Fee" error={errors.label}>
              <Input id="fee-label" value={draft.label} onChange={(e) => change({ label: e.target.value })} />
            </Field>
          </div>
          <PickList
            id="fee-brand" label="Brand" value={draft.brandId} error={errors.brandId}
            options={record.scope.map((l) => ({ value: l.brandId, label: env.brandName(l.brandId) }))}
            onChange={(brandId) => change({ brandId, kpiId: "" })}
          />
          <PickList
            id="fee-kpi" label="Outcome measure" value={draft.kpiId} error={errors.kpiId}
            options={kpisForBrand(draft.brandId, env.edb).map((k) => ({ value: k.id, label: k.name }))}
            onChange={(kpiId) => change({ kpiId })}
          />
          <PickList
            id="fee-period" label="Period" value={draft.periodId} error={errors.periodId}
            options={SCORECARD_PERIODS.map((p) => ({ value: p.id, label: p.label }))} onChange={(periodId) => change({ periodId })}
          />
          <Field id="fee-target" label="Target" error={errors.target} hint="In the measure's own unit.">
            <Input id="fee-target" inputMode="decimal" value={draft.target} onChange={(e) => change({ target: e.target.value })} />
          </Field>
          <Field id="fee-amount" label={`Amount in ${shownCurrency("USD")}`} error={errors.amount} hint="Shown in the brand's reporting currency.">
            <Input id="fee-amount" inputMode="decimal" value={draft.amount} onChange={(e) => change({ amount: e.target.value })} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Add fee</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function FeesTab({ env, agencyId, focus }: { env: AgenciesEnv; agencyId?: string; focus?: AgencyFocus }) {
  const [adding, setAdding] = useState(false);
  /* AGY-002. Release asks first, naming the amount and the agency. */
  const [releasing, setReleasing] = useState<FeeRow | null>(null);
  const [deciding, setDeciding] = useState<{ row: FeeRow; verdict: ReviewVerdict } | null>(null);
  /* AGY-001: from the "fees held" tile, only the held fees. */
  const rows = env.feeRows.filter((r) => (!agencyId || r.fee.agencyId === agencyId) && (focus !== "held" || r.state === "Held"));
  const record = agencyId ? env.recordOf(agencyId) : undefined;
  const figureText = (r: FeeRow) => (r.kpi ? fmtKpiValue(r.kpi, r.cell.value, r.currency) : "No figure");

  const columns: Column<FeeRow>[] = [
    { key: "label", label: "Fee", sort: (r) => r.fee.label, csv: (r) => r.fee.label, cell: (r) => <span className="font-medium">{r.fee.label}</span> },
    ...(agencyId ? [] : [{
      key: "agency", label: "Agency", sort: (r: FeeRow) => env.agencyName(r.fee.agencyId), csv: (r: FeeRow) => env.agencyName(r.fee.agencyId),
      cell: (r: FeeRow) => <Link to={`/agencies/${r.fee.agencyId}?tab=fees`} className="text-info underline-offset-2 hover:underline">{env.agencyName(r.fee.agencyId)}</Link>,
    }]),
    { key: "brand", label: "Brand", sort: (r) => env.brandName(r.fee.brandId), csv: (r) => env.brandName(r.fee.brandId), cell: (r) => env.brandName(r.fee.brandId) },
    {
      key: "measure", label: "Outcome measure", sort: (r) => r.kpi?.name ?? r.fee.kpiId, csv: (r) => r.kpi?.name ?? r.fee.kpiId,
      cell: (r) => (
        <span className="text-sm">
          {r.kpi?.name ?? r.fee.kpiId}
          <span className="block text-xs text-muted-foreground">{env.periodLabel(r.fee.periodId)}</span>
        </span>
      ),
    },
    {
      key: "target", label: "Target", right: true, csv: (r) => (r.kpi ? fmtKpiValue(r.kpi, r.fee.target, r.currency) : r.fee.target),
      cell: (r) => (r.kpi ? fmtKpiValue(r.kpi, r.fee.target, r.currency) : r.fee.target),
    },
    {
      key: "figure", label: "Scorecard figure", right: true, csv: (r) => (r.figureVisible ? figureText(r) : "Restricted"),
      cell: (r) => (r.figureVisible
        ? <span className="inline-flex flex-col items-end gap-1">{figureText(r)}{r.cell.value !== null && <ConfidenceChip label={r.cell.confidence} />}</span>
        : <Masked />),
    },
    {
      key: "reported", label: "Reported by agency", right: true,
      csv: (r) => (r.fee.submittedValue === null || !r.kpi ? "" : fmtKpiValue(r.kpi, r.fee.submittedValue, r.currency)),
      cell: (r) => (r.fee.submittedValue === null || !r.kpi
        ? <span className="text-xs text-muted-foreground">Not reported</span>
        : fmtKpiValue(r.kpi, r.fee.submittedValue, r.currency)),
    },
    {
      key: "state", label: "State", sort: (r) => r.state, csv: (r) => r.state,
      cell: (r) => (
        <span className="inline-flex flex-col gap-1">
          <FeeStateBadge state={r.state} />
          {r.state === "Held" && r.hold && <span className="max-w-52 text-xs text-muted-foreground">{r.hold}</span>}
        </span>
      ),
    },
    {
      key: "amount", label: "Amount", right: true, money: HELD_CURRENCY, sort: (r) => r.fee.amount, csv: (r) => r.fee.amount,
      cell: (r) => <span title={convertedHint(MONEY, r.fee.amount, r.currency) ?? undefined}>{fmtKpiValue(MONEY, r.fee.amount, r.currency)}</span>,
    },
    {
      key: "actions", label: "Actions",
      cell: (r) => (
        <div className="flex flex-col gap-1">
          {/* Report R30, R39: an added fee waits on someone else's approval: Approve, Request changes or Reject. */}
          {feeAwaitsApproval(r.fee) && (
            <span className="max-w-52 text-xs text-muted-foreground" data-testid="fee-approval-line">
              {r.fee.approvalReturn
                ? `${r.fee.approvalReturn.verdict} by ${env.personName(r.fee.approvalReturn.byStakeholderId)}: ${r.fee.approvalReturn.note}`
                : `Waiting on approval by the CMO or procurement. Added by ${env.personName(r.fee.addedByStakeholderId ?? "")}.`}
            </span>
          )}
          {r.approvable && (
            <div className="flex flex-wrap gap-1">
              <Button size="sm" aria-label={`Approve ${r.fee.label}`} onClick={() => setDeciding({ row: r, verdict: "Approved" })}>Approve</Button>
              <Button size="sm" variant="outline" aria-label={`Request changes to ${r.fee.label}`} onClick={() => setDeciding({ row: r, verdict: "Changes requested" })}>Request changes</Button>
              <Button size="sm" variant="outline" aria-label={`Reject ${r.fee.label}`} onClick={() => setDeciding({ row: r, verdict: "Rejected" })}>Reject</Button>
            </div>
          )}
          {!feeAwaitsApproval(r.fee) && !outcomeConfirmed(r.fee) && r.decidable && (
            <Button
              variant="outline" size="sm" disabled={outcomeGap(r.cell) !== null}
              aria-label={`Confirm outcome for ${r.fee.label}`} onClick={() => env.confirmFee(r)}
            >
              Confirm outcome
            </Button>
          )}
          {!feeAwaitsApproval(r.fee) && !r.fee.releasedAt && r.releasable && (
            <Button
              size="sm" disabled={r.state !== "Payable" && r.state !== "Held"}
              aria-label={`Release ${r.fee.label}`} onClick={() => setReleasing(r)}
              title={r.state === "Held" ? "Its outcome is not confirmed yet: releasing it now needs a reason, and the CMO is told." : undefined}
            >
              Release fee
            </Button>
          )}
        </div>
      ),
    },
  ];

  const action = record && env.canEdit(record) ? <Button size="sm" onClick={() => setAdding(true)}>Add a fee</Button> : undefined;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <SimulatedChip />
        Releasing a fee records a local decision and sends no payment. Figures come from the performance scorecard.
      </div>
      <DataList
        id={agencyId ? "agency-fees" : "agencies-fees"}
        rows={rows}
        columns={columns}
        text={(r) => `${r.fee.label} ${env.agencyName(r.fee.agencyId)} ${r.kpi?.name ?? ""}`}
        statusOf={(r) => r.state}
        statusLabel="states"
        actions={action}
        empty={
          <EmptyState
            icon={Banknote}
            title="No outcome-linked fees"
            hint="These fees pay an agency against a measure on the performance scorecard."
            actionSlot={action}
          />
        }
      />
      {adding && record && <FeeDialog env={env} record={record} onClose={() => setAdding(false)} />}
      <DecisionConfirm
        open={releasing !== null}
        verb="Release"
        object={releasing ? `${feeAmountText(releasing.fee, releasing.currency)} to ${env.agencyName(releasing.fee.agencyId)} for ${releasing.fee.label}` : ""}
        consequence={releasing?.state === "Held"
          ? `Its outcome is not confirmed yet (${releasing.hold ?? "held"}). ${EARLY_RELEASE_ASK} This records the payment decision.`
          : "This records the payment decision."}
        reasonRequired={releasing?.state === "Held"}
        reasonLabel={releasing?.state === "Held" ? "Why release it before the outcome is confirmed?" : undefined}
        onCancel={() => setReleasing(null)}
        onConfirm={(note) => {
          if (releasing) env.releaseFee(releasing, note);
          setReleasing(null);
        }}
      />
      <DecisionConfirm
        open={deciding !== null}
        verb={deciding?.verdict === "Approved" ? "Approve" : deciding?.verdict === "Rejected" ? "Reject" : "Request changes"}
        object={deciding ? `${feeAmountText(deciding.row.fee, deciding.row.currency)} for ${deciding.row.fee.label}` : ""}
        consequence={deciding?.verdict === "Approved"
          ? "The fee joins the agency's outcome fees; its outcome is then confirmed and the fee released by the people who decide them."
          : "Nothing is paid. The person who added it reads your reason."}
        onCancel={() => setDeciding(null)}
        onConfirm={(note) => {
          if (deciding) env.decideFeeApproval(deciding.row.fee, deciding.verdict, note);
          setDeciding(null);
        }}
      />
    </div>
  );
}
